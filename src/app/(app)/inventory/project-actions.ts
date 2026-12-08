"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { deleteUpload, saveUpload } from "@/lib/files";
import { DESIGN_KEYS, PROJECT_FILE_KINDS } from "@/lib/inventory-shared";
import { SUMMARY_KINDS, readProjectFileText, summarizeProject } from "@/lib/project-summary";
import { str, type FormState } from "@/lib/utils";
import { readFile } from "node:fs/promises";
import { resolveUpload } from "@/lib/files";
import { designType, pdfPageCount, replacePages, type PageDesign, type Replacement } from "@/lib/pdf-pages";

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

async function designFrom(file: FormDataEntryValue | null): Promise<PageDesign | { error: string } | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > 20_000_000) return { error: `${file.name} is larger than 20 MB.` };
  const type = designType(file.name, file.type);
  if (!type) return { error: `${file.name}: use a PDF, PNG or JPG design.` };
  return { data: Buffer.from(await file.arrayBuffer()), type };
}

async function savedDesign(which: keyof typeof DESIGN_KEYS): Promise<PageDesign | null> {
  const rel = (await db.setting.findUnique({ where: { key: DESIGN_KEYS[which] } }))?.value;
  const abs = rel ? resolveUpload(rel) : null;
  const data = abs ? await readFile(abs).catch(() => null) : null;
  const type = rel ? designType(rel, "") : null;
  return data && type ? { data, type } : null;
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

  const reps: Replacement[] = [];
  for (const which of ["first", "last"] as const) {
    if (fd.get(which) !== "on") continue;
    const up = await designFrom(fd.get(`${which}Design`));
    if (up && "error" in up) return up;
    const design = up ?? (await savedDesign(which));
    if (!design) return { error: `Upload a design for the ${which} page.` };
    if (up && fd.get(`${which}Save`) === "on") {
      const res = await saveUpload(fd.get(`${which}Design`) as File, "branding", { maxBytes: 20_000_000, allowPdf: true });
      if (!("error" in res)) await db.setting.upsert({ where: { key: DESIGN_KEYS[which] }, update: { value: res.path }, create: { key: DESIGN_KEYS[which], value: res.path } });
    }
    reps.push({ page: which === "first" ? 1 : total, design });
  }
  for (let i = 0; i < 6; i++) {
    const pages = str(fd, `custom${i}Pages`);
    if (!pages) continue;
    const design = await designFrom(fd.get(`custom${i}Design`));
    if (!design) return { error: `Upload the design for page(s) ${pages}.` };
    if ("error" in design) return design;
    // "3", "3,5" or "4-6"
    for (const part of pages.split(",")) {
      const [a, b] = part.split("-").map((x) => Number(x.trim()));
      if (!a || a < 1 || a > total || (b && (b < a || b > total))) return { error: `Page ${part.trim()} isn't in this PDF (it has ${total} pages).` };
      for (let p = a; p <= (b || a); p++) reps.push({ page: p, design });
    }
  }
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
