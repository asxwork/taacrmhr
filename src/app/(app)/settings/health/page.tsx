import { redirect } from "next/navigation";
import Link from "@/components/link";
import { stat } from "node:fs/promises";
import { format, formatDistanceToNowStrict } from "date-fns";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { JOBS, beats, problems } from "@/lib/heartbeat";
import { backupConfig } from "@/lib/backup";
import { smtpConfigured } from "@/lib/mail";
import { APP_VERSION } from "@/lib/version";
import { recentStarts } from "@/lib/app-starts";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { clearErrors, restoreMissingFiles, removeBrokenFileLinks, saveBanner, syncFilesNow, restoreLostFiles, undeleteFile, snapshotNow } from "./actions";
import { LOCAL_BACKUP_DIR, diskSpace, driveSpace, localSnapshots, syncStatus, trashList } from "@/lib/file-safety";
import { OLD_UPLOAD_ROOT, UPLOAD_ROOT } from "@/lib/files";
import { missingUploads } from "@/lib/upload-safety";
import { connections, dbTables, overallStatus, samples, securityWatch, serverSample } from "@/lib/health-plus";
import { cn } from "@/lib/utils";

export const metadata = { title: "System health" };
export const dynamic = "force-dynamic";

const started = Date.now();

/** Settings → System health (Super Admin): is everything running, and what went wrong recently. */
export default async function HealthPage() {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/settings");
  const pings: number[] = [];
  for (let i = 0; i < 3; i++) { const t = performance.now(); await db.$queryRawUnsafe("SELECT 1"); pings.push(performance.now() - t); }
  const ms = Math.round(Math.min(...pings) * 10) / 10;
  const [list, b, cfg, lastBackup, errors, banner, counts] = await Promise.all([
    problems(), beats(), backupConfig(),
    db.backupRun.findFirst({ where: { status: "ok" }, orderBy: { startedAt: "desc" } }),
    db.errorLog.findMany({ orderBy: { lastAt: "desc" }, take: 40 }),
    db.setting.findUnique({ where: { key: "maintenance.banner" } }),
    Promise.all([db.user.count({ where: { active: true } }), db.employee.count({ where: { status: { not: "left" } } }), db.lead.count(), db.attendancePunch.count()]),
  ]);
  const url = process.env.DATABASE_URL ?? "";
  const dbSize = url.startsWith("file:") ? await stat(url.replace("file:", "").replace(/^\.\//, "prisma/")).then((s) => s.size).catch(() => null) : null;
  const ok = list.length === 0;
  const [overall, now, hist, sec, conns, tables] = await Promise.all([overallStatus(list), serverSample(), samples(), securityWatch(), connections(), dbTables()]);
  const trend = [...hist, now].slice(-48);
  const noManager = await db.employee.count({ where: { status: { not: "left" }, managerId: null } });
  const starts = await recentStarts(24);
  const memMb = Math.round(process.memoryUsage().rss / 1048576);
  const files = await missingUploads().catch(() => ({ total: 0, missing: [] as { path: string; what: string }[] }));
  const safeFolder = UPLOAD_ROOT !== OLD_UPLOAD_ROOT || !url.startsWith("mysql://");
  const [sync, snaps, bin, disk, dspace, lost, lastFailed] = await Promise.all([
    syncStatus(), localSnapshots(), trashList(30), diskSpace(), cfg.refreshToken ? driveSpace() : null,
    db.fileCopy.count({ where: { goneAt: { not: null } } }),
    db.backupRun.findFirst({ where: { status: "failed" }, orderBy: { startedAt: "desc" } }),
  ]);
  const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
  const ago = (d: Date | string) => formatDistanceToNowStrict(new Date(d), { addSuffix: true });
  const fresh = (d: Date | string | null | undefined, h: number) => !!d && Date.now() - +new Date(d) < h * 3600_000;

  return (
    <>
      <PageHeader title="System health" description={`Version ${APP_VERSION} · running for ${formatDistanceToNowStrict(started)} · checks every job, the backup and errors. Super Admins get a daily alert when something is wrong.`} />
      {/* One status for everything: green fine, amber needs a look, red broken now (Super Admins get an email at once). */}
      <Card className={cn("mb-4 flex items-start gap-4 p-5", overall.level === "green" ? "border-emerald-200 bg-emerald-50/60" : overall.level === "amber" ? "border-amber-300 bg-amber-50" : "border-red-300 bg-red-50")}>
        <span className={cn("mt-0.5 size-5 shrink-0 rounded-full", overall.level === "green" ? "bg-emerald-500" : overall.level === "amber" ? "bg-amber-500" : "animate-pulse bg-red-500")} />
        <div className="min-w-0 text-sm">
          <p className="text-lg font-semibold">{overall.level === "green" ? "All systems normal" : overall.level === "amber" ? "Needs a look" : "Broken now — needs someone today"}</p>
          {overall.reasons.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5">{overall.reasons.map((p) => <li key={p}>{p}</li>)}</ul>}
          <p className="mt-1 text-xs text-muted">Red alerts are emailed to every Super Admin at once; amber items in the daily summary.</p>
        </div>
      </Card>

      {/* Server & database now, with the last 48 hourly samples. */}
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {([
          ["Memory used", `${now.memMb} MB`, trend.map((x) => x.memMb), "bg-sky-500", false],
          ["Database answers in", `${now.dbMs} ms`, trend.map((x) => x.dbMs), "bg-violet-500", false],
          ["Disk free", now.diskFreePct == null ? "—" : `${now.diskFreePct}%`, trend.map((x) => x.diskFreePct ?? 0), "bg-emerald-500", true],
        ] as const).map(([label, value, series, tone, higherBetter]) => {
          const max = Math.max(1, ...series);
          return (
            <Card key={label} className="p-4">
              <p className="text-xs text-muted">{label}</p>
              <p className="text-2xl font-semibold tabular-nums">{value}</p>
              <div className="mt-2 flex h-10 items-end gap-px" title={higherBetter ? "Higher is better" : "Lower is better"}>{series.map((v, i) => <span key={i} className={cn("flex-1 rounded-t-sm opacity-80", tone)} style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />)}</div>
              <p className="mt-1 text-[11px] text-muted">last {series.length} hour{series.length === 1 ? "" : "s"}{now.dbMb != null && label === "Database answers in" ? ` · database ${now.dbMb} MB` : ""}</p>
            </Card>
          );
        })}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 font-medium">Security watch</h2>
          <ul className="space-y-1.5 text-sm">
            <li className={sec.failed >= 10 ? "text-red-700" : ""}><b>{sec.failed}</b> failed sign-ins in 24 h{sec.failedByIp.length > 0 && <span className="text-xs text-muted"> · {sec.failedByIp.map(([ip, n]) => `${ip} (${n})`).join(", ")}</span>}</li>
            <li className={sec.adminsNo2fa.length ? "text-red-700" : "text-emerald-700"}>{sec.adminsNo2fa.length ? <>Super Admins without 2-step: <b>{sec.adminsNo2fa.join(", ")}</b></> : "Every Super Admin uses 2-step login"}</li>
            <li>{sec.usersNo2fa} of {sec.users} other logins don&apos;t use 2-step</li>
            <li>{sec.newDevices.length ? <>New devices in 24 h: {sec.newDevices.map((d, i) => <span key={i} className="block text-xs text-muted">{d.who} · {d.device} · {format(d.at, "d MMM, h:mm a")}</span>)}</> : "No new devices in 24 h"}</li>
            <li>{sec.idle.length ? <>Not signed in for 60+ days ({sec.idle.length}): <span className="text-xs text-muted">{sec.idle.slice(0, 12).join(", ")}{sec.idle.length > 12 ? "…" : ""} — switch off logins nobody uses (Settings → Users)</span></> : "Every login was used in the last 60 days"}</li>
          </ul>
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-medium">Connections</h2>
          <ul className="divide-y divide-line text-sm">
            {conns.map((c) => (
              <li key={c.name} className="flex items-start gap-2 py-1.5">
                <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", c.state === "ok" ? "bg-emerald-500" : c.state === "warn" ? "bg-amber-500" : c.state === "bad" ? "bg-red-500" : "bg-slate-300")} />
                <span className="min-w-0 flex-1"><span className="font-medium">{c.name}</span><span className="block text-xs text-muted">{c.detail}</span></span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {tables.length > 0 && (
        <details className="mb-4 rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Biggest database tables ({tables.length} tables, {Math.round(tables.reduce((t, x) => t + x.mb, 0))} MB)</summary>
          <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 px-4 pb-3 text-xs sm:grid-cols-3">{tables.slice(0, 30).map((t) => <span key={t.name} className="flex justify-between gap-2"><span className="truncate text-muted">{t.name}</span><span className="tabular-nums">{t.rows.toLocaleString()} rows · {t.mb} MB</span></span>)}</div>
        </details>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Database", `${ms} ms`, ms < 5 ? "fast" : ms < 25 ? "ok" : "slow"], ["Active logins", counts[0]], ["Employees", counts[1]], ["Leads", counts[2]]].map(([k, v, s]) => (
          <Card key={String(k)} className="p-4"><p className="text-xs text-muted">{k}</p><p className="text-2xl font-semibold tabular-nums">{v}</p>{s && <p className="text-xs text-muted">{s}{dbSize && k === "Database" ? ` · ${(dbSize / 1e6).toFixed(1)} MB` : ""}</p>}</Card>
        ))}
      </div>


      {/* Data safety: every copy of the data that exists, and whether each is up to date. */}
      <Card className="mb-4 overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-medium">Data safety</h2>
          <p className="text-xs text-muted">Three copies of everything: the live server, Google Drive (daily backup + a live copy of every file within 15 minutes) and a daily database copy on the server. Deleted files wait 30 days in the recycle bin.</p>
        </div>
        <div className="grid grid-cols-1 divide-y divide-line text-sm sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          {([
            ["Database → Google Drive", lastBackup ? `Last backup ${ago(lastBackup.startedAt)}` : cfg.refreshToken ? "No backup yet" : "Drive not connected", fresh(lastBackup?.startedAt, 26), lastBackup?.sizeBytes ? `${gb(lastBackup.sizeBytes)} · kept ${cfg.keepDays} days${lastFailed && (!lastBackup || lastFailed.startedAt > lastBackup.startedAt) ? " · last try failed" : ""}` : "Settings → Backup"],
            ["Files → Google Drive (live copy)", sync ? `${sync.copied.toLocaleString()} of ${sync.onServer.toLocaleString()} copied` : cfg.refreshToken ? "Starting…" : "Drive not connected", !!sync && sync.ok && sync.waiting === 0, sync ? `${sync.ok ? `checked ${ago(sync.at)}` : `failed: ${sync.error}`}${sync.waiting ? ` · ${sync.waiting} waiting` : ""}` : "copies every new file within 15 minutes"],
            ["Database copy on the server", snaps[0] ? `Last copy ${ago(snaps[0].at)}` : "None yet", fresh(snaps[0]?.at, 50), snaps[0] ? `${snaps.length} kept · ${gb(snaps[0].size)} each` : "made once a day"],
            ["Space", disk ? `${gb(disk.free)} free on the server` : "—", !disk || disk.free > 1e9, dspace ? `Google Drive: ${gb(dspace.used)}${dspace.limit ? ` of ${gb(dspace.limit)} (${Math.round((dspace.used / dspace.limit) * 100)}%)` : " used"}` : "Google Drive space unknown"],
          ] as const).map(([k, v, good, sub]) => (
            <div key={k} className="space-y-1 p-4">
              <p className="flex items-center gap-1.5 text-xs text-muted">{good ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <AlertTriangle className="size-3.5 text-amber-600" />}{k}</p>
              <p className="font-semibold">{v}</p>
              <p className="break-words text-xs text-muted">{sub}</p>
            </div>
          ))}
        </div>
        {lost > 0 && (
          <ActionForm action={restoreLostFiles} className="flex flex-wrap items-center gap-3 border-t border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle className="size-4 shrink-0" /><span className="min-w-0 flex-1"><b>{lost}</b> file(s) disappeared from the server. Each has a copy in Google Drive.</span>
            <SubmitButton pendingText="Bringing them back…">Bring them back</SubmitButton>
          </ActionForm>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          {cfg.refreshToken && <ActionForm action={syncFilesNow}><SubmitButton variant="secondary" pendingText="Copying…">Copy new files to Drive now</SubmitButton></ActionForm>}
          <ActionForm action={snapshotNow}><SubmitButton variant="secondary" pendingText="Saving…">Save a database copy now</SubmitButton></ActionForm>
          <LinkButton href="/settings/backup" variant="secondary">Backup settings</LinkButton>
          <span className="text-xs text-muted">Server copies are kept in <code className="break-all">{LOCAL_BACKUP_DIR}</code></span>
        </div>
        <details className="border-t border-line px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Recycle bin · {bin.total} deleted file(s) in the last 30 days</summary>
          {bin.items.length === 0 ? <p className="mt-2 text-xs text-muted">Empty. Files deleted in AMS (photos, bills, documents) wait here for 30 days.</p> : (
            <ul className="mt-2 divide-y divide-line">
              {bin.items.map((f) => (
                <li key={f.day + f.rel} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{f.rel}</span>
                  <span className="text-xs text-muted">deleted {f.day} · {gb(f.size)}</span>
                  <ActionForm action={undeleteFile}><input type="hidden" name="day" value={f.day} /><input type="hidden" name="rel" value={f.rel} /><SubmitButton variant="secondary" pendingText="…">Put back</SubmitButton></ActionForm>
                </li>
              ))}
            </ul>
          )}
        </details>
      </Card>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 font-medium">Scheduled jobs</h2>
          <ul className="divide-y divide-line text-sm">
            {JOBS.map((j) => {
              const x = b[j.key];
              const late = x && (Date.now() - +new Date(x.at)) / 3600_000 > j.maxHours;
              return (
                <li key={j.key} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <span className="min-w-0 flex-1"><span className="block font-medium">{j.label}</span><code className="text-xs text-muted">{j.url}</code></span>
                  {!x ? <Badge>Never ran</Badge> : !x.ok ? <Badge tone="red">Failed</Badge> : late ? <Badge tone="amber">Late</Badge> : <Badge tone="green">OK</Badge>}
                  <span className="w-full text-xs text-muted sm:w-auto">{x ? formatDistanceToNowStrict(new Date(x.at), { addSuffix: true }) : "—"}</span>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card className="space-y-3 p-4 text-sm">
          <h2 className="font-medium">Setup checks</h2>
          {([
            ["Google Drive backup", cfg.refreshToken ? (lastBackup ? `last saved ${formatDistanceToNowStrict(lastBackup.startedAt, { addSuffix: true })}` : "connected, no backup yet") : "not connected"],
            ["Email (SMTP)", smtpConfigured() ? "set up" : "not set up — no emails are sent"],
            ["APP_URL", process.env.APP_URL || "not set — links in emails and onboarding will be wrong"],
            ["App restarts (last 24 h)", `${starts.length}${starts[0] ? ` · last ${formatDistanceToNowStrict(starts[0], { addSuffix: true })}` : ""}`],
            ["Memory in use", `${memMb} MB`],
            ["Employees without a line manager", noManager ? `${noManager} — set them in People → Reporting lines` : "none"],
            ["CRON_SECRET", process.env.CRON_SECRET && process.env.CRON_SECRET !== "change-me" ? "set" : "not set — scheduled jobs can't run"],
            ["Secret key for stored passwords", process.env.SIP_SECRET_KEY ? "set" : process.env.CRON_SECRET ? "using CRON_SECRET" : "missing"],
          ] as const).map(([k, v]) => <p key={k} className="flex justify-between gap-3"><span className="text-muted">{k}</span><span className="text-right font-medium">{v}</span></p>)}
          <ActionForm action={saveBanner} className="space-y-2 border-t border-line pt-3">
            <label className="block font-medium" htmlFor="banner">Maintenance banner</label>
            <input id="banner" name="banner" defaultValue={banner?.value ?? ""} placeholder="e.g. AMS will update at 8 PM — please save your work" className="input" />
            <p className="text-xs text-muted">Shown at the top for everyone. Leave empty and save to remove it.</p>
            <SubmitButton variant="secondary">Save banner</SubmitButton>
          </ActionForm>
        </Card>
      </div>

      {/* Pictures and files: kept outside the app folder (deploys rebuild it), and which saved ones lost their file. */}
      <Card className={`mb-6 space-y-3 p-4 text-sm ${!safeFolder || files.missing.length ? "border-amber-300" : ""}`}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">Pictures &amp; files</h2>
            <p className="text-xs text-muted">Kept in <code className="break-all">{UPLOAD_ROOT}</code>{safeFolder ? " — outside the app folder, so updates don't touch them." : " — inside the app folder: an update can remove them. Set UPLOAD_DIR to a folder outside the app."}</p>
          </div>
          <span className="shrink-0 tabular-nums">{(files.total - files.missing.length).toLocaleString()} of {files.total.toLocaleString()} saved files found</span>
        </div>
        {files.missing.length > 0 && (
          <>
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span><b>{files.missing.length}</b> saved picture(s)/file(s) are missing on the server (lost in an earlier update): {Object.entries(files.missing.reduce<Record<string, number>>((a, m) => ({ ...a, [m.what]: (a[m.what] ?? 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(" · ")}.</span></p>
            <ActionForm action={restoreMissingFiles} className="flex flex-wrap items-center gap-3">
              <SubmitButton pendingText="Bringing them back…">Bring back missing files from the latest backup</SubmitButton>
              <span className="text-xs text-muted">From the newest Google Drive backup that has files. Only missing files are written; nothing is overwritten. Files uploaded after that backup can&apos;t come back and need uploading again.</span>
            </ActionForm>
            <ActionForm action={removeBrokenFileLinks} className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
              <SubmitButton variant="secondary" pendingText="Cleaning up…">Remove broken links</SubmitButton>
              <span className="text-xs text-muted">For files that can&apos;t be brought back: pages then show “no photo / no bill” instead of a broken picture or a file that won&apos;t open (the entries, people and listings stay). Zameen listings download their photos again by themselves. Try “Bring back” first.</span>
            </ActionForm>
          </>
        )}
      </Card>

      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Error log <Link href="/settings/health/log" className="ml-2 normal-case tracking-normal text-navy-700 hover:underline">Open the detailed speed &amp; error log →</Link></h2>
        {errors.length > 0 && <form action={clearErrors}><button className="text-xs text-muted hover:text-red-600">Clear all</button></form>}
      </div>
      <Card className="overflow-hidden">
        {errors.length === 0 ? <EmptyState title="No errors" description="Server and browser errors appear here, grouped." /> : (
          <ul className="divide-y divide-line">
            {errors.map((e) => (
              <li key={e.id} className="px-4 py-2.5 text-sm">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                    <Badge tone={e.source === "server" ? "red" : "amber"}>{e.source}</Badge>
                    <span className="min-w-0 flex-1 truncate font-medium">{e.message}</span>
                    <span className="text-xs text-muted">{e.path ?? ""} · ×{e.count} · {format(e.lastAt, "d MMM h:mm a")}</span>
                  </summary>
                  {e.stack && <pre className="mt-2 max-h-60 overflow-auto rounded bg-canvas p-2 text-[11px] leading-snug">{e.stack}</pre>}
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
