"use client";

import { useState } from "react";
import { Calculator, RefreshCw, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { calculateAttendance, fetchLogsNow } from "@/app/(app)/hr/attendance/actions";
import { buttonClass } from "@/components/ui";

/** Attendance toolbar: Calculate (re-work a date range) and Refresh (fetch the machines now). HR admins only. */
export function AttTools({ from, to, employees, lastFetch }: { from: string; to: string; employees: { id: string; name: string }[]; lastFetch?: string | null }) {
  const [calc, setCalc] = useState(false);
  const [all, setAll] = useState(true);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setCalc(true)} className={buttonClass("primary", "h-9")}><Calculator className="size-4" /> Calculate</button>
      <ActionForm action={fetchLogsNow} className="flex items-center gap-2">
        <SubmitButton variant="secondary" pendingText="Fetching machines…" className="h-9"><RefreshCw className="size-4" /> Refresh logs</SubmitButton>
      </ActionForm>
      {lastFetch && <span className="text-xs text-muted" title="Last time a machine sent or was read">Last punch from machines: {lastFetch}</span>}
      {calc && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-navy-950/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && setCalc(false)}>
          <div role="dialog" aria-modal="true" aria-label="Calculate attendance" className="anim-fade w-full max-w-md rounded-2xl bg-surface p-5 shadow-2xl">
            <div className="mb-1 flex items-start justify-between">
              <h2 className="font-display text-lg font-semibold">Calculate attendance</h2>
              <button type="button" onClick={() => setCalc(false)} className="rounded-md p-1 text-muted hover:bg-canvas" aria-label="Close"><X className="size-4" /></button>
            </div>
            <p className="mb-4 text-sm text-muted">Brings every machine punch for these dates into attendance again (people mapped later, missed punches) and works each day out from shifts, leave and holidays. Days HR edited by hand stay as they are.</p>
            <ActionForm action={calculateAttendance} onSuccess={() => setCalc(false)} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm"><span className="mb-1 block text-xs font-medium text-muted">Start</span><input type="date" name="from" required defaultValue={from} className="input w-full" /></label>
                <label className="text-sm"><span className="mb-1 block text-xs font-medium text-muted">End</span><input type="date" name="to" required defaultValue={to} className="input w-full" /></label>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="all" checked={all} onChange={(e) => setAll(e.target.checked)} /> For all employees</label>
              {!all && (
                <select name="employee" multiple size={8} className="input h-auto w-full" aria-label="Employees">
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              )}
              {!all && <p className="text-xs text-muted">Hold Ctrl (Cmd on Mac) to pick more than one.</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setCalc(false)} className={buttonClass("secondary")}>Cancel</button>
                <SubmitButton pendingText="Calculating…">Calculate</SubmitButton>
              </div>
            </ActionForm>
          </div>
        </div>
      )}
    </div>
  );
}
