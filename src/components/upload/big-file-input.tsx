"use client";

import { useRef, useState } from "react";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { BIG_FROM, uploadInPieces } from "@/lib/big-upload-client";

type Item = { key: string; name: string; size: number; progress: number; ref?: string; error?: string };

/**
 * A file input for forms that may get big files (brochures). Files under 8 MB go with the form as usual; bigger ones
 * start uploading in pieces the moment they're chosen (progress bar, retries) and the form sends "upload:<id>"
 * under the same name. The server reads both with filesIn().
 */
export function BigFileInput({ name, accept, multiple, className }: { name: string; accept?: string; multiple?: boolean; className?: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const ref = useRef<HTMLInputElement>(null);

  const onChange = () => {
    const input = ref.current;
    if (!input?.files) return;
    const all = [...input.files];
    const big = all.filter((f) => f.size >= BIG_FROM);
    if (!big.length) { if (!multiple) setItems([]); return; }
    // Keep only the small files in the input itself.
    const dt = new DataTransfer();
    for (const f of all) if (f.size < BIG_FROM) dt.items.add(f);
    input.files = dt.files;
    const added = big.map((f) => ({ key: `${f.name}-${f.size}-${Math.random()}`, name: f.name, size: f.size, progress: 0 }));
    setItems((x) => (multiple ? [...x, ...added] : added));
    big.forEach((f, i) => {
      const key = added[i]!.key;
      const set = (patch: Partial<Item>) => setItems((x) => x.map((y) => (y.key === key ? { ...y, ...patch } : y)));
      uploadInPieces(f, (p) => set({ progress: p })).then((r) => set({ ref: r, progress: 1 })).catch((e: Error) => set({ error: e.message || "Upload failed." }));
    });
  };

  return (
    <div>
      <input ref={ref} name={name} data-name={name} type="file" accept={accept} multiple={multiple} className={className} onChange={onChange} />
      {items.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {items.map((it) => (
            <li key={it.key} className="flex items-center gap-2 text-xs">
              {it.ref ? <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" /> : it.error ? <X className="size-3.5 shrink-0 text-red-600" /> : <Loader2 className="size-3.5 shrink-0 animate-spin text-muted" />}
              <span className="min-w-0 flex-1 truncate">{it.name} · {(it.size / 1e6).toFixed(0)} MB</span>
              {it.error ? <span className="text-red-700">{it.error}</span> : !it.ref && (
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-canvas"><span className="block h-full bg-navy-900 transition-all" style={{ width: `${Math.round(it.progress * 100)}%` }} /></span>
              )}
              {it.ref && <input type="hidden" name={name} value={it.ref} />}
              <button type="button" onClick={() => setItems((x) => x.filter((y) => y.key !== it.key))} className="text-muted hover:text-red-600" aria-label="Remove">×</button>
            </li>
          ))}
          {items.some((it) => !it.ref && !it.error) && <li className="text-xs text-amber-700">Wait for the upload to finish before saving.</li>}
        </ul>
      )}
    </div>
  );
}
