// Policy Planner → "Overtime needs HR's OK": every day, overtime the attendance shows (shifts that pay overtime, more
// than the overtime threshold past the shift end) becomes an overtime request, so HR / the manager accept or reject it.
// Payroll then pays only accepted ones. One request per person per day; nothing is made twice.
import { format, startOfDay, subDays } from "date-fns";
import { db } from "./db";
import { loadAttendance } from "./attendance";
import { attendancePolicy } from "./attendance-policy";
import { submitRequest } from "./approvals";

export async function createOvertimeRequests(day = subDays(startOfDay(new Date()), 1)) {
  if (!(await attendancePolicy()).overtimeRequests) return 0;
  const emps = await db.employee.findMany({ where: { status: { not: "left" }, shift: { fixedOvertime: true } }, select: { id: true, fullName: true, userId: true } });
  if (!emps.length) return 0;
  const att = await loadAttendance(emps.map((e) => e.id), day, day);
  const ymd = format(day, "yyyy-MM-dd");
  const admin = await db.user.findFirst({ where: { isSuperAdmin: true, active: true }, select: { id: true } });
  let made = 0;
  for (const e of emps) {
    const d = att.get(e.id)?.[0];
    if (!d || d.overtimeMin <= 0 || !d.checkOut) continue;
    const already = await db.approvalRequest.findFirst({ where: { employeeId: e.id, type: "overtime", payload: { contains: `"date":"${ymd}"` } }, select: { id: true } });
    if (already) continue;
    const requesterId = e.userId ?? admin?.id;
    if (!requesterId) continue;
    const hours = String(Math.round((d.overtimeMin / 60) * 100) / 100);
    await submitRequest({
      type: "overtime", employeeId: e.id, requesterId,
      title: `Overtime ${hours}h on ${format(day, "d MMM yyyy")} · ${e.fullName}`,
      summary: `Automatic: checked out at ${format(d.checkOut, "h:mm a")}, ${d.overtimeMin} min past the shift end.`,
      payload: { date: ymd, hours, reason: `Automatic from attendance: out at ${format(d.checkOut, "h:mm a")}`, names: {} },
    });
    made++;
  }
  return made;
}
