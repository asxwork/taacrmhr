import { format } from "date-fns";
import { db } from "@/lib/db";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { fmtPKR } from "@/lib/crm-shared";
import { PERIODS, resolvePeriod } from "@/lib/reports";
import { Card, PageHeader } from "@/components/ui";
import { BarList } from "@/components/charts";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { lostReasons } from "@/lib/lost-reasons";
import { saveLostReasons } from "./actions";

export const metadata = { title: "Lost-reason analysis" };

type SP = { period?: string; from?: string; to?: string };
type Row = { name: string; value: number; display: string; sub?: string };

/** Count rows by a key, biggest first. */
function tally<T>(items: T[], key: (x: T) => string, amount?: (x: T) => number): Row[] {
  const m = new Map<string, { n: number; v: number }>();
  for (const x of items) { const k = key(x); const e = m.get(k) ?? { n: 0, v: 0 }; e.n++; e.v += amount?.(x) ?? 0; m.set(k, e); }
  return [...m].map(([name, e]) => ({ name, value: e.n, display: String(e.n), sub: amount && e.v ? fmtPKR(e.v) : undefined })).sort((a, b) => b.value - a.value).slice(0, 12);
}

/** Reports → Lost reasons: why deals are lost and leads closed — by reason, source and agent. */
export default async function LostReasonsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("reports.lost");
  const sp = await searchParams;
  const { from, to } = resolvePeriod(sp.period, sp.from, sp.to);
  const scope = (await scopeWhere(user, "reports.lost"))!;
  const [deals, leads, wonCount] = await Promise.all([
    db.deal.findMany({ where: { ...scope, stage: { kind: "lost" }, closedAt: { gte: from, lte: to } }, select: { lostReason: true, value: true, source: { select: { name: true } }, owner: { select: { name: true } } } }),
    db.lead.findMany({ where: { ...scope, status: { kind: "junk" }, OR: [{ statusChangedAt: { gte: from, lte: to } }, { statusChangedAt: null, updatedAt: { gte: from, lte: to } }] }, select: { closeReason: true, projectName: true, project: { select: { name: true } }, status: { select: { name: true } }, source: { select: { name: true } }, owner: { select: { name: true } } } }),
    db.deal.count({ where: { ...scope, stage: { kind: "won" }, closedAt: { gte: from, lte: to } } }),
  ]);
  const lostValue = deals.reduce((a, d) => a + (d.value ?? 0), 0);
  const winRate = wonCount + deals.length ? Math.round((wonCount / (wonCount + deals.length)) * 100) : null;
  const reason = (d: (typeof deals)[number]) => d.lostReason?.trim() || "No reason given";

  const block = (title: string, rows: Row[], empty: string) => (
    <Card className="p-5"><h2 className="mb-4 font-medium">{title}</h2><BarList rows={rows} empty={empty} /></Card>
  );
  return (
    <>
      <PageHeader title="Lost-reason analysis" description={`${format(from, "d MMM yyyy")} – ${format(to, "d MMM yyyy")} · why deals are lost and leads are closed`} />
      <AutoFilterForm className="mb-6 flex flex-wrap items-end gap-2">
        <select name="period" defaultValue={sp.period ?? "month"} className="input w-40">{PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
        {sp.period === "custom" && (<>
        <input type="date" name="from" defaultValue={sp.period === "custom" ? sp.from : ""} className="input w-40" aria-label="From (custom)" />
        <input type="date" name="to" defaultValue={sp.period === "custom" ? sp.to : ""} className="input w-40" aria-label="To (custom)" />
        </>)}
      </AutoFilterForm>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Deals lost", String(deals.length)], ["Value lost", fmtPKR(lostValue)], ["Win rate", winRate == null ? "—" : `${winRate}%`], ["Leads closed", String(leads.length)]].map(([k, v]) => (
          <Card key={k} className="p-4"><p className="text-xs text-muted">{k}</p><p className="text-2xl font-semibold tabular-nums">{v}</p></Card>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {block("Deals lost — by reason", tally(deals, reason, (d) => d.value ?? 0), "No lost deals in this period.")}
        {block("Leads closed — by reason", tally(leads, (l) => l.closeReason ?? `No reason given (${l.status.name})`), "No closed leads in this period.")}
        {block("Lost deals — by source", tally(deals, (d) => d.source?.name ?? "No source"), "No lost deals in this period.")}
        {block("Closed leads — by source", tally(leads, (l) => l.source?.name ?? "No source"), "No closed leads in this period.")}
        {block("Lost deals — by agent", tally(deals, (d) => d.owner?.name ?? "Unassigned"), "No lost deals in this period.")}
        {block("Closed leads — by agent", tally(leads, (l) => l.owner?.name ?? "Unassigned"), "No closed leads in this period.")}
        {block("Closed leads — by project", tally(leads, (l) => l.project?.name ?? l.projectName ?? "No project"), "No closed leads in this period.")}
      </div>
      {(() => {
        // Reason × source: which sources bring which kind of lost lead (e.g. most “Too expensive” from Facebook).
        const withReason = leads.filter((l) => l.closeReason);
        if (!withReason.length) return null;
        const reasons = tally(withReason, (l) => l.closeReason!).map((r) => r.name).slice(0, 8);
        const sources = tally(withReason, (l) => l.source?.name ?? "No source").map((r) => r.name).slice(0, 8);
        const n = (r: string, s: string) => withReason.filter((l) => l.closeReason === r && (l.source?.name ?? "No source") === s).length;
        return (
          <Card className="mt-4 overflow-x-auto p-5">
            <h2 className="mb-3 font-medium">Reason by source <span className="text-sm font-normal text-muted">· closed leads with a reason</span></h2>
            <table className="w-full min-w-[600px] text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 pr-3">Reason</th>{sources.map((s) => <th key={s} className="px-2 py-1.5 text-right">{s}</th>)}<th className="px-2 py-1.5 text-right">Total</th></tr></thead>
              <tbody className="divide-y divide-line">{reasons.map((r) => { const tot = withReason.filter((l) => l.closeReason === r).length; return <tr key={r}><td className="py-1.5 pr-3">{r}</td>{sources.map((s) => { const v = n(r, s); return <td key={s} className="px-2 py-1.5 text-right tabular-nums" style={v ? { background: `rgba(220,38,38,${Math.min(0.5, v / tot * 0.6)})` } : undefined}>{v || "·"}</td>; })}<td className="px-2 py-1.5 text-right font-semibold tabular-nums">{tot} <span className="text-xs font-normal text-muted">({Math.round((tot / withReason.length) * 100)}%)</span></td></tr>; })}</tbody>
            </table>
          </Card>
        );
      })()}
      {user.isSuperAdmin && (
        <Card className="mt-4 p-5">
          <h2 className="mb-1 font-medium">Reasons agents choose from</h2>
          <p className="mb-2 text-xs text-muted">One per line. Agents must pick one when they close a lead without a deal.</p>
          <form action={saveLostReasons} className="space-y-2"><textarea name="reasons" rows={8} defaultValue={(await lostReasons()).join("\n")} className="input text-sm" /><button className="h-9 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800">Save reasons</button></form>
        </Card>
      )}
    </>
  );
}
