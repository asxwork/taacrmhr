"use client";

import Link from "@/components/link";
import { useEffect, useRef, useState } from "react";
import { Eye, Mail, MoreVertical, Play, Search } from "lucide-react";
import { cn } from "@/lib/utils";

type Item = { key: string; name: string; group: string; desc: string; href: string; scheduled?: string | null };

function RowMenu({ href }: { href: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const sep = href.includes("?") ? "&" : "?";
  const cls = "flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-canvas";
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label="Report actions" aria-expanded={open} className="grid size-8 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink"><MoreVertical className="size-4" /></button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-line bg-surface p-1 shadow-lg">
          <Link href={href} className={cls}><Eye className="size-4 text-muted" /> View</Link>
          <Link href={`${href}${sep}filters=1`} className={cls}><Play className="size-4 text-muted" /> Generate</Link>
          <Link href={`${href}${sep}schedule=1`} className={cls}><Mail className="size-4 text-muted" /> Schedule email</Link>
        </div>
      )}
    </div>
  );
}

/** All attendance reports in one table: type, whether it is emailed on a schedule, and View / Generate / Schedule email. */
export function AttTemplateList({ items }: { items: Item[] }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const groups = [...new Set(items.map((i) => i.group))];
  const shown = items.filter((i) => (!group || i.group === group) && (!q || `${i.name} ${i.desc} ${i.group}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="card rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <div className="flex flex-wrap gap-1">
          {["", ...groups].map((g) => (
            <button key={g || "all"} type="button" onClick={() => setGroup(g)} className={cn("rounded-full px-3 py-1 text-xs font-medium", group === g ? "bg-navy-900 text-white" : "text-muted hover:bg-canvas hover:text-ink")}>
              {g || "All"} <span className="opacity-60">{g ? items.filter((i) => i.group === g).length : items.length}</span>
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a report, e.g. late, calendar" className="input h-9 pl-9" aria-label="Find a report" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wide text-muted">
            <tr className="border-b border-line"><th className="px-4 py-2.5 font-medium">Name</th><th className="px-3 py-2.5 font-medium">Report type</th><th className="px-3 py-2.5 font-medium">Schedule status</th><th className="w-12" /></tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.key} className="border-b border-line last:border-0 hover:bg-canvas/60">
                <td className="px-4 py-2.5"><Link href={i.href} className="font-medium hover:underline">{i.name}</Link><span className="block text-xs text-muted">{i.desc}</span></td>
                <td className="px-3 py-2.5 text-muted">{i.group}</td>
                <td className="px-3 py-2.5">{i.scheduled ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">{i.scheduled}</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200">Not scheduled</span>}</td>
                <td className="px-2 py-2.5 text-right"><RowMenu href={i.href} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length && <p className="py-10 text-center text-sm text-muted">No report matches “{q}”.</p>}
    </div>
  );
}
