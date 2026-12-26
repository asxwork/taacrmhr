"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * AMS's own calendar for every date, date-and-time and month field (desktop / mouse). Mounted once; it takes over
 * any <input type="date | datetime-local | month"> when clicked, so no page needs changing. Picking writes the value
 * back into the field and fires the usual input / change events (forms, filters and React state all see it).
 * Phones keep their own date wheel, which is easier with a finger. Typing a date still works.
 */
type Kind = "date" | "datetime-local" | "month";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parse(kind: Kind, v: string) {
  if (!v) return null;
  if (kind === "month") { const [y, m] = v.split("-").map(Number); return y && m ? new Date(y, m - 1, 1) : null; }
  const [d, t] = v.split("T"); const [y, m, day] = (d ?? "").split("-").map(Number);
  if (!y || !m || !day) return null;
  const [hh, mm] = (t ?? "09:00").split(":").map(Number);
  return new Date(y, m - 1, day, hh || 0, mm || 0);
}

/** Write a value into a field so React and plain forms notice it. */
function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function DatePickerHost() {
  const [el, setEl] = useState<HTMLInputElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [view, setView] = useState(new Date());
  const [mode, setMode] = useState<"days" | "months" | "years">("days");
  const [time, setTime] = useState("09:00");
  const box = useRef<HTMLDivElement>(null);
  const kind = (el?.type ?? "date") as Kind;

  const place = useCallback((input: HTMLInputElement) => {
    const r = input.getBoundingClientRect(), w = 300, h = kind === "datetime-local" ? 400 : 340;
    const below = window.innerHeight - r.bottom > h + 8;
    setPos({ top: below ? r.bottom + 6 : Math.max(8, r.top - h - 6), left: Math.min(Math.max(8, r.left), window.innerWidth - w - 8) });
  }, [kind]);

  const open = useCallback((input: HTMLInputElement) => {
    const k = input.type as Kind;
    const cur = parse(k, input.value);
    setView(cur ?? new Date());
    setTime(cur && k === "datetime-local" ? `${pad(cur.getHours())}:${pad(cur.getMinutes())}` : "09:00");
    setMode(k === "month" ? "months" : "days");
    setEl(input); place(input);
  }, [place]);

  // Empty date fields hide the browser's "mm/dd/yyyy --:--" pattern (CSS on [data-empty]) until a date is set.
  useEffect(() => {
    const sel = "input:is([type=date],[type=datetime-local],[type=month])";
    const mark = (x: HTMLInputElement) => { if (x.value) delete x.dataset.empty; else x.dataset.empty = ""; };
    const scan = () => document.querySelectorAll<HTMLInputElement>(sel).forEach(mark);
    const on = (e: Event) => { const t = e.target as HTMLInputElement; if (t?.matches?.(sel)) mark(t); };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("input", on, true); document.addEventListener("change", on, true);
    return () => { mo.disconnect(); document.removeEventListener("input", on, true); document.removeEventListener("change", on, true); };
  }, []);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return; // touch screens: native picker
    const isOurs = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && ["date", "datetime-local", "month"].includes(t.type) && !t.disabled && !t.readOnly && !t.dataset.native;
    const onDown = (e: MouseEvent) => {
      // Ours instead of the browser's (Firefox opens its own on click otherwise); the field still gets the focus.
      if (isOurs(e.target)) { e.preventDefault(); e.target.focus(); open(e.target); return; }
      if (box.current && !box.current.contains(e.target as Node)) setEl(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEl(null);
      if (isOurs(e.target) && (e.key === " " || (e.altKey && e.key === "ArrowDown"))) { e.preventDefault(); open(e.target); }
    };
    const onClick = (e: MouseEvent) => { if (isOurs(e.target)) e.preventDefault(); };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    document.documentElement.dataset.amsCalendar = "1"; // CSS hides the browser's own calendar icon
    return () => { document.removeEventListener("mousedown", onDown, true); document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); delete document.documentElement.dataset.amsCalendar; };
  }, [open]);
  useEffect(() => {
    if (!el) return;
    const re = () => place(el);
    window.addEventListener("resize", re); window.addEventListener("scroll", re, true);
    return () => { window.removeEventListener("resize", re); window.removeEventListener("scroll", re, true); };
  }, [el, place]);

  if (!el || !pos) return null;
  const min = el.min ? parse(kind, el.min) : null, max = el.max ? parse(kind, el.max) : null;
  const selected = parse(kind, el.value);
  const today = new Date();
  const y = view.getFullYear(), m = view.getMonth();
  const out = (d: Date) => (min && ymd(d) < ymd(min)) || (max && ymd(d) > ymd(max));
  const pick = (d: Date) => {
    if (kind === "month") setValue(el, `${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    else if (kind === "datetime-local") setValue(el, `${ymd(d)}T${time}`);
    else setValue(el, ymd(d));
    if (kind !== "datetime-local") setEl(null);
    else setView(d);
  };
  // 6 weeks starting on Monday.
  const first = new Date(y, m, 1), start = new Date(y, m, 1 - ((first.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const step = (n: number) => setView(mode === "days" ? new Date(y, m + n, 1) : new Date(y + n * (mode === "years" ? 12 : 1), m, 1));
  const navBtn = "flex size-8 items-center justify-center rounded-lg text-muted hover:bg-canvas hover:text-ink";

  return createPortal(
    <div ref={box} role="dialog" aria-label="Choose a date" style={{ top: pos.top, left: pos.left }}
      className="anim-fade fixed z-[1000] w-[300px] rounded-2xl border border-line bg-surface p-3 text-ink shadow-[0_16px_40px_-12px_rgba(16,24,40,0.28)]">
      <div className="mb-2 flex items-center gap-1">
        <button type="button" onClick={() => step(-1)} className={navBtn} aria-label="Previous"><ChevronLeft className="size-4" /></button>
        <button type="button" onClick={() => setMode(mode === "days" ? "months" : mode === "months" ? "years" : "days")} className="flex-1 rounded-lg py-1 text-sm font-semibold hover:bg-canvas">
          {mode === "days" ? `${MONTHS[m]} ${y}` : mode === "months" ? y : `${y - 5} – ${y + 6}`}
        </button>
        <button type="button" onClick={() => step(1)} className={navBtn} aria-label="Next"><ChevronRight className="size-4" /></button>
      </div>
      {mode === "days" && (
        <>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted">{DAYS.map((d) => <span key={d} className="py-1">{d}</span>)}</div>
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((d) => {
              const isSel = selected && ymd(selected) === ymd(d), isToday = ymd(d) === ymd(today), other = d.getMonth() !== m, off = out(d);
              return (
                <button key={+d} type="button" disabled={!!off} onClick={() => pick(d)}
                  className={cn("flex h-9 items-center justify-center rounded-lg text-sm tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-25",
                    isSel ? "bg-navy-900 font-semibold text-white" : isToday ? "font-semibold text-gold-700 ring-1 ring-inset ring-gold-400" : "hover:bg-canvas",
                    other && !isSel && "text-muted/60")}>
                  {d.getDate()}
                </button>
              );
            })}
          </div>
        </>
      )}
      {mode === "months" && (
        <div className="grid grid-cols-3 gap-1">
          {MONTHS.map((name, i) => {
            const d = new Date(y, i, 1), isSel = selected && selected.getFullYear() === y && selected.getMonth() === i;
            return <button key={name} type="button" onClick={() => (kind === "month" ? pick(d) : (setView(d), setMode("days")))} className={cn("rounded-lg py-2.5 text-sm", isSel ? "bg-navy-900 font-semibold text-white" : "hover:bg-canvas")}>{name.slice(0, 3)}</button>;
          })}
        </div>
      )}
      {mode === "years" && (
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, i) => y - 5 + i).map((yr) => (
            <button key={yr} type="button" onClick={() => { setView(new Date(yr, m, 1)); setMode("months"); }} className={cn("rounded-lg py-2.5 text-sm tabular-nums", selected?.getFullYear() === yr ? "bg-navy-900 font-semibold text-white" : "hover:bg-canvas")}>{yr}</button>
          ))}
        </div>
      )}
      {kind === "datetime-local" && (
        <div className="mt-2 border-t border-line pt-2">
          <div className="mb-1.5 flex items-center gap-2 text-xs text-muted">Time
            <input type="time" value={time} onChange={(e) => { setTime(e.target.value); if (selected) setValue(el, `${ymd(selected)}T${e.target.value}`); }} className="input h-8 w-28 py-0 text-sm" data-native="1" />
          </div>
          <div className="flex flex-wrap gap-1">{["09:00", "11:00", "13:00", "15:00", "17:00", "19:00"].map((t) => (
            <button key={t} type="button" onClick={() => { setTime(t); if (selected) setValue(el, `${ymd(selected)}T${t}`); }} className={cn("rounded-md border px-2 py-0.5 text-xs tabular-nums", time === t ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{Number(t.slice(0, 2)) % 12 || 12}{Number(t.slice(0, 2)) < 12 ? " am" : " pm"}</button>
          ))}</div>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-xs">
        <button type="button" onClick={() => { setValue(el, ""); setEl(null); }} className="rounded-md px-2 py-1 text-muted hover:bg-canvas hover:text-ink">Clear</button>
        {kind !== "month" && !out(today) && <button type="button" onClick={() => pick(today)} className="rounded-md px-2 py-1 font-medium text-navy-900 hover:bg-canvas">Today</button>}
        {kind === "datetime-local" && <button type="button" onClick={() => setEl(null)} className="rounded-md bg-navy-900 px-3 py-1 font-medium text-white">Done</button>}
      </div>
    </div>,
    document.body,
  );
}
