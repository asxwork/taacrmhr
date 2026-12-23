import Link from "@/components/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { isCallSupervisor, loadOutcomeSettings, outcome } from "@/lib/calls";
import { countryOf } from "@/lib/call-numbers";
import { phoneKey } from "@/lib/crm-shared";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export const metadata = { title: "Best time to call · Calls" };
const PK = 5 * 3_600_000;
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;

/** Calls → Reports → Best time to call: for each country code, the Karachi hours where calls get picked up most. */
export default async function BestTimePage({ searchParams }: { searchParams: Promise<{ days?: string; campaign?: string }> }) {
  const user = await requirePermission("calls");
  if (!user.isSuperAdmin && !isCallSupervisor(user)) redirect("/calls");
  const sp = await searchParams;
  const days = [30, 90, 180, 365].includes(Number(sp.days)) ? Number(sp.days) : 90;
  await loadOutcomeSettings();
  const [campaigns, logs] = await Promise.all([
    db.callCampaign.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, name: true } }),
    db.callLog.findMany({ where: { direction: "out", startedAt: { gte: new Date(Date.now() - days * 864e5) }, ...(sp.campaign ? { campaignId: sp.campaign } : {}) }, select: { phone: true, outcome: true, startedAt: true }, take: 200_000 }),
  ]);
  // country → hour → [calls, picked up]
  const grid = new Map<string, { name: string; calls: number; up: number; h: Map<number, [number, number]> }>();
  for (const l of logs) {
    const c = countryOf(phoneKey(l.phone) ?? l.phone);
    const k = `+${c.code}`;
    const row = grid.get(k) ?? { name: c.name, calls: 0, up: 0, h: new Map() };
    const hour = new Date(+l.startedAt + PK).getUTCHours();
    const cell = row.h.get(hour) ?? [0, 0];
    const up = outcome(l.outcome)?.reached ? 1 : 0;
    cell[0]++; cell[1] += up; row.calls++; row.up += up;
    row.h.set(hour, cell); grid.set(k, row);
  }
  const rows = [...grid.entries()].sort((a, b) => b[1].calls - a[1].calls).slice(0, 15);
  const used = [...new Set(rows.flatMap(([, r]) => [...r.h.keys()]))].sort((a, b) => a - b);
  const hours = used.length ? Array.from({ length: used.at(-1)! - used[0]! + 1 }, (_, i) => used[0]! + i) : [];
  const MIN = 5; // calls needed in an hour before it can be "best"
  return (
    <>
      <PageHeader title="Best time to call, by country" description="How often calls were picked up, by country code and hour (Pakistan time). Darker green = more people answered. Plan each country's calls in its best hours." />
      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        <select name="days" defaultValue={String(days)} className="input h-9 w-auto" aria-label="Period">{[30, 90, 180, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select>
        <select name="campaign" defaultValue={sp.campaign ?? ""} className="input h-9 w-auto max-w-64" aria-label="Campaign"><option value="">All campaigns</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </AutoFilterForm>
      {!rows.length ? <Card><EmptyState title="No calls in this period" description="Pick a longer period or another campaign." /></Card> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-muted"><th className="sticky left-0 z-[1] bg-surface px-3 py-2.5 text-left font-medium">Country</th><th className="px-2 py-2.5 text-left font-medium">Best hour</th>{hours.map((h) => <th key={h} className="px-1 py-2.5 text-center font-medium tabular-nums">{hourLabel(h)}</th>)}</tr></thead>
            <tbody>
              {rows.map(([code, r]) => {
                const best = [...r.h.entries()].filter(([, [c]]) => c >= MIN).sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0])[0];
                return (
                  <tr key={code} className="border-t border-line">
                    <td className="sticky left-0 z-[1] whitespace-nowrap bg-surface px-3 py-2"><Link href={`/calls/numbers?show=all&pfx=${encodeURIComponent(code)}`} className="font-medium hover:underline">{code} {r.name}</Link><span className="block text-[11px] text-muted">{r.calls.toLocaleString()} calls · {Math.round((r.up / r.calls) * 100)}% picked up</span></td>
                    <td className="whitespace-nowrap px-2 py-2 font-semibold text-emerald-700">{best ? `${hourLabel(best[0])}–${hourLabel((best[0] + 1) % 24)} · ${Math.round((best[1][1] / best[1][0]) * 100)}%` : <span className="font-normal text-muted">not enough calls</span>}</td>
                    {hours.map((h) => {
                      const c = r.h.get(h);
                      if (!c) return <td key={h} className="px-0.5 py-1"><div className="h-9 min-w-9 rounded bg-canvas/60" /></td>;
                      const pct = c[1] / c[0];
                      const alpha = c[0] < MIN ? 0.08 : 0.12 + pct * 0.88;
                      return <td key={h} className="px-0.5 py-1"><div title={`${hourLabel(h)}: ${c[1]} of ${c[0]} picked up`} className={`flex h-9 min-w-9 flex-col items-center justify-center rounded tabular-nums ${pct > 0.55 && c[0] >= MIN ? "text-white" : "text-ink"}`} style={{ background: `rgba(5,150,105,${alpha.toFixed(2)})` }}><span className="font-semibold">{Math.round(pct * 100)}%</span><span className="text-[9px] opacity-70">{c[0]}</span></div></td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-2 text-[11px] text-muted">Each box: % picked up, and the number of calls under it. Hours with fewer than {MIN} calls are pale and can&apos;t be “best”. Click a country to see its numbers.</p>
        </Card>
      )}
    </>
  );
}
