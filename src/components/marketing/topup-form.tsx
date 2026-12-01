"use client";

import { useMemo, useRef, useState } from "react";
import { FileSearch, Landmark, Loader2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";
import { saveTopUp } from "@/app/(app)/marketing/actions";

type Line = { id: string; date: string; description: string; amount: number; account: string; charges: { id: string; description: string; amount: number }[] };
type Platform = { id: string; name: string; taxPct: number; payAccountId: string | null; lines: Line[] };
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;

/**
 * Add a payment to an ad account. Pick the bank lines (the payment plus its charge lines next to it) and the amount fills
 * itself; or type it. Tax comes from the account's rate (or the receipt); the split shows live. A receipt can be read.
 */
export function TopUpForm({ platforms, accounts, platformId, canFinance }: { platforms: Platform[]; accounts: { id: string; name: string }[]; platformId?: string; canFinance: boolean }) {
  const [pid, setPid] = useState(platformId ?? platforms[0]?.id ?? "");
  const p = platforms.find((x) => x.id === pid);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [total, setTotal] = useState("");
  const [tax, setTax] = useState("");
  const [charges, setCharges] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const allLines = p?.lines.flatMap((l) => [{ id: l.id, amount: l.amount, charge: false }, ...l.charges.map((c) => ({ id: c.id, amount: c.amount, charge: true }))]) ?? [];
  const pickedLines = allLines.filter((l) => picked.has(l.id));
  const fromBank = pickedLines.length > 0;
  const split = useMemo(() => {
    const t = fromBank ? pickedLines.reduce((s, l) => s + l.amount, 0) : parseFloat(total) || 0;
    const c = fromBank ? pickedLines.filter((l) => l.charge).reduce((s, l) => s + l.amount, 0) : parseFloat(charges) || 0;
    const main = Math.max(0, t - c);
    const typedTax = parseFloat(tax);
    const tx = Number.isFinite(typedTax) && tax !== "" ? typedTax : main - main / (1 + (p?.taxPct ?? 0) / 100);
    return { total: t, charges: c, tax: tx, credit: main - tx };
  }, [fromBank, pickedLines, total, charges, tax, p?.taxPct]);

  const toggle = (id: string, withCharges?: string[]) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(id)) { n.delete(id); withCharges?.forEach((c) => n.delete(c)); } else { n.add(id); withCharges?.forEach((c) => n.add(c)); }
    return n;
  });

  const read = async (file: File | undefined) => {
    if (!file) return;
    setReading("Reading the receipt…");
    const { readBill } = await import("@/app/(app)/finance/read-receipt");
    const r = await readBill(file, (x) => setReading(`Reading the receipt… ${Math.round(x * 100)}%`)).catch(() => null);
    setReading(null);
    if (!r || "error" in r) { setReading(r && "error" in r ? r.error : "Couldn't read it. Type the numbers instead."); setTimeout(() => setReading(null), 4000); return; }
    const f = form.current;
    const set = (name: string, v: string | number | null | undefined) => { const el = f?.elements.namedItem(name) as HTMLInputElement | null; if (el && v != null && v !== "" && !el.value) el.value = String(v); };
    if (r.amount && !fromBank && !total) setTotal(String(r.amount));
    if (r.taxAmount && !tax) setTax(String(r.taxAmount));
    set("date", r.date); set("invoiceNo", r.billNo);
  };

  return (
    <ActionForm action={saveTopUp} className="space-y-4">
      <div ref={(el) => { form.current = el?.closest("form") ?? null; }} className="contents" />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ad account" className="col-span-2">
          <select name="platformId" value={pid} onChange={(e) => { setPid(e.target.value); setPicked(new Set()); }} className="input">
            {platforms.map((x) => <option key={x.id} value={x.id}>{x.name}{x.taxPct ? ` (tax ${x.taxPct}%)` : ""}</option>)}
          </select>
        </Field>
      </div>

      {!!p?.lines.length && (
        <div className="rounded-xl border border-line bg-canvas/50 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium"><Landmark className="size-4 text-muted" /> From the bank statement <span className="font-normal text-muted">— tick the payment; its charges next to it are ticked too</span></p>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {p.lines.map((l) => (
              <div key={l.id} className={`rounded-lg border px-2.5 py-2 text-sm ${picked.has(l.id) ? "border-navy-900/30 bg-surface" : "border-transparent"}`}>
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="checkbox" name="bankLine" value={l.id} checked={picked.has(l.id)} onChange={() => toggle(l.id, l.charges.map((c) => c.id))} className="mt-1 accent-navy-900" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.description}</span><span className="text-xs text-muted">{l.date} · {l.account}</span></span>
                  <span className="font-semibold tabular-nums">{rs(l.amount)}</span>
                </label>
                {l.charges.map((c) => (
                  <label key={c.id} className="ml-6 mt-1 flex cursor-pointer items-center gap-2 text-xs text-muted">
                    <input type="checkbox" name="bankLine" value={c.id} checked={picked.has(c.id)} onChange={() => toggle(c.id)} className="accent-navy-900" />
                    <span className="flex-1 truncate">+ {c.description}</span><span className="tabular-nums">{rs(c.amount)}</span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {!fromBank && <Field label="Amount that left the bank" hint="Everything paid, with tax and charges"><input name="total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} className="input" placeholder="e.g. 56,000" /></Field>}
        {!fromBank && <Field label="Bank charges" hint="Fee, FED, exchange (if any)"><input name="charges" inputMode="decimal" value={charges} onChange={(e) => setCharges(e.target.value)} className="input" placeholder="0" /></Field>}
        <Field label="Date" hint={fromBank ? "Empty = the bank line's date" : undefined}><input type="date" name="date" className="input" /></Field>
        <Field label={`Tax${p?.taxPct ? ` (auto ${p.taxPct}%)` : ""}`} hint="Leave empty for the account's rate"><input name="tax" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} className="input" placeholder={split.tax ? String(Math.round(split.tax)) : "0"} /></Field>
        <Field label="Invoice / receipt no."><input name="invoiceNo" className="input" /></Field>
        <Field label="Reference" hint="Card / transaction ID"><input name="reference" className="input" /></Field>
      </div>

      <div className="grid grid-cols-4 gap-2 rounded-xl border border-line bg-surface p-3 text-center">
        {[["Paid", split.total, "text-ink"], ["Ad credit", split.credit, "text-emerald-700"], ["Tax", split.tax, "text-amber-700"], ["Charges", split.charges, "text-red-700"]].map(([k, v, c]) => (
          <div key={k as string}><p className="text-[11px] uppercase tracking-wide text-muted">{k}</p><p className={`text-sm font-semibold tabular-nums ${c}`}>{rs(v as number)}</p></div>
        ))}
      </div>

      <Field label="Receipt (optional)" hint="PDF or photo — AMS reads the amount, date, tax and invoice number">
        <input type="file" name="receipt" accept="application/pdf,image/*" onChange={(e) => void read(e.target.files?.[0])} className="input py-1.5" />
      </Field>
      {reading && <p className="flex items-center gap-2 text-xs text-muted">{reading.startsWith("Reading") ? <Loader2 className="size-3.5 animate-spin" /> : <FileSearch className="size-3.5" />} {reading}</p>}

      {canFinance && (
        <div className="space-y-2 rounded-xl border border-line p-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="toFinance" defaultChecked className="accent-navy-900" /> Record it in Finance as one expense{fromBank ? " and mark the bank lines matched" : ""}</label>
          {!fromBank && (
            <select name="accountId" defaultValue={p?.payAccountId ?? ""} className="input h-9 text-sm" aria-label="Paid from">
              <option value="">Paid from…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
        </div>
      )}
      <Field label="Notes"><input name="notes" className="input" /></Field>
      <SubmitButton className="w-full">Save payment</SubmitButton>
    </ActionForm>
  );
}
