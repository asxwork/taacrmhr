import { db } from "./db";
import { outcome } from "./calls";

/** A Karachi day "yyyy-MM-dd" as UTC bounds. */
export function pkDayRange(date: string) {
  const start = new Date(`${date}T00:00:00+05:00`);
  return { start, end: new Date(+start + 86_400_000) };
}
export const pkToday = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

export type TimelineItem = { at: Date; kind: "in" | "out" | "call" | "stage" | "task" | "visit" | "lead" | "deal" | "money" | "other"; text: string; href?: string };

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

  const reached = calls.filter((c) => c.channel !== "whatsapp" && outcome(c.outcome)?.reached).length;
  const first = items[0]?.at ?? null, last = items.at(-1)?.at ?? null;
  const totals = {
    checkIn: punches[0]?.at ?? null, checkOut: punches.length > 1 ? punches.at(-1)!.at : null,
    calls: calls.filter((c) => c.channel !== "whatsapp").length, reached, whatsapp: calls.filter((c) => c.channel === "whatsapp").length,
    moved: events.filter((e) => e.kind === "stage").length, done: acts.length, visits: acts.filter((a) => a.type === "visit").length,
    leads: leads.length, deals: deals.length, entries: money.length, first, last,
  };
  return { items, totals };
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
    db.workReport.findMany({ where: { date }, select: { userId: true } }),
  ]);
  const done = new Set(sent.map((s) => s.userId));
  const ids = new Set([...punched.map((p) => p.employee?.userId), ...callers.map((c) => c.agentId)].filter((x): x is string => !!x && !done.has(x)));
  const users = await db.user.findMany({ where: { id: { in: [...ids] }, active: true }, select: { id: true } });
  const { notify } = await import("./notify");
  for (const u of users) await notify(u.id, "Send your daily report", { body: "Your day in AMS is filled in for you — add a line on what you did and tomorrow's plan.", link: "/me/report" }).catch(() => {});
  return users.length;
}
