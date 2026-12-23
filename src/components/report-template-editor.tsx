"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { AUTO, DEFAULT_TEMPLATES, type FieldKind, type ReportField, type ReportTemplate } from "@/lib/report-templates";
import { cn } from "@/lib/utils";

type Opt = { id: string; name: string };
const KINDS: { v: FieldKind; label: string }[] = [{ v: "number", label: "Number" }, { v: "yesno", label: "Yes / No" }, { v: "time", label: "Time" }, { v: "text", label: "Text" }];

/** Super Admin / HR: each department's / designation's numbered daily report. Saved as JSON in the hidden input. */
export function ReportTemplateEditor({ initial, departments, designations, people = [] }: { initial: ReportTemplate[]; departments: Opt[]; designations: Opt[]; people?: Opt[] }) {
  const [list, setList] = useState<ReportTemplate[]>(initial);
  const [open, setOpen] = useState(0);
  const upd = (i: number, patch: Partial<ReportTemplate>) => setList((l) => l.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const updField = (i: number, k: number, patch: Partial<ReportField>) => upd(i, { fields: list[i]!.fields.map((f, j) => (j === k ? { ...f, ...patch } : f)) });
  const move = (i: number, k: number, d: number) => { const f = [...list[i]!.fields]; const [x] = f.splice(k, 1); f.splice(k + d, 0, x!); upd(i, { fields: f }); };
  const toggle = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);

  return (
    <div className="space-y-3">
      <input type="hidden" name="templates" value={JSON.stringify(list)} />
      {list.map((t, i) => {
        const who = [...people.filter((p) => t.users?.includes(p.id)).map((p) => p.name), ...designations.filter((d) => t.designations.includes(d.id)).map((d) => d.name), ...departments.filter((d) => t.departments.includes(d.id)).map((d) => d.name)];
        return (
          <div key={t.id} className="rounded-xl border border-line bg-surface">
            <button type="button" onClick={() => setOpen(open === i ? -1 : i)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
              <span><b className="font-medium">{t.name}</b> <span className="text-sm text-muted">· {t.fields.length} lines · {who.length ? who.join(", ") : t.keywords.length ? `names with “${t.keywords.slice(0, 3).join("”, “")}”` : "everyone else"}</span></span>
              <span className="text-xs text-muted">{open === i ? "Close" : "Edit"}</span>
            </button>
            {open === i && (
              <div className="space-y-4 border-t border-line px-4 py-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Template name</span>
                    <input value={t.name} onChange={(e) => upd(i, { name: e.target.value })} className="input" /></label>
                  <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Also for designations / departments named…</span>
                    <input value={t.keywords.join(", ")} onChange={(e) => upd(i, { keywords: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} placeholder="e.g. sales, agent" className="input" /></label>
                </div>
                {people.length > 0 && <PeoplePick all={people} picked={t.users ?? []} onChange={(users) => upd(i, { users })} />}
                {[["Designations", designations, "designations"], ["Departments", departments, "departments"]].map(([label, opts, key]) => (opts as Opt[]).length > 0 && (
                  <div key={key as string}><p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{label as string} that fill this report</p>
                    <div className="flex flex-wrap gap-1.5">{(opts as Opt[]).map((o) => {
                      const on = (t[key as "designations"] as string[]).includes(o.id);
                      return <button key={o.id} type="button" onClick={() => upd(i, { [key as "designations"]: toggle(t[key as "designations"], o.id) })} className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{o.name}</button>;
                    })}</div></div>
                ))}
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Lines (in this order)</p>
                  <div className="space-y-1.5">
                    {t.fields.map((f, k) => (
                      <div key={k} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line p-1.5">
                        <span className="w-6 text-right text-xs font-semibold text-muted">{k + 1}.</span>
                        <input value={f.label} onChange={(e) => updField(i, k, { label: e.target.value })} placeholder="e.g. Total Calls" className="input h-8 min-w-40 flex-1" aria-label="Line" />
                        <select value={f.kind} onChange={(e) => updField(i, k, { kind: e.target.value as FieldKind })} className="input h-8 w-28" aria-label="Answer">{KINDS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</select>
                        <select value={f.auto ?? ""} onChange={(e) => updField(i, k, { auto: e.target.value as ReportField["auto"] })} className="input h-8 w-48" aria-label="Filled by AMS">
                          <option value="">Typed by them</option>
                          {AUTO.map((a) => <option key={a.key} value={a.key}>AMS: {a.label}</option>)}
                        </select>
                        {f.kind === "number" && <input type="number" min={0} value={f.target ?? ""} onChange={(e) => updField(i, k, { target: e.target.value ? Number(e.target.value) : null })} placeholder="Target" className="input h-8 w-24" aria-label="Daily target" />}
                        <button type="button" disabled={k === 0} onClick={() => move(i, k, -1)} className="rounded p-1 text-muted hover:bg-canvas disabled:opacity-30" aria-label="Up"><ArrowUp className="size-4" /></button>
                        <button type="button" disabled={k === t.fields.length - 1} onClick={() => move(i, k, 1)} className="rounded p-1 text-muted hover:bg-canvas disabled:opacity-30" aria-label="Down"><ArrowDown className="size-4" /></button>
                        <button type="button" onClick={() => upd(i, { fields: t.fields.filter((_, j) => j !== k) })} className="rounded p-1 text-muted hover:bg-red-50 hover:text-red-600" aria-label="Remove"><X className="size-4" /></button>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={() => upd(i, { fields: [...t.fields, { label: "", kind: "number" }] })} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-navy-900 hover:underline"><Plus className="size-4" /> Add a line</button>
                </div>
                <div className="flex justify-end"><button type="button" onClick={() => { if (confirm(`Delete the ${t.name} template?`)) { setList((l) => l.filter((_, j) => j !== i)); setOpen(-1); } }} className="inline-flex items-center gap-1 text-sm text-red-600 hover:underline"><Trash2 className="size-4" /> Delete template</button></div>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setList((l) => [...l.filter((t) => t.id !== "general"), { id: `t${Date.now()}`, name: "New template", departments: [], designations: [], keywords: [], fields: [{ label: "Arrival Time", kind: "time", auto: "arrival" }, { label: "Departure Time", kind: "time", auto: "departure" }] }, ...l.filter((t) => t.id === "general")]); setOpen(list.length - 1); }}
          className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><Plus className="size-4" /> New template</button>
        <button type="button" onClick={() => { if (confirm("Go back to the built-in templates? Your changes here are replaced when you save.")) setList(DEFAULT_TEMPLATES); }}
          className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-3 text-sm text-muted hover:bg-canvas"><RotateCcw className="size-4" /> Built-in templates</button>
      </div>
    </div>
  );
}

/** Specific people who fill this report (search, tick); they get it whatever their department. */
function PeoplePick({ all, picked, onChange }: { all: Opt[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState("");
  const hits = q.trim() ? all.filter((p) => !picked.includes(p.id) && p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  return (
    <div><p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Specific people <span className="font-normal normal-case">(get this report whatever their department)</span></p>
      <div className="flex flex-wrap items-center gap-1.5">
        {picked.map((id) => <button key={id} type="button" onClick={() => onChange(picked.filter((x) => x !== id))} className="rounded-full bg-navy-900 px-2.5 py-1 text-xs text-white">{all.find((p) => p.id === id)?.name ?? "Someone"} ✕</button>)}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a person…" className="input h-8 w-44 text-xs" />
      </div>
      {hits.length > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{hits.map((p) => <button key={p.id} type="button" onClick={() => { onChange([...picked, p.id]); setQ(""); }} className="rounded-full border border-line px-2.5 py-1 text-xs hover:bg-canvas">+ {p.name}</button>)}</div>}
    </div>
  );
}
