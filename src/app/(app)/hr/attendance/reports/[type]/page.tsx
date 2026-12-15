import Link from "@/components/link";
import { notFound } from "next/navigation";
import { endOfMonth, format, isAfter, startOfDay, startOfMonth } from "date-fns";
import { db } from "@/lib/db";
import { ReportActions } from "@/components/reports/report-actions";
import { requirePermission } from "@/lib/permissions";
import { attendanceEmployeeWhere } from "@/lib/attendance";
import { ATT_REPORTS, attendanceReport, timeReportData, type AttReport } from "@/lib/attendance-reports";
import { TimeReportView } from "@/components/hr/time-report-view";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { SheetView } from "@/components/sheet-view";
import { templateByKey } from "@/lib/attendance-templates-shared";
import { AttTemplatePage } from "@/components/hr/att-template-page";

export const metadata = { title: "Attendance Reports" };

/** Attendance → Reports → Time / Scheduling / Travel, for a date range, with CSV export. */
export default async function AttendanceReportPage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission("hr.attendance");
  const [{ type }, sp] = await Promise.all([params, searchParams]);
  // Ready-made templates (Daily, Calendars, Summaries, Late & early, By group).
  if (templateByKey(type)) return <AttTemplatePage user={user} type={type} sp={sp} />;
  const def = ATT_REPORTS.find((t) => t.value === type);
  if (!def) notFound();
  const today = startOfDay(new Date());
  const parse = (v: string | undefined, d: Date) => { const x = v ? new Date(`${v}T00:00:00`) : d; return Number.isNaN(x.getTime()) ? d : x; };
  const from = parse(sp.from, startOfMonth(today));
  let to = parse(sp.to, today);
  if (type !== "travel" && isAfter(to, today)) to = today;
  const range = { from: format(from, "yyyy-MM-dd"), to: format(to, "yyyy-MM-dd") };
  const users = (await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((u) => ({ id: u.id, name: u.name }));
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  // Time: the modern view (tiles + a row per person); the other reports stay a sheet.
  const timeData = type === "time" && to >= from ? await timeReportData(from, to, scope) : null;
  const table = timeData || to < from ? { head: [], rows: [] } : await attendanceReport(type as AttReport, from, to, scope);
  const sort = sp.sort ?? "name";

  return (
    <>
      <PageHeader title={`${def.label} Report`} description={def.description} actions={
        <ReportActions target="att-plan-report" title={`${def.label} report ${range.from} to ${range.to}`} users={users}
          exports={[{ label: "Export CSV (Excel)", href: `/api/attendance/export?type=${type}&from=${range.from}&to=${range.to}` }]} />
      } />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
          {ATT_REPORTS.map((t) => <Link key={t.value} href={`/hr/attendance/reports/${t.value}?from=${range.from}&to=${range.to}`} className={cn("shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm", t.value === type ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{t.label}</Link>)}
        </div>
        <AutoFilterForm className="flex min-w-0 gap-2">
          <input type="date" name="from" defaultValue={range.from} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="From" />
          <input type="date" name="to" defaultValue={range.to} max={type === "travel" ? undefined : format(endOfMonth(today) > today ? today : endOfMonth(today), "yyyy-MM-dd")} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="To" />
        </AutoFilterForm>
      </div>
      <div id="att-plan-report" data-print-area>{timeData
        ? <TimeReportView data={timeData} sort={sort} sortHref={(s2) => `/hr/attendance/reports/time?from=${range.from}&to=${range.to}&sort=${s2}`} />
        : <SheetView title={`${def.label} Report`} head={table.head} rows={table.rows} empty="Nothing in this period." />}</div>
    </>
  );
}
