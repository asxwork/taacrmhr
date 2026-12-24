import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { isCallSupervisor, loadOutcomeSettings, outcome } from "@/lib/calls";
import { numbersWhere, pickFilters } from "@/lib/call-numbers";

const PK = 5 * 3_600_000;
const pk = (d: Date | null) => (d ? new Date(+d + PK).toISOString().slice(0, 16).replace("T", " ") : "");

/** Calls → Numbers → Download: every number matching the filters as Excel (name, number, campaign, batch, agent, status, last result…). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || (!user.isSuperAdmin && !isCallSupervisor(user))) return new Response("Forbidden", { status: 403 });
  const f = pickFilters(Object.fromEntries(new URL(req.url).searchParams));
  await loadOutcomeSettings();
  const rows = await db.callTarget.findMany({ where: numbersWhere(f), orderBy: [{ campaignId: "asc" }, { position: "asc" }, { createdAt: "asc" }], take: 50_000,
    select: { id: true, name: true, phone: true, status: true, outcome: true, attempts: true, lastCalledAt: true, callbackAt: true, notes: true, round: true, assigneeId: true, extra: true, campaign: { select: { name: true } }, batch: { select: { name: true } } } });
  const pasts = await db.callTargetPast.findMany({ where: { targetId: { in: rows.map((r) => r.id) } }, orderBy: { endedAt: "asc" } });
  const users = new Map((await db.user.findMany({ where: { id: { in: [...new Set([...rows.map((r) => r.assigneeId), ...pasts.map((p) => p.agentId)].filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Numbers");
  ws.columns = [["Name", 24], ["Number", 18], ["Campaign", 26], ["Batch", 26], ["Agent", 18], ["Status", 12], ["Last result", 20], ["Attempts", 9], ["Last called", 17], ["Call back at", 17], ["Round", 7], ["Remarks", 40], ["Other details", 40], ["Earlier agents (before a fresh start)", 60]].map(([header, width]) => ({ header: header as string, width: width as number }));
  for (const r of rows) {
    let extra = "";
    try { extra = r.extra ? Object.entries(JSON.parse(r.extra)).map(([k, v]) => `${k}: ${v}`).join(" · ") : ""; } catch { /* not JSON */ }
    ws.addRow([r.name ?? "", r.phone, r.campaign.name, r.batch?.name ?? "", r.assigneeId ? users.get(r.assigneeId) ?? "" : "Unassigned", r.status, r.outcome ? outcome(r.outcome)?.label ?? r.outcome : "", r.attempts, pk(r.lastCalledAt), pk(r.callbackAt), r.round, r.notes ?? "", extra, pasts.filter((p) => p.targetId === r.id).map((p) => `${p.agentId ? users.get(p.agentId) ?? "agent" : "unassigned"}: ${p.outcome ? outcome(p.outcome)?.label ?? p.outcome : "not reached"}${p.attempts ? ` (${p.attempts} tries)` : ""}${p.notes ? ` — ${p.notes}` : ""}`).join(" | ")]);
  }
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  await audit(user.id, "export", "callTarget", null, `Downloaded ${rows.length} number(s)`);
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="numbers-${new Date().toISOString().slice(0, 10)}.xlsx"` } });
}
