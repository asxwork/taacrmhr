"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";
import { EdgeScroll } from "./edge-scroll";

/** A wide table's box without the sideways scrollbar: hover near the left / right edge to slide it (like Leads); phones swipe. */
export function EdgeScrollBox({ children, className }: { children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="relative">
      <EdgeScroll target={box} />
      <div ref={box} className={cn("no-x-bar overflow-x-auto [scrollbar-width:none]", className)}>{children}</div>
    </div>
  );
}
