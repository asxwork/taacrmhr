"use client";

import { useMemo, useState } from "react";
import Link from "@/components/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveEmployeeRules } from "./actions";

export type RuleRow = {
  id: string; code: string; name: string; role: string; shift: string; flexible: boolean;
  shiftOvertime: boolean; shiftGrace: number; latesPerDay: number;
  overtimeRule: string | null; overtimeCapMin: number | null; graceMin: number | null;
  lateDeduct: boolean; absentDeduct: boolean; exempt: boolean;
  otMonthMin: number; latesMonth: number; absentMonth: number;
};

const hm = (m: number) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : "—");
const Tag = ({ tone, children, title }: { tone: "green" | "red" | "gold" | "muted" | "sky"; children: React.ReactNode; title?: string }) => (
  <span title={title} className={cn("inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium", {
    green: "bg-emerald-50 text-emerald-700", red: "bg-red-50 text-red-700", gold: "bg-gold-100 text-gold-700", muted: "bg-canvas text-muted", sky: "bg-sky-50 text-sky-700",
  }[tone])}>{children}</span>
);

const sel = "h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm";

export function RulesTable({ rows, canEdit, overtimeAfterMin }: { rows: RuleRow[]; canEdit: boolean; overtimeAfterMin: number }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = useMemo(() => rows.filter((r) => picked.has(r.id)).map((r) => r.id), [rows, picked]);
  const one = ids.length === 1 ? rows.find((r) => r.id === ids[0]) : null;

  if (!rows.length) return <Card><EmptyState title="Nobody matches" description="Change the filters above." /></Card>;

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card className={cn("p-4", ids.length ? "border-gold-400" : "")}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">
              {ids.length ? `Set rules for ${one ? one.name : `${ids.length} people`}` : "Tick people below, then set their rules here"}
            </h2>
            {ids.length > 0 && <button type="button" onClick={() => setPicked(new Set())} className="text-xs text-muted underline">Clear selection</button>}
          </div>
          <ActionForm key={ids.join(",")} action={saveEmployeeRules} review={false} onSuccess={() => setPicked(new Set())}>
            <input type="hidden" name="ids" value={ids.join(",")} />
            <fieldset disabled={!ids.length} className="grid gap-3 disabled:opacity-50 sm:grid-cols-2 lg:grid-cols-6">
              <label className="space-y-1 text-[13px] font-medium">Overtime
                <select name="overtimeRule" defaultValue="" className={sel}>
                  <option value="">No change</option><option value="shift">Follow the shift</option>
                  <option value="always">Always count overtime</option><option value="never">No overtime</option>
                </select>
              </label>
              <label className="space-y-1 text-[13px] font-medium">Max overtime a day
                <select name="capHours" defaultValue="" className={sel}>
                  <option value="">No change</option><option value="-">No limit</option>
                  {[1, 2, 3, 4, 5, 6, 8].map((h) => <option key={h} value={h}>{h} hour{h > 1 ? "s" : ""}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-[13px] font-medium">Grace before late
                <select name="graceMin" defaultValue="" className={sel}>
                  <option value="">No change</option><option value="-">Shift&apos;s grace</option>
                  {[0, 5, 10, 15, 20, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </label>
              {([["lateDeduct", "Lates cut salary"], ["absentDeduct", "Absent / short cuts salary"], ["attendanceExempt", "Attendance exempt"]] as const).map(([k, l]) => (
                <label key={k} className="space-y-1 text-[13px] font-medium">{l}
                  <select name={k} defaultValue="" className={sel}><option value="">No change</option><option value="on">Yes</option><option value="off">No</option></select>
                </label>
              ))}
            </fieldset>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <SubmitButton>{ids.length > 1 ? `Save for ${ids.length} people` : "Save"}</SubmitButton>
              <p className="text-xs text-muted">Only the rules you change are saved; the rest stay as they are. Overtime starts {overtimeAfterMin} min after the shift end (Attendance Policy). Every change is logged.</p>
            </div>
          </ActionForm>
        </Card>
      )}

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b border-line bg-canvas/60 text-left text-[11px] uppercase tracking-wide text-muted">
            <tr>
              {canEdit && <th className="w-10 px-3 py-2.5"><input type="checkbox" aria-label="Select all" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))} /></th>}
              <th className="px-3 py-2.5">Employee</th><th className="px-3 py-2.5">Shift</th><th className="px-3 py-2.5">Overtime</th>
              <th className="px-3 py-2.5">Grace</th><th className="px-3 py-2.5">Salary cuts</th>
              <th className="px-3 py-2.5 text-right">This month</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const otOn = r.overtimeRule === "always" || (r.overtimeRule !== "never" && r.shiftOvertime);
              return (
                <tr key={r.id} onClick={canEdit ? () => toggle(r.id) : undefined} className={cn(canEdit && "cursor-pointer hover:bg-canvas/50", picked.has(r.id) && "bg-gold-100/40")}>
                  {canEdit && <td className="px-3 py-2.5"><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} /></td>}
                  <td className="px-3 py-2.5">
                    <Link href={`/hr/employees/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{r.name}</Link>
                    <span className="block text-xs text-muted">{r.code}{r.role ? ` · ${r.role}` : ""}</span>
                  </td>
                  <td className="px-3 py-2.5">{r.shift}<span className="block text-xs text-muted">{r.flexible ? "Flexible hours" : "Fixed times"}</span></td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {r.overtimeRule === "always" ? <Tag tone="green">Always</Tag> : r.overtimeRule === "never" ? <Tag tone="red">No overtime</Tag>
                        : <Tag tone="muted" title="Follows the shift">{r.shiftOvertime ? "Yes (shift)" : "No (shift)"}</Tag>}
                      {otOn && r.overtimeCapMin != null && <Tag tone="gold">Max {hm(r.overtimeCapMin)}/day</Tag>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">{r.flexible ? <span className="text-muted">—</span> : r.graceMin != null ? <Tag tone="gold">{r.graceMin} min (own)</Tag> : <span className="text-muted">{r.shiftGrace} min</span>}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {r.exempt ? <Tag tone="sky">Attendance exempt</Tag> : <>
                        {!r.flexible && (r.lateDeduct ? <Tag tone="muted">{r.latesPerDay ? `${r.latesPerDay} lates = 1 day` : "Lates: no cut"}</Tag> : <Tag tone="gold">Lates: no cut</Tag>)}
                        {r.absentDeduct ? <Tag tone="muted">{r.flexible ? "Short hours cut" : "Absent cuts"}</Tag> : <Tag tone="gold">{r.flexible ? "Short hours: no cut" : "Absent: no cut"}</Tag>}
                      </>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-xs leading-5">
                    <span className="block">Overtime <b>{hm(r.otMonthMin)}</b></span>
                    <span className="block text-muted">{r.latesMonth} late · {r.absentMonth} absent</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
