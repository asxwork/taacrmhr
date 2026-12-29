// Numbers for the HR dashboard (ResourceInn layout). Company widgets respect the viewer's attendance scope; the
// "my" widgets (clock in/out, leave summary, attendance summary, check-in trend, my team) are the viewer's own.
import { expectedShiftMin } from "./shift-length";
import { addDays, differenceInCalendarDays, differenceInMonths, differenceInYears, format, setYear, startOfDay, startOfMonth, subDays, subMonths } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { loadAttendance, type DayResult } from "./attendance";
import { memo } from "./memo";
import { createHash } from "node:crypto";
import { balancesFor } from "./leave";

type Row = { name: string; value: number; display: string; href?: string };
const pct = (n: number, total: number) => (total ? `${n} (${Math.round((n / total) * 1000) / 10}%)` : String(n));
function grouped<T>(items: T[], key: (t: T) => string | null | undefined, href?: (k: string, t: T) => string | undefined): Row[] {
  const map = new Map<string, { n: number; first: T }>();
  for (const it of items) {
    const k = key(it) || "Not set";
    const cur = map.get(k);
    map.set(k, { n: (cur?.n ?? 0) + 1, first: cur?.first ?? it });
  }
  return [...map.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => ({ name: k, value: v.n, display: pct(v.n, items.length), href: k === "Not set" ? undefined : href?.(k, v.first) }));
}

/** Next occurrence of a yearly date (birthday, work anniversary) on or after today. */
function nextYearly(d: Date, today: Date) {
  let n = setYear(d, today.getFullYear());
  if (n < today) n = setYear(d, today.getFullYear() + 1);
  return n;
}

export async function companyWidgets(scope: Prisma.EmployeeWhereInput) {
  const now = new Date();
  const today = startOfDay(now);
  // First round: people, the first punch on record and the feed posts, together.
  const [all, firstPunch, posts] = await Promise.all([db.employee.findMany({
    where: scope,
    select: {
      id: true, fullName: true, photo: true, gender: true, dob: true, joiningDate: true, status: true, employmentType: true, leftAt: true, exitType: true,
      lastWorkingDay: true, probationEnd: true, confirmedAt: true, branchId: true, departmentId: true, designationId: true, code: true,
      branch: { select: { name: true, address: true } }, department: { select: { name: true } }, designation: { select: { name: true } },
    },
  }),
  memo("att:firstPunch", 30 * 60_000, () => db.attendancePunch.findFirst({ orderBy: { at: "asc" }, select: { at: true } })),
  db.hrPost.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const staff = await (await import("./hr-staff")).currentStaffIds();
  const active = all.filter((e) => e.status !== "left" && staff.has(e.id));
  const ids = active.map((e) => e.id);

  const kpis = {
    active: active.length,
    separations30: active.filter((e) => e.status === "notice" && e.lastWorkingDay && e.lastWorkingDay <= addDays(today, 30)).length,
    confirmations30: active.filter((e) => e.status === "probation" && e.probationEnd && e.probationEnd <= addDays(today, 30)).length,
    separationsMonth: all.filter((e) => e.leftAt && e.leftAt >= startOfMonth(now)).length,
  };
  // The small "+4" on each card: change against the matching earlier period.
  const within = (d: Date | null, from: Date, to: Date) => !!d && d >= from && d < to;
  const ago30 = subDays(today, 30), lastMonth = subMonths(startOfMonth(now), 1);
  const kpiDelta = {
    active: { value: all.filter((e) => within(e.joiningDate, ago30, addDays(today, 1))).length - all.filter((e) => within(e.leftAt, ago30, addDays(today, 1))).length, hint: "net change in the last 30 days" },
    separations30: { value: kpis.separations30 - all.filter((e) => within(e.leftAt, ago30, today)).length, hint: "vs people who left in the last 30 days" },
    confirmations30: { value: kpis.confirmations30 - all.filter((e) => within(e.confirmedAt, ago30, today)).length, hint: "vs people confirmed in the last 30 days" },
    separationsMonth: { value: kpis.separationsMonth - all.filter((e) => within(e.leftAt, lastMonth, startOfMonth(now))).length, hint: "vs last month" },
  };

  const birthdays = active.filter((e) => e.dob).map((e) => ({ e, on: nextYearly(e.dob!, today) }))
    .filter((x) => differenceInCalendarDays(x.on, today) <= 30).sort((a, b) => +a.on - +b.on).slice(0, 8);
  const anniversaries = active.map((e) => ({ e, on: nextYearly(e.joiningDate, today) }))
    .filter((x) => differenceInCalendarDays(x.on, today) <= 30 && differenceInYears(x.on, x.e.joiningDate) >= 1)
    .sort((a, b) => +a.on - +b.on).slice(0, 8).map((x) => ({ ...x, years: differenceInYears(x.on, x.e.joiningDate) }));
  const joiners = active.filter((e) => e.joiningDate >= subDays(today, 30)).sort((a, b) => +b.joiningDate - +a.joiningDate).slice(0, 8);

  const ageBucket = (e: (typeof active)[number]) => {
    if (!e.dob) return null;
    const a = differenceInYears(now, e.dob);
    return a <= 20 ? "0-20 Years" : a <= 30 ? "21-30 Years" : a <= 40 ? "31-40 Years" : a <= 50 ? "41-50 Years" : a <= 60 ? "51-60 Years" : "60+ Years";
  };
  const serviceBucket = (e: (typeof active)[number]) => {
    const m = differenceInMonths(now, e.joiningDate);
    return m < 6 ? "0-6 Months" : m < 12 ? "6 Months-1 Year" : m < 36 ? "1-3 Year" : m < 60 ? "3-5 Year" : m < 120 ? "5-10 Year" : "10+ Year";
  };
  const typeLabel: Record<string, string> = { permanent: "Permanent", contract: "Contractual", intern: "Intern", consultant: "Consultant" };
  const genderLabel = (g: string | null) => (g === "male" ? "Male" : g === "female" ? "Female" : g ? "Others" : null);
  const exitLabel: Record<string, string> = { resigned: "Resigned", terminated: "Terminated", other: "Other" };

  const headcount = {
    age: grouped(active, ageBucket),
    branch: grouped(active, (e) => e.branch?.name, (_, e) => `/hr/employees?branch=${e.branchId}`),
    department: grouped(active, (e) => e.department?.name, (_, e) => `/hr/employees?dept=${e.departmentId}`),
    designation: grouped(active, (e) => e.designation?.name, (_, e) => `/hr/employees?desig=${e.designationId}`),
    type: grouped(active, (e) => typeLabel[e.employmentType] ?? e.employmentType, (_, e) => `/hr/employees?type=${e.employmentType}`),
    location: grouped(active, (e) => e.branch?.address ?? e.branch?.name, (_, e) => `/hr/employees?branch=${e.branchId}`),
    service: grouped(active, serviceBucket),
    gender: grouped(active, (e) => genderLabel(e.gender), (_, e) => `/hr/employees?gender=${e.gender}`),
    joinersGender: grouped(active.filter((e) => e.joiningDate >= subDays(today, 90)), (e) => genderLabel(e.gender)),
    attrition: grouped(all.filter((e) => e.leftAt && e.leftAt >= subMonths(today, 12)), (e) => exitLabel[e.exitType ?? ""] ?? "Other", () => "/hr/exits?tab=left"),
  };


  // Month-wise absents for the last 12 months and this month's daily report. Past months come from a cache
  // (cleared whenever punches, corrections, leave or holidays change); only the current month is evaluated live.
  // Days before the first punch on record are before attendance tracking began, not absences.
  const monthStart = startOfMonth(now);
  const yearAgo = startOfMonth(subMonths(now, 11));
  const tracked = (d: Date) => (firstPunch && startOfDay(firstPunch.at) > d ? startOfDay(firstPunch.at) : d);
  const months = Array.from({ length: 12 }, (_, i) => startOfMonth(subMonths(now, 11 - i)));
  const scopeKey = createHash("sha1").update(ids.slice().sort().join(",")).digest("hex").slice(0, 16);
  // Second round, together: expenses, the past months (cached), this month (cached 2 minutes) and the posts' people.
  const [expenses, pastAbsents, monthNow, postPeople] = await Promise.all([
  db.expense.groupBy({
    by: ["category"], where: { employeeId: { in: ids }, date: { gte: startOfMonth(now) }, status: { in: ["pending", "approved", "paid"] } },
    _sum: { amount: true }, _count: true,
  }),
  !ids.length || !firstPunch || tracked(yearAgo) >= monthStart ? new Map<string, number>()
    : memo(`att:monthAbsents:${scopeKey}:${format(monthStart, "yyyy-MM")}`, 30 * 60_000, async () => {
      const counts = new Map<string, number>();
      for (const list of (await loadAttendance(ids, tracked(yearAgo), subDays(monthStart, 1))).values())
        for (const d of list) if (d.status === "absent") { const k = format(d.date, "yyyy-MM"); counts.set(k, (counts.get(k) ?? 0) + 1); }
      return counts;
    }),
  // This month in per-day buckets (one pass). Cached briefly; any punch, leave or shift change clears it ("att:").
  memo(`att:monthNow:${scopeKey}:${format(today, "yyyy-MM-dd")}`, 2 * 60_000, async () => {
    const att = ids.length && firstPunch ? await loadAttendance(ids, tracked(monthStart), today) : new Map<string, DayResult[]>();
    const buckets = new Map<string, { presents: number; absents: number; leaves: number }>();
    let currentAbsents = 0;
    for (const list of att.values()) for (const d of list) {
      const k = format(d.date, "yyyy-MM-dd");
      const b = buckets.get(k) ?? { presents: 0, absents: 0, leaves: 0 };
      if (["present", "late", "half", "missing"].includes(d.status)) b.presents++;
      else if (d.status === "absent") { b.absents++; currentAbsents++; }
      else if (d.status === "leave") b.leaves++;
      buckets.set(k, b);
    }
    return { buckets, currentAbsents };
  }),
  db.employee.findMany({ where: { id: { in: posts.map((p) => p.employeeId).filter(Boolean) as string[] } }, select: { id: true, fullName: true, photo: true } }),
  ]);
  const expenseRows: Row[] = expenses.sort((a, b) => (b._sum.amount ?? 0) - (a._sum.amount ?? 0)).map((x) => ({
    name: x.category, value: x._sum.amount ?? 0, display: `PKR ${Math.round(x._sum.amount ?? 0).toLocaleString("en-PK")} · ${x._count}`, href: "/hr/expenses",
  }));
  const { buckets, currentAbsents } = monthNow;
  const monthDays = Array.from({ length: differenceInCalendarDays(today, monthStart) + 1 }, (_, i) => addDays(monthStart, i));
  const monthAbsents = months.map((m) => (+m === +monthStart ? currentAbsents : pastAbsents.get(format(m, "yyyy-MM")) ?? 0));
  const day = (d: Date) => buckets.get(format(d, "yyyy-MM-dd")) ?? { presents: 0, absents: 0, leaves: 0 };
  const monthly = {
    labels: monthDays.map((d) => format(d, "d MMM")),
    presents: monthDays.map((d) => day(d).presents),
    absents: monthDays.map((d) => day(d).absents),
    leaves: monthDays.map((d) => day(d).leaves),
  };


  const postEmployees = new Map(postPeople.map((e) => [e.id, e]));

  return {
    kpis, kpiDelta, birthdays, anniversaries, joiners, headcount, expenseRows,
    monthAbsents: { labels: months.map((m) => format(m, "MMM yyyy")), values: monthAbsents },
    monthly,
    posts: (["accolade", "news", "wisdom"] as const).map((kind) => ({ kind, rows: posts.filter((p) => p.kind === kind).slice(0, 4).map((p) => ({ ...p, employee: p.employeeId ? postEmployees.get(p.employeeId) ?? null : null })) })),
  };
}

export async function myWidgets(userId: string) {
  const emp = await db.employee.findUnique({
    where: { userId },
    select: { id: true, shift: true, branch: { select: { lat: true } }, reports: { where: { status: { not: "left" } }, select: { id: true, fullName: true, photo: true, designation: { select: { name: true } } } } },
  });
  if (!emp) return null;
  const now = new Date();
  const today = startOfDay(now);
  const from = subDays(today, 30);
  const [att, punches, balances, teamAtt, breaks] = await Promise.all([
    loadAttendance([emp.id], from < startOfMonth(now) ? from : startOfMonth(now), today),
    db.attendancePunch.findMany({ where: { employeeId: emp.id, at: { gte: today } }, orderBy: { at: "asc" } }),
    balancesFor(emp.id).catch(() => []),
    emp.reports.length ? loadAttendance(emp.reports.map((r) => r.id), today, today) : new Map<string, DayResult[]>(),
    db.attendanceBreak.findMany({ where: { employeeId: emp.id, start: { gte: today } }, orderBy: { start: "asc" } }),
  ]);
  const openBreak = breaks.find((b) => !b.end);
  const breakMin = breaks.filter((b) => b.end).reduce((s, b) => s + Math.round((+b.end! - +b.start) / 60000), 0);
  const days = att.get(emp.id) ?? [];
  const month = days.filter((d) => d.date >= startOfMonth(now) && d.date <= today);
  const shift = emp.shift;
  const shiftMin = expectedShiftMin(shift as Parameters<typeof expectedShiftMin>[0]);
  const planned = month.filter((d) => !["weekend", "holiday", "leave"].includes(d.status) && d.date < today);
  const expected = planned.length * shiftMin;
  const worked = planned.reduce((s, d) => s + d.workedMin, 0);
  const trend = days.filter((d) => d.date >= from && d.checkIn);

  return {
    employeeId: emp.id, shift, punches, balances, needsLocation: emp.branch?.lat != null,
    onBreakSince: openBreak ? openBreak.start.toISOString() : null, breakMin,
    summary: { shifts: planned.length, expected, worked, short: Math.max(0, expected - worked) },
    trend: { labels: trend.map((d) => format(d.date, "d MMM")), values: trend.map((d) => d.checkIn!.getHours() * 60 + d.checkIn!.getMinutes()) },
    team: emp.reports.map((r) => ({ ...r, today: teamAtt.get(r.id)?.[0] ?? null })),
  };
}
