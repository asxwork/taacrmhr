// Reading the text of an attached bill on the server (OCR), so every bill's text is kept in its own field and can be
// searched: photos are read with Tesseract (language data shipped in public/ocr, no outside service), PDFs give their
// own text. Runs after the save has replied (never slows saving). Server only.
import path from "node:path";
import { readFile } from "node:fs/promises";
import { db } from "./db";
import { previewOf, resolveUpload } from "./files";

type W = { recognize: (img: Buffer) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> };
let worker: Promise<W> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let idle: ReturnType<typeof setTimeout> | null = null;

async function getWorker(): Promise<W> {
  if (!worker) {
    worker = (async () => {
      // Without its engine file the reader throws outside any try (it stopped the whole app): check first.
      const { existsSync } = await import("node:fs");
      const core = path.join(process.cwd(), "node_modules", "tesseract.js-core");
      if (!["tesseract-core-simd.wasm", "tesseract-core.wasm", "tesseract-core-simd-lstm.wasm", "tesseract-core-lstm.wasm"].every((f) => existsSync(path.join(core, f)))) throw new Error("Bill reader engine files are missing on the server");
      const { createWorker } = await import("tesseract.js");
      return (await createWorker("eng", 1, { langPath: path.join(process.cwd(), "public", "ocr"), cachePath: path.join(process.cwd(), ".ocr-cache"), gzip: true })) as unknown as W;
    })().catch((e) => { worker = null; throw e; });
  }
  return worker;
}
/** One reading at a time (shared hosting has few threads); the worker is closed after 2 idle minutes. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run.finally(() => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => { const w = worker; worker = null; void w?.then((x) => x.terminate()).catch(() => {}); }, 120_000);
  });
}

const tidy = (t: string) => t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20_000);

async function pdfText(buf: Buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false }).promise;
  const out: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 8); i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    let last = -1, line = "";
    for (const it of c.items as { str: string; transform: number[] }[]) {
      const y = Math.round(it.transform[5] ?? 0);
      if (last !== -1 && Math.abs(y - last) > 3) { out.push(line); line = ""; }
      line += (line ? " " : "") + it.str; last = y;
    }
    if (line) out.push(line);
  }
  return out.join("\n");
}

/** The text on a bill: a photo's file contents, or a PDF's (with a picture-only PDF, its saved preview is read). */
export async function readBillText(buf: Buffer, opts: { pdf?: boolean; previewPath?: string | null } = {}): Promise<string> {
  try {
    if (opts.pdf || buf.subarray(0, 1024).includes("%PDF-")) {
      const t = tidy(await pdfText(buf).catch(() => ""));
      if (t.length > 15) return t;
      const prev = opts.previewPath ? await readFile(opts.previewPath).catch(() => null) : null;
      return prev ? tidy((await serial(async () => (await getWorker()).recognize(prev))).data.text) : "";
    }
    return tidy((await serial(async () => (await getWorker()).recognize(buf))).data.text);
  } catch (e) {
    console.error("Bill reading failed:", e);
    return "";
  }
}

/** Reads one saved Finance proof and keeps its text; the entry's bill text is all its proofs' text together. */
export async function ocrProof(proofId: string, original?: Buffer | null) {
  const p = await db.finProof.findUnique({ where: { id: proofId } });
  if (!p) return;
  const abs = resolveUpload(p.path);
  const buf = original ?? (abs ? await readFile(abs).catch(() => null) : null);
  if (!buf) return;
  const prevAbs = /\.pdf$/i.test(p.path) ? resolveUpload(previewOf(p.path)) : null;
  const text = await readBillText(buf, { pdf: !original && /\.pdf$/i.test(p.path), previewPath: prevAbs });
  await db.finProof.update({ where: { id: p.id }, data: { ocrText: text || "" } });
  await refreshEntryText(p.entryId);
}

export async function refreshEntryText(entryId: string) {
  const proofs = await db.finProof.findMany({ where: { entryId }, orderBy: { createdAt: "asc" }, select: { name: true, ocrText: true } });
  const parts = proofs.filter((x) => x.ocrText?.trim()).map((x) => (proofs.length > 1 ? `── ${x.name} ──\n${x.ocrText}` : x.ocrText!));
  await db.finEntry.update({ where: { id: entryId }, data: { ocrText: parts.join("\n\n") || null } });
}

/** Older bills with no text yet (Finance → Settings "Read older bills"): read in the background, a batch at a time. */
export async function ocrOlderProofs(limit = 300) {
  const todo = await db.finProof.findMany({ where: { ocrText: null }, orderBy: { createdAt: "desc" }, take: limit, select: { id: true } });
  let n = 0;
  for (const t of todo) { await ocrProof(t.id); n++; }
  return { done: n, left: await db.finProof.count({ where: { ocrText: null } }) };
}
