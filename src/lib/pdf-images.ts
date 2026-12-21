// Pulls the pictures out of a brochure PDF, in the browser (Inventory → Projects → AI mode). Each page's embedded
// images big enough to be photos (renders, elevations, floor plans) are taken as they are; a page that is one designed
// picture with little text (and no big embedded image) is taken as a whole page. Client only.

export type PulledImage = { id: string; blob: Blob; url: string; w: number; h: number; page: number; file: string; kind: "image" | "page" };

const MIN_W = 500, MIN_H = 350, MAX_SIDE = 2000, MAX_IMAGES = 40;

function toBlob(c: HTMLCanvasElement) {
  return new Promise<Blob | null>((ok) => c.toBlob((b) => ok(b), "image/jpeg", 0.86));
}
function fit(w: number, h: number) {
  const s = Math.min(1, MAX_SIDE / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

/** A pdf.js image object onto a canvas (ImageBitmap, or raw pixels: 1 = 1-bit grey, 2 = RGB, 3 = RGBA). */
function drawImageObject(img: { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8ClampedArray | Uint8Array; kind?: number }) {
  const { w, h } = fit(img.width, img.height);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  if (img.bitmap) { ctx.drawImage(img.bitmap, 0, 0, w, h); return c; }
  if (!img.data) return null;
  const full = document.createElement("canvas");
  full.width = img.width; full.height = img.height;
  const fctx = full.getContext("2d")!;
  const out = fctx.createImageData(img.width, img.height);
  const px = img.width * img.height, d = img.data;
  if (img.kind === 3) out.data.set(d.subarray(0, px * 4));
  else if (img.kind === 2) for (let i = 0, j = 0; i < px; i++) { out.data[j++] = d[i * 3]!; out.data[j++] = d[i * 3 + 1]!; out.data[j++] = d[i * 3 + 2]!; out.data[j++] = 255; }
  else return null; // 1-bit masks / scans: not photos
  fctx.putImageData(out, 0, 0);
  ctx.drawImage(full, 0, 0, w, h);
  return c;
}

export async function pullImagesFromPdf(file: File, onProgress?: (done: number, total: number) => void): Promise<PulledImage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/ocr/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: PulledImage[] = [];
  const seen = new Set<string>();
  const pages = Math.min(doc.numPages, 60);
  for (let n = 1; n <= pages && out.length < MAX_IMAGES; n++) {
    onProgress?.(n, pages);
    const page = await doc.getPage(n);
    const ops = await page.getOperatorList();
    let took = 0;
    for (let i = 0; i < ops.fnArray.length && out.length < MAX_IMAGES; i++) {
      if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
      const name = String((ops.argsArray[i] as unknown[])[0]);
      if (seen.has(name)) continue;
      seen.add(name);
      const store = name.startsWith("g_") ? page.commonObjs : page.objs;
      const img = await new Promise<Parameters<typeof drawImageObject>[0] | null>((ok) => { try { store.get(name, ok); } catch { ok(null); } setTimeout(() => ok(null), 4000); });
      if (!img || img.width < MIN_W || img.height < MIN_H) continue;
      const c = drawImageObject(img);
      const blob = c && (await toBlob(c));
      if (!blob) continue;
      out.push({ id: `${file.name}-${n}-${name}`, blob, url: URL.createObjectURL(blob), w: c!.width, h: c!.height, page: n, file: file.name, kind: "image" });
      took++;
    }
    // No big picture inside, but hardly any text: the page itself is the picture (a designed render / layout).
    if (!took) {
      const words = (await page.getTextContent()).items.length;
      if (words < 40) {
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(3, 1600 / vp1.width) });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        await page.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
        const blob = await toBlob(c);
        if (blob) out.push({ id: `${file.name}-${n}-page`, blob, url: URL.createObjectURL(blob), w: c.width, h: c.height, page: n, file: file.name, kind: "page" });
      }
    }
    page.cleanup();
  }
  await doc.destroy();
  return out;
}
