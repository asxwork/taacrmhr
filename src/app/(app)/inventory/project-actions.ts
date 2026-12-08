"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { deleteUpload, saveUpload } from "@/lib/files";
import { PROJECT_FILE_KINDS } from "@/lib/inventory-shared";
import { SUMMARY_KINDS, readProjectFileText, summarizeProject } from "@/lib/project-summary";
import { str, type FormState } from "@/lib/utils";

const page = (id: string) => `/inventory/projects/${id}`;

/** Inventory → Projects → Files: brochure, payment plan, price list… A brochure / plan / price list remakes the summary. */
export async function uploadProjectFile(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("inventory.projects", "edit");
  const project = await db.project.findUnique({ where: { id: str(fd, "projectId") }, select: { id: true, name: true } });
  if (!project) return { error: "Project not found." };
  const kind = (PROJECT_FILE_KINDS.map((k) => k.value) as string[]).includes(str(fd, "kind")) ? str(fd, "kind") : "other";
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Choose a file." };
  const saved: string[] = [];
  for (const file of files.slice(0, 10)) {
    const res = await saveUpload(file, `projects/${project.id}/files`, { maxBytes: 30_000_000, allowPdf: true });
    if ("error" in res) return { error: `${file.name}: ${res.error}` };
    const label = PROJECT_FILE_KINDS.find((k) => k.value === kind)!.label;
    const f = await db.projectFile.create({ data: { projectId: project.id, kind, title: (files.length === 1 && str(fd, "title")) || file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120) || label, path: res.path, size: res.size, uploadedById: user.id } });
    saved.push(f.id);
  }
  await audit(user.id, "create", "projectFile", saved[0]!, `${saved.length} file(s) added to ${project.name}`);
  const remake = (SUMMARY_KINDS as readonly string[]).includes(kind);
  // Reading the files (and the summary) runs after the reply, so uploading never waits for it.
  after(async () => {
    for (const id of saved) await readProjectFileText(id).catch((e) => console.error("Project file reading failed:", e));
    if (remake) await summarizeProject(project.id).catch((e) => console.error("Project summary failed:", e));
  });
  revalidatePath(page(project.id));
  return { ok: true, message: remake ? "Uploaded. The summary is being made from it — refresh in a minute." : "Uploaded." };
}

export async function deleteProjectFile(fd: FormData) {
  const user = await requirePermission("inventory.projects", "edit");
  const f = await db.projectFile.findUnique({ where: { id: str(fd, "id") } });
  if (!f) return;
  await deleteUpload(f.path);
  await db.projectFile.delete({ where: { id: f.id } });
  await audit(user.id, "delete", "projectFile", f.id, `Deleted project file ${f.title}`);
  revalidatePath(page(f.projectId));
}

/** Makes the summary again from the latest brochure / payment plan (replaces a hand-edited one). */
export async function remakeProjectSummary(_: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("inventory.projects", "edit");
  const id = str(fd, "projectId");
  const files = await db.projectFile.count({ where: { projectId: id, kind: { in: [...SUMMARY_KINDS] } } });
  if (!files) return { error: "Upload a brochure, payment plan or price list first." };
  const facts = await summarizeProject(id, { force: true });
  revalidatePath(page(id));
  return facts ? { ok: true, message: "Summary made again." } : { error: "Couldn't read the files. Write the summary by hand." };
}

export async function saveProjectSummary(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("inventory.projects", "edit");
  const id = str(fd, "projectId");
  const summary = str(fd, "summary").slice(0, 20_000);
  await db.project.update({ where: { id }, data: { summary: summary || null, summaryBy: summary ? "manual" : null, summaryAt: new Date() } });
  await audit(user.id, "update", "project", id, "Edited project summary");
  revalidatePath(page(id));
  return { ok: true, message: "Summary saved." };
}

export async function setProjectManager(fd: FormData) {
  const user = await requirePermission("inventory.projects", "edit");
  const id = str(fd, "projectId");
  const managerId = str(fd, "managerId") || null;
  await db.project.update({ where: { id }, data: { managerId } });
  await audit(user.id, "update", "project", id, managerId ? "Projects manager set" : "Projects manager removed");
  revalidatePath(page(id));
  revalidatePath("/inventory");
}
