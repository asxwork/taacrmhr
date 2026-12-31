// Goal planner: the owner sets a commission goal for the quarter; AMS works backwards from the last 6 months' rates
// (commission per deal, leads / visits / calls per deal) to what the team and each agent need per working day,
// and tracks the quarter so far against that pace. The goal is kept in a setting (no new table).
import { addMonths, differenceInCalendarDays, eachDayOfInterval, isSunday, startOfDay, startOfQuarter, subMonths } from "date-fns";
import { db } from "./db";

export const GOAL_KEY = "boss.goal";
export type Goal = { quarter: string; commission: number };

export const quarterOf = (d = new Date()) => `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;

export async function currentGoal(): Promise<Goal | null> {
  try {
    const g = JSON.parse((await db.setting.findUnique({ where: { key: GOAL_KEY } }))?.value ?? "null") as Goal | null;
    return g && g.commission > 0 ? g : null;
  } catch { return null; }
}

const workDays = (from: Date, to: Date) => (to < from ? 0 : eachDayOfInterval({ start: from, end: to }).filter((d) => !isSunday(d)).length);

export async function goalPlan(now = new Date()) {
  const goal = await currentGoal();
  const qStart = startOfQuarter(now), qEnd = new Date(+addMonths(qStart, 3) - 1);
  const today = startOfDay(now);
  const histFrom = subMonths(today, 6);
  const sales = await (await import("./sales-people")).salesPeopleIds().catch(() => new Set<string>());
  const agents = await db.user.findMany({ where: { active: true, id: { in: [...sales] } }, select: { id: true, name: true }, orderBy: { name: "asc" } });

  const count = async (from: Date, to: Date, ownerId?: string) => {
    const [leads, visits, calls, won] = await Promise.all([
      db.lead.count({ where: { createdAt: { gte: from, lte: to }, ...(ownerId && { ownerId }) } }),
      db.activity.count({ where: { type: "visit", doneAt: { gte: from, lte: to }, ...(ownerId && { ownerId }) } }),
      db.callLog.count({ where: { startedAt: { gte: from, lte: to }, ...(ownerId && { agentId: ownerId }) } }),
      db.deal.findMany({ where: { stage: { kind: "won" }, closedAt: { gte: from, lte: to }, ...(ownerId && { ownerId }) }, select: { commissionAmount: true } }),
    ]);
    return { leads, visits, calls, deals: won.length, commission: won.reduce((s, d) => s + (d.commissionAmount ?? 0), 0) };
  };

  const hist = await count(histFrom, today);
  // Rates from history, with sensible floors so a quiet history still gives a usable plan.
  const perDeal = {
    commission: hist.deals ? hist.commission / hist.deals : 0,
    leads: hist.deals ? Math.max(1, hist.leads / hist.deals) : 40,
    visits: hist.deals ? Math.max(1, hist.visits / hist.deals) : 5,
    calls: hist.deals ? Math.max(1, hist.calls / hist.deals) : 150,
  };
  const sofar = await count(qStart, now);
  const daysTotal = workDays(qStart, qEnd), daysLeft = workDays(today, qEnd), daysGone = Math.max(1, daysTotal - daysLeft);

  let need = null as null | { deals: number; leads: number; visits: number; calls: number; perAgentDay: { deals: number; visits: number; calls: number; leads: number }; onPace: boolean; expected: number };
  if (goal && perDeal.commission > 0) {
    const leftComm = Math.max(0, goal.commission - sofar.commission);
    const deals = Math.ceil(leftComm / perDeal.commission);
    const n = Math.max(1, agents.length), d = Math.max(1, daysLeft);
    const expected = (goal.commission * daysGone) / Math.max(1, daysTotal);
    need = {
      deals, leads: Math.ceil(deals * perDeal.leads), visits: Math.ceil(deals * perDeal.visits), calls: Math.ceil(deals * perDeal.calls),
      perAgentDay: { deals: deals / n / d, visits: (deals * perDeal.visits) / n / d, calls: (deals * perDeal.calls) / n / d, leads: (deals * perDeal.leads) / n / d },
      onPace: sofar.commission >= expected, expected,
    };
  }
  const perAgent = await Promise.all(agents.map(async (a) => ({ ...a, ...(await count(qStart, now, a.id)) })));
  return { goal, quarter: quarterOf(now), qStart, qEnd, daysLeft, daysTotal, hist, perDeal, sofar, need, perAgent, agents: agents.length, pct: goal ? Math.min(100, (sofar.commission / goal.commission) * 100) : 0, elapsed: (differenceInCalendarDays(today, qStart) / Math.max(1, differenceInCalendarDays(qEnd, qStart))) * 100 };
}
