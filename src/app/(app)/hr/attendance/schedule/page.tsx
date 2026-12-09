import Link from "@/components/link";
import { addDays, addWeeks, format, isSameDay, isToday, parse, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Grid3x3, Home, RefreshCw } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { attendanceEmployeeWhere, defaultShift, isWorkDay } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { saveRoster } from "./actions";
import { PersonAvatar } from "@/components/person-avatar";
import { fileUrl } from "@/lib/files";
import { FilterPanel } from "@/components/reports/filter-panel";
import { ScheduleTools } from "@/components/hr/schedule-tools";

export const metadata = { title: "Scheduling" };

/** Attendance → Scheduling: a weekly roster. Each cell is the usual shift, another shift or a day off; attendance follows it. */
export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ week?: string; branch?: string; department?: string; designation?: string; q?: string; edit?: string }> }) {
  const user = await requirePermission("hr.attendance");
  const sp = await searchParams;
  const picked = sp.week ? parse(sp.week, "yyyy-MM-dd", new Date()) : new Date();
  const monday = startOfWeek(Number.isNaN(picked.getTime()) ? new Date() : picked, { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const canEdit = user.isSuperAdmin || ["all", "branch"].includes(scopeFor(user, "hr.attendance", "edit"));
  const scope = (await attendanceEmployeeWhere(user))!;
  const [employees, shifts, roster, holidays, defShift, branches] = await Promise.all([
    db.employee.findMany({ where: { ...scope, status: { not: "left" } }, select: { id: true, fullName: true, code: true, photo: true, branchId: true, departmentId: true, designationId: true, location: true, gender: true, employmentType: true, department: { select: { name: true } }, designation: { select: { name: true } }, shift: true }, orderBy: { fullName: "asc" } }),
    db.shift.findMany({ orderBy: { name: "asc" } }),
    db.rosterDay.findMany({ where: { date: { gte: monday, lt: addDays(monday, 7) } } }),
    db.holiday.findMany({ where: { date: { gte: monday, lt: addDays(monday, 7) } } }),
    defaultShift(),
    scopeFor(user, "hr.attendance") === "all" ? db.branch.findMany({ where: { active: true }, orderBy: { name: "asc" } }) : [],
  ]);
  const [departments, designations] = await Promise.all([
    db.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.designation.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const all = employees;
  const shown = all.filter((e) => (!sp.branch || e.branchId === sp.branch) && (!sp.department || e.departmentId === sp.department) && (!sp.designation || e.designationId === sp.designation)
    && (!sp.q || `${e.fullName} ${e.code}`.toLowerCase().includes(sp.q.toLowerCase())));
  const editing = canEdit && sp.edit === "1";
  const keepQs = (extra: Record<string, string | undefined>) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries({ week: format(monday, "yyyy-MM-dd"), branch: sp.branch, department: sp.department, designation: sp.designation, q: sp.q, ...extra })) if (v) q.set(k, v); return `/hr/attendance/schedule?${q}`; };
  const len = (a: string, b: string) => { const [h1, m1] = a.split(":").map(Number); const [h2, m2] = b.split(":").map(Number); return ((h2! * 60 + m2!) - (h1! * 60 + m1!) + 1440) % 1440 || 1440; };
  const shiftById = new Map(shifts.map((x) => [x.id, x]));
  /** What one person works on one day: a shift (from the roster or their usual one), a day off, or a holiday. */
  const cell = (e: (typeof all)[number], d: Date) => {
    const r = roster.find((x) => x.employeeId === e.id && isSameDay(x.date, d));
    const hol = holidays.find((h) => isSameDay(h.date, d));
    const usual = e.shift ?? defShift;
    if (r?.off) return { kind: "off" as const, changed: true, min: 0 };
    if (r && (r.shiftId || r.start)) {
      const sh = r.shiftId ? shiftById.get(r.shiftId) : null;
      const a = sh?.start ?? r.start!, b = sh?.end ?? r.end!;
      return { kind: "shift" as const, a, b, changed: true, wfh: r.note === "Work from home", request: r.note === "Approved shift adjustment", min: len(a, b) };
    }
    if (hol) return { kind: "holiday" as const, name: hol.name, changed: false, min: 0 };
    if (!usual || !isWorkDay(usual, d)) return { kind: "off" as const, changed: false, min: 0 };
    return { kind: "shift" as const, a: usual.start, b: usual.end, changed: false, wfh: false, request: false, min: len(usual.start, usual.end) };
  };
  const hm = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
  const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"}`; };
  const wk = (d: Date) => keepQs({ week: format(d, "yyyy-MM-dd") });
  const short = (s: { name: string; start: string; end: string }) => `${s.name} ${s.start}–${s.end}`;

  const filterCount = [sp.branch, sp.department, sp.designation, sp.q].filter(Boolean).length;
  return (
    <>
      <PageHeader title="Scheduling" description="Plan who works which shift each day. Attendance is judged against this; approved shift-adjustment requests appear here by themselves." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {canEdit && <ScheduleTools week={format(monday, "yyyy-MM-dd")} back={keepQs({})} defaultShiftName={defShift ? `${defShift.name} (${defShift.start}–${defShift.end})` : "—"}
          shifts={shifts.map((x) => ({ id: x.id, name: `${x.name} (${x.start}–${x.end})` }))} branches={branches.map((b) => ({ id: b.id, name: b.name }))} departments={departments} designations={designations}
          emps={all.map((e) => ({ id: e.id, name: e.fullName, code: e.code, photo: e.photo ? fileUrl(e.photo, 160) : null, designation: e.designation?.name ?? "", department: e.department?.name ?? "", departmentId: e.departmentId ?? "", branchId: e.branchId ?? "", designationId: e.designationId ?? "", location: e.location ?? "", gender: e.gender ?? "", etype: e.employmentType }))} />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Link href={keepQs({ edit: sp.edit })} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas"><RefreshCw className="size-4" /> Refresh</Link>
          <FilterPanel count={filterCount}>
            <AutoFilterForm className="space-y-3">
              <input type="hidden" name="week" value={format(monday, "yyyy-MM-dd")} />
              {sp.edit && <input type="hidden" name="edit" value={sp.edit} />}
              <label className="block text-xs font-medium text-muted">Employee<input type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Name or code" className="input mt-1 h-9" /></label>
              {branches.length > 1 && <label className="block text-xs font-medium text-muted">Branch<select name="branch" defaultValue={sp.branch ?? ""} className="input mt-1 h-9"><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
              <label className="block text-xs font-medium text-muted">Department<select name="department" defaultValue={sp.department ?? ""} className="input mt-1 h-9"><option value="">All departments</option>{departments.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              <label className="block text-xs font-medium text-muted">Designation<select name="designation" defaultValue={sp.designation ?? ""} className="input mt-1 h-9"><option value="">All designations</option>{designations.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            </AutoFilterForm>
            <Link href={`/hr/attendance/schedule?week=${format(monday, "yyyy-MM-dd")}`} className="mt-4 inline-block text-sm text-muted hover:text-ink">Reset filters</Link>
          </FilterPanel>
        </div>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-violet-500" /> Work from home</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-emerald-500" /> Day off</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-sky-500" /> Changed from usual</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-teal-600" /> Holiday</span>
        <span>{shown.length} of {all.length} people</span>
        {canEdit && <Link href={keepQs({ edit: editing ? undefined : "1" })} className={cn("ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium", editing ? "bg-gold-400 text-ink" : "bg-navy-900 text-white hover:bg-navy-800")}><Grid3x3 className="size-4" /> {editing ? "Done editing cells" : "Edit cells"}</Link>}
      </div>

      <Card className="overflow-hidden">
        {shown.length === 0 ? <EmptyState title="Nobody to schedule" description={filterCount ? "No one matches these filters." : undefined} /> : editing ? (
          <ActionForm action={saveRoster} className="p-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="px-2 py-2">Employee</th>
                    {days.map((d) => {
                      const hol = holidays.find((h) => isSameDay(h.date, d));
                      return <th key={d.toISOString()} className={cn("px-1 py-2 text-center", isToday(d) && "text-navy-900")}>{format(d, "EEE d")}{hol && <span className="block font-normal text-teal-600">{hol.name}</span>}</th>;
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((e) => {
                    const usual = e.shift ?? defShift;
                    return (
                      <tr key={e.id}>
                        <td className="px-2 py-1.5"><span className="font-medium">{e.fullName}</span><span className="block text-xs text-muted">{usual ? short(usual) : "no shift"}</span></td>
                        {days.map((d) => {
                          const ymd = format(d, "yyyy-MM-dd");
                          const r = roster.find((x) => x.employeeId === e.id && isSameDay(x.date, d));
                          const value = r ? (r.off ? "off" : r.shiftId ?? "") : "";
                          const usualOff = usual ? !isWorkDay(usual, d) : false;
                          return (
                            <td key={ymd} className="px-1 py-1.5">
                              <input type="hidden" name={`was:${e.id}:${ymd}`} value={value} />
                              <select name={`c:${e.id}:${ymd}`} defaultValue={value} aria-label={`${e.fullName} ${format(d, "EEE d MMM")}`}
                                className={cn("input h-8 w-full px-1.5 text-xs", value === "off" ? "bg-slate-500/10" : value ? "bg-sky-500/10" : usualOff && "text-muted")}>
                                <option value="">{usualOff ? "Usual (off)" : "Usual"}</option>
                                <option value="off">Day off</option>
                                {shifts.map((x) => <option key={x.id} value={x.id}>{short(x)}</option>)}
                              </select>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4"><SubmitButton>Save schedule</SubmitButton></div>
          </ActionForm>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-64 bg-navy-900 px-2 py-2 text-white">
                    <div className="flex items-center justify-between">
                      <Link href={wk(addWeeks(monday, -1))} aria-label="Previous week" className="rounded-md p-1.5 hover:bg-white/10"><ChevronLeft className="size-5" /></Link>
                      <span className="text-center text-sm font-semibold">{format(monday, "d MMM")} – {format(addDays(monday, 6), "d MMM yy")}</span>
                      <Link href={wk(addWeeks(monday, 1))} aria-label="Next week" className="rounded-md p-1.5 hover:bg-white/10"><ChevronRight className="size-5" /></Link>
                    </div>
                    <Link href={wk(new Date())} className="mt-0.5 block text-center text-[11px] font-normal text-white/70 hover:text-white">This week</Link>
                  </th>
                  {days.map((d) => {
                    const hol = holidays.find((h) => isSameDay(h.date, d));
                    return <th key={d.toISOString()} className={cn("border-l border-line px-2 py-2 text-center text-xs font-semibold", isToday(d) ? "bg-gold-400/20 text-ink" : "bg-canvas text-muted")}>{format(d, "EEE dd")}{hol && <span className="block font-normal text-teal-700">{hol.name}</span>}</th>;
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => {
                  const cells = days.map((d) => cell(e, d));
                  const total = cells.reduce((a, c) => a + c.min, 0);
                  return (
                    <tr key={e.id} className="border-t border-line">
                      <td className="sticky left-0 z-10 bg-surface px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          <PersonAvatar name={e.fullName} photo={e.photo} className="size-9 text-xs" />
                          <span className="min-w-0 flex-1"><Link href={`/hr/employees/${e.id}?tab=policies`} className="block truncate font-medium hover:underline">{e.fullName}</Link><span className="block text-xs text-muted">{e.code}</span></span>
                          <span className="text-xs tabular-nums text-muted" title="Planned this week">{hm(total)}</span>
                        </div>
                      </td>
                      {cells.map((c, i) => (
                        <td key={i} className={cn("border-l border-line p-1.5 text-center", isToday(days[i]!) && "bg-gold-400/5")}>
                          {c.kind === "shift" ? (
                            <span className={cn("block whitespace-nowrap rounded-md border-l-4 bg-surface px-1 py-1.5 text-[10.5px] font-medium tabular-nums shadow-sm ring-1 ring-line", c.wfh ? "border-violet-500" : c.changed ? "border-sky-500" : "border-navy-700")} title={c.request ? "From an approved shift-adjustment request" : undefined}>
                              {c.wfh && <Home className="mr-0.5 inline size-3 text-violet-600" />}{t12(c.a)}–{t12(c.b)}
                            </span>
                          ) : c.kind === "holiday" ? (
                            <span className="inline-block rounded-md bg-teal-600 px-2 py-1 text-[11px] font-medium text-white">Holiday</span>
                          ) : (
                            <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium", c.changed ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-700")}><span className="size-1.5 rounded-full bg-current" /> Day off</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-line bg-canvas">
                  <td className="sticky left-0 z-10 bg-canvas px-3 py-2.5 text-center font-semibold">Planned hours</td>
                  {days.map((d, i) => <td key={i} className="border-l border-line px-2 py-2.5 text-center font-semibold tabular-nums">{hm(shown.reduce((a, e) => a + cell(e, d).min, 0))}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
