import { getCurrentUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { APP_URL } from "@/lib/notify";
import { newExtensionKey } from "@/lib/zameen";
import { buildExtensionZip } from "@/lib/zameen-extension";

/** Downloads the AMS Zameen Sync Chrome extension with a new key (copies installed earlier stop working). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !(user.isSuperAdmin || (can(user, "inventory.units", "create") && scopeFor(user, "inventory.units", "edit") === "all"))) return new Response("Forbidden", { status: 403 });
  const key = await newExtensionKey(user.id);
  const zip = await buildExtensionZip(APP_URL(), key);
  await audit(user.id, "update", "setting", "zameen.sync", "Downloaded the AMS Zameen Sync extension (new key)");
  return new Response(new Uint8Array(zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="AMS-Zameen-Sync.zip"', "Cache-Control": "private, no-store" } });
}
