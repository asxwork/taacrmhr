import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { addDays, format, startOfDay, startOfMonth } from "date-fns";
import { Download } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { employeeWhere } from "@/lib/hr";
import { HR_REPORTS, HR_REPORT_GROUPS, hrTable, isPayrollReport, type HrReport } from "@/lib/hr-report-tables";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { Card, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { ReportTable } from "@/components/hr/report-table";

export const metadata = { title: "HR Reports" };

/** Reports → Generate Reports → one report, with a date range where it applies and CSV export. */
export default async function HrReportPage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePermission("reports.hr");
  const [{ type }, sp] = await Promise.all([params, searchParams]);
  if (type === "payroll") redirect("/hr/payroll/reports");
  const def = HR_REPORTS.find((t) => t.value === type);
  if (!def) notFound();
  // Salary, bank and increment reports show pay data: Payroll access only.
  if (isPayrollReport(type) && !can(user, "hr.payroll")) notFound();
  const parse = (v: string | undefined, f: Date) => { const x = v ? new Date(`${v}T00:00:00`) : f; return Number.isNaN(x.getTime()) ? f : x; };
  const ahead = "ahead" in def && def.ahead; // birthdays, anniversaries, documents: today → 30 days ahead
  const from = parse(sp.from, ahead ? startOfDay(new Date()) : startOfMonth(new Date()));
  const to = parse(sp.to, ahead ? addDays(startOfDay(new Date()), 30) : new Date());
  const range = { from: format(from, "yyyy-MM-dd"), to: format(to, "yyyy-MM-dd") };
  const table = await hrTable(type as HrReport, from, to, (await employeeWhere(user)) ?? { id: "none" });

  return (
    <>
      <PageHeader title={def.label} description={`${def.about} · ${table.rows.filter((r) => r[0] !== "Total").length} row(s)`} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* Report picker: the same reports as the library on Reports → HR, grouped. */}
        <div className="flex max-w-full flex-wrap gap-1">
          {HR_REPORT_GROUPS.map((g) => {
            const list = HR_REPORTS.filter((t) => t.group === g && (!isPayrollReport(t.value) || can(user, "hr.payroll")));
            const on = list.some((t) => t.value === type);
            return (
              <details key={g} className="group relative">
                <summary className={cn("flex cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm", on ? "bg-surface font-medium shadow-sm" : "bg-black/5 text-muted hover:text-ink")}>{g}{on && <span className="text-muted">· {def.label.replace(/ Reports?$/, "")}</span>} ▾</summary>
                <div className="absolute left-0 z-20 mt-1 w-64 rounded-xl border border-line bg-surface p-1 shadow-lg">
                  {list.map((t) => <Link key={t.value} href={`/reports/hr/${t.value}`} className={cn("block rounded-lg px-3 py-2 text-sm hover:bg-canvas", t.value === type && "bg-canvas font-medium")}>{t.label.replace(/ Reports?$/, "")}<span className="block text-xs text-muted">{t.about}</span></Link>)}
                </div>
              </details>
            );
          })}
        </div>
        {def.dated && (
          <AutoFilterForm className="flex min-w-0 gap-2">
            <input type="date" name="from" defaultValue={range.from} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="From" />
            <input type="date" name="to" defaultValue={range.to} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="To" />
          </AutoFilterForm>
        )}
        <a href={`/api/hr/export?type=${type}${def.dated ? `&from=${range.from}&to=${range.to}` : ""}`} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-2 text-sm hover:bg-surface"><Download className="size-4" /> Download CSV</a>
      </div>
      <Card className="overflow-x-auto"><ReportTable head={table.head} rows={table.rows} empty="Nothing to show." /></Card>
    </>
  );
}
