"use client";

import { useState } from "react";
import { Clock, Moon } from "lucide-react";
import { cn } from "@/lib/utils";

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const fmt = (t: string) => { const m = toMin(t); const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const dur = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;

const MODES = [
  ["fixed", "Fixed time", "Only hours inside the shift count. After the grace minutes it's late; every N lates cut 1 day's salary."],
  ["flexible", "Flexible hours", "Come any time in the window; every hour worked counts and extra hours are overtime. Never late."],
] as const;

/** Timing part of the shift form: type, start / end (past midnight = next day, shown live), and the rules for that type. */
export function ShiftTiming({ shift, globalLates }: { shift: { mode: string; start: string; end: string; graceMin: number; latesPerDay: number | null; halfDayMin: number; fixedOvertime: boolean; needMin: number | null } | null; globalLates: number }) {
  const [mode, setMode] = useState(shift?.mode ?? "fixed");
  const [start, setStart] = useState(shift?.start ?? "10:00");
  const [end, setEnd] = useState(shift?.end ?? "19:00");
  const span = ((toMin(end) - toMin(start) + 1440) % 1440) || 1440;
  const nextDay = toMin(end) <= toMin(start);
  const [need, setNeed] = useState(shift?.needMin ? String(shift.needMin / 60) : "");
  const needMin = Number(need) > 0 ? Number(need) * 60 : span;
  const box = "rounded-xl border border-line bg-surface p-3";
  const lab = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted";

  return (
    <div className="grid gap-3 sm:col-span-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {MODES.map(([v, t, d]) => (
          <label key={v} className="flex cursor-pointer gap-3 rounded-xl border border-line p-3 has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.04]">
            <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1 accent-navy-900" />
            <span><span className="block text-sm font-medium">{t}</span><span className="block text-xs text-muted">{d}</span></span>
          </label>
        ))}
      </div>

      <div className={box}>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <label className="block"><span className={lab}>{mode === "flexible" ? "Earliest in" : "Start"}</span><input name="start" type="time" value={start} onChange={(e) => setStart(e.target.value)} required className="input" /></label>
          <span className="hidden pb-3 text-muted sm:block">→</span>
          <label className="block"><span className={lab}>{mode === "flexible" ? "Latest out" : "End"} {nextDay && <span className="ml-1 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-violet-800">next day</span>}</span><input name="end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required className="input" /></label>
        </div>
        <p className={cn("mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm", nextDay ? "bg-violet-50 text-violet-900" : "bg-canvas text-ink")}>
          {nextDay ? <Moon className="size-4 shrink-0" /> : <Clock className="size-4 shrink-0" />}
          <span>{fmt(start)} → {fmt(end)}{nextDay && " (next day)"} · <b>{dur(span)}</b>{mode === "flexible" ? " window" : ""}{nextDay && " — punches after midnight count for the day the shift started"}</span>
        </p>
        {span > 13 * 60 && mode === "fixed" && <p className="mt-2 text-xs text-amber-700">Over 13 hours for a fixed shift: check AM / PM, or use Flexible hours with the hours needed.</p>}
      </div>

      {mode === "flexible" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={box}><span className={lab}>Hours needed a day</span>
            <input name="needHours" type="number" step="0.5" min={1} max={24} value={need} onChange={(e) => setNeed(e.target.value)} placeholder={String(span / 60)} className="input" />
            <span className="mt-1 block text-xs text-muted">{need ? `${dur(needMin)} anywhere between ${fmt(start)} and ${fmt(end)}.` : `Empty = the whole window (${dur(span)}).`} More is overtime.</span></label>
          <label className={box}><span className={lab}>Half day under (hours)</span><input name="halfDayHours" type="number" step="0.5" min={0.5} max={12} defaultValue={(shift?.halfDayMin ?? 240) / 60} className="input" /></label>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={box}><span className={lab}>Late after (min)</span><input name="graceMin" type="number" min={0} max={120} defaultValue={shift?.graceMin ?? 15} className="input" /></label>
          <label className={box}><span className={lab}>Lates = 1 day salary</span><input name="latesPerDay" type="number" min={1} max={31} defaultValue={shift?.latesPerDay ?? ""} placeholder={String(globalLates || "")} className="input" /><span className="mt-1 block text-xs text-muted">Empty = payroll setting ({globalLates || "off"})</span></label>
          <label className={box}><span className={lab}>Half day under (hours)</span><input name="halfDayHours" type="number" step="0.5" min={0.5} max={12} defaultValue={(shift?.halfDayMin ?? 240) / 60} className="input" /></label>
          <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" name="fixedOvertime" defaultChecked={shift?.fixedOvertime} className="accent-navy-900" /> Pay overtime for time after the end</label>
        </div>
      )}
    </div>
  );
}
