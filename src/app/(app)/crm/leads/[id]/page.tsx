import { Fragment } from "react";
import { LeadJourney } from "@/components/crm/lead-journey";
import { leadLayoutFor, type LeadBlock } from "@/lib/lead-layout";
import { LeadLayoutMenu } from "./layout-menu";
import { readRequirement } from "@/lib/lead-requirement";
import { leadScoreParts, scoreLabel } from "@/lib/lead-score";
import { ListLink } from "@/components/list-memory";
import { LeadNav } from "@/components/crm/lead-nav";
import { leadChangeMatcher } from "@/lib/lead-lock";
import Link from "@/components/link";
import { fmtPhone, telHref } from "@/lib/crm-shared";
import { notFound } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { ArrowLeft, ArrowRightLeft, CalendarClock, ChevronDown, FileText, Mail, MessageCircle, Pencil, Phone, Trash2 } from "lucide-react";
import { disabledFeatures } from "@/lib/features";
import { LeakWatch } from "@/components/leak/leak-watch";
import { planNextCall, startFollowUpPlan } from "../../activity-actions";
import { CADENCES } from "@/lib/deal-health";
import { ContactProcessCard } from "@/components/crm/contact-process-card";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { TIMELINE_INCLUDE, assignableUsers, editableActivityIds, fmtPKR, INTERESTS } from "@/lib/crm";
import { cn, fmtDate, fmtDateTime } from "@/lib/utils";
import { fileUrl } from "@/lib/files";
import { sizeLabel, unitLabel, unitOptions } from "@/lib/inventory";
import { findLeadMatches, leadDefaults } from "@/lib/lead-matches";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Drawer, EmptyState, Field, LinkButton } from "@/components/ui";
import { StageBar, hrefWith } from "@/components/crm/bits";
import { Composer } from "@/components/crm/composer";
import { Timeline } from "@/components/crm/timeline";
import { fieldAccess } from "@/lib/field-rules";
import { maskEmail, maskPhone, shown } from "@/lib/field-defs";
import { LeadForm } from "../lead-form";
import { assignLeadOwner, convertLead, deleteLead, setLeadStatus, toggleBroker } from "../actions";
import { DealStageFields } from "@/components/crm/deal-stage-fields";
import { OwnerPicker } from "@/components/crm/owner-picker";
import { CommissionFields } from "@/components/crm/commission-fields";
import { SafeImg } from "@/components/safe-img";
import { MatchingUnits, type MatchSP } from "./matching-units";
import { CopyIcon } from "@/components/copy-button";

export const metadata = { title: "Lead" };
const fmtAgo = (d: Date | null | undefined) => (d ? formatDistanceToNowStrict(d, { addSuffix: true }) : "—");

export default async function LeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; convert?: string; tab?: string } & MatchSP> }) {
  const user = await requirePermission("crm.leads");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const scope = (await scopeWhere(user, "crm.leads"))!;
  const lead = await db.lead.findFirst({
    where: { id, ...scope },
    include: { status: true, source: true, project: true, unit: { include: { project: { select: { name: true } }, block: { select: { name: true } } } }, owner: { include: { branch: { select: { name: true } } } }, createdBy: true, branch: true, contact: true, deals: { include: { stage: true } } },
  });
  if (!lead) notFound();

  const path = `/crm/leads/${id}`;
  const leadLayout = await leadLayoutFor(user.id);
  const lostReasonList = await (await import("@/lib/lost-reasons")).lostReasons();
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
    db.pipeline.findMany({ orderBy: { sortOrder: "asc" }, include: { stages: { where: { retired: false }, orderBy: { sortOrder: "asc" } } } }),
    fieldAccess(user),
    db.leadStatus.findMany({ where: { kind: "junk", active: true }, orderBy: { sortOrder: "asc" } }),
    import("@/lib/lead-score-data").then((m) => m.sourceRates()),
    db.leadEvent.findMany({ where: { leadId: id, kind: { notIn: ["process", "process-end"] } }, orderBy: { at: "asc" } }),
  ]);
  const canEdit = can(user, "crm.leads", "edit") && editMatch(row);
  const canDelete = can(user, "crm.leads", "delete") && deleteMatch(row);
  const canConvert = canEdit && !lead.convertedAt && can(user, "crm.deals", "create");
  const tab = sp.tab === "units" || sp.tab === "deals" ? sp.tab : "general";
  const editing = !!sp.edit && canEdit;

  const { leadFields, canSeeField, readCustom, showValue, customInputs } = await import("@/lib/lead-fields");
  const [editableIds, matches, templates, customDefs, dupes] = await Promise.all([
    editableActivityIds(user, activities.map((a) => a.id)),
    lead.convertedAt || lead.status.kind === "junk" ? { items: [], total: 0 } : findLeadMatches(user, lead, leadDefaults(lead), 25, false),
    can(user, "crm.templates") ? disabledFeatures().then((off) => (off.has("templates") ? [] : db.messageTemplate.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, channel: true } }))) : [],
    leadFields().then((fs) => fs.filter((f) => canSeeField(user, f))),
    // Other leads with the same phone (that this person can see): the same client asking again.
    lead.phoneKey ? db.lead.findMany({ where: { ...scope, phoneKey: lead.phoneKey, id: { not: lead.id } }, select: { id: true, name: true, number: true, createdAt: true, status: { select: { name: true } }, owner: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 5 }) : [],
  ]);
  const customVals = readCustom(lead.customData);
  const customRows = (section: string) => customDefs.filter((f) => f.section === section).map((f) => <Row key={f.id} label={f.label}>{f.kind === "url" && customVals[f.id] ? <a href={String(customVals[f.id])} target="_blank" rel="noreferrer" className="text-navy-900 hover:underline">{String(customVals[f.id]).replace(/^https?:\/\//, "")}</a> : showValue(f, customVals[f.id])}</Row>);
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
  const cadenceOff = (await disabledFeatures()).has("crm-cadence");
  const devName = lead.developerName || lead.project?.developer || null;
  const devLink = devName ? (await db.developer.findUnique({ where: { name: devName }, select: { id: true } }))?.id ?? null : null;
  // Campaign, CSR agent and requirement read from the source info, shown where the lead's own fields are empty.
  const read = readRequirement(lead.sourceInfo, lead.notes);
  const fmtBudget = (min: number | null, max: number | null) => (min && max && min !== max ? `${fmtPKR(min)} – ${fmtPKR(max, { prefix: false })}` : fmtPKR(max ?? min));
  const autoReq = (!lead.interest && !!read.interest) || (!lead.propertyType && !!read.propertyType) || (!lead.location && !!read.location) || (!lead.sizeWanted && !!read.size) || (!budget && !!(read.budgetMin || read.budgetMax));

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
  // Calls made from the Calls dialer to this lead (its number in any campaign), with each agent's result and remarks.
  const { loadOutcomeSettings, outcome: callOutcome } = await import("@/lib/calls");
  await loadOutcomeSettings();
  const dialerCalls = await db.callLog.findMany({ where: { OR: [{ target: { leadId: id } }, ...(lead.phoneKey ? [{ target: { phoneKey: lead.phoneKey } }] : [])] }, orderBy: { startedAt: "desc" }, take: 150, select: { id: true, agentId: true, outcome: true, notes: true, durationSec: true, channel: true, startedAt: true, campaignId: true } });
  const callerNames = new Map((await db.user.findMany({ where: { id: { in: [...new Set(dialerCalls.map((c) => c.agentId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const campNames = new Map((await db.callCampaign.findMany({ where: { id: { in: [...new Set(dialerCalls.map((c) => c.campaignId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  const timelineItems = [
    ...activities.filter((a) => !(firstEvent && a.type === "system" && a.createdAt >= new Date(+firstEvent - 5000) && /^(Assigned to |Status: |Lead created$)/.test(a.subject))),
    ...events.map((e) => ({ id: `ev-${e.id}`, type: "event", subject: e.kind, body: e.kind === "created" ? [lead.source?.name && `Source: ${lead.source.name}`].filter(Boolean).join("") || null : null, dueAt: null, doneAt: e.kind === "created" ? new Date(+e.at - 1) : e.at, createdAt: e.kind === "created" ? new Date(+e.at - 1) : e.at,
      owner: null, createdBy: e.byName ? { name: e.byName } : null, createdById: e.byId, event: { kind: e.kind, from: e.fromName, to: e.toName } })),
    ...dialerCalls.map((c) => ({ id: `call-${c.id}`, type: c.channel === "whatsapp" ? "email" : "call",
      subject: `${c.channel === "whatsapp" ? "WhatsApp" : "Call"} (Calls team) — ${callOutcome(c.outcome)?.label ?? c.outcome}${c.durationSec ? ` · ${Math.max(1, Math.round(c.durationSec / 60))} min` : ""}${c.campaignId && campNames.get(c.campaignId) ? ` · ${campNames.get(c.campaignId)}` : ""}`,
      body: c.notes, dueAt: null, doneAt: c.startedAt, createdAt: c.startedAt, owner: { name: callerNames.get(c.agentId) ?? "Agent" }, createdBy: null, createdById: null })),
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
  const nextAct = activities.filter((a) => !a.doneAt && a.dueAt).sort((a, b) => +a.dueAt! - +b.dueAt!)[0];
  const lastContact = activities.filter((a) => a.doneAt && ["call", "meeting", "visit", "email", "whatsapp"].includes(a.type)).sort((a, b) => +b.doneAt! - +a.doneAt!)[0];
  const counts = { call: 0, meeting: 0, visit: 0, note: 0 } as Record<string, number>;
  for (const a of activities) if (a.type in counts && (a.doneAt || a.type === "note")) counts[a.type]!++;
  const ageDays = Math.max(0, Math.floor((Date.now() - +lead.createdAt) / 86_400_000));
  const leakOn = !user.isSuperAdmin && !(await disabledFeatures()).has("leak-guard");
  if (leakOn) void (await import("@/lib/leak-guard")).recordLeak(user, "view", id);
  return (
    <>
      {leakOn && <LeakWatch leadId={id} where="Lead page" />}
      <ListLink href="/crm/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Leads
      </ListLink>

      {/* Title, key facts and quick actions */}
      <Card className="mb-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-4">
          <span className={cn("flex size-14 shrink-0 items-center justify-center rounded-2xl text-lg font-semibold text-white shadow-sm", score.score >= 60 ? "bg-gradient-to-br from-red-500 to-orange-500" : score.score >= 35 ? "bg-gradient-to-br from-amber-400 to-orange-400" : "bg-gradient-to-br from-navy-700 to-navy-900")}>
            {lead.name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]">{lead.name}</h1>
              {lead.number && <span className="rounded-md bg-black/5 px-2 py-0.5 text-xs font-medium tabular-nums text-muted">#{lead.number}</span>}
              <span title={score.why.join("\n")} className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", score.score >= 60 ? "bg-red-50 text-red-700" : score.score >= 35 ? "bg-amber-50 text-amber-700" : "bg-canvas text-muted")}>{scoreLabel(score.score)} · {score.score}</span>
              {/* Broker tick: one click marks / unmarks the lead as a broker. */}
              {canEdit ? (
                <form action={toggleBroker}>
                  <input type="hidden" name="leadId" value={lead.id} /><input type="hidden" name="on" value={lead.isBroker ? "0" : "1"} />
                  <button type="submit" title={lead.isBroker ? "Marked as a broker — click to unmark" : "Mark this lead as a broker / dealer"}
                    className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset transition", lead.isBroker ? "bg-amber-100 text-amber-900 ring-amber-300" : "text-muted ring-line hover:bg-canvas hover:text-ink")}>
                    <span className={cn("grid size-3.5 place-items-center rounded-sm border text-[9px] leading-none", lead.isBroker ? "border-amber-700 bg-amber-700 text-white" : "border-current")}>{lead.isBroker ? "✓" : ""}</span> Broker
                  </button>
                </form>
              ) : lead.isBroker && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">✓ Broker</span>}
              {canEdit && !editing && <Link href={`${path}?edit=1`} scroll={false} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink" title="Edit lead" aria-label="Edit lead"><Pencil className="size-4" /></Link>}
              <LeadNav id={lead.id} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span className={cn("inline-flex items-center gap-1.5 font-medium", isJunk ? "text-red-600" : closed ? "text-emerald-700" : "text-ink")}><span className={cn("size-2 rounded-full", isJunk ? "bg-red-500" : closed ? "bg-emerald-500" : "bg-sky-500")} />{lead.status.name}</span>
              {canEdit && owners.length > 1 ? <OwnerPicker leadId={lead.id} current={lead.owner ? { id: lead.owner.id, name: lead.owner.name } : null} people={owners.map((o) => ({ id: o.id, name: o.name }))} action={assignLeadOwner} />
                : lead.owner && <span className="inline-flex items-center gap-1.5"><span className="flex size-5 items-center justify-center rounded-full bg-navy-900 text-[9px] font-semibold text-white">{lead.owner.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>{lead.owner.name}</span>}
              {lead.source && <span>via <b className="font-medium text-ink/80">{lead.source.name}</b></span>}
              <span>Created {fmtAgo(lead.createdAt)}</span>
              {lead.lastActivityAt && <span>Last touched {fmtAgo(lead.lastActivityAt)}</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {callHref && <a href={callHref} className={cn(iconBtn, "w-auto gap-1.5 px-3 text-sm font-medium text-ink")} title={pm === "mask" ? "Call" : `Call ${fmtPhone(lead.phone)}`}><Phone className="size-4 text-sky-600" /> Call</a>}
            {waLink && <a href={waLink} target="_blank" rel="noreferrer" className={cn(iconBtn, "w-auto gap-1.5 px-3 text-sm font-medium text-ink")} title="WhatsApp"><MessageCircle className="size-4 text-emerald-600" /> WhatsApp</a>}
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
            {canConvert && <LinkButton href={`${path}?convert=1`} scroll={false}><ArrowRightLeft className="size-4" /> Convert to deal</LinkButton>}
          </div>
        </div>
        {/* At a glance: what's next, when they were last contacted, how old the lead is, what's been done */}
        <div className={cn("mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4", user.isSuperAdmin ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
          <Glance label="Next step" tone={nextAct && +nextAct.dueAt! < Date.now() ? "red" : nextAct ? "ink" : "amber"}
            value={nextAct ? nextAct.subject : "Nothing planned"} sub={nextAct ? `${+nextAct.dueAt! < Date.now() ? "Overdue · " : ""}${fmtDateTime(nextAct.dueAt)}` : canEdit ? "Plan a call or meeting on the right" : undefined} />
          <Glance label="Last contact" value={lastContact ? fmtAgo(lastContact.doneAt ?? lastContact.createdAt) : "Never"} sub={lastContact ? lastContact.subject : "No call, message or meeting yet"} tone={lastContact ? "ink" : "red"} />
          {/* Lead age: Super Admin only (owner's rule, Dec 2026). */}
          {user.isSuperAdmin && <Glance label="Lead age" value={`${ageDays} day${ageDays === 1 ? "" : "s"}`} sub={`Since ${fmtDate(lead.createdAt)}`} />}
          <Glance label="Activity" value={`${counts.call} call${counts.call === 1 ? "" : "s"}`} sub={`${counts.meeting} meeting${counts.meeting === 1 ? "" : "s"} · ${counts.visit} visit${counts.visit === 1 ? "" : "s"} · ${counts.note} note${counts.note === 1 ? "" : "s"}`} />
        </div>
        {dupes.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <b className="font-medium">Same phone in {dupes.length} other lead{dupes.length === 1 ? "" : "s"}:</b>{" "}
            {dupes.map((d, i) => <span key={d.id}>{i > 0 && " · "}<Link href={`/crm/leads/${d.id}`} className="underline">{d.name}{d.number ? ` #${d.number}` : ""}</Link> <span className="text-amber-800/80">({d.status.name}{d.owner ? `, ${d.owner.name}` : ""})</span></span>)}
          </div>
        )}
      </Card>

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
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <StageBar
                size="lg"
                steps={statuses.filter((s) => s.systemKey !== "onhold" || s.id === lead.statusId).map((s) => ({ id: s.id, name: s.name, color: s.color, systemKey: s.systemKey, locked: s.systemKey === "onhold" }))}
                currentId={isJunk ? "" : lead.statusId}
                action={setLeadStatus}
                hidden={{ leadId: id }}
                disabled={!canEdit}
              />
            </div>
            {(canConvert || closedStages.length > 0) && (
              <details key={lead.statusId} className="group relative shrink-0 sm:ml-0">
                <summary className={cn("flex h-11 cursor-pointer justify-center sm:h-[60px] list-none items-center gap-1.5 rounded-xl px-4 text-[13px] font-medium transition [&::-webkit-details-marker]:hidden",
                  isJunk ? "bg-red-500 text-white" : "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100", !canEdit && !canConvert && "pointer-events-none opacity-70")}>
                  {isJunk ? lead.status.name : "Close lead"}
                  <ChevronDown className="size-4 transition group-open:rotate-180" />
                </summary>
                <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-line bg-surface p-1.5 shadow-xl">
                  {canConvert && (
                    <Link href={`${path}?convert=1`} scroll={false} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50">
                      <span className="size-2 rounded-full bg-emerald-500" /> Complete lead (convert to deal)
                    </Link>
                  )}
                  {closedStages.length > 0 && (
                    // Close without a deal: pick the stage and WHY (required), for the lost-reason report.
                    <form action={setLeadStatus} className="p-1.5">
                      <input type="hidden" name="leadId" value={id} />
                      {canConvert && <p className="px-1.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Close without a deal</p>}
                      <div className="space-y-0.5">
                        {closedStages.map((s, i) => {
                          const on = lead.statusId === s.id;
                          return (
                            <label key={s.id} className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm has-[:checked]:bg-red-50 has-[:checked]:text-red-700", on && "font-medium")}>
                              <input type="radio" name="stepId" value={s.id} required defaultChecked={on || (i === 0 && !isJunk)} disabled={!canEdit} className="accent-red-600" /> {s.name}{on && " (now)"}
                            </label>
                          );
                        })}
                      </div>
                      <label className="mt-2 block px-1.5 text-xs font-medium">Why? <span className="text-red-600">*</span>
                        <select name="reason" required defaultValue={lead.closeReason ?? ""} disabled={!canEdit} className="input mt-1 h-9 w-full text-sm"><option value="">Choose the reason…</option>{lostReasonList.map((r) => <option key={r} value={r}>{r}</option>)}</select></label>
                      <textarea name="note" rows={2} maxLength={1000} placeholder="Details (optional)" disabled={!canEdit} className="input mx-1.5 mt-1.5 w-[calc(100%-0.75rem)] text-sm" />
                      <button disabled={!canEdit} className="mx-1.5 mt-1.5 h-9 w-[calc(100%-0.75rem)] rounded-lg bg-red-600 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">Close lead</button>
                    </form>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
        {isJunk && canEdit && <p className="mt-2 text-sm text-red-700">Closed as “{lead.status.name}”{lead.closeReason ? <> · reason: <b>{lead.closeReason}</b></> : null}. Click a stage above to reopen it.</p>}
      </div>

      <LeadJourney createdAt={lead.createdAt} events={events} activities={activities} />
      {await (async () => {
        // Contact process (Settings → CRM → Contact process): open leads from the last 30 days, or any lead already in it.
        if ((await disabledFeatures()).has("crm-contact-process")) return null;
        const { processState } = await import("@/lib/lead-process");
        const st = await processState(lead.id, lead.createdAt);
        const recent = lead.status.kind === "open" && !closed && Date.now() - +lead.createdAt < 30 * 86_400_000;
        if (!st.proc.on || (!recent && !st.tries.length && !st.ended) || (st.ended && Date.now() - +st.ended.at > 3 * 86_400_000)) return null;
        const { fillMessage } = await import("@/lib/lead-process-shared");
        const msg = st.step?.message ? fillMessage(st.step.message, { name: lead.name, agent: lead.owner?.name ?? user.name }) : "";
        const wa = waLink && msg && pm === "full" ? `${waLink}?text=${encodeURIComponent(msg)}` : waLink;
        const { logProcessStep, skipProcess } = await import("../../process-actions");
        return <ContactProcessCard leadId={lead.id} steps={st.proc.steps} outcomes={st.proc.outcomes} index={st.index} dueAt={st.dueAt ? st.dueAt.toISOString() : null}
          tries={st.tries.map((t) => ({ ...t, at: t.at.toISOString() }))} ended={st.ended ? { at: st.ended.at.toISOString(), why: st.ended.why } : null}
          message={msg} waHref={wa} telHref={callHref} action={logProcessStep} skip={skipProcess} canAct={can(user, "crm.activities", "create") && !closed} />;
      })()}
      {lead.status.kind === "open" && !activities.some((x) => x.type !== "system" && !x.doneAt && x.dueAt) && can(user, "crm.activities", "create") && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <CalendarClock className="size-4" /> <b>Nothing planned</b> for this lead — it won&apos;t show in anyone&apos;s Today or Overdue list.
          <span className="ml-auto flex flex-wrap gap-1.5">
            {([[1, "Call tomorrow"], [3, "In 3 days"], [7, "In a week"]] as const).map(([n, l]) => (
              <form key={n} action={planNextCall}><input type="hidden" name="leadId" value={lead.id} /><input type="hidden" name="next" value={n} /><button className="h-8 rounded-lg border border-amber-300 bg-white px-3 text-xs font-medium hover:bg-amber-100">{l}</button></form>
            ))}
          </span>
        </div>
      )}

      <nav className="mb-5 flex flex-wrap gap-1">
        {tabLink("general", "General")}
        {tabLink("units", "Matching units", matches.total)}
        {tabLink("deals", "Deals & contact", lead.deals.length + (lead.contact ? 1 : 0))}
      </nav>

      {tab === "general" && (
        <div className={cn("grid grid-cols-1 items-start gap-6", editing ? "xl:grid-cols-[minmax(0,500px)_1fr]" : "xl:grid-cols-[minmax(0,380px)_1fr]")}>
          <Card className="p-5 xl:sticky xl:top-6">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider">Lead information</h2>
              {canEdit && (editing
                ? <Link href={path} scroll={false} className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted hover:bg-canvas hover:text-ink">Cancel</Link>
                : <Link href={`${path}?edit=1`} scroll={false} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink/80 hover:bg-canvas hover:text-ink"><Pencil className="size-3" /> Edit</Link>)}
              {!editing && <LeadLayoutMenu order={leadLayout.order} hidden={leadLayout.hidden} from={leadLayout.from} path={path} superAdmin={user.isSuperAdmin} />}
            </div>
            {editing ? (
              <LeadForm canConfigure={can(user, "settings.company", "edit")} custom={await customInputs(user, lead.customData)} lead={formLead} locked={{ phone: pm !== "full", email: em !== "full", budget: bm !== "full" }} sources={sources} projects={projects} units={editing ? await unitOptions(user) : []} owners={owners} developers={await (await import("@/lib/inventory")).developerNames()} {...await (await import("@/lib/lead-pick-lists")).leadPickLists()} currentUserId={user.id} cancelHref={path} />
            ) : (
              <div className="space-y-5">
                {(() => {
                  // Blocks in the order of this person's layout (Layout menu), hidden ones left out.
                  const blocks: Record<LeadBlock, React.ReactNode> = {
                    score: (
                <div className="rounded-xl bg-canvas/70 p-3">
                  <div className="mb-1.5 flex items-center justify-between text-xs"><span className="font-semibold uppercase tracking-wider text-muted">Lead score</span><span className="font-semibold tabular-nums">{scoreLabel(score.score)} · {score.score}/100</span></div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-black/5"><div className={cn("h-full rounded-full", score.score >= 60 ? "bg-red-500" : score.score >= 35 ? "bg-amber-400" : "bg-slate-400")} style={{ width: `${score.score}%` }} /></div>
                  {score.why.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{score.why.map((w) => <span key={w} className={cn("rounded px-1.5 py-0.5 text-[11px]", w.startsWith("-") ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800")}>{w}</span>)}</div>}
                  {score.tips.length > 0 && <p className="mt-1.5 text-[11px] text-muted"><b className="font-medium text-ink">To make it hotter:</b> {score.tips.join(" · ")}</p>}
                </div>
                    ),
                    followup: !cadenceOff && lead.status.kind === "open" && can(user, "crm.activities", "create") && (
                  <ActionForm action={startFollowUpPlan} review={false} className="rounded-xl border border-line bg-surface p-3">
                    <input type="hidden" name="leadId" value={lead.id} />
                    <div className="mb-2 flex items-center gap-2"><span className="grid size-6 place-items-center rounded-md bg-navy-900/[0.07] text-navy-900"><CalendarClock className="size-3.5" /></span><span className="text-xs font-semibold uppercase tracking-wider text-muted">Follow-up plan</span></div>
                    <div className="grid gap-1.5">
                      {CADENCES.map(([k, l, days]) => (
                        <label key={k} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line px-2.5 py-2 hover:bg-canvas has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.04]">
                          <input type="radio" name="plan" value={k} defaultChecked={k === "standard"} className="accent-navy-900" />
                          <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{l.split(":")[0]}</span><span className="mt-0.5 flex flex-wrap gap-1">{days.map((d) => <span key={d} className="rounded bg-canvas px-1.5 text-[11px] tabular-nums text-muted">{d === 0 ? "Today" : `Day ${d}`}</span>)}</span></span>
                          <span className="shrink-0 text-xs text-muted">{days.length} calls</span>
                        </label>
                      ))}
                    </div>
                    <div className="mt-2.5 [&_button]:w-full"><SubmitButton variant="secondary" pendingText="Scheduling…">Schedule follow-ups</SubmitButton></div>
                  </ActionForm>
                ),
                    contact: (
                <Section title="Contact">
                  <Row label="Client name">{lead.name}</Row>
                  <Row label="Phone">{phoneItems.length > 0 && <ContactValues items={phoneItems} copy={pm === "full"} />}</Row>
                  <Row label="E-mail">{emailItems.length > 0 && <ContactValues items={emailItems} copy={em === "full"} />}</Row>
                  {customRows("lead")}
                </Section>
                    ),
                    source: (
                <Section title="Where it came from">
                  <Row label="Source">{lead.source?.name && <span className="inline-flex rounded-md bg-navy-900/5 px-2 py-0.5 text-xs font-semibold text-navy-900">{lead.source.name}</span>}</Row>
                  {(lead.campaign || read.cc?.campaign) && <Row label="Campaign">{lead.campaign || read.cc?.campaign}</Row>}
                  {(lead.csrAgent || read.cc?.agent) && <Row label="CSR agent">{lead.csrAgent || read.cc?.agent}</Row>}
                  {/* Source info exactly as saved — never shortened or rewritten. */}
                  <Row label="Source info">{lead.sourceInfo && <span className="whitespace-pre-line">{lead.sourceInfo}</span>}</Row>
                  {customRows("source")}
                </Section>
                    ),
                    requirement: (
                <section>
                  <h3 className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted">Requirement{autoReq && <span className="normal-case tracking-normal text-[10px] font-normal text-muted" title="Read from the source info / remarks; edit the lead to change">✨ read from remarks</span>}</h3>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      ["Looking to", [INTERESTS.find((i) => i.value === (lead.interest || read.interest))?.label, lead.propertyType || read.propertyType].filter(Boolean).join(" · ")],
                      ["Location", lead.location || read.location],
                      ["Size", lead.sizeWanted || read.size],
                      ...(bm !== "hidden" ? [["Budget", budget || (read.budgetMin || read.budgetMax ? fmtBudget(read.budgetMin, read.budgetMax) : null)] as [string, string | null]] : []),
                    ] as [string, string | null | undefined][]).map(([k, v]) => (
                      <div key={k} className={cn("rounded-lg border px-3 py-2", v ? "border-line bg-surface" : "border-dashed border-line/70")}>
                        <div className="text-[11px] text-muted">{k}</div>
                        <div className={cn("text-sm font-medium", !v && "text-muted/40")}>{v || "—"}</div>
                      </div>
                    ))}
                  </div>
                  <dl className="mt-1 divide-y divide-line/60">
                    {(lead.developerName || lead.project?.developer) && <Row label="Developer">{(() => { const d = lead.developerName || lead.project?.developer; return devLink ? <Link href={`/inventory/developers/${devLink}`} className="text-navy-900 hover:underline">{d}</Link> : d; })()}</Row>}
                    {(lead.project || lead.projectName) && <Row label="Project">{lead.project ? <Link href={`/inventory/projects/${lead.project.id}`} className="text-navy-900 hover:underline">{lead.project.name}</Link> : lead.projectName}</Row>}
                    {lead.unit && <Row label="Property"><Link href={`/inventory/units/${lead.unit.id}`} className="text-navy-900 hover:underline">{unitLabel(lead.unit)}</Link></Row>}
                    {customRows("requirement")}
                  </dl>
                </section>
                    ),
                    more: (
                <Section title="More">
                  {customRows("more")}
                  <Row label="Responsible">{canEdit && owners.length > 1 ? <OwnerPicker leadId={lead.id} current={lead.owner ? { id: lead.owner.id, name: lead.owner.name } : null} people={owners.map((o) => ({ id: o.id, name: o.name }))} action={assignLeadOwner} /> : lead.owner?.name}</Row>
                  <Row label="Branch">{lead.owner ? (lead.owner.branch?.name ? <>{lead.owner.branch.name} <span className="text-xs text-muted">· {lead.owner.name}&apos;s branch</span></> : <span className="text-muted">— <span className="text-xs">({lead.owner.name} has no branch)</span></span>) : lead.branch?.name}</Row>
                  <Row label="Created">{`${fmtDateTime(lead.createdAt)}${lead.createdBy ? ` · ${lead.createdBy.name}` : ""}`}</Row>
                  <Row label="Modified">{fmtDateTime(lead.updatedAt)}</Row>
                  {lead.notes && <Row label="Notes"><span className="whitespace-pre-line">{lead.notes}</span></Row>}
                </Section>
                    ),
                  };
                  return leadLayout.order.filter((k) => !leadLayout.hidden.includes(k)).map((k) => <Fragment key={k}>{blocks[k]}</Fragment>);
                })()}
                {user.isSuperAdmin && <Link href="/settings/crm/lead-fields" className="block text-xs text-muted hover:text-ink">+ Add your own fields (Settings → Lead fields)</Link>}
              </div>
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

      {tab === "units" && (lead.convertedAt || lead.status.kind === "junk" ? (
        <Card><EmptyState title="Not looking any more" description="This lead is closed, so no matching units are shown." /></Card>
      ) : (
        <MatchingUnits user={user} path={path} budgetVisible={bm !== "hidden"} phone={pm === "full" ? lead.phone : null} canShare={!(await disabledFeatures()).has("inv-share")}
          lead={{ name: lead.name, interest: lead.interest, propertyType: lead.propertyType, location: lead.location, budgetMin: lead.budgetMin, budgetMax: lead.budgetMax, projectId: lead.projectId, notes: lead.notes, sourceInfo: lead.sourceInfo }}
          sp={{ mk: sp.mk, mp: sp.mp, mt: sp.mt, ma: sp.ma, mb: sp.mb, mmin: sp.mmin, mmax: sp.mmax, mnb: sp.mnb, mq: sp.mq, ms: sp.ms }} />
      ))}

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
        <Drawer title="Convert to deal" closeHref={path} width="max-w-2xl">
          <p className="mb-4 text-sm text-muted">
            Only committed clients become deals: a token is paid, the deal is finalizing, the down payment is due, or it&apos;s closed. A contact is made for {lead.name} (or the one with the same phone is linked), the lead is marked converted and its history carries over.
          </p>
          <ActionForm action={convertLead} className="space-y-4">
            <input type="hidden" name="leadId" value={id} />
            <Field label="Deal title">
              <input name="title" defaultValue={[lead.project?.name ?? lead.projectName ?? lead.propertyType, lead.location].filter(Boolean).join(" — ") || lead.name} className="input" />
            </Field>
            <DealStageFields pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, isDefault: p.isDefault, stages: p.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind })) }))} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Deal value">
                <input name="value" required defaultValue={lead.budgetMax ?? lead.budgetMin ?? ""} placeholder="e.g. 2.5 cr" className="input" />
              </Field>
              <Field label="Commission %">
                <input name="commissionPct" inputMode="decimal" placeholder="e.g. 2" className="input" />
              </Field>
            </div>
            <Field label="Unit from Inventory" hint="Optional: links the unit (booked on a token, sold when closed). Or just type the unit below.">
              <select name="unitId" defaultValue={lead.unit && !lead.unit.activeDealId ? lead.unit.id : ""} className="input">
                <option value="">Not in Inventory</option>
                {lead.unit && !lead.unit.activeDealId && <option value={lead.unit.id}>{unitLabel(lead.unit)}{lead.unit.price ? ` · ${fmtPKR(lead.unit.price)}` : ""} (enquired about)</option>}
                {matches.items.map((m) => m.unit).filter((u) => u.id !== lead.unitId && !u.activeDealId).slice(0, 25).map((u) => (
                  <option key={u.id} value={u.id}>{unitLabel(u)} · {u.type}{u.price ? ` · ${fmtPKR(u.price)}` : ""}</option>
                ))}
              </select>
            </Field>
            <CommissionFields d={{ projectName: lead.project?.name ?? lead.projectName, community: lead.location }} />
            <Field label="Notes"><textarea name="notes" rows={2} className="input" /></Field>
            <SubmitButton pendingText="Saving…">Save deal</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const empty = children === null || children === undefined || children === "" || children === false;
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-3 py-1.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cn("min-w-0 break-words text-sm", empty && "text-muted/40")}>{empty ? "—" : children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
      <dl className="divide-y divide-line/60">{children}</dl>
    </section>
  );
}

function Glance({ label, value, sub, tone = "ink" }: { label: string; value: string; sub?: string; tone?: "ink" | "red" | "amber" }) {
  return (
    <div className="min-w-0 rounded-xl bg-canvas/70 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={cn("truncate text-sm font-semibold", tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-700" : "text-ink")}>{value}</p>
      {sub && <p className="truncate text-xs text-muted">{sub}</p>}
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

function ContactValues({ items, copy = false }: { items: { type: string; href: string; text: string }[]; copy?: boolean }) {
  return (
    <ul className="space-y-1">
      {items.map((i) => (
        <li key={i.href} className="flex items-center justify-between gap-2">
          <a href={i.href} className="min-w-0 truncate font-medium text-navy-900 hover:underline">{i.text}</a>
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted">{i.type}{copy && <CopyIcon text={i.text} label={`Copy ${i.text}`} />}</span>
        </li>
      ))}
    </ul>
  );
}
