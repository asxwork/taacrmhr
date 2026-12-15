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
export function AttendanceEditForm({ action, employeeId, date, checkIn, checkOut, status, note, statuses }: {
  action: (s: FormState, fd: FormData) => Promise<FormState>;
  employeeId: string; date: string;
  /** Current times as HH:mm (empty when none). */
  checkIn: string; checkOut: string;
  /** "auto" or the status HR set. */
  status: string; note: string;
  statuses: [string, string][];
}) {
  const [change, setChange] = useState<Choice>(!checkIn ? "in" : !checkOut ? "out" : "in");
  const showIn = change === "in" || change === "both";
  const showOut = change === "out" || change === "both";
  const field = "mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted";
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
              <input name="addIn" type="time" defaultValue={checkIn} required={change === "in"} className="w-full bg-transparent text-2xl font-semibold tabular-nums outline-none [background-image:none]" />
              {checkIn && <span className="text-xs text-muted">now {checkIn}</span>}
            </label>
          )}
          {showOut && (
            <label className="block rounded-xl border border-line bg-canvas/50 p-3">
              <span className={field}>Check-out</span>
              <input name="addOut" type="time" defaultValue={checkOut} required={change === "out"} className="w-full bg-transparent text-2xl font-semibold tabular-nums outline-none [background-image:none]" />
              {checkOut && <span className="text-xs text-muted">now {checkOut}</span>}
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
