"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Grid2x2, ImageOff, X } from "lucide-react";
import { SafeImg } from "@/components/safe-img";
import { cn } from "@/lib/utils";
import { PropertyArt } from "@/components/inventory/property-art";

const src = (path: string, w?: number) => `/api/files/${path}${w ? `?w=${w}` : ""}`;

/**
 * The listing's photos: one big photo with four smaller ones beside it (a swipeable strip on phones), and a
 * full-screen viewer with arrows, keyboard and swipe. Badges (status, source) sit on the big photo.
 */
export function ListingGallery({ photos, title, badges, emptyText, type }: { photos: { id: string; path: string }[]; title: string; badges?: React.ReactNode; emptyText?: string; type?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [slide, setSlide] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const n = photos.length;
  const go = useCallback((d: number) => setOpen((i) => (i === null ? i : (i + d + n) % n)), [n]);

  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
    document.addEventListener("keydown", key);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [open, go]);

  if (!n) {
    return (
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl sm:aspect-auto" style={{ minHeight: "clamp(220px, 34vw, 420px)" }}>
        <PropertyArt type={type} className="absolute inset-0" />
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-white/85 px-3 py-1 text-xs font-medium text-navy-900 shadow-sm"><ImageOff className="mr-1 inline size-3.5" />{emptyText ?? "No photos yet"}</span>
        {badges && <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">{badges}</div>}
      </div>
    );
  }

  return (
    <>
      {/* Phones: swipe through. */}
      <div className="relative sm:hidden">
        <div ref={strip} data-edge-own="1" onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="flex snap-x snap-mandatory overflow-x-auto rounded-2xl [scrollbar-width:none]">
          {photos.map((p, i) => (
            <button key={p.id} type="button" onClick={() => setOpen(i)} className="w-full shrink-0 snap-center">
              <span className="relative block"><PropertyArt type={type} className="absolute inset-0" /><SafeImg src={src(p.path, 900)} alt="" className="relative aspect-[4/3] w-full object-cover" loading={i ? "lazy" : "eager"} /></span>
            </button>
          ))}
        </div>
        {badges && <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">{badges}</div>}
        <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white tabular-nums">{slide + 1} / {n}</span>
      </div>

      {/* Larger screens: one big photo and up to four beside it. */}
      <div className={cn("relative hidden gap-2 overflow-hidden rounded-2xl sm:grid", n === 1 ? "grid-cols-1" : n < 5 ? "grid-cols-[2fr_1fr]" : "grid-cols-4 grid-rows-2")} style={{ height: "clamp(300px, 42vw, 500px)" }}>
        <button type="button" onClick={() => setOpen(0)} className={cn("group relative overflow-hidden bg-canvas", n >= 5 && "col-span-2 row-span-2")}>
          <PropertyArt type={type} className="absolute inset-0" />
          <SafeImg src={src(photos[0]!.path, 1400)} alt="" loading="eager" className="relative size-full object-cover transition duration-500 group-hover:scale-[1.02]" />
        </button>
        {n > 1 && n < 5 && (
          <div className="grid gap-2" style={{ gridTemplateRows: `repeat(${Math.min(n - 1, 3)}, minmax(0, 1fr))` }}>
            {photos.slice(1, 4).map((p, i) => <Thumb key={p.id} path={p.path} onClick={() => setOpen(i + 1)} />)}
          </div>
        )}
        {n >= 5 && photos.slice(1, 5).map((p, i) => <Thumb key={p.id} path={p.path} onClick={() => setOpen(i + 1)} />)}
        {badges && <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap gap-1.5">{badges}</div>}
        {n > 1 && (
          <button type="button" onClick={() => setOpen(0)} className="absolute bottom-4 right-4 inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-sm font-medium text-slate-900 shadow-md hover:bg-white">
            <Grid2x2 className="size-4" /> All {n} photos
          </button>
        )}
      </div>

      {open !== null && createPortal(
        <div role="dialog" aria-modal="true" aria-label={`${title} photos`} className="fixed inset-0 z-[1000] flex flex-col bg-black text-white"
          onTouchStart={(e) => { touch.current = e.touches[0]!.clientX; }}
          onTouchEnd={(e) => { if (touch.current === null) return; const dx = e.changedTouches[0]!.clientX - touch.current; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); touch.current = null; }}>
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <span className="truncate font-medium">{title}</span>
            <span className="flex items-center gap-3"><span className="tabular-nums text-white/70">{open + 1} / {n}</span>
              <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="rounded-full p-1.5 hover:bg-white/10"><X className="size-5" /></button></span>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16">
            <SafeImg key={photos[open]!.id} src={src(photos[open]!.path, 2000)} alt="" loading="eager" className="max-h-full max-w-full rounded-lg object-contain" />
            {n > 1 && <>
              <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/10 p-2.5 hover:bg-white/20 sm:block"><ChevronLeft className="size-6" /></button>
              <button type="button" onClick={() => go(1)} aria-label="Next photo" className="absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/10 p-2.5 hover:bg-white/20 sm:block"><ChevronRight className="size-6" /></button>
            </>}
          </div>
          {n > 1 && (
            <div className="flex justify-center gap-2 overflow-x-auto px-4 py-3">
              {photos.map((p, i) => (
                <button key={p.id} type="button" onClick={() => setOpen(i)} className={cn("shrink-0 overflow-hidden rounded-md opacity-50 transition hover:opacity-100", i === open && "opacity-100 ring-2 ring-white")}>
                  <SafeImg src={src(p.path, 160)} alt="" className="h-12 w-16 object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

function Thumb({ path, onClick }: { path: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group relative min-h-0 overflow-hidden bg-canvas">
      <SafeImg src={src(path, 700)} alt="" className="size-full object-cover transition duration-500 group-hover:scale-[1.03]" />
    </button>
  );
}

/** Long description folded to a few lines with "Show more". */
export function ReadMore({ text, lines = 6 }: { text: string; lines?: number }) {
  const [more, setMore] = useState(false);
  const long = text.length > 420 || text.split("\n").length > lines;
  return (
    <div>
      <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink/90" style={!more && long ? { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" } : undefined}>{text}</p>
      {long && <button type="button" onClick={() => setMore((m) => !m)} className="mt-2 text-sm font-medium text-navy-900 underline underline-offset-2">{more ? "Show less" : "Show more"}</button>}
    </div>
  );
}
