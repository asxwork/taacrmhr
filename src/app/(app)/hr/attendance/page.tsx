import { expectedShiftMin } from "@/lib/shift-length";
import { AttendanceEditForm } from "@/components/hr/attendance-edit-form";
import Link from "@/components/link";
import { addDays, endOfDay, endOfMonth, format, isSameDay, isSameMonth, parse, startOfDay, startOfMonth, subDays, addMonths, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight, Upload } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission, scopeFor } from "@/lib/permissions";
import { ATTENDANCE_DRILL, DAY_STATUSES, attendanceEmployeeWhere, fmtMinutes, loadAttendance, summarize, type DayResult } from "@/lib/attendance";
import { color } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Drawer, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { Pagination, StatusPill, hrefWith } from "@/components/crm/bits";
import { PersonAvatar } from "@/components/person-avatar";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { importDeviceFile, saveDayOverride, saveDeviceIds } from "./actions";
import { AttTools } from "@/components/hr/att-tools";
import { TimesheetDrawer } from "@/components/hr/timesheet-drawer";
import { formatDistanceToNowStrict } from "date-fns";

export const metadata = { title: "Attendance" };

type SP = { view?: string; date?: string; month?: string; branch?: string; import?: string; edit?: string; status?: string; page?: string; sheet?: string; day?: string;
  /** Timesheet filters: from / to, status, punch source, edited by HR, check-in and check-out time ranges. */
  tf?: string; tt?: string; tst?: string; tsrc?: string; tman?: string; tin1?: string; tin2?: string; tout1?: string; tout2?: string };

/** Monthly register rows per page: a full company on one page made a multi-megabyte page. */
const REGISTER_PAGE = 50;

export default async function AttendancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("hr.attendance");
  const sp = await searchParams;
  const now = new Date();
  const view = sp.view === "month" ? "month" : sp.view === "people" ? "people" : "day";
  const monthly = view !== "day";
  const date = sp.date ? parse(sp.date, "yyyy-MM-dd", now) : startOfDay(now);
  const month = sp.month ? parse(sp.month, "yyyy-MM", now) : now;
  const isAdmin = user.isSuperAdmin || scopeFor(user, "hr.attendance", "edit") === "all";
  const canEdit = can(user, "hr.attendance", "edit");
  const tsKeys = ["tf", "tt", "tst", "tsrc", "tman", "tin1", "tin2", "tout1", "tout2"] as const;
  const tsFilters = Object.fromEntries(tsKeys.map((k) => [k, sp[k] || undefined])) as Record<(typeof tsKeys)[number], string | undefined>;
  const keep = { view: sp.view, date: sp.date, month: sp.month, branch: sp.branch, status: sp.status, sheet: sp.sheet, ...tsFilters };
  // Drill-down from the HR dashboard tiles: only the employees in that category (daily view).
  const drill = ATTENDANCE_DRILL.find((c) => c.key === sp.status);

  const scope = (await attendanceEmployeeWhere(user))!;
  const [employees, branches] = await Promise.all([
    db.employee.findMany({
      where: { ...scope, status: { not: "left" }, id: { in: [...(await (await import("@/lib/hr-staff")).currentStaffIds())] }, ...(sp.branch && { branchId: sp.branch }) },
      include: { designation: true, branch: true, shift: true, department: { select: { name: true } } }, orderBy: { fullName: "asc" },
    }),
    scopeFor(user, "hr.attendance") === "all" ? db.branch.findMany({ where: { active: true }, orderBy: { name: "asc" } }) : [],
  ]);
  const page = Math.max(1, Number(sp.page) || 1);
  const registerRows = monthly ? employees.slice((page - 1) * REGISTER_PAGE, page * REGISTER_PAGE) : employees;
  const ids = registerRows.map((e) => e.id);
  const from = !monthly ? date : startOfMonth(month);
  const to = !monthly ? date : isSameMonth(month, now) ? now : endOfMonth(month);
  const att = ids.length ? await loadAttendance(ids, from, to) : new Map();
  const lastMachine = isAdmin ? await db.attendanceMachine.aggregate({ where: { status: "approved" }, _max: { lastPunchAt: true, lastSeenAt: true } }) : null;
  const lastAt = lastMachine?._max.lastSeenAt ?? lastMachine?._max.lastPunchAt ?? null;
  const lastFetch = lastAt ? formatDistanceToNowStrict(lastAt, { addSuffix: true }) : null;

  const toolbar = (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
        {([["day", "Daily"], ["people", "Summary"], ["month", "Monthly register"]] as const).map(([v, label]) => (
          <Link key={v} href={hrefWith("/hr/attendance", { branch: sp.branch }, { view: v === "day" ? undefined : v })} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", view === v ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{label}</Link>
        ))}
      </div>
      <div className="flex items-center gap-1">
        {!monthly ? (
          <>
            <Link href={hrefWith("/hr/attendance", keep, { date: format(subDays(date, 1), "yyyy-MM-dd") })} className="rounded-md p-2 text-muted hover:bg-canvas" aria-label="Previous day"><ChevronLeft className="size-4" /></Link>
            <span className="min-w-36 text-center text-sm font-medium">{format(date, "EEE d MMM yyyy")}</span>
            {date < startOfDay(now) && <Link href={hrefWith("/hr/attendance", keep, { date: format(addDays(date, 1), "yyyy-MM-dd") })} className="rounded-md p-2 text-muted hover:bg-canvas" aria-label="Next day"><ChevronRight className="size-4" /></Link>}
          </>
        ) : (
          <>
            <Link href={hrefWith("/hr/attendance", keep, { month: format(subMonths(month, 1), "yyyy-MM") })} className="rounded-md p-2 text-muted hover:bg-canvas" aria-label="Previous month"><ChevronLeft className="size-4" /></Link>
            <span className="min-w-28 text-center text-sm font-medium">{format(month, "MMMM yyyy")}</span>
            {!isSameMonth(month, now) && <Link href={hrefWith("/hr/attendance", keep, { month: format(addMonths(month, 1), "yyyy-MM") })} className="rounded-md p-2 text-muted hover:bg-canvas" aria-label="Next month"><ChevronRight className="size-4" /></Link>}
          </>
        )}
      </div>
      {isAdmin && (
        <div className="ml-auto">
          <AttTools from={format(from, "yyyy-MM-dd")} to={format(to, "yyyy-MM-dd")} employees={employees.map((e) => ({ id: e.id, name: `${e.fullName} · ${e.code}` }))} lastFetch={lastFetch} />
        </div>
      )}
      {branches.length > 1 && (
        <AutoFilterForm className="flex gap-2">
          {sp.view && <input type="hidden" name="view" value={sp.view} />}
          {sp.date && <input type="hidden" name="date" value={sp.date} />}
          {sp.month && <input type="hidden" name="month" value={sp.month} />}
          <select name="branch" defaultValue={sp.branch ?? ""} className="input w-40 shrink-0" aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </AutoFilterForm>
      )}
    </div>
  );

  let body: React.ReactNode;
  if (!employees.length) body = <Card><EmptyState title="No employees in your view" /></Card>;
  else if (view === "people") {
    // One card per person for the month: attendance score, worked vs expected time, and the day counts.
    const shiftMin = (e: (typeof employees)[number]) => {
      return expectedShiftMin((e.shift ?? { start: "09:00", end: "18:00" }) as Parameters<typeof expectedShiftMin>[0]);
    };
    body = (
      <>
        <div className="space-y-3">
          {registerRows.map((e) => {
            const days = (att.get(e.id) ?? []) as DayResult[];
            const sum = summarize(days);
            const exempt = days.some((d) => d.exempt);
            const due = days.filter((d) => !["weekend", "holiday", "leave", "upcoming"].includes(d.status)).length;
            // Attendance-exempt people aren't tracked (like ResourceInn): nothing expected of them.
            const expected = exempt ? 0 : due * shiftMin(e);
            // Worked = time in the office between check-in and check-out, like ResourceInn (fixed shifts' "inside the shift" hours
            // are what the day status uses; the summary shows the real time).
            const worked = days.reduce((a, d) => a + (d.stayMin ?? d.workedMin), 0);
            const short = Math.max(0, expected - worked);
            // Same as ResourceInn: the share of expected time actually worked.
            const score = expected ? Math.min(100, Math.round((worked / expected) * 100)) : 0;
            const workedPct = expected ? Math.min(100, (worked / expected) * 100) : 0;
            const ring = score >= 85 ? "text-emerald-500" : score >= 60 ? "text-amber-500" : "text-red-500";
            return (
              <Card key={e.id} className="flex flex-wrap items-center gap-4 p-4 transition hover:shadow-md">
                <Link href={hrefWith("/hr/attendance", keep, { sheet: e.id })} scroll={false} className="relative shrink-0" title={`Open timesheet · attendance score ${score}%`}>
                  <svg viewBox="0 0 36 36" className={cn("size-14 -rotate-90", ring)}><circle cx="18" cy="18" r="16" fill="none" className="stroke-black/10" strokeWidth="3" /><circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={`${score} 100`} pathLength={100} strokeLinecap="round" /></svg>
                  <span className="absolute inset-1.5"><PersonAvatar name={e.fullName} photo={e.photo} className="size-11 text-xs" /></span>
                  <span className={cn("absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-surface px-1.5 text-[10px] font-bold shadow", ring)}>{score}%</span>
                </Link>
                <div className="min-w-60 flex-1">
                  <p className="text-sm"><Link href={hrefWith("/hr/attendance", keep, { sheet: e.id })} scroll={false} className="font-semibold hover:underline">{e.fullName}</Link> <span className="text-muted">· {e.code}{e.designation ? ` · ${e.designation.name}` : ""}</span></p>
                  <div className="my-2 h-2 overflow-hidden rounded-full bg-amber-200/60"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${workedPct}%` }} /></div>
                  <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted">
                    {(() => {
                      // The shift behind "Expected" and late/early: a shift over 13 hours is almost always an AM/PM slip (7:00 saved instead of 19:00).
                      const sh = e.shift ?? { start: "09:00", end: "18:00", name: "Default" };
                      const long = shiftMin(e) > 13 * 60 && (sh as { mode?: string | null }).mode !== "flexible";
                      return <Link href="/hr/attendance/shifts" className={cn("hover:underline", long && "rounded bg-amber-100 px-1.5 font-medium text-amber-800")} title={long ? "This shift is longer than 13 hours. Check the end time (AM/PM) in Shifts." : "Shift used for expected time, late and early"}>Shift <b className={long ? "" : "text-ink"}>{sh.start}–{sh.end}</b>{long ? ` · ${Math.round(shiftMin(e) / 60)}h, check AM/PM` : ""}</Link>;
                    })()}
                    {exempt ? <span className="rounded bg-amber-50 px-1.5 font-medium text-amber-800">Attendance exempt</span> : <span>Expected <b className="text-ink">{fmtMinutes(expected)}</b></span>}
                    <span><span className="mr-1 inline-block size-2 rounded-full bg-emerald-500" />Worked <b className="text-ink">{fmtMinutes(worked)}</b></span>
                    <span><span className="mr-1 inline-block size-2 rounded-full bg-amber-400" />Short <b className="text-ink">{fmtMinutes(short)}</b></span>
                    <span><span className="mr-1 inline-block size-2 rounded-full bg-sky-500" />Overtime <b className="text-ink">{fmtMinutes(sum.overtimeMin)}</b></span>
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center sm:grid-cols-6">
                  {/* Like ResourceInn: a day with a missing check-in / check-out still counts as present, and is also shown on its own. */}
                  {([["Present", sum.present + sum.missing, "bg-emerald-50 text-emerald-700"], ["Missing punch", sum.missing, "bg-orange-50 text-orange-700"], ["Absent", sum.absent, "bg-red-50 text-red-700"], ["Leave", sum.leave, "bg-sky-50 text-sky-700"], ["Late", sum.late, "bg-amber-50 text-amber-700"], ["Half day", sum.half, "bg-violet-50 text-violet-700"]] as const).map(([k, v, c]) => (
                    <span key={k} className={cn("min-w-16 rounded-lg px-2 py-1.5", c)}><span className="block text-lg font-semibold tabular-nums leading-none">{v}</span><span className="mt-1 block text-[10px]">{k}</span></span>
                  ))}
                </div>
                <Link href={hrefWith("/hr/attendance", keep, { sheet: e.id })} scroll={false} className="rounded-full p-2 text-muted hover:bg-canvas hover:text-ink" aria-label={`Open ${e.fullName}'s timesheet`} title="Timesheet"><ChevronRight className="size-5" /></Link>
              </Card>
            );
          })}
        </div>
        {employees.length > REGISTER_PAGE && <Pagination base="/hr/attendance" sp={keep} page={page} pageSize={REGISTER_PAGE} total={employees.length} />}
      </>
    );
  } else if (view === "day") {
    const all = employees.map((e) => ({ e, d: (att.get(e.id) ?? [])[0] }));
    const s = summarize(all.map((r) => r.d).filter(Boolean));
    const rows = drill ? all.filter((r) => r.d && drill.test(r.d)) : all;
    body = (
      <>
        <div className="mb-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
          {([["Present", s.present, "green"], ["Late", s.late, "amber"], ["Half day", s.half, "violet"], ["Absent", s.absent, "red"], ["On leave", s.leave, "blue"], ["No check-out", s.missing, "amber"]] as const).map(([label, v, c]) => (
            <Card key={label} className="p-3">
              <p className="flex items-center gap-1.5 text-xs text-muted"><span className={cn("size-2 rounded-full", color(c).dot)} />{label}</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{v}</p>
            </Card>
          ))}
        </div>
        {drill && (
          <p className="mb-3 flex items-center gap-2 text-sm">
            Showing <b className="font-medium">{drill.label}</b> · {rows.length} of {all.length}
            <Link href={hrefWith("/hr/attendance", { ...keep, status: undefined }, {})} className="text-muted underline hover:text-ink">Show everyone</Link>
          </p>
        )}
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line">
                <tr>{["Employee", "Status", "In", "Out", "Worked", "Late", "Overtime"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ e, d }) => {
                  const st = d ? DAY_STATUSES[d.status as keyof typeof DAY_STATUSES] : null;
                  return (
                    <tr key={e.id} className="hover:bg-canvas/60">
                      <td className="td">
                        <Link href={canEdit ? hrefWith("/hr/attendance", keep, { edit: e.id }) : `/hr/employees/${e.id}`} scroll={false} className="flex items-center gap-3">
                          <PersonAvatar name={e.fullName} photo={e.photo} />
                          <span><span className="block whitespace-nowrap font-medium">{e.fullName}</span><span className="block text-xs text-muted">{e.designation?.name ?? e.code}</span></span>
                        </Link>
                      </td>
                      <td className="td">{st ? <StatusPill name={st.label} colorName={st.color} /> : <span className="text-muted">Not joined</span>}{d?.note && <span className="block text-xs text-muted">{d.note}</span>}</td>
                      <td className="td tabular-nums">{d?.checkIn ? format(d.checkIn, "h:mm a") : "—"}</td>
                      <td className="td tabular-nums">{d?.checkOut ? format(d.checkOut, "h:mm a") : "—"}</td>
                      <td className="td tabular-nums">{fmtMinutes(d?.workedMin ?? 0)}{d?.stayMin && d.stayMin - d.workedMin >= 5 ? <span className="block text-[11px] text-muted" title="Fixed shift: only hours inside the shift count">{fmtMinutes(d.stayMin)} in office</span> : null}</td>
                      <td className={cn("td tabular-nums", d?.lateMin && "text-amber-700")}>{d?.lateMin ? `${d.lateMin}m` : "—"}</td>
                      <td className="td tabular-nums">{fmtMinutes(d?.overtimeMin ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </>
    );
  } else {
    const days = Array.from({ length: endOfMonth(month).getDate() }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1));
    const off = (d: Date) => d.getDay() === 0;
    const isToday = (d: Date) => isSameDay(d, now);
    // Minimal register: a small dot per day (absent and leave spelled with one letter), weekends shaded, today marked.
    const mark = (status: string) => {
      const st = DAY_STATUSES[status as keyof typeof DAY_STATUSES];
      if (!st || !st.short || st.short === "–") return null;
      if (status === "absent") return <span className="text-[11px] font-semibold text-red-600">A</span>;
      if (status === "leave") return <span className="text-[11px] font-semibold text-sky-600">L</span>;
      if (status === "holiday") return <span className="text-[11px] text-muted">H</span>;
      if (status === "weekend") return null;
      return <span className={cn("inline-block size-2 rounded-full", color(st.color).dot)} />;
    };
    body = (
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2.5 text-xs text-muted">
          <span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", color(DAY_STATUSES.present.color).dot)} /> Present</span>
          <span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", color(DAY_STATUSES.late.color).dot)} /> Late</span>
          <span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", color(DAY_STATUSES.half.color).dot)} /> Half day</span>
          <span><b className="text-red-600">A</b> Absent</span><span><b className="text-sky-600">L</b> Leave</span><span>H Holiday</span>
          <span className="ml-auto">Click a day to change it</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="sticky left-0 z-[2] min-w-44 bg-surface px-4 py-2 text-left text-[11px] font-medium">Employee</th>
                {days.map((d) => <th key={d.getDate()} className={cn("w-7 px-0 py-2 text-center text-[11px] font-medium tabular-nums", off(d) && "bg-canvas/70", isToday(d) && "text-navy-900")}><span className={cn(isToday(d) && "rounded-full bg-navy-900 px-1.5 py-0.5 text-white")}>{d.getDate()}</span></th>)}
                {["Present", "Late", "Absent", "Leave", "Hours"].map((h) => <th key={h} className="px-2.5 py-2 text-right text-[11px] font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {registerRows.map((e) => {
                const list: DayResult[] = att.get(e.id) ?? [];
                const byDay = new Map(list.map((x) => [x.date.getDate(), x]));
                const s = summarize(list);
                return (
                  <tr key={e.id} className="border-b border-line/60 hover:bg-canvas/40">
                    <td className="sticky left-0 z-[1] whitespace-nowrap bg-surface px-4 py-2 text-sm"><Link href={`/hr/employees/${e.id}`} className="hover:underline">{e.fullName}</Link></td>
                    {days.map((d) => {
                      const r = byDay.get(d.getDate());
                      const m = r ? mark(r.status) : null;
                      const tip = r ? `${format(d, "d MMM")}: ${DAY_STATUSES[r.status as keyof typeof DAY_STATUSES]?.label ?? r.status}${r.checkIn ? ` ${format(r.checkIn, "HH:mm")}` : ""}${r.checkOut ? `–${format(r.checkOut, "HH:mm")}` : ""}` : format(d, "d MMM");
                      return (
                        <td key={d.getDate()} className={cn("h-9 p-0 text-center", off(d) && "bg-canvas/70")}>
                          {canEdit && d <= now
                            ? <Link href={hrefWith("/hr/attendance", keep, { date: format(d, "yyyy-MM-dd"), edit: e.id })} scroll={false} title={tip} className="flex h-9 w-full items-center justify-center hover:bg-navy-900/[0.06]">{m}</Link>
                            : <span title={tip} className="flex h-9 items-center justify-center">{m}</span>}
                        </td>
                      );
                    })}
                    <td className="px-2.5 text-right tabular-nums">{s.present}</td>
                    <td className={cn("px-2.5 text-right tabular-nums", s.late ? "text-amber-700" : "text-muted")}>{s.late}</td>
                    <td className={cn("px-2.5 text-right tabular-nums", s.absent ? "font-medium text-red-600" : "text-muted")}>{s.absent}</td>
                    <td className="px-2.5 text-right tabular-nums text-muted">{s.leave}</td>
                    <td className="whitespace-nowrap px-2.5 text-right tabular-nums">{Math.round(s.workedMin / 60)}h</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination base="/hr/attendance" sp={keep} page={page} pageSize={REGISTER_PAGE} total={employees.length} />
      </Card>
    );
  }

  // Edit drawer for one employee/day
  const editEmp = sp.edit && canEdit ? employees.find((e) => e.id === sp.edit) : null;
  const editDay = editEmp ? (await loadAttendance([editEmp.id], date, date)).get(editEmp.id)?.[0] : null;
  const punches = editEmp ? await db.attendancePunch.findMany({ where: { employeeId: editEmp.id, at: { gte: date, lt: new Date(+addDays(date, 1) + 6 * 3_600_000) } }, orderBy: { at: "asc" } }) : [];
  const closeHref = hrefWith("/hr/attendance", keep, {});

  // Summary → a person: their timesheet for the month.
  const sheetEmp = sp.sheet ? employees.find((e) => e.id === sp.sheet) : null;
  // The timesheet's own From / To (up to 3 months) replace the month when set.
  const ymdOk = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? startOfDay(parse(v, "yyyy-MM-dd", now)) : null);
  const customFrom = ymdOk(tsFilters.tf), customTo = ymdOk(tsFilters.tt);
  const custom = !!(customFrom || customTo);
  let sheetMonth = customFrom ?? startOfMonth(month);
  let sheetTo = customTo ? (isSameDay(customTo, now) || customTo > now ? now : endOfDay(customTo)) : isSameMonth(month, now) ? now : endOfMonth(month);
  if (sheetTo < sheetMonth) [sheetMonth, sheetTo] = [startOfDay(sheetTo), endOfDay(sheetMonth)];
  if (+sheetTo - +sheetMonth > 93 * 86_400_000) sheetTo = endOfDay(addDays(sheetMonth, 92));
  const sheetDays = sheetEmp ? (!custom && view === "people" && att.has(sheetEmp.id) ? att.get(sheetEmp.id) : (await loadAttendance([sheetEmp.id], sheetMonth, sheetTo)).get(sheetEmp.id)) ?? [] : [];
  const sheetLabel = custom ? `${format(sheetMonth, "d MMM")} – ${format(sheetTo, "d MMM yyyy")}` : format(sheetMonth, "MMMM yyyy");

  // Previous / next person: the people in the list on screen, in the same order.
  const navIds = sheetEmp ? (view === "day" && drill ? employees.filter((e) => { const d = (att.get(e.id) ?? [])[0]; return d && drill.test(d); }) : employees).map((e) => e.id) : [];
  const navAt = sheetEmp ? navIds.indexOf(sheetEmp.id) : -1;
  const sheetHref = (id?: string) => (id ? hrefWith("/hr/attendance", { ...keep, day: undefined }, { sheet: id }) : null);
  const sheetNav = navAt >= 0 ? { pos: navAt + 1, total: navIds.length, prevHref: sheetHref(navIds[navAt - 1]), nextHref: sheetHref(navIds[navAt + 1]) } : undefined;

  const importData = sp.import && isAdmin ? await db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, fullName: true, code: true, deviceUserId: true }, orderBy: { fullName: "asc" } }) : null;

  return (
    <>
      <PageHeader
        title="Attendance"
        description="From web check-ins, ZKTeco imports and approved corrections."
        actions={isAdmin && <LinkButton href={hrefWith("/hr/attendance", keep, { import: "1" })} variant="secondary" scroll={false}><Upload className="size-4" /> Import from device</LinkButton>}
      />
      {toolbar}
      {body}

      {sheetEmp && !editEmp && (
        <TimesheetDrawer emp={sheetEmp} days={sheetDays as DayResult[]} monthLabel={sheetLabel} closeHref={hrefWith("/hr/attendance", keep, { sheet: undefined, ...Object.fromEntries(tsKeys.map((k) => [k, undefined])) })}
          hrefFor={(q) => hrefWith("/hr/attendance", { ...keep, sheet: sheetEmp.id }, q)} canEdit={canEdit} day={sp.day} nav={sheetNav}
          filters={tsFilters} range={{ from: format(sheetMonth, "yyyy-MM-dd"), to: format(sheetTo, "yyyy-MM-dd") }}
          formKeep={{ view: sp.view, date: sp.date, month: sp.month, branch: sp.branch, status: sp.status, sheet: sheetEmp.id }} />
      )}
      {editEmp && (
        <Drawer title={`${editEmp.fullName} · ${format(date, "EEE d MMM")}`} closeHref={closeHref} width="max-w-md">
          {sp.sheet === editEmp.id && (
            <Link href={closeHref} scroll={false} className="mb-4 inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm text-muted hover:bg-canvas hover:text-ink"><ChevronLeft className="size-4" /> Back to {editEmp.fullName.split(" ")[0]}&apos;s timesheet</Link>
          )}
          <div className="mb-5 grid grid-cols-3 gap-2 rounded-xl bg-canvas/70 p-3 text-center">
            <div><p className="text-[11px] uppercase tracking-wide text-muted">Status</p><div className="mt-1">{editDay ? <StatusPill name={DAY_STATUSES[editDay.status].label} colorName={DAY_STATUSES[editDay.status].color} /> : "—"}</div>{editDay?.overridden && <p className="mt-0.5 text-[10px] text-muted">set by HR</p>}</div>
            <div><p className="text-[11px] uppercase tracking-wide text-muted">Check-in</p><p className="mt-1 text-lg font-semibold tabular-nums">{editDay?.checkIn ? format(editDay.checkIn, "h:mm a") : "—"}</p></div>
            <div><p className="text-[11px] uppercase tracking-wide text-muted">Check-out</p><p className="mt-1 text-lg font-semibold tabular-nums">{editDay?.checkOut ? format(editDay.checkOut, "h:mm a") : "—"}</p>{editDay?.checkOut && !isSameDay(editDay.checkOut, date) && <p className="text-[10px] text-muted">next day</p>}</div>
          </div>
          <div className="mb-5">
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Punches</p>
            {punches.length === 0 ? <p className="text-sm text-muted">No punches on the machine or the web.</p> : (
              <div className="flex flex-wrap gap-1.5">{punches.map((p) => <span key={p.id} className="rounded-full border border-line px-2.5 py-1 text-xs tabular-nums" title={p.source}>{format(p.at, "h:mm a")}<span className="text-muted"> · {p.source}{p.outside ? " · outside" : ""}</span></span>)}</div>
            )}
          </div>
          <AttendanceEditForm action={saveDayOverride} employeeId={editEmp.id} date={format(date, "yyyy-MM-dd")}
            checkIn={editDay?.checkIn ? format(editDay.checkIn, "HH:mm") : ""} checkOut={editDay?.checkOut ? format(editDay.checkOut, "HH:mm") : ""}
            checkInDate={editDay?.checkIn ? format(editDay.checkIn, "yyyy-MM-dd") : undefined} checkOutDate={editDay?.checkOut ? format(editDay.checkOut, "yyyy-MM-dd") : undefined}
            status={editDay?.overridden ? editDay.status : "auto"} note={editDay?.note ?? ""}
            statuses={(["present", "half", "absent", "leave", "holiday", "weekend"] as const).map((s) => [s, DAY_STATUSES[s].label])} />
        </Drawer>
      )}

      {importData && (
        <Drawer title="Import from ZKTeco K40" closeHref={closeHref} width="max-w-xl">
          <div className="space-y-6">
            <section>
              <p className="mb-3 text-sm text-muted">
                On the device: <b className="text-ink">Menu → USB Manager → Download → Attendance</b> — then upload the <code className="rounded bg-canvas px-1">attlog.dat</code> file here. CSV/TXT exports from ZKTime also work. Already-imported punches are skipped, so you can upload the full log every time.
              </p>
              <ActionForm action={importDeviceFile} className="space-y-3">
                <input name="file" type="file" required accept=".dat,.txt,.csv,text/plain,text/csv" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white" />
                <SubmitButton pendingText="Importing…">Import punches</SubmitButton>
              </ActionForm>
            </section>
            <section>
              <h3 className="mb-1 text-sm font-medium">Device IDs</h3>
              <p className="mb-3 text-xs text-muted">The number each person is enrolled as on the device (User ID / AC-No).</p>
              <ActionForm action={saveDeviceIds} className="space-y-2">
                {importData.map((e) => (
                  <label key={e.id} className="flex items-center gap-3 text-sm">
                    <span className="flex-1">{e.fullName} <span className="text-xs text-muted">{e.code}</span></span>
                    <input name={`dev:${e.id}`} defaultValue={e.deviceUserId ?? ""} inputMode="numeric" className="input w-24" aria-label={`Device ID for ${e.fullName}`} />
                  </label>
                ))}
                <SubmitButton variant="secondary">Save device IDs</SubmitButton>
              </ActionForm>
            </section>
          </div>
        </Drawer>
      )}
    </>
  );
}
