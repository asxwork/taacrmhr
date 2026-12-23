// Finance → Meta ads reconciliation. Reads the bank statement (picks out the Meta / Facebook debits) and Meta's own
// exports (Billing → Payment activity, and/or an Ads Manager campaign report), matches each bank debit to the Meta
// charge it paid, and splits the difference out as bank charges & tax. Nothing is saved until "Create entries".
import { readSheetRows, readStatement, sheetDate, sheetNum } from "./finance-bank";

export type BankDebit = { date: string; amount: number; description: string };
export type MetaPayment = { date: string; amount: number; account: string; txn: string; net?: number; tax?: number };
export type MetaCampaign = { account: string; campaign: string; spent: number; from: string | null; to: string | null; net?: number; tax?: number; invoice?: string };
export type Match = { bank: BankDebit | null; meta: MetaPayment | null; charges: number; pct: number | null; flag: string | null };

const META_RE = /facebk|facebook|\bmeta\b|meta platforms|metaplatforms|fb\s?ads|\bfb\b.*ads|instagram/i;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Bank statement → only the money that went out to Meta. */
export async function readBankForMeta(name: string, buf: ArrayBuffer): Promise<{ debits: BankDebit[]; total: number; other: number }> {
  const lines = await readStatement(name, buf);
  const out = lines.filter((l) => l.direction === "out");
  const debits = out.filter((l) => META_RE.test(l.description)).map((l) => ({ date: iso(l.date), amount: l.amount, description: l.description }));
  return { debits, total: out.length, other: out.length - debits.length };
}

/** A Meta export: Payment activity (date, transaction id, amount) or a campaign report (campaign name, amount spent). */
export async function readMetaFile(name: string, buf: ArrayBuffer): Promise<{ kind: "invoices" | "payments" | "campaigns" | "unknown"; payments: MetaPayment[]; campaigns: MetaCampaign[] }> {
  const rows = await readSheetRows(name, buf);
  const low = (r: unknown[]) => r.map((c) => clean(c).toLowerCase());
  const fileAccount = name.replace(/\.(csv|xlsx?)$/i, "").replace(/[-_]+/g, " ").replace(/\b(billing|payment|activity|transactions?|campaigns?|report|export|meta|ads?)\b/gi, "").replace(/\s+/g, " ").trim() || name;
  // Meta → Billing → Reports → "Invoice and campaign": one row per invoice × campaign. Each invoice is one charge
  // (invoice total = what Meta took, incl. Meta's tax); each row is that campaign's share.
  const ih = rows.findIndex((r) => { const l = low(r); return l.some((c) => c.includes("invoice number")) && l.some((c) => c.includes("total amount") || c.includes("campaign amount")); });
  if (ih >= 0) {
    const h = low(rows[ih]!);
    const col = (...names: string[]) => h.findIndex((c) => names.some((n) => c === n || c.startsWith(n)));
    const cInv = col("invoice number"), cDate = col("issue date", "invoice date", "date"), cNet = col("invoice net amount"), cTax = col("invoice tax amount"), cTot = col("invoice total amount", "invoice amount");
    const cAccName = col("ad account name", "advertiser"), cAccId = col("ad account id"), cCamp = col("campaign name"), cCAmt = col("campaign amount"), cCTax = col("campaign tax amount"), cCTot = col("campaign total amount");
    const cStatus = col("payment status");
    const inv = new Map<string, MetaPayment>();
    const campaigns: MetaCampaign[] = [];
    for (const r of rows.slice(ih + 1)) {
      const no = clean(r[cInv]); const d = cDate >= 0 ? sheetDate(r[cDate]) : null;
      if (!no || !d) continue;
      if (cStatus >= 0 && /fail|declin|void|cancel/i.test(clean(r[cStatus]))) continue;
      const account = (cAccName >= 0 ? clean(r[cAccName]) : "") || (cAccId >= 0 ? clean(r[cAccId]) : "") || fileAccount;
      if (!inv.has(no)) {
        const tot = cTot >= 0 ? Math.abs(sheetNum(r[cTot])) : 0, net = cNet >= 0 ? Math.abs(sheetNum(r[cNet])) : 0, tax = cTax >= 0 ? Math.abs(sheetNum(r[cTax])) : 0;
        inv.set(no, { date: iso(d), amount: tot || net + tax, account, txn: no, net, tax });
      }
      const camp = cCamp >= 0 ? clean(r[cCamp]) : "";
      const cTotal = cCTot >= 0 ? Math.abs(sheetNum(r[cCTot])) : 0, cNetAmt = cCAmt >= 0 ? Math.abs(sheetNum(r[cCAmt])) : 0, cTaxAmt = cCTax >= 0 ? Math.abs(sheetNum(r[cCTax])) : 0;
      if (camp && (cTotal || cNetAmt)) campaigns.push({ account, campaign: camp, spent: cTotal || cNetAmt + cTaxAmt, net: cNetAmt, tax: cTaxAmt, from: iso(d), to: iso(d), invoice: no });
    }
    // An invoice with no total column: add up its campaign lines.
    for (const p of inv.values()) if (!p.amount) p.amount = campaigns.filter((c) => c.invoice === p.txn).reduce((t, c) => t + c.spent, 0);
    return { kind: "invoices", payments: [...inv.values()].filter((p) => p.amount > 0), campaigns };
  }
  // Campaign report
  const ch = rows.findIndex((r) => { const l = low(r); return l.some((c) => c.includes("campaign name")) && l.some((c) => c.startsWith("amount spent") || c === "spend" || c.startsWith("cost")); });
  if (ch >= 0) {
    const h = low(rows[ch]!);
    const cName = h.findIndex((c) => c.includes("campaign name")), cSpent = h.findIndex((c) => c.startsWith("amount spent") || c === "spend" || c.startsWith("cost"));
    const cAcc = h.findIndex((c) => c === "account name" || c === "ad account name" || c === "account");
    const cFrom = h.findIndex((c) => c.includes("reporting starts") || c === "day" || c === "starts"), cTo = h.findIndex((c) => c.includes("reporting ends") || c === "ends");
    const campaigns: MetaCampaign[] = [];
    for (const r of rows.slice(ch + 1)) {
      const campaign = clean(r[cName]); const spent = Math.abs(sheetNum(r[cSpent]));
      if (!campaign || !spent || /^total/i.test(campaign)) continue;
      const f = cFrom >= 0 ? sheetDate(r[cFrom]) : null, t = cTo >= 0 ? sheetDate(r[cTo]) : null;
      campaigns.push({ account: cAcc >= 0 ? clean(r[cAcc]) || fileAccount : fileAccount, campaign, spent, from: f ? iso(f) : null, to: t ? iso(t) : null });
    }
    return { kind: "campaigns", payments: [], campaigns };
  }
  // Payment activity
  const ph = rows.findIndex((r) => { const l = low(r); return l.some((c) => c.includes("date")) && l.some((c) => c.includes("amount")) && l.some((c) => c.includes("transaction") || c.includes("payment") || c.includes("reference")); });
  if (ph >= 0) {
    const h = low(rows[ph]!);
    const cDate = h.findIndex((c) => c.includes("date")), cAmt = h.findIndex((c) => c.includes("amount"));
    const cTxn = h.findIndex((c) => c.includes("transaction id") || c === "transaction" || c.includes("reference")), cAcc = h.findIndex((c) => c === "account" || c.includes("account name") || c.includes("ad account"));
    const cStatus = h.findIndex((c) => c.includes("status"));
    const payments: MetaPayment[] = [];
    for (const r of rows.slice(ph + 1)) {
      const d = sheetDate(r[cDate]); const amount = Math.abs(sheetNum(r[cAmt]));
      if (!d || !amount) continue;
      if (cStatus >= 0 && /fail|declin|refund|void/i.test(clean(r[cStatus]))) continue;
      payments.push({ date: iso(d), amount, account: cAcc >= 0 ? clean(r[cAcc]) || fileAccount : fileAccount, txn: cTxn >= 0 ? clean(r[cTxn]) : "" });
    }
    return { kind: "payments", payments, campaigns: [] };
  }
  return { kind: "unknown", payments: [], campaigns: [] };
}

/**
 * Pairs each Meta charge with the bank debit that paid it: within 4 days, and the bank took the same or a little more
 * (bank FX + fees + tax, up to 35%). Closest date first, then the smallest extra. What's left is listed unmatched.
 */
export function matchMeta(debits: BankDebit[], payments: MetaPayment[]): Match[] {
  const day = (s: string) => new Date(`${s}T12:00:00`).getTime() / 864e5;
  const used = new Set<number>();
  const out: Match[] = [];
  const pays = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  for (const p of pays) {
    let best = -1, score = Infinity;
    debits.forEach((d, i) => {
      if (used.has(i)) return;
      const dd = Math.abs(day(d.date) - day(p.date)), ratio = d.amount / p.amount;
      if (dd > 4 || ratio < 0.999 || ratio > 1.35) return;
      const sc = dd * 10 + (ratio - 1) * 100;
      if (sc < score) { score = sc; best = i; }
    });
    if (best >= 0) {
      used.add(best);
      const b = debits[best]!, charges = Math.round((b.amount - p.amount) * 100) / 100;
      const pct = Math.round((charges / p.amount) * 1000) / 10;
      out.push({ bank: b, meta: p, charges, pct, flag: pct > 12 ? "Extra above 12% — check this one" : null });
    } else out.push({ bank: null, meta: p, charges: 0, pct: null, flag: "No bank debit found for this Meta charge (another card or month?)" });
  }
  debits.forEach((d, i) => { if (!used.has(i)) out.push({ bank: d, meta: null, charges: 0, pct: null, flag: "Bank debit with no Meta charge — upload that ad account's payment activity" }); });
  return out.sort((a, b) => (a.bank?.date ?? a.meta?.date ?? "").localeCompare(b.bank?.date ?? b.meta?.date ?? ""));
}
