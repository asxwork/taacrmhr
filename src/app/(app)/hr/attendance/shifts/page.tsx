import Link from "@/components/link";
import { Clock, MoreVertical, Pencil, Trash2, UserCog, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { WEEKDAYS } from "@/lib/attendance-shared";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { payrollSettings } from "@/lib/payroll";
import { Badge, Card, Drawer, EmptyState, Field, PageHeader } from "@/components/ui";
import { ShiftPeople } from "./shift-people";
import { PersonAvatar } from "@/components/person-avatar";
import { saveShift } from "@/app/(app)/settings/hr/actions";
import { bulkShifts, assignShift, deleteShift, saveCustomSchedule } from "./actions";

import { ShiftTiming } from "./shift-timing";

export const metadata = { title: "Shifts" };

const shiftLen = (s: { start: string; end: string }) => { const [a, b] = s.start.split(":").map(Number); const [c, d] = s.end.split(":").map(Number); return ((c! * 60 + d!) - (a! * 60 + b!) + 1440) % 1440 || 1440; };
/** Over 13 hours is almost always a wrong end time (AM/PM, or an imported check-out window). */
const tooLong = (s: { start: string; end: string; mode?: string }) => s.mode !== "flexible" && shiftLen(s) > 13 * 60;
const hours = (start: string, end: string) => {
  const [a, b] = start.split(":").map(Number); const [c, d] = end.split(":").map(Number);
  const m = ((c! * 60 + d!) - (a! * 60 + b!) + 1440) % 1440 || 1440; // past midnight wraps (22:00–06:00 = 8h)
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
};
const days = (w: string) => WEEKDAYS.filter((d) => w.split(",").includes(String(d.value))).map((d) => d.label.slice(0, 3)).join(" ");

/** Shifts (attendance policy): the company shifts, who is on each, and custom hours for one employee. */
export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ edit?: string; tab?: string }> }) {
  const user = await requirePermission("hr.attendance");
  const sp = await searchParams;
  const admin = user.isSuperAdmin || scopeFor(user, "hr.employees", "edit") === "all";
  const [shifts, staff] = await Promise.all([
    db.shift.findMany({ include: { employees: { where: { status: { not: "left" } }, select: { id: true, fullName: true, photo: true }, orderBy: { fullName: "asc" } } }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
    db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, fullName: true, code: true, shiftId: true, shift: { select: { name: true } } }, orderBy: { fullName: "asc" } }),
  ]);
  const regular = shifts.filter((s) => !s.name.startsWith("Custom · "));
  const custom = shifts.filter((s) => s.name.startsWith("Custom · "));
  const noShift = staff.filter((e) => !e.shiftId).length;
  // ?edit=new opens an empty form, ?edit=<id> that shift; nothing = no form.
  const tab = sp.tab === "rest" ? "rest" : "slots";
  const editing = sp.edit === "new" ? null : sp.edit ? shifts.find((s) => s.id === sp.edit) : undefined;

  const globalLates = (await payrollSettings()).latesPerDay;
  const shiftForm = (s: (typeof shifts)[number] | null) => (
    <ActionForm action={saveShift} successHref="/hr/attendance/shifts" className="grid gap-3 sm:grid-cols-4">
      {s && <input type="hidden" name="id" value={s.id} />}
      <Field label="Shift name (who it is for)" className="sm:col-span-4"><input name="name" list="shift-names" defaultValue={s?.name} required className="input text-base font-medium" placeholder="e.g. Default, Sales, Marketing, Peon / office boy" /></Field>
      <datalist id="shift-names">{["Default", "Sales", "Marketing", "Admin & accounts", "Peon / office boy", "Security guard", "Night shift", "Part time"].map((n) => <option key={n} value={n} />)}</datalist>
      <ShiftTiming shift={s ? { mode: s.mode, start: s.start, end: s.end, graceMin: s.graceMin, latesPerDay: s.latesPerDay, halfDayMin: s.halfDayMin, fixedOvertime: s.fixedOvertime, needMin: s.needMin } : null} globalLates={globalLates} />
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1 sm:col-span-4">
        <legend className="mb-1 text-sm font-medium">Working days</legend>
        {WEEKDAYS.map((d) => <label key={d.value} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="workDays" value={d.value} defaultChecked={(s?.workDays ?? "1,2,3,4,5,6").split(",").includes(String(d.value))} className="accent-navy-900" /> {d.label}</label>)}
        <label className="ml-auto flex items-center gap-1.5 text-sm font-medium"><input type="checkbox" name="isDefault" defaultChecked={s?.isDefault} className="accent-navy-900" /> Default shift (new staff and anyone without a shift)</label>
      </fieldset>
      <div className="flex gap-2 sm:col-span-4"><SubmitButton>{s ? "Save shift" : "Add shift"}</SubmitButton><Link href="/hr/attendance/shifts" className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-canvas">Close</Link></div>
    </ActionForm>
  );

  const ShiftCard = ({ s }: { s: (typeof shifts)[number] }) => (
    <Card className="flex flex-col p-4">
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", s.isDefault ? "bg-navy-900 text-white" : "bg-canvas text-navy-900")}><Clock className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{s.name.replace("Custom · ", "")}</p>
          <p className="text-sm tabular-nums text-muted">{s.start} – {s.end}{s.end <= s.start && <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] text-violet-800">next day</span>} · {s.mode === "flexible" && s.needMin ? `${s.needMin / 60}h needed in a ${hours(s.start, s.end)} window` : hours(s.start, s.end)}</p>
          {tooLong(s) && <p className="mt-1 rounded bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">Longer than 13 hours, so Expected time, late and early are wrong for everyone on it. Fix the times with Edit, or move everyone to the right shift below.</p>}
        </div>
        {s.isDefault && <Badge tone="navy">Default</Badge>}
      </div>
      <p className="mt-3 text-xs text-muted">
        <span className={cn("mr-1.5 rounded px-1.5 py-0.5 font-medium", s.mode === "flexible" ? "bg-sky-50 text-sky-700" : "bg-canvas text-ink")}>{s.mode === "flexible" ? "Flexible hours" : "Fixed time"}</span>
        {days(s.workDays)} · {s.mode === "flexible" ? `${s.needMin ? `${s.needMin / 60}h` : hours(s.start, s.end)} a day, any time, extra hours count` : `hours inside the shift only${s.fixedOvertime ? " + overtime" : ""} · late after ${s.graceMin} min · ${s.latesPerDay ?? globalLates ?? 0 ? `${s.latesPerDay ?? globalLates} lates = 1 day salary` : "no late deduction"}`} · half day under {s.halfDayMin / 60}h
      </p>
      <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
        <div className="flex items-center -space-x-2">
          {s.employees.slice(0, 6).map((e) => <span key={e.id} title={e.fullName} className="rounded-full ring-2 ring-surface"><PersonAvatar name={e.fullName} photo={e.photo} className="size-7 text-[10px]" /></span>)}
          {s.employees.length > 6 && <span className="flex size-7 items-center justify-center rounded-full bg-canvas text-[10px] ring-2 ring-surface">+{s.employees.length - 6}</span>}
          {!s.employees.length && <span className="text-xs text-muted">Nobody on it</span>}
        </div>
        {admin && (
          <div className="flex items-center gap-1">
            <Link href={`/hr/attendance/shifts?edit=${s.id}`} scroll={false} className="rounded-md px-2 py-1 text-xs font-medium text-navy-900 hover:bg-canvas">Edit</Link>
            {!s.employees.length && !s.isDefault && <form action={deleteShift}><input type="hidden" name="id" value={s.id} /><button aria-label={`Delete ${s.name}`} title="Delete" className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-600"><Trash2 className="size-3.5" /></button></form>}
          </div>
        )}
      </div>
      {admin && tooLong(s) && s.employees.length > 0 && (
        <ActionForm action={assignShift} className="mt-3 flex flex-wrap gap-2 rounded-lg bg-amber-50 p-2">
          {s.employees.map((e) => <input key={e.id} type="hidden" name="employeeIds" value={e.id} />)}
          <select name="shiftId" required defaultValue="" className="input h-9 min-w-0 flex-1 text-sm" aria-label="Move everyone to">
            <option value="" disabled>Move all {s.employees.length} to…</option>
            {regular.filter((o) => o.id !== s.id && !tooLong(o)).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.start}–{o.end})</option>)}
          </select>
          <SubmitButton className="h-9">Move everyone</SubmitButton>
        </ActionForm>
      )}
    </Card>
  );

  return (
    <>
      <PageHeader title="Shifts" description={`${regular.length} shift(s) · ${custom.length} custom schedule(s)${noShift ? ` · ${noShift} people on the default shift` : ""}`}
        actions={admin && <Link href="/hr/attendance/shifts?edit=new" scroll={false} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">+ Add shift</Link>} />

      {admin && editing === null && <Card className="mb-6 border-navy-900/20 p-5"><p className="mb-3 font-medium">New shift</p>{shiftForm(null)}</Card>}
      {/* Edit: the shift's settings and everyone on it in one panel. */}
      {admin && editing && (
        <Drawer title={`Edit ${editing.name.replace("Custom · ", "")}`} closeHref="/hr/attendance/shifts" width="max-w-2xl">
          <div className="space-y-6">
            <section><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Settings</p>{shiftForm(editing)}</section>
            <section><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">People</p>
              <ShiftPeople shiftId={editing.id}
                members={staff.filter((e) => e.shiftId === editing.id || (!e.shiftId && editing.isDefault)).map((e) => ({ id: e.id, name: e.fullName, code: e.code }))}
                others={staff.filter((e) => e.shiftId !== editing.id && !(!e.shiftId && editing.isDefault)).map((e) => ({ id: e.id, name: e.fullName, code: e.code, shift: e.shift?.name ?? null }))}
                shifts={regular.map((x) => ({ id: x.id, name: `${x.name} (${x.start}–${x.end})` }))} />
            </section>
          </div>
        </Drawer>
      )}

      <div className="mb-3 flex items-center gap-1 border-b border-line">
        {([["slots", "Time slots"], ["rest", "Rest days"]] as const).map(([k, l]) => (
          <Link key={k} href={k === "slots" ? "/hr/attendance/shifts" : "/hr/attendance/shifts?tab=rest"} scroll={false} className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium", tab === k ? "border-navy-900 text-navy-900" : "border-transparent text-muted hover:text-ink")}>{l}</Link>
        ))}
        <span className="ml-auto flex items-center gap-1.5 pb-1 text-xs text-muted"><Users className="size-3.5" /> {staff.length} people</span>
      </div>
      {!regular.length ? <Card className="mb-8"><EmptyState title="No shifts yet" description="Add your first shift, e.g. 10:00–19:00 Monday to Saturday." /></Card> : (
        <Card className="mb-8 overflow-x-auto xl:overflow-visible">
          {tab === "rest" ? (
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-muted"><tr className="border-b border-line"><th className="px-4 py-2.5 font-medium">Time slot</th>{WEEKDAYS.map((d) => <th key={d.value} className="px-2 py-2.5 text-center font-medium">{d.label.slice(0, 3)}</th>)}<th className="px-4 py-2.5 font-medium">Rest days</th></tr></thead>
              <tbody>
                {regular.map((s) => { const on = s.workDays.split(","); return (
                  <tr key={s.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2.5 font-medium">{s.name}</td>
                    {WEEKDAYS.map((d) => <td key={d.value} className="px-2 py-2.5 text-center">{on.includes(String(d.value)) ? <span className="inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Work</span> : <span className="inline-block rounded-md bg-canvas px-2 py-0.5 text-[11px] text-muted">Rest</span>}</td>)}
                    <td className="px-4 py-2.5 text-muted">{WEEKDAYS.filter((d) => !on.includes(String(d.value))).map((d) => d.label).join(", ") || "None"}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-muted">
                <tr className="border-b border-line">{admin && <th className="w-8 pl-4"><span className="sr-only">Select</span></th>}{["Code", "Name", "Start", "End", "Duration", "Type", "Late after", "Overtime", "People", "Status", ""].map((h, i) => <th key={i} className="px-3 py-2.5 font-medium first:pl-4">{h}</th>)}</tr>
              </thead>
              <tbody>
                {regular.map((s, i) => (
                  <tr key={s.id} className="border-b border-line last:border-0 hover:bg-canvas/60 has-[:checked]:bg-navy-900/[0.04]">
                    {admin && <td className="pl-4"><input type="checkbox" name="ids" value={s.id} form="shift-bulk" className="size-4 accent-navy-900" aria-label={`Select ${s.name}`} /></td>}
                    <td className="px-3 py-2.5 pl-4 tabular-nums text-muted">TS-{String(i + 1).padStart(2, "0")}</td>
                    <td className="px-3 py-2.5"><span className="flex items-center gap-2 font-medium"><Clock className={cn("size-4", s.isDefault ? "text-gold-600" : "text-muted")} />{s.name}</span><span className="block pl-6 text-[11px] text-muted">{days(s.workDays)}</span></td>
                    <td className="px-3 py-2.5 tabular-nums">{s.start}</td>
                    <td className="px-3 py-2.5 tabular-nums">{s.end}{s.end <= s.start && <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] text-violet-800">next day</span>}</td>
                    <td className={cn("px-3 py-2.5 tabular-nums", tooLong(s) && "font-medium text-amber-700")} title={tooLong(s) ? "Longer than 13 hours: probably a wrong end time" : undefined}>{s.mode === "flexible" && s.needMin ? <>{s.needMin / 60}h <span className="text-[11px] text-muted">in {hours(s.start, s.end)}</span></> : hours(s.start, s.end)}</td>
                    <td className="px-3 py-2.5"><span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", s.mode === "flexible" ? "bg-sky-50 text-sky-700" : "bg-canvas text-ink")}>{s.mode === "flexible" ? "Flexible" : "Fixed"}</span></td>
                    <td className="px-3 py-2.5 tabular-nums">{s.mode === "flexible" ? "—" : `${s.graceMin} min`}</td>
                    <td className="px-3 py-2.5">{s.mode === "flexible" || s.fixedOvertime ? <span className="text-emerald-700">Yes</span> : <span className="text-muted">No</span>}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center -space-x-1.5">
                        {s.employees.slice(0, 4).map((e) => <span key={e.id} title={e.fullName} className="rounded-full ring-2 ring-surface"><PersonAvatar name={e.fullName} photo={e.photo} className="size-6 text-[9px]" /></span>)}
                        <span className="pl-3 text-xs tabular-nums text-muted">{s.employees.length}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">{tooLong(s) ? <Badge tone="amber">Check times</Badge> : s.isDefault ? <Badge tone="navy">Default</Badge> : <Badge tone="green">Active</Badge>}</td>
                    <td className="px-3 py-2.5 pr-4 text-right">
                      {admin && (
                        <details className="relative inline-block text-left">
                          <summary className="grid size-8 cursor-pointer list-none place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink [&::-webkit-details-marker]:hidden" aria-label={`Actions for ${s.name}`}><MoreVertical className="size-4" /></summary>
                          <div className="absolute right-0 z-20 mt-1 w-40 rounded-lg border border-line bg-surface p-1 shadow-lg">
                            <Link href={`/hr/attendance/shifts?edit=${s.id}`} scroll={false} className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-canvas"><Pencil className="size-3.5" /> Edit</Link>
                            {!s.employees.length && !s.isDefault ? (
                              <form action={deleteShift}><input type="hidden" name="id" value={s.id} /><button className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 hover:bg-red-50"><Trash2 className="size-3.5" /> Delete</button></form>
                            ) : <p className="px-2.5 py-1.5 text-[11px] text-muted">{s.isDefault ? "The default shift can't be deleted" : "Move its people first to delete"}</p>}
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {admin && tab !== "rest" && regular.length > 1 && (
        <form id="shift-bulk" action={bulkShifts} className="sticky bottom-3 z-10 -mt-5 mb-8 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3 text-sm shadow-lg">
          <span className="font-medium">Ticked shifts:</span>
          <select name="moveTo" defaultValue="" className="input h-9 min-w-0 flex-1 sm:max-w-xs" aria-label="Move their people to">
            <option value="">Move their people to… (needed if they have people)</option>
            {regular.filter((o) => !tooLong(o)).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.start}–{o.end})</option>)}
          </select>
          <button name="op" value="move" className="h-9 rounded-lg border border-line px-3 font-medium hover:bg-canvas">Move people</button>
          <button name="op" value="delete" className="h-9 rounded-lg bg-red-600 px-3 font-medium text-white hover:bg-red-700">Move people &amp; delete shifts</button>
          <span className="w-full text-xs text-muted">Keep 2–3 shifts: tick the extra ones, pick the shift their people go to, then delete. The default shift is never deleted.</span>
        </form>
      )}
      {admin && regular.filter((s) => tooLong(s) && s.employees.length > 0).map((s) => (
        <ActionForm key={s.id} action={assignShift} className="-mt-5 mb-8 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm">
          <span className="font-medium text-amber-800">{s.name} is longer than 13 hours.</span>
          {s.employees.map((e) => <input key={e.id} type="hidden" name="employeeIds" value={e.id} />)}
          <select name="shiftId" required defaultValue="" className="input h-9 min-w-0 flex-1 text-sm" aria-label="Move everyone to">
            <option value="" disabled>Move all {s.employees.length} to…</option>
            {regular.filter((o) => o.id !== s.id && !tooLong(o)).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.start}–{o.end})</option>)}
          </select>
          <SubmitButton className="h-9">Move everyone</SubmitButton>
        </ActionForm>
      ))}

      {admin && (
        <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <p className="font-medium">Move people to a shift</p>
            <p className="mb-3 text-sm text-muted">Pick a shift and the people who work it.</p>
            <ActionForm action={assignShift} className="space-y-3">
              <select name="shiftId" required className="input" defaultValue=""><option value="" disabled>Choose shift…</option>{regular.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start}–{s.end})</option>)}</select>
              <select name="employeeIds" multiple required aria-label="People" className="input h-36 py-1">{staff.map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.code})</option>)}</select>
              <p className="text-xs text-muted">Hold Ctrl (⌘ on Mac) to pick several.</p>
              <SubmitButton>Move to shift</SubmitButton>
            </ActionForm>
          </Card>
          <Card className="p-5">
            <p className="flex items-center gap-2 font-medium"><UserCog className="size-4" /> Custom attendance for one employee</p>
            <p className="mb-3 text-sm text-muted">Their own hours and days, e.g. a part-timer or someone with fixed late timings. Saving again updates it.</p>
            <ActionForm action={saveCustomSchedule} className="grid gap-3 sm:grid-cols-2">
              <Field label="Employee" className="sm:col-span-2"><select name="employeeId" required className="input" defaultValue=""><option value="" disabled>Choose…</option>{staff.map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.code})</option>)}</select></Field>
              <Field label="Start"><input name="start" type="time" defaultValue="11:00" required className="input" /></Field>
              <Field label="End"><input name="end" type="time" defaultValue="19:00" required className="input" /></Field>
              <Field label="Late after (min)"><input name="graceMin" type="number" min={0} max={120} defaultValue={15} className="input" /></Field>
              <Field label="Half day under (h)"><input name="halfDayHours" type="number" step="0.5" min={0.5} max={12} defaultValue={4} className="input" /></Field>
              <fieldset className="flex flex-wrap gap-x-3 gap-y-1 sm:col-span-2">
                <legend className="mb-1 text-sm font-medium">Working days</legend>
                {WEEKDAYS.map((d) => <label key={d.value} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="workDays" value={d.value} defaultChecked={d.value <= 6} className="accent-navy-900" /> {d.label}</label>)}
              </fieldset>
              <div className="sm:col-span-2"><SubmitButton>Save custom schedule</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}

      {custom.length > 0 && (
        <>
          <h2 className="mb-3 flex items-center gap-2 font-medium"><UserCog className="size-4 text-muted" /> Custom schedules</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{custom.map((s) => <ShiftCard key={s.id} s={s} />)}</div>
        </>
      )}
    </>
  );
}
