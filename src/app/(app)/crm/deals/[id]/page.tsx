import Link from "@/components/link";
import { ListLink } from "@/components/list-memory";
import { fmtPhone, telHref } from "@/lib/crm-shared";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageCircle, Pencil, Phone, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission, scopeFor, scopeMatcher, scopeWhere } from "@/lib/permissions";
import { ReleaseCommission } from "@/components/crm/release-commission";
import { markCommission } from "../../commissions/actions";
import { TIMELINE_INCLUDE, assignableUsers, editableActivityIds, fmtPKR } from "@/lib/crm";
import { fmtDate } from "@/lib/utils";
import { unitStatus, unitWhere } from "@/lib/inventory";
import { fileUrl } from "@/lib/files";
import { DealProperty } from "./deal-property";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Drawer, Field, LinkButton } from "@/components/ui";
import { InfoList, StageBar, StatusPill } from "@/components/crm/bits";
import { Composer } from "@/components/crm/composer";
import { Timeline } from "@/components/crm/timeline";
import { DealForm } from "../deal-form";
import { dealTypes } from "@/lib/deal-types";
import { dealProjectOptions } from "@/lib/deal-projects";
import { changeDealCloseDate, decideDealCloseDate, deleteDeal, setDealStage } from "../actions";
import { format } from "date-fns";
import { cancelDeal, dealBackToLead, moveRetiredDeals } from "../extra-actions";
import { DealDocsCard, DealMoneyCard } from "@/components/crm/deal-extras";
import { DealHandoverCard, DealHealthCard, DealPapersCard, DealSplitCard } from "@/components/crm/deal-plus";
import { dealHealth } from "@/lib/deal-health";
import { ConfirmButton } from "@/components/confirm-button";
import { APP_URL } from "@/lib/notify";
import { disabledFeatures } from "@/lib/features";
import { fieldAccess } from "@/lib/field-rules";

export const metadata = { title: "Deal" };

export default async function DealPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; lost?: string; cancel?: string; money?: string; closeDate?: string }> }) {
  const user = await requirePermission("crm.deals");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const scope = (await scopeWhere(user, "crm.deals"))!;
  const deal = await db.deal.findFirst({
    where: { id, ...scope },
    include: {
      stage: true, pipeline: { include: { stages: { where: { retired: false }, orderBy: { sortOrder: "asc" } } } }, contact: true, documents: { orderBy: { createdAt: "desc" } }, lead: true, owner: true, branch: true, source: true,
      units: { include: { unit: { include: { project: true, block: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } } } } },
      paymentPlan: { include: { items: true } },
      splits: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!deal) notFound();

  const path = `/crm/deals/${id}`;
  const canEdit = can(user, "crm.deals", "edit") && (await scopeMatcher(user, "crm.deals", "edit"))(deal);
  const canDelete = can(user, "crm.deals", "delete") && (await scopeMatcher(user, "crm.deals", "delete"))(deal);
  const openStages = deal.pipeline.stages.filter((s) => s.kind === "open");
  const won = deal.pipeline.stages.find((s) => s.kind === "won");
  const lost = deal.pipeline.stages.find((s) => s.kind === "lost");
  const closed = deal.stage.kind !== "open";
  // Closing-date requests: only a Super Admin changes a closed deal's date; others ask (owner, Dec 2026).
  const dateReq = deal.stage.kind === "won" ? await db.dealDateRequest.findFirst({ where: { dealId: id, status: "pending" }, orderBy: { createdAt: "desc" } }) : null;

  // The client's other business with us, so the deal page shows the whole relationship.
  const leadScope = await scopeWhere(user, "crm.leads");
  const [otherDeals, clientLeads] = deal.contactId
    ? await Promise.all([
        db.deal.findMany({ where: { contactId: deal.contactId, NOT: { id }, ...scope }, include: { stage: true }, orderBy: { createdAt: "desc" }, take: 6 }),
        leadScope ? db.lead.findMany({ where: { contactId: deal.contactId, ...leadScope }, include: { status: true }, orderBy: { createdAt: "desc" }, take: 6 }) : [],
      ])
    : [[], []];

  const [activities, actOwners] = await Promise.all([
    db.activity.findMany({
      where: { OR: [{ dealId: id }, ...(deal.leadId ? [{ leadId: deal.leadId }] : [])] },
      include: { ...TIMELINE_INCLUDE, lead: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    assignableUsers(user, "crm.activities"),
  ]);
  const editableIds = await editableActivityIds(user, activities.map((a) => a.id));
  const items = activities.map((a) => ({ ...a, context: a.lead && !a.dealId ? { label: "from lead", href: `/crm/leads/${a.lead.id}` } : null }));

  const editData = sp.edit && canEdit
    ? await Promise.all([
        // The deal's own client always in the list, so saving never drops it.
        db.contact.findMany({ where: (await scopeWhere(user, "crm.contacts")) ?? { id: "" }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" }, take: 3000 })
          .then((list) => (deal.contact && !list.some((c) => c.id === deal.contact!.id) ? [{ id: deal.contact.id, name: deal.contact.name, phone: deal.contact.phone }, ...list] : list)),
        db.leadSource.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
        assignableUsers(user, "crm.deals"),
        dealTypes(),
        dealProjectOptions(),
      ])
    : null;
  const unitScope = canEdit ? await unitWhere(user, "view") : null;
  const linkable = unitScope
    ? await db.unit.findMany({
        where: { AND: [unitScope, { status: { in: ["available", "hold"] }, activeDealId: null, deals: { none: { dealId: id } } }] },
        include: { project: true, block: true },
        orderBy: [{ project: { name: "asc" } }, { unitNo: "asc" }],
        take: 400,
      })
    : [];
  const showValue = (await fieldAccess(user))["deal.value"] !== "hidden";
  const commission = showValue ? deal.commissionAmount ?? (deal.value && deal.commissionPct ? (deal.value * deal.commissionPct) / 100 : null) : null;
  const pctTxt = (n: number | null) => (n == null ? null : `${n}%`);
  // Commission status and release (managers who see all deals; releasing also needs Finance access).
  const manager = (user.isSuperAdmin || scopeFor(user, "crm.deals", "edit") === "all") && deal.stage.kind === "won";
  const canRelease = manager && (user.isSuperAdmin || can(user, "finance", "create"));
  const holders = canRelease && !deal.agentPaidAt ? await db.finAccount.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const share = commission != null ? Math.round((commission * (deal.agentSharePct ?? 100)) / 100) : null;
  const cState = deal.agentPaidAt ? "paid" : deal.commissionReceivedAt ? "received" : "pending";
  const wa = deal.contact?.phoneKey?.replace(/^0/, "92");
  const off = await disabledFeatures();
  const health = off.has("crm-dealhealth") ? null : dealHealth(deal);
  const splitPeople = !off.has("crm-dealsplit") && canEdit && showValue ? await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const refundHolders = (sp.cancel || sp.lost) && can(user, "finance", "create") ? await db.finAccount.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];

  return (
    <>
      <ListLink href={`/crm/deals?pipeline=${deal.pipelineId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> {deal.pipeline.name} pipeline
      </ListLink>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]">{deal.title}</h1>
            <StatusPill name={deal.stage.name} colorName={deal.stage.color} />
          </div>
          {showValue && <p className="mt-1 text-2xl font-semibold text-navy-900">{fmtPKR(deal.value)}</p>}
        </div>
        <div className="flex gap-2">
          {canEdit && (
            <LinkButton href={`${path}?edit=1`} variant="secondary" scroll={false}>
              <Pencil className="size-4" /> Edit
            </LinkButton>
          )}
          {canEdit && !closed && won && (
            <form action={setDealStage}>
              <input type="hidden" name="dealId" value={id} />
              <button name="stepId" value={won.id} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 text-sm font-medium text-white hover:bg-emerald-700">
                <ThumbsUp className="size-4" /> Close deal
              </button>
            </form>
          )}
          {canEdit && !closed && lost && (
            <LinkButton href={`${path}?cancel=1`} variant="danger" scroll={false}>
              <ThumbsDown className="size-4" /> Cancel deal
            </LinkButton>
          )}
        </div>
      </div>

      {closed ? (
        <form action={setDealStage} className={`mb-6 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${deal.stage.kind === "won" ? "border-emerald-100 bg-emerald-50 text-emerald-800" : "border-red-100 bg-red-50 text-red-700"}`}>
          <input type="hidden" name="dealId" value={id} />
          {deal.stage.kind === "won" ? "Deal closed" : `Deal cancelled${deal.lostReason ? `: ${deal.lostReason}` : ""}`} on {fmtDate(deal.closedAt)}.
          {canEdit && deal.stage.kind === "won" && <Link href={`${path}?closeDate=1`} scroll={false} className="font-medium underline">{user.isSuperAdmin ? "Change date" : "Ask to change date"}</Link>}
          {canEdit && openStages[0] && <button name="stepId" value={openStages.at(-1)!.id} className="font-medium underline">Reopen</button>}
          {canEdit && deal.stage.kind === "won" && lost && can(user, "crm.deals", "reopen") && <Link href={`${path}?cancel=1`} scroll={false} className="ml-auto text-xs text-red-700 hover:underline">Cancel this deal</Link>}
        </form>
      ) : null}
      {dateReq && (
        <div className="-mt-4 mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <span className="min-w-0 flex-1">
            <b>{dateReq.byName}</b> asked to change the closing date <b>{fmtDate(dateReq.fromDate)} → {fmtDate(dateReq.toDate)}</b>
            {dateReq.reason ? <> · “{dateReq.reason}”</> : null}
            {!user.isSuperAdmin && <span className="block text-xs text-amber-800/80">Waiting for the Super Admin to approve.</span>}
          </span>
          {user.isSuperAdmin && (
            <ActionForm action={decideDealCloseDate} className="flex flex-wrap items-center gap-2" successHref={path}>
              <input type="hidden" name="requestId" value={dateReq.id} />
              <input name="note" placeholder="Note (optional)" className="input h-8 w-44 text-xs" />
              <button name="decision" value="approve" className="h-8 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700">Approve</button>
              <button name="decision" value="reject" className="h-8 rounded-md border border-amber-300 px-3 text-xs font-medium hover:bg-amber-100">Reject</button>
            </ActionForm>
          )}
        </div>
      )}
      {closed ? null : deal.stage.retired ? (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex-1">This deal is still in <b>{deal.stage.name}</b>, an old stage from before deals were for committed clients only. Has the client paid a token?</span>
          {canEdit && <form action={moveRetiredDeals}><input type="hidden" name="dealId" value={id} /><button className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">Yes, move to {openStages[0]?.name ?? "Token"}</button></form>}
          {canDelete && <form action={dealBackToLead}><input type="hidden" name="dealId" value={id} /><input type="hidden" name="from" value="deal" /><ConfirmButton message="Remove this deal and reopen its lead? The history stays on the lead." className="rounded-md border border-amber-300 px-3 py-1.5 text-xs font-medium hover:bg-amber-100">No, back to lead</ConfirmButton></form>}
        </div>
      ) : (
        <div className="mb-6">
          <StageBar steps={openStages} currentId={deal.stageId} action={setDealStage} hidden={{ dealId: id }} disabled={!canEdit} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-4">
          {deal.contact && (
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-medium">Client</h2>
              <Link href={`/crm/contacts/${deal.contact.id}`} className="font-medium hover:underline">{deal.contact.name}</Link>
              <div className="mt-2 flex flex-wrap gap-2">
                {deal.contact.phone && (
                  <a href={telHref(deal.contact.phone)} className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-sm hover:bg-canvas">
                    <Phone className="size-3.5" /> {fmtPhone(deal.contact.phone)}
                  </a>
                )}
                {wa && (
                  <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-sm text-emerald-700 hover:bg-emerald-50">
                    <MessageCircle className="size-3.5" /> WhatsApp
                  </a>
                )}
              </div>
              {(otherDeals.length > 0 || clientLeads.length > 0) && (
                <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
                  <p className="text-xs font-medium text-muted">Also with this client</p>
                  {otherDeals.map((d) => (
                    <Link key={d.id} href={`/crm/deals/${d.id}`} className="flex items-center gap-2 hover:underline">
                      <span className="min-w-0 flex-1 truncate">Deal: {d.title}</span>
                      <StatusPill name={d.stage.name} colorName={d.stage.color} />
                    </Link>
                  ))}
                  {clientLeads.map((l) => (
                    <Link key={l.id} href={`/crm/leads/${l.id}`} className="flex items-center gap-2 hover:underline">
                      <span className="min-w-0 flex-1 truncate">Lead #{l.number ?? "—"}{l.id === deal.leadId ? " (this deal's lead)" : ""}</span>
                      <StatusPill name={l.status.name} colorName={l.status.color} />
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}
          <Card className="p-5">
            <h2 className="mb-2 text-sm font-medium">Details</h2>
            <InfoList
              rows={[
                ["Type", deal.dealType],
                ["Responsible", deal.owner?.name],
                ["Branch", deal.branch?.name],
                ["Expected close", fmtDate(deal.expectedClose)],
                ["Probability", `${deal.stage.probability}%`],
                ["Closed", deal.closedAt && deal.stage.kind === "won" ? fmtDate(deal.closedAt) : null],
                ["Source", deal.source?.name],
                ["From lead", deal.lead ? <Link key="l" href={`/crm/leads/${deal.lead.id}`} className="hover:underline">{deal.lead.name}</Link> : null],
                ["Created", fmtDate(deal.createdAt)],
              ]}
            />
            {deal.notes && <p className="mt-3 whitespace-pre-line rounded-md bg-canvas p-3 text-sm">{deal.notes}</p>}
          </Card>
          <DealMoneyCard deal={deal} canEdit={canEdit} clientPage={!off.has("crm-dealclient")} showValue={showValue} editing={!!sp.money} appUrl={APP_URL()}
            plan={deal.paymentPlan && { total: deal.paymentPlan.total, paid: deal.paymentPlan.items.reduce((s, i) => s + i.paidAmount, 0), overdue: deal.paymentPlan.items.filter((i) => i.paidAmount < i.amount && i.dueDate < new Date(new Date().setHours(0, 0, 0, 0))).length }} />
          {health && <DealHealthCard health={health} />}
          {!off.has("crm-dealhandover") && deal.stage.kind === "won" && <DealHandoverCard dealId={id} handover={deal.handover} canEdit={canEdit} />}
          {!off.has("crm-dealsplit") && showValue && <DealSplitCard dealId={id} splits={deal.splits} commission={commission} people={splitPeople} canEdit={canEdit} />}
          {!off.has("crm-dealpapers") && <DealPapersCard dealId={id} />}
          {!off.has("crm-dealdocs") && <DealDocsCard dealId={id} pipelineName={deal.pipeline.name} docs={deal.documents} canEdit={canEdit} />}
          <Card className="p-5">
            <h2 className="mb-2 text-sm font-medium">Commission form</h2>
            <InfoList
              rows={[
                ["Unit no.", deal.unitNo],
                ["Community", deal.community],
                ["Project", deal.projectName],
                ["Developer", deal.developer],
                ["Deal value", showValue && deal.value ? fmtPKR(deal.value) : null],
                ["Commission", showValue && (commission || deal.commissionPct) ? [deal.commissionPct ? `${deal.commissionPct}%` : null, commission ? fmtPKR(commission) : null].filter(Boolean).join(" · ") : null],
                ["Agent share", showValue ? [pctTxt(deal.agentSharePct), commission && deal.agentSharePct != null ? fmtPKR((commission * deal.agentSharePct) / 100) : null].filter(Boolean).join(" · ") || null : null],
                ["Company share", showValue ? [pctTxt(deal.companySharePct), commission && deal.companySharePct != null ? fmtPKR((commission * deal.companySharePct) / 100) : null].filter(Boolean).join(" · ") || null : null],
                ["Other agents", showValue ? deal.otherAgents : null],
                ["Payment structure", [deal.downPaymentPct != null ? `${deal.downPaymentPct}% down` : null, deal.installmentPlan, deal.handoverPct != null ? `${deal.handoverPct}% on handover` : null].filter(Boolean).join(" · ") || null],
              ]}
            />
            {canEdit && <Link href={`${path}?edit=1`} scroll={false} className="mt-3 inline-block text-xs font-medium text-navy-900 hover:underline dark:text-ink">Edit commission form</Link>}
            {deal.stage.kind === "won" && showValue && commission != null && (
              <div className="mt-4 border-t border-line pt-3">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Commission status</h3>
                <ol className="mb-3 space-y-1.5 text-sm">
                  <li className="flex items-center gap-2"><span className="size-2 rounded-full bg-emerald-500" /> Deal closed {deal.closedAt ? fmtDate(deal.closedAt) : ""} · commission {fmtPKR(commission)}</li>
                  <li className="flex items-center gap-2"><span className={`size-2 rounded-full ${deal.commissionReceivedAt ? "bg-emerald-500" : "bg-line"}`} /> {deal.commissionReceivedAt ? `Received from developer / client ${fmtDate(deal.commissionReceivedAt)}` : "Waiting for the developer / client to pay"}
                    {manager && !deal.commissionReceivedAt && <form action={markCommission} className="ml-auto"><input type="hidden" name="id" value={id} /><input type="hidden" name="what" value="received" /><button className="rounded-md border border-line px-2 py-0.5 text-xs hover:bg-canvas">Mark received</button></form>}
                  </li>
                  <li className="flex items-center gap-2"><span className={`size-2 rounded-full ${deal.agentPaidAt ? "bg-emerald-500" : "bg-line"}`} /> {deal.agentPaidAt ? <>Released to {deal.owner?.name ?? "the agent"}: {fmtPKR(deal.agentPaidAmount)} on {fmtDate(deal.agentPaidAt)}{deal.commissionEntryId && <Link href={`/finance/entries/${deal.commissionEntryId}`} className="ml-1 text-navy-900 hover:underline">· Finance entry</Link>}</> : `Agent's share ${share != null ? fmtPKR(share) : "—"} not released yet`}
                    {manager && deal.agentPaidAt && <form action={markCommission} className="ml-auto"><input type="hidden" name="id" value={id} /><input type="hidden" name="what" value="unpaid" /><button className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-canvas">Undo</button></form>}
                  </li>
                </ol>
                {canRelease && !deal.agentPaidAt && <ReleaseCommission dealId={id} share={share} holders={holders} />}
              </div>
            )}
          </Card>
          <DealProperty
            dealId={id}
            canEdit={canEdit}
            units={deal.units.map(({ unit }) => ({ id: unit.id, label: [unit.project?.name, unit.block?.name, unit.unitNo].filter(Boolean).join(" · "), price: unit.price, status: unitStatus(unit.status), photo: unit.images[0] ? fileUrl(unit.images[0].path) : null }))}
            linkable={linkable.map((u) => ({ id: u.id, group: u.project?.name ?? "Listings", label: `${[u.block?.name, u.unitNo].filter(Boolean).join(" · ")} — ${u.type}${u.price ? ` · ${fmtPKR(u.price, { prefix: false })}` : ""}` }))}
            plan={deal.paymentPlan && { total: deal.paymentPlan.total, paid: deal.paymentPlan.items.reduce((s, i) => s + i.paidAmount, 0), overdue: deal.paymentPlan.items.filter((i) => i.paidAmount < i.amount && i.dueDate < new Date(new Date().setHours(0, 0, 0, 0))).length, next: deal.paymentPlan.items.filter((i) => i.paidAmount < i.amount).sort((a, b) => +a.dueDate - +b.dueDate)[0] ?? null }}
          />
          {canDelete && (
            <form action={deleteDeal}>
              <input type="hidden" name="id" value={id} />
              <Button variant="ghost" className="text-muted hover:text-red-600">
                <Trash2 className="size-4" /> Delete deal
              </Button>
            </form>
          )}
        </div>

        <div className="space-y-6">
          {can(user, "crm.activities", "create") && <Composer entity={{ dealId: id }} emailTo={deal.contact?.email} path={path} users={actOwners} currentUserId={user.id} />}
          <Timeline items={items} path={path} editableIds={editableIds} canDelete={can(user, "crm.activities", "delete")} myId={user.id} />
        </div>
      </div>

      {editData && (
        <Drawer title="Edit deal" closeHref={path}>
          <DealForm hideValue={!showValue} deal={showValue ? deal : { ...deal, value: null, commissionPct: null }} pipelines={[]} contacts={editData[0]} sources={editData[1]} owners={editData[2]} types={editData[3]} projects={editData[4]} superAdmin={user.isSuperAdmin} currentUserId={user.id} cancelHref={path} />
        </Drawer>
      )}

      {sp.closeDate && canEdit && deal.stage.kind === "won" && (
        <Drawer title={user.isSuperAdmin ? "Change closing date" : "Ask to change the closing date"} closeHref={path} width="max-w-md">
          <p className="mb-4 text-sm text-muted">
            Closed on <b className="text-ink">{fmtDate(deal.closedAt)}</b>.{" "}
            {user.isSuperAdmin ? "The new date is saved straight away and written on the deal's history." : "Only a Super Admin can change it: your request goes to them to approve."}
          </p>
          <ActionForm action={changeDealCloseDate} className="space-y-4" successHref={path}>
            <input type="hidden" name="dealId" value={id} />
            <Field label="New closing date"><input type="date" name="closedAt" required max={format(new Date(), "yyyy-MM-dd")} defaultValue={deal.closedAt ? format(deal.closedAt, "yyyy-MM-dd") : ""} className="input" /></Field>
            <Field label={user.isSuperAdmin ? "Reason (optional)" : "Why should it change?"}>
              <input name="reason" required={!user.isSuperAdmin} className="input" placeholder="e.g. Agreement was signed on the 20th" />
            </Field>
            <SubmitButton>{user.isSuperAdmin ? "Change date" : "Send for approval"}</SubmitButton>
          </ActionForm>
        </Drawer>
      )}

      {(sp.cancel || sp.lost) && canEdit && lost && deal.stage.kind !== "lost" && (
        <Drawer title="Cancel deal" closeHref={path} width="max-w-md">
          <p className="mb-4 text-sm text-muted">The deal moves to {lost.name} and its unit goes back to available.</p>
          <ActionForm action={cancelDeal} className="space-y-4" successHref={path}>
            <input type="hidden" name="dealId" value={id} />
            <Field label="Why was it cancelled?"><input name="reason" required autoFocus className="input" placeholder="e.g. Client couldn't arrange the down payment" /></Field>
            {showValue && <div className="grid grid-cols-2 gap-3">
              <Field label="Refund to client" hint="Empty if none"><input name="refundAmount" className="input" placeholder={deal.tokenAmount ? String(deal.tokenAmount) : "0"} /></Field>
              <Field label="Refund date"><input type="date" name="refundDate" className="input" /></Field>
            </div>}
            {showValue && refundHolders.length > 0 && (
              <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="toFinance" defaultChecked className="accent-navy-900" /> Record the refund in Finance</label>
                <select name="accountId" className="input h-9" aria-label="Paid from"><option value="">Paid from…</option>{refundHolders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
              </div>
            )}
            <SubmitButton variant="danger">Cancel deal</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}
