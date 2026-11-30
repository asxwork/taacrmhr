import { leadScoreParts, scoreLabel } from "@/lib/lead-score";
import { ListLink } from "@/components/list-memory";
import { LeadNav } from "@/components/crm/lead-nav";
import { leadChangeMatcher } from "@/lib/lead-lock";
import Link from "@/components/link";
import { fmtPhone, telHref } from "@/lib/crm-shared";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, ChevronDown, FileText, Mail, MessageCircle, Pencil, Phone, Trash2 } from "lucide-react";
import { disabledFeatures } from "@/lib/features";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { TIMELINE_INCLUDE, assignableUsers, editableActivityIds, fmtPKR, INTERESTS } from "@/lib/crm";
import { cn, fmtDate, fmtDateTime } from "@/lib/utils";
import { fileUrl } from "@/lib/files";
import { matchUnitsForLead, sizeLabel, unitLabel, unitOptions } from "@/lib/inventory";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Drawer, EmptyState, Field, LinkButton } from "@/components/ui";
import { CHEVRON_LAST, StageBar, hrefWith } from "@/components/crm/bits";
import { Composer } from "@/components/crm/composer";
import { Timeline } from "@/components/crm/timeline";
import { fieldAccess } from "@/lib/field-rules";
import { maskEmail, maskPhone, shown } from "@/lib/field-defs";
import { LeadForm } from "../lead-form";
import { convertLead, deleteLead, setLeadStatus } from "../actions";
import { CommissionFields } from "@/components/crm/commission-fields";
import { SafeImg } from "@/components/safe-img";

export const metadata = { title: "Lead" };

export default async function LeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; convert?: string; tab?: string }> }) {
  const user = await requirePermission("crm.leads");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const scope = (await scopeWhere(user, "crm.leads"))!;
  const lead = await db.lead.findFirst({
    where: { id, ...scope },
    include: { status: true, source: true, project: true, unit: { include: { project: { select: { name: true } }, block: { select: { name: true } } } }, owner: true, createdBy: true, branch: true, contact: true, deals: { include: { stage: true } } },
  });
  if (!lead) notFound();

  const path = `/crm/leads/${id}`;
  // Old employee's lead (inactive owner): read-only for everyone but a Super Admin.
  const ownerGone = !!lead.owner && !lead.owner.active;
  const row = { ...lead, ownerActive: lead.owner?.active ?? null };
  // Everything the page needs, side by side (each is a database trip on the live server).
  const [editMatch, deleteMatch, statuses, activities, sources, projects, owners, actOwners, pipelines, fields, closedStages, rates, events] = await Promise.all([
    leadChangeMatcher(user, "edit"), leadChangeMatcher(user, "delete"),
    db.leadStatus.findMany({ where: { active: true, kind: "open" }, orderBy: { sortOrder: "asc" } }),
    db.activity.findMany({ where: { leadId: id }, include: TIMELINE_INCLUDE, orderBy: { createdAt: "desc" } }),
    db.leadSource.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    db.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    assignableUsers(user, "crm.leads"),
    assignableUsers(user, "crm.activities"),
    db.pipeline.findMany({ orderBy: { sortOrder: "asc" } }),
    fieldAccess(user),
    db.leadStatus.findMany({ where: { kind: "junk", active: true }, orderBy: { sortOrder: "asc" } }),
    import("@/lib/lead-score-data").then((m) => m.sourceRates()),
    db.leadEvent.findMany({ where: { leadId: id }, orderBy: { at: "asc" } }),
  ]);
  const canEdit = can(user, "crm.leads", "edit") && editMatch(row);
  const canDelete = can(user, "crm.leads", "delete") && deleteMatch(row);
  const canConvert = canEdit && !lead.convertedAt && can(user, "crm.deals", "create");
  const tab = sp.tab === "units" || sp.tab === "deals" ? sp.tab : "general";
  const editing = !!sp.edit && canEdit;

  const [editableIds, matches, templates] = await Promise.all([
    editableActivityIds(user, activities.map((a) => a.id)),
    lead.convertedAt || lead.status.kind === "junk" ? [] : matchUnitsForLead(user, lead),
    can(user, "crm.templates") ? disabledFeatures().then((off) => (off.has("templates") ? [] : db.messageTemplate.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, channel: true } }))) : [],
  ]);
  // Field rules: masked/hidden phone, email and budget never reach the page (calls go through the dial link).
  const pm = fields["lead.phone"], em = fields["lead.email"], bm = fields["lead.budget"];
  const phoneList = pm === "hidden" ? [] : list(lead.phones, [lead.phone, lead.phone2], "Mobile");
  const emailList = em === "hidden" ? [] : list(lead.emails, [lead.email], "Work");
  const phoneItems = phoneList.map((p, i) => pm === "mask"
    ? { type: p.type, href: `/api/leads/${id}/dial?via=tel&i=${i}`, text: maskPhone(p.value) ?? "" }
    : { type: p.type, href: telHref(p.value), text: fmtPhone(p.value) });
  const emailItems = emailList.map((e) => (em === "mask" ? { type: e.type, href: "#", text: maskEmail(e.value) ?? "" } : { type: e.type, href: `mailto:${e.value}`, text: e.value }));
  const callHref = !lead.phone || pm === "hidden" ? null : pm === "mask" ? `/api/leads/${id}/dial?via=tel` : telHref(lead.phone);
  const waLink = !lead.phoneKey || pm === "hidden" ? null : pm === "mask" ? `/api/leads/${id}/dial?via=wa` : `https://wa.me/${lead.phoneKey.replace(/^0/, "92")}`;
  /** What the edit form may see: masked or hidden values are replaced so they can't leak into the page. */
  const formLead = {
    ...lead,
    ...(pm !== "full" && { phone: shown(lead.phone, pm, maskPhone), phone2: null, phones: null }),
    ...(em !== "full" && { email: shown(lead.email, em, maskEmail), emails: null }),
    ...(bm === "hidden" && { budgetMin: null, budgetMax: null }),
  };
  const closed = !!lead.convertedAt || lead.status.kind === "converted";
  const isJunk = lead.status.kind === "junk";
  const budget = bm === "hidden" ? null : lead.budgetMin && lead.budgetMax && lead.budgetMin !== lead.budgetMax
    ? `${fmtPKR(lead.budgetMin)} – ${fmtPKR(lead.budgetMax, { prefix: false })}`
    : lead.budgetMax ?? lead.budgetMin ? fmtPKR(lead.budgetMax ?? lead.budgetMin) : null;

  const iconBtn = "flex size-10 items-center justify-center rounded-lg border border-line bg-surface text-muted shadow-xs transition-colors hover:bg-canvas hover:text-ink";
  const tabLink = (t: string, label: string, count?: number) => (
    <Link href={hrefWith(path, {}, { tab: t === "general" ? undefined : t })} scroll={false}
      className={cn("rounded-lg px-3 py-1.5 text-sm transition-colors", tab === t ? "bg-navy-900/[0.07] font-medium text-navy-900 ring-1 ring-navy-900/15" : "text-muted hover:bg-canvas hover:text-ink")}>
      {label}{count ? <span className="ml-1.5 text-xs text-muted">{count}</span> : null}
    </Link>
  );

  // Lead score (Hot / Warm / Cold) and why.
  // Timeline = activities + the lead's history (created / assigned / stage changes). Once history exists, the older
  // one-line system notes that say the same thing ("Assigned to …", "Status: … → …") are left out.
  const firstEvent = events[0]?.at;
  const timelineItems = [
    ...activities.filter((a) => !(firstEvent && a.type === "system" && a.createdAt >= new Date(+firstEvent - 5000) && /^(Assigned to |Status: |Lead created$)/.test(a.subject))),
    ...events.map((e) => ({ id: `ev-${e.id}`, type: "event", subject: e.kind, body: e.kind === "created" ? [lead.source?.name && `Source: ${lead.source.name}`].filter(Boolean).join("") || null : null, dueAt: null, doneAt: e.kind === "created" ? new Date(+e.at - 1) : e.at, createdAt: e.kind === "created" ? new Date(+e.at - 1) : e.at,
      owner: null, createdBy: e.byName ? { name: e.byName } : null, createdById: e.byId, event: { kind: e.kind, from: e.fromName, to: e.toName } })),
  ];
  // Worked out from the activities already loaded (no extra database trips).
  const score = (() => {
    const done = activities.filter((a) => a.doneAt).length;
    const visit = activities.filter((a) => a.type === "visit" && (a.doneAt || a.checkInAt)).length;
    const nextAct = activities.filter((a) => !a.doneAt && a.dueAt).sort((a, b) => +a.dueAt! - +b.dueAt!)[0];
    return leadScoreParts({ kind: lead.status.kind, stageIndex: Math.max(0, statuses.findIndex((s) => s.id === lead.statusId)), stageCount: statuses.length, createdAt: lead.createdAt, lastActivityAt: lead.lastActivityAt,
      hasBudget: !!(lead.budgetMin || lead.budgetMax), hasProperty: !!(lead.projectId || lead.unitId), nextDue: nextAct?.dueAt ?? null, sourceRate: lead.sourceId ? rates.get(lead.sourceId) ?? null : null,
      doneActivities: done, visited: visit > 0, fullContact: !!(lead.phone && lead.email) });
  })();
  return (
    <>
      <ListLink href="/crm/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Leads
      </ListLink>

      {/* Title + quick actions */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]">{lead.name}</h1>
        <LeadNav id={lead.id} />
        {lead.number && <span className="rounded-md bg-black/5 px-2 py-0.5 text-xs font-medium tabular-nums text-muted">#{lead.number}</span>}
        {canEdit && !editing && (
          <Link href={`${path}?edit=1`} scroll={false} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink" title="Edit lead" aria-label="Edit lead"><Pencil className="size-4" /></Link>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {callHref && <a href={callHref} className={iconBtn} title={pm === "mask" ? "Call" : `Call ${fmtPhone(lead.phone)}`} aria-label="Call"><Phone className="size-4" /></a>}
          {waLink && <a href={waLink} target="_blank" rel="noreferrer" className={cn(iconBtn, "hover:text-emerald-600")} title="WhatsApp" aria-label="WhatsApp"><MessageCircle className="size-4" /></a>}
          {templates.length > 0 && (
            <details className="relative">
              <summary className={cn(iconBtn, "list-none [&::-webkit-details-marker]:hidden")} title="Send a template" aria-label="Send a template"><FileText className="size-4" /></summary>
              <div className="absolute right-0 z-20 mt-1 w-64 rounded-xl border border-line bg-surface p-1 shadow-lg">
                <p className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Send a template</p>
                {templates.filter((t) => (t.channel === "email" ? lead.email && em !== "hidden" : lead.phone && pm !== "hidden")).map((t) => (
                  <a key={t.id} href={`/api/leads/${id}/template?t=${t.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-canvas">
                    {t.channel === "email" ? <Mail className="size-4 text-sky-600" /> : <MessageCircle className="size-4 text-emerald-600" />} {t.name}
                  </a>
                ))}
              </div>
            </details>
          )}
          {lead.email && em === "full" && <a href={`mailto:${lead.email}`} className={iconBtn} title={lead.email} aria-label="Email"><Mail className="size-4" /></a>}
          {canConvert && (
            <LinkButton href={`${path}?convert=1`} scroll={false}><ArrowRightLeft className="size-4" /> Close deal</LinkButton>
          )}
        </div>
      </div>

      {/* Stage bar: open stages, then Complete lead (convert) and the closed stages */}
      <div className="mb-5">
        {ownerGone && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900" role="note">
            {lead.owner!.name} no longer works here (inactive login). {user.isSuperAdmin ? "Only you (Super Admin) can change this lead or give it to someone else." : "Only a Super Admin can change this lead or give it to someone else."}
          </p>
        )}
        {closed ? (
          <div className="flex items-center gap-3 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white">
            Converted {lead.convertedAt ? `on ${fmtDate(lead.convertedAt)}` : ""}
            {lead.deals[0] && <Link href={`/crm/deals/${lead.deals[0].id}`} className="ml-auto underline">Open deal</Link>}
          </div>
        ) : (
          // Working stages in the bar; closing the lead (Complete / Not Interested / Not Valid / Junk…) is one last
          // step with a menu, like Bitrix's Finish, so the bar never gets squeezed.
          <div className="flex items-stretch">
            <div className="min-w-0 flex-1">
              <StageBar
                size="lg"
                steps={statuses.map((s) => ({ ...s, locked: s.systemKey === "onhold" }))}
                currentId={isJunk ? "" : lead.statusId}
                action={setLeadStatus}
                hidden={{ leadId: id }}
                disabled={!canEdit}
                after={<></>}
              />
            </div>
            {(canConvert || closedStages.length > 0) && (
              <details key={lead.statusId} className="group relative -ml-1 shrink-0">
                <summary className={cn("flex h-full min-h-11 cursor-pointer list-none items-center gap-1.5 px-5 pl-6 text-[13px] font-medium transition [&::-webkit-details-marker]:hidden", CHEVRON_LAST,
                  isJunk ? "bg-red-500 text-white" : "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100", !canEdit && !canConvert && "pointer-events-none opacity-70")}>
                  {isJunk ? lead.status.name : "Close lead"}
                  <ChevronDown className="size-4 transition group-open:rotate-180" />
                </summary>
                <div className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-xl">
                  {canConvert && (
                    <Link href={`${path}?convert=1`} scroll={false} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50">
                      <span className="size-2 rounded-full bg-emerald-500" /> Complete lead (convert to deal)
                    </Link>
                  )}
                  {closedStages.length > 0 && (
                    <form action={setLeadStatus}>
                      <input type="hidden" name="leadId" value={id} />
                      {canConvert && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Close without a deal</p>}
                      {closedStages.map((s) => {
                        const on = lead.statusId === s.id;
                        return (
                          <button key={s.id} name="stepId" value={s.id} disabled={!canEdit || on}
                            className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition disabled:cursor-default", on ? "bg-red-50 font-medium text-red-700" : "text-ink/80 enabled:hover:bg-red-50 enabled:hover:text-red-700")}>
                            <span className={cn("size-2 rounded-full", on ? "bg-red-500" : "bg-red-300")} /> {s.name}{on && " (now)"}
                          </button>
                        );
                      })}
                    </form>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
        {isJunk && canEdit && <p className="mt-2 text-sm text-red-700">Closed as “{lead.status.name}”. Click a stage above to reopen it.</p>}
      </div>

      <nav className="mb-5 flex flex-wrap gap-1">
        {tabLink("general", "General")}
        {tabLink("units", "Matching units", matches.length)}
        {tabLink("deals", "Deals & contact", lead.deals.length + (lead.contact ? 1 : 0))}
      </nav>

      {tab === "general" && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,380px)_1fr]">
          <Card className="p-5 xl:sticky xl:top-6">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider">Lead information</h2>
              {canEdit && (editing
                ? <Link href={path} scroll={false} className="text-sm text-muted hover:text-ink">cancel</Link>
                : <Link href={`${path}?edit=1`} scroll={false} className="text-sm text-muted hover:text-ink">edit</Link>)}
            </div>
            {editing ? (
              <LeadForm lead={formLead} locked={{ phone: pm !== "full", email: em !== "full", budget: bm !== "full" }} sources={sources} projects={projects} units={editing ? await unitOptions(user) : []} owners={owners} currentUserId={user.id} cancelHref={path} />
            ) : (
              <dl className="space-y-3.5">
                <Row label="Stage">{lead.status.name}</Row>
                <Row label="Lead score">
                  <span title={score.why.join("\n")} className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold", score.score >= 60 ? "bg-red-50 text-red-700" : score.score >= 35 ? "bg-amber-50 text-amber-700" : "bg-canvas text-muted")}>{scoreLabel(score.score)} · {score.score}/100</span>
                  {/* Why this score, and what would make the lead hotter. */}
                  {score.why.length > 0 && (
                    <span className="mt-1.5 flex flex-wrap gap-1">
                      {score.why.map((w) => <span key={w} className={cn("rounded px-1.5 py-0.5 text-[11px]", w.startsWith("-") ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800")}>{w}</span>)}
                    </span>
                  )}
                  {score.tips.length > 0 && (
                    <span className="mt-1.5 block text-[11px] text-muted"><b className="font-medium text-ink">To make it hotter:</b> {score.tips.join(" · ")}</span>
                  )}
                </Row>
                <Row label="Client name">{lead.name}</Row>
                <Row label="Phone">{phoneItems.length > 0 && <ContactValues items={phoneItems} />}</Row>
                <Row label="E-mail">{emailItems.length > 0 && <ContactValues items={emailItems} />}</Row>
                <Row label="Source">{lead.source?.name}</Row>
                <Row label="Source information">{lead.sourceInfo && <span className="whitespace-pre-line">{lead.sourceInfo}</span>}</Row>
                {lead.campaign && <Row label="Campaign">{lead.campaign}</Row>}
                <Row label="Property">{lead.unit && <Link href={`/inventory/units/${lead.unit.id}`} className="text-navy-900 hover:underline">{unitLabel(lead.unit)}</Link>}</Row>
                <Row label="Project">{lead.project ? <Link href={`/inventory/projects/${lead.project.id}`} className="text-navy-900 hover:underline">{lead.project.name}</Link> : lead.projectName}</Row>
                <Row label="Interest">{[INTERESTS.find((i) => i.value === lead.interest)?.label, lead.propertyType].filter(Boolean).join(" · ")}</Row>
                <Row label="Preferred location">{lead.location}</Row>
                <Row label="Budget">{budget}</Row>
                <Row label="Responsible">{lead.owner?.name}</Row>
                <Row label="Branch">{lead.branch?.name}</Row>
                <Row label="Created">{`${fmtDateTime(lead.createdAt)}${lead.createdBy ? ` by ${lead.createdBy.name}` : ""}`}</Row>
                <Row label="Modified">{fmtDateTime(lead.updatedAt)}</Row>
                {lead.notes && <Row label="Notes"><span className="whitespace-pre-line">{lead.notes}</span></Row>}
              </dl>
            )}
            {canDelete && !editing && (
              <form action={deleteLead} className="mt-5 border-t border-line pt-3">
                <input type="hidden" name="id" value={id} />
                <button className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-red-600"><Trash2 className="size-4" /> Delete lead (to the Trash for 30 days)</button>
              </form>
            )}
          </Card>

          <div className="min-w-0 space-y-2">
            {can(user, "crm.activities", "create") && <Composer entity={{ leadId: id }} emailTo={em === "full" ? lead.email : null} path={path} users={actOwners} currentUserId={user.id} />}
            <Timeline items={timelineItems} path={path} editableIds={editableIds} canDelete={can(user, "crm.activities", "delete")} myId={user.id} canPlan={can(user, "crm.activities", "create")} />
          </div>
        </div>
      )}

      {tab === "units" && (
        <Card className="overflow-hidden">
          {matches.length === 0 ? <EmptyState title="No matching units" description="Add a project, property type, location or budget to find available units for this client." /> : (
            <ul className="divide-y divide-line">
              {matches.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <Link href={`/inventory/units/${u.id}`} className="size-12 shrink-0 overflow-hidden rounded-md bg-canvas" aria-hidden tabIndex={-1}>
                    { }
                    {u.images[0] && <SafeImg src={fileUrl(u.images[0].path, 400)} alt="" className="size-full object-cover" loading="lazy" />}
                  </Link>
                  <span className="flex-1">
                    <Link href={`/inventory/units/${u.id}`} className="font-medium hover:underline">{unitLabel(u)}</Link>
                    <span className="block text-xs text-muted">{u.type} · {sizeLabel(u.size, u.sizeUnit)}</span>
                  </span>
                  <span className="font-medium tabular-nums">{fmtPKR(u.price)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "deals" && (
        <Card className="overflow-hidden">
          {!lead.contact && lead.deals.length === 0 ? <EmptyState title="Not converted yet" description="Use Close deal when the client has bought: it saves the closed deal with its commission form and a contact." /> : (
            <ul className="divide-y divide-line text-sm">
              {lead.contact && (
                <li className="flex items-center gap-3 px-5 py-3">
                  <span className="flex-1 text-muted">Contact</span>
                  <Link href={`/crm/contacts/${lead.contact.id}`} className="font-medium hover:underline">{lead.contact.name}</Link>
                </li>
              )}
              {lead.deals.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                  <Link href={`/crm/deals/${d.id}`} className="flex-1 font-medium hover:underline">{d.title}</Link>
                  <Badge>{d.stage.name}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {sp.convert && canConvert && (
        <Drawer title="Close the deal" closeHref={path} width="max-w-2xl">
          <p className="mb-4 text-sm text-muted">
            Converting means the deal is closed: it&apos;s saved as <b className="text-ink">Won</b> with this commission form, and a contact is made for {lead.name} (or the one with the same phone is linked). The lead is marked converted and its history carries over.
          </p>
          <ActionForm action={convertLead} className="space-y-4">
            <input type="hidden" name="leadId" value={id} />
            <Field label="Deal title">
              <input name="title" defaultValue={[lead.project?.name ?? lead.projectName ?? lead.propertyType, lead.location].filter(Boolean).join(" — ") || lead.name} className="input" />
            </Field>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {pipelines.length > 1 ? (
                <Field label="Pipeline">
                  <select name="pipelineId" defaultValue={pipelines.find((p) => p.isDefault)?.id} className="input">
                    {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Field>
              ) : <input type="hidden" name="pipelineId" value={pipelines[0]?.id ?? ""} />}
              <Field label="Deal value">
                <input name="value" required defaultValue={lead.budgetMax ?? lead.budgetMin ?? ""} placeholder="e.g. 2.5 cr" className="input" />
              </Field>
              <Field label="Commission %">
                <input name="commissionPct" inputMode="decimal" placeholder="e.g. 2" className="input" />
              </Field>
              <Field label="Closing date">
                <input type="date" name="closedAt" required defaultValue={new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10)} className="input" />
              </Field>
            </div>
            <Field label="Unit from Inventory" hint="Optional: links the unit (marked sold). Or just type the unit below.">
              <select name="unitId" defaultValue={lead.unit && !lead.unit.activeDealId ? lead.unit.id : ""} className="input">
                <option value="">Not in Inventory</option>
                {lead.unit && !lead.unit.activeDealId && <option value={lead.unit.id}>{unitLabel(lead.unit)}{lead.unit.price ? ` · ${fmtPKR(lead.unit.price)}` : ""} (enquired about)</option>}
                {matches.filter((u) => u.id !== lead.unitId && !u.activeDealId).slice(0, 25).map((u) => (
                  <option key={u.id} value={u.id}>{unitLabel(u)} · {u.type}{u.price ? ` · ${fmtPKR(u.price)}` : ""}</option>
                ))}
              </select>
            </Field>
            <CommissionFields d={{ projectName: lead.project?.name ?? lead.projectName, community: lead.location }} />
            <Field label="Notes"><textarea name="notes" rows={2} className="input" /></Field>
            <SubmitButton pendingText="Saving…">Close deal</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const empty = children === null || children === undefined || children === "" || children === false;
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cn("mt-0.5 break-words text-sm", empty && "text-muted/60")}>{empty ? "field is empty" : children}</dd>
    </div>
  );
}

/** Saved [{type, value}] list, or the older single fields. */
function list(json: string | null, fallback: (string | null)[], type: string): { type: string; value: string }[] {
  if (json) {
    try {
      const v = JSON.parse(json) as { type: string; value: string }[];
      if (Array.isArray(v) && v.length) return v;
    } catch {}
  }
  return fallback.filter((x): x is string => !!x).map((value) => ({ type, value }));
}

function ContactValues({ items }: { items: { type: string; href: string; text: string }[] }) {
  return (
    <ul className="space-y-1">
      {items.map((i) => (
        <li key={i.href} className="flex items-baseline justify-between gap-3">
          <a href={i.href} className="text-navy-900 underline decoration-dotted underline-offset-4">{i.text}</a>
          <span className="shrink-0 text-xs text-muted">{i.type}</span>
        </li>
      ))}
    </ul>
  );
}
