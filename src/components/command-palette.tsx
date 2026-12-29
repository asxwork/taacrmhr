"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Building2, Clock, Contact, CornerDownLeft, FileText, Handshake, Landmark, LayoutGrid, Loader2, MessageCircle, Phone, Search, Target, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icons";

type Hit = { title: string; sub?: string; href: string; icon?: string; path?: string[]; badges?: string[]; tel?: string; wa?: string };
const RECENT_KEY = "ams.search.recent";
type Recent = { q?: string; title?: string; sub?: string; href?: string; at: number };
const readRecent = (): Recent[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as Recent[]; } catch { return []; } };
const pushRecent = (r: Recent) => {
  const list = readRecent().filter((x) => (r.href ? x.href !== r.href : x.q !== r.q));
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([r, ...list].slice(0, 12))); } catch { /* private mode */ }
};
type Group = { label: string; items: Hit[] };

const GROUP_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  Pages: LayoutGrid, Leads: Target, Deals: Handshake, Contacts: Contact, Inventory: Building2, "Matching units": Building2, Projects: Landmark, Employees: Users, Invoices: FileText,
};

/** Opens the palette from anywhere (sidebar button, phone top bar). */
export const openSearch = () => window.dispatchEvent(new Event("open-search"));

/** Ctrl+E / ⌘E: jump to a page or find a lead, deal, contact, unit or employee. */
export function CommandPalette({ pages }: { pages: { href: string; label: string; icon: string; path?: string[] }[] }) {
  const router = useRouter();
  const [state, setState] = useState<"closed" | "open" | "closing">("closed");
  const [q, setQ] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [tab, setTab] = useState("All");
  const [recent, setRecent] = useState<Recent[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  // Play the exit animation before unmounting.
  const close = useCallback(() => setState((s) => (s === "open" ? "closing" : s)), []);
  useEffect(() => {
    if (state !== "closing") return;
    const t = setTimeout(() => setState("closed"), 140);
    return () => clearTimeout(t);
  }, [state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setState((s) => (s === "open" ? "closing" : "open"));
      }
    };
    const onOpen = () => setState("open");
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("open-search", onOpen);
    };
  }, []);

  useEffect(() => {
    if (state !== "open") return;
    setQ("");
    setGroups([]);
    setActive(0);
    setTab("All");
    setRecent(readRecent());
    input.current?.focus();
    const scrollY = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = scrollY; };
  }, [state]);

  // Debounced server search; older responses are cancelled.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setGroups([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { groups: [] }))
        .then((d: { groups: Group[] }) => { setGroups(d.groups); setLoading(false); setActive(0); })
        .catch(() => {});
    }, 120);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  // Pages match on their name and where they live ("hr settings", "tutorials my space"); best matches first:
  // name starts with the words, then name contains them, then the path does.
  const all = useMemo((): Group[] => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return groups;
    const scored = pages.map((p) => {
      const name = p.label.toLowerCase(), hay = `${name} ${(p.path ?? []).join(" ").toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) return null;
      // Exact name first; apps and app areas (CRM › Calls) before single pages; tutorials and help after real pages.
      const kind = p.path?.[0] === "App" ? -0.6 : p.path?.length === 1 && p.path[0] !== "Tutorials" ? -0.4 : p.path?.[0] === "Tutorials" ? 0.8 : 0;
      const score = (name === words.join(" ") ? -1 : name.startsWith(words[0]!) ? 0 : words.every((w) => name.includes(w)) ? 1 : 2) + kind;
      return { p, score };
    }).filter((x): x is { p: (typeof pages)[number]; score: number } => !!x).sort((a, b) => a.score - b.score || a.p.label.length - b.p.label.length).slice(0, 8);
    return [...(scored.length ? [{ label: "Pages", items: scored.map(({ p }) => ({ title: p.label, href: p.href, icon: p.icon, path: p.path })) }] : []), ...groups];
  }, [q, pages, groups]);
  // Tabs: All, or one kind of result (Leads, Deals, Pages…) with its count.
  const tabs = useMemo(() => all.length > 1 ? ["All", ...all.map((g) => g.label)] : [], [all]);
  const shown = useMemo(() => (tab === "All" || !all.some((g) => g.label === tab) ? all : all.filter((g) => g.label === tab)), [all, tab]);
  const apps = useMemo(() => pages.filter((p) => p.path?.[0] === "App"), [pages]);
  const flat = shown.flatMap((g) => g.items);
  const current = Math.min(active, Math.max(flat.length - 1, 0));

  /** newTab: Shift + Enter (or Ctrl/Cmd + click) opens the result in a new browser tab. */
  function go(hit: Hit | undefined, newTab = false) {
    if (!hit) return;
    if (q.trim().length >= 2) pushRecent({ q: q.trim(), at: Date.now() });
    if (!hit.href.includes("?q=") && !hit.title.startsWith("See all")) pushRecent({ title: hit.title, sub: hit.sub ?? hit.path?.join(" › "), href: hit.href, at: Date.now() });
    close();
    if (newTab) window.open(hit.href, "_blank", "noopener");
    else router.push(hit.href);
  }

  function move(next: number) {
    setActive(next);
    list.current?.querySelector(`[data-i="${next}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" && flat.length) { e.preventDefault(); move((current + 1) % flat.length); }
    else if (e.key === "ArrowUp" && flat.length) { e.preventDefault(); move((current - 1 + flat.length) % flat.length); }
    else if (e.key === "Enter") { e.preventDefault(); go(flat[current], e.shiftKey || e.ctrlKey || e.metaKey); }
    else if (e.key === "Tab" && tabs.length) { e.preventDefault(); const n = tabs.indexOf(tab); setTab(tabs[(n + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]!); setActive(0); }
  }

  if (state === "closed") return null;
  const leaving = state === "closing";
  let i = -1;
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center sm:items-start sm:px-4 sm:pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className={cn("absolute inset-0 bg-navy-950/50", leaving ? "palette-backdrop-out" : "anim-fade")} onClick={close} />
      <div
        className={cn(
          "relative flex w-full flex-col overflow-hidden bg-surface shadow-2xl ring-1 ring-black/5 sm:max-h-[72vh] sm:max-w-2xl sm:rounded-2xl",
          leaving ? "palette-out" : "palette-in",
        )}
        onKeyDown={onKeyDown}
      >
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
          <button onClick={close} className="rounded-md p-1.5 text-muted hover:text-ink sm:hidden" aria-label="Close search"><ArrowLeft className="size-5" /></button>
          <span className="hidden size-5 items-center justify-center text-muted sm:flex">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          </span>
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search pages, leads, deals, people…"
            className="palette-input h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted/80 sm:text-[15px]"
            role="combobox"
            aria-expanded
            aria-controls="search-results"
            aria-activedescendant={flat.length ? `search-${current}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {loading && <Loader2 className="size-4 animate-spin text-muted sm:hidden" />}
          {q && <button onClick={() => { setQ(""); input.current?.focus(); }} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-ink">Clear</button>}
          <kbd className="hidden rounded-md border border-line bg-canvas px-1.5 py-0.5 font-sans text-[10px] text-muted sm:block">Esc</kbd>
        </div>

        {tabs.length > 0 && (
          <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((t) => {
              const n = t === "All" ? all.reduce((s, g) => s + g.items.length, 0) : all.find((g) => g.label === t)?.items.length ?? 0;
              return (
                <button key={t} onClick={() => { setTab(t); setActive(0); input.current?.focus(); }} className={cn("shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors", tab === t ? "bg-navy-900 text-white" : "bg-canvas text-muted hover:text-ink")}>
                  {t} <span className={cn("tabular-nums", tab === t ? "text-white/70" : "text-muted/70")}>{n}</span>
                </button>
              );
            })}
          </div>
        )}
        <div
          ref={list}
          id="search-results"
          role="listbox"
          className="flex-1 overflow-y-auto overscroll-contain p-2"
          onPointerMove={(e) => { pointer.current = { x: e.clientX, y: e.clientY }; }}
        >
          {shown.map((g) => {
            const GroupIcon = GROUP_ICON[g.label] ?? LayoutGrid;
            return (
              <div key={g.label} className="palette-group pb-1">
                <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted"><GroupIcon className="size-3.5" />{g.label}<span className="font-normal normal-case tracking-normal text-muted/70">· {g.items.length}</span></p>
                {g.items.map((hit) => {
                  const idx = ++i;
                  const on = idx === current;
                  // Pages show their own sidebar icon; records show their type's icon.
                  const Icon = (hit.icon && NAV_ICONS[hit.icon]) || GroupIcon;
                  return (
                    <button
                      key={`${hit.href}|${hit.title}`}
                      id={`search-${idx}`}
                      data-i={idx}
                      role="option"
                      aria-selected={on}
                      // Only follow the mouse when it actually moves, so a resting pointer doesn't steal the selection.
                      onPointerEnter={(e) => pointer.current && (pointer.current.x !== e.clientX || pointer.current.y !== e.clientY) && setActive(idx)}
                      onClick={(e) => go(hit, e.shiftKey || e.ctrlKey || e.metaKey)}
                      className={cn(
                        "group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-100",
                        on ? "bg-navy-900/[0.06]" : "hover:bg-canvas",
                      )}
                    >
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md transition-colors", on ? "bg-navy-900 text-white" : "bg-canvas text-muted")}>
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-sm font-medium"><Mark text={hit.title} q={q} /></span>
                          {hit.badges?.map((b) => <span key={b} className={cn("shrink-0 rounded px-1.5 py-px text-[10px] font-semibold", b === "Broker" ? "bg-violet-100 text-violet-800" : b === "Shuffled" ? "bg-amber-100 text-amber-800" : "bg-canvas text-ink/70 ring-1 ring-inset ring-line")}>{b}</span>)}
                        </span>
                        {hit.path?.length ? (
                          <span className="mt-0.5 flex min-w-0 items-center gap-1 truncate text-xs text-muted">
                            {hit.path[0] === "App" ? <span className="rounded bg-navy-900/[0.07] px-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink/70">App</span>
                              : hit.path.map((part, k) => <span key={k} className="flex items-center gap-1">{k > 0 && <span className="text-muted/60">›</span>}<span className={k === 0 ? "font-medium text-ink/70" : ""}>{part}</span></span>)}
                          </span>
                        ) : hit.sub ? <span className="block truncate text-xs text-muted">{hit.sub}</span> : null}
                      </span>
                      {(hit.tel || hit.wa) && (
                        <span className="flex shrink-0 gap-1">
                          {hit.tel && <a href={hit.tel} onClick={(e) => e.stopPropagation()} title="Call" aria-label="Call" className="flex size-8 items-center justify-center rounded-md border border-line bg-surface text-navy-900 hover:bg-canvas"><Phone className="size-3.5" /></a>}
                          {hit.wa && <a href={hit.wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title="WhatsApp" aria-label="WhatsApp" className="flex size-8 items-center justify-center rounded-md border border-line bg-surface text-[#1a9e4b] hover:bg-canvas"><MessageCircle className="size-3.5" /></a>}
                        </span>
                      )}
                      <CornerDownLeft className={cn("size-4 shrink-0 text-muted transition-opacity", on ? "opacity-100" : "opacity-0")} />
                    </button>
                  );
                })}
              </div>
            );
          })}
          {q.trim().length >= 2 && !loading && all.length === 0 && (
            <p className="px-3 py-10 text-center text-sm text-muted">Nothing matches “{q.trim()}”.</p>
          )}
          {!q.trim() && (
            // Empty box: your apps as quick tiles.
            <div className="p-1">
              {recent.length > 0 && (
                <div className="mb-3">
                  <p className="flex items-center px-1.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Recent
                    <button onClick={() => { localStorage.removeItem(RECENT_KEY); setRecent([]); }} className="ml-auto rounded px-1.5 py-0.5 text-[11px] font-normal normal-case tracking-normal hover:bg-canvas hover:text-ink">Clear</button></p>
                  <div className="mb-1 flex flex-wrap gap-1.5 px-1.5">
                    {recent.filter((r) => r.q).slice(0, 6).map((r) => <button key={`q${r.q}`} onClick={() => { setQ(r.q!); input.current?.focus(); }} className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs hover:bg-canvas"><Search className="size-3 text-muted" />{r.q}</button>)}
                  </div>
                  {recent.filter((r) => r.href).slice(0, 5).map((r) => (
                    <button key={r.href} onClick={() => go({ title: r.title ?? "", href: r.href!, sub: r.sub })} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left hover:bg-canvas">
                      <Clock className="size-4 shrink-0 text-muted" /><span className="min-w-0 flex-1"><span className="block truncate text-sm">{r.title}</span>{r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}</span>
                      <X className="size-3.5 text-muted/60 hover:text-ink" onClick={(e) => { e.stopPropagation(); const next = readRecent().filter((x) => x.href !== r.href); localStorage.setItem(RECENT_KEY, JSON.stringify(next)); setRecent(next); }} />
                    </button>
                  ))}
                </div>
              )}
              <p className="px-1.5 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Go to</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {apps.map((a) => {
                  const Icon = NAV_ICONS[a.icon] ?? LayoutGrid;
                  return (
                    <button key={a.href} onClick={() => go({ title: a.label, href: a.href })} className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5 text-left text-sm font-medium transition hover:border-navy-900/30 hover:bg-canvas">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-navy-900 text-white"><Icon className="size-4" /></span>{a.label}
                    </button>
                  );
                })}
              </div>
              <div className="px-1.5 pb-1 pt-4 text-xs text-muted">
                <p className="mb-1.5">Type to find any page, or a lead, deal, contact, project, unit, invoice or employee.</p>
                <div className="flex flex-wrap gap-1.5">
                  {[["#1520", "lead number"], ["0300 1234567", "any phone, any format"], ["ali dha", "words in any order"], ["3 bed dha under 2 crore", "units"]].map(([ex, what]) => (
                    <button key={ex} onClick={() => { setQ(ex!); input.current?.focus(); }} className="rounded-md bg-canvas px-2 py-1 hover:text-ink"><b className="font-medium text-ink/80">{ex}</b> · {what}</button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {q.trim().length === 1 && <p className="px-3 pb-2 pt-3 text-xs text-muted">Keep typing to search records too…</p>}
        </div>

        <div className="hidden shrink-0 items-center gap-4 border-t border-line bg-canvas/60 px-4 py-2 text-[11px] text-muted sm:flex">
          <span><kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> to move</span>
          <span><kbd className="font-sans">↵</kbd> to open</span>
          <span><kbd className="font-sans">Shift</kbd> + <kbd className="font-sans">↵</kbd> new tab</span>
          {tabs.length > 0 && <span><kbd className="font-sans">Tab</kbd> next group</span>}
          <span className="ml-auto">Ctrl E to toggle</span>
        </div>
      </div>
    </div>
  );
}

/** The typed words highlighted inside a result's name. */
function Mark({ text, q }: { text: string; q: string }) {
  const words = q.trim().toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return <>{text.split(re).map((part, i) => (words.includes(part.toLowerCase()) ? <mark key={i} className="rounded-sm bg-gold-300/50 px-0.5 text-inherit">{part}</mark> : part))}</>;
}
