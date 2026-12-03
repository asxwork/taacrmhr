import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { addMonths, differenceInCalendarDays, endOfMonth, format, getDaysInMonth, parse, startOfMonth, startOfYear, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight, Download, FileWarning, Paperclip } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { categoryTree, companyExpense, financeLimit, listLimit, pkr, PROOF_WHERE } from "@/lib/finance";
import { cn } from "@/lib/utils";
import { Card, PageHeader } from "@/components/ui";
import { BarList, ColumnChart } from "@/components/charts";
import { CopyReport } from "@/components/reports/copy-report";

export const metadata = { title: "Finance report" };

/**
 * Finance → Report: one month in detail. Spending against last month and the 12-month average, by category (with
 * budget), by day, by payer, payee and tag; money in vs out; bills attached; and every expense in date order.
 */
export default async function FinanceReport({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requirePermission("finance");
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? parse(sp.month, "yyyy-MM", new Date()) : new Date();
  const mFrom = startOfMonth(month), mTo = endOfMonth(month), pFrom = startOfMonth(subMonths(month, 1)), pTo = endOfMonth(subMonths(month, 1));
  const yFrom = startOfYear(month), avgFrom = startOfMonth(subMonths(month, 12));
  const range = (a: Date, b: Date) => ({ gte: a, lte: b });
  // Totals: the person's Finance limit (private holders still counted); the list: private holders hidden too.
  const lim = financeLimit(user), list = listLimit(user);
  const T = (w: Prisma.FinEntryWhereInput): Prisma.FinEntryWhereInput => (lim ? { AND: [w, lim] } : w);
  const L = (w: Prisma.FinEntryWhereInput): Prisma.FinEntryWhereInput => (list ? { AND: [w, list] } : w);

  const [tree, thisCat, prevCat, avgCat, yearCat, inMonth, inPrev, byDay, byPayer, byPayee, rows, noProof, budgets, holders] = await Promise.all([
    categoryTree(),
    db.finEntry.groupBy({ by: ["categoryId"], where: T(companyExpense({ date: range(mFrom, mTo) })), _sum: { amount: true }, _count: true }),
    db.finEntry.groupBy({ by: ["categoryId"], where: T(companyExpense({ date: range(pFrom, pTo) })), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId"], where: T(companyExpense({ date: { gte: avgFrom, lt: mFrom } })), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId"], where: T(companyExpense({ date: range(yFrom, mTo) })), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: T({ kind: "in", status: "approved", personal: false, date: range(mFrom, mTo) }), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: T({ kind: "in", status: "approved", personal: false, date: range(pFrom, pTo) }), _sum: { amount: true } }),
    db.finEntry.findMany({ where: T(companyExpense({ date: range(mFrom, mTo) })), select: { date: true, amount: true, tags: true } }),
    db.finEntry.groupBy({ by: ["accountId"], where: T(companyExpense({ date: range(mFrom, mTo) })), _sum: { amount: true }, _count: true }),
    db.finEntry.groupBy({ by: ["party"], where: T(companyExpense({ date: range(mFrom, mTo), party: { not: null } })), _sum: { amount: true }, _count: true, orderBy: { _sum: { amount: "desc" } }, take: 12 }),
    db.finEntry.findMany({ where: L(companyExpense({ date: range(mFrom, mTo) })), include: { account: { select: { name: true } }, category: { include: { parent: true } }, _count: { select: { proofs: true } } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }], take: 1500 }),
    db.finEntry.aggregate({ where: T(companyExpense({ date: range(mFrom, mTo), ...PROOF_WHERE.missing })), _count: true, _sum: { amount: true } }),
    db.finBudget.findMany(),
    db.finAccount.findMany({ select: { id: true, name: true } }),
  ]);

  const company = tree.filter((c) => !c.personal);
  const ids = (c: (typeof company)[number]) => [c.id, ...c.subs.map((s) => s.id)];
  const sum = (rs: { categoryId: string | null; _sum: { amount: number | null } }[], is: string[]) => rs.filter((r) => r.categoryId && is.includes(r.categoryId)).reduce((a, r) => a + (r._sum.amount ?? 0), 0);
  const total = thisCat.reduce((a, r) => a + (r._sum.amount ?? 0), 0), count = thisCat.reduce((a, r) => a + r._count, 0);
  const prevTotal = prevCat.reduce((a, r) => a + (r._sum.amount ?? 0), 0);
  const avgTotal = avgCat.reduce((a, r) => a + (r._sum.amount ?? 0), 0) / 12;
  const yearTotal = yearCat.reduce((a, r) => a + (r._sum.amount ?? 0), 0);
  const income = inMonth._sum.amount ?? 0;
  const isCurrent = format(month, "yyyy-MM") === format(new Date(), "yyyy-MM");
  const daysSoFar = isCurrent ? Math.max(1, differenceInCalendarDays(new Date(), mFrom) + 1) : getDaysInMonth(month);
  const perDay = total / daysSoFar;
  const biggest = [...rows].sort((a, b) => b.amount - a.amount)[0];
  const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : now ? 100 : 0);
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
  const budgetOf = (catIds: string[]) => budgets.filter((b) => catIds.includes(b.categoryId)).reduce((a, b) => a + b.amount, 0);
  const days = Array.from({ length: getDaysInMonth(month) }, (_, i) => i + 1).map((d) => ({ label: `${d} ${format(month, "MMM")}`, short: String(d), value: byDay.filter((e) => e.date.getDate() === d).reduce((a, e) => a + e.amount, 0) }));
  const tagTotals = new Map<string, number>();
  for (const e of byDay) for (const t of (e.tags ?? "").split(",").map((x) => x.trim()).filter(Boolean)) tagTotals.set(t, (tagTotals.get(t) ?? 0) + e.amount);
  const hName = new Map(holders.map((h) => [h.id, h.name]));
  const mk = (d: Date) => format(d, "yyyy-MM");
  const catRows = company.map((c) => ({ c, now: sum(thisCat, ids(c)), prev: sum(prevCat, ids(c)), avg: sum(avgCat, ids(c)) / 12, year: sum(yearCat, ids(c)), budget: budgetOf(ids(c)) })).filter((r) => r.now || r.prev || r.year).sort((a, b) => b.now - a.now);
  const Delta = ({ now, before, invert = true }: { now: number; before: number; invert?: boolean }) => {
    const d = change(now, before);
    if (!before && !now) return <span className="text-muted">—</span>;
    const bad = invert ? d > 0 : d < 0;
    return <span className={cn("text-xs font-semibold tabular-nums", d === 0 ? "text-muted" : bad ? "text-red-600" : "text-emerald-600")}>{d > 0 ? "▲" : d < 0 ? "▼" : ""} {Math.abs(d)}%</span>;
  };
  const text = [
    `💰 *Finance report — ${format(month, "MMMM yyyy")}*`, "",
    `Spent: ${pkr(total)} (${count} expenses) · ${change(total, prevTotal) >= 0 ? "▲" : "▼"} ${Math.abs(change(total, prevTotal))}% vs ${format(pFrom, "MMMM")}`,
    `Money in: ${pkr(income)} · Net: ${pkr(income - total)}`, `Average per day: ${pkr(perDay)} · Year so far: ${pkr(yearTotal)}`,
    noProof._count ? `⚠️ ${noProof._count} expenses (${pkr(noProof._sum.amount ?? 0)}) have no bill` : "✅ Every expense has a bill", "",
    "*By category*", ...catRows.filter((r) => r.now).map((r) => `• ${r.c.name}: ${pkr(r.now)}${r.prev ? ` (${change(r.now, r.prev) >= 0 ? "+" : ""}${change(r.now, r.prev)}%)` : ""}`),
  ].join("\n");

  return (
    <>
      <PageHeader eyebrow="Finance" title="Finance report" description="The month in detail: against last month and the 12-month average, by category, day, payer, payee and tag, with every expense in date order."
        actions={<div className="flex flex-wrap items-center gap-2">
          <CopyReport target="fin-report" text={text} fileName={`Finance report ${format(month, "MMMM yyyy")}`} />
          {can(user, "finance", "export") && <a href={`/api/finance/export?month=${mk(month)}&kind=expense`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Excel</a>}
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1">
            <Link href={`/finance/report?month=${mk(subMonths(month, 1))}`} aria-label="Previous month" className="rounded-md p-1.5 text-muted hover:bg-canvas"><ChevronLeft className="size-4" /></Link>
            <span className="min-w-28 text-center text-sm font-medium">{format(month, "MMMM yyyy")}</span>
            <Link href={`/finance/report?month=${mk(addMonths(month, 1))}`} aria-label="Next month" className="rounded-md p-1.5 text-muted hover:bg-canvas"><ChevronRight className="size-4" /></Link>
          </div>
        </div>} />

      <div id="fin-report" className="space-y-5">
        <div data-snap-only="" className="hidden"><p className="text-xl font-semibold">Finance report — {format(month, "MMMM yyyy")}</p></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {[
            ["Spent", pkr(total), <><Delta now={total} before={prevTotal} /> <span className="text-muted">vs {format(pFrom, "MMM")}</span></>],
            ["Expenses", count.toLocaleString(), <span key="c" className="text-muted">{pkr(count ? total / count : 0)} average</span>],
            ["Per day", pkr(perDay), <span key="d" className="text-muted">{isCurrent ? `${daysSoFar} days so far` : `${daysSoFar} days`}</span>],
            ["vs 12-month average", pkr(avgTotal), <Delta key="a" now={total} before={avgTotal} />],
            ["Money in · net", pkr(income), <span key="n" className={income - total >= 0 ? "text-emerald-600" : "text-red-600"}>net {pkr(income - total)} <Delta now={income} before={inPrev._sum.amount ?? 0} invert={false} /></span>],
            ["Year so far", pkr(yearTotal), <span key="y" className="text-muted">since {format(yFrom, "d MMM")}</span>],
          ].map(([k, v, sub]) => (
            <Card key={k as string} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p><p className="mt-0.5 text-xs">{sub}</p></Card>
          ))}
        </div>

        {noProof._count > 0 && (
          <Link href={`/finance/entries?proof=missing&kind=expense&month=${mk(month)}`} data-snap-hide className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 hover:bg-red-100">
            <FileWarning className="size-5 shrink-0" /><span className="flex-1"><b>{noProof._count} expenses ({pkr(noProof._sum.amount ?? 0)})</b> have no bill — {pct(noProof._count, count)}% of the month. Bills attached: {pct(count - noProof._count, count)}%.</span><ChevronRight className="size-4" />
          </Link>
        )}

        <Card className="p-5">
          <div className="mb-3 flex items-baseline justify-between"><h2 className="font-semibold">Spending by day</h2>{biggest && <p className="text-xs text-muted">Biggest: <Link href={`/finance/entries/${biggest.id}`} className="font-medium text-ink hover:underline">{pkr(biggest.amount)} · {biggest.description}</Link> ({format(biggest.date, "d MMM")})</p>}</div>
          <ColumnChart data={days} unit="Rs" />
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-line px-4 py-3"><h2 className="font-semibold">By category</h2></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="th text-left text-xs text-muted"><th className="px-4 py-2 font-medium">Category</th><th className="px-3 py-2 text-right font-medium">{format(month, "MMM")}</th><th className="px-3 py-2 text-right font-medium">Share</th><th className="px-3 py-2 text-right font-medium">{format(pFrom, "MMM")}</th><th className="px-3 py-2 text-right font-medium">Change</th><th className="px-3 py-2 text-right font-medium">12-mo avg</th><th className="px-3 py-2 text-right font-medium">Budget</th><th className="px-3 py-2 text-right font-medium">Year</th></tr></thead>
              <tbody className="divide-y divide-line">
                {catRows.map(({ c, now, prev, avg, year, budget }) => (
                  <tr key={c.id} className="hover:bg-canvas/60">
                    <td className="px-4 py-2"><Link href={`/finance/entries?cat=${c.id}&month=${mk(month)}`} className="font-medium hover:underline">{c.name}</Link>
                      {c.subs.some((s) => sum(thisCat, [s.id])) && <span className="mt-0.5 block text-xs text-muted">{c.subs.map((s) => ({ n: s.name, v: sum(thisCat, [s.id]) })).filter((x) => x.v).sort((a, b) => b.v - a.v).slice(0, 4).map((x) => `${x.n} ${pkr(x.v)}`).join(" · ")}</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{now ? pkr(now) : "—"}</td>
                    <td className="px-3 py-2 text-right"><div className="ml-auto flex w-24 items-center gap-1.5"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-navy-900" style={{ width: `${pct(now, total)}%` }} /></div><span className="w-8 text-right text-xs tabular-nums text-muted">{pct(now, total)}%</span></div></td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{prev ? pkr(prev) : "—"}</td>
                    <td className="px-3 py-2 text-right"><Delta now={now} before={prev} /></td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{avg ? pkr(avg) : "—"}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", budget && now > budget ? "font-semibold text-red-600" : "text-muted")}>{budget ? `${pct(now, budget)}% of ${pkr(budget)}` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{year ? pkr(year) : "—"}</td>
                  </tr>
                ))}
                {(() => { const none = (rs: typeof thisCat | typeof prevCat) => rs.filter((r) => !r.categoryId).reduce((x, r) => x + (r._sum.amount ?? 0), 0); const n = none(thisCat), pv = none(prevCat), yr = none(yearCat); return n || pv || yr ? (
                  <tr className="text-amber-800"><td className="px-4 py-2"><Link href={`/finance/entries?month=${mk(month)}&kind=expense`} className="font-medium hover:underline">No category</Link><span className="block text-xs text-muted">give these a category so they count in the right place</span></td><td className="px-3 py-2 text-right font-semibold tabular-nums">{n ? pkr(n) : "—"}</td><td className="px-3 py-2 text-right text-xs tabular-nums text-muted">{pct(n, total)}%</td><td className="px-3 py-2 text-right tabular-nums text-muted">{pv ? pkr(pv) : "—"}</td><td className="px-3 py-2 text-right"><Delta now={n} before={pv} /></td><td /><td /><td className="px-3 py-2 text-right tabular-nums text-muted">{yr ? pkr(yr) : "—"}</td></tr>
                ) : null; })()}
                <tr className="border-t-2 border-ink/60 font-semibold"><td className="px-4 py-2.5">Total</td><td className="px-3 py-2.5 text-right tabular-nums">{pkr(total)}</td><td /><td className="px-3 py-2.5 text-right tabular-nums">{pkr(prevTotal)}</td><td className="px-3 py-2.5 text-right"><Delta now={total} before={prevTotal} /></td><td className="px-3 py-2.5 text-right tabular-nums">{pkr(avgTotal)}</td><td /><td className="px-3 py-2.5 text-right tabular-nums">{pkr(yearTotal)}</td></tr>
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="p-5"><h2 className="mb-3 font-semibold">Who paid</h2>
            <BarList rows={byPayer.map((r) => ({ name: hName.get(r.accountId) ?? "—", value: r._sum.amount ?? 0, display: pkr(r._sum.amount ?? 0), sub: `${r._count} expense${r._count === 1 ? "" : "s"}`, href: `/finance/entries?holder=${r.accountId}&month=${mk(month)}` })).sort((a, b) => b.value - a.value)} empty="Nothing spent." />
          </Card>
          <Card className="p-5"><h2 className="mb-3 font-semibold">Paid to</h2>
            <BarList rows={byPayee.map((r) => ({ name: r.party ?? "—", value: r._sum.amount ?? 0, display: pkr(r._sum.amount ?? 0), sub: `${r._count}×`, href: `/finance/entries?party=${encodeURIComponent(r.party ?? "")}&month=${mk(month)}` }))} empty="No payees." />
          </Card>
          <Card className="p-5"><h2 className="mb-3 font-semibold">By tag</h2>
            <BarList rows={[...tagTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, v]) => ({ name: t, value: v, display: pkr(v), href: `/finance/entries?tag=${encodeURIComponent(t)}&month=${mk(month)}` }))} empty="No tags used this month." />
          </Card>
        </div>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3"><h2 className="font-semibold">Every expense · oldest first</h2><span className="text-xs text-muted">{rows.length} of {count}</span></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr className="th text-left text-xs text-muted"><th className="px-4 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">What</th><th className="px-3 py-2 font-medium">Category</th><th className="px-3 py-2 font-medium">Paid by</th><th className="px-3 py-2 font-medium">Paid to</th><th className="px-3 py-2 text-right font-medium">Amount</th><th className="px-3 py-2 text-center font-medium">Bill</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((e) => (
                  <tr key={e.id} className="hover:bg-canvas/60">
                    <td className="whitespace-nowrap px-4 py-2 text-muted">{format(e.date, "d MMM")}</td>
                    <td className="max-w-[18rem] px-3 py-2"><Link href={`/finance/entries/${e.id}`} className="line-clamp-1 hover:underline">{e.description}</Link></td>
                    <td className="px-3 py-2 text-muted">{e.category ? (e.category.parent ? `${e.category.parent.name} › ${e.category.name}` : e.category.name) : "—"}</td>
                    <td className="px-3 py-2 text-muted">{e.account.name}</td>
                    <td className="px-3 py-2 text-muted">{e.party ?? "—"}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{pkr(e.amount)}</td>
                    <td className="px-3 py-2 text-center">{e._count.proofs || e.receipt ? <Paperclip className="mx-auto size-3.5 text-emerald-600" /> : <span className="text-xs font-medium text-red-600">none</span>}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={7} className="px-4 py-8 text-center text-muted">No expenses this month.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
