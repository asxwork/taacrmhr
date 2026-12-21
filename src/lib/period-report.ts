// CRM → Reports → Weekly & monthly: one week or month (Karachi time) against the one before — leads, contacted,
// site visits, conversions and conversion rate; agents side by side; sources with their conversion; and trends over
// the last 8 weeks / 6 months (new leads, conversions, and the stage those leads are in now).
import type { Prisma } from "@prisma/client";
import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subMonths, subWeeks } from "date-fns";
import { db } from "./db";

export type Span = "week" | "month";
const bounds = (span: Span, d: Date) => span === "week" ? { from: startOfWeek(d, { weekStartsOn: 1 }), to: endOfWeek(d, { weekStartsOn: 1 }) } : { from: startOfMonth(d), to: endOfMonth(d) };

/** The period `offset` steps back from now (0 = this week / month). */
export function periodOf(span: Span, offset: number) {
  const now = new Date();
  const d = span === "week" ? subWeeks(now, offset) : subMonths(now, offset);
  const b = bounds(span, d);
  const prev = bounds(span, span === "week" ? subWeeks(b.from, 1) : subMonths(b.from, 1));
  const label = span === "week" ? `${format(b.from, "d MMM")} – ${format(b.to, "d MMM yyyy")}` : format(b.from, "MMMM yyyy");
  return { ...b, prev, label };
}

async function numbers(scope: Prisma.LeadWhereInput, from: Date, to: Date) {
  const inRange = { gte: from, lte: to };
  const leads = await db.lead.findMany({ where: { ...scope, createdAt: inRange }, select: { id: true, ownerId: true, sourceId: true, statusId: true, convertedAt: true, status: { select: { kind: true, systemKey: true, name: true } } } });
  const ids = leads.map((l) => l.id);
  const [acts, visits, converted] = await Promise.all([
    ids.length ? db.activity.findMany({ where: { leadId: { in: ids }, type: { not: "system" } }, select: { leadId: true, ownerId: true, createdById: true } }) : [],
    db.activity.findMany({ where: { type: "visit", OR: [{ doneAt: inRange }, { checkInAt: inRange }], lead: scope }, select: { leadId: true, ownerId: true } }),
    db.lead.findMany({ where: { ...scope, convertedAt: inRange }, select: { id: true, ownerId: true, sourceId: true } }),
  ]);
  const own = new Map(leads.map((l) => [l.id, l.ownerId]));
  const touched = new Set(acts.filter((a) => own.get(a.leadId!) && (a.createdById === own.get(a.leadId!) || a.ownerId === own.get(a.leadId!))).map((a) => a.leadId!));
  const isNew = (l: (typeof leads)[number]) => l.status.systemKey === "new" || /^new request$/i.test(l.status.name);
  const contacted = leads.filter((l) => touched.has(l.id) || !isNew(l));
  return { leads, contacted, visits, converted, stillNew: leads.filter((l) => isNew(l) && !touched.has(l.id)), junk: leads.filter((l) => l.status.kind === "junk") };
}

export async function periodReport(scope: Prisma.LeadWhereInput, span: Span, offset: number) {
  const p = periodOf(span, offset);
  const [cur, prev, users, sources, statuses] = await Promise.all([
    numbers(scope, p.from, p.to), numbers(scope, p.prev.from, p.prev.to),
    db.user.findMany({ select: { id: true, name: true } }),
    db.leadSource.findMany({ select: { id: true, name: true } }),
    db.leadStatus.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, color: true, kind: true } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const srcName = new Map(sources.map((s) => [s.id, s.name]));
  const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const kpi = (k: keyof typeof cur) => ({ now: cur[k].length, before: prev[k].length });
  const kpis = { leads: kpi("leads"), contacted: kpi("contacted"), visits: kpi("visits"), converted: kpi("converted"), stillNew: kpi("stillNew"), junk: kpi("junk"),
    conversion: { now: rate(cur.converted.length, cur.leads.length), before: rate(prev.converted.length, prev.leads.length) } };

  // Agents side by side.
  const ag = new Map<string, { id: string; name: string; leads: number; contacted: number; stillNew: number; visits: number; converted: number }>();
  const row = (id: string | null) => { const k = id ?? "none"; if (!ag.has(k)) ag.set(k, { id: k, name: id ? name.get(id) ?? "—" : "Unassigned", leads: 0, contacted: 0, stillNew: 0, visits: 0, converted: 0 }); return ag.get(k)!; };
  for (const l of cur.leads) row(l.ownerId).leads++;
  for (const l of cur.contacted) row(l.ownerId).contacted++;
  for (const l of cur.stillNew) row(l.ownerId).stillNew++;
  for (const v of cur.visits) row(v.ownerId).visits++;
  for (const c of cur.converted) row(c.ownerId).converted++;
  const agents = [...ag.values()].map((a) => ({ ...a, contactRate: rate(a.contacted, a.leads), conversion: rate(a.converted, a.leads) })).sort((a, b) => b.converted - a.converted || b.leads - a.leads);

  // Sources with their conversion.
  const sm = new Map<string, { name: string; leads: number; converted: number }>();
  for (const l of cur.leads) { const k = l.sourceId ?? ""; const s = sm.get(k) ?? { name: srcName.get(k) ?? "No source", leads: 0, converted: 0 }; s.leads++; sm.set(k, s); }
  for (const c of cur.converted) { const k = c.sourceId ?? ""; const s = sm.get(k) ?? { name: srcName.get(k) ?? "No source", leads: 0, converted: 0 }; s.converted++; sm.set(k, s); }
  const bySource = [...sm.values()].map((s) => ({ ...s, conversion: rate(s.converted, s.leads) })).sort((a, b) => b.leads - a.leads);

  // Stage of this period's leads now.
  const stageNow = statuses.map((s) => ({ ...s, n: cur.leads.filter((l) => l.statusId === s.id).length })).filter((s) => s.n);

  // Trend: last 8 weeks / 6 months, new leads and conversions per period, and per day inside the period.
  const steps = span === "week" ? 8 : 6;
  const trend = await Promise.all(Array.from({ length: steps }, (_, i) => steps - 1 - i).map(async (k) => {
    const b = bounds(span, span === "week" ? subWeeks(p.from, k) : subMonths(p.from, k));
    const [n, c] = await Promise.all([db.lead.count({ where: { ...scope, createdAt: { gte: b.from, lte: b.to } } }), db.lead.count({ where: { ...scope, convertedAt: { gte: b.from, lte: b.to } } })]);
    return { label: span === "week" ? `Week of ${format(b.from, "d MMM")}` : format(b.from, "MMMM yyyy"), short: span === "week" ? format(b.from, "d MMM") : format(b.from, "MMM"), leads: n, converted: c };
  }));
  const days: { label: string; short: string; value: number }[] = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) days.push({ label: format(d, "EEE d MMM"), short: span === "week" ? format(d, "EEE") : format(d, "d"), value: 0 });
  const createdTimes = await db.lead.findMany({ where: { ...scope, createdAt: { gte: p.from, lte: p.to } }, select: { createdAt: true } });
  for (const l of createdTimes) { const i = Math.floor((+l.createdAt - +p.from) / 86_400_000); if (days[i]) days[i]!.value++; }
  return { span, period: p, kpis, agents, bySource, stageNow, trend, days, next: span === "week" ? addWeeks(p.from, 1) : addMonths(p.from, 1) };
}

/** The week / month as WhatsApp text (*bold*): the key numbers with the change, agents one line each, sources in a line. */
export function periodReportText(r: Awaited<ReturnType<typeof periodReport>>, span: Span) {
  const word = span === "week" ? "week" : "month";
  const ch = (x: { now: number; before: number }) => { const v = Math.round((x.now - x.before) * 10) / 10; return v ? ` (${v > 0 ? "▲" : "▼"}${Math.abs(v)} vs last ${word})` : ""; };
  const k = r.kpis;
  const pct = (a: number, b: number) => (b ? ` (${Math.round((a / b) * 100)}%)` : "");
  const agents = r.agents.filter((a) => a.leads || a.visits || a.converted);
  return [
    `*${span === "week" ? "Weekly" : "Monthly"} leads report*`,
    r.period.label,
    "",
    `📥 New leads: *${k.leads.now}*${ch(k.leads)}`,
    `✅ Contacted: *${k.contacted.now}*${pct(k.contacted.now, k.leads.now)}`,
    `🏠 Site visits: *${k.visits.now}*${ch(k.visits)}`,
    `🤝 Converted: *${k.converted.now}* (${k.conversion.now}%)${ch(k.converted)}`,
    `⏳ Not contacted yet: *${k.stillNew.now}*`,
    ...(agents.length ? ["", "*By agent* (leads · visits · converted)", ...agents.slice(0, 15).map((a) => `• ${a.name}: ${a.leads} · ${a.visits} · ${a.converted}`)] : []),
    ...(r.bySource.length ? ["", `*Sources:* ${r.bySource.slice(0, 6).map((s) => `${s.name} ${s.leads}`).join(" · ")}`] : []),
  ].join("\n");
}
