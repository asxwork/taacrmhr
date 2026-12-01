import { notFound } from "next/navigation";
import { format } from "date-fns";
import { CheckCircle2, Circle, MessageCircle, Phone } from "lucide-react";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { fmtPKR, telHref, waHref } from "@/lib/crm-shared";

export const metadata = { title: "Your property payments", robots: { index: false } };

/**
 * The client's page for their deal (link sent by the agent on WhatsApp): the property, token and down payment, the
 * payment schedule with what's paid and what's next, and the agent's contact. No login; no other client's data.
 */
export default async function ClientDealPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (token.length < 12 || (await disabledFeatures()).has("crm-dealclient")) notFound();
  const d = await db.deal.findFirst({
    where: { clientToken: token },
    include: { stage: true, contact: { select: { name: true } }, owner: { select: { name: true, phone: true } }, paymentPlan: { include: { items: { orderBy: { seq: "asc" } } } } },
  });
  if (!d || d.stage.kind === "lost") notFound();
  const items = d.paymentPlan?.items ?? [];
  const paid = items.reduce((s, i) => s + i.paidAmount, 0), total = d.paymentPlan?.total ?? d.value ?? 0;
  const next = items.find((i) => i.paidAmount < i.amount);
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const pct = total ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  return (
    <main className="min-h-dvh bg-canvas px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-2xl space-y-4">
        <p className="text-center text-sm font-semibold tracking-wide text-navy-900">THE ADVISOR ASSOCIATES</p>
        <div className="rounded-xl bg-white p-5 shadow-sm sm:p-7">
          <p className="text-xs font-medium uppercase tracking-wider text-muted">{d.contact?.name ? `For ${d.contact.name}` : "Your property"}</p>
          <h1 className="mt-1 font-display text-2xl font-semibold">{[d.projectName, d.unitNo].filter(Boolean).join(" · ") || d.title}</h1>
          {d.community && <p className="text-sm text-muted">{d.community}</p>}
          <p className="mt-3 text-3xl font-semibold text-navy-900">{fmtPKR(d.value)}</p>
          <p className="mt-1 text-sm text-muted">Status: <b className="font-medium text-ink">{d.stage.name}</b></p>
          {total > 0 && items.length > 0 && <>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
            <p className="mt-1.5 text-sm text-muted">{fmtPKR(paid)} paid of {fmtPKR(total)} ({pct}%)</p>
          </>}
        </div>
        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="mb-2 font-medium">Payments</p>
          <ul className="divide-y divide-line text-sm">
            {d.tokenAmount ? <li className="flex items-center gap-2 py-2"><CheckCircle2 className="size-4 text-emerald-600" /><span className="flex-1">Token</span><span>{fmtPKR(d.tokenAmount)}</span><span className="w-24 text-right text-muted">{d.tokenDate ? format(d.tokenDate, "d MMM yyyy") : ""}</span></li> : null}
            {d.downPaymentAmount || d.downPaymentDue ? <li className="flex items-center gap-2 py-2">{d.downPaymentPaidAt ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className="size-4 text-amber-500" />}<span className="flex-1">Down payment</span><span>{fmtPKR(d.downPaymentAmount)}</span><span className="w-24 text-right text-muted">{d.downPaymentPaidAt ? "Paid" : d.downPaymentDue ? `Due ${format(d.downPaymentDue, "d MMM")}` : ""}</span></li> : null}
            {items.map((i) => {
              const done = i.paidAmount >= i.amount, late = !done && i.dueDate < today;
              return <li key={i.id} className="flex items-center gap-2 py-2">{done ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className={`size-4 ${late ? "text-red-500" : next?.id === i.id ? "text-amber-500" : "text-line"}`} />}<span className="flex-1">{i.label}{late && <b className="ml-1 text-xs text-red-600">overdue</b>}</span><span>{fmtPKR(i.amount)}</span><span className="w-24 text-right text-muted">{done ? "Paid" : format(i.dueDate, "d MMM yyyy")}</span></li>;
            })}
            {!items.length && !d.tokenAmount && !d.downPaymentAmount && <li className="py-2 text-muted">Your payment schedule will appear here.</li>}
          </ul>
        </div>
        {d.owner?.phone && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-5 shadow-sm">
            <p className="flex-1 text-sm text-muted">Your agent: <b className="font-medium text-ink">{d.owner.name}</b></p>
            <a href={telHref(d.owner.phone)} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm"><Phone className="size-4" /> Call</a>
            <a href={waHref(d.owner.phone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white"><MessageCircle className="size-4" /> WhatsApp</a>
          </div>
        )}
      </div>
    </main>
  );
}
