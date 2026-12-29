import type { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { callAgentScope, isCallSupervisor, outcome } from "@/lib/calls";
import { rootBatch, secondRoundOf } from "@/lib/call-batch-report";

const PK = 5 * 3_600_000;
const pkDate = (d: Date) => new Date(+d + PK).toISOString().slice(0, 10);
const pkTime = (d: Date) => new Date(+d + PK).toISOString().slice(11, 19);
const mmss = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "");

/**
 * Call history as Excel: /api/export/calls?from=&to=&campaign=&batch=&agent=&outcome=&q=  (all=1: every date).
 * Sheets: Calls (every call), Summary (per agent and per result) and, for a campaign or batch, Numbers (where each
 * number stands). Agents get only their own calls; supervisors everyone's.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "calls", "view")) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const team = user.isSuperAdmin || scopeFor(user, "calls", "view") === "all" ? undefined : isCallSupervisor(user) ? await callAgentScope(user) : [user.id];
  const all = !team;
  const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const from = day(sp.get("from")), to = day(sp.get("to")) ?? from;
  const everyDate = sp.get("all") === "1" || !from;
  const campaignId = sp.get("campaign") || null;
  const q = sp.get("q")?.trim();

  // A batch means both its rounds.
  let batchIds: string[] | null = null, batchName = "";
  if (sp.get("batch")) {
    const root = await rootBatch(sp.get("batch")!);
    if (!root) return new Response("Batch not found", { status: 404 });
    if (team && !team.includes(root.assigneeId ?? "")) return new Response("Forbidden", { status: 403 });
    const r2 = await secondRoundOf(root);
    batchIds = [root.id, ...(r2 ? [r2.id] : [])];
    batchName = root.name;
  }
  const where: Prisma.CallLogWhereInput = {
    ...(everyDate ? {} : { startedAt: { gte: new Date(Date.parse(`${from}T00:00:00Z`) - PK), lt: new Date(Date.parse(`${to}T00:00:00Z`) - PK + 86_400_000) } }),
    ...(team ? { agentId: sp.get("agent") && team.includes(sp.get("agent")!) ? sp.get("agent")! : { in: team } } : sp.get("agent") ? { agentId: sp.get("agent")! } : {}),
    ...(campaignId ? { campaignId } : {}),
    ...(batchIds ? { target: { batchId: { in: batchIds } } } : {}),
    ...(sp.get("outcome") ? { outcome: sp.get("outcome")! } : {}),
    ...(q ? { OR: [{ phone: { contains: q } }, { notes: { contains: q } }, { target: { name: { contains: q } } }] } : {}),
  };
  const logs = await db.callLog.findMany({ where, orderBy: { startedAt: "asc" }, take: 100_000, include: { target: { select: { name: true, round: true, batchId: true, status: true } } } });
  const [users, camps, batches] = await Promise.all([
    db.user.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.agentId))] } }, select: { id: true, name: true } }),
    db.callCampaign.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.campaignId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
    db.callBatch.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.target?.batchId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, createdAt: true } }),
  ]);
  const bRow = new Map(batches.map((b) => [b.id, b]));
  const roundOf = (l: (typeof logs)[number]) => { const b = l.target?.batchId ? bRow.get(l.target.batchId) : null; if (!b || !b.name.startsWith("2nd round · ")) return { batch: b?.name ?? "", round: l.target?.round ?? 1 }; return +l.startedAt < +b.createdAt ? { batch: b.name.slice(12), round: 1 } : { batch: b.name.slice(12), round: 2 }; };
  const uName = new Map(users.map((u) => [u.id, u.name])), cName = new Map(camps.map((c) => [c.id, c.name])), bName = new Map(batches.map((b) => [b.id, b.name]));

  const wb = new ExcelJS.Workbook();
  wb.creator = "AMS";
  const head = (ws: ExcelJS.Worksheet, row: number) => { const r = ws.getRow(row); r.font = { bold: true, color: { argb: "FFFFFFFF" } }; r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A223C" } }; };

  // Summary first, so the file opens on it.
  const sum = wb.addWorksheet("Summary");
  const title = batchName ? `Batch ${batchName}` : campaignId ? `Campaign ${cName.get(campaignId) ?? ""}` : "Call history";
  sum.addRow([title]).font = { bold: true, size: 14 };
  sum.addRow([everyDate ? "All dates" : from === to ? `On ${from}` : `${from} to ${to}`, `${logs.length} call(s)`]);
  sum.addRow([]);
  sum.addRow(["Agent", "Calls", "Reached", "Reach %", "Interested", "Call back", "Not answered", "Talk (min)"]); head(sum, 4);
  const byAgent = new Map<string, typeof logs>();
  for (const l of logs) byAgent.set(l.agentId, [...(byAgent.get(l.agentId) ?? []), l]);
  for (const [id, ls] of [...byAgent.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const reached = ls.filter((l) => outcome(l.outcome)?.reached).length;
    sum.addRow([uName.get(id) ?? "—", ls.length, reached, ls.length ? Math.round((reached / ls.length) * 100) : 0, ls.filter((l) => l.outcome === "interested").length, ls.filter((l) => l.outcome === "callback").length, ls.filter((l) => l.outcome === "not_answered").length, Math.round(ls.reduce((s, l) => s + (l.durationSec ?? 0), 0) / 60)]);
  }
  sum.addRow([]);
  const oh = sum.addRow(["Result", "Calls", "%"]); head(sum, oh.number);
  const byOut = new Map<string, number>();
  for (const l of logs) byOut.set(l.outcome, (byOut.get(l.outcome) ?? 0) + 1);
  for (const [o, n] of [...byOut.entries()].sort((a, b) => b[1] - a[1])) sum.addRow([outcome(o)?.label ?? o, n, logs.length ? Math.round((n / logs.length) * 100) : 0]);
  sum.columns = [{ width: 30 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 12 }];

  const ws = wb.addWorksheet("Calls");
  ws.addRow(["Date", "Time", "Agent", "Campaign", "Batch", "Round", "Name", "Phone", "Result", "Reached", "Talk", "Talk (sec)", "Channel", "Direction", "Remarks"]); head(ws, 1);
  for (const l of logs) ws.addRow([pkDate(l.startedAt), pkTime(l.startedAt), uName.get(l.agentId) ?? "", l.campaignId ? cName.get(l.campaignId) ?? "" : "", roundOf(l).batch, roundOf(l).round, l.target?.name ?? "", l.phone, outcome(l.outcome)?.label ?? l.outcome, outcome(l.outcome)?.reached ? "Yes" : "No", mmss(l.durationSec), l.durationSec ?? "", l.channel, l.direction === "in" ? "Inbound" : "Outbound", l.notes ?? ""]);
  ws.columns = [{ width: 11 }, { width: 9 }, { width: 20 }, { width: 24 }, { width: 26 }, { width: 7 }, { width: 24 }, { width: 16 }, { width: 24 }, { width: 9 }, { width: 8 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 50 }];
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: "O1" };

  // Where each number stands (campaign or batch).
  // only=calls: just the calls (and summary); only=numbers: just the numbers sheet; neither: both.
  const only = sp.get("only");
  if ((batchIds || campaignId) && only !== "calls") {
    const targets = await db.callTarget.findMany({ where: { ...(batchIds ? { batchId: { in: batchIds } } : { campaignId: campaignId! }), ...(team ? { assigneeId: { in: team } } : {}) }, orderBy: [{ position: { sort: "asc", nulls: "last" } }], take: 100_000, select: { name: true, phone: true, status: true, outcome: true, round: true, attempts: true, lastCalledAt: true, assigneeId: true, batchId: true, leadId: true, notes: true } });
    const more = await db.user.findMany({ where: { id: { in: [...new Set(targets.map((t) => t.assigneeId).filter((x): x is string => !!x && !uName.has(x)))] } }, select: { id: true, name: true } });
    for (const u of more) uName.set(u.id, u.name);
    const moreB = await db.callBatch.findMany({ where: { id: { in: [...new Set(targets.map((t) => t.batchId).filter((x): x is string => !!x && !bName.has(x)))] } }, select: { id: true, name: true } });
    for (const b of moreB) bName.set(b.id, b.name);
    const STATUS: Record<string, string> = { new: "Not called", retry: "Retry", callback: "Call back", done: "Done", dnc: "Do not call" };
    const ns = wb.addWorksheet("Numbers");
    ns.addRow(["Name", "Phone", "Agent", "Batch", "Round", "Status", "Last result", "Tries", "Last call", "In CRM", "Remarks"]); head(ns, 1);
    for (const t of targets) ns.addRow([t.name ?? "", t.phone, t.assigneeId ? uName.get(t.assigneeId) ?? "" : "Unassigned", t.batchId ? bName.get(t.batchId) ?? "" : "", t.round, STATUS[t.status] ?? t.status, t.outcome ? outcome(t.outcome)?.label ?? t.outcome : "", t.attempts, t.lastCalledAt ? `${pkDate(t.lastCalledAt)} ${pkTime(t.lastCalledAt).slice(0, 5)}` : "", t.leadId ? "Yes" : "", t.notes ?? ""]);
    ns.columns = [{ width: 24 }, { width: 16 }, { width: 20 }, { width: 26 }, { width: 7 }, { width: 12 }, { width: 24 }, { width: 7 }, { width: 17 }, { width: 8 }, { width: 50 }];
    ns.views = [{ state: "frozen", ySplit: 1 }];
    ns.autoFilter = { from: "A1", to: "K1" };
  }

  await audit(user.id, "export", "callLog", null, `Downloaded ${logs.length} call(s): ${title}`);
  const file = `${title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "calls"}${everyDate ? "" : `-${from}${to !== from ? `-to-${to}` : ""}`}.xlsx`;
  if (only === "numbers" && (batchIds || campaignId)) { wb.removeWorksheet(sum.id); wb.removeWorksheet(ws.id); }
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "private, no-store" } });
}
