import Link from "next/link";
import { notFound } from "next/navigation";
import { addDays, differenceInCalendarDays, differenceInCalendarMonths, endOfDay, isValid, endOfMonth, format, parse, startOfDay, startOfMonth, startOfYear, subDays, subMonths } from "date-fns";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { balances, categoryTree, companyExpense, pkr } from "@/lib/finance";
import { fileUrl } from "@/lib/files";
import { PrintButton } from "@/components/print-button";
import { categoryBreakdown } from "@/lib/finance-breakdown";

export async function generateMetadata({ params }: { params: Promise<{ month: string }> }) {
  // The title is also the PDF's file name, so it names the period (a year export must not say "monthly").
  const { month: m } = await params;
  return { title: `Finance report ${m.replace("_", " to ")}` };
}
const isImage = (p: string) => /\.(jpe?g|png|webp|gif)$/i.test(p);

/** Printable monthly report (Print, or Download PDF): summary, categories, offices, holders, Sir personal, bill images. */
export default async function FinanceReport({ params, searchParams }: { params: Promise<{ month: string }>; searchParams: Promise<{ auto?: string }> }) {
  const auto = (await searchParams).auto;
  // Finance users and the Boss (Boss dashboard → Finance tab) can open it.
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "finance") && !can(user, "finance.boss")) redirect("/no-access");
  // The month report is the whole company's spending: only people who see all Finance entries.
  const { financeLimit, privateHidden } = await import("@/lib/finance");
  if (financeLimit(user)) redirect("/no-access");
  const { month: m } = await params;
  // One month ("2026-11"), a whole year ("2026") or a range of months ("2026-01_2026-06").
  const range = m.match(/^(\d{4}-\d{2})_(\d{4}-\d{2})$/);
  // Days ("2026-12-21_2026-12-27"): a week or any run of days.
  const days = m.match(/^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/);
  if (!/^\d{4}(-\d{2})?$/.test(m) && !range && !days) notFound();
  const dFrom = days ? startOfDay(parse(days[1]!, "yyyy-MM-dd", new Date())) : null, dTo = days ? endOfDay(parse(days[2]!, "yyyy-MM-dd", new Date())) : null;
  if (days && (!isValid(dFrom!) || !isValid(dTo!) || dTo! < dFrom! || differenceInCalendarDays(dTo!, dFrom!) > 400)) notFound();
  const whole = /^\d{4}$/.test(m);
  const month = dFrom ? startOfMonth(dFrom) : parse(whole ? `${m}-01` : range ? range[1]! : m, "yyyy-MM", new Date());
  const lastMonth = dTo ? startOfMonth(dTo) : whole ? parse(`${m}-12`, "yyyy-MM", new Date()) : range ? parse(range[2]!, "yyyy-MM", new Date()) : month;
  if (!isValid(month) || !isValid(lastMonth) || lastMonth < month || differenceInCalendarMonths(lastMonth, month) > 59) notFound();
  const multi = whole || !!range || !!days;
  const months = differenceInCalendarMonths(lastMonth, month) + 1;
  const nDays = days ? differenceInCalendarDays(dTo!, dFrom!) + 1 : 0;
  const mFrom = dFrom ?? startOfMonth(month), mTo = dTo ?? endOfMonth(lastMonth);
  // Previous period of the same length (last month, last year, the months or days just before).
  const pFrom = days ? startOfDay(subDays(dFrom!, nDays)) : startOfMonth(subMonths(month, months)), pTo = days ? endOfDay(subDays(dFrom!, 1)) : endOfMonth(subMonths(month, 1));
  // Second column: year to date for one month; the previous period for a year / range.
  const yFrom = multi ? pFrom : startOfYear(month), yTo = multi ? pTo : mTo;
  const title = days ? `${format(dFrom!, "d MMM")} – ${format(dTo!, "d MMM yyyy")}` : whole ? `Year ${m}` : range ? `${format(month, "MMM yyyy")} – ${format(lastMonth, "MMM yyyy")}` : format(month, "MMMM yyyy");
  const prevLabel = days ? `${format(pFrom, "d MMM")} – ${format(pTo, "d MMM")}` : whole ? String(Number(m) - 1) : range ? `${format(pFrom, "MMM yy")} – ${format(pTo, "MMM yy")}` : format(pFrom, "MMMM");
  const seePersonal = can(user, "finance.personal");
  const [tree, byCat, byCatYear, prevTotal, entries, personal, holders, company] = await Promise.all([
    categoryTree(),
    db.finEntry.groupBy({ by: ["categoryId", "accountId"], where: companyExpense({ date: { gte: mFrom, lte: mTo } }), _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["categoryId", "accountId"], where: companyExpense({ date: { gte: yFrom, lte: yTo } }), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: companyExpense({ date: { gte: pFrom, lte: pTo } }), _sum: { amount: true } }),
    // Each expense listed (private holders' lines only for boss view; the category totals above still count them).
    db.finEntry.findMany({ where: { AND: [companyExpense({ date: { gte: mFrom, lte: mTo } }), ...(privateHidden(user) ? [privateHidden(user)!] : [])] }, include: { account: true, proofs: { take: 1 }, category: { select: { name: true, parent: { select: { name: true } } } } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
    seePersonal ? db.finEntry.findMany({ where: { status: "approved", kind: "expense", personal: true, date: { gte: mFrom, lte: mTo } }, orderBy: { date: "asc" } }) : [],
    balances(mTo > new Date() ? new Date() : mTo),
    db.setting.findUnique({ where: { key: "company.name" } }),
  ]);
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  // Only the office petty cash (Bushra's): not branch cash, owner money, cards or Sir personal.
  const petty0 = holders.filter((h) => h.active && h.kind === "petty" && !h.branch && !/personal/i.test(h.name));
  const pettyCash = petty0.length ? petty0 : holders.filter((h) => h.active && /petty/i.test(h.name) && !/personal/i.test(h.name));
  const groups = categoryBreakdown(byCat, byCatYear, tree, holderName);
  const total = byCat.reduce((s, r) => s + (r._sum.amount ?? 0), 0);
  const yearTotal = byCatYear.reduce((s, r) => s + (r._sum.amount ?? 0), 0);
  const listed = entries.reduce((s, e) => s + e.amount, 0);
  const withProof = entries.filter((e) => e.receipt || e.proofs.length);
  const proofPct = listed ? Math.round((withProof.reduce((s, e) => s + e.amount, 0) / listed) * 100) : 100;
  const byPayer = new Map<string, number>();
  for (const r of byCat) byPayer.set(r.accountId, (byPayer.get(r.accountId) ?? 0) + (r._sum.amount ?? 0));
  const payers = [...byPayer].sort((a, b) => b[1] - a[1]);
  const byOffice = new Map<string, number>();
  for (const e of entries) byOffice.set(e.account.branch || "Head office (DHA)", (byOffice.get(e.account.branch || "Head office (DHA)") ?? 0) + e.amount);
  const images = withProof.map((e) => ({ e, path: e.proofs[0]?.path ?? e.receipt! })).filter((x) => isImage(x.path)).slice(0, 60);
  // The 15 largest, listed in date order.
  const biggest = [...entries].sort((a, b) => b.amount - a.amount).slice(0, 15).sort((a, b) => +a.date - +b.date);
  const prev = prevTotal._sum.amount ?? 0;
  // No data for the earlier period (e.g. last year not entered): leave the comparison out.
  // Whole year: no comparison with the year before (earlier years aren't in AMS). Ranges: only when there's data.
  const showSecond = !multi || (!whole && yearTotal > 0);
  // Bars: day by day for a run of up to 31 days, otherwise month by month.
  const byDays = !!days && nDays <= 31;
  const perMonth = byDays
    ? Array.from({ length: nDays }, (_, i) => { const d = addDays(dFrom!, i); const k = format(d, "yyyy-MM-dd"); return { k, label: format(d, nDays <= 7 ? "EEE d" : "d"), v: entries.filter((e) => format(e.date, "yyyy-MM-dd") === k).reduce((a, e) => a + e.amount, 0) }; })
    : Array.from({ length: months }, (_, i) => { const d = startOfMonth(subMonths(lastMonth, months - 1 - i)); const k = format(d, "yyyy-MM");
    return { k, label: format(d, months > 12 ? "MMM yy" : "MMM"), v: entries.filter((e) => format(e.date, "yyyy-MM") === k).reduce((a, e) => a + e.amount, 0) }; });
  const unit = byDays ? "day" : "month";
  const delta = prev ? Math.round(((total - prev) / prev) * 100) : null;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const th = "px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500";
  const td = "px-3 py-2";
  const card = "rounded-xl border border-slate-200 bg-white";
  const BAR = ["bg-[#0f2a4a]", "bg-sky-600", "bg-emerald-600", "bg-amber-500", "bg-violet-600", "bg-rose-500", "bg-teal-600", "bg-slate-400", "bg-lime-600", "bg-fuchsia-500", "bg-orange-700", "bg-cyan-400"];

  return (
    <div data-print-area className="mx-auto max-w-[210mm] bg-white p-4 text-[12.5px] text-slate-900 [print-color-adjust:exact] [-webkit-print-color-adjust:exact] sm:p-8 print:p-0">
      <div className="mb-6 flex items-center justify-between print:hidden"><Link href="/finance" className="text-sm text-slate-500 hover:underline">← Finance</Link><PrintButton target="[data-print-area]" fileName={`Finance report ${m}`} auto={auto === "print" || auto === "pdf" ? auto : undefined} /></div>

      <header className="mb-5 overflow-hidden rounded-2xl bg-[#0f2a4a] px-6 py-5 text-white">
        <p className="text-[10px] uppercase tracking-[0.25em] text-white/60">{company?.value || "The Advisor Associates"} · Finance</p>
        <h1 className="mt-1 text-2xl font-semibold">{title} report</h1>
        <p className="mt-0.5 text-[11px] text-white/60">Prepared {format(new Date(), "d MMM yyyy, h:mm a")} by {user.name}</p>
      </header>

      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([
          ["Company spent", pkr(total), `${entries.length} expenses`],
          showSecond && prev ? [`vs ${prevLabel}`, delta == null ? "—" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}%`, `was ${pkr(prev)}`] : [`Busiest ${unit}`, multi ? (perMonth.reduce((a, b) => (b.v > a.v ? b : a), perMonth[0]!)?.label ?? "—") : "—", multi ? pkr(Math.max(0, ...perMonth.map((x) => x.v))) : "no earlier data"],
          multi ? [`Average a ${unit}`, pkr(total / (byDays ? nDays : months)), byDays ? `${nDays} days` : `${months} months`] : ["Year so far", pkr(yearTotal), `since ${format(yFrom, "d MMM")}`],
          ["With a bill", `${proofPct}%`, `${withProof.length} of ${entries.length}`],
        ] as const).map(([l, v, sub], i) => (
          <div key={l} className={card + " p-3"}><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{l}</p>
            <p className={"mt-1 text-lg font-semibold tabular-nums " + (i === 1 && delta != null ? (delta > 0 ? "text-red-600" : "text-emerald-600") : "")}>{v}</p><p className="text-[10px] text-slate-500">{sub}</p></div>
        ))}
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-sm font-semibold">Where the money went</h2>
        <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-slate-100">{groups.filter((g) => g.now).map((g, i) => <div key={g.id} className={BAR[i % BAR.length]} style={{ width: `${pct(g.now)}%` }} title={g.name} />)}</div>
        <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">{groups.filter((g) => g.now).map((g, i) => <span key={g.id} className="inline-flex items-center gap-1.5"><span className={"size-2.5 rounded-sm " + BAR[i % BAR.length]} />{g.name} <b className="tabular-nums">{pct(g.now)}%</b></span>)}</div>
        <div className={card + " overflow-hidden"}>
          <table className="w-full"><thead className="bg-slate-50"><tr><th className={th}>Category</th><th className={`${th} text-right`}>{multi ? "This period" : format(month, "MMM")}</th><th className={`${th} w-14 text-right`}>Share</th>{showSecond && <th className={`${th} text-right`}>{multi ? prevLabel : "Year to date"}</th>}</tr></thead>
            <tbody>{groups.map((g, gi) => [
              <tr key={g.id} className="break-inside-avoid border-t border-slate-200 bg-white font-semibold"><td className={td}><span className="inline-flex items-center gap-2"><span className={"size-2.5 rounded-sm " + (g.now ? BAR[groups.filter((x) => x.now).indexOf(g) % BAR.length] : "bg-slate-200")} />{g.name}{g.byHolder && <span className="rounded bg-violet-50 px-1.5 text-[10px] font-medium text-violet-700">by who paid</span>}</span></td><td className={`${td} text-right tabular-nums`}>{pkr(g.now)}</td><td className={`${td} text-right text-slate-500`}>{pct(g.now)}%</td>{showSecond && <td className={`${td} text-right tabular-nums`}>{pkr(g.year)}</td>}</tr>,
              // Lines with nothing this month are left out (their money still counts in the year-to-date totals).
              ...g.lines.filter((l) => l.now).map((l) => (
                <tr key={`${gi}-${l.key}`} className={l.kind === "holder" ? "bg-violet-50/60 text-[12px] font-medium text-violet-900" : "text-[12px] text-slate-600"}>
                  <td className={`py-2 pr-3 ${l.kind === "holderSub" ? "pl-12" : "pl-8"} ${l.kind === "general" ? "italic" : ""}`}>{l.kind === "holderSub" && <span className="mr-1.5 text-slate-300">└</span>}{l.name}</td>
                  <td className={`${td} text-right tabular-nums`}>{pkr(l.now)}</td><td className={`${td} text-right text-slate-400`}>{l.kind === "holder" || l.kind === "sub" || l.kind === "general" ? `${pct(l.now)}%` : ""}</td>{showSecond && <td className={`${td} text-right tabular-nums`}>{pkr(l.year)}</td>}
                </tr>
              )),
            ])}
            <tr className="border-t-2 border-slate-900 font-semibold"><td className={td}>Total</td><td className={`${td} text-right tabular-nums`}>{pkr(total)}</td><td className={`${td} text-right`}>100%</td>{showSecond && <td className={`${td} text-right tabular-nums`}>{pkr(yearTotal)}</td>}</tr></tbody></table>
        </div>
      </section>

      {multi && (
        <section className="mb-6 break-inside-avoid">
          <h2 className="mb-2 text-sm font-semibold">{byDays ? "Day by day" : "Month by month"}</h2>
          <div className={card + " p-4"}>
            {(() => { const max = Math.max(1, ...perMonth.map((x) => x.v)); return perMonth.map((x) => (
              <div key={x.k} className="flex items-center gap-3 py-1 text-[12px]"><span className="w-16 shrink-0 text-slate-500">{x.label}</span><div className="h-2.5 flex-1 rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0f2a4a]" style={{ width: `${(x.v / max) * 100}%` }} /></div><span className="w-28 shrink-0 text-right font-medium tabular-nums">{pkr(x.v)}</span></div>
            )); })()}
          </div>
        </section>
      )}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 break-inside-avoid">
        <div className={card + " p-4"}><h2 className="mb-2 text-sm font-semibold">Who paid</h2>
          {payers.map(([id, v]) => <div key={id} className="mb-2"><div className="flex justify-between text-[12px]"><span>{holderName.get(id) ?? "—"}</span><b className="tabular-nums">{pkr(v)}</b></div><div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0f2a4a]" style={{ width: `${pct(v)}%` }} /></div></div>)}
          {byOffice.size > 1 && <div className="mt-3 border-t border-slate-100 pt-2 text-[12px]">{[...byOffice].map(([o, v]) => <div key={o} className="flex justify-between py-0.5"><span className="text-slate-500">{o}</span><span className="tabular-nums">{pkr(v)}</span></div>)}</div>}
        </div>
        <div className={card + " p-4"}><h2 className="mb-2 text-sm font-semibold">Petty cash on {format(mTo > new Date() ? new Date() : mTo, "d MMM")}</h2>
          {pettyCash.map((h) => <div key={h.id} className="flex justify-between border-b border-slate-100 py-1.5 text-[12px] last:border-0"><span>{h.name}</span><span className={"tabular-nums " + (h.kind !== "owner" && h.kind !== "card" && h.balance < 0 ? "text-red-600" : "")}>{h.kind === "owner" && h.balance < 0 ? `${pkr(-h.balance)} put in` : h.kind === "card" ? `${pkr(Math.max(0, -h.balance))} on card` : pkr(h.balance)}</span></div>)}
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-sm font-semibold">Biggest expenses</h2>
        <div className={card + " overflow-hidden"}><table className="w-full"><thead className="bg-slate-50"><tr><th className={th}>Date</th><th className={th}>What</th><th className={th}>Category</th><th className={th}>Paid by</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-center`}>Bill</th></tr></thead>
          <tbody>{biggest.map((e) => <tr key={e.id} className="border-t border-slate-100"><td className={`${td} whitespace-nowrap text-slate-500`}>{format(e.date, "d MMM")}</td><td className={td}>{e.description}</td><td className={`${td} text-[11px] text-slate-500`}>{e.category ? (e.category.parent ? <>{e.category.parent.name} › <span className="text-slate-700">{e.category.name}</span></> : e.category.name) : <span className="text-amber-700">No category</span>}</td><td className={`${td} text-[11px] text-slate-500`}>{e.account.name}</td><td className={`${td} whitespace-nowrap text-right font-medium tabular-nums`}>{pkr(e.amount)}</td><td className={`${td} text-center`}>{e.receipt || e.proofs.length ? <span className="text-emerald-600">✓</span> : <span className="text-slate-300">—</span>}</td></tr>)}</tbody></table></div>
      </section>
      {seePersonal && personal.length > 0 && (
        <section className="mb-6 break-before-page">
          <h2 className="mb-2 text-sm font-semibold">Sir personal · {pkr(personal.reduce((s, e) => s + e.amount, 0))} <span className="font-normal text-slate-500">(not in company totals)</span></h2>
          <div className={card + " overflow-hidden"}><table className="w-full"><tbody className="[&_tr]:border-t [&_tr]:border-slate-100 [&_tr:first-child]:border-0">{personal.map((e) => <tr key={e.id}><td className={td}>{format(e.date, "d MMM")}</td><td className={td}>{e.description}</td><td className={`${td} text-right`}>{pkr(e.amount)}</td></tr>)}</tbody></table></div>
        </section>
      )}
      {images.length > 0 && (
        <section className="break-before-page">
          <h2 className="mb-3 font-semibold">Bills ({images.length})</h2>
          <div className="grid grid-cols-3 gap-3">{images.map(({ e, path }) => (
            <figure key={e.id} className="break-inside-avoid rounded border border-gray-200 p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(path, 800)} alt="" className="h-40 w-full object-contain" />
              <figcaption className="mt-1 text-[10px] leading-tight text-gray-600">{format(e.date, "d MMM")} · {pkr(e.amount)} · {e.description.slice(0, 60)}</figcaption>
            </figure>
          ))}</div>
        </section>
      )}
    </div>
  );
}
