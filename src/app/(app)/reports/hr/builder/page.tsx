import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { employeeWhere } from "@/lib/hr";
import { cleanColumns } from "@/lib/hr-report-builder";
import { buildCustomTable } from "@/lib/hr-report-builder-server";
import { filterOptions, pickFilters, scoped } from "@/lib/hr-report-filters";
import { PageHeader } from "@/components/ui";
import { SheetView } from "@/components/sheet-view";
import { HrReportShell } from "@/components/hr-report-shell";
import { ReportActions } from "@/components/reports/report-actions";
import { ColumnPicker } from "@/components/hr-column-picker";

export const metadata = { title: "Build a report" };
type SP = Record<string, string | undefined>;

/** Reports → HR → Build a report: choose columns from any employee field, filter, view as a sheet, save. */
export default async function ReportBuilder({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("reports.hr");
  const sp = await searchParams;
  const payroll = can(user, "hr.payroll");
  const saved = sp.saved ? await db.savedReport.findFirst({ where: { id: sp.saved, base: "custom", OR: [{ userId: user.id }, { shared: true }] } }) : null;
  const fromSaved = (() => { try { return saved?.columns ? (JSON.parse(saved.columns) as string[]) : []; } catch { return []; } })();
  const columns = cleanColumns(sp.cols ? sp.cols.split(",") : fromSaved, payroll);
  // Status defaults to current staff; "Everyone, including people who left" brings leavers in.
  const filters = pickFilters(sp);
  if (!filters.status) filters.status = "current";
  const base = (await employeeWhere(user)) ?? { id: "none" };
  const [table, options] = await Promise.all([buildCustomTable(columns, scoped(base, filters)), filterOptions(base)]);
  const query = new URLSearchParams(Object.entries(pickFilters(sp)) as [string, string][]).toString();
  const users = (await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((u) => ({ id: u.id, name: u.name }));
  const mine = saved && (saved.userId === user.id || user.isSuperAdmin) ? saved : null;
  const keep: [string, string][] = [["cols", columns.join(",")], ...(saved ? [["saved", saved.id] as [string, string]] : [])];

  return (
    <>
      <PageHeader eyebrow="Custom report" title={saved?.name ?? "Build a report"} description={`Open Filters to pick the columns and filter, then download or save it · ${table.rows.length} people`} />
      <HrReportShell
        openFilters={!columns.length}
        actions={<ReportActions target="hr-report" title={saved?.name ?? "Custom report"} users={users} />}
        filters={filters}
        options={options}
        dated={false}
        keep={keep}
        resetHref={`/reports/hr/builder?cols=${columns.join(",")}${saved ? `&saved=${saved.id}` : ""}`}
        save={{ base: "custom", query, columns: JSON.stringify(columns), ...(mine ? { id: mine.id, name: mine.name, shared: mine.shared } : {}) }}
        top={<ColumnPicker columns={columns} payroll={payroll} />}
      >
        <div id="hr-report" data-print-area><SheetView key={columns.join(",")} title={saved?.name ?? "Custom report"} head={table.head} rows={table.rows} empty="Nobody matches these filters." /></div>
      </HrReportShell>
    </>
  );
}
