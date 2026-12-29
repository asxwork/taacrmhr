import { startOfMonth } from "date-fns";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { loadAttendance } from "@/lib/attendance";
import { attendancePolicy } from "@/lib/attendance-policy";
import { payrollSettings } from "@/lib/payroll";
import { Card, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { RulesTable, type RuleRow } from "./rules-table";

export const metadata = { title: "Employee attendance rules" };

type SP = { q?: string; dept?: string; branch?: string; shift?: string; rule?: string };

const RULE_FILTERS = [
  ["", "Everyone"], ["custom", "Has own rules"], ["ot-always", "Overtime: always"], ["ot-never", "Overtime: never"],
  ["no-late", "Lates don't cut salary"], ["no-absent", "Absent doesn't cut salary"], ["exempt", "Attendance exempt"], ["grace", "Own grace time"],
] as const;

/**
 * HR → Attendance → Employee rules: per-person overtime (follow shift / always / never, daily cap), own grace time,
 * whether lates and absences cut salary, and attendance exempt. Set them for one person or many at once.
 */
export default async function EmployeeRulesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("hr.attendance");
  const sp = await searchParams;
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.employees", "edit") === "all";
  const [emps, depts, branches, shifts, policy, pay] = await Promise.all([
    db.employee.findMany({
      where: { status: { not: "left" } },
      select: {
        id: true, code: true, fullName: true, overtimeRule: true, overtimeCapMin: true, graceMin: true, lateDeduct: true, absentDeduct: true, attendanceExempt: true,
        departmentId: true, branchId: true, shiftId: true,
        department: { select: { name: true } }, designation: { select: { name: true } },
        shift: { select: { name: true, mode: true, graceMin: true, fixedOvertime: true, latesPerDay: true } },
      },
      orderBy: { fullName: "asc" },
    }),
    db.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.branch.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.shift.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    attendancePolicy(), payrollSettings(),
  ]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = emps.filter((e) =>
    (!q || e.fullName.toLowerCase().includes(q) || e.code.toLowerCase().includes(q))
    && (!sp.dept || e.departmentId === sp.dept) && (!sp.branch || e.branchId === sp.branch) && (!sp.shift || e.shiftId === sp.shift)
    && (!sp.rule
      || (sp.rule === "custom" && (e.overtimeRule || e.overtimeCapMin != null || e.graceMin != null || !e.lateDeduct || !e.absentDeduct || e.attendanceExempt))
      || (sp.rule === "ot-always" && e.overtimeRule === "always") || (sp.rule === "ot-never" && e.overtimeRule === "never")
      || (sp.rule === "no-late" && !e.lateDeduct) || (sp.rule === "no-absent" && !e.absentDeduct)
      || (sp.rule === "exempt" && e.attendanceExempt) || (sp.rule === "grace" && e.graceMin != null)));

  // This month's overtime and lates, so HR sees what a rule changes before setting it.
  const now = new Date();
  const att = await loadAttendance(list.map((e) => e.id), startOfMonth(now), now);
  const rows: RuleRow[] = list.map((e) => {
    const days = att.get(e.id) ?? [];
    const flexible = e.shift?.mode === "flexible";
    return {
      id: e.id, code: e.code, name: e.fullName, role: [e.designation?.name, e.department?.name].filter(Boolean).join(" · "),
      shift: e.shift?.name ?? "Default shift", flexible,
      shiftOvertime: flexible || !!e.shift?.fixedOvertime, shiftGrace: e.shift?.graceMin ?? 15,
      latesPerDay: flexible ? 0 : e.shift?.latesPerDay ?? pay.latesPerDay,
      overtimeRule: e.overtimeRule, overtimeCapMin: e.overtimeCapMin, graceMin: e.graceMin,
      lateDeduct: e.lateDeduct, absentDeduct: e.absentDeduct, exempt: e.attendanceExempt,
      otMonthMin: days.reduce((s, d) => s + d.overtimeMin, 0), latesMonth: days.filter((d) => d.status === "late").length,
      absentMonth: days.filter((d) => d.status === "absent").length,
    };
  });
  const custom = emps.filter((e) => e.overtimeRule || e.overtimeCapMin != null || e.graceMin != null || !e.lateDeduct || !e.absentDeduct || e.attendanceExempt).length;
  const sel = "h-9 rounded-lg border border-line bg-surface px-2.5 text-sm";

  return (
    <div>
      <PageHeader eyebrow="Attendance" title="Employee rules"
        description={`Per-person rules on top of the shift and the company policy (overtime after ${policy.overtimeAfterMin} min past the shift end). ${custom} of ${emps.length} people have their own rules.`} />
      <Card className="mb-4 p-3">
        <AutoFilterForm className="flex flex-wrap items-center gap-2">
          <input name="q" defaultValue={sp.q} placeholder="Search name or code" className={`${sel} w-56`} />
          <select name="dept" defaultValue={sp.dept ?? ""} className={sel}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <select name="branch" defaultValue={sp.branch ?? ""} className={sel}><option value="">All branches</option>{branches.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <select name="shift" defaultValue={sp.shift ?? ""} className={sel}><option value="">All shifts</option>{shifts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <select name="rule" defaultValue={sp.rule ?? ""} className={sel}>{RULE_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </AutoFilterForm>
      </Card>
      <RulesTable rows={rows} canEdit={canEdit} overtimeAfterMin={policy.overtimeAfterMin} />
    </div>
  );
}
