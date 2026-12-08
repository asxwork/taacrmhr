// Boss TV: everything on one screen, for a TV in the office or the boss's cabin. Numbers for today and this month:
// leads, calls, visits, deals, the agent leaderboard, the pipeline, who is in the office and the month's money.
// Opened signed in (boss / Super Admin) or with the private TV link (a key in Settings, renewable), so a smart TV's
// browser can show it without anyone signing in.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { endOfDay, startOfDay, startOfMonth } from "date-fns";
import { db } from "./db";

const KEY = "boss.tvKey";

export async function tvKey(create = false) {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  if (row?.value || !create) return row?.value ?? null;
  const value = randomBytes(18).toString("base64url");
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
  return value;
}

export async function renewTvKey() {
  const value = randomBytes(18).toString("base64url");
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
  return value;
}

export async function tvKeyValid(given: string | undefined) {
  const real = await tvKey();
  if (!given || !real || given.length !== real.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(real));
}

export async function bossTvData() {
  const now = new Date();
  const today = startOfDay(now), monthStart = startOfMonth(now);
  const { disabledFeatures } = await import("./features");
  const off = await disabledFeatures();
  const salesIds = await (await import("./sales-people")).salesPeopleIds();

  const statuses = await db.leadStatus.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } });
  const openIds = statuses.filter((s) => s.kind === "open").map((s) => s.id);
  const [leadsToday, leadsMonth, bySourceToday, byStage, callsToday, callsAnswered, visitsToday, visitsMonth, wonMonth, newestLeads, latestWins, agents] = await Promise.all([
    db.lead.count({ where: { createdAt: { gte: today } } }),
    db.lead.count({ where: { createdAt: { gte: monthStart } } }),
    db.lead.groupBy({ by: ["sourceId"], where: { createdAt: { gte: today } }, _count: true }),
    db.lead.groupBy({ by: ["statusId"], where: { statusId: { in: openIds } }, _count: true }),
    db.callLog.count({ where: { startedAt: { gte: today } } }).catch(() => 0),
    db.callLog.count({ where: { startedAt: { gte: today }, outcome: { in: ["interested", "callback", "not_interested", "do_not_call"] } } }).catch(() => 0),
    db.activity.count({ where: { type: "visit", OR: [{ doneAt: { gte: today } }, { checkInAt: { gte: today } }] } }),
    db.activity.count({ where: { type: "visit", OR: [{ doneAt: { gte: monthStart } }, { checkInAt: { gte: monthStart } }] } }),
    db.deal.aggregate({ where: { closedAt: { gte: monthStart }, stage: { kind: "won" } }, _count: true, _sum: { value: true } }),
    db.lead.findMany({ where: { createdAt: { gte: today } }, orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, createdAt: true, source: { select: { name: true } }, owner: { select: { name: true } }, project: { select: { name: true } }, projectName: true } }),
    db.deal.findMany({ where: { closedAt: { not: null }, stage: { kind: "won" } }, orderBy: { closedAt: "desc" }, take: 4, select: { id: true, title: true, value: true, closedAt: true, owner: { select: { name: true } } } }),
    (await import("./agent-reports")).agentPerformance(monthStart, endOfDay(now)).then((rows) => rows.filter((r) => salesIds.has(r.id))),
  ]);
  const sources = await db.leadSource.findMany({ select: { id: true, name: true } });
  const srcName = new Map(sources.map((s) => [s.id, s.name]));

  // Calls today per agent, for the leaderboard.
  const callsBy = await db.callLog.groupBy({ by: ["agentId"], where: { startedAt: { gte: today } }, _count: true }).catch(() => [] as { agentId: string; _count: number }[]);
  const callsToday1 = new Map(callsBy.map((c) => [c.agentId, c._count]));
  const { agentScore } = await import("./agent-reports");
  const board = agents.map((a) => ({ id: a.id, name: a.name, score: agentScore(a), callsToday: callsToday1.get(a.id) ?? 0, calls: a.calls, converted: a.converted, open: a.open, overdue: a.overdueNow, newLeads: a.newLeads }))
    .sort((a, b) => b.converted - a.converted || b.score - a.score).slice(0, 8);

  // Office today.
  let office: { present: number; late: number; absent: number; leave: number; total: number } | null = null;
  if (!off.has("app-hr")) {
    const staff = await db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true } });
    const att = await (await import("./attendance")).loadAttendance(staff.map((e) => e.id), today, today);
    const st = staff.map((e) => att.get(e.id)?.[0]?.status ?? "upcoming");
    const n = (...k: string[]) => st.filter((s) => k.includes(s)).length;
    office = { present: n("present", "half"), late: n("late"), absent: n("absent"), leave: n("leave"), total: staff.length };
  }

  // Money this month.
  let money: { spent: number; income: number } | null = null;
  if (!off.has("app-finance")) {
    const { companyExpense } = await import("./finance");
    const [out, inn] = await Promise.all([
      db.finEntry.aggregate({ where: companyExpense({ date: { gte: monthStart } }), _sum: { amount: true } }),
      db.finEntry.aggregate({ where: { kind: "in", status: "approved", personal: false, date: { gte: monthStart } }, _sum: { amount: true } }),
    ]);
    money = { spent: out._sum.amount ?? 0, income: inn._sum.amount ?? 0 };
  }

  // Meta ads today (when connected).
  let ads: { spend: number; leads: number; running: number } | null = null;
  if (!off.has("app-marketing") && !off.has("mkt-adslive")) {
    const r = await (await import("./meta-ads")).metaAdsReport("today").catch(() => null);
    if (r) ads = r.accounts.reduce((a, x) => ({ spend: a.spend + x.spend, leads: a.leads + x.leads, running: a.running + x.activeCampaigns }), { spend: 0, leads: 0, running: 0 });
  }

  return {
    at: now, ads,
    today: { leads: leadsToday, calls: callsToday, answered: callsAnswered, visits: visitsToday },
    month: { leads: leadsMonth, visits: visitsMonth, deals: wonMonth._count, dealValue: wonMonth._sum.value ?? 0 },
    sourcesToday: bySourceToday.map((s) => ({ name: s.sourceId ? srcName.get(s.sourceId) ?? "—" : "No source", n: s._count })).sort((a, b) => b.n - a.n).slice(0, 6),
    pipeline: statuses.filter((s) => s.kind === "open").map((s) => ({ id: s.id, name: s.name, color: s.color, n: byStage.find((b) => b.statusId === s.id)?._count ?? 0 })),
    newestLeads: newestLeads.map((l) => ({ id: l.id, name: l.name, at: l.createdAt, source: l.source?.name ?? null, owner: l.owner?.name ?? null, project: l.project?.name ?? l.projectName ?? null })),
    latestWins: latestWins.map((d) => ({ id: d.id, title: d.title, value: d.value ?? 0, at: d.closedAt!, owner: d.owner?.name ?? null })),
    board, office, money,
  };
}
