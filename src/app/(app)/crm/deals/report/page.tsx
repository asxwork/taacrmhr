import Link from "@/components/link";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { fmtPKR } from "@/lib/crm";
import { fieldAccess } from "@/lib/field-rules";
import { Card, PageHeader } from "@/components/ui";
import { CopyReport } from "@/components/reports/copy-report";

export const metadata = { title: "Deals report" };

/** Deals for a month: bookings (new committed deals), closings, cancellations, value and commission, per agent. */
export default async function DealsReport({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requirePermission("crm.deals");
  const sp = await searchParams;
  const base = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? new Date(`${sp.m}-01T12:00:00`) : new Date();
  const from = startOfMonth(base), to = endOfMonth(base);
  const scope = (await scopeWhere(user, "crm.deals"))!;
  const showValue = (await fieldAccess(user))["deal.value"] !== "hidden";
  const sel = { id: true, title: true, value: true, commissionAmount: true, commissionPct: true, tokenAmount: true, ownerId: true, lostReason: true, refundAmount: true, owner: { select: { name: true } } } as const;
  const [booked, closed, cancelled, active] = await Promise.all([
    db.deal.findMany({ where: { ...scope, createdAt: { gte: from, lte: to }, stage: { retired: false } }, select: sel }),
    db.deal.findMany({ where: { ...scope, closedAt: { gte: from, lte: to }, stage: { kind: "won" } }, select: sel }),
    db.deal.findMany({ where: { ...scope, closedAt: { gte: from, lte: to }, stage: { kind: "lost" } }, select: sel }),
    db.deal.aggregate({ where: { ...scope, stage: { kind: "open", retired: false } }, _count: true, _sum: { value: true } }),
  ]);
  const comm = (d: { commissionAmount: number | null; value: number | null; commissionPct: number | null }) => d.commissionAmount ?? (d.value && d.commissionPct ? (d.value * d.commissionPct) / 100 : 0);
  const sum = (l: typeof booked, f: (d: (typeof booked)[number]) => number) => l.reduce((a, d) => a + f(d), 0);
  type Row = { name: string; booked: number; closed: number; cancelled: number; value: number; commission: number };
  const agents = new Map<string, Row>();
  const row = (d: (typeof booked)[number]) => { const k = d.ownerId ?? "—"; if (!agents.has(k)) agents.set(k, { name: d.owner?.name ?? "Unassigned", booked: 0, closed: 0, cancelled: 0, value: 0, commission: 0 }); return agents.get(k)!; };
  for (const d of booked) row(d).booked++;
  for (const d of closed) { const r = row(d); r.closed++; r.value += d.value ?? 0; r.commission += comm(d); }
  for (const d of cancelled) row(d).cancelled++;
  const rows = [...agents.values()].sort((a, b) => b.closed - a.closed || b.value - a.value || b.booked - a.booked);
  const month = format(from, "MMMM yyyy"), mKey = (d: Date) => format(d, "yyyy-MM");
  const money = (n: number) => (showValue ? fmtPKR(n) : "—");
  const text = [`🤝 *Deals — ${month}*`, "", `New bookings: ${booked.length}${showValue ? ` · tokens ${fmtPKR(sum(booked, (d) => d.tokenAmount ?? 0))}` : ""}`, `Closed: ${closed.length}${showValue ? ` · ${fmtPKR(sum(closed, (d) => d.value ?? 0))} · commission ${fmtPKR(sum(closed, comm))}` : ""}`, `Cancelled: ${cancelled.length}`, `Active now: ${active._count}`, "", ...rows.map((r) => `• ${r.name}: ${r.closed} closed, ${r.booked} booked${r.cancelled ? `, ${r.cancelled} cancelled` : ""}${showValue && r.value ? ` · ${fmtPKR(r.value)}` : ""}`)].join("\n");

  return (
    <>
      <PageHeader eyebrow="CRM › Deals" title="Deals report" description="Bookings, closings and cancellations for the month, with value and commission per agent."
        actions={<CopyReport target="deals-snap" text={text} fileName={`Deals ${month}`} />} />
      <div className="mb-4 flex items-center gap-2">
        <Link href={`?m=${mKey(addMonths(from, -1))}`} className="rounded-lg border border-line bg-surface p-2 hover:bg-canvas" aria-label="Previous month"><ChevronLeft className="size-4" /></Link>
        <span className="min-w-36 text-center font-semibold">{month}</span>
        <Link href={`?m=${mKey(addMonths(from, 1))}`} className="rounded-lg border border-line bg-surface p-2 hover:bg-canvas" aria-label="Next month"><ChevronRight className="size-4" /></Link>
      </div>
      <div id="deals-snap" className="space-y-4">
        <div data-snap-only="" className="hidden"><p className="text-xl font-semibold">Deals — {month}</p></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[["New bookings", booked.length, showValue ? `tokens ${fmtPKR(sum(booked, (d) => d.tokenAmount ?? 0))}` : ""], ["Closed", closed.length, money(sum(closed, (d) => d.value ?? 0))], ["Commission", showValue ? fmtPKR(sum(closed, comm)) : "—", "from closed deals"], ["Cancelled", cancelled.length, showValue && sum(cancelled, (d) => d.refundAmount ?? 0) ? `refunds ${fmtPKR(sum(cancelled, (d) => d.refundAmount ?? 0))}` : ""]].map(([k, v, h]) => (
            <Card key={k as string} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>{h && <p className="text-xs text-muted">{h}</p>}</Card>
          ))}
        </div>
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="th border-b border-line text-left text-xs text-muted"><th className="px-4 py-2.5 font-medium">Agent</th><th className="px-3 py-2.5 text-right font-medium">Booked</th><th className="px-3 py-2.5 text-right font-medium">Closed</th><th className="px-3 py-2.5 text-right font-medium">Cancelled</th><th className="px-3 py-2.5 text-right font-medium">Value closed</th><th className="px-3 py-2.5 text-right font-medium">Commission</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => <tr key={r.name}><td className="px-4 py-2.5 font-medium">{r.name}</td><td className="px-3 py-2.5 text-right tabular-nums">{r.booked}</td><td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.closed}</td><td className="px-3 py-2.5 text-right tabular-nums">{r.cancelled || "—"}</td><td className="px-3 py-2.5 text-right tabular-nums">{money(r.value)}</td><td className="px-3 py-2.5 text-right tabular-nums">{money(r.commission)}</td></tr>)}
              {!rows.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">No deals this month.</td></tr>}
            </tbody>
          </table>
        </Card>
        {cancelled.length > 0 && (
          <Card className="p-4">
            <p className="mb-2 text-sm font-semibold">Why deals were cancelled</p>
            <ul className="space-y-1 text-sm">{cancelled.map((d) => <li key={d.id}><Link href={`/crm/deals/${d.id}`} className="font-medium hover:underline">{d.title}</Link> <span className="text-muted">— {d.lostReason ?? "no reason"}</span></li>)}</ul>
          </Card>
        )}
      </div>
    </>
  );
}
