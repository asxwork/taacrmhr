// Runs once when the server starts. All dates (attendance days, task due times, payroll months)
// are computed in company local time, so pin the process timezone even if the host runs on UTC.
export async function register() {
  process.env.TZ = process.env.APP_TIMEZONE ?? "Asia/Karachi";
  // Count server starts (System health shows restarts in the last 24 hours).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { recordStart } = await import("./lib/app-starts");
    void recordStart();
    // Why does the app stop? Each way out is written to the host's log with the memory it was using, and memory is
    // noted every 10 minutes: a stop with no line at all means the host killed it outright (usually memory).
    const mem = () => `${Math.round(process.memoryUsage().rss / 1048576)} MB, up ${Math.round(process.uptime() / 60)} min`;
    console.log(`[ams] started · ${mem()}`);
    for (const sig of ["SIGTERM", "SIGINT"] as const) process.once(sig, () => console.log(`[ams] stopped by ${sig} · ${mem()}`));
    process.on("uncaughtException", (e) => console.error(`[ams] uncaught error (kept running) · ${mem()} · ${e?.stack ?? e}`));
    process.on("unhandledRejection", (e) => console.error(`[ams] unhandled promise · ${mem()} · ${(e as Error)?.stack ?? e}`));
    process.once("exit", (code) => console.log(`[ams] exit code ${code} · ${mem()}`));
    setInterval(() => console.log(`[ams] memory · ${mem()}`), 10 * 60_000).unref();
    // The host stops the app after 5 minutes without a visit ("lsnode: no request in 300 seconds") and the next click
    // waits for a cold start. A tiny visit to itself through the public address every 4 minutes keeps it awake.
    if (process.env.NODE_ENV === "production" && process.env.APP_URL?.startsWith("https://")) {
      const url = `${process.env.APP_URL.replace(/\/+$/, "")}/api/version`;
      setInterval(() => void fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => {}), 4 * 60_000).unref();
    }
    // Uploads now live outside the app folder (deploys rebuild it): move over whatever is still in the old one.
    // 2nd rounds now stay inside their campaign: fold older separate "… — 2nd round" campaigns back in.
    void import("./lib/calls").then((m) => m.mergeSecondRoundCampaigns()).then((n) => { if (n) console.log(`Merged ${n} 2nd-round campaign(s) into their original campaign`); }).catch((e) => console.error("2nd-round merge failed:", e));
    // Finance permissions split per area: each new one starts with what the old one gave (once).
    void import("./lib/lead-stage-plan").then((m) => m.splitOnHold()).then((n) => { if (n >= 0) console.log(`On-hold split: automations now use "Not Contacted" (${n} never-contacted lead(s) moved); On Hold is free`); }).catch((e) => console.error("On-hold split failed:", e));
    void import("./lib/source-info-restore").then((m) => m.restoreCcSourceInfo()).then((n) => { if (n >= 0) console.log(`Source info put back on ${n} calling-team lead(s)`); }).catch((e) => console.error("Source info restore failed:", e));
    void import("./lib/lead-requirement-fill").then((m) => m.fillLeadRequirements()).then((n) => { if (n >= 0) console.log(`Leads: requirement / CSR agent read from source info on ${n} lead(s)`); }).catch((e) => console.error("Lead requirement fill failed:", e));
    void import("./lib/site-visit-source").then((m) => m.backfillSiteVisitSource()).then((n) => { if (n > 0) console.log(`Leads: ${n} site-visit lead(s) given the Site visit source`); }).catch((e) => console.error("Site visit source failed:", e));
    void import("./lib/deal-stages").then((m) => m.migrateDealStages()).then((n) => { if (n) console.log(`Deal stages: ${n} old stage(s) kept for review`); }).catch((e) => console.error("Deal stage update failed:", e));
    void import("./lib/perm-migrate").then((m) => m.hrManagerFinanceOwn()).then((n) => { if (n) console.log("HR Manager: company expense reports, all entries except private holders"); }).catch((e) => console.error("HR Manager finance access failed:", e));
    void import("./lib/perm-migrate").then((m) => m.grantMySpace()).then((n) => { if (n) console.log(`My Space permission given to ${n} role(s)/user(s)`); }).catch((e) => console.error("My Space permission failed:", e));
    void import("./lib/perm-migrate").then((m) => m.hrRolesSeeEveryone()).then((n) => { if (n) console.log(`HR roles: ${n} right(s) widened to the whole company`); }).catch((e) => console.error("HR scope widen failed:", e));
    void import("./lib/perm-migrate").then((m) => m.ensureHrHeadRole()).then((n) => { if (n) console.log("HR Head role created"); }).catch((e) => console.error("HR Head role failed:", e));
    void import("./lib/perm-migrate").then((m) => m.ensureProjectsManagerRole()).then(() => import("./lib/perm-migrate")).then((m) => m.projectsManagerApprove()).then((n) => { if (n) console.log(`Projects Manager: ${n} role(s) can now edit projects without approval`); }).catch((e) => console.error("Projects Manager approve failed:", e));
    void import("./lib/perm-migrate").then((m) => m.ensureProjectsManagerRole()).then((n) => { if (n) console.log("Projects Manager role created"); }).catch((e) => console.error("Projects Manager role failed:", e));
    void import("./lib/perm-migrate").then((m) => m.splitFinancePermissions()).then((n) => { if (n) console.log(`Finance permissions split: ${n} grant(s) copied`); }).catch((e) => console.error("Finance permission split failed:", e));
    void import("./lib/finance").then((m) => m.mergeDuplicateCategories()).then((n) => { if (n) console.log(`Finance: ${n} duplicate categor(ies) merged`); }).catch((e) => console.error("Category merge failed:", e));
    void import("./lib/calls").then((m) => m.renumberBatches()).then((n) => { if (n) console.log(`Calls: ${n} batch(es) renumbered (2nd rounds no longer take a number)`); }).catch((e) => console.error("Batch renumber failed:", e));
    // Then bring back any picture / bill whose file is missing, from the Google Drive backups (a minute after start).
    void import("./lib/upload-safety").then(async (m) => {
      const n = await m.moveOldUploads();
      if (n) console.log(`Moved ${n} upload(s) to the permanent folder`);
      setTimeout(() => void m.autoRestoreMissing().catch((e) => console.error("Auto-restore failed:", e)), 60_000);
    }).catch((e) => console.error("Upload move failed:", e));
  }
}

/** Every unhandled server error (pages, server actions, API routes) goes to the error log. */
export async function onRequestError(err: unknown, request: { path: string; headers?: Record<string, string | string[] | undefined> }) {
  const e = err as Error & { digest?: string };
  if (e?.digest?.startsWith("NEXT_")) return; // redirects / not-found are not errors
  // The import sits inside this check so the edge bundle never includes the database code.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logError } = await import("./lib/errors");
    // Who hit it: the signed-in person from the session cookie (best effort), and their device.
    let userId: string | null = null;
    const h = request.headers ?? {};
    const cookie = String(h.cookie ?? "");
    const token = /(?:^|;\s*)tad_session=([^;]+)/.exec(cookie)?.[1];
    if (token) {
      try {
        const { createHash } = await import("node:crypto");
        const { db } = await import("./lib/db");
        userId = (await db.session.findUnique({ where: { tokenHash: createHash("sha256").update(decodeURIComponent(token)).digest("hex") }, select: { userId: true } }))?.userId ?? null;
      } catch { /* ignore */ }
    }
    const { deviceLabel } = await import("./lib/perf-log");
    await logError({ source: "server", message: e?.message ?? String(err), stack: e?.stack, path: request.path, userId, device: deviceLabel(String(h["user-agent"] ?? "")) });
  }
}
