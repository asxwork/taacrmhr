// Cost and profit per agent: what each sales agent brought in (commission on deals closed in the period) against
// what they cost: salary from payroll, their share of the commission, their share of ad spend (by leads they got)
// and a fixed monthly overhead per seat (phone, fuel, desk) the owner sets. Owner only: it shows salaries.
import { addMonths, format, startOfMonth, subMonths } from "date-fns";
import { db } from "./db";

export const OVERHEAD_KEY = "boss.agentOverhead";
const ADS = /\b(ads?|advert|marketing|meta|facebook|fb|instagram|google|zameen|graana|boost)/i;

export async function agentProfit(months: number, now = new Date()) {
  const to = startOfMonth(addMonths(now, 1)), from = subMonths(to, months);
  const monthKeys = Array.from({ length: months }, (_, i) => format(addMonths(from, i), "yyyy-MM"));
  const overhead = Number((await db.setting.findUnique({ where: { key: OVERHEAD_KEY } }))?.value) || 0;
  const sales = await (await import("./sales-people")).salesPeopleIds().catch(() => new Set<string>());
  const agents = await db.user.findMany({ where: { id: { in: [...sales] } }, select: { id: true, name: true, active: true, employee: { select: { id: true } } } });

  const [deals, leads, adEntries, slips] = await Promise.all([
    db.deal.findMany({ where: { stage: { kind: "won" }, closedAt: { gte: from, lt: to } }, select: { ownerId: true, commissionAmount: true, agentSharePct: true, agentPaidAmount: true } }),
    db.lead.groupBy({ by: ["ownerId"], where: { createdAt: { gte: from, lt: to } }, _count: true }),
    db.finEntry.findMany({ where: { status: "approved", kind: "out", date: { gte: from, lt: to } }, select: { amount: true, description: true, category: { select: { name: true } } } }),
    db.payslip.findMany({ where: { run: { month: { in: monthKeys } }, employee: { userId: { in: agents.map((a) => a.id) } } }, select: { gross: true, employee: { select: { userId: true } } } }),
  ]);
  const adSpend = adEntries.filter((e) => ADS.test(`${e.category?.name ?? ""} ${e.description}`)).reduce((s, e) => s + e.amount, 0);
  const totalLeads = leads.reduce((s, l) => s + l._count, 0) || 1;

  const rows = agents.map((a) => {
    const mine = deals.filter((d) => d.ownerId === a.id);
    const commission = mine.reduce((s, d) => s + (d.commissionAmount ?? 0), 0);
    const payout = mine.reduce((s, d) => s + (d.agentPaidAmount ?? ((d.commissionAmount ?? 0) * (d.agentSharePct ?? 0)) / 100), 0);
    const salary = slips.filter((p) => p.employee.userId === a.id).reduce((s, p) => s + p.gross, 0);
    const myLeads = leads.find((l) => l.ownerId === a.id)?._count ?? 0;
    const ads = (adSpend * myLeads) / totalLeads;
    const other = a.active || commission || salary ? overhead * months : 0;
    const cost = salary + payout + ads + other;
    return { id: a.id, name: a.name, active: a.active, deals: mine.length, leads: myLeads, commission, payout, salary, ads, other, cost, profit: commission - cost, roi: cost ? commission / cost : null };
  }).filter((r) => r.active || r.commission || r.salary).sort((a, b) => b.profit - a.profit);

  const sum = (k: "commission" | "payout" | "salary" | "ads" | "other" | "cost" | "profit") => rows.reduce((s, r) => s + r[k], 0);
  return { from, to, months, overhead, adSpend, rows, total: { commission: sum("commission"), payout: sum("payout"), salary: sum("salary"), ads: sum("ads"), other: sum("other"), cost: sum("cost"), profit: sum("profit") } };
}
