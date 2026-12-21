// Free bill reading (OCR) in the browser: the photo is read with Tesseract (no key, no cost), then the text is searched
// for the total, date, shop, bill number, NTN, phone and tax. Client-safe; the reading itself runs on the device.

export type BillRead = { amount: number | null; date: string | null; payee: string | null; billNo: string | null; vendorNtn: string | null; vendorPhone: string | null; taxAmount: number | null; billDetails: string | null };

const num = (s: string | undefined) => { if (!s) return null; const n = Number(s.replace(/[,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);
const AMOUNT = "(?:rs\\.?|pkr|aed|\\$)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)";

/** Finds the bill's details in the text read from it. */
export function parseBillText(text: string): BillRead {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const all = lines.join("\n");
  const find = (re: RegExp) => { for (const l of lines) { const m = l.match(re); if (m) return m; } return null; };

  // Total: grand / net total first, then the last plain "total" line, else the biggest amount on the bill.
  let amount: number | null = null;
  for (const re of [new RegExp(`(?:grand\\s*total|net\\s*(?:total|payable|amount)|amount\\s*(?:payable|due)|total\\s*(?:amount|payable|due)|balance\\s*due)\\W*${AMOUNT}`, "i")]) {
    const m = find(re); if (m) amount = num(m[1]);
  }
  if (!amount) {
    const totals = lines.map((l) => l.match(new RegExp(`\\btotal\\b(?!\\s*(?:items?|qty|quantity))\\W*${AMOUNT}`, "i"))).filter(Boolean) as RegExpMatchArray[];
    if (totals.length) amount = num(totals[totals.length - 1]![1]);
  }
  if (!amount) {
    const nums = [...all.matchAll(/([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})/g)].map((m) => num(m[1])).filter((n): n is number => !!n && n < 1e8);
    if (nums.length) amount = Math.max(...nums);
  }

  // Date: 12/11/2026 (day first, as in Pakistan), 2026-11-12, 12 Nov 2026, Nov 12, 2026.
  let date: string | null = null;
  const d1 = all.match(/\b([0-3]?\d)[/.-]([01]?\d)[/.-](\d{2,4})\b/);
  const d2 = all.match(/\b(20\d{2})[/.-]([01]?\d)[/.-]([0-3]?\d)\b/);
  const d3 = all.match(/\b([0-3]?\d)[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]*(\d{2,4})\b/i);
  const d4 = all.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+([0-3]?\d),?\s+(\d{4})\b/i);
  const yr = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  if (d2) date = iso(Number(d2[1]), Number(d2[2]), Number(d2[3]));
  if (!date && d1) date = iso(yr(d1[3]!), Number(d1[2]), Number(d1[1]));
  if (!date && d3) date = iso(yr(d3[3]!), MONTHS.indexOf(d3[2]!.toLowerCase().slice(0, 3)) + 1, Number(d3[1]));
  if (!date && d4) date = iso(Number(d4[3]), MONTHS.indexOf(d4[1]!.toLowerCase().slice(0, 3)) + 1, Number(d4[2]));

  // "Invoice No: INV-0871", "Reference No 0400…", "Receipt # 552" (needs No / # / Number, and a digit in it).
  const billNo = lines.map((l) => l.match(/\b(?:invoice|inv|bill|receipt|rcpt|order|ref(?:erence)?|voucher|txn|transaction)\b\.?\s*(?:no\.?|number|num|#|id)\s*[:#.-]?\s*([A-Z0-9][A-Z0-9/-]{2,})/i)?.[1]).find((x) => x && /\d/.test(x)) ?? null;
  const vendorNtn = find(/\b(?:NTN|N\.T\.N|STRN|GST\s*No)\W*([0-9][0-9-]{5,})/i)?.[1] ?? null;
  const vendorPhone = find(/(?<![\d])((?:\+92|0092|0)\s?3\d{2}[\s-]?\d{7}|(?:\+92|0)\s?(?:21|42|51|22|41|61|91)[\s-]\d{7,8}|\+971\s?(?:4|5\d)[\s-]?\d{7})(?![\d])/)?.[1]?.replace(/\s+/g, " ") ?? null;
  // "GST 18% 486.00": skip the rate, take the amount.
  const tax = find(new RegExp(`\\b(?:gst|sales\\s*tax|s\\.?\\s*tax|vat|tax|fbr\\s*fee)\\b(?![^0-9]*no)[^0-9]{0,15}(?:[0-9]+(?:\\.[0-9]+)?\\s*%[^0-9]{0,10})?${AMOUNT}(?!\\s*%)`, "i"));
  const taxAmount = tax ? num(tax[1]) : null;
  // Shop: the first line near the top that's mostly letters (not a date, number, address or "tax invoice").
  const payee = lines.slice(0, 6).find((l) => /[A-Za-z]{3,}/.test(l) && (l.match(/\d/g)?.length ?? 0) < 4 && !/invoice|receipt|bill|tax|ntn|date|tel|phone|address|cash memo|customer/i.test(l))?.slice(0, 80) ?? null;
  return { amount, date, payee, billNo, vendorNtn, vendorPhone, taxAmount: taxAmount && amount && taxAmount < amount ? taxAmount : null, billDetails: lines.join("\n").slice(0, 1500) || null };
}

/** Reads a bill photo on this device. Images only (a PDF can't be read this way). */
/** The text of a PDF (receipts and bills downloaded from websites have real text, no reading of pictures needed). */
export async function pdfText(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/ocr/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 5); i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    // Keep line breaks where the text moves down the page, so "Amount" and its value stay on one line.
    let last = -1, line = "";
    for (const it of c.items as { str: string; transform: number[] }[]) {
      const y = Math.round(it.transform[5] ?? 0);
      if (last !== -1 && Math.abs(y - last) > 3) { pages.push(line); line = ""; }
      line += (line ? " " : "") + it.str; last = y;
    }
    if (line) pages.push(line);
  }
  return pages.join("\n");
}

/** A picture made ready for reading: 1,600–2,400 px wide (small phone shots are enlarged), grey, a little more contrast. */
async function prepared(src: Blob | HTMLCanvasElement): Promise<Blob | HTMLCanvasElement> {
  let w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  if (src instanceof HTMLCanvasElement) { w = src.width; h = src.height; draw = (ctx, cw, ch) => ctx.drawImage(src, 0, 0, cw, ch); }
  else {
    const bmp = await createImageBitmap(src).catch(() => null);
    if (!bmp) return src; // a format the browser can't open: let the reader try it as it is
    w = bmp.width; h = bmp.height; draw = (ctx, cw, ch) => ctx.drawImage(bmp, 0, 0, cw, ch);
  }
  const scale = w < 1600 ? 1600 / w : w > 2400 ? 2400 / w : 1;
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.filter = "grayscale(1) contrast(1.35)";
  draw(ctx, c.width, c.height);
  return c;
}

/** The pages of a scanned (picture-only) PDF as canvases, for reading. */
async function pdfPagesAsPictures(file: File, max = 2) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/ocr/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: HTMLCanvasElement[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, max); i++) {
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(4, 2000 / vp1.width) });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
    out.push(c);
  }
  await doc.destroy();
  return out;
}

/**
 * Reads a bill on this device, free: a PDF's own text, or — for photos and scanned PDFs — the picture with Tesseract
 * after enlarging and cleaning it up. HEIC or other formats the browser can't open are tried as they are.
 */
export async function readBillOnDevice(file: File, onProgress?: (p: number) => void): Promise<BillRead | null> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  let pictures: (Blob | HTMLCanvasElement)[] = [];
  if (isPdf) {
    onProgress?.(0.1);
    const text = await pdfText(file).catch(() => "");
    if (text.replace(/\s+/g, "").length > 15) { onProgress?.(1); return parseBillText(text); }
    pictures = await pdfPagesAsPictures(file).catch(() => []); // scanned PDF: read its pages as pictures
    if (!pictures.length) return null;
  } else if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name)) pictures = [file];
  else return null;
  const { createWorker } = await import("tesseract.js");
  // Everything is served by AMS itself (public/ocr, copied at build), so it works without outside websites.
  let page = 0;
  const worker = await createWorker("eng", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", logger: (m: { status: string; progress: number }) => { if (m.status === "recognizing text") onProgress?.((page + m.progress) / pictures.length); } });
  try {
    // Bills are one column of lines of different sizes.
    await worker.setParameters({ tessedit_pageseg_mode: "4" as never, preserve_interword_spaces: "1" });
    const texts: string[] = [];
    for (const p of pictures) {
      const { data } = await worker.recognize(await prepared(p));
      texts.push(data.text ?? "");
      page++;
    }
    return parseBillText(texts.join("\n"));
  } finally {
    await worker.terminate();
  }
}
