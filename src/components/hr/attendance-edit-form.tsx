"use client";

import { useEffect, useState } from "react";
import { LogIn, LogOut, ArrowLeftRight, Clock, Keyboard, Tag } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/utils";

type Choice = "in" | "out" | "both" | "status";

/** "7:30 pm", "7.30pm", "730p", "1930", "19:30", "7" (am) → "19:30"; null when it can't be read. */
export function parseTime(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  const m = s.match(/^(\d{1,2})(?:[:.](\d{1,2})|(\d{2}))?(a|am|p|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? 0);
  const ap = m[4]?.[0];
  if (min > 59) return null;
  if (ap) { if (h < 1 || h > 12) return null; if (ap === "p" && h < 12) h += 12; if (ap === "a" && h === 12) h = 0; }
  if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
const to12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h! < 12 ? "am" : "pm"}`; };

/**
 * A time you can type (owner, Dec 2026): "7:30 pm", "1930" or "730p", with AM/PM buttons, or the clock picker.
 * Posts HH:mm under `name`.
 */
function TimeBox({ name, value, onChange, required }: { name: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  const [typed, setTyped] = useState(value ? to12(value) : "");
  const [clock, setClock] = useState(false);
  const parsed = parseTime(typed);
  const setBoth = (t: string) => { onChange(t); setTyped(to12(t)); };
  const ampm = (p: "am" | "pm") => {
    const t = parsed ?? (typed.match(/^\d{1,2}([:.]\d{1,2})?$/) ? parseTime(typed) : null);
    if (!t) return;
    let h = Number(t.slice(0, 2)) % 12; if (p === "pm") h += 12;
    setBoth(`${String(h).padStart(2, "0")}${t.slice(2)}`);
  };
  return (
    <div>
      <input type="hidden" name={name} value={value} />
      {clock ? (
        <input type="time" value={value} onChange={(e) => setBoth(e.target.value)} required={required} className="w-full bg-transparent text-2xl font-semibold tabular-nums outline-none [background-image:none]" />
      ) : (
        <input value={typed} inputMode="text" autoComplete="off" placeholder="e.g. 7:30 pm" required={required}
          onChange={(e) => { setTyped(e.target.value); const t = parseTime(e.target.value); onChange(t ?? ""); }}
          onBlur={() => { if (parsed) setTyped(to12(parsed)); }}
          className="w-full bg-transparent text-2xl font-semibold tabular-nums outline-none placeholder:text-base placeholder:font-normal placeholder:text-muted" />
      )}
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
        {!clock && (["am", "pm"] as const).map((p) => (
          <button key={p} type="button" onClick={() => ampm(p)} className={cn("rounded-md border px-2 py-0.5 uppercase", value && (Number(value.slice(0, 2)) >= 12) === (p === "pm") ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface text-muted hover:text-ink")}>{p}</button>
        ))}
        <button type="button" onClick={() => setClock(!clock)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted hover:bg-surface hover:text-ink">
          {clock ? <><Keyboard className="size-3.5" /> Type it</> : <><Clock className="size-3.5" /> Clock</>}
        </button>
        {!clock && typed && (parsed ? <span className="text-emerald-700">= {parsed}</span> : <span className="text-red-600">Can&apos;t read this time: type it like 7:30 pm</span>)}
      </div>
    </div>
  );
}
const CHOICES: [Choice, string, typeof LogIn][] = [["in", "Check-in", LogIn], ["out", "Check-out", LogOut], ["both", "Both times", ArrowLeftRight], ["status", "Status / note", Tag]];

/**
 * Attendance → edit one person's day. Pick what to change — only the check-in, only the check-out, both, or just the
 * status / note — and only those fields show. Times start at the current ones.
 */
export function AttendanceEditForm({ action, employeeId, date, checkIn, checkOut, checkInDate, checkOutDate, status, note, statuses }: {
  action: (s: FormState, fd: FormData) => Promise<FormState>;
  employeeId: string; date: string;
  /** Current times as HH:mm (empty when none). */
  checkIn: string; checkOut: string;
  /** Calendar dates of the current times (yyyy-MM-dd); a check-out after midnight is on the next day. */
  checkInDate?: string; checkOutDate?: string;
  /** "auto" or the status HR set. */
  status: string; note: string;
  statuses: [string, string][];
}) {
  const [change, setChange] = useState<Choice>(!checkIn ? "in" : !checkOut ? "out" : "in");
  const showIn = change === "in" || change === "both";
  const showOut = change === "out" || change === "both";
  const field = "mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted";
  // The shift date and the day after: a night shift's check-out after midnight still counts for the shift date.
  const next = (() => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const nice = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const [inDate, setInDate] = useState(checkInDate || date);
  const [outDate, setOutDate] = useState(checkOutDate || date);
  const [outTime, setOutTime] = useState(checkOut);
  const [inTime, setInTime] = useState(checkIn);
  // A check-out earlier than the check-in on the same date can only be after midnight: suggest the next day.
  const [statusVal, setStatusVal] = useState(status);
  const [noteVal, setNoteVal] = useState(note);
  // Only the status or note changed and the times were left as they are: save it as a status change, so a time box
  // left untouched doesn't block the save (HR audit, Dec 2026).
  const onlyStatus = change !== "status" && (statusVal !== status || noteVal !== note) && inTime === checkIn && outTime === checkOut;
  const sent: Choice = onlyStatus ? "status" : change;
  const outLooksNextDay = !!outTime && !!inTime && outDate === inDate && outTime < inTime;
  // The check-out date follows the times: later than the check-in = same day, earlier = after midnight (next day).
  // It was kept from the old record before, so 8 pm could be saved as 8 pm the next day (32 hours).
  useEffect(() => {
    if (!outTime || !inTime || inDate !== date) return;
    setOutDate(outTime > inTime ? date : next);
  }, [outTime, inTime, inDate, date, next]);
  const DateSwitch = ({ value, set, name }: { value: string; set: (v: string) => void; name: string }) => (
    <div className="mt-2 flex gap-1.5">
      <input type="hidden" name={name} value={value} />
      {[date, next].map((d) => (
        <button key={d} type="button" onClick={() => set(d)} className={cn("rounded-lg border px-2.5 py-1 text-xs", value === d ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface text-muted hover:text-ink")}>
          {nice(d)}{d === next && " (next day)"}
        </button>
      ))}
    </div>
  );
  return (
    <ActionForm action={action} className="space-y-5">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="change" value={sent} />

      <div>
        <span className={field}>What do you want to change?</span>
        <div className="grid grid-cols-2 gap-2">
          {CHOICES.map(([v, label, Icon]) => (
            <button key={v} type="button" onClick={() => setChange(v)} className={cn("flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition", change === v ? "border-navy-900 bg-navy-900 text-white shadow-sm" : "border-line bg-surface hover:border-navy-900/40")}>
              <Icon className="size-4 shrink-0" /> {label}
            </button>
          ))}
        </div>
      </div>

      {(showIn || showOut) && (
        <div className={cn("grid gap-3", showIn && showOut ? "grid-cols-2" : "grid-cols-1")}>
          {showIn && (
            <div className="block rounded-xl border border-line bg-canvas/50 p-3">
              <span className={field}>Check-in</span>
              <TimeBox name="addIn" value={inTime} onChange={setInTime} required={sent === "in"} />
              {checkIn && <span className="text-xs text-muted">now {checkIn}</span>}
              <DateSwitch value={inDate} set={setInDate} name="addInDate" />
            </div>
          )}
          {showOut && (
            <div className="block rounded-xl border border-line bg-canvas/50 p-3">
              <span className={field}>Check-out</span>
              <TimeBox name="addOut" value={outTime} onChange={setOutTime} required={sent === "out"} />
              {checkOut && <span className="text-xs text-muted">now {checkOut}{checkOutDate && checkOutDate !== date ? " (next day)" : ""}</span>}
              <DateSwitch value={outDate} set={setOutDate} name="addOutDate" />
              {outLooksNextDay && <button type="button" onClick={() => setOutDate(next)} className="mt-2 block text-left text-xs font-medium text-amber-700 hover:underline">Earlier than the check-in: after midnight? Set it to {nice(next)}</button>}
              <span className="mt-1 block text-[11px] text-muted">Counts for {nice(date)} either way.</span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={field}>Status</span>
          <select name="status" value={statusVal} onChange={(e) => setStatusVal(e.target.value)} className="input">
            <option value="auto">Automatic (from the times)</option>
            {statuses.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={field}>Note</span>
          <input name="note" value={noteVal} onChange={(e) => setNoteVal(e.target.value)} className="input" placeholder="e.g. Official duty at client site" />
        </label>
      </div>

      {onlyStatus && <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">Only the {statusVal !== status ? "status" : "note"} will change; the times stay as they are.</p>}

      <div className="sticky bottom-0 -mx-5 flex items-center gap-3 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur sm:-mx-7 sm:px-7">
        <SubmitButton className="shrink-0 whitespace-nowrap">Save changes</SubmitButton>
        <span className="text-xs text-muted">Logged in the attendance history with your name.</span>
      </div>
    </ActionForm>
  );
}
