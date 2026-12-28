import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format, formatDistanceToNowStrict } from "date-fns";
import { CheckCircle2, CloudUpload, XCircle } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { BACKUP_GROUPS, backupConfig, currentBackupKey, keyAgeDays, ROTATE_DAYS, driveFromServer, googleKeysOnServer, keyId, lastRestoreTest, redirectUri, shrinkage } from "@/lib/backup";
import { localSnapshots } from "@/lib/file-safety";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Button, Card, EmptyState, Field, PageHeader } from "@/components/ui";
import { confirmBackupIdentity, runLockTest } from "./actions";
import { identityConfirmed } from "@/lib/backup-guard";
import { backupNow, checkRecoveryKey, createRecoveryKey, disconnectDrive, restoreFromBackup, restoreFromSafety, restoreTestNow, saveBackupSettings, saveSafetySettings, testSafety } from "./actions";
import { SNAPSHOT_MODELS, offsiteKeys, safetyConfig, safetySnapshots } from "@/lib/data-safety";

export const metadata = { title: "Backup" };

const mb = (n: number | null) => (n == null ? "—" : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);

/** Settings → Backup (Super Admin only): daily backups of everything to the company Google Drive. */
export default async function BackupPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/settings");
  const sp = await searchParams;
  const [c, runs, test, local, safety, snaps, offKeys, holders] = await Promise.all([backupConfig(), db.backupRun.findMany({ orderBy: { startedAt: "desc" }, take: 35 }), lastRestoreTest(), localSnapshots().catch(() => []),
    safetyConfig(), safetySnapshots().catch(() => []), offsiteKeys(), db.finAccount.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  // Finance-only filters for a restore: one money holder, a date range.
  const finFilters = (
    <>
    <label className="flex w-full items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900"><input type="checkbox" name="billsOnly" className="mt-0.5 size-4 accent-sky-700" /><span><b>Bills only</b> (Finance): bring back the bills / receipts attached to entries, nothing else. Then press <b>Restore missing files</b> in Settings → System health so the bill pictures come back too.</span></label>
    <details className="w-full text-xs"><summary className="cursor-pointer text-muted">Only some finance entries (holder / dates)…</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <select name="holderId" defaultValue="" className="input h-9 w-48" aria-label="Holder"><option value="">Every holder</option>{holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        <label className="flex items-center gap-1">From <input type="date" name="from" className="input h-9" /></label>
        <label className="flex items-center gap-1">To <input type="date" name="to" className="input h-9" /></label>
      </div>
    </details>
    </>
  );
  const opPick = (
    <span className="flex flex-wrap gap-3 text-xs">
      <label className="flex items-center gap-1"><input type="radio" name="op" value="preview" defaultChecked className="accent-navy-900" /> Preview first (nothing changes)</label>
      <label className="flex items-center gap-1"><input type="radio" name="op" value="restore" className="accent-red-600" /> Restore now</label>
    </span>
  );
  const key = await currentBackupKey(c);
  const keyAge = await keyAgeDays(c);
  const unlocked = await identityConfirmed(user);
  const lockRow = await db.setting.findUnique({ where: { key: "backup.offsiteLock" } });
  const lock = lockRow ? (JSON.parse(lockRow.value) as { at: string; locked: boolean }) : null;
  const admins = await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { name: true, totpEnabled: true } });
  const lastOk = runs.find((r) => r.status === "ok");
  const ageH = lastOk ? (Date.now() - +lastOk.startedAt) / 3_600_000 : null;
  const every = c.everyHours ?? 6;
  const fresh = ageH != null && ageH <= every * 2;
  const connected = !!c.refreshToken;
  const onServer = googleKeysOnServer();
  const running = runs.some((r) => r.status === "running" && +r.startedAt > Date.now() - 30 * 60_000);

  return (
    <>
      <PageHeader title="Backup" description={`Every ${every} hours AMS saves an encrypted backup of each app (${BACKUP_GROUPS.map((g) => g.label).join(", ")}) to Google Drive${c.includeFiles ? ", plus all uploaded files once a day" : ""}. Kept: everything from the last 2 days, a daily copy for ${c.keepDays} days, weekly for 12 weeks, monthly for a year. Only Super Admins see this page.`} />
      {/* Confirm it's you: restore, settings, disconnect and the key file need a fresh 2-step code (10 minutes). */}
      <Card className={`mb-4 flex flex-wrap items-center gap-3 p-4 ${unlocked ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60"}`}>
        <div className="min-w-0 flex-1 text-sm"><p className="font-semibold">{unlocked ? "🔓 Confirmed — backup actions are open for a few minutes" : "🔒 Confirm it's you to restore, change settings, disconnect or download keys"}</p>
          <p className="text-xs text-muted">Every such action is notified and emailed to all Super Admins with who, when and from which IP.</p></div>
        {!unlocked && (
          <ActionForm action={confirmBackupIdentity} review={false} className="flex flex-wrap items-center gap-2">
            {user.totpEnabled ? <input name="code" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" className="input h-9 w-36" required /> : <input name="password" type="password" autoComplete="current-password" placeholder="Your password" className="input h-9 w-44" required />}
            <SubmitButton>Confirm</SubmitButton>
          </ActionForm>
        )}
      </Card>
      {(() => {
        // Backup security score: what a professional setup has (3-2-1-1-0), ticked off.
        const items: [string, boolean, string][] = [
          ["Encrypted before leaving the server", !!key, "Set G_CLIENT_SECRET on the server."],
          ["Recent backup (within 2× the interval)", fresh, "Check Google Drive is connected."],
          ["Second copy outside Google", !!offKeys, "Set up Cloudflare R2 under Extra protection."],
          ["Second copy locked for 30 days (can't be deleted)", !!lock?.locked, "Cloudflare → R2 → your bucket → Settings → Bucket lock rules → add a rule: whole bucket, 30 days. Then press Test lock."],
          ["Restore test passed this week", !!test?.ok && Date.now() - +new Date(test.at) < 8 * 86_400_000, "Press Restore test."],
          ["Printed recovery key made", !!safety.recovery, "Make a recovery key under Extra protection and keep it offline."],
          [`Key changed in the last ${ROTATE_DAYS} days`, keyAge != null && keyAge < ROTATE_DAYS, "Changes by itself every 90 days (first change at the next backup)."],
          ["Every Super Admin uses 2-step login", admins.every((a) => a.totpEnabled), `Turn on 2-step for: ${admins.filter((a) => !a.totpEnabled).map((a) => a.name).join(", ") || "—"} (Profile → Security).`],
          ["Daily copies kept 30+ days", true, ""],
        ];
        const score = items.filter((i) => i[1]).length;
        return (
          <Card className="mb-4 p-4">
            <div className="mb-2 flex flex-wrap items-center gap-3"><p className="font-semibold">Backup security</p><span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${score === items.length ? "bg-emerald-100 text-emerald-800" : score >= items.length - 2 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700"}`}>{score} / {items.length}</span>
              {offKeys && <ActionForm action={runLockTest} review={false} className="ml-auto"><SubmitButton variant="secondary">Test lock</SubmitButton></ActionForm>}</div>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">{items.map(([label, ok, fix]) => <li key={label} className="flex gap-2">{ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-500" />}<span>{label}{!ok && fix && <span className="block text-xs text-muted">{fix}</span>}</span></li>)}</ul>
          </Card>
        );
      })()}
      {sp.ok && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">Google Drive connected.</p>}
      {sp.err && <p className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-800">{sp.err}</p>}

      <Card className="mb-4 p-6">
        {connected ? (
          <div className="flex flex-wrap items-center gap-3">
            <CheckCircle2 className="size-7 text-emerald-600" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Connected to {c.email ?? "Google Drive"}</p>
              <p className="text-xs text-muted">Backups go to the “AMS backups” folder in this Google Drive, one dated folder per backup.{onServer && " Google keys are read from the server's environment variables."}{driveFromServer() && " Connected through G_REFRESH_TOKEN on the server."}</p>
            </div>
            <form action={backupNow}><Button disabled={running}><CloudUpload className="size-4" /> {running ? "Backing up…" : "Back up now"}</Button></form>
            {!driveFromServer() && <form action={disconnectDrive}><button className="text-sm text-muted hover:text-red-600">Disconnect</button></form>}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <XCircle className="size-8 text-muted" />
            <p className="font-medium">Google Drive isn&apos;t connected</p>
            <p className="max-w-md text-sm text-muted">Sign in with the Google account that should keep the backups. AMS can only see the files it saves there — nothing else in that Drive.</p>
            {c.clientId && c.clientSecret ? (
              // eslint-disable-next-line @next/next/no-html-link-for-pages -- a full page load: this redirects to Google
              <a href="/api/backup/google/connect" className="mt-1 inline-flex items-center gap-3 rounded-full border border-line bg-white px-5 py-2.5 text-sm font-medium text-[#1f1f1f] shadow-sm hover:bg-[#f8f9fa]">
                <svg viewBox="0 0 48 48" className="size-5" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.3 5.7c4.3-3.9 7-9.7 7-17.2z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.7 2.3-8.6 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
                Sign in with Google
              </a>
            ) : (
              <p className="max-w-md rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">One-time setup: add <code>G_CLIENT_ID</code> and <code>G_CLIENT_SECRET</code> (or <code>GOOGLE_CLIENT_ID</code> / <code>GOOGLE_CLIENT_SECRET</code>) to the server&apos;s environment variables and Redeploy; then this button appears.</p>
            )}
          </div>
        )}
      </Card>

      {connected && (
        <Card className="mb-4 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">Backup health</h2>
            <div className="flex flex-wrap gap-2">
              <form action={restoreTestNow}><Button variant="secondary">Run restore test now</Button></form>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a file download, not a page */}
              {key && <a href="/api/backup/recovery-key" className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm hover:bg-canvas">Download key file</a>}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {([
              ["Newest restorable copy", lastOk ? `${formatDistanceToNowStrict(lastOk.startedAt)} ago` : "none yet", fresh ? `on time · every ${every} h` : lastOk ? `late · should be every ${every} h` : "press Back up now", fresh],
              ["Encrypted", key ? "Yes · AES-256" : "No", key ? `key ${keyId(key)} · ${keyAge != null ? `changed ${keyAge} day(s) ago` : "from the Google client secret"}` : "set the Google client secret", !!key],
              ["Restore test", test ? (test.ok ? "Passed" : "Failed") : "Not run yet", test ? (test.ok ? `${formatDistanceToNowStrict(new Date(test.at))} ago · ${test.tables} tables, ${test.rows?.toLocaleString()} rows read back` : (test.error ?? "")) : "runs every week by itself", !!test?.ok],
              ["Copies", `${local.length ? 3 : 2} places`, `Google Drive (encrypted) · ${local.length} on the server · files live-copied to Drive`, local.length > 0],
            ] as const).map(([label, value, sub, good]) => (
              <div key={label} className={`rounded-xl border p-3 ${good ? "border-emerald-200 bg-emerald-50/50" : "border-amber-200 bg-amber-50/60"}`}>
                <p className="flex items-center gap-1.5 text-xs text-muted">{good ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <XCircle className="size-3.5 text-amber-600" />}{label}</p>
                <p className="mt-1 font-semibold">{value}</p>
                <p className="text-xs text-muted">{sub}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Keep the recovery key somewhere safe outside AMS (e.g. a password manager). With it, and the files in Google Drive, everything can be restored even if this server is lost.</p>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 font-medium">Settings</h2>
          <ActionForm action={saveBackupSettings} className="space-y-4">
            {!onServer && (
              <details className="rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-sm text-muted">Advanced: enter the Google keys here instead of on the server</summary>
                <div className="mt-3 space-y-3">
                  <Field label="Google OAuth client ID"><input name="clientId" defaultValue={c.clientId ?? ""} className="input font-mono text-xs" placeholder="1234-abc.apps.googleusercontent.com" /></Field>
                  <Field label="Google OAuth client secret" hint={c.clientSecret ? "Saved — leave empty to keep it." : undefined}><input name="clientSecret" type="password" autoComplete="off" className="input" placeholder={c.clientSecret ? "••••••••" : ""} /></Field>
                </div>
              </details>
            )}
            <Field label="Back up the database every"><select name="everyHours" defaultValue={every} className="input w-40">{[4, 6, 12, 24].map((h) => <option key={h} value={h}>{h} hours</option>)}</select></Field>
            <Field label="Keep a daily copy for (days)" hint="Plus every backup from the last 2 days, a weekly copy for 12 weeks and a monthly copy for a year."><input name="keepDays" type="number" min={7} max={365} defaultValue={c.keepDays} className="input w-32" /></Field>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="includeFiles" defaultChecked={c.includeFiles} className="mt-1" />
              <span>Also back up uploaded files (photos, CNICs, documents, recordings). Uses more Drive space.</span></label>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Card>
        {onServer ? (
          <Card className="p-5 text-sm"><h2 className="mb-2 font-medium">How it works</h2><ul className="list-disc space-y-1 pl-5 text-muted"><li>Google keys come from the server (G_CLIENT_ID / G_CLIENT_SECRET): nothing to type here. Sign in once; the connection stays across redeploys.</li><li>Every {every} hours AMS saves a dated folder in “AMS backups” with one encrypted file per app ({BACKUP_GROUPS.map((g) => g.label).join(", ")}) and a manifest of every table&apos;s row count{c.includeFiles ? "; uploaded files once a day" : ""}.</li><li>Each file is checked against Google&apos;s fingerprint after upload, and once a week AMS downloads the newest backup and reads every table back (restore test).</li><li>Old backups are thinned out: all from the last 2 days, then daily, weekly and monthly copies.</li><li>To use a different Google account, Disconnect and sign in again.</li></ul></Card>
        ) : (
          <Card className="p-5 text-sm">
          <h2 className="mb-3 font-medium">One-time setup for the developer (10 minutes, never again)</h2>
          <ol className="list-decimal space-y-2 pl-5 text-muted">
            <li>Open <span className="font-medium text-ink">console.cloud.google.com</span> with the Google account that should hold the backups and create a project (e.g. “AMS Backup”).</li>
            <li><span className="font-medium text-ink">APIs &amp; Services → Library</span>: enable <span className="font-medium text-ink">Google Drive API</span>.</li>
            <li><span className="font-medium text-ink">OAuth consent screen</span>: External, app name “AMS Backup”, your email. Then press <span className="font-medium text-ink">Publish app</span> (otherwise Google stops backups after 7 days).</li>
            <li><span className="font-medium text-ink">Credentials → Create credentials → OAuth client ID</span>, type <span className="font-medium text-ink">Web application</span>, and add this redirect URI:
              <input readOnly value={redirectUri()} aria-label="Redirect URI" className="input mt-1 h-8 w-full font-mono text-xs" /></li>
            <li>In hPanel → your Node.js app → <span className="font-medium text-ink">Environment variables</span>, add <code className="text-ink">G_CLIENT_ID</code> and <code className="text-ink">G_CLIENT_SECRET</code>, then Redeploy. From then on this page is just “Sign in with Google”.</li>
            <li>Add a daily cron in hPanel: <code className="break-all text-xs text-ink">/api/cron/backup?key=YOUR_CRON_SECRET</code> (the daily job also backs up as a fallback).</li>
          </ol>
          <p className="mt-3 text-xs text-muted">AMS can only see the files it creates in your Drive, nothing else.</p>
        </Card>
        )}
      </div>

      <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-muted">Extra protection</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="font-medium">Second copy outside Google {offKeys ? <Badge tone="green">On</Badge> : <Badge tone="neutral">Off</Badge>}</h3>
          <p className="mb-3 mt-1 text-xs text-muted">Every backup is also copied to your own Cloudflare R2 (or any S3) storage. In Cloudflare, turn on a <b>Bucket lock rule of 30 days</b> so nobody — not even someone with your password — can delete or change a backup for 30 days. {safety.offsiteLast ? <>Last copy: {format(new Date(safety.offsiteLast.at), "d MMM, h:mm a")} {safety.offsiteLast.ok ? "✓" : `failed — ${safety.offsiteLast.error}`}</> : null}</p>
          {offKeys?.fromServer ? <p className="text-xs text-muted">Set on the server (R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).</p> : (
            <ActionForm action={saveSafetySettings} review={false} className="space-y-2 text-sm">
              <input type="hidden" name="deadmanUrl" value={safety.deadmanUrl ?? ""} />
              <input name="endpoint" defaultValue={safety.offsite?.endpoint ?? ""} placeholder="https://<account-id>.r2.cloudflarestorage.com" className="input h-9 w-full" aria-label="Storage address" />
              <div className="flex gap-2"><input name="bucket" defaultValue={safety.offsite?.bucket ?? ""} placeholder="Bucket name" className="input h-9 flex-1" aria-label="Bucket" /><input name="region" defaultValue={safety.offsite?.region ?? "auto"} className="input h-9 w-24" aria-label="Region" /></div>
              <input name="accessKeyId" defaultValue={safety.offsite?.accessKeyId ?? ""} placeholder="Access key ID" className="input h-9 w-full" aria-label="Access key ID" />
              <input name="secret" type="password" autoComplete="new-password" placeholder={safety.offsite?.secretSealed ? "Secret access key (saved — leave empty to keep)" : "Secret access key"} className="input h-9 w-full" aria-label="Secret access key" />
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="offsiteOn" defaultChecked={safety.offsite?.on !== false} className="accent-navy-900" /> Copy every backup there</label>
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
          )}
        </Card>
        <Card className="p-5">
          <h3 className="font-medium">Alarm if backups stop {safety.deadmanUrl ? <Badge tone="green">On</Badge> : <Badge tone="neutral">Off</Badge>}</h3>
          <p className="mb-3 mt-1 text-xs text-muted">Make a free check at <b>healthchecks.io</b> (period 2 hours, grace 6 hours) and paste its ping link. AMS pings it after every good backup; if the pings stop — even because AMS itself is down — healthchecks.io emails you.</p>
          <ActionForm action={saveSafetySettings} review={false} className="space-y-2 text-sm">
            {safety.offsite && <><input type="hidden" name="endpoint" value={safety.offsite.endpoint} /><input type="hidden" name="bucket" value={safety.offsite.bucket} /><input type="hidden" name="region" value={safety.offsite.region ?? "auto"} /><input type="hidden" name="accessKeyId" value={safety.offsite.accessKeyId} />{safety.offsite.on !== false && <input type="hidden" name="offsiteOn" value="on" />}</>}
            <input name="deadmanUrl" defaultValue={safety.deadmanUrl ?? ""} placeholder="https://hc-ping.com/…" className="input h-9 w-full" aria-label="Alarm link" />
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
          <ActionForm action={testSafety} review={false} className="mt-2"><SubmitButton variant="secondary" pendingText="Testing…">Test second copy &amp; alarm</SubmitButton></ActionForm>
        </Card>
        <Card className="p-5">
          <h3 className="font-medium">Recovery key {safety.recovery ? <Badge tone="green">Set · {safety.recovery.fp}</Badge> : <Badge tone="amber">Not made yet</Badge>}</h3>
          <p className="mb-3 mt-1 text-xs text-muted">Backups are locked with a key made from the Google secret. If that secret is ever changed or deleted, old backups can&apos;t be opened. The recovery key is a second key you print and keep offline: it opens every backup made after it was created. AMS keeps only its public half and checks every week that new backups are locked to it.</p>
          <ActionForm action={createRecoveryKey} review={false}><SubmitButton variant={safety.recovery ? "secondary" : "primary"} pendingText="Making…">{safety.recovery ? "Make a new recovery key" : "Make my recovery key"}</SubmitButton></ActionForm>
          {safety.recovery && (
            <ActionForm action={checkRecoveryKey} review={false} className="mt-3 flex flex-wrap gap-2">
              <input name="recoveryKey" autoComplete="off" placeholder="AMS-RK1-… (test your printed key)" className="input h-9 min-w-0 flex-1 font-mono text-xs" aria-label="Recovery key" />
              <SubmitButton variant="secondary" pendingText="Checking…">Test it</SubmitButton>
            </ActionForm>
          )}
        </Card>
        <Card className="p-5 text-sm">
          <h3 className="font-medium">Also protecting you</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted">
            <li><b>Undo bar</b> for 30 minutes after anyone deletes several records at once.</li>
            <li><b>Safety copy</b> of the app (Finance, Calls, CRM) taken automatically right before imports, bulk deletes and merges — listed below.</li>
            <li><b>Alarm</b> by email when finance entries, leads, numbers, contacts, deals, staff or activities drop by more than 5% within 10 minutes.</li>
            <li>Only a Super Admin can delete more than 50 important records at once.</li>
            <li>Backups every 2 hours from 10 am to 8 pm; monthly copies for 12 months; the newest of each year kept for good.</li>
            <li>Monthly <b>Excel copies</b> of Finance, Leads and Staff in “AMS backups / Monthly Excel” — open them without AMS.</li>
            <li><b>Change log</b>: every edit to finance entries, leads and bulk number changes keeps the old values — undo it in <Link href="/settings/changes" className="font-medium text-navy-700 underline">Settings → Change log</Link>.</li>
          </ul>
        </Card>
      </div>

      <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-muted">Safety copies (taken before risky actions)</h2>
      <Card className="overflow-hidden">
        {snaps.length === 0 ? <EmptyState title="No safety copies yet" description="AMS takes one automatically before imports, bulk deletes and merges." /> : (
          <ul className="divide-y divide-line">
            {snaps.map((n) => (
              <li key={n.name} className="px-4 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{format(n.at, "EEE d MMM, h:mm a")}</span><Badge tone="neutral">{SNAPSHOT_MODELS[n.app]?.label ?? n.app}</Badge><span className="text-xs text-muted">before: {n.reason} · {mb(n.size)}</span></div>
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs font-medium text-navy-700">Restore missing records from this copy…</summary>
                  <ActionForm action={restoreFromSafety} review={false} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-canvas/60 p-3">
                    <input type="hidden" name="name" value={n.name} />
                    {opPick}
                    <SubmitButton pendingText="Working…">Go</SubmitButton>
                    {n.app === "finance" && finFilters}
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-muted">How to restore (runbook)</h2>
      <Card className="p-5 text-sm">
        <ol className="list-decimal space-y-1.5 pl-5 text-muted">
          <li><b className="text-ink">Something was deleted a moment ago:</b> press <b>Undo</b> on the bar at the bottom of the screen, or Settings → Recycle bin → <b>Restore all</b> on that line.</li>
          <li><b className="text-ink">Deleted earlier today / wrong import:</b> Safety copies above → the copy taken before it → Preview → Restore now.</li>
          <li><b className="text-ink">Wrong edits (categories, stages…):</b> Settings → Change log → Undo, or “Undo everything this person did today”.</li>
          <li><b className="text-ink">Older loss:</b> Recent backups below → pick one from before the loss → choose the app → Preview → Restore now. Only missing records are added.</li>
          <li><b className="text-ink">Google secret lost:</b> same as 4, opening “Use the printed recovery key”.</li>
          <li><b className="text-ink">Google Drive lost:</b> the same backup folders are in the second copy (Cloudflare R2). Download one, then a developer runs <code className="rounded bg-canvas px-1">npx tsx scripts/restore-backup.ts</code> on it.</li>
          <li><b className="text-ink">Whole server lost:</b> Hostinger&apos;s own daily backup (hPanel → Backups) brings back the site and database; then step 4 for anything newer.</li>
          <li><b className="text-ink">Practice:</b> on the test site, Settings → Test site → <b>Restore rehearsal</b> rebuilds AMS from the newest backup and times it. AMS runs it there every 3 months.</li>
        </ol>
      </Card>

      <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-muted">Recent backups</h2>
      <Card className="overflow-hidden">
        {runs.length === 0 ? <EmptyState title="No backups yet" /> : (
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <Badge tone={r.status === "ok" ? "green" : r.status === "failed" ? "red" : "amber"}>{r.status === "ok" ? "Saved" : r.status === "failed" ? "Failed" : "Running"}</Badge>
                <span className="font-medium">{format(r.startedAt, "EEE d MMM yyyy, h:mm a")}</span>
                <span className="text-xs text-muted">{r.trigger === "manual" ? "by hand" : "daily"} · {formatDistanceToNowStrict(r.startedAt, { addSuffix: true })}</span>
                <span className="flex-1" />
                {r.status === "ok" && <span className="text-xs text-muted">{mb(r.sizeBytes)}</span>}
                {(() => {
                  // Rows compared with the backup before it: a drop in leads, payslips, punches… is shown in red.
                  const i = runs.indexOf(r); const prev = runs.slice(i + 1).find((x) => x.status === "ok" && x.counts);
                  if (r.status !== "ok" || !r.counts) return null;
                  const now = JSON.parse(r.counts) as Record<string, number>;
                  const drops = prev?.counts ? shrinkage(JSON.parse(prev.counts) as Record<string, number>, now) : [];
                  const total = Object.values(now).reduce((t, n) => t + n, 0);
                  return <details className="w-full text-xs"><summary className={drops.length ? "cursor-pointer font-medium text-red-700" : "cursor-pointer text-muted"}>{drops.length ? `⚠ Rows dropped since the backup before: ${drops.map((d) => `${d.label} −${d.lost.toLocaleString()}`).join(", ")}` : `${total.toLocaleString()} rows · nothing important dropped`}</summary>
                    <div className="mt-1 grid grid-cols-2 gap-x-6 gap-y-0.5 rounded-lg bg-canvas/60 p-2 sm:grid-cols-4">{Object.entries(now).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]).slice(0, 40).map(([m, n]) => { const p = prev?.counts ? (JSON.parse(prev.counts) as Record<string, number>)[m] ?? 0 : null; const d = p == null ? 0 : n - p; return <span key={m} className="flex justify-between gap-2"><span className="truncate text-muted">{m}</span><span className={d < 0 ? "tabular-nums text-red-700" : "tabular-nums"}>{n.toLocaleString()}{d ? ` (${d > 0 ? "+" : ""}${d})` : ""}</span></span>; })}</div>
                  </details>;
                })()}
                {r.status === "ok" && r.fileName?.startsWith("folder:") && <span className="flex flex-wrap gap-1">{r.fileName.slice(7).split(",").map((k) => <span key={k} className="rounded bg-canvas px-1.5 py-0.5 text-[11px] text-muted">{BACKUP_GROUPS.find((g) => g.key === k)?.label ?? "Files"}</span>)}</span>}
                {r.status === "ok" && r.driveFileId && <a href={r.fileName?.startsWith("folder:") ? `https://drive.google.com/drive/folders/${r.driveFileId}` : `https://drive.google.com/file/d/${r.driveFileId}/view`} target="_blank" rel="noreferrer" className="text-xs font-medium text-navy-900 hover:underline">Open in Drive</a>}
                {r.error && <span className="w-full text-xs text-red-600">{r.error}</span>}
                {r.status === "ok" && r.fileName?.startsWith("folder:") && (
                  <details className="w-full">
                    <summary className="cursor-pointer text-xs font-medium text-navy-700">Restore missing records from this backup…</summary>
                    <ActionForm action={restoreFromBackup} review={false} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-canvas/60 p-3">
                      <input type="hidden" name="runId" value={r.id} />
                      <select name="group" required defaultValue="" className="input h-9 w-48" aria-label="App"><option value="">Choose app…</option>{BACKUP_GROUPS.filter((g) => r.fileName!.slice(7).split(",").includes(g.key)).map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
                      {opPick}
                      <SubmitButton pendingText="Working… (can take a minute)">Go</SubmitButton>
                      {finFilters}
                      <details className="w-full text-xs"><summary className="cursor-pointer text-muted">Google secret lost? Use the printed recovery key…</summary><input name="recoveryKey" autoComplete="off" placeholder="AMS-RK1-…" className="input mt-2 h-9 w-full font-mono" /></details>
                      <span className="w-full text-xs text-muted">Adds back every record of that app that is in this backup but missing in AMS now (e.g. deleted entries). Nothing in AMS is changed or removed. Preview shows how many (finance by holder and month) before anything is written.</span>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
