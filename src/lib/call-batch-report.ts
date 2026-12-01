// Calls → one batch from start to finish: the 1st round and, when the agent completed it, the 2nd round of not
// answered / call back / voicemail / switched off / wrong numbers. Shown as a page, copied for WhatsApp, sent to
// supervisors when a round is completed, and downloadable as Excel.
import { db } from "./db";
import { OUTCOMES, outcome } from "./calls";

const ORDER = ["interested", "callback", "not_interested", "not_answered", "busy", "voicemail", "switched_off", "wrong_number", "already_customer", "whatsapp_sent"];
const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? 99 : i; };

/** The 1st-round batch of any batch (a 2nd-round batch points to it, or is named "2nd round · <name>"). */
export async function rootBatch(batchId: string) {
  const b = await db.callBatch.findUnique({ where: { id: batchId } });
  if (!b) return null;
  if (b.parentId) return (await db.callBatch.findUnique({ where: { id: b.parentId } })) ?? b;
  const m = /^2nd round · (.+)$/.exec(b.name);
  if (m) return (await db.callBatch.findFirst({ where: { campaignId: b.campaignId, name: m[1], id: { not: b.id } } })) ?? b;
  return b;
}

export async function secondRoundOf(b: { id: string; campaignId: string; name: string }) {
  return (await db.callBatch.findFirst({ where: { parentId: b.id } })) ?? db.callBatch.findFirst({ where: { campaignId: b.campaignId, name: `2nd round · ${b.name}`.slice(0, 190) } });
}

export type RoundStats = {
  numbers: number; called: number; calls: number; reached: number; talkMin: number; first: Date | null; last: Date | null;
  outcomes: { key: string; label: string; n: number }[]; interested: number; leads: number; left: number;
};

export async function batchReport(batchId: string) {
  const b = await rootBatch(batchId);
  if (!b) return null;
  const r2 = await secondRoundOf(b);
  const [campaign, agent, giver, targets] = await Promise.all([
    db.callCampaign.findUnique({ where: { id: b.campaignId }, select: { id: true, name: true, kind: true } }),
    b.assigneeId ? db.user.findUnique({ where: { id: b.assigneeId }, select: { id: true, name: true } }) : null,
    b.givenById ? db.user.findUnique({ where: { id: b.givenById }, select: { name: true } }) : null,
    db.callTarget.findMany({ where: { batchId: { in: [b.id, ...(r2 ? [r2.id] : [])] } }, select: { id: true, name: true, phone: true, batchId: true, round: true, status: true, outcome: true, leadId: true, notes: true, attempts: true, lastCalledAt: true } }),
  ]);
  const logs = targets.length ? await db.callLog.findMany({ where: { targetId: { in: targets.map((t) => t.id) } }, orderBy: { startedAt: "asc" }, select: { targetId: true, outcome: true, durationSec: true, startedAt: true, agentId: true, notes: true } }) : [];
  // Calls before the 2nd round was made belong to the 1st round.
  const cut = r2 ? +r2.createdAt : Infinity;
  const round = (n: 1 | 2): RoundStats => {
    const mine = n === 1 ? targets : targets.filter((t) => t.batchId === r2?.id);
    const ids = new Set(mine.map((t) => t.id));
    const ls = logs.filter((l) => ids.has(l.targetId!) && (n === 1 ? +l.startedAt < cut : +l.startedAt >= cut));
    const lastOf = new Map<string, string>();
    for (const l of ls) lastOf.set(l.targetId!, l.outcome);
    // 2nd round: numbers not called yet keep no result; 1st round: the result each number had when the round ended.
    const counts = new Map<string, number>();
    for (const o of lastOf.values()) counts.set(o, (counts.get(o) ?? 0) + 1);
    const interested = counts.get("interested") ?? 0;
    const leads = mine.filter((t) => t.leadId && lastOf.get(t.id) === "interested").length;
    return {
      numbers: mine.length, called: lastOf.size, calls: ls.length, reached: ls.filter((l) => outcome(l.outcome)?.reached).length,
      talkMin: Math.round(ls.reduce((s, l) => s + (l.durationSec ?? 0), 0) / 60), first: ls[0]?.startedAt ?? null, last: ls.at(-1)?.startedAt ?? null,
      outcomes: [...counts.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([key, n]) => ({ key, label: outcome(key)?.label ?? key, n })),
      interested, leads, left: mine.length - lastOf.size,
    };
  };
  const first = round(1), second = r2 ? round(2) : null;
  // Where every number ended up: its latest result over both rounds.
  const finalOf = new Map<string, string>();
  for (const l of logs) finalOf.set(l.targetId!, l.outcome);
  const interested = [...finalOf.values()].filter((o) => o === "interested").length;
  const notReached = targets.filter((t) => !outcome(finalOf.get(t.id))?.reached).length;
  return {
    batch: b, second: r2, campaign, agent, giver: giver?.name ?? null, first, secondStats: second, targets, logs, finalOf,
    total: { numbers: targets.length, interested, leads: targets.filter((t) => t.leadId).length, notReached, calls: logs.length, talkMin: Math.round(logs.reduce((s, l) => s + (l.durationSec ?? 0), 0) / 60) },
    done: !!b.completedAt && (!r2 || !!r2.completedAt),
  };
}
export type BatchReport = NonNullable<Awaited<ReturnType<typeof batchReport>>>;

const day = (d: Date | null) => (d ? new Date(+d + 5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ") : "—");
const pct = (a: number, b: number) => (b ? ` (${Math.round((a / b) * 100)}%)` : "");
const roundLines = (s: RoundStats) => [
  `Numbers = ${s.numbers} · called ${s.called}${s.left ? ` · not called ${s.left}` : ""}`,
  `Calls made = ${s.calls} · reached ${s.reached} · talk ${s.talkMin} min`,
  ...s.outcomes.map((o) => `${o.label} = ${o.n}`),
];

/** The batch as WhatsApp text (*bold*). */
export function batchReportText(r: BatchReport) {
  return [
    `*BATCH REPORT – ${r.batch.name}*`,
    `Agent: ${r.agent?.name ?? "—"} · Campaign: ${r.campaign?.name ?? "—"}`,
    `Given ${day(r.batch.createdAt)}${r.giver ? ` by ${r.giver}` : ""}${r.done ? ` · finished ${day(r.second?.completedAt ?? r.batch.completedAt)}` : ""}`,
    "",
    `*1st round*${r.batch.completedAt ? ` (completed ${day(r.batch.completedAt)})` : " (in progress)"}`,
    ...roundLines(r.first),
    ...(r.secondStats && r.second ? ["", `*2nd round*${r.second.completedAt ? ` (completed ${day(r.second.completedAt)})` : " (in progress)"}`, ...roundLines(r.secondStats)] : []),
    "",
    "*Result*",
    `Interested = *${r.total.interested}*${pct(r.total.interested, r.total.numbers)} · sent to CRM ${r.total.leads}`,
    `Never reached = ${r.total.notReached}${pct(r.total.notReached, r.total.numbers)}`,
    `Total calls = ${r.total.calls} · talk ${r.total.talkMin} min`,
  ].join("\n");
}

export const OUTCOME_ORDER = ORDER;
export const OUTCOME_LIST = OUTCOMES;
