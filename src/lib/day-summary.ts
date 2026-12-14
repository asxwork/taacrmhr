import { db } from "./db";
import { notify } from "./notify";

const pkDayBounds = (d = new Date()) => {
  const pk = new Date(+d + 5 * 3_600_000);
  const start = new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate()) - 5 * 3_600_000);
  return { start, end: new Date(+start + 86_400_000), key: pk.toISOString().slice(0, 10) };
};

/** One agent's day in numbers (calls, follow-ups done, leads worked, visits, deals, still overdue). */
export async function agentDay(userId: string, d = new Date()) {
  const { start, end } = pkDayBounds(d);
  const [calls, done, visits, stages, deals, overdue, newLeads] = await Promise.all([
    db.callLog.count({ where: { agentId: userId, startedAt: { gte: start, lt: end }, channel: { not: "whatsapp" } } }),
    db.activity.count({ where: { ownerId: userId, doneAt: { gte: start, lt: end }, type: { not: "system" } } }),
    db.activity.count({ where: { ownerId: userId, type: "visit", doneAt: { gte: start, lt: end } } }),
    db.leadEvent.count({ where: { byId: userId, kind: "stage", at: { gte: start, lt: end } } }),
    db.deal.count({ where: { ownerId: userId, closedAt: { gte: start, lt: end }, stage: { kind: "won" } } }),
    db.activity.count({ where: { ownerId: userId, doneAt: null, dueAt: { lt: start }, lead: { status: { kind: "open" } } } }),
    db.lead.count({ where: { ownerId: userId, createdAt: { gte: start, lt: end } } }),
  ]);
  return { calls, done, visits, stages, deals, overdue, newLeads };
}

/**
 * Evening (after 7 pm Karachi, once a day): each sales agent's day goes to their manager — calls, follow-ups done,
 * leads moved, visits, deals and what's still overdue. Agents with nothing at all are listed as "no activity".
 */
export async function sendDaySummaries() {
  if ((await (await import("./features")).disabledFeatures()).has("crm-dayend")) return 0;
  const { key } = pkDayBounds();
  const KEY = "cron.dayend.last";
  if ((await db.setting.findUnique({ where: { key: KEY } }))?.value === key) return 0;
  await db.setting.upsert({ where: { key: KEY }, update: { value: key }, create: { key: KEY, value: key } });
  const sales = await (await import("./sales-people")).salesPeopleIds();
  const people = await db.user.findMany({ where: { id: { in: [...sales] }, active: true, managerId: { not: null } }, select: { id: true, name: true, managerId: true } });
  const byManager = new Map<string, string[]>();
  for (const p of people) {
    const d = await agentDay(p.id);
    const line = d.calls + d.done + d.visits + d.deals === 0 ? `${p.name}: no activity today${d.overdue ? ` · ${d.overdue} overdue` : ""}`
      : `${p.name}: ${d.calls} calls · ${d.done} done · ${d.stages} moved · ${d.visits} visits${d.deals ? ` · ${d.deals} deal${d.deals === 1 ? "" : "s"}` : ""}${d.overdue ? ` · ${d.overdue} overdue` : ""}`;
    byManager.set(p.managerId!, [...(byManager.get(p.managerId!) ?? []), line]);
  }
  for (const [m, lines] of byManager) await notify(m, `Your team today (${lines.length})`, { body: lines.join("\n"), link: "/reports/daily" }).catch(() => {});
  return byManager.size;
}

/** Morning (with the daily job): each sales agent's plan for the day in one message. */
export async function sendMorningPlans() {
  if ((await (await import("./features")).disabledFeatures()).has("crm-myday")) return 0;
  const { start, end } = pkDayBounds();
  const sales = await (await import("./sales-people")).salesPeopleIds();
  let sent = 0;
  for (const id of sales) {
    const [due, overdue, visits, fresh] = await Promise.all([
      db.activity.count({ where: { ownerId: id, doneAt: null, dueAt: { gte: start, lt: end } } }),
      db.activity.count({ where: { ownerId: id, doneAt: null, dueAt: { lt: start }, lead: { status: { kind: "open" } } } }),
      db.activity.count({ where: { ownerId: id, doneAt: null, type: "visit", dueAt: { gte: start, lt: end } } }),
      db.lead.count({ where: { ownerId: id, status: { systemKey: "new" } } }),
    ]);
    if (!due && !overdue && !fresh) continue;
    await notify(id, "Your plan for today", { body: [due && `${due} things to do today`, visits && `${visits} site visit${visits === 1 ? "" : "s"}`, overdue && `${overdue} overdue`, fresh && `${fresh} new lead${fresh === 1 ? "" : "s"} waiting`].filter(Boolean).join(" · "), link: "/crm/my-day" }).catch(() => {});
    sent++;
  }
  return sent;
}
