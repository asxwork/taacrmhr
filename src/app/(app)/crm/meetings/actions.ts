"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { logSystem, ownerBranch, resolveOwner } from "@/lib/crm";
import { phoneKey } from "@/lib/crm-shared";
import { notify } from "@/lib/notify";
import { str, type FormState } from "@/lib/utils";

/** Add or edit a meeting: title, when, where, with which lead (by phone or lead number, optional) and notes. */
export async function saveMeeting(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.activities", "create");
  const id = str(fd, "id");
  const subject = str(fd, "subject").slice(0, 190);
  if (!subject) return { error: "Give the meeting a title, e.g. “Payment plan discussion”." };
  const dueAt = new Date(str(fd, "dueAt"));
  if (Number.isNaN(dueAt.getTime())) return { error: "Pick the meeting's date and time." };
  const done = fd.get("done") === "on";

  // The client: one of the leads I can see, found by phone number or lead number.
  let leadId: string | null = null;
  const who = str(fd, "lead");
  if (who) {
    const scope = await scopeWhere(user, "crm.leads");
    const key = phoneKey(who);
    const num = /^#?\d{1,7}$/.test(who) ? Number(who.replace("#", "")) : null;
    const lead = scope ? await db.lead.findFirst({ where: { ...scope, OR: [...(num ? [{ number: num }] : []), ...(key && key.length >= 7 ? [{ phoneKey: key }, { phones: { contains: key.slice(-10) } }] : [])] }, select: { id: true } }) : null;
    if (!lead) return { error: "No lead of yours has that phone or lead number. Leave it empty for a meeting without a lead." };
    leadId = lead.id;
  }

  const ownerId = await resolveOwner(user, "crm.activities", str(fd, "ownerId"));
  const data = {
    subject, dueAt, body: str(fd, "body").slice(0, 4000) || null, meetPlace: str(fd, "place").slice(0, 190) || null,
    clientName: str(fd, "clientName").slice(0, 120) || null, leadId, ownerId, branchId: await ownerBranch(ownerId),
    doneAt: done ? new Date(Math.min(Date.now(), dueAt.getTime())) : null,
  };
  if (id) {
    const scope = await scopeWhere(user, "crm.activities", "edit");
    const mine = scope ? await db.activity.findFirst({ where: { id, type: "meeting", ...scope }, select: { id: true } }) : null;
    if (!mine) return { error: "You can't change this meeting." };
    await db.activity.update({ where: { id }, data });
  } else {
    await db.activity.create({ data: { type: "meeting", ...data, createdById: user.id } });
    if (leadId) await logSystem({ leadId }, `Meeting ${done ? "held" : "planned"}: ${subject}`, user.id);
    if (ownerId !== user.id) await notify(ownerId, `Meeting for you: ${subject}`, { body: `From ${user.name} · ${dueAt.toLocaleString("en-PK")}`, link: "/crm/meetings", email: true });
  }
  if (leadId) await db.lead.update({ where: { id: leadId }, data: { lastActivityAt: new Date() } });
  revalidatePath("/crm/meetings");
  return { ok: true };
}

/** Mark a meeting held (with an outcome) or open again. */
export async function meetingDone(fd: FormData) {
  const user = await requirePermission("crm.activities", "edit");
  const scope = await scopeWhere(user, "crm.activities", "edit");
  const m = scope ? await db.activity.findFirst({ where: { id: str(fd, "id"), type: "meeting", ...scope } }) : null;
  if (!m) return;
  const outcome = str(fd, "outcome").slice(0, 2000);
  await db.activity.update({ where: { id: m.id }, data: { doneAt: m.doneAt ? null : new Date(), ...(outcome && { body: [m.body, `Outcome: ${outcome}`].filter(Boolean).join("\n") }) } });
  revalidatePath("/crm/meetings");
}
