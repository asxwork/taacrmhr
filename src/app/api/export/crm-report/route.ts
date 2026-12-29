import type { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { endOfDay, endOfWeek, format, startOfDay, startOfWeek } from "date-fns";
import { getCurrentUser } from "@/lib/auth";
import { can, scopeWhere } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { resolvePeriod } from "@/lib/reports";
import { usersInScope } from "@/lib/crm";
import { crmReport, type Breakdown } from "@/lib/crm-report";

/** The CRM report as an Excel file: summary, funnel, where leads come from (all four ways), agents, per day, lost reasons. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "reports.crm", "export")) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const g = (k: string) => sp.get(k) || undefined;
  const now = new Date();
  const period = g("period") ?? "month";
  const { from, to } = period === "today" ? { from: startOfDay(now), to: endOfDay(now) } : period === "week" ? { from: startOfWeek(now, { weekStartsOn: 1 }), to: endOfWeek(now, { weekStartsOn: 1 }) } : resolvePeriod(period, g("from"), g("to"));
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const agent = g("agent") && (await usersInScope(user, "reports.crm", "view")).some((a) => a.id === g("agent")) ? g("agent") : undefined;
  const f = { from, to, agent, source: g("source"), project: g("project"), area: g("area") };
  const r = await crmReport(scope, f, "campaign");
  const label = `${format(from, "d MMM yyyy")} – ${format(to, "d MMM yyyy")}`;

  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: (string | number | null)[][], widths: number[]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(head).font = { bold: true };
    for (const row of rows) ws.addRow(row);
    ws.columns = widths.map((width) => ({ width }));
    return ws;
  };
  const k = r.kpis;
  const sum = sheet("Summary", ["CRM report", label], [
    [], ["", "This period", "Period before"],
    ["New leads", k.leads.now, k.leads.before], ["Contacted", k.contacted.now, k.contacted.before], ["Shuffled leads", k.shuffled.now, k.shuffled.before],
    ["Shuffled untouched", k.shuffled.untouched, null], ["Site visits", k.visits.now, k.visits.before], ["Meetings held", k.meetings.now, k.meetings.before],
    ["Deals won", k.deals.now, k.deals.before], ["Deal value", k.dealValue.now, k.dealValue.before],
    [], ["Funnel", "Leads"], ...r.funnel.map((s) => [s.label, s.n]),
    [], ["Needs action now", "Count"], ["New leads not contacted in 24 h", r.needs.notContacted], ["Follow-ups overdue", r.needs.overdue], ["Shuffled leads untouched", r.needs.shuffledUntouched],
    ["Meetings not marked held", r.needs.meetingsNotHeld], ["Open leads with no next step", r.needs.noNextStep], ["Open leads with no activity for 7 days", r.needs.stale],
  ], [36, 16, 16]);
  sum.getRow(1).font = { bold: true, size: 14 };
  const srcHead = ["Leads", "Contacted", "Interested", "Visits", "Converted", "Conversion %"];
  const srcRows = (rows: typeof r.sources) => rows.map((x) => [x.name, x.leads, x.contacted, x.interested, x.visits, x.converted, x.leads ? Math.round((x.converted / x.leads) * 1000) / 10 : 0]);
  sheet("By ad - campaign", ["Ad / campaign", ...srcHead, "Ad spend"], r.allSources.campaign.map((x) => [...srcRows([x])[0]!, x.spend]), [48, 10, 11, 11, 9, 11, 13, 13]);
  for (const b of ["source", "area", "project"] as Breakdown[]) sheet(`By ${b}`, [b[0]!.toUpperCase() + b.slice(1), ...srcHead], srcRows(r.allSources[b]), [40, 10, 11, 11, 9, 11, 13]);
  sheet("Agents", ["Agent", "New", "Shuffled", "Shuffled untouched", "Contacted %", "First reply (h)", "Calls", "Visits", "Meetings", "Converted", "Score"],
    r.agents.sort((a, b) => b.leads - a.leads).map((a) => [a.name, a.leads, a.shuffled, a.shuffledUntouched, a.contactRate, a.firstReplyH == null ? null : Math.round(a.firstReplyH * 10) / 10, a.calls, a.visits, a.meetings, a.converted, a.score]),
    [26, 8, 10, 12, 12, 14, 8, 8, 10, 10, 8]);
  sheet(r.monthly ? "Per month" : "Per day", [r.monthly ? "Month" : "Day", "New leads", "Contacted", "Converted"], r.trend.map((t) => [t.label, t.leads, t.contacted, t.converted]), [20, 12, 12, 12]);
  sheet("Lost reasons", ["Reason", "Leads"], r.lost.rows.map((x) => [x.name, x.n]), [44, 10]);
  await audit(user.id, "export", "leads", null, `Downloaded the CRM report for ${label}`);
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="CRM report ${format(from, "yyyy-MM-dd")}.xlsx"` } });
}
