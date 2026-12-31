import Link from "@/components/link";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { teamUserIds } from "@/lib/permissions";
import { autoSummary, dayTimeline, fmtMin, parseJson, pkDayRange, pkToday, questionsFor, templateFor, templateTotals, type ReportAnswer, type ReportFile } from "@/lib/work-report";
import { autoValue } from "@/lib/report-templates";
import { myMailbox } from "@/lib/user-mail";
import { ReportFields } from "@/components/report-fields";
import { ReportTodos, type TodoItem } from "@/components/report-todos";
import { Mail } from "lucide-react";
import { ReportAttachments, ReportFilesView } from "@/components/report-attachments";
import { DayTimeline } from "@/components/day-timeline";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ReportAutosave } from "@/components/report-autosave";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { removeMailbox, saveMailbox, saveWorkReport } from "./actions";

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
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const { start: dayStart } = pkDayRange(today);
  const [{ items, totals }, report, team, questions, template, mailbox, tasks] = await Promise.all([
    dayTimeline(user.id, date),
    db.workReport.findUnique({ where: { userId_date: { userId: user.id, date } } }),
    user.isSuperAdmin || user.isBoss ? Promise.resolve(["x", "y"]) : teamUserIds(user.id),
    questionsFor(user.id),
    templateFor(user.id),
    myMailbox(user.id),
    // My to-dos: anything not done that's overdue, and everything due from today on (next 2 weeks).
    db.activity.findMany({
      where: { ownerId: user.id, type: "task", OR: [{ doneAt: null, dueAt: { lt: dayStart } }, { dueAt: { gte: dayStart, lt: new Date(+dayStart + 15 * 86_400_000) } }] },
      orderBy: { dueAt: "asc" }, take: 60, select: { id: true, subject: true, dueAt: true, doneAt: true, lead: { select: { name: true } }, deal: { select: { title: true } } },
    }),
  ]);
  const answers = new Map(parseJson<ReportAnswer[]>(report?.answers, []).map((a) => [a.q, a.a]));
  const pkClock = (d: Date) => { const k = new Date(+d + 5 * 3_600_000); return { day: k.toISOString().slice(0, 10), hm: k.toISOString().slice(11, 16) }; };
  const todos: TodoItem[] = tasks.map((t) => {
    const c = t.dueAt ? pkClock(t.dueAt) : null;
    const timeTxt = c && c.hm !== "23:59" ? format(new Date(`2000-01-01T${c.hm}:00`), "h:mm a") : "";
    const late = !!t.dueAt && +t.dueAt < +dayStart;
    return { id: t.id, text: t.subject, due: c?.day ?? null, done: !!t.doneAt, late, lead: t.lead?.name ?? t.deal?.title ?? undefined,
      when: late && c ? `${format(new Date(`${c.day}T12:00:00`), "d MMM")}${timeTxt ? ` · ${timeTxt}` : ""}` : timeTxt };
  });
  // The numbered list for this person's department / designation, with what AMS knows filled in.
  const tt = templateTotals(totals);
  const autos = template.fields.map((f) => autoValue(f, tt));
  const initial = template.fields.map((f, i) => {
    const saved = answers.get(f.label);
    if (saved == null) return autos[i] ?? "";
    return f.target ? saved.replace(new RegExp(`/${f.target}$`), "") : saved === "—" ? "" : saved;
  });
  const reportTodos = todos.filter((t) => t.due === date).map((t) => ({ done: t.done, text: t.text, at: t.when || undefined }));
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
        <Card className={cn("p-5", report && (report.draft ? "ring-1 ring-amber-200" : "ring-1 ring-emerald-200"))}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-medium">Your report</h2>
            {report && (report.draft
              ? <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">Draft · saved {format(report.updatedAt, "h:mm a")}, not sent</span>
              : <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Sent {format(report.submittedAt, "h:mm a")}{+report.updatedAt - +report.submittedAt > 60_000 ? ` · edited ${format(report.updatedAt, "h:mm a")}` : ""}</span>)}
          </div>
          {canEdit ? (
            <ActionForm action={saveWorkReport} review={false} className="space-y-4">
              <input type="hidden" name="date" value={date} />
              {template.fields.length > 0 && (
                <div><span className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted">Today&apos;s numbers <span className="font-normal normal-case tracking-normal">{template.name} report</span></span>
                  <ReportFields fields={template.fields} initial={initial} autos={autos} name={user.name} date={date} todos={reportTodos} /></div>
              )}
              <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">{template.fields.length ? "Notes (optional)" : "What I did"}</span>
                <textarea name="done" rows={template.fields.length ? 3 : 6} required={!template.fields.length} defaultValue={report?.done ?? (template.fields.length ? "" : autoSummary(totals))} className="input" placeholder="e.g. Called 40 numbers from the Scheme 33 list, 6 interested; showed DHA Phase 8 to Mr. Ali; sent payment plans to 3 clients…" /></label>
              {questions.filter((q) => !template.fields.some((f) => f.label === q)).map((q) => (
                <label key={q} className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">{q}</span>
                  <input type="hidden" name="q" value={q} /><input name="a" defaultValue={answers.get(q) ?? ""} className="input" /></label>
              ))}
              <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Plan for tomorrow</span>
                <textarea name="tomorrow" rows={3} defaultValue={report?.tomorrow ?? ""} className="input" placeholder="e.g. Follow up the 6 interested; site visit with Mrs. Khan at 4 pm" /></label>
              <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Anything blocking you?</span>
                <textarea name="blockers" rows={2} defaultValue={report?.blockers ?? ""} className="input" placeholder="Optional. Your manager is told straight away." /></label>
              <div><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Photos &amp; voice note</span><ReportAttachments existing={files} /></div>
              {mailbox?.verifiedAt ? (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="email" value="1" defaultChecked className="size-4 accent-navy-900" /> Email it from <b className="font-medium">{mailbox.email}</b> to the admins and my manager</label>
              ) : <p className="text-xs text-muted">Connect your email below to also send the report to the admins and your manager by email.</p>}
              <div className="sticky bottom-0 -mx-5 -mb-5 space-y-2 rounded-b-xl border-t border-line bg-surface/95 px-5 py-3 backdrop-blur">
                <ReportAutosave sent={!!report && !report.draft} />
                <div className="flex flex-wrap gap-2">
                  <SubmitButton name="intent" value="draft" variant="secondary">Save</SubmitButton>
                  <SubmitButton name="intent" value="send">{report && !report.draft ? "Update report" : "Send report"}</SubmitButton>
                </div>
              </div>
            </ActionForm>
          ) : report ? (
            <div className="space-y-3 text-sm"><p className="whitespace-pre-line">{report.done}</p>{[...answers].filter(([, a]) => a).map(([q, a]) => <p key={q}><b>{q}</b> {a}</p>)}{report.tomorrow && <p className="whitespace-pre-line text-muted"><b className="text-ink">Tomorrow:</b> {report.tomorrow}</p>}<ReportFilesView files={files} /></div>
          ) : <p className="text-sm text-muted">No report for this day.</p>}
        </Card>
      </div>
      <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Card className="p-5">
          <h2 className="mb-1 font-medium">My to-do list</h2>
          <p className="mb-4 text-sm text-muted">Plan your day with times. What you tick off today goes into your report.</p>
          <ReportTodos items={todos} today={today} tomorrow={tomorrow} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-1 flex items-center gap-2 font-medium"><Mail className="size-4 text-muted" /> My email</h2>
          {mailbox?.verifiedAt ? (
            <div className="space-y-3 text-sm">
              <p>Reports are emailed from <b className="font-medium">{mailbox.email}</b> to the Super Admins, the Boss and your manager.</p>
              {mailbox.lastError && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">Last email failed: {mailbox.lastError}</p>}
              <div className="flex flex-wrap gap-2">
                <details className="group"><summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-lg border border-line px-3 hover:bg-canvas">Change password</summary>
                  <MailboxForm email={mailbox.email} /></details>
                <form action={removeMailbox}><button className="h-9 rounded-lg border border-line px-3 text-red-600 hover:bg-red-50">Disconnect</button></form>
              </div>
            </div>
          ) : (
            <div className="text-sm">
              <p className="mb-3 text-muted">Connect your company email (Hostinger) once, and your daily report can be sent from it to the admins and your manager. Use the same password as Hostinger webmail; it is kept encrypted.</p>
              <MailboxForm email={user.email ?? ""} />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function MailboxForm({ email }: { email: string }) {
  return (
    <ActionForm action={saveMailbox} review={false} className="mt-3 space-y-3">
      <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Email address</span>
        <input name="email" type="email" required defaultValue={email} placeholder="you@theadvisorassociates.com" className="input" autoComplete="email" /></label>
      <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Email password</span>
        <input name="password" type="password" required className="input" autoComplete="current-password" /></label>
      <SubmitButton>Connect &amp; test</SubmitButton>
    </ActionForm>
  );
}
