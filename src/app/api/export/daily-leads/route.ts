import type { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { can, scopeWhere } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { dailyLeadsReport, yesterdayPk } from "@/lib/daily-leads-report";

/** The daily leads report as an Excel file: a summary sheet per agent and every lead. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "reports.crm", "export")) return new Response("Forbidden", { status: 403 });
  const d = new URL(req.url).searchParams.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : yesterdayPk();
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const r = await dailyLeadsReport(scope, date);
  const wb = new ExcelJS.Workbook();
  const sum = wb.addWorksheet("Summary");
  sum.addRows([[`Daily leads report ${date}`], [], ["Leads received", r.total], ["Contacted", r.contacted], ["Still in New Request", r.stillNew], [], ["Agent", "Assigned", "Contacted", "Still new", "Attended %"]]);
  for (const a of r.agents) sum.addRow([a.name, a.assigned, a.contacted, a.stillNew, a.assigned ? Math.round((a.contacted / a.assigned) * 100) : 0]);
  sum.addRow([]); sum.addRow(["Source", "Leads"]); for (const s of r.sources) sum.addRow([s.name, s.n]);
  sum.getRow(1).font = { bold: true, size: 14 }; sum.getRow(7).font = { bold: true };
  sum.columns = [{ width: 28 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 12 }];
  const ls = wb.addWorksheet("Leads");
  ls.addRow(["Lead #", "Name", "Arrived", "Source", "Assigned to", "Stage now", "Contacted", "Still New Request"]).font = { bold: true };
  for (const l of r.leads) ls.addRow([l.number ?? "", l.name, new Date(+l.createdAt + 5 * 3_600_000).toISOString().slice(11, 16), l.source, l.owner, l.status, l.contacted ? "Yes" : "No", l.stillNew ? "Yes" : "No"]);
  ls.columns = [{ width: 9 }, { width: 28 }, { width: 9 }, { width: 18 }, { width: 22 }, { width: 18 }, { width: 11 }, { width: 18 }];
  await audit(user.id, "export", "leads", null, `Downloaded the daily leads report for ${date}`);
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="daily-leads-${date}.xlsx"`, "Cache-Control": "private, no-store" } });
}
