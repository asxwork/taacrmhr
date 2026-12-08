"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { forget } from "@/lib/memo";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { str, type FormState } from "@/lib/utils";

const superAdmin = async () => { const u = await requireUser(); if (!u.isSuperAdmin) throw new Error("Super Admin only."); return u; };

/** The banner everyone sees at the top (e.g. "AMS will update at 8 PM — save your work"). Empty = off. */
export async function saveBanner(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
  const text = str(fd, "banner").slice(0, 200);
  await db.setting.upsert({ where: { key: "maintenance.banner" }, update: { value: text }, create: { key: "maintenance.banner", value: text } });
  await audit(user.id, "update", "settings", null, text ? `Maintenance banner: ${text}` : "Maintenance banner removed");
  forget("setting:banner");
  revalidatePath("/", "layout");
  return { ok: true, message: text ? "Banner is showing to everyone." : "Banner removed." };
}

export async function clearErrors() {
  const user = await superAdmin();
  await db.errorLog.deleteMany({});
  await audit(user.id, "delete", "settings", null, "Cleared the error log");
  revalidatePath("/settings/health");
}

/** Files gone for good: remove their broken links (pages show "no photo / no bill" instead of a broken file). */
export async function removeBrokenFileLinks(): Promise<FormState> {
  const user = await superAdmin();
  const r = await (await import("@/lib/upload-safety")).removeBrokenLinks();
  await audit(user.id, "update", "settings", null, `Removed ${r.removed} broken file link(s)`);
  revalidatePath("/settings/health");
  if (!r.removed) return { ok: true, message: "No broken links." };
  const { inBackground } = await import("@/lib/notify");
  inBackground(async () => { const { retryMissingPhotos } = await import("@/lib/listing-import"); await retryMissingPhotos(300); });
  return { ok: true, message: `Removed ${r.removed} broken link(s): ${Object.entries(r.byType).map(([k, n]) => `${k} ${n}`).join(", ")}. Zameen listing photos are downloading again.` };
}

/** Bring missing pictures and files back from the newest Google Drive backup (never overwrites a file). */
export async function restoreMissingFiles(): Promise<FormState> {
  const user = await superAdmin();
  try {
    const r = await (await import("@/lib/upload-safety")).restoreMissingFromBackup();
    if ("error" in r) return { error: r.error };
    await audit(user.id, "update", "settings", null, `Restored ${r.restored} missing file(s) from ${r.from}`);
    revalidatePath("/settings/health");
    return { ok: true, message: r.restored ? `Brought back ${r.restored} file(s) from ${r.from}.${r.still ? ` ${r.still} could not be found in any backup.` : ""}` : r.still ? `${r.still} missing file(s) are not in any of the backups in Google Drive.` : "Nothing is missing." };
  } catch (e) {
    return { error: `Couldn't restore: ${e instanceof Error ? e.message.slice(0, 300) : "unknown error"}` };
  }
}

/** Copy new uploads to Google Drive now (normally every 15 minutes). */
export async function syncFilesNow(): Promise<FormState> {
  await superAdmin();
  const r = await (await import("@/lib/file-safety")).syncFileCopies(50_000);
  revalidatePath("/settings/health");
  if (!r) return { error: "Connect Google Drive in Settings → Backup first." };
  if (!r.ok) return { error: `Copying failed: ${r.error}` };
  return { ok: true, message: `Copied ${r.uploaded} file(s).${r.waiting ? ` ${r.waiting} more will follow in the next runs.` : " Every file has a copy in Google Drive."}` };
}

/** Files that disappeared from the server: download them back from their live copy in Drive. */
export async function restoreLostFiles(): Promise<FormState> {
  const user = await superAdmin();
  const r = await (await import("@/lib/file-safety")).restoreFromLiveCopy();
  await audit(user.id, "update", "settings", null, `Brought back ${r.restored} lost file(s) from the live copy`);
  revalidatePath("/settings/health");
  return { ok: true, message: r.restored ? `Brought back ${r.restored} file(s).` : "Nothing to bring back." };
}

/** Put a deleted file back from the recycle bin. */
export async function undeleteFile(_: FormState, fd: FormData): Promise<FormState> {
  const user = await superAdmin();
  const day = str(fd, "day"), rel = str(fd, "rel");
  const ok = await (await import("@/lib/file-safety")).restoreFromTrash(day, rel);
  if (!ok) return { error: "Couldn't put it back (already back, or a file with that name exists)." };
  await audit(user.id, "update", "settings", null, `Restored deleted file ${rel}`);
  revalidatePath("/settings/health");
  return { ok: true, message: "File is back where it was." };
}

/** A database copy on the server right now. */
export async function snapshotNow(): Promise<FormState> {
  const user = await superAdmin();
  try {
    const name = await (await import("@/lib/file-safety")).localDbSnapshot();
    await audit(user.id, "create", "settings", null, `Saved a database copy on the server (${name})`);
    revalidatePath("/settings/health");
    return { ok: true, message: `Saved ${name}.` };
  } catch (e) { return { error: `Couldn't save: ${(e as Error).message.slice(0, 200)}` }; }
}
