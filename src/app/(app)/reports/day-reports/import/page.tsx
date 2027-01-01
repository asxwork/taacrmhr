import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { disabledFeatures } from "@/lib/features";
import { pkToday } from "@/lib/work-report";
import { PageHeader } from "@/components/ui";
import { ReportImporter } from "./importer";
import { phoneKey, WA_SENDERS_SETTING } from "@/lib/report-import";

export const metadata = { title: "Import old daily reports" };

/** Super Admin / HR: bring the daily reports people sent in the WhatsApp group into AMS. */
export default async function ImportDayReports() {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) redirect("/no-access");
  const off = await disabledFeatures();
  if (off.has("me-dayreport") || off.has("dayreport-import")) redirect("/reports/day-reports");
  // People who left too: their old reports can still come in.
  const [users, saved] = await Promise.all([
    db.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, active: true, phone: true, employee: { select: { phone: true } } } }),
    db.setting.findUnique({ where: { key: WA_SENDERS_SETTING } }),
  ]);
  // Only the last 10 digits of each number go to the page, to match senders saved as a number in WhatsApp.
  const people = users.map((u) => ({ id: u.id, name: u.name, active: u.active, phones: [phoneKey(u.phone ?? ""), phoneKey(u.employee?.phone ?? "")].filter(Boolean) }));
  let remembered: Record<string, string> = {};
  try { remembered = saved ? JSON.parse(saved.value) : {}; } catch { /* none */ }
  return (
    <>
      <PageHeader title="Import old daily reports" description="Pick the WhatsApp group's chat export, or paste messages. AMS finds each daily report, works out who sent it and for which day, and puts its numbered lines into that person's report. Check the list, then import."
        actions={<Link href="/reports/day-reports" className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm hover:bg-canvas">Back to team reports</Link>} />
      <ReportImporter people={people} today={pkToday()} remembered={remembered} />
    </>
  );
}
