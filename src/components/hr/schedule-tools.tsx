"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { ArrowLeft, ArrowRight, CalendarPlus, Check, ChevronLeft, ChevronRight, ChevronsRight, Copy, Search, Trash2, Upload, Wand2, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar } from "@/components/ui";
import { WEEKDAYS } from "@/lib/attendance-shared";
import { REPEAT_OPTIONS, scheduleDates } from "@/lib/schedule-shared";
import { applyDefaultShifts, createSchedule, deleteSchedule, duplicateRoster, importRoster } from "@/app/(app)/hr/attendance/schedule/actions";
import { cn } from "@/lib/utils";

export type SchedEmp = { id: string; name: string; code: string; /** ready-to-use photo URL */ photo: string | null; designation: string; department: string; departmentId: string; branchId: string; designationId: string; location: string; gender: string; etype: string };
type Opt = { id: string; name: string };

const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium";
const ghost = "inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-4 text-sm hover:bg-canvas";

function Modal({ title, onClose, children, wide }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={cn("my-6 w-full rounded-2xl bg-surface shadow-2xl", wide ? "max-w-4xl" : "max-w-md")}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-canvas" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function Steps({ step }: { step: number }) {
  return (
    <div className="mb-5 flex items-center gap-2">
      {["Shift & days", "Employees", "Review"].map((l, i) => (
        <div key={l} className="flex flex-1 items-center gap-2">
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold", i + 1 < step ? "border-navy-900 bg-navy-900 text-white" : i + 1 === step ? "border-navy-900 text-navy-900" : "border-line text-muted")}>{i + 1 < step ? <Check className="size-4" /> : i + 1}</span>
          <span className={cn("hidden text-sm sm:inline", i + 1 === step ? "font-medium" : "text-muted")}>{l}</span>
          {i < 2 && <span className={cn("h-0.5 flex-1 rounded", i + 1 < step ? "bg-navy-900" : "bg-line")} />}
        </div>
      ))}
    </div>
  );
}

/** Scheduling → Create: 1 shift & repeat, 2 who (filters + pick), 3 review everything, then Save. */
function CreateWizard({ onClose, shifts, emps, branches, departments, designations, back }: {
  onClose: () => void; shifts: Opt[]; emps: SchedEmp[]; branches: Opt[]; departments: Opt[]; designations: Opt[]; back: string;
}) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [step, setStep] = useState(1);
  const [v, setV] = useState({ start: today, shift: "", repeat: "1", until: "", days: [1, 2, 3, 4, 5, 6] as number[], wfh: false, rest: false });
  const [f, setF] = useState({ q: "", branch: "", department: "", designation: "", location: "", gender: "", etype: "" });
  const [sel, setSel] = useState<string[]>([]);
  const [selQ, setSelQ] = useState("");
  const dates = scheduleDates({ start: v.start, repeat: v.repeat, until: v.until || undefined, days: v.days });
  const step1Error = !v.shift ? "Pick a time slot." : dates.error;
  const locations = useMemo(() => [...new Set(emps.map((e) => e.location).filter(Boolean))].sort(), [emps]);
  const matches = emps.filter((e) => !sel.includes(e.id)
    && (!f.q || `${e.name} ${e.code}`.toLowerCase().includes(f.q.toLowerCase()))
    && (!f.branch || e.branchId === f.branch) && (!f.department || e.departmentId === f.department) && (!f.designation || e.designationId === f.designation)
    && (!f.location || e.location === f.location) && (!f.gender || e.gender === f.gender) && (!f.etype || e.etype === f.etype));
  const chosen = emps.filter((e) => sel.includes(e.id));
  const shiftLabel = v.shift === "off" ? "Day off" : shifts.find((s) => s.id === v.shift)?.name ?? "";
  const field = "grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:items-center";
  const lbl = "text-sm font-medium";
  const sel1 = (k: keyof typeof f, all: string, list: Opt[] | string[]) => (
    <select value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="input h-9" aria-label={all}>
      <option value="">{all}</option>
      {list.map((o) => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );

  return (
    <Modal title="Scheduling · Create" onClose={onClose} wide>
      <Steps step={step} />
      {step === 1 && (
        <div className="space-y-4">
          <div className={field}><span className={lbl}>Start date *</span><input type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} className="input h-10" /></div>
          <div className={field}><span className={lbl}>Time slot *</span>
            <select value={v.shift} onChange={(e) => setV({ ...v, shift: e.target.value })} className="input h-10">
              <option value="">Select time slot</option>
              <option value="off">Day off</option>
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className={field}><span className={lbl}>Repeat *</span>
            <select value={v.repeat} onChange={(e) => setV({ ...v, repeat: e.target.value })} className="input h-10">{REPEAT_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
          {v.repeat !== "never" && (
            <div className="space-y-3 rounded-xl border border-line bg-canvas/50 p-3 sm:ml-[10.375rem]">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-muted">From<input type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} className="input mt-1 h-9" /></label>
                <label className="text-xs font-medium text-muted">To<input type="date" value={v.until} min={v.start} onChange={(e) => setV({ ...v, until: e.target.value })} className="input mt-1 h-9" /></label>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((d) => {
                  const on = v.days.includes(d.value);
                  return <button key={d.value} type="button" aria-pressed={on} onClick={() => setV({ ...v, days: on ? v.days.filter((x) => x !== d.value) : [...v.days, d.value] })} className={cn("h-9 rounded-lg border text-sm", on ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas")}>{d.label}</button>;
                })}
              </div>
            </div>
          )}
          <div className={field}><span className={lbl}>Work from home</span><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.wfh} onChange={(e) => setV({ ...v, wfh: e.target.checked })} className="accent-navy-900" /> Mark these days as work from home</label></div>
          {v.repeat !== "never" && <div className={field}><span className={lbl}>Rest days</span><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.rest} onChange={(e) => setV({ ...v, rest: e.target.checked })} className="accent-navy-900" /> Make the weekdays not picked above days off</label></div>}
          {v.shift && !dates.error && <p className="text-sm text-muted sm:ml-[10.375rem]">{dates.on.length} day{dates.on.length === 1 ? "" : "s"}{v.rest && dates.rest.length ? ` + ${dates.rest.length} rest day${dates.rest.length === 1 ? "" : "s"}` : ""}.</p>}
        </div>
      )}

      {step === 2 && (
        <div>
          <p className="mb-2 text-sm font-semibold text-navy-900">Filters</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="relative col-span-2 sm:col-span-1"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" /><input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Employee name or code" className="input h-9 pl-8" /></div>
            {locations.length > 0 && sel1("location", "Any location", locations)}
            {branches.length > 1 && sel1("branch", "Any branch", branches)}
            {sel1("designation", "Any designation", designations)}
            {sel1("department", "Any department", departments)}
            {sel1("etype", "Any employment type", ["permanent", "contract", "intern", "consultant", "probation"].map((x) => ({ id: x, name: x[0]!.toUpperCase() + x.slice(1) })))}
            {sel1("gender", "Any gender", [{ id: "male", name: "Male" }, { id: "female", name: "Female" }])}
            <button type="button" onClick={() => setF({ q: "", branch: "", department: "", designation: "", location: "", gender: "", etype: "" })} className="h-9 rounded-lg border border-line text-sm hover:bg-canvas">Reset</button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <section className="rounded-xl border border-line">
              <header className="flex items-center justify-between border-b border-line px-3 py-2"><span className="text-sm"><b>Unselected</b> employees ({matches.length})</span>
                <button type="button" onClick={() => setSel([...sel, ...matches.map((e) => e.id)])} disabled={!matches.length} className="inline-flex items-center gap-1 rounded-md bg-canvas px-2 py-1 text-xs font-medium hover:bg-line disabled:opacity-50" title="Select all shown"><ChevronsRight className="size-3.5" /> All</button>
              </header>
              <ul className="max-h-72 overflow-y-auto p-1.5">
                {matches.map((e) => (
                  <li key={e.id}><button type="button" onClick={() => setSel([...sel, e.id])} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-canvas">
                    <Avatar name={e.name} src={e.photo} className="size-8 text-[11px]" />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{e.name}</span><span className="block truncate text-xs text-muted">{e.code}{e.designation ? ` · ${e.designation}` : ""}</span></span>
                    <ChevronRight className="size-4 text-muted" /></button></li>
                ))}
                {!matches.length && <li className="m-2 rounded-lg bg-emerald-50 px-3 py-4 text-center text-sm font-medium text-emerald-700">{sel.length ? "All selected!" : "Nobody matches these filters."}</li>}
              </ul>
            </section>
            <section className="rounded-xl border border-line">
              <header className="flex items-center justify-between border-b border-line px-3 py-2"><span className="text-sm"><b>Selected</b> employees ({sel.length})</span>
                <button type="button" onClick={() => setSel([])} disabled={!sel.length} className="inline-flex items-center gap-1 rounded-md bg-canvas px-2 py-1 text-xs font-medium hover:bg-line disabled:opacity-50"><ChevronLeft className="size-3.5" /> Clear</button>
              </header>
              {sel.length > 6 && <div className="border-b border-line p-1.5"><input value={selQ} onChange={(e) => setSelQ(e.target.value)} placeholder="Search" className="input h-8" /></div>}
              <ul className="max-h-72 overflow-y-auto p-1.5">
                {chosen.filter((e) => !selQ || `${e.name} ${e.code}`.toLowerCase().includes(selQ.toLowerCase())).map((e) => (
                  <li key={e.id}><button type="button" onClick={() => setSel(sel.filter((x) => x !== e.id))} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-canvas" title="Remove">
                    <Avatar name={e.name} src={e.photo} className="size-8 text-[11px] ring-2 ring-emerald-400" />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{e.name}</span><span className="block truncate text-xs text-muted">{e.code}{e.designation ? ` · ${e.designation}` : ""}</span></span>
                    <X className="size-4 text-muted" /></button></li>
                ))}
                {!sel.length && <li className="px-3 py-6 text-center text-sm text-muted">Click people on the left to add them.</li>}
              </ul>
            </section>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5">
          <div className="grid gap-2 rounded-xl border border-line bg-canvas/50 p-4 text-sm sm:grid-cols-2">
            <p><span className="text-muted">Time slot:</span> <b>{shiftLabel}</b></p>
            <p><span className="text-muted">Repeat:</span> <b>{REPEAT_OPTIONS.find(([k]) => k === v.repeat)?.[1]}</b></p>
            <p><span className="text-muted">Work from home:</span> <b>{v.wfh ? "Yes" : "No"}</b></p>
            <p><span className="text-muted">Rest days:</span> <b>{v.rest && v.repeat !== "never" ? `${dates.rest.length} day(s) off` : "Not changed"}</b></p>
          </div>
          <section>
            <h3 className="mb-2 border-b border-line pb-1.5 font-semibold">Shifts · {dates.on.length} day{dates.on.length === 1 ? "" : "s"}</h3>
            <ol className="grid max-h-48 grid-cols-2 gap-x-4 gap-y-1 overflow-y-auto text-sm sm:grid-cols-4">
              {dates.on.map((d, i) => <li key={d}><span className="text-muted">{i + 1}.</span> {format(new Date(`${d}T00:00:00`), "EEE d MMM yyyy")}</li>)}
            </ol>
          </section>
          <section>
            <h3 className="mb-2 border-b border-line pb-1.5 font-semibold">Employees · {chosen.length}</h3>
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-muted"><tr><th className="py-1.5 font-medium">Name</th><th className="py-1.5 font-medium">Designation</th><th className="py-1.5 font-medium">Department</th></tr></thead>
                <tbody>{chosen.map((e) => <tr key={e.id} className="border-t border-line"><td className="py-1.5"><span className="flex items-center gap-2"><Avatar name={e.name} src={e.photo} className="size-7 text-[10px]" /><span>{e.name}<span className="block text-xs text-muted">{e.code}</span></span></span></td><td className="py-1.5">{e.designation}</td><td className="py-1.5">{e.department}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <ActionForm action={createSchedule} onSuccess={onClose} successHref={back} className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
        <input type="hidden" name="start" value={v.start} /><input type="hidden" name="shift" value={v.shift} /><input type="hidden" name="repeat" value={v.repeat} />
        <input type="hidden" name="until" value={v.until} />{v.days.map((d) => <input key={d} type="hidden" name="days" value={d} />)}
        {v.wfh && <input type="hidden" name="wfh" value="on" />}{v.rest && v.repeat !== "never" && <input type="hidden" name="rest" value="on" />}
        <input type="hidden" name="employees" value={sel.join(",")} />
        {step === 1 && step1Error && v.shift && <p className="mr-auto text-sm text-red-600">{step1Error}</p>}
        {step > 1 && <button type="button" onClick={() => setStep(step - 1)} className={ghost}><ArrowLeft className="size-4" /> Back</button>}
        {step < 3 && <button type="button" disabled={step === 1 ? !!step1Error : !sel.length} onClick={() => setStep(step + 1)} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50">Next <ArrowRight className="size-4" /></button>}
        {step === 3 && <SubmitButton pendingText="Saving…">Save</SubmitButton>}
        <button type="button" onClick={onClose} className={ghost}>Cancel</button>
      </ActionForm>
    </Modal>
  );
}

/** The Scheduling toolbar: Apply default shifts, Create, Delete, Duplicate roster, Import. */
export function ScheduleTools({ week, shifts, emps, branches, departments, designations, defaultShiftName, back }: {
  week: string; shifts: Opt[]; emps: SchedEmp[]; branches: Opt[]; departments: Opt[]; designations: Opt[]; defaultShiftName: string; back: string;
}) {
  const [open, setOpen] = useState<null | "create" | "delete" | "dup" | "import" | "default">(null);
  const close = () => setOpen(null);
  const [delWho, setDelWho] = useState<string[]>([]);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen("default")} className={cn(btn, "bg-navy-900 text-white hover:bg-navy-800")}><Wand2 className="size-4" /> Apply default shifts</button>
        <button type="button" onClick={() => setOpen("create")} className={cn(btn, "bg-navy-900 text-white hover:bg-navy-800")}><CalendarPlus className="size-4" /> Create</button>
        <button type="button" onClick={() => setOpen("delete")} className={cn(btn, "bg-red-600 text-white hover:bg-red-700")}><Trash2 className="size-4" /> Delete</button>
        <button type="button" onClick={() => setOpen("dup")} className={cn(btn, "border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100")}><Copy className="size-4" /> Duplicate roster</button>
        <button type="button" onClick={() => setOpen("import")} className={cn(btn, "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100")}><Upload className="size-4" /> Import</button>
      </div>

      {open === "create" && <CreateWizard onClose={close} shifts={shifts} emps={emps} branches={branches} departments={departments} designations={designations} back={back} />}

      {open === "default" && (
        <Modal title="Apply default shifts" onClose={close}>
          <ActionForm action={applyDefaultShifts} onSuccess={close} successHref={back} className="space-y-4">
            <input type="hidden" name="week" value={week} />
            <p className="text-sm text-muted">Everyone who has no shift gets the default one: <b className="text-ink">{defaultShiftName}</b>.</p>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="clear" className="mt-0.5 accent-navy-900" /> Also clear this week&apos;s schedule changes, so everyone is back on their usual shift</label>
            <div className="flex justify-end gap-2"><button type="button" onClick={close} className={ghost}>Cancel</button><SubmitButton>Apply</SubmitButton></div>
          </ActionForm>
        </Modal>
      )}

      {open === "delete" && (
        <Modal title="Delete schedule" onClose={close}>
          <ActionForm action={deleteSchedule} onSuccess={close} successHref={back} className="space-y-4">
            <p className="text-sm text-muted">Removes the scheduled days in this range. Those people go back to their usual shift.</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-muted">From<input type="date" name="from" defaultValue={week} required className="input mt-1 h-9" /></label>
              <label className="text-xs font-medium text-muted">To<input type="date" name="to" required className="input mt-1 h-9" /></label>
            </div>
            <input type="hidden" name="employees" value={delWho.join(",")} />
            <label className="block text-xs font-medium text-muted">Who (none picked = everyone)
              <select multiple value={delWho} onChange={(e) => setDelWho([...e.target.selectedOptions].map((o) => o.value))} className="input mt-1 h-32 py-1">{emps.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.code})</option>)}</select>
            </label>
            <div className="flex justify-end gap-2"><button type="button" onClick={close} className={ghost}>Cancel</button><SubmitButton pendingText="Deleting…">Delete</SubmitButton></div>
          </ActionForm>
        </Modal>
      )}

      {open === "dup" && (
        <Modal title="Duplicate roster" onClose={close}>
          <ActionForm action={duplicateRoster} onSuccess={close} successHref={back} className="space-y-4">
            <label className="block text-xs font-medium text-muted">Copy the week starting<input type="date" name="week" defaultValue={week} required className="input mt-1 h-9" /></label>
            <label className="block text-xs font-medium text-muted">Onto the next
              <select name="weeks" defaultValue="1" className="input mt-1 h-9">{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1} week{i ? "s" : ""}</option>)}</select>
            </label>
            <p className="text-xs text-muted">Days already scheduled in those weeks are replaced.</p>
            <div className="flex justify-end gap-2"><button type="button" onClick={close} className={ghost}>Cancel</button><SubmitButton>Duplicate</SubmitButton></div>
          </ActionForm>
        </Modal>
      )}

      {open === "import" && (
        <Modal title="Import schedule" onClose={close}>
          <ActionForm action={importRoster} onSuccess={close} successHref={back} className="space-y-4">
            <p className="text-sm text-muted">A CSV file (in Excel: Save As → CSV) with three columns: <b className="text-ink">Employee code, Date, Shift</b>. Date like 2026-12-31; Shift is a shift name exactly as in Shifts, or <b className="text-ink">off</b>.</p>
            <pre className="rounded-lg bg-canvas p-2 text-xs">Code,Date,Shift{"\n"}TA127,2026-12-14,{shifts[0]?.name.split(" (")[0] ?? "General"}{"\n"}TA127,2026-12-20,off</pre>
            <input type="file" name="file" accept=".csv,text/csv" required className="block w-full text-sm" />
            <div className="flex justify-end gap-2"><button type="button" onClick={close} className={ghost}>Cancel</button><SubmitButton pendingText="Importing…">Import</SubmitButton></div>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}
