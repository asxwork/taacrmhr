// Calls app (CSR calling centre): campaigns of numbers split into per-agent batches, an agent queue, call
// outcomes with retries and callbacks, do-not-call, and turning interested callers into CRM leads.
// The softphone (lib/softphone.ts) links calls to the PBX through CallLog.pbxCallId and recordings.
import { addHours } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { phoneKey } from "./crm-shared";
import { ingestLead } from "./lead-intake";
import type { SessionUser } from "./auth";
import { scopeFor, teamUserIds } from "./permissions";

export const OUTCOMES = [
  { value: "interested", label: "Interested", tone: "green", reached: true, final: true },
  { value: "callback", label: "Call back", tone: "blue", reached: true, final: false },
  // Not interested = they said no this time (not called again in this campaign).
  { value: "not_interested", label: "Not interested", tone: "red", reached: true, final: true },
  // Do not call = never call this number again: it also goes on the do-not-call list (every campaign skips it).
  { value: "do_not_call", label: "Do not call / Never call again", tone: "red", reached: true, final: true },
  { value: "not_answered", label: "Not answered / Busy", tone: "amber", reached: false, final: false },
  { value: "voicemail", label: "Voicemail", tone: "amber", reached: false, final: false },
  { value: "switched_off", label: "Switched off", tone: "amber", reached: false, final: false },
  { value: "wrong_number", label: "Wrong number", tone: "red", reached: false, final: true },
  { value: "already_customer", label: "Duplicate number", tone: "violet", reached: false, final: true },
  { value: "whatsapp_sent", label: "WhatsApp sent", tone: "teal", reached: true, final: false }, // they were reached on WhatsApp
] as const;
/** Choices no longer offered, still named in History and Reports for calls logged with them. */
export const OLD_OUTCOMES = [
  { value: "busy", label: "Busy", tone: "amber", reached: false, final: false },
] as const;
export type Outcome = (typeof OUTCOMES)[number]["value"];
/** Logged automatically by the softphone (not offered to agents as a choice). */
export const AUTO_OUTCOMES = [
  { value: "inbound_answered", label: "Inbound · answered", tone: "green", reached: true, final: false },
  { value: "inbound_missed", label: "Inbound · missed", tone: "red", reached: false, final: false },
  { value: "manual_call", label: "Keypad call", tone: "blue", reached: true, final: false },
] as const;
/**
 * The dialer's result buttons are the owner's to shape (Calls → Manage → Result buttons): rename or hide the built-in
 * ones, change their order, and add new ones with a colour, whether they count as reached, and what happens to the
 * number (finished, comes back / 2nd round, or do not call). Kept in one setting; read through a 30-second cache so
 * outcome() stays synchronous everywhere.
 */
export type OutcomeAfter = "done" | "retry" | "dnc";
export type CustomOutcome = { value: string; label: string; tone: string; reached: boolean; after: OutcomeAfter };
export type OutcomeSettings = { labels?: Record<string, string>; hidden?: string[]; order?: string[]; custom?: CustomOutcome[] };
export type OutcomeDef = { value: string; label: string; tone: string; reached: boolean; final: boolean; after?: OutcomeAfter; custom?: boolean };
export const OUTCOME_SETTINGS_KEY = "calls.outcomes";
const outcomeCache = { at: 0, s: {} as OutcomeSettings };
export async function loadOutcomeSettings(force = false): Promise<OutcomeSettings> {
  if (force || Date.now() - outcomeCache.at > 30_000) {
    try { outcomeCache.s = JSON.parse((await db.setting.findUnique({ where: { key: OUTCOME_SETTINGS_KEY } }))?.value || "{}"); } catch { outcomeCache.s = {}; }
    outcomeCache.at = Date.now();
  }
  return outcomeCache.s;
}
const customDef = (c: CustomOutcome): OutcomeDef => ({ value: c.value, label: c.label, tone: c.tone, reached: c.reached, final: c.after !== "retry", after: c.after, custom: true });
export const outcome = (v: string | null | undefined): OutcomeDef | undefined => {
  const custom = outcomeCache.s.custom?.find((c) => c.value === v);
  if (custom) return customDef(custom);
  const base: OutcomeDef | undefined = OUTCOMES.find((o) => o.value === v) ?? AUTO_OUTCOMES.find((o) => o.value === v) ?? OLD_OUTCOMES.find((o) => o.value === v);
  const label = v ? outcomeCache.s.labels?.[v] : undefined;
  return base && label ? { ...base, label } : base;
};
/** Every result an agent can pick, in the owner's order (hidden ones left out unless asked for). */
export async function dialerOutcomes(opts: { withHidden?: boolean } = {}): Promise<(OutcomeDef & { hidden: boolean })[]> {
  const s = await loadOutcomeSettings();
  const hidden = new Set(s.hidden ?? []);
  const all: OutcomeDef[] = [...OUTCOMES.map((o) => outcome(o.value)!), ...(s.custom ?? []).map(customDef)];
  const order = s.order ?? [];
  const pos = (v: string) => { const i = order.indexOf(v); return i < 0 ? 1000 + all.findIndex((o) => o.value === v) : i; };
  return all.sort((a, b) => pos(a.value) - pos(b.value)).map((o) => ({ ...o, hidden: hidden.has(o.value) })).filter((o) => opts.withHidden || !o.hidden);
}
/** A result an agent may save (built-in or added by the owner, and not hidden). */
export async function isPickableOutcome(v: string) { return (await dialerOutcomes()).some((o) => o.value === v); }

/** Hours before an unanswered number comes back to the agent. */
export const RETRY_AFTER_HOURS = 3;

/** The agent's queue in calling order: due callbacks, new numbers, then retries whose wait is over. */
export function queueWhere(agentId: string, now = new Date(), campaignId?: string | null, batchId?: string | null): Prisma.CallTargetWhereInput {
  return {
    assigneeId: agentId, campaign: { status: "active" }, ...(campaignId ? { campaignId } : {}), ...(batchId ? { batchId } : {}),
    OR: [
      { status: "callback", callbackAt: { lte: now } },
      { status: "new" },
      // Not answered / busy / switched off: in CSR campaigns they don't come back while the agent works through the
      // list (100 numbers, 60 called → 40 left tomorrow). When the agent marks the campaign completed, they start
      // the 2nd round inside the same campaign. Sales campaigns still retry after a few hours.
      { status: "retry", campaign: { kind: "sales" }, OR: [{ lastCalledAt: null }, { lastCalledAt: { lte: addHours(now, -RETRY_AFTER_HOURS) } }] },
    ],
  };
}

/** The agent's next number; with campaignId only from that campaign (the campaign picked at the top of the dialer). */
const pkHour = (d = new Date()) => new Date(+d + 5 * 3_600_000).getUTCHours();

export async function nextTarget(agentId: string, campaignId?: string | null, opts: { bestTime?: boolean; batchId?: string | null } = {}) {
  const where = queueWhere(agentId, new Date(), campaignId, opts.batchId);
  // Best time to call: callbacks still come first; then retries (and new numbers known from other campaigns) that
  // usually pick up around this hour.
  const callback = await db.callTarget.findFirst({ where: { AND: [where, { status: "callback" }] }, include: { campaign: true, logs: { orderBy: { startedAt: "desc" }, take: 5 } }, orderBy: { callbackAt: "asc" } });
  if (callback) return callback;
  if (opts.bestTime) {
    const h = pkHour();
    const t = await db.callTarget.findFirst({
      where: { AND: [where, { status: { in: ["retry", "new"] }, bestHour: { in: [(h + 23) % 24, h, (h + 1) % 24] } }] }, include: { campaign: true, logs: { orderBy: { startedAt: "desc" }, take: 5 } },
      orderBy: [{ lastCalledAt: { sort: "asc", nulls: "first" } }, { position: { sort: "asc", nulls: "last" } }],
    });
    if (t) return t;
  }
  // Callbacks first, then new numbers in upload order, then retries (oldest attempt first).
  for (const status of ["new", "retry"]) {
    const t = await db.callTarget.findFirst({
      where: { AND: [where, { status }] }, include: { campaign: true, logs: { orderBy: { startedAt: "desc" }, take: 5 } },
      orderBy: status === "callback" ? { callbackAt: "asc" } : status === "new" ? [{ position: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] : { lastCalledAt: "asc" },
    });
    if (t) return t;
  }
  return null;
}

/** Saves a call (or WhatsApp) result and moves the number on: done, retry later, callback, or do-not-call. */
export async function recordOutcome(input: { targetId: string; agentId: string; outcome: Outcome | string; notes?: string | null; callbackAt?: Date | null; durationSec?: number | null; channel?: string; pbxCallId?: string | null }) {
  const t = await db.callTarget.findUnique({ where: { id: input.targetId }, include: { campaign: true } });
  if (!t) return { error: "Number not found." };
  await loadOutcomeSettings();
  const o = outcome(input.outcome);
  if (!o) return { error: "Choose an outcome." };
  if (input.outcome === "callback" && !input.callbackAt) return { error: "When should we call back?" };
  const attempts = input.outcome === "whatsapp_sent" ? t.attempts : t.attempts + 1;
  const dnc = input.outcome === "do_not_call" || o.after === "dnc";
  const status = dnc ? "dnc"
    : input.outcome === "callback" ? "callback"
    : o.final ? "done"
    : attempts >= t.campaign.maxAttempts && input.outcome !== "whatsapp_sent" ? "done" : "retry"; // WhatsApp sent: the next number comes; this one returns later for a call
  await db.callLog.create({
    data: { targetId: t.id, campaignId: t.campaignId, agentId: input.agentId, phone: t.phone, outcome: input.outcome, notes: input.notes ?? null, durationSec: input.durationSec ?? null, pbxCallId: input.pbxCallId ?? null, channel: input.channel ?? (input.outcome === "whatsapp_sent" ? "whatsapp" : "phone") },
  });
  await db.callTarget.update({
    where: { id: t.id },
    data: {
      status, outcome: input.outcome, attempts, lastCalledAt: new Date(), callbackAt: input.outcome === "callback" ? input.callbackAt : null,
      ...(o.reached && input.channel !== "whatsapp" && input.outcome !== "whatsapp_sent" && !input.outcome.startsWith("inbound") ? { bestHour: pkHour() } : {}),
      notes: input.notes ? [t.notes, input.notes].filter(Boolean).join("\n") : t.notes,
    },
  });
  if (dnc) await db.dncNumber.upsert({ where: { phoneKey: t.phoneKey }, update: {}, create: { phoneKey: t.phoneKey, reason: `Do not call (${t.campaign.name})` } });
  return { ok: true as const, status };
}

/** Sends the number to the CRM (duplicate check and lead rotation as for any incoming lead). */
export async function convertToLead(targetId: string, agentName: string, agentId?: string, agentIsSales = false) {
  const t = await db.callTarget.findUnique({ where: { id: targetId }, include: { campaign: true } });
  if (!t) return { error: "Number not found." };
  if (t.leadId) return { ok: true as const, leadId: t.leadId };
  const res = await ingestLead(
    { name: t.name ?? undefined, phone: t.phone, source: t.campaign.sourceName ?? undefined, campaign: t.campaign.name, csrAgent: agentName,
      sourceInfo: [`Calling team · ${t.campaign.name} · ${agentName}`, t.notes].filter(Boolean).join("\n") },
    "api",
    // A sales agent who sends a number to the CRM gets the lead themselves (sales campaigns, or a sales agent working
    // any campaign); CSR agents' leads go round the sales team.
    { id: `calls-${t.campaignId}`, name: `Calls: ${t.campaign.name}`, sourceName: t.campaign.sourceName ?? "CC", ...((t.campaign.kind === "sales" || agentIsSales) && agentId ? { assigneeIds: [agentId] } : {}) },
  );
  if (res.status === "ignored") return { error: "This number couldn't be turned into a lead." };
  await db.callTarget.update({ where: { id: t.id }, data: { leadId: res.leadId } });
  return { ok: true as const, leadId: res.leadId, merged: res.status === "merged" };
}

/**
 * Parses pasted or uploaded numbers: one per line, "phone" or "name, phone" or a CSV with a header row containing
 * a phone/mobile column (other columns are kept as extra info shown to the agent).
 */
export function parseNumbers(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const cells = (l: string) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
  const head = cells(lines[0]!).map((h) => h.toLowerCase());
  const phoneCol = head.findIndex((h) => /phone|mobile|number|cell|contact/.test(h));
  const nameCol = head.findIndex((h) => /name/.test(h));
  const hasHeader = phoneCol >= 0 && !/\d{7,}/.test(lines[0]!);
  const rows = (hasHeader ? lines.slice(1) : lines).map((l) => {
    const c = cells(l);
    if (hasHeader) {
      const extra = Object.fromEntries(head.map((h, i) => [h, c[i] ?? ""]).filter(([h, v], i) => v && i !== phoneCol && i !== nameCol && h));
      return { phone: c[phoneCol] ?? "", name: nameCol >= 0 ? c[nameCol] || null : null, extra: Object.keys(extra).length ? extra : null };
    }
    const phone = c.find((x) => /\d{7,}/.test(x.replace(/\D/g, ""))) ?? "";
    const name = c.find((x) => x && x !== phone && !/\d{5,}/.test(x)) ?? null;
    return { phone, name, extra: null as Record<string, string> | null };
  });
  return rows.filter((r) => (phoneKey(r.phone) ?? "").length >= 7);
}

/** Adds numbers to a campaign, skipping duplicates within the campaign and the do-not-call list. */
export async function importNumbers(campaignId: string, rows: ReturnType<typeof parseNumbers>, opts: { order?: boolean; /** Numbers already in the campaign come back fresh (not called yet, unassigned) instead of being skipped — except ones an agent still has to call. */ again?: boolean; /** Import every row, even the same number and name again (no repeat check). */ keepRepeats?: boolean } = {}) {
  const keys = rows.map((r) => phoneKey(r.phone)!);
  let again = 0;
  if (opts.again) {
    again = (await db.callTarget.updateMany({
      where: { campaignId, phoneKey: { in: keys }, status: { not: "dnc" }, NOT: { AND: [{ assigneeId: { not: null } }, { status: "new" }] } },
      data: { status: "new", outcome: null, attempts: 0, callbackAt: null, round: 1, batchId: null, assigneeId: null, givenById: null, givenAt: null },
    })).count;
  }
  const [existing, dnc] = await Promise.all([
    db.callTarget.findMany({ where: { campaignId, phoneKey: { in: keys } }, select: { phoneKey: true, name: true } }),
    db.dncNumber.findMany({ where: { phoneKey: { in: keys } }, select: { phoneKey: true } }),
  ]);
  // One contact = the number AND the person: an office line shared by several people (Apollo "corporate phone")
  // gives each of them their own row. Same number with the same (or no) name is a repeat.
  const who = (k: string, n: string | null | undefined) => `${k}|${(n ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
  const blocked = new Set(dnc.map((d) => d.phoneKey));
  const skip = new Set(existing.map((e) => who(e.phoneKey, e.name)));
  const unnamed = new Set(existing.filter((e) => !e.name).map((e) => e.phoneKey));
  const seen = new Set<string>();
  // Best time to call, already learned for these numbers in other campaigns.
  const known = new Map((await db.callTarget.findMany({ where: { phoneKey: { in: keys }, bestHour: { not: null } }, select: { phoneKey: true, bestHour: true }, orderBy: { lastCalledAt: "asc" } })).map((t) => [t.phoneKey, t.bestHour]));
  // Each number keeps its row in the file, after the numbers already in the campaign; the call order is then applied.
  const base = (await db.callTarget.aggregate({ where: { campaignId }, _max: { rowNo: true } }))._max.rowNo ?? 0;
  let row = base;
  const data = rows.flatMap((r) => {
    const key = phoneKey(r.phone)!;
    const id = who(key, r.name);
    if (blocked.has(key)) return [];
    if (!opts.keepRepeats && (skip.has(id) || seen.has(id) || (!r.name && (unnamed.has(key) || seen.has(who(key, null)))))) return [];
    seen.add(id);
    row++;
    return [{ campaignId, phone: r.phone, phoneKey: key, name: r.name, extra: r.extra ? JSON.stringify(r.extra) : null, rowNo: row, position: row, bestHour: known.get(key) ?? null }];
  });
  for (let i = 0; i < data.length; i += 500) await db.callTarget.createMany({ data: data.slice(i, i + 500) });
  const camp = await db.callCampaign.findUnique({ where: { id: campaignId }, select: { callOrder: true } });
  if (opts.order !== false && data.length && camp && camp.callOrder !== "top") await applyCallOrder(campaignId);
  return { added: data.length + again, again, duplicates: Math.max(0, rows.length - data.length - again - dnc.filter((d) => keys.includes(d.phoneKey)).length), dnc: dnc.length };
}

/**
 * Splits unassigned numbers into batches of `size`. With `plan` each agent gets their own number of batches (dealt in
 * turn, so a short list is shared fairly); without it, all remaining numbers are dealt round-robin to the agents.
 */
export async function makeBatches(campaignId: string, agentIds: string[], size: number, plan?: Record<string, number>, givenById?: string) {
  const free = await db.callTarget.findMany({ where: { campaignId, assigneeId: null, status: { in: ["new", "retry"] } }, select: { id: true }, orderBy: [{ position: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  if (!free.length || !agentIds.length) return { batches: 0, numbers: 0, left: free.length };
  const agents = (await db.user.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })).sort((a, b) => agentIds.indexOf(a.id) - agentIds.indexOf(b.id));
  // Batches are numbered per agent in each campaign (Huzaifa: Batch 1, 2…; Affan: Batch 1, 2…); 2nd rounds don't count.
  const have = new Map<string, number>();
  for (const a of agents) have.set(a.id, await batchCount(campaignId, a.id));
  // The order agents get batches in: one each per round, until everyone has their number (or numbers run out).
  const turns: { id: string; name: string }[] = [];
  if (plan) {
    const want = new Map(agents.map((a) => [a.id, Math.max(0, Math.floor(plan[a.id] ?? 0))]));
    for (let round = 0; turns.length * size < free.length && [...want.values()].some((n) => n > round); round++) {
      for (const a of agents) if ((want.get(a.id) ?? 0) > round) turns.push(a);
    }
  } else {
    for (let i = 0; i * size < free.length; i++) turns.push(agents[i % agents.length]!);
  }
  let made = 0, used = 0;
  for (const agent of turns) {
    const slice = free.slice(used, used + size);
    if (!slice.length) break;
    const no = (have.get(agent.id) ?? 0) + 1; have.set(agent.id, no);
    const batch = await db.callBatch.create({ data: { campaignId, name: `Batch ${no} · ${agent.name}`, assigneeId: agent.id, givenById: givenById ?? null } });
    await db.callTarget.updateMany({ where: { id: { in: slice.map((t) => t.id) } }, data: { batchId: batch.id, assigneeId: agent.id, givenById: givenById ?? null, givenAt: new Date() } });
    made++; used += slice.length;
  }
  return { batches: made, numbers: used, left: free.length - used };
}

/** People who can be given numbers: anyone whose roles allow working calls (Super Admins too, if asked). */
/**
 * People who can work a dialer. `kind` narrows it to a campaign's type: "csr" = the CSR Agent role, "sales" = everyone
 * else with dialer access (sales agents). Super Admins are listed for both.
 */
export async function callAgents(withSuperAdmins = true, kind?: "csr" | "sales") {
  const csr = { roles: { some: { role: { name: "CSR Agent" } } } };
  const dialer = { roles: { some: { role: { permissions: { some: { module: "calls", action: "edit" } } } } } };
  const narrow = kind === "csr" ? [dialer, csr] : kind === "sales" ? [dialer, { NOT: csr }] : [dialer];
  return db.user.findMany({
    where: { active: true, OR: [...(withSuperAdmins ? [{ isSuperAdmin: true }] : []), { AND: narrow }] },
    select: { id: true, name: true }, orderBy: { name: "asc" },
  });
}
export const CAMPAIGN_KINDS = [["csr", "CSR (calling team)"], ["sales", "Sales agents"]] as const;

/**
 * Calling supervisors: run campaigns (numbers, batches, assigning), the wallboard and everyone's reports. Super Admins,
 * and people whose role gives Calls → Assign for everyone. Anyone with the CSR Agent role is always an agent here
 * (their own queue, callbacks, history and report only), whatever else their roles allow.
 */
export const isCsrAgent = (user: Pick<SessionUser, "roleNames">) => user.roleNames.some((r) => r.trim().toLowerCase() === "csr agent");

export function isCallSupervisor(user: SessionUser) {
  if (user.isSuperAdmin) return true;
  const names = user.roleNames.map((r) => r.trim().toLowerCase());
  // Someone who is only a "CSR Agent" never supervises, even if that role was widened by mistake. Having the agent role
  // as well as a supervisor role (common when an agent is promoted) no longer hides campaigns and reports.
  if (names.length > 0 && names.every((r) => r === "csr agent")) return false;
  if (names.some((r) => /csr supervisor|calling supervisor|call supervisor/.test(r))) return true;
  const s = scopeFor(user, "calls", "assign");
  return s === "all" || s === "branch" || s === "team";
}

/**
 * Whose calls a supervisor may see: undefined = everyone (company-wide supervisors, Super Admins); otherwise the
 * supervisor plus everyone under them in the "Reports to" chain (team scope), or their branch.
 */
export async function callAgentScope(user: SessionUser): Promise<string[] | undefined> {
  if (user.isSuperAdmin) return undefined;
  const s = scopeFor(user, "calls", "assign");
  const v = scopeFor(user, "calls", "view");
  if (s === "all" || v === "all") return undefined;
  if (s === "branch" || v === "branch") {
    if (!user.branchId) return teamUserIds(user.id);
    return (await db.user.findMany({ where: { branchId: user.branchId }, select: { id: true } })).map((u) => u.id);
  }
  return teamUserIds(user.id);
}


export const CALL_ORDERS = [["top", "Top first (file order)"], ["bottom", "Bottom first (last row first)"], ["random", "Random"], ["column", "By a column"]] as const;

/**
 * Puts the campaign's numbers in its call order (CallCampaign.callOrder): which numbers go into batches first and which
 * number an agent gets next. Numbers from before rows were remembered keep their upload order.
 */
export async function applyCallOrder(campaignId: string) {
  const c = await db.callCampaign.findUnique({ where: { id: campaignId }, select: { callOrder: true, orderField: true, orderDesc: true } });
  if (!c) return 0;
  const rows = await db.callTarget.findMany({ where: { campaignId }, select: { id: true, rowNo: true, createdAt: true, extra: true, name: true } });
  const row = (t: (typeof rows)[number]) => t.rowNo ?? Number.MAX_SAFE_INTEGER;
  rows.sort((a, b) => row(a) - row(b) || +a.createdAt - +b.createdAt);
  if (c.callOrder === "bottom") rows.reverse();
  else if (c.callOrder === "random") for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j]!, rows[i]!]; }
  else if (c.callOrder === "column" && c.orderField) {
    const val = (t: (typeof rows)[number]) => {
      if (c.orderField === "Name") return t.name ?? "";
      try { return String((JSON.parse(t.extra ?? "{}") as Record<string, string>)[c.orderField!] ?? ""); } catch { return ""; }
    };
    // Empty values last; numbers compared as numbers (10 after 9), the rest A→Z.
    rows.sort((a, b) => {
      const x = val(a), y = val(b);
      if (!x !== !y) return x ? -1 : 1;
      const r = x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
      return c.orderDesc ? -r : r;
    });
  }
  for (let i = 0; i < rows.length; i += 200) {
    await db.$transaction(rows.slice(i, i + 200).map((t, k) => db.callTarget.update({ where: { id: t.id }, data: { position: i + k + 1 } })));
  }
  return rows.length;
}

/**
 * Everyone who can be given call batches: Super Admins and anyone with Calls access through a role or a personal
 * exception (Settings → Users → Access). kind: csr (CSR Agent role) or sales (everyone else). canLog: they have
 * Calls → Edit, which the dialer needs to save results.
 */
export async function dialerPeople() {
  const users = await db.user.findMany({
    where: { active: true, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { permissions: { some: { module: "calls", scope: { not: "none" } } } } } } }, { permissionOverrides: { some: { module: "calls", scope: { not: "none" } } } }] },
    select: { id: true, name: true, isSuperAdmin: true, title: true, roles: { select: { role: { select: { name: true, permissions: { where: { module: "calls" }, select: { action: true, scope: true } } } } } }, permissionOverrides: { where: { module: "calls" }, select: { action: true, scope: true } } },
    orderBy: { name: "asc" },
  });
  return users.map((u) => {
    const own = u.permissionOverrides.find((p) => p.action === "edit");
    const viaRole = u.roles.some((r) => r.role.permissions.some((p) => p.action === "edit" && p.scope !== "none"));
    const canLog = u.isSuperAdmin || (own ? own.scope !== "none" : viaRole);
    const csr = u.roles.some((r) => r.role.name.trim().toLowerCase() === "csr agent");
    return { id: u.id, name: u.name, kind: (csr ? "csr" : "sales") as "csr" | "sales", canLog, roles: u.isSuperAdmin ? "Super Admin" : u.roles.map((r) => r.role.name).join(", ") || u.title || "" };
  });
}

/** Outcomes that go into the 2nd round when a CSR agent completes their batch (call backs too). */
export const SECOND_ROUND_OUTCOMES = ["not_answered", "busy", "voicemail", "switched_off", "wrong_number", "callback"];
/** With the owner's own "comes back" buttons. */
const secondRoundOutcomes = async () => [...SECOND_ROUND_OUTCOMES, ...((await loadOutcomeSettings()).custom ?? []).filter((c) => c.after === "retry").map((c) => c.value)];
const ROUND_LABELS: Record<string, string> = { not_answered: "Not answered", busy: "Busy", voicemail: "Voicemail", switched_off: "Switched off", wrong_number: "Wrong number", callback: "Call back" };

/**
 * A CSR agent completed their numbers in a campaign: their unanswered, switched-off and wrong numbers start a 2nd round
 * in the SAME campaign, given back to them as a new batch. Only first-round numbers move, so there's no 3rd round.
 */
/**
 * A completed batch's not answered / busy / switched off / wrong numbers become a new batch for the same agent
 * ("2nd round · <batch>") in the same campaign. A 2nd-round batch has no further round.
 */
export async function makeSecondRoundForBatch(batchId: string, agentId: string) {
  const b = await db.callBatch.findUnique({ where: { id: batchId }, select: { id: true, name: true, campaignId: true, campaign: { select: { name: true, status: true } } } });
  if (!b) return null;
  const rows = await db.callTarget.findMany({
    where: { batchId, assigneeId: agentId, round: 1, outcome: { in: await secondRoundOutcomes() }, status: { in: ["done", "retry", "callback"] } },
    select: { id: true, outcome: true, notes: true, phoneKey: true },
  });
  const dnc = new Set((await db.dncNumber.findMany({ where: { phoneKey: { in: rows.map((r) => r.phoneKey) } }, select: { phoneKey: true } })).map((d) => d.phoneKey));
  const keep = rows.filter((r) => !dnc.has(r.phoneKey));
  if (!keep.length) return { campaignId: b.campaignId, name: b.campaign.name, added: 0 };
  const batch = await db.callBatch.create({ data: { campaignId: b.campaignId, name: `2nd round · ${b.name}`.slice(0, 190), assigneeId: agentId, parentId: b.id } });
  const labels = ROUND_LABELS;
  for (const r of keep) {
    await db.callTarget.update({ where: { id: r.id }, data: {
      round: 2, status: "new", attempts: 0, outcome: null, callbackAt: null, batchId: batch.id, givenAt: new Date(),
      notes: [r.notes, `1st round: ${labels[r.outcome ?? ""] ?? r.outcome}`].filter(Boolean).join("\n"),
    } });
  }
  if (b.campaign.status !== "active") await db.callCampaign.update({ where: { id: b.campaignId }, data: { status: "active" } });
  return { campaignId: b.campaignId, name: b.campaign.name, added: keep.length, batchName: batch.name };
}

export async function makeSecondRound(campaignId: string, agentId: string) {
  const c = await db.callCampaign.findUnique({ where: { id: campaignId }, select: { id: true, name: true, status: true } });
  if (!c) return null;
  const rows = await db.callTarget.findMany({
    where: { campaignId, assigneeId: agentId, round: 1, outcome: { in: await secondRoundOutcomes() }, status: { in: ["done", "retry", "callback"] } },
    select: { id: true, outcome: true, notes: true },
  });
  // Numbers on the do-not-call list since don't come back.
  const dnc = new Set((await db.dncNumber.findMany({ where: { phoneKey: { in: (await db.callTarget.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { phoneKey: true } })).map((t) => t.phoneKey) } }, select: { phoneKey: true } })).map((d) => d.phoneKey));
  const keep = rows.length ? (await db.callTarget.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, phoneKey: true } })).filter((t) => !dnc.has(t.phoneKey)).map((t) => t.id) : [];
  if (!keep.length) return { campaignId: c.id, name: c.name, added: 0 };
  const agent = await db.user.findUnique({ where: { id: agentId }, select: { name: true } });
  const batch = await db.callBatch.create({ data: { campaignId: c.id, name: `2nd round · ${agent?.name ?? "Agent"}`, assigneeId: agentId } });
  const labels: Record<string, string> = { not_answered: "Not answered", busy: "Busy", voicemail: "Voicemail", switched_off: "Switched off", wrong_number: "Wrong number" };
  for (const r of rows.filter((x) => keep.includes(x.id))) {
    await db.callTarget.update({ where: { id: r.id }, data: {
      round: 2, status: "new", attempts: 0, outcome: null, callbackAt: null, batchId: batch.id, givenAt: new Date(),
      notes: [r.notes, `1st round: ${labels[r.outcome ?? ""] ?? r.outcome}`].filter(Boolean).join("\n"),
    } });
  }
  if (c.status !== "active") await db.callCampaign.update({ where: { id: c.id }, data: { status: "active" } });
  return { campaignId: c.id, name: c.name, added: keep.length };
}

/**
 * Older 2nd rounds were separate campaigns ("… — 2nd round"): fold them back into their original campaign (the
 * numbers become round 2 there, with their calls, batches and results), then remove the copy. Runs once, quietly.
 */
export async function mergeSecondRoundCampaigns() {
  // Copies not tagged with roundOf are found by name: "<original> — 2nd round" (or "- 2nd round").
  const named = await db.callCampaign.findMany({ where: { roundOf: null, name: { endsWith: "2nd round" } }, select: { id: true, name: true } });
  for (const c of named) {
    const base = c.name.replace(/\s*[—–-]\s*2nd round$/i, "").trim();
    if (!base || base === c.name) continue;
    const original = await db.callCampaign.findFirst({ where: { name: base, id: { not: c.id } }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (original) await db.callCampaign.update({ where: { id: c.id }, data: { roundOf: original.id } });
  }
  const copies = await db.callCampaign.findMany({ where: { roundOf: { not: null } }, select: { id: true, roundOf: true } });
  for (const copy of copies) {
    const original = await db.callCampaign.findUnique({ where: { id: copy.roundOf! }, select: { id: true } });
    if (!original) { await db.callCampaign.update({ where: { id: copy.id }, data: { roundOf: null } }); continue; }
    // Its batches become 2nd-round batches of the original campaign (linked to their 1st-round batch on the campaign page).
    for (const b of await db.callBatch.findMany({ where: { campaignId: copy.id }, select: { id: true, name: true } })) {
      await db.callBatch.update({ where: { id: b.id }, data: { campaignId: original.id, ...(b.name.startsWith("2nd round · ") ? {} : { name: `2nd round · ${b.name}`.slice(0, 190) }) } });
    }
    for (const t of await db.callTarget.findMany({ where: { campaignId: copy.id } })) {
      const first = await db.callTarget.findFirst({ where: { campaignId: original.id, phoneKey: t.phoneKey }, select: { id: true } });
      if (first) {
        await db.callTarget.update({ where: { id: first.id }, data: { round: 2, status: t.status, outcome: t.outcome, attempts: t.attempts, lastCalledAt: t.lastCalledAt, callbackAt: t.callbackAt, notes: t.notes, assigneeId: t.assigneeId, batchId: t.batchId, givenAt: t.givenAt, leadId: t.leadId ?? undefined } });
        await db.callLog.updateMany({ where: { targetId: t.id }, data: { targetId: first.id, campaignId: original.id } });
        await db.callTarget.delete({ where: { id: t.id } });
      } else {
        await db.callTarget.update({ where: { id: t.id }, data: { campaignId: original.id, round: 2 } });
        await db.callLog.updateMany({ where: { targetId: t.id }, data: { campaignId: original.id } });
      }
    }
    await db.callLog.updateMany({ where: { campaignId: copy.id }, data: { campaignId: original.id } });
    await db.callTemplate.updateMany({ where: { campaignId: copy.id }, data: { campaignId: original.id } });
    await db.callCampaign.delete({ where: { id: copy.id } });
  }
  return copies.length;
}

/** An agent's real batches in a campaign (2nd rounds left out). */
export function batchCount(campaignId: string, assigneeId: string | null, notId?: string) {
  return db.callBatch.count({ where: { campaignId, assigneeId, parentId: null, NOT: [{ name: { startsWith: "2nd round" } }, ...(notId ? [{ id: notId }] : [])] } });
}

/**
 * One-time fix (Dec 2026): batches are numbered per agent in each campaign — each person's first batch is Batch 1 —
 * and 2nd rounds never take a number. Renumbers existing batches oldest first; the agent's name is kept current.
 */
export async function renumberBatches() {
  const flag = "calls.renumberBatches.v2";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  const rows = await db.callBatch.findMany({ where: { parentId: null, NOT: { name: { startsWith: "2nd round" } } }, select: { id: true, campaignId: true, assigneeId: true, name: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.assigneeId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const next = new Map<string, number>();
  let changed = 0;
  for (const b of rows) {
    const k = `${b.campaignId}|${b.assigneeId ?? "-"}`;
    const n = (next.get(k) ?? 0) + 1;
    next.set(k, n);
    const m = b.name.match(/^Batch \d+( · .*)?$/);
    if (!m) continue;
    const name = `Batch ${n}${b.assigneeId && names.get(b.assigneeId) ? ` · ${names.get(b.assigneeId)}` : (m[1] ?? "")}`;
    if (name !== b.name) {
      await db.callBatch.update({ where: { id: b.id }, data: { name } });
      await db.callBatch.updateMany({ where: { parentId: b.id }, data: { name: `2nd round · ${name}`.slice(0, 190) } });
      changed++;
    }
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return changed;
}
