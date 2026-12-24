import { redirect } from "next/navigation";
import { db } from "./db";
import { memo } from "./memo";
import { requireUser, type SessionUser } from "./auth";
import { scopeOf, type Action, type Scope } from "./rbac";

/** Owner's rule: everyone signed in can see every listing and every project. Changing them still goes by role
 *  (agents their own listings, Listings Manager all listings, Projects Manager projects, Super Admin everything). */
const OPEN_TO_READ = new Set(["inventory.units", "inventory.projects"]);

export function scopeFor(user: SessionUser, module: string, action: Action = "view"): Scope {
  if (user.isSuperAdmin || (action === "view" && OPEN_TO_READ.has(module))) return "all";
  return scopeOf(user.perms, module, action);
}

export function can(user: SessionUser, module: string, action: Action = "view") {
  return scopeFor(user, module, action) !== "none";
}

/** Use at the top of every page and server action that touches a module. */
export async function requirePermission(module: string, action: Action = "view") {
  const user = await requireUser();
  if (!can(user, module, action)) redirect("/no-access");
  return user;
}

/** The user plus everyone reporting to them, directly or indirectly. */
export function teamUserIds(userId: string): Promise<string[]> {
  // Walked once a minute at most; any User write (e.g. a new manager) clears it via the "session:" prefix.
  return memo(`session:team:${userId}`, 60_000, () => walkTeam(userId));
}

async function walkTeam(userId: string): Promise<string[]> {
  const ids = new Set([userId]);
  let frontier = [userId];
  while (frontier.length) {
    // A team is: users whose manager is them; employees who report to them in HR (Organization → Reporting); and
    // everyone in a department they head.
    const emps = await db.employee.findMany({ where: { userId: { in: frontier } }, select: { id: true } });
    const empIds = emps.map((e) => e.id);
    const [reports, hrReports] = await Promise.all([
      db.user.findMany({ where: { managerId: { in: frontier } }, select: { id: true } }),
      empIds.length
        ? db.employee.findMany({ where: { userId: { not: null }, status: { not: "left" }, OR: [{ managerId: { in: empIds } }, { department: { headId: { in: empIds } } }] }, select: { userId: true } })
        : Promise.resolve([] as { userId: string | null }[]),
    ]);
    frontier = [...reports.map((r) => r.id), ...hrReports.map((e) => e.userId!)].filter((id, i, a) => !ids.has(id) && a.indexOf(id) === i);
    frontier.forEach((id) => ids.add(id));
  }
  return [...ids];
}

/** In-memory version of scopeWhere for already-loaded rows (e.g. which board cards are draggable). */
export async function scopeMatcher(user: SessionUser, module: string, action: Action) {
  const scope = scopeFor(user, module, action);
  const team = scope === "team" ? new Set(await teamUserIds(user.id)) : null;
  return (r: { ownerId: string | null; branchId: string | null }) =>
    scope === "all" ||
    (scope === "branch" && (user.branchId ? r.branchId === user.branchId : r.ownerId === user.id)) ||
    (scope === "team" && !!r.ownerId && team!.has(r.ownerId)) ||
    (scope === "own" && r.ownerId === user.id);
}

/**
 * Prisma `where` fragment restricting records to what the user may see for module/action.
 * Returns null when the user has no access at all. Every list/detail query must use this —
 * it is what stops an agent opening another agent's record by URL.
 */
export async function scopeWhere(
  user: SessionUser,
  module: string,
  action: Action = "view",
  fields: { owner: string; branch: string } = { owner: "ownerId", branch: "branchId" },
): Promise<Record<string, unknown> | null> {
  switch (scopeFor(user, module, action)) {
    case "all":
      return {};
    case "branch":
      return user.branchId ? { [fields.branch]: user.branchId } : { [fields.owner]: user.id };
    case "team":
      return { [fields.owner]: { in: await teamUserIds(user.id) } };
    case "own":
      return { [fields.owner]: user.id };
    default:
      return null;
  }
}

/** HR admin: Super Admin, or a role that edits employees for the whole company (the HR team / HR Head roles).
 *  Runs everything inside HR; only the truly critical stays Super Admin (users & roles, deleting employees or punches,
 *  the HR change log, backups, security, company settings). */
export const isHrAdmin = (user: SessionUser) => user.isSuperAdmin || scopeFor(user, "hr.employees", "edit") === "all";
