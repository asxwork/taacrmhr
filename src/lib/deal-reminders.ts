// Daily deal reminders (from the daily job): down payments due today / tomorrow / overdue and plan instalments due
// soon, to the deal's responsible agent; stale listings ("Still available?") to the listing's agent.
import { db } from "./db";
import { notify } from "./notify";
import { fmtPKR } from "./crm";

const DAY = 86_400_000;
export async function runDealReminders(now = new Date()) {
  const today = new Date(new Date(now).setHours(0, 0, 0, 0));
  let sent = 0;
  // Down payments: tomorrow, today, and 1 / 3 / 7 days late.
  const deals = await db.deal.findMany({ where: { downPaymentPaidAt: null, downPaymentDue: { lte: new Date(+today + 2 * DAY) }, stage: { kind: "open" }, ownerId: { not: null } }, select: { id: true, title: true, ownerId: true, downPaymentDue: true, downPaymentAmount: true, contact: { select: { name: true } } } });
  for (const d of deals) {
    const days = Math.round((+new Date(d.downPaymentDue!).setHours(0, 0, 0, 0) - +today) / DAY);
    const when = days === 1 ? "tomorrow" : days === 0 ? "today" : [-1, -3, -7].includes(days) ? `${-days} day${days === -1 ? "" : "s"} late` : null;
    if (!when) continue;
    await notify(d.ownerId, `Down payment ${when}: ${d.contact?.name ?? d.title}`, { body: `${d.title}${d.downPaymentAmount ? ` · ${fmtPKR(d.downPaymentAmount)}` : ""}. Mark it received on the deal when paid.`, link: `/crm/deals/${d.id}`, priority: days < 0 ? "high" : "normal" }).catch(() => {});
    sent++;
  }
  // Payment plan instalments: due in 3 days, and today.
  const inst = await db.installment.findMany({ where: { dueDate: { gte: today, lt: new Date(+today + 4 * DAY) } }, select: { id: true, label: true, amount: true, paidAmount: true, dueDate: true, plan: { select: { deal: { select: { id: true, title: true, ownerId: true, stage: { select: { kind: true } }, contact: { select: { name: true } } } } } } } });
  for (const i of inst) {
    const deal = i.plan.deal;
    if (i.paidAmount >= i.amount || deal.stage.kind === "lost" || !deal.ownerId) continue;
    const days = Math.round((+new Date(i.dueDate).setHours(0, 0, 0, 0) - +today) / DAY);
    if (days !== 0 && days !== 3) continue;
    await notify(deal.ownerId, `${i.label} due ${days ? "in 3 days" : "today"}: ${deal.contact?.name ?? deal.title}`, { body: `${fmtPKR(i.amount - i.paidAmount)} · remind the client.`, link: `/crm/deals/${deal.id}/payments` }).catch(() => {});
    sent++;
  }
  // Listings not touched in 30 days: ask the agent once a month whether they're still available.
  const stale = await db.unit.findMany({ where: { status: "available", ownerId: { not: null }, updatedAt: { lt: new Date(+today - 30 * DAY) }, OR: [{ staleAskedAt: null }, { staleAskedAt: { lt: new Date(+today - 30 * DAY) } }] }, select: { id: true, ownerId: true }, take: 2000 });
  const byOwner = new Map<string, string[]>();
  for (const u of stale) byOwner.set(u.ownerId!, [...(byOwner.get(u.ownerId!) ?? []), u.id]);
  for (const [owner, ids] of byOwner) {
    await notify(owner, `${ids.length} listing${ids.length === 1 ? "" : "s"} not updated in 30 days — still available?`, { body: "Open each one and confirm it's available, update the price, or mark it sold / off market.", link: "/inventory?stale=1" }).catch(() => {});
    await db.unit.updateMany({ where: { id: { in: ids } }, data: { staleAskedAt: now } });
    sent++;
  }
  return sent;
}
