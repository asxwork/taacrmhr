import { readFile } from "node:fs/promises";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db";
import { resolveUpload } from "@/lib/files";
import { pdfPageCount, replacePages } from "@/lib/pdf-pages";
import { replacementsFrom } from "@/lib/pdf-brand";

// Preview of a project PDF with its pages replaced (our cover / back page, custom pages), before anything is saved.
// The PDF is a project file (`fileId`) or one being uploaded (`file`). Nothing is stored.
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!can(user, "inventory.projects", "edit") && !can(user, "inventory.projects", "create")) return new Response("Forbidden", { status: 403 });
  const fd = await req.formData();
  let original: Buffer | null = null;
  const up = fd.get("file");
  if (up instanceof File && up.size > 0) {
    if (up.size > 60_000_000) return Response.json({ error: "The PDF is larger than 60 MB." }, { status: 400 });
    original = Buffer.from(await up.arrayBuffer());
  } else {
    const f = await db.projectFile.findUnique({ where: { id: String(fd.get("fileId") ?? "") } });
    const abs = f ? resolveUpload(f.path) : null;
    original = abs ? await readFile(abs).catch(() => null) : null;
  }
  if (!original) return Response.json({ error: "Choose a PDF first." }, { status: 400 });
  let total: number;
  try { total = await pdfPageCount(original); } catch { return Response.json({ error: "This PDF can't be opened (it may be locked with a password)." }, { status: 400 }); }
  const reps = await replacementsFrom(fd, total);
  if ("error" in reps) return Response.json(reps, { status: 400 });
  if (!reps.length) return Response.json({ error: "Tick first or last page, or enter a page number." }, { status: 400 });
  try {
    const out = await replacePages(original, reps);
    return new Response(new Uint8Array(out), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=preview.pdf", "Cache-Control": "no-store", "X-Pages": String(total) } });
  } catch (e) {
    console.error("PDF preview failed:", e);
    return Response.json({ error: "Couldn't replace the pages. Try the design as a PNG or JPG." }, { status: 400 });
  }
}
