// Calls → Targets: each agent's daily goal (an exact number, or a range) for calls made, connected and interested,
// and how far they are today / on recent days. Karachi days.
import { db } from "./db";
import { loadOutcomeSettings, outcome } from "./calls";
import { pkDay } from "./call-daily";

export const GOAL_METRICS = [["calls", "Calls made"], ["connected", "Connected"], ["interested", "Interested"]] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number][0];
export type Goal = { min: number; max: number | null };
export type Goals = Partial<Record<GoalMetric, Goal>>;

/**
 * Targets are kept in CallGoal by "agentId": an agent's own id, "@c:<campaignId>" for a campaign's target (e.g. local
 * numbers 250–300, international 550–600) and "@all" for everyone's default. An agent's target for a metric: their
 * own, else the campaign they're calling today (or their open batch's), else the default.
 */
export const ALL_KEY = "@all";
export const campaignKey = (id: string) => `@c:${id}`;
/** "@p:<PREFIX>": a target for every campaign whose name starts with that text (e.g. "UK" → "UK Leads Jan"). */
export const PREFIX_KEY = "@p:";
export const prefixKey = (prefix: string) => `${PREFIX_KEY}${prefix.trim().toUpperCase().slice(0, 40)}`;
export type GoalFrom = { kind: "own" | "campaign" | "prefix" | "all"; label: string };

/** The saved prefix targets, longest prefix first (the longest one that matches a campaign's name wins). */
export async function prefixGoals() {
  const rows = await db.callGoal.findMany({ where: { agentId: { startsWith: PREFIX_KEY } } });
  const by = new Map<string, Goals>();
  for (const r of rows) by.set(r.agentId, { ...(by.get(r.agentId) ?? {}), [r.metric]: { min: r.min, max: r.max } });
  return [...by].map(([k, goals]) => ({ key: k, prefix: k.slice(PREFIX_KEY.length), goals })).sort((a, b) => b.prefix.length - a.prefix.length || a.prefix.localeCompare(b.prefix));
}
/** The prefix target whose prefix the campaign's name starts with (case ignored), longest first. */
export const prefixFor = <T extends { prefix: string }>(name: string, list: T[]): T | null => {
  const n = name.trim().toUpperCase();
  return list.find((p) => p.prefix && n.startsWith(p.prefix)) ?? null;
};

/** The targets saved under the given keys (agents, campaigns or "@all"), as saved — nothing filled in. */
export async function savedGoals(keys: string[]): Promise<Map<string, Goals>> {
  const rows = await db.callGoal.findMany({ where: { agentId: { in: keys } } });
  const out = new Map<string, Goals>();
  for (const r of rows) out.set(r.agentId, { ...(out.get(r.agentId) ?? {}), [r.metric]: { min: r.min, max: r.max } });
  return out;
}

/** The campaign each agent is working on: the one they called most today, else their newest open batch. */
export async function agentCampaigns(agentIds: string[]) {
  const out = new Map<string, { id: string; name: string }>();
  if (!agentIds.length) return out;
  const today = pkDay(new Date());
  const [calls, batches] = await Promise.all([
    db.callLog.groupBy({ by: ["agentId", "campaignId"], where: { agentId: { in: agentIds }, startedAt: { gte: today.start, lte: today.end }, campaignId: { not: null } }, _count: true }),
    db.callBatch.findMany({ where: { assigneeId: { in: agentIds }, completedAt: null, campaign: { status: "active" } }, orderBy: { createdAt: "desc" }, select: { assigneeId: true, campaignId: true } }),
  ]);
  const pick = new Map<string, string>();
  for (const c of [...calls].sort((a, b) => b._count - a._count)) if (!pick.has(c.agentId)) pick.set(c.agentId, c.campaignId!);
  for (const b of batches) if (!pick.has(b.assigneeId!)) pick.set(b.assigneeId!, b.campaignId);
  const names = new Map((await db.callCampaign.findMany({ where: { id: { in: [...new Set(pick.values())] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  for (const [a, c] of pick) if (names.has(c)) out.set(a, { id: c, name: names.get(c)! });
  return out;
}

/** Each agent's targets in force today, and where each one comes from. */
export async function effectiveGoals(agentIds: string[]) {
  const camps = await agentCampaigns(agentIds);
  const [saved, prefixes] = await Promise.all([savedGoals([...agentIds, ALL_KEY, ...[...camps.values()].map((c) => campaignKey(c.id))]), prefixGoals()]);
  const out = new Map<string, { goals: Goals; from: Partial<Record<GoalMetric, GoalFrom>>; campaign: { id: string; name: string } | null }>();
  for (const id of agentIds) {
    const camp = camps.get(id) ?? null;
    const goals: Goals = {}, from: Partial<Record<GoalMetric, GoalFrom>> = {};
    for (const [m] of GOAL_METRICS) {
      const own = saved.get(id)?.[m], c = camp ? saved.get(campaignKey(camp.id))?.[m] : undefined, all = saved.get(ALL_KEY)?.[m];
      const pre = camp ? prefixFor(camp.name, prefixes) : null, p = pre?.goals[m];
      if (own) { goals[m] = own; from[m] = { kind: "own", label: "Own target" }; }
      else if (c) { goals[m] = c; from[m] = { kind: "campaign", label: `Campaign: ${camp!.name}` }; }
      else if (p) { goals[m] = p; from[m] = { kind: "prefix", label: `Campaigns starting “${pre!.prefix}”` }; }
      else if (all) { goals[m] = all; from[m] = { kind: "all", label: "Everyone's target" }; }
    }
    out.set(id, { goals, from, campaign: camp });
  }
  return out;
}

/** Each agent's targets in force today (own, else campaign, else everyone's). */
export async function goalsFor(agentIds: string[]): Promise<Map<string, Goals>> {
  const eff = await effectiveGoals(agentIds);
  return new Map([...eff].map(([k, v]) => [k, v.goals]));
}

/** Calls made, connected and interested per agent per Karachi day, for the days given. */
export async function dailyCounts(agentIds: string[], days: string[]) {
  await loadOutcomeSettings();
  if (!agentIds.length || !days.length) return new Map<string, Record<GoalMetric, number>>();
  const from = pkDay(new Date(`${days[days.length - 1]}T12:00:00+05:00`)).start, to = pkDay(new Date(`${days[0]}T12:00:00+05:00`)).end;
  const logs = await db.callLog.findMany({ where: { agentId: { in: agentIds }, startedAt: { gte: from, lte: to } }, select: { agentId: true, startedAt: true, outcome: true, channel: true } });
  const out = new Map<string, Record<GoalMetric, number>>();
  for (const l of logs) {
    const key = `${l.agentId}|${pkDay(l.startedAt).date}`;
    const c = out.get(key) ?? { calls: 0, connected: 0, interested: 0 };
    if (l.channel !== "whatsapp") c.calls++;
    if (outcome(l.outcome)?.reached) c.connected++;
    if (l.outcome === "interested") c.interested++;
    out.set(key, c);
  }
  return out;
}

/** below: under the minimum · met: within the range (or at least the exact number) · over: above the range. */
export const goalState = (n: number, g: Goal) => (n < g.min ? "below" : g.max != null && n > g.max ? "over" : "met");
export const goalLabel = (g: Goal) => (g.max != null && g.max !== g.min ? `${g.min}–${g.max}` : String(g.min));

/** The last `n` Karachi days, newest first. */
export const lastDays = (n: number) => Array.from({ length: n }, (_, i) => pkDay(new Date(Date.now() - i * 86_400_000)).date);

/** Reasons an agent picks when ending a day with no lead made or a target missed. */
export const END_REASONS = [
  "Numbers mostly not answering", "Many wrong / switched-off numbers", "People not interested right now", "Not enough numbers in my queue",
  "Phone line / system problem", "Internet or power outage", "Meeting, training or other work", "Left early (leave / sick)", "Other",
] as const;

/** Today's result for ending the day: leads, targets met or missed, and whether a reason is needed. */
export async function endDayCheck(agentId: string, date: string, leads: number, interested: number) {
  const goals = (await goalsFor([agentId])).get(agentId) ?? {};
  const counts = (await dailyCounts([agentId], [date])).get(`${agentId}|${date}`) ?? { calls: 0, connected: 0, interested: 0 };
  const missed = GOAL_METRICS.filter(([m]) => goals[m] && counts[m] < goals[m]!.min).map(([m, l]) => `${l} ${counts[m]} of ${goals[m]!.min}`);
  const noLead = leads === 0 && interested === 0;
  return { missed, noLead, needsReason: noLead || missed.length > 0 };
}
