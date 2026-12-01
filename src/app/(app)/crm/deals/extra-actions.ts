"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { editableDealFor, fmtPKR, logSystem, parseAmount } from "@/lib/crm";
import { saveUpload, deleteUpload } from "@/lib/files";
import { syncDealUnits } from "@/lib/inventory";
import { str, type FormState } from "@/lib/utils";
import { DEAL_DOC_KINDS, docKindName } from "@/lib/deal-docs";

const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00+05:00`) : null);
const back = (id: string) => revalidatePath(`/crm/deals/${id}`, "layout");

/** Token and down payment: amounts and dates (the down payment day gets a reminder). */
export async function saveDealMoney(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals", "edit");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal) return { error: "You can't edit this deal." };
  const data = {
    tokenAmount: parseAmount(str(fd, "tokenAmount")), tokenDate: day(str(fd, "tokenDate")),
    downPaymentAmount: parseAmount(str(fd, "downPaymentAmount")), downPaymentDue: day(str(fd, "downPaymentDue")),
    downPaymentPaidAt: fd.get("downPaid") === "on" ? deal.downPaymentPaidAt ?? new Date() : null,
  };
  await db.deal.update({ where: { id: deal.id }, data });
  const bits = [data.tokenAmount && `token ${fmtPKR(data.tokenAmount)}`, data.downPaymentAmount && `down payment ${fmtPKR(data.downPaymentAmount)}${data.downPaymentDue ? ` due ${data.downPaymentDue.toLocaleDateString("en-GB")}` : ""}`, data.downPaymentPaidAt && "down payment received"].filter(Boolean);
  await logSystem({ dealId: deal.id }, `Payments updated: ${bits.join(", ") || "cleared"}`, user.id);
  back(deal.id);
  return { ok: true, message: "Saved." };
}

export async function markDownPaymentPaid(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal) return;
  await db.deal.update({ where: { id: deal.id }, data: { downPaymentPaidAt: new Date() } });
  await logSystem({ dealId: deal.id }, `Down payment received${deal.downPaymentAmount ? `: ${fmtPKR(deal.downPaymentAmount)}` : ""}`, user.id);
  back(deal.id);
}

export async function uploadDealDocs(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals", "edit");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal) return { error: "You can't edit this deal." };
  const kind = DEAL_DOC_KINDS.some(([k]) => k === str(fd, "kind")) ? str(fd, "kind") : "other";
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Choose the file(s)." };
  for (const f of files) {
    const r = await saveUpload(f, `deals/${deal.id}`, { maxBytes: 15_000_000, allowPdf: true, toPdf: true });
    if ("error" in r) return { error: r.error };
    await db.dealDocument.create({ data: { dealId: deal.id, kind, name: (str(fd, "name") || f.name).slice(0, 160), path: r.path, size: r.size, uploadedById: user.id } });
  }
  await logSystem({ dealId: deal.id }, `${docKindName(kind)} added (${files.length} file${files.length === 1 ? "" : "s"})`, user.id);
  back(deal.id);
  return { ok: true, message: "Uploaded." };
}

export async function deleteDealDoc(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  const doc = await db.dealDocument.findUnique({ where: { id: str(fd, "id") } });
  if (!doc || !(await editableDealFor(user, doc.dealId))) return;
  await deleteUpload(doc.path).catch(() => {});
  await db.dealDocument.delete({ where: { id: doc.id } });
  await logSystem({ dealId: doc.dealId }, `${docKindName(doc.kind)} removed: ${doc.name}`, user.id);
  back(doc.dealId);
}

/**
 * Cancel a deal: reason, money returned to the client (optionally recorded in Finance), the unit goes back to
 * available. The deal moves to the pipeline's Cancelled (lost) stage.
 */
export async function cancelDeal(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals", "edit");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal) return { error: "You can't edit this deal." };
  const reason = str(fd, "reason");
  if (reason.length < 3) return { error: "Write why the deal was cancelled." };
  const lost = await db.stage.findFirst({ where: { pipelineId: deal.pipelineId, kind: "lost" }, orderBy: { sortOrder: "asc" } });
  if (!lost) return { error: "This pipeline has no Cancelled stage (Settings → CRM)." };
  if (deal.stage.kind === "won" && !can(user, "crm.deals", "reopen")) return { error: "Your role can't cancel a closed deal." };
  const refund = parseAmount(str(fd, "refundAmount"));
  let refundEntryId: string | null = null;
  if (refund && fd.get("toFinance") === "on" && str(fd, "accountId") && can(user, "finance", "create")) {
    const e = await db.finEntry.create({ data: {
      date: day(str(fd, "refundDate")) ?? new Date(), kind: "expense", amount: refund, accountId: str(fd, "accountId"),
      description: `Refund to client: ${deal.title}`, party: (await db.contact.findUnique({ where: { id: deal.contactId ?? "" }, select: { name: true } }))?.name ?? null,
      notes: `Deal cancelled: ${reason}`, sourceType: "deal", sourceId: deal.id, tags: "Deal refund", createdById: user.id,
    } });
    refundEntryId = e.id;
  }
  await db.deal.update({ where: { id: deal.id }, data: { stageId: lost.id, stageChangedAt: new Date(), closedAt: new Date(), lostReason: reason, refundAmount: refund, refundEntryId } });
  await syncDealUnits(deal.id); // Cancelled releases the unit
  await logSystem({ dealId: deal.id }, `Deal cancelled: ${reason}${refund ? ` · refund ${fmtPKR(refund)}${refundEntryId ? " (in Finance)" : ""}` : ""}`, user.id);
  await audit(user.id, "update", "deal", deal.id, `Cancelled deal ${deal.title}`);
  back(deal.id);
  return { ok: true, message: "Deal cancelled." };
}

/** The client's own page link (made once, can be switched off). */
export async function clientLink(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal) return;
  const off = str(fd, "op") === "off";
  await db.deal.update({ where: { id: deal.id }, data: { clientToken: off ? null : deal.clientToken ?? randomBytes(12).toString("base64url") } });
  await logSystem({ dealId: deal.id }, off ? "Client page link switched off" : "Client page link made", user.id);
  back(deal.id);
}

// ───────────── Old "in progress" deals (from before deals were committed-only) ─────────────

/** Moves old in-progress deals to a committed stage (Token / Booking by default). */
export async function moveRetiredDeals(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  const ids = fd.getAll("dealId").map(String);
  for (const id of ids) {
    const deal = await editableDealFor(user, id);
    if (!deal || !deal.stage.retired) continue;
    const to = await db.stage.findFirst({ where: { pipelineId: deal.pipelineId, retired: false, kind: "open" }, orderBy: { sortOrder: "asc" } });
    if (!to) continue;
    await db.deal.update({ where: { id }, data: { stageId: to.id, stageChangedAt: new Date() } });
    await syncDealUnits(id);
    await logSystem({ dealId: id }, `Stage: ${deal.stage.name} → ${to.name} (old in-progress stage reviewed)`, user.id);
  }
  revalidatePath("/crm/deals");
}

/** Not a real deal yet: the deal is removed and its lead reopened (In Progress), with the history kept on the lead. */
export async function dealBackToLead(fd: FormData) {
  const user = await requirePermission("crm.deals", "delete");
  const deal = await editableDealFor(user, str(fd, "dealId"));
  if (!deal || !deal.stage.retired) return;
  if (deal.leadId) {
    const status = await db.leadStatus.findFirst({ where: { kind: "open", name: { contains: "Progress" } } }) ?? await db.leadStatus.findFirst({ where: { kind: "open" }, orderBy: { sortOrder: "asc" } });
    await db.activity.updateMany({ where: { dealId: deal.id }, data: { leadId: deal.leadId } });
    await db.lead.update({ where: { id: deal.leadId }, data: { convertedAt: null, ...(status && { statusId: status.id, statusChangedAt: new Date() }) } });
    await logSystem({ leadId: deal.leadId }, `Back to lead: deal “${deal.title}” was still in progress (${deal.stage.name}), so it was removed`, user.id);
  }
  for (const du of await db.dealUnit.findMany({ where: { dealId: deal.id } })) await (await import("@/lib/inventory")).releaseUnit(du.unitId, deal.id);
  await db.activity.updateMany({ where: { dealId: deal.id }, data: { dealId: null } });
  await db.deal.delete({ where: { id: deal.id } });
  await audit(user.id, "delete", "deal", deal.id, `Deal ${deal.title} sent back to its lead (was ${deal.stage.name})`);
  revalidatePath("/crm/deals");
  if (str(fd, "from") === "deal") redirect(deal.leadId ? `/crm/leads/${deal.leadId}` : "/crm/deals");
}
