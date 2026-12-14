import { startOfMonth, subMonths } from "date-fns";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { marketingReturn } from "@/lib/finance-reports";
import { fmtPKR } from "@/lib/crm-shared";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import Link from "@/components/link";
import { cn } from "@/lib/utils";

export const metadata = { title: "Source ROI" };

/**
 * Reports → Source ROI: for each lead source (Zameen, Facebook, CC data…), the money spent on it (Finance expenses
 * matched to the source), the leads and closed deals it brought, the commission earned, and what each rupee returned.
 */
export default async function SourceRoi({ searchParams }: { searchParams: Promise<{ months?: string }> }) {
  const user = await requirePermission("reports.crm");
  const months = [1, 3, 6, 12].includes(Number((await searchParams).months)) ? Number((await searchParams).months) : 3;
  const from = startOfMonth(subMonths(new Date(), months - 1)), to = new Date();
  const canMoney = user.isSuperAdmin || (await import("@/lib/permissions")).can(user, "finance.marketing") || (await import("@/lib/permissions")).can(user, "finance.boss");
  const [mr, won] = await Promise.all([
    marketingReturn(from, to),
    db.deal.findMany({ where: { closedAt: { gte: from, lte: to }, stage: { kind: "won" } }, select: { value: true, commissionAmount: true, commissionPct: true, sourceId: true, lead: { select: { sourceId: true } } } }),
  ]);
  const commission = new Map<string, number>();
  for (const d of won) {
    const s = d.sourceId ?? d.lead?.sourceId;
    if (!s) continue;
    const c = d.commissionAmount ?? (d.value && d.commissionPct ? (d.value * d.commissionPct) / 100 : 0);
    commission.set(s, (commission.get(s) ?? 0) + c);
  }
  const rows = mr.rows.map((r) => {
    const earned = commission.get(r.id) ?? 0;
    return { ...r, earned, conv: r.leads ? Math.round((r.deals / r.leads) * 1000) / 10 : 0, perLead: r.spend && r.leads ? r.spend / r.leads : null, perDeal: r.spend && r.deals ? r.spend / r.deals : null, roi: r.spend ? earned / r.spend : null };
  }).sort((a, b) => (b.roi ?? -1) - (a.roi ?? -1) || b.deals - a.deals);
  const tot = rows.reduce((t, r) => ({ spend: t.spend + r.spend, leads: t.leads + r.leads, deals: t.deals + r.deals, earned: t.earned + r.earned }), { spend: 0, leads: 0, deals: 0, earned: 0 });

  return (
    <>
      <PageHeader title="Source ROI" description="What each lead source cost, what it brought, and what every rupee spent on it returned in commission. Spend comes from Finance expenses whose category, description or tags name the source." />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {[1, 3, 6, 12].map((m) => <Link key={m} href={`/reports/sources?months=${m}`} className={cn("rounded-full border px-3 py-1", m === months ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{m === 1 ? "This month" : `${m} months`}</Link>)}
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Spent", canMoney ? fmtPKR(tot.spend) : "—"], ["Leads", tot.leads.toLocaleString()], ["Deals closed", String(tot.deals)], ["Commission earned", fmtPKR(tot.earned)]] as const).map(([k, v]) => <Card key={k} className="p-4"><div className="text-sm text-muted">{k}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{v}</div></Card>)}
      </div>
      {rows.length === 0 ? <Card><EmptyState title="Nothing in this period" /></Card> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{["Source", "Spent", "Leads", "Cost / lead", "Deals", "Lead → deal", "Cost / deal", "Commission", "Return"].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2.5 font-medium">{r.name}</td>
                  <td className="px-3 py-2.5 tabular-nums">{canMoney ? (r.spend ? fmtPKR(r.spend) : "—") : "—"}</td>
                  <td className="px-3 py-2.5 tabular-nums">{r.leads}</td>
                  <td className="px-3 py-2.5 tabular-nums">{canMoney && r.perLead ? fmtPKR(r.perLead) : "—"}</td>
                  <td className="px-3 py-2.5 tabular-nums">{r.deals}</td>
                  <td className="px-3 py-2.5 tabular-nums">{r.leads ? `${r.conv}%` : "—"}</td>
                  <td className="px-3 py-2.5 tabular-nums">{canMoney && r.perDeal ? fmtPKR(r.perDeal) : "—"}</td>
                  <td className="px-3 py-2.5 tabular-nums">{r.earned ? fmtPKR(r.earned) : "—"}</td>
                  <td className="px-3 py-2.5">{canMoney && r.roi != null ? <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", r.roi >= 3 ? "bg-emerald-50 text-emerald-700" : r.roi >= 1 ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700")}>{r.roi.toFixed(1)}×</span> : <span className="text-xs text-muted">{r.spend ? "—" : "no spend"}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {canMoney && mr.unmatchedTotal > 0 && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">{fmtPKR(mr.unmatchedTotal)} of marketing spend didn&apos;t name a source. Add the source name (e.g. Zameen, Facebook) to those expenses&apos; description or tags in Finance.</p>}
        </Card>
      )}
    </>
  );
}
