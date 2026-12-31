import Link from "@/components/link";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { teamUserIds } from "@/lib/permissions";
import { dayTimeline, fmtMin, parseJson, pkToday, type ReportAnswer, type ReportFile } from "@/lib/work-report";
import { ReportFilesView } from "@/components/report-attachments";
import { can, isHrAdmin } from "@/lib/permissions";
import { DayTimeline } from "@/components/day-timeline";
import { Card, Drawer, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";

export const metadata = { title: "Team daily reports" };

/** Managers: who sent today's report, what AMS saw each person do (with times), and what they wrote. */
export default async function TeamDayReports({ searchParams }: { searchParams: Promise<{ date?: string; open?: string; show?: string }> }) {
  const user = await requireUser();
  if ((await disabledFeatures()).has("me-dayreport")) redirect("/me/home");
  const sp = await searchParams;
  const today = pkToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  // Super Admin, Boss and HR for the whole company see everyone (HR also imports old reports); others their team.
  const ids = user.isSuperAdmin || user.isBoss || isHrAdmin(user) ? null : (await teamUserIds(user.id)).filter((id) => id !== user.id);
  if (ids && !ids.length) redirect("/me/report");
  const people = await db.user.findMany({ where: { active: true, ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const [reports, days] = await Promise.all([
    db.workReport.findMany({ where: { date, userId: { in: people.map((p) => p.id) } } }),
    Promise.all(people.map((p) => dayTimeline(p.id, date))),
  ]);
  const byUser = new Map(reports.map((r) => [r.userId, r]));
  let rows = people.map((p, i) => ({ ...p, day: days[i], report: byUser.get(p.id) }));
  // Hide people with nothing at all (no punch, no AMS work, no report) unless asked — they're usually off/inactive.
  const quiet = rows.filter((r) => !r.report && !r.day.items.length).length;
  if (sp.show !== "all") rows = rows.filter((r) => r.report || r.day.items.length);
  const sent = rows.filter((r) => r.report && !r.report.draft).length;
  const canImport = user.isSuperAdmin || can(user, "hr.employees", "edit");
  const open = sp.open ? rows.find((r) => r.id === sp.open) ?? null : null;
  const q = (extra: Record<string, string | undefined>) => "?" + new URLSearchParams(Object.entries({ date, show: sp.show, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
  const hm = (d: Date | null) => (d ? format(d, "h:mm a") : "—");

  return (
    <>
      <PageHeader title="Team daily reports" description={`${sent} of ${rows.length} sent a report for ${format(new Date(`${date}T12:00:00`), "EEE d MMM")}. Open anyone to see their day minute by minute.`}
        actions={<form className="flex flex-wrap items-center gap-2">{canImport && <Link href="/reports/day-reports/questions" className="inline-flex h-9 items-center rounded-lg px-3 text-sm text-muted hover:bg-canvas hover:text-ink">Report templates</Link>}{canImport && <Link href="/reports/day-reports/import" className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm hover:bg-canvas">Import old reports</Link>}<input key={date} type="date" name="date" defaultValue={date} max={today} className="input h-9 w-40" aria-label="Day" /><button className="h-9 rounded-lg border border-line px-3 text-sm hover:bg-canvas">Open</button></form>} />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-canvas text-left text-xs text-muted"><tr>
            <th className="px-4 py-2.5 font-medium">Person</th><th className="px-3 font-medium">Report</th><th className="px-3 font-medium">In</th><th className="px-3 font-medium">Out</th>
            <th className="px-3 text-right font-medium">Calls</th><th className="px-3 text-right font-medium">Reached</th><th className="px-3 text-right font-medium">Moved</th><th className="px-3 text-right font-medium">Follow-ups</th><th className="px-3 text-right font-medium">Visits</th><th className="px-3 text-right font-medium">Deals</th><th className="px-3 font-medium">First → last action</th><th className="px-3 font-medium">Longest gap</th>
          </tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => { const t = r.day.totals; return (
              <tr key={r.id} className="hover:bg-canvas/60">
                <td className="px-4 py-2.5"><Link href={q({ open: r.id })} className="font-medium hover:underline">{r.name}</Link></td>
                <td className="px-3">{!r.report ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Not yet</span>
                  : r.report.draft ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700" title="Saved, but not sent yet">Draft {hm(r.report.updatedAt)}</span>
                  : r.report.source === "import" ? <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700" title="Brought in from WhatsApp">Imported</span>
                  : <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Sent {hm(r.report.submittedAt)}</span>}{r.report?.blockers && <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Blocker</span>}</td>
                <td className="px-3 tabular-nums">{hm(t.checkIn)}</td><td className="px-3 tabular-nums">{hm(t.checkOut)}</td>
                {[t.calls, t.reached, t.moved, t.done, t.visits, t.deals].map((n, i) => <td key={i} className={cn("px-3 text-right tabular-nums", !n && "text-muted")}>{n}</td>)}
                <td className="px-3 tabular-nums text-muted">{t.first ? `${hm(t.first)} → ${hm(t.last)}` : "—"}</td>
                <td className="px-3 tabular-nums">{t.longestGap ? <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", t.longestGap >= 180 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700")}>{fmtMin(t.longestGap)}</span> : <span className="text-muted">—</span>}</td>
              </tr>); })}
            {!rows.length && <tr><td colSpan={12} className="px-4 py-10 text-center text-muted">Nobody did anything in AMS this day.</td></tr>}
          </tbody>
        </table>
      </Card>
      {quiet > 0 && sp.show !== "all" && <p className="mt-3 text-xs text-muted">{quiet} people with no activity are hidden. <Link href={q({ show: "all" })} className="underline">Show everyone</Link></p>}
      {open && (
        <Drawer title={`${open.name} · ${format(new Date(`${date}T12:00:00`), "EEEE d MMM")}`} closeHref={q({})}>
          <div className="space-y-6">
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">What they wrote</h3>
              {open.report ? (
                <div className="space-y-3 rounded-xl border border-line p-4 text-sm">
                  <p className="whitespace-pre-line">{open.report.done}</p>
                  {parseJson<ReportAnswer[]>(open.report.answers, []).filter((a) => a.a).map((a) => <p key={a.q}><b>{a.q}</b> {a.a}</p>)}
                  {open.report.tomorrow && <p className="whitespace-pre-line"><b>Tomorrow:</b> {open.report.tomorrow}</p>}
                  {open.report.blockers && <p className="whitespace-pre-line rounded-lg bg-red-50 p-2 text-red-800"><b>Blocker:</b> {open.report.blockers}</p>}
                  <ReportFilesView files={parseJson<ReportFile[]>(open.report.files, [])} />
                  <p className="text-xs text-muted">{open.report.draft ? "Draft: saved, not sent yet. " : open.report.source === "import" ? "Imported from WhatsApp. " : ""}Sent at {hm(open.report.submittedAt)}{+open.report.updatedAt - +open.report.submittedAt > 60_000 ? `, edited ${hm(open.report.updatedAt)}` : ""}</p>
                </div>
              ) : <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">No written report yet.</p>}
            </section>
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">What AMS saw · exact times</h3>
              <DayTimeline items={open.day.items} />
            </section>
          </div>
        </Drawer>
      )}
    </>
  );
}
