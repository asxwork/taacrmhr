import Link from "@/components/link";
import { eachDayOfInterval, endOfDay, format, min, startOfWeek } from "date-fns";
import { CalendarCheck, CircleDot, MapPin, MessageSquare, Phone, StickyNote, Trophy, Users } from "lucide-react";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { salesPeopleIds } from "@/lib/sales-people";
import { db } from "@/lib/db";
import { usersInScope } from "@/lib/crm";
import { color as stageColor } from "@/lib/crm-shared";
import { PERIODS, resolvePeriod } from "@/lib/reports";
import { agentPerformance, agentScore, followUpLists, scoreTone } from "@/lib/agent-reports";
import { agentDay } from "@/lib/call-daily";
import { cn, fmtDateTime } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { BarList, ColumnChart } from "@/components/charts";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { FollowUpLists } from "@/components/crm/follow-up-lists";
import { CopyReport } from "@/components/reports/copy-report";
import { SnapHeader } from "@/components/reports/snap-header";
import { fieldAccess } from "@/lib/field-rules";

export const metadata = { title: "Agent report" };
const ICON: Record<string, React.ComponentType<{ className?: string }>> = { note: StickyNote, call: Phone, meeting: Users, visit: MapPin, task: CalendarCheck, email: MessageSquare, whatsapp: MessageSquare, system: CircleDot };
const TYPE_LABEL: Record<string, string> = { call: "Calls", note: "Notes", meeting: "Meetings", visit: "Site visits", task: "Tasks", email: "Emails", whatsapp: "WhatsApp" };
const hours = (h: number | null) => (h === null ? "—" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${Math.round(h / 24)} days`);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const money = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)} Lac` : n.toLocaleString("en-PK"));

/** One agent in full for a period: score and rank, leads, contact, calls, visits, deals, stages, sources, follow-ups. */
export default async function AgentReportPage({ searchParams }: { searchParams: Promise<{ id?: string; period?: string; from?: string; to?: string; who?: string }> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  // Sales team by default; "Everyone" adds Super Admins, other staff and people who have left.
  const everyone = sp.who === "all";
  const inScope = await usersInScope(user, "reports.crm", "view");
  const sales = await salesPeopleIds();
  const left = everyone && scopeFor(user, "reports.crm", "view") === "all" ? await db.user.findMany({ where: { active: false }, select: { id: true, name: true, branchId: true }, orderBy: { name: "asc" } }) : [];
  const agents = [...inScope.filter((a) => everyone || sales.has(a.id) || a.id === sp.id || (a.id === user.id && !inScope.some((x) => sales.has(x.id)))), ...left.map((a) => ({ ...a, name: `${a.name} (left)` }))];
  const id = agents.some((a) => a.id === sp.id) ? sp.id! : agents.some((a) => a.id === user.id) ? user.id : agents[0]?.id;
  const { from, to } = resolvePeriod(sp.period, sp.from, sp.to);
  const periodLabel = `${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}`;

  const picker = (
    <AutoFilterForm className="mb-6 flex flex-wrap items-end gap-2">
      <select name="id" defaultValue={id ?? ""} className="input w-56" aria-label="Agent">
        {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <select name="who" defaultValue={everyone ? "all" : ""} className="input w-48" aria-label="Who">
        <option value="">Sales team</option>
        <option value="all">Everyone (incl. left)</option>
      </select>
      <select name="period" defaultValue={sp.period ?? "month"} className="input w-40" aria-label="Period">
        {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      {sp.period === "custom" && (<>
        <input type="date" name="from" defaultValue={sp.from} className="input w-40" aria-label="From" />
        <input type="date" name="to" defaultValue={sp.to} className="input w-40" aria-label="To" />
      </>)}
      {user.isSuperAdmin && <Link href="/reports/agents" className="ml-auto self-center text-sm text-muted hover:text-ink">All agents compared →</Link>}
    </AutoFilterForm>
  );
  if (!id) return <><PageHeader title="Agent report" />{picker}<Card><EmptyState title="No agents to show" description="You can only see agents in your reporting scope." /></Card></>;

  const agent = await db.user.findUnique({ where: { id }, select: { id: true, name: true, title: true, branch: { select: { name: true } } } });
  const [all, calling, actTypes, deals, openDeals, newLeads, stages, nowBy, moves, recent, lists, phone] = await Promise.all([
    agentPerformance(from, to),
    agentDay(id, from, to),
    db.activity.groupBy({ by: ["type"], where: { OR: [{ ownerId: id }, { createdById: id }], type: { not: "system" }, doneAt: { gte: from, lte: to } }, _count: true }),
    db.deal.findMany({ where: { ownerId: id, closedAt: { gte: from, lte: to }, stage: { kind: "won" } }, select: { id: true, title: true, value: true, commissionAmount: true, agentSharePct: true, closedAt: true } }),
    db.deal.aggregate({ where: { ownerId: id, stage: { kind: "open" } }, _count: true, _sum: { value: true } }),
    db.lead.findMany({ where: { ownerId: id, createdAt: { gte: from, lte: to }, OR: [{ reshuffledAt: null }, { reshuffledAt: { lt: from } }, { reshuffledAt: { gt: to } }] }, select: { createdAt: true, location: true, campaign: true, sourceInfo: true, projectName: true, project: { select: { name: true } }, status: { select: { kind: true, systemKey: true, name: true } }, source: { select: { name: true } } } }),
    db.leadStatus.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, color: true } }),
    db.lead.groupBy({ by: ["statusId"], where: { ownerId: id }, _count: true }),
    db.leadEvent.findMany({ where: { kind: "stage", byId: id, at: { gte: from, lte: to } }, select: { toId: true } }),
    db.activity.findMany({ where: { OR: [{ ownerId: id }, { createdById: id }], type: { not: "system" } }, include: { lead: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" }, take: 25 }),
    followUpLists({ ownerId: id }, from, 25),
    fieldAccess(user),
  ]);
  const { shuffledReport } = await import("@/lib/shuffled-report");
  const shuf = await shuffledReport({ ownerId: id }, from, to);
  const ranked = all.filter((r) => sales.has(r.id) || r.id === id).map((r) => ({ ...r, score: agentScore(r) })).sort((a, b) => b.score - a.score);
  const rank = ranked.findIndex((r) => r.id === id) + 1;
  const row = ranked.find((r) => r.id === id) ?? { open: 0, newLeads: 0, contactedNew: 0, avgFirstResponseH: null, neverContacted: 0, calls: 0, callsWithNotes: 0, callDays: 0, followUpsDue: 0, onTime: 0, late: 0, overdueNow: 0, noNextStep: 0, stale: 0, closedNoContact: 0, converted: 0, score: 0 };
  const team = ranked.length ? { contact: Math.round(ranked.reduce((s, r) => s + pct(r.contactedNew, r.newLeads), 0) / ranked.length), score: Math.round(ranked.reduce((s, r) => s + r.score, 0) / ranked.length) } : { contact: 0, score: 0 };

  const count = (t: string) => actTypes.find((a) => a.type === t)?._count ?? 0;
  const visits = count("visit"), meetings = count("meeting");
  const dealValue = deals.reduce((s, d) => s + (d.value ?? 0), 0);
  const commission = deals.reduce((s, d) => s + (d.commissionAmount ?? 0) * ((d.agentSharePct ?? 100) / 100), 0);
  const days = eachDayOfInterval({ start: from, end: min([to, endOfDay(new Date())]) });
  // Long periods: weeks (up to ~4 months) or months, so the chart stays readable.
  const bucket = days.length > 120 ? "month" : days.length > 45 ? "week" : "day";
  const keyOf = (d: Date) => bucket === "month" ? format(d, "yyyy-MM") : bucket === "week" ? format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd") : format(d, "yyyy-MM-dd");
  const buckets = [...new Set(days.map(keyOf))];
  const perKey = newLeads.reduce((m, l) => m.set(keyOf(l.createdAt), (m.get(keyOf(l.createdAt)) ?? 0) + 1), new Map<string, number>());
  const leadsPerDay = buckets.map((k) => {
    const d = new Date(`${k.length === 7 ? `${k}-01` : k}T12:00:00`);
    return { label: bucket === "month" ? format(d, "MMMM yyyy") : bucket === "week" ? `Week of ${format(d, "d MMM")}` : format(d, "EEE d MMM"), short: bucket === "month" ? format(d, "MMM") : bucket === "week" ? format(d, "d MMM") : format(d, days.length > 14 ? "d" : "EEE d"), value: perKey.get(k) ?? 0 };
  });
  const sources = [...newLeads.reduce((m, l) => m.set(l.source?.name ?? "No source", (m.get(l.source?.name ?? "No source") ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  // Area / ad / project: how many of their new leads, and how they're doing now (still new, working, converted, closed).
  const groupBy = (key: (l: (typeof newLeads)[number]) => string | null | undefined) => {
    const m = new Map<string, { n: number; fresh: number; working: number; won: number; closed: number }>();
    for (const l of newLeads) {
      const k = key(l)?.trim() || "Not given";
      const g = m.get(k) ?? { n: 0, fresh: 0, working: 0, won: 0, closed: 0 };
      g.n++;
      if (l.status.kind === "converted") g.won++; else if (l.status.kind === "junk") g.closed++; else if (l.status.systemKey === "new" || /^new request$/i.test(l.status.name)) g.fresh++; else g.working++;
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => (a[0] === "Not given" ? 1 : b[0] === "Not given" ? -1 : b[1].n - a[1].n));
  };
  const byArea = groupBy((l) => l.location);
  const byAd = groupBy((l) => l.campaign || l.sourceInfo);
  const byProject = groupBy((l) => l.project?.name ?? l.projectName);
  const movedTo = moves.reduce((m, e) => m.set(e.toId ?? "", (m.get(e.toId ?? "") ?? 0) + 1), new Map<string, number>());
  const stageRows = stages.map((s) => ({ ...s, now: nowBy.find((r) => r.statusId === s.id)?._count ?? 0, moved: movedTo.get(s.id) ?? 0 })).filter((s) => s.now || s.moved);
  const maxNow = Math.max(1, ...stageRows.map((r) => r.now));
  const contactRate = pct(row.contactedNew, row.newLeads);
  const onTimeRate = row.followUpsDue ? pct(row.onTime, row.followUpsDue) : null;

  const text = [
    `*AGENT REPORT – ${agent?.name} (${periodLabel})*`,
    `Score = *${row.score}/100*${ranked.length > 1 ? ` · rank ${rank} of ${ranked.length}` : ""}`,
    `New leads = *${row.newLeads}* · contacted ${row.contactedNew} (${contactRate}%)`,
    ...(shuf.total ? [`Shuffled leads = *${shuf.total}* · contacted ${shuf.contacted} · untouched ${shuf.untouched}`] : []),
    `First response = ${hours(row.avgFirstResponseH)}`,
    `Calls logged = *${row.calls}* · dialer ${calling.calls} · reached ${calling.reached} (${calling.reachPct}%) · talk ${calling.talkMin} min`,
    `Site visits = ${visits} · Meetings = ${meetings}`,
    ...(byArea.some(([k]) => k !== "Not given") ? [`Top areas = ${byArea.filter(([k]) => k !== "Not given").slice(0, 4).map(([k, g]) => `${k} ${g.n}`).join(" · ")}`] : []),
    ...(byAd.some(([k]) => k !== "Not given") ? [`Top ads = ${byAd.filter(([k]) => k !== "Not given").slice(0, 3).map(([k, g]) => `${k} ${g.n}`).join(" · ")}`] : []),
    `Converted = *${row.converted}* · Deals won = ${deals.length}${dealValue ? ` (${money(dealValue)})` : ""}`,
    `Follow-ups on time = ${onTimeRate === null ? "—" : `${onTimeRate}%`} · Overdue now = ${row.overdueNow}`,
    `Open leads = ${row.open} · Never contacted = ${row.neverContacted} · No next step = ${row.noNextStep}`,
  ].join("\n");

  const kpis: [string, string | number, string, "good" | "bad" | null][] = [
    ["New leads", row.newLeads, `${row.contactedNew} contacted · ${contactRate}%`, row.newLeads && contactRate < 70 ? "bad" : null],
    ["First response", hours(row.avgFirstResponseH), "average, new leads", (row.avgFirstResponseH ?? 0) > 24 ? "bad" : row.avgFirstResponseH !== null && row.avgFirstResponseH <= 1 ? "good" : null],
    ["Calls logged", row.calls, `${pct(row.callsWithNotes, row.calls)}% with notes · ${calling.calls} dialer calls`, row.open && !row.calls ? "bad" : null],
    ["Shuffled leads", shuf.total, shuf.total ? `${shuf.contacted} contacted · ${shuf.untouched} untouched · ${shuf.converted} won` : "none given in this period", shuf.untouched > shuf.contacted ? "bad" : null],
    ["Site visits & meetings", `${visits} · ${meetings}`, "site visits · meetings", null],
    ["Converted", row.converted, `${deals.length} deals won${dealValue ? ` · ${money(dealValue)}` : ""}`, row.converted ? "good" : null],
    ["Open leads", row.open, `${row.neverContacted} never contacted · ${row.noNextStep} no next step`, row.neverContacted ? "bad" : null],
    ["Follow-ups on time", onTimeRate === null ? "—" : `${onTimeRate}%`, `${row.onTime} of ${row.followUpsDue} due · ${row.overdueNow} overdue now`, onTimeRate !== null && onTimeRate < 70 ? "bad" : null],
  ];

  return (
    <>
      <PageHeader eyebrow="Agent report" title={agent?.name ?? "Agent"} description={[agent?.title, agent?.branch?.name, periodLabel].filter(Boolean).join(" · ")}
        actions={<><a href={`/api/reports/scorecard?agent=${id}&month=${format(from, "yyyy-MM")}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas">Scorecard PDF</a><CopyReport target="report-snap" text={text} fileName={`Agent report ${agent?.name} ${format(from, "d MMM")}`} /></>} />
      {picker}

      <div id="report-snap">
        <SnapHeader title={`Agent report · ${agent?.name}`} sub={periodLabel} />
        <div className="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
          <div className="flex flex-col justify-between rounded-2xl bg-navy-950 p-5 text-white">
            <div className="flex items-center gap-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-sm font-semibold text-navy-950">{(agent?.name ?? "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
              <div className="min-w-0"><p className="truncate font-semibold">{agent?.name}</p><p className="truncate text-xs text-white/60">{[agent?.title, agent?.branch?.name].filter(Boolean).join(" · ") || "Agent"}</p></div>
            </div>
            <div className="mt-5 flex items-end gap-4">
              <div><p className="text-xs uppercase tracking-[0.14em] text-white/60">Score</p><p className="font-display text-5xl font-semibold tabular-nums">{row.score}<span className="text-xl text-white/50">/100</span></p></div>
              {ranked.length > 1 && <div className="mb-1.5 flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm">{rank <= 3 && <Trophy className="size-4 text-gold-400" />}Rank {rank} of {ranked.length}</div>}
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15"><div className={cn("h-full rounded-full", row.score >= 80 ? "bg-emerald-400" : row.score >= 60 ? "bg-amber-300" : "bg-red-400")} style={{ width: `${row.score}%` }} /></div>
            <p className="mt-2 text-xs text-white/60">Team average {team.score} · contact rate {contactRate}% vs team {team.contact}%</p>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {kpis.map(([l, v, sub, tone]) => (
              <Card key={l} className={cn("p-4", tone === "bad" && "border-red-200")}>
                <p className="text-xs text-muted">{l}</p>
                <p className={cn("mt-1 text-2xl font-semibold tabular-nums", tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-700" : "")}>{v}</p>
                <p className="mt-0.5 text-xs text-muted">{sub}</p>
              </Card>
            ))}
          </div>
        </div>

        <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">New leads per {bucket}</h2><ColumnChart data={leadsPerDay} unit="leads" /></Card>
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Dialer calls</h2>
            <dl className="mb-4 grid grid-cols-4 gap-2">
              {([["Calls", calling.calls], ["Reached", `${calling.reachPct}%`], ["Interested", calling.interested], ["Avg call", calling.avgSec ? `${Math.floor(calling.avgSec / 60)}:${String(calling.avgSec % 60).padStart(2, "0")}` : "—"]] as const).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas px-3 py-2"><dt className="text-[11px] uppercase tracking-wide text-muted">{k}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd></div>
              ))}
            </dl>
            <BarList rows={calling.outcomes.slice(0, 6).map((o) => ({ name: o.label, value: o.n, display: String(o.n), sub: `${pct(o.n, calling.calls)}%` }))} empty="No calls in this period." />
          </Card>
        </div>

        <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
          <Card className="overflow-hidden xl:col-span-2">
            <div className="border-b border-line px-5 py-3"><h2 className="text-sm font-semibold">Their leads by stage</h2><p className="text-xs text-muted" data-snap-hide>Click a number to open those leads.</p></div>
            {stageRows.length === 0 ? <p className="px-5 py-4 text-sm text-muted">No leads.</p> : (
              <table className="w-full text-sm">
                <thead className="bg-canvas/60 text-left text-xs text-muted"><tr><th className="px-5 py-2 font-medium">Stage</th><th className="px-3 py-2 text-right font-medium">Now</th><th className="px-5 py-2 text-right font-medium" title="Times they moved a lead into this stage in the period">Moved here</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {stageRows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-5 py-2"><span className="inline-flex items-center gap-2"><span className={`size-2.5 rounded-full ${stageColor(r.color ?? "slate").dot}`} />{r.name}</span></td>
                      <td className="px-3 py-2 text-right tabular-nums"><span className="inline-flex items-center justify-end gap-2"><span className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-canvas sm:block"><span className={`block h-full rounded-full ${stageColor(r.color ?? "slate").bar}`} style={{ width: `${(r.now / maxNow) * 100}%` }} /></span>{r.now ? <Link href={`/crm/leads?owner=${id}&stage=${r.id}`} className="w-10 font-medium hover:underline">{r.now}</Link> : <span className="w-10 text-muted/50">·</span>}</span></td>
                      <td className="px-5 py-2 text-right tabular-nums">{r.moved || <span className="text-muted/50">·</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <div className="space-y-6">
            <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Where their leads came from</h2><BarList rows={sources.slice(0, 8).map(([name, n]) => ({ name, value: n, display: String(n) }))} empty="No new leads in this period." /></Card>
            <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">What they logged</h2><BarList rows={actTypes.filter((a) => TYPE_LABEL[a.type]).sort((a, b) => b._count - a._count).map((a) => ({ name: TYPE_LABEL[a.type]!, value: a._count, display: String(a._count) }))} empty="Nothing logged in this period." /></Card>
          </div>
        </div>

        {newLeads.length > 0 && (
          <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
            {([["Leads by area", byArea, "area"], ["Leads by ad / campaign", byAd, "ad"], ["Leads by project", byProject, "project"]] as const).map(([title, rows]) => (
              <Card key={title} className="overflow-hidden">
                <div className="border-b border-line px-5 py-3"><h2 className="text-sm font-semibold">{title}</h2><p className="text-xs text-muted">New leads in this period and where they are now</p></div>
                <div className="max-h-80 overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-canvas text-left text-[11px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-1.5 font-medium">Name</th><th className="px-2 py-1.5 text-right font-medium">Leads</th><th className="px-2 py-1.5 text-right font-medium" title="Still in New Request">New</th><th className="px-2 py-1.5 text-right font-medium">Working</th><th className="px-2 py-1.5 text-right font-medium">Won</th><th className="px-4 py-1.5 text-right font-medium">Closed</th></tr></thead>
                    <tbody className="divide-y divide-line">
                      {rows.slice(0, 40).map(([name, g]) => (
                        <tr key={name} className={cn(name === "Not given" && "text-muted")}>
                          <td className="max-w-[12rem] truncate px-4 py-1.5" title={name}>{name}</td>
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{g.n}</td>
                          <td className={cn("px-2 py-1.5 text-right tabular-nums", g.fresh && "text-red-600")}>{g.fresh || "·"}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{g.working || "·"}</td>
                          <td className={cn("px-2 py-1.5 text-right tabular-nums", g.won && "font-semibold text-emerald-700")}>{g.won || "·"}</td>
                          <td className="px-4 py-1.5 text-right tabular-nums text-muted">{g.closed || "·"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
          </div>
        )}

        {(deals.length > 0 || openDeals._count > 0) && (
          <Card className="mb-6 overflow-hidden">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-5 py-3 text-sm">
              <h2 className="font-semibold">Deals</h2>
              <span className="text-muted">Won in period: <b className="text-ink">{deals.length}</b>{dealValue ? ` · ${money(dealValue)}` : ""}</span>
              {commission > 0 && <span className="text-muted">Their commission: <b className="text-ink">{money(Math.round(commission))}</b></span>}
              <span className="text-muted">Open pipeline: <b className="text-ink">{openDeals._count}</b>{openDeals._sum.value ? ` · ${money(openDeals._sum.value)}` : ""}</span>
            </div>
            {deals.length > 0 && <ul className="divide-y divide-line text-sm">{deals.map((d) => <li key={d.id} className="flex items-center gap-3 px-5 py-2"><Link href={`/crm/deals/${d.id}`} className="flex-1 truncate font-medium hover:underline">{d.title}</Link><span className="text-xs text-muted">{d.closedAt && format(d.closedAt, "d MMM")}</span><span className="w-24 text-right tabular-nums">{d.value ? money(d.value) : "—"}</span></li>)}</ul>}
          </Card>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0"><FollowUpLists lists={lists} showOwner={false} phoneMode={phone["lead.phone"]} limit={25} /></div>
        <Card className="overflow-hidden xl:sticky xl:top-6">
          <h2 className="border-b border-line px-5 py-3 text-sm font-semibold">Recent activity</h2>
          {recent.length === 0 ? <p className="px-5 py-4 text-sm text-muted">Nothing logged yet.</p> : (
            <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
              {recent.map((a) => {
                const Icon = ICON[a.type] ?? CircleDot;
                const planned = a.dueAt && !a.doneAt;
                return (
                  <li key={a.id} className="flex gap-3 px-5 py-2.5 text-sm">
                    <Icon className={cn("mt-0.5 size-4 shrink-0", planned ? "text-gold-600" : "text-navy-900")} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{a.subject}</span>
                      <span className="block truncate text-xs text-muted">{planned ? `Planned for ${fmtDateTime(a.dueAt)}` : fmtDateTime(a.doneAt ?? a.createdAt)}{a.lead && <> · <Link href={`/crm/leads/${a.lead.id}`} className="hover:underline">{a.lead.name}</Link></>}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <p className="mt-3 text-xs text-muted">Score out of 100: contacting new leads 30, follow-ups on time 25, converting 20 (10% conversion = full marks), fast first response 15, no neglected leads 10. <span className={cn("rounded px-1", scoreTone(80))}>80+</span> great · <span className={cn("rounded px-1", scoreTone(60))}>60+</span> fine · below 60 needs help.</p>
    </>
  );
}
