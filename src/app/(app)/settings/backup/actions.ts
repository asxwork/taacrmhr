"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canStoreSecrets } from "@/lib/softphone";
import { backupConfig, runBackup, saveBackupConfig } from "@/lib/backup";
import { str, type FormState } from "@/lib/utils";

async function superAdmin() {
  const user = await requireUser();
  if (!user.isSuperAdmin) throw new Error("Only a Super Admin can manage backups.");
  return user;
}

export async function saveBackupSettings(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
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

/** Settings → Backup → Restore missing rows of one app from a chosen backup (nothing existing is changed). */
export async function restoreFromBackup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can restore." };
  const { restoreMissingFromBackup, BACKUP_GROUPS } = await import("@/lib/backup");
  const group = String(fd.get("group") ?? "") as (typeof BACKUP_GROUPS)[number]["key"];
  if (!BACKUP_GROUPS.some((g) => g.key === group)) return { error: "Choose an app." };
  try {
    const r = await restoreMissingFromBackup(String(fd.get("runId") ?? ""), group);
    const added = Object.entries(r.result).filter(([, v]) => v.added).map(([m, v]) => `${m}: ${v.added}`);
    const skipped = Object.values(r.result).reduce((s, v) => s + v.skipped, 0);
    await audit(user.id, "restore", "backup", null, `Restored missing ${group} rows from the backup of ${r.backupAt.toISOString()}: ${added.join(", ") || "none"}`);
    revalidatePath("/", "layout");
    return { ok: true, message: added.length ? `Added back ${added.join(", ")}.${skipped ? ` ${skipped} row(s) skipped (already there in another form, or their parent is gone).` : ""}` : "Nothing was missing: everything in that backup is already in AMS." };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 300) };
  }
}
