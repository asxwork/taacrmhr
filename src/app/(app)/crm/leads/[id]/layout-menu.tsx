"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, LayoutPanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEAD_BLOCKS, type LeadBlock } from "@/lib/lead-layout-shared";
import { saveLeadLayout } from "./layout-actions";

/** "Layout" menu on a lead: move blocks up / down, hide them, save for me or as the standard for everyone. */
export function LeadLayoutMenu({ order, hidden, from, path, superAdmin }: { order: LeadBlock[]; hidden: LeadBlock[]; from: "mine" | "standard" | "default"; path: string; superAdmin: boolean }) {
  const [list, setList] = useState(order);
  const [off, setOff] = useState<LeadBlock[]>(hidden);
  const move = (i: number, d: number) => setList((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const label = (k: LeadBlock) => LEAD_BLOCKS.find((b) => b.key === k)?.label ?? k;
  return (
    <details className="group relative">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink/80 hover:bg-canvas [&::-webkit-details-marker]:hidden" title="Change the layout of this panel"><LayoutPanelLeft className="size-3" /> Layout</summary>
      <form action={saveLeadLayout} className="absolute right-0 z-30 mt-1 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-3 shadow-xl">
        <input type="hidden" name="path" value={path} />
        <input type="hidden" name="order" value={list.join(",")} />
        {off.map((k) => <input key={k} type="hidden" name="hidden" value={k} />)}
        <p className="mb-2 text-xs text-muted">Using: <b className="text-ink">{from === "mine" ? "my own layout" : from === "standard" ? "the standard layout" : "the built-in layout"}</b></p>
        <ul className="space-y-1">
          {list.map((k, i) => {
            const hid = off.includes(k);
            return (
              <li key={k} className={cn("flex items-center gap-1 rounded-lg border border-line px-2 py-1.5 text-sm", hid && "opacity-50")}>
                <span className="min-w-0 flex-1 truncate">{label(k)}</span>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1 text-muted hover:bg-canvas disabled:opacity-30" aria-label={`Move ${label(k)} up`}><ArrowUp className="size-3.5" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === list.length - 1} className="rounded p-1 text-muted hover:bg-canvas disabled:opacity-30" aria-label={`Move ${label(k)} down`}><ArrowDown className="size-3.5" /></button>
                {k !== "contact" && <button type="button" onClick={() => setOff((o) => (hid ? o.filter((x) => x !== k) : [...o, k]))} className="rounded p-1 text-muted hover:bg-canvas" aria-label={hid ? `Show ${label(k)}` : `Hide ${label(k)}`}>{hid ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}</button>}
              </li>
            );
          })}
        </ul>
        <div className="mt-3 grid gap-1.5">
          <button name="op" value="mine" className="h-9 rounded-lg bg-navy-900 text-sm font-medium text-white hover:bg-navy-800">Save as my layout</button>
          {from === "mine" && <button name="op" value="useStandard" className="h-9 rounded-lg border border-line text-sm hover:bg-canvas">Use the standard layout</button>}
          {superAdmin && (
            <div className="mt-1 rounded-lg bg-canvas/70 p-2">
              <button name="op" value="standard" className="h-9 w-full rounded-lg border border-navy-900/30 text-sm font-medium text-navy-900 hover:bg-white">Set as standard for all users</button>
              <label className="mt-1.5 flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" name="resetAll" className="accent-navy-900" /> Also replace everyone&apos;s own layout</label>
            </div>
          )}
        </div>
      </form>
    </details>
  );
}
