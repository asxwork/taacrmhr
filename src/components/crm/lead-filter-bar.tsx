"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronDown, Loader2, Pin, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { ACTIVITY_FILTERS, DATE_FILTERS, EXTRA_FILTER_FIELDS, LEAD_FILTER_KEYS, STATUS_GROUPS, filterQuery, type LeadFilters } from "@/lib/lead-filters-shared";
import { INTERESTS, PROPERTY_TYPES } from "@/lib/crm-shared";
import { deleteLeadFilter, saveLeadFilter } from "@/app/(app)/crm/leads/filter-actions";
import { cn } from "@/lib/utils";

export type Opt = { id: string; name: string };
export type FilterPreset = { id?: string; name: string; query: string; section?: string; href?: string; shared?: boolean; canDelete?: boolean };

const parse = (q: string): LeadFilters => Object.fromEntries(new URLSearchParams(q)) as LeadFilters;

/** Bitrix-style filter: search box with the active preset as a chip; the panel holds presets (left) and fields (right). Everything applies as you change it. */
export function LeadFilterBar({ filters, view, presets, options, onApply, busy, panelOnly, onClose }: {
  filters: LeadFilters;
  view?: string;
  presets: FilterPreset[];
  options: { stages: Opt[]; sources: Opt[]; projects: Opt[]; owners: Opt[]; branches?: Opt[]; canShare?: boolean; csrAgents?: string[]; customFields?: { id: string; label: string; kind: string; opts: string[] }[] };
  /** Given: filters are handed to the caller (the in-place list) instead of navigating. */
  onApply?: (filters: LeadFilters) => void;
  busy?: boolean;
  /** Only the panel (opened from the smart search's "All filters"); closing it calls onClose. */
  panelOnly?: boolean;
  onClose?: () => void;
}) {
  const router = useRouter();
  const [navigating, startTransition] = useTransition();
  const pending = navigating || !!busy;
  const [open, setOpen] = useState(!!panelOnly);
  useEffect(() => { if (panelOnly && !open) onClose?.(); }, [open, panelOnly, onClose]);
  const [draft, setDraft] = useState<LeadFilters>(filters);
  const [saveName, setSaveName] = useState("");
  const [saveFolder, setSaveFolder] = useState("");
  const [saveShare, setSaveShare] = useState(false);
  const [pq, setPq] = useState("");
  const [folded, setFolded] = useState<Record<string, boolean>>({ More: true });
  const [saving, setSaving] = useState(false);
  const [shift, setShift] = useState(0);
  // Extra fields this person added to the panel ("+ Add field"), remembered on this device.
  const [extra, setExtra] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  useEffect(() => { try { setExtra(JSON.parse(localStorage.getItem("leadFilter:extra") ?? "[]")); } catch { /* private mode */ } }, []);
  const saveExtra = (next: string[]) => { setExtra(next); try { localStorage.setItem("leadFilter:extra", JSON.stringify(next)); } catch { /* private mode */ } };
  const cf = useMemo(() => Object.fromEntries((draft.cf ?? "").split(";").filter(Boolean).map((p) => { const [k, ...r] = p.split("~"); return [k!, r.join("~")]; })), [draft.cf]);
  const setCf = (id: string, v: string) => { const next = { ...cf, [id]: v }; set({ cf: Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}~${x}`).join(";") }, 400); };
  const allExtra: [string, string][] = [...EXTRA_FILTER_FIELDS.map(([k, l]) => [k, l] as [string, string]), ...(options.customFields ?? []).map((f) => [`cf:${f.id}`, f.label] as [string, string])];
  // A field shows when added, or when it already has a value (e.g. from a saved filter).
  const hasValue = (k: string) => (k === "budget" ? !!(draft.bmin || draft.bmax) : k.startsWith("cf:") ? !!cf[k.slice(3)] : !!draft[k as keyof LeadFilters]);
  const shownExtra = allExtra.filter(([k]) => extra.includes(k) || hasValue(k));
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Follow the URL when it changes from outside (back button, preset links).
  const urlKey = JSON.stringify(filters);
  useEffect(() => setDraft(JSON.parse(urlKey) as LeadFilters), [urlKey]);

  // Keep the panel on screen: slide it left when the search box sits near the right edge.
  useEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const width = Math.min(832, window.innerWidth - 32);
    setShift(Math.max(16 - r.left, Math.min(0, window.innerWidth - 16 - r.left - width)));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  function go(next: LeadFilters) {
    if (onApply) return onApply(next);
    const p = new URLSearchParams();
    for (const k of LEAD_FILTER_KEYS) if (next[k]) p.set(k, next[k]!);
    if (view) p.set("view", view);
    startTransition(() => router.replace(`/crm/leads${p.size ? `?${p}` : ""}`, { scroll: false }));
  }

  /** Update one or more fields; text fields wait for a pause in typing. */
  function set(patch: LeadFilters, delay = 0) {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => go(next), delay);
  }

  const current = filterQuery(draft);
  const active = presets.find((p) => filterQuery(parse(p.query)) === current);
  const chip = active?.name ?? (current ? "Custom filter" : "All leads");

  async function save() {
    if (!saveName.trim()) return;
    setSaving(true);
    await saveLeadFilter(saveName, current, saveFolder, saveShare);
    setSaving(false);
    setSaveName(""); setSaveFolder(""); setSaveShare(false);
    router.refresh();
  }

  return (
    <div ref={box} className="relative min-w-0 flex-1">
      {!panelOnly && <div className={cn("flex h-10 items-center gap-2 rounded-lg border bg-surface pl-2 pr-1.5 shadow-xs transition-colors", open ? "border-navy-700 ring-2 ring-navy-700/10" : "border-line")}>
        <button type="button" onClick={() => setOpen((o) => !o)} className={cn("flex min-w-0 items-center gap-1.5 rounded-md py-1 pl-2.5 pr-1.5 text-sm font-medium", current ? "bg-navy-900 text-white hover:bg-navy-800" : "bg-navy-900/[0.07] text-navy-900 hover:bg-navy-900/10")} aria-expanded={open} aria-label="Filters">
          <span className="max-w-24 truncate sm:max-w-40">{chip}</span>
          {current ? (
            <span role="button" tabIndex={0} aria-label="Clear filter" onClick={(e) => { e.stopPropagation(); setDraft({ q: draft.q }); go({ q: draft.q }); }} onKeyDown={(e) => e.key === "Enter" && go({ q: draft.q })} className="rounded p-0.5 hover:bg-white/20">
              <X className="size-3.5" />
            </span>
          ) : <ChevronDown className="size-3.5" />}
        </button>
        <input
          value={draft.q ?? ""}
          onChange={(e) => set({ q: e.target.value }, 400)}
          onFocus={() => setOpen(false)}
          placeholder="Search name, phone, ID, location…"
          aria-label="Search leads"
          className="palette-input h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/80"
        />
        {pending ? <Loader2 className="size-4 shrink-0 animate-spin text-muted" /> : <Search className="size-4 shrink-0 text-muted" />}
        {(draft.q || current) && (
          <button type="button" onClick={() => { setDraft({}); go({}); }} className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink" aria-label="Reset search and filters"><X className="size-4" /></button>
        )}
        <button type="button" onClick={() => setOpen((o) => !o)} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink sm:hidden" aria-label="Open filters"><SlidersHorizontal className="size-4" /></button>
      </div>}

      {open && (
        <div style={{ left: shift }} className="palette-in absolute top-12 z-40 flex max-h-[78vh] w-[min(54rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_60px_-20px_rgba(15,26,42,0.35)] sm:flex-row">
          {/* Presets, grouped by section (Quick, Reports, folders of saved filters, Sources, Projects…). */}
          <nav className="flex max-h-56 shrink-0 flex-col overflow-y-auto border-b border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,transparent)] p-2 sm:max-h-none sm:w-64 sm:border-b-0 sm:border-r">
            <div className="relative mb-1.5"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" /><input value={pq} onChange={(e) => setPq(e.target.value)} placeholder="Find a filter" className="input h-8 pl-8 text-sm" aria-label="Find a filter" /></div>
            {[...new Set(presets.map((p) => p.section ?? "Filters"))].map((sec) => {
              const items = presets.filter((p) => (p.section ?? "Filters") === sec && (!pq || p.name.toLowerCase().includes(pq.toLowerCase())));
              if (!items.length) return null;
              const shut = folded[sec] && !pq;
              return (
                <div key={sec} className="mb-1">
                  <button type="button" onClick={() => setFolded((f) => ({ ...f, [sec]: !shut }))} className="flex w-full items-center gap-1 px-2 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted hover:text-ink">
                    <ChevronDown className={cn("size-3 transition", shut && "-rotate-90")} />{sec}<span className="ml-auto font-normal normal-case">{items.length}</span>
                  </button>
                  {!shut && items.map((p) => {
                    const on = !p.href && (p === active || (!active && !current && !p.query && p.section === "Quick"));
                    return (
                      <div key={p.id ?? `${sec}-${p.name}`} className="group flex items-center">
                        <button type="button"
                          onClick={() => { if (p.href) { router.push(p.href); return; } const f = { ...parse(p.query), q: draft.q }; setDraft(f); go(f); setOpen(false); }}
                          className={cn("flex-1 truncate rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors", on ? "bg-navy-900 font-medium text-white shadow-sm" : "text-ink/85 hover:bg-surface hover:shadow-xs")}>
                          {p.name}{p.shared && <span className="ml-1 text-[10px] text-muted">· team</span>}{p.href && <span className="ml-1 text-muted">↗</span>}
                        </button>
                        {p.id && p.canDelete && (
                          <button type="button" onClick={async () => { if (confirm(`Delete the filter “${p.name}”${p.shared ? " for everyone" : ""}?`)) { await deleteLeadFilter(p.id!); router.refresh(); } }} className="rounded p-1 text-muted opacity-0 transition hover:text-red-600 group-hover:opacity-100" aria-label={`Delete filter ${p.name}`}>
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Fields */}
          <div className="flex-1 overflow-y-auto p-5">
            <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted"><SlidersHorizontal className="size-3.5" /> Filter by</p>
            <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
              <F label="Lead name"><input value={draft.name ?? ""} onChange={(e) => set({ name: e.target.value }, 400)} className="input" /></F>
              <F label="Phone"><input value={draft.phone ?? ""} onChange={(e) => set({ phone: e.target.value }, 400)} className="input" inputMode="tel" /></F>
              <F label="Status" wide>
                <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
                  {STATUS_GROUPS.map((g) => (
                    <button key={g.value} type="button" onClick={() => set({ group: g.value, stage: "" })} className={cn("flex-1 rounded-md px-2 py-1.5 text-sm", (draft.group ?? "") === g.value && !draft.stage ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{g.label}</button>
                  ))}
                </div>
              </F>
              <F label="Stage"><Multi options={options.stages} value={draft.stage} onChange={(v) => set({ stage: v })} /></F>
              <F label="Source"><Multi options={options.sources} value={draft.source} onChange={(v) => set({ source: v })} /></F>
              {(options.csrAgents?.length ?? 0) > 0 && <F label="CSR agent"><Multi options={options.csrAgents!.map((n) => ({ id: n, name: n }))} value={draft.csr} onChange={(v) => set({ csr: v })} /></F>}
              <F label="Project"><Multi options={options.projects} value={draft.project} onChange={(v) => set({ project: v })} /></F>
              {(options.branches?.length ?? 0) > 1 && <F label="Branch"><Multi options={options.branches!} value={draft.branch} onChange={(v) => set({ branch: v })} /></F>}
              {options.owners.length > 1 && <F label="Responsible person"><Multi options={[{ id: "me", name: "Me" }, ...options.owners]} value={draft.owner} onChange={(v) => set({ owner: v })} /></F>}
              <F label="Activities">
                <select value={draft.activity ?? ""} onChange={(e) => set({ activity: e.target.value })} className="input">{ACTIVITY_FILTERS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select>
              </F>
              <F label="Brokers">
                <select value={draft.broker ?? ""} onChange={(e) => set({ broker: e.target.value })} className="input">
                  <option value="">Everyone</option><option value="only">Brokers only</option><option value="hide">Hide brokers</option>
                </select>
              </F>
              <F label="Not contacted for">
                <select value={draft.stale ?? ""} onChange={(e) => set({ stale: e.target.value })} className="input">
                  <option value="">Any</option>
                  {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d}+ days</option>)}
                </select>
              </F>
              <DateField label="Created on" preset={draft.created} from={draft.cfrom} to={draft.cto} onChange={(created, cfrom, cto) => set({ created, cfrom, cto })} />
              <DateField label="Modified on" preset={draft.modified} from={draft.mfrom} to={draft.mto} onChange={(modified, mfrom, mto) => set({ modified, mfrom, mto })} />
              {shownExtra.map(([k, label]) => {
                const remove = () => { saveExtra(extra.filter((x) => x !== k)); if (k === "budget") set({ bmin: "", bmax: "" }); else if (k.startsWith("cf:")) setCf(k.slice(3), ""); else set({ [k]: "" } as LeadFilters); };
                const cfd = k.startsWith("cf:") ? options.customFields?.find((f) => f.id === k.slice(3)) : undefined;
                let input: React.ReactNode;
                if (k === "interest") input = <Multi options={INTERESTS.map((i) => ({ id: i.value, name: i.label }))} value={draft.interest} onChange={(v) => set({ interest: v })} />;
                else if (k === "ptype") input = <Multi options={PROPERTY_TYPES.map((t) => ({ id: t, name: t }))} value={draft.ptype} onChange={(v) => set({ ptype: v })} />;
                else if (k === "cby") input = <Multi options={[{ id: "me", name: "Me" }, ...options.owners]} value={draft.cby} onChange={(v) => set({ cby: v })} />;
                else if (k === "budget") input = <span className="grid grid-cols-2 gap-1.5"><input value={draft.bmin ?? ""} onChange={(e) => set({ bmin: e.target.value }, 500)} placeholder="From, e.g. 50 lac" className="input" /><input value={draft.bmax ?? ""} onChange={(e) => set({ bmax: e.target.value }, 500)} placeholder="To, e.g. 2 cr" className="input" /></span>;
                else if (cfd && (cfd.kind === "select" || cfd.kind === "multiselect")) input = <select value={cf[cfd.id] ?? ""} onChange={(e) => setCf(cfd.id, e.target.value)} className="input"><option value="">Any</option>{cfd.opts.map((o) => <option key={o}>{o}</option>)}</select>;
                else if (cfd && cfd.kind === "checkbox") input = <select value={cf[cfd.id] ?? ""} onChange={(e) => setCf(cfd.id, e.target.value)} className="input"><option value="">Any</option><option value="yes">Yes</option><option value="no">No</option></select>;
                else if (cfd) input = <input value={cf[cfd.id] ?? ""} onChange={(e) => setCf(cfd.id, e.target.value)} placeholder="Contains…" className="input" />;
                else input = <input value={(draft[k as keyof LeadFilters] as string) ?? ""} onChange={(e) => set({ [k]: e.target.value } as LeadFilters, 400)} placeholder="Contains…" className="input" />;
                return <F key={k} label={label} onRemove={remove}>{input}</F>;
              })}
            </div>
            <div className="relative mt-3">
              <button type="button" onClick={() => setAdding((a) => !a)} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-navy-900/30 px-3 py-1.5 text-sm font-medium text-navy-900 hover:border-navy-900/60 hover:bg-navy-900/[0.04]"><Plus className="size-4" /> Add field</button>
              {adding && (
                <div className="anim-fade absolute left-0 top-full z-20 mt-1 max-h-72 w-64 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl">
                  <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Show in the filter</p>
                  {allExtra.map(([k, label]) => {
                    const on = extra.includes(k) || hasValue(k);
                    return (
                      <button key={k} type="button" onClick={() => saveExtra(on ? extra.filter((x) => x !== k) : [...extra, k])} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-canvas">
                        <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-navy-900 bg-navy-900 text-white" : "border-line")}>{on && <Check className="size-3" />}</span>{label}{k.startsWith("cf:") && <span className="ml-auto text-[10px] text-muted">your field</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="-mx-5 -mb-5 mt-5 flex flex-wrap items-center gap-2 border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_60%,transparent)] px-5 py-4">
              <input value={saveName} onChange={(e) => setSaveName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="Name this filter to save it" className="input h-9 w-full" aria-label="Filter name" />
              <input value={saveFolder} onChange={(e) => setSaveFolder(e.target.value)} list="lead-filter-folders" placeholder="Folder, e.g. Projects (optional)" className="input h-9 min-w-0 flex-1" aria-label="Folder" />
              <datalist id="lead-filter-folders">{[...new Set(presets.filter((p) => p.id && p.section && !["My filters", "Team filters"].includes(p.section)).map((p) => p.section!))].map((f) => <option key={f} value={f} />)}</datalist>
              {options.canShare && <label className="flex items-center gap-1.5 text-sm text-muted"><input type="checkbox" checked={saveShare} onChange={(e) => setSaveShare(e.target.checked)} className="accent-navy-900" /> Share with everyone</label>}
              <button type="button" onClick={save} disabled={!saveName.trim() || saving || !current} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white disabled:opacity-40">
                <Pin className="size-3.5" /> {saving ? "Saving…" : "Save filter"}
              </button>
              <button type="button" onClick={() => { setDraft({ q: draft.q }); go({ q: draft.q }); }} className="h-9 rounded-lg px-3 text-sm text-muted hover:bg-canvas hover:text-ink">Reset</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function F({ label, children, wide, onRemove }: { label: string; children: React.ReactNode; wide?: boolean; onRemove?: () => void }) {
  return (
    // A div, not a label: a label would "click" the first button inside (e.g. the status switch).
    <div className={cn("group/f block", wide && "sm:col-span-2")} role="group" aria-label={label}>
      <span className="mb-1 flex items-center justify-between text-xs font-semibold text-ink/70">{label}{onRemove && <button type="button" onClick={onRemove} className="rounded p-0.5 text-muted opacity-0 transition hover:text-red-600 group-hover/f:opacity-100" aria-label={`Remove ${label}`} title="Remove from the filter"><X className="size-3.5" /></button>}</span>
      {children}
    </div>
  );
}

function DateField({ label, preset, from, to, onChange }: { label: string; preset?: string; from?: string; to?: string; onChange: (preset: string, from: string, to: string) => void }) {
  return (
    <F label={label}>
      <select value={preset ?? ""} onChange={(e) => onChange(e.target.value, "", "")} className="input">{DATE_FILTERS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select>
      {preset === "custom" && (
        <span className="mt-1.5 grid grid-cols-2 gap-1.5">
          <input type="date" value={from ?? ""} onChange={(e) => onChange("custom", e.target.value, to ?? "")} className="input" aria-label={`${label} from`} />
          <input type="date" value={to ?? ""} onChange={(e) => onChange("custom", from ?? "", e.target.value)} className="input" aria-label={`${label} to`} />
        </span>
      )}
    </F>
  );
}

/** Multi-select shown as chips, with a checklist dropdown. Value is comma-separated ids. */
export function Multi({ options, value, onChange }: { options: Opt[]; value?: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const selected = useMemo(() => (value ? value.split(",") : []), [value]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const toggle = (id: string) => onChange((selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]).join(","));
  const shown = options.filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div ref={ref} className="relative">
      <div role="button" tabIndex={0} onClick={() => setOpen((o) => !o)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen((o) => !o)}
        className="flex min-h-10 w-full flex-wrap items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-left text-sm shadow-xs">
        {selected.length === 0 && <span className="px-1 text-muted/70">Any</span>}
        {selected.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-md bg-navy-900/[0.07] py-0.5 pl-2 pr-1 text-xs font-medium text-navy-900">
            {options.find((o) => o.id === id)?.name ?? "—"}
            <span role="button" tabIndex={0} aria-label="Remove" onClick={(e) => { e.stopPropagation(); toggle(id); }} onKeyDown={(e) => e.key === "Enter" && toggle(id)} className="rounded p-0.5 hover:bg-navy-900/10"><X className="size-3" /></span>
          </span>
        ))}
        <ChevronDown className="ml-auto size-4 shrink-0 text-muted" />
      </div>
      {open && (
        <div className="anim-fade absolute left-0 right-0 top-full z-10 mt-1 max-h-60 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-xl">
          {options.length > 8 && <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find…" className="input mb-1 h-8" />}
          {shown.map((o) => (
            <button key={o.id} type="button" onClick={() => toggle(o.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-canvas">
              <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", selected.includes(o.id) ? "border-navy-900 bg-navy-900 text-white" : "border-line")}>{selected.includes(o.id) && <Check className="size-3" />}</span>
              <span className="truncate">{o.name}</span>
            </button>
          ))}
          {shown.length === 0 && <p className="px-2 py-2 text-sm text-muted">No options</p>}
        </div>
      )}
    </div>
  );
}
