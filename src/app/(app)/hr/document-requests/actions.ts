"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { saveUpload } from "@/lib/files";
import { employeeAllows } from "@/lib/hr";
import { str, type FormState } from "@/lib/utils";

async function load(id: string) {
  const user = await requirePermission("hr.employees", "edit");
  const req = await db.documentRequest.findUnique({ where: { id }, include: { employee: { select: { id: true, fullName: true, userId: true, branchId: true } } } });
  if (!req || !(await employeeAllows(user, req.employee, "edit"))) return { user, req: null };
  return { user, req };
}

/** HR answers a request with the file: it is saved on the employee's record and only this file opens for them. */
export async function sendRequestedDocument(_: FormState, fd: FormData): Promise<FormState> {
  const { user, req } = await load(str(fd, "id"));
  if (!req) return { error: "Request not found." };
  if (req.status !== "pending") return { error: "This request was already answered." };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the file to send." };
  const res = await saveUpload(file, `hr/${req.employee.id}`, { maxBytes: 15_000_000, allowPdf: true });
  if ("error" in res) return { error: res.error };
  const title = str(fd, "title") || req.kind;
  const doc = await db.employeeDocument.create({ data: { employeeId: req.employee.id, type: req.kind, title, path: res.path, size: res.size, verified: true, uploadedById: user.id } });
  await db.documentRequest.update({ where: { id: req.id }, data: { status: "sent", documentId: doc.id, reply: str(fd, "reply").slice(0, 2000) || null, handledById: user.id, handledAt: new Date() } });
  await audit(user.id, "update", "employeeDocument", doc.id, `Sent ${title} to ${req.employee.fullName} (requested)`);
  await notify(req.employee.userId, `Your ${req.kind.toLowerCase()} is ready`, { body: "Open it in My Space → HR documents.", link: "/me/documents", email: true });
  revalidatePath("/hr/document-requests");
  return { ok: true, message: `Sent to ${req.employee.fullName}.` };
}

export async function declineDocumentRequest(_: FormState, fd: FormData): Promise<FormState> {
  const { user, req } = await load(str(fd, "id"));
  if (!req) return { error: "Request not found." };
  if (req.status !== "pending") return { error: "This request was already answered." };
  const reply = str(fd, "reply").slice(0, 2000);
  if (!reply) return { error: "Tell them why (or what to do instead)." };
  await db.documentRequest.update({ where: { id: req.id }, data: { status: "declined", reply, handledById: user.id, handledAt: new Date() } });
  await notify(req.employee.userId, `HR answered your ${req.kind.toLowerCase()} request`, { body: reply, link: "/me/documents", email: true });
  revalidatePath("/hr/document-requests");
  return { ok: true, message: "Answered." };
}
