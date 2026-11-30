import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { Download, MessageCircle } from "lucide-react";
import { requirePermission, scopeWhere, can } from "@/lib/permissions";
import { dailyLeadsReport, dailyLeadsText, yesterdayPk } from "@/lib/daily-leads-report";
import { cn } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { BarList } from "@/components/charts";
import { HourChart } from "@/components/calls/day-report";
import { CopyLink } from "@/components/copy-link";
import { AutoFilterForm } from "@/components/auto-filter-form";

export const metadata = { title: "Daily leads report" };

/** Yesterday (or any day): leads received, assignments, contacted, still New Request — copy for WhatsApp or download Excel. */
export default async function DailyLeadsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : yesterdayPk();
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const r = await dailyLeadsReport(scope, date);
  const text = dailyLeadsText(r);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const prev = new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const next = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const title = new Date(`${date}T12:00:00+05:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Karachi" });
  return (
    <>
      <PageHeader title={date === yesterdayPk() ? `Yesterday · ${title}` : title} description="Leads that came in that day, who got them, whether the agent contacted them (any call, WhatsApp, note or meeting, or moved out of New Request) and which are still waiting."
        actions={<>
          <CopyLink url={text} label="Copy for WhatsApp" />
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"><MessageCircle className="size-4" /> WhatsApp</a>
          {can(user, "reports.crm", "export") && <a href={`/api/export/daily-leads?date=${date}`} download className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Excel</a>}
        </>} />
      <AutoFilterForm className="mb-5 flex flex-wrap items-center gap-2">
        <Link href={`/reports/daily?date=${prev}`} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-canvas">← Day before</Link>
        <input type="date" name="date" defaultValue={date} max={new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10)} className="input w-44" aria-label="Day" />
        <Link href={`/reports/daily?date=${next}`} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-canvas">Next day →</Link>
        {date !== yesterdayPk() && <Link href="/reports/daily" className="text-sm text-navy-900 hover:underline">Yesterday</Link>}
      </AutoFilterForm>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Leads received", r.total, "text-navy-900", null], ["Contacted", r.contacted, "text-emerald-700", `${pct(r.contacted, r.total)}% of leads`], ["Still in New Request", r.stillNew, r.stillNew ? "text-red-600" : "text-muted", r.stillNew ? "not attended yet" : "all attended"], ["Agents who got leads", r.agents.filter((a) => a.id !== "none").length, "text-sky-700", null]] as const).map(([l, v, tone, sub]) => (
          <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-3xl font-semibold tabular-nums", tone)}>{v}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</Card>
        ))}
      </div>

      {r.total === 0 ? <Card><EmptyState title="No leads that day" description="Pick another day above." /></Card> : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-6">
            <Card className="overflow-hidden">
              <h2 className="border-b border-line px-4 py-3 font-semibold">Assignments</h2>
              <table className="w-full text-sm">
                <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Agent</th><th className="px-3 py-2 text-right">Assigned</th><th className="px-3 py-2 text-right">Contacted</th><th className="px-3 py-2 text-right">Still new</th><th className="w-40 px-4 py-2">Attended</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {r.agents.map((a) => (
                    <tr key={a.id} className="align-top">
                      <td className="px-4 py-2.5">
                        <details>
                          <summary className="cursor-pointer list-none font-medium hover:underline">{a.name}</summary>
                          <ul className="mt-2 space-y-1 text-xs">
                            {a.leads.map((l) => <li key={l.id} className="flex gap-2"><Link href={`/crm/leads/${l.id}`} className="truncate hover:underline">{l.name}</Link><span className="text-muted">· {l.source} · {l.status}</span>{l.stillNew ? <span className="text-red-600">not attended</span> : <span className="text-emerald-700">✓</span>}</li>)}
                          </ul>
                        </details>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{a.assigned}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{a.contacted}</td>
                      <td className={cn("px-3 py-2.5 text-right tabular-nums", a.stillNew ? "font-semibold text-red-600" : "text-muted")}>{a.stillNew}</td>
                      <td className="px-4 py-2.5"><div className="h-2 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", pct(a.contacted, a.assigned) >= 80 ? "bg-emerald-500" : pct(a.contacted, a.assigned) >= 50 ? "bg-amber-400" : "bg-red-500")} style={{ width: `${pct(a.contacted, a.assigned)}%` }} /></div><span className="text-[11px] text-muted">{pct(a.contacted, a.assigned)}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            {r.reassigned.length > 0 && (
              <Card className="overflow-hidden">
                <h2 className="border-b border-line px-4 py-3 font-semibold">Reassigned that day ({r.reassigned.length})</h2>
                <ul className="divide-y divide-line text-sm">
                  {r.reassigned.map((x, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-x-2 px-4 py-2">
                      <Link href={`/crm/leads/${x.leadId}`} className="font-medium hover:underline">{x.lead}</Link>
                      <span className="text-xs text-muted">{x.from} → <b className="font-medium text-ink">{x.to}</b> · by {x.by} · {new Date(+x.at + 5 * 3_600_000).toISOString().slice(11, 16)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {r.stillNew > 0 && (
              <Card className="overflow-hidden border-red-200">
                <h2 className="border-b border-line bg-red-50 px-4 py-3 font-semibold text-red-800">Still in New Request, not attended ({r.stillNew})</h2>
                <ul className="divide-y divide-line text-sm">
                  {r.leads.filter((l) => l.stillNew).map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2">
                      <Link href={`/crm/leads/${l.id}`} className="font-medium hover:underline">{l.name}</Link>
                      <span className="text-xs text-muted">#{l.number ?? "—"} · {l.source} · came in {new Date(+l.createdAt + 5 * 3_600_000).toISOString().slice(11, 16)}</span>
                      <span className="ml-auto text-xs">{l.owner}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
          <div className="space-y-6">
            {r.stageUpdates.length > 0 && <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Stage updates made that day</h2><BarList rows={r.stageUpdates.map((x) => ({ name: x.name, value: x.n, display: String(x.n) }))} /></Card>}
            <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Where they came from</h2><BarList rows={r.sources.map((s) => ({ name: s.name, value: s.n, display: String(s.n) }))} /></Card>
            <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Time they arrived</h2><HourChart hours={r.hours} /></Card>
            <Card className="p-5"><h2 className="mb-2 text-sm font-semibold">Report text</h2><pre className="whitespace-pre-wrap rounded-lg bg-canvas p-3 font-sans text-xs leading-relaxed">{text}</pre></Card>
          </div>
        </div>
      )}
    </>
  );
}
