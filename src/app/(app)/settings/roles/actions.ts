"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { forget } from "@/lib/memo";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { MODULES, scopesFor, type Scope } from "@/lib/rbac";
import { FIELD_DEFS, type FieldMode } from "@/lib/field-defs";
import { str, type FormState } from "@/lib/utils";
import { ROLE_PRESETS, presetRows } from "@/lib/role-presets";

export async function createRole(_: FormState, fd: FormData): Promise<FormState> {
  const actor = await requirePermission("settings.roles", "create");
  const name = str(fd, "name");
  const copyFrom = str(fd, "copyFrom");
  if (name.length < 2) return { error: "Role name is required." };
  if (await db.role.findUnique({ where: { name } })) return { error: "A role with this name already exists." };

  const preset = copyFrom.startsWith("preset:") ? ROLE_PRESETS.find((p) => `preset:${p.key}` === copyFrom) : null;
  const source = preset ? presetRows(preset) : copyFrom ? await db.permission.findMany({ where: { roleId: copyFrom } }) : [];
  const role = await db.role.create({
    data: {
      name,
      description: str(fd, "description") || null,
      permissions: { create: source.map(({ module, action, scope }) => ({ module, action, scope })) },
    },
  });
  await audit(actor.id, "create", "role", role.id, `Created role ${name}`);
  revalidatePath("/settings/roles");
  redirect(`/settings/roles/${role.id}`);
}

/** Saves the whole permission matrix. Inputs are named `p:<module>:<action>` with a scope value. */
export async function saveRolePermissions(_: FormState, fd: FormData): Promise<FormState> {
  const actor = await requirePermission("settings.roles", "edit");
  const roleId = str(fd, "roleId");
  const role = await db.role.findUnique({ where: { id: roleId } });
  if (!role) return { error: "Role not found." };

  const name = str(fd, "name");
  if (name.length < 2) return { error: "Role name is required." };
  const clash = await db.role.findUnique({ where: { name } });
  if (clash && clash.id !== roleId) return { error: "A role with this name already exists." };

  const rows: { roleId: string; module: string; action: string; scope: Scope }[] = [];
  for (const mod of MODULES) {
    const allowed = scopesFor(mod);
    for (const action of mod.actions) {
      const scope = str(fd, `p:${mod.key}:${action}`) as Scope;
      if (scope && scope !== "none" && allowed.includes(scope)) rows.push({ roleId, module: mod.key, action, scope });
    }
  }

  // Sign-in hours: both times or neither.
  const from = str(fd, "loginFrom"), to = str(fd, "loginTo");
  if (!!from !== !!to) return { error: "Sign-in hours need both a start and an end time (or leave both empty)." };
  if (from && from === to) return { error: "Sign-in hours: start and end can't be the same." };
  const days = fd.getAll("loginDays").map(String).filter((d) => /^[1-7]$/.test(d));
  if (from && !days.length) return { error: "Sign-in hours: tick at least one day." };
  const hours = { loginFrom: from || null, loginTo: to || null, loginDays: from ? days.join(",") : null };

  // Field rules: only non-full modes are stored (no row = full access).
  const fieldRows = FIELD_DEFS.flatMap((f) => {
    const mode = str(fd, `f:${f.key}`) as FieldMode;
    return mode && mode !== "full" && (f.modes as readonly string[]).includes(mode) ? [{ roleId, field: f.key, mode }] : [];
  });

  await db.$transaction([
    db.role.update({ where: { id: roleId }, data: { name, description: str(fd, "description") || null, ...hours } }),
    db.permission.deleteMany({ where: { roleId } }),
    db.permission.createMany({ data: rows }),
    db.fieldRule.deleteMany({ where: { roleId } }),
    db.fieldRule.createMany({ data: fieldRows }),
  ]);
  await audit(actor.id, "update", "role", roleId, `Updated permissions for role ${name} (${rows.length} grants${fieldRows.length ? `; field rules: ${fieldRows.map((r) => `${r.field}=${r.mode}`).join(", ")}` : ""})`);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteRole(fd: FormData) {
  const actor = await requirePermission("settings.roles", "delete");
  const roleId = str(fd, "roleId");
  const role = await db.role.findUnique({ where: { id: roleId }, include: { _count: { select: { users: true } } } });
  if (!role || role._count.users > 0) redirect(`/settings/roles/${roleId}`);
  await db.role.delete({ where: { id: roleId } });
  await audit(actor.id, "delete", "role", roleId, `Deleted role ${role.name}`);
  redirect("/settings/roles");
}

/** One cell of the access matrix, saved the moment it changes. "none" removes the grant. */
/** Sets every action of one section (e.g. all of Leads) for a role in one go, from the collapsed summary row. */
export async function setModuleForRole(roleId: string, module: string, scope: string): Promise<{ error?: string }> {
  const actor = await requirePermission("settings.roles", "edit");
  const mod = MODULES.find((m) => m.key === module);
  if (!mod || !scopesFor(mod).includes(scope as Scope)) return { error: "Not allowed." };
  const role = await db.role.findUnique({ where: { id: roleId } });
  if (!role) return { error: "Role not found." };
  await db.$transaction(mod.actions.map((action) => scope === "none"
    ? db.permission.deleteMany({ where: { roleId, module, action } })
    : db.permission.upsert({ where: { roleId_module_action: { roleId, module, action } }, update: { scope }, create: { roleId, module, action, scope } })));
  await audit(actor.id, "update", "role", roleId, `${role.name}: ${mod.label} · all actions → ${scope}`);
  // The grid already shows the new value, so no page rebuild (that made each click slow on shared hosting).
  // Clearing the cached sessions makes the change apply on each user's next click.
  forget("session:");
  return {};
}

export async function setPermission(roleId: string, module: string, action: string, scope: string): Promise<{ error?: string }> {
  const actor = await requirePermission("settings.roles", "edit");
  const mod = MODULES.find((m) => m.key === module);
  if (!mod || !(mod.actions as readonly string[]).includes(action) || !scopesFor(mod).includes(scope as Scope)) return { error: "Not allowed." };
  const role = await db.role.findUnique({ where: { id: roleId } });
  if (!role) return { error: "Role not found." };
  if (scope === "none") await db.permission.deleteMany({ where: { roleId, module, action } });
  else await db.permission.upsert({ where: { roleId_module_action: { roleId, module, action } }, update: { scope }, create: { roleId, module, action, scope } });
  await audit(actor.id, "update", "role", roleId, `${role.name}: ${mod.label} · ${action} → ${scope}`);
  // The grid already shows the new value, so no page rebuild (that made each click slow on shared hosting).
  // Clearing the cached sessions makes the change apply on each user's next click.
  forget("session:");
  return {};
}

/** Replaces the role's members with the ticked users. Anyone can hold any number of roles. */
export async function setRoleMembers(_: FormState, fd: FormData): Promise<FormState> {
  const actor = await requirePermission("settings.roles", "edit");
  const roleId = str(fd, "roleId");
  const role = await db.role.findUnique({ where: { id: roleId } });
  if (!role) return { error: "Role not found." };
  const userIds = [...new Set(fd.getAll("userIds").map(String))];
  const valid = (await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true } })).map((u) => u.id);
  if (role.maxUsers && valid.length > role.maxUsers) return { error: `Only ${role.maxUsers === 1 ? "one person" : `${role.maxUsers} people`} can have the ${role.name} role.` };
  await db.userRole.deleteMany({ where: { roleId, userId: { notIn: valid } } });
  const have = new Set((await db.userRole.findMany({ where: { roleId }, select: { userId: true } })).map((r) => r.userId));
  for (const userId of valid) if (!have.has(userId)) await db.userRole.create({ data: { userId, roleId } });
  await audit(actor.id, "update", "role", roleId, `${role.name}: ${valid.length} member(s)`);
  revalidatePath("/", "layout");
  return { ok: true, message: "Members saved." };
}

/** Adds a ready-made role (Agent, Team head, HR, Finance…) with its recommended access, then opens it. */
export async function addPresetRole(fd: FormData) {
  const actor = await requirePermission("settings.roles", "create");
  const p = ROLE_PRESETS.find((x) => x.key === str(fd, "preset"));
  if (!p) redirect("/settings/roles");
  let name = p.name;
  for (let i = 2; await db.role.findUnique({ where: { name } }); i++) name = `${p.name} ${i}`;
  const role = await db.role.create({ data: { name, description: p.description, permissions: { create: presetRows(p) } } });
  await audit(actor.id, "create", "role", role.id, `Created role ${name} from the ready-made "${p.name}"`);
  forget("session:");
  redirect(`/settings/roles/${role.id}`);
}
