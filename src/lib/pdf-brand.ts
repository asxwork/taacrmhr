// Which pages of a project PDF to replace, from a form: the first / last page (an uploaded design, or the saved
// company cover / back page) and custom pages each with their own design. Used when saving and for the preview.
// Server only.
import { readFile } from "node:fs/promises";
import { db } from "./db";
import { resolveUpload, saveUpload } from "./files";
import { DESIGN_KEYS } from "./inventory-shared";
import { designType, pdfPageCount, replacePages, type PageDesign, type Replacement } from "./pdf-pages";

async function designFrom(file: FormDataEntryValue | null): Promise<PageDesign | { error: string } | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > 20_000_000) return { error: `${file.name} is larger than 20 MB.` };
  const type = designType(file.name, file.type);
  if (!type) return { error: `${file.name}: use a PDF, PNG or JPG design.` };
  return { data: Buffer.from(await file.arrayBuffer()), type };
}

export async function savedDesign(which: keyof typeof DESIGN_KEYS): Promise<PageDesign | null> {
  const rel = (await db.setting.findUnique({ where: { key: DESIGN_KEYS[which] } }))?.value;
  const abs = rel ? resolveUpload(rel) : null;
  const data = abs ? await readFile(abs).catch(() => null) : null;
  const type = rel ? designType(rel, "") : null;
  return data && type ? { data, type } : null;
}

/**
 * The replacements asked for in the form. `save`: also keep a newly uploaded first / last design as the company
 * design when its "Save this design" box is ticked (not for a preview).
 */
export async function replacementsFrom(fd: FormData, total: number, opts: { save?: boolean; prefix?: string } = {}): Promise<Replacement[] | { error: string }> {
  const p = opts.prefix ?? "";
  const reps: Replacement[] = [];
  for (const which of ["first", "last"] as const) {
    if (fd.get(`${p}${which}`) !== "on") continue;
    const up = await designFrom(fd.get(`${p}${which}Design`));
    if (up && "error" in up) return up;
    const design = up ?? (await savedDesign(which));
    if (!design) return { error: `Upload a design for the ${which} page (no saved ${which === "first" ? "cover" : "back page"} yet).` };
    if (up && opts.save && fd.get(`${p}${which}Save`) === "on") {
      const res = await saveUpload(fd.get(`${p}${which}Design`) as File, "branding", { maxBytes: 20_000_000, allowPdf: true });
      if (!("error" in res)) await db.setting.upsert({ where: { key: DESIGN_KEYS[which] }, update: { value: res.path }, create: { key: DESIGN_KEYS[which], value: res.path } });
    }
    reps.push({ page: which === "first" ? 1 : total, design });
  }
  for (let i = 0; i < 6; i++) {
    const pages = String(fd.get(`${p}custom${i}Pages`) ?? "").trim();
    if (!pages) continue;
    const design = await designFrom(fd.get(`${p}custom${i}Design`));
    if (!design) return { error: `Upload the design for page(s) ${pages}.` };
    if ("error" in design) return design;
    // "3", "3,5" or "4-6"
    for (const part of pages.split(",")) {
      const [a, b] = part.split("-").map((x) => Number(x.trim()));
      if (!a || a < 1 || a > total || (b && (b < a || b > total))) return { error: `Page ${part.trim()} isn't in this PDF (it has ${total} pages).` };
      for (let n = a; n <= (b || a); n++) reps.push({ page: n, design });
    }
  }
  return reps;
}

/**
 * Upload with our pages: when the form ticks `<prefix>first` / `<prefix>last` (or custom pages), each PDF among the
 * files gets those pages replaced before it is saved. Pictures and other files pass through unchanged.
 */
export async function brandFiles(files: File[], fd: FormData, prefix: string): Promise<File[] | { error: string }> {
  const wanted = fd.get(`${prefix}first`) === "on" || fd.get(`${prefix}last`) === "on" || [0, 1, 2, 3, 4, 5].some((i) => String(fd.get(`${prefix}custom${i}Pages`) ?? "").trim());
  if (!wanted) return files;
  const out: File[] = [];
  for (const f of files) {
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { out.push(f); continue; }
    const buf = Buffer.from(await f.arrayBuffer());
    let total: number;
    try { total = await pdfPageCount(buf); } catch { return { error: `${f.name} can't be opened (it may be locked with a password).` }; }
    const reps = await replacementsFrom(fd, total, { prefix, save: true });
    if ("error" in reps) return reps;
    try { out.push(new File([new Uint8Array(await replacePages(buf, reps))], f.name, { type: "application/pdf" })); }
    catch (e) { console.error("Page replace on upload failed:", e); return { error: `Couldn't replace pages in ${f.name}. Try the design as a PNG or JPG.` }; }
  }
  return out;
}
