import { notFound, redirect } from "next/navigation";
import { addDays, format, startOfDay, startOfMonth } from "date-fns";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { employeeWhere } from "@/lib/hr";
import { HR_REPORTS, hrTable, isPayrollReport, type HrReport } from "@/lib/hr-report-tables";
import { filterOptions, pickFilters, scoped } from "@/lib/hr-report-filters";
import { PageHeader } from "@/components/ui";
import { SheetView } from "@/components/sheet-view";
import { HrReportShell } from "@/components/hr-report-shell";
import { ReportActions } from "@/components/reports/report-actions";

export const metadata = { title: "HR Reports" };
type SP = Record<string, string | undefined>;

/** Reports → HR → one report: the sheet, with a filters sidebar (dates, branch, department, …) and Save. */
export default async function HrReportPage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<SP> }) {
  const user = await requirePermission("reports.hr");
  const [{ type }, sp] = await Promise.all([params, searchParams]);
  if (type === "payroll") redirect("/hr/payroll/reports");
  const def = HR_REPORTS.find((t) => t.value === type);
  if (!def) notFound();
  // Salary, bank and increment reports show pay data: Payroll access only.
  if (isPayrollReport(type) && !can(user, "hr.payroll")) notFound();
  const saved = sp.saved ? await db.savedReport.findFirst({ where: { id: sp.saved, base: type, OR: [{ userId: user.id }, { shared: true }] } }) : null;

  const parse = (v: string | undefined, f: Date) => { const x = v ? new Date(`${v}T00:00:00`) : f; return Number.isNaN(x.getTime()) ? f : x; };
  const ahead = "ahead" in def && def.ahead; // birthdays, anniversaries, documents: today → 30 days ahead
  const from = parse(sp.from, ahead ? startOfDay(new Date()) : startOfMonth(new Date()));
  const to = parse(sp.to, ahead ? addDays(startOfDay(new Date()), 30) : new Date());
  const filters = { ...pickFilters(sp), from: format(from, "yyyy-MM-dd"), to: format(to, "yyyy-MM-dd") };
  const base = (await employeeWhere(user)) ?? { id: "none" };
  const [table, options] = await Promise.all([hrTable(type as HrReport, from, to, scoped(base, filters)), filterOptions(base)]);
  const query = new URLSearchParams(Object.entries(pickFilters(sp)).filter(([k]) => def.dated || (k !== "from" && k !== "to")) as [string, string][]).toString();
  const users = (await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((u) => ({ id: u.id, name: u.name }));
  const mine = saved && (saved.userId === user.id || user.isSuperAdmin) ? saved : null;

  return (
    <>
      <PageHeader eyebrow={def.group} title={saved?.name ?? def.label} description={`${def.about} · ${table.rows.filter((r) => r[0] !== "Total").length} row(s)${def.dated ? ` · ${format(from, "d MMM yyyy")} – ${format(to, "d MMM yyyy")}` : ""}`} />
      <HrReportShell
        actions={<ReportActions target="hr-report" title={saved?.name ?? def.label} users={users} />}
        filters={filters}
        options={options}
        dated={def.dated}
        keep={saved ? [["saved", saved.id]] : []}
        resetHref={`/reports/hr/${type}${saved ? `?saved=${saved.id}` : ""}`}
        save={{ base: type, query, ...(mine ? { id: mine.id, name: mine.name, shared: mine.shared } : {}) }}
      >
        <div id="hr-report" data-print-area><SheetView title={saved?.name ?? def.label} head={table.head} rows={table.rows} empty="Nothing matches these filters." /></div>
      </HrReportShell>
    </>
  );
}
