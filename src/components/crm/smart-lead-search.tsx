"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Loader2, Pin, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { DATE_FILTERS, LEAD_FILTER_KEYS, STATUS_GROUPS, filterQuery, type LeadFilters } from "@/lib/lead-filters-shared";
import { pinLeadView, saveLeadFilter } from "@/app/(app)/crm/leads/filter-actions";
import { LeadFilterBar, type FilterPreset, type Opt } from "@/components/crm/lead-filter-bar";
import { cn } from "@/lib/utils";

type Options = { stages: Opt[]; sources: Opt[]; projects: Opt[]; owners: Opt[]; branches?: Opt[]; canShare?: boolean; csrAgents?: string[]; customFields?: { id: string; label: string; kind: string; opts: string[] }[] };
type K = keyof LeadFilters;
/** One thing the bar knows: typing its label (or the start of it) turns into this filter. */
type Item = { key: K; value: string; label: string; kind: string; not?: K; single?: boolean; extra?: LeadFilters; n?: string };
type Piece = { item: Item; neg: boolean };
type Sugg = { id: string; label: string; hint?: string; filters?: LeadFilters; rest?: string; href?: string; icon?: "search" | "star" | "clock" | "pin" };

const LIST_KEYS: K[] = ["stage", "source", "owner", "branch", "project", "csr", "xstage", "xsource", "xowner", "xbranch", "xproject", "xq"];
const STOP = new Set(["in", "of", "for", "by", "leads", "lead", "and", "or", "with", "the", "a", "show", "me", "all"]);
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+ ]/g, " ").replace(/\s+/g, " ").trim();
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseQs = (q: string) => Object.fromEntries(new URLSearchParams(q)) as LeadFilters;

/** Adds a value to a filter: list filters collect several values (= any of them), others are replaced. */
function addTo(f: LeadFilters, key: K, value: string, single?: boolean): LeadFilters {
  if (single || !LIST_KEYS.includes(key)) return { ...f, [key]: value };
  const cur = (f[key] ?? "").split(",").filter(Boolean);
  return cur.includes(value) ? f : { ...f, [key]: [...cur, value].join(",") };
}
function removeFrom(f: LeadFilters, key: K, value?: string): LeadFilters {
  const next = { ...f };
  if (value && LIST_KEYS.includes(key)) {
    const rest = (f[key] ?? "").split(",").filter((v) => v && v !== value);
    if (rest.length) next[key] = rest.join(","); else delete next[key];
  } else delete next[key];
  if (key === "created") { delete next.cfrom; delete next.cto; }
  if (key === "bmin" || key === "bmax") { delete next.bmin; delete next.bmax; }
  return next;
}
const amount = (n: string, unit: string) => {
  const v = Number(n);
  const u = unit.toLowerCase();
  return Math.round(v * (u.startsWith("cr") ? 1e7 : u.startsWith("la") ? 1e5 : u === "m" ? 1e6 : u === "k" ? 1e3 : 1));
};
const money = (n: number) => (n >= 1e7 ? `${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(1)} Lac` : n.toLocaleString("en-PK"));

/**
 * Leads smart search: one box that understands plain words ("haya new request dha", "not contacted 7 days",
 * "budget 2-3 cr", "+4420", "-junk"), shows suggestions with how many leads each would give, and keeps every
 * filter as a tag you can change or remove. Saved views, recent searches and the full filter panel sit behind it.
 */
export function SmartLeadSearch({ filters, presets, options, onApply, busy, total, isSuperAdmin, pinnedView, onSelectAll, leftSlot, rightSlot }: {
  filters: LeadFilters;
  presets: FilterPreset[];
  options: Options;
  onApply: (f: LeadFilters) => void;
  busy?: boolean;
  total: number;
  isSuperAdmin?: boolean;
  pinnedView?: { name: string; query: string } | null;
  onSelectAll?: () => void;
  /** Shown inside the bar: the view picker (left) and the attention counters (right). */
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const [text, setText] = useState(filters.q ?? "");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [panel, setPanel] = useState(false);
  const [saving, setSaving] = useState<null | "form">(null);
  const [saveName, setSaveName] = useState("");
  const [saveShare, setSaveShare] = useState(false);
  const [savePin, setSavePin] = useState(false);
  const [editChip, setEditChip] = useState<string | null>(null);
  const [recent, setRecent] = useState<{ label: string; query: string }[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setText(filters.q ?? ""), [filters.q]);
  useEffect(() => { try { setRecent(JSON.parse(localStorage.getItem("leads:recent") ?? "[]")); } catch { /* private mode */ } }, []);

  // Everything the bar can recognise.
  const vocab = useMemo<Item[]>(() => {
    const v: Item[] = [];
    for (const s of options.stages) v.push({ key: "stage", value: s.id, label: s.name, kind: "Stage", not: "xstage" });
    for (const o of [{ id: "me", name: "Me" }, ...options.owners]) v.push({ key: "owner", value: o.id, label: o.name, kind: "Agent", not: "xowner" });
    for (const s of options.sources) v.push({ key: "source", value: s.id, label: s.name, kind: "Source", not: "xsource" });
    for (const b of options.branches ?? []) v.push({ key: "branch", value: b.id, label: b.name, kind: "Branch", not: "xbranch" });
    for (const p of options.projects) v.push({ key: "project", value: p.id, label: p.name, kind: "Project", not: "xproject" });
    const known = new Set(options.projects.map((p) => p.name.toLowerCase()));
    for (const p of presets.filter((x) => x.section === "Projects")) if (!known.has(p.name.toLowerCase())) v.push({ key: "pname", value: p.name, label: p.name, kind: "Project", single: true });
    for (const c of options.csrAgents ?? []) v.push({ key: "csr", value: c, label: c, kind: "CSR agent" });
    v.push({ key: "group", value: "open", label: "In progress", kind: "Status", single: true }, { key: "group", value: "open", label: "Open", kind: "Status", single: true },
      { key: "group", value: "converted", label: "Completed", kind: "Status", single: true }, { key: "group", value: "converted", label: "Converted", kind: "Status", single: true },
      { key: "group", value: "junk", label: "Closed", kind: "Status", single: true }, { key: "group", value: "junk", label: "Not interested", kind: "Status", single: true });
    v.push({ key: "activity", value: "overdue", label: "Overdue", kind: "Activity", single: true }, { key: "activity", value: "today", label: "Due today", kind: "Activity", single: true },
      { key: "activity", value: "none", label: "Nothing planned", kind: "Activity", single: true }, { key: "activity", value: "none", label: "No activity", kind: "Activity", single: true },
      { key: "activity", value: "planned", label: "Planned", kind: "Activity", single: true });
    v.push({ key: "broker", value: "only", label: "Brokers", kind: "Brokers", single: true, not: "broker" }, { key: "reshuffled", value: "1", label: "Reshuffled", kind: "Reshuffle", single: true }, { key: "reshuffled", value: "0", label: "Not reshuffled", kind: "Reshuffle", single: true });
    for (const [val, lab] of [["today", "Created today"], ["yesterday", "Created yesterday"], ["week", "Created this week"], ["month", "Created this month"], ["7d", "Created last 7 days"], ["30d", "Created last 30 days"], ["today", "Today"], ["yesterday", "Yesterday"], ["week", "This week"], ["month", "This month"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]] as const)
      v.push({ key: "created", value: val, label: lab, kind: "Created", single: true });
    for (const it of v) it.n = norm(it.label);
    return v;
  }, [options, presets]);
  const nameOf = (key: K, value: string) => {
    const base = key.startsWith("x") ? (key.slice(1) as K) : key;
    return vocab.find((i) => i.key === base && i.value === value)?.label ?? value;
  };

  /** Patterns that aren't simple names: not contacted N days, budgets, months, number prefixes. Returns filters + words used. */
  function pattern(words: string[], i: number): { f: LeadFilters; used: number; label: string } | null {
    const rest = words.slice(i).join(" ");
    let m = rest.match(/^(?:not contacted|stale|no contact)(?: for)? (\d+)(?: days?| d)?\b/);
    if (m) return { f: { stale: m[1] }, used: m[0].split(" ").length, label: `Not contacted ${m[1]}+ days` };
    m = rest.match(/^(?:budget |under |below |above |over |from )?(\d+(?:\.\d+)?) ?(?:(?:-|to) ?(\d+(?:\.\d+)?) ?)?(cr|crore|crores|lac|lacs|lakh|lakhs|m|k)\b/);
    if (m) {
      const word = rest.split(" ")[0];
      const a = amount(m[1]!, m[3]!), b = m[2] ? amount(m[2], m[3]!) : null;
      const f: LeadFilters = b ? { bmin: String(a), bmax: String(b) } : word === "under" || word === "below" ? { bmax: String(a) } : word === "above" || word === "over" || word === "from" ? { bmin: String(a) } : { bmin: String(Math.round(a * 0.85)), bmax: String(Math.round(a * 1.15)) };
      return { f, used: m[0].trim().split(" ").length, label: `Budget ${f.bmin ? money(+f.bmin) : "…"}–${f.bmax ? money(+f.bmax) : "…"}` };
    }
    m = rest.match(/^(?:created (?:in )?)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b(?: (\d{4}))?/);
    if (m) {
      const mi = MONTHS.findIndex((x) => x.startsWith(m![1]!.slice(0, 3)));
      const now = new Date();
      const year = m[2] ? Number(m[2]) : mi > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear();
      const from = new Date(year, mi, 1), to = new Date(year, mi + 1, 0);
      return { f: { created: "custom", cfrom: ymd(from), cto: ymd(to) }, used: m[0].split(" ").length, label: `Created in ${MONTHS[mi]![0]!.toUpperCase()}${MONTHS[mi]!.slice(1)} ${year}` };
    }
    m = (words[i] ?? "").match(/^(\+\d{1,6}|00\d{1,6}|0\d{2,5})$/);
    if (m) return { f: { pfx: m[1] }, used: 1, label: `Number starts ${m[1]}` };
    return null;
  }

  /** Reads the whole text: recognised pieces become filters, the rest stays as a text search. */
  function parse(raw: string): { f: LeadFilters; labels: string[]; restText: string; found: number } {
    // "2-3 cr" → "2 to 3 cr" (a range, not "minus 3"); "-junk" → not junk.
    const words = norm(raw.replace(/(\d)\s*-\s*(\d)/g, "$1 to $2").replace(/(^|\s)-(?=\S)/g, "$1zznotzz")).split(" ").filter(Boolean);
    let f: LeadFilters = {};
    const labels: string[] = [];
    const left: string[] = [];
    let found = 0;
    for (let i = 0; i < words.length;) {
      let neg = false;
      if (words[i]!.startsWith("zznotzz")) { neg = true; words[i] = words[i]!.slice(7); if (!words[i]) { i++; continue; } }
      if (!neg && words[i] === "not" && words[i + 1] && words[i + 1] !== "contacted" && words[i + 1] !== "interested") { neg = true; i++; }
      const p = !neg ? pattern(words, i) : null;
      if (p) { f = { ...f, ...p.f }; labels.push(p.label); found++; i += p.used; continue; }
      let hit: { item: Item; used: number } | null = null;
      for (let n = Math.min(4, words.length - i); n >= 1 && !hit; n--) {
        const g = words.slice(i, i + n).join(" ");
        if (n === 1 && STOP.has(g)) break;
        const exact = vocab.filter((x) => x.n === g);
        const pre = g.length >= 3 ? vocab.filter((x) => x.n!.startsWith(g)) : [];
        const pick = exact[0] ?? (new Set(pre.map((x) => x.kind)).size === 1 || pre.length === 1 ? pre[0] : pre.find((x) => x.kind === "Stage") ?? pre.find((x) => x.kind === "Agent") ?? pre[0]);
        if (pick) hit = { item: pick, used: n };
      }
      if (hit) {
        const it = hit.item;
        if (neg && it.key === "broker") f = { ...f, broker: "hide" };
        else if (neg && it.not) f = addTo(f, it.not, it.value);
        else if (!neg) f = addTo(f, it.key, it.value, it.single);
        else { left.push(`-${words.slice(i, i + hit.used).join(" ")}`); i += hit.used; continue; }
        labels.push(`${neg ? "Not " : ""}${it.kind}: ${it.label}`);
        found++; i += hit.used; continue;
      }
      if (neg) f = addTo(f, "xq", words[i]!); else if (!STOP.has(words[i]!)) left.push(words[i]!);
      if (neg) { labels.push(`Not “${words[i]}”`); found++; }
      i++;
    }
    return { f, labels, restText: left.join(" "), found };
  }

  const base: LeadFilters = useMemo(() => { const b = { ...filters }; delete b.q; delete b.all; return b; }, [filters]);
  const apply = (f: LeadFilters, q?: string) => {
    const next: LeadFilters = { ...f, ...(q ? { q } : {}) };
    if (!q) delete next.q;
    for (const k of Object.keys(next) as K[]) if (!next[k]) delete next[k];
    if (!Object.keys(next).filter((k) => k !== "sort").length && pinnedView) next.all = "1";
    onApply(next);
    setOpen(false); setHi(0);
    const qs = filterQuery(next);
    if (qs && qs !== "all=1") {
      const label = describe(next).join(" · ").slice(0, 80) || "Search";
      const r = [{ label, query: new URLSearchParams({ ...next } as Record<string, string>).toString() }, ...recent.filter((x) => x.label !== label)].slice(0, 5);
      setRecent(r);
      try { localStorage.setItem("leads:recent", JSON.stringify(r)); } catch { /* private mode */ }
    }
  };

  // Suggestions for what's typed.
  // Typing stays instant: suggestions follow a moment behind on big lead lists.
  const typed = useDeferredValue(text);
  const suggestions = useMemo<Sugg[]>(() => {
    const t = typed.trim();
    const cache = new Map<string, ReturnType<typeof parse>>();
    const parseC = (x: string) => { let r = cache.get(x); if (!r) { r = parse(x); cache.set(x, r); } return r; };
    const out: Sugg[] = [];
    if (!t) {
      for (const r of recent) out.push({ id: `r-${r.query}`, label: r.label, hint: "recent", filters: parseQs(r.query), icon: "clock" });
      for (const p of presets.filter((x) => x.id || x.section === "Quick").slice(0, 8)) out.push({ id: `p-${p.name}`, label: p.name, hint: p.section === "Quick" ? "view" : "saved view", filters: p.href ? undefined : parseQs(p.query), href: p.href, icon: "star" });
      return out;
    }
    const num = t.replace(/^#/, "");
    if (/^\d{1,7}$/.test(num) && !num.startsWith("0")) out.push({ id: "open", label: `Open lead #${num}`, hint: "Enter", icon: "search", href: `#lead-${num}` });
    const whole = parseC(t);
    if (whole.found >= 1 && (whole.found > 1 || whole.restText)) out.push({ id: "all", label: whole.labels.join(" · ") + (whole.restText ? ` · “${whole.restText}”` : ""), filters: { ...base, ...mergeAll(base, whole.f) }, rest: whole.restText, icon: "search" });
    // The last word(s) being typed: matching names of every kind.
    const tw = t.split(/\s+/);
    const seen = new Set<string>();
    for (const n of [2, 1]) {
      // A leading "-" on the words being typed means "not".
      const neg = !!tw[tw.length - n]?.startsWith("-");
      const g = norm(tw.slice(-n).join(" "));
      if (g.length < 2 || STOP.has(g)) continue;
      const before = t.split(" ").slice(0, -n).join(" ");
      for (const it of vocab) {
        if (out.length > 12) break;
        const l = it.n!;
        if (!(l.startsWith(g) || l.includes(` ${g}`))) continue;
        const id = `${neg ? "-" : ""}${it.kind}:${it.value}`;
        // "Not …" only for things that can be excluded; one line per value.
        if (seen.has(id) || out.length > 12 || (neg && !it.not)) continue;
        seen.add(id);
        const pre = parseC(before);
        let f = mergeAll(base, pre.f);
        if (neg && it.not) f = it.key === "broker" ? { ...f, broker: "hide" } : addTo(f, it.not, it.value);
        else if (!neg) f = addTo(f, it.key, it.value, it.single);
        out.push({ id, label: `${neg ? "Not " : ""}${it.kind}: ${it.label}`, filters: f, rest: pre.restText, hint: it.kind });
      }
    }
    const pat = parseC(t);
    if (pat.found && !out.some((s) => s.id === "all")) out.unshift({ id: "pat", label: pat.labels.join(" · "), filters: mergeAll(base, pat.f), rest: pat.restText, icon: "search" });
    out.push({ id: "text", label: `Search “${t}” in name, phone, notes, location`, filters: base, rest: t, icon: "search" });
    for (const p of presets.filter((x) => norm(x.name).includes(norm(t))).slice(0, 4)) out.push({ id: `p-${p.name}`, label: p.name, hint: "saved view", filters: p.href ? undefined : parseQs(p.query), href: p.href, icon: "star" });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, vocab, presets, recent, base]);

  // How many leads each suggestion would show (a short pause after typing).
  useEffect(() => {
    if (!open) return;
    const want = suggestions.filter((s) => s.filters && s.id !== "text").slice(0, 8);
    const keyOf = (s: Sugg) => new URLSearchParams({ ...s.filters, ...(s.rest ? { q: s.rest } : {}) } as Record<string, string>).toString();
    const missing = want.filter((s) => !(keyOf(s) in counts));
    if (!missing.length) return;
    const t = setTimeout(async () => {
      const res = await fetch("/api/leads/smart", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ counts: missing.map(keyOf) }) }).then((r) => r.json()).catch(() => null);
      if (!res?.counts) return;
      setCounts((c) => ({ ...c, ...Object.fromEntries(missing.map((s, i) => [keyOf(s), res.counts[i]])) }));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions, open]);
  const countOf = (s: Sugg) => (s.filters ? counts[new URLSearchParams({ ...s.filters, ...(s.rest ? { q: s.rest } : {}) } as Record<string, string>).toString()] : undefined);

  async function pick(s: Sugg | undefined) {
    if (!s) return;
    if (s.href?.startsWith("#lead-")) {
      const n = Number(s.href.slice(6));
      const r = await fetch("/api/leads/smart", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ number: n }) }).then((x) => x.json()).catch(() => null);
      if (r?.lead) { router.push(`/crm/leads/${r.lead.id}`); return; }
      apply(base, String(n)); return;
    }
    if (s.href) { router.push(s.href); return; }
    setText(s.rest ?? "");
    apply(s.filters ?? base, s.rest || undefined);
  }

  // Close on outside click.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      // The "All leads" list and other drop-downs in the bar: close when clicking anywhere outside them.
      document.querySelectorAll<HTMLDetailsElement>("details[open][data-autoclose]").forEach((d) => { if (!d.contains(t)) d.open = false; });
      if (!box.current?.contains(t)) { setOpen(false); setEditChip(null); setSaving(null); }
      else if ((t as Element).closest?.("details")) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // Tags for every active filter.
  const chips = useMemo(() => chipsOf(filters, nameOf, options.customFields), [filters, vocab, options.customFields]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeCount = chips.length;
  const editing = chips.find((c) => c.id === editChip);
  const editOpts = editing ? vocab.filter((i) => i.key === (editing.key.startsWith("x") ? editing.key.slice(1) : editing.key) && i.kind !== "Created" || (editing.key === "created" && i.key === "created")) : [];

  async function doSave() {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([k, v]) => v && k !== "sort" && k !== "all")) as Record<string, string>).toString();
    if (!saveName.trim() || !qs) return;
    await saveLeadFilter(saveName, qs, "", saveShare);
    if (savePin && isSuperAdmin) await pinLeadView(saveName, qs);
    setSaving(null); setSaveName(""); setSaveShare(false); setSavePin(false);
    router.refresh();
  }

  // With the view picker and counters inside the bar there is no room for tags: they go on their own line below.
  const slots = !!(rightSlot || leftSlot);
  const chipTags = <>
        {chips.map((c) => (
          <span key={c.id} className={cn("inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-xs font-medium", c.neg ? "bg-red-50 text-red-800 ring-1 ring-red-200" : "bg-navy-900 text-white")}>
            <button type="button" onClick={(e) => { e.stopPropagation(); setEditChip(editChip === c.id ? null : c.id); setOpen(false); }} className="truncate" title="Change">
              <span className="opacity-70">{c.kind}</span> {c.label}
            </button>
            <button type="button" aria-label={`Remove ${c.kind} ${c.label}`} onClick={(e) => { e.stopPropagation(); apply(c.remove(filters), text.trim() || undefined); }} className="rounded-full p-0.5 hover:bg-white/20"><X className="size-3" /></button>
          </span>
        ))}
  </>;
  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <div className={cn("flex min-h-10 items-center gap-1.5 rounded-xl border bg-surface py-1 pl-1.5 pr-1.5 shadow-xs transition-colors", rightSlot || leftSlot ? "flex-nowrap" : "flex-wrap pl-2.5", open ? "border-navy-700 ring-2 ring-navy-700/10" : "border-line")}
        onClick={() => input.current?.focus()}>
        {leftSlot}
        <Search className="size-4 shrink-0 text-muted" />
        {!slots && <span className="flex min-w-0 flex-wrap items-center gap-1.5">{chipTags}</span>}
        <input
          ref={input}
          value={text}
          onChange={(e) => { setText(e.target.value); setOpen(true); setHi(0); setEditChip(null); }}
          onFocus={() => { setOpen(true); box.current?.querySelectorAll("details[open]").forEach((d) => d.removeAttribute("open")); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, suggestions.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); if (open && suggestions[hi]) pick(suggestions[hi]); else apply(base, text.trim() || undefined); }
            else if (e.key === "Escape") { if (text) { setText(""); apply(base); } setOpen(false); input.current?.blur(); }
            else if (e.key === "Backspace" && !text && chips.length) { const last = chips[chips.length - 1]!; apply(last.remove(filters)); }
          }}
          placeholder={chips.length ? "Add more…" : rightSlot ? "Search leads…" : "Search or type: haya new request, budget 2-3 cr, -junk"}
          aria-label="Search leads"
          className="palette-input h-8 min-w-[6rem] flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
        />
        {busy && <Loader2 className="size-4 shrink-0 animate-spin text-muted" />}
        {rightSlot && <span onClick={(e) => e.stopPropagation()} className="contents">{rightSlot}</span>}
        {(text || activeCount > 0) && <button type="button" onClick={(e) => { e.stopPropagation(); setText(""); apply({}); }} className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink" aria-label="Clear all" title="Clear all"><X className="size-4" /></button>}
        <button type="button" onClick={(e) => { e.stopPropagation(); setPanel(true); setOpen(false); }} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink" aria-label="All filters" title="All filters"><SlidersHorizontal className="size-4" /></button>
      </div>

      {/* Result line: count, save, select all. */}
      {slots && chips.length > 0 && <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5">{chipTags}</div>}
      {(activeCount > 0 || !!filters.q) && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted">
        <span className="tabular-nums"><b className="font-semibold text-ink">{total.toLocaleString("en-PK")}</b> lead{total === 1 ? "" : "s"}{pinnedView && !filters.all && filterQuery(base) === filterQuery(parseQs(pinnedView.query)) && <> · standard view <b className="font-medium text-ink/80">{pinnedView.name}</b></>}</span>
        {activeCount > 0 && <button type="button" onClick={() => { setSaving(saving ? null : "form"); setOpen(false); }} className="inline-flex items-center gap-1 hover:text-ink"><Star className="size-3" /> Save as view</button>}
        {onSelectAll && total > 0 && <button type="button" onClick={onSelectAll} className="hover:text-ink">Select all {total.toLocaleString("en-PK")}</button>}
        {activeCount > 0 && <button type="button" onClick={() => { setText(""); apply({}); }} className="hover:text-ink">Clear all</button>}
      </div>}

      {open && !panel && suggestions.length > 0 && (
        <div className="anim-fade absolute left-0 top-12 z-40 max-h-[70vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-[0_24px_60px_-20px_rgba(15,26,42,0.35)] sm:min-w-[26rem]">
          {!text.trim() && <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Recent & saved · try “haya new request”, “not contacted 7 days”, “budget 2-3 cr”, “-junk”</p>}
          {suggestions.map((s, i) => {
            const n = countOf(s);
            return (
              <button key={s.id} type="button" onMouseEnter={() => setHi(i)} onClick={() => pick(s)}
                className={cn("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm", i === hi ? "bg-canvas" : "hover:bg-canvas/60", s.id === "all" && "font-medium")}>
                {s.icon === "clock" ? <Clock className="size-3.5 shrink-0 text-muted" /> : s.icon === "star" ? <Star className="size-3.5 shrink-0 text-muted" /> : s.icon === "search" ? <Search className="size-3.5 shrink-0 text-muted" /> : <span className="size-3.5 shrink-0" />}
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                {n != null ? <span className="shrink-0 text-xs tabular-nums text-muted">{n.toLocaleString("en-PK")} leads</span> : s.hint && <span className="shrink-0 text-xs text-muted">{i === hi ? "Enter" : s.hint}</span>}
              </button>
            );
          })}
          <button type="button" onClick={() => { setPanel(true); setOpen(false); }} className="mt-1 flex w-full items-center gap-2 border-t border-line px-3 pb-1 pt-2 text-left text-xs text-muted hover:text-ink"><SlidersHorizontal className="size-3.5" /> All filters (branch, email, campaign, your own fields…)</button>
        </div>
      )}

      {editing && (
        <div className="anim-fade absolute left-0 top-12 z-40 max-h-72 w-72 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Change {editing.kind.toLowerCase()}</p>
          {editOpts.length ? editOpts.filter((o, i, a) => a.findIndex((x) => x.value === o.value) === i).map((o) => (
            <button key={o.value} type="button" onClick={() => { const f = editing.remove(filters); apply(editing.neg && o.not ? addTo(f, o.not, o.value) : addTo(f, o.key, o.value, o.single), text.trim() || undefined); setEditChip(null); }}
              className={cn("block w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-canvas", o.label === editing.label && "font-semibold")}>{o.label}</button>
          )) : <p className="px-2 py-1.5 text-sm text-muted">Type a new value in the bar, or remove this tag.</p>}
          <button type="button" onClick={() => { apply(editing.remove(filters), text.trim() || undefined); setEditChip(null); }} className="mt-1 block w-full rounded-md px-2 py-1.5 text-left text-sm text-red-600 hover:bg-red-50">Remove</button>
        </div>
      )}

      {saving && (
        <div className="anim-fade absolute left-0 top-16 z-40 w-80 space-y-2 rounded-xl border border-line bg-surface p-3 shadow-xl">
          <p className="text-sm font-semibold">Save this search as a view</p>
          <input autoFocus value={saveName} onChange={(e) => setSaveName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doSave()} placeholder="e.g. My hot DHA leads" className="input h-9" />
          {options.canShare && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveShare} onChange={(e) => setSaveShare(e.target.checked)} className="accent-navy-900" /> Share with the team</label>}
          {isSuperAdmin && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={savePin} onChange={(e) => setSavePin(e.target.checked)} className="accent-navy-900" /> <Pin className="size-3.5" /> Set as standard view for everyone</label>}
          <div className="flex gap-2"><button type="button" onClick={doSave} disabled={!saveName.trim()} className="h-9 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white disabled:opacity-40">Save view</button><button type="button" onClick={() => setSaving(null)} className="h-9 rounded-lg px-3 text-sm text-muted hover:bg-canvas">Cancel</button></div>
          {isSuperAdmin && pinnedView && <button type="button" onClick={async () => { await pinLeadView("", ""); setSaving(null); router.refresh(); }} className="text-xs text-red-600 hover:underline">Remove the standard view “{pinnedView.name}”</button>}
        </div>
      )}

      {panel && (
        <div className="absolute inset-x-0 top-0 z-50">
          <LeadFilterBar filters={filters} presets={presets} options={options} onApply={(f) => onApply(f)} panelOnly onClose={() => setPanel(false)} />
        </div>
      )}
    </div>
  );
}

/** Keeps what's already set and adds what was typed (list filters collect values). */
function mergeAll(base: LeadFilters, add: LeadFilters): LeadFilters {
  let f = { ...base };
  for (const [k, v] of Object.entries(add) as [K, string][]) {
    if (!v) continue;
    if (LIST_KEYS.includes(k)) for (const x of v.split(",")) f = addTo(f, k, x); else f = { ...f, [k]: v };
  }
  return f;
}

type Chip = { id: string; key: K; kind: string; label: string; neg?: boolean; remove: (f: LeadFilters) => LeadFilters };
const LABELS: Partial<Record<K, string>> = { stage: "Stage", source: "Source", owner: "Agent", branch: "Branch", project: "Project", csr: "CSR agent", pname: "Project", name: "Name", phone: "Phone", sinfo: "Source info", campaign: "Campaign", email: "Email", location: "Location", interest: "Interest", ptype: "Property type", cby: "Created by" };
function chipsOf(f: LeadFilters, nameOf: (k: K, v: string) => string, fields: { id: string; label: string }[] = []): Chip[] {
  const out: Chip[] = [];
  const done = new Set<K>();
  for (const k of LEAD_FILTER_KEYS as readonly K[]) {
    const v = f[k];
    if (!v || ["sort", "all", "q", "cfrom", "cto", "mfrom", "mto", "bmax", "cf"].includes(k) || done.has(k)) continue;
    const neg = k.startsWith("x");
    const baseKey = (neg ? k.slice(1) : k) as K;
    if (LIST_KEYS.includes(k)) {
      for (const x of v.split(",").filter(Boolean)) out.push({ id: `${k}:${x}`, key: k, kind: k === "xq" ? "Not" : (neg ? "Not " : "") + (LABELS[baseKey] ?? baseKey), label: k === "xq" ? `“${x}”` : nameOf(k, x), neg, remove: (g) => removeFrom(g, k, x) });
      continue;
    }
    let kind = LABELS[k] ?? k, label = v;
    if (k === "group") { kind = "Status"; label = STATUS_GROUPS.find((g) => g.value === v)?.label ?? v; }
    else if (k === "activity") { kind = "Activity"; label = ({ overdue: "Overdue", today: "Due today", none: "Nothing planned", planned: "Planned" } as Record<string, string>)[v] ?? v; }
    else if (k === "created" || k === "modified") { kind = k === "created" ? "Created" : "Modified"; label = v === "custom" ? `${f[k === "created" ? "cfrom" : "mfrom"] ?? "…"} → ${f[k === "created" ? "cto" : "mto"] ?? "…"}` : DATE_FILTERS.find((d) => d.value === v)?.label ?? v; }
    else if (k === "stale") { kind = "Not contacted"; label = `${v}+ days`; }
    else if (k === "bmin") { kind = "Budget"; label = `${money(+v)}–${f.bmax ? money(+f.bmax) : "…"}`; done.add("bmax"); }
    else if (k === "broker") { kind = "Brokers"; label = v === "only" ? "only" : "hidden"; }
    else if (k === "reshuffled") { kind = "Reshuffled"; label = v === "0" ? "no" : "yes"; }
    else if (k === "pfx") { kind = "Number starts"; label = v; }
    out.push({ id: k, key: k, kind, label, neg: k === "broker" && v === "hide", remove: (g) => removeFrom(g, k) });
  }
  if (f.bmax && !f.bmin) out.push({ id: "bmax", key: "bmax", kind: "Budget", label: `up to ${money(+f.bmax)}`, remove: (g) => removeFrom(g, "bmax") });
  if (f.cf) {
    for (const part of f.cf.split(";").filter((x) => x.includes("~"))) {
      const [id, ...rest] = part.split("~");
      const v = rest.join("~");
      const name = fields.find((x) => x.id === id)?.label ?? "Your field";
      out.push({ id: `cf:${id}`, key: "cf", kind: name, label: v === "yes" ? "Yes" : v === "no" ? "No" : v, remove: (g) => {
        const left = (g.cf ?? "").split(";").filter((x) => x && x !== part).join(";");
        const next = { ...g }; if (left) next.cf = left; else delete next.cf; return next;
      } });
    }
  }
  return out;
}

/** Plain-words summary of filters (for recent searches). */
function describe(f: LeadFilters): string[] {
  return chipsOf(f, (_k, v) => v).map((c) => `${c.kind} ${c.label}`).concat(f.q ? [`“${f.q}”`] : []);
}
