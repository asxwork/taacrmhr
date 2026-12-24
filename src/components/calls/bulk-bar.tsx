"use client";

import { useActionState, useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import type { FormState } from "@/lib/utils";

const boxes = (form: string) => [...document.querySelectorAll<HTMLInputElement>(`input[form="${form}"][name="ids"]`)];
const changed = (form: string) => document.dispatchEvent(new Event(`${form}-change`));

// Shift-click: tick (or untick) every row between the last box clicked and this one, like in Leads.
const lastTick: Record<string, number> = {};
/** Tick box on a row (outside the bar's form, joined to it with form=…). */
export function BulkTick({ form, id, label }: { form: string; id: string; label: string }) {
  return <input type="checkbox" name="ids" value={id} form={form} aria-label={`Select ${label}`} className="size-4 accent-navy-900"
    onClick={(e) => {
      const all = boxes(form), i = all.indexOf(e.currentTarget);
      if (e.shiftKey && lastTick[form] != null && i >= 0) { const [a, b] = [Math.min(i, lastTick[form]!), Math.max(i, lastTick[form]!)]; for (const x of all.slice(a, b + 1)) x.checked = e.currentTarget.checked; }
      lastTick[form] = i;
    }}
    onChange={() => changed(form)} />;
}
/** "Select all on this page" box for the table header. */
export function BulkAll({ form }: { form: string }) {
  return <input type="checkbox" aria-label="Select all" data-all={form} className="accent-navy-900" onChange={(e) => { for (const b of boxes(form)) b.checked = e.target.checked; changed(form); }} />;
}

/** Sticky bar once rows are ticked: pick an action (and, for some, a person), Apply. */
export function BulkBar({ form, action, ops, people = [], noun, personLabel = "Choose agent…" }: {
  form: string; action: (s: FormState, fd: FormData) => Promise<FormState>; noun: string; personLabel?: string;
  ops: { value: string; label: string; danger?: boolean; needsPerson?: boolean; choices?: { id: string; name: string }[]; choiceLabel?: string; needsText?: string; optionalPerson?: string }[]; people?: { id: string; name: string }[];
}) {
  const [count, setCount] = useState(0);
  const [op, setOp] = useState("");
  const [state, act, pending] = useActionState(action, undefined);
  useEffect(() => {
    const update = () => setCount(boxes(form).filter((b) => b.checked).length);
    document.addEventListener(`${form}-change`, update);
    return () => document.removeEventListener(`${form}-change`, update);
  }, [form]);
  const clear = () => { for (const b of boxes(form)) b.checked = false; document.querySelectorAll<HTMLInputElement>(`input[data-all="${form}"]`).forEach((b) => (b.checked = false)); setCount(0); };
  useEffect(() => { if (state?.ok) { clear(); setOp(""); } }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = ops.find((o) => o.value === op);
  return (
    <>
      {state?.message && !count && <p role="status" className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white shadow-lg">{state.message}</p>}
      <form id={form} action={act} onSubmit={(e) => {
          if (!chosen?.danger) return;
          // 10 or more: type DELETE (the Dec 2026 lesson — a big delete must be a deliberate one).
          if (count >= 10 ? (prompt(`${chosen.label}: ${count} ${noun}.\nType DELETE to go ahead (Undo stays on screen for 30 minutes).`) ?? "").trim().toUpperCase() !== "DELETE" : !confirm(`${chosen.label}: ${count} ${noun}?`)) e.preventDefault();
        }}
        className={count ? "anim-fade fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-1/2 z-30 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl bg-navy-950 px-3 py-2 text-white shadow-[0_18px_40px_-12px_rgba(10,20,40,0.55)] ring-1 ring-white/10 lg:bottom-5 lg:left-[calc(50%+var(--sb-w,0px)/2)] [&_select]:text-ink" : "hidden"}>
        <span className="mr-1 flex items-center gap-2 border-r border-white/15 pr-3 text-sm font-medium"><span className="flex size-6 items-center justify-center rounded-md bg-white text-xs font-bold tabular-nums text-navy-950">{count > 99 ? "99+" : count}</span> selected</span>
        <select name="op" value={op} onChange={(e) => setOp(e.target.value)} required className="input h-9 w-auto min-w-52 pr-8" aria-label="Bulk action">
          <option value="">Choose action…</option>
          {ops.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {chosen?.choices && (
          <select name="value" required className="input h-9 w-56" aria-label={chosen.choiceLabel ?? "Choose"} key={op}>
            <option value="">{chosen.choiceLabel ?? "Choose…"}</option>
            {chosen.choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {chosen?.needsText && <input name="value" required placeholder={chosen.needsText} className="input h-9 w-48 text-ink" key={op} />}
        {chosen?.optionalPerson && (
          <select name="value2" className="input h-9 w-56" aria-label="Agent (optional)" key={`p-${op}`}>
            <option value="">{chosen.optionalPerson}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {chosen?.needsPerson && !chosen.choices && (
          <select name="value" required className="input h-9 w-56" aria-label="Agent" key={op}>
            <option value="">{personLabel}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <button type="submit" disabled={!op || pending} className={`h-9 rounded-lg px-4 text-sm font-medium text-white disabled:opacity-50 ${chosen?.danger ? "bg-red-600 hover:bg-red-700" : "bg-white !text-navy-950 hover:bg-white/90"}`}>{pending ? "Applying…" : "Apply"}</button>
        {state?.error && <span role="alert" className="text-sm text-red-300">{state.error}</span>}
        <button type="button" onClick={clear} className="ml-auto rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Clear selection"><X className="size-4" /></button>
      </form>
    </>
  );
}

/** Delete one campaign (with its numbers and batches) after a confirm. */
export function DeleteCampaign({ id, name, action }: { id: string; name: string; action: (fd: FormData) => Promise<void> }) {
  return (
    <form action={action} onSubmit={(e) => { if (!confirm(`Delete “${name}” with all its numbers and batches? Calls already made stay in History and Reports.`)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-sm text-red-700 hover:bg-red-50"><Trash2 className="size-4" /> Delete</button>
    </form>
  );
}
