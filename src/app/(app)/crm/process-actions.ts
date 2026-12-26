"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { canAccessEntity } from "@/lib/crm";
import { str, type FormState } from "@/lib/utils";
import { processState } from "@/lib/lead-process";
import { stepMinutes } from "@/lib/lead-process-shared";

const PLAN = "Contact process: ";

/**
 * One try of the contact process on a lead: logs what the agent did (a done activity on the timeline), moves the
 * lead to the outcome's stage if one is set, and plans what comes next: the next step, a follow-up call, or nothing.
 */
export async function logProcessStep(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.activities", "create");
  const leadId = str(fd, "leadId");
  if (!(await canAccessEntity(user, { leadId }))) return { error: "You can't work on this lead." };
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, createdAt: true, ownerId: true, branchId: true, status: { select: { kind: true } } } });
  if (!lead) return { error: "Lead not found." };
  const st = await processState(lead.id, lead.createdAt);
  if (!st.step) return { error: "The contact process is already finished for this lead." };
  const outcome = st.proc.outcomes.find((o) => o.id === str(fd, "outcome"));
  if (!outcome) return { error: "Choose what happened." };
  const note = str(fd, "note").slice(0, 2000);
  if (outcome.needNote && note.length < 3) return { error: `Write a short note for “${outcome.label}”.` };
  const now = new Date();

  // Remove the planned "Contact process: …" reminder this try answers (the try itself is logged below).
  await db.activity.deleteMany({ where: { leadId, doneAt: null, subject: { startsWith: PLAN } } });
  await db.activity.create({ data: { type: st.step.channel, subject: `${st.step.title}: ${outcome.label}`.slice(0, 190), body: note || null, leadId, doneAt: now, dueAt: now, ownerId: user.id, createdById: user.id, branchId: lead.branchId } });
  await db.leadEvent.create({ data: { leadId, kind: "process", fromName: st.step.id, toName: outcome.label, byId: user.id, byName: user.name } });

  if (outcome.statusId && lead.status.kind === "open") {
    const { applyLeadStatus } = await import("@/lib/lead-ops");
    await applyLeadStatus(user, leadId, outcome.statusId, note || outcome.label).catch(() => null);
  }

  const owner = lead.ownerId ?? user.id;
  let message: string;
  if (outcome.action === "next" && st.index + 1 < st.proc.steps.length) {
    const next = st.proc.steps[st.index + 1]!;
    const due = new Date(Math.max(+lead.createdAt + stepMinutes(next) * 60_000, +now + 5 * 60_000));
    await db.activity.create({ data: { type: next.channel, subject: `${PLAN}${next.title}`.slice(0, 190), leadId, dueAt: due, ownerId: owner, createdById: user.id, branchId: lead.branchId } });
    message = `Saved. Next: ${next.title}.`;
  } else {
    const why = outcome.action === "next" ? "No contact after every step" : outcome.label;
    await db.leadEvent.create({ data: { leadId, kind: "process-end", toName: why, byId: user.id, byName: user.name } });
    if (outcome.action === "followup" && outcome.days > 0) {
      const d = new Date(+now + outcome.days * 86_400_000);
      const due = new Date(`${new Date(+d + 5 * 3_600_000).toISOString().slice(0, 10)}T11:00:00+05:00`);
      await db.activity.create({ data: { type: "call", subject: `Follow-up call (${outcome.label.toLowerCase()})`.slice(0, 190), leadId, dueAt: due, ownerId: owner, createdById: user.id, branchId: lead.branchId } });
    }
    message = outcome.action === "followup" ? `Saved. Follow-up call planned in ${outcome.days} day${outcome.days === 1 ? "" : "s"}.` : "Saved. The contact process is finished for this lead.";
  }
  revalidatePath(`/crm/leads/${leadId}`);
  return { ok: true, message };
}

/** Agent ends the process early (e.g. the client called back first). */
export async function skipProcess(fd: FormData) {
  const user = await requirePermission("crm.activities", "create");
  const leadId = str(fd, "leadId");
  if (!(await canAccessEntity(user, { leadId }))) return;
  await db.activity.deleteMany({ where: { leadId, doneAt: null, subject: { startsWith: PLAN } } });
  await db.leadEvent.create({ data: { leadId, kind: "process-end", toName: "Ended by agent", byId: user.id, byName: user.name } });
  revalidatePath(`/crm/leads/${leadId}`);
}
