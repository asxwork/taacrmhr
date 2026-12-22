"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Images, X } from "lucide-react";

/**
 * Public pages (listing / project shared with a client): one big photo with the next ones beside it, tap to open
 * full screen and swipe / arrow through all of them.
 */
export function PublicGallery({ srcs, title }: { srcs: string[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : (i + 1) % srcs.length));
      if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : (i - 1 + srcs.length) % srcs.length));
    };
    window.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = ""; };
  }, [open, srcs.length]);
  if (!srcs.length) return null;
  const side = srcs.slice(1, 5);
  return (
    <>
      <div className="grid gap-2 overflow-hidden rounded-2xl sm:grid-cols-4 sm:grid-rows-2" style={{ aspectRatio: side.length ? undefined : "16/9" }}>
        <button type="button" onClick={() => setOpen(0)} className="relative col-span-full aspect-[4/3] overflow-hidden sm:col-span-2 sm:row-span-2 sm:aspect-auto sm:h-full sm:min-h-[22rem]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={srcs[0]} alt={title} className="size-full object-cover transition duration-500 hover:scale-[1.02]" />
        </button>
        {side.map((s, i) => (
          <button key={s} type="button" onClick={() => setOpen(i + 1)} className="relative hidden aspect-[4/3] overflow-hidden sm:block sm:aspect-auto">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s} alt={`${title} photo ${i + 2}`} loading="lazy" className="size-full object-cover transition duration-500 hover:scale-[1.04]" />
            {i === side.length - 1 && srcs.length > 5 && <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-lg font-semibold text-white">+{srcs.length - 5}</span>}
          </button>
        ))}
      </div>
      {srcs.length > 1 && (
        <button type="button" onClick={() => setOpen(0)} className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-medium shadow-sm ring-1 ring-black/5"><Images className="size-4" /> All {srcs.length} photos</button>
      )}
      {open !== null && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95" role="dialog" aria-modal="true" aria-label="Photos">
          <div className="flex items-center justify-between p-3 text-sm text-white/80"><span>{open + 1} / {srcs.length}</span><button type="button" onClick={() => setOpen(null)} aria-label="Close" className="rounded-full p-2 hover:bg-white/10"><X className="size-6" /></button></div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={srcs[open]} alt={`${title} photo ${open + 1}`} className="max-h-full max-w-full object-contain" />
            {srcs.length > 1 && <>
              <button type="button" onClick={() => setOpen((open - 1 + srcs.length) % srcs.length)} aria-label="Previous photo" className="absolute left-2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"><ChevronLeft className="size-6" /></button>
              <button type="button" onClick={() => setOpen((open + 1) % srcs.length)} aria-label="Next photo" className="absolute right-2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"><ChevronRight className="size-6" /></button>
            </>}
          </div>
          <div className="flex gap-1.5 overflow-x-auto p-3">
            {srcs.map((s, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <button key={s} type="button" onClick={() => setOpen(i)} className={`h-14 w-20 shrink-0 overflow-hidden rounded-md ${i === open ? "ring-2 ring-white" : "opacity-60"}`}><img src={s} alt="" loading="lazy" className="size-full object-cover" /></button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
