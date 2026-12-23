import { format, startOfDay, subDays } from "date-fns";
import { db } from "./db";
import { notify } from "./notify";
import { loadUserById } from "./auth";
import { can } from "./permissions";
import { loadAttendance } from "./attendance";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Patterns in lateness over the last 4 weeks, in plain words: "Riaz was late 4 Mondays in a row",
 * "Haya was late 9 times (avg 42 min)". Flexible / exempt staff are never late, so they never show.
 */
export async function latePatterns(now = new Date()) {
  const to = startOfDay(now), from = subDays(to, 28);
  const emps = await db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, fullName: true } });
  const att = await loadAttendance(emps.map((e) => e.id), from, subDays(to, 1));
  const out: { name: string; text: string; late: number }[] = [];
  for (const e of emps) {
    const days = (att.get(e.id) ?? []).filter((d) => d.status === "late");
    if (days.length < 3) continue;
    const byDow = new Map<number, number>();
    for (const d of days) byDow.set(d.date.getDay(), (byDow.get(d.date.getDay()) ?? 0) + 1);
    const [dow, n] = [...byDow.entries()].sort((a, b) => b[1] - a[1])[0]!;
    const avg = Math.round(days.reduce((t, d) => t + d.lateMin, 0) / days.length);
    const bits = [`late ${days.length} times in 4 weeks (avg ${avg} min)`];
    if (n >= 3) bits.push(`${n} of them on ${DAYS[dow]}s`);
    const last = days.sort((a, b) => +b.date - +a.date).slice(0, 3).map((d) => `${format(d.date, "EEE d MMM")} ${d.lateMin}m`).join(", ");
    out.push({ name: e.fullName, text: `${bits.join(" — ")}. Latest: ${last}`, late: days.length });
  }
  return out.sort((a, b) => b.late - a.late);
}

/** Mondays: HR (attendance editors) and Super Admins get the list. Returns how many were told. */
export async function sendLatePatterns(force = false) {
  if (!force && new Date().getDay() !== 1) return 0;
  const list = await latePatterns();
  if (!list.length) return 0;
  const body = list.slice(0, 12).map((x) => `• ${x.name}: ${x.text}`).join("\n") + (list.length > 12 ? `\n…and ${list.length - 12} more` : "");
  let sent = 0;
  for (const { id } of await db.user.findMany({ where: { active: true }, select: { id: true } })) {
    const u = await loadUserById(id);
    if (!u || !(u.isSuperAdmin || can(u, "hr.attendance", "edit"))) continue;
    await notify(id, `Late pattern this month: ${list.length} ${list.length === 1 ? "person" : "people"}`, { body, link: "/hr/attendance/anomalies", email: true, category: "hr" });
    sent++;
  }
  return sent;
}
