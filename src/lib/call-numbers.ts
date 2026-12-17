// Calls → Manage → Numbers: find numbers across every campaign by campaign, batch, agent, status, result, round or
// text, then download them or act on all of them at once (move to a batch / campaign / agent, call again, DNC, remove).
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { phoneKey } from "./crm-shared";

export type NumberFilters = { campaign?: string; batch?: string; agent?: string; status?: string; outcome?: string; round?: string; q?: string };
export const FILTER_KEYS = ["campaign", "batch", "agent", "status", "outcome", "round", "q"] as const;

export function numbersWhere(f: NumberFilters): Prisma.CallTargetWhereInput {
  const and: Prisma.CallTargetWhereInput[] = [];
  if (f.campaign) and.push({ campaignId: f.campaign });
  // A batch with its 2nd round (numbers that went on to the 2nd round are in that batch now).
  if (f.batch) and.push({ OR: [{ batchId: f.batch }, { batch: { parentId: f.batch } }] });
  if (f.agent === "none") and.push({ assigneeId: null }); else if (f.agent) and.push({ assigneeId: f.agent });
  if (f.status) and.push({ status: f.status });
  if (f.outcome === "none") and.push({ outcome: null }); else if (f.outcome) and.push({ outcome: f.outcome });
  if (f.round === "1" || f.round === "2") and.push({ round: Number(f.round) });
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    and.push({ OR: [{ name: { contains: q } }, { notes: { contains: q } }, ...(digits.length >= 4 ? [{ phoneKey: { contains: (digits.length >= 10 ? phoneKey(q) : null) ?? digits } }] : [])] });
  }
  return and.length ? { AND: and } : {};
}

export const pickFilters = (sp: Record<string, string | undefined>): NumberFilters =>
  Object.fromEntries(FILTER_KEYS.map((k) => [k, sp[k]?.trim() || undefined]).filter(([, v]) => v)) as NumberFilters;

/**
 * Apply an action to numbers (by id, or every number matching the filters). Returns how many changed and a message.
 * move_batch: into that batch (its campaign and agent); move_campaign: into that campaign, unassigned, no batch —
 * numbers already in that campaign are left where they are.
 */
export async function applyToNumbers(op: string, value: string, sel: { ids?: string[]; filters?: NumberFilters }, by: { id: string; name: string }) {
  const where: Prisma.CallTargetWhereInput = sel.ids?.length ? { id: { in: sel.ids } } : sel.filters ? numbersWhere(sel.filters) : { id: "none" };
  if (!sel.ids?.length && !Object.keys(sel.filters ?? {}).length) return { error: "Pick some numbers or set a filter first (not every number in AMS at once)." };
  let n = 0, msg = "";
  if (op === "delete") { n = (await db.callTarget.deleteMany({ where })).count; msg = "removed"; }
  else if (op === "unassign") { n = (await db.callTarget.updateMany({ where, data: { assigneeId: null, batchId: null } })).count; msg = "back to unassigned"; }
  else if (op === "assign") {
    if (!(await db.user.findFirst({ where: { id: value, active: true } }))) return { error: "Choose an agent." };
    n = (await db.callTarget.updateMany({ where, data: { assigneeId: value, givenById: by.id, givenAt: new Date() } })).count; msg = "given to the agent";
  } else if (op === "reset") { n = (await db.callTarget.updateMany({ where, data: { status: "new", outcome: null, attempts: 0, callbackAt: null } })).count; msg = "set to call again"; }
  else if (op === "dnc") {
    const rows = await db.callTarget.findMany({ where, select: { phoneKey: true } });
    for (const k of new Set(rows.map((r) => r.phoneKey))) await db.dncNumber.upsert({ where: { phoneKey: k }, update: {}, create: { phoneKey: k, reason: `Bulk, by ${by.name}` } });
    n = (await db.callTarget.updateMany({ where, data: { status: "dnc" } })).count; msg = "put on the do-not-call list";
  } else if (op === "move_batch") {
    const b = await db.callBatch.findUnique({ where: { id: value }, select: { id: true, campaignId: true, assigneeId: true, name: true } });
    if (!b) return { error: "Choose the batch." };
    const rows = await db.callTarget.findMany({ where, select: { id: true, campaignId: true, phoneKey: true } });
    const there = new Set((await db.callTarget.findMany({ where: { campaignId: b.campaignId, phoneKey: { in: rows.filter((r) => r.campaignId !== b.campaignId).map((r) => r.phoneKey) } }, select: { phoneKey: true } })).map((r) => r.phoneKey));
    const ids = rows.filter((r) => r.campaignId === b.campaignId || !there.has(r.phoneKey)).map((r) => r.id);
    n = (await db.callTarget.updateMany({ where: { id: { in: ids } }, data: { batchId: b.id, campaignId: b.campaignId, assigneeId: b.assigneeId, ...(b.assigneeId ? { givenById: by.id, givenAt: new Date() } : {}) } })).count;
    msg = `moved to ${b.name}${rows.length - ids.length ? ` (${rows.length - ids.length} already in that campaign, left as they were)` : ""}`;
  } else if (op === "move_campaign") {
    const c = await db.callCampaign.findUnique({ where: { id: value }, select: { id: true, name: true } });
    if (!c) return { error: "Choose the campaign." };
    const rows = await db.callTarget.findMany({ where, select: { id: true, campaignId: true, phoneKey: true } });
    const there = new Set((await db.callTarget.findMany({ where: { campaignId: c.id, phoneKey: { in: rows.map((r) => r.phoneKey) } }, select: { phoneKey: true } })).map((r) => r.phoneKey));
    const ids = rows.filter((r) => r.campaignId !== c.id && !there.has(r.phoneKey)).map((r) => r.id);
    n = (await db.callTarget.updateMany({ where: { id: { in: ids } }, data: { campaignId: c.id, batchId: null, assigneeId: null, status: "new", outcome: null, attempts: 0, callbackAt: null, round: 1 } })).count;
    msg = `moved to ${c.name} (unassigned, ready to call)${rows.length - ids.length ? ` · ${rows.length - ids.length} were already in it` : ""}`;
  } else return { error: "Choose what to do." };
  return { n, message: `${n.toLocaleString()} number(s) ${msg}.` };
}
