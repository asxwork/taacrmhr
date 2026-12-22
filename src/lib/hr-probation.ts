// Probation that ends by itself (Settings → HR → Probation): everyone on probation gets an end date (joining date +
// the set months, when they have none), and on that date AMS confirms them — status Active, "Confirmed" on their
// timeline, a note to them and to HR. Skipped (HR is reminded instead) when their manager recommended extending or
// ending and HR hasn't decided yet. Runs with the daily job. Server only.
import { addMonths, format, startOfDay } from "date-fns";
import { db } from "./db";

export async function probationSettings() {
  const rows = await db.setting.findMany({ where: { key: { in: ["hr.probationMonths", "hr.probationAuto"] } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  return { months: Math.max(0, Number(get("hr.probationMonths") ?? 3) || 0), auto: get("hr.probationAuto") !== "0" };
}

/** Gives everyone on probation an end date (when missing) and confirms those whose date has come. */
export async function autoEndProbation(now = new Date()) {
  const { months, auto } = await probationSettings();
  const today = startOfDay(now);
  const emps = await db.employee.findMany({ where: { status: "probation" }, select: { id: true, fullName: true, joiningDate: true, probationEnd: true, userId: true, probationReviews: { where: { status: "submitted", recommendation: { in: ["extend", "terminate"] } }, select: { id: true }, take: 1 } } });
  let dated = 0, confirmed = 0;
  const held: string[] = [];
  for (const e of emps) {
    let end = e.probationEnd;
    if (!end && months) { end = addMonths(e.joiningDate, months); await db.employee.update({ where: { id: e.id }, data: { probationEnd: end } }); dated++; }
    if (!auto || !end || end > today) continue;
    if (e.probationReviews.length) { held.push(e.fullName); continue; }
    await db.employee.update({ where: { id: e.id }, data: { status: "active", confirmedAt: end } });
    const { addEvent } = await import("./hr");
    await addEvent(e.id, "confirmed", "Confirmed after probation", { date: end, details: `Probation ended on ${format(end, "d MMM yyyy")} (set automatically).` });
    const { notify } = await import("./notify");
    if (e.userId) await notify(e.userId, "Your probation is complete 🎉", { body: `You're confirmed from ${format(end, "d MMM yyyy")}.`, link: "/me" }).catch(() => {});
    confirmed++;
  }
  if (confirmed || held.length) {
    const { hrApproverIds } = await import("./approvals");
    const { notify } = await import("./notify");
    const body = [confirmed && `${confirmed} employee(s) confirmed automatically today.`, held.length && `Waiting for your decision (manager recommended extend / end): ${held.join(", ")}`].filter(Boolean).join("\n");
    for (const id of await hrApproverIds()) await notify(id, "Probation", { body, link: "/hr/probation" }).catch(() => {});
  }
  return { dated, confirmed, held: held.length };
}
