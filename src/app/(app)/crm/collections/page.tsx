import Link from "@/components/link";
import { addMonths, differenceInCalendarDays, endOfMonth, format, startOfDay, startOfMonth } from "date-fns";
import type { Prisma } from "@prisma/client";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { redirect } from "next/navigation";
import { fmtPKR, waHref } from "@/lib/crm-shared";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";

export const metadata = { title: "Collections" };

type SP = { show?: string; agent?: string; q?: string };
const SHOWS = [["overdue", "Overdue"], ["week", "Due in 7 days"], ["month", "Due this month"], ["all", "All unpaid"]] as const;

/**
 * Instalment collection center: every client's unpaid instalments in one list. Overdue ones first, as a call list,
 * with a ready WhatsApp reminder, and what should come in this month and the next three.
 */
export default async function CollectionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.deals");
  if ((await disabledFeatures()).has("crm-collections")) redirect("/crm/deals");
  const sp = await searchParams;
  const show = SHOWS.some(([k]) => k === sp.show) ? sp.show! : "overdue";
  const today = startOfDay(new Date());
  const scope = (await scopeWhere(user, "crm.deals")) ?? {};
  const dealWhere: Prisma.DealWhereInput = { ...scope, stage: { kind: { not: "lost" } }, ...(sp.agent && { ownerId: sp.agent }) };

  // Unpaid = paid less than the amount (a part payment stays on the list with what's left).
  const items = await db.installment.findMany({
    where: { plan: { deal: dealWhere } },
    include: { plan: { select: { deal: { select: { id: true, title: true, owner: { select: { id: true, name: true } }, contact: { select: { name: true, phone: true } } } } } } },
    orderBy: { dueDate: "asc" }, take: 5000,
  });
  const unpaid = items.filter((i) => i.paidAmount < i.amount - 0.5);
  const left = (i: (typeof items)[number]) => i.amount - i.paidAmount;
  const sum = (xs: typeof items) => xs.reduce((s, i) => s + left(i), 0);
  const overdue = unpaid.filter((i) => i.dueDate < today);
  const monthEnd = endOfMonth(today);
  const dueMonth = unpaid.filter((i) => i.dueDate >= today && i.dueDate <= monthEnd);
  const collectedMonth = items.filter((i) => i.paidAt && i.paidAt >= startOfMonth(today)).reduce((s, i) => s + i.paidAmount, 0);
  const forecast = [1, 2, 3].map((n) => { const m = addMonths(startOfMonth(today), n); return { m, v: sum(unpaid.filter((i) => i.dueDate >= m && i.dueDate <= endOfMonth(m))) }; });

  const q = sp.q?.trim().toLowerCase();
  let list = show === "overdue" ? overdue : show === "week" ? unpaid.filter((i) => i.dueDate >= today && differenceInCalendarDays(i.dueDate, today) <= 7) : show === "month" ? dueMonth : unpaid;
  if (q) list = list.filter((i) => `${i.plan.deal.title} ${i.plan.deal.contact?.name ?? ""} ${i.plan.deal.contact?.phone ?? ""}`.toLowerCase().includes(q));
  const agents = [...new Map(items.flatMap((i) => (i.plan.deal.owner ? [[i.plan.deal.owner.id, i.plan.deal.owner.name] as const] : []))).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const href = (extra: Partial<SP>) => `/crm/collections?${new URLSearchParams(Object.entries({ show, agent: sp.agent, q: sp.q, ...extra }).filter(([, v]) => v) as [string, string][]).toString()}`;

  const message = (i: (typeof items)[number]) => {
    const late = differenceInCalendarDays(today, i.dueDate);
    return `Assalam o Alaikum ${i.plan.deal.contact?.name ?? ""}, this is a reminder from The Advisor Associates: your ${i.label} of ${fmtPKR(left(i))} for ${i.plan.deal.title} ${late > 0 ? `was due on ${format(i.dueDate, "d MMM yyyy")} (${late} day${late === 1 ? "" : "s"} ago)` : `is due on ${format(i.dueDate, "d MMM yyyy")}`}. Please let us know when you'll pay. Thank you.`;
  };

  return (
    <>
      <PageHeader title="Collections" description="Every client's unpaid instalments: overdue first, with a ready WhatsApp reminder, and what should come in next." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted">Overdue</p><p className="mt-1 text-xl font-semibold text-red-700">{fmtPKR(sum(overdue))}</p><p className="text-xs text-muted">{overdue.length} instalments · {new Set(overdue.map((i) => i.plan.deal.id)).size} clients</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Still due this month</p><p className="mt-1 text-xl font-semibold">{fmtPKR(sum(dueMonth))}</p><p className="text-xs text-muted">{dueMonth.length} instalments</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Collected this month</p><p className="mt-1 text-xl font-semibold text-emerald-700">{fmtPKR(collectedMonth)}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Next 3 months</p>{forecast.map((f) => <p key={+f.m} className="flex justify-between text-sm"><span className="text-muted">{format(f.m, "MMM")}</span><span className="font-medium">{fmtPKR(f.v)}</span></p>)}</Card>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {SHOWS.map(([k, l]) => <Link key={k} href={href({ show: k })} className={cn("rounded-full border px-3 py-1", show === k ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{l}</Link>)}
        <form className="ml-auto flex gap-2" action="/crm/collections">
          <input type="hidden" name="show" value={show} />
          {agents.length > 1 && (
            <select name="agent" defaultValue={sp.agent ?? ""} className="input h-9 w-44" aria-label="Agent">
              <option value="">All agents</option>
              {agents.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select>
          )}
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Client, deal or phone" className="input h-9 w-52" />
          <button className="h-9 rounded-lg border border-line px-3 hover:bg-canvas">Filter</button>
        </form>
      </div>

      {!list.length ? <EmptyState title={show === "overdue" ? "Nothing overdue" : "Nothing here"} description="Instalments come from each deal's payment plan (Deal → Payments)." /> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-3 py-2">Client</th><th className="px-3 py-2">Deal</th><th className="px-3 py-2">Instalment</th><th className="px-3 py-2">Due</th><th className="px-3 py-2 text-right">Left to pay</th><th className="px-3 py-2">Agent</th><th className="px-3 py-2"></th></tr>
            </thead>
            <tbody>
              {list.slice(0, 500).map((i) => {
                const late = differenceInCalendarDays(today, i.dueDate);
                const phone = i.plan.deal.contact?.phone;
                return (
                  <tr key={i.id} className="border-t border-line">
                    <td className="px-3 py-2"><p className="font-medium">{i.plan.deal.contact?.name ?? "—"}</p>{phone && <a href={`tel:${phone}`} className="text-xs text-muted hover:underline">{phone}</a>}</td>
                    <td className="px-3 py-2"><Link href={`/crm/deals/${i.plan.deal.id}`} className="hover:underline">{i.plan.deal.title}</Link></td>
                    <td className="px-3 py-2">{i.label}{i.paidAmount > 0 && <span className="block text-xs text-muted">part paid {fmtPKR(i.paidAmount)}</span>}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{format(i.dueDate, "d MMM yyyy")}{late > 0 ? <span className={cn("block text-xs font-medium", late > 30 ? "text-red-700" : "text-amber-700")}>{late} days late</span> : <span className="block text-xs text-muted">{late === 0 ? "today" : `in ${-late} days`}</span>}</td>
                    <td className="px-3 py-2 text-right font-medium">{fmtPKR(left(i))}</td>
                    <td className="px-3 py-2 text-muted">{i.plan.deal.owner?.name ?? "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-right">
                      {phone && <a href={`${waHref(phone)}?text=${encodeURIComponent(message(i))}`} target="_blank" rel="noreferrer" className="mr-2 rounded-lg border border-emerald-600/40 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-50">WhatsApp reminder</a>}
                      <Link href={`/crm/deals/${i.plan.deal.id}/payments`} className="rounded-lg border border-line px-2 py-1 text-xs hover:bg-canvas">Record payment</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.length > 500 && <p className="px-3 py-2 text-xs text-muted">Showing the first 500 of {list.length}. Filter by agent or search to narrow it.</p>}
        </Card>
      )}
    </>
  );
}
