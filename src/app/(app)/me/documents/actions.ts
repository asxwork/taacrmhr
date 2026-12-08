"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { notify } from "@/lib/notify";
import { hrApproverIds } from "@/lib/approvals";
import { REQUESTABLE_DOCS } from "@/lib/hr-shared";
import { str, type FormState } from "@/lib/utils";

/** My Space → HR documents: ask HR for a document. */
export async function requestDocument(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const emp = await db.employee.findUnique({ where: { userId: user.id }, select: { id: true, fullName: true } });
  if (!emp) return { error: "Your login isn't linked to an employee record yet. Ask HR." };
  const kind = (REQUESTABLE_DOCS as readonly string[]).includes(str(fd, "kind")) ? str(fd, "kind") : "Other";
  const details = str(fd, "details").slice(0, 2000) || null;
  if (kind === "Other" && !details) return { error: "Say which document you need." };
  const nb = str(fd, "neededBy");
  const neededBy = nb && !Number.isNaN(new Date(`${nb}T00:00:00`).getTime()) ? new Date(`${nb}T00:00:00`) : null;
  const open = await db.documentRequest.count({ where: { employeeId: emp.id, status: "pending" } });
  if (open >= 10) return { error: "You already have 10 requests waiting. HR will answer them first." };
  const req = await db.documentRequest.create({ data: { employeeId: emp.id, kind, details, neededBy } });
  for (const id of await hrApproverIds()) await notify(id, `${emp.fullName} asked for a document: ${kind}`, { body: details ?? undefined, link: `/hr/document-requests?open=${req.id}`, email: true });
  revalidatePath("/me/documents");
  return { ok: true, message: "Sent to HR. You'll be told when it's ready." };
}

export async function cancelDocumentRequest(fd: FormData) {
  const user = await requireUser();
  const emp = await db.employee.findUnique({ where: { userId: user.id }, select: { id: true } });
  if (!emp) return;
  await db.documentRequest.deleteMany({ where: { id: str(fd, "id"), employeeId: emp.id, status: "pending" } });
  revalidatePath("/me/documents");
}
