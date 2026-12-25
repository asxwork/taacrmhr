"use client";

import { useEffect, useState } from "react";

/** Karachi time and date in the brand panel (after mount, so the server and browser agree). */
export function AuthClock({ compact = false }: { compact?: boolean }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  if (!now) return <span className="h-10" />;
  const tz = { timeZone: "Asia/Karachi" } as const;
  return (
    <span className="text-right">
      <span className={`block font-display font-semibold tabular-nums text-white ${compact ? "text-lg" : "text-2xl"}`}>{now.toLocaleTimeString("en-GB", { ...tz, hour: "numeric", minute: "2-digit", hour12: true })}</span>
      <span className="block text-xs text-white/55">{now.toLocaleDateString("en-GB", { ...tz, weekday: compact ? "short" : "long", day: "numeric", month: compact ? "short" : "long" })}{compact ? "" : " · Karachi"}</span>
    </span>
  );
}
