import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { backupConfig, backupKey, currentBackupKey, keyId, keyring } from "@/lib/backup";
import { alertSuperAdmins, identityConfirmed } from "@/lib/backup-guard";

/** Super Admin: the keys that open the encrypted backups, as a text file to keep offline. Needs a fresh identity check. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.isSuperAdmin) return new Response("Not found", { status: 404 });
  if (!(await identityConfirmed(user))) return new Response("Confirm it's you first: Settings → Backup → Confirm it's you (2-step code or password), then download again.", { status: 403 });
  const c = await backupConfig();
  const key = await currentBackupKey(c);
  if (!key) return new Response("Backups aren't encrypted yet (no Google client secret).", { status: 400 });
  await audit(user.id, "view", "backup", null, "Downloaded the backup key file");
  await alertSuperAdmins(user, "downloaded the backup key file");
  // Every key ever used (rotated every 90 days), newest first, so any backup can be opened.
  const all: { id: string; hex: string; from: string }[] = [];
  const { openSecret } = await import("@/lib/softphone");
  for (const e of [...(await keyring())].reverse()) { const hex = openSecret(e.sealed); if (hex) all.push({ id: e.id, hex, from: e.from.slice(0, 10) }); }
  const legacy = backupKey(c);
  if (legacy) all.push({ id: keyId(legacy), hex: legacy.toString("hex"), from: "from the Google client secret" });
  const text = [
    "AMS backup keys — keep this safe and private (password manager or a sealed printout).",
    "Each backup's manifest names the key id it was made with. Newest key first.",
    "",
    ...all.map((k) => `Key ${k.id} (${k.from}): ${k.hex}`),
    "",
    "To restore on any computer:",
    "  1. Download a backup folder from Google Drive → AMS backups.",
    "  2. npx prisma db push",
    "  3. BACKUP_KEY=<the key with that backup's id> npx tsx scripts/restore-backup.ts <folder or files> --yes",
    "",
    "Your printed recovery key (Settings → Backup → Recovery key) also opens every backup made after it was created.",
  ].join("\n");
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="AMS-backup-keys-${keyId(key)}.txt"`, "cache-control": "no-store" } });
}
