"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { FIELDS, FIELD_GROUPS } from "@/lib/hr-report-builder";

/** Report builder: tick the columns you want, put them in order; the sheet updates as you go. */
export function ColumnPicker({ columns, payroll }: { columns: string[]; payroll: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [cols, setCols] = useState(columns);
  const [find, setFind] = useState("");
  const [pending, start] = useTransition();
  const label = new Map(FIELDS.map((f) => [f.key, f.label]));

  function apply(next: string[]) {
    setCols(next);
    const p = new URLSearchParams(sp.toString());
    p.set("cols", next.join(","));
    start(() => router.replace(`${path}?${p}`, { scroll: false }));
  }
  const toggle = (k: string) => apply(cols.includes(k) ? cols.filter((c) => c !== k) : [...cols, k]);
  const move = (i: number, by: number) => { const n = [...cols]; const j = i + by; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j]!, n[i]!]; apply(n); };
  const avail = FIELDS.filter((f) => (payroll || !f.payroll) && (!find || f.label.toLowerCase().includes(find.toLowerCase())));

  return (
    <div className={pending ? "opacity-70" : ""}>
      <p className="mb-1.5 text-xs font-medium text-muted">Columns in your report ({cols.length})</p>
      <ol className="mb-3 space-y-1">
        {cols.map((c, i) => (
          <li key={c} className="flex items-center gap-1 rounded-md bg-canvas px-2 py-1 text-sm">
            <span className="w-4 text-xs text-muted tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{label.get(c)}</span>
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-0.5 text-muted hover:text-ink disabled:opacity-30" aria-label="Move up"><ArrowUp className="size-3.5" /></button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === cols.length - 1} className="rounded p-0.5 text-muted hover:text-ink disabled:opacity-30" aria-label="Move down"><ArrowDown className="size-3.5" /></button>
            <button type="button" onClick={() => toggle(c)} disabled={cols.length === 1} className="rounded p-0.5 text-muted hover:text-red-600 disabled:opacity-30" aria-label="Remove"><X className="size-3.5" /></button>
          </li>
        ))}
      </ol>
      <details className="rounded-md border border-line">
        <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium">+ Add columns</summary>
        <div className="border-t border-line p-2">
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a column…" className="input mb-2 h-8 w-full" />
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {FIELD_GROUPS.map((g) => {
              const list = avail.filter((f) => f.group === g);
              if (!list.length) return null;
              return (
                <div key={g}>
                  <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{g}</p>
                  {list.map((f) => (
                    <label key={f.key} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-canvas">
                      <input type="checkbox" checked={cols.includes(f.key)} onChange={() => toggle(f.key)} /> {f.label}
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </details>
    </div>
  );
}
