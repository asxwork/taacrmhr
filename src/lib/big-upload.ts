// Big files (brochures of 50-300 MB) are sent in 4 MB pieces: one cut connection only resends that piece, phones on
// slow internet get a progress bar, and no single request is big enough for the web server in front of AMS to refuse.
// The pieces are joined in UPLOAD_ROOT/.incoming/<user>/; a form then sends "upload:<id>" in place of the file and
// filesIn() turns it back into a File (read from disk, not memory). Unused uploads are removed after a day. Server only.
import { appendFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { openAsBlob } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { UPLOAD_ROOT } from "./files";

export const CHUNK_BYTES = 4 * 1024 * 1024;
export const BIG_MAX_BYTES = 300_000_000;
const ID = /^[a-f0-9]{24}$/;
const dirOf = (userId: string) => path.join(UPLOAD_ROOT, ".incoming", userId.replace(/[^a-zA-Z0-9_-]/g, ""));
type Meta = { name: string; size: number; type: string; next: number; total: number; done: boolean; at: number };

async function meta(userId: string, id: string): Promise<Meta | null> {
  if (!ID.test(id)) return null;
  try { return JSON.parse(await readFile(path.join(dirOf(userId), `${id}.json`), "utf8")) as Meta; } catch { return null; }
}
const saveMeta = (userId: string, id: string, m: Meta) => writeFile(path.join(dirOf(userId), `${id}.json`), JSON.stringify(m));

/** Clears uploads older than a day (any user): started but never finished, or finished but never used. */
async function sweep() {
  const root = path.join(UPLOAD_ROOT, ".incoming");
  const users = await readdir(root).catch(() => [] as string[]);
  for (const u of users) for (const f of await readdir(path.join(root, u)).catch(() => [] as string[])) {
    const p = path.join(root, u, f);
    const s = await stat(p).catch(() => null);
    if (s && Date.now() - s.mtimeMs > 24 * 3600_000) await rm(p, { force: true }).catch(() => {});
  }
}

export async function startBigUpload(userId: string, name: string, size: number, type: string) {
  if (!Number.isFinite(size) || size <= 0) return { error: "Empty file." };
  if (size > BIG_MAX_BYTES) return { error: `${name} is larger than ${BIG_MAX_BYTES / 1e6} MB.` };
  void sweep();
  const id = randomBytes(12).toString("hex");
  await mkdir(dirOf(userId), { recursive: true });
  await writeFile(path.join(dirOf(userId), `${id}.part`), "");
  await saveMeta(userId, id, { name: name.replace(/[\\/]/g, "_").slice(0, 180) || "file", size, type: type.slice(0, 80), next: 0, total: Math.ceil(size / CHUNK_BYTES), done: false, at: Date.now() });
  return { id, chunk: CHUNK_BYTES };
}

/** Adds piece `index`. A piece sent twice (the reply was lost) is accepted without adding it again. */
export async function addPiece(userId: string, id: string, index: number, bytes: Uint8Array) {
  const m = await meta(userId, id);
  if (!m) return { error: "This upload has expired. Choose the file again." };
  if (m.done || index < m.next) return { ok: true, done: m.done, ref: m.done ? `upload:${id}` : undefined };
  if (index !== m.next) return { error: `Piece ${index} came before piece ${m.next}.` };
  const last = index === m.total - 1;
  const want = last ? m.size - index * CHUNK_BYTES : CHUNK_BYTES;
  if (bytes.byteLength !== want) return { error: "A piece arrived cut off. Trying again." };
  const part = path.join(dirOf(userId), `${id}.part`);
  await appendFile(part, bytes);
  m.next = index + 1;
  if (last) {
    const s = await stat(part);
    if (s.size !== m.size) { await rm(part, { force: true }); return { error: "The file arrived incomplete. Upload it again." }; }
    m.done = true;
  }
  await saveMeta(userId, id, m);
  return { ok: true, done: m.done, ref: m.done ? `upload:${id}` : undefined };
}

/** A finished upload of this person as a File, read from disk when used. Null if it isn't theirs or isn't finished. */
export async function takeBigUpload(userId: string, ref: string): Promise<File | null> {
  const id = ref.replace(/^upload:/, "");
  const m = await meta(userId, id);
  if (!m?.done) return null;
  const blob = await openAsBlob(path.join(dirOf(userId), `${id}.part`), { type: m.type || "application/octet-stream" });
  return new File([blob], m.name, { type: m.type || "application/octet-stream" });
}

/** Removes an upload once it has been saved where it belongs. */
export async function dropBigUpload(userId: string, ref: string) {
  const id = ref.replace(/^upload:/, "");
  if (!ID.test(id)) return;
  await rm(path.join(dirOf(userId), `${id}.part`), { force: true }).catch(() => {});
  await rm(path.join(dirOf(userId), `${id}.json`), { force: true }).catch(() => {});
}

/** The form's files under `name`: chosen files and big uploads ("upload:<id>"). */
export async function filesIn(fd: FormData, name: string, userId: string): Promise<File[]> {
  const out: File[] = [];
  for (const v of fd.getAll(name)) {
    if (v instanceof File) { if (v.size > 0) out.push(v); continue; }
    if (typeof v === "string" && v.startsWith("upload:")) { const f = await takeBigUpload(userId, v); if (f) out.push(f); }
  }
  return out;
}

/** After a save: removes the big uploads the form used. */
export async function clearBigUploads(fd: FormData, names: string[], userId: string) {
  for (const n of names) for (const v of fd.getAll(n)) if (typeof v === "string" && v.startsWith("upload:")) await dropBigUpload(userId, v);
}
