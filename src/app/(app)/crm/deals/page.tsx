import Link from "@/components/link";
import { dealTypes } from "@/lib/deal-types";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { startOfMonth, subDays } from "date-fns";
import { Download, Plus, Search, Upload } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission, scopeFor, scopeMatcher, scopeWhere } from "@/lib/permissions";
import { color, fmtPKR, getPipelines, usersInScope } from "@/lib/crm";
import { cn, fmtDate } from "@/lib/utils";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { Kanban } from "@/components/crm/kanban";
import { Pagination, StatusPill, ViewToggle, hrefWith } from "@/components/crm/bits";
import { unitLabel } from "@/lib/inventory";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { moveDeal } from "./actions";
import { fieldAccess } from "@/lib/field-rules";

export const metadata = { title: "Deals" };

const PAGE_SIZE = 50;
type SP = { pipeline?: string; q?: string; owner?: string; stage?: string; type?: string; view?: string; page?: string; new?: string; contact?: string; unit?: string; show?: string };

export default async function DealsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.deals");
  const showValue = (await fieldAccess(user))["deal.value"] !== "hidden";
  const sp = await searchParams;
  if (sp.new) redirect(hrefWith("/crm/deals/new", { pipeline: sp.pipeline, contact: sp.contact, unit: sp.unit }, {})); // old links
  // Deals are closed deals (a lead is converted when the client has bought): the list shows Won deals by default;
  // "All deals" also shows older open and lost ones, with the board.
  const show = sp.show === "all" ? "all" : "closed";
  const view = show === "closed" ? "list" : sp.view === "list" ? "list" : "board";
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
    ...(sp.type && { dealType: sp.type }),
    // Board: closed deals only from the last 30 days so won/lost columns stay short.
    ...(view === "board" && { OR: [{ closedAt: null }, { closedAt: { gte: recentCutoff } }] }),
  };

  const [deals, total, owners, canEditRow, summary, wonMonth] = await Promise.all([
    db.deal.findMany({
      where,
      include: { stage: true, contact: { select: { name: true } }, owner: { select: { name: true } }, units: { take: 1, include: { unit: { select: { unitNo: true, address: true, project: { select: { name: true } }, block: { select: { name: true } } } } } } },
      orderBy: show === "closed" ? [{ closedAt: "desc" }, { updatedAt: "desc" }] : { updatedAt: "desc" },
      skip: view === "list" ? (page - 1) * PAGE_SIZE : 0,
      take: view === "list" ? PAGE_SIZE : 500,
    }),
    db.deal.count({ where }),
    usersInScope(user, "crm.deals", "view"),
    scopeMatcher(user, "crm.deals", "edit"),
    db.deal.aggregate({ where: { ...scope, pipelineId: pipeline.id, ...(show === "closed" ? { stage: { kind: "won" } } : { closedAt: null }) }, _sum: { value: true }, _count: true }),
    db.deal.aggregate({ where: { ...scope, pipelineId: pipeline.id, stage: { kind: "won" }, closedAt: { gte: startOfMonth(new Date()) } }, _sum: { value: true }, _count: true }),
  ]);

  const canEdit = can(user, "crm.deals", "edit");


  return (
    <>
      <PageHeader
        title="Deals"
        actions={
          <>
            <div className="flex rounded-lg bg-black/5 p-0.5 text-sm">
              {([["closed", "Closed deals"], ["all", "All deals"]] as const).map(([k, l]) => (
                <Link key={k} href={hrefWith("/crm/deals", { pipeline: sp.pipeline, q: sp.q, owner: sp.owner, type: sp.type }, k === "all" ? { show: "all" } : {})} className={cn("rounded-md px-3 py-1.5", show === k ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink")}>{l}</Link>
              ))}
            </div>
            {show === "all" && <ViewToggle base="/crm/deals" sp={keep} view={view} />}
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
          <span><span className="text-muted">{show === "closed" ? "Closed deals " : "Open "}</span><b className="font-semibold">{summary._count}</b>{showValue && <> · {fmtPKR(summary._sum.value ?? 0)}</>}</span>
          <span><span className="text-muted">Won this month </span><b className="font-semibold">{wonMonth._count}</b>{showValue && <> · {fmtPKR(wonMonth._sum.value ?? 0)}</>}</span>
        </div>
      </div>

      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        <input type="hidden" name="pipeline" value={pipeline.id} />
        {sp.view && <input type="hidden" name="view" value={sp.view} />}
        {show === "all" && <input type="hidden" name="show" value="all" />}
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-2.5 size-4 text-muted" />
          <input name="q" defaultValue={q} aria-label="Search" placeholder="Search deal or client" className="input pl-9" />
        </div>
        {view === "list" && show === "all" && (
          <select name="stage" defaultValue={sp.stage ?? ""} className="input w-40">
            <option value="">All stages</option>
            {pipeline.stages.map((s) => (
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
            <EmptyState title={show === "closed" ? "No closed deals yet" : "No deals here"} description={show === "closed" ? "Use Close deal on a lead when the client has bought." : "Close a lead or create a deal."} />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-line bg-canvas/60">
                    <tr>
                      <th className="th">Deal</th>
                      {show === "all" && <th className="th">Stage</th>}
                      <th className="th">Property</th>
                      <th className="th">Value</th>
                      <th className="th">Commission</th>
                      <th className="th">{show === "closed" ? "Closed" : "Expected close"}</th>
                      <th className="th">Responsible</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {deals.map((d) => (
                      <tr key={d.id} className="hover:bg-canvas/60">
                        <td className="td">
                          <Link href={`/crm/deals/${d.id}`} className="font-medium hover:underline">{d.title}</Link>
                          <p className="text-xs text-muted">{[d.dealType, d.contact?.name ?? "—"].filter(Boolean).join(" · ")}</p>
                        </td>
                        {show === "all" && <td className="td"><StatusPill name={d.stage.name} colorName={d.stage.color} /></td>}
                        <td className="td text-sm"><span className="block">{[d.unitNo ?? (d.units[0] && unitLabel(d.units[0].unit)), d.projectName].filter(Boolean).join(" · ") || "—"}</span>{d.community && <span className="block text-xs text-muted">{d.community}</span>}</td>
                        <td className="td whitespace-nowrap">{showValue ? fmtPKR(d.value) : "—"}</td>
                        <td className="td whitespace-nowrap">{showValue ? (d.commissionAmount ?? (d.value && d.commissionPct ? (d.value * d.commissionPct) / 100 : null)) != null ? fmtPKR(d.commissionAmount ?? (d.value! * d.commissionPct!) / 100) : "—" : "—"}
                          {showValue && d.stage.kind === "won" && (d.commissionAmount || d.commissionPct) && <span className={cn("mt-0.5 block w-fit rounded px-1.5 text-[10px] font-medium", d.agentPaidAt ? "bg-emerald-50 text-emerald-700" : d.commissionReceivedAt ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{d.agentPaidAt ? "Released to agent" : d.commissionReceivedAt ? "Received · to release" : "Waiting for developer"}</span>}
                        </td>
                        <td className="td whitespace-nowrap text-muted">{fmtDate(show === "closed" ? d.closedAt : d.expectedClose)}</td>
                        <td className="td text-muted">{d.owner?.name ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination base="/crm/deals" sp={keep} page={page} pageSize={PAGE_SIZE} total={total} />
            </>
          )}
        </Card>
      )}
    </>
  );
}
