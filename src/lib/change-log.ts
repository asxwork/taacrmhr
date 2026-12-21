// Change log: before an edit to a finance entry or lead (or a bulk change to call numbers) is saved, the old values
// of the fields being changed are kept, so the edit can be undone — one change, or everything one person did today.
// Called from the database client (lib/db.ts) with the plain client. Only edits made by a signed-in person are kept
// (background jobs and the dialer's own updates are not), and logging never blocks the edit.
import { Prisma, type PrismaClient } from "@prisma/client";

/** Which writes are logged. Call numbers: only bulk changes (moves, resets) — single updates are the dialer's. */
const LOGGED: Record<string, ("update" | "updateMany")[]> = { FinEntry: ["update", "updateMany"], Lead: ["update", "updateMany"], CallTarget: ["updateMany"] };
/** Fields that change by themselves and aren't worth a log line. */
const NOISE = new Set(["updatedAt", "lastActivityAt", "score", "ocrText", "lastSeenAt", "searchText"]);
const MAX_ROWS = 5000;
const lower = (m: string) => m[0]!.toLowerCase() + m.slice(1);

export const isLogged = (model: string, operation: string) => !!LOGGED[model]?.includes(operation as never);

type Before = { fields: string[]; rows: Record<string, unknown>[]; user: { id: string; name: string }; data: Record<string, unknown> };

/** Reads the current values of the fields an update is about to change. Returns null when there's nothing to keep. */
export async function captureBefore(base: PrismaClient, model: string, args: { where?: unknown; data?: Record<string, unknown> }): Promise<Before | null> {
  try {
    const def = Prisma.dmmf.datamodel.models.find((m) => m.name === model);
    if (!def || !args.data) return null;
    const scalars = new Set(def.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => f.name));
    // Relation writes (connect) change the foreign key: log the key field.
    const keyOf = new Map(def.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length === 1).map((f) => [f.name, f.relationFromFields![0]!]));
    const fields = [...new Set(Object.keys(args.data).map((k) => (scalars.has(k) ? k : keyOf.get(k))).filter((k): k is string => !!k && !NOISE.has(k) && k !== "id"))];
    if (!fields.length) return null;
    const { getCurrentUser } = await import("./auth");
    const u = await getCurrentUser().catch(() => null);
    if (!u) return null;
    const repo = (base as unknown as Record<string, { findMany: (a: unknown) => Promise<Record<string, unknown>[]> }>)[lower(model)]!;
    const rows = await repo.findMany({ where: args.where, take: MAX_ROWS, select: Object.fromEntries([["id", true], ...fields.map((f) => [f, true])]) });
    if (!rows.length) return null;
    return { fields, rows, user: { id: u.id, name: u.name }, data: args.data };
  } catch { return null; }
}

/** Saves the log line after the edit went through: only records whose values really changed. */
export async function saveChange(base: PrismaClient, model: string, b: Before) {
  try {
    const def = Prisma.dmmf.datamodel.models.find((m) => m.name === model)!;
    const keyOf = new Map(def.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length === 1).map((f) => [f.name, f.relationFromFields![0]!]));
    // The new value as written (connect → the id; increments etc. → "changed").
    const after: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b.data)) {
      const field = keyOf.get(k) ?? k;
      if (!b.fields.includes(field)) continue;
      if (keyOf.has(k)) { const c = (v as { connect?: { id?: string }; disconnect?: boolean })?.connect?.id; after[field] = c ?? null; continue; }
      after[field] = v instanceof Date ? v.toISOString() : v !== null && typeof v === "object" && !Array.isArray(v) ? ("set" in (v as object) ? (v as { set: unknown }).set : "(changed)") : v;
    }
    const norm = (x: unknown) => (x instanceof Date ? x.toISOString() : x ?? null);
    const changes = b.rows.map((r) => ({ id: String(r.id), before: Object.fromEntries(b.fields.map((f) => [f, norm(r[f])])), after }))
      .filter((c) => b.fields.some((f) => after[f] === "(changed)" || JSON.stringify(c.before[f]) !== JSON.stringify(norm(after[f]))));
    if (!changes.length) return;
    await base.changeLog.create({ data: { model, count: changes.length, fields: b.fields.join(","), changes: JSON.stringify(changes), userId: b.user.id, userName: b.user.name } });
  } catch (e) { console.error("[change-log]", (e as Error).message); }
}

/** Puts the old values back for one log line. Fields changed again later by someone else are overwritten too. */
export async function undoChange(base: PrismaClient, id: string, by: string) {
  const log = await base.changeLog.findUnique({ where: { id } });
  if (!log || log.undoneAt) return { error: "Already undone or not found." };
  const def = Prisma.dmmf.datamodel.models.find((m) => m.name === log.model);
  const dates = new Set(def?.fields.filter((f) => f.type === "DateTime").map((f) => f.name) ?? []);
  const repo = (base as unknown as Record<string, { update: (a: unknown) => Promise<unknown> }>)[lower(log.model)]!;
  let ok = 0, failed = 0;
  for (const c of JSON.parse(log.changes) as { id: string; before: Record<string, unknown> }[]) {
    const data = Object.fromEntries(Object.entries(c.before).map(([k, v]) => [k, v != null && dates.has(k) ? new Date(v as string) : v]));
    try { await repo.update({ where: { id: c.id }, data }); ok++; } catch { failed++; }
  }
  await base.changeLog.update({ where: { id }, data: { undoneAt: new Date(), undoneById: by } });
  return { ok, failed };
}

/** Daily: forget log lines older than 45 days. */
export const purgeChangeLog = (base: PrismaClient) => base.changeLog.deleteMany({ where: { at: { lt: new Date(Date.now() - 45 * 86_400_000) } } });
