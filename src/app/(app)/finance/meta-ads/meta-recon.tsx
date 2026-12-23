"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, Download, FileSpreadsheet, Loader2, Printer, Upload } from "lucide-react";
import { Card } from "@/components/ui";
import { cn } from "@/lib/utils";
import { analyzeMeta, createMetaEntries, type MetaAnalysis } from "./actions";

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
const fmtDate = (s: string | null | undefined) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

/** Upload → match → report → create entries. Everything is worked out in the browser after one read on the server. */
export function MetaRecon({ accounts }: { accounts: { id: string; name: string }[] }) {
  const [res, setRes] = useState<MetaAnalysis | null>(null);
  const [pending, start] = useTransition();
  const [payer, setPayer] = useState(accounts.find((a) => /bank|card|meezan|hbl|ubl|mcb|alfalah/i.test(a.name))?.id ?? accounts[0]?.id ?? "");
  const [done, setDone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Per ad account: Meta charged, Meta's tax, bank paid, extra.
  const byAccount = useMemo(() => {
    const m = new Map<string, { meta: number; metaTax: number; bank: number; matchedMeta: number; invoices: number }>();
    for (const x of res?.matches ?? []) {
      const acc = x.meta?.account ?? "Not matched to an account";
      const a = m.get(acc) ?? { meta: 0, metaTax: 0, bank: 0, matchedMeta: 0, invoices: 0 };
      if (x.meta) { a.meta += x.meta.amount; a.metaTax += x.meta.tax ?? 0; a.invoices++; }
      if (x.bank) a.bank += x.bank.amount;
      if (x.bank && x.meta) a.matchedMeta += x.meta.amount;
      m.set(acc, a);
    }
    return [...m.entries()].sort((a, b) => b[1].meta - a[1].meta);
  }, [res]);
  const totals = useMemo(() => {
    const ms = res?.matches ?? [];
    const matched = ms.filter((x) => x.bank && x.meta);
    const meta = ms.reduce((t, x) => t + (x.meta?.amount ?? 0), 0);
    const metaTax = ms.reduce((t, x) => t + (x.meta?.tax ?? 0), 0);
    const bank = ms.reduce((t, x) => t + (x.bank?.amount ?? 0), 0);
    const extra = matched.reduce((t, x) => t + x.charges, 0);
    const matchedMeta = matched.reduce((t, x) => t + x.meta!.amount, 0);
    return { meta, metaTax, bank, extra, pct: matchedMeta ? (extra / matchedMeta) * 100 : null, matched: matched.length, flagged: ms.filter((x) => x.flag).length };
  }, [res]);
  // Campaigns, with the bank's extra shared out by each account's own extra %.
  const campaigns = useMemo(() => {
    const rate = new Map(byAccount.map(([acc, a]) => [acc, a.matchedMeta ? (a.bank - a.matchedMeta) / a.matchedMeta : (totals.pct ?? 0) / 100]));
    const m = new Map<string, { account: string; campaign: string; spent: number; tax: number }>();
    for (const c of res?.campaigns ?? []) {
      const k = `${c.account}¦${c.campaign}`;
      const x = m.get(k) ?? { account: c.account, campaign: c.campaign, spent: 0, tax: 0 };
      x.spent += c.spent; x.tax += c.tax ?? 0; m.set(k, x);
    }
    return [...m.values()].map((c) => ({ ...c, bankExtra: c.spent * Math.max(0, rate.get(c.account) ?? 0) })).sort((a, b) => a.account.localeCompare(b.account) || b.spent - a.spent);
  }, [res, byAccount, totals.pct]);

  function download() {
    if (!res) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines: string[] = [];
    lines.push("META ADS RECONCILIATION");
    lines.push(["Meta charged", "Meta's tax", "Bank paid", "Bank extra (FX, fees, tax)", "Extra %"].map(esc).join(","));
    lines.push([totals.meta, totals.metaTax, totals.bank, totals.extra, totals.pct?.toFixed(1) ?? ""].map(esc).join(","));
    lines.push("", "BY AD ACCOUNT", ["Ad account", "Invoices", "Meta charged", "Meta's tax", "Bank paid", "Bank extra"].map(esc).join(","));
    for (const [acc, a] of byAccount) lines.push([acc, a.invoices, a.meta, a.metaTax, a.bank, a.bank && a.matchedMeta ? a.bank - a.matchedMeta : ""].map(esc).join(","));
    lines.push("", "BY CAMPAIGN", ["Ad account", "Campaign", "Meta amount (incl. Meta tax)", "Meta's tax", "Share of bank extra", "True cost"].map(esc).join(","));
    for (const c of campaigns) lines.push([c.account, c.campaign, c.spent.toFixed(2), c.tax.toFixed(2), c.bankExtra.toFixed(2), (c.spent + c.bankExtra).toFixed(2)].map(esc).join(","));
    lines.push("", "PAYMENTS", ["Date", "Ad account", "Meta invoice", "Meta amount", "Bank debit", "Bank description", "Extra", "Extra %", "Note"].map(esc).join(","));
    for (const x of res.matches) lines.push([x.bank?.date ?? x.meta?.date, x.meta?.account, x.meta?.txn, x.meta?.amount, x.bank?.amount, x.bank?.description, x.bank && x.meta ? x.charges : "", x.pct ?? "", x.flag].map(esc).join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `meta-ads-reconciliation-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  }

  async function createEntries() {
    if (!res) return;
    const rows = res.matches.filter((x) => x.meta).map((x) => ({ date: x.bank?.date ?? x.meta!.date, bankAmount: x.bank?.amount ?? null, metaAmount: x.meta!.amount, account: x.meta!.account, txn: x.meta!.txn, metaTax: x.meta!.tax ?? null }));
    if (!rows.length) return;
    setSaving(true);
    const r = await createMetaEntries({ accountId: payer, rows });
    setSaving(false);
    setDone(r.error ?? `${r.created} entr${r.created === 1 ? "y" : "ies"} created${r.skipped ? ` · ${r.skipped} were already entered` : ""}. See Finance → Entries (tag “Meta Ads”).`);
  }

  const stat = (label: string, value: string, sub?: string, tone = "") => (
    <Card className="p-4"><p className="text-xs text-muted">{label}</p><p className={cn("mt-1 text-xl font-semibold tabular-nums", tone)}>{value}</p>{sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}</Card>
  );

  return (
    <div className="space-y-5">
      <Card className="p-5 print:hidden">
        <form action={(fd) => start(async () => { setDone(null); setRes(await analyzeMeta(fd)); })} className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
          <label className="block text-sm">
            <span className="mb-1 flex items-center gap-1.5 font-medium"><FileSpreadsheet className="size-4 text-[#1877F2]" /> Meta report(s)</span>
            <input type="file" name="meta" multiple accept=".csv,.xlsx,.xls" className="input py-1.5" />
            <span className="mt-1 block text-xs text-muted">Meta → Billing → Reports → <b>Invoice and campaign</b> (Excel or CSV). One file per ad account, or one for all.</span>
          </label>
          <label className="block text-sm">
            <span className="mb-1 flex items-center gap-1.5 font-medium"><FileSpreadsheet className="size-4 text-emerald-600" /> Bank statement(s)</span>
            <input type="file" name="bank" multiple accept=".csv,.xlsx,.xls" className="input py-1.5" />
            <span className="mt-1 block text-xs text-muted">Excel or CSV from your bank&apos;s app. AMS picks out the Facebook / Meta debits only.</span>
          </label>
          <button type="submit" disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-navy-900 px-5 text-sm font-medium text-white disabled:opacity-50">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Read &amp; match
          </button>
        </form>
        {res?.error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{res.error}</p>}
        {res && res.notes.length > 0 && <ul className="mt-3 space-y-0.5 text-xs text-muted">{res.notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>}
      </Card>

      {res && !res.error && (res.payments.length > 0 || res.debits.length > 0) && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {stat("Meta charged", rs(totals.meta), `${res.payments.length} invoice(s)`)}
            {stat("Meta's own tax", rs(totals.metaTax), "inside Meta's amount")}
            {stat("Bank paid", rs(totals.bank), `${res.debits.length} debit(s)`)}
            {stat("Bank's extra", rs(totals.extra), totals.pct != null ? `${totals.pct.toFixed(1)}% on matched (FX, fees, tax)` : "nothing matched yet", totals.pct != null && totals.pct > 12 ? "text-red-600" : "")}
            {stat("Matched", `${totals.matched} / ${Math.max(res.payments.length, res.debits.length)}`, totals.flagged ? `${totals.flagged} to check` : "all matched", totals.flagged ? "text-amber-700" : "text-emerald-700")}
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button type="button" onClick={download} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Excel (CSV)</button>
            <button type="button" onClick={() => window.print()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><Printer className="size-4" /> Print / PDF</button>
            {res.payments.length > 0 && !accounts.length && <span className="ml-auto text-sm text-amber-800">To create entries, first add the bank account / card holder under Finance → Money holders.</span>}
            {res.payments.length > 0 && accounts.length > 0 && (
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <label className="text-sm text-muted">Paid from</label>
                <select value={payer} onChange={(e) => setPayer(e.target.value)} className="input h-9 w-52">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                <button type="button" disabled={saving || !payer} onClick={createEntries} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white disabled:opacity-50">{saving && <Loader2 className="size-4 animate-spin" />} Create Finance entries</button>
              </span>
            )}
          </div>
          {done && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>}

          <Card className="overflow-x-auto">
            <h2 className="px-4 pb-2 pt-4 text-sm font-semibold">By ad account</h2>
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{["Ad account", "Invoices", "Meta charged", "Meta's tax", "Bank paid", "Bank's extra"].map((h, i) => <th key={h} className={cn("px-4 py-2.5", i > 0 && "text-right")}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {byAccount.map(([acc, a]) => {
                  const extra = a.matchedMeta ? a.bank - a.matchedMeta : null;
                  return <tr key={acc}><td className="px-4 py-2.5 font-medium">{acc}</td><td className="px-4 py-2.5 text-right tabular-nums">{a.invoices}</td><td className="px-4 py-2.5 text-right tabular-nums">{rs(a.meta)}</td><td className="px-4 py-2.5 text-right tabular-nums">{rs(a.metaTax)}</td><td className="px-4 py-2.5 text-right tabular-nums">{a.bank ? rs(a.bank) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums">{extra != null ? `${rs(extra)} (${((extra / a.matchedMeta) * 100).toFixed(1)}%)` : "—"}</td></tr>;
                })}
              </tbody>
            </table>
          </Card>

          {campaigns.length > 0 && (
            <Card className="overflow-x-auto">
              <h2 className="px-4 pb-1 pt-4 text-sm font-semibold">By campaign</h2>
              <p className="px-4 pb-2 text-xs text-muted">“True cost” adds each campaign&apos;s share of the bank&apos;s extra (by its ad account&apos;s extra %).</p>
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{["Ad account", "Campaign", "Meta amount", "Meta's tax", "Bank's extra", "True cost"].map((h, i) => <th key={h} className={cn("px-4 py-2.5", i > 1 && "text-right")}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {campaigns.map((c) => <tr key={`${c.account}${c.campaign}`}><td className="px-4 py-2.5 text-muted">{c.account}</td><td className="px-4 py-2.5 font-medium">{c.campaign}</td><td className="px-4 py-2.5 text-right tabular-nums">{rs(c.spent)}</td><td className="px-4 py-2.5 text-right tabular-nums">{rs(c.tax)}</td><td className="px-4 py-2.5 text-right tabular-nums">{rs(c.bankExtra)}</td><td className="px-4 py-2.5 text-right font-semibold tabular-nums">{rs(c.spent + c.bankExtra)}</td></tr>)}
                </tbody>
              </table>
            </Card>
          )}

          <Card className="overflow-x-auto">
            <h2 className="px-4 pb-2 pt-4 text-sm font-semibold">Every payment</h2>
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{["Date", "Ad account · invoice", "Meta", "Bank", "Extra", ""].map((h, i) => <th key={i} className={cn("px-4 py-2.5", i >= 2 && i <= 4 && "text-right")}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {res.matches.map((x, i) => (
                  <tr key={i} className={cn(x.flag && "bg-amber-50/60")}>
                    <td className="whitespace-nowrap px-4 py-2.5">{fmtDate(x.bank?.date ?? x.meta?.date)}</td>
                    <td className="px-4 py-2.5">{x.meta ? <><span className="font-medium">{x.meta.account}</span>{x.meta.txn && <span className="block text-xs text-muted">{x.meta.txn}</span>}</> : <span className="text-xs text-muted">{x.bank?.description}</span>}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{x.meta ? rs(x.meta.amount) : "—"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{x.bank ? rs(x.bank.amount) : "—"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{x.bank && x.meta ? `${rs(x.charges)} · ${x.pct}%` : "—"}</td>
                    <td className="px-4 py-2.5 text-xs">{x.flag && <span className="inline-flex items-center gap-1 text-amber-800"><AlertTriangle className="size-3.5" />{x.flag}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
