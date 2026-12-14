import Link from "@/components/link";
import { db } from "@/lib/db";
import { cn } from "@/lib/utils";
import { Card, EmptyState } from "@/components/ui";

const GRADE = { A: "bg-emerald-50 text-emerald-700", B: "bg-sky-50 text-sky-700", C: "bg-amber-50 text-amber-800", D: "bg-red-50 text-red-700" } as const;

/**
 * Calls → Reports → Number quality: for each campaign (its list of numbers), how good the data is — how many
 * numbers reached someone, were wrong, switched off, never answered or already known — so it's clear which data
 * source is worth buying again. By each number's latest result, whatever the dates.
 */
export async function NumberQuality() {
  const [campaigns, rows, totals] = await Promise.all([
    db.callCampaign.findMany({ where: { roundOf: null }, select: { id: true, name: true, numbersFrom: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
    db.callTarget.groupBy({ by: ["campaignId", "outcome"], where: { attempts: { gt: 0 } }, _count: true }),
    db.callTarget.groupBy({ by: ["campaignId"], _count: true }),
  ]);
  // 2nd-round campaigns count with their original campaign.
  const rounds = await db.callCampaign.findMany({ where: { roundOf: { not: null } }, select: { id: true, roundOf: true } });
  const parent = new Map(rounds.map((r) => [r.id, r.roundOf!]));
  const root = (id: string) => parent.get(id) ?? id;
  const by = new Map<string, Record<string, number>>();
  for (const r of rows) { const k = root(r.campaignId); const m = by.get(k) ?? {}; m[r.outcome ?? "none"] = (m[r.outcome ?? "none"] ?? 0) + r._count; by.set(k, m); }
  const total = new Map<string, number>();
  for (const t of totals) total.set(root(t.campaignId), (total.get(root(t.campaignId)) ?? 0) + t._count);

  const list = campaigns.map((c) => {
    const m = by.get(c.id) ?? {};
    const n = (...k: string[]) => k.reduce((s, x) => s + (m[x] ?? 0), 0);
    const called = Object.values(m).reduce((a, b) => a + b, 0);
    const reached = n("interested", "callback", "not_interested", "do_not_call", "inbound_answered", "manual_call");
    const wrong = n("wrong_number"), off = n("switched_off"), noAns = n("not_answered", "busy", "voicemail"), dup = n("already_customer"), interested = n("interested");
    const pct = (x: number) => (called ? Math.round((x / called) * 100) : 0);
    const bad = pct(wrong + off);
    const grade = !called ? null : pct(reached) >= 50 && bad <= 10 ? "A" : pct(reached) >= 35 && bad <= 20 ? "B" : pct(reached) >= 20 && bad <= 35 ? "C" : "D";
    return { ...c, total: total.get(c.id) ?? 0, called, reached: pct(reached), wrong: pct(wrong), off: pct(off), noAns: pct(noAns), dup: pct(dup), interested, grade };
  }).filter((c) => c.total > 0);

  if (!list.length) return <Card><EmptyState title="No campaigns yet" description="Import numbers into a campaign to see how good each list is." /></Card>;
  return (
    <Card className="overflow-x-auto">
      <div className="border-b border-line px-4 py-3 text-sm text-muted">By each number&apos;s latest result. Grade: <b>A</b> half or more reached and few bad numbers … <b>D</b> mostly unreachable or wrong. Use it to decide which data to buy again.</div>
      <table className="w-full min-w-[960px] text-sm">
        <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
          <tr>{["Campaign", "Numbers from", "Numbers", "Called", "Reached", "Wrong", "Switched off", "No answer", "Already known", "Interested", "Grade"].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {list.map((c) => (
            <tr key={c.id}>
              <td className="px-3 py-2.5"><Link href={`/calls/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>{c.status !== "active" && <span className="ml-1 text-xs text-muted">({c.status})</span>}</td>
              <td className="max-w-48 truncate px-3 py-2.5 text-muted" title={c.numbersFrom ?? ""}>{c.numbersFrom ?? "—"}</td>
              <td className="px-3 py-2.5 tabular-nums">{c.total.toLocaleString()}</td>
              <td className="px-3 py-2.5 tabular-nums">{c.called.toLocaleString()}</td>
              <td className="px-3 py-2.5 tabular-nums font-medium text-emerald-700">{c.reached}%</td>
              <td className={cn("px-3 py-2.5 tabular-nums", c.wrong >= 15 && "font-medium text-red-600")}>{c.wrong}%</td>
              <td className={cn("px-3 py-2.5 tabular-nums", c.off >= 20 && "font-medium text-red-600")}>{c.off}%</td>
              <td className="px-3 py-2.5 tabular-nums">{c.noAns}%</td>
              <td className="px-3 py-2.5 tabular-nums">{c.dup}%</td>
              <td className="px-3 py-2.5 tabular-nums">{c.interested}</td>
              <td className="px-3 py-2.5">{c.grade ? <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", GRADE[c.grade as keyof typeof GRADE])}>{c.grade}</span> : <span className="text-xs text-muted">not called</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
