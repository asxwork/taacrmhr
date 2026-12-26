import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/lib/db";
import { categoryTree, companyExpense, pkr, PROOF_WHERE } from "@/lib/finance";
import { finPeriod, type FinPeriod } from "@/lib/finance-period";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui";
import { BarList, ColumnChart } from "@/components/charts";

/**
 * Finance report for a week, quarter or year (the month keeps its own detailed page): spending against the period
 * before, money in and net, a bar per day / week / month, categories, who paid, who was paid, missing bills and the
 * biggest expenses. Export (PDF / Print / Excel) follows the same period.
 */
export async function PeriodReport({ kind, at, T }: { kind: FinPeriod; at: Date; T: (w: Prisma.FinEntryWhereInput) => Prisma.FinEntryWhereInput }) {
  const p = finPeriod(kind, at);
  const range = (a: Date, b: Date) => ({ gte: a, lte: b });
  const [tree, rows, prevRows, inNow, inPrev, byCat, prevCat, byHolder, byPayee, noProof, holders] = await Promise.all([
    categoryTree(),
    db.finEntry.findMany({ where: T(companyExpense({ date: range(p.from, p.to) })), select: { id: true, date: true, amount: true, description: true, party: true }, orderBy: { amount: "desc" } }),
    db.finEntry.aggregate({ where: T(companyExpense({ date: range(p.prev.from, p.prev.to) })), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: T({ kind: "in", status: "approved", personal: false, date: range(p.from, p.to) }), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: T({ kind: "in", status: "approved", personal: false, date: range(p.prev.from, p.prev.to) }), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId"], where: T(companyExpense({ date: range(p.from, p.to) })), _sum: { amount: true }, _count: true }),
    db.finEntry.groupBy({ by: ["categoryId"], where: T(companyExpense({ date: range(p.prev.from, p.prev.to) })), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["accountId"], where: T(companyExpense({ date: range(p.from, p.to) })), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["party"], where: T(companyExpense({ date: range(p.from, p.to), party: { not: null } })), _sum: { amount: true }, _count: true, orderBy: { _sum: { amount: "desc" } }, take: 10 }),
    db.finEntry.aggregate({ where: T(companyExpense({ date: range(p.from, p.to), ...PROOF_WHERE.missing })), _count: true, _sum: { amount: true } }),
    db.finAccount.findMany({ select: { id: true, name: true } }),
  ]);
  const total = rows.reduce((a, r) => a + r.amount, 0), prev = prevRows._sum.amount ?? 0;
  const income = inNow._sum.amount ?? 0, incomePrev = inPrev._sum.amount ?? 0;
  const ch = (n: number, b: number) => (b ? Math.round(((n - b) / b) * 100) : null);
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  // Main categories (sub-categories added into their parent).
  const mainOf = new Map<string, string>();
  for (const c of tree) { mainOf.set(c.id, c.id); for (const s of c.subs) mainOf.set(s.id, c.id); }
  const sumBy = (list: { categoryId: string | null; _sum: { amount: number | null } }[]) => { const m = new Map<string, number>(); for (const r of list) { const k = (r.categoryId && mainOf.get(r.categoryId)) || "none"; m.set(k, (m.get(k) ?? 0) + (r._sum.amount ?? 0)); } return m; };
  const nowC = sumBy(byCat), prevC = sumBy(prevCat);
  const cats = [...new Set([...nowC.keys(), ...prevC.keys()])].map((k) => ({ k, name: tree.find((c) => c.id === k)?.name ?? "No category", now: nowC.get(k) ?? 0, prev: prevC.get(k) ?? 0 })).filter((c) => c.now || c.prev).sort((a, b) => b.now - a.now);
  const bars = p.buckets.map((b) => ({ label: b.label, value: Math.round(rows.filter((r) => r.date >= b.from && r.date <= b.to).reduce((a, r) => a + r.amount, 0)) }));
  const busiest = bars.reduce((a, b) => (b.value > a.value ? b : a), bars[0]!);
  const unit = kind === "week" ? "day" : kind === "month" ? "week" : "month";
  const nav = (d: string) => `/finance/report?period=${kind}&at=${d}`;
  const d = ch(total, prev);

  return (
    <div id="fin-report" className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1">
          <Link href={nav(p.prevAt)} aria-label="Previous" className="rounded-md p-1.5 text-muted hover:bg-canvas"><ChevronLeft className="size-4" /></Link>
          <span className="min-w-44 text-center text-sm font-semibold">{p.label}</span>
          <Link href={nav(p.nextAt)} aria-label="Next" className="rounded-md p-1.5 text-muted hover:bg-canvas"><ChevronRight className="size-4" /></Link>
        </div>
        <span className="text-xs text-muted">compared with {format(p.prev.from, "d MMM")} – {format(p.prev.to, "d MMM yyyy")}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {([
          ["Spent", pkr(total), d == null ? "no earlier data" : `${d >= 0 ? "▲" : "▼"} ${Math.abs(d)}% (was ${pkr(prev)})`, d != null && d > 0 ? "text-red-600" : "text-emerald-700"],
          ["Money in", pkr(income), incomePrev ? `was ${pkr(incomePrev)}` : "—", "text-muted"],
          ["Net", pkr(income - total), income - total >= 0 ? "more in than out" : "more out than in", income - total >= 0 ? "text-emerald-700" : "text-red-600"],
          [`Average a ${unit}`, pkr(total / Math.max(1, bars.length)), `busiest: ${busiest?.label ?? "—"}`, "text-muted"],
          ["No bill yet", String(noProof._count), pkr(noProof._sum.amount ?? 0), noProof._count ? "text-red-600" : "text-emerald-700"],
        ] as const).map(([l, v, sub, tone]) => (
          <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className="mt-1 font-display text-2xl font-semibold tabular-nums">{v}</p><p className={cn("mt-0.5 text-xs", tone)}>{sub}</p></Card>
        ))}
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">Spending by {unit}</h2>
        <ColumnChart data={bars.map((b) => ({ label: b.label, short: b.label, value: b.value }))} unit="Rs" />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2.5">Category</th><th className="px-4 py-2.5 text-right">This {kind}</th><th className="px-4 py-2.5 text-right">Before</th><th className="px-4 py-2.5 text-right">Change</th></tr></thead>
            <tbody className="divide-y divide-line">
              {cats.length === 0 ? <tr><td colSpan={4} className="px-4 py-8 text-center text-muted">No spending in this {kind}.</td></tr> : cats.map((c) => { const x = ch(c.now, c.prev); return (
                <tr key={c.k}><td className="px-4 py-2.5 font-medium">{c.k === "none" ? c.name : <Link href={`/finance/entries?cat=${c.k}&from=${p.from_}&to=${p.to_}`} className="hover:underline">{c.name}</Link>}</td><td className="px-4 py-2.5 text-right tabular-nums">{pkr(c.now)}</td><td className="px-4 py-2.5 text-right tabular-nums text-muted">{pkr(c.prev)}</td><td className={cn("px-4 py-2.5 text-right text-xs tabular-nums", x == null ? "text-muted" : x > 0 ? "text-red-600" : "text-emerald-700")}>{x == null ? "new" : `${x > 0 ? "+" : ""}${x}%`}</td></tr>
              ); })}
            </tbody>
            {cats.length > 0 && <tfoot><tr className="border-t border-line font-semibold"><td className="px-4 py-2.5">Total</td><td className="px-4 py-2.5 text-right tabular-nums">{pkr(total)}</td><td className="px-4 py-2.5 text-right tabular-nums text-muted">{pkr(prev)}</td><td /></tr></tfoot>}
          </table>
        </Card>
        <div className="space-y-5">
          <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Who paid</h2><BarList rows={byHolder.map((r) => ({ name: holderName.get(r.accountId) ?? "—", value: r._sum.amount ?? 0, display: pkr(r._sum.amount ?? 0) })).sort((a, b) => b.value - a.value)} empty="Nothing paid" /></Card>
          <Card className="p-5"><h2 className="mb-3 text-sm font-semibold">Paid to most</h2><BarList rows={byPayee.map((r) => ({ name: r.party ?? "—", sub: `${r._count} payment${r._count === 1 ? "" : "s"}`, value: r._sum.amount ?? 0, display: pkr(r._sum.amount ?? 0) }))} empty="No payees" /></Card>
        </div>
      </div>

      <Card className="overflow-x-auto">
        <h2 className="px-5 pt-4 text-sm font-semibold">Biggest expenses</h2>
        <table className="mt-2 w-full text-sm">
          <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">What</th><th className="px-4 py-2.5">Paid to</th><th className="px-4 py-2.5 text-right">Amount</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.slice(0, 15).map((r) => <tr key={r.id}><td className="whitespace-nowrap px-4 py-2 text-muted">{format(r.date, "d MMM")}</td><td className="px-4 py-2"><Link href={`/finance/entries/${r.id}`} className="hover:underline">{r.description}</Link></td><td className="px-4 py-2 text-muted">{r.party ?? "—"}</td><td className="px-4 py-2 text-right font-medium tabular-nums">{pkr(r.amount)}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-muted">No expenses.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
