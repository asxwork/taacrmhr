import Link from "@/components/link";
import { dealTypes } from "@/lib/deal-types";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { startOfMonth, subDays } from "date-fns";
import { BarChart3, Download, Plus, Search, Upload } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission, scopeFor, scopeMatcher, scopeWhere } from "@/lib/permissions";
import { color, fmtPKR, getPipelines, usersInScope } from "@/lib/crm";
import { cn, fmtDate } from "@/lib/utils";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { Kanban } from "@/components/crm/kanban";
import { Pagination, StatusPill, hrefWith } from "@/components/crm/bits";
import { unitLabel } from "@/lib/inventory";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { moveDeal } from "./actions";
import { DealBulk } from "@/components/crm/deal-bulk";
import { assignableUsers } from "@/lib/crm";
import { moveRetiredDeals } from "./extra-actions";
import { fieldAccess } from "@/lib/field-rules";

export const metadata = { title: "Deals" };

const PAGE_SIZE = 50;
type SP = { pipeline?: string; q?: string; owner?: string; stage?: string; type?: string; view?: string; page?: string; new?: string; contact?: string; unit?: string; show?: string };

export default async function DealsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.deals");
  const showValue = (await fieldAccess(user))["deal.value"] !== "hidden";
  const sp = await searchParams;
  if (sp.new) redirect(hrefWith("/crm/deals/new", { pipeline: sp.pipeline, contact: sp.contact, unit: sp.unit }, {})); // old links
  // Deals are committed deals: Active = token paid / finalizing / down payment due; then Closed and Cancelled.
  // Board shows all stages; Review lists old in-progress deals from before (retired stages).
  const show = (["active", "closed", "cancelled", "board", "review"] as const).find((k) => k === sp.show) ?? "active";
  const view = show === "board" ? "board" : "list";
  const page = Math.max(1, Number(sp.page) || 1);

  const canCreate = can(user, "crm.deals", "create");
  const [pipelines, scopeOrNull, types] = await Promise.all([getPipelines(), scopeWhere(user, "crm.deals"), dealTypes()]);
  const pipeline = pipelines.find((p) => p.id === sp.pipeline) ?? pipelines.find((p) => p.isDefault) ?? pipelines[0]!;
  const keep = { pipeline: sp.pipeline, q: sp.q, owner: sp.owner, stage: sp.stage, view: sp.view, type: sp.type, show: sp.show };

  const scope = scopeOrNull!;
  const q = sp.q?.trim();
  const recentCutoff = subDays(new Date(), 30);
  const where: Prisma.DealWhereInput = {
    ...scope,
    pipelineId: pipeline.id,
    ...(q && { OR: [{ title: { contains: q } }, { contact: { name: { contains: q } } }, { contact: { phone: { contains: q } } }] }),
    ...(sp.owner && { ownerId: sp.owner }),
    ...(sp.stage && { stageId: sp.stage }),
    ...(show === "closed" && { stage: { kind: "won" } }),
    ...(show === "cancelled" && { stage: { kind: "lost" } }),
    ...(show === "active" && { stage: { kind: "open", retired: false } }),
    ...(show === "board" && { stage: { retired: false } }),
    ...(show === "review" && { stage: { retired: true } }),
    ...(sp.type && { dealType: sp.type }),
    // Board: closed deals only from the last 30 days so won/lost columns stay short.
    ...(view === "board" && { OR: [{ closedAt: null }, { closedAt: { gte: recentCutoff } }] }),
  };

  const [deals, total, owners, canEditRow, summary, wonMonth] = await Promise.all([
    db.deal.findMany({
      where,
      include: { stage: true, contact: { select: { name: true } }, owner: { select: { name: true } }, units: { take: 1, include: { unit: { select: { unitNo: true, address: true, project: { select: { name: true } }, block: { select: { name: true } } } } } } },
      orderBy: show === "closed" || show === "cancelled" ? [{ closedAt: "desc" }, { updatedAt: "desc" }] : { updatedAt: "desc" },
      skip: view === "list" ? (page - 1) * PAGE_SIZE : 0,
      take: view === "list" ? PAGE_SIZE : 500,
    }),
    db.deal.count({ where }),
    usersInScope(user, "crm.deals", "view"),
    scopeMatcher(user, "crm.deals", "edit"),
    db.deal.aggregate({ where: { ...scope, pipelineId: pipeline.id, stage: { kind: "open", retired: false } }, _sum: { value: true }, _count: true }),
    db.deal.aggregate({ where: { ...scope, pipelineId: pipeline.id, stage: { kind: "won" }, closedAt: { gte: startOfMonth(new Date()) } }, _sum: { value: true }, _count: true }),
  ]);

  const canEdit = can(user, "crm.deals", "edit");
  const weekEnd = new Date(Date.now() + 7 * 86_400_000);
  const [counts, review, dueSoon] = await Promise.all([
    db.deal.groupBy({ by: ["stageId"], where: { ...scope, pipelineId: pipeline.id }, _count: true }),
    db.deal.count({ where: { ...scope, pipelineId: pipeline.id, stage: { retired: true } } }),
    db.deal.findMany({ where: { ...scope, pipelineId: pipeline.id, downPaymentDue: { lte: weekEnd }, downPaymentPaidAt: null, stage: { kind: "open" } }, orderBy: { downPaymentDue: "asc" }, take: 8, select: { id: true, title: true, downPaymentDue: true, downPaymentAmount: true, contact: { select: { name: true } }, owner: { select: { name: true } } } }),
  ]);
  const nOf = (pred: (s: (typeof pipeline.stages)[number]) => boolean) => pipeline.stages.filter(pred).reduce((a, st) => a + (counts.find((c) => c.stageId === st.id)?._count ?? 0), 0);
  const tabs = [["active", "Active", nOf((x) => x.kind === "open")], ["closed", "Closed", nOf((x) => x.kind === "won")], ["cancelled", "Cancelled", nOf((x) => x.kind === "lost")], ["board", "Board", null]] as const;
  const today0 = new Date(new Date().setHours(0, 0, 0, 0));
  // Bulk actions (tick deals → change stage / responsible person / delete), like Leads. Not on the Review tab.
  const canAssign = can(user, "crm.deals", "assign"), canDelete = can(user, "crm.deals", "delete");
  const bulkOn = show !== "review" && (canEdit || canAssign || canDelete);
  const assignees = bulkOn && canAssign ? await assignableUsers(user, "crm.deals") : [];
  // Super Admin: closing-date changes people asked for (deal page → Ask to change date).
  const dateReqs = user.isSuperAdmin ? await db.dealDateRequest.findMany({ where: { status: "pending" }, orderBy: { createdAt: "asc" }, take: 20 }) : [];
  const dateReqDeals = dateReqs.length ? new Map((await db.deal.findMany({ where: { id: { in: dateReqs.map((r) => r.dealId) } }, select: { id: true, title: true } })).map((d) => [d.id, d.title])) : new Map<string, string>();


  return (
    <>
      <PageHeader
        title="Deals"
        actions={
          <>
            <div className="flex rounded-lg bg-black/5 p-0.5 text-sm">
              {tabs.map(([k, l, n]) => (
                <Link key={k} href={hrefWith("/crm/deals", { pipeline: sp.pipeline, q: sp.q, owner: sp.owner, type: sp.type }, k === "active" ? {} : { show: k })} className={cn("whitespace-nowrap rounded-md px-3 py-1.5", show === k ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink")}>{l}{n != null && <span className="ml-1 text-xs text-muted">{n}</span>}</Link>
              ))}
            </div>
            <LinkButton href="/crm/deals/report" variant="secondary"><BarChart3 className="size-4" /> Report</LinkButton>
            {can(user, "crm.deals", "export") && (
              <LinkButton href={hrefWith("/api/export/deals", { ...keep, pipeline: pipeline.id, view: undefined }, {})} variant="secondary" prefetch={false} title="Download CSV" aria-label="Download CSV">
                <Download className="size-4" />
              </LinkButton>
            )}
            {canCreate && (user.isSuperAdmin || scopeFor(user, "crm.deals", "create") === "all") && (
              <LinkButton href="/crm/deals/import" variant="secondary"><Upload className="size-4" /> Import Excel</LinkButton>
            )}
            {canCreate && (
              <LinkButton href={hrefWith("/crm/deals/new", { pipeline: sp.pipeline }, {})} prefetch>
                <Plus className="size-4" /> New deal
              </LinkButton>
            )}
          </>
        }
      />

      {dateReqs.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">{dateReqs.length} closing date{dateReqs.length === 1 ? "" : "s"} waiting for your approval</p>
          <ul className="mt-1 space-y-0.5">
            {dateReqs.map((r) => (
              <li key={r.id}><Link href={`/crm/deals/${r.dealId}`} className="hover:underline"><b className="font-medium">{dateReqDeals.get(r.dealId) ?? "Deal"}</b> · {r.byName}: {fmtDate(r.fromDate)} → {fmtDate(r.toDate)}{r.reason ? ` · ${r.reason}` : ""}</Link></li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-4">
        {pipelines.length > 1 && (
          <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
            {pipelines.map((p) => (
              <Link
                key={p.id}
                href={hrefWith("/crm/deals", { view: sp.view }, { pipeline: p.id })}
                className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", p.id === pipeline.id ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}
              >
                {p.name}
              </Link>
            ))}
          </div>
        )}
        <div className="flex gap-6 text-sm">
          <span><span className="text-muted">Active </span><b className="font-semibold">{summary._count}</b>{showValue && <> · {fmtPKR(summary._sum.value ?? 0)}</>}</span>
          <span><span className="text-muted">Closed this month </span><b className="font-semibold">{wonMonth._count}</b>{showValue && <> · {fmtPKR(wonMonth._sum.value ?? 0)}</>}</span>
        </div>
      </div>

      {review > 0 && show !== "review" && canEdit && (
        <Link href={hrefWith("/crm/deals", { pipeline: sp.pipeline }, { show: "review" })} className="mb-4 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100">
          <span className="flex-1"><b>{review} old deal{review === 1 ? "" : "s"}</b> {review === 1 ? "is" : "are"} still in an in-progress stage (New, Negotiation…). Deals are now for committed clients only: move each one to Token / Booking or send it back to its lead.</span><span className="font-semibold">Review →</span>
        </Link>
      )}
      {dueSoon.length > 0 && show !== "review" && (
        <Card className="mb-4 p-4">
          <p className="mb-2 text-sm font-semibold">Down payments due this week</p>
          <ul className="divide-y divide-line text-sm">
            {dueSoon.map((d) => {
              const late = d.downPaymentDue! < today0, isToday = +new Date(d.downPaymentDue!).setHours(0, 0, 0, 0) === +today0;
              return (
                <li key={d.id} className="flex items-center gap-3 py-1.5">
                  <span className={cn("w-20 shrink-0 text-xs font-semibold", late ? "text-red-600" : isToday ? "text-amber-600" : "text-muted")}>{late ? "Overdue" : isToday ? "Today" : fmtDate(d.downPaymentDue)}</span>
                  <Link href={`/crm/deals/${d.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{d.title}<span className="font-normal text-muted"> · {d.contact?.name ?? "—"}</span></Link>
                  {showValue && d.downPaymentAmount ? <span className="tabular-nums">{fmtPKR(d.downPaymentAmount)}</span> : null}
                  <span className="hidden w-28 truncate text-xs text-muted sm:block">{d.owner?.name}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        <input type="hidden" name="pipeline" value={pipeline.id} />
        {sp.view && <input type="hidden" name="view" value={sp.view} />}
        {show !== "active" && <input type="hidden" name="show" value={show} />}
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-2.5 size-4 text-muted" />
          <input name="q" defaultValue={q} aria-label="Search" placeholder="Search deal or client" className="input pl-9" />
        </div>
        {show === "active" && (
          <select name="stage" defaultValue={sp.stage ?? ""} className="input w-44" aria-label="Stage">
            <option value="">All active stages</option>
            {pipeline.stages.filter((x) => x.kind === "open").map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )}
        <select name="type" defaultValue={sp.type ?? ""} className="input w-36" aria-label="Type">
          <option value="">All types</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        {owners.length > 1 && (
          <select name="owner" defaultValue={sp.owner ?? ""} className="input w-40">
            <option value="">Everyone</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        )}
      </AutoFilterForm>

      {view === "board" ? (
        <Kanban
          showTotals
          columns={pipeline.stages.map((s) => ({ id: s.id, name: s.name, dot: color(s.color).dot, askReason: s.kind === "lost" }))}
          cards={deals.map((d) => ({
            id: d.id,
            columnId: d.stageId,
            title: d.title,
            href: `/crm/deals/${d.id}`,
            subtitle: [d.dealType, d.contact?.name, d.units[0] && unitLabel(d.units[0].unit)].filter(Boolean).join(" · ") || undefined,
            amount: showValue ? d.value ?? undefined : undefined,
            owner: d.owner?.name,
            draggable: canEdit && canEditRow(d),
          }))}
          onMove={moveDeal}
        />
      ) : (
        <Card className="overflow-hidden">
          {deals.length === 0 ? (
            <EmptyState title={show === "closed" ? "No closed deals yet" : show === "cancelled" ? "No cancelled deals" : show === "review" ? "Nothing to review" : "No active deals"} description={show === "active" ? "When a client pays a token, use Convert to deal on the lead." : undefined} />
          ) : (
            <DealBulk stages={pipeline.stages.filter((x) => !x.retired).map((x) => ({ id: x.id, name: x.name, color: x.color, kind: x.kind }))} assignees={assignees.map((u) => ({ id: u.id, name: u.name }))} canEdit={canEdit} canAssign={canAssign} canDelete={canDelete}>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-line bg-canvas/60">
                    <tr>
                      {bulkOn && <th className="th w-8"><input type="checkbox" data-deal-all className="accent-navy-900" aria-label="Select all deals on this page" /></th>}
                      <th className="th">Deal</th>
                      {show === "review" && <th className="th w-8" />}
                      {show !== "closed" && <th className="th">Stage</th>}
                      <th className="th">Property</th>
                      <th className="th">Value</th>
                      <th className="th">Commission</th>
                      <th className="th">{show === "closed" ? "Closed" : show === "cancelled" ? "Cancelled" : "Next payment"}</th>
                      <th className="th">Responsible</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {deals.map((d) => (
                      <tr key={d.id} className="hover:bg-canvas/60">
                        {bulkOn && <td className="td w-8">{canEditRow(d) || canDelete ? <input type="checkbox" data-deal-sel value={d.id} className="accent-navy-900" aria-label={`Select ${d.title}`} /> : null}</td>}
                        <td className="td">
                          <Link href={`/crm/deals/${d.id}`} className="font-medium hover:underline">{d.title}</Link>
                          <p className="text-xs text-muted">{[d.dealType, d.contact?.name ?? "—"].filter(Boolean).join(" · ")}</p>
                        </td>
                        {show === "review" && <td className="td"><input type="checkbox" name="dealId" value={d.id} form="review-form" className="accent-navy-900" aria-label="Select" /></td>}
                        {show !== "closed" && <td className="td"><StatusPill name={d.stage.name} colorName={d.stage.color} />{show === "cancelled" && d.lostReason && <span className="mt-0.5 block max-w-[14rem] truncate text-xs text-muted">{d.lostReason}</span>}</td>}
                        <td className="td text-sm"><span className="block">{[d.unitNo ?? (d.units[0] && unitLabel(d.units[0].unit)), d.projectName].filter(Boolean).join(" · ") || "—"}</span>{d.community && <span className="block text-xs text-muted">{d.community}</span>}</td>
                        <td className="td whitespace-nowrap">{showValue ? fmtPKR(d.value) : "—"}</td>
                        <td className="td whitespace-nowrap">{showValue ? (d.commissionAmount ?? (d.value && d.commissionPct ? (d.value * d.commissionPct) / 100 : null)) != null ? fmtPKR(d.commissionAmount ?? (d.value! * d.commissionPct!) / 100) : "—" : "—"}
                          {showValue && d.stage.kind === "won" && (d.commissionAmount || d.commissionPct) && <span className={cn("mt-0.5 block w-fit rounded px-1.5 text-[10px] font-medium", d.agentPaidAt ? "bg-emerald-50 text-emerald-700" : d.commissionReceivedAt ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{d.agentPaidAt ? "Released to agent" : d.commissionReceivedAt ? "Received · to release" : "Waiting for developer"}</span>}
                        </td>
                        <td className="td whitespace-nowrap text-muted">{show === "closed" || show === "cancelled" ? fmtDate(d.closedAt) : d.downPaymentDue && !d.downPaymentPaidAt ? <span className={cn(d.downPaymentDue < today0 && "font-medium text-red-600")}>Down payment {fmtDate(d.downPaymentDue)}</span> : d.tokenAmount ? <span>Token {showValue ? fmtPKR(d.tokenAmount) : "paid"}</span> : fmtDate(d.expectedClose)}</td>
                        <td className="td text-muted">{d.owner?.name ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination base="/crm/deals" sp={keep} page={page} pageSize={PAGE_SIZE} total={total} />
              {show === "review" && canEdit && (
                <form id="review-form" action={moveRetiredDeals} className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 text-sm">
                  <span className="text-muted">Tick the deals where the client has paid a token, then:</span>
                  <button className="rounded-md bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800">Move to Token / Booking</button>
                  <span className="text-xs text-muted">The others: open each and press “No, back to lead”.</span>
                </form>
              )}
            </DealBulk>
          )}
        </Card>
      )}
    </>
  );
}
