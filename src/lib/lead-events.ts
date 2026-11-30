// Lead history (LeadEvent): every creation, change of responsible person and change of stage, however it happened.
// Called from the db.ts write hook with the plain Prisma client (no circular import, no recursion).
import type { PrismaClient } from "@prisma/client";

type Data = Record<string, unknown>;
type Row = { id: string; ownerId: string | null; statusId: string };

/** The new value a write sets for a relation field (scalar id or connect / disconnect); undefined = not changed. */
function target(data: Data | undefined, scalar: string, rel: string): string | null | undefined {
  if (!data) return undefined;
  const v = data[scalar];
  if (typeof v === "string" || v === null) return v as string | null;
  if (v && typeof v === "object" && "set" in (v as Data)) return ((v as Data).set as string | null) ?? null;
  const r = data[rel] as Data | undefined;
  if (r && typeof r === "object") {
    if (r.connect && typeof r.connect === "object") return ((r.connect as Data).id as string) ?? undefined;
    if (r.disconnect) return null;
  }
  return undefined;
}

async function actor() {
  try {
    const { getCurrentUser } = await import("./auth");
    const u = await getCurrentUser();
    return u ? { id: u.viewAs?.realId ?? u.id, name: u.viewAs?.realName ?? u.name } : null;
  } catch { return null; } // cron, API key, background job: no signed-in person
}

/** Runs the lead write and records what changed. */
export async function withLeadEvents<T>(client: PrismaClient, operation: string, args: { where?: Record<string, unknown>; data?: Data; create?: Data; update?: Data }, run: () => Promise<T>): Promise<T> {
  const data = operation === "upsert" ? undefined : args.data;
  const owner = target(data, "ownerId", "owner"), status = target(data, "statusId", "status");
  let before: Row[] = [];
  try {
    if ((operation === "update" || operation === "updateMany") && (owner !== undefined || status !== undefined) && args.where) {
      before = operation === "update"
        ? [await client.lead.findUnique({ where: args.where as { id: string }, select: { id: true, ownerId: true, statusId: true } })].filter((x): x is Row => !!x)
        : await client.lead.findMany({ where: args.where, select: { id: true, ownerId: true, statusId: true }, take: 5000 });
    }
  } catch { before = []; }
  const result = await run();
  try {
    type Ev = { leadId: string; kind: string; fromId: string | null; toId: string | null };
    const evs: Ev[] = [];
    if (operation === "create") {
      const r = result as unknown as Row;
      if (r?.id) {
        evs.push({ leadId: r.id, kind: "created", fromId: null, toId: r.statusId ?? null });
        if (r.ownerId) evs.push({ leadId: r.id, kind: "assigned", fromId: null, toId: r.ownerId });
      }
    }
    for (const b of before) {
      if (owner !== undefined && owner !== b.ownerId) evs.push({ leadId: b.id, kind: "assigned", fromId: b.ownerId, toId: owner });
      if (status !== undefined && status !== null && status !== b.statusId) evs.push({ leadId: b.id, kind: "stage", fromId: b.statusId, toId: status });
    }
    if (!evs.length) return result;
    const userIds = [...new Set(evs.filter((e) => e.kind === "assigned").flatMap((e) => [e.fromId, e.toId]).filter(Boolean))] as string[];
    const stageIds = [...new Set(evs.filter((e) => e.kind !== "assigned").flatMap((e) => [e.fromId, e.toId]).filter(Boolean))] as string[];
    const [users, stages, by] = await Promise.all([
      userIds.length ? client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
      stageIds.length ? client.leadStatus.findMany({ where: { id: { in: stageIds } }, select: { id: true, name: true } }) : [],
      actor(),
    ]);
    const nm = new Map<string, string>([...users, ...stages].map((x) => [x.id, x.name]));
    await client.leadEvent.createMany({ data: evs.map((e) => ({ ...e, fromName: e.fromId ? nm.get(e.fromId) ?? null : null, toName: e.toId ? nm.get(e.toId) ?? null : null, byId: by?.id ?? null, byName: by?.name ?? null })) });
  } catch (e) { console.error("Lead history not saved:", e); }
  return result;
}
