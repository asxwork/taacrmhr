import { db } from "./db";
import { memo } from "./memo";
import { scopeFor, scopeWhere, teamUserIds } from "./permissions";
import type { SessionUser } from "./auth";

export * from "./crm-shared";

/** Users this person may assign records to, based on their `assign` scope for the module. */
/** Pipelines with ordered stages. Cached until a pipeline or stage is written (db.ts clears "pipelines"). */
export function getPipelines() {
  return memo("pipelines", 300_000, () =>
    db.pipeline.findMany({ include: { stages: { where: { retired: false }, orderBy: { sortOrder: "asc" } } }, orderBy: { sortOrder: "asc" } }),
  );
}

export async function assignableUsers(user: SessionUser, module: string) {
  return usersInScope(user, module, "assign");
}

/** Active users whose records fall inside the user's scope for module/action (owner filters, assignees). */
export async function usersInScope(user: SessionUser, module: string, action: "view" | "assign" | "edit") {
  const scope = scopeFor(user, module, action);
  if (scope === "none") return [];
  const where =
    scope === "all" ? {} :
    scope === "branch" ? { branchId: user.branchId } :
    scope === "team" ? { id: { in: await teamUserIds(user.id) } } :
    { id: user.id };
  return db.user.findMany({ where: { active: true, ...where }, select: { id: true, name: true, branchId: true }, orderBy: { name: "asc" } });
}

/** Decide the owner for a create/edit: users without `assign` can only own records themselves. */
export async function resolveOwner(user: SessionUser, module: string, requested: string, current?: string | null) {
  if (scopeFor(user, module, "assign") === "none") return current ?? user.id;
  if (!requested) return current ?? user.id;
  const allowed = await assignableUsers(user, module);
  const pick = allowed.find((u) => u.id === requested);
  return pick ? pick.id : current ?? user.id;
}

export async function ownerBranch(ownerId: string | null) {
  if (!ownerId) return null;
  return (await db.user.findUnique({ where: { id: ownerId }, select: { branchId: true } }))?.branchId ?? null;
}

export async function logSystem(entity: { leadId?: string; dealId?: string; contactId?: string }, subject: string, userId: string | null) {
  await db.activity.create({ data: { type: "system", subject, doneAt: new Date(), ...entity, createdById: userId, ownerId: userId } });
}

export type EntityRef = { leadId?: string; dealId?: string; contactId?: string; companyId?: string };

/** Can the user see (or edit) the record an activity hangs off? Uses that record's module scope. */
export async function canAccessEntity(user: SessionUser, ref: EntityRef, action: "view" | "edit" = "view") {
  const check = async (module: string, find: (where: Record<string, unknown>) => Promise<unknown>) => {
    const scope = await scopeWhere(user, module, action);
    return scope ? !!(await find(scope)) : false;
  };
  if (ref.leadId) return check("crm.leads", (s) => db.lead.findFirst({ where: { id: ref.leadId, ...s }, select: { id: true } }));
  if (ref.dealId) return check("crm.deals", (s) => db.deal.findFirst({ where: { id: ref.dealId, ...s }, select: { id: true } }));
  if (ref.contactId) return check("crm.contacts", (s) => db.contact.findFirst({ where: { id: ref.contactId, ...s }, select: { id: true } }));
  if (ref.companyId) return check("crm.contacts", (s) => db.company.findFirst({ where: { id: ref.companyId, ...s }, select: { id: true } }));
  return false;
}

export const TIMELINE_INCLUDE = { owner: { select: { name: true } }, createdBy: { select: { name: true } } } as const;

/** Which of these activities the user may tick off / delete (crm.activities edit scope). */
export async function editableActivityIds(user: SessionUser, ids: string[]) {
  const scope = await scopeWhere(user, "crm.activities", "edit");
  if (!scope || ids.length === 0) return new Set<string>();
  const rows = await db.activity.findMany({ where: { id: { in: ids }, ...scope }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** A deal the user may edit (crm.deals edit scope), or null. */
export async function editableDealFor(user: SessionUser, id: string) {
  const scope = await scopeWhere(user, "crm.deals", "edit");
  return scope ? db.deal.findFirst({ where: { id, ...scope }, include: { stage: true } }) : null;
}

/**
 * A lead's (and deal's) branch follows the person it is with: Saad in Bahadurabad → Bahadurabad. Run every few
 * minutes, so reassigning a lead or moving a person to another branch updates their leads on its own.
 */
export async function syncOwnerBranches() {
  const users = await db.user.findMany({ select: { id: true, branchId: true } });
  let n = 0;
  for (const u of users) {
    const differs = u.branchId ? { OR: [{ branchId: null }, { branchId: { not: u.branchId } }] } : { branchId: { not: null } };
    n += (await db.lead.updateMany({ where: { ownerId: u.id, ...differs }, data: { branchId: u.branchId } })).count;
    n += (await db.deal.updateMany({ where: { ownerId: u.id, ...differs }, data: { branchId: u.branchId } })).count;
  }
  return n;
}
