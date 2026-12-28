// Daily backup to Google Drive: the whole database as gzipped JSON (works the same on MySQL and SQLite), plus the
// uploaded files as a zip when switched on. Keeps the last N days (default 30) in an "AMS backups" Drive folder.
// Google access uses the admin's own account (OAuth, scope drive.file: AMS only sees files it created).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { createGzip, gunzipSync } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { format } from "date-fns";
import archiver from "archiver";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { APP_URL } from "./notify";
import { UPLOAD_ROOT } from "./files";
import { openSecret, sealSecret } from "./softphone";

const SETTING = "backup.google";

// Server keys: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (/ GOOGLE_REFRESH_TOKEN), or the short names G_CLIENT_ID /
// G_CLIENT_SECRET (/ G_REFRESH_TOKEN). Either works.
const env = {
  id: (): string => process.env.GOOGLE_CLIENT_ID || process.env.G_CLIENT_ID || "",
  secret: (): string => process.env.GOOGLE_CLIENT_SECRET || process.env.G_CLIENT_SECRET || "",
  refresh: (): string => process.env.GOOGLE_REFRESH_TOKEN || process.env.G_REFRESH_TOKEN || "",
};
export type BackupConfig = {
  clientId?: string; clientSecret?: string | null; refreshToken?: string | null; email?: string | null;
  folderId?: string | null; includeFiles?: boolean; keepDays?: number;
  /** Database backup every N hours (4, 6, 12 or 24). */
  everyHours?: number;
};
type Stored = Omit<BackupConfig, "clientSecret" | "refreshToken"> & { secretSealed?: string | null; tokenSealed?: string | null };

export const redirectUri = () => `${APP_URL()}/api/backup/google/callback`;

// The Google sign-in (refresh token) is locked with a key made from GOOGLE_CLIENT_SECRET, which stays the same across
// redeploys, so the connection survives. Without server keys it falls back to the app secret (SIP_SECRET_KEY / CRON_SECRET).
const driveKey = () => (env.secret() ? createHash("sha256").update(`gdrive:${env.secret()}`).digest() : null);
function sealToken(plain: string) {
  const k = driveKey();
  if (!k) return sealSecret(plain);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `g1.${[iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".")}`;
}
function openToken(sealed: string | null | undefined) {
  if (!sealed) return null;
  if (!sealed.startsWith("g1.")) return openSecret(sealed);
  const k = driveKey();
  if (!k) return null;
  try {
    const [iv, tag, enc] = sealed.slice(3).split(".").map((p) => Buffer.from(p, "base64"));
    const d = createDecipheriv("aes-256-gcm", k, iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(enc!), d.final()]).toString("utf8");
  } catch { return null; }
}

export async function backupConfig(): Promise<BackupConfig> {
  const row = await db.setting.findUnique({ where: { key: SETTING } });
  let s: Stored = {};
  try { s = row ? JSON.parse(row.value) : {}; } catch {}
  // The app's Google keys normally come from the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET), so the Backup page
  // is just "Sign in with Google", like a WordPress backup plugin. Keys typed on the page are the fallback.
  return {
    ...s, clientId: env.id() || s.clientId, clientSecret: env.secret() || openSecret(s.secretSealed ?? null),
    // GOOGLE_REFRESH_TOKEN on the server = connected for good, no sign-in on the page needed.
    refreshToken: env.refresh() || openToken(s.tokenSealed), keepDays: s.keepDays || 30, includeFiles: s.includeFiles !== false, // uploaded files are in the backup unless turned off
    everyHours: [4, 6, 12, 24].includes(s.everyHours ?? 0) ? s.everyHours : 6,
  };
}

/** Where the Drive connection comes from, for the Backup page. */
export const driveFromServer = () => !!env.refresh();

/** True when the Google keys are set on the server, so nobody has to type them on the Backup page. */
export const googleKeysOnServer = () => !!(env.id() && env.secret());

export async function saveBackupConfig(patch: BackupConfig) {
  const cur = await backupConfig();
  const next = { ...cur, ...patch };
  const stored: Stored = {
    // Keys that come from the server are never copied into the database.
    clientId: next.clientId === env.id() ? undefined : next.clientId, email: next.email, folderId: next.folderId, includeFiles: next.includeFiles, keepDays: next.keepDays, everyHours: next.everyHours,
    secretSealed: next.clientSecret && next.clientSecret !== env.secret() ? sealSecret(next.clientSecret) : null, tokenSealed: next.refreshToken && next.refreshToken !== env.refresh() ? sealToken(next.refreshToken) : null,
  };
  await db.setting.upsert({ where: { key: SETTING }, update: { value: JSON.stringify(stored) }, create: { key: SETTING, value: JSON.stringify(stored) } });
}

// ─── Google Drive (plain REST, no SDK) ───────────────────────

export function googleAuthUrl(clientId: string, state: string) {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(), response_type: "code", access_type: "offline", prompt: "consent", state,
    scope: "https://www.googleapis.com/auth/drive.file openid email",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function exchangeCode(code: string) {
  const c = await backupConfig();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: c.clientId ?? "", client_secret: c.clientSecret ?? "", redirect_uri: redirectUri(), grant_type: "authorization_code" }),
  });
  const j = (await res.json()) as { refresh_token?: string; id_token?: string; error_description?: string; error?: string };
  if (!res.ok || !j.refresh_token) throw new Error(j.error_description || j.error || "Google didn't return a refresh token — remove AMS from your Google account's third-party access and connect again.");
  let email: string | null = null;
  try { email = JSON.parse(Buffer.from(j.id_token!.split(".")[1]!, "base64url").toString()).email ?? null; } catch {}
  await saveBackupConfig({ refreshToken: j.refresh_token, email, folderId: null });
}

export async function accessToken(c: BackupConfig) {
  if ((await import("./test-site")).isTestSite()) throw new Error("Google Drive backup is off on the test site (it would mix with the live backups).");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId ?? "", client_secret: c.clientSecret ?? "", refresh_token: c.refreshToken ?? "", grant_type: "refresh_token" }),
  });
  const j = (await res.json()) as { access_token?: string; error_description?: string; error?: string };
  if (!j.access_token) throw new Error(`Google sign-in failed: ${String(j.error_description || j.error || res.status).replace(/\.$/, "")}. Reconnect Google Drive in Settings → Backup.`);
  return j.access_token;
}

/** Google's error, in plain words where we know the fix. */
function driveProblem(status: number, body: string) {
  let msg = body;
  try { msg = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? body; } catch {}
  const project = msg.match(/project[= ](\d+)/)?.[1];
  if (/has not been used in project|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(msg)) {
    return `The Google Drive API is switched off in your Google Cloud project. Turn it on at console.cloud.google.com → APIs & Services → Library → Google Drive API → Enable${project ? ` (project ${project})` : ""}, wait 2–3 minutes, then press Back up now.`;
  }
  if (/storageQuotaExceeded|quota/i.test(msg)) return "The Google Drive is full. Free up space in that Google account (or keep fewer days of backups), then try again.";
  if (status === 401) return "Google access has expired. Press Reconnect in Settings → Backup and sign in again.";
  if (status === 404 && /File not found/i.test(msg)) return "The “AMS backups” folder was deleted in Drive. Press Back up now again and AMS will create a new one.";
  return `Google Drive: ${status} ${msg.slice(0, 300)}`;
}

export async function drive(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(driveProblem(res.status, await res.text()));
  return res;
}

export async function ensureFolder(token: string, c: BackupConfig) {
  if (c.folderId) {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${c.folderId}?fields=id,trashed`, { headers: { authorization: `Bearer ${token}` } });
    if (r.ok && !((await r.json()) as { trashed?: boolean }).trashed) return c.folderId;
  }
  const res = await drive(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "AMS backups", mimeType: "application/vnd.google-apps.folder" }),
  });
  const id = ((await res.json()) as { id: string }).id;
  await saveBackupConfig({ folderId: id });
  return id;
}

export async function subFolder(token: string, parent: string, name: string) {
  const res = await drive(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parent] }),
  });
  return ((await res.json()) as { id: string }).id;
}

export async function upload(token: string, folderId: string, file: string, name: string, mime: string) {
  const size = (await stat(file)).size;
  const start = await drive(token, "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,md5Checksum", {
    method: "POST", headers: { "content-type": "application/json", "x-upload-content-type": mime, "x-upload-content-length": String(size) },
    body: JSON.stringify({ name, parents: [folderId] }),
  });
  const session = start.headers.get("location")!;
  const res = await fetch(session, {
    method: "PUT", headers: { "content-type": mime, "content-length": String(size) },
    body: Readable.toWeb(createReadStream(file)) as ReadableStream, duplex: "half",
  } as RequestInit & { duplex: "half" });
  if (!res.ok) throw new Error(`Upload failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const j = (await res.json()) as { id: string; md5Checksum?: string };
  return { id: j.id, size, md5: j.md5Checksum ?? null };
}

/** The newest backup that has the uploaded files (files-*.zip). */
export async function latestFilesZip() {
  return (await filesZips(1))[0] ?? null;
}

/** The files zips in Google Drive, newest first (older ones still hold files lost before the newest backup ran). */
export async function filesZips(max = 30) {
  const c = await backupConfig();
  if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error("Google Drive isn't connected (Settings → Backup).");
  const token = await accessToken(c);
  const q = encodeURIComponent("name contains 'files-' and name contains '.zip' and trashed=false");
  const res = await drive(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,createdTime,size)&orderBy=createdTime desc&pageSize=${max}`);
  return ((await res.json()) as { files: { id: string; name: string; createdTime: string }[] }).files ?? [];
}

/** Downloads a Drive file as a stream (for restoring files). */
export async function driveFileStream(id: string) {
  const c = await backupConfig();
  const token = await accessToken(c);
  const res = await drive(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  return res.body!;
}

/**
 * Removes backups the keeping rules no longer need (see keepSet: 2 days of everything, then daily / weekly /
 * monthly copies for up to a year). Only "AMS …" backup folders and loose backup files are touched.
 */
async function prune(token: string, folderId: string, keepDays: number) {
  // The "Bitrix backups" folder lives next to the backup folders and has its own clean-up.
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and not name contains 'Bitrix backups'`);
  const res = await drive(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=1000`);
  const files = ((await res.json()) as { files: { id: string; name: string; createdTime: string }[] }).files;
  // Locked: a daily copy of the last 30 days is always kept, whatever the setting says.
  const keep = keepSet(files.map((f) => ({ id: f.id, at: new Date(f.createdTime) })), Math.max(keepDays, (await import("./backup-guard")).LOCK_DAYS));
  let removed = 0;
  for (const f of files) if (!keep.has(f.id)) { await drive(token, `https://www.googleapis.com/drive/v3/files/${f.id}`, { method: "DELETE" }); removed++; }
  return removed;
}

/**
 * Uploads a local file into a named folder inside "AMS backups" (made if missing) and removes files there older
 * than the backup's keep-days. Used by the Bitrix backup.
 */
export async function uploadToBackupFolder(file: string, name: string, mime: string, folderName: string, keepDaysOverride?: number) {
  const c = await backupConfig();
  if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error("Google Drive isn't connected. Connect it in Settings → Backup first.");
  const token = await accessToken(c);
  const root = await ensureFolder(token, c);
  const q = encodeURIComponent(`'${root}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder' and name='${folderName.replace(/'/g, "")}'`);
  const found = ((await (await drive(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`)).json()) as { files: { id: string }[] }).files[0]?.id;
  const folderId = found ?? (await subFolder(token, root, folderName));
  const up = await upload(token, folderId, file, name, mime);
  await prune(token, folderId, keepDaysOverride ?? c.keepDays ?? 30);
  return up;
}
export const driveConnected = async () => { const c = await backupConfig(); return !!(c.clientId && c.clientSecret && c.refreshToken); };

// ─── The dump ────────────────────────────────────────────────

/** One backup file per app. Every table belongs to exactly one, so together they are the whole database. */
export const BACKUP_GROUPS = [
  { key: "crm", label: "CRM", models: ["LeadSource", "LeadStatus", "Pipeline", "Stage", "Lead", "Company", "Contact", "Deal", "Activity", "DealUnit", "PaymentPlan", "Installment", "SalesTarget", "PropertyMatch", "Automation", "SavedFilter", "MessageTemplate", "ApiConnection", "WebhookLog"] },
  { key: "inventory", label: "Inventory", models: ["Project", "ProjectImage", "Block", "Unit", "UnitImage"] },
  { key: "calls", label: "Calls", models: ["CallCampaign", "CallBatch", "CallTarget", "CallLog", "DncNumber", "SipAccount", "CallRecording"] },
  { key: "hr", label: "HR & payroll", models: ["Department", "Designation", "Employee", "EmployeeRelative", "EmployeeQualification", "EmployeeBank", "Policy", "PolicyAck", "LetterTemplate", "EmployeeLetter", "CustomField", "EngagementSurvey", "EngagementResponse", "HrPost", "EmployeeEvent", "EmployeeDocument", "ChecklistItem", "ApprovalFlow", "ApprovalRequest", "ApprovalAction", "Shift", "RosterDay", "CheckinDevice", "Holiday", "AttendancePunch", "PunchOriginal", "AttendanceLog", "AttendanceDay", "AttendanceBreak", "AttendanceMachine", "LeaveType", "LeaveBalance", "LeaveRequest", "SalaryProfile", "SalaryRevision", "LeaveEncashment", "PayComponent", "TaxSlab", "PayrollRun", "Payslip", "PayslipLine", "PayrollAdjustment", "PayItem", "CompanyBank", "FinalSettlement", "Loan", "LoanRepayment", "Expense", "JobOpening", "Candidate", "Interview", "AppraisalCycle", "ProbationReview", "Appraisal", "Asset", "AssetLog", "OnboardingInvite", "ShiftSwap", "PayrollCheck", "CheckIn", "FeedPost", "ExitInterview"] },
  { key: "finance", label: "Finance", models: ["FinAccount", "FinCategory", "FinEntry", "FinProof", "FinBudget", "FinRecurring", "FinTopup", "FinCashCount", "FinPayable", "FinBankLine"] },
  { key: "system", label: "Users, roles & settings", models: [] as string[] }, // everything else
] as const;
export type BackupGroup = (typeof BACKUP_GROUPS)[number]["key"];
const LISTED = new Set<string>(BACKUP_GROUPS.flatMap((g) => [...g.models]));
const inGroup = (model: string, g: BackupGroup) => (g === "system" ? !LISTED.has(model) : (BACKUP_GROUPS.find((x) => x.key === g)!.models as readonly string[]).includes(model));

/** Writes the tables (all, or one app's) to a gzipped JSON file, 2,000 rows at a time. */
export async function dumpDatabase(file: string, group?: BackupGroup, only?: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const out = createGzip();
  const done = new Promise<void>((ok, fail) => { out.pipe(createWriteStream(file)).on("finish", ok).on("error", fail); });
  const write = (s: string) => new Promise<void>((ok) => { if (out.write(s)) ok(); else out.once("drain", ok); });
  await write(`{"version":1,"app":${JSON.stringify(group ?? "all")},"createdAt":${JSON.stringify(new Date().toISOString())},"models":{`);
  const models = Prisma.dmmf.datamodel.models.filter((m) => (!group || inGroup(m.name, group)) && (!only || only.includes(m.name)));
  for (const [i, m] of models.entries()) {
    const delegate = (db as unknown as Record<string, { findMany: (a: object) => Promise<object[]> }>)[m.name[0]!.toLowerCase() + m.name.slice(1)];
    const keys = m.primaryKey?.fields ?? m.fields.filter((f) => f.isId).map((f) => f.name);
    await write(`${i ? "," : ""}${JSON.stringify(m.name)}:[`);
    let first = true;
    for (let skip = 0; ; skip += 2000) {
      const rows = await delegate.findMany({ skip, take: 2000, ...(keys.length ? { orderBy: keys.map((k) => ({ [k]: "asc" })) } : {}) });
      for (const r of rows) { await write(`${first ? "" : ","}${JSON.stringify(r)}`); first = false; }
      counts[m.name] = (counts[m.name] ?? 0) + rows.length;
      if (rows.length < 2000) break;
    }
    await write("]");
  }
  await write("}}");
  out.end();
  await done;
  return counts;
}

// ─── Encryption, checksums, retention, restore test ──────────

/**
 * Backups leave the server encrypted (AES-256-GCM). The key comes from the Google client secret, which can always be
 * looked up again in Google Cloud Console, so the backups stay readable even if this server is lost. File layout:
 * "AMSENC1" + 12-byte IV + ciphertext + 16-byte tag.
 */
export const backupKey = (c: BackupConfig) => (c.clientSecret ? createHash("sha256").update(`ams-backup-v1:${c.clientSecret}`).digest() : null);
export const keyId = (key: Buffer) => createHash("sha256").update(key).digest("hex").slice(0, 8);

// ─── Key rotation: a new random backup key every 90 days. Old keys stay (sealed with the vault key) so old
// backups still open; each backup's own key is also locked with the printed recovery key (manifest.recovery). ──
const KEYRING = "backup.keyring";
export const ROTATE_DAYS = 90;
type KeyEntry = { id: string; sealed: string; from: string };
export async function keyring(): Promise<KeyEntry[]> {
  try { return JSON.parse((await db.setting.findUnique({ where: { key: KEYRING } }))?.value ?? "[]") as KeyEntry[]; } catch { return []; }
}
const openEntry = async (e: KeyEntry) => { const hex = (await import("./softphone")).openSecret(e.sealed); return hex ? Buffer.from(hex, "hex") : null; };
/** The key new backups are encrypted with: the newest rotated key, else the one from the Google secret. */
export async function currentBackupKey(c: BackupConfig) {
  const last = (await keyring()).at(-1);
  return (last && (await openEntry(last))) || backupKey(c);
}
/** The key a backup was made with (by the key id in its manifest). */
export async function keyById(c: BackupConfig, id?: string | null) {
  const legacy = backupKey(c);
  if (!id || (legacy && keyId(legacy) === id)) return legacy;
  const e = (await keyring()).find((x) => x.id === id);
  return (e && (await openEntry(e))) || legacy;
}
/** Every 90 days (or now with force): a fresh random key for new backups. Returns the new key id, or null. */
export async function rotateBackupKeyIfDue(force = false) {
  const { canStoreSecrets, sealSecret } = await import("./softphone");
  if (!canStoreSecrets()) return null;
  const ring = await keyring();
  const last = ring.at(-1);
  if (!force && last && Date.now() - +new Date(last.from) < ROTATE_DAYS * 86_400_000) return null;
  const k = (await import("node:crypto")).randomBytes(32);
  const sealed = sealSecret(k.toString("hex"));
  if (!sealed) return null;
  ring.push({ id: keyId(k), sealed, from: new Date().toISOString() });
  await db.setting.upsert({ where: { key: KEYRING }, update: { value: JSON.stringify(ring) }, create: { key: KEYRING, value: JSON.stringify(ring) } });
  return keyId(k);
}
export async function keyAgeDays(c: BackupConfig) {
  const last = (await keyring()).at(-1);
  return last ? Math.floor((Date.now() - +new Date(last.from)) / 86_400_000) : backupKey(c) ? null : null;
}
const MAGIC = Buffer.from("AMSENC1");

export async function encryptFile(src: string, dst: string, key: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const out = createWriteStream(dst);
  out.write(Buffer.concat([MAGIC, iv]));
  await pipeline(createReadStream(src), c, out, { end: false });
  await new Promise<void>((ok, fail) => out.end(c.getAuthTag(), () => ok()).on("error", fail));
}

/** Opens a backup file (encrypted or not) into its JSON. */
export function openBackup(buf: Buffer, key: Buffer | null): { version: number; createdAt: string; models: Record<string, unknown[]> } {
  let gz = buf;
  if (buf.subarray(0, MAGIC.length).equals(MAGIC)) {
    if (!key) throw new Error("This backup is encrypted and the key (Google client secret) isn't set.");
    const iv = buf.subarray(MAGIC.length, MAGIC.length + 12), tag = buf.subarray(buf.length - 16);
    const d = createDecipheriv("aes-256-gcm", key, iv);
    d.setAuthTag(tag);
    gz = Buffer.concat([d.update(buf.subarray(MAGIC.length + 12, buf.length - 16)), d.final()]);
  }
  return JSON.parse(gunzipSync(gz).toString("utf8"));
}

async function fileHash(file: string, algo: "md5" | "sha256") {
  const h = createHash(algo);
  await pipeline(createReadStream(file), h);
  return h.digest("hex");
}

/**
 * Which backups to keep (grandfather-father-son): everything from the last 2 days, then the newest of each day for
 * `keepDays` days, the newest of each week for 12 weeks and the newest of each month for 12 months.
 */
export function keepSet(items: { id: string; at: Date }[], keepDays: number, now = new Date()) {
  const keep = new Set<string>();
  const sorted = [...items].sort((a, b) => +b.at - +a.at);
  sorted.slice(0, 2).forEach((x) => keep.add(x.id)); // never fewer than the newest two
  const seen = { day: new Set<string>(), week: new Set<string>(), month: new Set<string>(), year: new Set<string>() };
  for (const x of sorted) {
    const age = (+now - +x.at) / 86_400_000;
    const day = x.at.toISOString().slice(0, 10);
    const week = format(x.at, "RRRR-II"), month = day.slice(0, 7);
    if (age <= 2) keep.add(x.id);
    if (age <= keepDays && !seen.day.has(day)) { seen.day.add(day); keep.add(x.id); }
    if (age <= 84 && !seen.week.has(week)) { seen.week.add(week); keep.add(x.id); }
    if (age <= 366 && !seen.month.has(month)) { seen.month.add(month); keep.add(x.id); }
    // The newest backup of every year is kept for good.
    const year = day.slice(0, 4);
    if (!seen.year.has(year)) { seen.year.add(year); keep.add(x.id); }
  }
  return keep;
}

export const RESTORE_TEST_KEY = "backup.restoreTest";
export type RestoreTest = { at: string; ok: boolean; backup?: string; backupAt?: string; tables?: number; rows?: number; seconds?: number; error?: string };

/**
 * Restore test (weekly, or on demand): downloads the newest backup from Drive, decrypts and opens every file, and
 * checks each table's row count against the manifest written when it was made. Proves the backup can be restored.
 */
export async function runRestoreTest(): Promise<RestoreTest> {
  const t0 = Date.now();
  const save = async (r: RestoreTest) => {
    await db.setting.upsert({ where: { key: RESTORE_TEST_KEY }, update: { value: JSON.stringify(r) }, create: { key: RESTORE_TEST_KEY, value: JSON.stringify(r) } });
    if (!r.ok) {
      const { notify } = await import("./notify");
      for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) await notify(a.id, "⚠️ Backup restore test failed", { body: (r.error ?? "").slice(0, 300), link: "/settings/backup", email: true }).catch(() => {});
    }
    return r;
  };
  try {
    const c = await backupConfig();
    if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error("Google Drive isn't connected.");
    const run = await db.backupRun.findFirst({ where: { status: "ok", driveFileId: { not: null } }, orderBy: { startedAt: "desc" } });
    if (!run?.driveFileId) throw new Error("No backup in Drive yet.");
    const token = await accessToken(c);
    const q = encodeURIComponent(`'${run.driveFileId}' in parents and trashed=false`);
    const files = ((await (await drive(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=50`)).json()) as { files: { id: string; name: string }[] }).files;
    const get = async (id: string) => Buffer.from(await (await drive(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).arrayBuffer());
    const man = files.find((f) => f.name.startsWith("manifest"));
    const manifest = man ? (JSON.parse((await get(man.id)).toString("utf8")) as { counts: Record<string, number>; keyId?: string | null }) : null;
    const key = await keyById(c, manifest?.keyId);
    let tables = 0, rows = 0;
    const bad: string[] = [];
    for (const f of files.filter((x) => /\.json\.gz(\.enc)?$/.test(x.name))) {
      const dump = openBackup(await get(f.id), key);
      for (const [m, list] of Object.entries(dump.models)) {
        tables++; rows += list.length;
        if (manifest && manifest.counts[m] !== undefined && manifest.counts[m] !== list.length) bad.push(`${m}: ${list.length} of ${manifest.counts[m]}`);
      }
    }
    if (!tables) throw new Error("The newest backup has no database files.");
    if (bad.length) throw new Error(`Rows missing in ${bad.slice(0, 5).join(", ")}`);
    // The backup against AMS now: a table with clearly fewer rows in the backup than live means the backup missed data.
    if (manifest) {
      const short: string[] = [];
      for (const [m, n] of Object.entries(manifest.counts)) {
        const repo = (db as unknown as Record<string, { count?: () => Promise<number> }>)[m[0]!.toLowerCase() + m.slice(1)];
        const live = repo?.count ? await repo.count().catch(() => null) : null;
        if (live != null && live > 100 && n < live * 0.9) short.push(`${m}: backup ${n.toLocaleString()}, AMS ${live.toLocaleString()}`);
      }
      if (short.length) throw new Error(`The backup has far fewer rows than AMS: ${short.slice(0, 5).join(", ")}`);
    }
    // The recovery key must be locked into new backups (it's what opens them if the Google secret ever changes).
    const rec = (await (await import("./data-safety")).safetyConfig()).recovery;
    const recBlock = (manifest as { recovery?: { fp?: string } | null } | null)?.recovery;
    if (rec && recBlock?.fp !== rec.fp) throw new Error("The newest backup isn't locked to your current recovery key.");
    return await save({ at: new Date().toISOString(), ok: true, backup: run.fileName ?? undefined, backupAt: run.startedAt.toISOString(), tables, rows, seconds: Math.round((Date.now() - t0) / 1000) });
  } catch (e) {
    return await save({ at: new Date().toISOString(), ok: false, error: (e as Error).message.slice(0, 500) });
  }
}
export async function lastRestoreTest(): Promise<RestoreTest | null> {
  const raw = (await db.setting.findUnique({ where: { key: RESTORE_TEST_KEY } }))?.value;
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}
/** Weekly restore test (Sunday night, or when the last one is over 7 days old). */
export async function restoreTestIfDue() {
  const last = await lastRestoreTest();
  if (last && Date.now() - +new Date(last.at) < 7 * 86_400_000) return false;
  if (!(await db.backupRun.findFirst({ where: { status: "ok" } }))) return false;
  await runRestoreTest();
  return true;
}

async function zipUploads(file: string) {
  await new Promise<void>((ok, fail) => {
    const zip = archiver("zip", { zlib: { level: 6 } });
    const stream = createWriteStream(file);
    stream.on("close", ok);
    zip.on("error", fail);
    zip.pipe(stream);
    // Everything except the small preview copies (made again on demand) and the recycle bin.
    zip.glob("**/*", { cwd: UPLOAD_ROOT, dot: false, ignore: [".thumbs/**", ".trash/**"] });
    void zip.finalize();
  });
}

/** One full backup run. Records the outcome in BackupRun; never throws. */
export async function runBackup(trigger: "auto" | "manual") {
  if (await db.backupRun.findFirst({ where: { status: "running", startedAt: { gte: new Date(Date.now() - 30 * 60_000) } } })) return { skipped: "A backup is already running." };
  const run = await db.backupRun.create({ data: { trigger } });
  const dir = await mkdtemp(path.join(tmpdir(), "ams-backup-"));
  try {
    const c = await backupConfig();
    if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error("Google Drive isn't connected (Settings → Backup).");
    const stamp = format(new Date(), "yyyy-MM-dd_HHmm");
    const token = await accessToken(c);
    const root = await ensureFolder(token, c);
    // One dated folder per backup with a file per app: crm, inventory, calls, hr, system (+ files.zip).
    const folderId = await subFolder(token, root, `AMS ${stamp}`);
    let size = 0;
    const names: string[] = [];
    const key = await currentBackupKey(c);
    const safety = await import("./data-safety");
    const rec = (await safety.safetyConfig()).recovery;
    const manifest = { app: "AMS", version: 2, createdAt: new Date().toISOString(), encrypted: !!key, keyId: key ? keyId(key) : null, counts: {} as Record<string, number>, files: [] as { name: string; bytes: number; sha256: string }[],
      // The backup key locked with the printed recovery key, so backups open even if the Google secret changes.
      recovery: key && rec ? safety.wrapForRecovery(key, rec.pub, rec.fp) : null };
    const offsiteFiles: { file: string; name: string }[] = [];
    for (const g of BACKUP_GROUPS) {
      const plain = path.join(dir, `${g.key}.json.gz`);
      Object.assign(manifest.counts, await dumpDatabase(plain, g.key));
      // Encrypted before it leaves the server.
      const file = key ? `${plain}.enc` : plain;
      if (key) await encryptFile(plain, file, key);
      const name = `${g.key}-${stamp}.json.gz${key ? ".enc" : ""}`;
      const up = await upload(token, folderId, file, name, "application/octet-stream");
      // Checked after upload: Google's fingerprint of the stored file must match ours.
      if (up.md5 && up.md5 !== (await fileHash(file, "md5"))) throw new Error(`${name} arrived damaged in Google Drive (checksum mismatch).`);
      manifest.files.push({ name, bytes: up.size, sha256: await fileHash(file, "sha256") });
      offsiteFiles.push({ file, name });
      size += up.size;
      names.push(g.key);
    }
    const manFile = path.join(dir, "manifest.json");
    await (await import("node:fs/promises")).writeFile(manFile, JSON.stringify(manifest, null, 1));
    await upload(token, folderId, manFile, `manifest-${stamp}.json`, "application/json");
    offsiteFiles.push({ file: manFile, name: `manifest-${stamp}.json` });
    // Second copy outside Google (Cloudflare R2 / S3), when set up in Settings → Backup.
    await safety.offsiteCopy(offsiteFiles, `AMS ${stamp}`);
    // The uploaded files go in once a day (they are also copied to Drive one by one within 15 minutes).
    const filesToday = await db.backupRun.findFirst({ where: { status: "ok", fileName: { contains: "files" }, startedAt: { gte: new Date(Date.now() - 20 * 3600_000) } } });
    if (c.includeFiles && (!filesToday || trigger === "manual")) {
      const zipFile = path.join(dir, "files.zip");
      await zipUploads(zipFile);
      size += (await upload(token, folderId, zipFile, `files-${stamp}.zip`, "application/zip")).size;
      names.push("files");
    }
    const up = { id: folderId };
    const dbFile = `folder:${names.join(",")}`;
    await prune(token, root, c.keepDays ?? 30);
    // Shrink alarm: compare with the previous good backup before saving this one's counts.
    const prev = await db.backupRun.findFirst({ where: { status: "ok", counts: { not: null }, id: { not: run.id } }, orderBy: { startedAt: "desc" }, select: { counts: true, startedAt: true } });
    await db.backupRun.update({ where: { id: run.id }, data: { status: "ok", fileName: dbFile, sizeBytes: size, driveFileId: up.id, finishedAt: new Date(), counts: JSON.stringify(manifest.counts) } });
    if (prev?.counts) await shrinkAlarm(JSON.parse(prev.counts) as Record<string, number>, manifest.counts, prev.startedAt).catch(() => {});
    await (await import("./heartbeat")).beat("backup");
    await safety.pingDeadman(true);
    return { ok: true };
  } catch (e) {
    await db.backupRun.update({ where: { id: run.id }, data: { status: "failed", error: (e as Error).message.slice(0, 2000), finishedAt: new Date() } });
    await (await import("./heartbeat")).beat("backup", false, (e as Error).message);
    await (await import("./data-safety")).pingDeadman(false);
    // Tell the Super Admins straight away (a missed backup is only noticed when it's needed).
    const { notify } = await import("./notify");
    for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) {
      await notify(a.id, "⚠️ Today's backup failed", { body: (e as Error).message.slice(0, 300), link: "/settings/backup", email: true }).catch(() => {});
    }
    return { error: (e as Error).message };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Tables whose rows should only grow (or barely shrink). A big drop between two backups means a mass delete or damage.
const WATCH: Record<string, string> = {
  Lead: "Leads", Deal: "Deals", Contact: "Contacts", Activity: "Activities & notes", Unit: "Listings", Project: "Projects",
  CallTarget: "Call numbers", CallLog: "Call history", Employee: "Employees", AttendancePunch: "Attendance punches", AttendanceDay: "Attendance days",
  Payslip: "Payslips", SalaryProfile: "Salary profiles", LeaveRequest: "Leave requests", FinEntry: "Finance entries", User: "Users", AuditLog: "Change history",
};
/** Rows lost between two backups for the watched tables (≥ 5% and ≥ 20 rows, or every row of a table). */
export function shrinkage(before: Record<string, number>, after: Record<string, number>) {
  return Object.entries(WATCH).flatMap(([m, label]) => {
    const a = before[m] ?? 0, b = after[m] ?? 0, lost = a - b;
    return a > 0 && lost > 0 && ((lost >= 20 && lost / a >= 0.05) || (b === 0 && a >= 5)) ? [{ model: m, label, before: a, after: b, lost }] : [];
  });
}
async function shrinkAlarm(before: Record<string, number>, after: Record<string, number>, since: Date) {
  const drops = shrinkage(before, after);
  if (!drops.length) return;
  const { notify } = await import("./notify");
  const when = since.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const body = `Since the backup of ${when}:\n${drops.map((d) => `• ${d.label}: ${d.before.toLocaleString()} → ${d.after.toLocaleString()} (−${d.lost.toLocaleString()})`).join("\n")}\n\nIf this wasn't on purpose, open Settings → Backup → the earlier backup → “Restore missing records”. Settings → Recycle bin also has recently deleted records.`;
  for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) {
    await notify(a.id, `⚠️ Data dropped since the last backup: ${drops.map((d) => d.label).join(", ")}`, { body, link: "/settings/backup", email: true, priority: "urgent" }).catch(() => {});
  }
}

/** Backs up when Drive is connected and the last good backup is older than the chosen interval (default 6 hours). */
export async function backupIfDue() {
  const c = await backupConfig();
  if (!c.refreshToken) return false;
  // Office hours (10 am – 8 pm Pakistan time): every 2 hours, when most changes happen.
  const pkHour = new Date(Date.now() + 5 * 3600_000).getUTCHours();
  const every = pkHour >= 10 && pkHour < 20 ? Math.min(2, c.everyHours ?? 6) : c.everyHours ?? 6;
  if (await db.backupRun.findFirst({ where: { status: "ok", startedAt: { gte: new Date(Date.now() - (every - 0.25) * 3600_000) } } })) return false;
  await runBackup("auto");
  return true;
}

// ─── Restore one app from a backup (missing rows only) ───────

/** Files of one backup run in Drive, and a reader for them. */
export async function backupRunFiles(runId?: string) {
  const c = await backupConfig();
  if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error("Google Drive isn't connected.");
  const run = runId ? await db.backupRun.findUnique({ where: { id: runId } }) : await db.backupRun.findFirst({ where: { status: "ok", driveFileId: { not: null } }, orderBy: { startedAt: "desc" } });
  if (!run?.driveFileId || run.status !== "ok") throw new Error("That backup isn't available.");
  const token = await accessToken(c);
  const q = encodeURIComponent(`'${run.driveFileId}' in parents and trashed=false`);
  const files = ((await (await drive(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=50`)).json()) as { files: { id: string; name: string }[] }).files;
  const get = async (id: string) => Buffer.from(await (await drive(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).arrayBuffer());
  const man = files.find((f) => f.name.startsWith("manifest"));
  const manifest = man ? (JSON.parse((await get(man.id)).toString("utf8")) as { counts?: Record<string, number>; keyId?: string | null; recovery?: import("./data-safety").WrappedKey | null }) : null;
  return { c, run, files, get, manifest };
}

/** The key that opens a run's files: from the Google secret, or (if given) from the printed recovery key. */
export async function backupRunKey(r: Awaited<ReturnType<typeof backupRunFiles>>, recoveryKey?: string) {
  if (!recoveryKey?.trim()) return keyById(r.c, r.manifest?.keyId);
  if (!r.manifest?.recovery) throw new Error("That backup was made before the recovery key existed, so it opens only with the Google secret.");
  return (await import("./data-safety")).unwrapWithRecovery(r.manifest.recovery, recoveryKey);
}

/**
 * Settings → Backup → Restore missing: reads one app's file (Finance, HR…) from a Drive backup and adds back every row
 * that isn't in AMS now (matched by id). Nothing that exists is changed or removed. `dryRun` = preview only.
 */
export async function restoreMissingFromBackup(runId: string, group: BackupGroup, opts: { dryRun?: boolean; filter?: import("./data-safety").RestoreFilter; recoveryKey?: string } = {}) {
  const r = await backupRunFiles(runId);
  const f = r.files.find((x) => x.name.startsWith(`${group}-`) && /\.json\.gz(\.enc)?$/.test(x.name));
  if (!f) throw new Error(`No ${group} file in that backup.`);
  const dump = openBackup(await r.get(f.id), await backupRunKey(r, opts.recoveryKey));
  const order = (BACKUP_GROUPS.find((g) => g.key === group)?.models ?? []) as readonly string[];
  const { restoreMissingRows } = await import("./data-safety");
  const res = await restoreMissingRows(dump, order, { dryRun: opts.dryRun, filter: opts.filter });
  // "Bills only": besides the attached bills (FinProof rows), the single bill kept on the entry itself (receipt) comes
  // back where it is empty now. Nothing else on the entry changes.
  if (opts.filter?.models?.length === 1 && opts.filter.models[0] === "FinProof") {
    const rows = ((dump.models.FinEntry ?? []) as { id: string; receipt?: string | null }[]).filter((e) => e.receipt);
    const now = rows.length ? await db.finEntry.findMany({ where: { id: { in: rows.map((e) => e.id) } }, select: { id: true, receipt: true } }) : [];
    const empty = rows.filter((e) => now.some((n) => n.id === e.id && !n.receipt));
    if (!opts.dryRun) for (const e of empty) await db.finEntry.update({ where: { id: e.id }, data: { receipt: e.receipt } });
    res.plan.push({ model: "FinEntry", missing: empty.length, added: opts.dryRun ? 0 : empty.length, skipped: 0 });
  }
  return { backupAt: r.run.startedAt, ...res };
}

/** "Test my recovery key": opens the newest backup with the printed key (nothing is changed). */
export async function testRecoveryKey(recoveryKey: string) {
  const r = await backupRunFiles();
  const key = await backupRunKey(r, recoveryKey);
  const f = r.files.find((x) => /\.json\.gz\.enc$/.test(x.name));
  if (f) openBackup(await r.get(f.id), key);
  return { backupAt: r.run.startedAt };
}
