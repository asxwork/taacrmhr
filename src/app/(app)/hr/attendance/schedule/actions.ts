"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { attendanceEmployeeWhere, defaultShift, logAttendance } from "@/lib/attendance";
import { addDays } from "date-fns";
import { scheduleDates } from "@/lib/schedule-shared";
import { str, type FormState } from "@/lib/utils";

/** Saves the roster grid: each cell is "" (usual shift), "off" or a shift id. */
export async function saveRoster(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(user.isSuperAdmin || ["all", "branch"].includes(scopeFor(user, "hr.attendance", "edit")))) return { error: "You can't change the schedule." };
  const shifts = new Set((await db.shift.findMany({ select: { id: true } })).map((s) => s.id));
  let changed = 0;
  for (const [k, raw] of fd.entries()) {
    if (!k.startsWith("c:")) continue;
    const [, employeeId, ymd] = k.split(":");
    const value = String(raw);
    const date = new Date(`${ymd}T00:00:00`);
    if (!employeeId || Number.isNaN(date.getTime())) continue;
    const before = str(fd, `was:${employeeId}:${ymd}`);
    if (value === before) continue;
    if (!value) await db.rosterDay.deleteMany({ where: { employeeId, date } });
    else if (value === "off" || shifts.has(value)) {
      const data = { off: value === "off", shiftId: value === "off" ? null : value, start: null, end: null, note: "Scheduled by HR", createdById: user.id };
      await db.rosterDay.upsert({ where: { employeeId_date: { employeeId, date } }, update: data, create: { employeeId, date, ...data } });
    } else continue;
    await logAttendance({ employeeId, date, kind: "hr_edit", source: "manual", byId: user.id, summary: `Schedule changed: ${before || "usual shift"} → ${value || "usual shift"}` });
    changed++;
  }
  if (changed) await audit(user.id, "update", "roster", null, `Changed ${changed} schedule cell(s)`);
  revalidatePath("/hr/attendance/schedule");
  return { ok: true, message: changed ? `Saved ${changed} change${changed === 1 ? "" : "s"}.` : "Nothing changed." };
}

const canSchedule = (user: Awaited<ReturnType<typeof requireUser>>) => user.isSuperAdmin || ["all", "branch"].includes(scopeFor(user, "hr.attendance", "edit"));
/** Only people this user may schedule (their attendance scope). */
async function allowedIds(user: Awaited<ReturnType<typeof requireUser>>, ids: string[]) {
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  return (await db.employee.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } })).map((e) => e.id);
}
const ymdDate = (s: string) => new Date(`${s}T00:00:00`);

/** Scheduling → Create (3-step wizard): one shift (or day off) on the chosen days for the chosen people. */
export async function createSchedule(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canSchedule(user)) return { error: "You can't change the schedule." };
  const shift = str(fd, "shift");
  const wfh = fd.get("wfh") === "on", restDays = fd.get("rest") === "on";
  const { on, rest, error } = scheduleDates({ start: str(fd, "start"), repeat: str(fd, "repeat") || "never", until: str(fd, "until"), days: fd.getAll("days").map(Number).filter((n) => n >= 1 && n <= 7) });
  if (error) return { error };
  if (shift !== "off" && !(await db.shift.findUnique({ where: { id: shift }, select: { id: true } }))) return { error: "Pick a time slot." };
  const ids = await allowedIds(user, str(fd, "employees").split(",").filter(Boolean).slice(0, 1000));
  if (!ids.length) return { error: "Pick at least one employee." };
  const cells: { date: string; off: boolean }[] = [...on.map((d) => ({ date: d, off: shift === "off" })), ...(restDays ? rest.map((d) => ({ date: d, off: true })) : [])];
  if (cells.length * ids.length > 60000) return { error: "That is too many days × people at once. Split it up." };
  for (const employeeId of ids) {
    for (const c of cells) {
      const date = ymdDate(c.date);
      const data = { off: c.off, shiftId: c.off ? null : shift, start: null, end: null, note: !c.off && wfh ? "Work from home" : "Scheduled by HR", createdById: user.id };
      await db.rosterDay.upsert({ where: { employeeId_date: { employeeId, date } }, update: data, create: { employeeId, date, ...data } });
    }
  }
  await audit(user.id, "create", "roster", null, `Scheduled ${ids.length} people on ${on.length} day(s)${restDays && rest.length ? ` + ${rest.length} rest day(s)` : ""}`);
  revalidatePath("/hr/attendance/schedule");
  return { ok: true, message: `Saved: ${ids.length} ${ids.length === 1 ? "person" : "people"} × ${cells.length} day${cells.length === 1 ? "" : "s"}.` };
}

/** Scheduling → Delete: removes schedule changes in a date range (people go back to their usual shift). */
export async function deleteSchedule(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canSchedule(user)) return { error: "You can't change the schedule." };
  const from = ymdDate(str(fd, "from")), to = ymdDate(str(fd, "to"));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) return { error: "Pick a valid From and To." };
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  const picked = str(fd, "employees").split(",").filter(Boolean);
  const ids = picked.length ? await allowedIds(user, picked) : (await db.employee.findMany({ where: scope, select: { id: true } })).map((e) => e.id);
  const r = await db.rosterDay.deleteMany({ where: { employeeId: { in: ids }, date: { gte: from, lte: to } } });
  await audit(user.id, "delete", "roster", null, `Deleted ${r.count} schedule day(s) ${str(fd, "from")} – ${str(fd, "to")}`);
  revalidatePath("/hr/attendance/schedule");
  return { ok: true, message: r.count ? `Deleted ${r.count} scheduled day${r.count === 1 ? "" : "s"}; those people are back on their usual shift.` : "Nothing was scheduled in that range." };
}

/** Scheduling → Duplicate roster: copies one week's schedule onto the next N weeks. */
export async function duplicateRoster(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canSchedule(user)) return { error: "You can't change the schedule." };
  const monday = ymdDate(str(fd, "week"));
  const weeks = Math.max(1, Math.min(12, Number(str(fd, "weeks")) || 1));
  if (Number.isNaN(monday.getTime())) return { error: "Pick a week." };
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  const ids = (await db.employee.findMany({ where: scope, select: { id: true } })).map((e) => e.id);
  const src = await db.rosterDay.findMany({ where: { employeeId: { in: ids }, date: { gte: monday, lt: addDays(monday, 7) } } });
  if (!src.length) return { error: "This week has no schedule changes to copy." };
  for (let w = 1; w <= weeks; w++) {
    for (const r of src) {
      const date = addDays(r.date, 7 * w);
      const data = { off: r.off, shiftId: r.shiftId, start: r.start, end: r.end, note: r.note, createdById: user.id };
      await db.rosterDay.upsert({ where: { employeeId_date: { employeeId: r.employeeId, date } }, update: data, create: { employeeId: r.employeeId, date, ...data } });
    }
  }
  await audit(user.id, "create", "roster", null, `Duplicated week of ${str(fd, "week")} onto ${weeks} week(s)`);
  revalidatePath("/hr/attendance/schedule");
  return { ok: true, message: `Copied ${src.length} day${src.length === 1 ? "" : "s"} onto the next ${weeks} week${weeks === 1 ? "" : "s"}.` };
}

/** Scheduling → Apply default shifts: everyone without a shift gets the default one; optionally this week's changes are cleared. */
export async function applyDefaultShifts(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canSchedule(user)) return { error: "You can't change the schedule." };
  const def = await defaultShift();
  if (!def) return { error: "Add a shift first (Attendance → Shifts)." };
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  const r = await db.employee.updateMany({ where: { AND: [scope, { shiftId: null, status: { not: "left" } }] }, data: { shiftId: def.id } });
  let cleared = 0;
  if (fd.get("clear") === "on") {
    const monday = ymdDate(str(fd, "week"));
    if (!Number.isNaN(monday.getTime())) {
      const ids = (await db.employee.findMany({ where: scope, select: { id: true } })).map((e) => e.id);
      cleared = (await db.rosterDay.deleteMany({ where: { employeeId: { in: ids }, date: { gte: monday, lt: addDays(monday, 7) } } })).count;
    }
  }
  await audit(user.id, "update", "roster", null, `Default shift ${def.name} given to ${r.count}; cleared ${cleared} day(s)`);
  revalidatePath("/hr/attendance/schedule");
  return { ok: true, message: `${r.count} ${r.count === 1 ? "person" : "people"} put on ${def.name}${cleared ? `, ${cleared} changed day${cleared === 1 ? "" : "s"} cleared` : ""}.` };
}

/** Scheduling → Import: a CSV / Excel-saved-as-CSV with Employee code, Date, Shift (shift name, or "off"). */
export async function importRoster(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canSchedule(user)) return { error: "You can't change the schedule." };
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a CSV file." };
  if (file.size > 2_000_000) return { error: "The file is too big (2 MB max)." };
  const lines = (await file.text()).split(/\r?\n/).map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, ""))).filter((r) => r.some(Boolean));
  if (lines.length && /code/i.test(lines[0]![0] ?? "")) lines.shift();
  const scope = (await attendanceEmployeeWhere(user)) ?? { id: "none" };
  const [emps, shifts] = await Promise.all([db.employee.findMany({ where: scope, select: { id: true, code: true } }), db.shift.findMany({ select: { id: true, name: true } })]);
  const byCode = new Map(emps.map((e) => [e.code.toLowerCase(), e.id]));
  const byName = new Map(shifts.map((s) => [s.name.toLowerCase(), s.id]));
  let saved = 0; const bad: number[] = [];
  for (const [i, [code = "", ymd = "", shift = ""]] of lines.slice(0, 20000).entries()) {
    const employeeId = byCode.get(code.toLowerCase());
    const date = ymdDate(ymd);
    const off = /^(off|day off|rest)$/i.test(shift);
    const shiftId = off ? null : byName.get(shift.toLowerCase());
    if (!employeeId || Number.isNaN(date.getTime()) || (!off && !shiftId)) { bad.push(i + 2); continue; }
    const data = { off, shiftId: shiftId ?? null, start: null, end: null, note: "Imported", createdById: user.id };
    await db.rosterDay.upsert({ where: { employeeId_date: { employeeId, date } }, update: data, create: { employeeId, date, ...data } });
    saved++;
  }
  await audit(user.id, "import", "roster", null, `Imported ${saved} schedule day(s)`);
  revalidatePath("/hr/attendance/schedule");
  if (!saved) return { error: `Nothing imported. Check rows ${bad.slice(0, 8).join(", ")}: employee code, date as 2026-12-31, and a shift name or "off".` };
  return { ok: true, message: `Imported ${saved} day${saved === 1 ? "" : "s"}.${bad.length ? ` Skipped ${bad.length} row(s): ${bad.slice(0, 8).join(", ")}${bad.length > 8 ? "…" : ""}.` : ""}` };
}
