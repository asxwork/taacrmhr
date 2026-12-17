"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Layers } from "lucide-react";
import { cn } from "@/lib/utils";

type Batch = { id: string; name: string; hasRound2: boolean };
type Camp = { id: string; name: string; batches: Batch[] };
type Round = "b" | "b1" | "b2";
const ROUNDS: [Round, string][] = [["b", "1st + 2nd round"], ["b1", "1st round only"], ["b2", "2nd round only"]];

/**
 * Pick several campaigns and batches for a calling report. Each batch can be taken with its 2nd round, or one round
 * alone. Writes ?sel=c:<id>,b:<id>,b1:<id>… and keeps the other filters.
 */
export function ScopePicker({ campaigns, selected }: { campaigns: Camp[]; selected: string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [camps, setCamps] = useState(() => new Set(selected.filter((v) => v.startsWith("c:")).map((v) => v.slice(2))));
  const [batches, setBatches] = useState(() => new Map(selected.filter((v) => !v.startsWith("c:")).map((v) => { const [k, id] = v.split(":"); return [id!, k as Round]; })));
  const count = camps.size + batches.size;
  const label = useMemo(() => {
    if (!count) return "All campaigns";
    const names = [...campaigns.filter((c) => camps.has(c.id)).map((c) => c.name), ...campaigns.flatMap((c) => c.batches.filter((b) => batches.has(b.id)).map((b) => `${b.name}${batches.get(b.id) === "b1" ? " (1st)" : batches.get(b.id) === "b2" ? " (2nd)" : ""}`))];
    return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
  }, [count, campaigns, camps, batches]);

  const apply = (c = camps, b = batches) => {
    const sel = [...[...c].map((id) => `c:${id}`), ...[...b].map(([id, k]) => `${k}:${id}`)];
    const q = new URLSearchParams(params.toString());
    q.delete("campaign");
    if (sel.length) q.set("sel", sel.join(",")); else q.delete("sel");
    setOpen(false);
    router.push(`?${q.toString()}`);
  };
  const toggleCamp = (id: string) => setCamps((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleBatch = (id: string) => setBatches((m) => { const n = new Map(m); if (n.has(id)) n.delete(id); else n.set(id, "b"); return n; });

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex h-9 max-w-80 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas" aria-expanded={open}>
        <Layers className="size-4 shrink-0 text-muted" /><span className="truncate">{label}</span><ChevronDown className="size-4 shrink-0 text-muted" />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-[min(92vw,26rem)] rounded-xl border border-line bg-surface shadow-xl">
          <div className="max-h-[60vh] overflow-y-auto p-2">
            {campaigns.length === 0 && <p className="p-3 text-sm text-muted">No campaigns yet.</p>}
            {campaigns.map((c) => (
              <div key={c.id} className="mb-1 rounded-lg p-1">
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium hover:bg-canvas">
                  <input type="checkbox" checked={camps.has(c.id)} onChange={() => toggleCamp(c.id)} className="size-4 accent-navy-900" /> {c.name} <span className="font-normal text-muted">(whole campaign)</span>
                </label>
                {!camps.has(c.id) && c.batches.map((b) => (
                  <div key={b.id} className="ml-6 flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-canvas">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"><input type="checkbox" checked={batches.has(b.id)} onChange={() => toggleBatch(b.id)} className="size-4 accent-navy-900" /><span className="truncate">{b.name}</span></label>
                    {batches.has(b.id) && b.hasRound2 && (
                      <select value={batches.get(b.id)} onChange={(e) => setBatches((m) => new Map(m).set(b.id, e.target.value as Round))} className="input h-7 w-36 py-0 text-xs" aria-label={`${b.name}: which round`}>
                        {ROUNDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line p-2">
            <button type="button" onClick={() => { const e = new Set<string>(), m = new Map<string, Round>(); setCamps(e); setBatches(m); apply(e, m); }} className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-canvas">All campaigns</button>
            <button type="button" onClick={() => apply()} className={cn("rounded-lg bg-navy-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-navy-800")}>Show {count ? `${count} picked` : "all"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
