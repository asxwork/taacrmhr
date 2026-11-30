"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, verifyPassword } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { isUnlocked, open, seal, unlock, vaultAccess, vaultReady } from "@/lib/vault";
import { str, type FormState } from "@/lib/utils";

async function ctx(employeeId: string, action: "view" | "create" | "edit" | "delete") {
  const user = await requireUser();
  if ((await disabledFeatures()).has("hr-vault")) return { error: "The password vault is switched off." } as const;
  const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, userId: true, branchId: true } });
  if (!emp || !(await vaultAccess(user, emp, action))) return { error: "You can't open this person's vault." } as const;
  return { user, emp } as const;
}
async function log(employeeId: string, user: { id: string; name: string }, action: string, credentialId: string | null, title: string | null) {
  const ip = ((await headers()).get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
  await db.credentialLog.create({ data: { employeeId, credentialId, userId: user.id, userName: user.name, action, title, ip } });
}
const refresh = (employeeId: string) => { revalidatePath(`/hr/employees/${employeeId}`); revalidatePath("/me"); };

/** Re-enter your own AMS password: reveals are allowed for the next 10 minutes. */
export async function unlockVault(password: string): Promise<{ ok?: boolean; error?: string }> {
  const user = await requireUser();
  const me = await db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!me || !password || !(await verifyPassword(password, me.passwordHash))) return { error: "That isn't your AMS password." };
  unlock(user.id);
  return { ok: true };
}

/** The password of one login (only while unlocked); logged. */
export async function revealCredential(id: string, why: "view" | "copy" = "view"): Promise<{ secret?: string; notes?: string | null; locked?: boolean; error?: string }> {
  const c = await db.employeeCredential.findUnique({ where: { id } });
  if (!c) return { error: "Not found." };
  const x = await ctx(c.employeeId, "view");
  if ("error" in x) return { error: x.error };
  if (!isUnlocked(x.user.id)) return { locked: true };
  const secret = open(c.secret);
  if (secret == null) return { error: "Couldn't decrypt: the vault key on the server has changed." };
  await log(c.employeeId, x.user, why === "copy" ? "copied" : "revealed", c.id, c.title);
  return { secret, notes: open(c.notes) };
}

export async function saveCredential(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id"), employeeId = str(fd, "employeeId");
  const x = await ctx(employeeId, id ? "edit" : "create");
  if ("error" in x) return { error: x.error };
  if (!vaultReady()) return { error: "The vault key isn't set on the server yet (VAULT_KEY), so nothing can be stored safely." };
  const title = str(fd, "title").slice(0, 120);
  if (!title) return { error: "Name it (e.g. Zameen agent login, Office Wi-Fi)." };
  const password = String(fd.get("secret") ?? "");
  const base = { title, username: str(fd, "username").slice(0, 190) || null, url: str(fd, "url").slice(0, 500) || null };
  const notes = str(fd, "notes").slice(0, 2000);
  if (id) {
    const c = await db.employeeCredential.findFirst({ where: { id, employeeId } });
    if (!c) return { error: "Not found." };
    await db.employeeCredential.update({ where: { id }, data: { ...base, ...(password ? { secret: seal(password) } : {}), notes: notes ? seal(notes) : null } });
    await log(employeeId, x.user, password ? "changed password" : "edited", id, title);
  } else {
    if (!password) return { error: "Enter the password." };
    const c = await db.employeeCredential.create({ data: { ...base, employeeId, secret: seal(password), notes: notes ? seal(notes) : null, createdById: x.user.id } });
    await log(employeeId, x.user, "added", c.id, title);
  }
  refresh(employeeId);
  return { ok: true, message: "Saved (encrypted)." };
}

export async function deleteCredential(fd: FormData) {
  const c = await db.employeeCredential.findUnique({ where: { id: str(fd, "id") } });
  if (!c) return;
  const x = await ctx(c.employeeId, "delete");
  if ("error" in x) return;
  await db.employeeCredential.delete({ where: { id: c.id } });
  await log(c.employeeId, x.user, "deleted", null, c.title);
  refresh(c.employeeId);
}
