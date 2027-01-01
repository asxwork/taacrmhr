"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { disabledFeatures } from "@/lib/features";
import { templateFor } from "@/lib/work-report";
import { parseReport, toAnswers, WA_SENDERS_SETTING } from "@/lib/report-import";

export type ImportRow = { userId: string; date: string; text: string; sentAt?: string | null; sender?: string };

export type ImportResult = { error?: string; imported?: number; replaced?: number; skipped?: number; problems?: string[] };

/**
 * Super Admin / HR: bring old daily reports (from the WhatsApp group) into AMS, each for a person and a day.
 * The numbered lines go into the person's report template; "Notes", "Plan for tomorrow" and "Blocked by" go into
 * their boxes. A day that already has a report is skipped unless "replace" is ticked.
 */
export async function importOldReports(rows: ImportRow[], replace: boolean): Promise<ImportResult> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) return { error: "Only Super Admin or HR can import reports." };
  const off = await disabledFeatures();
  if (off.has("me-dayreport") || off.has("dayreport-import")) return { error: "Importing daily reports is switched off." };
  if (!Array.isArray(rows) || !rows.length) return { error: "Tick at least one report." };
  if (rows.length > 3000) return { error: "Up to 3,000 reports at a time: pick a shorter date range." };

  const ids = [...new Set(rows.map((r) => String(r.userId)))];
  const people = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const templates = new Map<string, Awaited<ReturnType<typeof templateFor>>>();
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  let imported = 0, replaced = 0, skipped = 0;
  const problems: string[] = [];

  for (const [n, r] of rows.entries()) {
    const date = String(r.date ?? "");
    const name = people.get(String(r.userId));
    if (!name) { problems.push(`Row ${n + 1}: pick who sent it.`); continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < "2015-01-01") { problems.push(`Row ${n + 1} (${name}): the date isn't right.`); continue; }
    const text = String(r.text ?? "").slice(0, 20_000);
    if (!text.trim()) { problems.push(`Row ${n + 1} (${name}): the report is empty.`); continue; }

    if (!templates.has(r.userId)) templates.set(r.userId, await templateFor(r.userId));
    const p = parseReport(text);
    const answers = toAnswers(p.lines, templates.get(r.userId)!.fields).map(({ q, a }) => ({ q, a }));
    // Nothing recognised as numbered lines: keep the whole message as the notes, so nothing is lost.
    const done = (answers.length ? p.notes : p.notes || text).slice(0, 5000);
    const sentAt = r.sentAt && !Number.isNaN(Date.parse(r.sentAt)) ? new Date(r.sentAt) : new Date(`${date}T14:00:00Z`);
    const data = {
      done, tomorrow: p.tomorrow.slice(0, 3000) || null, blockers: p.blockers.slice(0, 2000) || null,
      answers: answers.length ? JSON.stringify(answers) : null, draft: false, source: "import", importedById: user.id, submittedAt: sentAt,
    };
    const existing = await db.workReport.findUnique({ where: { userId_date: { userId: r.userId, date } }, select: { id: true } });
    if (existing && !replace) { skipped++; continue; }
    if (existing) { await db.workReport.update({ where: { id: existing.id }, data }); replaced++; }
    else { await db.workReport.create({ data: { userId: r.userId, date, ...data } }); imported++; }
  }

  // Remember who each WhatsApp sender is for next time.
  const learned: Record<string, string> = {};
  for (const r of rows) { const k = String(r.sender ?? "").trim().toLowerCase().slice(0, 80); if (k && people.has(String(r.userId))) learned[k] = String(r.userId); }
  if (Object.keys(learned).length) {
    const row = await db.setting.findUnique({ where: { key: WA_SENDERS_SETTING } });
    let map: Record<string, string> = {};
    try { map = row ? JSON.parse(row.value) : {}; } catch { /* start again */ }
    const value = JSON.stringify({ ...map, ...learned });
    await db.setting.upsert({ where: { key: WA_SENDERS_SETTING }, update: { value }, create: { key: WA_SENDERS_SETTING, value } });
  }

  if (imported || replaced) {
    await audit(user.id, "create", "workReport", null, `Imported ${imported + replaced} old daily report${imported + replaced === 1 ? "" : "s"} from WhatsApp${replaced ? ` (${replaced} replaced)` : ""}`).catch(() => {});
    revalidatePath("/reports/day-reports"); revalidatePath("/me/report");
  }
  return { imported, replaced, skipped, problems: problems.slice(0, 30) };
}
