"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** "‹ 3 of 50 ›" on a timesheet: the previous / next person in the attendance list it was opened from (Alt + ← / →). */
export function TimesheetNav({ pos, total, prevHref, nextHref }: { pos: number; total: number; prevHref: string | null; nextHref: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft" && prevHref) { e.preventDefault(); router.push(prevHref, { scroll: false }); }
      if (e.key === "ArrowRight" && nextHref) { e.preventDefault(); router.push(nextHref, { scroll: false }); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [prevHref, nextHref, router]);
  const btn = "rounded-md p-1.5 text-white/80 hover:bg-white/15 hover:text-white";
  return (
    <div className="flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 p-0.5 text-sm" aria-label="Timesheet navigation">
      {prevHref ? <Link href={prevHref} scroll={false} className={btn} aria-label="Previous person" title="Previous person (Alt + ←)"><ChevronLeft className="size-4" /></Link> : <span className={`${btn} opacity-30`}><ChevronLeft className="size-4" /></span>}
      <span className="px-1 tabular-nums text-white/80">{pos.toLocaleString()} of {total.toLocaleString()}</span>
      {nextHref ? <Link href={nextHref} scroll={false} className={btn} aria-label="Next person" title="Next person (Alt + →)"><ChevronRight className="size-4" /></Link> : <span className={`${btn} opacity-30`}><ChevronRight className="size-4" /></span>}
    </div>
  );
}
