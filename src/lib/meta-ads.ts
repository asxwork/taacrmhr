// Meta ad accounts, live: what is running right now, spend, results and cost per lead, read from the Meta Marketing
// API like Ads Manager but as a report the boss can read. The token (a System User token with ads_read) is stored
// sealed; META_ADS_TOKEN on the server works too. Leads Meta reports are compared with the leads that actually
// reached AMS for the same campaign (Lead.campaign), so the real cost per lead is visible.
import { db } from "./db";
import { forget, memo } from "./memo";
import { openSecret, sealSecret } from "./softphone";

const GRAPH = "https://graph.facebook.com/v21.0";
const KEY = "meta.ads";

type Stored = { tokenSealed?: string | null; accounts?: string[] };
export type MetaConfig = { token: string | null; accounts: string[]; fromServer: boolean };

export async function metaConfig(): Promise<MetaConfig> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  let s: Stored = {};
  try { s = row ? JSON.parse(row.value) : {}; } catch {}
  const env = process.env.META_ADS_TOKEN || "";
  return { token: env || openSecret(s.tokenSealed ?? null), accounts: s.accounts ?? [], fromServer: !!env };
}

export async function saveMetaConfig(patch: { token?: string; accounts?: string[] }) {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  let s: Stored = {};
  try { s = row ? JSON.parse(row.value) : {}; } catch {}
  if (patch.token !== undefined) s.tokenSealed = patch.token ? sealSecret(patch.token) : null;
  if (patch.accounts) s.accounts = [...new Set(patch.accounts.map((a) => a.trim().replace(/^act_/, "")).filter((a) => /^\d{5,20}$/.test(a)))];
  await db.setting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(s) }, create: { key: KEY, value: JSON.stringify(s) } });
  forget("meta:ads");
}

export const PERIODS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last_7d", label: "Last 7 days" },
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
] as const;
export type Period = (typeof PERIODS)[number]["key"];

/** Meta's "lead" results (instant forms, website leads, messaging leads). */
const LEAD_ACTIONS = ["lead", "onsite_conversion.lead_grouped", "leadgen_grouped", "offsite_conversion.fb_pixel_lead", "onsite_conversion.messaging_first_reply"];
type Action = { action_type: string; value: string };
const leadsOf = (actions?: Action[]) => {
  if (!actions) return 0;
  // The grouped types already include the others; take the biggest single family so nothing is counted twice.
  return Math.max(0, ...LEAD_ACTIONS.map((t) => Number(actions.find((a) => a.action_type === t)?.value ?? 0)));
};

async function graph<T>(path: string, token: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" }).catch((e: Error) => { throw new Error(`Couldn't reach Meta (${e.message}). Try again in a minute.`); });
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
  if (!res.ok || j.error) {
    const m = j.error?.message ?? `HTTP ${res.status}`;
    throw new Error(j.error?.code === 190 ? "The Meta token has expired or was revoked. Paste a new one in the settings below." : /permission|ads_read/i.test(m) ? `Meta says the token can't read this ad account (${m}). Give the System User access to the account with ads_read.` : `Meta: ${m}`);
  }
  return j;
}

export type CampaignRow = {
  id: string; name: string; status: string; objective: string | null; dailyBudget: number | null; lifetimeBudget: number | null;
  spend: number; impressions: number; reach: number; clicks: number; ctr: number; cpc: number; cpm: number; leads: number; cpl: number | null;
  amsLeads: number; amsCpl: number | null;
};
export type AccountReport = {
  id: string; name: string; currency: string; status: string; balance: number | null; spentAllTime: number | null;
  spend: number; leads: number; impressions: number; clicks: number; activeCampaigns: number; amsLeads: number;
  campaigns: CampaignRow[]; error?: string;
};

const ACCOUNT_STATUS: Record<number, string> = { 1: "Active", 2: "Disabled", 3: "Unsettled (payment due)", 7: "Pending review", 9: "In grace period", 100: "Pending closure", 101: "Closed" };

/** Period → dates, for counting AMS leads the same way (Pakistan time). */
function periodDates(p: Period) {
  const pk = new Date(Date.now() + 5 * 3600_000);
  const day = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 5 * 3600_000);
  const today = day(pk);
  const DAY = 864e5;
  switch (p) {
    case "today": return { from: today, to: new Date() };
    case "yesterday": return { from: new Date(+today - DAY), to: today };
    case "last_7d": return { from: new Date(+today - 7 * DAY), to: today };
    case "this_month": return { from: day(new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), 1))), to: new Date() };
    case "last_month": return { from: day(new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth() - 1, 1))), to: day(new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), 1))) };
  }
}

async function accountReport(id: string, token: string, period: Period): Promise<AccountReport> {
  const base = { id, name: `act_${id}`, currency: "PKR", status: "—", balance: null, spentAllTime: null, spend: 0, leads: 0, impressions: 0, clicks: 0, activeCampaigns: 0, amsLeads: 0, campaigns: [] };
  try {
    type Acc = { name: string; currency: string; account_status: number; balance?: string; amount_spent?: string };
    type Camp = { id: string; name: string; effective_status: string; objective?: string; daily_budget?: string; lifetime_budget?: string };
    type Ins = { campaign_id: string; spend?: string; impressions?: string; reach?: string; clicks?: string; ctr?: string; cpc?: string; cpm?: string; actions?: Action[] };
    const [acc, camps, ins] = await Promise.all([
      graph<Acc>(`act_${id}`, token, { fields: "name,currency,account_status,balance,amount_spent" }),
      graph<{ data: Camp[] }>(`act_${id}/campaigns`, token, { fields: "id,name,effective_status,objective,daily_budget,lifetime_budget", limit: "300" }),
      graph<{ data: Ins[] }>(`act_${id}/insights`, token, { level: "campaign", date_preset: period, fields: "campaign_id,spend,impressions,reach,clicks,ctr,cpc,cpm,actions", limit: "500" }),
    ]);
    // Meta money is in the account currency; budgets and balance come in the smallest unit (paisa / cents).
    const minor = (v?: string) => (v ? Number(v) / 100 : null);
    const { from, to } = periodDates(period);
    const names = camps.data.map((c) => c.name);
    const ams = names.length ? await db.lead.groupBy({ by: ["campaign"], where: { campaign: { in: names }, createdAt: { gte: from, lt: to } }, _count: true }) : [];
    const amsBy = new Map(ams.map((a) => [a.campaign, a._count]));
    const rows: CampaignRow[] = camps.data.map((c) => {
      const i = ins.data.find((x) => x.campaign_id === c.id);
      const spend = Number(i?.spend ?? 0), leads = leadsOf(i?.actions), amsLeads = amsBy.get(c.name) ?? 0;
      return {
        id: c.id, name: c.name, status: c.effective_status, objective: c.objective ?? null, dailyBudget: minor(c.daily_budget), lifetimeBudget: minor(c.lifetime_budget),
        spend, impressions: Number(i?.impressions ?? 0), reach: Number(i?.reach ?? 0), clicks: Number(i?.clicks ?? 0), ctr: Number(i?.ctr ?? 0), cpc: Number(i?.cpc ?? 0), cpm: Number(i?.cpm ?? 0),
        leads, cpl: leads ? spend / leads : null, amsLeads, amsCpl: amsLeads ? spend / amsLeads : null,
      };
    }).filter((r) => r.status === "ACTIVE" || r.spend > 0).sort((a, b) => b.spend - a.spend);
    const sum = (k: "spend" | "leads" | "impressions" | "clicks" | "amsLeads") => rows.reduce((a, r) => a + r[k], 0);
    return {
      ...base, name: acc.name, currency: acc.currency, status: ACCOUNT_STATUS[acc.account_status] ?? String(acc.account_status),
      balance: minor(acc.balance), spentAllTime: minor(acc.amount_spent),
      spend: sum("spend"), leads: sum("leads"), impressions: sum("impressions"), clicks: sum("clicks"), amsLeads: sum("amsLeads"),
      activeCampaigns: rows.filter((r) => r.status === "ACTIVE").length, campaigns: rows,
    };
  } catch (e) {
    return { ...base, error: (e as Error).message };
  }
}

/** Every connected ad account for the period. Cached for 10 minutes (Meta rate-limits). */
export async function metaAdsReport(period: Period) {
  const cfg = await metaConfig();
  if (!cfg.token || !cfg.accounts.length) return null;
  return memo(`meta:ads:${period}`, 10 * 60_000, async () => ({ at: new Date(), accounts: await Promise.all(cfg.accounts.map((a) => accountReport(a, cfg.token!, period))) }));
}

/** The ad accounts this token can see (for picking them in settings). */
export async function metaAccountsForToken(token: string) {
  const r = await graph<{ data: { account_id: string; name: string; account_status: number }[] }>("me/adaccounts", token, { fields: "account_id,name,account_status", limit: "100" });
  return r.data.map((a) => ({ id: a.account_id, name: a.name, status: ACCOUNT_STATUS[a.account_status] ?? "" }));
}
