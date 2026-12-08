import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, MessageCircle } from "lucide-react";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { periodReport, periodReportText, type Span } from "@/lib/period-report";
import { color } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { salesPeopleIds } from "@/lib/sales-people";
import { Card, PageHeader } from "@/components/ui";
import { ColumnChart } from "@/components/charts";
import { CopyLink } from "@/components/copy-link";
import { CopyReport } from "@/components/reports/copy-report";
import { SnapHeader } from "@/components/reports/snap-header";

export const metadata = { title: "Weekly & monthly report" };

/** A week or a month against the one before: leads, contacted, visits, conversions; agents, sources, trends. */
export default async function PeriodReportPage({ searchParams }: { searchParams: Promise<{ span?: string; back?: string; who?: string }> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  const span: Span = sp.span === "month" ? "month" : "week";
  const back = Math.max(0, Math.min(52, Number(sp.back) || 0));
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const r = await periodReport(scope, span, back);
  // Agents compared: the sales team by default (no Super Admins, other staff or people who left).
  const everyone = sp.who === "all";
  if (!everyone) { const sales = await salesPeopleIds(); r.agents = r.agents.filter((a) => sales.has(a.id)); }
  const href = (o: { span?: Span; back?: number; who?: string | null }) => `/reports/weekly?span=${o.span ?? span}${(o.back ?? back) ? `&back=${o.back ?? back}` : ""}${(o.who === undefined ? (everyone ? "all" : null) : o.who) ? "&who=all" : ""}`;
  const word = span === "week" ? "week" : "month";
  const Delta = ({ now, before, pct, good = "up" }: { now: number; before: number; pct?: boolean; good?: "up" | "down" }) => {
    const d = now - before;
    if (!before && !now) return <span className="text-xs text-muted">—</span>;
    const up = d >= 0, fine = good === "up" ? up : !up;
    return <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", d === 0 ? "text-muted" : fine ? "text-emerald-700" : "text-red-600")}>{d !== 0 && (up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />)}{d > 0 ? "+" : ""}{pct ? `${Math.round(d * 10) / 10} pts` : d} vs last {word}</span>;
  };
  const k = r.kpis;
  const tiles = [
    ["New leads", k.leads.now, <Delta key="l" {...k.leads} />],
    ["Contacted", k.contacted.now, <Delta key="c" {...k.contacted} />],
    ["Site visits", k.visits.now, <Delta key="v" {...k.visits} />],
    ["Converted (deals)", k.converted.now, <Delta key="cv" {...k.converted} />],
    ["Conversion rate", `${k.conversion.now}%`, <Delta key="cr" now={k.conversion.now} before={k.conversion.before} pct />],
    ["Still New Request", k.stillNew.now, <Delta key="sn" {...k.stillNew} good="down" />],
  ] as const;
  const text = periodReportText(r, span);
  const best = r.agents.filter((a) => a.id !== "none").sort((a, b) => b.converted - a.converted || b.contactRate - a.contactRate)[0];
  const maxAgentLeads = Math.max(1, ...r.agents.map((a) => a.leads));
  return (
    <>
      <PageHeader eyebrow={span === "week" ? "Weekly report" : "Monthly report"} title={r.period.label} description="Compared with the one before. Conversion = leads turned into deals in the period ÷ new leads in the period; contacted = the agent did something on the lead or moved it out of New Request."
        actions={<>
          <CopyReport target="report-snap" text={text} fileName={`${span === "week" ? "Weekly" : "Monthly"} report ${r.period.label}`} />
          <CopyLink url={text} label="Copy text" />
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"><MessageCircle className="size-4" /> WhatsApp</a>
        </>} />
      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <div className="flex rounded-lg border border-line bg-surface p-1">
          {(["week", "month"] as const).map((s) => <Link key={s} href={href({ span: s, back: 0 })} className={cn("rounded-md px-3 py-1", span === s ? "bg-navy-900 text-white" : "text-muted hover:text-ink")}>{s === "week" ? "Weekly" : "Monthly"}</Link>)}
        </div>
        <div className="flex items-center rounded-lg border border-line bg-surface">
          <Link href={href({ back: back + 1 })} className="flex h-9 items-center px-2.5 text-muted hover:text-ink" aria-label={`Previous ${word}`}><ChevronLeft className="size-4" /></Link>
          <span className="min-w-36 px-2 text-center font-medium">{r.period.label}</span>
          {back > 0 ? <Link href={href({ back: back - 1 })} className="flex h-9 items-center px-2.5 text-muted hover:text-ink" aria-label={`Next ${word}`}><ChevronRight className="size-4" /></Link> : <span className="flex h-9 items-center px-2.5 text-line"><ChevronRight className="size-4" /></span>}
        </div>
        {back > 0 && <Link href={href({ back: 0 })} className="rounded-lg px-2 py-1.5 text-navy-900 hover:bg-canvas">This {word}</Link>}
        <Link href="/reports/daily" className="ml-auto text-muted hover:text-ink">Daily report →</Link>
      </div>

      <div id="report-snap">
      <SnapHeader title={`${span === "week" ? "Weekly" : "Monthly"} leads report`} sub={r.period.label} />
      {best && best.converted > 0 && <div className="mb-4 flex items-center gap-3 rounded-xl border border-gold-300 bg-gold-100 px-4 py-2.5 text-sm"><span className="text-lg">🏆</span><span>Top agent this {word}: <b>{best.name}</b> · {best.converted} converted from {best.leads} leads ({best.contactRate}% contacted)</span></div>}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([l, v, d], i) => <Card key={l} className={cn("p-4", i === 0 && "border-navy-950 bg-navy-950 text-white [&_.text-muted]:text-white/60 [&_.text-red-600]:text-red-300 [&_.text-emerald-700]:text-emerald-300")}><p className="text-xs text-muted">{l}</p><p className="mt-1 text-3xl font-semibold tabular-nums">{v}</p>{d}</Card>)}
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">New leads per day</h2><ColumnChart data={r.days} unit="leads" /></Card>
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Last {r.trend.length} {word}s: new leads and conversions</h2>
          <ColumnChart data={r.trend.map((t) => ({ label: t.label, short: t.short, value: t.leads }))} unit="leads" />
          <table className="mt-3 w-full text-xs">
            <thead className="text-left text-muted"><tr><th className="py-1">{span === "week" ? "Week" : "Month"}</th><th className="py-1 text-right">Leads</th><th className="py-1 text-right">Converted</th><th className="py-1 text-right">Rate</th></tr></thead>
            <tbody className="divide-y divide-line">{r.trend.map((t) => <tr key={t.label}><td className="py-1">{t.label}</td><td className="py-1 text-right tabular-nums">{t.leads}</td><td className="py-1 text-right tabular-nums">{t.converted}</td><td className="py-1 text-right tabular-nums">{t.leads ? `${Math.round((t.converted / t.leads) * 1000) / 10}%` : "—"}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>

      <Card className="mb-6 overflow-x-auto">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-semibold">Agents compared</h2>
          <div className="flex rounded-lg bg-black/5 p-0.5 text-xs" data-snap-hide>
            <Link href={href({ who: null })} className={cn("rounded-md px-2.5 py-1", !everyone ? "bg-surface font-medium shadow-xs" : "text-muted")}>Sales team</Link>
            <Link href={href({ who: "all" })} className={cn("rounded-md px-2.5 py-1", everyone ? "bg-surface font-medium shadow-xs" : "text-muted")}>Everyone</Link>
          </div>
          <Link href="/settings/crm/sales-team" data-snap-hide className="text-xs text-muted hover:text-ink">Choose people</Link>
        </div>
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Agent</th><th className="px-3 py-2">New leads</th><th className="px-3 py-2 text-right">Contacted</th><th className="px-3 py-2 text-right">Still new</th><th className="px-3 py-2 text-right">Site visits</th><th className="px-3 py-2 text-right">Converted</th><th className="px-3 py-2 text-right">Conversion</th></tr></thead>
          <tbody className="divide-y divide-line">
            {r.agents.map((a, i) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5 font-medium">{i < 3 && a.converted > 0 ? ["🥇", "🥈", "🥉"][i] + " " : ""}{a.id !== "none" ? <Link href={`/reports/agents/${a.id}`} className="hover:underline">{a.name}</Link> : a.name}</td>
                <td className="px-3 py-2.5"><div className="flex items-center gap-2"><div className="h-1.5 w-24 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-[var(--chart)]" style={{ width: `${(a.leads / maxAgentLeads) * 100}%` }} /></div><span className="tabular-nums">{a.leads}</span></div></td>
                <td className="px-3 py-2.5 text-right tabular-nums">{a.contacted} <span className="text-xs text-muted">({a.contactRate}%)</span></td>
                <td className={cn("px-3 py-2.5 text-right tabular-nums", a.stillNew ? "text-red-600" : "text-muted")}>{a.stillNew}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{a.visits}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{a.converted}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{a.conversion}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 font-semibold">Lead sources</h2>
          <table className="w-full text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Source</th><th className="px-3 py-2 text-right">Leads</th><th className="px-3 py-2 text-right">Converted</th><th className="px-4 py-2 text-right">Conversion</th></tr></thead>
            <tbody className="divide-y divide-line">{r.bySource.map((s) => <tr key={s.name}><td className="px-4 py-2">{s.name}</td><td className="px-3 py-2 text-right tabular-nums">{s.leads}</td><td className="px-3 py-2 text-right tabular-nums">{s.converted}</td><td className="px-4 py-2 text-right tabular-nums">{s.conversion}%</td></tr>)}</tbody>
          </table>
        </Card>
        <Card className="p-5">
          <h2 className="mb-1 text-sm font-semibold">Where this {word}&apos;s leads are now</h2>
          <p className="mb-3 text-xs text-muted">Current stage of the {k.leads.now} leads that came in this {word}.</p>
          <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-canvas">{r.stageNow.map((s) => <span key={s.id} title={`${s.name}: ${s.n}`} className={color(s.color).dot} style={{ width: `${(s.n / Math.max(1, k.leads.now)) * 100}%` }} />)}</div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">{r.stageNow.map((s) => <li key={s.id} className="flex items-center gap-2"><span className={cn("size-2.5 rounded-full", color(s.color).dot)} /><span className="flex-1 truncate">{s.name}</span><span className="tabular-nums text-muted">{s.n}</span></li>)}</ul>
        </Card>
      </div>
      </div>
    </>
  );
}
