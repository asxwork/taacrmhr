// Data safety: nothing uploaded to AMS should ever be lost.
//  1. Live copy: every few minutes each new or changed upload is copied to Google Drive ("AMS backups/AMS files"),
//     so a file that disappears from the server comes straight back, even one uploaded an hour ago.
//  2. Recycle bin: deleting a file moves it to .trash for 30 days (files.ts → deleteUpload) and it can be put back.
//  3. Local database copy: once a day a full database copy is also saved on the server, outside the app folder
//     (last 7 kept), so there is a second copy even when Google Drive is down.
// Settings → System health shows all of it; problems() alerts Super Admins when any of it stops working.
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { db } from "./db";
import { OLD_UPLOAD_ROOT, UPLOAD_ROOT, resolveUpload } from "./files";

const STATUS_KEY = "filesync.status";
const FOLDER_KEY = "filesync.folder";

export type SyncStatus = { at: string; ok: boolean; onServer: number; copied: number; waiting: number; uploaded: number; error?: string };

/** Where the daily local database copies go: next to the uploads folder (outside the app), or ./backups-local in dev. */
export const LOCAL_BACKUP_DIR = UPLOAD_ROOT === OLD_UPLOAD_ROOT ? path.join(process.cwd(), "backups-local") : path.join(path.dirname(UPLOAD_ROOT), "ams-backups");

const toRel = (p: string) => p.split(path.sep).join("/");

/** Every file under the uploads folder (not the preview copies, not the recycle bin). */
async function walk(dir = UPLOAD_ROOT, out: { rel: string; size: number }[] = []) {
  for (const it of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (it.name.startsWith(".")) continue; // .thumbs, .trash, hidden files
    const abs = path.join(dir, it.name);
    if (it.isDirectory()) await walk(abs, out);
    else if (it.isFile()) { const s = await stat(abs).catch(() => null); if (s) out.push({ rel: toRel(path.relative(UPLOAD_ROOT, abs)), size: s.size }); }
  }
  return out;
}

async function filesFolder(token: string) {
  const { backupConfig, ensureFolder, subFolder } = await import("./backup");
  const saved = (await db.setting.findUnique({ where: { key: FOLDER_KEY } }))?.value;
  if (saved) {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${saved}?fields=id,trashed`, { headers: { authorization: `Bearer ${token}` } });
    if (r.ok && !((await r.json()) as { trashed?: boolean }).trashed) return saved;
  }
  const root = await ensureFolder(token, await backupConfig());
  const id = await subFolder(token, root, "AMS files (live copy)");
  await db.setting.upsert({ where: { key: FOLDER_KEY }, update: { value: id }, create: { key: FOLDER_KEY, value: id } });
  return id;
}

const mimeOf = (p: string) => ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm" } as Record<string, string>)[p.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";

/**
 * Copies new and changed uploads to Google Drive, and notices files that vanished from the server. Stops after
 * `maxMs` so one run never holds the server long; the next run carries on. Never throws.
 */
export async function syncFileCopies(maxMs = 4 * 60_000): Promise<SyncStatus | null> {
  const { backupConfig, accessToken, upload } = await import("./backup");
  const c = await backupConfig();
  if (!c.clientId || !c.clientSecret || !c.refreshToken) return null;
  const started = Date.now();
  const local = await walk();
  const rows = await db.fileCopy.findMany({ where: { NOT: { path: { startsWith: ".trash/" } } }, select: { id: true, path: true, size: true, goneAt: true } });
  const byPath = new Map(rows.map((r) => [r.path, r]));
  const here = new Set(local.map((f) => f.rel));
  // Files that were copied but are no longer on the server: lost (a deploy, a disk problem) — they can come back.
  const vanished = rows.filter((r) => !here.has(r.path) && !r.goneAt).map((r) => r.id);
  if (vanished.length) await db.fileCopy.updateMany({ where: { id: { in: vanished } }, data: { goneAt: new Date() } });
  const back = rows.filter((r) => here.has(r.path) && r.goneAt).map((r) => r.id);
  if (back.length) await db.fileCopy.updateMany({ where: { id: { in: back } }, data: { goneAt: null } });

  const todo = local.filter((f) => byPath.get(f.rel)?.size !== f.size);
  let uploaded = 0, error: string | undefined;
  if (todo.length) {
    try {
      const token = await accessToken(c);
      const folder = await filesFolder(token);
      for (const f of todo) {
        if (Date.now() - started > maxMs) break;
        const abs = resolveUpload(f.rel);
        if (!abs) continue;
        const up = await upload(token, folder, abs, f.rel.replace(/\//g, " ∕ "), mimeOf(f.rel));
        const old = byPath.get(f.rel);
        if (old) await db.fileCopy.update({ where: { id: old.id }, data: { size: f.size, driveId: up.id, copiedAt: new Date(), goneAt: null } });
        else await db.fileCopy.create({ data: { path: f.rel, size: f.size, driveId: up.id } });
        uploaded++;
      }
    } catch (e) { error = (e as Error).message.slice(0, 300); }
  }
  const copied = await db.fileCopy.count({ where: { goneAt: null, NOT: { path: { startsWith: ".trash/" } } } });
  const status: SyncStatus = { at: new Date().toISOString(), ok: !error, onServer: local.length, copied, waiting: Math.max(0, todo.length - uploaded), uploaded, ...(error && { error }) };
  await db.setting.upsert({ where: { key: STATUS_KEY }, update: { value: JSON.stringify(status) }, create: { key: STATUS_KEY, value: JSON.stringify(status) } });
  await (await import("./heartbeat")).beat("filesync", !error, error);
  return status;
}

export async function syncStatus(): Promise<SyncStatus | null> {
  const row = await db.setting.findUnique({ where: { key: STATUS_KEY } });
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}

/** Downloads one Drive copy to its place on the server (never overwrites). */
async function fetchCopy(token: string, driveId: string, rel: string) {
  const abs = resolveUpload(rel);
  if (!abs || existsSync(abs)) return false;
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${driveId}?alt=media`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok || !res.body) return false;
  await mkdir(path.dirname(abs), { recursive: true });
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(abs));
  return true;
}

/** Brings back files that vanished from the server (or the given paths) from their live copy in Drive. */
export async function restoreFromLiveCopy(paths?: string[]) {
  const { backupConfig, accessToken } = await import("./backup");
  const c = await backupConfig();
  if (!c.refreshToken) return { restored: 0, still: paths?.length ?? 0 };
  const rows = await db.fileCopy.findMany({ where: paths ? { path: { in: paths } } : { goneAt: { not: null } } });
  if (!rows.length) return { restored: 0, still: paths?.length ?? 0 };
  const token = await accessToken(c);
  let restored = 0;
  for (const r of rows) {
    try { if (await fetchCopy(token, r.driveId, r.path)) { restored++; await db.fileCopy.update({ where: { id: r.id }, data: { goneAt: null } }); } }
    catch (e) { console.error(`Restoring ${r.path} failed:`, e); }
  }
  const found = new Set(rows.map((r) => r.path));
  return { restored, still: paths ? paths.filter((p) => !found.has(p)).length : 0 };
}

// ─── Recycle bin ─────────────────────────────────────────────

/** Files deleted in the last 30 days, newest first. */
export async function trashList(limit = 50) {
  const bin = path.join(UPLOAD_ROOT, ".trash");
  const days = (await readdir(bin).catch(() => [] as string[])).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse();
  const out: { rel: string; day: string; size: number }[] = [];
  let total = 0;
  for (const day of days) {
    const files = await walkAll(path.join(bin, day));
    total += files.length;
    for (const f of files) if (out.length < limit) out.push({ rel: toRel(path.relative(path.join(bin, day), f.abs)), day, size: f.size });
  }
  return { total, items: out };
}

async function walkAll(dir: string, out: { abs: string; size: number }[] = []) {
  for (const it of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const abs = path.join(dir, it.name);
    if (it.isDirectory()) await walkAll(abs, out);
    else { const s = await stat(abs).catch(() => null); if (s) out.push({ abs, size: s.size }); }
  }
  return out;
}

/** Puts a deleted file back where it was (only if nothing is there now). */
export async function restoreFromTrash(day: string, rel: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const from = resolveUpload(path.join(".trash", day, rel));
  const to = resolveUpload(rel);
  if (!from || !to || !existsSync(from) || existsSync(to)) return false;
  await mkdir(path.dirname(to), { recursive: true });
  await rename(from, to);
  await db.fileCopy.updateMany({ where: { path: toRel(path.join(".trash", day, rel)) }, data: { path: toRel(rel), goneAt: null } });
  return true;
}

/** Daily: empties recycle-bin days older than 30 days (and their Drive copies). */
export async function purgeFileTrash(keepDays = 30) {
  const bin = path.join(UPLOAD_ROOT, ".trash");
  const cutoff = new Date(Date.now() - keepDays * 864e5).toISOString().slice(0, 10);
  let removed = 0;
  for (const day of await readdir(bin).catch(() => [] as string[])) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= cutoff) continue;
    const rows = await db.fileCopy.findMany({ where: { path: { startsWith: `.trash/${day}/` } }, select: { id: true, driveId: true } });
    if (rows.length) {
      try {
        const { backupConfig, accessToken } = await import("./backup");
        const token = await accessToken(await backupConfig());
        for (const r of rows) await fetch(`https://www.googleapis.com/drive/v3/files/${r.driveId}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
      } catch { /* Drive not reachable: the copies stay, harmless */ }
      await db.fileCopy.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    }
    await rm(path.join(bin, day), { recursive: true, force: true });
    removed++;
  }
  return removed;
}

// ─── Local database copy ─────────────────────────────────────

/** Saves a full database copy on the server (outside the app folder) and keeps the newest 7. */
export async function localDbSnapshot(keep = 7) {
  await mkdir(LOCAL_BACKUP_DIR, { recursive: true });
  const name = `ams-db-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json.gz`;
  const tmp = path.join(LOCAL_BACKUP_DIR, `${name}.part`);
  const { dumpDatabase } = await import("./backup");
  await dumpDatabase(tmp);
  await rename(tmp, path.join(LOCAL_BACKUP_DIR, name));
  const all = (await readdir(LOCAL_BACKUP_DIR)).filter((f) => /^ams-db-.*\.json\.gz$/.test(f)).sort().reverse();
  for (const old of all.slice(keep)) await rm(path.join(LOCAL_BACKUP_DIR, old), { force: true });
  await (await import("./heartbeat")).beat("localdb");
  return name;
}

export async function localSnapshots() {
  const all = (await readdir(LOCAL_BACKUP_DIR).catch(() => [] as string[])).filter((f) => /^ams-db-.*\.json\.gz$/.test(f)).sort().reverse();
  return Promise.all(all.map(async (f) => { const s = await stat(path.join(LOCAL_BACKUP_DIR, f)); return { name: f, size: s.size, at: s.mtime }; }));
}

/** Daily job helper: a local copy when the newest one is older than 20 hours. */
export async function localSnapshotIfDue() {
  const newest = (await localSnapshots())[0];
  if (newest && Date.now() - +newest.at < 20 * 3600_000) return null;
  return localDbSnapshot();
}

// ─── Space ───────────────────────────────────────────────────

/** Free space on the disk that holds the uploads. */
export async function diskSpace() {
  try { const s = await statfs(UPLOAD_ROOT); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return null; }
}

/** Google Drive storage of the backup account (cached for an hour). */
export async function driveSpace(): Promise<{ used: number; limit: number | null } | null> {
  const key = "filesync.driveSpace";
  const row = await db.setting.findUnique({ where: { key } });
  try { const v = row ? JSON.parse(row.value) : null; if (v && Date.now() - v.t < 3600_000) return v.s; } catch {}
  try {
    const { backupConfig, accessToken } = await import("./backup");
    const c = await backupConfig();
    if (!c.refreshToken) return null;
    const token = await accessToken(c);
    const r = await fetch("https://www.googleapis.com/drive/v3/about?fields=storageQuota", { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const q = ((await r.json()) as { storageQuota: { usage: string; limit?: string } }).storageQuota;
    const s = { used: Number(q.usage), limit: q.limit ? Number(q.limit) : null };
    await db.setting.upsert({ where: { key }, update: { value: JSON.stringify({ t: Date.now(), s }) }, create: { key, value: JSON.stringify({ t: Date.now(), s }) } });
    return s;
  } catch { return null; }
}

/** Data-safety problems for the watchdog (System health and the daily alert). */
export async function safetyProblems(driveOn: boolean) {
  const list: string[] = [];
  const gone = await db.fileCopy.count({ where: { goneAt: { not: null } } });
  if (gone) list.push(`${gone} uploaded file(s) disappeared from the server — bring them back in System health → Data safety (they have a copy in Google Drive).`);
  if (driveOn) {
    const s = await syncStatus();
    if (s && !s.ok) list.push(`Copying files to Google Drive failed: ${s.error ?? "unknown error"}`);
    else if (s && s.waiting > 0 && Date.now() - +new Date(s.at) > 2 * 3600_000) list.push(`${s.waiting} file(s) are not copied to Google Drive yet.`);
    const space = await driveSpace();
    if (space?.limit && space.used / space.limit > 0.9) list.push(`The Google Drive used for backups is ${Math.round((space.used / space.limit) * 100)}% full — free up space or buy more storage, or backups will stop.`);
  } else list.push("Google Drive backup isn't connected: uploaded files and the database have no copy off the server. Connect it in Settings → Backup.");
  const disk = await diskSpace();
  if (disk && disk.free < 1e9) list.push(`Only ${(disk.free / 1e9).toFixed(1)} GB free on the server disk — uploads will fail when it is full.`);
  const newest = (await localSnapshots())[0];
  if (!newest || Date.now() - +newest.at > 2 * 864e5) list.push("No local database copy on the server in the last 2 days.");
  return list;
}
