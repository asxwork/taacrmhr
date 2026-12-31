// Leak guard: agents can't export leads, so this watches the other ways client data walks out — opening many leads,
// copying, printing, working at night, swapping a client's phone number, big list views — and tells the Super Admins
// when someone goes past the limits. Super Admins aren't watched. Server only.
import { startOfDay } from "date-fns";
import { db } from "./db";
import { disabledFeatures } from "./features";
import type { SessionUser } from "./auth";

export const LEAK_KEY = "leak.settings";
export type LeakSettings = { viewsPerHour: number; viewsPerDay: number; nightViews: number; copiesPerDay: number; nightFrom: number; nightTo: number };
export const LEAK_DEFAULTS: LeakSettings = { viewsPerHour: 60, viewsPerDay: 250, nightViews: 15, copiesPerDay: 25, nightFrom: 23, nightTo: 7 };
export type LeakKind = "view" | "list" | "copy" | "print" | "phone_change";

export async function leakSettings(): Promise<LeakSettings> {
  const s = await db.setting.findUnique({ where: { key: LEAK_KEY } });
  try { return { ...LEAK_DEFAULTS, ...(s ? JSON.parse(s.value) : {}) }; } catch { return LEAK_DEFAULTS; }
}

/** Pakistan hour (0-23) of a time. */
export const pkHour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", hourCycle: "h23" }).format(d));
export const isNight = (d: Date, s: LeakSettings) => { const h = pkHour(d); return s.nightFrom > s.nightTo ? h >= s.nightFrom || h < s.nightTo : h >= s.nightFrom && h < s.nightTo; };

/** Records one event (never throws; nothing when the feature is off or for Super Admins). */
export async function recordLeak(user: SessionUser, kind: LeakKind, leadId?: string | null, detail?: string) {
  try {
    if (user.isSuperAdmin) return;
    if ((await disabledFeatures()).has("leak-guard")) return;
    await db.leakEvent.create({ data: { userId: user.id, kind, leadId: leadId ?? null, detail: detail?.slice(0, 300) ?? null } });
    if (kind === "view" || kind === "copy" || kind === "list") await checkLimits(user);
  } catch (e) { console.error("Leak guard:", e); }
}

/** Tells the Super Admins (once a day per person and reason) when someone goes past a limit. */
async function checkLimits(user: SessionUser) {
  const s = await leakSettings();
  const now = new Date();
  const [hour, day, copies] = await Promise.all([
    db.leakEvent.findMany({ where: { userId: user.id, kind: "view", createdAt: { gte: new Date(now.getTime() - 3600_000) } }, select: { leadId: true }, distinct: ["leadId"] }),
    db.leakEvent.findMany({ where: { userId: user.id, kind: "view", createdAt: { gte: startOfDay(now) } }, select: { leadId: true, createdAt: true } }),
    db.leakEvent.count({ where: { userId: user.id, kind: "copy", createdAt: { gte: startOfDay(now) } } }),
  ]);
  const distinctDay = new Set(day.map((d) => d.leadId)).size;
  const night = new Set(day.filter((d) => isNight(d.createdAt, s)).map((d) => d.leadId)).size;
  const reasons: [string, string][] = [];
  if (hour.length >= s.viewsPerHour) reasons.push(["hour", `opened ${hour.length} leads in the last hour`]);
  if (distinctDay >= s.viewsPerDay) reasons.push(["day", `opened ${distinctDay} leads today`]);
  if (night >= s.nightViews) reasons.push(["night", `opened ${night} leads at night`]);
  if (copies >= s.copiesPerDay) reasons.push(["copy", `copied from AMS ${copies} times today`]);
  if (!reasons.length) return;
  const dayKey = now.toISOString().slice(0, 10);
  const key = `leak.alerted.${dayKey}`;
  const sent = new Set<string>(JSON.parse((await db.setting.findUnique({ where: { key } }))?.value ?? "[]"));
  const fresh = reasons.filter(([r]) => !sent.has(`${user.id}:${r}`));
  if (!fresh.length) return;
  for (const [r] of fresh) sent.add(`${user.id}:${r}`);
  await db.setting.upsert({ where: { key }, create: { key, value: JSON.stringify([...sent]) }, update: { value: JSON.stringify([...sent]) } });
  const { notify } = await import("./notify");
  const admins = await db.user.findMany({ where: { active: true, isSuperAdmin: true }, select: { id: true } });
  for (const a of admins) await notify(a.id, `Leak guard: ${user.name} ${fresh.map(([, t]) => t).join(", ")}`, { body: "Check what they opened on the Leak guard page.", link: `/settings/leak-guard?user=${user.id}`, priority: "high", email: true }).catch(() => {});
}

export type LeakRow = { userId: string; name: string; views: number; leads: number; notTheirs: number; night: number; copies: number; prints: number; lists: number; phoneChanges: number; exports: number; peakHour: number; score: number };

/** Per person, for the period: what they opened, copied, printed and changed. Highest risk first. */
export async function leakReport(from: Date, to: Date): Promise<LeakRow[]> {
  const s = await leakSettings();
  const [events, exports, users] = await Promise.all([
    db.leakEvent.findMany({ where: { createdAt: { gte: from, lt: to } }, select: { userId: true, kind: true, leadId: true, createdAt: true } }),
    db.auditLog.groupBy({ by: ["userId"], where: { action: "export", createdAt: { gte: from, lt: to } }, _count: { _all: true } }),
    db.user.findMany({ select: { id: true, name: true, isSuperAdmin: true } }),
  ]);
  const leadIds = [...new Set(events.filter((e) => e.kind === "view" && e.leadId).map((e) => e.leadId!))];
  const owners = new Map((await db.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, ownerId: true } })).map((l) => [l.id, l.ownerId]));
  const by = new Map<string, typeof events>();
  for (const e of events) { const a = by.get(e.userId) ?? []; a.push(e); by.set(e.userId, a); }
  const ex = new Map(exports.map((e) => [e.userId ?? "", e._count._all]));
  const rows: LeakRow[] = [];
  for (const u of users) {
    if (u.isSuperAdmin) continue;
    const ev = by.get(u.id) ?? [];
    if (!ev.length && !ex.get(u.id)) continue;
    const views = ev.filter((e) => e.kind === "view");
    const leads = new Set(views.map((e) => e.leadId));
    const notTheirs = new Set(views.filter((e) => e.leadId && owners.get(e.leadId) && owners.get(e.leadId) !== u.id).map((e) => e.leadId)).size;
    const night = new Set(views.filter((e) => isNight(e.createdAt, s)).map((e) => e.leadId)).size;
    const perHour = new Map<string, Set<string | null>>();
    for (const v of views) { const k = v.createdAt.toISOString().slice(0, 13); const set = perHour.get(k) ?? new Set(); set.add(v.leadId); perHour.set(k, set); }
    const peakHour = Math.max(0, ...[...perHour.values()].map((x) => x.size));
    const count = (k: string) => ev.filter((e) => e.kind === k).length;
    const r = { userId: u.id, name: u.name, views: views.length, leads: leads.size, notTheirs, night, copies: count("copy"), prints: count("print"), lists: count("list"), phoneChanges: count("phone_change"), exports: ex.get(u.id) ?? 0, peakHour, score: 0 };
    // Rough risk score: bursts, night work, other people's leads, copying and phone swaps weigh most.
    r.score = Math.round(peakHour / Math.max(1, s.viewsPerHour) * 30 + night / Math.max(1, s.nightViews) * 25 + notTheirs * 0.3 + r.copies / Math.max(1, s.copiesPerDay) * 20 + r.prints * 2 + r.phoneChanges * 8 + r.exports * 3);
    rows.push(r);
  }
  return rows.sort((a, b) => b.score - a.score);
}

/** Drops events older than 120 days (called from the daily jobs). */
export const pruneLeakEvents = () => db.leakEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 120 * 86400_000) } } });
