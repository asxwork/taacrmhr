"use client";

import { useState } from "react";
import { LogIn, LogOut, ArrowLeftRight, Tag } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/utils";

type Choice = "in" | "out" | "both" | "status";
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
  const outLooksNextDay = !!outTime && !!inTime && outDate === inDate && outTime < inTime;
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
      <input type="hidden" name="change" value={change} />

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
            <label className="block rounded-xl border border-line bg-canvas/50 p-3">
              <span className={field}>Check-in</span>
              <input name="addIn" type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} required={change === "in"} className="w-full bg-transparent text-2xl font-semibold tabular-nums outline-none [background-image:none]" />
              {checkIn && <span className="text-xs text-muted">now {checkIn}</span>}
              <DateSwitch value={inDate} set={setInDate} name="addInDate" />
            </label>
          )}
          {showOut && (
            <label className="block rounded-xl border border-line bg-canvas/50 p-3">
              <span className={field}>Check-out</span>
              <input name="addOut" type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} required={change === "out"} className="w-full bg-transparent text-2xl font-semibold tabular-nums outline-none [background-image:none]" />
              {checkOut && <span className="text-xs text-muted">now {checkOut}{checkOutDate && checkOutDate !== date ? " (next day)" : ""}</span>}
              <DateSwitch value={outDate} set={setOutDate} name="addOutDate" />
              {outLooksNextDay && <button type="button" onClick={() => setOutDate(next)} className="mt-2 block text-left text-xs font-medium text-amber-700 hover:underline">Earlier than the check-in: after midnight? Set it to {nice(next)}</button>}
              <span className="mt-1 block text-[11px] text-muted">Counts for {nice(date)} either way.</span>
            </label>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={field}>Status</span>
          <select name="status" defaultValue={status} className="input">
            <option value="auto">Automatic (from the times)</option>
            {statuses.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={field}>Note</span>
          <input name="note" defaultValue={note} className="input" placeholder="e.g. Official duty at client site" />
        </label>
      </div>

      <div className="sticky bottom-0 -mx-5 flex items-center gap-3 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur sm:-mx-7 sm:px-7">
        <SubmitButton className="shrink-0 whitespace-nowrap">Save changes</SubmitButton>
        <span className="text-xs text-muted">Logged in the attendance history with your name.</span>
      </div>
    </ActionForm>
  );
}
