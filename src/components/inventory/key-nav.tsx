"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** ← / → keys open the previous / next listing (not while typing). */
export function KeyNav({ prev, next }: { prev?: string | null; next?: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey || t?.closest("input,textarea,select,[contenteditable=true],[role=dialog]")) return;
      if (e.key === "ArrowLeft" && prev) router.push(prev);
      if (e.key === "ArrowRight" && next) router.push(next);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [prev, next, router]);
  return null;
}
