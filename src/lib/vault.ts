// HR password vault. Work logins per employee, encrypted at rest with AES-256-GCM. The key comes from VAULT_KEY
// (falls back to SIP_SECRET_KEY / CRON_SECRET) and is never stored in the database, so a stolen database or backup
// alone can't be read. Who may see: the employee themselves, people with HR → Password vault for that employee
// (by scope), and Super Admins. Revealing needs the viewer's own AMS password again (unlocked for 10 minutes) and
// every reveal, copy and change is logged.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SessionUser } from "./auth";
import type { Action } from "./rbac";
import { scopeMatcher, can } from "./permissions";

function key() {
  const k = process.env.VAULT_KEY || process.env.SIP_SECRET_KEY || (process.env.CRON_SECRET && process.env.CRON_SECRET !== "change-me" ? process.env.CRON_SECRET : "");
  return k ? createHash("sha256").update(`ams-vault:${k}`).digest() : null;
}
export const vaultReady = () => !!key();

export function seal(plain: string) {
  const k = key();
  if (!k) throw new Error("The vault key isn't set on the server (VAULT_KEY).");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${[iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".")}`;
}
export function open(sealed: string | null) {
  const k = key();
  if (!k || !sealed?.startsWith("v1.")) return null;
  try {
    const [iv, tag, enc] = sealed.slice(3).split(".").map((p) => Buffer.from(p, "base64"));
    const d = createDecipheriv("aes-256-gcm", k, iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(enc!), d.final()]).toString("utf8");
  } catch { return null; }
}

/** What this user may do with this employee's vault. */
export async function vaultAccess(user: SessionUser, emp: { userId: string | null; branchId: string | null }, action: Action = "view") {
  if (user.isSuperAdmin) return true;
  if (emp.userId === user.id) return true; // your own work logins
  if (!can(user, "hr.vault", action)) return false;
  return (await scopeMatcher(user, "hr.vault", action))({ ownerId: emp.userId, branchId: emp.branchId });
}

// Re-entering the password unlocks reveals for 10 minutes (per server process; a restart simply asks again).
const g = globalThis as unknown as { __vaultUnlock?: Map<string, number> };
const unlocked = (g.__vaultUnlock ??= new Map());
export const isUnlocked = (userId: string) => (unlocked.get(userId) ?? 0) > Date.now();
export const unlock = (userId: string) => unlocked.set(userId, Date.now() + 10 * 60_000);
