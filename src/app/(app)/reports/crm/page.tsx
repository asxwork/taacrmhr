import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { endOfDay, endOfWeek, format, startOfDay, startOfWeek } from "date-fns";
import { AlarmClock, ArrowDownRight, ArrowRight, ArrowUpRight, Download } from "lucide-react";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { resolvePeriod } from "@/lib/reports";
import { crmReport, type Breakdown } from "@/lib/crm-report";
import { usersInScope } from "@/lib/crm";
import { salesPeopleIds } from "@/lib/sales-people";
import { db } from "@/lib/db";
import { cn } from "@/lib/utils";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { CopyReport } from "@/components/reports/copy-report";
import { SnapHeader } from "@/components/reports/snap-header";

export const metadata = { title: "CRM report" };

const PERIODS = [["today", "Today"], ["week", "Week"], ["month", "Month"], ["lastmonth", "Last month"], ["quarter", "Quarter"], ["year", "Year"], ["custom", "Custom"]] as const;
const BYS: [Breakdown, string][] = [["source", "Source"], ["campaign", "Ad / campaign"], ["area", "Area"], ["project", "Project"]];
const SORTS = ["leads", "shuffled", "contacted", "reply", "calls", "visits", "meetings", "deals", "score"] as const;
type SP = { period?: string; from?: string; to?: string; agent?: string; source?: string; project?: string; area?: string; by?: string; sort?: string };

function periodOf(sp: SP) {
  const now = new Date();
  if (sp.period === "today") return { from: startOfDay(now), to: endOfDay(now) };
  if (sp.period === "week") return { from: startOfWeek(now, { weekStartsOn: 1 }), to: endOfWeek(now, { weekStartsOn: 1 }) };
  return resolvePeriod(sp.period, sp.from, sp.to);
}
const money = (v: number) => (v >= 1e7 ? `${(v / 1e7).toFixed(v >= 1e8 ? 0 : 1)} Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(1)} Lac` : Math.round(v).toLocaleString("en-PK"));
const hours = (h: number | null) => (h == null ? "—" : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${Math.round(h / 24)} d`);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** Reports → CRM report: one place for everything about leads in a period. Every number opens the list behind it. */
export default async function CrmReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  const period = PERIODS.some(([v]) => v === sp.period) ? sp.period! : "month";
  const { from, to } = periodOf({ ...sp, period });
  const by: Breakdown = BYS.some(([v]) => v === sp.by) ? (sp.by as Breakdown) : "source";
  const scope = ((await scopeWhere(user, "reports.crm")) ?? { id: "none" }) as Prisma.LeadWhereInput;
  const [inScope, sales, sourceList, projectList] = await Promise.all([
    usersInScope(user, "reports.crm", "view"), salesPeopleIds(),
    db.leadSource.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 300 }),
  ]);
  const agentOk = sp.agent && inScope.some((a) => a.id === sp.agent) ? sp.agent : undefined;
  const r = await crmReport(scope, { from, to, agent: agentOk, source: sp.source || undefined, project: sp.project || undefined, area: sp.area?.trim() || undefined }, by);
  const label = period === "today" ? format(from, "EEE d MMM yyyy") : period === "month" || period === "lastmonth" ? format(from, "MMMM yyyy") : `${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}`;
  const prevWord = period === "today" ? "yesterday" : period === "week" ? "last week" : period === "month" || period === "lastmonth" ? format(r.period.prevFrom, "MMM") : "before";

  // Links: the same period and filters, one thing changed.
  const base = { period, from: sp.from, to: sp.to, agent: agentOk, source: sp.source, project: sp.project, area: sp.area, by, sort: sp.sort };
  const q = (extra: Partial<typeof base>) => `/reports/crm?${new URLSearchParams(Object.entries({ ...base, ...extra }).filter(([, v]) => v) as [string, string][]).toString()}`;
  const ymd = (d: Date) => format(d, "yyyy-MM-dd");
  const leadsHref = (extra: Record<string, string> = {}) => `/crm/leads?${new URLSearchParams({ all: "1", created: "custom", cfrom: ymd(from), cto: ymd(to), ...(agentOk && { owner: agentOk }), ...(sp.source && { source: sp.source }), ...(sp.project && { project: sp.project }), ...(sp.area && { location: sp.area }), ...extra }).toString()}`;

  const k = r.kpis;
  const Delta = ({ now, before, good = "up", unit = "%" }: { now: number; before: number; good?: "up" | "down"; unit?: string }) => {
    if (!now && !before) return <span className="text-xs text-muted">—</span>;
    const d = now - before, up = d >= 0, fine = good === "up" ? up : !up;
    const txt = unit === "%" ? (before ? `${Math.abs(Math.round((d / before) * 100))}%` : "new") : `${Math.abs(d)}${unit}`;
    return <span className={cn("inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-semibold", d === 0 ? "text-muted" : fine ? "text-emerald-700" : "text-red-600")}>{d !== 0 && (up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />)}{d === 0 ? "same" : txt} <span className="font-normal text-muted">vs {prevWord}</span></span>;
  };
  const contactPct = pct(k.contacted.now, k.leads.now);
  const tiles: { l: string; v: string; sub: React.ReactNode; href?: string; hero?: boolean }[] = [
    { l: "New leads", v: k.leads.now.toLocaleString(), sub: <Delta {...k.leads} />, href: leadsHref(), hero: true },
    { l: "Contacted", v: k.contacted.now.toLocaleString(), sub: <span className="text-xs font-semibold text-emerald-700">{contactPct}% of new leads</span> },
    { l: "Shuffled leads", v: k.shuffled.now.toLocaleString(), sub: k.shuffled.untouched ? <span className="text-xs font-semibold text-red-600">{k.shuffled.untouched} untouched</span> : <Delta now={k.shuffled.now} before={k.shuffled.before} />, href: `/reports/shuffled?from=${ymd(from)}&to=${ymd(to)}${agentOk ? `&agent=${agentOk}` : ""}` },
    { l: "Site visits", v: k.visits.now.toLocaleString(), sub: <Delta {...k.visits} />, href: `/reports/visits` },
    { l: "Meetings held", v: k.meetings.now.toLocaleString(), sub: <Delta {...k.meetings} />, href: `/crm/meetings?tab=held` },
    { l: "Deals won", v: k.deals.now.toLocaleString(), sub: <Delta {...k.deals} unit=" deals" />, href: `/crm/deals` },
    { l: "Deal value", v: money(k.dealValue.now), sub: <Delta {...k.dealValue} /> },
  ];

  const f0 = r.funnel[0]!.n;
  const needs: [number, string, string, "red" | "amber" | "sky"][] = [
    [r.needs.notContacted, "New leads not contacted in 24 h", "/crm/follow-ups?show=never", "red"],
    [r.needs.overdue, "Follow-ups overdue", "/crm/follow-ups?show=overdue", "red"],
    [r.needs.shuffledUntouched, "Shuffled leads untouched", `/reports/shuffled?from=${ymd(from)}&to=${ymd(to)}&show=untouched`, "amber"],
    [r.needs.meetingsNotHeld, "Meetings not marked held", "/crm/meetings?tab=missed", "amber"],
    [r.needs.noNextStep, "Open leads with no next step", "/crm/follow-ups?show=noplan", "sky"],
    [r.needs.stale, "Open leads with no activity for 7 days", "/crm/follow-ups?show=stale", "sky"],
  ];
  const tone = { red: "bg-red-50 text-red-700", amber: "bg-amber-50 text-amber-800", sky: "bg-sky-50 text-sky-700" };

  // Agents: the sales team (plus anyone picked), sorted by the chosen column.
  const sort = SORTS.includes(sp.sort as (typeof SORTS)[number]) ? sp.sort! : "leads";
  const val = (a: (typeof r.agents)[number]) => ({ leads: a.leads, shuffled: a.shuffled, contacted: a.contactRate ?? -1, reply: a.firstReplyH == null ? -1e9 : -a.firstReplyH, calls: a.calls, visits: a.visits, meetings: a.meetings, deals: a.converted, score: a.score ?? -1 })[sort as (typeof SORTS)[number]];
  const agents = r.agents.filter((a) => sales.has(a.id) || a.id === agentOk || a.leads > 0).sort((a, b) => val(b) - val(a) || b.leads - a.leads);
  const maxTrend = Math.max(1, ...r.trend.map((t) => t.leads));
  const maxLost = Math.max(1, ...r.lost.rows.map((x) => x.n));
  const showSpend = by === "campaign" && !!r.spend;
  const canSchedule = user.isSuperAdmin || can(user, "settings.company", "edit");
  const text = [
    `*CRM report · ${label}*`,
    `New leads: ${k.leads.now} · Contacted: ${k.contacted.now} (${contactPct}%)`,
    `Shuffled: ${k.shuffled.now} (${k.shuffled.untouched} untouched) · Site visits: ${k.visits.now} · Meetings: ${k.meetings.now}`,
    `Deals won: ${k.deals.now} · Value: ${money(k.dealValue.now)}`,
    "", "*Agents*", ...agents.slice(0, 15).map((a) => `${a.name}: ${a.leads} new, ${a.contactRate ?? 0}% contacted, ${a.converted} converted`),
  ].join("\n");
  const th = "px-3 py-2 text-right";
  const SortTh = ({ s, children }: { s: (typeof SORTS)[number]; children: React.ReactNode }) => <th className={th}><Link href={q({ sort: s })} className={cn("hover:text-ink", sort === s && "text-ink underline")}>{children}</Link></th>;

  return (
    <>
      <PageHeader eyebrow="Reports · CRM" title="CRM report" description="Everything about leads in one place. Every number opens the leads behind it; the detailed reports are linked at the bottom."
        actions={<div className="flex flex-wrap gap-2">
          {canSchedule && <LinkButton href="/settings/scheduled-reports" variant="secondary"><AlarmClock className="size-4" /> Schedule</LinkButton>}
          <a href={`/api/export/crm-report?${new URLSearchParams(Object.entries(base).filter(([, v]) => v) as [string, string][]).toString()}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink hover:bg-canvas"><Download className="size-4" /> Excel</a>
          <CopyReport target="crm-snap" text={text} fileName={`CRM report ${label}`} />
        </div>} />

      <AutoFilterForm className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-xl bg-canvas p-1">
          {PERIODS.map(([v, l]) => <Link key={v} href={q({ period: v, from: undefined, to: undefined })} className={cn("rounded-lg px-3 py-1.5 text-sm", period === v ? "bg-white font-semibold text-ink shadow-sm" : "text-muted hover:text-ink")}>{l}</Link>)}
        </div>
        <input type="hidden" name="period" value={period} />
        <input type="hidden" name="by" value={by} />
        {sp.sort && <input type="hidden" name="sort" value={sp.sort} />}
        {period === "custom" && (<>
          <input type="date" name="from" defaultValue={sp.from ?? ymd(from)} className="input h-9 w-40" aria-label="From" />
          <input type="date" name="to" defaultValue={sp.to ?? ymd(to)} className="input h-9 w-40" aria-label="To" />
        </>)}
        <select name="agent" defaultValue={agentOk ?? ""} className="input h-9 w-44" aria-label="Agent">
          <option value="">All agents</option>
          {inScope.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select name="source" defaultValue={sp.source ?? ""} className="input h-9 w-40" aria-label="Source">
          <option value="">All sources</option>
          {sourceList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select name="project" defaultValue={sp.project ?? ""} className="input h-9 w-44" aria-label="Project">
          <option value="">All projects</option>
          {projectList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input name="area" defaultValue={sp.area ?? ""} placeholder="Area" className="input h-9 w-36" aria-label="Area" />
      </AutoFilterForm>

      <div id="crm-snap">
        <SnapHeader title="CRM report" sub={label} />
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          {tiles.map((t) => {
            const body = (<><p className={cn("text-xs", t.hero ? "text-white/70" : "text-muted")}>{t.l}</p><p className="mt-1 text-2xl font-bold tabular-nums">{t.v}</p><div className="mt-0.5">{t.sub}</div></>);
            const cls = cn("block rounded-2xl border p-4", t.hero ? "border-navy-900 bg-navy-900 text-white [&_.text-muted]:text-white/60 [&_.text-emerald-700]:text-emerald-300" : "border-line bg-white", t.href && "transition hover:border-navy-700/40 hover:shadow-sm");
            return t.href ? <Link key={t.l} href={t.href} className={cls}>{body}</Link> : <div key={t.l} className={cls}>{body}</div>;
          })}
        </div>

        <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_1fr]">
          <Card>
            <div className="flex items-center border-b border-line px-5 py-3"><h2 className="font-semibold">Funnel</h2><span className="ml-auto text-xs text-muted">this period&apos;s new leads, where they are</span></div>
            <div className="space-y-2.5 p-5">
              {r.funnel.map((s, i) => {
                const lostN = i > 0 && s.drop ? r.funnel[i - 1]!.n - s.n : 0;
                const w = f0 ? Math.max(4, (s.n / f0) * 100) : 4;
                return (
                  <div key={s.key} className="flex items-center gap-3">
                    <span className="w-32 shrink-0 text-sm sm:w-40">{s.label}</span>
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <div className={cn("flex h-8 items-center rounded-lg px-2.5 text-sm font-bold", s.key === "converted" ? "bg-gold-400 text-navy-950" : "bg-gradient-to-r from-navy-950 to-navy-700 text-white")} style={{ width: `${w}%`, minWidth: 44 }}>{s.n.toLocaleString()}</div>
                      {s.key === "converted" ? <span className="whitespace-nowrap text-xs font-semibold text-emerald-700">{pct(s.n, f0)}% conversion</span>
                        : lostN > 0 ? <span className="hidden whitespace-nowrap text-xs text-red-600 sm:inline">−{lostN.toLocaleString()} {s.drop}</span> : null}
                    </div>
                  </div>
                );
              })}
              {!f0 && <p className="text-sm text-muted">No new leads in this period.</p>}
            </div>
          </Card>
          <Card>
            <div className="flex items-center border-b border-line px-5 py-3"><h2 className="font-semibold">Needs action now</h2><span className="ml-auto text-xs text-muted">click to open the list</span></div>
            <ul className="divide-y divide-line">
              {needs.map(([n, l, href, t]) => (
                <li key={l}><Link href={href} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-canvas/60">
                  <span className={cn("min-w-11 rounded-full px-2 py-0.5 text-center text-sm font-bold tabular-nums", n ? tone[t] : "bg-canvas text-muted")}>{n.toLocaleString()}</span>
                  <span className="flex-1">{l}</span><ArrowRight className="size-4 text-muted" />
                </Link></li>
              ))}
            </ul>
          </Card>
        </div>

        <Card className="mb-5 overflow-x-auto">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
            <h2 className="mr-2 font-semibold">Where leads come from</h2>
            {BYS.map(([v, l]) => <Link key={v} href={q({ by: v })} className={cn("rounded-full px-3 py-1 text-xs", by === v ? "bg-navy-900 text-white" : "bg-canvas text-muted hover:text-ink")}>{l}</Link>)}
            {by === "campaign" && !r.spend && <span className="ml-auto text-xs text-muted">Ad spend shows for Today, Month and Last month when Meta ad accounts are connected</span>}
          </div>
          {r.sources.length === 0 ? <EmptyState title="No new leads in this period" description="Pick a longer period or clear a filter." /> : (
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-canvas/60 text-xs uppercase tracking-wide text-muted"><tr>
                <th className="px-5 py-2 text-left">{BYS.find(([v]) => v === by)![1]}</th><th className={th}>Leads</th><th className={th}>Contacted</th><th className={th}>Interested</th><th className={th}>Visits</th><th className={th}>Converted</th><th className={th}>Conversion</th>
                {showSpend && <><th className={th}>Ad spend</th><th className="px-5 py-2 text-right">Cost / lead</th></>}
              </tr></thead>
              <tbody className="divide-y divide-line">
                {r.sources.slice(0, 25).map((g) => {
                  const conv = pct(g.converted, g.leads);
                  const filter = by === "source" ? { source: sourceList.find((s) => s.name === g.name)?.id ?? "" } : by === "area" ? { location: g.name } : by === "project" ? { project: projectList.find((p) => p.name === g.name)?.id ?? "" } : { campaign: g.name };
                  const href = g.name.startsWith("No ") ? undefined : leadsHref(Object.fromEntries(Object.entries(filter).filter(([, v]) => v)));
                  return (
                    <tr key={g.name}>
                      <td className="max-w-[320px] truncate px-5 py-2" title={g.name}>{href ? <Link href={href} className="hover:underline">{g.name}</Link> : <span className="text-muted">{g.name}</span>}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{g.leads}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{Math.round(pct(g.contacted, g.leads))}%</td>
                      <td className="px-3 py-2 text-right tabular-nums">{g.interested}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{g.visits}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{g.converted}</td>
                      <td className="px-3 py-2 text-right tabular-nums"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", conv >= 2 ? "bg-emerald-50 text-emerald-700" : "text-muted")}>{conv}%</span></td>
                      {showSpend && <><td className="px-3 py-2 text-right tabular-nums">{g.spend != null ? `Rs ${money(g.spend)}` : "—"}</td><td className="px-5 py-2 text-right tabular-nums">{g.spend != null && g.leads ? `Rs ${Math.round(g.spend / g.leads).toLocaleString()}` : "—"}</td></>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="mb-5 overflow-x-auto">
          <div className="flex items-center border-b border-line px-5 py-3"><h2 className="font-semibold">Agents</h2><span className="ml-auto text-xs text-muted">click a column to sort · a name opens their agent report</span></div>
          {agents.length === 0 ? <EmptyState title="No agent activity in this period" /> : (
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-canvas/60 text-xs uppercase tracking-wide text-muted"><tr>
                <th className="px-5 py-2 text-left">Agent</th><SortTh s="leads">New</SortTh><SortTh s="shuffled">Shuffled</SortTh><SortTh s="contacted">Contacted</SortTh><SortTh s="reply">First reply</SortTh>
                <SortTh s="calls">Calls</SortTh><SortTh s="visits">Visits</SortTh><SortTh s="meetings">Meetings</SortTh><SortTh s="deals">Converted</SortTh><th className="px-5 py-2 text-right"><Link href={q({ sort: "score" })} className={cn("hover:text-ink", sort === "score" && "text-ink underline")}>Score</Link></th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {agents.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-2"><Link href={`/reports/agent-report?id=${a.id}&period=${period === "today" || period === "week" ? "custom" : period}${period === "today" || period === "week" || period === "custom" ? `&from=${ymd(from)}&to=${ymd(to)}` : ""}`} className="flex items-center gap-2 font-medium hover:underline">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-navy-900 text-[10px] font-bold text-white">{a.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>{a.name}</Link></td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.leads}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.shuffled}{a.shuffledUntouched > 0 && <span className="ml-1 text-xs text-red-600">({a.shuffledUntouched} untouched)</span>}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", a.contactRate != null && a.contactRate < 70 && "text-red-600")}>{a.contactRate == null ? "—" : `${a.contactRate}%`}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", a.firstReplyH != null && a.firstReplyH > 2 && "text-red-600")}>{hours(a.firstReplyH)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.calls}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.visits}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.meetings}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{a.converted}</td>
                    <td className="px-5 py-2 text-right">{a.score == null ? "—" : <span className="inline-flex items-center gap-2"><span className="h-1.5 w-14 overflow-hidden rounded-full bg-canvas"><span className={cn("block h-full", a.score >= 80 ? "bg-emerald-600" : a.score >= 60 ? "bg-amber-500" : "bg-red-500")} style={{ width: `${a.score}%` }} /></span><span className="tabular-nums">{a.score}</span></span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
          <Card>
            <div className="flex flex-wrap items-center gap-x-4 border-b border-line px-5 py-3"><h2 className="font-semibold">New leads per {r.monthly ? "month" : "day"}</h2>
              <span className="ml-auto flex items-center gap-3 text-xs text-muted"><span className="flex items-center gap-1"><i className="size-2.5 rounded-sm bg-gold-600" />contacted</span><span className="flex items-center gap-1"><i className="size-2.5 rounded-sm bg-navy-900/15" />not contacted</span></span></div>
            <div className="flex h-48 items-end gap-1 px-5 pb-2 pt-5">
              {r.trend.map((t) => (
                <div key={t.label} title={`${t.label}: ${t.leads} new, ${t.contacted} contacted, ${t.converted} converted`} className="flex flex-1 flex-col justify-end">
                  <div className="relative w-full overflow-hidden rounded-t bg-navy-900/15" style={{ height: t.leads ? Math.max(3, Math.round((t.leads / maxTrend) * 160)) : 0 }}>
                    <div className="absolute inset-x-0 bottom-0 bg-gold-600" style={{ height: `${t.leads ? (t.contacted / t.leads) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-1 px-5 pb-4 text-[10px] text-muted">{r.trend.map((t, i) => <span key={t.label} className="flex-1 text-center">{r.trend.length <= 16 || i % Math.ceil(r.trend.length / 12) === 0 ? t.short : ""}</span>)}</div>
          </Card>
          <Card>
            <div className="flex items-center border-b border-line px-5 py-3"><h2 className="font-semibold">Why leads were lost</h2><span className="ml-auto text-xs text-muted">{r.lost.total} closed in this period</span></div>
            <div className="space-y-2.5 p-5">
              {r.lost.rows.length === 0 ? <p className="text-sm text-muted">No leads closed in this period.</p> : r.lost.rows.slice(0, 8).map((x) => (
                <div key={x.name} className="flex items-center gap-3 text-sm">
                  <span className="w-40 shrink-0 truncate" title={x.name}>{x.name}</span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-canvas"><span className="block h-full rounded-full bg-red-400" style={{ width: `${(x.n / maxLost) * 100}%` }} /></span>
                  <b className="w-8 text-right tabular-nums">{x.n}</b>
                </div>
              ))}
              <Link href="/reports/lost" className="inline-block pt-1 text-xs text-muted hover:text-ink">Lost reasons report →</Link>
            </div>
          </Card>
        </div>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">Detailed reports</h2>
        <div className="flex flex-wrap gap-2 text-sm">
          {[["/reports/daily", "Daily leads report"], ["/reports/weekly", "Weekly & monthly"], ["/reports/agent-report", "Agent report"], ["/reports/shuffled", "Shuffled leads"], ["/reports/visits", "Site visits"], ["/reports/agents", "Agent performance"], ["/reports/sla", "Response time"], ["/reports/sources", "Source ROI"], ["/reports/targets", "Targets"], ["/reports/lost", "Lost reasons"], ["/reports/day-reports", "Team daily reports"], ["/reports/activity", "Activity feed"]].map(([h, l]) => (
            <Link key={h} href={h!} className="rounded-lg border border-line px-3 py-1.5 hover:border-navy-700/40 hover:text-ink">{l}</Link>
          ))}
        </div>
      </Card>
    </>
  );
}
