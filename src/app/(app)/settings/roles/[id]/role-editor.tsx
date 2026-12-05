"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Mod = { key: string; label: string; group: string; scoped: boolean; actions: { key: string; label: string }[] };
type Preset = { key: string; name: string; map: Record<string, string> };

const SCOPE_WORDS: Record<string, string> = { none: "No access", own: "Only their own", team: "Their team", branch: "Their branch", all: "Everyone's" };
const RANK: Record<string, number> = { none: 0, own: 1, team: 2, branch: 3, all: 4 };
const TONE: Record<string, string> = {
  none: "bg-transparent text-muted", own: "bg-amber-50 text-amber-800 ring-amber-200", team: "bg-orange-50 text-orange-800 ring-orange-200",
  branch: "bg-sky-50 text-sky-800 ring-sky-200", all: "bg-emerald-50 text-emerald-800 ring-emerald-200",
};
// "What they can do" levels. Anything else shows as Custom (open Details to see it).
const LEVELS = [
  { key: "view", label: "View only", acts: ["view"] },
  { key: "work", label: "View, add & edit", acts: ["view", "create", "edit"] },
  { key: "full", label: "Everything", acts: null },
] as const;

/**
 * The role editor: one card per app, one line per section with two plain choices: whose records ("Only their own",
 * "Their team", "Everyone's") and what they can do ("View only", "View, add & edit", "Everything"). Details shows
 * every single action. Each app has quick buttons to set the whole app at once, and a ready-made role can fill it all.
 */
export function RoleEditor({ groups, initial, presets, disabled }: { groups: { key: string; modules: Mod[] }[]; initial: Record<string, string>; presets: Preset[]; disabled?: boolean }) {
  const [v, setV] = useState<Record<string, string>>(initial);
  const [filled, setFilled] = useState<string | null>(null);
  const all = useMemo(() => groups.flatMap((g) => g.modules), [groups]);
  const get = (m: string, a: string) => v[`${m}:${a}`] ?? "none";
  const patch = (rows: [string, string][]) => setV((s) => { const n = { ...s }; for (const [k, x] of rows) n[k] = x; return n; });

  const setGroup = (mods: Mod[], scope: string) => patch(mods.flatMap((m) => {
    const s = scope === "none" ? "none" : m.scoped ? scope : "all";
    // Off = everything off. On: sections already on keep their actions at the new reach; others get view, add & edit.
    const anyOn = m.actions.some((a) => get(m.key, a.key) !== "none");
    const base = m.actions.some((a) => a.key === "view") ? ["view", "create", "edit"] : m.actions.map((a) => a.key);
    return m.actions.map((a) => [`${m.key}:${a.key}`, s === "none" ? "none" : (anyOn ? get(m.key, a.key) !== "none" : base.includes(a.key)) ? s : "none"] as [string, string]);
  }));

  return (
    <div className="space-y-4">
      {/* Every value goes with the form as p:<module>:<action>. */}
      {all.flatMap((m) => m.actions.map((a) => <input key={`${m.key}:${a.key}`} type="hidden" name={`p:${m.key}:${a.key}`} value={get(m.key, a.key)} />))}

      {!disabled && presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3 text-sm">
          <Wand2 className="size-4 text-violet-700" />
          <span className="font-medium text-violet-950">Fill from a ready-made role:</span>
          <select aria-label="Ready-made role" value="" onChange={(e) => { const p = presets.find((x) => x.key === e.target.value); if (!p) return; setV(Object.fromEntries(all.flatMap((m) => m.actions.map((a) => [`${m.key}:${a.key}`, p.map[`${m.key}:${a.key}`] ?? "none"])))); setFilled(p.name); }}
            className="input h-9 w-auto min-w-48 bg-white text-sm">
            <option value="">Pick a job…</option>
            {presets.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select>
          {filled && <span className="text-xs text-violet-800">Filled from “{filled}”. Adjust anything below, then press Save.</span>}
        </div>
      )}

      {groups.map((g) => {
        const on = g.modules.filter((m) => m.actions.some((a) => get(m.key, a.key) !== "none")).length;
        return (
          <section key={g.key} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <header className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas/60 px-4 py-3">
              <p className="font-semibold">{g.key}</p>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", on ? "bg-emerald-100 text-emerald-800" : "bg-canvas text-muted ring-1 ring-line")}>{on ? `${on} of ${g.modules.length} sections on` : "Off"}</span>
              {!disabled && (
                <span className="ml-auto flex flex-wrap items-center gap-1 text-xs">
                  <span className="mr-1 text-muted">Whole app:</span>
                  {(g.modules.some((m) => m.scoped) ? ["none", "own", "team", "all"] : ["none", "all"]).map((s) => (
                    <button key={s} type="button" onClick={() => setGroup(g.modules, s)} className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium hover:border-navy-900/40 hover:bg-canvas">
                      {s === "none" ? "Off" : g.modules.some((m) => m.scoped) ? SCOPE_WORDS[s] : "On"}
                    </button>
                  ))}
                </span>
              )}
            </header>
            <ul className="divide-y divide-line">
              {g.modules.map((m) => <Row key={m.key} m={m} get={get} patch={patch} disabled={disabled} />)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Row({ m, get, patch, disabled }: { m: Mod; get: (m: string, a: string) => string; patch: (rows: [string, string][]) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const vals = m.actions.map((a) => get(m.key, a.key));
  const onActs = m.actions.filter((a) => get(m.key, a.key) !== "none").map((a) => a.key);
  const scope = onActs.length ? vals.reduce((best, x) => (RANK[x]! > RANK[best]! ? x : best), "none") : "none";
  const mixed = new Set(vals.filter((x) => x !== "none")).size > 1;
  const hasView = m.actions.some((a) => a.key === "view");
  const level = !onActs.length ? "none" : onActs.length === m.actions.length ? "full"
    : LEVELS.find((l) => l.acts && l.acts.length === onActs.length && l.acts.every((a) => onActs.includes(a)))?.key ?? "custom";

  const setScope = (s: string) => {
    if (s === "none") return patch(m.actions.map((a) => [`${m.key}:${a.key}`, "none"]));
    const keep = onActs.length ? onActs : hasView ? ["view"] : m.actions.map((a) => a.key);
    patch(m.actions.map((a) => [`${m.key}:${a.key}`, keep.includes(a.key) ? s : "none"]));
  };
  const setLevel = (l: string) => {
    const s = scope === "none" ? (m.scoped ? "own" : "all") : scope;
    const lv = LEVELS.find((x) => x.key === l);
    if (!lv) return;
    patch(m.actions.map((a) => [`${m.key}:${a.key}`, !lv.acts || (lv.acts as readonly string[]).includes(a.key) ? s : "none"]));
  };
  const scopes = m.scoped ? ["none", "own", "team", "branch", "all"] : ["none", "all"];

  return (
    <li className={cn("px-4 py-2.5", scope === "none" && "bg-canvas/30")}>
      <div className="flex flex-wrap items-center gap-2">
        <p className={cn("min-w-40 flex-1 text-sm font-medium", scope === "none" && "text-muted")}>{m.label}</p>
        <select aria-label={`${m.label}: whose records`} disabled={disabled} value={mixed ? "mixed" : scope} onChange={(e) => setScope(e.target.value)}
          className={cn("input h-9 w-auto min-w-36 rounded-full text-sm ring-1 ring-inset ring-transparent", TONE[scope])}>
          {mixed && <option value="mixed">Mixed</option>}
          {scopes.map((s) => <option key={s} value={s}>{m.scoped ? SCOPE_WORDS[s] : s === "all" ? "On" : "Off"}</option>)}
        </select>
        {hasView && m.actions.length > 1 && (
          <select aria-label={`${m.label}: what they can do`} disabled={disabled || scope === "none"} value={level} onChange={(e) => setLevel(e.target.value)} className="input h-9 w-auto min-w-40 rounded-full text-sm disabled:opacity-40">
            {level === "none" && <option value="none">—</option>}
            {level === "custom" && <option value="custom">Custom</option>}
            {LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
        )}
        {m.actions.length > 1 && (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted hover:bg-canvas hover:text-ink">
            Details <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-1.5 rounded-xl bg-canvas/60 p-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {m.actions.map((a) => (
            <label key={a.key} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs">
              <span className="font-medium">{a.label}</span>
              <select disabled={disabled} value={get(m.key, a.key)} onChange={(e) => patch([[`${m.key}:${a.key}`, e.target.value]])} className={cn("h-7 rounded-md border border-line px-1.5 text-xs font-medium", TONE[get(m.key, a.key)])}>
                {scopes.map((s) => <option key={s} value={s}>{m.scoped ? SCOPE_WORDS[s] : s === "all" ? "Yes" : "No"}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
    </li>
  );
}
