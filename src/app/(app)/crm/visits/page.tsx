import Link from "@/components/link";
import { addDays, format, startOfDay } from "date-fns";
import { MapPin, Plus, UserPlus } from "lucide-react";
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
  meetPlace: string | null; meetLat: number | null; meetLng: number | null; createdById: string | null;
  owner: { name: string; phone: string | null } | null; createdBy: { name: string } | null; onBehalfOf: { id: string; name: string } | null; lead: { id: string; name: string; phone: string | null; project: { name: string } | null } | null;
};

/** Leads → Site visits: log a visit (for my lead, a colleague's client or someone not in AMS), plan and GPS check-in. */
export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ log?: string }> }) {
  const user = await requirePermission("crm.visits");
  const sp = await searchParams;
  const scope = (await scopeWhere(user, "crm.visits"))!;
  // Visits colleagues did for me show here too.
  // …and visits I booked for another agent.
  const mine = Object.keys(scope).length ? { OR: [scope, { onBehalfOfId: user.id }, { createdById: user.id }] } : {};
  const today = startOfDay(new Date());
  const canCheckIn = can(user, "crm.visits", "create");
  const select = { id: true, subject: true, dueAt: true, checkInAt: true, checkInLat: true, checkInLng: true, checkInAcc: true, ownerId: true, clientName: true, clientPhone: true, clientEmail: true, clientNote: true, meetPlace: true, meetLat: true, meetLng: true, createdById: true,
    owner: { select: { name: true, phone: true } }, createdBy: { select: { name: true } }, onBehalfOf: { select: { id: true, name: true } }, lead: { select: { id: true, name: true, phone: true, project: { select: { name: true } } } } } as const;
  const [planned, done] = await Promise.all([
    db.activity.findMany({ where: { AND: [mine], type: "visit", doneAt: null, dueAt: { lt: addDays(today, 31) } }, select, orderBy: { dueAt: "asc" }, take: 120 }),
    db.activity.findMany({ where: { AND: [mine, { OR: [{ doneAt: { not: null } }, { checkInAt: { not: null } }] }], type: "visit" }, select, orderBy: { doneAt: "desc" }, take: 60 }),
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
  const meetBits = (v: V) => (
    <>
      {(v.meetPlace || meetUrl(v)) && <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs"><MapPin className="size-3.5 text-navy-700" /> {v.meetPlace ?? "Pinned location"}{meetUrl(v) && <a href={meetUrl(v)!} target="_blank" rel="noreferrer" className="font-medium text-navy-700 underline">Directions</a>}</p>}
      {(clientPhoneOf(v) || v.clientEmail || v.clientNote) && <p className="mt-0.5 text-xs text-muted">{clientPhoneOf(v) && <a href={`tel:${clientPhoneOf(v)}`} className="text-ink hover:underline">{clientPhoneOf(v)}</a>}{v.clientEmail ? ` · ${v.clientEmail}` : ""}{v.clientNote ? ` · ${v.clientNote}` : ""}</p>}
      {v.createdById && v.createdById !== v.ownerId && v.createdBy && <p className="mt-0.5 text-xs text-muted">Booked by {v.createdBy.name}</p>}
    </>
  );
  const share = (v: V) => waLink(v) && <a href={waLink(v)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-[#25D366]/40 px-3 py-1.5 text-xs font-medium text-[#128C7E] hover:bg-[#25D366]/10">Send to client on WhatsApp</a>;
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

  return (
    <>
      <PageHeader title="Site visits" description="Log every visit — for your lead, for a colleague, or with a client who isn't in AMS. At the site, tap “Check in here” to save your location."
        actions={canCheckIn ? <LinkButton href="/crm/visits?log=1" scroll={false}><Plus className="size-4" /> Log a visit</LinkButton> : null} />
      {(() => {
        const soon = addDays(today, 1);
        const groups: [string, V[], string][] = [["Today & overdue", planned.filter((v) => !v.dueAt || v.dueAt < soon), "No site visits for today. Press “Log a visit”, or plan one from a lead (Site visit tab in the activity box)."], ["Upcoming (next 30 days)", planned.filter((v) => v.dueAt && v.dueAt >= soon), "Nothing planned yet."]];
        return groups.map(([label, list, empty]) => (
          <div key={label}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{label}</h2>
            <Card className="mb-6 overflow-hidden">
              {list.length === 0 ? <EmptyState title={empty} /> : (
          <ul className="divide-y divide-line">
            {list.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium">{who(v)}{tags(v)}</p>
                  <p className="truncate text-xs text-muted">{v.subject}{v.lead?.project ? ` · ${v.lead.project.name}` : ""} · {v.dueAt ? format(v.dueAt, "d MMM, h:mm a") : ""}{v.owner ? ` · ${v.owner.name}` : ""}
                    {v.dueAt && v.dueAt < today && <span className="text-red-600"> · overdue</span>}</p>
                  {meetBits(v)}
                </div>
                {share(v)}
                {addLead(v)}
                {canCheckIn && v.ownerId === user.id && <CheckInButton id={v.id} />}
              </li>
            ))}
          </ul>
              )}
            </Card>
          </div>
        ));
      })()}
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Done</h2>
      <Card className="overflow-hidden">
        {done.length === 0 ? <EmptyState title="No visits yet" /> : (
          <ul className="divide-y divide-line">
            {done.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <MapPin className={v.checkInAt ? "size-4 text-emerald-600" : "size-4 text-muted"} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5"><span className="font-medium">{v.owner?.name ?? "—"}</span> with {who(v)}{v.lead?.project ? ` · ${v.lead.project.name}` : ""}{tags(v)}</p>
                  <p className="text-xs text-muted">{v.subject} · {format((v.checkInAt ?? v.dueAt)!, "d MMM yyyy, h:mm a")}{v.checkInAt ? (v.checkInAcc ? ` · GPS, accurate to ~${Math.round(v.checkInAcc)} m` : " · GPS") : " · no GPS check-in"}</p>
                  {meetBits(v)}
                </div>
                {v.checkInAcc && v.checkInAcc > 200 && <Badge tone="amber">Rough location</Badge>}
                {addLead(v)}
                {v.checkInLat != null && v.checkInLng != null && <a href={map(v.checkInLat, v.checkInLng)} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-canvas">Open map</a>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {logging && (
        <Drawer title="Log a site visit" closeHref="/crm/visits">
          <VisitForm me={user.id} leads={leads.map((l) => ({ id: l.id, name: l.name, sub: [l.phone, l.project?.name].filter(Boolean).join(" · ") }))} colleagues={colleagues} projects={projects.map((p) => p.name)} />
        </Drawer>
      )}
    </>
  );
}
