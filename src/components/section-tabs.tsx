"use client";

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
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Section" ref={(el) => { el?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" }); }} className="section-tabs -mx-3 mb-3 overflow-x-auto bg-canvas/95 px-3 backdrop-blur [scrollbar-width:none] max-lg:sticky max-lg:top-14 max-lg:z-20 sm:-mx-1 sm:mb-5 sm:px-1 lg:bg-transparent lg:backdrop-blur-none [&::-webkit-scrollbar]:hidden">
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
  );
}
