import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { formatDistanceStrict } from "date-fns";
import { Shuffle } from "lucide-react";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { shuffledReport } from "@/lib/shuffled-report";
import { pkDay } from "@/lib/call-daily";
import { cn } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { BarList } from "@/components/charts";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { CopyReport } from "@/components/reports/copy-report";
import { SnapHeader } from "@/components/reports/snap-header";

export const metadata = { title: "Shuffled leads report" };

const today = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() + 5 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);
const ok = (d?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? "") ? d! : null);

/** Reports → Shuffled leads: old leads given to new agents by a reshuffle, kept apart from new leads. */
export default async function ShuffledReportPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; agent?: string; show?: string }> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  const fromD = ok(sp.from) ?? daysAgo(6), toD = ok(sp.to) ?? today();
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const r = await shuffledReport(scope, pkDay(new Date(`${fromD}T12:00:00+05:00`)).start, pkDay(new Date(`${toD}T12:00:00+05:00`)).end);
  const agent = sp.agent ? r.agents.find((a) => a.id === sp.agent) : null;
  const list = (agent ? agent.leads : r.leads).filter((l) => (sp.show === "untouched" ? !l.contacted : sp.show === "contacted" ? l.contacted : true));
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const q = (extra: Record<string, string | undefined>) => `/reports/shuffled?${new URLSearchParams(Object.entries({ from: fromD, to: toD, agent: sp.agent, show: sp.show, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const presets: [string, string, string][] = [["Today", today(), today()], ["Yesterday", daysAgo(1), daysAgo(1)], ["7 days", daysAgo(6), today()], ["30 days", daysAgo(29), today()]];
  const range = fromD === toD ? fromD : `${fromD} to ${toD}`;

  return (
    <>
      <PageHeader eyebrow="CRM report" title="Shuffled leads"
        description="Old leads given to a new agent by a reshuffle. They're counted here, apart from the day's new leads: who got them, whether they called, and what happened next."
        actions={<CopyReport target="shuffled-snap" text={`Shuffled leads ${range}: ${r.total} · contacted ${r.contacted} · untouched ${r.untouched}`} fileName={`Shuffled leads ${range}`} />} />

      <AutoFilterForm className="mb-5 flex flex-wrap items-center gap-2">
        {presets.map(([l, f, t]) => <Link key={l} href={q({ from: f, to: t })} className={cn("rounded-lg border px-3 py-1.5 text-sm", fromD === f && toD === t ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas")}>{l}</Link>)}
        <input type="date" name="from" defaultValue={fromD} className="input h-9 w-40" aria-label="From" />
        <input type="date" name="to" defaultValue={toD} className="input h-9 w-40" aria-label="To" />
        {sp.agent && <input type="hidden" name="agent" value={sp.agent} />}
      </AutoFilterForm>

      <div id="shuffled-snap">
        <SnapHeader title="Shuffled leads" sub={range} />
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {([
            ["Shuffled", r.total, "text-amber-700", "old leads re-given"],
            ["Contacted", r.contacted, "text-emerald-700", `${pct(r.contacted, r.total)}% since the shuffle`],
            ["Untouched", r.untouched, r.untouched ? "text-red-600" : "text-muted", "no call or update yet"],
            ["Moved stage", r.moved, "text-sky-700", "by the new agent"],
            ["Converted", r.converted, "text-emerald-800", `${pct(r.converted, r.total)}% of shuffled`],
            ["Closed", r.closed, "text-muted", "junk / not interested"],
          ] as const).map(([l, v, tone, sub]) => (
            <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-3xl font-semibold tabular-nums", tone)}>{v}</p><p className="text-xs text-muted">{sub}</p></Card>
          ))}
        </div>

        {r.total === 0 ? <Card><EmptyState title="No shuffled leads in these days" description="Pick a longer period above." /></Card> : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-6">
              <Card className="overflow-x-auto">
                <h2 className="border-b border-line px-4 py-3 font-semibold">By agent</h2>
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Agent</th><th className="px-3 py-2 text-right">Got</th><th className="px-3 py-2 text-right">Contacted</th><th className="px-3 py-2 text-right">Untouched</th><th className="px-3 py-2 text-right">Moved</th><th className="px-3 py-2 text-right">Converted</th><th className="px-3 py-2 text-right">First touch</th><th className="w-36 px-4 py-2">Contacted %</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {r.agents.map((a) => { const p = pct(a.contacted, a.got); return (
                      <tr key={a.id} className={cn(sp.agent === a.id && "bg-gold-50/60")}>
                        <td className="px-4 py-2.5 font-medium"><Link href={q({ agent: sp.agent === a.id ? undefined : a.id })} className="hover:underline">{a.name}</Link></td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{a.got}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{a.contacted}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{a.untouched ? <Link href={q({ agent: a.id, show: "untouched" })} className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700 hover:underline">{a.untouched}</Link> : <span className="text-muted">0</span>}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{a.moved}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{a.converted}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted">{a.avgHours == null ? "—" : a.avgHours < 1 ? `${Math.round(a.avgHours * 60)} min` : `${a.avgHours} h`}</td>
                        <td className="px-4 py-2.5"><div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", p >= 80 ? "bg-emerald-500" : p >= 50 ? "bg-amber-400" : "bg-red-500")} style={{ width: `${p}%` }} /></div><span className="w-9 text-right text-xs tabular-nums text-muted">{p}%</span></div></td>
                      </tr>
                    ); })}
                  </tbody>
                </table>
              </Card>

              <Card className="overflow-x-auto">
                <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                  <h2 className="font-semibold">{agent ? `${agent.name}'s shuffled leads` : "All shuffled leads"} <span className="text-muted">({list.length})</span></h2>
                  <div className="ml-auto flex rounded-lg bg-canvas p-0.5 text-xs" data-snap-hide>
                    {([[undefined, "All"], ["untouched", "Untouched"], ["contacted", "Contacted"]] as const).map(([k, l]) => <Link key={l} href={q({ show: k })} className={cn("rounded-md px-2.5 py-1", sp.show === k ? "bg-surface font-medium shadow-sm" : "text-muted")}>{l}</Link>)}
                  </div>
                </div>
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Lead</th><th className="px-3 py-2">Now with</th><th className="px-3 py-2">Had it before</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Source · area</th><th className="px-3 py-2">Contacted</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {list.slice(0, 500).map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-2"><Link href={`/crm/leads/${l.id}`} className="font-medium hover:underline">{l.name}</Link><span className="ml-1 text-xs text-muted">{l.number ? `#${l.number}` : ""}{l.times > 1 ? ` · shuffled ${l.times}×` : ""}</span></td>
                        <td className="px-3 py-2">{l.owner}</td>
                        <td className="px-3 py-2 text-muted">{l.from ?? "—"}</td>
                        <td className="px-3 py-2">{l.status}</td>
                        <td className="px-3 py-2 text-muted">{l.source}{l.location ? ` · ${l.location}` : ""}</td>
                        <td className="px-3 py-2">{l.contactedAt ? <span className="text-emerald-700">✓ after {formatDistanceStrict(l.contactedAt, l.shuffledAt)}</span> : <span className="text-red-600">Not yet</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {list.length > 500 && <p className="px-4 py-2 text-xs text-muted">Showing the first 500. Pick an agent or fewer days to see the rest.</p>}
              </Card>
            </div>
            <div className="space-y-6">
              <Card className="p-4"><h2 className="mb-3 flex items-center gap-2 font-semibold"><Shuffle className="size-4 text-amber-600" /> Where they are now</h2><BarList rows={r.stages.slice(0, 12).map((s) => ({ name: s.name, value: s.n, display: String(s.n) }))} /></Card>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
