// Replacing pages of an uploaded PDF (a developer's brochure → our own cover and back page, or any page swapped for
// a design). A design can be a PDF (its first page is used) or a picture; it is fitted to the size of the page it
// replaces, so the brochure keeps one page size. Server only.
import { PDFDocument } from "pdf-lib";

export type PageDesign = { data: Buffer; type: "pdf" | "png" | "jpg" };
export type Replacement = { page: number; design: PageDesign };

export function designType(name: string, mime: string): PageDesign["type"] | null {
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (mime === "image/png" || /\.png$/i.test(name)) return "png";
  if (mime === "image/jpeg" || /\.jpe?g$/i.test(name)) return "jpg";
  return null;
}

export async function pdfPageCount(buf: Buffer) {
  return (await PDFDocument.load(buf, { ignoreEncryption: true })).getPageCount();
}

/** A copy of the PDF with the given pages (1 = first) replaced by the designs. */
export async function replacePages(original: Buffer, replacements: Replacement[]): Promise<Buffer> {
  const src = await PDFDocument.load(original, { ignoreEncryption: true });
  const total = src.getPageCount();
  const byPage = new Map(replacements.filter((r) => r.page >= 1 && r.page <= total).map((r) => [r.page, r.design]));
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, src.getPageIndices());
  for (let i = 0; i < total; i++) {
    const design = byPage.get(i + 1);
    if (!design) { out.addPage(copied[i]!); continue; }
    const { width, height } = src.getPage(i).getSize();
    const page = out.addPage([width, height]);
    if (design.type === "pdf") {
      const [emb] = await out.embedPdf(design.data, [0]);
      if (!emb) throw new Error("The design PDF has no pages.");
      // Fill the page, keeping the design's proportions (centred).
      const s = Math.min(width / emb.width, height / emb.height);
      page.drawPage(emb, { x: (width - emb.width * s) / 2, y: (height - emb.height * s) / 2, width: emb.width * s, height: emb.height * s });
    } else {
      const img = design.type === "png" ? await out.embedPng(design.data) : await out.embedJpg(design.data);
      // Pictures cover the whole page (cropped at the edges if the shape differs), like a full-bleed print.
      const s = Math.max(width / img.width, height / img.height);
      page.drawImage(img, { x: (width - img.width * s) / 2, y: (height - img.height * s) / 2, width: img.width * s, height: img.height * s });
    }
  }
  out.setTitle(src.getTitle() ?? "");
  return Buffer.from(await out.save());
}
