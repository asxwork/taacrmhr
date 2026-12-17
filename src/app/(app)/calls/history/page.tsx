import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { format, startOfDay, startOfMonth, subDays } from "date-fns";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { callAgentScope, isCallSupervisor } from "@/lib/calls";
import { db } from "@/lib/db";
import { memo } from "@/lib/memo";
import { OLD_OUTCOMES, dialerOutcomes, outcome } from "@/lib/calls";
import { fmtPhone } from "@/lib/crm-shared";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { BulkAll, BulkBar, BulkTick } from "@/components/calls/bulk-bar";
import { addCallFollowUp, bulkCallLogs, countDuplicateLogs, deleteDuplicateLogs } from "../actions";
import { FollowUpForm } from "@/components/calls/follow-up-form";
import { can as canDo } from "@/lib/permissions";

export const metadata = { title: "Call history" };

const PAGE = 200;

/**
 * Calls → Call history: every call and WhatsApp attempt (own for agents, everyone's for supervisors), filtered by
 * dates, campaign, agent, result or a name / number.
 */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ date?: string; from?: string; to?: string; campaign?: string; batch?: string; agent?: string; outcome?: string; q?: string; page?: string }> }) {
  const user = await requirePermission("calls");
  const sp = await searchParams;
  const allOutcomes = await dialerOutcomes({ withHidden: true });
  const pickable = allOutcomes.filter((o) => !o.hidden);
  // Everyone (company-wide), a supervisor's team (their "Reports to" chain) or just me.
  const team = user.isSuperAdmin || scopeFor(user, "calls", "view") === "all" ? undefined : isCallSupervisor(user) ? await callAgentScope(user) : [user.id];
  const all = !team || team.length > 1;
  const mine = (o: Record<string, unknown> = {}) => (team ? { agentId: sp.agent && team.includes(sp.agent) ? sp.agent : { in: team }, ...o } : { ...(sp.agent ? { agentId: sp.agent } : {}), ...o });
  const parse = (v: string | undefined) => { const d = v ? startOfDay(new Date(`${v}T00:00:00`)) : null; return d && !Number.isNaN(+d) ? d : null; };
  const from = parse(sp.from ?? sp.date) ?? startOfDay(new Date());
  const toDay = parse(sp.to ?? sp.date) ?? from;
  const day = from;
  const end = new Date(Math.max(+toDay, +from) + 86_400_000);
  const oneDay = +end - +from === 86_400_000;
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number(sp.page) || 1);
  // A batch means both its rounds.
  let batchIds: string[] | null = null;
  if (sp.batch) {
    const { rootBatch, secondRoundOf } = await import("@/lib/call-batch-report");
    const root = await rootBatch(sp.batch);
    const r2 = root ? await secondRoundOf(root) : null;
    batchIds = root ? [root.id, ...(r2 ? [r2.id] : [])] : [sp.batch];
  }
  const base: Prisma.CallLogWhereInput = {
    startedAt: { gte: from, lt: end },
    ...mine(),
    ...(sp.campaign ? { campaignId: sp.campaign } : {}),
    ...(batchIds ? { target: { batchId: { in: batchIds } } } : {}),
    ...(q ? { OR: [{ phone: { contains: q } }, { notes: { contains: q } }, { target: { name: { contains: q } } }] } : {}),
  };
  const where: Prisma.CallLogWhereInput = { ...base, ...(sp.outcome ? { outcome: sp.outcome } : {}) };
  // Choices for the filters: campaigns I called in (supervisors: all) and, for supervisors, the agents.
  // These scan the whole call log, so they're kept for 10 minutes; the calls themselves load fresh every time.
  const [logs, total, byOutcome, talk, agentCount, campaigns, agentList, batchList] = await Promise.all([
    db.callLog.findMany({ where, include: { target: { select: { name: true, round: true, batchId: true } } }, orderBy: { startedAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    db.callLog.count({ where }),
    db.callLog.groupBy({ by: ["outcome"], where: base, _count: true }),
    db.callLog.aggregate({ where, _sum: { durationSec: true } }),
    all ? db.callLog.groupBy({ by: ["agentId"], where }).then((g) => g.length) : Promise.resolve(1),
    memo(`callHistCamps:${team ? team.join(",") : "all"}`, 600_000, async () => {
      const used = (await db.callLog.groupBy({ by: ["campaignId"], where: team ? { agentId: { in: team } } : {} })).map((g) => g.campaignId).filter((x): x is string => !!x);
      return db.callCampaign.findMany({ where: { id: { in: used } }, orderBy: { createdAt: "desc" }, select: { id: true, name: true } });
    }),
    all ? memo(`callHistAgents:${team ? team.join(",") : "all"}`, 600_000, async () => db.user.findMany({ where: { id: { in: (await db.callLog.groupBy({ by: ["agentId"], where: { startedAt: { gte: new Date(Date.now() - 90 * 86_400_000) }, ...(team ? { agentId: { in: team } } : {}) } })).map((g) => g.agentId) } }, orderBy: { name: "asc" }, select: { id: true, name: true } })) : Promise.resolve([] as { id: string; name: string }[]),
    sp.campaign ? db.callBatch.findMany({ where: { campaignId: sp.campaign, ...(team ? { assigneeId: { in: team } } : {}), NOT: { name: { startsWith: "2nd round" } } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }) : Promise.resolve([] as { id: string; name: string }[]),
  ]);
  const batchRows = new Map((await db.callBatch.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.target?.batchId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, createdAt: true } })).map((b) => [b.id, b]));
  // A number that moved to a 2nd-round batch: its calls before that belong to the 1st round of the original batch.
  const batchLabel = (id: string, at: Date) => { const b = batchRows.get(id); if (!b) return "Batch"; return b.name.startsWith("2nd round · ") ? (+at < +b.createdAt ? `${b.name.slice(12)} · round 1` : `${b.name.slice(12)} · round 2`) : b.name; };
  const totalAll = byOutcome.reduce((a, o) => a + o._count, 0);
  const cnt = (...o: string[]) => byOutcome.filter((x) => o.includes(x.outcome)).reduce((a, x) => a + x._count, 0);
  const reached = byOutcome.filter((x) => outcome(x.outcome)?.reached).reduce((a, x) => a + x._count, 0);
  const talkMin = Math.round((talk._sum.durationSec ?? 0) / 60);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const params = (o: Record<string, string | number | undefined>) => { const p = new URLSearchParams(Object.entries({ from: sp.from ?? sp.date, to: sp.to ?? sp.date, campaign: sp.campaign, batch: sp.batch, agent: sp.agent, outcome: sp.outcome, q: q || undefined, ...o }).filter(([, v]) => v !== undefined && v !== "") as [string, string][]); return p.size ? `?${p}` : ""; };
  const ymd = (d: Date) => format(d, "yyyy-MM-dd");
  const today = startOfDay(new Date());
  const ranges = [["Today", today, today], ["Yesterday", subDays(today, 1), subDays(today, 1)], ["Last 7 days", subDays(today, 6), today], ["This month", startOfMonth(today), today], ["Last 30 days", subDays(today, 29), today]] as const;
  const exportHref = `/api/export/calls${params({ page: undefined, from: ymd(from), to: ymd(toDay) })}`;
  const campName = new Map(campaigns.map((c) => [c.id, c.name]));
  const canAdd = canDo(user, "calls", "edit");
  const dupes = user.isSuperAdmin && oneDay ? await countDuplicateLogs(day, end) : 0;
  const agents = new Map((await db.user.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.agentId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return (
    <>
      <PageHeader title="Call history" description={`${total.toLocaleString()} call(s) ${oneDay ? `on ${format(day, "EEEE d MMMM")}` : `from ${format(from, "d MMM")} to ${format(toDay, "d MMM yyyy")}`}${pages > 1 ? ` · page ${page} of ${pages}` : ""}`}
        actions={<div className="flex flex-wrap items-center gap-2">
          <a href={exportHref} download className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800"><Download className="size-4" /> Excel</a>
          <Link href={`/calls/reports/agent/${sp.agent && all ? sp.agent : user.id}?from=${format(from, "yyyy-MM-dd")}&to=${format(toDay, "yyyy-MM-dd")}${sp.campaign ? `&campaign=${sp.campaign}` : ""}`} className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm hover:bg-canvas">{sp.agent && all ? "Agent report" : "My report"}</Link>
          {dupes > 0 && (
            <form action={deleteDuplicateLogs}><input type="hidden" name="date" value={format(day, "yyyy-MM-dd")} />
              <button className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-sm text-red-700 hover:bg-red-50" title="Same agent, number and result within 10 minutes: keeps the first">Delete duplicates ({dupes})</button>
            </form>
          )}
        </div>} />
      <AutoFilterForm className="mb-4 flex flex-wrap items-center gap-2">
        <input type="date" name="from" defaultValue={format(from, "yyyy-MM-dd")} className="input h-9 w-40" aria-label="From" />
        <input type="date" name="to" defaultValue={format(toDay, "yyyy-MM-dd")} className="input h-9 w-40" aria-label="To" />
        <select name="campaign" defaultValue={sp.campaign ?? ""} className="input h-9 w-52" aria-label="Campaign">
          <option value="">All campaigns</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {sp.campaign && batchList.length > 0 && (
          <select name="batch" defaultValue={sp.batch ?? ""} className="input h-9 w-52" aria-label="Batch">
            <option value="">All batches</option>
            {batchList.map((b) => <option key={b.id} value={b.id}>{b.name} (both rounds)</option>)}
          </select>
        )}
        {all && (
          <select name="agent" defaultValue={sp.agent ?? ""} className="input h-9 w-44" aria-label="Agent">
            <option value="">All agents</option>
            {agentList.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        <select name="outcome" defaultValue={sp.outcome ?? ""} className="input h-9 w-48" aria-label="Result">
          <option value="">All results</option>
          {[...allOutcomes, ...OLD_OUTCOMES].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <input name="q" defaultValue={q} placeholder="Name, number or remark" className="input h-9 w-52" aria-label="Search" />
        {(sp.campaign || sp.agent || sp.outcome || q || !oneDay || sp.from) && <Link href="/calls/history" className="text-sm text-muted hover:text-ink hover:underline">Clear</Link>}
      </AutoFilterForm>
      <div className="mb-4 flex flex-wrap gap-1.5 text-xs">
        {ranges.map(([l, a, b]) => {
          const on = ymd(from) === ymd(a) && ymd(toDay) === ymd(b);
          return <Link key={l} href={`/calls/history${params({ from: ymd(a), to: ymd(b), page: undefined })}`} className={cn("rounded-full border px-3 py-1", on ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface text-muted hover:text-ink")}>{l}</Link>;
        })}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {([
          ["Calls", totalAll.toLocaleString(), sp.outcome ? `${total.toLocaleString()} with this result` : `${(totalAll / Math.max(1, Math.round((+end - +from) / 86_400_000))).toFixed(0)} a day`, ""],
          ["Reached", `${totalAll ? Math.round((reached / totalAll) * 100) : 0}%`, `${reached.toLocaleString()} answered`, "text-emerald-700"],
          ["Interested", cnt("interested").toLocaleString(), totalAll ? `${((cnt("interested") / totalAll) * 100).toFixed(1)}% of calls` : "—", "text-emerald-700"],
          ["Call backs", cnt("callback").toLocaleString(), "asked to call again", "text-sky-700"],
          ["Not reached", cnt("not_answered", "busy", "voicemail", "switched_off", "wrong_number").toLocaleString(), "no answer · busy · voicemail · off · wrong", "text-amber-700"],
          ["Talk time", talkMin >= 120 ? `${(talkMin / 60).toFixed(1)} h` : `${talkMin} min`, all ? `${agentCount} agent(s)` : "your calls", ""],
        ] as const).map(([l, v, sub, t]) => <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", t)}>{v}</p><p className="truncate text-xs text-muted">{sub}</p></Card>)}
      </div>
      {byOutcome.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          <Link href={`/calls/history${params({ outcome: undefined, page: undefined })}`} className={cn("rounded-full border px-3 py-1 text-xs", !sp.outcome ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface text-muted hover:text-ink")}>All results <span className="tabular-nums opacity-70">{totalAll}</span></Link>
          {[...byOutcome].sort((a, b) => b._count - a._count).map((o) => (
            <Link key={o.outcome} href={`/calls/history${params({ outcome: o.outcome, page: undefined })}`} className={cn("rounded-full border px-3 py-1 text-xs", sp.outcome === o.outcome ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas")}>
              <span className={cn("mr-1.5 inline-block size-2 rounded-full", outcome(o.outcome)?.tone === "green" ? "bg-emerald-500" : outcome(o.outcome)?.tone === "red" ? "bg-red-500" : outcome(o.outcome)?.tone === "blue" ? "bg-sky-500" : outcome(o.outcome)?.tone === "violet" ? "bg-violet-500" : outcome(o.outcome)?.tone === "teal" ? "bg-teal-500" : "bg-amber-400")} />
              {outcome(o.outcome)?.label ?? o.outcome} <span className="tabular-nums opacity-70">{o._count}</span>
            </Link>
          ))}
        </div>
      )}
      <Card className="overflow-x-auto">
        {logs.length === 0 ? <EmptyState title="No calls match" description="Change the dates or filters." /> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{user.isSuperAdmin && <th className="w-10 px-4 py-2.5"><BulkAll form="bulk-logs" /></th>}<th className="px-4 py-2.5">Time</th><th className="px-4 py-2.5">Who</th>{all && <th className="px-4 py-2.5">Agent</th>}<th className="px-4 py-2.5">Campaign · batch</th><th className="px-4 py-2.5">Outcome</th><th className="px-4 py-2.5">Talk</th><th className="px-4 py-2.5">Notes</th>{canAdd && <th className="px-4 py-2.5" />}</tr></thead>
            <tbody className="divide-y divide-line">
              {logs.map((l, i) => [
                !oneDay && (i === 0 || format(logs[i - 1]!.startedAt, "yyyy-MM-dd") !== format(l.startedAt, "yyyy-MM-dd")) && (
                  <tr key={`d${l.id}`} className="bg-canvas/70"><td colSpan={9} className="px-4 py-1.5 text-xs font-semibold">{format(l.startedAt, "EEEE d MMMM yyyy")}</td></tr>
                ),
                <tr key={l.id} className="hover:bg-canvas/40">
                  {user.isSuperAdmin && <td className="px-4 py-2"><BulkTick form="bulk-logs" id={l.id} label={l.target?.name ?? l.phone} /></td>}
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums">{format(l.startedAt, "h:mm a")}</td>
                  <td className="px-4 py-2"><span className="font-medium">{l.target?.name ?? "—"}</span><span className="block font-mono text-xs text-muted">{fmtPhone(l.phone)}</span></td>
                  {all && <td className="px-4 py-2">{agents.get(l.agentId) ?? "—"}</td>}
                  <td className="max-w-48 px-4 py-2 text-xs text-muted"><span className="block truncate">{l.campaignId ? campName.get(l.campaignId) ?? "Deleted campaign" : "—"}</span>{l.target?.batchId && <Link href={`/calls/batches/${l.target.batchId}`} className="block truncate hover:underline">{batchLabel(l.target.batchId, l.startedAt)}</Link>}</td>
                  <td className="px-4 py-2"><Badge tone={outcome(l.outcome)?.reached ? "green" : "neutral"}>{outcome(l.outcome)?.label ?? l.outcome}</Badge>{l.channel === "whatsapp" && <span className="ml-1 text-xs text-teal-600">WhatsApp</span>}</td>
                  <td className="px-4 py-2 tabular-nums text-xs">{l.durationSec ? `${Math.floor(l.durationSec / 60)}:${String(l.durationSec % 60).padStart(2, "0")}` : "—"}</td>
                  <td className="max-w-xs px-4 py-2 text-xs text-muted"><span className="line-clamp-3 whitespace-pre-line">{l.notes ?? ""}</span></td>
                  {canAdd && <td className="px-4 py-2 text-right">{(l.agentId === user.id || all) && <FollowUpForm action={addCallFollowUp} logId={l.id} hasNumber={!!l.targetId} outcomes={pickable.map((o) => ({ value: o.value, label: o.label }))} />}</td>}
                </tr>,
              ])}
            </tbody>
          </table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2.5 text-sm text-muted">
            <span className="mr-2">{((page - 1) * PAGE + 1).toLocaleString()}–{Math.min(page * PAGE, total).toLocaleString()} of {total.toLocaleString()}</span>
            {page > 1 && <Link href={`/calls/history${params({ page: 1 })}`} className="rounded border border-line px-2 py-1 hover:bg-canvas">First</Link>}
            {page > 1 && <Link href={`/calls/history${params({ page: page - 1 })}`} className="rounded border border-line px-2 py-1 hover:bg-canvas">Previous</Link>}
            {page < pages && <Link href={`/calls/history${params({ page: page + 1 })}`} className="rounded border border-line px-2 py-1 hover:bg-canvas">Next</Link>}
            {page < pages && <Link href={`/calls/history${params({ page: pages })}`} className="rounded border border-line px-2 py-1 hover:bg-canvas">Last</Link>}
          </div>
        )}
      </Card>
      {user.isSuperAdmin && <BulkBar form="bulk-logs" action={bulkCallLogs} noun="call history entr(ies)" ops={[{ value: "delete", label: "Delete", danger: true }]} />}
    </>
  );
}
