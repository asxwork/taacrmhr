// Calls: idle alert. During calling hours, an agent who has started calling today but made no call for N minutes
// (and isn't on a break) is reported to their manager and the calling supervisors, once per idle stretch.
// Settings: calls.idle = {"minutes":20,"from":11,"to":19}. Off with the "calls-idle" switch.
import { db } from "./db";
import { callAgents } from "./calls";
import { notify } from "./notify";

export type IdleSettings = { minutes: number; from: number; to: number };
export async function idleSettings(): Promise<IdleSettings> {
  try { return { minutes: 20, from: 11, to: 19, ...JSON.parse((await db.setting.findUnique({ where: { key: "calls.idle" } }))?.value ?? "{}") }; } catch { return { minutes: 20, from: 11, to: 19 }; }
}

export async function checkIdleCallers() {
  if ((await (await import("./features")).disabledFeatures()).has("calls-idle")) return 0;
  const s = await idleSettings();
  const pk = new Date(Date.now() + 5 * 3600_000);
  const hour = pk.getUTCHours() + pk.getUTCMinutes() / 60;
  if (pk.getUTCDay() === 0 || hour < s.from || hour >= s.to) return 0;
  const dayStart = new Date(`${pk.toISOString().slice(0, 10)}T00:00:00+05:00`);
  const agents = await callAgents(false, "csr");
  if (!agents.length) return 0;
  const last = await db.callLog.groupBy({ by: ["agentId"], where: { agentId: { in: agents.map((a) => a.id) }, startedAt: { gte: dayStart } }, _max: { startedAt: true } });
  const cutoff = Date.now() - s.minutes * 60_000;
  const idle = last.filter((l) => l._max.startedAt && +l._max.startedAt < cutoff);
  if (!idle.length) return 0;
  // Not on a break right now.
  const emps = await db.employee.findMany({ where: { userId: { in: idle.map((i) => i.agentId) } }, select: { id: true, userId: true } });
  const onBreak = new Set((await db.attendanceBreak.findMany({ where: { employeeId: { in: emps.map((e) => e.id) }, end: null, start: { gte: dayStart } }, select: { employeeId: true } })).map((b) => emps.find((e) => e.id === b.employeeId)?.userId));
  // Who hears about it: the agent's manager and the calling supervisors (Super Admins only if there are none).
  const people = await db.user.findMany({ where: { active: true }, select: { id: true, name: true, managerId: true, isSuperAdmin: true, roles: { select: { role: { select: { name: true } } } } } });
  const sups = people.filter((u) => u.roles.some((r) => /csr supervisor|calling supervisor|call supervisor/i.test(r.role.name))).map((u) => u.id);
  const fallback = people.filter((u) => u.isSuperAdmin).map((u) => u.id);
  let sent = 0;
  for (const l of idle) {
    if (onBreak.has(l.agentId)) continue;
    const key = `calls.idle.sent.${l.agentId}`, stamp = l._max.startedAt!.toISOString();
    if ((await db.setting.findUnique({ where: { key } }))?.value === stamp) continue; // already told for this stretch
    await db.setting.upsert({ where: { key }, update: { value: stamp }, create: { key, value: stamp } });
    const who = people.find((u) => u.id === l.agentId);
    const mins = Math.round((Date.now() - +l._max.startedAt!) / 60_000);
    const to = new Set([...(sups.length ? sups : fallback), ...(who?.managerId ? [who.managerId] : [])]);
    to.delete(l.agentId);
    const at = l._max.startedAt!.toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit" });
    for (const id of to) await notify(id, `${who?.name ?? "An agent"} hasn't made a call for ${mins} minutes`, { body: `Last call at ${at}. Not on a break.`, link: "/calls/wallboard", watch: true }).catch(() => {});
    sent++;
  }
  return sent;
}
