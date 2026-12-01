// Marketing: campaigns and ad spend, ad accounts treated like prepaid wallets (top-ups in, spend out), the automatic
// split of a payment into ad credit / tax / bank charges, bank-line matching, and each campaign's real results
// (leads, contacted, visits, deals, return) worked out from the CRM.
import type { Prisma } from "@prisma/client";
import { db } from "./db";

export const CHANNELS = [
  ["meta", "Facebook / Instagram (Meta)"], ["google", "Google / YouTube"], ["tiktok", "TikTok"], ["zameen", "Zameen"], ["graana", "Graana"],
  ["olx", "OLX"], ["linkedin", "LinkedIn"], ["sms", "SMS / WhatsApp blast"], ["expo", "Expo / event"], ["print", "Print / billboard"], ["other", "Other"],
] as const;
export const channelName = (c: string) => CHANNELS.find(([k]) => k === c)?.[1] ?? c;
export const CAMPAIGN_STATUS = [["planned", "Planned"], ["active", "Active"], ["paused", "Paused"], ["done", "Finished"]] as const;
/** Words that usually identify each channel's lines on a bank or card statement. */
export const DEFAULT_BANK_WORDS: Record<string, string> = { meta: "FACEBK, FACEBOOK, META", google: "GOOGLE ADS, GOOGLE*ADS, GOOGLE", tiktok: "TIKTOK", linkedin: "LINKEDIN", zameen: "ZAMEEN", graana: "GRAANA", olx: "OLX" };
/** Small lines next to a payment that are its charges (bank fee, FED / excise, withholding, exchange). */
export const CHARGE_WORDS = /charge|fee|fed\b|excise|tax|wht|w\.h\.t|commission|exchange|fx|levy|duty/i;

/** What left the bank → ad credit + tax (the platform's rate) + bank charges. `extra` = charges paid as separate lines. */
export function splitTopUp(total: number, taxPct: number, extra = 0) {
  const main = Math.max(0, total - extra);
  const credit = Math.round((main / (1 + (taxPct || 0) / 100)) * 100) / 100;
  return { total, credit, tax: Math.round((main - credit) * 100) / 100, charges: Math.round(extra * 100) / 100 };
}

const words = (s: string | null | undefined) => (s ?? "").split(",").map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 3);

/** Unmatched money-out bank lines that look like this platform's payments (newest first). */
export async function bankCandidates(platform: { bankWords: string | null; channel: string }, take = 50) {
  const ws = words(platform.bankWords ?? DEFAULT_BANK_WORDS[platform.channel]);
  if (!ws.length) return [];
  const lines = await db.finBankLine.findMany({ where: { direction: "out", entryId: null, ignored: false }, orderBy: { date: "desc" }, take: 2000 });
  return lines.filter((l) => ws.some((w) => l.description.toLowerCase().includes(w))).slice(0, take);
}

/** Charge lines on the same account within 2 days of a payment line (bank fee, FED, exchange…), not yet used. */
export async function nearbyCharges(line: { id: string; accountId: string; date: Date; amount: number }) {
  const lines = await db.finBankLine.findMany({ where: { accountId: line.accountId, direction: "out", entryId: null, ignored: false, id: { not: line.id }, date: { gte: new Date(+line.date - 2 * 86_400_000), lte: new Date(+line.date + 2 * 86_400_000) } } });
  return lines.filter((l) => CHARGE_WORDS.test(l.description) && l.amount < line.amount * 0.25);
}

/** The Finance category ad payments go under (the existing marketing / advertising one, else "Marketing" is made). */
export async function adsCategory() {
  const cats = await db.finCategory.findMany({ where: { personal: false }, select: { id: true, name: true, parentId: true } });
  const hit = cats.find((c) => /^(ads|advertis|digital ads|social media ads)/i.test(c.name)) ?? cats.find((c) => /marketing|advertis/i.test(c.name) && !c.parentId);
  if (hit) return hit.id;
  return (await db.finCategory.create({ data: { name: "Marketing" } })).id;
}

/** Leads that count for a campaign: came in between its dates and match its source, project and words. */
export function campaignLeadWhere(c: { startDate: Date; endDate: Date | null; sourceId: string | null; projectId: string | null; matchText: string | null }): Prisma.LeadWhereInput {
  const end = c.endDate ? new Date(+c.endDate + 86_400_000 - 1) : undefined;
  const and: Prisma.LeadWhereInput[] = [{ createdAt: { gte: c.startDate, ...(end && { lte: end }) } }];
  if (c.sourceId) and.push({ sourceId: c.sourceId });
  if (c.projectId) and.push({ projectId: c.projectId });
  const ws = words(c.matchText);
  if (ws.length) and.push({ OR: ws.flatMap((w) => [{ campaign: { contains: w } }, { sourceInfo: { contains: w } }]) });
  return { AND: and };
}

export type CampaignStats = {
  spend: number; overhead: number; cost: number; leads: number; contacted: number; junk: number; visits: number;
  deals: number; value: number; commission: number; cpl: number | null; cpd: number | null; roi: number | null;
};

/** Tax and charges on top of every rupee of ad credit, per ad account (from its top-ups). */
export async function overheadByPlatform() {
  const t = await db.mktTopUp.groupBy({ by: ["platformId"], _sum: { credit: true, tax: true, charges: true } });
  return new Map(t.map((r) => [r.platformId, (r._sum.credit ?? 0) > 0 ? ((r._sum.tax ?? 0) + (r._sum.charges ?? 0)) / (r._sum.credit ?? 1) : 0]));
}

/** Each campaign's results. `range` limits spend and leads to a period (for a month view). */
export async function campaignStats(campaigns: { id: string; platformId: string | null; startDate: Date; endDate: Date | null; sourceId: string | null; projectId: string | null; matchText: string | null }[], range?: { from: Date; to: Date }) {
  const out = new Map<string, CampaignStats & { leadIds: string[] }>();
  if (!campaigns.length) return out;
  const [spend, overhead] = await Promise.all([
    db.mktSpend.groupBy({ by: ["campaignId"], where: { campaignId: { in: campaigns.map((c) => c.id) }, ...(range && { date: { gte: range.from, lte: range.to } }) }, _sum: { amount: true } }),
    overheadByPlatform(),
  ]);
  for (const c of campaigns) {
    const where: Prisma.LeadWhereInput = range ? { AND: [campaignLeadWhere(c), { createdAt: { gte: range.from, lte: range.to } }] } : campaignLeadWhere(c);
    const leads = await db.lead.findMany({ where, select: { id: true, status: { select: { kind: true, systemKey: true, name: true } } } });
    const ids = leads.map((l) => l.id);
    const [touched, visits, deals] = ids.length ? await Promise.all([
      db.activity.groupBy({ by: ["leadId"], where: { leadId: { in: ids }, type: { not: "system" }, doneAt: { not: null } } }),
      db.activity.groupBy({ by: ["leadId"], where: { leadId: { in: ids }, type: "visit", OR: [{ doneAt: { not: null } }, { checkInAt: { not: null } }] } }),
      db.deal.findMany({ where: { leadId: { in: ids }, stage: { kind: "won" } }, select: { value: true, commissionAmount: true } }),
    ]) : [[], [], []];
    const touchedSet = new Set(touched.map((t) => t.leadId));
    const contacted = leads.filter((l) => touchedSet.has(l.id) || !(l.status.systemKey === "new" || /^new request$/i.test(l.status.name))).length;
    const s = spend.find((x) => x.campaignId === c.id)?._sum.amount ?? 0;
    const oh = s * (c.platformId ? overhead.get(c.platformId) ?? 0 : 0);
    const cost = s + oh;
    const value = deals.reduce((a, d) => a + (d.value ?? 0), 0), commission = deals.reduce((a, d) => a + (d.commissionAmount ?? 0), 0);
    out.set(c.id, {
      spend: s, overhead: oh, cost, leads: leads.length, contacted, junk: leads.filter((l) => l.status.kind === "junk").length, visits: visits.length,
      deals: deals.length, value, commission, cpl: leads.length && cost ? cost / leads.length : null, cpd: deals.length && cost ? cost / deals.length : null,
      roi: cost && deals.length ? (commission - cost) / cost : null, leadIds: ids,
    });
  }
  return out;
}

/** Each ad account's balance: ad credit loaded minus spend given to its campaigns. */
export async function platformBalances() {
  const [platforms, tops, spend] = await Promise.all([
    db.mktPlatform.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] }),
    db.mktTopUp.groupBy({ by: ["platformId"], _sum: { total: true, credit: true, tax: true, charges: true }, _count: true }),
    db.mktCampaign.findMany({ where: { platformId: { not: null } }, select: { id: true, platformId: true } }),
  ]);
  const spentBy = new Map<string, number>();
  if (spend.length) {
    const sums = await db.mktSpend.groupBy({ by: ["campaignId"], where: { campaignId: { in: spend.map((c) => c.id) } }, _sum: { amount: true } });
    for (const s of sums) { const p = spend.find((c) => c.id === s.campaignId)?.platformId; if (p) spentBy.set(p, (spentBy.get(p) ?? 0) + (s._sum.amount ?? 0)); }
  }
  return platforms.map((p) => {
    const t = tops.find((x) => x.platformId === p.id);
    const credit = t?._sum.credit ?? 0, spent = spentBy.get(p.id) ?? 0;
    return { ...p, paid: t?._sum.total ?? 0, credit, tax: t?._sum.tax ?? 0, charges: t?._sum.charges ?? 0, topUps: t?._count ?? 0, spent, balance: credit - spent };
  });
}

/** Lists for the campaign form. */
export async function campaignFormOptions() {
  const [platforms, projects, sources, people] = await Promise.all([
    db.mktPlatform.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.leadSource.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { platforms, projects, sources, people };
}

export const pkr = (n: number | null | undefined) => (n == null ? "—" : `Rs ${Math.round(n).toLocaleString("en-PK")}`);
