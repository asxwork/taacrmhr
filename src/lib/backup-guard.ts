// Backup security (Dec 2026):
// 1. "Confirm it's you": restoring, changing backup settings, disconnecting a copy or making a new recovery key needs
//    the Super Admin's 2-step code (or password when 2-step is off) again, within the last 10 minutes.
// 2. Every such action is notified and emailed to ALL Super Admins, with who, when and from which IP.
// 3. Locked copies: AMS never deletes a backup younger than 30 days; the R2 copy is written with Object Lock.
// 4. Key rotation: the backup key is rotated every 90 days (old keys kept, sealed), with a health score.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { db } from "./db";
import { verifyPassword, type SessionUser } from "./auth";
import { openSecret } from "./softphone";
import { verifyTotp } from "./totp";

const COOKIE = "ams_backup_ok";
const MINUTES = 10;
export const LOCK_DAYS = 30;
const secret = () => process.env.VAULT_KEY || process.env.SIP_SECRET_KEY || process.env.CRON_SECRET || process.env.DATABASE_URL || "ams";
const sign = (v: string) => createHmac("sha256", secret()).update(`backup-stepup:${v}`).digest("hex");

/** Checks the 2-step code (or password) and opens backup actions for 10 minutes on this browser. */
export async function confirmIdentity(user: SessionUser, code: string, password: string) {
  const row = await db.user.findUnique({ where: { id: user.id }, select: { totpEnabled: true, totpSecret: true, passwordHash: true } });
  if (!row) return { error: "Not signed in." };
  let ok = false;
  if (row.totpEnabled) { const s = openSecret(row.totpSecret); ok = !!s && verifyTotp(s, code.replace(/\s/g, "")); }
  else ok = !!password && (await verifyPassword(password, row.passwordHash));
  if (!ok) { await alertSuperAdmins(user, "failed the identity check on Settings → Backup"); return { error: row.totpEnabled ? "That code didn't match." : "Wrong password." }; }
  const until = Date.now() + MINUTES * 60_000;
  const v = `${user.id}.${until}.${randomBytes(6).toString("hex")}`;
  (await cookies()).set(COOKIE, `${v}.${sign(v)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: MINUTES * 60 });
  return { ok: true as const };
}

/** True when this Super Admin confirmed their identity in the last 10 minutes (on this browser). */
export async function identityConfirmed(user: SessionUser) {
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  const i = raw.lastIndexOf(".");
  if (i < 0) return false;
  const v = raw.slice(0, i), sig = raw.slice(i + 1), want = sign(v);
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return false;
  const [uid, until] = v.split(".");
  return uid === user.id && Number(until) > Date.now();
}

/** Who, from where — for the alerts. */
async function where() {
  const h = await headers();
  return { ip: (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0]!.trim() || "unknown IP", agent: (h.get("user-agent") ?? "").slice(0, 80) };
}

/** Tells every Super Admin (notification + email) that someone did something to the backups. */
export async function alertSuperAdmins(user: SessionUser, what: string) {
  const { notify } = await import("./notify");
  const w = await where().catch(() => ({ ip: "unknown IP", agent: "" }));
  const when = new Date().toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) {
    await notify(a.id, `🔐 Backups: ${user.name} ${what}`, { body: `${when} (Karachi) · ${w.ip}${w.agent ? ` · ${w.agent}` : ""}\nIf this wasn't expected, change that person's password and check Settings → Backup.`, link: "/settings/backup", email: true, priority: "urgent" }).catch(() => {});
  }
}

/** Use at the top of every risky backup action: refuses without a fresh identity check, alerts everyone when it goes ahead. */
export async function guardBackupAction(user: SessionUser, what: string) {
  if (!(await identityConfirmed(user))) return { error: "Confirm it's you first (2-step code or password) at the top of this page." };
  await alertSuperAdmins(user, what);
  return null;
}
