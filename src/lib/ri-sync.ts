// Bring ResourceInn's attendance into AMS (Super Admin, Attendance → Logs → Import from ResourceInn): the punches AMS
// can't read itself (ResourceInn mobile app, approved attendance requests, HR's manual punches), each person's time slot
// with Sunday off, holidays and leave days. Re-running it adds only what's new. Matching is by employee code (TA109…).
import { db } from "./db";
import { logAttendance } from "./attendance";

export type RiFile = {
  source: "ResourceInn"; from: string; to: string;
  shifts: { name: string; start: string; end: string; mode: "fixed" | "flexible"; needMin: number | null; graceMin: number; workDays: string }[];
  employees: { code: string; name: string; shift: string | null; joined?: string | null }[];
  punches: { code: string; at: string; kind: "in" | "out"; how: string }[];
  holidays: { date: string; name: string }[];
  leaves: { code: string; date: string }[];
  roster?: { code: string; date: string; off: boolean; shift: string | null }[];
};

export type RiOptions = { punches: boolean; shifts: boolean; sundayOff: boolean; holidays: boolean; leaves: boolean };

export function parseRiFile(text: string): RiFile | null {
  try {
    const f = JSON.parse(text) as RiFile;
    return f && f.source === "ResourceInn" && Array.isArray(f.punches) && Array.isArray(f.employees) ? f : null;
  } catch { return null; }
}

/** Local midnight for a yyyy-mm-dd date (the server runs in company time). */
const day = (ymd: string) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(y!, m! - 1, d!); };

export async function applyRiFile(f: RiFile, o: RiOptions, byId: string) {
  const emps = await db.employee.findMany({ select: { id: true, code: true, fullName: true } });
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/muhamm+a?d/g, "muhammad");
  const byCode = new Map(emps.map((e) => [e.code.toUpperCase(), e.id]));
  const byName = new Map(emps.map((e) => [norm(e.fullName), e.id]));
  const who = new Map<string, string>();
  const unmatched: string[] = [];
  for (const e of f.employees) {
    const id = byCode.get(e.code.toUpperCase()) ?? byName.get(norm(e.name));
    if (id) who.set(e.code, id); else unmatched.push(`${e.name} (${e.code})`);
  }
  const out = { punches: 0, punchKinds: 0, shiftsMade: 0, moved: 0, sundays: 0, holidays: 0, leaves: 0, roster: 0, joined: 0, exempt: 0, cleared: 0, unmatched };
  // Joining date: AMS leaves days before joining blank, so someone whose AMS joining date is later than ResourceInn's
  // lost those days. Move it back only as far as the file's first day, so months AMS has no data for don't turn absent.
  for (const e of f.employees) {
    const id = who.get(e.code); if (!id || !e.joined) continue;
    const to = day(e.joined > f.from ? e.joined : f.from);
    const r = await db.employee.updateMany({ where: { id, joiningDate: { gt: to } }, data: { joiningDate: to } });
    out.joined += r.count;
  }

  if (o.shifts) {
    const all = await db.shift.findMany();
    const shiftId = new Map<string, string>();
    for (const s of f.shifts) {
      // Reuse an AMS shift with the same times and type; otherwise create one with ResourceInn's name.
      const same = all.find((x) => x.start === s.start && x.end === s.end && (x.mode ?? "fixed") === s.mode && (s.mode === "fixed" || (x.needMin ?? 0) === (s.needMin ?? 0)));
      const data = { start: s.start, end: s.end, mode: s.mode, needMin: s.mode === "flexible" ? s.needMin : null, graceMin: s.graceMin, workDays: s.workDays };
      if (same) { await db.shift.update({ where: { id: same.id }, data }); shiftId.set(s.name, same.id); }
      else {
        const name = all.some((x) => x.name === s.name) ? `${s.name} (ResourceInn)` : s.name;
        const made = await db.shift.create({ data: { name, ...data } }); all.push(made); shiftId.set(s.name, made.id); out.shiftsMade++;
      }
    }
    for (const e of f.employees) {
      const id = who.get(e.code), sid = e.shift ? shiftId.get(e.shift) : null;
      if (!id || !sid) continue;
      // (people with no shift of their own are on the default shift; "not this shift" alone would skip them)
      const r = await db.employee.updateMany({ where: { id, OR: [{ shiftId: null }, { NOT: { shiftId: sid } }] }, data: { shiftId: sid } });
      out.moved += r.count;
    }
    // Scheduling days that put someone on a different shift than ResourceInn (e.g. everyone given the sales shift
    // day by day) win over their own shift, so they're cleared from the file's first day on. Days off, work from home
    // and ResourceInn's own scheduled days stay.
    for (const e of f.employees) {
      const id = who.get(e.code), sid = e.shift ? shiftId.get(e.shift) : null;
      if (!id || !sid) continue;
      out.cleared += (await db.rosterDay.deleteMany({ where: { employeeId: id, date: { gte: day(f.from) }, off: false, shiftId: { not: null }, NOT: [{ shiftId: sid }, { note: "Work from home" }, { note: "From ResourceInn" }] } })).count;
    }
    // People ResourceInn doesn't schedule at all (owner, managers) aren't marked absent there: attendance exempt here too.
    for (const e of f.employees) {
      const id = who.get(e.code); if (!id || e.shift) continue;
      out.exempt += (await db.employee.updateMany({ where: { id, attendanceExempt: false }, data: { attendanceExempt: true } })).count;
    }
    // Days on another slot or a non-Sunday day off (e.g. a cover-up shift) go in Scheduling.
    for (const r of f.roster ?? []) {
      const id = who.get(r.code); if (!id) continue;
      const date = day(r.date), sid = r.shift ? shiftId.get(r.shift) ?? null : null;
      if (!r.off && !sid) continue;
      const data = { off: r.off, shiftId: r.off ? null : sid, start: null, end: null, note: "From ResourceInn", createdById: byId };
      await db.rosterDay.upsert({ where: { employeeId_date: { employeeId: id, date } }, update: data, create: { employeeId: id, date, ...data } });
      out.roster++;
    }
  }

  if (o.sundayOff) {
    for (const s of await db.shift.findMany({ select: { id: true, workDays: true } })) {
      const days = s.workDays.split(",").filter((d) => d && d !== "7");
      if (days.length && days.join(",") !== s.workDays) { await db.shift.update({ where: { id: s.id }, data: { workDays: days.join(",") } }); out.sundays++; }
    }
  }

  if (o.punches) {
    const ids = [...new Set(f.punches.map((p) => who.get(p.code)).filter((x): x is string => !!x))];
    const times = f.punches.map((p) => +new Date(p.at));
    const existing = ids.length ? await db.attendancePunch.findMany({ where: { employeeId: { in: ids }, at: { gte: new Date(Math.min(...times)), lte: new Date(Math.max(...times)) } }, select: { id: true, employeeId: true, at: true, kind: true } }) : [];
    // The same minute counts as the same punch (ResourceInn and the machine can differ by seconds).
    const key = (id: string, at: Date) => `${id}|${Math.floor(+at / 60_000)}`;
    const have = new Map(existing.map((e) => [key(e.employeeId, e.at), e]));
    const fresh: { employeeId: string; at: Date; source: string; kind: string; createdById: string }[] = [];
    for (const p of f.punches) {
      const id = who.get(p.code); if (!id) continue;
      const at = new Date(p.at), k = key(id, at), old = have.get(k);
      // A punch AMS has without In/Out gets ResourceInn's; ResourceInn's timesheet (HR's fixed times) wins over the machine.
      if (old) { if (old.id && (!old.kind || (p.how === "RI timesheet" && old.kind !== p.kind))) { await db.attendancePunch.update({ where: { id: old.id }, data: { kind: p.kind } }); out.punchKinds++; } continue; }
      have.set(k, { id: "", employeeId: id, at, kind: p.kind });
      fresh.push({ employeeId: id, at, source: "import", kind: p.kind, createdById: byId });
    }
    for (let i = 0; i < fresh.length; i += 500) await db.attendancePunch.createMany({ data: fresh.slice(i, i + 500) });
    out.punches = fresh.length;
  }

  if (o.holidays) {
    for (const h of f.holidays) {
      const date = day(h.date);
      if (await db.holiday.findFirst({ where: { date } })) continue;
      await db.holiday.create({ data: { date, name: h.name } }); out.holidays++;
    }
  }

  if (o.leaves) {
    for (const l of f.leaves) {
      const id = who.get(l.code); if (!id) continue;
      const date = day(l.date);
      const cur = await db.attendanceDay.findUnique({ where: { employeeId_date: { employeeId: id, date } } });
      if (cur && cur.status !== "auto") continue; // HR already set this day
      if (cur) await db.attendanceDay.update({ where: { id: cur.id }, data: { status: "leave", note: "Leave (ResourceInn)" } });
      else await db.attendanceDay.create({ data: { employeeId: id, date, status: "leave", note: "Leave (ResourceInn)", corrected: true } });
      out.leaves++;
    }
  }

  await logAttendance({
    date: new Date(), kind: "import", source: "import", byId,
    summary: `Imported from ResourceInn (${f.from} – ${f.to}): ${out.punches} punch(es), ${out.moved} people moved to their ResourceInn shift, ${out.joined} joining date(s) set earlier, ${out.exempt} made attendance exempt, ${out.sundays} shift(s) made Sunday off, ${out.holidays} holiday(s), ${out.leaves} leave day(s)`,
  });
  return out;
}
