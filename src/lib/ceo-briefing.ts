// Morning CEO briefing: yesterday on one screen for the owner (Super Admins and the Boss). Leads, calls, visits, deals,
// cash in / out, what needs the owner today, and the top and bottom agent. Shown at /boss/briefing and sent each
// morning by the daily cron as a notification (and email), with a ready-to-paste WhatsApp text.
import { format, startOfDay, subDays } from "date-fns";
import { db } from "./db";
import { fmtPKR } from "./crm-shared";

export type Briefing = Awaited<ReturnType<typeof ceoBriefing>>;

export async function ceoBriefing(now = new Date()) {
  const today = startOfDay(now), from = subDays(today, 1), to = today;
  const span = { gte: from, lt: to };
  // The first lead status (New Request): leads still there from before yesterday were never contacted.
  const first = await db.leadStatus.findFirst({ where: { active: true }, orderBy: { sortOrder: "asc" }, select: { id: true } });
  const sales = await (await import("./sales-people")).salesPeopleIds().catch(() => new Set<string>());

  const [newLeads, contactedLeads, calls, connected, visits, meetings, booked, won, cashIn, cashOut, pendingFin, pendingApprovals, overdueInst, staleNew, people] = await Promise.all([
    db.lead.count({ where: { createdAt: span } }),
    db.lead.count({ where: { createdAt: span, status: { kind: { not: "open" } } } }).catch(() => 0),
    db.callLog.count({ where: { startedAt: span } }),
    db.callLog.count({ where: { startedAt: span, durationSec: { gt: 0 } } }),
    db.activity.count({ where: { type: "visit", doneAt: span } }),
    db.activity.count({ where: { type: "meeting", doneAt: span } }),
    db.deal.findMany({ where: { createdAt: span }, select: { title: true, value: true, owner: { select: { name: true } } } }),
    db.deal.findMany({ where: { closedAt: span, stage: { kind: "won" } }, select: { commissionAmount: true, value: true } }),
    db.finEntry.aggregate({ where: { status: "approved", kind: "in", date: span }, _sum: { amount: true } }),
    db.finEntry.aggregate({ where: { status: "approved", kind: "out", date: span }, _sum: { amount: true } }),
    db.finEntry.count({ where: { status: "pending" } }),
    db.approvalRequest.count({ where: { status: "pending" } }),
    db.installment.findMany({ where: { dueDate: { lt: today } }, select: { amount: true, paidAmount: true } }),
    first ? db.lead.count({ where: { createdAt: { lt: subDays(today, 1) }, statusId: first.id } }) : 0,
    db.user.findMany({ where: { active: true, id: { in: [...sales] } }, select: { id: true, name: true } }),
  ]);

  // Agents ranked by yesterday's work: calls, connected calls, visits and deals booked.
  const ids = people.map((p) => p.id);
  const [callsBy, visitsBy, dealsBy] = await Promise.all([
    db.callLog.groupBy({ by: ["agentId"], where: { startedAt: span, agentId: { in: ids } }, _count: true }),
    db.activity.groupBy({ by: ["ownerId"], where: { type: { in: ["visit", "meeting"] }, doneAt: span, ownerId: { in: ids } }, _count: true }),
    db.deal.groupBy({ by: ["ownerId"], where: { createdAt: span, ownerId: { in: ids } }, _count: true }),
  ]);
  const score = (id: string) => {
    const c = callsBy.find((x) => x.agentId === id)?._count ?? 0, v = visitsBy.find((x) => x.ownerId === id)?._count ?? 0, d = dealsBy.find((x) => x.ownerId === id)?._count ?? 0;
    return { calls: c, visits: v, deals: d, points: c + v * 10 + d * 50 };
  };
  const ranked = people.map((p) => ({ name: p.name, ...score(p.id) })).sort((a, b) => b.points - a.points);
  const overdue = overdueInst.reduce((s, i) => s + Math.max(0, i.amount - i.paidAmount), 0);
  const inSum = cashIn._sum.amount ?? 0, outSum = cashOut._sum.amount ?? 0;

  const problems: string[] = [];
  if (pendingApprovals) problems.push(`${pendingApprovals} HR request${pendingApprovals === 1 ? "" : "s"} waiting for approval`);
  if (pendingFin) problems.push(`${pendingFin} expense${pendingFin === 1 ? "" : "s"} waiting for your OK`);
  if (overdue > 0) problems.push(`${fmtPKR(overdue)} in overdue client instalments`);
  if (staleNew) problems.push(`${staleNew} older lead${staleNew === 1 ? "" : "s"} still not contacted`);
  if (newLeads && calls === 0) problems.push("No calls logged yesterday");

  return {
    day: from, newLeads, contactedLeads, calls, connected, visits, meetings,
    booked: booked.map((d) => ({ title: d.title, value: d.value ?? 0, agent: d.owner?.name ?? "" })),
    won: won.length, commission: won.reduce((s, d) => s + (d.commissionAmount ?? 0), 0),
    cashIn: inSum, cashOut: outSum, problems,
    top: ranked.slice(0, 3).filter((r) => r.points > 0), bottom: ranked.length > 3 ? ranked.slice(-3).reverse() : [],
  };
}

/** Plain text for WhatsApp / email. */
export function briefingText(b: Briefing) {
  return [
    `*Good morning — ${format(b.day, "EEE d MMM")}*`,
    `Leads: ${b.newLeads} new`,
    `Calls: ${b.calls} (${b.connected} connected)`,
    `Visits: ${b.visits} · Meetings: ${b.meetings}`,
    `Deals booked: ${b.booked.length}${b.booked.length ? ` (${fmtPKR(b.booked.reduce((s, d) => s + d.value, 0))})` : ""} · Closed: ${b.won}${b.commission ? ` · commission ${fmtPKR(b.commission)}` : ""}`,
    `Cash in: ${fmtPKR(b.cashIn)} · Cash out: ${fmtPKR(b.cashOut)}`,
    ...(b.top.length ? [`Top: ${b.top.map((t) => `${t.name} (${t.calls} calls, ${t.visits} visits${t.deals ? `, ${t.deals} deals` : ""})`).join(", ")}`] : []),
    ...(b.bottom.length ? [`Needs a push: ${b.bottom.map((t) => `${t.name} (${t.calls} calls)`).join(", ")}`] : []),
    ...(b.problems.length ? ["", "*Needs you today*", ...b.problems.map((p) => `• ${p}`)] : []),
  ].join("\n");
}

/** Daily cron: tell each Super Admin and Boss user (once a day). Off unless the feature is switched on. */
export async function sendCeoBriefing(now = new Date()) {
  if ((await (await import("./features")).disabledFeatures()).has("boss-briefing")) return 0;
  const key = "boss.briefing.sent";
  const day = format(now, "yyyy-MM-dd");
  if ((await db.setting.findUnique({ where: { key } }))?.value === day) return 0;
  await db.setting.upsert({ where: { key }, update: { value: day }, create: { key, value: day } });
  const b = await ceoBriefing(now);
  const { notify } = await import("./notify");
  const to = await db.user.findMany({ where: { active: true, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { key: "boss" } } } }] }, select: { id: true } });
  for (const u of to) await notify(u.id, `Morning briefing: ${b.newLeads} leads, ${b.calls} calls, ${b.booked.length} deals`, { body: briefingText(b).replace(/\*/g, ""), link: "/boss/briefing", email: true }).catch(() => {});
  return to.length;
}
