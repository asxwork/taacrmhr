import Link from "@/components/link";
import { format, startOfDay } from "date-fns";
import { Banknote, CalendarCheck, CircleDollarSign, Handshake, LogIn, MapPin, PhoneCall, UserPlus, type LucideIcon } from "lucide-react";
import { db } from "@/lib/db";
import { fmtPKR } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui";
import { AutoRefresh } from "@/components/auto-refresh";

type Item = { at: Date; icon: LucideIcon; tone: string; text: React.ReactNode; href?: string };

const TONE: Record<string, string> = {
  green: "bg-emerald-100 text-emerald-700", blue: "bg-sky-100 text-sky-700", violet: "bg-violet-100 text-violet-700",
  amber: "bg-amber-100 text-amber-700", red: "bg-red-100 text-red-700", slate: "bg-slate-100 text-slate-600", teal: "bg-teal-100 text-teal-700",
};

/**
 * Live tab (the Boss dashboard's first screen): today in five big numbers and, under them, everything happening
 * right now in plain words — new leads, good calls, site visits, deals, money, people arriving. Refreshes every 30 s.
 */
export async function BossLive({ money, hr }: { money: boolean; hr: boolean }) {
  const today = startOfDay(new Date());
  const [leads, calls, goodCalls, visits, deals, spent, spends, punches, staff, approvals] = await Promise.all([
    db.lead.findMany({ where: { createdAt: { gte: today } }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, name: true, createdAt: true, source: { select: { name: true } }, owner: { select: { name: true } } } }),
    db.callLog.count({ where: { startedAt: { gte: today } } }).catch(() => 0),
    db.callLog.findMany({ where: { startedAt: { gte: today }, outcome: { in: ["interested", "callback"] } }, orderBy: { startedAt: "desc" }, take: 20, select: { id: true, agentId: true, phone: true, outcome: true, startedAt: true } }).catch(() => []),
    db.activity.findMany({ where: { type: "visit", OR: [{ doneAt: { gte: today } }, { checkInAt: { gte: today } }] }, take: 20, select: { id: true, subject: true, doneAt: true, checkInAt: true, leadId: true, owner: { select: { name: true } } } }),
    db.deal.findMany({ where: { closedAt: { gte: today }, stage: { kind: "won" } }, select: { id: true, title: true, value: true, closedAt: true, owner: { select: { name: true } } } }),
    money ? db.finEntry.aggregate({ where: { kind: "expense", personal: false, status: { not: "rejected" }, createdAt: { gte: today } }, _sum: { amount: true } }) : null,
    money ? db.finEntry.findMany({ where: { personal: false, kind: { in: ["expense", "in"] }, createdAt: { gte: today } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, kind: true, amount: true, description: true, status: true, createdAt: true, account: { select: { name: true } } } }) : [],
    hr ? db.attendancePunch.findMany({ where: { at: { gte: today } }, orderBy: { at: "asc" }, select: { employeeId: true, at: true, employee: { select: { fullName: true } } } }) : [],
    hr ? (await import("@/lib/hr-staff")).currentStaffIds().then((s) => s.size) : 0,
    db.approvalRequest.findMany({ where: { createdAt: { gte: today } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, title: true, createdAt: true } }),
  ]);
  const agentName = new Map((await db.user.findMany({ where: { id: { in: [...new Set(goodCalls.map((c) => c.agentId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  // First punch of the day = arrived.
  const arrived = new Map<string, (typeof punches)[number]>();
  for (const p of punches) if (!arrived.has(p.employeeId)) arrived.set(p.employeeId, p);

  const b = (s: React.ReactNode) => <b className="font-semibold">{s}</b>;
  const items: Item[] = [
    ...leads.map((l) => ({ at: l.createdAt, icon: UserPlus, tone: "blue", href: `/crm/leads/${l.id}`, text: <>New lead {b(l.name)}{l.source ? ` from ${l.source.name}` : ""}{l.owner ? <> → {l.owner.name}</> : " · not given to anyone yet"}</> })),
    ...goodCalls.map((c) => ({ at: c.startedAt, icon: PhoneCall, tone: "teal", text: <>{b(agentName.get(c.agentId) ?? "An agent")} called a client: {c.outcome === "interested" ? "interested" : "asked to call back"}</> })),
    ...visits.map((v) => ({ at: (v.checkInAt ?? v.doneAt)!, icon: MapPin, tone: "violet", href: v.leadId ? `/crm/leads/${v.leadId}` : undefined, text: <>{b(v.owner?.name ?? "An agent")} {v.checkInAt ? "is on a site visit" : "did a site visit"}: {v.subject}</> })),
    ...deals.map((d) => ({ at: d.closedAt!, icon: Handshake, tone: "green", href: `/crm/deals/${d.id}`, text: <>Deal closed {b(d.title)} · {fmtPKR(d.value)}{d.owner ? ` by ${d.owner.name}` : ""}</> })),
    ...spends.map((e) => ({ at: e.createdAt, icon: e.kind === "in" ? CircleDollarSign : Banknote, tone: e.kind === "in" ? "green" : e.status === "pending" ? "amber" : "red", href: `/finance/entries/${e.id}`,
      text: e.kind === "in" ? <>Money in {b(fmtPKR(e.amount))} · {e.description}</> : <>{e.account.name} spent {b(fmtPKR(e.amount))} on {e.description}{e.status === "pending" ? " · waiting for approval" : ""}</> })),
    ...[...arrived.values()].map((p) => ({ at: p.at, icon: LogIn, tone: "slate", text: <>{b(p.employee.fullName)} arrived</> })),
    ...approvals.map((a) => ({ at: a.createdAt, icon: CalendarCheck, tone: "amber", href: `/approvals?tab=all&open=${a.id}`, text: <>Asked for approval: {a.title}</> })),
  ].sort((x, y) => +y.at - +x.at).slice(0, 60);

  const big: [string, string | number, string, string?][] = [
    ["New leads", leads.length, "text-sky-700", "/crm/leads"],
    ["Calls made", calls, "text-teal-700", "/calls"],
    ["Site visits", visits.length, "text-violet-700"],
    ["Deals closed", deals.length, "text-emerald-700", "/crm/deals"],
    ...(money ? [["Money spent", fmtPKR(spent?._sum.amount ?? 0), "text-red-700", "/finance/entries"] as [string, string, string, string]] : []),
    ...(hr ? [["In office", `${arrived.size} / ${staff}`, "text-navy-900", "/hr/attendance"] as [string, string, string, string]] : []),
  ];

  return (
    <>
      <AutoRefresh seconds={30} />
      <p className="mb-4 flex items-center gap-2 text-sm text-muted">
        <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" /></span>
        Live · today, {format(new Date(), "EEEE d MMMM")} · updates by itself
      </p>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {big.map(([label, value, color, href]) => {
          const inner = <><div className={cn("whitespace-nowrap font-semibold tabular-nums", String(value).length > 7 ? "text-2xl sm:text-3xl" : "text-3xl sm:text-4xl", color)}>{value}</div><div className="mt-1 text-sm text-muted">{label}</div></>;
          return href
            ? <Link key={label} href={href} className="rounded-2xl border border-line bg-surface p-4 shadow-sm hover:shadow-md">{inner}</Link>
            : <div key={label} className="rounded-2xl border border-line bg-surface p-4 shadow-sm">{inner}</div>;
        })}
      </div>

      <Card className="overflow-hidden">
        <h3 className="border-b border-line px-5 py-3 font-medium">What&apos;s happening</h3>
        {items.length === 0 ? <p className="px-5 py-10 text-center text-muted">Nothing yet today. It shows up here as it happens.</p> : (
          <ul className="divide-y divide-line">
            {items.map((it, i) => {
              const Icon = it.icon;
              const row = (
                <>
                  <span className="w-14 shrink-0 text-xs tabular-nums text-muted">{format(it.at, "h:mm a")}</span>
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", TONE[it.tone])}><Icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">{it.text}</span>
                </>
              );
              return (
                <li key={i}>
                  {it.href ? <Link href={it.href} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-canvas">{row}</Link> : <div className="flex items-center gap-3 px-5 py-3 text-sm">{row}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
