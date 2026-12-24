// Data safety (Dec 2026, after the day the Bushra entries were wiped by an import option):
//  · safety copies of one app's tables right before risky actions (imports, bulk deletes, merges), restorable;
//  · "restore missing" from any backup or safety copy, with a preview first;
//  · an alarm when the number of important records suddenly drops;
//  · a second, off-Google copy of every backup (Cloudflare R2 / any S3 storage);
//  · a printable recovery key that can open backups even if the Google secret changes;
//  · an outside "dead man's switch" ping after each good backup;
//  · monthly Excel copies anyone can open without AMS.
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { openSecret, sealSecret } from "./softphone";

// ─── Settings ─────────────────────────────────────────────────

const KEY = "backup.safety";
export type SafetyConfig = {
  /** S3-compatible storage for a second copy (Cloudflare R2: https://<account>.r2.cloudflarestorage.com). */
  offsite?: { endpoint: string; bucket: string; region?: string; accessKeyId: string; secretSealed?: string | null; on?: boolean } | null;
  /** healthchecks.io-style link pinged after each good backup. */
  deadmanUrl?: string | null;
  /** Public half of the recovery key (the private half was shown once, for printing). */
  recovery?: { pub: string; fp: string; createdAt: string } | null;
  /** Last successful offsite upload, for the page. */
  offsiteLast?: { at: string; ok: boolean; error?: string } | null;
};
export async function safetyConfig(): Promise<SafetyConfig> {
  try { return JSON.parse((await db.setting.findUnique({ where: { key: KEY } }))?.value || "{}"); } catch { return {}; }
}
export async function saveSafetyConfig(patch: Partial<SafetyConfig>) {
  const value = JSON.stringify({ ...(await safetyConfig()), ...patch });
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
}
/** Offsite keys: from the server (R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) or the Backup page. */
export async function offsiteKeys() {
  const env = { endpoint: process.env.R2_ENDPOINT, bucket: process.env.R2_BUCKET, accessKeyId: process.env.R2_ACCESS_KEY_ID, secret: process.env.R2_SECRET_ACCESS_KEY };
  if (env.endpoint && env.bucket && env.accessKeyId && env.secret) return { endpoint: env.endpoint, bucket: env.bucket, region: process.env.R2_REGION || "auto", accessKeyId: env.accessKeyId, secret: env.secret, fromServer: true };
  const o = (await safetyConfig()).offsite;
  const secret = o?.secretSealed ? openSecret(o.secretSealed) : null;
  if (!o?.on || !o.endpoint || !o.bucket || !o.accessKeyId || !secret) return null;
  return { endpoint: o.endpoint, bucket: o.bucket, region: o.region || "auto", accessKeyId: o.accessKeyId, secret, fromServer: false };
}
export const sealOffsiteSecret = (s: string) => sealSecret(s);

// ─── Second copy: S3-compatible upload (AWS Signature V4, no SDK) ────

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (k: Buffer | string, s: string) => createHmac("sha256", k).update(s).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Signed DELETE of one object (used only by the lock test on a test file). Returns the HTTP status. */
export async function s3Delete(k: NonNullable<Awaited<ReturnType<typeof offsiteKeys>>>, objectKey: string) {
  const base = new URL(k.endpoint.replace(/\/+$/, ""));
  const canonicalUri = `${base.pathname === "/" ? "" : base.pathname}/${enc(k.bucket)}/${objectKey.split("/").map(enc).join("/")}`;
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8), region = k.region || "auto";
  const payloadHash = sha256("");
  const headers: Record<string, string> = { host: base.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const names = Object.keys(headers).sort();
  const canonical = ["DELETE", canonicalUri, "", names.map((n) => `${n}:${headers[n]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const signKey = hmac(hmac(hmac(hmac(`AWS4${k.secret}`, day), region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signKey).update(toSign).digest("hex");
  const res = await fetch(`${base.origin}${canonicalUri}`, { method: "DELETE", headers: { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${k.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` } });
  return res.status;
}

/**
 * Lock test: writes a small file to the second copy and tries to delete it. A locked bucket (Cloudflare R2 bucket lock
 * / S3 Object Lock, 30 days) refuses the delete — then nobody, not even someone with a stolen AMS login, can wipe the
 * backups there. Result kept in "backup.offsiteLock".
 */
export async function offsiteLockTest() {
  const k = await offsiteKeys();
  if (!k) return { locked: false, error: "Second copy not set up." };
  const name = `AMS lock test/${new Date().toISOString().slice(0, 10)}-${Date.now()}.txt`;
  await s3Put(k, name, Buffer.from("AMS lock test — this file should not be deletable for 30 days."), "text/plain");
  const status = await s3Delete(k, name);
  const locked = status >= 400;
  await db.setting.upsert({ where: { key: "backup.offsiteLock" }, update: { value: JSON.stringify({ at: new Date().toISOString(), locked, status }) }, create: { key: "backup.offsiteLock", value: JSON.stringify({ at: new Date().toISOString(), locked, status }) } });
  return { locked, status };
}

export async function s3Put(k: NonNullable<Awaited<ReturnType<typeof offsiteKeys>>>, objectKey: string, body: Buffer, contentType = "application/octet-stream") {
  const base = new URL(k.endpoint.replace(/\/+$/, ""));
  const canonicalUri = `${base.pathname === "/" ? "" : base.pathname}/${enc(k.bucket)}/${objectKey.split("/").map(enc).join("/")}`;
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8), region = k.region || "auto";
  const payloadHash = sha256(body);
  const headers: Record<string, string> = { "content-type": contentType, host: base.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const names = Object.keys(headers).sort();
  const canonical = ["PUT", canonicalUri, "", names.map((n) => `${n}:${headers[n]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const signKey = hmac(hmac(hmac(hmac(`AWS4${k.secret}`, day), region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signKey).update(toSign).digest("hex");
  const res = await fetch(`${base.origin}${canonicalUri}`, {
    method: "PUT", body: new Uint8Array(body),
    headers: { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${k.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` },
  });
  if (!res.ok) throw new Error(`Second copy (${base.host}) refused the upload: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

/** Copies one backup run's files (database files + manifest) to the second location. Never throws. */
export async function offsiteCopy(files: { file: string; name: string }[], folder: string) {
  const k = await offsiteKeys();
  if (!k) return null;
  try {
    for (const f of files) await s3Put(k, `${folder}/${f.name}`, await readFile(f.file));
    await saveSafetyConfig({ offsiteLast: { at: new Date().toISOString(), ok: true } });
    return true;
  } catch (e) {
    await saveSafetyConfig({ offsiteLast: { at: new Date().toISOString(), ok: false, error: (e as Error).message.slice(0, 300) } });
    const { notify } = await import("./notify");
    for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) await notify(a.id, "⚠️ Second backup copy failed", { body: (e as Error).message.slice(0, 300), link: "/settings/backup", email: true }).catch(() => {});
    return false;
  }
}

// ─── Recovery key (X25519): opens backups without the Google secret ────

const SPKI = Buffer.from("302a300506032b656e032100", "hex"), PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const b64u = (b: Buffer) => b.toString("base64url");

/** Makes a new recovery key pair. The private half is returned once (to print) and never stored. */
export function newRecoveryKey() {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  const pubRaw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const privRaw = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);
  const pub = b64u(pubRaw);
  return { pub, fp: sha256(pubRaw).slice(0, 8), printable: `AMS-RK1-${b64u(privRaw)}` };
}
export type WrappedKey = { v: 1; fp: string; eph: string; iv: string; tag: string; ct: string };
/** Locks the backup key with the recovery key's public half (stored in each backup's manifest). */
export function wrapForRecovery(dataKey: Buffer, pub: string, fp: string): WrappedKey {
  const eph = generateKeyPairSync("x25519");
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(pub, "base64url")]), format: "der", type: "spki" }) });
  const kek = createHash("sha256").update("ams-recovery-v1").update(shared).digest();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", kek, iv);
  const ct = Buffer.concat([c.update(dataKey), c.final()]);
  return { v: 1, fp, eph: b64u(eph.publicKey.export({ format: "der", type: "spki" }).subarray(-32)), iv: b64u(iv), tag: b64u(c.getAuthTag()), ct: b64u(ct) };
}
/** Opens the backup key with the printed recovery key. Throws when the key doesn't fit. */
export function unwrapWithRecovery(w: WrappedKey, printable: string) {
  const raw = Buffer.from(printable.trim().replace(/^AMS-RK1-/, ""), "base64url");
  if (raw.length !== 32) throw new Error("That isn't a recovery key (it should start with AMS-RK1-).");
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8, raw]), format: "der", type: "pkcs8" });
  const shared = diffieHellman({ privateKey: priv, publicKey: createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(w.eph, "base64url")]), format: "der", type: "spki" }) });
  const kek = createHash("sha256").update("ams-recovery-v1").update(shared).digest();
  const d = createDecipheriv("aes-256-gcm", kek, Buffer.from(w.iv, "base64url"));
  d.setAuthTag(Buffer.from(w.tag, "base64url"));
  try { return Buffer.concat([d.update(Buffer.from(w.ct, "base64url")), d.final()]); } catch { throw new Error("This recovery key doesn't open that backup."); }
}

// ─── Dead man's switch ─────────────────────────────────────────

/** After a good backup: tells the outside monitor "still alive". If it hears nothing for hours, it emails the owner. */
export async function pingDeadman(ok = true) {
  const url = (await safetyConfig()).deadmanUrl;
  if (!url) return;
  await fetch(ok ? url : `${url.replace(/\/+$/, "")}/fail`, { method: "GET", signal: AbortSignal.timeout(10_000) }).catch(() => {});
}

// ─── Safety copies before risky actions ───────────────────────

/** What a safety copy holds per app: the tables a mistake there would hit (kept small so it's quick). */
export const SNAPSHOT_MODELS: Record<string, { label: string; models: string[] }> = {
  finance: { label: "Finance", models: ["FinAccount", "FinCategory", "FinEntry", "FinProof", "FinBudget", "FinRecurring", "FinPayable"] },
  calls: { label: "Calls", models: ["CallCampaign", "CallBatch", "CallTarget", "DncNumber"] },
  crm: { label: "CRM", models: ["Lead", "Contact", "Company", "Deal"] },
  hr: { label: "HR", models: ["Department", "Designation", "Employee", "EmployeeBank", "SalaryProfile", "Shift"] },
};
export const SAFETY_DIR = async () => path.join((await import("./file-safety")).LOCAL_BACKUP_DIR, "safety");
const KEEP_SAFETY = 20;

/**
 * Saves the app's tables to the server before something risky (import, bulk delete, merge). Quick, never blocks the
 * action if it fails. Restorable from Settings → Backup → Safety copies.
 */
export async function safetySnapshot(app: keyof typeof SNAPSHOT_MODELS, reason: string) {
  try {
    const dir = await SAFETY_DIR();
    await mkdir(dir, { recursive: true });
    // One copy is enough for an action sent in parts (an import of many chunks): skip if this app has one from the last 90 s.
    const recent = (await readdir(dir)).filter((f) => f.startsWith("safety-") && f.includes(`-${app}-`)).sort().reverse()[0];
    if (recent && Date.now() - +(await stat(path.join(dir, recent))).mtime < 90_000) return recent;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const slug = reason.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "change";
    const name = `safety-${stamp}-${app}-${slug}.json.gz`;
    const tmp = path.join(dir, `${name}.part`);
    const { dumpDatabase } = await import("./backup");
    await dumpDatabase(tmp, undefined, SNAPSHOT_MODELS[app]!.models);
    await rename(tmp, path.join(dir, name));
    const all = (await readdir(dir)).filter((f) => /^safety-.*\.json\.gz$/.test(f)).sort().reverse();
    for (const old of all.slice(KEEP_SAFETY)) await rm(path.join(dir, old), { force: true });
    return name;
  } catch (e) {
    console.error("[safety] copy failed", (e as Error).message);
    return null;
  }
}
export async function safetySnapshots() {
  const dir = await SAFETY_DIR();
  const all = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^safety-.*\.json\.gz$/.test(f)).sort().reverse();
  return Promise.all(all.map(async (f) => {
    const m = f.match(/^safety-(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-(\d{2})-([a-z]+)-(.*)\.json\.gz$/);
    const s = await stat(path.join(dir, f));
    return { name: f, size: s.size, at: s.mtime, app: m?.[5] ?? "", reason: (m?.[6] ?? "").replace(/-/g, " ") };
  }));
}
export async function readSafetySnapshot(name: string) {
  if (!/^safety-[\w-]+\.json\.gz$/.test(name)) throw new Error("Unknown safety copy.");
  const buf = await readFile(path.join(await SAFETY_DIR(), name));
  return JSON.parse(gunzipSync(buf).toString("utf8")) as { createdAt: string; models: Record<string, unknown[]> };
}

// ─── Restore missing rows (from a backup or a safety copy), with preview ────

export type RestoreFilter = { holderId?: string; from?: string; to?: string; models?: string[] };
export type RestorePlan = { model: string; missing: number; added: number; skipped: number }[];

/**
 * Adds back every row of the dump that isn't in AMS now (matched by id); nothing that exists is changed. With
 * `dryRun` only counts. Finance entries can be limited to one holder and a date range; the preview also breaks the
 * missing entries down by holder and month.
 */
export async function restoreMissingRows(dump: { models: Record<string, unknown[]> }, order: readonly string[], opts: { dryRun?: boolean; filter?: RestoreFilter } = {}) {
  const f = opts.filter ?? {};
  const names = Object.keys(dump.models).sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999)).filter((m) => !f.models?.length || f.models.includes(m));
  const plan: RestorePlan = [];
  const finance: { holder: Record<string, number>; month: Record<string, number> } = { holder: {}, month: {} };
  for (const m of names) {
    const def = Prisma.dmmf.datamodel.models.find((x) => x.name === m);
    const repo = (db as unknown as Record<string, { findMany: (a: object) => Promise<{ id: string }[]>; create: (a: object) => Promise<unknown> }>)[m[0]!.toLowerCase() + m.slice(1)];
    if (!def || !repo || !def.fields.some((x) => x.name === "id")) continue;
    const scalar = new Map(def.fields.filter((x) => x.kind === "scalar" || x.kind === "enum").map((x) => [x.name, x.type]));
    let rows = dump.models[m] as Record<string, unknown>[];
    if (m === "FinEntry") rows = rows.filter((r) => (!f.holderId || r.accountId === f.holderId || r.toAccountId === f.holderId) && (!f.from || String(r.date) >= f.from) && (!f.to || String(r.date).slice(0, 10) <= f.to));
    const have = new Set<string>();
    for (let i = 0; i < rows.length; i += 1000) (await repo.findMany({ where: { id: { in: rows.slice(i, i + 1000).map((r) => String(r.id)) } }, select: { id: true } })).forEach((r) => have.add(r.id));
    let todo = rows.filter((r) => !have.has(String(r.id)));
    if (!todo.length) continue;
    if (m === "FinEntry") {
      const names = new Map((await db.finAccount.findMany({ select: { id: true, name: true } })).map((a) => [a.id, a.name]));
      for (const r of todo) {
        const h = names.get(String(r.accountId)) ?? "Unknown holder", mo = String(r.date).slice(0, 7);
        finance.holder[h] = (finance.holder[h] ?? 0) + 1; finance.month[mo] = (finance.month[mo] ?? 0) + 1;
      }
    }
    const missing = todo.length;
    let added = 0;
    if (!opts.dryRun) {
      for (let pass = 0; pass < 4 && todo.length; pass++) {
        const next: typeof todo = [];
        for (const r of todo) {
          const data = Object.fromEntries(Object.entries(r).filter(([k]) => scalar.has(k)).map(([k, v]) => [k, v != null && scalar.get(k) === "DateTime" ? new Date(v as string) : v]));
          try { await repo.create({ data }); added++; } catch { next.push(r); }
        }
        if (next.length === todo.length) { todo = next; break; }
        todo = next;
      }
    }
    plan.push({ model: m, missing, added, skipped: opts.dryRun ? 0 : todo.length });
  }
  return { plan, finance };
}

/** Plain words for a restore result / preview. */
export function describeRestore(r: Awaited<ReturnType<typeof restoreMissingRows>>, dryRun: boolean) {
  const label = (m: string) => (({ FinEntry: "finance entries", FinProof: "bills", FinCategory: "categories", FinAccount: "money holders", Lead: "leads", CallTarget: "call numbers", Contact: "contacts", Deal: "deals", Employee: "employees" }) as Record<string, string>)[m] ?? m;
  if (!r.plan.length) return "Nothing is missing: everything in that copy is already in AMS.";
  const parts = r.plan.map((p) => `${(dryRun ? p.missing : p.added).toLocaleString()} ${label(p.model)}${!dryRun && p.skipped ? ` (${p.skipped} skipped)` : ""}`);
  const top = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(", ");
  const fin = Object.keys(r.finance.holder).length ? ` Finance entries by holder: ${top(r.finance.holder)}. By month: ${Object.entries(r.finance.month).sort().map(([k, v]) => `${k} ${v}`).join(", ")}.` : "";
  return `${dryRun ? "Would add back" : "Added back"}: ${parts.join(", ")}.${fin}${dryRun ? " Nothing has been changed yet — press Restore to add them." : ""}`;
}

// ─── Alarm: important records suddenly drop ─────────────────

const WATCH: [string, string][] = [["finEntry", "finance entries"], ["lead", "leads"], ["callTarget", "call numbers"], ["contact", "contacts"], ["deal", "deals"], ["employee", "employees"], ["activity", "activities"]];
const COUNTS_KEY = "safety.counts";

/** Every 10 minutes: counts the important tables; a fall of more than 5% (and at least 20) alerts the Super Admins. */
export async function checkDataDrops() {
  const prev = await db.setting.findUnique({ where: { key: COUNTS_KEY } });
  let base: { at?: string; counts?: Record<string, number> } = {};
  try { base = prev ? JSON.parse(prev.value) : {}; } catch {}
  if (base.at && Date.now() - +new Date(base.at) < 9 * 60_000) return null;
  const counts: Record<string, number> = {};
  for (const [m] of WATCH) counts[m] = await (db as unknown as Record<string, { count: () => Promise<number> }>)[m]!.count();
  const drops = WATCH.filter(([m]) => base.counts?.[m] != null && counts[m]! < base.counts[m]! * 0.95 && base.counts[m]! - counts[m]! >= 20)
    .map(([m, label]) => `${label}: ${base.counts![m]!.toLocaleString()} → ${counts[m]!.toLocaleString()} (−${(base.counts![m]! - counts[m]!).toLocaleString()})`);
  const value = JSON.stringify({ at: new Date().toISOString(), counts });
  await db.setting.upsert({ where: { key: COUNTS_KEY }, update: { value }, create: { key: COUNTS_KEY, value } });
  if (drops.length) {
    const { notify } = await import("./notify");
    for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) {
      await notify(a.id, "🚨 Records just dropped in AMS", { body: `${drops.join(" · ")} in the last 10 minutes. If nobody meant this, open Settings → Recycle bin and press Restore all (or Settings → Backup → Restore missing).`, link: "/settings/recycle-bin", email: true, priority: "high" }).catch(() => {});
    }
  }
  return drops;
}

// ─── Monthly Excel copies (readable without AMS) ─────────────

/** Once a month: Finance entries, leads and staff list as Excel files in "AMS backups / Monthly Excel". */
export async function monthlyExcelIfDue() {
  const month = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 7);
  const key = "safety.monthlyExcel";
  if ((await db.setting.findUnique({ where: { key } }))?.value === month) return false;
  const { driveConnected, uploadToBackupFolder } = await import("./backup");
  if (!(await driveConnected())) return false;
  const ExcelJS = (await import("exceljs")).default;
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(path.join(tmpdir(), "ams-xlsx-"));
  const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");
  try {
    const sheet = async (name: string, cols: [string, number][], rows: unknown[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(name);
      ws.columns = cols.map(([header, width]) => ({ header, width }));
      rows.forEach((r) => ws.addRow(r));
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: "frozen", ySplit: 1 }];
      const file = path.join(dir, `${name}.xlsx`);
      await wb.xlsx.writeFile(file);
      await uploadToBackupFolder(file, `${name}-${month}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Monthly Excel", 400);
    };
    const fin = await db.finEntry.findMany({ orderBy: { date: "asc" }, include: { account: { select: { name: true } }, toAccount: { select: { name: true } }, category: { select: { name: true, parent: { select: { name: true } } } } } });
    await sheet("Finance", [["Date", 12], ["Type", 10], ["Amount", 12], ["From", 22], ["To holder", 22], ["Category", 30], ["Description", 40], ["Paid to", 22], ["Sir personal", 10], ["Status", 10]],
      fin.map((e) => [d(e.date), e.kind, e.amount, e.account?.name ?? "", e.toAccount?.name ?? "", e.category ? (e.category.parent ? `${e.category.parent.name} › ${e.category.name}` : e.category.name) : "", e.description, e.party ?? "", e.personal ? "yes" : "", e.status]));
    const leads = await db.lead.findMany({ orderBy: { createdAt: "asc" }, select: { number: true, name: true, phone: true, email: true, createdAt: true, source: { select: { name: true } }, status: { select: { name: true } }, owner: { select: { name: true } } } });
    await sheet("Leads", [["ID", 8], ["Name", 26], ["Phone", 16], ["Email", 26], ["Source", 16], ["Stage", 16], ["Responsible", 20], ["Created", 12]],
      leads.map((l) => [l.number ?? "", l.name, l.phone ?? "", l.email ?? "", l.source?.name ?? "", l.status.name, l.owner?.name ?? "", d(l.createdAt)]));
    // Staff list without pay, ID card or bank details (those stay in the encrypted backup only).
    const staff = await db.employee.findMany({ orderBy: { createdAt: "asc" }, select: { code: true, fullName: true, status: true, joiningDate: true, phone: true, officialEmail: true, department: { select: { name: true } }, designation: { select: { name: true } } } }).catch(() => []);
    await sheet("Staff", [["Code", 10], ["Name", 26], ["Department", 18], ["Designation", 20], ["Status", 10], ["Joined", 12], ["Phone", 16], ["Email", 26]],
      staff.map((s) => [s.code ?? "", s.fullName, s.department?.name ?? "", s.designation?.name ?? "", s.status, d(s.joiningDate), s.phone ?? "", s.officialEmail ?? ""]));
    await db.setting.upsert({ where: { key }, update: { value: month }, create: { key, value: month } });
    return true;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
