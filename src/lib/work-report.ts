import { format } from "date-fns";
import { db } from "./db";
import { outcome } from "./calls";
import { teamUserIds } from "./permissions";
import { DEFAULT_TEMPLATES, pickTemplate, type ReportTemplate, type Totals } from "./report-templates";

/** A Karachi day "yyyy-MM-dd" as UTC bounds. */
export function pkDayRange(date: string) {
  const start = new Date(`${date}T00:00:00+05:00`);
  return { start, end: new Date(+start + 86_400_000) };
}
export const GAP_MIN = 90;
export const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);
export type ReportFile = { path: string; name: string; kind: "photo" | "voice" };
export type ReportAnswer = { q: string; a: string };
export const parseJson = <T,>(s: string | null | undefined, fallback: T): T => { try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } };

/** Each department's own questions on the daily report ("all" = asked of everyone). Settings → kept in one row. */
export const QUESTIONS_KEY = "workreport.questions";
export async function allQuestions(): Promise<Record<string, string[]>> {
  return parseJson((await db.setting.findUnique({ where: { key: QUESTIONS_KEY } }))?.value, {} as Record<string, string[]>);
}
export async function questionsFor(userId: string) {
  const [all, emp] = await Promise.all([allQuestions(), db.employee.findUnique({ where: { userId }, select: { departmentId: true } })]);
  return [...(all.all ?? []), ...((emp?.departmentId && all[emp.departmentId]) || [])];
}
/** The daily report templates (Day reports → Report templates); the built-in ones until Super Admin saves their own. */
export const TEMPLATES_KEY = "workreport.templates";
export async function reportTemplates(): Promise<ReportTemplate[]> {
  const rows = await db.setting.findMany({ where: { key: { in: [TEMPLATES_KEY, `${TEMPLATES_KEY}.seen`] } } });
  const saved = parseJson<ReportTemplate[] | null>(rows.find((r) => r.key === TEMPLATES_KEY)?.value, null);
  if (!saved?.length) return DEFAULT_TEMPLATES;
  // New ready-made layouts (Calling, HR, Admin, Finance, Team lead) appear once in a saved list, before "Everyone else";
  // one that was deleted on purpose stays deleted (the save remembers every id it has seen).
  const seen = new Set(parseJson<string[]>(rows.find((r) => r.key === `${TEMPLATES_KEY}.seen`)?.value, []));
  const add = DEFAULT_TEMPLATES.filter((d) => !saved.some((s) => s.id === d.id) && !seen.has(d.id));
  if (!add.length) return saved;
  const gi = saved.findIndex((s) => s.id === "general");
  return gi >= 0 ? [...saved.slice(0, gi), ...add, ...saved.slice(gi)] : [...saved, ...add];
}
export async function templateFor(userId: string) {
  const [list, emp] = await Promise.all([reportTemplates(), db.employee.findUnique({ where: { userId }, select: { departmentId: true, designationId: true, department: { select: { name: true } }, designation: { select: { name: true } } } })]);
  return pickTemplate(list, { userId, departmentId: emp?.departmentId, designationId: emp?.designationId, department: emp?.department?.name, designation: emp?.designation?.name });
}
/** The day's numbers keyed the way templates ask for them. */
export function templateTotals(t: Awaited<ReturnType<typeof dayTimeline>>["totals"]): Totals {
  return { arrival: t.checkIn, departure: t.checkOut, calls: t.calls, reached: t.reached, whatsapp: t.whatsapp, leadsAssigned: t.leadsAssigned, leadsConnected: t.leadsConnected, prospective: t.prospective, visits: t.visits, meetings: t.meetings, followups: t.done, leadsAdded: t.leads, deals: t.deals, tasksDone: t.tasksDone };
}
export const pkToday = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

export type TimelineItem = { at: Date; kind: "in" | "out" | "call" | "stage" | "task" | "visit" | "lead" | "deal" | "money" | "other" | "gap"; text: string; href?: string };

/**
 * Everything one person did in AMS on a day, with the exact time: check-in / out, calls and their result, leads moved,
 * follow-ups and visits done, leads added, deals closed, finance entries, and other changes from the audit log.
 */
export async function dayTimeline(userId: string, date: string) {
  const { start, end } = pkDayRange(date);
  const when = { gte: start, lt: end };
  const emp = await db.employee.findUnique({ where: { userId }, select: { id: true } });
  const [punches, calls, events, acts, leads, deals, money, audit] = await Promise.all([
    emp ? db.attendancePunch.findMany({ where: { employeeId: emp.id, at: when }, orderBy: { at: "asc" }, select: { at: true, source: true } }) : [],
    db.callLog.findMany({ where: { agentId: userId, startedAt: when }, orderBy: { startedAt: "asc" }, select: { startedAt: true, phone: true, outcome: true, durationSec: true, channel: true, target: { select: { name: true, leadId: true } } } }).catch(() => []),
    db.leadEvent.findMany({ where: { byId: userId, at: when, kind: { in: ["stage", "assign"] } }, orderBy: { at: "asc" } }),
    db.activity.findMany({ where: { ownerId: userId, doneAt: when, type: { not: "system" } }, orderBy: { doneAt: "asc" }, select: { doneAt: true, type: true, subject: true, leadId: true, lead: { select: { name: true } } } }),
    db.lead.findMany({ where: { createdById: userId, createdAt: when }, select: { id: true, name: true, createdAt: true } }),
    db.deal.findMany({ where: { ownerId: userId, closedAt: when, stage: { kind: "won" } }, select: { id: true, title: true, value: true, closedAt: true } }),
    db.finEntry.findMany({ where: { createdById: userId, createdAt: when }, select: { id: true, kind: true, amount: true, description: true, createdAt: true } }),
    db.auditLog.findMany({ where: { userId, createdAt: when, NOT: { entity: { in: ["lead", "activity", "callLog", "finEntry", "session", "user"] } }, action: { notIn: ["login", "logout", "play", "download", "view_as", "act_as"] } }, orderBy: { createdAt: "asc" }, take: 60, select: { createdAt: true, summary: true } }),
  ]);
  // Leads given to this person today (by anyone, or by the system's auto-assign).
  const assignedToMe = await db.leadEvent.count({ where: { toId: userId, kind: "assign", at: when } }).catch(() => 0);
  const leadIds = [...new Set(events.map((e) => e.leadId))];
  const leadNames = new Map((await db.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
  const items: TimelineItem[] = [
    ...punches.map((p, i) => ({ at: p.at, kind: (i === 0 ? "in" : i === punches.length - 1 ? "out" : "other") as TimelineItem["kind"], text: i === 0 ? `Checked in (${p.source})` : i === punches.length - 1 ? `Checked out (${p.source})` : `Punch (${p.source})` })),
    ...calls.map((c) => ({ at: c.startedAt, kind: "call" as const, href: c.target?.leadId ? `/crm/leads/${c.target.leadId}` : undefined, text: `${c.channel === "whatsapp" ? "WhatsApp to" : "Called"} ${c.target?.name ?? c.phone} — ${outcome(c.outcome)?.label ?? c.outcome}${c.durationSec ? ` (${Math.max(1, Math.round(c.durationSec / 60))} min)` : ""}` })),
    ...events.map((e) => ({ at: e.at, kind: "stage" as const, href: `/crm/leads/${e.leadId}`, text: e.kind === "assign" ? `Gave ${leadNames.get(e.leadId) ?? "a lead"} to ${e.toName ?? "someone"}` : `Moved ${leadNames.get(e.leadId) ?? "a lead"} ${e.fromName ? `from ${e.fromName} ` : ""}to ${e.toName ?? "a new stage"}` })),
    ...acts.map((a) => ({ at: a.doneAt!, kind: (a.type === "visit" ? "visit" : "task") as TimelineItem["kind"], href: a.leadId ? `/crm/leads/${a.leadId}` : undefined, text: `${a.type === "visit" ? "Site visit" : a.type === "call" ? "Call logged" : a.type === "meeting" ? "Meeting" : "Done"}: ${a.subject}${a.lead ? ` · ${a.lead.name}` : ""}` })),
    ...leads.map((l) => ({ at: l.createdAt, kind: "lead" as const, href: `/crm/leads/${l.id}`, text: `Added lead ${l.name}` })),
    ...deals.map((d) => ({ at: d.closedAt!, kind: "deal" as const, href: `/crm/deals/${d.id}`, text: `Closed deal ${d.title}${d.value ? ` · PKR ${Math.round(d.value).toLocaleString("en-PK")}` : ""}` })),
    ...money.map((m) => ({ at: m.createdAt, kind: "money" as const, href: `/finance/entries/${m.id}`, text: `${m.kind === "in" ? "Money in" : m.kind === "transfer" ? "Transfer" : "Expense"} PKR ${Math.round(m.amount).toLocaleString("en-PK")} · ${m.description}` })),
    ...audit.map((a) => ({ at: a.createdAt, kind: "other" as const, text: a.summary })),
  ].sort((a, b) => +a.at - +b.at);

  // Long stretches with nothing in AMS between the first and last thing of the day (90 min or more) are flagged.
  const gaps: TimelineItem[] = [];
  let longestGap = 0;
  for (let i = 1; i < items.length; i++) {
    const min = Math.round((+items[i].at - +items[i - 1].at) / 60_000);
    if (min >= GAP_MIN) {
      longestGap = Math.max(longestGap, min);
      gaps.push({ at: new Date(+items[i - 1].at + 1000), kind: "gap", text: `No activity in AMS for ${fmtMin(min)} (until ${format(items[i].at, "h:mm a")})` });
    }
  }
  const withGaps = [...items, ...gaps].sort((a, b) => +a.at - +b.at);
  const reached = calls.filter((c) => outcome(c.outcome)?.reached).length;
  const first = items[0]?.at ?? null, last = items.at(-1)?.at ?? null;
  const totals = {
    checkIn: punches[0]?.at ?? null, checkOut: punches.length > 1 ? punches.at(-1)!.at : null,
    calls: calls.filter((c) => c.channel !== "whatsapp").length, reached, whatsapp: calls.filter((c) => c.channel === "whatsapp").length,
    moved: events.filter((e) => e.kind === "stage").length, done: acts.length, visits: acts.filter((a) => a.type === "visit").length,
    leads: leads.length, deals: deals.length, entries: money.length, first, last, gaps: gaps.length, longestGap,
    // For the daily report templates (lib/report-templates.ts).
    leadsAssigned: assignedToMe,
    leadsConnected: new Set(calls.filter((c) => c.channel !== "whatsapp" && outcome(c.outcome)?.reached).map((c) => c.target?.leadId ?? c.phone)).size,
    prospective: events.filter((e) => e.kind === "stage" && /interest|prospect|hot|warm|meeting|visit|negotiat/i.test(e.toName ?? "")).length,
    meetings: acts.filter((a) => a.type === "meeting").length,
    tasksDone: acts.filter((a) => a.type === "task" || a.type === "todo").length,
  };
  return { items: withGaps, totals };
}

/** The day in a few plain sentences, to start the written report from. */
export function autoSummary(t: Awaited<ReturnType<typeof dayTimeline>>["totals"]) {
  const parts = [
    t.calls && `${t.calls} calls (${t.reached} reached)`, t.whatsapp && `${t.whatsapp} WhatsApp messages`, t.moved && `${t.moved} leads moved forward`,
    t.done && `${t.done} follow-ups done`, t.visits && `${t.visits} site visits`, t.leads && `${t.leads} new leads added`, t.deals && `${t.deals} deals closed`, t.entries && `${t.entries} finance entries`,
  ].filter(Boolean);
  return parts.length ? `Today: ${parts.join(", ")}.` : "";
}

/**
 * 6:30 pm: a nudge to everyone who checked in today (or calls / works leads) and hasn't sent their daily report.
 * Once a day; off with the "me-dayreport" switch.
 */
export async function remindWorkReports() {
  if ((await (await import("./features")).disabledFeatures()).has("me-dayreport")) return 0;
  const date = pkToday();
  const KEY = "cron.workreport.last";
  if ((await db.setting.findUnique({ where: { key: KEY } }))?.value === date) return 0;
  await db.setting.upsert({ where: { key: KEY }, update: { value: date }, create: { key: KEY, value: date } });
  const { start, end } = pkDayRange(date);
  const when = { gte: start, lt: end };
  const [punched, callers, sent] = await Promise.all([
    db.attendancePunch.findMany({ where: { at: when }, select: { employee: { select: { userId: true } } }, distinct: ["employeeId"] }),
    db.callLog.findMany({ where: { startedAt: when }, select: { agentId: true }, distinct: ["agentId"] }).catch(() => []),
    db.workReport.findMany({ where: { date, draft: false }, select: { userId: true } }), // a saved draft still gets the reminder
  ]);
  const done = new Set(sent.map((s) => s.userId));
  const ids = new Set([...punched.map((p) => p.employee?.userId), ...callers.map((c) => c.agentId)].filter((x): x is string => !!x && !done.has(x)));
  const users = await db.user.findMany({ where: { id: { in: [...ids] }, active: true }, select: { id: true } });
  const { notify } = await import("./notify");
  for (const u of users) await notify(u.id, "Send your daily report", { body: "Your day in AMS is filled in for you — add a line on what you did and tomorrow's plan.", link: "/me/report" }).catch(() => {});
  return users.length;
}

/** Who may see a person's reports: themselves, Super Admin, the Boss, and anyone they report to. */
export async function canSeeReportsOf(viewer: { id: string; isSuperAdmin: boolean; isBoss: boolean }, userId: string) {
  return viewer.id === userId || viewer.isSuperAdmin || viewer.isBoss || (await teamUserIds(viewer.id)).includes(userId);
}

/**
 * Per person over a period (yyyy-MM-dd, inclusive): reports sent, days they worked in AMS, calls, leads moved,
 * follow-ups, visits, deals, blockers. Grouped queries, so it stays quick for the whole company.
 */
export async function periodReportStats(from: string, to: string) {
  const start = pkDayRange(from).start, end = pkDayRange(to).end;
  const when = { gte: start, lt: end };
  const [users, reports, calls, moves, acts, visits, deals, punches] = await Promise.all([
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.workReport.findMany({ where: { date: { gte: from, lte: to }, draft: false }, select: { userId: true, date: true, blockers: true, submittedAt: true } }),
    db.callLog.groupBy({ by: ["agentId"], where: { startedAt: when, channel: { not: "whatsapp" } }, _count: true }).catch(() => []),
    db.leadEvent.groupBy({ by: ["byId"], where: { at: when, kind: "stage" }, _count: true }),
    db.activity.groupBy({ by: ["ownerId"], where: { doneAt: when, type: { not: "system" } }, _count: true }),
    db.activity.groupBy({ by: ["ownerId"], where: { doneAt: when, type: "visit" }, _count: true }),
    db.deal.groupBy({ by: ["ownerId"], where: { closedAt: when, stage: { kind: "won" } }, _count: true }),
    db.attendancePunch.findMany({ where: { at: when }, select: { at: true, employee: { select: { userId: true } } } }),
  ]);
  const count = (rows: { _count: number }[], key: string) => new Map(rows.map((r) => [(r as unknown as Record<string, string>)[key], r._count]));
  const c = count(calls, "agentId"), m = count(moves, "byId"), a = count(acts, "ownerId"), v = count(visits, "ownerId"), d = count(deals, "ownerId");
  const days = new Map<string, Set<string>>();
  for (const p of punches) {
    const u = p.employee?.userId; if (!u) continue;
    if (!days.has(u)) days.set(u, new Set());
    days.get(u)!.add(new Date(+p.at + 5 * 3_600_000).toISOString().slice(0, 10));
  }
  const rows = users.map((u) => {
    const mine = reports.filter((r) => r.userId === u.id);
    // Late = sent after 9 pm or on a later day.
    const late = mine.filter((r) => new Date(+r.submittedAt + 5 * 3_600_000).toISOString().slice(0, 16) > `${r.date}T21:00`).length;
    return { id: u.id, name: u.name, sent: mine.length, late, blockers: mine.filter((r) => r.blockers).length, daysIn: days.get(u.id)?.size ?? 0,
      calls: c.get(u.id) ?? 0, moved: m.get(u.id) ?? 0, done: a.get(u.id) ?? 0, visits: v.get(u.id) ?? 0, deals: d.get(u.id) ?? 0 };
  }).filter((r) => r.sent || r.daysIn || r.calls || r.moved || r.done || r.deals);
  return rows;
}

/** Saturday evening: the week's reports summed up for the Boss and Super Admins. Once a week. */
export async function sendWeeklyReportDigest() {
  if ((await (await import("./features")).disabledFeatures()).has("me-dayreport")) return 0;
  const to = pkToday();
  const KEY = "cron.workreport.week";
  if ((await db.setting.findUnique({ where: { key: KEY } }))?.value === to) return 0;
  await db.setting.upsert({ where: { key: KEY }, update: { value: to }, create: { key: KEY, value: to } });
  const from = new Date(+pkDayRange(to).start - 5 * 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10); // Mon–Sat
  const rows = await periodReportStats(from, to);
  if (!rows.length) return 0;
  const sent = rows.reduce((s, r) => s + r.sent, 0), worked = rows.reduce((s, r) => s + Math.max(r.daysIn, r.sent), 0);
  const missing = rows.filter((r) => r.daysIn > r.sent).sort((x, y) => (y.daysIn - y.sent) - (x.daysIn - x.sent)).slice(0, 5);
  const score = (r: (typeof rows)[number]) => r.calls + r.moved * 2 + r.done + r.visits * 5 + r.deals * 20;
  const top = rows.filter((r) => score(r) > 0).sort((x, y) => score(y) - score(x)).slice(0, 3);
  const body = [
    `${sent} reports sent out of ${worked} working days.`,
    top.length && `Most active: ${top.map((r) => `${r.name} (${r.calls} calls, ${r.moved} moved, ${r.done} follow-ups${r.deals ? `, ${r.deals} deals` : ""})`).join("; ")}.`,
    missing.length && `Missed reports: ${missing.map((r) => `${r.name} ${r.daysIn - r.sent}`).join(", ")}.`,
    rows.some((r) => r.blockers) && `Blockers raised: ${rows.filter((r) => r.blockers).map((r) => r.name).join(", ")}.`,
  ].filter(Boolean).join("\n");
  const bosses = await db.user.findMany({ where: { active: true, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { key: "boss" } } } }] }, select: { id: true } });
  const { notify } = await import("./notify");
  for (const b of bosses) await notify(b.id, "Team reports this week", { body, link: `/boss?tab=reports&period=custom&from=${from}&to=${to}` }).catch(() => {});
  return bosses.length;
}
