"use client";

import { useState, type ReactNode } from "react";
import Link from "@/components/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

type Batch = { id: string; name: string; assigneeId: string | null; parentId: string | null; completedAt: Date | null; total: number; left: number; pct: number };

/** Calls → Campaigns: a campaign's row, with its batches (who has each, how far it's got) opening underneath. */
export function CampaignRows({ batches, names, children }: { batches: Batch[]; names: Record<string, string>; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const first = batches.filter((b) => !b.parentId && !b.name.startsWith("2nd round"));
  const second = batches.filter((b) => b.parentId || b.name.startsWith("2nd round"));
  const doneN = batches.filter((b) => b.completedAt || b.left === 0).length;
  return (
    <>
      {children}
      {batches.length > 0 && (
        <tr className="border-t-0">
          <td />
          <td colSpan={7} className="px-4 pb-2.5 pt-0">
            <button type="button" onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-canvas hover:text-ink" aria-expanded={open}>
              <ChevronRight className={cn("size-3.5 transition", open && "rotate-90")} />
              {batches.length} batch{batches.length === 1 ? "" : "es"} · {doneN} finished · {batches.length - doneN} ongoing{second.length ? ` · ${second.length} 2nd round` : ""}
            </button>
            {open && (
              <div className="mt-1.5 overflow-hidden rounded-lg border border-line">
                {[["Batches", first], ["2nd round", second]].map(([label, list]) => (list as Batch[]).length > 0 && (
                  <div key={label as string}>
                    <p className="bg-canvas/60 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{label as string}</p>
                    {(list as Batch[]).map((b) => {
                      const done = !!b.completedAt || b.left === 0;
                      return (
                        <Link key={b.id} href={`/calls/batches/${b.id}`} className="grid grid-cols-[1fr_8rem_9rem_6rem] items-center gap-3 border-t border-line px-3 py-1.5 text-xs first:border-t-0 hover:bg-canvas/50">
                          <span className="truncate font-medium text-ink">{b.name}</span>
                          <span className="truncate text-muted">{b.assigneeId ? names[b.assigneeId] ?? "—" : "Not given out"}</span>
                          <span className="flex items-center gap-1.5"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-canvas"><span className={cn("block h-full rounded-full", done ? "bg-emerald-500" : "bg-sky-500")} style={{ width: `${b.pct}%` }} /></span><span className="w-8 text-right tabular-nums text-muted">{b.pct}%</span></span>
                          <span className={cn("text-right", done ? "font-medium text-emerald-700" : "text-muted")}>{done ? "Finished ✓" : `${b.left} left`}</span>
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
