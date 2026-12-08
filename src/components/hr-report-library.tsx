"use client";

import { useEffect, useMemo, useState } from "react";
import { Bookmark, CalendarRange, FileSpreadsheet, Lock, Plus, Search, Star, Trash2, Users } from "lucide-react";
import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { deleteSavedReport } from "@/app/(app)/reports/hr/actions";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui";

export type LibraryItem = {
  key: string; name: string; category: string; about: string; href: string;
  dated?: boolean; payroll?: boolean;
  /** Saved reports: who saved it, whether it's shared, and its id when the viewer may remove it. */
  saved?: { by: string; shared: boolean; removableId?: string; base: string };
};

const STAR_KEY = "ams.hrReports.starred";
const readStars = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(STAR_KEY) ?? "[]")); } catch { return new Set<string>(); } };

/**
 * Reports → HR library: every HR report in one searchable list, with a category sidebar on the left (counts),
 * starred reports at the top and the reports people saved with their filters or built themselves.
 */
export function HrReportLibrary({ items, categories, builder = true }: { items: LibraryItem[]; categories: string[]; builder?: boolean }) {
  const [cat, setCat] = useState<string>("All");
  const [q, setQ] = useState("");
  const [stars, setStars] = useState<Set<string>>(new Set());
  useEffect(() => setStars(readStars()), []);
  const toggleStar = (k: string) => {
    const n = new Set(stars); if (n.has(k)) n.delete(k); else n.add(k);
    setStars(n);
    try { localStorage.setItem(STAR_KEY, JSON.stringify([...n])); } catch { /* private window: stars last this visit */ }
  };

  const savedCount = items.filter((i) => i.saved).length;
  const cats: [string, number][] = [
    ["All", items.length],
    ["Starred", items.filter((i) => stars.has(i.key)).length],
    ["Saved & custom", savedCount],
    ...categories.map((c) => [c, items.filter((i) => i.category === c && !i.saved).length] as [string, number]),
  ];
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items
      .filter((i) => cat === "All" || (cat === "Starred" ? stars.has(i.key) : cat === "Saved & custom" ? !!i.saved : i.category === cat && !i.saved))
      .filter((i) => !s || `${i.name} ${i.about} ${i.category}`.toLowerCase().includes(s))
      .sort((a, b) => Number(stars.has(b.key)) - Number(stars.has(a.key)));
  }, [items, cat, q, stars]);

  return (
    <div className="grid gap-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
      {/* Categories: a sidebar on desktop, a scrolling chip row on phones. */}
      <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {cats.map(([c, n]) => (
          <button key={c} type="button" onClick={() => setCat(c)} className={cn("flex shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm", cat === c ? "bg-surface font-medium shadow-sm ring-1 ring-line" : "text-muted hover:bg-black/5 hover:text-ink")}>
            <span className="flex items-center gap-2">{c === "Starred" && <Star className="size-3.5" />}{c === "Saved & custom" && <Bookmark className="size-3.5" />}{c}</span>
            <span className="text-xs tabular-nums text-muted">{n}</span>
          </button>
        ))}
        {builder && <Link href="/reports/hr/builder" className="mt-2 hidden items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted hover:border-gold-400 hover:text-ink lg:flex"><Plus className="size-4" /> Build a report</Link>}
      </nav>

      <div className="min-w-0 rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${items.length} reports…`} className="input h-10 w-full pl-9" />
          </div>
          {builder && <Link href="/reports/hr/builder" className={buttonClass("primary", "h-10")}><Plus className="size-4" /> Build a report</Link>}
        </div>
        {list.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">{cat === "Starred" ? "Star a report (☆) to keep it here." : cat === "Saved & custom" ? "Open a report, set filters and press “Save this report”, or build your own." : "No report matches."}</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((i) => (
              <li key={i.key} className="group flex items-center gap-3 px-3 py-2.5 hover:bg-canvas/60">
                <button type="button" onClick={() => toggleStar(i.key)} aria-label={stars.has(i.key) ? "Unstar" : "Star"} className={cn("shrink-0 rounded p-1", stars.has(i.key) ? "text-amber-500" : "text-line hover:text-muted")}>
                  <Star className={cn("size-4", stars.has(i.key) && "fill-current")} />
                </button>
                <Link href={i.href} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", i.saved ? "bg-violet-50 text-violet-600" : "bg-canvas text-muted")}>
                    {i.saved ? <Bookmark className="size-4" /> : <FileSpreadsheet className="size-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{i.name}</span>
                    <span className="block truncate text-xs text-muted">{i.saved ? `${i.saved.base} · saved by ${i.saved.by}` : i.about}</span>
                  </span>
                </Link>
                <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  {i.saved?.shared && <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] text-sky-700"><Users className="size-3" /> Shared</span>}
                  {i.dated && <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2 py-0.5 text-[11px] text-muted"><CalendarRange className="size-3" /> Dates</span>}
                  {i.payroll && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700"><Lock className="size-3" /> Pay data</span>}
                  <span className="w-28 truncate text-right text-xs text-muted">{i.saved ? "Saved" : i.category}</span>
                </span>
                {i.saved?.removableId && (
                  <ActionForm action={deleteSavedReport} className="shrink-0">
                    <input type="hidden" name="id" value={i.saved.removableId} />
                    <button type="submit" aria-label="Remove saved report" title="Remove" onClick={(e) => { if (!confirm(`Remove “${i.name}”?`)) e.preventDefault(); }} className="rounded p-1 text-muted opacity-60 hover:text-red-600 group-hover:opacity-100"><Trash2 className="size-4" /></button>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
