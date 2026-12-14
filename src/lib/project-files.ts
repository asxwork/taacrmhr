// Saving files on a project (brochure, payment plan, price list…), shared by the project form and the Files card.
// Reading their text and remaking the summary runs after the reply, so uploading never waits for it. Server only.
import { after } from "next/server";
import { db } from "./db";
import { saveUpload } from "./files";
import { PROJECT_FILE_KINDS } from "./inventory-shared";
import { SUMMARY_KINDS, readProjectFileText, summarizeProject } from "./project-summary";

export async function addProjectFiles(projectId: string, kindIn: string, files: File[], userId: string, title?: string): Promise<{ ids: string[]; remake: boolean } | { error: string }> {
  const kind = (PROJECT_FILE_KINDS.map((k) => k.value) as string[]).includes(kindIn) ? kindIn : "other";
  const label = PROJECT_FILE_KINDS.find((k) => k.value === kind)!.label;
  const ids: string[] = [];
  for (const file of files.slice(0, 10)) {
    const res = await saveUpload(file, `projects/${projectId}/files`, { maxBytes: 120_000_000, allowPdf: true });
    if ("error" in res) return { error: `${file.name}: ${res.error}` };
    const f = await db.projectFile.create({ data: { projectId, kind, title: (files.length === 1 && title) || file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120) || label, path: res.path, size: res.size, uploadedById: userId } });
    ids.push(f.id);
  }
  const remake = (SUMMARY_KINDS as readonly string[]).includes(kind);
  after(async () => {
    for (const id of ids) await readProjectFileText(id).catch((e) => console.error("Project file reading failed:", e));
    if (remake) await summarizeProject(projectId).catch((e) => console.error("Project summary failed:", e));
  });
  return { ids, remake };
}

export const filesOf = (fd: FormData, name: string) => fd.getAll(name).filter((f): f is File => f instanceof File && f.size > 0);
