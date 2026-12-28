"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canStoreSecrets } from "@/lib/softphone";
import { backupConfig, runBackup, saveBackupConfig } from "@/lib/backup";
import { str, type FormState } from "@/lib/utils";
import { confirmIdentity, guardBackupAction } from "@/lib/backup-guard";

async function superAdmin() {
  const user = await requireUser();
  if (!user.isSuperAdmin) throw new Error("Only a Super Admin can manage backups.");
  return user;
}

export async function saveBackupSettings(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
  { const g = await guardBackupAction(user, "changed the backup settings"); if (g) return g; }
  if (!canStoreSecrets()) return { error: "Set SIP_SECRET_KEY (or CRON_SECRET) on the server first — it's used to encrypt the Google keys." };
  const cur = await backupConfig();
  // The keys fields only appear when the keys aren't set on the server.
  const clientId = fd.has("clientId") ? str(fd, "clientId") : cur.clientId ?? "";
  const secret = str(fd, "clientSecret");
  const keepDays = Math.max(7, Math.min(365, Number(str(fd, "keepDays")) || 30));
  const everyHours = [4, 6, 12, 24].includes(Number(str(fd, "everyHours"))) ? Number(str(fd, "everyHours")) : 6;
  const changedClient = clientId !== (cur.clientId ?? "");
  await saveBackupConfig({
    clientId, clientSecret: secret || cur.clientSecret, keepDays, everyHours, includeFiles: fd.get("includeFiles") === "on",
    ...(changedClient ? { refreshToken: null, email: null, folderId: null } : {}),
  });
  await audit(user.id, "update", "backup", null, "Backup settings saved");
  revalidatePath("/settings/backup");
  return { ok: true, message: changedClient ? "Saved. Now press Connect Google Drive." : "Saved." };
}

export async function disconnectDrive() {
  const user = await superAdmin();
  { const g = await guardBackupAction(user, "disconnected Google Drive backups"); if (g) return; }
  await saveBackupConfig({ refreshToken: null, email: null, folderId: null });
  await audit(user.id, "update", "backup", null, "Disconnected Google Drive");
  revalidatePath("/settings/backup");
}

export async function backupNow() {
  const user = await superAdmin();
  await audit(user.id, "create", "backup", null, "Started a backup");
  after(() => runBackup("manual").catch(() => {}));
  revalidatePath("/settings/backup");
}

/** Opens the newest backup and checks every table can be read back (runs in the background). */
export async function restoreTestNow() {
  const user = await superAdmin();
  await audit(user.id, "create", "backup", null, "Started a backup restore test");
  after(async () => { await (await import("@/lib/backup")).runRestoreTest().catch(() => {}); });
  revalidatePath("/settings/backup");
}

const restoreFilter = (fd: FormData) => ({ holderId: str(fd, "holderId") || undefined, from: str(fd, "from") || undefined, to: str(fd, "to") || undefined, models: fd.get("billsOnly") === "on" ? ["FinProof"] : undefined });

/**
 * Settings → Backup → Restore missing rows of one app from a chosen backup (nothing existing is changed).
 * "Preview" (op=preview) only counts what would come back; "Restore" adds it.
 */
export async function restoreFromBackup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can restore." };
  const { restoreMissingFromBackup, BACKUP_GROUPS } = await import("@/lib/backup");
  const { describeRestore } = await import("@/lib/data-safety");
  const group = str(fd, "group") as (typeof BACKUP_GROUPS)[number]["key"];
  if (!BACKUP_GROUPS.some((g) => g.key === group)) return { error: "Choose an app." };
  const dryRun = str(fd, "op") !== "restore";
  if (!dryRun) { const g = await guardBackupAction(user, `restored ${group} records from a backup`); if (g) return g; }
  try {
    const r = await restoreMissingFromBackup(str(fd, "runId"), group, { dryRun, filter: restoreFilter(fd), recoveryKey: str(fd, "recoveryKey") || undefined });
    if (!dryRun) {
      await audit(user.id, "restore", "backup", null, `Restored missing ${group} rows from the backup of ${r.backupAt.toISOString()}: ${r.plan.map((p) => `${p.model} ${p.added}`).join(", ") || "none"}`);
      revalidatePath("/", "layout");
    }
    return { ok: true, message: describeRestore(r, dryRun) };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 300) };
  }
}

/** Settings → Backup → Safety copies: preview / restore missing rows from a copy taken before a risky action. */
export async function restoreFromSafety(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
  const { readSafetySnapshot, restoreMissingRows, describeRestore, SNAPSHOT_MODELS } = await import("@/lib/data-safety");
  const dryRun = str(fd, "op") !== "restore";
  if (!dryRun) { const g = await guardBackupAction(user, "restored records from a safety copy"); if (g) return g; }
  try {
    const dump = await readSafetySnapshot(str(fd, "name"));
    const order = Object.values(SNAPSHOT_MODELS).flatMap((m) => m.models);
    const r = await restoreMissingRows(dump, order, { dryRun, filter: restoreFilter(fd) });
    if (!dryRun) {
      await audit(user.id, "restore", "backup", null, `Restored missing rows from the safety copy ${str(fd, "name")}: ${r.plan.map((p) => `${p.model} ${p.added}`).join(", ") || "none"}`);
      revalidatePath("/", "layout");
    }
    return { ok: true, message: describeRestore(r, dryRun) };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 300) };
  }
}

/** Second copy (R2 / S3) and the outside alarm link. The storage secret is sealed; empty keeps the saved one. */
export async function saveSafetySettings(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
  { const g = await guardBackupAction(user, "changed the second-copy / safety settings"); if (g) return g; }
  const { safetyConfig, saveSafetyConfig, sealOffsiteSecret } = await import("@/lib/data-safety");
  const cur = await safetyConfig();
  const deadman = str(fd, "deadmanUrl");
  if (deadman && !/^https:\/\/\S+$/.test(deadman)) return { error: "The alarm link must start with https://" };
  const endpoint = str(fd, "endpoint").replace(/\/+$/, ""), bucket = str(fd, "bucket"), accessKeyId = str(fd, "accessKeyId"), secret = str(fd, "secret");
  if (endpoint && !/^https:\/\//.test(endpoint)) return { error: "The storage address must start with https://" };
  if (secret && !canStoreSecrets()) return { error: "Set SIP_SECRET_KEY (or CRON_SECRET) on the server first — it's used to lock the storage key." };
  await saveSafetyConfig({
    deadmanUrl: deadman || null,
    offsite: endpoint || bucket || accessKeyId ? { endpoint, bucket, accessKeyId, region: str(fd, "region") || "auto", on: fd.get("offsiteOn") === "on", secretSealed: secret ? sealOffsiteSecret(secret) : cur.offsite?.secretSealed ?? null } : null,
  });
  await audit(user.id, "update", "backup", null, "Backup safety settings saved (second copy / alarm link)");
  revalidatePath("/settings/backup");
  return { ok: true, message: "Saved." };
}

/** Uploads a tiny test file to the second location and pings the alarm link. */
export async function testSafety(_: FormState): Promise<FormState> {
  await superAdmin();
  const { offsiteKeys, s3Put, safetyConfig } = await import("@/lib/data-safety");
  const out: string[] = [];
  const k = await offsiteKeys();
  if (k) {
    try { await s3Put(k, `AMS test/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.txt`, Buffer.from("AMS backup test"), "text/plain"); out.push("Second copy: test file uploaded ✓"); }
    catch (e) { out.push(`Second copy failed: ${(e as Error).message}`); }
  } else out.push("Second copy: not set up.");
  const url = (await safetyConfig()).deadmanUrl;
  if (url) {
    const ok = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok).catch(() => false);
    out.push(ok ? "Alarm link: pinged ✓" : "Alarm link: no answer — check the link.");
  } else out.push("Alarm link: not set.");
  return { ok: true, message: out.join(" · ") };
}

/** Makes a new recovery key. Its private half is shown once (print it); only the public half is kept. */
export async function createRecoveryKey(_: FormState): Promise<FormState> {
  const user = await superAdmin();
  { const g = await guardBackupAction(user, "made a new recovery key"); if (g) return g; }
  const { newRecoveryKey, saveSafetyConfig } = await import("@/lib/data-safety");
  const k = newRecoveryKey();
  await saveSafetyConfig({ recovery: { pub: k.pub, fp: k.fp, createdAt: new Date().toISOString() } });
  await audit(user.id, "create", "backup", null, `New backup recovery key (${k.fp})`);
  // No page refresh here: the key is shown only in this message, and a refresh could wipe it before it's copied.
  return { ok: true, message: `Your recovery key (shown only now — print it or write it down and keep it somewhere safe, away from the office computer): ${k.printable}   It is locked into every backup from now on. Older backups still open with the Google secret.` };
}

/** Checks a printed recovery key against the newest backup (nothing changes). */
export async function checkRecoveryKey(_: FormState, fd: FormData): Promise<FormState> {
  await superAdmin();
  try {
    const r = await (await import("@/lib/backup")).testRecoveryKey(str(fd, "recoveryKey"));
    return { ok: true, message: `✓ Your recovery key opens the backup of ${r.backupAt.toLocaleString("en-GB", { timeZone: "Asia/Karachi" })}.` };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 300) };
  }
}

/** "Confirm it's you" on Settings → Backup: opens restore / settings / disconnect for 10 minutes. */
export async function confirmBackupIdentity(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
  const r = await confirmIdentity(user, str(fd, "code"), String(fd.get("password") ?? ""));
  if ("error" in r) return { error: r.error };
  revalidatePath("/settings/backup");
  return { ok: true, message: "Confirmed. Backup actions are open for 10 minutes." };
}

/** Second copy: is it locked (can't be deleted)? Writes a test file and tries to delete it. */
export async function runLockTest(_: FormState): Promise<FormState> {
  await superAdmin();
  try {
    const r = await (await import("@/lib/data-safety")).offsiteLockTest();
    revalidatePath("/settings/backup");
    if ("error" in r && r.error) return { error: r.error };
    return r.locked ? { ok: true, message: "Locked ✓ — the second copy refused the delete." } : { error: "Not locked: the test file could be deleted. Turn on the 30-day bucket lock (see the steps on this page)." };
  } catch (e) { return { error: (e as Error).message.slice(0, 300) }; }
}
