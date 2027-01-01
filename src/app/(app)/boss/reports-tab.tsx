import Link from "@/components/link";
import { format } from "date-fns";
import { db } from "@/lib/db";
import { periodReportStats, pkDayRange, pkToday } from "@/lib/work-report";
import { Card } from "@/components/ui";
import { cn } from "@/lib/utils";

const pkDate = (d: Date) => new Date(+d + 5 * 3_600_000).toISOString().slice(0, 10);

/** Boss → Reports: today's daily reports live (sent / not yet / blockers) and everyone's record for the period. */
export async function BossReportsTab({ from, to }: { from: Date; to: Date }) {
  const today = pkToday();
  const { start, end } = pkDayRange(today);
  const [todayRows, rows, punched] = await Promise.all([
    db.workReport.findMany({ where: { date: today, draft: false }, orderBy: { submittedAt: "desc" }, select: { userId: true, done: true, blockers: true, submittedAt: true } }),
    periodReportStats(pkDate(from), pkDate(to) > today ? today : pkDate(to)),
    db.attendancePunch.findMany({ where: { at: { gte: start, lt: end } }, distinct: ["employeeId"], select: { employee: { select: { userId: true } } } }),
  ]);
  const inToday = new Set(punched.map((p) => p.employee?.userId).filter(Boolean) as string[]);
  todayRows.forEach((r) => inToday.add(r.userId));
  const names = new Map((await db.user.findMany({ where: { id: { in: [...inToday] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const sentIds = new Set(todayRows.map((r) => r.userId));
  const notYet = [...inToday].filter((id) => !sentIds.has(id)).map((id) => names.get(id) ?? "—").sort();
  const blockers = todayRows.filter((r) => r.blockers);
  const pct = inToday.size ? Math.round((sentIds.size / inToday.size) * 100) : 0;
  const link = (userId?: string) => `/reports/day-reports?date=${today}${userId ? `&open=${userId}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium text-muted">Reports sent today</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{sentIds.size}<span className="text-lg text-muted"> / {inToday.size}</span></p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
          <p className="mt-2 text-xs text-muted">Out of everyone who checked in or wrote one today.</p>
          <Link href={link()} className="mt-3 inline-block text-sm font-medium text-navy-900 underline">Open today&apos;s reports →</Link>
        </Card>
        <Card className="p-5">
          <p className="mb-2 text-xs font-medium text-muted">Not sent yet ({notYet.length})</p>
          {notYet.length ? <div className="flex flex-wrap gap-1.5">{notYet.map((n) => <span key={n} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{n}</span>)}</div> : <p className="text-sm text-muted">Everyone has sent theirs.</p>}
        </Card>
        <Card className="p-5">
          <p className="mb-2 text-xs font-medium text-muted">Blockers today ({blockers.length})</p>
          {blockers.length ? <ul className="space-y-2 text-sm">{blockers.map((b) => <li key={b.userId}><Link href={link(b.userId)} className="hover:underline"><b>{names.get(b.userId)}</b>: {b.blockers!.slice(0, 120)}</Link></li>)}</ul> : <p className="text-sm text-muted">Nobody is blocked.</p>}
        </Card>
      </div>
      {todayRows.length > 0 && (
        <Card className="p-5">
          <h3 className="mb-3 font-medium">Latest reports</h3>
          <ul className="divide-y divide-line text-sm">{todayRows.slice(0, 8).map((r) => (
            <li key={r.userId} className="py-2"><Link href={link(r.userId)} className="flex gap-3 hover:underline"><span className="w-16 shrink-0 text-xs tabular-nums text-muted">{format(r.submittedAt, "h:mm a")}</span><b className="w-36 shrink-0 truncate">{names.get(r.userId)}</b><span className="min-w-0 flex-1 truncate text-muted">{r.done}</span></Link></li>
          ))}</ul>
        </Card>
      )}
      <Card className="overflow-x-auto">
        <div className="px-5 pt-4"><h3 className="font-medium">Everyone this period</h3><p className="text-xs text-muted">Reports sent against days they checked in; late = sent after 9 pm.</p></div>
        <table className="mt-3 w-full min-w-[760px] text-sm">
          <thead className="bg-canvas text-left text-xs text-muted"><tr><th className="px-5 py-2 font-medium">Person</th><th className="px-3 text-right font-medium">Reports</th><th className="px-3 text-right font-medium">Days in</th><th className="px-3 text-right font-medium">Late</th><th className="px-3 text-right font-medium">Blockers</th><th className="px-3 text-right font-medium">Calls</th><th className="px-3 text-right font-medium">Moved</th><th className="px-3 text-right font-medium">Follow-ups</th><th className="px-3 text-right font-medium">Visits</th><th className="px-3 text-right font-medium">Deals</th></tr></thead>
          <tbody className="divide-y divide-line">{rows.map((r) => {
            const rate = r.daysIn ? r.sent / r.daysIn : 1;
            return (
              <tr key={r.id}><td className="px-5 py-2 font-medium">{r.name}</td>
                <td className="px-3 text-right tabular-nums"><span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", rate >= 0.9 ? "bg-emerald-50 text-emerald-700" : rate >= 0.5 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700")}>{r.sent}</span></td>
                {[r.daysIn, r.late, r.blockers, r.calls, r.moved, r.done, r.visits, r.deals].map((n, i) => <td key={i} className={cn("px-3 text-right tabular-nums", !n && "text-muted")}>{n}</td>)}
              </tr>);
          })}
          {!rows.length && <tr><td colSpan={10} className="px-5 py-8 text-center text-muted">No activity in this period.</td></tr>}</tbody>
        </table>
      </Card>
    </div>
  );
}
