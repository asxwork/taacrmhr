"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

/** A Filters button that slides the report's filters in from the right. `defaultOpen` opens it on arrival. */
export function FilterPanel({ children, defaultOpen = false, count = 0 }: { children: React.ReactNode; defaultOpen?: boolean; count?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas print:hidden">
        <Filter className="size-4" /> Filters{count ? <span className="rounded-full bg-navy-900 px-1.5 text-[10px] text-white">{count}</span> : null}
      </button>
      <div className={cn("fixed inset-0 z-40 bg-black/20 transition-opacity print:hidden", open ? "opacity-100" : "pointer-events-none opacity-0")} onClick={() => setOpen(false)} aria-hidden />
      <aside aria-label="Filters" aria-hidden={!open} inert={!open} className={cn("fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col bg-surface shadow-2xl transition-transform duration-200 print:hidden", open ? "translate-x-0" : "translate-x-full")}>
        <header className="flex items-center gap-2 bg-navy-900 px-4 py-3 text-white">
          <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1 hover:bg-white/10" aria-label="Close filters"><ChevronRight className="size-5" /></button>
          <h2 className="font-semibold">Filters</h2>
        </header>
        {/* Generating closes the panel (anything inside that navigates). */}
        <div className="flex-1 overflow-y-auto p-4" onClickCapture={(e) => { if ((e.target as HTMLElement).closest("[data-filter-go]")) setTimeout(() => setOpen(false), 150); }}>{children}</div>
      </aside>
    </>
  );
}
