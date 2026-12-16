import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { backupConfig, backupKey, keyId } from "@/lib/backup";

/** Super Admin: the key that opens the encrypted backups, as a text file to keep offline. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.isSuperAdmin) return new Response("Not found", { status: 404 });
  const key = backupKey(await backupConfig());
  if (!key) return new Response("Backups aren't encrypted yet (no Google client secret).", { status: 400 });
  await audit(user.id, "view", "backup", null, "Downloaded the backup recovery key");
  const text = [
    "AMS backup recovery key — keep this safe and private (password manager or a sealed printout).",
    "",
    `Key ID: ${keyId(key)}`,
    `Recovery key: ${key.toString("hex")}`,
    "",
    "To restore on any computer:",
    "  1. Download a backup folder from Google Drive → AMS backups.",
    "  2. npx prisma db push",
    "  3. BACKUP_KEY=<recovery key> npx tsx scripts/restore-backup.ts <folder or files> --yes",
    "",
    "The key also comes from the Google OAuth client secret (Google Cloud Console → Credentials), so a new server with",
    "the same G_CLIENT_SECRET can read the backups too.",
  ].join("\n");
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="AMS-backup-recovery-key-${keyId(key)}.txt"`, "cache-control": "no-store" } });
}
