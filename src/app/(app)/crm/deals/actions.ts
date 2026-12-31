"use server";

import { commissionData } from "@/lib/deal-commission";
import { autoDealTitle } from "@/lib/deal-title";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { attachUnitToDeal, unitWhere } from "@/lib/inventory";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { fieldAccess } from "@/lib/field-rules";
import { audit } from "@/lib/audit";
import { assignableUsers, editableDealFor, logSystem, ownerBranch, parseAmount, phoneKey, resolveOwner } from "@/lib/crm";
import { str, type FormState } from "@/lib/utils";
import { notify } from "@/lib/notify";
import { releaseUnit, syncDealUnits } from "@/lib/inventory";
import type { SessionUser } from "@/lib/auth";
import { changeCloseDate, closeDateOnCreate, dayFromInput, decideCloseDate } from "@/lib/deal-dates";

export async function saveDeal(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id");
  const user = await requirePermission("crm.deals", id ? "edit" : "create");
  const existing = id ? await editableDealFor(user, id) : null;
  if (id && !existing) return { error: "Deal not found or you can't edit it." };

  // Title is optional: made from the project, unit and client when left empty (deal form shows it as you type).
  let title = str(fd, "title");
  if (title.length < 2) {
    const client = str(fd, "contactId") ? (await db.contact.findUnique({ where: { id: str(fd, "contactId") }, select: { name: true } }))?.name : str(fd, "newContactName");
    title = autoDealTitle({ projectName: str(fd, "projectName"), unitNo: str(fd, "unitNo"), community: str(fd, "community"), client, dealType: str(fd, "dealType") }) || existing?.title || "";
  }
  if (title.length < 2) return { error: "Add the project, unit or client (or type a deal title)." };

  const ownerId = await resolveOwner(user, "crm.deals", str(fd, "ownerId"), existing?.ownerId);
  const branchId = await ownerBranch(ownerId);

  // Contact: pick one the user can see, or create a new one inline.
  let contactId: string | null = str(fd, "contactId") || null;
  if (contactId) {
    const scope = await scopeWhere(user, "crm.contacts");
    if (!scope || !(await db.contact.findFirst({ where: { id: contactId, ...scope }, select: { id: true } }))) contactId = existing?.contactId ?? null;
  }
  const newName = str(fd, "newContactName");
  if (!contactId && newName) {
    const phone = str(fd, "newContactPhone");
    const contact = await db.contact.create({ data: { name: newName, phone: phone || null, phoneKey: phoneKey(phone), ownerId, branchId } });
    contactId = contact.id;
  }

  const close = str(fd, "expectedClose");
  const commission = parseFloat(str(fd, "commissionPct"));
  const lockValue = (await fieldAccess(user))["deal.value"] === "hidden" && !fd.has("value");
  const data = {
    title, contactId, ownerId, branchId,
    // Field rules: someone who can't see deal values can't change them (inputs absent): keep the stored ones.
    ...(lockValue ? {} : { value: parseAmount(str(fd, "value")), commissionPct: Number.isFinite(commission) ? commission : null }),
    expectedClose: close ? new Date(close) : null,
    sourceId: str(fd, "sourceId") || null,
    notes: str(fd, "notes") || null,
    ...(fd.has("dealType") && { dealType: str(fd, "dealType").slice(0, 60) || null }),
    // Commission form (people who can't see deal values don't send, and can't change, the money parts).
    ...(fd.has("unitNo") ? (() => {
      const c = commissionData(fd, parseAmount(str(fd, "value")) ?? existing?.value ?? null, Number.isFinite(commission) ? commission : existing?.commissionPct ?? null);
      return lockValue ? { unitNo: c.unitNo, community: c.community, projectName: c.projectName, developer: c.developer, downPaymentPct: c.downPaymentPct, installmentPlan: c.installmentPlan, handoverPct: c.handoverPct } : c;
    })() : {}),
  };

  let dealId = id;
  if (existing) {
    await db.deal.update({ where: { id }, data });
    if (existing.ownerId !== ownerId) {
      const owner = await db.user.findUnique({ where: { id: ownerId } });
      await logSystem({ dealId: id }, `Assigned to ${owner?.name}`, user.id);
      if (ownerId !== user.id) await notify(ownerId, `Deal assigned to you: ${title}`, { body: `By ${user.name}`, link: `/crm/deals/${id}`, email: true });
    }
    await audit(user.id, "update", "deal", id, `Updated deal ${title}`);
  } else {
    // Deals are committed deals: they start at Token / Booking, Finalizing, Down payment due or Closed.
    const pipeline = await db.pipeline.findUnique({
      where: { id: str(fd, "pipelineId") },
      include: { stages: { where: { retired: false, kind: { in: ["open", "won"] } }, orderBy: { sortOrder: "asc" } } },
    });
    if (!pipeline?.stages.length) return { error: "This pipeline has no stages (Settings → CRM → Deal pipelines)." };
    const stage = pipeline.stages.find((s) => s.id === str(fd, "stageId")) ?? pipeline.stages.find((s) => s.kind === "won")!;
    const dayOf = (k: string) => (str(fd, k) ? new Date(`${str(fd, k)}T12:00:00+05:00`) : null);
    const tokenAmount = parseAmount(str(fd, "tokenAmount"));
    if (stage.kind !== "won" && !tokenAmount) return { error: "Enter the token amount the client paid (a deal starts once a token is paid)." };
    if (/down ?payment/i.test(stage.name) && !dayOf("downPaymentDue")) return { error: "Choose the day the client pays the down payment." };
    // Closing date: a Super Admin sets any day; anyone else's deal closes today and another day goes for approval.
    const close = stage.kind === "won" ? await closeDateOnCreate(user, dayOf("closedAt")) : null;
    const closedAt = close?.closedAt ?? null;
    const deal = await db.deal.create({ data: {
      ...data, pipelineId: pipeline.id, stageId: stage.id, closedAt, stageChangedAt: closedAt ?? new Date(),
      tokenAmount, tokenDate: tokenAmount ? dayOf("tokenDate") ?? new Date() : null, downPaymentAmount: parseAmount(str(fd, "downPaymentAmount")), downPaymentDue: dayOf("downPaymentDue"),
    } });
    dealId = deal.id;
    if (close?.ask) await changeCloseDate(user, { id: deal.id, title, closedAt }, close.ask, "Closing date picked when the deal was added");
    void import("@/lib/workflows").then(async (w) => { await w.dealEvent("deal.booked", deal.id); if (stage.kind === "won") await w.dealEvent("deal.won", deal.id); });
    await logSystem({ dealId }, `Deal created at ${stage.name}${tokenAmount ? ` · token ${tokenAmount.toLocaleString("en-PK")}` : ""}`, user.id);
    const unitScope = str(fd, "unitId") ? await unitWhere(user, "view") : null;
    const unit = unitScope ? await db.unit.findFirst({ where: { id: str(fd, "unitId"), ...unitScope }, include: { project: true, block: true } }) : null;
    if (unit) {
      const error = await attachUnitToDeal(deal, unit, user.id);
      if (error) await logSystem({ dealId }, `Couldn't link ${unit.unitNo}: ${error}`, user.id);
      else await syncDealUnits(dealId);
    }
    if (ownerId !== user.id) await notify(ownerId, `New deal assigned to you: ${title}`, { body: `By ${user.name}`, link: `/crm/deals/${dealId}`, email: true });
    await audit(user.id, "create", "deal", dealId, `Created deal ${title}`);
  }

  revalidatePath("/crm/deals");
  redirect(`/crm/deals/${dealId}`);
}

async function applyStage(user: SessionUser, id: string, stageId: string, reason?: string) {
  const deal = await editableDealFor(user, id);
  if (!deal) return { error: "You can't change this deal." };
  const stage = await db.stage.findUnique({ where: { id: stageId } });
  if (!stage || stage.pipelineId !== deal.pipelineId || stage.retired) return { error: "Unknown stage." };
  if (deal.stageId === stageId) return {};
  // Reopening a won/lost deal or moving it backwards is its own permission (Deals → Move back / reopen).
  if ((deal.stage.kind !== "open" || stage.sortOrder < deal.stage.sortOrder) && !can(user, "crm.deals", "reopen")) return { error: "Your role can't move deals back or reopen them." };
  if (stage.kind === "lost" && !reason) return { error: "Write why the deal was cancelled." };

  await db.deal.update({
    where: { id },
    data: {
      stageId,
      stageChangedAt: new Date(),
      closedAt: stage.kind === "open" ? null : new Date(),
      lostReason: stage.kind === "lost" ? reason : null,
    },
  });
  await syncDealUnits(id);
  await logSystem({ dealId: id }, `Stage: ${deal.stage.name} → ${stage.name}${reason ? ` (${reason})` : ""}`, user.id);
  if (stage.kind !== "open") await audit(user.id, "update", "deal", id, `Deal ${deal.title} marked ${stage.kind}`);
  if (stage.kind === "won" || stage.kind === "lost") void import("@/lib/workflows").then((w) => w.dealEvent(stage.kind === "won" ? "deal.won" : "deal.lost", id));
  return {};
}

/** Kanban drop. */
export async function moveDeal(id: string, stageId: string, reason?: string) {
  const user = await requirePermission("crm.deals", "edit");
  const res = await applyStage(user, id, stageId, reason);
  revalidatePath("/crm/deals");
  return res;
}

/** Stage bar / Won / Lost buttons on the deal page. */
export async function setDealStage(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  const id = str(fd, "dealId");
  await applyStage(user, id, str(fd, "stepId"), str(fd, "reason") || undefined);
  revalidatePath(`/crm/deals/${id}`);
  redirect(`/crm/deals/${id}`);
}

export async function deleteDeal(fd: FormData) {
  const user = await requirePermission("crm.deals", "delete");
  const scope = await scopeWhere(user, "crm.deals", "delete");
  const id = str(fd, "id");
  const deal = scope ? await db.deal.findFirst({ where: { id, ...scope }, include: { units: true } }) : null;
  if (deal) {
    for (const du of deal.units) await releaseUnit(du.unitId, id);
    await db.deal.delete({ where: { id } });
    await audit(user.id, "delete", "deal", id, `Deleted deal ${deal.title}`);
  }
  revalidatePath("/crm/deals");
  redirect("/crm/deals");
}

/**
 * Deals list → tick deals → bulk action (like Leads): change stage, change responsible person, or delete.
 * Each deal is checked against the user's own edit/delete scope; deleted deals go to the Recycle bin.
 */
export async function bulkDealAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals");
  const op = str(fd, "op");
  const ids = [...new Set(fd.getAll("ids").map(String))].slice(0, 500);
  if (!ids.length) return { error: "Tick at least one deal." };
  let done = 0, skipped = 0;
  const errors = new Set<string>();

  if (op === "stage") {
    if (!can(user, "crm.deals", "edit")) return { error: "Your role can't change deals." };
    const stageId = str(fd, "stageId"), reason = str(fd, "reason") || undefined;
    for (const id of ids) {
      const r = await applyStage(user, id, stageId, reason);
      if (r && "error" in r && r.error) { skipped++; errors.add(r.error); } else done++;
    }
  } else if (op === "assign") {
    if (!can(user, "crm.deals", "assign")) return { error: "Your role can't change who is responsible for deals." };
    const target = (await assignableUsers(user, "crm.deals")).find((u) => u.id === str(fd, "ownerId"));
    if (!target) return { error: "Choose someone you can assign to." };
    const branchId = await ownerBranch(target.id);
    for (const id of ids) {
      const deal = await editableDealFor(user, id);
      if (!deal) { skipped++; continue; }
      if (deal.ownerId === target.id) { done++; continue; }
      await db.deal.update({ where: { id }, data: { ownerId: target.id, branchId } });
      await logSystem({ dealId: id }, `Responsible person changed to ${target.name}`, user.id);
      done++;
    }
    if (target.id !== user.id && done) await notify(target.id, `${done} deal(s) assigned to you`, { body: `By ${user.name}`, link: "/crm/deals" });
  } else if (op === "delete") {
    if (!can(user, "crm.deals", "delete")) return { error: "Your role can't delete deals." };
    const scope = await scopeWhere(user, "crm.deals", "delete");
    const deals = scope ? await db.deal.findMany({ where: { id: { in: ids }, ...scope }, include: { units: true } }) : [];
    for (const deal of deals) {
      for (const du of deal.units) await releaseUnit(du.unitId, deal.id);
      await db.deal.delete({ where: { id: deal.id } });
      await audit(user.id, "delete", "deal", deal.id, `Deleted deal ${deal.title} (bulk)`);
      done++;
    }
    skipped = ids.length - deals.length;
  } else return { error: "Unknown action." };

  revalidatePath("/crm/deals");
  const verb = op === "delete" ? "Deleted" : op === "assign" ? "Reassigned" : "Moved";
  return { ok: true, message: `${verb} ${done} deal(s)${skipped ? ` · ${skipped} skipped${errors.size ? ` (${[...errors][0]})` : " (not yours to change)"}` : ""}${op === "delete" && done ? ". Super Admin can restore them from Settings → Recycle bin." : "."}` };
}

/** Deal page → Closed on … → Change date. Super Admin: changed now; anyone else: sent for approval. */
export async function changeDealCloseDate(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals", "edit");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal) return { error: "You can't change this deal." };
  if (deal.stage.kind !== "won") return { error: "Only a closed deal has a closing date." };
  const to = dayFromInput(str(fd, "closedAt"));
  if (!to) return { error: "Pick the new closing date." };
  const res = await changeCloseDate(user, deal, to, str(fd, "reason").slice(0, 500) || null);
  revalidatePath(`/crm/deals/${deal.id}`);
  return res;
}

/** Super Admin: approve or reject a closing-date request. */
export async function decideDealCloseDate(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals");
  const picked = str(fd, "decision");
  if (picked !== "approve" && picked !== "reject") return { error: "Press Approve or Reject." };
  const res = await decideCloseDate(user, str(fd, "requestId"), picked === "approve", str(fd, "note").slice(0, 300) || null);
  revalidatePath("/crm/deals", "layout");
  return res;
}
