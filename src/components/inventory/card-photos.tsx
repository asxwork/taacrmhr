"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SafeImg } from "@/components/safe-img";
import { cn } from "@/lib/utils";

/**
 * A listing card's photos: swipe (phones) or the arrows (hover) to flip through them without opening the listing.
 * Sits inside the card's link, so the arrows stop the click from opening it.
 */
export function CardPhotos({ paths, total }: { paths: string[]; total: number }) {
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const n = paths.length;
  const go = (e: React.MouseEvent, d: number) => {
    e.preventDefault(); e.stopPropagation();
    const next = (i + d + n) % n; setI(next);
    box.current?.scrollTo({ left: next * box.current.clientWidth, behavior: "smooth" });
  };
  return (
    <div className="relative size-full">
      <div ref={box} data-edge-own="1" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="flex size-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {paths.map((p, k) => (
          <SafeImg key={p} src={`/api/files/${p}?w=800`} alt="" loading={k ? "lazy" : undefined} className="size-full shrink-0 snap-center object-cover" />
        ))}
      </div>
      {n > 1 && (
        <>
          <button type="button" onClick={(e) => go(e, -1)} aria-label="Previous photo" className="absolute left-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/90 p-1 text-slate-900 opacity-0 shadow transition group-hover:opacity-100 sm:block"><ChevronLeft className="size-4" /></button>
          <button type="button" onClick={(e) => go(e, 1)} aria-label="Next photo" className="absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/90 p-1 text-slate-900 opacity-0 shadow transition group-hover:opacity-100 sm:block"><ChevronRight className="size-4" /></button>
          <div className="pointer-events-none absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1">
            {paths.slice(0, 6).map((p, k) => <span key={p} className={cn("size-1.5 rounded-full bg-white/60 shadow", k === Math.min(i, 5) && "bg-white")} />)}
          </div>
          {total > n && i === n - 1 && <span className="pointer-events-none absolute inset-x-0 bottom-7 text-center text-xs font-medium text-white drop-shadow">+{total - n} more inside</span>}
        </>
      )}
    </div>
  );
}
