// Deals → release commission: the agent is paid their share and the matching expense is recorded in Finance
// (category "Commissions", paid to the agent, from the money holder chosen), so the commission tracker and the
// books always agree. Undo removes that Finance entry again (unless its month is closed).
import { db } from "./db";
import { agentShare } from "./commission-tracker";
import { isClosed, financeConfig } from "./finance";

/** The "Commissions" expense category (made the first time). */
async function commissionCategory() {
  const have = await db.finCategory.findFirst({ where: { name: { in: ["Commissions", "Commission"] }, personal: false } });
  if (have) return have.id;
  const parent = await db.finCategory.findFirst({ where: { parentId: null, name: { contains: "Employee" }, personal: false } });
  return (await db.finCategory.create({ data: { name: "Commissions", parentId: parent?.id ?? null } })).id;
}

export async function releaseCommission(input: { dealId: string; userId: string; amount?: number | null; accountId: string; date?: Date; note?: string | null }) {
  const deal = await db.deal.findUnique({ where: { id: input.dealId }, select: { id: true, title: true, commissionAmount: true, agentSharePct: true, agentPaidAt: true, owner: { select: { id: true, name: true } } } });
  if (!deal) return { error: "Deal not found." };
  if (deal.agentPaidAt) return { error: "This commission was already released." };
  const amount = input.amount && input.amount > 0 ? input.amount : agentShare(deal);
  if (!amount) return { error: "Enter the amount (the deal has no commission amount yet)." };
  const account = await db.finAccount.findFirst({ where: { id: input.accountId, active: true } });
  if (!account) return { error: "Choose which money holder pays it." };
  const date = input.date ?? new Date();
  if (isClosed(date, await financeConfig())) return { error: "That month is closed in Finance; pick a date in an open month." };
  const entry = await db.finEntry.create({ data: {
    kind: "expense", amount, date, accountId: account.id, categoryId: await commissionCategory(), party: deal.owner?.name ?? null,
    description: `Commission: ${deal.title}`, notes: input.note || null, sourceType: "commission", sourceId: deal.id, status: "approved",
    createdById: input.userId, approvedById: input.userId, approvedAt: new Date(),
  } });
  await db.deal.update({ where: { id: deal.id }, data: { agentPaidAt: date, agentPaidAmount: amount, commissionEntryId: entry.id } });
  return { ok: true as const, amount, entryId: entry.id, agentId: deal.owner?.id ?? null, title: deal.title };
}

/** Undo a release: the deal goes back to unpaid and its Finance entry is removed (not in a closed month). */
export async function undoRelease(dealId: string) {
  const deal = await db.deal.findUnique({ where: { id: dealId }, select: { commissionEntryId: true } });
  if (deal?.commissionEntryId) {
    const e = await db.finEntry.findUnique({ where: { id: deal.commissionEntryId }, select: { id: true, date: true } });
    if (e && isClosed(e.date, await financeConfig())) return { error: "The Finance month of this payment is closed; it can't be undone." };
    if (e) await db.finEntry.delete({ where: { id: e.id } });
  }
  await db.deal.update({ where: { id: dealId }, data: { agentPaidAt: null, agentPaidAmount: null, commissionEntryId: null } });
  return { ok: true as const };
}
