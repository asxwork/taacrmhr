// Reports → CRM report: everything about leads for one period in one place — top numbers against the period before,
// the funnel, what needs action now, where leads come from (source / ad / area / project), agents side by side,
// leads per day and why leads were lost. The detailed reports (daily, weekly, agent, shuffled…) stay as they are.
import type { Prisma } from "@prisma/client";
import { differenceInCalendarDays, format, startOfDay, subDays, subMilliseconds } from "date-fns";
import { db } from "./db";
import { agentPerformance, agentScore, CONTACT_TYPES, STALE_DAYS } from "./agent-reports";
import { shuffledReport } from "./shuffled-report";
import { metaAdsReport, type Period as MetaPeriod } from "./meta-ads";

export type CrmReportFilters = { from: Date; to: Date; agent?: string; source?: string; project?: string; area?: string };
export type Breakdown = "source" | "campaign" | "area" | "project";

/** The leads the report looks at: the user's scope plus the filters. */
export function reportWhere(scope: Prisma.LeadWhereInput, f: CrmReportFilters): Prisma.LeadWhereInput {
  const and: Prisma.LeadWhereInput[] = [scope];
  if (f.agent) and.push({ ownerId: f.agent });
  if (f.source) and.push({ sourceId: f.source });
  if (f.project) and.push({ projectId: f.project });
  if (f.area) and.push({ location: { contains: f.area } });
  return { AND: and };
}

/** Meetings / deals with no lead still belong to an agent: count them when only the agent (or the scope's owner) limits. */
function ownerOnly(scope: Prisma.LeadWhereInput, f: CrmReportFilters): Prisma.ActivityWhereInput | null {
  if (f.source || f.project || f.area) return null;
  const s = scope as { ownerId?: string | { in: string[] }; branchId?: string };
  if (f.agent) return { ownerId: f.agent };
  if (s.ownerId) return { ownerId: s.ownerId as string };
  if (s.branchId) return { owner: { branchId: s.branchId } };
  return {};
}

const NOT_WORKING = /^(new request|not answered|not contacted|not valid)$/i;

async function numbers(scope: Prisma.LeadWhereInput, f: CrmReportFilters, from: Date, to: Date) {
  const where = reportWhere(scope, f);
  const inRange = { gte: from, lte: to };
  const loose = ownerOnly(scope, f);
  const leads = await db.lead.findMany({
    // Leads handed over by a reshuffle in the period are counted as shuffled, not new (same as the daily and agent reports).
    where: { AND: [where, { createdAt: inRange }, { OR: [{ reshuffledAt: null }, { reshuffledAt: { lt: from } }, { reshuffledAt: { gt: to } }] }] },
    select: {
      id: true, ownerId: true, createdAt: true, convertedAt: true, campaign: true, sourceInfo: true, location: true, projectName: true,
      source: { select: { name: true } }, project: { select: { name: true } }, status: { select: { kind: true, systemKey: true, name: true } },
    },
  });
  const ids = leads.map((l) => l.id);
  const chunk = <T,>(a: T[], n = 2000) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
  const acts = (await Promise.all(chunk(ids).map((part) => db.activity.findMany({ where: { leadId: { in: part }, type: { not: "system" } }, select: { leadId: true, type: true, ownerId: true, createdById: true, doneAt: true, createdAt: true } })))).flat();
  const [visits, meetings, deals] = await Promise.all([
    db.activity.count({ where: { type: "visit", OR: [{ doneAt: inRange }, { checkInAt: inRange }], AND: [{ OR: [{ lead: where }, ...(loose ? [{ leadId: null, ...loose }] : [])] }] } }),
    db.activity.count({ where: { type: "meeting", doneAt: inRange, OR: [{ lead: where }, ...(loose ? [{ leadId: null, ...loose }] : [])] } }),
    db.deal.findMany({ where: { closedAt: inRange, stage: { kind: "won" }, OR: [{ lead: where }, ...(loose ? [{ leadId: null, ...(loose as Prisma.DealWhereInput) }] : [])] }, select: { value: true } }),
  ]);
  const own = new Map(leads.map((l) => [l.id, l.ownerId]));
  const touched = new Set<string>(), visited = new Set<string>(), firstContact = new Map<string, Date>();
  for (const a of acts) {
    const o = own.get(a.leadId!);
    if (o && (a.createdById === o || a.ownerId === o)) touched.add(a.leadId!);
    if ((a.type === "visit" || a.type === "meeting") && a.doneAt) visited.add(a.leadId!);
    if (CONTACT_TYPES.includes(a.type) && a.doneAt) { const t = firstContact.get(a.leadId!); if (!t || a.doneAt < t) firstContact.set(a.leadId!, a.doneAt); }
  }
  const isNew = (l: (typeof leads)[number]) => l.status.systemKey === "new" || /^new request$/i.test(l.status.name);
  const rows = leads.map((l) => {
    const converted = !!l.convertedAt || l.status.kind === "converted";
    const contacted = touched.has(l.id) || !isNew(l) || converted;
    const visit = visited.has(l.id);
    const interested = converted || visit || (contacted && l.status.kind === "open" && !NOT_WORKING.test(l.status.name));
    const fc = firstContact.get(l.id);
    return { ...l, contacted, interested, visit, converted, firstReplyH: fc && fc >= l.createdAt ? (+fc - +l.createdAt) / 36e5 : null };
  });
  return { rows, visits, meetings, deals: deals.length, dealValue: deals.reduce((a, d) => a + (d.value ?? 0), 0) };
}

/** Meta's date presets that match a report period exactly (ad spend is shown only then). */
function metaPeriod(from: Date, to: Date): MetaPeriod | null {
  const now = new Date();
  const day = (d: Date) => format(d, "yyyy-MM-dd");
  if (day(from) === day(now) && day(to) === day(now)) return "today";
  if (day(from) === day(subDays(now, 1)) && day(to) === day(subDays(now, 1))) return "yesterday";
  if (from.getDate() === 1 && from.getMonth() === now.getMonth() && from.getFullYear() === now.getFullYear() && to >= now) return "this_month";
  const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (+startOfDay(from) === +lm && to.getMonth() === lm.getMonth() && to.getFullYear() === lm.getFullYear() && to.getDate() >= 28) return "last_month";
  return null;
}

async function adSpend(from: Date, to: Date) {
  const p = metaPeriod(from, to);
  if (!p) return null;
  const r = await Promise.race([metaAdsReport(p).catch(() => null), new Promise<null>((res) => setTimeout(() => res(null), 8000))]);
  if (!r) return null;
  const spend = new Map<string, number>();
  for (const a of r.accounts) for (const c of a.campaigns) spend.set(c.name, (spend.get(c.name) ?? 0) + c.spend);
  return { spend, currency: r.accounts.find((a) => !a.error)?.currency ?? "PKR" };
}

/** The period before, to compare with: whole calendar months (a month, quarter or year) step back by months; anything else by its length. */
export function previousPeriod(from: Date, to: Date) {
  const lastDay = new Date(to.getFullYear(), to.getMonth() + 1, 0).getDate();
  if (from.getDate() === 1 && +startOfDay(from) === +from && to.getDate() === lastDay) {
    const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() + 1;
    return { prevFrom: new Date(from.getFullYear(), from.getMonth() - months, 1), prevTo: subMilliseconds(from, 1) };
  }
  const prevTo = subMilliseconds(from, 1);
  return { prevFrom: new Date(+prevTo - (+to - +from)), prevTo };
}

export async function crmReport(scope: Prisma.LeadWhereInput, f: CrmReportFilters, by: Breakdown) {
  const { from, to } = f;
  const { prevFrom, prevTo } = previousPeriod(from, to);
  const where = reportWhere(scope, f);
  const now = new Date();
  const openWhere: Prisma.LeadWhereInput = { AND: [where, { status: { kind: "open" } }] };
  const contactDone = { type: { in: CONTACT_TYPES }, doneAt: { not: null } };
  const loose = ownerOnly(scope, f);

  const [cur, prev, shuffled, prevShuffled, perf, spend, needs, lost] = await Promise.all([
    numbers(scope, f, from, to),
    numbers(scope, f, prevFrom, prevTo),
    shuffledReport(where, from, to),
    shuffledReport(where, prevFrom, prevTo).then((r) => r.total),
    agentPerformance(from, to),
    by === "campaign" ? adSpend(from, to) : Promise.resolve(null),
    Promise.all([
      db.lead.count({ where: { AND: [openWhere, { OR: [{ status: { systemKey: "new" } }, { status: { name: "New Request" } }] }, { createdAt: { lt: subDays(now, 1) } }, { activities: { none: contactDone } }] } }),
      db.activity.count({ where: { doneAt: null, dueAt: { lt: now }, type: { not: "meeting" }, lead: openWhere } }),
      db.activity.count({ where: { type: "meeting", doneAt: null, dueAt: { lt: startOfDay(now) }, OR: [{ lead: where }, ...(loose ? [{ leadId: null, ...loose }] : [])] } }),
      db.lead.count({ where: { AND: [openWhere, { activities: { none: { doneAt: null, dueAt: { not: null } } } }] } }),
      db.lead.count({ where: { AND: [openWhere, { OR: [{ lastActivityAt: { lt: subDays(now, STALE_DAYS) } }, { lastActivityAt: null, createdAt: { lt: subDays(now, STALE_DAYS) } }] }] } }),
    ]),
    db.lead.groupBy({ by: ["closeReason"], where: { AND: [where, { status: { kind: "junk" } }, { statusChangedAt: { gte: from, lte: to } }] }, _count: true }),
  ]);

  const c = cur.rows, p = prev.rows;
  const count = (r: typeof c, k: "contacted" | "interested" | "visit" | "converted") => r.filter((x) => x[k]).length;
  const kpis = {
    leads: { now: c.length, before: p.length },
    contacted: { now: count(c, "contacted"), before: count(p, "contacted") },
    shuffled: { now: shuffled.total, before: prevShuffled, untouched: shuffled.untouched },
    visits: { now: cur.visits, before: prev.visits },
    meetings: { now: cur.meetings, before: prev.meetings },
    deals: { now: cur.deals, before: prev.deals },
    dealValue: { now: cur.dealValue, before: prev.dealValue },
  };
  const funnel = [
    { key: "leads", label: "New leads", n: c.length, drop: "" },
    { key: "contacted", label: "Contacted", n: count(c, "contacted"), drop: "never reached" },
    { key: "interested", label: "Interested", n: count(c, "interested"), drop: "not interested / no answer" },
    { key: "visit", label: "Site visit / meeting", n: count(c, "visit"), drop: "no visit yet" },
    { key: "converted", label: "Converted", n: count(c, "converted"), drop: "" },
  ];

  // Where leads come from, all four ways (the page shows one; the Excel file has them all).
  const keyOf = (l: (typeof c)[number], b: Breakdown) =>
    b === "source" ? l.source?.name ?? "No source"
      : b === "campaign" ? (l.campaign || l.sourceInfo || "").trim().slice(0, 90) || "No ad / campaign"
        : b === "area" ? (l.location ?? "").trim() || "No area"
          : l.project?.name ?? (l.projectName?.trim() || "No project");
  const breakdown = (b: Breakdown) => {
    const groups = new Map<string, { name: string; leads: number; contacted: number; interested: number; visits: number; converted: number; spend: number | null }>();
    for (const l of c) {
      const k = keyOf(l, b);
      const g = groups.get(k) ?? { name: k, leads: 0, contacted: 0, interested: 0, visits: 0, converted: 0, spend: null };
      g.leads++; if (l.contacted) g.contacted++; if (l.interested) g.interested++; if (l.visit) g.visits++; if (l.converted) g.converted++;
      groups.set(k, g);
    }
    if (b === "campaign" && spend) for (const g of groups.values()) { const s = spend.spend.get(g.name); if (s != null) g.spend = s; }
    return [...groups.values()].sort((x, y) => y.leads - x.leads);
  };
  const allSources = Object.fromEntries((["source", "campaign", "area", "project"] as Breakdown[]).map((b) => [b, breakdown(b)])) as Record<Breakdown, ReturnType<typeof breakdown>>;
  const sources = allSources[by];

  // Agents: new leads and results from this report's leads; calls, first reply and score from the agent performance numbers.
  const perfBy = new Map(perf.map((r) => [r.id, r]));
  const ag = new Map<string, { id: string; name: string; leads: number; contacted: number; visits: number; converted: number; replies: number[] }>();
  const agRow = (id: string) => { let r = ag.get(id); if (!r) { r = { id, name: perfBy.get(id)?.name ?? "—", leads: 0, contacted: 0, visits: 0, converted: 0, replies: [] }; ag.set(id, r); } return r; };
  for (const l of c) {
    if (!l.ownerId) continue;
    const r = agRow(l.ownerId);
    r.leads++; if (l.contacted) r.contacted++; if (l.visit) r.visits++; if (l.converted) r.converted++;
    if (l.firstReplyH != null) r.replies.push(l.firstReplyH);
  }
  for (const s of shuffled.agents) agRow(s.id);
  const ids = [...ag.keys()];
  const [names, meetBy, visitBy] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    db.activity.groupBy({ by: ["ownerId"], where: { type: "meeting", doneAt: { gte: from, lte: to }, ownerId: { in: ids } }, _count: true }),
    db.activity.groupBy({ by: ["ownerId"], where: { type: "visit", ownerId: { in: ids }, OR: [{ doneAt: { gte: from, lte: to } }, { checkInAt: { gte: from, lte: to } }] }, _count: true }),
  ]);
  const nameBy = new Map(names.map((u) => [u.id, u.name]));
  const shufBy = new Map(shuffled.agents.map((s) => [s.id, s]));
  const meet = new Map(meetBy.map((m) => [m.ownerId!, m._count]));
  const vis = new Map(visitBy.map((m) => [m.ownerId!, m._count]));
  const agents = [...ag.values()].map((r) => {
    const pr = perfBy.get(r.id);
    return {
      id: r.id, name: nameBy.get(r.id) ?? r.name, leads: r.leads, shuffled: shufBy.get(r.id)?.got ?? 0, shuffledUntouched: shufBy.get(r.id)?.untouched ?? 0,
      contacted: r.contacted, contactRate: r.leads ? Math.round((r.contacted / r.leads) * 100) : null,
      firstReplyH: r.replies.length ? r.replies.reduce((a, b) => a + b, 0) / r.replies.length : null,
      calls: pr?.calls ?? 0, visits: vis.get(r.id) ?? 0, meetings: meet.get(r.id) ?? 0, converted: r.converted,
      score: pr ? agentScore(pr) : null,
    };
  });

  // Leads per day (or per month for long periods): all new leads, and those contacted.
  const days = differenceInCalendarDays(to, from) + 1;
  const monthly = days > 62;
  const bucket = (d: Date) => format(d, monthly ? "yyyy-MM" : "yyyy-MM-dd");
  const trendMap = new Map<string, { label: string; short: string; leads: number; contacted: number; converted: number }>();
  for (let d = startOfDay(from); d <= to; d = monthly ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    trendMap.set(bucket(d), { label: format(d, monthly ? "MMMM yyyy" : "EEE d MMM"), short: format(d, monthly ? "MMM" : "d"), leads: 0, contacted: 0, converted: 0 });
  }
  for (const l of c) { const t = trendMap.get(bucket(l.createdAt)); if (t) { t.leads++; if (l.contacted) t.contacted++; if (l.converted) t.converted++; } }

  const lostRows = lost.map((l) => ({ name: l.closeReason?.trim() || "No reason given", n: l._count })).sort((a, b) => b.n - a.n);
  return {
    period: { from, to, prevFrom, prevTo }, kpis, funnel, sources, allSources, by, spend: spend ? { currency: spend.currency } : null,
    agents, trend: [...trendMap.values()], monthly,
    needs: { notContacted: needs[0], overdue: needs[1], shuffledUntouched: shuffled.untouched, meetingsNotHeld: needs[2], noNextStep: needs[3], stale: needs[4] },
    lost: { total: lostRows.reduce((a, r) => a + r.n, 0), rows: lostRows },
  };
}
export type CrmReport = Awaited<ReturnType<typeof crmReport>>;
