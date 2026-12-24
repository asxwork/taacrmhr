"use client";

import { useRef, useState, useTransition } from "react";
import { FileSpreadsheet } from "lucide-react";
import { importPickedRows, reconcileSheet } from "../actions";
import type { SheetRow } from "@/lib/finance-import";
import type { HolderCheck, ReconEntry } from "@/lib/finance-reconcile";
import { cn } from "@/lib/utils";

type Result = { total: number; matched: number; missing: SheetRow[]; extra: ReconEntry[]; holders: HolderCheck[]; from: string; to: string };
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;
const KIND: Record<string, string> = { expense: "Spent", in: "Received", transfer: "Transfer" };
const SHEETS: [string, string][] = [["bushra", "BUSHRA (petty cash)"], ["samad", "SAMAD (marketing)"], ["other", "OTHER (paid by others)"], ["personal", "Sir Personal"]];

/** Upload the expense workbook → see what's missing in AMS, what's in AMS but not the sheet, and balances side by side. */
export function SheetChecker() {
  const form = useRef<HTMLFormElement>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  const check = () => start(async () => {
    setErr(""); setMsg("");
    const r = await reconcileSheet(new FormData(form.current!));
    if ("error" in r && r.error) { setErr(r.error); setRes(null); return; }
    if ("result" in r && r.result) { setRes(r.result); setPick(new Set(r.result.missing.filter((m) => !m.holderId.startsWith("new:")).map((m) => m.key))); }
  });
  const importPicked = () => start(async () => {
    const fd = new FormData(form.current!);
    pick.forEach((k) => fd.append("key", k));
    const r = await importPickedRows(fd);
    if ("error" in r && r.error) { setErr(r.error); return; }
    setMsg(r.message ?? "Imported.");
    const again = await reconcileSheet(new FormData(form.current!));
    if ("result" in again && again.result) { setRes(again.result); setPick(new Set()); }
  });
  const toggle = (k: string) => setPick((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="space-y-5">
      <form ref={form} onSubmit={(e) => { e.preventDefault(); check(); }} className="space-y-3 rounded-xl border border-line bg-surface p-4">
        <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-lg border-2 border-dashed border-line px-4 py-4 hover:bg-canvas">
          <FileSpreadsheet className="size-6 text-muted" />
          <span className="text-sm"><b className="font-medium">Your expense workbook (.xlsx)</b><span className="block text-xs text-muted">The same file you keep: BUSHRA, SAMAD, OTHER and Sir Personal sheets.</span></span>
          <input name="file" type="file" accept=".xlsx" required className="ml-auto min-w-0 max-w-full text-xs" />
        </label>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {SHEETS.map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name={`sheet_${k}`} defaultChecked className="accent-navy-900" /> {l}</label>)}
          <label className="flex items-center gap-1.5">From <input type="date" name="from" className="input h-8 w-40" /></label>
        </div>
        <button disabled={pending} className="h-9 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-60">{pending ? "Checking…" : "Check against AMS"}</button>
        {err && <p className="text-sm text-red-600">{err}</p>}
        {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      </form>

      {res && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[["Rows in the sheet", res.total.toLocaleString(), ""], ["Found in AMS", res.matched.toLocaleString(), "text-emerald-700"], ["Missing in AMS", res.missing.length.toLocaleString(), res.missing.length ? "text-red-600" : "text-emerald-700"], ["In AMS, not in sheet", res.extra.length.toLocaleString(), res.extra.length ? "text-amber-700" : "text-emerald-700"]].map(([l, v, t]) => (
              <div key={l} className="rounded-xl border border-line bg-surface px-4 py-3"><p className="text-xs text-muted">{l}</p><p className={cn("text-xl font-semibold tabular-nums", t)}>{v}</p></div>
            ))}
          </div>
          <p className="text-xs text-muted">Sheet dates {res.from} → {res.to}. A sheet row counts as found when AMS has it from an import, or an entry for the same holder, same type and same amount within 3 days (typed by hand counts).</p>

          <section className="rounded-xl border border-line bg-surface">
            <h2 className="border-b border-line px-4 py-3 font-medium">Balances: sheet vs AMS <span className="text-sm font-normal text-muted">· over the sheet&apos;s dates</span></h2>
            <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs text-muted"><tr><th className="px-4 py-2">Holder</th><th className="px-3 py-2 text-right">Sheet in</th><th className="px-3 py-2 text-right">Sheet out</th><th className="px-3 py-2 text-right">Sheet net</th><th className="px-3 py-2 text-right">AMS net</th><th className="px-3 py-2 text-right">Difference</th><th className="px-3 py-2 text-right">AMS balance now</th><th className="px-4 py-2">Why</th></tr></thead>
              <tbody className="divide-y divide-line">{res.holders.map((h) => {
                const diff = h.sheetNet - h.amsNet;
                return (
                  <tr key={h.id}>
                    <td className="px-4 py-2 font-medium">{h.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{rs(h.sheetIn)}</td><td className="px-3 py-2 text-right tabular-nums">{rs(h.sheetOut)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{rs(h.sheetNet)}</td><td className="px-3 py-2 text-right tabular-nums">{rs(h.amsNet)}</td>
                    <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", Math.abs(diff) < 1 ? "text-emerald-700" : "text-red-600")}>{Math.abs(diff) < 1 ? "✓ same" : rs(diff)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{h.amsBalance == null ? "—" : rs(h.amsBalance)}</td>
                    <td className="px-4 py-2 text-xs text-muted">{[h.missing && `${h.missing} missing in AMS`, h.extra && `${h.extra} only in AMS`].filter(Boolean).join(" · ") || (Math.abs(diff) < 1 ? "" : "amounts differ")}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
            <p className="border-t border-line px-4 py-2 text-xs text-muted">AMS balance now also includes the opening balance and entries outside the sheet&apos;s dates. If “net” matches but the balance doesn&apos;t, check the holder&apos;s opening balance (Money holders → Edit).</p>
          </section>

          <section className="rounded-xl border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="font-medium">In your sheet, missing in AMS <span className="text-sm font-normal text-muted">· {res.missing.length}</span></h2>
              {res.missing.length > 0 && <div className="flex items-center gap-2 text-sm">
                <button type="button" onClick={() => setPick(new Set(res.missing.map((m) => m.key)))} className="text-navy-900 hover:underline">Tick all</button>
                <button type="button" onClick={() => setPick(new Set())} className="text-muted hover:underline">None</button>
                <button type="button" disabled={!pick.size || pending} onClick={importPicked} className="h-9 rounded-lg bg-navy-900 px-3 font-medium text-white hover:bg-navy-800 disabled:opacity-50">Import {pick.size} ticked</button>
              </div>}
            </div>
            {res.missing.length === 0 ? <p className="px-4 py-4 text-sm text-emerald-700">Everything in the sheet is in AMS.</p> : (
              <div className="max-h-[60vh] overflow-auto"><table className="w-full min-w-[820px] text-sm">
                <thead className="sticky top-0 bg-canvas text-left text-xs text-muted"><tr><th className="w-8 px-4 py-2" /><th className="px-3 py-2">Date</th><th className="px-3 py-2">Sheet · row</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Holder</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
                <tbody className="divide-y divide-line">{res.missing.map((m) => (
                  <tr key={m.key} className={pick.has(m.key) ? "bg-sky-50/50" : ""}>
                    <td className="px-4 py-2"><input type="checkbox" checked={pick.has(m.key)} onChange={() => toggle(m.key)} className="accent-navy-900" aria-label="Import this row" /></td>
                    <td className="px-3 py-2 tabular-nums">{m.date}</td><td className="px-3 py-2 text-xs text-muted">{m.sheet} · {m.row}</td><td className="px-3 py-2">{KIND[m.kind] ?? m.kind}</td>
                    <td className="px-3 py-2">{m.description}{m.party && <span className="block text-xs text-muted">To {m.party}</span>}{m.category && <span className="block text-xs text-muted">{m.category}</span>}</td>
                    <td className="px-3 py-2">{m.holder}{m.toHolder && <span className="text-muted"> → {m.toHolder}</span>}{m.holderId.startsWith("new:") && <span className="block text-xs text-amber-700">new holder</span>}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{rs(m.amount)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface">
            <h2 className="border-b border-line px-4 py-3 font-medium">In AMS, not in your sheet <span className="text-sm font-normal text-muted">· {res.extra.length} · same holders and dates</span></h2>
            {res.extra.length === 0 ? <p className="px-4 py-4 text-sm text-emerald-700">Nothing extra.</p> : (
              <div className="max-h-[50vh] overflow-auto"><table className="w-full min-w-[720px] text-sm">
                <thead className="sticky top-0 bg-canvas text-left text-xs text-muted"><tr><th className="px-4 py-2">Date</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Holder</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2" /></tr></thead>
                <tbody className="divide-y divide-line">{res.extra.map((x) => (
                  <tr key={x.id}><td className="px-4 py-2 tabular-nums">{x.date}</td><td className="px-3 py-2">{KIND[x.kind] ?? x.kind}</td><td className="px-3 py-2">{x.description}{x.party && <span className="block text-xs text-muted">To {x.party}</span>}</td><td className="px-3 py-2">{x.holder}{x.toHolder && <span className="text-muted"> → {x.toHolder}</span>}</td><td className="px-3 py-2 text-right font-medium tabular-nums">{rs(x.amount)}</td><td className="px-3 py-2 text-right"><a href={`/finance/entries/${x.id}`} target="_blank" className="text-xs text-navy-900 hover:underline">Open</a></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
