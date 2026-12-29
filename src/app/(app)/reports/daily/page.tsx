import { SalesTeamSwitch } from "@/components/reports/sales-team-switch";
import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { ChevronLeft, ChevronRight, Download, MessageCircle } from "lucide-react";
import { salesPeopleIds } from "@/lib/sales-people";
import { requirePermission, scopeWhere, can } from "@/lib/permissions";
import { dailyLeadsReport, dailyLeadsText, yesterdayPk } from "@/lib/daily-leads-report";
import { cn } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { BarList, ColumnChart } from "@/components/charts";
import { CopyLink } from "@/components/copy-link";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { CopyReport } from "@/components/reports/copy-report";
import { SnapHeader } from "@/components/reports/snap-header";

export const metadata = { title: "Daily leads report" };

const h12 = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/** Yesterday (or any day): leads received, assignments, contacted, still New Request — copy as picture + text, WhatsApp or Excel. */
export default async function DailyLeadsPage({ searchParams }: { searchParams: Promise<{ date?: string; who?: string }> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : yesterdayPk();
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const r = await dailyLeadsReport(scope, date);
  // Agents listed: the sales team (Settings → CRM → Sales team in reports) unless "Everyone"; totals stay complete.
  const everyone = sp.who === "all";
  if (!everyone) { const sales = await salesPeopleIds(); r.agents = r.agents.filter((a) => a.id === "none" || sales.has(a.id)); }
  const text = dailyLeadsText(r);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const prev = new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const next = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const title = new Date(`${date}T12:00:00+05:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Karachi" });
  const rate = pct(r.contacted, r.total);
  const used = r.hours.map((n, h) => (n ? h : -1)).filter((h) => h >= 0);
  const from = used.length ? Math.max(0, Math.min(...used) - 1) : 9, to = used.length ? Math.min(23, Math.max(...used) + 1) : 18;
  const hourData = r.hours.slice(from, to + 1).map((value, i) => ({ label: `${h12(from + i)}–${h12(from + i + 1)}`, short: h12(from + i), value }));
  const peak = used.length ? r.hours.indexOf(Math.max(...r.hours)) : -1;
  const agentsWithLeads = r.agents.filter((a) => a.id !== "none").length;

  return (
    <>
      <PageHeader eyebrow="Daily leads report" title={date === yesterdayPk() ? `Yesterday · ${title}` : title}
        description="Leads that came in that day, who got them, whether the agent contacted them (any call, WhatsApp, note or meeting, or moved out of New Request) and which are still waiting."
        actions={<>
          <SalesTeamSwitch base={`/reports/daily?date=${date}`} everyone={everyone} canChoose={user.isSuperAdmin || can(user, "settings.company", "edit")} />
          <CopyReport target="report-snap" text={text} fileName={`Daily leads ${date}`} />
          <CopyLink url={text} label="Copy text" />
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"><MessageCircle className="size-4" /> WhatsApp</a>
          {can(user, "reports.crm", "export") && <a href={`/api/export/daily-leads?date=${date}`} download className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Excel</a>}
        </>} />
      <AutoFilterForm className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg border border-line bg-surface">
          <Link href={`/reports/daily?date=${prev}`} className="flex h-9 items-center px-2.5 text-muted hover:text-ink" aria-label="Day before"><ChevronLeft className="size-4" /></Link>
          <input key={date} type="date" name="date" defaultValue={date} max={new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10)} className="input h-9 w-40 rounded-none border-y-0" aria-label="Day" />
          <Link href={`/reports/daily?date=${next}`} className="flex h-9 items-center px-2.5 text-muted hover:text-ink" aria-label="Next day"><ChevronRight className="size-4" /></Link>
        </div>
        {date !== yesterdayPk() && <Link href="/reports/daily" className="rounded-lg px-2 py-1.5 text-sm text-navy-900 hover:bg-canvas">Yesterday</Link>}
        <Link href="/reports/weekly" className="ml-auto text-sm text-muted hover:text-ink">Weekly &amp; monthly →</Link>
      </AutoFilterForm>

      <div id="report-snap">
        <SnapHeader title="Daily leads report" sub={title} />

        {/* Headline numbers */}
        <div className="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
          <div className="rounded-2xl bg-navy-950 p-5 text-white">
            <p className="text-xs uppercase tracking-[0.14em] text-white/60">Leads received</p>
            <p className="mt-1 font-display text-5xl font-semibold tabular-nums">{r.total}</p>
            <div className="mt-4">
              <div className="mb-1 flex justify-between text-xs"><span className="text-white/70">Contacted</span><span className="font-semibold tabular-nums">{r.contacted} · {rate}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-white/15"><div className={cn("h-full rounded-full", rate >= 80 ? "bg-emerald-400" : rate >= 50 ? "bg-amber-300" : "bg-red-400")} style={{ width: `${rate}%` }} /></div>
            </div>
            <p className="mt-3 text-xs text-white/60">{peak >= 0 ? `Busiest hour ${h12(peak)}–${h12(peak + 1)} · ` : ""}{r.sources[0] ? `Top source ${r.sources[0].name}` : ""}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              ["Contacted", r.contacted, "text-emerald-700", `${rate}% of leads`],
              ["Still New Request", r.stillNew, r.stillNew ? "text-red-600" : "text-muted", r.stillNew ? "not attended yet" : "all attended"],
              ["Agents with leads", agentsWithLeads, "text-sky-700", agentsWithLeads ? `${Math.round((r.total / agentsWithLeads) * 10) / 10} each` : "—"],
              ["Shuffled leads", r.shuffled.total, "text-amber-700", r.shuffled.total ? `${r.shuffled.contacted} contacted · counted apart` : "none that day"],
            ] as const).map(([l, v, tone, sub]) => (
              <Card key={l} className="flex flex-col justify-between p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-2 text-3xl font-semibold tabular-nums", tone)}>{v}</p><p className="text-xs text-muted">{sub}</p></Card>
            ))}
          </div>
        </div>

        {r.total === 0 && r.shuffled.total === 0 ? <Card><EmptyState title="No leads that day" description="Pick another day above." /></Card> : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-6">
              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-line px-4 py-3"><h2 className="font-semibold">Assignments</h2><span className="text-xs text-muted" data-snap-hide>Click an agent to see their leads</span></div>
                <table className="w-full text-sm">
                  <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Agent</th><th className="px-3 py-2 text-right">Assigned</th><th className="px-3 py-2 text-right">Contacted</th><th className="px-3 py-2 text-right">Still new</th><th className="px-3 py-2 text-right" title="Old leads given to them by a reshuffle that day · how many they've contacted">Shuffled</th><th className="w-44 px-4 py-2">Attended</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {r.agents.map((a) => {
                      const p = pct(a.contacted, a.assigned);
                      return (
                        <tr key={a.id} className="align-top">
                          <td className="px-4 py-2.5">
                            <details>
                              <summary className="flex cursor-pointer list-none items-center gap-2.5 font-medium hover:underline">
                                <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", a.id === "none" ? "bg-canvas text-muted" : "bg-navy-900 text-white")}>{a.id === "none" ? "?" : initials(a.name)}</span>{a.name}
                              </summary>
                              <ul className="mt-2 space-y-1 pl-9 text-xs">
                                {a.leads.map((l) => <li key={l.id} className="flex gap-2"><Link href={`/crm/leads/${l.id}`} className="truncate hover:underline">{l.name}</Link><span className="text-muted">· {l.source} · {l.status}</span>{l.stillNew ? <span className="text-red-600">not attended</span> : <span className="text-emerald-700">✓</span>}</li>)}
                              </ul>
                            </details>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{a.assigned}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{a.contacted}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{a.stillNew ? <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">{a.stillNew}</span> : <span className="text-muted">0</span>}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{a.shuffled ? <Link href={`/reports/shuffled?from=${date}&to=${date}${a.id !== "none" ? `&agent=${a.id}` : ""}`} className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 hover:underline">{a.shuffled}<span className="font-normal text-amber-700"> · {a.shuffledContacted}✓</span></Link> : <span className="text-muted">0</span>}</td>
                          <td className="px-4 py-2.5"><div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", p >= 80 ? "bg-emerald-500" : p >= 50 ? "bg-amber-400" : "bg-red-500")} style={{ width: `${p}%` }} /></div><span className="w-9 text-right text-xs tabular-nums text-muted">{p}%</span></div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-line bg-canvas/40 text-sm font-semibold"><tr><td className="px-4 py-2">Total</td><td className="px-3 py-2 text-right tabular-nums">{r.total}</td><td className="px-3 py-2 text-right tabular-nums text-emerald-700">{r.contacted}</td><td className="px-3 py-2 text-right tabular-nums text-red-600">{r.stillNew}</td><td className="px-3 py-2 text-right tabular-nums text-amber-800">{r.shuffled.total}</td><td className="px-4 py-2 text-xs text-muted">{rate}% attended</td></tr></tfoot>
                </table>
              </Card>
              {r.stillNew > 0 && (
                <Card className="overflow-hidden border-red-200">
                  <h2 className="border-b border-red-100 bg-red-50 px-4 py-3 font-semibold text-red-800">Still in New Request, not attended ({r.stillNew})</h2>
                  <ul className="grid grid-cols-1 divide-y divide-line text-sm md:grid-cols-2 md:divide-y-0">
                    {r.leads.filter((l) => l.stillNew).map((l) => (
                      <li key={l.id} className="flex items-center gap-3 px-4 py-2 md:border-b md:border-line">
                        <div className="min-w-0 flex-1"><Link href={`/crm/leads/${l.id}`} className="block truncate font-medium hover:underline">{l.name}</Link><span className="text-xs text-muted">#{l.number ?? "—"} · {l.source} · {new Date(+l.createdAt + 5 * 3_600_000).toISOString().slice(11, 16)}</span></div>
                        <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-xs">{l.owner}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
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
            </div>
            <div className="space-y-6">
              <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Time they arrived</h2><ColumnChart data={hourData} unit="leads" /></Card>
              <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Where they came from</h2><BarList rows={r.sources.map((s) => ({ name: s.name, value: s.n, display: String(s.n), sub: `${pct(s.n, r.total)}%` }))} /></Card>

              <details className="card rounded-xl border border-line bg-surface p-5" data-snap-hide>
                <summary className="cursor-pointer text-sm font-semibold">Report text</summary>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-canvas p-3 font-sans text-xs leading-relaxed">{text}</pre>
              </details>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
