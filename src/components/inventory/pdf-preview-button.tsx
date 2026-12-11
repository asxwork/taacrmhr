"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * "Preview" for replacing PDF pages: sends the form's choices (first / last page, designs, custom pages) to the
 * server, which returns the PDF with the pages swapped, and shows it in a pop-up. Nothing is saved.
 * The PDF is a saved project file (`fileId`) or the file chosen in the form's `fileInput` field. With `prefix`, only
 * the form fields starting with it are sent (without it), e.g. "brand" → brandfirst = first.
 */
export function PdfPreviewButton({ fileId, fileInput, prefix = "", className, label = "Preview" }: { fileId?: string; fileInput?: string; prefix?: string; className?: string; label?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => {
    if (!url) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setUrl(null);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [url]);

  const run = async () => {
    const form = btn.current?.closest("form");
    if (!form) return;
    setErr(null);
    const src = new FormData(form);
    const fd = new FormData();
    for (const [k, v] of src.entries()) {
      if (prefix && !k.startsWith(prefix)) continue;
      if (k === fileInput) continue;
      fd.append(prefix ? k.slice(prefix.length) : k, v);
    }
    if (fileId) fd.set("fileId", fileId);
    if (fileInput) {
      const f = (form.elements.namedItem(fileInput) as HTMLInputElement | null)?.files?.[0];
      if (!f) return setErr("Choose the PDF first.");
      if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return setErr("Only a PDF's pages can be replaced.");
      fd.set("file", f);
    }
    setBusy(true);
    try {
      const r = await fetch("/api/inventory/pdf-preview", { method: "POST", body: fd });
      if (!r.ok) { const j = await r.json().catch(() => null); setErr(j?.error ?? "Preview failed."); return; }
      setUrl(URL.createObjectURL(await r.blob()));
    } catch { setErr("Preview failed. Check the connection."); } finally { setBusy(false); }
  };

  return (
    <>
      <span className="inline-flex flex-col gap-1">
        <button ref={btn} type="button" onClick={run} disabled={busy} className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas disabled:opacity-60", className)}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />} {busy ? "Making preview…" : label}
        </button>
        {err && <span className="text-xs text-red-600">{err}</span>}
      </span>
      {url && createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-2 sm:p-6" onClick={() => setUrl(null)}>
          <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <Eye className="size-4 text-muted" />
              <p className="flex-1 text-sm font-semibold">Preview: how the PDF will look <span className="font-normal text-muted">(not saved yet)</span></p>
              <a href={url} target="_blank" rel="noreferrer" className="rounded-md px-2 py-1 text-xs text-navy-900 hover:bg-canvas">Open in new tab</a>
              <button type="button" onClick={() => setUrl(null)} className="rounded-md p-1.5 text-muted hover:bg-canvas" aria-label="Close preview"><X className="size-4" /></button>
            </div>
            <iframe src={url} title="PDF preview" className="min-h-0 flex-1 bg-canvas" />
          </div>
        </div>, document.body)}
    </>
  );
}
