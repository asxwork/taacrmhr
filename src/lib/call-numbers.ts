// Calls → Manage → Numbers: find numbers across every campaign by campaign, batch, agent, status, result, round or
// text, then download them or act on all of them at once (move to a batch / campaign / agent, call again, DNC, remove).
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { phoneKey } from "./crm-shared";

export type NumberFilters = { campaign?: string; batch?: string; agent?: string; status?: string; outcome?: string; round?: string; q?: string; pfx?: string };
export const FILTER_KEYS = ["campaign", "batch", "agent", "status", "outcome", "round", "q", "pfx"] as const;

// Country codes, longest first when matching. Pakistani numbers are stored as 03…/021… (no +92).
const CODES: Record<string, string> = {
  "1": "USA / Canada", "7": "Russia / Kazakhstan", "20": "Egypt", "27": "South Africa", "30": "Greece", "31": "Netherlands", "32": "Belgium", "33": "France", "34": "Spain", "39": "Italy", "41": "Switzerland", "43": "Austria", "44": "UK", "45": "Denmark", "46": "Sweden", "47": "Norway", "48": "Poland", "49": "Germany",
  "60": "Malaysia", "61": "Australia", "62": "Indonesia", "63": "Philippines", "64": "New Zealand", "65": "Singapore", "66": "Thailand", "81": "Japan", "82": "South Korea", "86": "China", "90": "Turkey", "91": "India", "92": "Pakistan", "93": "Afghanistan", "94": "Sri Lanka", "98": "Iran",
  "212": "Morocco", "234": "Nigeria", "254": "Kenya", "353": "Ireland", "880": "Bangladesh", "960": "Maldives", "961": "Lebanon", "962": "Jordan", "963": "Syria", "964": "Iraq", "965": "Kuwait", "966": "Saudi Arabia", "967": "Yemen", "968": "Oman", "970": "Palestine", "971": "UAE", "972": "Israel", "973": "Bahrain", "974": "Qatar", "977": "Nepal",
};
/** “+971 UAE” for a stored number key (03… is Pakistan). */
export function countryOf(key: string): { code: string; name: string } {
  let d = key.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) return { code: "92", name: "Pakistan" };
  for (const len of [3, 2, 1]) { const c = d.slice(0, len); if (CODES[c]) return { code: c, name: CODES[c] }; }
  return { code: d.slice(0, 3) || "?", name: "Other" };
}
/** “+4420, +971, 0300” → stored-key starts. +92… and 0… are Pakistan (stored 0…). */
export function prefixStarts(p: string): string[] {
  let d = p.replace(/\D/g, "");
  if (!d) return [];
  if (/^\s*00/.test(p)) d = d.replace(/^00/, "");
  if (d.startsWith("92")) return ["0" + d.slice(2), "92" + d.slice(2), "0092" + d.slice(2)];
  if (d.startsWith("0")) return [d];
  return [d, "00" + d];
}

export function numbersWhere(f: NumberFilters): Prisma.CallTargetWhereInput {
  const and: Prisma.CallTargetWhereInput[] = [];
  if (f.campaign) and.push({ campaignId: f.campaign });
  // A batch with its 2nd round (numbers that went on to the 2nd round are in that batch now).
  if (f.batch) and.push({ OR: [{ batchId: f.batch }, { batch: { parentId: f.batch } }] });
  if (f.agent === "none") and.push({ assigneeId: null }); else if (f.agent) and.push({ assigneeId: f.agent });
  if (f.status) and.push({ status: f.status });
  if (f.outcome === "none") and.push({ outcome: null }); else if (f.outcome) and.push({ outcome: f.outcome });
  if (f.round === "1" || f.round === "2") and.push({ round: Number(f.round) });
  // Country code / starting digits: “+44, +971” any of; “-+92” = not those.
  if (f.pfx) {
    const parts = f.pfx.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
    const inc = parts.filter((x) => !x.startsWith("-")).flatMap(prefixStarts), exc = parts.filter((x) => x.startsWith("-")).flatMap((x) => prefixStarts(x.slice(1)));
    // Pakistan "0…" must not catch "00…" international numbers.
    const cond = (st: string): Prisma.CallTargetWhereInput => (st === "0" ? { AND: [{ phoneKey: { startsWith: "0" } }, { NOT: { phoneKey: { startsWith: "00" } } }] } : { phoneKey: { startsWith: st } });
    if (inc.length) and.push({ OR: inc.map(cond) });
    for (const st of exc) and.push({ NOT: cond(st) });
  }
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
  } else if (op === "fresh") {
    // Fresh start: keep what happened so far (agent, result, remarks, tries), then give the numbers clean to the new
    // agent in a new named batch. They don't see the earlier feedback; supervisors and reports still do.
    const [rawName, agentId] = value.split("|");
    const name = (rawName ?? "").trim().slice(0, 120) || `Fresh round · ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
    const agent = agentId ? await db.user.findFirst({ where: { id: agentId, active: true }, select: { id: true, name: true } }) : null;
    const rows = await db.callTarget.findMany({ where: { AND: [where, { status: { not: "dnc" } }] }, select: { id: true, campaignId: true, assigneeId: true, status: true, outcome: true, notes: true, attempts: true, lastCalledAt: true, batch: { select: { name: true } } } });
    const worked = rows.filter((t) => t.attempts > 0 || t.outcome || t.notes);
    for (let i = 0; i < worked.length; i += 500) await db.callTargetPast.createMany({ data: worked.slice(i, i + 500).map((t) => ({ targetId: t.id, agentId: t.assigneeId, status: t.status, outcome: t.outcome, notes: t.notes, attempts: t.attempts, lastCalledAt: t.lastCalledAt, batchName: t.batch?.name ?? null, endedById: by.id })) });
    const byCamp = new Map<string, string[]>();
    for (const t of rows) byCamp.set(t.campaignId, [...(byCamp.get(t.campaignId) ?? []), t.id]);
    const camps = new Map((await db.callCampaign.findMany({ where: { id: { in: [...byCamp.keys()] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    const now = new Date();
    for (const [cid, ids] of byCamp) {
      const b = await db.callBatch.create({ data: { campaignId: cid, name: await batchName(cid, byCamp.size > 1 ? `${name} · ${camps.get(cid) ?? ""}` : name, agent), assigneeId: agent?.id ?? null, givenById: agent ? by.id : null } });
      for (let i = 0; i < ids.length; i += 1000) n += (await db.callTarget.updateMany({ where: { id: { in: ids.slice(i, i + 1000) } }, data: { batchId: b.id, assigneeId: agent?.id ?? null, status: "new", outcome: null, notes: null, attempts: 0, callbackAt: null, round: 1, freshSince: now, givenById: agent ? by.id : null, givenAt: agent ? now : null } })).count;
    }
    if (agent && agent.id !== by.id) await (await import("./notify")).notify(agent.id, `${by.name} gave you ${n.toLocaleString()} number(s) to call`, { body: `New batch “${name}”. They're in your dialer now.`, link: "/calls" }).catch(() => {});
    msg = `given a fresh start in “${name}”${agent ? ` for ${agent.name}` : " (unassigned)"} — earlier results kept for ${worked.length.toLocaleString()} of them`;
  } else if (op === "new_batch") {
    // A new named batch from these numbers (per campaign), unassigned or straight to an agent; ready to call again.
    const [rawName, agentId] = value.split("|");
    const name = (rawName ?? "").trim().slice(0, 120);
    if (!name) return { error: "Type a name for the new batch." };
    const agent = agentId ? await db.user.findFirst({ where: { id: agentId, active: true }, select: { id: true, name: true } }) : null;
    const rows = await db.callTarget.findMany({ where: { AND: [where, { status: { not: "dnc" } }] }, select: { id: true, campaignId: true } });
    const byCamp = new Map<string, string[]>();
    for (const t of rows) byCamp.set(t.campaignId, [...(byCamp.get(t.campaignId) ?? []), t.id]);
    const camps = new Map((await db.callCampaign.findMany({ where: { id: { in: [...byCamp.keys()] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    for (const [cid, ids] of byCamp) {
      const b = await db.callBatch.create({ data: { campaignId: cid, name: await batchName(cid, byCamp.size > 1 ? `${name} · ${camps.get(cid) ?? ""}` : name, agent), assigneeId: agent?.id ?? null, givenById: agent ? by.id : null } });
      for (let i = 0; i < ids.length; i += 1000) n += (await db.callTarget.updateMany({ where: { id: { in: ids.slice(i, i + 1000) } }, data: { batchId: b.id, assigneeId: agent?.id ?? null, status: "new", outcome: null, attempts: 0, callbackAt: null, round: 1, ...(agent ? { givenById: by.id, givenAt: new Date() } : { givenById: null, givenAt: null }) } })).count;
    }
    msg = `put in the new batch “${name}”${byCamp.size > 1 ? ` (${byCamp.size} batches, one per campaign)` : ""}${agent ? "" : ", unassigned"}, ready to call`;
  } else return { error: "Choose what to do." };
  return { n, message: `${n.toLocaleString()} number(s) ${msg}.` };
}

/** "Batch 4 · UAE · Urwah": the next batch number in the campaign, the name typed, and the agent (unless the name already has it). */
async function batchName(campaignId: string, name: string, agent: { name: string } | null) {
  const no = (await db.callBatch.count({ where: { campaignId, parentId: null, NOT: { name: { startsWith: "2nd round" } } } })) + 1;
  const who = agent && !name.toLowerCase().includes(agent.name.toLowerCase()) ? ` · ${agent.name}` : "";
  return `Batch ${no} · ${name}${who}`.slice(0, 190);
}
