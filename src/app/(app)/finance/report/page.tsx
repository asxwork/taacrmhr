import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { addMonths, differenceInCalendarDays, endOfMonth, format, getDaysInMonth, parse, startOfMonth, startOfYear, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight, FileWarning, Paperclip } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { categoryTree, companyExpense, financeLimit, listLimit, pkr, PROOF_WHERE } from "@/lib/finance";
import { categoryBreakdown } from "@/lib/finance-breakdown";
import { cn } from "@/lib/utils";
import { Card, PageHeader } from "@/components/ui";
import { BarList, ColumnChart } from "@/components/charts";
import { CopyReport } from "@/components/reports/copy-report";
import { ReportButtons } from "../report-buttons";
import { PeriodReport } from "./period-report";
import { FIN_PERIODS } from "@/lib/finance-period";

/** Week · Month · Quarter · Year switch at the top of the Finance report. */
function PeriodTabs({ active, at }: { active: string; at: string }) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-line bg-surface p-0.5 text-sm">
      {FIN_PERIODS.map((x) => (
        <Link key={x.key} href={x.key === "month" ? `/finance/report?month=${at.slice(0, 7)}` : `/finance/report?period=${x.key}&at=${at}`} className={cn("rounded-md px-3 py-1.5", active === x.key ? "bg-navy-900 font-medium text-white" : "text-muted hover:bg-canvas hover:text-ink")}>{x.label}</Link>
      ))}
    </div>
  );
}

export const metadata = { title: "Finance report" };

/**
 * Finance → Report: one month in detail. Spending against last month and the 12-month average, by category (with
 * budget), by day, by payer, payee and tag; money in vs out; bills attached; and every expense in date order.
 */
export default async function FinanceReport({ searchParams }: { searchParams: Promise<{ month?: string; period?: string; at?: string }> }) {
  const user = await requirePermission("finance.report");
  const sp = await searchParams;
  // Week / Quarter / Year: their own report; Month (default) keeps the detailed month page below.
  const period = (["week", "quarter", "year"] as const).find((k) => k === sp.period);
  const canExcel = can(user, "finance.report", "export");
  if (period) {
    const at = sp.at && /^\d{4}-\d{2}-\d{2}$/.test(sp.at) ? new Date(`${sp.at}T12:00:00`) : new Date();
    const lim0 = financeLimit(user);
    const T0 = (w: Prisma.FinEntryWhereInput): Prisma.FinEntryWhereInput => (lim0 ? { AND: [w, lim0] } : w);
    return (
      <>
        <PageHeader eyebrow="Finance" title="Finance report" description="Pick week, month, quarter or year. Export gives exactly that period as PDF, print or Excel."
          actions={<div className="flex flex-wrap items-center gap-2"><PeriodTabs active={period} at={format(at, "yyyy-MM-dd")} />{!lim0 && <ReportButtons month={format(at, "yyyy-MM")} period={period} at={format(at, "yyyy-MM-dd")} excel={canExcel} />}</div>} />
        <PeriodReport kind={period} at={at} T={T0} />
      </>
    );
  }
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
  // Extra views (Dec 2026): 6-month trend, money in by category, supplier bills still unpaid, new payees.
  const trendFrom = startOfMonth(subMonths(month, 5));
  const [trendOut, trendIn, inByCat, payables, earlierPayees, splitNow, splitYear] = await Promise.all([
    db.finEntry.findMany({ where: T(companyExpense({ date: range(trendFrom, mTo) })), select: { date: true, amount: true } }),
    db.finEntry.findMany({ where: T({ kind: "in", status: "approved", personal: false, date: range(trendFrom, mTo) }), select: { date: true, amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId"], where: T({ kind: "in", status: "approved", personal: false, date: range(mFrom, mTo) }), _sum: { amount: true }, _count: true }),
    db.finPayable.findMany({ where: { status: "open", OR: [{ dueDate: { lte: mTo } }, { dueDate: null, billDate: { lte: mTo } }] }, orderBy: [{ dueDate: "asc" }], take: 12 }),
    db.finEntry.findMany({ where: T(companyExpense({ date: { lt: mFrom }, party: { in: byPayee.map((r) => r.party).filter((x): x is string => !!x) } })), select: { party: true }, distinct: ["party"] }),
    db.finEntry.groupBy({ by: ["categoryId", "accountId"], where: T(companyExpense({ date: range(mFrom, mTo) })), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId", "accountId"], where: T(companyExpense({ date: range(yFrom, mTo) })), _sum: { amount: true } }),
  ]);

  // Every category (entries are already company-only), so nothing filed under a "personal" category goes missing.
  const company = tree;
  const breakdown = new Map(categoryBreakdown(splitNow, splitYear, tree, new Map(holders.map((h) => [h.id, h.name]))).map((g) => [g.id, g]));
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
  // 6 months, money in vs out.
  const trend = Array.from({ length: 6 }, (_, i) => { const m = subMonths(month, 5 - i); const k = mk(m);
    return { key: k, label: format(m, "MMM yy"), out: trendOut.filter((e) => mk(e.date) === k).reduce((a, e) => a + e.amount, 0), in: trendIn.filter((e) => mk(e.date) === k).reduce((a, e) => a + e.amount, 0) }; });
  const trendMax = Math.max(1, ...trend.flatMap((t) => [t.in, t.out]));
  // Week by week (1–7, 8–14, 15–21, 22–28, 29+).
  const weeks = [1, 8, 15, 22, 29].filter((d) => d <= getDaysInMonth(month)).map((d, i, all) => { const end = all[i + 1] ? all[i + 1]! - 1 : getDaysInMonth(month);
    const list = byDay.filter((e) => e.date.getDate() >= d && e.date.getDate() <= end); return { label: `${d}–${end} ${format(month, "MMM")}`, total: list.reduce((a, e) => a + e.amount, 0), n: list.length }; });
  const catName = new Map(tree.flatMap((c) => [[c.id, c.name] as const, ...c.subs.map((x) => [x.id, `${c.name} › ${x.name}`] as const)]));
  const known = new Set(earlierPayees.map((p) => p.party));
  const newPayees = byPayee.filter((r) => r.party && !known.has(r.party));
  const avgExpense = count ? total / count : 0;
  const unusual = rows.filter((e) => avgExpense && e.amount >= Math.max(avgExpense * 4, 1)).sort((a, b) => b.amount - a.amount).slice(0, 3);
  // What changed: the few things worth a look, written out.
  const highlights: { tone: "red" | "green" | "amber" | "ink"; text: string; href?: string }[] = [];
  for (const r of catRows.filter((r) => r.prev && r.now - r.prev > Math.max(5000, r.prev * 0.25)).sort((a, b) => (b.now - b.prev) - (a.now - a.prev)).slice(0, 3)) highlights.push({ tone: "red", text: `${r.c.name} up ${pkr(r.now - r.prev)} (+${change(r.now, r.prev)}%) on ${format(pFrom, "MMMM")}`, href: `/finance/entries?cat=${r.c.id}&month=${mk(month)}` });
  // "Down" only once the month is over (mid-month every category looks down against a full month).
  if (!isCurrent) for (const r of catRows.filter((r) => r.prev && r.prev - r.now > Math.max(5000, r.prev * 0.25)).sort((a, b) => (b.prev - b.now) - (a.prev - a.now)).slice(0, 2)) highlights.push({ tone: "green", text: `${r.c.name} down ${pkr(r.prev - r.now)} (${change(r.now, r.prev)}%)`, href: `/finance/entries?cat=${r.c.id}&month=${mk(month)}` });
  for (const r of catRows.filter((r) => r.budget && r.now > r.budget)) highlights.push({ tone: "red", text: `${r.c.name} is over budget: ${pkr(r.now)} of ${pkr(r.budget)} (${pct(r.now, r.budget)}%)`, href: `/finance/budgets` });
  for (const e of unusual) highlights.push({ tone: "amber", text: `Large expense: ${pkr(e.amount)} · ${e.description} (${format(e.date, "d MMM")}), ${Math.round(e.amount / avgExpense)}× the average`, href: `/finance/entries/${e.id}` });
  if (newPayees.length) highlights.push({ tone: "ink", text: `New payee${newPayees.length > 1 ? "s" : ""} this month: ${newPayees.slice(0, 4).map((r) => `${r.party} (${pkr(r._sum.amount ?? 0)})`).join(", ")}` });
  if (total && income) highlights.push({ tone: income >= total ? "green" : "red", text: income >= total ? `More came in than went out: ${pkr(income - total)} ahead` : `Spent ${pkr(total - income)} more than came in` });
  const unpaid = payables.reduce((a, b) => a + b.amount, 0);
  const text = [
    `💰 *Finance report — ${format(month, "MMMM yyyy")}*`, "",
    `Spent: ${pkr(total)} (${count} expenses) · ${change(total, prevTotal) >= 0 ? "▲" : "▼"} ${Math.abs(change(total, prevTotal))}% vs ${format(pFrom, "MMMM")}`,
    `Money in: ${pkr(income)} · Net: ${pkr(income - total)}`, `Average per day: ${pkr(perDay)} · Year so far: ${pkr(yearTotal)}`,
    noProof._count ? `⚠️ ${noProof._count} expenses (${pkr(noProof._sum.amount ?? 0)}) have no bill` : "✅ Every expense has a bill", "",
    ...(highlights.length ? ["*What changed*", ...highlights.map((h) => `• ${h.text}`), ""] : []),
    ...(payables.length ? [`📄 Supplier bills unpaid: ${payables.length} · ${pkr(unpaid)}`, ""] : []),
    "*By category*", ...catRows.filter((r) => r.now).map((r) => `• ${r.c.name}: ${pkr(r.now)}${r.prev ? ` (${change(r.now, r.prev) >= 0 ? "+" : ""}${change(r.now, r.prev)}%)` : ""}`),
  ].join("\n");

  return (
    <>
      <PageHeader eyebrow="Finance" title="Finance report" description="Pick week, month, quarter or year. The month in detail: against last month and the 12-month average, by category, day, payer, payee and tag, with every expense in date order."
        actions={<div className="flex flex-wrap items-center gap-2">
          <CopyReport target="fin-report" text={text} fileName={`Finance report ${format(month, "MMMM yyyy")}`} />
          <PeriodTabs active="month" at={`${mk(month)}-15`} />
          {!lim && <ReportButtons month={format(month, "yyyy-MM")} excel={canExcel} />}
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

        {highlights.length > 0 && (
          <Card className="p-5">
            <h2 className="mb-2 font-semibold">What changed</h2>
            <ul className="space-y-1.5 text-sm">
              {highlights.map((h, i) => {
                const dot = { red: "bg-red-500", green: "bg-emerald-500", amber: "bg-amber-500", ink: "bg-navy-800" }[h.tone];
                const body = <><span className={cn("mt-1.5 size-2 shrink-0 rounded-full", dot)} /><span>{h.text}</span></>;
                return <li key={i}>{h.href ? <Link href={h.href} className="flex items-start gap-2 hover:underline">{body}</Link> : <span className="flex items-start gap-2">{body}</span>}</li>;
              })}
            </ul>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="p-5 lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Last 6 months</h2>
              <p className="flex items-center gap-3 text-xs text-muted"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-emerald-500" />Money in</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-navy-800" />Spent</span></p>
            </div>
            <div className="flex h-44 items-end gap-3 border-b border-line">
              {trend.map((t) => (
                <Link key={t.key} href={`/finance/report?month=${t.key}`} title={`${t.label}\nMoney in: ${pkr(t.in)}\nSpent: ${pkr(t.out)}\nNet: ${pkr(t.in - t.out)}`} className={cn("group flex h-full flex-1 items-end justify-center gap-[2px] rounded-t-md px-1 hover:bg-canvas", t.key === mk(month) && "bg-canvas/70")}>
                  <span className="w-1/3 max-w-6 rounded-t bg-emerald-500" style={{ height: `${Math.max(t.in ? 2 : 0, (t.in / trendMax) * 100)}%` }} />
                  <span className="w-1/3 max-w-6 rounded-t bg-navy-800" style={{ height: `${Math.max(t.out ? 2 : 0, (t.out / trendMax) * 100)}%` }} />
                </Link>
              ))}
            </div>
            <div className="mt-1.5 flex gap-3 text-center text-[11px]">
              {trend.map((t) => <div key={t.key} className="flex-1"><p className={cn("font-medium", t.key === mk(month) ? "text-ink" : "text-muted")}>{t.label}</p><p className={cn("tabular-nums", t.in - t.out >= 0 ? "text-emerald-700" : "text-red-600")}>{t.in || t.out ? `${t.in - t.out >= 0 ? "+" : "−"}${pkr(Math.abs(t.in - t.out))}` : "—"}</p></div>)}
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Week by week</h2>
            <ul className="space-y-2 text-sm">
              {weeks.map((w) => (
                <li key={w.label}>
                  <div className="flex justify-between"><span className="text-muted">{w.label}</span><span className="font-medium tabular-nums">{pkr(w.total)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-navy-800" style={{ width: `${pct(w.total, Math.max(1, ...weeks.map((x) => x.total)))}%` }} /></div>
                </li>
              ))}
            </ul>
          </Card>
        </div>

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
                      {(breakdown.get(c.id)?.lines.filter((l) => l.now).length ?? 0) > 0 && (
                        <span className="mt-1 grid gap-0.5 text-xs text-muted">{breakdown.get(c.id)!.lines.filter((l) => l.now).map((l) => (
                          <span key={l.key} className={cn("flex justify-between gap-3", l.kind === "holder" ? "mt-1 font-medium text-violet-800" : l.kind === "holderSub" ? "pl-3" : "", l.kind === "general" && "italic")}><span className="truncate">{l.name}</span><span className="tabular-nums">{pkr(l.now)}</span></span>
                        ))}</span>
                      )}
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
                {(() => { const knownCats = new Set(tree.flatMap((c) => [c.id, ...c.subs.map((x) => x.id)])); const none = (rs: typeof thisCat | typeof prevCat) => rs.filter((r) => !r.categoryId || !knownCats.has(r.categoryId)).reduce((x, r) => x + (r._sum.amount ?? 0), 0); const n = none(thisCat), pv = none(prevCat), yr = none(yearCat); return n || pv || yr ? (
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
          <Card className="p-5"><h2 className="mb-3 font-semibold">Money in by category</h2>
            <BarList rows={inByCat.map((r) => ({ name: r.categoryId ? catName.get(r.categoryId) ?? "—" : "No category", value: r._sum.amount ?? 0, display: pkr(r._sum.amount ?? 0), sub: `${r._count} entr${r._count === 1 ? "y" : "ies"}` })).sort((a, b) => b.value - a.value)} empty="Nothing came in this month." />
          </Card>
          <Card className="p-5"><h2 className="mb-1 font-semibold">Supplier bills unpaid</h2>
            <p className="mb-3 text-xs text-muted">{payables.length ? `${pkr(unpaid)} due by the end of ${format(month, "MMMM")}` : "Nothing due."}</p>
            <ul className="divide-y divide-line text-sm">
              {payables.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0"><span className="block truncate font-medium">{b.party}</span><span className={cn("text-xs", b.dueDate && b.dueDate < new Date() ? "text-red-600" : "text-muted")}>{b.dueDate ? `due ${format(b.dueDate, "d MMM")}` : `billed ${format(b.billDate, "d MMM")}`}</span></span>
                  <span className="shrink-0 tabular-nums">{pkr(b.amount)}</span>
                </li>
              ))}
            </ul>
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
