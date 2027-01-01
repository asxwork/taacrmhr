import { addDays, differenceInMinutes, eachDayOfInterval, format, getISODay, isSameDay, startOfDay } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { scopeWhere } from "./permissions";
import type { SessionUser } from "./auth";
import type { Action } from "./rbac";
import type { DayStatus } from "./attendance-shared";
import { attendancePolicy } from "./attendance-policy";

export * from "./attendance-shared";

// Attendance is evaluated on demand from raw punches (web check-ins, ZKTeco imports, approved corrections),
// the employee's shift, holidays and approved leave. AttendanceDay rows only store HR overrides.
// All dates are in company local time (see instrumentation.ts).

type ShiftLike = { start: string; end: string; graceMin: number; halfDayMin: number; workDays: string; mode?: string | null; fixedOvertime?: boolean | null; needMin?: number | null };
const FALLBACK_SHIFT: ShiftLike = { start: "09:00", end: "18:00", graceMin: 15, halfDayMin: 240, workDays: "1,2,3,4,5,6" };
const OVERTIME_AFTER_MIN = 30;
/** A check-out up to this long after the shift's end still belongs to that day, even past midnight (ResourceInn's
 *  punch window: a 3–9 pm shift checked out at 12:27 am is the day before's check-out, not a new day). */
const AFTER_END_MIN = 300;
/** Punches before this hour, after a day with daytime punches, belong to that day's shift. */
const EARLY_HOURS_END = 6;
/** A punch with the machine's In/Out button when known. */
export type PunchLike = Date | { at: Date; kind?: string | null };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const at = (day: Date, minutes: number) => new Date(startOfDay(day).getTime() + minutes * 60_000);
/** A shift ending after midnight, e.g. 10:00 to 03:00. */
const isOvernight = (s: { start: string; end: string }) => toMin(s.end) <= toMin(s.start);
export const isWorkDay = (shift: ShiftLike, day: Date) => shift.workDays.split(",").map(Number).includes(getISODay(day));

export type DayResult = {
  date: Date; status: DayStatus; checkIn: Date | null; checkOut: Date | null;
  workedMin: number; lateMin: number; earlyMin: number; overtimeMin: number; note: string | null; overridden: boolean;
  /** Set by loadAttendance for attendance-exempt employees. */
  exempt?: boolean;
  /** Minutes on break (Break Out → Back), already taken off workedMin. */
  breakMin?: number;
  /** Time actually spent between first in and last out (minus breaks). Fixed shifts count only the part inside the shift
   *  in workedMin, so this can be more than workedMin. */
  stayMin?: number;
};

/** The single source of truth for what a day counts as. */
export function evaluateDay(input: {
  date: Date; shift: ShiftLike | null; punches: PunchLike[]; holiday?: string | null; leave?: { halfDay: boolean; type: string } | null;
  override?: { status: string; note: string | null; checkIn?: Date | null; checkOut?: Date | null; workedMin?: number; lateMin?: number; earlyMin?: number; overtimeMin?: number; corrected?: boolean } | null; now?: Date;
  /** Policy Planner rules (lib/attendance-policy.ts); defaults when left out. */
  policy?: { absentUnderMin: number; overtimeAfterMin: number; halfLateMin?: number; halfEarlyMin?: number };
  /** Minutes on break that day. */
  breakMin?: number;
}): DayResult {
  const shift = input.shift ?? FALLBACK_SHIFT;
  const now = input.now ?? new Date();
  const day = startOfDay(input.date);
  const raw = input.punches.map((p) => (p instanceof Date ? { at: p, kind: null as string | null } : { at: p.at, kind: p.kind ?? null })).sort((a, b) => +a.at - +b.at);
  const punches = raw.map((p) => p.at);
  // Punches with the machine's In/Out button are read like ResourceInn does: the first In is the check-in, the last
  // Out after it the check-out. Only Outs = check-in missing; only Ins = check-out missing.
  const typed = raw.some((p) => p.kind);
  // HR set the check-in and / or check-out (status left on Automatic): those times replace the first / last punch,
  // and the day is worked out from them like any other.
  const hr = input.override && input.override.status === "auto" && input.override.corrected !== false && (input.override.checkIn || input.override.checkOut) ? input.override : null;
  // One punch only, after the middle of the shift (e.g. 8:40 pm on 11–8): that's a check-out with the check-in
  // forgotten — not a very late check-in.
  const midShift = at(day, (toMin(shift.start) + toMin(shift.end) + (isOvernight(shift) ? 1440 : 0)) / 2);
  const onlyOut = !typed && !hr?.checkIn && punches.length === 1 && +punches[0]! >= +midShift;
  const checkIn = hr?.checkIn ?? (typed ? raw.find((p) => p.kind !== "out")?.at ?? null : onlyOut ? null : punches[0] ?? null);
  const lastPunch = punches.length ? punches.at(-1)! : null;
  let checkOut = hr?.checkOut ?? (typed
    // (an Out within a minute of the In is a double tap, not a check-out)
    ? [...raw].reverse().find((p) => p.kind !== "in" && (!checkIn || +p.at - +checkIn >= 60_000))?.at ?? null
    : onlyOut ? punches[0]! : lastPunch && checkIn && +lastPunch > +checkIn && (punches.length > 1 || hr?.checkIn) ? lastPunch : null);
  // A check-out saved on the next day by mistake (HR set 8 pm but left "next day" on: 12 pm → 8 pm next day = 32h).
  // If the same clock time on the day itself is already after the check-in, that's the real check-out.
  if (checkIn && checkOut && +checkOut - 86_400_000 > +checkIn) checkOut = new Date(+checkOut - 86_400_000 * Math.floor((+checkOut - +checkIn) / 86_400_000));
  const breakMin = input.breakMin ?? 0;
  const workedMin = checkIn && checkOut ? Math.max(0, differenceInMinutes(checkOut, checkIn) - breakMin) : 0;
  const base = { date: day, checkIn, checkOut, workedMin, lateMin: 0, earlyMin: 0, overtimeMin: 0, note: input.override?.note ?? null, overridden: false, ...(breakMin ? { breakMin } : {}) };

  // A day imported from the old HR system (not an HR edit) that says absent / no check-out gives way to real punches:
  // people mapped only in AMS were "absent" there, but the machine has their punches.
  // A full day on the machine (in and out) also wins over an imported day: the import can be a snapshot taken mid-day.
  const o0 = input.override;
  const importedNoShow = !!o0 && o0.corrected === false && (
    (!o0.checkIn && ["absent", "missing"].includes(o0.status) && punches.length > 0) ||
    (["present", "late", "half", "absent", "missing", "auto"].includes(o0.status) && punches.length > 1));
  if (input.override && input.override.status !== "auto" && !importedNoShow) {
    // Days imported from the old HR system keep their reported times and minutes.
    const o = input.override;
    return { ...base, ...(o.checkIn && { checkIn: o.checkIn, checkOut: o.checkOut ?? null, workedMin: o.workedMin ?? 0, lateMin: o.lateMin ?? 0, earlyMin: o.earlyMin ?? 0, overtimeMin: o.overtimeMin ?? 0 }), status: o.status as DayStatus, overridden: true };
  }

  const start = at(day, toMin(shift.start));
  const endMin = toMin(shift.end) + (isOvernight(shift) ? 1440 : 0);
  const end = at(day, endMin);
  const offDay = !!input.holiday || !isWorkDay(shift, day);

  if (!checkIn && checkOut) {
    // Only a check-out: the check-in is missing (HR can add it, or the person requests a correction).
    if (input.leave) return { ...base, status: "leave", note: base.note ?? `${input.leave.type}${input.leave.halfDay ? " (half day)" : ""}` };
    return { ...base, status: offDay ? "present" : "missing", note: base.note ?? `Check-in missing — only a check-out at ${format(checkOut, "h:mm a")}` };
  }
  if (!checkIn) {
    if (input.leave) return { ...base, status: "leave", note: base.note ?? `${input.leave.type}${input.leave.halfDay ? " (half day)" : ""}` };
    if (input.holiday) return { ...base, status: "holiday", note: input.holiday };
    if (offDay) return { ...base, status: "weekend" };
    return { ...base, status: day > now || (isSameDay(day, now) && now < end) ? "upcoming" : "absent" };
  }

  // Worked on a holiday / off day: present, all time counts as overtime.
  if (offDay) return { ...base, status: checkOut || !isSameDay(day, now) ? "present" : "present", overtimeMin: workedMin, note: base.note ?? input.holiday ?? "Worked on off day" };

  // Flexible hours: no start time. Only the hours worked count against the shift length (12:30–21:30 = a full 9h day).
  if (shift.mode === "flexible") {
    if (!checkOut) return { ...base, status: isSameDay(day, now) ? "present" : "missing" };
    const need = shift.needMin || endMin - toMin(shift.start);
    const extra = workedMin - need;
    const overtimeMin = extra > (input.policy?.overtimeAfterMin ?? OVERTIME_AFTER_MIN) ? extra : 0;
    if (input.policy?.absentUnderMin && workedMin < input.policy.absentUnderMin && !input.leave) return { ...base, status: "absent", note: base.note ?? "Too short to count (attendance policy)" };
    // Never late, early-left or a half day (owner, Dec 2026 — like ResourceInn): a short day is present, and the
    // hours short show in the note and in Short time on the summary. Only a half-day leave makes it a half day.
    const half = !!input.leave?.halfDay;
    return { ...base, overtimeMin, status: half ? "half" : "present", note: base.note ?? (workedMin < need ? `Flexible: ${Math.round(((need - workedMin) / 60) * 10) / 10}h short` : null) };
  }

  // Compared to the minute, like the machine shows it: 11:15:40 with 15 minutes' grace is on time.
  const inMin = Math.floor((checkIn.getTime() - day.getTime()) / 60_000);
  const lateMin = inMin > toMin(shift.start) + shift.graceMin ? differenceInMinutes(checkIn, start) : 0;
  if (!checkOut) {
    return { ...base, lateMin, status: isSameDay(day, now) ? (lateMin ? "late" : "present") : "missing" };
  }
  const earlyMin = checkOut < at(day, endMin - shift.graceMin) ? differenceInMinutes(end, checkOut) : 0;
  // Fixed time: only the hours inside the shift count. Coming early or staying late adds nothing (unless the shift pays
  // overtime), e.g. shift 11:00–20:00, in 10:30 out 21:15 = 9h counted.
  const inside = Math.max(0, differenceInMinutes(checkOut < end ? checkOut : end, checkIn > start ? checkIn : start) - breakMin);
  const after = differenceInMinutes(checkOut, end);
  const overtimeMin = shift.fixedOvertime && after > (input.policy?.overtimeAfterMin ?? OVERTIME_AFTER_MIN) ? after : 0;
  const counted = { workedMin: inside, stayMin: workedMin };
  if (input.policy?.absentUnderMin && inside < input.policy.absentUnderMin && !input.leave) return { ...base, ...counted, lateMin, earlyMin, status: "absent", note: base.note ?? "Too short to count (attendance policy)" };
  // Policy Planner: coming in N hours late or leaving N hours early makes it a half day (instead of a late).
  const bigLate = !!input.policy?.halfLateMin && lateMin >= input.policy.halfLateMin;
  // Counted to the minute, like check-in: shift ends 20:00, rule 3 h → out 17:01 is a full day, 17:00 or 16:59 a half day.
  const earlyToMinute = endMin - Math.floor((checkOut.getTime() - day.getTime()) / 60_000);
  const bigEarly = !!input.policy?.halfEarlyMin && earlyToMinute >= input.policy.halfEarlyMin;
  const half = inside < shift.halfDayMin || input.leave?.halfDay || bigLate || bigEarly;
  return { ...base, ...counted, lateMin, earlyMin, overtimeMin, status: half ? "half" : lateMin ? "late" : "present" };
}

/** Attendance for many employees over a date range, evaluated in memory from bulk queries. */
export async function loadAttendance(employeeIds: string[], from: Date, to: Date) {
  const start = startOfDay(from);
  const endExcl = addDays(startOfDay(to), 1);
  const [emps, punches, leaves, holidays, overrides, defShift, roster, shifts, policy, breaks] = await Promise.all([
    db.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, branchId: true, joiningDate: true, leftAt: true, shift: true, attendanceExempt: true, overtimeRule: true, overtimeCapMin: true, graceMin: true } }),
    db.attendancePunch.findMany({ where: { employeeId: { in: employeeIds }, at: { gte: addDays(start, -1), lt: addDays(endExcl, 1) } }, select: { employeeId: true, at: true, kind: true } }),
    db.leaveRequest.findMany({ where: { employeeId: { in: employeeIds }, status: "approved", from: { lt: endExcl }, to: { gte: start } }, include: { type: { select: { name: true } } } }),
    db.holiday.findMany({ where: { date: { gte: start, lt: endExcl } } }),
    db.attendanceDay.findMany({ where: { employeeId: { in: employeeIds }, date: { gte: start, lt: endExcl } } }),
    defaultShift(),
    db.rosterDay.findMany({ where: { employeeId: { in: employeeIds }, date: { gte: start, lt: endExcl } } }),
    db.shift.findMany(),
    attendancePolicy(),
    db.attendanceBreak.findMany({ where: { employeeId: { in: employeeIds }, start: { gte: start, lt: endExcl } }, select: { employeeId: true, start: true, end: true } }),
  ]);
  const days = eachDayOfInterval({ start, end: startOfDay(to) });
  // Index everything by employee and calendar day once, so each day is a lookup rather than a scan
  // (with hundreds of staff over a year, scanning made the dashboard and month view take seconds).
  const dk = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const ek = (employeeId: string, d: Date) => `${employeeId}|${dk(d)}`;
  const rosterBy = new Map(roster.map((r) => [ek(r.employeeId, r.date), r]));
  const overrideBy = new Map(overrides.map((o) => [ek(o.employeeId, o.date), o]));
  const holidaysBy = new Map<number, typeof holidays>();
  for (const h of holidays) { const k = dk(h.date); holidaysBy.set(k, [...(holidaysBy.get(k) ?? []), h]); }
  const leavesBy = new Map<string, typeof leaves>();
  for (const l of leaves) leavesBy.set(l.employeeId, [...(leavesBy.get(l.employeeId) ?? []), l]);
  const shiftsById = new Map(shifts.map((x) => [x.id, x]));
  /** The shift for one day: the roster (Scheduling) wins over the employee's usual shift. */
  const shiftOn = (employeeId: string, usual: ShiftLike | null, d: Date): ShiftLike | null => {
    const r = rosterBy.get(ek(employeeId, d));
    if (!r) return usual;
    const base = usual ?? FALLBACK_SHIFT;
    if (r.off) return { ...base, workDays: "" };
    const s = r.shiftId ? shiftsById.get(r.shiftId) : null;
    if (s) return { ...s, workDays: "1,2,3,4,5,6,7" };
    if (r.start && r.end) return { ...base, start: r.start, end: r.end, workDays: "1,2,3,4,5,6,7" };
    return usual;
  };
  // A punch in the small hours after an overnight shift belongs to the day that shift started; so does a check-out
  // within AFTER_END_MIN of a day shift's end that falls past midnight (3–9 pm shift, out at 12:27 am).
  const usualShift = new Map(emps.map((e) => [e.id, e.shift ?? defShift]));
  const punchesBy = new Map<string, { at: Date; kind: string | null }[]>();
  // Days someone punched in the daytime (6 am or later): a punch in the small hours after one of those days is the
  // check-out of that shift (28 Dec shift, out at 12:44 am on 29 Dec = 28 Dec), whatever the shift or button.
  const dayPunched = new Set(punches.filter((p) => p.at.getHours() >= EARLY_HOURS_END).map((p) => ek(p.employeeId, p.at)));
  for (const p of punches) {
    const prev = addDays(startOfDay(p.at), -1);
    const s = shiftOn(p.employeeId, usualShift.get(p.employeeId) ?? null, prev);
    const minutes = p.at.getHours() * 60 + p.at.getMinutes();
    const own = shiftOn(p.employeeId, usualShift.get(p.employeeId) ?? null, p.at);
    // Not if today's own shift starts in the small hours (an early shift's check-in is today's).
    const ownStartsEarly = !!own && own.mode !== "flexible" && !isOvernight(own) && toMin(own.start) - 120 <= minutes;
    const smallHours = p.at.getHours() < EARLY_HOURS_END && !ownStartsEarly && dayPunched.has(ek(p.employeeId, prev));
    const toPrev = smallHours || (!!s && (isOvernight(s) ? minutes < (toMin(s.end) + toMin(s.start)) / 2 : p.kind !== "in" && minutes <= toMin(s.end) + AFTER_END_MIN - 1440));
    const k = ek(p.employeeId, toPrev ? prev : p.at);
    const list = punchesBy.get(k);
    // Pressed "In" by mistake at the end of a shift: it's still that shift's check-out.
    const kind = toPrev && p.kind === "in" ? "out" : p.kind;
    if (list) list.push({ at: p.at, kind }); else punchesBy.set(k, [{ at: p.at, kind }]);
  }
  const now = new Date();
  // Break minutes per employee per day (a break still open counts up to now).
  const breakBy = new Map<string, number>();
  for (const b of breaks) {
    const k = ek(b.employeeId, b.start);
    breakBy.set(k, (breakBy.get(k) ?? 0) + Math.max(0, differenceInMinutes(b.end ?? now, b.start)));
  }
  // Overtime HR approved on a request counts on that day (owner, Dec 2026), at least the hours approved.
  const otReqs = await db.approvalRequest.findMany({ where: { employeeId: { in: employeeIds }, type: "overtime", status: "approved", createdAt: { gte: addDays(start, -10) } }, select: { employeeId: true, payload: true } });
  const approvedOt = new Map<string, number>();
  for (const r of otReqs) {
    try {
      const p = JSON.parse(r.payload) as { date?: string; hours?: string };
      const d = p.date ? new Date(`${p.date}T00:00:00`) : null;
      if (d && d >= start && d < endExcl) approvedOt.set(ek(r.employeeId, d), (approvedOt.get(ek(r.employeeId, d)) ?? 0) + (Math.round(Number(p.hours) * 60) || 0));
    } catch {}
  }
  const out = new Map<string, DayResult[]>();
  for (const e of emps) {
    const myLeaves = leavesBy.get(e.id) ?? [];
    out.set(e.id, days
      .filter((d) => d >= startOfDay(e.joiningDate) && (!e.leftAt || d <= startOfDay(e.leftAt)))
      .map((d) => {
        const leave = myLeaves.find((l) => startOfDay(l.from) <= d && startOfDay(l.to) >= d);
        const holiday = holidaysBy.get(dk(d))?.find((h) => !h.branchId || h.branchId === e.branchId);
        const override = overrideBy.get(ek(e.id, d));
        const baseShift = shiftOn(e.id, e.shift ?? defShift, d);
        // Employee rules: own grace minutes, and overtime always / never whatever the shift says.
        const dayShift = baseShift && (e.graceMin != null || e.overtimeRule === "always")
          ? { ...baseShift, ...(e.graceMin != null && { graceMin: e.graceMin }), ...(e.overtimeRule === "always" && { fixedOvertime: true }) } : baseShift;
        const r0 = evaluateDay({
          date: d, shift: dayShift, now, punches: punchesBy.get(ek(e.id, d)) ?? [],
          holiday: holiday?.name ?? null, leave: leave ? { halfDay: leave.halfDay, type: leave.type.name } : null,
          override, policy, breakMin: breakBy.get(ek(e.id, d)),
        });
        const r1 = e.overtimeRule === "never" ? { ...r0, overtimeMin: 0 }
          : e.overtimeCapMin != null && r0.overtimeMin > e.overtimeCapMin ? { ...r0, overtimeMin: e.overtimeCapMin } : r0;
        const okOt = approvedOt.get(ek(e.id, d)) ?? 0;
        const r = okOt > r1.overtimeMin ? { ...r1, overtimeMin: okOt, note: r1.note ?? `Overtime approved: ${Math.round((okOt / 60) * 100) / 100}h` } : r1;
        // Flexible hours have no start time: never late or early-left, even on a day imported from the old system.
        return dayShift?.mode === "flexible" && (r.lateMin || r.earlyMin || r.status === "late") ? { ...r, lateMin: 0, earlyMin: 0, status: r.status === "late" ? "present" as const : r.status } : r;
      })
      // Policy Planner: a forgotten check-out can count as a half day or an absence instead of present.
      .map((r) => (r.status === "missing" && policy.missingAs !== "present" ? { ...r, status: policy.missingAs, note: r.note ?? "No check-out (attendance policy)" } : r))
      // Attendance-exempt staff (Employment Info) are never absent, late or short on a work day.
      .map((r) => (!e.attendanceExempt ? r : ["absent", "late", "half", "missing"].includes(r.status)
        ? { ...r, status: "present" as const, lateMin: 0, earlyMin: 0, note: r.note ?? "Attendance exempt", exempt: true } : { ...r, exempt: true })));
  }
  return out;
}

/**
 * Attendance drill-down categories (HR dashboard tiles and the ?status= filter on daily attendance).
 * One definition, so a tile's count always matches the list it opens.
 */
export const ATTENDANCE_DRILL = [
  { key: "exempt", label: "Attendance exempt", tone: "gold", test: (d: DayResult) => !!d.exempt },
  { key: "planned", label: "Planned shifts", tone: "navy", test: (d: DayResult) => !["weekend", "holiday"].includes(d.status) },
  { key: "pending", label: "Upcoming shifts", tone: "sky", test: (d: DayResult) => d.status === "upcoming" },
  { key: "present", label: "Presents", tone: "green", test: (d: DayResult) => ["present", "late", "half", "missing"].includes(d.status) },
  { key: "absent", label: "Absents", tone: "red", test: (d: DayResult) => d.status === "absent" },
  { key: "holiday", label: "Holiday", tone: "teal", test: (d: DayResult) => d.status === "holiday" },
  { key: "leave", label: "Leaves", tone: "blue", test: (d: DayResult) => d.status === "leave" },
  { key: "off", label: "Days off", tone: "slate", test: (d: DayResult) => d.status === "weekend" },
  { key: "wfh", label: "WFH", tone: "violet", test: (d: DayResult) => !!d.note?.startsWith("Work from home") },
  { key: "early", label: "Early left", tone: "orange", test: (d: DayResult) => d.earlyMin > 0 },
  { key: "travel", label: "Travel", tone: "fuchsia", test: (d: DayResult) => !!d.note?.startsWith("Travel") || !!d.note?.startsWith("Official duty") },
  { key: "late", label: "Late arrivals", tone: "amber", test: (d: DayResult) => d.status === "late" && d.lateMin > 0 },
  { key: "missing", label: "No check-out", tone: "orange", test: (d: DayResult) => d.status === "missing" },
  { key: "half", label: "Half day", tone: "fuchsia", test: (d: DayResult) => d.status === "half" },
] as const;
export type DrillKey = (typeof ATTENDANCE_DRILL)[number]["key"];

export function summarize(days: DayResult[]) {
  const count = (s: DayStatus) => days.filter((d) => d.status === s).length;
  return {
    present: count("present") + count("late"), late: count("late"), half: count("half"), absent: count("absent"),
    missing: count("missing"), leave: count("leave"), holiday: count("holiday"), weekend: count("weekend"),
    workedMin: days.reduce((s, d) => s + d.workedMin, 0), overtimeMin: days.reduce((s, d) => s + d.overtimeMin, 0),
    lateMin: days.reduce((s, d) => s + d.lateMin, 0),
  };
}

export async function defaultShift() {
  return (await db.shift.findFirst({ where: { isDefault: true } })) ?? (await db.shift.findFirst());
}

/** Employees whose attendance the user may see/act on (hr.attendance scope; owner = linked login). */
export async function attendanceEmployeeWhere(user: SessionUser, action: Action = "view"): Promise<Prisma.EmployeeWhereInput | null> {
  return scopeWhere(user, "hr.attendance", action, { owner: "userId", branch: "branchId" }) as Promise<Prisma.EmployeeWhereInput | null>;
}

// ─── Geo-fence ───────────────────────────────────────────────

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Selfie at web check-in: off | optional | required. */
export async function selfieMode(): Promise<"off" | "optional" | "required"> {
  const v = (await db.setting.findUnique({ where: { key: "attendance.selfie" } }))?.value;
  return v === "optional" || v === "required" ? v : "off";
}

/** Office internet rule (HR Settings → Shifts): web check-in only from these addresses, except on exempt days. */
export type IpRule = { mode: "off" | "enforce"; ips: string[]; exemptDays: number[]; oneUserPerDevice: boolean };
export async function ipRule(): Promise<IpRule> {
  const v = (await db.setting.findUnique({ where: { key: "attendance.ipRule" } }))?.value;
  try { const j = JSON.parse(v ?? "{}"); return { mode: j.mode === "enforce" ? "enforce" : "off", ips: Array.isArray(j.ips) ? j.ips.map(String) : [], exemptDays: Array.isArray(j.exemptDays) ? j.exemptDays.map(Number) : [], oneUserPerDevice: !!j.oneUserPerDevice }; } catch { return { mode: "off", ips: [], exemptDays: [], oneUserPerDevice: false }; }
}
/** "39.45.12.7" matches "39.45.12.7", "39.45.12." (a range by prefix) or "39.45.12.0/24". */
export function ipAllowed(ip: string, list: string[]) {
  const toNum = (a: string) => a.split(".").reduce((n, p) => n * 256 + Number(p), 0);
  return list.some((rule) => {
    const r = rule.trim();
    if (!r) return false;
    if (r.includes("/")) { const [base, bits] = r.split("/"); const b = Number(bits); if (!/^\d+\.\d+\.\d+\.\d+$/.test(base!) || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false; const mask = b === 0 ? 0 : (~0 << (32 - b)) >>> 0; return ((toNum(base!) & mask) >>> 0) === ((toNum(ip) & mask) >>> 0); }
    return r.endsWith(".") || r.endsWith(":") ? ip.startsWith(r) : ip === r;
  });
}

export async function geofenceMode(): Promise<"off" | "warn" | "enforce"> {
  const v = (await db.setting.findUnique({ where: { key: "attendance.geofence" } }))?.value;
  return v === "enforce" || v === "off" ? v : "warn";
}

// ─── ZKTeco import ───────────────────────────────────────────

export type DevicePunch = { deviceUserId: string; at: Date; kind?: "in" | "out" | null };

/**
 * Reads a ZKTeco K40 export:
 *  - USB "attlog" (.dat/.txt): `  12\t2026-10-24 09:02:11\t1\t0\t1\t0` (user id, timestamp, then status columns)
 *  - ZKTime / Excel CSV: a header row with an ID column (AC-No, User ID, Enroll No…) and either a combined
 *    date-time column or separate Date and Time columns. Device times are company local time.
 */
export function parseDeviceLog(text: string): { rows: DevicePunch[]; skipped: number } {
  const rows: DevicePunch[] = [];
  let skipped = 0;
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const parseStamp = (s: string) => {
    const m = s.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/) ?? s.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    const [y, mo, d] = m[1]!.length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]]; // dd/mm/yyyy when the year is last
    const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(m[4]), Number(m[5]), Number(m[6] ?? 0));
    return Number.isNaN(dt.getTime()) ? null : dt;
  };

  const attlog = /^\s*\d+\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/;
  if (lines.some((l) => attlog.test(l))) {
    for (const l of lines) {
      const m = l.match(/^\s*(\d+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\s+(\d+)\s+(\d+))?/);
      const dt = m ? parseStamp(m[2]!) : null;
      // Columns after the time: verify mode, then the In/Out button (0 in, 1 out, 4/5 overtime in/out).
      const st = m?.[4] != null ? Number(m[4]) : null;
      if (m && dt) rows.push({ deviceUserId: m[1]!, at: dt, kind: st === 0 || st === 4 ? "in" : st === 1 || st === 5 ? "out" : null });
      else skipped++;
    }
    return { rows, skipped };
  }

  const split = (l: string) => (l.includes("\t") ? l.split("\t") : l.split(",")).map((c) => c.trim().replace(/^"|"$/g, ""));
  const header = split(lines[0] ?? "").map((h) => h.toLowerCase());
  const find = (...names: string[]) => header.findIndex((h) => names.some((n) => h === n || h.includes(n)));
  const idCol = find("ac-no", "ac no", "user id", "userid", "enroll", "emp no", "no.", "id");
  const dtCol = find("date time", "datetime", "check time", "checktime", "punch time", "time");
  const dateCol = header.findIndex((h) => h === "date");
  const kindCol = header.findIndex((h) => /^(state|status|punch type|punch state|type|check type|in\/out)$/.test(h));
  const kindIn = (v: string | undefined) => { const t = (v ?? "").toLowerCase(); return /out/.test(t) ? "out" as const : /in\b|^c\/in|check ?in|^i$|^0$/.test(t) ? "in" as const : t === "1" || t === "o" ? "out" as const : null; };
  const timeCol = header.findIndex((h) => h === "time");
  for (const l of lines.slice(1)) {
    const c = split(l);
    const id = c[idCol]?.replace(/\D/g, "");
    const stamp = dateCol >= 0 && timeCol >= 0 ? `${c[dateCol]} ${c[timeCol]}` : c[dtCol] ?? "";
    const dt = parseStamp(stamp);
    if (idCol >= 0 && id && dt) rows.push({ deviceUserId: id, at: dt, kind: kindCol >= 0 ? kindIn(c[kindCol]) : null });
    else skipped++;
  }
  return { rows, skipped };
}

export type AttendanceLogKind = "checkin" | "import" | "hr_edit" | "correction" | "delete";

/** Appends to the attendance log (Attendance → Attendance logs). Entries are never edited; only a Super Admin can delete one. */
export async function logAttendance(e: {
  employeeId?: string | null; date: Date; kind: AttendanceLogKind; source?: string | null; summary: string; before?: string | null; after?: string | null; byId?: string | null;
}) {
  const by = e.byId ? await db.user.findUnique({ where: { id: e.byId }, select: { name: true } }) : null;
  await db.attendanceLog.create({ data: { ...e, employeeId: e.employeeId ?? null, byId: e.byId ?? null, byName: by?.name ?? (e.byId ? null : "System") } });
}

/** One line per punch for log before/after snapshots. */
export const punchLines = (punches: { at: Date; source: string }[]) =>
  punches.length ? punches.map((p) => `${format(p.at, "h:mm a")} (${p.source})`).join(", ") : "no punches";

/** Saves device punches for mapped employees, skipping ones already stored. Live machine pushes pass log: false. */
export async function importDevicePunches(rows: DevicePunch[], byUserId: string | null, opts: { log?: boolean; machineId?: string | null } = {}) {
  // Each machine's own user mapping first (Machines → Mapping), then the employee's device user ID.
  const map = await (await import("./machine-users")).machineEmployeeMap(opts.machineId, [...new Set(rows.map((r) => r.deviceUserId))]);
  const unknown = new Set(rows.filter((r) => !map.has(r.deviceUserId)).map((r) => r.deviceUserId));
  // A device clock running fast would create punches in the future — skip those.
  const latest = Date.now() + 5 * 60_000;
  const future = rows.filter((r) => map.has(r.deviceUserId) && r.at.getTime() > latest).length;
  const known = rows.filter((r) => map.has(r.deviceUserId) && r.at.getTime() <= latest).map((r) => ({ employeeId: map.get(r.deviceUserId)!, at: r.at, kind: r.kind ?? null }));
  if (!known.length) return { added: 0, duplicates: 0, future, unknown: [...unknown] };

  const min = new Date(Math.min(...known.map((k) => +k.at)));
  const max = new Date(Math.max(...known.map((k) => +k.at)));
  const existing = await db.attendancePunch.findMany({ where: { employeeId: { in: [...new Set(known.map((k) => k.employeeId))] }, at: { gte: min, lte: max } }, select: { id: true, employeeId: true, at: true, kind: true, source: true } });
  const seen = new Set(existing.map((e) => `${e.employeeId}|${+e.at}`));
  // Punches stored before AMS read the In/Out button get it now, the next time the machine is read.
  const needKind = new Map(existing.filter((e) => !e.kind && e.source === "device").map((e) => [`${e.employeeId}|${+e.at}`, e.id]));
  const fill = { in: [] as string[], out: [] as string[] };
  for (const k of known) { const id = k.kind && needKind.get(`${k.employeeId}|${+k.at}`); if (id) { fill[k.kind!].push(id); needKind.delete(`${k.employeeId}|${+k.at}`); } }
  for (const kind of ["in", "out"] as const) if (fill[kind].length) await db.attendancePunch.updateMany({ where: { id: { in: fill[kind] } }, data: { kind } });
  // Punches HR has edited: the device still sends the original time, which must not come back as a new punch.
  const edited = await db.punchOriginal.findMany({ where: { employeeId: { in: [...new Set(known.map((k) => k.employeeId))] }, at: { gte: min, lte: max } }, select: { employeeId: true, at: true } });
  for (const e of edited) seen.add(`${e.employeeId}|${+e.at}`);
  const fresh = known.filter((k) => {
    const key = `${k.employeeId}|${+k.at}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length) await db.attendancePunch.createMany({ data: fresh.map((f) => ({ ...f, source: "device", createdById: byUserId })) });
  if (fresh.length && opts.log !== false) {
    const names = new Map((await db.employee.findMany({ where: { id: { in: [...new Set(fresh.map((f) => f.employeeId))] } }, select: { id: true, fullName: true } })).map((e) => [e.id, e.fullName]));
    const per = new Map<string, number>();
    for (const f of fresh) per.set(f.employeeId, (per.get(f.employeeId) ?? 0) + 1);
    await logAttendance({
      date: new Date(), kind: "import", source: "device", byId: byUserId,
      summary: `Imported ${fresh.length} machine punch(es) for ${per.size} employee(s), ${format(min, "d MMM")}–${format(max, "d MMM yyyy")}${known.length - fresh.length ? `; ${known.length - fresh.length} already stored` : ""}${future ? `; ${future} future-dated skipped` : ""}`,
      after: [...per].map(([id, n]) => `${names.get(id) ?? id}: ${n}`).join("\n"),
    });
  }
  return { added: fresh.length, duplicates: known.length - fresh.length, future, unknown: [...unknown] };
}

/** Approved correction: adds the requested in/out times as manual punches and marks the day corrected. */
/** Reverse an approved correction: remove the manual punches it added at the corrected times and the day it set. */
export async function undoCorrection(employeeId: string, payload: { date: string; checkIn?: string; checkOut?: string }, actorId: string | null) {
  const day = startOfDay(new Date(payload.date));
  if (Number.isNaN(day.getTime())) return;
  const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { shift: true } });
  const shift = emp?.shift ?? (await defaultShift());
  const times: Date[] = [];
  for (const [t, kind] of [[payload.checkIn, "in"], [payload.checkOut, "out"]] as const) {
    if (!t || !/^\d{2}:\d{2}$/.test(t)) continue;
    const nextDay = kind === "out" && !!shift && isOvernight(shift) && toMin(t) < toMin(shift.start);
    times.push(at(day, toMin(t) + (nextDay ? 1440 : 0)));
  }
  if (times.length) await db.attendancePunch.deleteMany({ where: { employeeId, source: "manual", at: { in: times } } });
  await db.attendanceDay.deleteMany({ where: { employeeId, date: day, status: "auto", corrected: true, note: { startsWith: "Corrected" } } });
  await logAttendance({ employeeId, date: day, kind: "correction", source: "manual", byId: actorId, summary: "Approved correction undone (approved by mistake)" });
}

export async function applyCorrection(employeeId: string, payload: { date: string; checkIn?: string; checkOut?: string; reason?: string }, actorId: string | null) {
  const day = startOfDay(new Date(payload.date));
  if (Number.isNaN(day.getTime())) return;
  const dayPunches = () => db.attendancePunch.findMany({ where: { employeeId, at: { gte: day, lt: addDays(day, 1) } }, orderBy: { at: "asc" }, select: { at: true, source: true } });
  const before = punchLines(await dayPunches());
  // A night shift's check-out before the shift start is after midnight: the next calendar day.
  const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { shift: true } });
  const shift = emp?.shift ?? (await defaultShift());
  const times: { checkIn?: Date; checkOut?: Date } = {};
  for (const [t, kind] of [[payload.checkIn, "in"], [payload.checkOut, "out"]] as const) {
    if (!t || !/^\d{2}:\d{2}$/.test(t)) continue;
    const nextDay = kind === "out" && !!shift && isOvernight(shift) && toMin(t) < toMin(shift.start);
    const when = at(day, toMin(t) + (nextDay ? 1440 : 0));
    times[kind === "in" ? "checkIn" : "checkOut"] = when;
    await db.attendancePunch.upsert({
      where: { employeeId_at: { employeeId, at: when } },
      update: { kind },
      create: { employeeId, at: when, source: "manual", kind, createdById: actorId },
    });
  }
  // The approved times replace the first / last punch (owner, Dec 2026): a wrong 10 pm check-out corrected to 5 pm
  // is 5 pm, not still 10 pm. The machine punches stay in the history.
  const note = payload.reason ? `Corrected: ${payload.reason}` : "Corrected";
  const old = await db.attendanceDay.findUnique({ where: { employeeId_date: { employeeId, date: day } } });
  if (old && old.status !== "auto" && old.corrected) {
    await db.attendanceDay.update({ where: { id: old.id }, data: { note } });
  } else {
    await db.attendanceDay.upsert({
      where: { employeeId_date: { employeeId, date: day } },
      update: { status: "auto", corrected: true, note, ...times },
      create: { employeeId, date: day, status: "auto", corrected: true, note, ...times },
    });
  }
  await logAttendance({
    employeeId, date: day, kind: "correction", source: "manual", byId: actorId, before, after: punchLines(await dayPunches()),
    summary: `Approved correction${payload.checkIn ? ` · in ${payload.checkIn}` : ""}${payload.checkOut ? ` · out ${payload.checkOut}` : ""}${payload.reason ? ` · "${payload.reason}"` : ""}`,
  });
}
