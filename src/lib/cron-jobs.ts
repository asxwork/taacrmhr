// The scheduled jobs, callable from their cron links and from the keep-awake ping (runDueJobs), so reminders,
// backups and machine syncs keep running even when a cron link in hPanel stops working.
import { addDays, format, startOfDay, subDays } from "date-fns";
import { db } from "./db";
import { notify } from "./notify";
import { hrApproverIds } from "./approvals";
import { loadAttendance } from "./attendance";
import { applyDueRevisions } from "./compensation";
import { renderTemplate } from "./notify-templates";
import { perfSettings } from "./performance-settings";
import { purgeOldRecordings } from "./softphone";
import { syncAllPullMachines } from "./attendance-machine";
import { sendMorningSummaries } from "./morning";
import { sendDocumentReminders } from "./doc-reminders";
import { sendWeeklyEmail } from "./weekly";
import { releaseExpiredHolds } from "./unit-holds";
import { beat } from "./heartbeat";


/** The daily job: reminders, summaries, wishes, HR heads-ups, finance alerts, weekly email. */
export async function runDaily(forceWeekly = false) {
  const today = startOfDay(new Date());
  const yesterday = subDays(today, 1);
  // Recycle bin: copies older than 90 days are forgotten (the Drive backups go further back).
  await (async () => { const { purgeRecycle } = await import("./recycle"); await purgeRecycle(db); })().catch(() => {});
  await (async () => { const { purgeChangeLog } = await import("./change-log"); await purgeChangeLog(db); })().catch(() => {});
  // Messenger team groups follow HR (joiners added, leavers taken out) once they've been set up.
  await (async () => { const { disabledFeatures } = await import("./features"); if ((await disabledFeatures()).has("chat-teams")) return; if (!(await db.chatThread.count({ where: { autoKey: { not: null } } }))) return; const { syncTeamGroups } = await import("./chat"); await syncTeamGroups(); })().catch(() => {});
  // Leads added or changed yesterday (imports, Bitrix sync, edits): budget / area / property type read from source info.
  await (async () => { const { fillLeadRequirements } = await import("./lead-requirement-fill"); await fillLeadRequirements({ since: subDays(today, 2) }); })().catch(() => {});
  // Leave cover: leads go back to agents whose leave ended (only when "Leads: leave cover" is switched on).
  await (async () => { const { returnFinishedCovers } = await import("./lead-cover"); await returnFinishedCovers(); })().catch(() => {});

  // HR: yesterday's overtime becomes requests for HR to accept (Policy Planner → Overtime needs HR's OK).
  await (await import("./overtime-auto")).createOvertimeRequests(yesterday).catch((e) => console.error("Overtime requests failed:", e));

  // CRM: yesterday's daily leads report, to Super Admins and company-wide report viewers (a short line + the link).
  await (async () => {
    if ((await (await import("./features")).disabledFeatures()).has("crm-dailyreport")) return;
    const { dailyLeadsReport, yesterdayPk } = await import("./daily-leads-report");
    const r = await dailyLeadsReport({}, yesterdayPk());
    if (!r.total) return;
    { const sales = await (await import("./sales-people")).salesPeopleIds(); r.agents = r.agents.filter((a) => a.id === "none" || sales.has(a.id)); }
    const to = await db.user.findMany({ where: { active: true, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { permissions: { some: { module: "reports.crm", action: "view", scope: "all" } } } } } }] }, select: { id: true } });
    for (const u of to) await notify(u.id, `Yesterday: ${r.total} leads, ${r.contacted} contacted, ${r.stillNew} still New Request`, { body: r.agents.slice(0, 6).map((a) => `${a.name}: ${a.assigned} (${a.stillNew} not attended)`).join("\n"), link: "/reports/daily" }).catch(() => {});
  })().catch((e) => console.error("Daily leads report failed:", e));
  // Deals: down payments and instalments due; inventory: listings not updated in 30 days.
  await (await import("./ceo-briefing")).sendCeoBriefing().catch((e) => console.error("CEO briefing failed:", e));
  await (await import("./workflows")).runTimedWorkflows().catch((e) => console.error("Timed workflows failed:", e));
  await (await import("./leak-guard")).pruneLeakEvents().catch((e) => console.error("Leak guard clean-up failed:", e));
  await (await import("./perf-log")).prunePerf().catch((e) => console.error("Speed log clean-up failed:", e));
  await (await import("./deal-reminders")).runDealReminders().catch((e) => console.error("Deal reminders failed:", e));
  // Morning: each sales agent's plan for the day.
  await (await import("./day-summary")).sendMorningPlans().catch((e) => console.error("Morning plans failed:", e));
  // Area assignment: Super Admins are told when leads are waiting for their approval.
  await (async () => {
    if ((await (await import("./features")).disabledFeatures()).has("crm-areaassign")) return;
    const n = (await (await import("./area-assign")).areaSuggestions()).length;
    if (!n) return;
    for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) await notify(a.id, `${n} lead${n === 1 ? "" : "s"} could go to the agent who knows the area`, { body: "Approve or skip them.", link: "/crm/area-assign" }).catch(() => {});
  })().catch((e) => console.error("Area suggestions failed:", e));
  // 1st of the month: each sales agent and their manager get last month's scorecard PDF.
  await (async () => {
    if (new Date(Date.now() + 5 * 3_600_000).getUTCDate() !== 1) return;
    if ((await (await import("./features")).disabledFeatures()).has("crm-scorecard")) return;
    const sales = await (await import("./sales-people")).salesPeopleIds();
    const people = await db.user.findMany({ where: { id: { in: [...sales] }, active: true }, select: { id: true, name: true, managerId: true } });
    for (const p of people) {
      const link = `/api/reports/scorecard?agent=${p.id}`;
      await notify(p.id, "Your scorecard for last month is ready", { body: "Leads, calls, visits, deals and commission on one page.", link }).catch(() => {});
      if (p.managerId) await notify(p.managerId, `${p.name}'s scorecard for last month`, { body: "One page: leads, speed, follow-ups, deals and commission.", link }).catch(() => {});
    }
  })().catch((e) => console.error("Scorecards failed:", e));
  // Scheduled reports (Settings → Scheduled reports): daily ones, Mondays the weekly ones, the 1st the monthly ones.
  await (await import("./scheduled-reports")).runScheduledReports().catch((e) => console.error("Scheduled reports failed:", e));
  // Zameen: the saved owners sheet applied again; a heads-up when nothing synced for 36 hours.
  await (await import("./zameen")).zameenDaily().catch((e) => console.error("Zameen daily failed:", e));
  // Deleted leads older than 30 days leave the Trash for good.
  await (await import("./lead-trash")).purgeTrash().catch((e) => console.error("Trash purge failed:", e));
  // Deleted files older than 30 days leave the recycle bin.
  await (await import("./file-safety")).purgeFileTrash().catch((e) => console.error("File bin purge failed:", e));
  // 0. Approved salary revisions whose effective date has arrived.
  await applyDueRevisions();
  const employees = await db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, userId: true, fullName: true, probationEnd: true, status: true } });

  // 1. Forgot to check out yesterday.
  const att = await loadAttendance(employees.map((e) => e.id), yesterday, yesterday);
  let missing = 0;
  for (const e of employees) {
    if (att.get(e.id)?.[0]?.status === "missing" && e.userId) {
      await notify(e.userId, `No check-out recorded for ${format(yesterday, "EEE d MMM")}`, { body: "Request a correction if you forgot to punch out.", link: `/me/attendance?correct=${format(yesterday, "yyyy-MM-dd")}` });
      missing++;
    }
  }

  // 1b. Probation ends by itself on its end date (Settings → HR → Probation).
  await (await import("./hr-probation")).autoEndProbation().catch((e) => console.error("Probation auto-end failed:", e));

  // 2. HR heads-up: probations ending in 7 days, documents/CNICs expiring in 30 days.
  const inWeek = addDays(today, (await perfSettings()).probationReminderDays); // Assessment → Settings → Performance
  const probation = employees.filter((e) => e.status === "probation" && e.probationEnd && e.probationEnd >= today && e.probationEnd <= inWeek);
  const expiring = await db.employeeDocument.count({ where: { expiresAt: { gte: today, lte: addDays(today, 30) }, employee: { status: { not: "left" } } } });
  if (probation.length || expiring) {
    const body = [probation.length && `Probation ending soon: ${probation.map((p) => p.fullName).join(", ")}`, expiring && `${expiring} document(s) expire within 30 days`].filter(Boolean).join("\n");
    for (const id of await hrApproverIds()) await notify(id, "HR reminders", { body, link: "/hr/employees?tab=documents", email: true });
  }

  // 3. Birthday and work-anniversary wishes (wording in System Settings → Templates → Notification).
  const people = await db.employee.findMany({ where: { status: { not: "left" }, userId: { not: null } }, select: { userId: true, fullName: true, firstName: true, dob: true, joiningDate: true } });
  const company = (await db.setting.findUnique({ where: { key: "company.name" } }))?.value || "The Advisor Associates";
  const same = (d: Date) => d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  let wishes = 0;
  for (const p of people) {
    const vars = { first_name: p.firstName ?? p.fullName.split(" ")[0]!, name: p.fullName, company, years: today.getFullYear() - p.joiningDate.getFullYear() };
    if (p.dob && same(p.dob)) { const m = await renderTemplate("birthday", vars); await notify(p.userId, m.title, { body: m.body, link: "/hr" }); wishes++; }
    if (vars.years > 0 && same(p.joiningDate)) { const m = await renderTemplate("anniversary", vars); await notify(p.userId, m.title, { body: m.body, link: "/me" }); wishes++; }
  }

  // 4. Call recordings past the retention period (Calls → Phone system).
  const recordingsPurged = await purgeOldRecordings();

  // 5. Attendance machines AMS connects to directly (also synced more often by /api/cron/machines).
  await syncAllPullMachines().catch(() => []);

  // 6. CRM morning summary for everyone with the permission (Settings → Features → Morning summary).
  const summaries = await sendMorningSummaries().catch(() => 0);
  // One summary email per person (their leads, call reports, everything since yesterday) instead of many emails.
  const digests = await (await import("@/lib/daily-digest")).sendDailyDigests().catch(() => 0);
  void digests;

  // 7. Remind employees before their own CNIC / passport / licence / documents expire.
  const docReminders = await sendDocumentReminders().catch(() => 0);

  // 7b. Finance: monthly bills due within 3 days.
  const bills = await (await import("@/lib/finance")).sendBillReminders().catch(() => 0);
  await (await import("@/lib/finance")).checkBudgetPace().catch(() => 0);
  const leadRules = await (await import("@/lib/lead-rules")).runTimedLeadRules().catch(() => 0);
  const invoices = await (await import("@/lib/invoices")).runInvoiceAutomations().catch(() => null);
  const financeAlerts = await (await import("@/lib/finance-reports")).sendFinanceAlerts().catch(() => 0);
  const financeWeekly = await (await import("@/lib/finance-weekly")).sendFinanceWeekly(forceWeekly).catch(() => 0);

  // 8. Mondays: the boss weekly email (add &weekly=1 to send it today).
  // Scheduled attendance reports (HR → Attendance → Reports → saved presets).
  await (await import("@/lib/attendance-schedule")).sendDueAttReports().catch(() => 0);
  const weekly = await sendWeeklyEmail(forceWeekly).catch(() => 0);
  // Mondays: who keeps coming late (e.g. "late 4 Mondays in a row"), to HR and Super Admins.
  await (await import("@/lib/late-patterns")).sendLatePatterns(forceWeekly).catch(() => 0);

  // 9. Google Drive backup is started by the caller after this (it can take minutes).

  // 9b. Manual unit holds past their end date go back to available.
  const holdsReleased = await releaseExpiredHolds().catch(() => 0);

  await beat("daily");
  return { ok: true, summaries, docReminders, weekly, bills, financeWeekly, financeAlerts, invoices, leadRules, holdsReleased, missingCheckouts: missing, probationEnding: probation.length, expiringDocuments: expiring, wishes, recordingsPurged };
}

/** The frequent job: punches from attendance machines, lead automation timers, end-of-shift call reports. */
export async function runMachines() {
  const machines = await syncAllPullMachines();
  const leadRules = await (await import("./lead-rules")).runTimedLeadRules().catch(() => 0);
  const callReports = await (await import("./call-daily")).sendDueCallReports().catch(() => 0);
  // Leads and deals take the branch of the person they're with.
  await (await import("./crm")).syncOwnerBranches().catch(() => 0);
  await beat("machines");
  return { ok: true, machines, leadRules, callReports };
}

const g = globalThis as unknown as { __cronRunning?: Record<string, boolean> };
const running = (g.__cronRunning ??= {});
async function once(key: string, fn: () => Promise<unknown>) {
  if (running[key]) return;
  running[key] = true;
  try { await fn(); } catch (e) { console.error(`Scheduled job ${key} failed:`, e); await beat(key, false, (e as Error).message).catch(() => {}); } finally { running[key] = false; }
}

/**
 * Called by the keep-awake ping (every few minutes): runs whatever is due. Machines every 10 minutes; the daily job
 * once a day after 7 am Pakistan time; backups at night (from 2 am) when due. Each also still has its own cron link.
 */
export async function runDueJobs() {
  const rows = await db.setting.findMany({ where: { key: { in: ["cron.daily", "cron.machines"] } } });
  const last = (k: string) => { try { return new Date(JSON.parse(rows.find((r) => r.key === `cron.${k}`)?.value ?? "{}").at ?? 0); } catch { return new Date(0); } };
  const pk = new Date(Date.now() + 5 * 3600_000); // Pakistan time as UTC fields
  const pkDay = pk.toISOString().slice(0, 10), pkHour = pk.getUTCHours();
  if (Date.now() - +last("machines") > 10 * 60_000) await once("machines", runMachines);
  const lastDailyPk = new Date(+last("daily") + 5 * 3600_000).toISOString().slice(0, 10);
  if (lastDailyPk !== pkDay && pkHour >= 7) await once("daily", () => runDaily());
  // Evening: each team's day to their manager (once a day, after 7 pm).
  if (pkHour >= 19) await once("dayend", async () => { await (await import("./day-summary")).sendDaySummaries(); });
  // 6:30 pm: remind people who worked today to send their daily report.
  if (pkHour * 60 + pk.getUTCMinutes() >= 18 * 60 + 30) await once("workreport", async () => { await (await import("./work-report")).remindWorkReports(); });
  // Saturday 8 pm: the week's daily reports summed up for the Boss.
  if (pk.getUTCDay() === 6 && pkHour >= 20) await once("workreportweek", async () => { await (await import("./work-report")).sendWeeklyReportDigest(); });
  // Data safety: new uploads copied to Google Drive every 15 minutes; a database copy on the server once a day.
  const fs = await db.setting.findUnique({ where: { key: "filesync.status" } });
  let fsAt = 0; try { fsAt = fs ? +new Date(JSON.parse(fs.value).at) : 0; } catch {}
  if (Date.now() - fsAt > 15 * 60_000) await once("filesync", async () => { await (await import("./file-safety")).syncFileCopies(); });
  await once("localdb", async () => { await (await import("./file-safety")).localSnapshotIfDue(); });
  // System health: hourly sample (memory, disk, database) and an instant alert to Super Admins when it turns red.
  await once("health", async () => { const h = await import("./health-plus"); await h.recordHealthSample(); await h.redAlert(); });
  // Calls: tell supervisors when an agent has made no call for a while during calling hours.
  await once("callidle", async () => { await (await import("./call-idle")).checkIdleCallers(); });
  // Alarm when important records suddenly drop (checked every 10 minutes).
  await once("datadrops", async () => { await (await import("./data-safety")).checkDataDrops(); });
  // Test site: a full restore rehearsal from the newest backup every 3 months.
  if ((await import("./test-site")).isTestSite()) await once("rehearsal", async () => { await (await import("./test-site-copy")).rehearsalIfDue(); });
  if (pkHour >= 2) await once("backup", async () => {
    const { backupIfDue, restoreTestIfDue, rotateBackupKeyIfDue } = await import("./backup");
    // Every 90 days: a fresh encryption key for new backups (old ones still open), and the Super Admins are told.
    const rotated = await rotateBackupKeyIfDue().catch(() => null);
    if (rotated) { const { notify } = await import("./notify"); for (const a of await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } })) await notify(a.id, "🔐 Backup key changed (every 90 days)", { body: `New key ${rotated}. Older backups still open. Please download the key file again from Settings → Backup and test your printed recovery key there.`, link: "/settings/backup", email: true, priority: "urgent" }).catch(() => {}); }
    // Every few hours (Settings → Backup), then the weekly restore test at night.
    await backupIfDue();
    if (pkHour < 7) await restoreTestIfDue();
    // Monthly Excel copies (Finance, Leads, Staff) anyone can open without AMS.
    await (await import("./data-safety")).monthlyExcelIfDue().catch((e) => console.error("[monthly excel]", e));
    const off = await (await import("./features")).disabledFeatures();
    if (!off.has("crm-bitrix-backup") && !off.has("app-crm")) await (await import("./bitrix-backup")).bitrixBackupIfDue();
  });
}
