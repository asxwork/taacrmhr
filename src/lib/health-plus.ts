// System health, more (Dec 2026): one overall status (green / amber / red) with an instant alert when it turns red,
// server & database numbers with a week of history, a security watch, and every outside connection's state.
import { db } from "./db";
import { diskSpace } from "./file-safety";

export type Sample = { at: string; memMb: number; diskFreePct: number | null; dbMs: number; dbMb: number | null };
const SAMPLES = "health.samples";

async function dbPing() {
  const t: number[] = [];
  for (let i = 0; i < 3; i++) { const s = performance.now(); await db.$queryRawUnsafe("SELECT 1"); t.push(performance.now() - s); }
  return Math.round(Math.min(...t) * 10) / 10;
}

/** Tables and their size (MySQL); on the local SQLite copy only the file size is known. */
export async function dbTables(): Promise<{ name: string; rows: number; mb: number }[]> {
  if (!(process.env.DATABASE_URL ?? "").startsWith("mysql")) return [];
  try {
    const rows = await db.$queryRawUnsafe<{ name: string; rows: bigint | number; bytes: bigint | number }[]>(
      "SELECT table_name AS name, table_rows AS `rows`, (data_length + index_length) AS bytes FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY bytes DESC");
    return rows.map((r) => ({ name: String(r.name), rows: Number(r.rows ?? 0), mb: Math.round((Number(r.bytes ?? 0) / 1048576) * 10) / 10 }));
  } catch { return []; }
}

export async function serverSample(): Promise<Sample> {
  const [ms, disk, tables] = await Promise.all([dbPing(), diskSpace(), dbTables()]);
  return {
    at: new Date().toISOString(), memMb: Math.round(process.memoryUsage().rss / 1048576),
    diskFreePct: disk ? Math.round((disk.free / disk.total) * 1000) / 10 : null, dbMs: ms,
    dbMb: tables.length ? Math.round(tables.reduce((t, x) => t + x.mb, 0)) : null,
  };
}

/** Once an hour (from the ping): keeps a week of samples for the trend lines. */
export async function recordHealthSample() {
  const list = await samples();
  if (list.length && Date.now() - +new Date(list.at(-1)!.at) < 55 * 60_000) return;
  const next = [...list, await serverSample()].slice(-168);
  await db.setting.upsert({ where: { key: SAMPLES }, update: { value: JSON.stringify(next) }, create: { key: SAMPLES, value: JSON.stringify(next) } });
}
export async function samples(): Promise<Sample[]> {
  try { return JSON.parse((await db.setting.findUnique({ where: { key: SAMPLES } }))?.value ?? "[]") as Sample[]; } catch { return []; }
}

/** Security watch: failed sign-ins (24 h), accounts without 2-step, new devices (24 h), logins idle 60+ days. */
export async function securityWatch() {
  const day = new Date(Date.now() - 864e5);
  const [failed, users, newSessions] = await Promise.all([
    db.auditLog.findMany({ where: { action: "login_failed", createdAt: { gte: day } }, orderBy: { createdAt: "desc" }, take: 200, select: { summary: true, createdAt: true, userId: true } }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true, isSuperAdmin: true, totpEnabled: true, lastLoginAt: true } }),
    db.session.findMany({ where: { createdAt: { gte: day } }, select: { userId: true, userAgent: true, createdAt: true } }),
  ]);
  const ipOf = (s: string) => s.match(/from ([0-9a-f.:]+)/i)?.[1] ?? "unknown";
  const byIp = [...failed.reduce((m, f) => m.set(ipOf(f.summary), (m.get(ipOf(f.summary)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const newDevices: { who: string; device: string; at: Date }[] = [];
  for (const s of newSessions) {
    const seen = await db.session.count({ where: { userId: s.userId, userAgent: s.userAgent, createdAt: { lt: day } } });
    if (!seen) newDevices.push({ who: name.get(s.userId) ?? "someone", device: (s.userAgent ?? "unknown device").replace(/\(KHTML.*$/, "").slice(0, 70), at: s.createdAt });
  }
  const idleSince = Date.now() - 60 * 864e5;
  return {
    failed: failed.length, failedByIp: byIp.slice(0, 6), recentFailed: failed.slice(0, 5).map((f) => ({ text: f.summary, at: f.createdAt })),
    adminsNo2fa: users.filter((u) => u.isSuperAdmin && !u.totpEnabled).map((u) => u.name),
    usersNo2fa: users.filter((u) => !u.isSuperAdmin && !u.totpEnabled).length, users: users.length,
    newDevices: newDevices.slice(0, 10),
    idle: users.filter((u) => !u.lastLoginAt || +u.lastLoginAt < idleSince).map((u) => u.name),
  };
}

export type Conn = { name: string; state: "ok" | "warn" | "off" | "bad"; detail: string };
/** Every outside connection: connected, last success, last error. */
export async function connections(): Promise<Conn[]> {
  const out: Conn[] = [];
  const ago = (d: Date | null | undefined) => (d ? `${Math.max(0, Math.round((Date.now() - +d) / 3600_000))} h ago` : "never");
  const { backupConfig } = await import("./backup");
  const cfg = await backupConfig();
  const lastOk = await db.backupRun.findFirst({ where: { status: "ok" }, orderBy: { startedAt: "desc" }, select: { startedAt: true } });
  out.push(!cfg.refreshToken ? { name: "Google Drive (backups)", state: "off", detail: "Not connected — Settings → Backup" }
    : { name: "Google Drive (backups)", state: lastOk && Date.now() - +lastOk.startedAt < 26 * 3600_000 ? "ok" : "bad", detail: `Last good backup ${ago(lastOk?.startedAt)}` });
  const { smtpConfigured } = await import("./mail");
  const mailErr = await db.errorLog.findFirst({ where: { lastAt: { gte: new Date(Date.now() - 864e5) }, OR: [{ message: { contains: "SMTP" } }, { message: { contains: "sendMail" } }, { message: { contains: "mail" } }] }, select: { lastAt: true, message: true } });
  out.push(!smtpConfigured() ? { name: "Email sending", state: "off", detail: "No mail server set (SMTP_* on the server)" }
    : { name: "Email sending", state: mailErr ? "warn" : "ok", detail: mailErr ? `Error ${ago(mailErr.lastAt)}: ${mailErr.message.slice(0, 80)}` : "Configured, no errors in 24 h" });
  const meta = await (await import("./meta-ads")).metaConfig().catch(() => null);
  out.push(!meta?.token ? { name: "Meta ads", state: "off", detail: "No token — Marketing → Meta ads" } : { name: "Meta ads", state: meta.accounts.length ? "ok" : "warn", detail: `${meta.accounts.length} ad account(s) linked` });
  const lastZameen = await db.unit.findFirst({ where: { externalSource: "zameen" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }).catch(() => null);
  out.push(!lastZameen ? { name: "Zameen sync", state: "off", detail: "Nothing synced yet" } : { name: "Zameen sync", state: Date.now() - +lastZameen.updatedAt < 7 * 864e5 ? "ok" : "warn", detail: `Last listing update ${ago(lastZameen.updatedAt)}` });
  const sip = await db.sipAccount.findMany({ where: { enabled: true }, select: { presenceAt: true } }).catch(() => []);
  const live = sip.filter((s) => s.presenceAt && Date.now() - +s.presenceAt < 150_000).length;
  out.push(!sip.length ? { name: "Phone system (SIP)", state: "off", detail: "No softphones set up" } : { name: "Phone system (SIP)", state: "ok", detail: `${sip.length} softphone(s), ${live} online now` });
  const machines = await db.attendanceMachine.findMany({ where: { status: "approved" }, select: { name: true, lastSeenAt: true, lastError: true } }).catch(() => []);
  for (const m of machines) {
    const stale = !m.lastSeenAt || Date.now() - +m.lastSeenAt > 6 * 3600_000;
    out.push({ name: `Attendance machine · ${m.name}`, state: m.lastError ? "bad" : stale ? "warn" : "ok", detail: m.lastError ? m.lastError.slice(0, 90) : `Last seen ${ago(m.lastSeenAt)}` });
  }
  if (!machines.length) out.push({ name: "Attendance machines", state: "off", detail: "None approved yet" });
  return out;
}

export type Overall = { level: "green" | "amber" | "red"; reasons: string[] };
/** One status for the whole system. Red = something is broken now and needs someone today. */
export async function overallStatus(problems: string[]): Promise<Overall> {
  const red: string[] = [], amber: string[] = [...problems];
  for (const p of problems) if (/never run|last ran|failed|No attendance received|restarted/i.test(p)) red.push(p);
  const [disk, errorsHour, failed] = await Promise.all([
    diskSpace(), db.errorLog.aggregate({ where: { lastAt: { gte: new Date(Date.now() - 3600_000) } }, _sum: { count: true } }),
    db.auditLog.count({ where: { action: "login_failed", createdAt: { gte: new Date(Date.now() - 3600_000) } } }),
  ]);
  if (disk && disk.free / disk.total < 0.1) red.push(`Disk almost full: ${Math.round((disk.free / disk.total) * 100)}% free.`);
  else if (disk && disk.free / disk.total < 0.2) amber.push(`Disk getting full: ${Math.round((disk.free / disk.total) * 100)}% free.`);
  if ((errorsHour._sum.count ?? 0) > 50) red.push(`${errorsHour._sum.count} errors in the last hour.`);
  if (failed >= 15) red.push(`${failed} failed sign-ins in the last hour — someone may be guessing passwords.`);
  for (const c of await connections().catch(() => [])) if (c.state === "bad") red.push(`${c.name}: ${c.detail}`);
  return red.length ? { level: "red", reasons: [...new Set(red)] } : amber.length ? { level: "amber", reasons: [...new Set(amber)] } : { level: "green", reasons: [] };
}

/** From the ping: when the status turns red (or the reasons change), tell every Super Admin straight away — at most every 3 hours for the same reasons. */
export async function redAlert() {
  const { problems } = await import("./heartbeat");
  const s = await overallStatus(await problems());
  const key = "health.redAlert";
  const last = await db.setting.findUnique({ where: { key } });
  const sig = s.reasons.join("|").slice(0, 900);
  let prev: { at: string; sig: string } | null = null;
  try { prev = last ? JSON.parse(last.value) : null; } catch {}
  if (s.level !== "red") { if (prev?.sig) await db.setting.update({ where: { key }, data: { value: JSON.stringify({ at: new Date().toISOString(), sig: "" }) } }); return false; }
  if (prev && prev.sig === sig && Date.now() - +new Date(prev.at) < 3 * 3600_000) return false;
  await db.setting.upsert({ where: { key }, update: { value: JSON.stringify({ at: new Date().toISOString(), sig }) }, create: { key, value: JSON.stringify({ at: new Date().toISOString(), sig }) } });
  const { notify } = await import("./notify");
  for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) {
    await notify(a.id, "🔴 AMS needs attention now", { body: s.reasons.slice(0, 8).join("\n"), link: "/settings/health", email: true, priority: "urgent" }).catch(() => {});
  }
  return true;
}
