"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * AMS's own time picker for every <input type="time"> (desktop / mouse), instead of the browser's list. Mounted once
 * like the date picker: clicking a time field opens it; picking writes "HH:mm" into the field (input + change events,
 * so forms and React state see it). Phones keep their own wheel. Add data-native to a field to keep the browser's.
 */
const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const QUICK = ["09:00", "10:00", "11:00", "12:00", "18:00", "19:00", "20:00", "21:00"];
const label = (v: string) => { const [h, m] = v.split(":").map(Number); return `${h! % 12 || 12}:${pad(m!)} ${h! < 12 ? "am" : "pm"}`; };

function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function TimePickerHost() {
  const [el, setEl] = useState<HTMLInputElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [h12, setH12] = useState(9);
  const [min, setMin] = useState(0);
  const [pm, setPm] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const place = useCallback((input: HTMLInputElement) => {
    const r = input.getBoundingClientRect(), w = 300, h = 360;
    const below = window.innerHeight - r.bottom > h + 8;
    setPos({ top: below ? r.bottom + 6 : Math.max(8, r.top - h - 6), left: Math.min(Math.max(8, r.left), window.innerWidth - w - 8) });
  }, []);

  const open = useCallback((input: HTMLInputElement) => {
    const m = /^(\d{2}):(\d{2})/.exec(input.value);
    const H = m ? Number(m[1]) : 9, M = m ? Number(m[2]) : 0;
    setH12(H % 12 || 12); setMin(M); setPm(H >= 12);
    setEl(input); place(input);
  }, [place]);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return; // touch screens: their own wheel
    const isOurs = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && t.type === "time" && !t.disabled && !t.readOnly && !t.dataset.native;
    const onDown = (e: MouseEvent) => {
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
    document.documentElement.dataset.amsTime = "1"; // CSS hides the browser's clock icon
    return () => { document.removeEventListener("mousedown", onDown, true); document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); delete document.documentElement.dataset.amsTime; };
  }, [open]);
  useEffect(() => {
    if (!el) return;
    const re = () => place(el);
    window.addEventListener("resize", re); window.addEventListener("scroll", re, true);
    return () => { window.removeEventListener("resize", re); window.removeEventListener("scroll", re, true); };
  }, [el, place]);

  if (!el || !pos) return null;
  const write = (h: number, m: number, p: boolean) => { setH12(h); setMin(m); setPm(p); setValue(el, `${pad((h % 12) + (p ? 12 : 0))}:${pad(m)}`); };
  const now = () => { const d = new Date(); write(d.getHours() % 12 || 12, d.getMinutes(), d.getHours() >= 12); };
  const minutes = MINUTES.includes(min) ? MINUTES : [...MINUTES, min].sort((a, b) => a - b);
  const cell = (on: boolean) => cn("h-9 rounded-lg text-sm tabular-nums transition", on ? "bg-navy-900 font-semibold text-white shadow-sm" : "hover:bg-canvas");

  return (
    <div ref={box} role="dialog" aria-label="Pick a time" className="fixed z-[70] w-[300px] rounded-2xl border border-line bg-surface p-3 shadow-2xl" style={{ top: pos.top, left: pos.left }}>
      <div className="mb-3 flex items-center justify-between">
        <span className="flex items-center gap-2 text-lg font-semibold tabular-nums"><Clock className="size-4 text-muted" />{el.value ? label(el.value) : "—"}</span>
        <div className="flex rounded-lg bg-black/5 p-0.5 text-xs font-medium">
          {([false, true] as const).map((p) => <button key={String(p)} type="button" onClick={() => write(h12, min, p)} className={cn("rounded-md px-2.5 py-1", pm === p ? "bg-surface shadow-sm" : "text-muted")}>{p ? "PM" : "AM"}</button>)}
        </div>
      </div>
      <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">Hour</p>
      <div className="mb-3 grid grid-cols-6 gap-1">{HOURS.map((h) => <button key={h} type="button" onClick={() => write(h, min, pm)} className={cell(h12 === h)}>{h}</button>)}</div>
      <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">Minute</p>
      <div className="mb-3 grid grid-cols-6 gap-1">{minutes.map((m) => <button key={m} type="button" onClick={() => write(h12, m, pm)} className={cell(min === m)}>:{pad(m)}</button>)}</div>
      <div className="mb-3 flex flex-wrap gap-1">
        {QUICK.map((t) => { const [H, M] = t.split(":").map(Number); return <button key={t} type="button" onClick={() => write(H! % 12 || 12, M!, H! >= 12)} className="rounded-full border border-line px-2 py-0.5 text-[11px] tabular-nums hover:bg-canvas">{label(t)}</button>; })}
      </div>
      <div className="flex items-center justify-between border-t border-line pt-2.5 text-sm">
        <div className="flex gap-3">
          <button type="button" onClick={now} className="font-medium text-navy-900 hover:underline">Now</button>
          {!el.required && <button type="button" onClick={() => { setValue(el, ""); setEl(null); }} className="text-muted hover:text-ink">Clear</button>}
        </div>
        <button type="button" onClick={() => setEl(null)} className="rounded-lg bg-navy-900 px-3.5 py-1.5 font-medium text-white">Done</button>
      </div>
    </div>
  );
}
