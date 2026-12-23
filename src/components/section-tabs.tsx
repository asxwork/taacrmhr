"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "@/components/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { activeTab, underNestedTab, type Section, type SectionTab } from "@/lib/sections";
import { NAV_ITEMS } from "@/lib/nav";
import { NAV_ICONS } from "@/components/nav-icons";

// Each tab borrows the icon of the menu item with the same link (or the same page), so tabs and menu match.
const ICON_BY_HREF = new Map<string, string>();
for (const i of NAV_ITEMS) if (i.href && i.icon) { if (!ICON_BY_HREF.has(i.href)) ICON_BY_HREF.set(i.href, i.icon); const p = i.href.split(/[?#]/)[0]!; if (!ICON_BY_HREF.has(p)) ICON_BY_HREF.set(p, i.icon); }

/**
 * The screens of the current section as tabs across the top of the page (filtered to what the user may open).
 * Picked here from the address on every page change: the page frame (layout) isn't re-rendered when you move
 * between sections, so tabs worked out there went stale.
 */
export function SectionTabs({ sections, app }: { sections: Section[]; app?: string }) {
  const path = usePathname();
  const params = useSearchParams();
  const pathOf = (h: string) => h.split("?")[0];
  const exact = sections.filter((s) => s.tabs.some((t) => pathOf(t.href) === path));
  const hits = exact.length ? exact : sections.filter((s) => s.tabs.some((t) => underNestedTab(t, path)));
  const section = hits.find((s) => s.app && path.startsWith("/me")) ?? hits.find((s) => !s.app || s.app === app) ?? hits[0];
  const tabs: SectionTab[] = section?.tabs ?? [];
  const active = activeTab(tabs, path, params);
  // The Leads list has its own views switcher (All / My leads / Follow-ups … More), so no tab strip there.
  const hideHere = path === "/crm/leads";
  // Arrows at the ends when the tabs don't fit, so hidden tabs can be reached with a click (not only a swipe).
  const nav = useRef<HTMLElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = nav.current;
    if (el) setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    el.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [path, tabs.length, measure]);
  const slide = (dir: number) => nav.current?.scrollBy({ left: dir * Math.max(200, (nav.current.clientWidth ?? 400) * 0.6), behavior: "smooth" });
  if (tabs.length < 2 || hideHere) return null;
  // Small arrows inside the bar over a soft fade (no half-circle over the tabs); the page-wide edge helper is off here.
  const arrow = "absolute top-1/2 z-10 grid size-7 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface/95 text-ink/70 shadow-sm transition hover:bg-surface hover:text-ink";
  return (
    <div className="section-tabs-wrap relative max-lg:sticky max-lg:top-14 max-lg:z-20">
    {edges.left && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-14 bg-gradient-to-r from-[var(--color-canvas)] to-transparent max-lg:hidden" />}
    {edges.right && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[5] w-14 bg-gradient-to-l from-[var(--color-canvas)] to-transparent max-lg:hidden" />}
    {edges.left && <button type="button" data-edge-btn onClick={() => slide(-1)} aria-label="Scroll tabs left" className={cn(arrow, "left-0")}><ChevronLeft className="size-4" /></button>}
    {edges.right && <button type="button" data-edge-btn onClick={() => slide(1)} aria-label="Scroll tabs right" className={cn(arrow, "right-0")}><ChevronRight className="size-4" /></button>}
    <nav aria-label="Section" ref={nav} onScroll={measure} data-edge-own="1" className="section-tabs scroll-smooth -mx-3 mb-3 overflow-x-auto bg-canvas/95 px-3 backdrop-blur [scrollbar-width:none] sm:-mx-1 sm:mb-5 sm:px-1 lg:bg-transparent lg:backdrop-blur-none [&::-webkit-scrollbar]:hidden">
      <div className="flex min-w-max gap-1 py-0.5">
        {tabs.map((t) => {
          const on = active?.href === t.href;
          const Icon = NAV_ICONS[ICON_BY_HREF.get(t.href) ?? ICON_BY_HREF.get(t.href.split(/[?#]/)[0]!) ?? ""];
          return (
            <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
              className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors", on ? "bg-surface font-semibold text-ink shadow-sm ring-1 ring-line" : "text-ink/65 hover:bg-surface/60 hover:text-ink")}>
              {Icon && <Icon className={cn("size-4", on ? "text-navy-900" : "opacity-70")} />}{t.label}
            </Link>
          );
        })}
      </div>
    </nav>
    </div>
  );
}
