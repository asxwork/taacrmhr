import Link from "@/components/link";
import { differenceInCalendarDays, format, subDays } from "date-fns";
import { FileWarning, Paperclip } from "lucide-react";
import { db } from "@/lib/db";
import { balances, categoryTree, companyExpense, lakh, pkr } from "@/lib/finance";
import { marketingReturn } from "@/lib/finance-reports";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui";
import { DrillTiles, type DrillTile } from "@/components/drill-tiles";
import { BarList } from "@/components/charts";
import { ReportButtons } from "@/app/(app)/finance/report-buttons";

/** Finance tab: money in and out for the period against the one before, cash with everyone, where it went, bills. */
export async function BossFinanceReport({ from, to }: { from: Date; to: Date }) {
  // The period before, of the same length, for the arrows.
  const days = differenceInCalendarDays(to, from) + 1;
  const pTo = subDays(from, 1), pFrom = subDays(pTo, days - 1);
  const range = (a: Date, b: Date) => ({ gte: a, lte: b });
  const [tree, holders, spent, spentPrev, moneyIn, moneyInPrev, byCat, byCatPrev, biggest, pending, noBill, questions, mkt] = await Promise.all([
    categoryTree(),
    balances(),
    db.finEntry.aggregate({ where: companyExpense({ date: range(from, to) }), _sum: { amount: true }, _count: true }),
    db.finEntry.aggregate({ where: companyExpense({ date: range(pFrom, pTo) }), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: { kind: "in", status: "approved", personal: false, date: range(from, to) }, _sum: { amount: true } }),
    db.finEntry.aggregate({ where: { kind: "in", status: "approved", personal: false, date: range(pFrom, pTo) }, _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId"], where: companyExpense({ date: range(from, to) }), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId"], where: companyExpense({ date: range(pFrom, pTo) }), _sum: { amount: true } }),
    db.finEntry.findMany({ where: companyExpense({ date: range(from, to) }), include: { account: { select: { name: true } }, category: { select: { name: true } }, _count: { select: { proofs: true } } }, orderBy: { amount: "desc" }, take: 8 }),
    db.finEntry.aggregate({ where: { status: "pending" }, _sum: { amount: true }, _count: true }),
    db.finEntry.aggregate({ where: companyExpense({ date: range(from, to), receipt: null, proofs: { none: {} } }), _sum: { amount: true }, _count: true }),
    db.finQuery.count({ where: { status: "open" } }),
    marketingReturn(from, to).catch(() => null),
  ]);

  const out = spent._sum.amount ?? 0, outPrev = spentPrev._sum.amount ?? 0;
  const inn = moneyIn._sum.amount ?? 0, innPrev = moneyInPrev._sum.amount ?? 0;
  const cash = holders.filter((h) => h.active).reduce((s, h) => s + h.balance, 0);
  const proofPct = out ? Math.round(((out - (noBill._sum.amount ?? 0)) / out) * 100) : 100;
  const vs = (now: number, before: number) => (before ? `${now >= before ? "▲" : "▼"} ${Math.abs(Math.round(((now - before) / before) * 100))}% vs before` : "nothing before");
  // The entries list filters by month: link to the month the period ends in.
  const fin = (q: Record<string, string>) => `/finance/entries?${new URLSearchParams({ month: format(to, "yyyy-MM"), ...q })}`;

  // Spending by main category (subs added to their parent).
  const parentOf = new Map(tree.flatMap((p) => [[p.id, p.id] as const, ...p.subs.map((s) => [s.id, p.id] as const)]));
  const roll = (rows: { categoryId: string | null; _sum: { amount: number | null } }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) { const k = (r.categoryId && parentOf.get(r.categoryId)) || "none"; m.set(k, (m.get(k) ?? 0) + (r._sum.amount ?? 0)); }
    return m;
  };
  const now = roll(byCat), before = roll(byCatPrev);
  const cats = [...now.entries()].map(([id, v]) => ({ id, name: tree.find((p) => p.id === id)?.name ?? "No category", value: v, prev: before.get(id) ?? 0 })).sort((a, b) => b.value - a.value);

  const tiles: DrillTile[] = [
    { key: "out", label: "Company spent", tone: "red", value: lakh(out), sub: vs(out, outPrev), href: fin({}) },
    { key: "in", label: "Money in", tone: "green", value: lakh(inn), sub: vs(inn, innPrev), href: fin({ kind: "in" }) },
    { key: "net", label: inn - out >= 0 ? "In minus out" : "Out more than in", tone: inn - out >= 0 ? "teal" : "orange", value: lakh(Math.abs(inn - out)), sub: `${spent._count} expense entries` },
    { key: "cash", label: "Cash with everyone now", tone: "navy", value: lakh(cash), sub: `${holders.filter((h) => h.active).length} holders`, href: "/finance/holders" },
    { key: "pending", label: "Waiting for your OK", tone: pending._count ? "amber" : "slate", value: pending._count, sub: pending._count ? lakh(pending._sum.amount ?? 0) : "nothing pending", href: "/finance/approvals" },
    { key: "bills", label: "Spend with a bill", tone: proofPct >= 90 ? "green" : proofPct >= 70 ? "amber" : "red", value: `${proofPct}%`, sub: noBill._count ? `${noBill._count} without a bill · ${lakh(noBill._sum.amount ?? 0)}` : "every expense has its bill", href: fin({ proof: "missing" }) },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted">Printable report: this month, a whole year or any months</span>
        <ReportButtons month={format(to, "yyyy-MM")} />
      </div>
      <DrillTiles tiles={tiles} className="mb-6 sm:grid-cols-3 xl:grid-cols-6" />
      <div className="mb-6 grid grid-cols-1 items-start gap-4 xl:grid-cols-[3fr_2fr]">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2"><h3 className="text-sm font-medium">Where the money went</h3><span className="text-xs text-muted">vs the {days} days before</span></div>
          <BarList rows={cats.map((c) => ({ name: c.name, value: c.value, display: lakh(c.value), sub: c.prev ? `${c.value >= c.prev ? "▲" : "▼"} ${Math.abs(Math.round(((c.value - c.prev) / c.prev) * 100))}%` : "new", href: c.id !== "none" ? fin({ cat: c.id }) : undefined }))} empty="No company expenses in this period." />
        </Card>
        <Card className="overflow-hidden">
          <h3 className="border-b border-line px-5 py-3 text-sm font-medium">Cash with each holder</h3>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {holders.filter((h) => h.active).sort((a, b) => b.balance - a.balance).map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <span className="min-w-0 truncate">{h.name}{h.branch ? <span className="text-xs text-muted"> · {h.branch}</span> : null}</span>
                <span className={cn("shrink-0 whitespace-nowrap font-medium tabular-nums", h.balance < 0 ? "text-red-600" : h.lowAlert != null && h.balance < h.lowAlert ? "text-amber-700" : "")}>{pkr(h.balance)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <h3 className="border-b border-line px-5 py-3 text-sm font-medium">Biggest expenses</h3>
          {biggest.length === 0 ? <p className="px-5 py-4 text-sm text-muted">None in this period.</p> : (
            <ul className="divide-y divide-line">
              {[...biggest].sort((a, b) => +a.date - +b.date).map((e) => {
                const bill = !!e.receipt || e._count.proofs > 0;
                return (
                  <li key={e.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <span title={bill ? "Bill attached" : "No bill"} className={cn("grid size-7 shrink-0 place-items-center rounded-lg", bill ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600")}>{bill ? <Paperclip className="size-3.5" /> : <FileWarning className="size-3.5" />}</span>
                    <span className="min-w-0 flex-1">
                      <Link href={`/finance/entries/${e.id}`} className="block truncate font-medium hover:underline">{e.description}</Link>
                      <span className="block truncate text-xs text-muted">{[format(e.date, "d MMM"), e.category?.name, e.account.name].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="font-medium tabular-nums">{pkr(e.amount)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          {mkt && mkt.totalSpend > 0 && (
            <Card className="p-5">
              <h3 className="mb-1 text-sm font-medium">Marketing: what a lead costs</h3>
              <p className="mb-4 text-xs text-muted">{lakh(mkt.totalSpend)} spent · {mkt.totalLeads} leads · {mkt.totalDeals} deals{mkt.totalLeads ? ` · ${pkr(mkt.totalSpend / mkt.totalLeads)} per lead` : ""}</p>
              <BarList rows={mkt.rows.filter((r) => r.spend).map((r) => ({ name: r.name, value: r.spend, display: lakh(r.spend), sub: r.leads ? `${pkr(r.spend / r.leads)} / lead · ${r.deals} deals` : "no leads" }))} />
            </Card>
          )}
          <Card className="p-5 text-sm">
            <h3 className="mb-3 font-medium">Finance reports</h3>
            <div className="flex flex-wrap gap-2">
              {([["/finance/boss", "Monthly boss view"], ["/finance/report", "Monthly report"], ["/finance/pnl", "Profit & loss"], ["/finance/forecast", "Cash forecast"], ["/finance/questions", `Questions${questions ? ` (${questions} open)` : ""}`]] as const).map(([href, label]) => (
                <Link key={href} href={href} className="rounded-lg border border-line px-3 py-1.5 hover:bg-canvas">{label}</Link>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
