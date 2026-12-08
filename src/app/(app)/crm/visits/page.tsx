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
  ownerId: string | null; clientName: string | null; clientPhone: string | null;
  owner: { name: string } | null; onBehalfOf: { id: string; name: string } | null; lead: { id: string; name: string; project: { name: string } | null } | null;
};

/** Leads → Site visits: log a visit (for my lead, a colleague's client or someone not in AMS), plan and GPS check-in. */
export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ log?: string }> }) {
  const user = await requirePermission("crm.visits");
  const sp = await searchParams;
  const scope = (await scopeWhere(user, "crm.visits"))!;
  // Visits colleagues did for me show here too.
  const mine = Object.keys(scope).length ? { OR: [scope, { onBehalfOfId: user.id }] } : {};
  const today = startOfDay(new Date());
  const canCheckIn = can(user, "crm.visits", "create");
  const select = { id: true, subject: true, dueAt: true, checkInAt: true, checkInLat: true, checkInLng: true, checkInAcc: true, ownerId: true, clientName: true, clientPhone: true,
    owner: { select: { name: true } }, onBehalfOf: { select: { id: true, name: true } }, lead: { select: { id: true, name: true, project: { select: { name: true } } } } } as const;
  const [planned, done] = await Promise.all([
    db.activity.findMany({ where: { AND: [mine], type: "visit", doneAt: null, dueAt: { lt: addDays(today, 1) } }, select, orderBy: { dueAt: "asc" }, take: 50 }),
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
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Today &amp; overdue</h2>
      <Card className="mb-6 overflow-hidden">
        {planned.length === 0 ? <EmptyState title="No site visits planned for today" description="Press “Log a visit”, or plan one from a lead (Site visit tab in the activity box)." /> : (
          <ul className="divide-y divide-line">
            {planned.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium">{who(v)}{tags(v)}</p>
                  <p className="truncate text-xs text-muted">{v.subject}{v.lead?.project ? ` · ${v.lead.project.name}` : ""} · {v.dueAt ? format(v.dueAt, "d MMM, h:mm a") : ""}{v.owner ? ` · ${v.owner.name}` : ""}
                    {v.dueAt && v.dueAt < today && <span className="text-red-600"> · overdue</span>}</p>
                </div>
                {addLead(v)}
                {canCheckIn && v.ownerId === user.id && <CheckInButton id={v.id} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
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
          <VisitForm leads={leads.map((l) => ({ id: l.id, name: l.name, sub: [l.phone, l.project?.name].filter(Boolean).join(" · ") }))} colleagues={colleagues} projects={projects.map((p) => p.name)} />
        </Drawer>
      )}
    </>
  );
}
