"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

type Spot = { side: "left" | "right"; x: number; y: number };

/** The sideways-scrolling box under the mouse (a wide table's wrapper), or null. Boxes with their own EdgeScroll are skipped. */
function boxAt(start: EventTarget | null): HTMLElement | null {
  let el = start instanceof Element ? (start as HTMLElement) : null;
  while (el && el !== document.body) {
    if (el.dataset.edgeOwn) return null;
    if (el.scrollWidth > el.clientWidth + 2) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return el;
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * Leads-style sideways navigation for every wide table in AMS, with no scrollbar along the bottom: bring the mouse
 * near the left or right edge of a box that scrolls sideways and a half-circle appears; hovering it slides the box
 * (faster nearer the edge), clicking jumps. Mounted once in the app layout. Phones keep swiping.
 */
export function GlobalEdgeScroll() {
  const [spot, setSpot] = useState<Spot | null>(null);
  const box = useRef<HTMLElement | null>(null);
  const speed = useRef(0);
  const frame = useRef<number | null>(null);
  const sliding = useRef(false);

  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const move = (e: MouseEvent) => {
      if (sliding.current) return;
      if ((e.target as Element | null)?.closest?.("[data-edge-btn]")) return;
      const el = boxAt(e.target);
      if (!el) { box.current = null; return setSpot(null); }
      const r = el.getBoundingClientRect();
      const canL = el.scrollLeft > 2;
      const canR = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      const side = e.clientX - r.left < 90 && canL ? "left" : r.right - e.clientX < 90 && canR ? "right" : null;
      if (!side) { box.current = null; return setSpot(null); }
      box.current = el;
      // Next to the mouse when the box is tall, else its middle; kept inside what's on screen.
      const mid = r.height > window.innerHeight * 0.6 ? e.clientY : r.top + r.height / 2;
      const y = Math.min(Math.max(mid, Math.max(r.top, 0) + 28), Math.min(r.bottom, window.innerHeight) - 28);
      setSpot({ side, x: side === "left" ? r.left : r.right - 28, y });
    };
    const hide = () => { if (!sliding.current) { box.current = null; setSpot(null); } };
    document.addEventListener("mousemove", move, { passive: true });
    document.addEventListener("scroll", hide, { passive: true, capture: true });
    document.addEventListener("mouseleave", hide);
    return () => { document.removeEventListener("mousemove", move); document.removeEventListener("scroll", hide, { capture: true }); document.removeEventListener("mouseleave", hide); };
  }, []);

  const stop = () => {
    speed.current = 0; sliding.current = false;
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = null;
  };
  useEffect(() => stop, []);
  const run = () => {
    const el = box.current;
    if (!el || !speed.current) return stop();
    el.scrollLeft += speed.current;
    const end = speed.current > 0 ? el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 : el.scrollLeft <= 2;
    if (end) { stop(); setSpot(null); return; }
    frame.current = requestAnimationFrame(run);
  };
  const hover = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!spot) return;
    const dir = spot.side === "right" ? 1 : -1;
    const r = e.currentTarget.getBoundingClientRect();
    const depth = dir === 1 ? (e.clientX - r.left) / r.width : (r.right - e.clientX) / r.width;
    speed.current = dir * (6 + Math.round(Math.max(0, Math.min(1, depth)) * 16));
    sliding.current = true;
    if (!frame.current) frame.current = requestAnimationFrame(run);
  };

  if (!spot) return null;
  return (
    <button type="button" tabIndex={-1} aria-hidden data-edge-btn style={{ left: spot.x, top: spot.y }}
      onMouseMove={hover} onMouseLeave={() => { stop(); setSpot(null); }}
      onClick={() => box.current?.scrollBy({ left: (spot.side === "right" ? 1 : -1) * 320, behavior: "smooth" })}
      className={cn("fixed z-[70] flex h-14 w-7 -translate-y-1/2 items-center bg-navy-950/55 text-white shadow-lg backdrop-blur-sm hover:bg-navy-950/75",
        spot.side === "left" ? "justify-start rounded-r-full pl-0.5" : "justify-end rounded-l-full pr-0.5")}>
      {spot.side === "left" ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
    </button>
  );
}
