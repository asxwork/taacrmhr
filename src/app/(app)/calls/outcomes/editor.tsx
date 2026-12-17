"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import type { CustomOutcome, OutcomeAfter } from "@/lib/calls";
import { cn } from "@/lib/utils";

type Row = { value: string; label: string; tone: string; reached: boolean; after?: OutcomeAfter; custom: boolean; hidden: boolean; base?: string };
const TONES: [string, string][] = [["green", "bg-emerald-500"], ["blue", "bg-sky-500"], ["teal", "bg-teal-500"], ["amber", "bg-amber-500"], ["red", "bg-red-500"], ["violet", "bg-violet-500"], ["slate", "bg-slate-500"]];
const AFTER: [OutcomeAfter, string][] = [["done", "Finished — don't call again in this campaign"], ["retry", "Comes back later / goes to 2nd round"], ["dnc", "Do not call — never call again"]];
const slug = (s: string) => `c_${s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "result"}`;

/** Owner's editor for the dialer's result buttons. Saved as JSON in the hidden input. */
export function OutcomeEditor({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initial);
  const upd = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => setRows((r) => { const n = [...r]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x!); return n; });
  const json = JSON.stringify({
    order: rows.map((r) => r.value),
    hidden: rows.filter((r) => r.hidden).map((r) => r.value),
    labels: Object.fromEntries(rows.filter((r) => !r.custom && r.label.trim() && r.label !== r.base).map((r) => [r.value, r.label.trim()])),
    custom: rows.filter((r) => r.custom && r.label.trim()).map((r): CustomOutcome => ({ value: r.value, label: r.label.trim(), tone: r.tone, reached: r.reached, after: r.after ?? "done" })),
  });
  return (
    <div className="space-y-2">
      <input type="hidden" name="settings" value={json} />
      {rows.map((r, i) => (
        <div key={r.value} className={cn("flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2.5", r.hidden && "opacity-60")}>
          <span className="w-6 text-right text-xs font-semibold tabular-nums text-muted">{i < 10 ? (i + 1) % 10 : ""}</span>
          <span className={cn("size-3 shrink-0 rounded-full", TONES.find(([t]) => t === r.tone)?.[1] ?? "bg-slate-400")} />
          <input value={r.label} onChange={(e) => upd(i, { label: e.target.value })} className="input h-9 min-w-44 flex-1" aria-label="Button name" placeholder="e.g. Meeting fixed" />
          {r.custom ? (
            <>
              <select value={r.tone} onChange={(e) => upd(i, { tone: e.target.value })} className="input h-9 w-28" aria-label="Colour">{TONES.map(([t]) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}</select>
              <select value={r.reached ? "1" : "0"} onChange={(e) => upd(i, { reached: e.target.value === "1" })} className="input h-9 w-36" aria-label="Counts as"><option value="1">Counts as reached</option><option value="0">Counts as not reached</option></select>
              <select value={r.after ?? "done"} onChange={(e) => upd(i, { after: e.target.value as OutcomeAfter })} className="input h-9 w-72" aria-label="Then the number">{AFTER.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </>
          ) : <span className="text-xs text-muted">Built-in{r.base && r.label !== r.base ? ` · was “${r.base}”` : ""}</span>}
          <span className="ml-auto flex items-center gap-0.5">
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1.5 text-muted hover:bg-canvas disabled:opacity-30" aria-label="Move up"><ArrowUp className="size-4" /></button>
            <button type="button" disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="rounded p-1.5 text-muted hover:bg-canvas disabled:opacity-30" aria-label="Move down"><ArrowDown className="size-4" /></button>
            <button type="button" onClick={() => upd(i, { hidden: !r.hidden })} className="rounded p-1.5 text-muted hover:bg-canvas" aria-label={r.hidden ? "Show on the dialer" : "Hide from the dialer"} title={r.hidden ? "Hidden — click to show" : "Shown — click to hide"}>{r.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
            {r.custom && <button type="button" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="rounded p-1.5 text-muted hover:bg-red-50 hover:text-red-600" aria-label="Delete"><Trash2 className="size-4" /></button>}
          </span>
        </div>
      ))}
      <button type="button" onClick={() => { const label = "New result"; let v = slug(`${label} ${Date.now().toString(36)}`); while (rows.some((r) => r.value === v)) v += "x"; setRows((r) => [...r, { value: v, label: "", tone: "blue", reached: true, after: "done", custom: true, hidden: false }]); }}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-line px-3 text-sm hover:bg-canvas"><Plus className="size-4" /> Add a button</button>
    </div>
  );
}
