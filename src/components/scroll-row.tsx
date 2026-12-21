"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** A row that scrolls sideways (stage chips…): soft fades and small arrows at the ends, smooth sliding, no half-circle. */
export function ScrollRow({ children, className }: { children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = box.current;
    if (el) setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  const slide = (d: number) => box.current?.scrollBy({ left: d * Math.max(220, box.current.clientWidth * 0.6), behavior: "smooth" });
  const arrow = "absolute top-1/2 z-10 grid size-7 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface/95 text-ink/70 shadow-sm transition hover:bg-surface hover:text-ink";
  return (
    <div className="relative">
      {edges.left && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-12 bg-gradient-to-r from-[var(--color-canvas)] to-transparent" />}
      {edges.right && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[5] w-12 bg-gradient-to-l from-[var(--color-canvas)] to-transparent" />}
      {edges.left && <button type="button" data-edge-btn onClick={() => slide(-1)} aria-label="Scroll left" className={cn(arrow, "left-0 max-sm:hidden")}><ChevronLeft className="size-4" /></button>}
      {edges.right && <button type="button" data-edge-btn onClick={() => slide(1)} aria-label="Scroll right" className={cn(arrow, "right-0 max-sm:hidden")}><ChevronRight className="size-4" /></button>}
      <div ref={box} onScroll={measure} data-edge-own="1" className={cn("scroll-smooth overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}>{children}</div>
    </div>
  );
}
