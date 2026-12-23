import Link from "@/components/link";
import { addDays, format, isToday, isYesterday, startOfDay, startOfMonth } from "date-fns";
import { Archive, ArchiveRestore, BarChart3, CalendarClock, CalendarDays, CheckCircle2, Crosshair, MapPin, MessageCircle, Navigation, Pencil, Phone, Plus, Search, Trash2, UserPlus } from "lucide-react";
import { CopyLink } from "@/components/copy-link";
import { ConfirmButton } from "@/components/confirm-button";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { pkStart, pkToday, visitsReport, visitsText } from "@/lib/visit-report";
import { answerVisitCompanion, updateVisit, visitAdmin } from "./actions";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { cn } from "@/lib/utils";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { Badge, Card, Drawer, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { CheckInButton } from "./check-in-button";
import { VisitForm } from "./visit-form";

export const metadata = { title: "Site visits" };

const map = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

type V = {
  id: string; subject: string; dueAt: Date | null; checkInAt: Date | null; checkInLat: number | null; checkInLng: number | null; checkInAcc: number | null;
  ownerId: string | null; clientName: string | null; clientPhone: string | null; clientEmail: string | null; clientNote: string | null;
  meetPlace: string | null; meetLat: number | null; meetLng: number | null; createdById: string | null; body: string | null; leadId: string | null; archivedAt: Date | null;
  companions: { userId: string; status: string; checkInAt: Date | null; checkInLat: number | null; checkInLng: number | null }[];
  owner: { name: string; phone: string | null } | null; createdBy: { name: string } | null; onBehalfOf: { id: string; name: string } | null; lead: { id: string; name: string; phone: string | null; project: { name: string } | null } | null;
};

/** Leads → Site visits: log a visit (for my lead, a colleague's client or someone not in AMS), plan and GPS check-in. */
export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ log?: string; tab?: string; who?: string; q?: string; edit?: string }> }) {
  const user = await requirePermission("crm.visits");
  const sp = await searchParams;
  const scope = (await scopeWhere(user, "crm.visits"))!;
  // Visits colleagues did for me show here too.
  // …and visits I booked for another agent.
  // …and visits I was added to as "also going".
  const mine0 = Object.keys(scope).length ? { OR: [scope, { onBehalfOfId: user.id }, { createdById: user.id }, { companions: { some: { userId: user.id, status: { not: "declined" } } } }] } : {};
  // "Mine" narrows a manager's view to their own visits; the search looks at the client, project and place.
  const q = sp.q?.trim();
  const archivedView = sp.tab === "archived" && user.isSuperAdmin;
  const mine = { AND: [mine0, { archivedAt: archivedView ? { not: null } : null }, ...(sp.who === "me" ? [{ OR: [{ ownerId: user.id }, { onBehalfOfId: user.id }, { createdById: user.id }, { companions: { some: { userId: user.id } } }] }] : []),
    ...(q ? [{ OR: [{ subject: { contains: q } }, { clientName: { contains: q } }, { clientPhone: { contains: q } }, { meetPlace: { contains: q } }, { lead: { name: { contains: q } } }] }] : [])] };
  const seesTeam = Object.keys(scope).length === 0 || !("ownerId" in scope);
  const today = startOfDay(new Date());
  const canCheckIn = can(user, "crm.visits", "create");
  const select = { id: true, subject: true, dueAt: true, checkInAt: true, checkInLat: true, checkInLng: true, checkInAcc: true, ownerId: true, clientName: true, clientPhone: true, clientEmail: true, clientNote: true, meetPlace: true, meetLat: true, meetLng: true, createdById: true, body: true, leadId: true, archivedAt: true,
    companions: { select: { userId: true, status: true, checkInAt: true, checkInLat: true, checkInLng: true } },
    owner: { select: { name: true, phone: true } }, createdBy: { select: { name: true } }, onBehalfOf: { select: { id: true, name: true } }, lead: { select: { id: true, name: true, phone: true, project: { select: { name: true } } } } } as const;
  const [planned, done] = await Promise.all([
    db.activity.findMany({ where: { AND: [mine], type: "visit", ...(archivedView ? {} : { doneAt: null, dueAt: { lt: addDays(today, 31) } }) }, select, orderBy: { dueAt: archivedView ? "desc" : "asc" }, take: 120 }),
    db.activity.findMany({ where: { AND: [mine, { OR: [{ doneAt: { not: null } }, { checkInAt: { not: null } }] }], type: "visit" }, select, orderBy: { doneAt: "desc" }, take: 80 }),
  ]);
  // Names of colleagues marked "also going" on these visits.
  const goerIds = [...new Set([...planned, ...done].flatMap((v) => v.companions.map((c) => c.userId)))];
  const nameOf = new Map((goerIds.length ? await db.user.findMany({ where: { id: { in: goerIds } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const [doneMonth, gpsMonth] = await Promise.all([
    db.activity.count({ where: { AND: [mine, { doneAt: { gte: startOfMonth(today) } }], type: "visit" } }),
    db.activity.count({ where: { AND: [mine, { checkInAt: { gte: startOfMonth(today) } }], type: "visit" } }),
  ]);
  const logging = sp.log === "1" && canCheckIn;
  const leadScope = logging ? await scopeWhere(user, "crm.leads") : null;
  const [leads, colleagues, projects] = logging ? await Promise.all([
    leadScope ? db.lead.findMany({ where: { ...leadScope, ownerId: user.id, status: { kind: "open" } }, select: { id: true, name: true, phone: true, project: { select: { name: true } } }, orderBy: { updatedAt: "desc" }, take: 500 }) : [],
    db.user.findMany({ where: { active: true, id: { not: user.id } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.project.findMany({ select: { name: true }, orderBy: { name: "asc" }, take: 400 }),
  ]) : [[], [], []];

  const who = (v: V) => v.lead ? <Link href={`/crm/leads/${v.lead.id}`} className="text-navy-900 hover:underline">{v.lead.name}</Link> : <span>{v.clientName ?? v.clientPhone ?? v.subject}</span>;
  // Where to meet: map pin first, else the address; the client gets it on WhatsApp with the time and the agent's number.
  const meetUrl = (v: V) => v.meetLat != null && v.meetLng != null ? map(v.meetLat, v.meetLng) : v.meetPlace && v.meetPlace !== "Pinned location" ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.meetPlace)}` : null;
  const clientPhoneOf = (v: V) => v.clientPhone ?? v.lead?.phone ?? null;
  const waLink = (v: V) => {
    const phone = clientPhoneOf(v)?.replace(/\D/g, "").replace(/^0/, "92");
    if (!phone) return null;
    const name = v.lead?.name ?? v.clientName ?? "";
    const text = [`Assalam o Alaikum${name ? ` ${name}` : ""},`, `Your site visit${v.lead?.project ? ` for ${v.lead.project.name}` : ""} is on ${v.dueAt ? format(v.dueAt, "EEE d MMM, h:mm a") : "the agreed time"}.`,
      v.meetPlace && v.meetPlace !== "Pinned location" ? `Meeting point: ${v.meetPlace}` : null, meetUrl(v) ? `Location: ${meetUrl(v)}` : null,
      `Your agent: ${v.owner?.name ?? ""}${v.owner?.phone ? ` (${v.owner.phone})` : ""}`, "The Advisor Associates"].filter(Boolean).join("\n");
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };
  const tags = (v: V) => (
    <>
      {v.onBehalfOf && (v.onBehalfOf.id === user.id ? <Badge tone="gold">Done for you by {v.owner?.name ?? "a colleague"}</Badge> : <Badge tone="navy">For {v.onBehalfOf.name}</Badge>)}
      {!v.lead && (v.clientName || v.clientPhone) && <Badge>Not in AMS</Badge>}
    </>
  );
  const addLead = (v: V) => !v.lead && (v.clientName || v.clientPhone) && can(user, "crm.leads", "create") && (
    <Link href={`/crm/leads/new?${new URLSearchParams({ ...(v.clientName ? { name: v.clientName } : {}), ...(v.clientPhone ? { phone: v.clientPhone } : {}), visit: v.id })}`}
      className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-canvas"><UserPlus className="size-3.5" /> Add as lead</Link>
  );

  const soon = addDays(today, 1);
  const todayList = planned.filter((v) => !v.dueAt || v.dueAt < soon);
  const upcoming = planned.filter((v) => v.dueAt && v.dueAt >= soon);
  const tab = archivedView ? "archived" : sp.tab === "upcoming" || sp.tab === "done" ? sp.tab : todayList.length || !(upcoming.length || done.length) ? "today" : upcoming.length ? "upcoming" : "done";
  const link = (patch: Record<string, string | undefined>) => { const p = new URLSearchParams(Object.entries({ tab: sp.tab, who: sp.who, q: sp.q, ...patch }).filter(([, v]) => v) as [string, string][]); return `/crm/visits${p.size ? `?${p}` : ""}`; };
  const initials = (n?: string | null) => (n ?? "?").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink/80 transition hover:bg-canvas hover:text-ink";

  // One visit as a card: date block · client, project, meeting point, client details · agent · actions.
  const card = (v: V, kind: "plan" | "done") => {
    const when = kind === "done" ? v.checkInAt ?? v.dueAt : v.dueAt;
    const overdue = kind === "plan" && v.dueAt && v.dueAt < today;
    const phone = clientPhoneOf(v);
    return (
      <li key={v.id} className="group flex flex-col gap-3 p-4 transition hover:bg-canvas/40 sm:flex-row sm:items-start">
        <div className={cn("flex w-16 shrink-0 flex-col items-center rounded-xl py-1.5 text-center", overdue ? "bg-red-50 text-red-700" : kind === "done" ? "bg-emerald-50 text-emerald-800" : "bg-navy-900/[0.06] text-navy-900")}>
          <span className="text-[10px] font-semibold uppercase tracking-wide">{when ? format(when, "MMM") : "—"}</span>
          <span className="font-display text-2xl font-semibold leading-none">{when ? format(when, "d") : ""}</span>
          <span className="mt-0.5 text-[11px] tabular-nums">{when ? format(when, "h:mm a") : ""}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-base font-semibold leading-snug tracking-tight text-ink">{who(v)}{tags(v)}{overdue && <Badge tone="red">Overdue</Badge>}</p>
          <p className="mt-0.5 truncate text-[13px] font-medium text-ink/60">{v.lead?.project?.name ?? v.subject.replace(/^Site visit( · )?/, "").replace(/ with .*$/, "") ?? ""}</p>
          {(v.meetPlace || meetUrl(v)) && <p className="mt-2 flex items-center gap-1.5 text-[13.5px] text-ink/85"><MapPin className="size-4 shrink-0 text-navy-700" /><span className="truncate">{v.meetPlace ?? "Pinned location"}</span></p>}
          {(phone || v.clientEmail || v.clientNote) && <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] leading-relaxed text-ink/55">{phone && <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-ink hover:underline"><Phone className="size-3" />{phone}</a>}{v.clientEmail && <span>{v.clientEmail}</span>}{v.clientNote && <span className="italic">“{v.clientNote}”</span>}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-canvas py-0.5 pl-0.5 pr-2.5"><span className="grid size-5 place-items-center rounded-full bg-navy-900 text-[9px] font-semibold text-white">{initials(v.owner?.name)}</span>{v.owner?.name ?? "—"}</span>
            {v.createdById && v.createdById !== v.ownerId && v.createdBy && <span>booked by {v.createdBy.name}</span>}
            {v.companions.map((c) => <span key={c.userId} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5", c.status === "confirmed" ? "bg-emerald-50 text-emerald-800" : c.status === "declined" ? "bg-red-50 text-red-700 line-through" : "bg-amber-50 text-amber-800")} title={c.status === "confirmed" ? "Going (confirmed)" : c.status === "declined" ? "Not going" : "Asked — not answered yet"}>+ {nameOf.get(c.userId) ?? "Colleague"}{c.status === "confirmed" ? " ✓" : c.status === "pending" ? " ?" : ""}{c.checkInLat != null && c.checkInLng != null ? <a href={map(c.checkInLat, c.checkInLng)} target="_blank" rel="noreferrer" title="Their check-in location" className="ml-0.5"><Crosshair className="inline size-3" /></a> : c.status !== "declined" && kind === "done" ? <span className="ml-0.5 text-[10px] text-red-600">no GPS</span> : null}</span>)}
            {kind === "done" && (v.checkInAt ? <span className="inline-flex items-center gap-1 text-emerald-700"><Crosshair className="size-3" />GPS{v.checkInAcc ? ` ~${Math.round(v.checkInAcc)} m` : ""}</span> : <span>no GPS check-in</span>)}
            {kind === "done" && v.checkInAcc && v.checkInAcc > 200 && <Badge tone="amber">Rough location</Badge>}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:max-w-[16rem] sm:justify-end">
          {v.companions.some((c) => c.userId === user.id && c.status === "pending") && <>
            <form action={answerVisitCompanion}><input type="hidden" name="activityId" value={v.id} /><input type="hidden" name="answer" value="yes" /><button className={cn(btn, "border-emerald-300 bg-emerald-600 text-white hover:bg-emerald-700")}>I&apos;m going</button></form>
            <form action={answerVisitCompanion}><input type="hidden" name="activityId" value={v.id} /><input type="hidden" name="answer" value="no" /><button className={btn}>Not me</button></form>
          </>}
          {kind === "plan" && canCheckIn && (v.ownerId === user.id || v.companions.some((c) => c.userId === user.id && c.status === "confirmed" && !c.checkInAt)) && <CheckInButton id={v.id} />}
          {kind === "done" && v.companions.some((c) => c.userId === user.id && c.status !== "declined" && !c.checkInAt) && <CheckInButton id={v.id} label="I was there — check in" />}
          {meetUrl(v) && <a href={meetUrl(v)!} target="_blank" rel="noreferrer" className={btn}><Navigation className="size-3.5" />Directions</a>}
          {kind === "plan" && waLink(v) && <a href={waLink(v)!} target="_blank" rel="noreferrer" className={cn(btn, "border-[#25D366]/40 text-[#128C7E] hover:bg-[#25D366]/10")}><MessageCircle className="size-3.5" />WhatsApp client</a>}
          {kind === "done" && v.checkInLat != null && v.checkInLng != null && <a href={map(v.checkInLat, v.checkInLng)} target="_blank" rel="noreferrer" className={btn}><Crosshair className="size-3.5" />Check-in map</a>}
          {addLead(v)}
          {canEditVisit(v) && !v.archivedAt && <Link href={link({ edit: v.id })} scroll={false} className={btn}><Pencil className="size-3.5" />Edit</Link>}
          {user.isSuperAdmin && (
            <>
              <form action={visitAdmin}>
                <input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value={v.archivedAt ? "restore" : "archive"} />
                <button className={btn} title={v.archivedAt ? "Bring back" : "Hide from lists and reports"}>{v.archivedAt ? <><ArchiveRestore className="size-3.5" />Restore</> : <><Archive className="size-3.5" />Archive</>}</button>
              </form>
              <form action={visitAdmin}>
                <input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value="delete" />
                <ConfirmButton message="Delete this site visit for good? (A copy is kept in Settings → Recycle bin.)" className={cn(btn, "text-red-700 hover:bg-red-50")} title="Delete"><Trash2 className="size-3.5" /></ConfirmButton>
              </form>
            </>
          )}
        </div>
      </li>
    );
  };
  // Done visits grouped by day.
  const doneGroups = [...done.reduce((m, v) => { const d = v.checkInAt ?? v.dueAt; const k = d ? format(d, "yyyy-MM-dd") : "—"; m.set(k, [...(m.get(k) ?? []), v]); return m; }, new Map<string, V[]>()).entries()];
  const dayLabel = (k: string) => { if (k === "—") return "No date"; const d = new Date(`${k}T12:00:00`); return isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, "EEEE d MMMM"); };
  const stats: [string, number | string, React.ReactNode, string][] = [
    ["Today", todayList.length, <CalendarClock key="a" className="size-4" />, todayList.some((v) => v.dueAt && v.dueAt < today) ? "text-red-600" : "text-navy-900"],
    ["Upcoming", upcoming.length, <CalendarDays key="b" className="size-4" />, "text-navy-900"],
    ["Done this month", doneMonth, <CheckCircle2 key="c" className="size-4" />, "text-emerald-700"],
    ["With GPS check-in", doneMonth ? `${Math.round((gpsMonth / doneMonth) * 100)}%` : "—", <Crosshair key="d" className="size-4" />, "text-navy-900"],
  ];
  const tabs: [string, string, number][] = [["today", "Today & overdue", todayList.length], ["upcoming", "Upcoming", upcoming.length], ["done", "Done", done.length]];
  const list = tab === "today" ? todayList : tab === "upcoming" ? upcoming : tab === "archived" ? planned : [];
  if (user.isSuperAdmin) tabs.push(["archived", "Archived", archivedView ? planned.length : 0]);
  // Today's visits as WhatsApp text (client names only — no numbers), for the Copy button.
  const todayReport = await visitsReport(mine0 as never, pkStart(pkToday()), addDays(pkStart(pkToday()), 1));
  const todayText = visitsText(todayReport, format(today, "EEEE d MMMM yyyy"));
  const editing = sp.edit ? [...planned, ...done].find((v) => v.id === sp.edit) : null;
  const canEditVisit = (v: V) => user.isSuperAdmin || v.ownerId === user.id || v.createdById === user.id || can(user, "crm.visits", "edit");
  const agentsForEdit = editing ? await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];

  return (
    <>
      <PageHeader title="Site visits" description="Plan visits, share the meeting point with the client, and check in at the site."
        actions={<>
          <CopyLink url={todayText} label="Copy today for WhatsApp" />
          <a href={`https://wa.me/?text=${encodeURIComponent(todayText)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"><MessageCircle className="size-4" /> WhatsApp</a>
          {can(user, "reports.crm") && <LinkButton href="/reports/visits" variant="secondary"><BarChart3 className="size-4" /> Report</LinkButton>}
          {canCheckIn && <LinkButton href="/crm/visits?log=1" scroll={false}><Plus className="size-4" /> Log a visit</LinkButton>}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, n, icon, tone]) => (
          <Card key={label} className="flex items-center gap-3 p-4">
            <span className="grid size-9 place-items-center rounded-xl bg-canvas text-ink/70">{icon}</span>
            <span><span className={cn("block font-display text-2xl font-semibold leading-none tabular-nums", tone)}>{n}</span><span className="text-xs text-muted">{label}</span></span>
          </Card>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex max-w-full overflow-x-auto rounded-xl bg-black/5 p-1 text-sm [scrollbar-width:none]" role="tablist" aria-label="Visits">
          {tabs.map(([k, label, n]) => (
            <Link key={k} href={link({ tab: k })} scroll={false} role="tab" aria-selected={tab === k} className={cn("inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5", tab === k ? "bg-surface font-semibold shadow-sm" : "text-muted hover:text-ink")}>
              {label}<span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", tab === k ? "bg-navy-900 text-white" : "bg-black/5")}>{n}</span>
            </Link>
          ))}
        </div>
        <AutoFilterForm className="ml-auto flex flex-wrap items-center gap-2">
          {sp.tab && <input type="hidden" name="tab" value={sp.tab} />}
          {seesTeam && <select name="who" defaultValue={sp.who ?? ""} className="input h-9 w-auto" aria-label="Whose visits"><option value="">Everyone</option><option value="me">Mine</option></select>}
          <label className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q} placeholder="Client, project, place" className="input h-9 w-56 pl-8" /></label>
        </AutoFilterForm>
      </div>
      <Card className="overflow-hidden">
        {tab !== "done" ? (
          list.length === 0 ? <EmptyState title={tab === "today" ? "No visits today" : tab === "archived" ? "Nothing archived" : "Nothing planned in the next 30 days"} description={canCheckIn ? "Press “Log a visit” to plan one, or plan it from a lead (Site visit in the activity box)." : undefined} /> : <ul className="divide-y divide-line">{list.map((v) => card(v, "plan"))}</ul>
        ) : doneGroups.length === 0 ? <EmptyState title="No visits done yet" /> : (
          <div>
            {doneGroups.map(([k, vs]) => (
              <section key={k}>
                <h3 className="sticky top-0 z-[1] border-b border-line bg-canvas/80 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted backdrop-blur">{dayLabel(k)} <span className="font-normal">· {vs.length}</span></h3>
                <ul className="divide-y divide-line">{vs.map((v) => card(v, "done"))}</ul>
              </section>
            ))}
          </div>
        )}
      </Card>
      {editing && (
        <Drawer title="Edit site visit" closeHref={link({ edit: undefined })}>
          <ActionForm action={updateVisit} className="space-y-4">
            <input type="hidden" name="id" value={editing.id} />
            {!editing.leadId && <label className="block text-sm"><span className="mb-1 block font-medium">Client name</span><input name="clientName" defaultValue={editing.clientName ?? ""} className="input" /></label>}
            {!editing.leadId && <label className="block text-sm"><span className="mb-1 block font-medium">Client phone</span><input name="clientPhone" defaultValue={editing.clientPhone ?? ""} inputMode="tel" className="input" placeholder="0300 1234567" /><span className="mt-1 block text-xs text-muted">If this number is already a lead, the visit goes on it.</span></label>}
            <label className="block text-sm"><span className="mb-1 block font-medium">Project or location</span><input name="place" defaultValue={editing.subject.replace(/^Site visit( · )?/, "").replace(/ with .*$/, "")} className="input" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Date and time</span><input type="datetime-local" name="dueAt" defaultValue={editing.dueAt ? format(editing.dueAt, "yyyy-MM-dd'T'HH:mm") : ""} className="input" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Who does the visit</span><select name="agentId" defaultValue={editing.ownerId ?? ""} className="input">{agentsForEdit.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Meeting point</span><input name="meetPlace" defaultValue={editing.meetPlace ?? ""} className="input" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">New Google Maps link <span className="font-normal text-muted">(optional)</span></span><input name="meetLink" className="input" placeholder="Paste to change the pin" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">About the client</span><textarea name="clientNote" rows={2} defaultValue={editing.clientNote ?? ""} className="input resize-y" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Notes</span><textarea name="notes" rows={3} defaultValue={editing.body ?? ""} className="input resize-y" /></label>
            <SubmitButton className="w-full">Save changes</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
      {logging && (
        <Drawer title="Log a site visit" closeHref="/crm/visits">
          <VisitForm me={user.id} leads={leads.map((l) => ({ id: l.id, name: l.name, sub: [l.phone, l.project?.name].filter(Boolean).join(" · ") }))} colleagues={colleagues} projects={projects.map((p) => p.name)} />
        </Drawer>
      )}
    </>
  );
}
