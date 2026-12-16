import Link from "@/components/link";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { teamUserIds } from "@/lib/permissions";
import { autoSummary, dayTimeline, fmtMin, parseJson, pkToday, questionsFor, type ReportAnswer, type ReportFile } from "@/lib/work-report";
import { ReportAttachments, ReportFilesView } from "@/components/report-attachments";
import { DayTimeline } from "@/components/day-timeline";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveWorkReport } from "./actions";

export const metadata = { title: "Daily report" };

/**
 * My Space → Daily report. Left: what AMS saw me do today, with exact times (check-in, calls, leads moved,
 * follow-ups, visits, deals, finance). Right: what I write — done, tomorrow, blockers. My manager sees both.
 */
export default async function MyDailyReport({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await requireUser();
  if ((await disabledFeatures()).has("me-dayreport")) redirect("/me/home");
  const sp = await searchParams;
  const today = pkToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const [{ items, totals }, report, team, questions] = await Promise.all([
    dayTimeline(user.id, date),
    db.workReport.findUnique({ where: { userId_date: { userId: user.id, date } } }),
    user.isSuperAdmin || user.isBoss ? Promise.resolve(["x", "y"]) : teamUserIds(user.id),
    questionsFor(user.id),
  ]);
  const answers = new Map(parseJson<ReportAnswer[]>(report?.answers, []).map((a) => [a.q, a.a]));
  const files = parseJson<ReportFile[]>(report?.files, []);
  const hm = (d: Date | null) => (d ? format(d, "h:mm a") : "—");
  const span = totals.first && totals.last ? Math.round((+totals.last - +totals.first) / 60_000) : 0;
  const canEdit = date >= new Date(Date.now() + 5 * 3_600_000 - 2 * 86_400_000).toISOString().slice(0, 10);
  const tiles: [string, string | number][] = [["Check-in", hm(totals.checkIn)], ["Check-out", hm(totals.checkOut)], ["Calls", `${totals.calls}${totals.calls ? ` · ${totals.reached} reached` : ""}`], ["Leads moved", totals.moved], ["Follow-ups done", totals.done], ["Visits", totals.visits], ["Deals", totals.deals], ["Active", span ? fmtMin(span) : "—"], ["Longest gap", totals.longestGap ? fmtMin(totals.longestGap) : "—"]];

  return (
    <>
      <PageHeader title="Daily report" description="What AMS saw you do, with the exact times, and your own words about the day. Your manager sees both."
        actions={<div className="flex flex-wrap items-center gap-2">
          <form className="flex items-center gap-2"><input key={date} type="date" name="date" defaultValue={date} max={today} className="input h-9 w-40" aria-label="Day" /><button className="h-9 rounded-lg border border-line px-3 text-sm hover:bg-canvas">Open</button></form>
          {team.length > 1 && <Link href={`/reports/day-reports?date=${date}`} className="inline-flex h-9 items-center rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800">My team&apos;s reports</Link>}
        </div>} />
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-9">
        {tiles.map(([k, v]) => <Card key={k} className="px-3 py-2.5"><p className="text-[11px] text-muted">{k}</p><p className="text-base font-semibold tabular-nums">{v}</p></Card>)}
      </div>
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Card className="p-5">
          <h2 className="mb-4 font-medium">Your day in AMS <span className="text-sm font-normal text-muted">· {items.length} {items.length === 1 ? "thing" : "things"}, exact times</span></h2>
          <DayTimeline items={items} />
        </Card>
        <Card className={cn("p-5", report && "ring-1 ring-emerald-200")}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-medium">Your report</h2>
            {report && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Sent {format(report.updatedAt, "h:mm a")}</span>}
          </div>
          {canEdit ? (
            <ActionForm action={saveWorkReport} review={false} className="space-y-4">
              <input type="hidden" name="date" value={date} />
              <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">What I did</span>
                <textarea name="done" rows={6} required defaultValue={report?.done ?? autoSummary(totals)} className="input" placeholder="e.g. Called 40 numbers from the Scheme 33 list, 6 interested; showed DHA Phase 8 to Mr. Ali; sent payment plans to 3 clients…" /></label>
              {questions.map((q) => (
                <label key={q} className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">{q}</span>
                  <input type="hidden" name="q" value={q} /><input name="a" defaultValue={answers.get(q) ?? ""} className="input" /></label>
              ))}
              <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Plan for tomorrow</span>
                <textarea name="tomorrow" rows={3} defaultValue={report?.tomorrow ?? ""} className="input" placeholder="e.g. Follow up the 6 interested; site visit with Mrs. Khan at 4 pm" /></label>
              <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Anything blocking you?</span>
                <textarea name="blockers" rows={2} defaultValue={report?.blockers ?? ""} className="input" placeholder="Optional. Your manager is told straight away." /></label>
              <div><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Photos &amp; voice note</span><ReportAttachments existing={files} /></div>
              <SubmitButton>{report ? "Update report" : "Send report"}</SubmitButton>
            </ActionForm>
          ) : report ? (
            <div className="space-y-3 text-sm"><p className="whitespace-pre-line">{report.done}</p>{[...answers].filter(([, a]) => a).map(([q, a]) => <p key={q}><b>{q}</b> {a}</p>)}{report.tomorrow && <p className="whitespace-pre-line text-muted"><b className="text-ink">Tomorrow:</b> {report.tomorrow}</p>}<ReportFilesView files={files} /></div>
          ) : <p className="text-sm text-muted">No report for this day.</p>}
        </Card>
      </div>
    </>
  );
}
