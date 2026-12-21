import { redirect } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { requireUser } from "@/lib/auth";
import { isTestSite, testMailTo } from "@/lib/test-site";
import { canCopyLive, copyProgress, lastRehearsal, rehearsalRunning } from "@/lib/test-site-copy";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { Card, PageHeader } from "@/components/ui";
import { startLiveCopy, startRehearsal } from "./actions";

export const metadata = { title: "Test site" };
export const dynamic = "force-dynamic";

/** Settings → Test site: what this copy of AMS is, and the button that copies the live data in. */
export default async function TestSitePage() {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/no-access");
  const test = isTestSite();
  const problem = canCopyLive();
  const p = copyProgress();
  const reh = test ? await lastRehearsal() : null;
  return (
    <>
      <PageHeader eyebrow="Settings" title="Test site" description={test ? "This is the TEST copy of AMS. It runs the newest changes (the dev branch). Nothing you do here touches the real AMS." : "This is the LIVE AMS. The test site is a separate copy, set up on its own address."} />
      {p.state === "running" && <AutoRefresh seconds={3} />}
      <div className="grid max-w-3xl gap-4">
        <Card className="p-5 text-sm">
          <h3 className="mb-3 font-medium">On the test site</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-muted">
            <li>Emails {testMailTo() ? <>all go to <b className="text-ink">{testMailTo()}</b> (subject starts with [TEST])</> : "are not sent (kept in the email log as held)"}.</li>
            <li>Phone notifications and the Google Drive backup are off.</li>
            <li>Photos and files are read from the live folder but never changed; files you add here stay here.</li>
            <li>The data is a copy: copy the live data in again whenever you want a fresh start.</li>
          </ul>
        </Card>
        {test && (
          <Card className="p-5">
            <h3 className="mb-1 font-medium">Copy the live data in</h3>
            <p className="mb-4 text-sm text-muted">Replaces everything on the test site with today&apos;s live data (leads, deals, people, finance, settings, logins). The live site is only read.</p>
            {p.state !== "idle" && (
              <div className="mb-4 rounded-lg bg-canvas p-3 text-sm">
                {p.state === "running" && <>Copying… table {p.doneTables + 1} of {p.tables}{p.table ? ` (${p.table})` : ""} · {p.rows.toLocaleString()} rows so far</>}
                {p.state === "done" && <>Done {p.endedAt ? formatDistanceToNowStrict(new Date(p.endedAt), { addSuffix: true }) : ""}: {p.rows.toLocaleString()} rows in {p.doneTables} tables.</>}
                {p.state === "failed" && <span className="text-red-700">Stopped at {p.table ?? "a table"}: {p.error}</span>}
              </div>
            )}
            {problem ? <p className="text-sm text-red-700">{problem}</p> : (
              <ActionForm action={startLiveCopy} className="flex flex-wrap items-end gap-2">
                <label className="text-sm">Type COPY to confirm<input name="confirm" className="input mt-1 w-40" autoComplete="off" /></label>
                <SubmitButton variant="danger" pendingText="Starting…">Copy live data in</SubmitButton>
              </ActionForm>
            )}
          </Card>
        )}
        {test && (
          <Card className="p-5">
            <h3 className="mb-1 font-medium">Restore rehearsal</h3>
            <p className="mb-3 text-sm text-muted">Practice for a disaster: rebuilds this test site from the newest live backup in Google Drive (the way AMS would be rebuilt if the live server were lost) and records how long it took. Runs here by itself every 3 months.</p>
            {rehearsalRunning() ? <p className="mb-3 text-sm">Running… refresh in a few minutes.</p> : reh && <p className={`mb-3 text-sm ${reh.ok ? "text-emerald-700" : "text-red-700"}`}>{reh.ok ? `Last rehearsal ${formatDistanceToNowStrict(new Date(reh.at), { addSuffix: true })}: ${reh.rows?.toLocaleString()} rows in ${reh.tables} tables restored in ${reh.seconds}s (backup of ${reh.backupAt ? new Date(reh.backupAt).toLocaleString("en-GB", { timeZone: "Asia/Karachi" }) : "?"}).` : `Last rehearsal failed: ${reh.error}`}</p>}
            <ActionForm action={startRehearsal} className="flex flex-wrap items-end gap-2">
              <label className="text-sm">Type RESTORE to confirm<input name="confirm" className="input mt-1 w-40" autoComplete="off" /></label>
              <SubmitButton variant="danger" pendingText="Starting…">Run restore rehearsal</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
