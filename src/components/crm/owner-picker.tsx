"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** The responsible person as a chip; click to give the lead to someone else (saves at once). */
export function OwnerPicker({ leadId, current, people, action }: { leadId: string; current: { id: string; name: string } | null; people: { id: string; name: string }[]; action: (fd: FormData) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);
  const ini = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const pick = (id: string) => { setOpen(false); const fd = new FormData(); fd.set("leadId", leadId); fd.set("ownerId", id); start(() => action(fd)); };
  const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div ref={ref} className="relative inline-block">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 hover:bg-navy-900/[0.06]" title="Change the responsible person">
        <span className="flex size-5 items-center justify-center rounded-full bg-navy-900 text-[9px] font-semibold text-white">{current ? ini(current.name) : "?"}</span>
        <span className="font-medium text-ink/85">{current?.name ?? "Nobody"}</span>
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <ChevronDown className="size-3.5 opacity-60" />}
      </button>
      {open && (
        <div className="anim-fade absolute left-0 top-full z-30 mt-1 w-64 rounded-xl border border-line bg-surface p-1.5 text-sm shadow-xl">
          <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Responsible person</p>
          {people.length > 8 && <div className="relative mb-1"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find…" className="input h-8 pl-8" /></div>}
          <div className="max-h-64 overflow-y-auto">
            {shown.map((p) => (
              <button key={p.id} type="button" onClick={() => pick(p.id)} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-canvas", p.id === current?.id && "font-medium")}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-navy-900/[0.08] text-[10px] font-semibold text-navy-900">{ini(p.name)}</span>
                <span className="flex-1 truncate">{p.name}</span>
                {p.id === current?.id && <Check className="size-4 text-emerald-600" />}
              </button>
            ))}
            {!shown.length && <p className="px-2 py-2 text-muted">No one found</p>}
          </div>
        </div>
      )}
    </div>
  );
}
