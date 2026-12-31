"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { deleteUpload, saveUpload } from "@/lib/files";
import { SUMMARY_KINDS, factsFromUploads, summarizeProject } from "@/lib/project-summary";
import { str, type FormState } from "@/lib/utils";
import { addProjectFiles, filesOf } from "@/lib/project-files";
import { clearBigUploads, filesIn } from "@/lib/big-upload";
import { readFile } from "node:fs/promises";
import { resolveUpload } from "@/lib/files";
import { pdfPageCount, replacePages } from "@/lib/pdf-pages";
import { brandFiles, replacementsFrom } from "@/lib/pdf-brand";

const page = (id: string) => `/inventory/projects/${id}`;

/** Inventory → Projects → Files: brochure, payment plan, price list… A brochure / plan / price list remakes the summary. */
export async function uploadProjectFile(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("inventory.projects", "edit");
  const project = await db.project.findUnique({ where: { id: str(fd, "projectId") }, select: { id: true, name: true } });
  if (!project) return { error: "Project not found." };
  const chosen = await filesIn(fd, "file", user.id);
  if (!chosen.length) return { error: "Choose a file (wait for a big one to finish uploading)." };
  // "Put our cover / back page on it": PDFs get those pages replaced before saving.
  const files = await brandFiles(chosen, fd, "brand");
  if ("error" in files) return files;
  const r = await addProjectFiles(project.id, str(fd, "kind"), files, user.id, str(fd, "title"));
  await clearBigUploads(fd, ["file"], user.id);
  if ("error" in r) return { error: r.error };
  const remake = r.remake;
  await audit(user.id, "create", "projectFile", r.ids[0]!, `${r.ids.length} file(s) added to ${project.name}`);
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

/**
 * Replace pages of a project PDF: the first and / or last page (with the uploaded design or the saved company
 * design) and any custom pages, each with its own design. Saved as a new file, or in place of the original.
 */
export async function replaceProjectFilePages(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("inventory.projects", "edit");
  const f = await db.projectFile.findUnique({ where: { id: str(fd, "id") } });
  if (!f || !/\.pdf$/i.test(f.path)) return { error: "Choose a PDF file." };
  const abs = resolveUpload(f.path);
  const original = abs ? await readFile(abs).catch(() => null) : null;
  if (!original) return { error: "The file is missing from the server." };
  let total: number;
  try { total = await pdfPageCount(original); } catch { return { error: "This PDF can't be opened (it may be locked with a password)." }; }

  const reps = await replacementsFrom(fd, total, { save: true });
  if ("error" in reps) return reps;
  if (!reps.length) return { error: "Tick first or last page, or enter a page number." };

  let out: Buffer;
  try { out = await replacePages(original, reps); } catch (e) { console.error("Page replace failed:", e); return { error: "Couldn't replace the pages. Try the design as a PNG or JPG." }; }
  const res = await saveUpload(new File([new Uint8Array(out)], "branded.pdf", { type: "application/pdf" }), `projects/${f.projectId}/files`, { maxBytes: 60_000_000, allowPdf: true });
  if ("error" in res) return res;
  const pagesDone = [...new Set(reps.map((r) => r.page))].sort((a, b) => a - b).join(", ");
  if (fd.get("mode") === "replace") {
    await deleteUpload(f.path);
    await db.projectFile.update({ where: { id: f.id }, data: { path: res.path, size: res.size } });
  } else {
    await db.projectFile.create({ data: { projectId: f.projectId, kind: f.kind, title: `${f.title} (our pages)`.slice(0, 160), path: res.path, size: res.size, text: f.text, uploadedById: user.id } });
  }
  await audit(user.id, "update", "projectFile", f.id, `Replaced page(s) ${pagesDone} of ${f.title}`);
  revalidatePath(page(f.projectId));
  return { ok: true, message: `Page${reps.length === 1 ? "" : "s"} ${pagesDone} replaced.` };
}

/** New project form: read the chosen brochure / payment plan (not saved yet) and send back the details to fill in. */
/** Projects → AI mode (Super Admins only): reads every uploaded brochure / payment plan into the project's facts. */
export async function aiReadProject(fd: FormData): Promise<{ facts: import("@/lib/project-summary").ProjectFacts; by: "ai" | "text" } | { error: string }> {
  const user = await requirePermission("inventory.projects", "create");
  if (!user.isSuperAdmin) return { error: "AI mode is for Super Admins only." };
  const files = await filesIn(fd, "file", user.id);
  const pasted = String(fd.get("text") ?? "");
  if (!files.length && !pasted.trim()) return { error: "Choose the brochure and payment plan files, or paste the project's details." };
  const r = await factsFromUploads(files, 8, pasted).catch((e) => { console.error("AI mode: reading the files failed:", e); return null; });
  return r ?? { error: "Couldn't read these files. Check they're PDFs or pictures, or fill the project by hand." };
}

export async function readProjectDocs(fd: FormData): Promise<{ facts: import("@/lib/project-summary").ProjectFacts; by: "ai" | "text" } | { error: string }> {
  await requirePermission("inventory.projects", "create");
  const files = filesOf(fd, "file");
  if (!files.length) return { error: "Choose the brochure or payment plan first." };
  const r = await factsFromUploads(files).catch((e) => { console.error("Reading project documents failed:", e); return null; });
  return r ?? { error: "Couldn't read any text in these files. Fill the details by hand." };
}
