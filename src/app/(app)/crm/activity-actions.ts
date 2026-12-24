"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { canAccessEntity, type EntityRef } from "@/lib/crm";
import { str, type FormState } from "@/lib/utils";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { sendMail } from "@/lib/mail";
import { createActivity } from "@/lib/activity-ops";

function refFrom(fd: FormData): EntityRef {
  const ref: EntityRef = {};
  for (const k of ["leadId", "dealId", "contactId", "companyId"] as const) {
    const v = str(fd, k);
    if (v) ref[k] = v;
  }
  return ref;
}

export async function addActivity(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.activities", "create");
  const res = await createActivity(user, fd);
  if (res?.error) return res;
  revalidatePath(str(fd, "path") || "/crm/tasks");
  return { ok: true };
}

async function editableActivity(id: string) {
  const user = await requirePermission("crm.activities", "edit");
  const scope = await scopeWhere(user, "crm.activities", "edit");
  return scope ? db.activity.findFirst({ where: { id, type: { not: "system" }, ...scope } }) : null;
}

export async function toggleActivity(fd: FormData) {
  const act = await editableActivity(str(fd, "id"));
  if (!act) return;
  await db.activity.update({ where: { id: act.id }, data: { doneAt: act.doneAt ? null : new Date() } });
  // "Done + call tomorrow / in 3 days / in a week": the next follow-up is planned in the same tap, so the lead stays
  // in its agent's Today / Overdue lists instead of dropping out with nothing planned.
  const days = Number(str(fd, "next"));
  if (!act.doneAt && days > 0 && days <= 30 && act.leadId) await planFollowUp(act.leadId, days, act.ownerId, `Follow up: ${act.subject}`.slice(0, 190));
  revalidatePath(str(fd, "path") || "/crm/tasks");
}

/** A call planned N days from now at 11 am (Karachi), for the lead's agent. */
async function planFollowUp(leadId: string, days: number, ownerId: string | null, subject: string) {
  const user = await requireUser();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { ownerId: true, branchId: true } });
  if (!lead) return;
  const d = new Date(Date.now() + days * 86_400_000);
  const due = new Date(`${new Date(+d + 5 * 3_600_000).toISOString().slice(0, 10)}T11:00:00+05:00`);
  await db.activity.create({ data: { type: "call", subject, leadId, dueAt: due, ownerId: ownerId ?? lead.ownerId ?? user.id, createdById: user.id, branchId: lead.branchId } });
}

/** Lead with nothing planned: plan the next call in one tap (lead page banner). */
export async function planNextCall(fd: FormData) {
  const user = await requirePermission("crm.activities", "create");
  const leadId = str(fd, "leadId"), days = Number(str(fd, "next"));
  if (!(await canAccessEntity(user, { leadId })) || !(days > 0 && days <= 30)) return;
  await planFollowUp(leadId, days, null, "Follow-up call");
  revalidatePath(`/crm/leads/${leadId}`);
}

/** Activities are the record of what agents did: deleting needs the Activities → Delete permission (off by default). */
export async function deleteActivity(fd: FormData) {
  const user = await requireUser();
  const act = await db.activity.findFirst({ where: { id: str(fd, "id"), type: { not: "system" } } });
  if (!act) return;
  // Activities → Delete removes any activity; everyone can delete what they added themselves, on records they can open.
  const own = act.createdById === user.id && await canAccessEntity(user, { leadId: act.leadId ?? undefined, dealId: act.dealId ?? undefined, contactId: act.contactId ?? undefined, companyId: act.companyId ?? undefined });
  if (!can(user, "crm.activities", "delete") && !own) return;
  await db.activity.delete({ where: { id: act.id } });
  await audit(user.id, "delete", "activity", act.id, `Deleted activity “${act.subject}”`);
  revalidatePath(str(fd, "path") || "/crm/tasks");
}

/** Email the client on a lead/deal/contact. Always goes to the record's own address; logged on the timeline. */
export async function sendEntityEmail(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.activities", "create");
  const ref = refFrom(fd);
  if (!Object.keys(ref).length || !(await canAccessEntity(user, ref))) return { error: "You can't email from this record." };

  const to = await recordEmail(ref);
  if (!to) return { error: "This record has no email address." };
  const subject = str(fd, "subject");
  const body = str(fd, "body");
  if (!subject || !body) return { error: "Write a subject and a message." };

  const me = await db.user.findUnique({ where: { id: user.id }, select: { email: true } });
  const replyTo = me && !me.email.endsWith(".local") ? me.email : undefined;
  const res = await sendMail(to, subject, body, { userId: user.id, leadId: ref.leadId, dealId: ref.dealId, contactId: ref.contactId }, replyTo);

  await db.activity.create({
    data: {
      type: "email", subject: `${res.status === "sent" ? "Email sent" : "Email NOT sent"}: ${subject}`,
      body: res.status === "sent" ? `To ${to}\n\n${body}` : `To ${to} — ${res.error}\n\n${body}`,
      doneAt: new Date(), ...ref, ownerId: user.id, createdById: user.id, branchId: user.branchId,
    },
  });
  revalidatePath(str(fd, "path") || "/crm/leads");
  return res.status === "sent" ? { ok: true, message: `Sent to ${to}.` } : { error: `Not sent: ${res.error}. Saved on the timeline.` };
}

async function recordEmail(ref: EntityRef) {
  if (ref.leadId) return (await db.lead.findUnique({ where: { id: ref.leadId }, select: { email: true } }))?.email ?? null;
  if (ref.contactId) return (await db.contact.findUnique({ where: { id: ref.contactId }, select: { email: true } }))?.email ?? null;
  if (ref.companyId) return (await db.company.findUnique({ where: { id: ref.companyId }, select: { email: true } }))?.email ?? null;
  if (ref.dealId) return (await db.deal.findUnique({ where: { id: ref.dealId }, select: { contact: { select: { email: true } } } }))?.contact?.email ?? null;
  return null;
}

/** Lead → Follow-up plan: schedules a call on each day of the plan (11 am Karachi), for the lead's agent. */
export async function startFollowUpPlan(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.activities", "create");
  const leadId = str(fd, "leadId");
  if (!(await canAccessEntity(user, { leadId }, "edit"))) return { error: "You can't plan on this lead." };
  const { CADENCES } = await import("@/lib/deal-health");
  const plan = CADENCES.find(([k]) => k === str(fd, "plan"));
  if (!plan) return { error: "Pick a plan." };
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { ownerId: true, branchId: true, name: true } });
  if (!lead) return { error: "Lead not found." };
  // Days from today; at 11:00 Karachi (06:00 UTC), or in an hour when "today" has already passed 11.
  const today = new Date(); today.setUTCHours(6, 0, 0, 0);
  const steps = plan[2].map((d, i) => {
    let at = new Date(+today + d * 86_400_000);
    if (at < new Date()) at = new Date(Date.now() + 3_600_000);
    return { type: "call", subject: `Follow-up ${i + 1} of ${plan[2].length}: call ${lead.name}`, dueAt: at, leadId, ownerId: lead.ownerId ?? user.id, branchId: lead.branchId, createdById: user.id };
  });
  await db.activity.createMany({ data: steps });
  await audit(user.id, "create", "activity", leadId, `Follow-up plan "${plan[1]}" on ${lead.name}`);
  revalidatePath(`/crm/leads/${leadId}`);
  return { ok: true, message: `${steps.length} follow-up calls scheduled.` };
}
