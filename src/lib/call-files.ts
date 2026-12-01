// The exact files (and pasted text) imported into a calling campaign, so a Super Admin can download them again.
// Kept in the database (CallImportFile): files on the server's disk were lost on every redeploy. Files from before
// that still on disk are copied into the database the first time the campaign page lists them.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { OLD_UPLOAD_ROOT, UPLOAD_ROOT } from "./files";

const DIRS = [...new Set([path.join(UPLOAD_ROOT, "call-imports"), path.join(OLD_UPLOAD_ROOT, "call-imports")])];
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "file";
const okId = (id: string) => /^[a-z0-9]{10,40}$/i.test(id);
const MAX = 20_000_000;

export async function keepImportFile(campaignId: string, name: string, data: ArrayBuffer | Buffer | string, createdById?: string | null) {
  if (!okId(campaignId)) return;
  const body = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data instanceof Buffer ? data : new Uint8Array(data));
  if (!body.length || body.length > MAX) return;
  const stamp = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ").replace(":", "-");
  await db.callImportFile.create({ data: { campaignId, name: `${stamp} ${safe(name)}`, size: body.length, data: body, createdById: createdById ?? null } });
}

/** Old files saved on disk before the database kept them: copied in once (if the disk still has them). */
async function adoptDiskFiles(campaignId: string) {
  for (const dir of DIRS) {
    const folder = path.join(dir, campaignId);
    const names = await readdir(folder).catch(() => [] as string[]);
    if (!names.length) continue;
    const have = new Set((await db.callImportFile.findMany({ where: { campaignId }, select: { name: true } })).map((f) => f.name));
    for (const name of names) {
      if (have.has(name)) continue;
      const buf = await readFile(path.join(folder, name)).catch(() => null);
      if (buf && buf.length <= MAX) await db.callImportFile.create({ data: { campaignId, name, size: buf.length, data: buf } }).catch(() => {});
    }
  }
}

export async function listImportFiles(campaignId: string) {
  if (!okId(campaignId)) return [];
  await adoptDiskFiles(campaignId).catch(() => {});
  return db.callImportFile.findMany({ where: { campaignId }, select: { id: true, name: true, size: true, createdAt: true }, orderBy: { createdAt: "desc" } });
}

export async function importFile(campaignId: string, id: string) {
  if (!okId(campaignId) || !okId(id)) return null;
  return db.callImportFile.findFirst({ where: { id, campaignId } });
}
