import Link from "@/components/link";
import { addDays, format, startOfDay } from "date-fns";
import { AlarmClock, Building2, Check, CheckCircle2, Flame, MapPin, MessageCircle, Phone, PhoneCall, Sparkles, Target, UserPlus } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { fieldAccess } from "@/lib/field-rules";
import { maskPhone } from "@/lib/field-defs";
import { fmtPhone, telHref, waHref } from "@/lib/crm-shared";
import { leadScoreParts } from "@/lib/lead-score";
import { sourceRates } from "@/lib/lead-score-data";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui";
import { toggleActivity } from "../activity-actions";

export const metadata = { title: "My day" };

/**
 * The agent's day on one screen: a timed plan (overdue first, then today in time order, site visits and callbacks
 * included) with Done buttons, today's numbers, leads to call first, new leads, untouched leads and hot leads
 * without a next step.
 */
export default async function MyDay() {
  const user = await requirePermission("crm.leads");
  const now = new Date(), today = startOfDay(now), tomorrow = addDays(today, 1);
  const leadSel = { id: true, name: true, phone: true, status: { select: { name: true, kind: true, systemKey: true } } } as const;
  const scoreSel = { ...leadSel, statusId: true, createdAt: true, lastActivityAt: true, budgetMin: true, budgetMax: true, projectId: true, unitId: true, sourceId: true, email: true } as const;
  const [fields, acts, doneToday, callbacks, newLeads, openStatuses, allOpen, callsToday, stageToday, rates, emp] = await Promise.all([
    fieldAccess(user),
    db.activity.findMany({ where: { ownerId: user.id, doneAt: null, dueAt: { lt: tomorrow } }, include: { lead: { select: leadSel } }, orderBy: { dueAt: "asc" }, take: 100 }),
    db.activity.count({ where: { ownerId: user.id, doneAt: { gte: today }, type: { not: "system" } } }),
    db.callTarget.findMany({ where: { assigneeId: user.id, status: "callback", callbackAt: { lt: tomorrow } }, orderBy: { callbackAt: "asc" }, take: 30 }),
    db.lead.findMany({ where: { ownerId: user.id, createdAt: { gte: addDays(now, -1) }, status: { kind: "open" } }, select: { ...leadSel, createdAt: true, source: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.leadStatus.findMany({ where: { active: true, kind: "open" }, orderBy: { sortOrder: "asc" }, select: { id: true } }),
    db.lead.findMany({ where: { ownerId: user.id, status: { kind: "open" } }, select: { ...scoreSel, activities: { where: { doneAt: null, dueAt: { not: null } }, select: { dueAt: true }, take: 1 } }, orderBy: { lastActivityAt: "desc" }, take: 800 }),
    db.callLog.count({ where: { agentId: user.id, startedAt: { gte: today }, channel: { not: "whatsapp" } } }),
    db.leadEvent.count({ where: { byId: user.id, kind: "stage", at: { gte: today } } }),
    sourceRates(),
    db.employee.findUnique({ where: { userId: user.id }, select: { firstName: true, fullName: true } }),
  ]);
  const phoneMode = fields["lead.phone"];
  const openIds = openStatuses.map((s) => s.id);
  const score = (l: (typeof allOpen)[number], nextDue: Date | null) => leadScoreParts({ kind: "open", stageIndex: Math.max(0, openIds.indexOf(l.statusId)), stageCount: openIds.length, createdAt: l.createdAt, lastActivityAt: l.lastActivityAt, hasBudget: !!(l.budgetMin || l.budgetMax), hasProperty: !!(l.projectId || l.unitId), nextDue, sourceRate: l.sourceId ? rates.get(l.sourceId) ?? null : null, fullContact: !!(l.phone && l.email) });

  // Today's plan: overdue, then today in time order; site visits and callbacks in the same list.
  type Item = { key: string; at: Date; late: boolean; kind: "task" | "visit" | "callback"; title: string; sub: string; leadId?: string; phone: string | null; actId?: string; href: string };
  const plan: Item[] = [
    ...acts.map((a) => ({ key: a.id, at: a.dueAt!, late: a.dueAt! < now, kind: a.type === "visit" ? "visit" as const : "task" as const, title: a.lead?.name ?? a.subject, sub: a.lead ? `${a.subject} · ${a.lead.status.name}` : "", leadId: a.lead?.id, phone: a.lead?.phone ?? null, actId: a.id, href: a.lead ? `/crm/leads/${a.lead.id}` : "/crm/tasks" })),
    ...callbacks.map((c) => ({ key: c.id, at: c.callbackAt!, late: c.callbackAt! < now, kind: "callback" as const, title: c.name || fmtPhone(c.phone), sub: c.notes || "Call back (dialer)", phone: c.phone, href: "/calls/callbacks" })),
  ].sort((a, b) => +a.at - +b.at);
  const overdue = plan.filter((p) => p.at < today), later = plan.filter((p) => p.at >= today);
  const todo = plan.length;
  const pct = todo + doneToday ? Math.round((doneToday / (todo + doneToday)) * 100) : 100;

  // Call these first: best-scoring open leads not spoken to today. Untouched: New Request with no activity at all.
  const first = allOpen.filter((l) => !l.lastActivityAt || l.lastActivityAt < today).map((l) => ({ l, s: score(l, l.activities[0]?.dueAt ?? null) })).sort((a, b) => b.s.score - a.s.score).slice(0, 8);
  const untouched = allOpen.filter((l) => l.status.systemKey === "new" && !l.lastActivityAt);
  const hot = allOpen.filter((l) => !l.activities.length).map((l) => ({ l, s: score(l, null) })).filter((x) => x.s.score >= 35).sort((a, b) => b.s.score - a.s.score).slice(0, 8);
  const noPlan = allOpen.filter((l) => !l.activities.length).length;
  const hour = Number(new Date(+now + 5 * 3_600_000).toISOString().slice(11, 13));
  // Today's site visits in time order, with a Google Maps route through their addresses (lead location / listing).
  const visitsToday = (await db.activity.findMany({ where: { ownerId: user.id, type: "visit", doneAt: null, dueAt: { gte: today, lt: tomorrow } }, orderBy: { dueAt: "asc" }, include: { lead: { select: { name: true, location: true, unit: { select: { address: true, area: true, lat: true, lng: true } }, project: { select: { name: true, location: true, city: true } } } } } }))
    .map((v) => ({ ...v, place: v.lead?.unit?.lat && v.lead.unit.lng ? `${v.lead.unit.lat},${v.lead.unit.lng}` : v.lead?.unit?.address || (v.lead?.project ? [v.lead.project.name, v.lead.project.location, v.lead.project.city].filter(Boolean).join(", ") : v.lead?.location ? `${v.lead.location}, Karachi` : null) }));
  const stops = visitsToday.map((v) => v.place).filter((p): p is string => !!p);
  const routeUrl = stops.length ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(stops[stops.length - 1]!)}${stops.length > 1 ? `&waypoints=${encodeURIComponent(stops.slice(0, -1).join("|"))}` : ""}` : null;
  const dayEndOff = (await (await import("@/lib/features")).disabledFeatures()).has("crm-dayend");
  const myDay = await (await import("@/lib/day-summary")).agentDay(user.id);
  const firstName = emp?.firstName ?? emp?.fullName.split(" ")[0] ?? user.name.split(" ")[0];

  const Contact = ({ id, phone }: { id?: string; phone: string | null }) => phone && phoneMode !== "hidden" ? (
    <span className="flex shrink-0 gap-1">
      <a href={id && phoneMode === "mask" ? `/api/leads/${id}/dial?via=tel` : telHref(phone)} title="Call" className="rounded-md p-1.5 text-navy-900 hover:bg-canvas"><Phone className="size-4" /></a>
      <a href={id && phoneMode === "mask" ? `/api/leads/${id}/dial?via=wa` : waHref(phone)} target="_blank" rel="noreferrer" title="WhatsApp" className="rounded-md p-1.5 text-emerald-600 hover:bg-canvas"><MessageCircle className="size-4" /></a>
    </span>
  ) : null;
  const KIND = { task: { icon: CheckCircle2, tone: "bg-sky-50 text-sky-700" }, visit: { icon: MapPin, tone: "bg-violet-50 text-violet-700" }, callback: { icon: PhoneCall, tone: "bg-amber-50 text-amber-700" } } as const;
  const PlanRow = ({ p }: { p: Item }) => { const K = KIND[p.kind]; return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span className={cn("w-16 shrink-0 text-xs tabular-nums", p.late ? "font-semibold text-red-600" : "text-muted")}>{p.at < today ? format(p.at, "d MMM") : format(p.at, "h:mm a")}</span>
      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", K.tone)}><K.icon className="size-3.5" /></span>
      <span className="min-w-0 flex-1"><Link href={p.href} className="block truncate font-medium hover:underline">{p.title}</Link><span className="block truncate text-xs text-muted">{p.sub}</span></span>
      <Contact id={p.leadId} phone={p.phone} />
      {p.actId && <form action={toggleActivity}><input type="hidden" name="id" value={p.actId} /><input type="hidden" name="path" value="/crm/my-day" /><button title="Mark done" aria-label="Mark done" className="flex size-8 items-center justify-center rounded-full border border-line text-muted hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700"><Check className="size-4" /></button></form>}
    </li>
  ); };
  const Box = ({ title, icon: Icon, tone, count, action, children, empty }: { title: string; icon: typeof Target; tone: string; count?: number; action?: React.ReactNode; children: React.ReactNode; empty?: string }) => (
    <Card className="overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold"><span className={cn("flex size-7 items-center justify-center rounded-lg", tone)}><Icon className="size-4" /></span>{title}{count != null && <span className="rounded-full bg-canvas px-2 text-xs font-normal text-muted">{count}</span>}<span className="ml-auto">{action}</span></h2>
      {count === 0 && empty ? <p className="px-4 py-4 text-sm text-muted">{empty}</p> : children}
    </Card>
  );

  return (
    <div className="space-y-6">
      {/* Greeting, progress and today's numbers. */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-5 border-t-4 border-gold-400 p-5">
          <div className="relative size-16 shrink-0"><svg viewBox="0 0 36 36" className="size-16 -rotate-90"><circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" className="stroke-canvas" /><circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" strokeDasharray={`${pct} 100`} pathLength={100} strokeLinecap="round" className="stroke-emerald-500" /></svg><span className="absolute inset-0 flex items-center justify-center text-sm font-semibold">{pct}%</span></div>
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-wider text-muted">{format(now, "EEEE d MMMM")}</p>
            <h1 className="font-display text-2xl font-semibold">{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, {firstName}</h1>
            <p className="text-sm text-muted">{todo ? `${todo} thing${todo === 1 ? "" : "s"} left today${overdue.length ? `, ${overdue.length} overdue` : ""}.` : "Nothing left for today 🎉"}</p>
          </div>
          <Link href="/crm/focus" className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">Start Focus →</Link>
        </div>
        <div className="grid grid-cols-3 divide-x divide-line border-t border-line text-center sm:grid-cols-6">
          {([["Done today", doneToday, ""], ["Calls today", callsToday, "/calls/history"], ["Stage updates", stageToday, ""], ["Overdue", overdue.length, ""], ["New (24 h)", newLeads.length, ""], ["No next step", noPlan, "/crm/follow-ups?show=noplan"]] as const).map(([l, v, href]) => {
            const inner = <><p className={cn("text-xl font-semibold tabular-nums", l === "Overdue" && v ? "text-red-600" : "")}>{v}</p><p className="text-[11px] text-muted">{l}</p></>;
            return href ? <Link key={l} href={href} className="py-3 hover:bg-canvas">{inner}</Link> : <div key={l} className="py-3">{inner}</div>;
          })}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Box title="Today's plan" icon={AlarmClock} tone="bg-red-50 text-red-600" count={todo} empty="Nothing planned for today. Use Call these first, or plan next steps for leads with none." action={<Link href="/crm/tasks" className="text-xs font-normal text-navy-900 hover:underline">Calendar</Link>}>
            {overdue.length > 0 && <><p className="bg-red-50/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-red-700">Overdue · do these first</p><ul className="divide-y divide-line">{overdue.map((p) => <PlanRow key={p.key} p={p} />)}</ul></>}
            {later.length > 0 && <><p className="bg-canvas px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Today</p><ul className="divide-y divide-line">{later.map((p) => <PlanRow key={p.key} p={p} />)}</ul></>}
          </Box>
          <Box title="Call these first" icon={Target} tone="bg-navy-900/[0.07] text-navy-900" count={first.length} empty="You've spoken to all your open leads today. 👍" action={<span className="text-xs font-normal text-muted">best lead score, not spoken to today</span>}>
            <ol className="divide-y divide-line">{first.map(({ l, s }, i) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-4 shrink-0 text-xs text-muted">{i + 1}</span>
                <span className={cn("w-11 shrink-0 rounded px-1.5 py-0.5 text-center text-xs font-semibold", s.score >= 60 ? "bg-red-50 text-red-700" : s.score >= 35 ? "bg-amber-50 text-amber-800" : "bg-canvas text-muted")}>{s.score}</span>
                <span className="min-w-0 flex-1"><Link href={`/crm/leads/${l.id}`} className="block truncate font-medium hover:underline">{l.name}</Link><span className="block truncate text-xs text-muted">{l.status.name}{s.tips[0] ? ` · ${s.tips[0]}` : ""}</span></span>
                <Contact id={l.id} phone={l.phone} />
              </li>
            ))}</ol>
          </Box>
        </div>
        <div className="space-y-6">
          {visitsToday.length > 0 && (
            <Box title="Today's visits" icon={MapPin} tone="bg-violet-50 text-violet-700" count={visitsToday.length}
              action={routeUrl ? <a href={routeUrl} target="_blank" rel="noreferrer" className="rounded-md bg-navy-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-navy-800">Route in Google Maps</a> : undefined}>
              <ol className="divide-y divide-line">{visitsToday.map((v, i) => (
                <li key={v.id} className="flex items-center gap-3 px-4 py-2.5"><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-semibold text-violet-700">{i + 1}</span><span className="min-w-0 flex-1"><span className="block truncate font-medium">{v.lead?.name ?? v.subject}</span><span className="block truncate text-xs text-muted">{format(v.dueAt!, "h:mm a")} · {v.place ?? "no address — add the location on the lead"}</span></span></li>
              ))}</ol>
            </Box>
          )}
          {!dayEndOff && hour >= 15 && (
            <Box title="Your day so far" icon={CheckCircle2} tone="bg-emerald-50 text-emerald-700">
              <dl className="grid grid-cols-3 gap-2 p-3 text-center">
                {([["Calls", myDay.calls], ["Done", myDay.done], ["Moved", myDay.stages], ["Visits", myDay.visits], ["Deals", myDay.deals], ["Overdue", myDay.overdue]] as const).map(([k, v]) => <div key={k} className="rounded-lg bg-canvas/60 py-2"><dd className={cn("text-lg font-semibold tabular-nums", k === "Overdue" && v ? "text-red-600" : "")}>{v}</dd><dt className="text-[11px] text-muted">{k}</dt></div>)}
              </dl>
              <p className="px-4 pb-3 text-xs text-muted">Your manager gets this summary after 7 pm. <Link href="/me/report" className="font-medium text-navy-900 underline">Write your daily report →</Link></p>
            </Box>
          )}
          <Box title="New leads (24 h)" icon={Sparkles} tone="bg-emerald-50 text-emerald-700" count={newLeads.length} empty="No new leads assigned to you.">
            <ul className="divide-y divide-line">{newLeads.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-2.5"><span className="w-14 shrink-0 text-xs text-muted">{format(l.createdAt, "h:mm a")}</span><span className="min-w-0 flex-1"><Link href={`/crm/leads/${l.id}`} className="block truncate font-medium hover:underline">{l.name}</Link><span className="block truncate text-xs text-muted">{l.source?.name ?? "No source"} · {l.status.name}</span></span><Contact id={l.id} phone={l.phone} /></li>
            ))}</ul>
          </Box>
          <Box title="Not touched yet" icon={UserPlus} tone="bg-red-50 text-red-600" count={untouched.length} empty="Every lead has been contacted at least once. 👍">
            <ul className="divide-y divide-line">{untouched.slice(0, 8).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-2.5"><span className="min-w-0 flex-1"><Link href={`/crm/leads/${l.id}`} className="block truncate font-medium hover:underline">{l.name}</Link><span className="block text-xs text-muted">waiting since {format(l.createdAt, "d MMM, h:mm a")}</span></span><Contact id={l.id} phone={l.phone} /></li>
            ))}</ul>
            {untouched.length > 8 && <Link href="/crm/follow-ups?show=never" className="block border-t border-line px-4 py-2 text-xs text-navy-900 hover:underline">All {untouched.length} →</Link>}
          </Box>
          <Box title="Hot leads, no next step" icon={Flame} tone="bg-orange-50 text-orange-600" count={hot.length} empty="Every hot lead has a next step planned.">
            <ul className="divide-y divide-line">{hot.map(({ l, s }) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-2.5"><span className={cn("w-11 shrink-0 text-xs font-semibold", s.score >= 60 ? "text-red-600" : "text-amber-700")}>{s.score >= 60 ? "Hot" : "Warm"}</span><span className="min-w-0 flex-1"><Link href={`/crm/leads/${l.id}`} className="block truncate font-medium hover:underline">{l.name}</Link><span className="block truncate text-xs text-muted">{l.status.name} · plan a follow-up</span></span><Contact id={l.id} phone={l.phone} /></li>
            ))}</ul>
          </Box>
          {callbacks.length === 0 && acts.every((a) => a.type !== "visit") && <p className="flex items-center gap-2 px-1 text-xs text-muted"><Building2 className="size-3.5" /> Site visits and dialer callbacks due today appear in Today&apos;s plan.</p>}
        </div>
      </div>
    </div>
  );
}
