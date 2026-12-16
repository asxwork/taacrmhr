// Restores an AMS backup into the database in DATABASE_URL. Give it a backup folder downloaded from Google Drive
// (AMS backups → "AMS 2026-12-16_0600"), or one or more of its files (crm-….json.gz.enc, hr-…, …), or an older
// single-file backup (ams-database-*.json.gz). Only the tables inside the given files are replaced; everything else
// is left alone. Encrypted files (.enc) need the recovery key (Settings → Backup → Download recovery key) in
// BACKUP_KEY, or the Google client secret in G_CLIENT_SECRET / GOOGLE_CLIENT_SECRET.
//   1. npx prisma db push            (makes sure every table exists)
//   2. BACKUP_KEY=… npx tsx scripts/restore-backup.ts "AMS 2026-12-16_0600" --yes
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createDecipheriv, createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { Prisma, PrismaClient } from "@prisma/client";

const args = process.argv.slice(2);
const yes = args.includes("--yes");
const inputs = args.filter((a) => a !== "--yes");
if (!inputs.length || !yes) {
  console.error("Usage: npx tsx scripts/restore-backup.ts <backup folder | files…> --yes   (replaces the tables in those files)");
  process.exit(1);
}
const files = inputs.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).map((f) => path.join(p, f)) : [p])).filter((f) => /\.json\.gz(\.enc)?$/.test(f));
if (!files.length) { console.error("No backup files (.json.gz / .json.gz.enc) found."); process.exit(1); }

const secret = process.env.G_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
const key = process.env.BACKUP_KEY ? Buffer.from(process.env.BACKUP_KEY, "hex") : secret ? createHash("sha256").update(`ams-backup-v1:${secret}`).digest() : null;
const MAGIC = Buffer.from("AMSENC1");
function open(file: string) {
  let buf = readFileSync(file);
  if (buf.subarray(0, MAGIC.length).equals(MAGIC)) {
    if (!key) throw new Error(`${path.basename(file)} is encrypted: set BACKUP_KEY (the recovery key) first.`);
    const iv = buf.subarray(MAGIC.length, MAGIC.length + 12), tag = buf.subarray(buf.length - 16);
    const d = createDecipheriv("aes-256-gcm", key, iv);
    d.setAuthTag(tag);
    buf = Buffer.concat([d.update(buf.subarray(MAGIC.length + 12, buf.length - 16)), d.final()]);
  }
  return JSON.parse(gunzipSync(buf).toString("utf8")) as { createdAt: string; models: Record<string, Record<string, unknown>[]> };
}

const mysql = (process.env.DATABASE_URL ?? "").startsWith("mysql");
const db = new PrismaClient();

(async () => {
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const f of files) {
    const dump = open(f);
    console.log(`${path.basename(f)} · made ${dump.createdAt} · ${Object.keys(dump.models).length} tables`);
    Object.assign(data, dump.models);
  }
  const models = Prisma.dmmf.datamodel.models.filter((m) => m.name in data);
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(mysql ? "SET FOREIGN_KEY_CHECKS=0" : "PRAGMA defer_foreign_keys = ON");
    const t = tx as unknown as Record<string, { deleteMany: () => Promise<unknown>; createMany: (a: { data: object[] }) => Promise<unknown> }>;
    const name = (m: string) => m[0]!.toLowerCase() + m.slice(1);
    // Only the tables in these files are emptied and refilled.
    for (const m of models) await t[name(m.name)]!.deleteMany();
    for (const m of models) {
      const rows = data[m.name] ?? [];
      const dates = m.fields.filter((f) => f.type === "DateTime").map((f) => f.name);
      const scalars = new Set(m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => f.name));
      const clean = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => scalars.has(k)).map(([k, v]) => [k, dates.includes(k) && typeof v === "string" ? new Date(v) : v])));
      for (let i = 0; i < clean.length; i += 1000) await t[name(m.name)]!.createMany({ data: clean.slice(i, i + 1000) });
      if (clean.length) console.log(`${m.name}: ${clean.length}`);
    }
    if (mysql) await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS=1");
  }, { timeout: 30 * 60_000, maxWait: 60_000 });
  console.log(`Restore complete: ${models.length} tables.`);
  await db.$disconnect();
})().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
