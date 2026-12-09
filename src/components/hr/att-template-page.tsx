import { format } from "date-fns";
import { ReportActions } from "@/components/reports/report-actions";
import { FilterPanel } from "@/components/reports/filter-panel";
import type { SessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { attendanceEmployeeWhere } from "@/lib/attendance";
import { filtersQuery, readFilters, runTemplate, templateByKey } from "@/lib/attendance-templates";
import { Card } from "@/components/ui";
import { AttReportFilters } from "@/components/hr/att-report-filters";
import { AttReportTable } from "@/components/hr/att-report-table";
import { StrengthView } from "@/components/hr/strength-view";
import { AttTools } from "@/components/hr/att-tools";
import { scopeFor } from "@/lib/permissions";
import { formatDistanceToNowStrict } from "date-fns";

/** One ready-made attendance report: filters on the left, the result on the right (stacked on phones). */
export async function AttTemplatePage({ user, type, sp }: { user: SessionUser; type: string; sp: Record<string, string | undefined> }) {
  const t = templateByKey(type)!;
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  const f = readFilters(sp);
  if (t.day && !sp.from && !sp.to && !sp.period) { f.period = "today"; f.from = f.to = format(new Date(), "yyyy-MM-dd"); }
  if (t.day) f.from = f.to;
  const [out, emps, branches, departments, users] = await Promise.all([
    runTemplate(t.key, f, scope),
    db.employee.findMany({ where: { AND: [scope, { status: { not: "left" } }] }, select: { id: true, fullName: true, code: true, location: true }, orderBy: { fullName: "asc" } }),
    db.branch.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const isAdmin = user.isSuperAdmin || scopeFor(user, "hr.attendance", "edit") === "all";
  const lastMachine = isAdmin ? await db.attendanceMachine.aggregate({ where: { status: "approved" }, _max: { lastPunchAt: true, lastSeenAt: true } }) : null;
  const lastAt = lastMachine?._max.lastSeenAt ?? lastMachine?._max.lastPunchAt ?? null;
  const locations = [...new Set(emps.map((e) => e.location).filter((x): x is string => !!x))].sort();
  const span = f.from === f.to ? format(new Date(`${f.to}T00:00:00`), "EEE d MMM yyyy") : `${format(new Date(`${f.from}T00:00:00`), "d MMM")} – ${format(new Date(`${f.to}T00:00:00`), "d MMM yyyy")}`;

  const filterCount = [f.location, f.branchIds?.length, f.departmentIds?.length, f.employeeIds?.length].filter(Boolean).length;
  const fresh = !sp.from && !sp.to && !sp.period;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {isAdmin && <AttTools from={f.from ?? format(new Date(), "yyyy-MM-dd")} to={f.to ?? format(new Date(), "yyyy-MM-dd")} employees={emps.map((e) => ({ id: e.id, name: `${e.fullName} · ${e.code}` }))} lastFetch={lastAt ? formatDistanceToNowStrict(lastAt, { addSuffix: true }) : null} />}
          <FilterPanel defaultOpen={sp.filters === "1" || sp.schedule === "1"} count={filterCount}>
            <AttReportFilters key={filtersQuery(f)} template={t.key} day={t.day} value={f} inPanel scheduleOpen={sp.schedule === "1"} options={{
              locations, branches, departments,
              employees: emps.map((e) => ({ id: e.id, name: `${e.fullName} · ${e.code}` })),
              users: users.map((u) => ({ id: u.id, name: u.name })),
            }} />
          </FilterPanel>
          <ReportActions target="att-report" title={`${t.name} ${f.from === f.to ? f.to : `${f.from} to ${f.to}`}`} users={users.map((u) => ({ id: u.id, name: u.name }))}
            exports={[{ label: "Export CSV (Excel)", href: `/api/attendance/export?type=${t.key}&${filtersQuery(f)}` }]} />
        </div>
      </div>
      <Card id="att-report" className="min-w-0 overflow-hidden" data-print-area>
        <div className="border-b border-line px-4 py-3">
          <h1 className="font-display text-xl font-semibold">Report: {t.name}</h1>
          <p className="mt-0.5 text-xs text-muted">{span}{filterCount ? ` · ${filterCount} filter${filterCount === 1 ? "" : "s"} on` : ""} · {out.rows.length - (out.total ? 1 : 0)} row{out.rows.length === 1 ? "" : "s"}{fresh ? " · open Filters to change dates, branch or people" : ""}</p>
          {out.note && out.rows.length > 0 && <p className="mt-1 text-xs text-amber-700">{out.note}</p>}
        </div>
        {out.strength ? <StrengthView data={out.strength} /> : <AttReportTable out={out} />}
      </Card>
    </>
  );
}
