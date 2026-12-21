"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, Images, X } from "lucide-react";
import { SafeImg } from "@/components/safe-img";
import { cn } from "@/lib/utils";

export type GalleryPhoto = { id: string; big: string; mid: string; thumb: string };

/**
 * Project photos: a large photo with arrows and a counter, two side photos and a thumbnail strip on the page; any photo
 * opens a full-screen viewer (arrows, thumbnails, keyboard ← → and Esc, swipe on phones).
 */
export function ProjectGallery({ photos, title, overlayTop, overlayBottom, placeholder }: { photos: GalleryPhoto[]; title: string; overlayTop?: React.ReactNode; overlayBottom?: React.ReactNode; placeholder?: React.ReactNode }) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  const n = photos.length;
  const go = useCallback((d: number) => setI((x) => (n ? (x + d + n) % n : 0)), [n]);
  const strip = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [open, go]);
  // Keep the current thumbnail in view.
  useEffect(() => { strip.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }, [i, open]);

  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { touch.current = e.touches[0]?.clientX ?? null; },
    onTouchEnd: (e: React.TouchEvent) => { const x0 = touch.current; const x1 = e.changedTouches[0]?.clientX; touch.current = null; if (x0 != null && x1 != null && Math.abs(x1 - x0) > 40) go(x1 < x0 ? 1 : -1); },
  };
  const arrow = "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65";
  const cur = photos[i];
  const side = n > 1 ? [photos[(i + 1) % n]!, ...(n > 2 ? [photos[(i + 2) % n]!] : [])] : [];

  return (
    <>
      <div className="mb-5 grid h-[clamp(14rem,42vw,26rem)] grid-cols-1 gap-2 overflow-hidden rounded-2xl md:grid-cols-[2fr_1fr]">
        <div className="group relative min-h-0 overflow-hidden rounded-2xl bg-canvas md:rounded-r-none" {...swipe}>
          {cur ? <button type="button" onClick={() => setOpen(true)} className="absolute inset-0 cursor-zoom-in" aria-label="Open photos"><SafeImg src={cur.mid} alt={title} className="size-full object-cover" /></button> : placeholder}
          {overlayTop && <span className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5 [&>*]:pointer-events-auto">{overlayTop}</span>}
          {n > 1 && <>
            <button type="button" onClick={() => go(-1)} className={cn(arrow, "left-3")} aria-label="Previous photo"><ChevronLeft className="size-5" /></button>
            <button type="button" onClick={() => go(1)} className={cn(arrow, "right-3")} aria-label="Next photo"><ChevronRight className="size-5" /></button>
          </>}
          {n > 0 && <button type="button" onClick={() => setOpen(true)} className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-xs font-semibold text-white backdrop-blur hover:bg-black/70"><Images className="size-3.5" /> {i + 1} / {n} · View all</button>}
          {overlayBottom && <span className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-2 [&>*]:pointer-events-auto">{overlayBottom}</span>}
        </div>
        <div className="hidden min-h-0 grid-rows-2 gap-2 md:grid">
          {[0, 1].map((k) => {
            const ph = side[k];
            const more = k === 1 ? n - 3 : 0;
            return ph ? (
              <button key={`${ph.id}-${k}`} type="button" onClick={() => { setI(photos.indexOf(ph)); if (more > 0) setOpen(true); }} className="relative min-h-0 overflow-hidden rounded-r-2xl bg-canvas first:rounded-br-none last:rounded-tr-none">
                <SafeImg src={ph.mid} alt="" className="absolute inset-0 size-full object-cover transition hover:scale-[1.02]" />
                {more > 0 && <span className="absolute inset-0 grid place-items-center bg-black/45 text-lg font-semibold text-white">+{more} photos</span>}
              </button>
            ) : <div key={k} className="relative min-h-0 overflow-hidden rounded-r-2xl bg-canvas first:rounded-br-none last:rounded-tr-none">{placeholder}</div>;
          })}
        </div>
      </div>
      {n > 3 && (
        <div className="-mt-2 mb-5 flex gap-2 overflow-x-auto pb-1">
          {photos.map((ph, k) => (
            <button key={ph.id} type="button" onClick={() => setI(k)} onDoubleClick={() => { setI(k); setOpen(true); }} className={cn("shrink-0 overflow-hidden rounded-lg ring-2", k === i ? "ring-navy-900" : "ring-transparent hover:ring-line")} aria-label={`Photo ${k + 1}`}>
              <SafeImg src={ph.thumb} alt="" className="h-14 w-20 object-cover" />
            </button>
          ))}
        </div>
      )}

      {open && cur && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-[rgb(8,12,22)] text-white" role="dialog" aria-modal="true" aria-label={`${title} photos`}>
          <div className="flex items-center gap-3 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
            <span className="tabular-nums text-white/70">{i + 1} / {n}</span>
            <a href={cur.big} target="_blank" rel="noreferrer" className="grid size-9 place-items-center rounded-full hover:bg-white/10" aria-label="Open full size" title="Open full size"><Expand className="size-4" /></a>
            <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full hover:bg-white/10" aria-label="Close"><X className="size-5" /></button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16" {...swipe}>
            <SafeImg key={cur.id} src={cur.big} alt={`${title} — photo ${i + 1}`} className="anim-fade max-h-full max-w-full select-none object-contain" />
            {n > 1 && <>
              <button type="button" onClick={() => go(-1)} className={cn(arrow, "left-2 size-12 sm:left-4")} aria-label="Previous photo"><ChevronLeft className="size-6" /></button>
              <button type="button" onClick={() => go(1)} className={cn(arrow, "right-2 size-12 sm:right-4")} aria-label="Next photo"><ChevronRight className="size-6" /></button>
            </>}
          </div>
          <div ref={strip} className="flex gap-2 overflow-x-auto px-4 py-3">
            {photos.map((ph, k) => (
              <button key={ph.id} type="button" data-i={k} onClick={() => setI(k)} className={cn("shrink-0 overflow-hidden rounded-md ring-2 transition", k === i ? "ring-white" : "opacity-60 ring-transparent hover:opacity-100")} aria-label={`Photo ${k + 1}`}>
                <SafeImg src={ph.thumb} alt="" className="h-16 w-24 object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
