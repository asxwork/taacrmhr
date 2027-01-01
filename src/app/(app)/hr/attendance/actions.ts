"use server";

import { revalidatePath } from "next/cache";
import { addDays, format, startOfDay } from "date-fns";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, scopeFor, scopeMatcher } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { importDevicePunches, logAttendance, parseDeviceLog, punchLines } from "@/lib/attendance";
import { str, type FormState } from "@/lib/utils";

/** Device imports touch everyone, so they need company-wide attendance edit rights. */
async function requireAttendanceAdmin() {
  const user = await requireUser();
  if (!user.isSuperAdmin && scopeFor(user, "hr.attendance", "edit") !== "all") return null;
  return user;
}

export async function importDeviceFile(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireAttendanceAdmin();
  if (!user) return { error: "Only HR with company-wide attendance access can import device logs." };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the export file from the device." };
  if (file.size > 10_000_000) return { error: "File is larger than 10 MB." };

  const { rows, skipped } = parseDeviceLog(await file.text());
  if (!rows.length) return { error: "No punches found. Use the device's attlog (.dat) or a CSV with ID and date/time columns." };
  const res = await importDevicePunches(rows, user.id);
  await audit(user.id, "create", "attendancePunch", null, `Imported ${res.added} punch(es) from ${file.name}`);
  revalidatePath("/hr/attendance");
  const parts = [`Added ${res.added} punch(es)`, res.duplicates && `${res.duplicates} already imported`, res.future && `${res.future} with a future time skipped (check the device clock)`, skipped && `${skipped} unreadable line(s)`].filter(Boolean);
  const unknown = res.unknown.length ? ` Unknown device IDs: ${res.unknown.slice(0, 10).join(", ")}${res.unknown.length > 10 ? "…" : ""} — set them below.` : "";
  return { ok: true, message: `${parts.join(", ")}.${unknown}` };
}

export async function saveDeviceIds(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireAttendanceAdmin();
  if (!user) return { error: "Not allowed." };
  const entries = [...fd.entries()].filter(([k]) => k.startsWith("dev:")).map(([k, v]) => [k.slice(4), String(v).trim()] as const);
  const ids = entries.map(([, v]) => v).filter(Boolean);
  if (new Set(ids).size !== ids.length) return { error: "Two employees can't share the same device ID." };
  for (const [, v] of entries) {
    if (v && !/^\d{1,9}$/.test(v)) return { error: `Device IDs are numbers (got “${v}”).` };
  }
  // Clear first so swapping two IDs doesn't hit the unique constraint.
  await db.$transaction([
    db.employee.updateMany({ where: { id: { in: entries.map(([id]) => id) } }, data: { deviceUserId: null } }),
    ...entries.filter(([, v]) => v).map(([id, v]) => db.employee.update({ where: { id }, data: { deviceUserId: v } })),
  ]);
  await audit(user.id, "update", "employee", null, "Updated ZKTeco device IDs");
  revalidatePath("/hr/attendance");
  return { ok: true, message: "Device IDs saved." };
}

/** HR edit of one day: add punches and/or force a status (with a note). */
export async function saveDayOverride(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "hr.attendance", "edit")) return { error: "Not allowed." };
  const emp = await db.employee.findUnique({ where: { id: str(fd, "employeeId") } });
  if (!emp || !(await scopeMatcher(user, "hr.attendance", "edit"))({ ownerId: emp.userId, branchId: emp.branchId })) return { error: "You can't edit this employee's attendance." };
  const day = startOfDay(new Date(str(fd, "date")));
  if (Number.isNaN(day.getTime())) return { error: "Invalid date." };

  const dayPunches = () => db.attendancePunch.findMany({ where: { employeeId: emp.id, at: { gte: day, lt: addDays(day, 1) } }, orderBy: { at: "asc" }, select: { at: true, source: true } });
  const prior = await db.attendanceDay.findUnique({ where: { employeeId_date: { employeeId: emp.id, date: day } } });
  const before = `Status: ${prior?.status ?? "auto"}${prior?.note ? ` (${prior.note})` : ""}\nPunches: ${punchLines(await dayPunches())}`;

  // What HR changes: only the check-in, only the check-out, both, or just the status / note.
  const change = str(fd, "change") || "both";
  // Each time comes with its calendar date: the shift date or the day after (a check-out after midnight still
  // belongs to the shift date's attendance).
  const timeOf = (key: string) => {
    const t = str(fd, key); if (!/^\d{2}:\d{2}$/.test(t)) return undefined;
    const [h, m] = t.split(":").map(Number);
    const ymd = str(fd, `${key}Date`);
    const onDay = /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? startOfDay(new Date(`${ymd}T12:00:00`)) : day;
    const base = +onDay === +addDays(day, 1) ? addDays(day, 1) : day;
    return new Date(base.getTime() + (h! * 60 + m!) * 60_000);
  };
  const newIn = change === "in" || change === "both" ? timeOf("addIn") : undefined;
  const newOut = change === "out" || change === "both" ? timeOf("addOut") : undefined;
  if ((change === "in" && !newIn) || (change === "out" && !newOut) || (change === "both" && !newIn && !newOut)) return { error: "Enter the time to set." };
  const checkIn = newIn ?? prior?.checkIn ?? null;
  let checkOut = newOut ?? prior?.checkOut ?? null;
  // "Next day" left on by mistake: 12 pm in, 8 pm out is the same day (8 hours), never 8 pm the next day (32 hours).
  if (checkIn && checkOut && +checkOut - 86_400_000 > +checkIn) checkOut = new Date(+checkOut - 86_400_000);
  if (checkIn && checkOut && +checkOut - +checkIn > 20 * 3_600_000) return { error: "That's more than 20 hours between check-in and check-out. Check the dates." };
  if (checkIn && checkOut && checkOut <= checkIn) return { error: "Check-out must be after check-in." };
  const status = str(fd, "status") || "auto";
  const note = str(fd, "note") || null;
  if (status === "auto" && !note && !checkIn && !checkOut) await db.attendanceDay.deleteMany({ where: { employeeId: emp.id, date: day } });
  else await db.attendanceDay.upsert({ where: { employeeId_date: { employeeId: emp.id, date: day } }, update: { status, note, corrected: true, checkIn, checkOut }, create: { employeeId: emp.id, date: day, status, note, corrected: true, checkIn, checkOut } });
  const hm = (d: Date | null | undefined) => (d ? format(d, "h:mm a") : "—");

  await logAttendance({
    employeeId: emp.id, date: day, kind: "hr_edit", source: "manual", byId: user.id, before,
    after: `Status: ${status}${note ? ` (${note})` : ""}\nCheck-in ${hm(checkIn)} · check-out ${hm(checkOut)}\nPunches: ${punchLines(await dayPunches())}`,
    summary: `HR edit · status ${status}${newIn ? ` · check-in set to ${hm(newIn)}` : ""}${newOut ? ` · check-out set to ${hm(newOut)}` : ""}${note ? ` · "${note}"` : ""}`,
  });
  await audit(user.id, "update", "attendance", emp.id, `Edited attendance for ${emp.fullName} on ${day.toDateString()}`);
  revalidatePath("/hr/attendance");
  return { ok: true, message: "Saved." };
}

// ─── Deleting attendance records: Super Admin only, always logged ─────────────

/** Removes one punch (machine, web or manual). Kept in the attendance log with who deleted it. */
export async function deletePunch(fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return;
  const punch = await db.attendancePunch.findUnique({ where: { id: str(fd, "id") }, include: { employee: { select: { fullName: true } } } });
  if (!punch) return;
  await db.attendancePunch.delete({ where: { id: punch.id } });
  await logAttendance({
    employeeId: punch.employeeId, date: startOfDay(punch.at), kind: "delete", source: punch.source, byId: user.id,
    summary: `Deleted ${punch.source} punch at ${format(punch.at, "h:mm a")}`,
    before: punchLines([punch]),
  });
  await audit(user.id, "delete", "attendancePunch", punch.id, `Deleted a ${punch.source} punch for ${punch.employee.fullName} (${punch.at.toISOString()})`);
  revalidatePath("/hr/attendance/logs");
  revalidatePath("/hr/attendance");
}

/**
 * HR edits a punch time. The original (what the machine recorded) is saved in PunchOriginal — kept for good, never
 * shown in attendance — and the punch itself takes the corrected time. The change log records who, when and why.
 */
export async function editPunch(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "hr.attendance", "edit")) return { error: "You can't edit attendance." };
  const punch = await db.attendancePunch.findUnique({ where: { id: str(fd, "id") }, include: { employee: { select: { fullName: true, userId: true, branchId: true } } } });
  if (!punch) return { error: "Punch not found." };
  if (!(await scopeMatcher(user, "hr.attendance", "edit"))({ ownerId: punch.employee.userId, branchId: punch.employee.branchId })) return { error: "This employee isn't in your HR scope." };
  const newAt = new Date(str(fd, "at"));
  const note = str(fd, "note").slice(0, 300);
  if (Number.isNaN(newAt.getTime())) return { error: "Enter the corrected date and time." };
  if (!note) return { error: "Write why it's being changed." };
  if (newAt.getTime() > Date.now() + 5 * 60_000) return { error: "The time can't be in the future." };
  if (+newAt === +punch.at) return { error: "That's the same time." };
  if (await db.attendancePunch.findUnique({ where: { employeeId_at: { employeeId: punch.employeeId, at: newAt } } })) return { error: "There's already a punch at that exact time." };
  await db.punchOriginal.create({ data: { punchId: punch.id, employeeId: punch.employeeId, at: punch.at, source: punch.source, newAt, note, editedById: user.id } });
  await db.attendancePunch.update({ where: { id: punch.id }, data: { at: newAt, source: "hr_edit" } });
  await logAttendance({
    employeeId: punch.employeeId, date: startOfDay(newAt), kind: "hr_edit", source: punch.source, byId: user.id,
    summary: `Punch changed to ${format(newAt, "h:mm a, d MMM")}: ${note}`,
    after: `${format(newAt, "h:mm a")} (edited)`,
  });
  await audit(user.id, "update", "attendancePunch", punch.id, `Edited a punch for ${punch.employee.fullName}: ${note}`);
  revalidatePath("/hr/attendance/logs");
  revalidatePath("/hr/attendance");
  return { ok: true, message: "Punch updated. The machine's original time is kept on record." };
}

/** Removes an attendance log entry. Recorded in the audit log, so even this leaves a trace. */
export async function deleteAttendanceLog(fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return;
  const entry = await db.attendanceLog.findUnique({ where: { id: str(fd, "id") } });
  if (!entry) return;
  await db.attendanceLog.delete({ where: { id: entry.id } });
  await audit(user.id, "delete", "attendanceLog", entry.id, `Deleted attendance log entry: ${entry.summary} (by ${entry.byName ?? "—"}, ${entry.createdAt.toISOString()})`);
  revalidatePath("/hr/attendance/logs");
}

/**
 * Attendance → Refresh: read new punches from every direct-connection machine now (Cloud-push machines send by
 * themselves). Then attendance is worked out again from the punches.
 */
export async function fetchLogsNow(_: FormState, _fd: FormData): Promise<FormState> {
  const user = await requireAttendanceAdmin();
  if (!user) return { error: "Only HR with company-wide attendance access can fetch machine logs." };
  const ms = await db.attendanceMachine.findMany({ where: { mode: "pull", status: "approved" }, select: { id: true, name: true, serial: true } });
  const push = await db.attendanceMachine.findMany({ where: { mode: { not: "pull" }, status: "approved" }, select: { lastSeenAt: true } });
  if (!ms.length && !push.length) return { error: "No attendance machines are set up yet (Attendance → Machines)." };
  const { syncPullMachine } = await import("@/lib/attendance-machine");
  let added = 0; const failed: string[] = [];
  for (const m of ms) {
    const r = await syncPullMachine(m.id, "manual");
    if ("error" in r) failed.push(`${m.name ?? m.serial}: ${r.error}`); else added += r.added;
  }
  revalidatePath("/hr/attendance", "layout");
  const pushNote = push.length ? ` ${push.length} machine(s) send punches by themselves${push[0]?.lastSeenAt ? `, last at ${format(push.reduce((a, p) => (p.lastSeenAt && p.lastSeenAt > a ? p.lastSeenAt : a), new Date(0)), "d MMM HH:mm")}` : ""}.` : "";
  if (failed.length && !added) return { error: `${failed.join(" · ")}${pushNote}` };
  return { ok: true, message: `${ms.length ? `Fetched ${ms.length} machine(s): ${added} new punch(es).` : "Nothing to fetch directly."}${pushNote}${failed.length ? ` Couldn't reach: ${failed.join(" · ")}` : ""}` };
}

/**
 * Attendance → Calculate (ResourceInn's "Calculate attendance"): for a date range, bring every machine punch of the
 * mapped people into attendance again (picks up people mapped later or punches that were missed), then the days are
 * worked out again from punches, shifts, leave and holidays. Hand-edited days stay as HR set them.
 */
export async function calculateAttendance(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireAttendanceAdmin();
  if (!user) return { error: "Only HR with company-wide attendance access can recalculate attendance." };
  const from = startOfDay(new Date(`${str(fd, "from")}T00:00:00`)), to = startOfDay(new Date(`${str(fd, "to")}T00:00:00`));
  if (Number.isNaN(+from) || Number.isNaN(+to) || to < from) return { error: "Pick a start and end date (end on or after start)." };
  if ((+to - +from) / 86_400_000 > 92) return { error: "Calculate up to 3 months at a time." };
  const empIds = fd.get("all") === "on" ? null : fd.getAll("employee").map(String).filter(Boolean);
  if (empIds && !empIds.length) return { error: "Tick “For all employees” or choose people." };
  const mapped = await db.machineUser.findMany({ where: { employeeId: empIds ? { in: empIds } : { not: null } }, select: { machineId: true, deviceUserId: true } });
  const byMachine = new Map<string, string[]>();
  for (const m of mapped) byMachine.set(m.machineId, [...(byMachine.get(m.machineId) ?? []), m.deviceUserId]);
  let added = 0, read = 0;
  for (const [machineId, ids] of byMachine) {
    const logs = await db.machineLog.findMany({ where: { machineId, deviceUserId: { in: ids }, at: { gte: from, lt: addDays(to, 2) } }, select: { deviceUserId: true, at: true } });
    read += logs.length;
    if (logs.length) added += (await importDevicePunches(logs, null, { log: false, machineId })).added;
  }
  await audit(user.id, "update", "attendance", null, `Calculated attendance ${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}${empIds ? ` for ${empIds.length} people` : " for everyone"}: ${added} punch(es) added`);
  revalidatePath("/hr/attendance", "layout");
  return { ok: true, message: `Calculated ${format(from, "d MMM")} – ${format(to, "d MMM")}: ${read} machine punch(es) checked, ${added} new brought in. Days are worked out again from punches, shifts, leave and holidays.` };
}
