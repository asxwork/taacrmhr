"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Keeps the TV live: fresh numbers every minute, and a ticking clock. */
export function TvRefresher({ every = 60 }: { every?: number }) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const tick = setInterval(() => setNow(new Date()), 1000);
    const refresh = setInterval(() => router.refresh(), every * 1000);
    return () => { clearInterval(tick); clearInterval(refresh); };
  }, [router, every]);
  return (
    <div className="text-right">
      <p className="font-display text-5xl font-semibold tabular-nums leading-none text-white">{now ? now.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" }) : "—"}</p>
      <p className="mt-1 text-base text-white/60">{now ? now.toLocaleDateString("en-PK", { weekday: "long", day: "numeric", month: "long" }) : ""}</p>
    </div>
  );
}

/** Full screen on a click (TVs and laptops casting). */
export function FullscreenButton() {
  return (
    <button type="button" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
      className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/70 hover:bg-white/10 hover:text-white">Full screen</button>
  );
}
