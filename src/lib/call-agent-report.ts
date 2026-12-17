// Calls → Reports → Agents: a detailed line per agent for a period (optionally one campaign), and one person's full
// report (totals, day by day, campaigns, outcomes, hours, latest calls). Karachi days.
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { loadOutcomeSettings, outcome } from "./calls";

const PK = 5 * 3_600_000;
const pkDate = (d: Date) => new Date(+d + PK).toISOString().slice(0, 10);
const pkTime = (d: Date) => new Date(+d + PK).toISOString().slice(11, 16);

type Log = { agentId: string; outcome: string; durationSec: number | null; startedAt: Date; channel: string; campaignId: string | null };

/** The numbers for a set of calls (one agent, one day, one campaign…). */
function sum(ls: Log[]) {
  const calls = ls.filter((l) => l.channel !== "whatsapp");
  const n = (...v: string[]) => ls.filter((l) => v.includes(l.outcome)).length;
  // Reached = interested, call back, not interested, do not call, WhatsApp sent. Not reached = not answered / busy,
  // voicemail, switched off, wrong number.
  const reached = ls.filter((l) => outcome(l.outcome)?.reached).length;
  const timed = calls.filter((l) => (l.durationSec ?? 0) > 0);
  const talk = ls.reduce((s, l) => s + (l.durationSec ?? 0), 0);
  const days = new Set(ls.map((l) => pkDate(l.startedAt))).size;
  const interested = n("interested");
  return {
    calls: calls.length, whatsapp: ls.length - calls.length, reached, reachPct: ls.length ? Math.round((reached / ls.length) * 100) : 0,
    notReached: n("not_answered", "busy", "voicemail", "switched_off", "wrong_number"),
    interested, interestedPct: reached ? Math.round((interested / reached) * 100) : 0,
    callbacks: n("callback"), notInterested: n("not_interested", "do_not_call"), notAnswered: n("not_answered", "busy"), voicemail: n("voicemail"),
    switchedOff: n("switched_off"), wrong: n("wrong_number"), duplicate: n("already_customer"), inbound: n("inbound_answered", "inbound_missed"),
    talkMin: Math.round(talk / 60), avgSec: timed.length ? Math.round(timed.reduce((s, l) => s + (l.durationSec ?? 0), 0) / timed.length) : 0,
    days, perDay: days ? Math.round(calls.length / days) : 0,
  };
}
export type CallNumbers = ReturnType<typeof sum>;

type Opt = { agentId?: string; agentIds?: string[]; campaignId?: string; /** Campaigns / batches picked (see scopeFilter). */ extra?: Prisma.CallLogWhereInput | null };
const where = (from: Date, to: Date, o: Opt): Prisma.CallLogWhereInput => ({
  startedAt: { gte: from, lt: to }, ...(o.agentId ? { agentId: o.agentId } : o.agentIds ? { agentId: { in: o.agentIds } } : {}), ...(o.campaignId ? { campaignId: o.campaignId } : {}),
  ...(o.extra ? { AND: [o.extra] } : {}),
});

/**
 * Several campaigns and batches at once. Values: "c:<campaign>", "b:<batch>" (the batch with its 2nd round),
 * "b1:<batch>" (1st round only), "b2:<batch>" (its 2nd round only). Numbers that went to the 2nd round move to the
 * 2nd-round batch, so a batch's calls are its own numbers plus its 2nd round's; the round is told apart by the time
 * the 2nd round started.
 */
export async function scopeFilter(values: string[]): Promise<Prisma.CallLogWhereInput | null> {
  const parsed = values.map((v) => v.split(":") as [string, string]).filter(([k, id]) => id && ["c", "b", "b1", "b2"].includes(k));
  if (!parsed.length) return null;
  const batchIds = parsed.filter(([k]) => k !== "c").map(([, id]) => id);
  const kids = batchIds.length ? await db.callBatch.findMany({ where: { parentId: { in: batchIds } }, select: { id: true, parentId: true, createdAt: true } }) : [];
  const or: Prisma.CallLogWhereInput[] = [];
  for (const [k, id] of parsed) {
    if (k === "c") { or.push({ campaignId: id }); continue; }
    const kid = kids.find((x) => x.parentId === id);
    const both = { target: { batchId: { in: [id, ...(kid ? [kid.id] : [])] } } };
    if (k === "b") or.push(both);
    else if (k === "b1") or.push(kid ? { ...both, startedAt: { lt: kid.createdAt } } : both);
    else if (kid) or.push({ target: { batchId: kid.id }, startedAt: { gte: kid.createdAt } });
  }
  return or.length ? { OR: or } : { id: "none" };
}
const SELECT = { agentId: true, outcome: true, durationSec: true, startedAt: true, channel: true, campaignId: true } as const;

/** One line per agent, most calls first, plus the team total. */
export async function agentsDetailed(from: Date, to: Date, o: Opt = {}) {
  await loadOutcomeSettings();
  const logs = await db.callLog.findMany({ where: where(from, to, o), select: SELECT });
  const by = new Map<string, Log[]>();
  for (const l of logs) { const a = by.get(l.agentId); if (a) a.push(l); else by.set(l.agentId, [l]); }
  const users = new Map((await db.user.findMany({ where: { id: { in: [...by.keys()] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const rows = [...by.entries()].map(([id, ls]) => ({ id, name: users.get(id) ?? "—", ...sum(ls) })).sort((a, b) => b.calls - a.calls);
  return { rows, total: sum(logs) };
}

/** One person's report for the period. */
export async function personReport(agentId: string, from: Date, to: Date, o: Opt = {}) {
  await loadOutcomeSettings();
  const logs = await db.callLog.findMany({ where: where(from, to, { ...o, agentId }), select: SELECT, orderBy: { startedAt: "asc" } });
  const byDay = new Map<string, Log[]>();
  for (const l of logs) { const k = pkDate(l.startedAt); const a = byDay.get(k); if (a) a.push(l); else byDay.set(k, [l]); }
  const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, ls]) => ({ date, first: pkTime(ls[0]!.startedAt), last: pkTime(ls.at(-1)!.startedAt), ...sum(ls) }));
  const byCamp = new Map<string, Log[]>();
  for (const l of logs) { const k = l.campaignId ?? ""; const a = byCamp.get(k); if (a) a.push(l); else byCamp.set(k, [l]); }
  const names = new Map((await db.callCampaign.findMany({ where: { id: { in: [...byCamp.keys()].filter(Boolean) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  const campaigns = [...byCamp.entries()].map(([id, ls]) => ({ id, name: id ? names.get(id) ?? "Deleted campaign" : "No campaign (keypad / inbound)", ...sum(ls) })).sort((a, b) => b.calls - a.calls);
  const outcomes = new Map<string, number>();
  for (const l of logs) { const k = outcome(l.outcome)?.label ?? l.outcome; outcomes.set(k, (outcomes.get(k) ?? 0) + 1); }
  const hours = Array.from({ length: 24 }, () => 0);
  for (const l of logs) if (l.channel !== "whatsapp") hours[new Date(+l.startedAt + PK).getUTCHours()]!++;
  const latest = await db.callLog.findMany({ where: where(from, to, { ...o, agentId }), orderBy: { startedAt: "desc" }, take: 50, include: { target: { select: { name: true, leadId: true } } } });
  return { total: sum(logs), days, campaigns, outcomes: [...outcomes.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n })), hours, latest };
}

/** Calls per Karachi day in the period (for trend charts); every day in the range, zeros included. */
export async function dailyTrend(from: Date, to: Date, o: Opt = {}) {
  await loadOutcomeSettings();
  const logs = await db.callLog.findMany({ where: { ...where(from, to, o), channel: { not: "whatsapp" } }, select: { startedAt: true, outcome: true } });
  const by = new Map<string, { calls: number; reached: number; interested: number }>();
  for (const l of logs) {
    const k = pkDate(l.startedAt);
    const c = by.get(k) ?? { calls: 0, reached: 0, interested: 0 };
    c.calls++; if (outcome(l.outcome)?.reached) c.reached++; if (l.outcome === "interested") c.interested++;
    by.set(k, c);
  }
  const out: { date: string; calls: number; reached: number; interested: number }[] = [];
  const seen = new Set<string>();
  for (let t = +from; t < +to; t += 86_400_000) { const k = pkDate(new Date(t)); if (!seen.has(k)) { seen.add(k); out.push({ date: k, ...(by.get(k) ?? { calls: 0, reached: 0, interested: 0 }) }); } }
  // Long ranges: start at the first day with calls and keep the last 120 days so the bars stay readable.
  const first = out.findIndex((d) => d.calls > 0);
  return (first < 0 ? out.slice(-31) : out.slice(first)).slice(-120);
}
