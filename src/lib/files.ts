import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { accessSync, constants, existsSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";

/** Where uploads used to be kept: inside the app folder, which the host rebuilds on every deploy. */
export const OLD_UPLOAD_ROOT = path.join(process.cwd(), "uploads");

/**
 * Uploads (photos, bills, documents…) live outside /public and are served by /api/files (signed-in users only).
 * On the live server they're kept OUTSIDE the app folder (~/ams-uploads), because every deploy rebuilds the app
 * folder and files saved inside it were lost. UPLOAD_DIR overrides; locally it stays ./uploads.
 */
function uploadRoot() {
  if (process.env.UPLOAD_DIR) return path.resolve(process.env.UPLOAD_DIR);
  if (!(process.env.DATABASE_URL ?? "").startsWith("mysql://")) return OLD_UPLOAD_ROOT;
  const inApp = (d: string) => d === process.cwd() || d.startsWith(process.cwd() + path.sep);
  const candidates = [homedir() && path.join(homedir(), "ams-uploads"), path.resolve(process.cwd(), "..", "ams-uploads")].filter((d): d is string => !!d && !inApp(d));
  for (const dir of candidates) {
    try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); return dir; } catch { /* not writable here: try the next */ }
  }
  return OLD_UPLOAD_ROOT;
}
export const UPLOAD_ROOT = uploadRoot();

const IMAGE_SIGNATURES: [string, number[]][] = [
  ["jpg", [0xff, 0xd8, 0xff]],
  ["png", [0x89, 0x50, 0x4e, 0x47]],
  ["webp", [0x52, 0x49, 0x46, 0x46]], // RIFF…WEBP, checked below
  ["pdf", [0x25, 0x50, 0x44, 0x46]], // %PDF
];

/** Images only (JPG/PNG/WebP). */
export async function saveImage(file: File, dir: string, maxBytes = 5_000_000) {
  const res = await saveUpload(file, dir, { maxBytes, allowPdf: false });
  if (!("error" in res)) await optimizeImage(res).catch((e) => console.error("Photo compression skipped:", e));
  return res;
}

/**
 * A saved photo made web-ready once: turned upright, at most 2,560 px on its long side, re-saved as a good-quality
 * JPEG (PNG / WebP keep their format). Only replaces the file when that makes it smaller. Big phone photos (5–10 MB)
 * usually end up around 0.4–0.8 MB with no visible loss.
 */
async function optimizeImage(res: { path: string; size: number }) {
  const abs = path.join(UPLOAD_ROOT, res.path);
  const sharp = (await import("sharp")).default;
  const img = sharp(await readFile(abs), { failOn: "none" }).rotate().resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true });
  const ext = res.path.split(".").pop()!.toLowerCase();
  const out = ext === "png" ? await img.png({ compressionLevel: 9, palette: false }).toBuffer() : ext === "webp" ? await img.webp({ quality: 86 }).toBuffer() : await img.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  if (out.length < res.size) { await writeFile(abs, out); res.size = out.length; }
}

/** Validates by content (not just extension) and saves under `dir`. Returns the relative path or an error. */
export async function saveUpload(file: File, dir: string, opts: { maxBytes?: number; allowPdf?: boolean; /** Save photos as a PDF (with a small preview picture next to it). */ toPdf?: boolean } = {}): Promise<{ path: string; size: number } | { error: string }> {
  const maxBytes = opts.maxBytes ?? 5_000_000;
  if (file.size === 0) return { error: "Empty file." };
  if (file.size > maxBytes) return { error: `${file.name} is larger than ${Math.round(maxBytes / 1e6)} MB.` };
  const buf = Buffer.from(await file.arrayBuffer());
  let ext = IMAGE_SIGNATURES.find(([, sig]) => sig.every((b, i) => buf[i] === b))?.[0];
  // Many invoice systems put a few bytes (BOM, blank lines, a header) before "%PDF-"; the PDF format allows it in the first 1 KB.
  if (!ext && buf.subarray(0, 1024).includes("%PDF-")) ext = "pdf";
  if (!ext || (ext === "webp" && buf.subarray(8, 12).toString() !== "WEBP") || (ext === "pdf" && !opts.allowPdf)) {
    return { error: `${file.name} is not a ${opts.allowPdf ? "PDF, JPG, PNG or WebP file" : "JPG, PNG or WebP image"}.` };
  }

  const base = path.posix.join(dir, `${Date.now()}-${randomBytes(6).toString("hex")}`);
  if (opts.toPdf && ext !== "pdf") {
    // Photos become a one-page PDF (easy to download, print and send); the preview keeps thumbnails working.
    const pdf = await imageToPdf(buf).catch((e) => { console.error("Image to PDF failed:", e); return null; });
    if (pdf) {
      const rel = `${base}.pdf`;
      await mkdir(path.dirname(path.join(UPLOAD_ROOT, rel)), { recursive: true });
      await writeFile(path.join(UPLOAD_ROOT, rel), pdf.pdf);
      await writeFile(path.join(UPLOAD_ROOT, previewOf(rel)), pdf.preview).catch(() => {});
      return { path: rel, size: pdf.pdf.length };
    }
  }
  const rel = `${base}.${ext}`;
  const abs = path.join(UPLOAD_ROOT, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, buf);
  return { path: rel, size: buf.length };
}

/** The preview picture kept next to a PDF made from a photo. */
export const previewOf = (rel: string) => rel.replace(/\.pdf$/i, ".preview.jpg");

/** A photo as a one-page PDF (turned upright, at most 2000 px, JPEG inside), plus an 800 px preview. */
async function imageToPdf(buf: Buffer) {
  const sharp = (await import("sharp")).default;
  const img = await sharp(buf).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  const meta = await sharp(img).metadata();
  const w = (meta.width ?? 1000) * 0.75, h = (meta.height ?? 1400) * 0.75; // pixels → points
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: [w, h], orientation: w > h ? "landscape" : "portrait", compress: true });
  doc.addImage(new Uint8Array(img), "JPEG", 0, 0, w, h);
  const preview = await sharp(img).resize({ width: 800, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
  return { pdf: Buffer.from(doc.output("arraybuffer")), preview };
}

/**
 * "Deletes" an upload: the file goes to the recycle bin (.trash/<date>/…) for 30 days instead of being removed, so a
 * wrong delete can be undone (Settings → System health). Its Google Drive copy follows it.
 */
export async function deleteUpload(rel: string) {
  const abs = resolveUpload(rel);
  if (!abs || !abs.startsWith(UPLOAD_ROOT + path.sep)) return; // never touch the live folder a test site reads from
  const clean = path.relative(UPLOAD_ROOT, abs);
  if (clean.startsWith(".trash" + path.sep)) { await unlink(abs).catch(() => {}); return; }
  const binRel = path.join(".trash", new Date().toISOString().slice(0, 10), clean);
  const bin = path.join(UPLOAD_ROOT, binRel);
  try {
    await mkdir(path.dirname(bin), { recursive: true });
    await rename(abs, bin);
    const { db } = await import("./db");
    await db.fileCopy.updateMany({ where: { path: clean.split(path.sep).join("/") }, data: { path: binRel.split(path.sep).join("/") } }).catch(() => {});
  } catch { await unlink(abs).catch(() => {}); }
}

/** Maps a relative upload path to disk, refusing anything that escapes UPLOAD_ROOT. */
export function resolveUpload(rel: string) {
  const abs = path.resolve(UPLOAD_ROOT, rel);
  if (!abs.startsWith(UPLOAD_ROOT + path.sep)) return null;
  // Test site: a file it doesn't have is read from the live site's folder (read only — never written or deleted).
  const fallback = process.env.UPLOAD_READ_FALLBACK ? path.resolve(process.env.UPLOAD_READ_FALLBACK) : null;
  if (fallback && !existsSync(abs)) {
    const live = path.resolve(fallback, rel);
    if (live.startsWith(fallback + path.sep) && existsSync(live)) return live;
  }
  return abs;
}

/** Link to an upload; `w` asks for a smaller copy of a photo (64, 160, 400, 800 or 1200 px wide). */
export const fileUrl = (rel: string, w?: number) => `/api/files/${rel}${w ? `?w=${w}` : ""}`;

/** A drawn signature (canvas PNG data URL) saved as a file. Only real PNGs up to 500 KB. */
export async function saveSignature(dataUrl: string, dir: string): Promise<string | null> {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!m) return null;
  const buf = Buffer.from(m[1]!, "base64");
  if (buf.length < 100 || buf.length > 500_000 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const rel = path.posix.join(dir, `${Date.now()}-${randomBytes(6).toString("hex")}.png`);
  const abs = path.join(UPLOAD_ROOT, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, buf);
  return rel;
}

/** An uploaded image as a data: URL, for pages without a login (e.g. the client's invoice link). */
export async function uploadAsDataUrl(rel: string | null | undefined) {
  if (!rel || rel.includes("..")) return null;
  try {
    const buf = await readFile(path.join(UPLOAD_ROOT, rel));
    const ext = rel.split(".").pop()!.toLowerCase();
    return `data:${ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg"};base64,${buf.toString("base64")}`;
  } catch { return null; }
}
