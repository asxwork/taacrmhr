// Monthly bills found in the finance entries: K-Electric, SSGC, PTCL / internet, rent, subscriptions… paid again and
// again, so they can become monthly bills in one click (and the past payments count as paid).
import { subMonths } from "date-fns";
import { db } from "./db";

export const DISMISSED_KEY = "finance.billSuggest.dismissed";

/** Known bill words → the bill's name. First match wins, so specific names come first. */
const KNOWN: [RegExp, string][] = [
  [/\bk[\s-]?electric\b|\bkesc\b|\bke bill\b|electricity|electric bill|bijli/i, "K-Electric"],
  [/\blesco\b|\biesco\b|\bfesco\b|\bmepco\b|\bgepco\b|\bpesco\b|\bhesco\b/i, "Electricity"],
  [/\bssgc\b|\bsngpl\b|sui gas|gas bill/i, "Gas (SSGC)"],
  [/\bkwsc\b|\bkwsb\b|water board|water bill|water tanker|tanker/i, "Water"],
  [/\bptcl\b|\bflash ?fiber\b/i, "PTCL"],
  [/storm ?fiber|nayatel|\bwateen\b|\bcybernet\b|\btransworld\b|internet|wi-?fi|broadband/i, "Internet"],
  [/\bjazz\b|\bzong\b|\bufone\b|\btelenor\b|mobile package|sim package|phone bill/i, "Mobile packages"],
  [/\brent\b|kiraya|office rent/i, "Office rent"],
  [/maintenance charges|building maintenance|society charges|service charges/i, "Maintenance charges"],
  [/security guard|guard salary|security company/i, "Security"],
  [/google workspace|g ?suite|gmail/i, "Google Workspace"],
  [/microsoft|office 365|\bm365\b/i, "Microsoft 365"],
  [/hostinger|hosting|domain|\bvps\b|server/i, "Hosting & domain"],
  [/\bcanva\b/i, "Canva"], [/capcut/i, "CapCut"], [/\bzoom\b/i, "Zoom"], [/chat ?gpt|openai|claude|anthropic/i, "AI tools"],
  [/netflix|youtube premium|spotify/i, "Subscriptions"],
  [/zameen|graana|bayut|property finder|olx/i, "Property portals"],
  [/\bmeta\b|facebook ads?|instagram ads?|\bfb ads?\b|boost/i, "Meta ads"],
  [/google ads|adwords/i, "Google ads"],
  [/generator|genset|diesel for gen/i, "Generator fuel"],
  [/cleaning|sweeper|janitor/i, "Cleaning"],
  [/drinking water|nestle|water bottles|aquafina/i, "Drinking water"],
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The bill an entry belongs to, by its words (null when it isn't a known bill). */
export function billKey(text: string) {
  return KNOWN.find(([re]) => re.test(text))?.[1] ?? null;
}

type E = { id: string; date: Date; amount: number; description: string; party: string | null; categoryId: string | null; accountId: string | null; category: { name: string } | null };
const textOf = (e: E) => `${e.description} ${e.party ?? ""} ${e.category?.name ?? ""}`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
const mostCommon = <T,>(xs: (T | null)[]) => { const m = new Map<T, number>(); for (const x of xs) if (x != null) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };

export type BillSuggestion = { key: string; name: string; months: number; amount: number; last: { date: Date; amount: number }; day: number; categoryId: string | null; categoryName: string | null; accountId: string | null; party: string | null; entryIds: string[] };

/**
 * Expenses of the last 6 months not linked to a monthly bill, grouped by bill (known words first, then the same
 * "paid to"), kept when they were paid in at least 2 different months. Bills that already exist are left out.
 */
export async function suggestBills(): Promise<BillSuggestion[]> {
  const since = subMonths(new Date(), 6);
  const [entries, bills, dismissedRow] = await Promise.all([
    db.finEntry.findMany({ where: { kind: "expense", recurringId: null, date: { gte: since } }, select: { id: true, date: true, amount: true, description: true, party: true, categoryId: true, accountId: true, category: { select: { name: true } } }, orderBy: { date: "asc" } }),
    db.finRecurring.findMany({ select: { name: true, party: true } }),
    db.setting.findUnique({ where: { key: DISMISSED_KEY } }),
  ]);
  const dismissed = new Set<string>(JSON.parse(dismissedRow?.value || "[]"));
  const have = new Set(bills.flatMap((b) => [billKey(`${b.name} ${b.party ?? ""}`), norm(b.name), b.party ? norm(b.party) : null]).filter(Boolean) as string[]);
  const groups = new Map<string, { name: string; items: E[] }>();
  for (const e of entries) {
    const k = billKey(textOf(e));
    const key = k ?? (e.party && norm(e.party).length > 2 ? `party:${norm(e.party)}` : null);
    if (!key) continue;
    const g = groups.get(key) ?? { name: k ?? e.party!.trim(), items: [] };
    g.items.push(e); groups.set(key, g);
  }
  const out: BillSuggestion[] = [];
  for (const [key, g] of groups) {
    if (dismissed.has(key) || have.has(g.name) || have.has(norm(g.name)) || have.has(key.replace(/^party:/, ""))) continue;
    const months = new Set(g.items.map((e) => e.date.toISOString().slice(0, 7)));
    // A supplier paid now and then isn't a monthly bill: "paid to" groups need 3 months, known bills 2.
    if (months.size < (key.startsWith("party:") ? 3 : 2)) continue;
    // One amount per month (a bill paid in two parts counts once, added up).
    const perMonth = [...months].map((m) => g.items.filter((e) => e.date.toISOString().slice(0, 7) === m).reduce((s, e) => s + e.amount, 0));
    const last = g.items.at(-1)!;
    out.push({
      key, name: g.name, months: months.size, amount: Math.round(median(perMonth)), last: { date: last.date, amount: last.amount },
      day: Math.round(median(g.items.map((e) => e.date.getDate()))) || 1,
      categoryId: mostCommon(g.items.map((e) => e.categoryId)), categoryName: mostCommon(g.items.map((e) => e.category?.name ?? null)),
      accountId: mostCommon(g.items.map((e) => e.accountId)), party: mostCommon(g.items.map((e) => e.party?.trim() || null)), entryIds: g.items.map((e) => e.id),
    });
  }
  return out.sort((a, b) => b.months - a.months || b.amount - a.amount);
}

/** This month's unlinked entries that look like each bill (so a K-Electric entry made in Entries marks it paid). */
export async function autoLinkPayments(bills: { id: string; name: string; party: string | null }[], from: Date, to: Date) {
  if (!bills.length) return;
  const entries = await db.finEntry.findMany({ where: { kind: "expense", recurringId: null, date: { gte: from, lte: to } }, select: { id: true, description: true, party: true, category: { select: { name: true } } } });
  for (const b of bills) {
    const k = billKey(`${b.name} ${b.party ?? ""}`);
    const p = b.party ? norm(b.party) : null;
    const hit = entries.find((e) => (k && billKey(`${e.description} ${e.party ?? ""} ${e.category?.name ?? ""}`) === k) || (p && e.party && norm(e.party) === p));
    if (hit) { await db.finEntry.update({ where: { id: hit.id }, data: { recurringId: b.id } }); entries.splice(entries.indexOf(hit), 1); }
  }
}
