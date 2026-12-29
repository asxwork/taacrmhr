// Attendance → Summary → click a person: their timesheet for the month in a side panel (ResourceInn style, cleaner):
// header with score, a legend of day types, and one row per day with in/out against the shift and hours, plus
// actions per day — Edit, View (punches), Relaxation request, Calculate.
import { expectedShiftMin } from "@/lib/shift-length";
import Link from "@/components/link";
import { format, isSameDay } from "date-fns";
import { Calculator, Eye, Hourglass, MapPin, Pencil, Building2, X } from "lucide-react";
import { db } from "@/lib/db";
import { DAY_STATUSES, fmtMinutes } from "@/lib/attendance-shared";
import type { DayResult } from "@/lib/attendance";
import { summarize } from "@/lib/attendance";
import { color } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { DrawerPortal } from "@/components/drawer-portal";
import { TimesheetNav } from "@/components/hr/timesheet-nav";
import { PersonAvatar } from "@/components/person-avatar";
import { ActionForm } from "@/components/action-form";
import { calculateAttendance } from "@/app/(app)/hr/attendance/actions";

type Emp = { id: string; code: string; fullName: string; photo: string | null; location: string | null; department: { name: string } | null; designation: { name: string } | null; branch: { name: string } | null; shift: { name: string; start: string; end: string } | null; joiningDate: Date };

const t12 = (hhmm: string) => format(new Date(`2000-01-01T${hhmm}:00`), "hh:mm a");

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold", color(tone).pill)}>{children}</span>;
}

const TONE_TEXT = { slate: "text-ink", green: "text-emerald-600", amber: "text-amber-600", sky: "text-sky-600", red: "text-red-600", blue: "text-blue-600", violet: "text-violet-600" } as const;

export async function TimesheetDrawer({ emp, days, monthLabel, closeHref, hrefFor, canEdit, day, nav }: {
  emp: Emp; days: DayResult[]; monthLabel: string; closeHref: string;
  /** Links inside the panel: a day's "view", keeping the month and person. */
  hrefFor: (q: Record<string, string | undefined>) => string;
  canEdit: boolean; day?: string;
  /** Previous / next person in the list the timesheet was opened from. */
  nav?: { pos: number; total: number; prevHref: string | null; nextHref: string | null };
}) {
  const sh = emp.shift ?? { name: "Default", start: "09:00", end: "18:00" };
  const shiftMin = expectedShiftMin(sh as Parameters<typeof expectedShiftMin>[0]);
  const sum = summarize(days);
  const due = days.filter((d) => !["weekend", "holiday", "leave", "upcoming"].includes(d.status));
  const expected = due.length * shiftMin;
  const score = expected ? Math.min(100, Math.round((sum.workedMin / expected) * 100)) : 0;
  const ring = score >= 85 ? "text-emerald-500" : score >= 60 ? "text-amber-500" : "text-red-500";
  const rows = [...days].filter((d) => d.status !== "upcoming").reverse();
  const viewDay = day ? days.find((d) => format(d.date, "yyyy-MM-dd") === day) : undefined;
  const punches = viewDay ? await db.attendancePunch.findMany({ where: { employeeId: emp.id, at: { gte: viewDay.date, lt: new Date(+viewDay.date + 86_400_000 + 6 * 3_600_000) } }, orderBy: { at: "asc" }, select: { id: true, at: true, source: true, outside: true, kind: true } }) : [];
  const legend: [string, string, string][] = [["P", "Present", "green"], ["L", "Late", "amber"], ["S", "Short hours", "amber"], ["M", "No check-out", "amber"], ["A", "Absent", "red"], ["HD", "Half day", "violet"], ["LV", "Leave", "blue"], ["–", "Day off", "slate"], ["H", "Holiday", "slate"]];

  return (
    <DrawerPortal>
      <div className="fixed inset-0 z-40 flex justify-end overflow-hidden">
        <Link href={closeHref} scroll={false} aria-label="Close" className="anim-fade absolute inset-0 bg-navy-950/35" />
        <aside role="dialog" aria-modal="true" aria-label={`Timesheet: ${emp.fullName}`} className="anim-slide-right relative flex h-full w-full max-w-6xl flex-col bg-canvas shadow-2xl">
          {/* Header: who, where, and the month's attendance score. */}
          <header className="relative flex flex-wrap items-center gap-5 bg-gradient-to-r from-navy-950 to-navy-800 px-5 py-5 text-white sm:px-8">
            <PersonAvatar name={emp.fullName} photo={emp.photo} className="size-16 bg-white/15 text-lg text-white ring-4 ring-white/20" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-display text-xl font-semibold">{emp.fullName}<span className="rounded-full bg-white/15 px-2 py-0.5 font-sans text-xs font-medium">{emp.code}</span></p>
              <p className="text-sm text-white/75">{[emp.department?.name, emp.designation?.name].filter(Boolean).join(" · ") || "—"}</p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/70">
                {emp.branch && <span className="inline-flex items-center gap-1"><Building2 className="size-3.5" />{emp.branch.name}</span>}
                {emp.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{emp.location}</span>}
                <span>Shift {sh.name} · {t12(sh.start)} – {t12(sh.end)}</span>
                <span>{monthLabel}</span>
              </p>
            </div>
            {nav && nav.total > 1 && <TimesheetNav {...nav} />}
            <div className="flex items-center gap-3 pr-8">
              <div className="relative size-16">
                <svg viewBox="0 0 36 36" className={cn("size-16 -rotate-90", ring)}><circle cx="18" cy="18" r="15.5" fill="none" className="stroke-white/15" strokeWidth="3" /><circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={`${score} 100`} pathLength={100} strokeLinecap="round" /></svg>
                <span className="absolute inset-0 flex items-center justify-center text-sm font-bold">{score}%</span>
              </div>
              <span className="text-xs leading-tight text-white/70">Attendance<br />score</span>
            </div>
            <Link href={closeHref} scroll={false} className="absolute right-3 top-3 rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close"><X className="size-5" /></Link>
          </header>

          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
            {/* Month totals */}
            <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
              {([["Expected", fmtMinutes(expected), "slate"], ["Worked", fmtMinutes(sum.workedMin), "green"], ["Short", fmtMinutes(Math.max(0, expected - sum.workedMin)), "amber"], ["Overtime", fmtMinutes(sum.overtimeMin), "sky"], ["Present", sum.present, "green"], ["Late", sum.late, "amber"], ["Absent", sum.absent, "red"], ["Leave", sum.leave, "blue"], ["Half day", sum.half, "violet"]] as const).map(([k, v, tone]) => (
                <div key={k} className="rounded-xl border border-line bg-surface px-3 py-2"><p className="text-[11px] text-muted">{k}</p><p className={cn("text-base font-semibold tabular-nums", TONE_TEXT[tone])}>{v}</p></div>
              ))}
            </div>

            {/* One day opened with View: the punches behind it. */}
            {viewDay && (
              <div className="mb-4 rounded-xl border border-line bg-surface p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="font-semibold">Attendance view · {format(viewDay.date, "EEE d MMM yyyy")}</p>
                  <Link href={hrefFor({ day: undefined })} scroll={false} className="rounded-md p-1 text-muted hover:bg-canvas" aria-label="Close day"><X className="size-4" /></Link>
                </div>
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  {([["Status", DAY_STATUSES[viewDay.status].label], ["Expected check-in", t12(sh.start)], ["Check-in", viewDay.checkIn ? format(viewDay.checkIn, "d MMM, hh:mm a") : "—"], ["Expected check-out", t12(sh.end)], ["Check-out", viewDay.checkOut ? format(viewDay.checkOut, "d MMM, hh:mm a") : "—"], ["Manually updated", viewDay.overridden ? "Yes" : "No"], ["Worked", fmtMinutes(viewDay.workedMin)], ["Break", fmtMinutes(viewDay.breakMin ?? 0)], ["Note", viewDay.note ?? "—"]] as const).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 border-b border-line/60 pb-1.5"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
                  ))}
                </dl>
                <p className="mb-1.5 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Punches ({punches.length})</p>
                {punches.length ? (
                  <ul className="flex flex-wrap gap-2">{punches.map((p) => <li key={p.id} className="rounded-lg bg-canvas px-2.5 py-1 text-sm tabular-nums">{p.kind && <span className={p.kind === "in" ? "mr-1.5 text-xs font-semibold text-emerald-700" : "mr-1.5 text-xs font-semibold text-sky-700"}>{p.kind === "in" ? "In" : "Out"}</span>}{format(p.at, "hh:mm:ss a")}<span className="ml-1.5 text-xs text-muted">{p.source}{p.outside ? " · outside" : ""}</span></li>)}</ul>
                ) : <p className="text-sm text-muted">No punches on this day.</p>}
              </div>
            )}

            <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted">
              {legend.map(([s, l, tone]) => <span key={s} className="inline-flex items-center gap-1"><span className={cn("inline-flex size-5 items-center justify-center rounded-full text-[9px] font-bold", color(tone).pill)}>{s}</span>{l}</span>)}
            </div>

            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="report-compact w-full text-sm">
                <thead className="border-b border-line bg-canvas/60">
                  <tr>{["Date", "Time slot", "Checked in", "Check-in status", "Checked out", "Check-out status", "Expected", "Worked", "Overtime", "Break", "Actions"].map((h) => <th key={h} className="th whitespace-nowrap">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((d) => {
                    const ymd = format(d.date, "yyyy-MM-dd");
                    const st = DAY_STATUSES[d.status];
                    const work = ["present", "late", "half", "missing"].includes(d.status);
                    const short = work && d.workedMin > 0 && d.workedMin < shiftMin - 15;
                    const isToday = isSameDay(d.date, new Date());
                    return (
                      <tr key={ymd} className={cn("align-top hover:bg-canvas/50", day === ymd && "bg-gold-100/40")}>
                        <td className="td whitespace-nowrap">
                          <span className="block font-medium">{format(d.date, "EEE, d MMM")}</span>
                          <span className="mt-1 flex gap-1">
                            {st.short && <span title={st.label} className={cn("inline-flex size-5 items-center justify-center rounded-full text-[9px] font-bold", color(st.color).pill)}>{st.short}</span>}
                            {short && <span title="Short hours" className={cn("inline-flex size-5 items-center justify-center rounded-full text-[9px] font-bold", color("amber").pill)}>S</span>}
                          </span>
                        </td>
                        <td className="td whitespace-nowrap text-xs text-muted">{work || d.status === "absent" ? sh.name : "—"}</td>
                        <td className="td whitespace-nowrap">{d.checkIn ? format(d.checkIn, "hh:mm a") : "—"}{work && <span className="block text-[11px] italic text-muted">Expected {t12(sh.start)}</span>}</td>
                        <td className="td">{work ? (d.lateMin > 0 ? <Pill tone="amber">Late {d.lateMin}m</Pill> : <Pill tone="green">On time</Pill>) : <Pill tone={st.color}>{st.label}</Pill>}</td>
                        <td className="td whitespace-nowrap">{d.checkOut ? format(d.checkOut, "hh:mm a") : "—"}{work && <span className="block text-[11px] italic text-muted">Expected {t12(sh.end)}</span>}</td>
                        <td className="td">{work ? (d.checkOut ? (d.earlyMin > 0 ? <Pill tone="amber">Early {d.earlyMin}m</Pill> : <Pill tone="green">On time</Pill>) : isToday ? <Pill tone="sky">Still in</Pill> : <Pill tone="red">Missing</Pill>) : <span className="text-muted">—</span>}</td>
                        <td className="td whitespace-nowrap tabular-nums">{work || d.status === "absent" ? fmtMinutes(shiftMin) : "—"}</td>
                        <td className="td whitespace-nowrap tabular-nums font-medium">{fmtMinutes(d.workedMin)}</td>
                        <td className="td whitespace-nowrap tabular-nums">{fmtMinutes(d.overtimeMin)}</td>
                        <td className="td whitespace-nowrap tabular-nums">{fmtMinutes(d.breakMin ?? 0)}</td>
                        <td className="td">
                          <div className="flex items-center gap-1">
                            {canEdit && <Link href={hrefFor({ date: ymd, edit: emp.id })} scroll={false} title="Edit this day" aria-label="Edit" className="grid size-7 place-items-center rounded-full border border-emerald-300 text-emerald-600 hover:bg-emerald-50"><Pencil className="size-3.5" /></Link>}
                            <Link href={hrefFor({ day: ymd })} scroll={false} title="View punches" aria-label="View" className="grid size-7 place-items-center rounded-full border border-line text-navy-800 hover:bg-canvas"><Eye className="size-3.5" /></Link>
                            {(d.lateMin > 0 || d.earlyMin > 0) && <Link href={`/hr/requests/relaxation/new?employee=${emp.id}&date=${ymd}&kind=${d.lateMin > 0 && d.earlyMin > 0 ? "both" : d.lateMin > 0 ? "late" : "early"}&minutes=${d.lateMin + d.earlyMin}`} title="Relaxation request (waive late / early)" aria-label="Relaxation request" className="grid size-7 place-items-center rounded-full border border-red-300 text-red-600 hover:bg-red-50"><Hourglass className="size-3.5" /></Link>}
                            {canEdit && (
                              <ActionForm action={calculateAttendance} className="contents">
                                <input type="hidden" name="from" value={ymd} /><input type="hidden" name="to" value={ymd} /><input type="hidden" name="employee" value={emp.id} />
                                <button type="submit" title="Calculate this day again from machine punches" aria-label="Calculate" className="grid size-7 place-items-center rounded-full border border-sky-300 text-sky-600 hover:bg-sky-50"><Calculator className="size-3.5" /></button>
                              </ActionForm>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!rows.length && <tr><td colSpan={11} className="td py-8 text-center text-muted">No attendance days yet this month.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </aside>
      </div>
    </DrawerPortal>
  );
}
