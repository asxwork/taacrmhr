// Browser side of big uploads (see big-upload.ts): sends a file in pieces, retrying each piece, with progress.
export const BIG_FROM = 8 * 1024 * 1024; // files from 8 MB go in pieces; smaller ones go with the form as usual

export async function uploadInPieces(file: File, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<string> {
  const s = await fetch("/api/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, size: file.size, type: file.type }), signal });
  const start = (await s.json()) as { id?: string; chunk?: number; error?: string };
  if (!start.id || !start.chunk) throw new Error(start.error ?? "Couldn't start the upload.");
  const total = Math.ceil(file.size / start.chunk);
  for (let i = 0; i < total; i++) {
    const piece = file.slice(i * start.chunk, Math.min(file.size, (i + 1) * start.chunk));
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(`/api/uploads?id=${start.id}&i=${i}`, { method: "PUT", body: piece, signal });
        const j = (await r.json()) as { ok?: boolean; ref?: string; error?: string };
        if (!r.ok || !j.ok) throw new Error(j.error ?? `Upload failed (${r.status}).`);
        if (j.ref) { onProgress?.(1); return j.ref; }
        break;
      } catch (e) {
        if (signal?.aborted || attempt >= 4) throw e;
        await new Promise((res) => setTimeout(res, 1500 * attempt));
      }
    }
    onProgress?.((i + 1) / total);
  }
  throw new Error("The upload didn't finish.");
}
