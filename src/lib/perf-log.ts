// Speed & error log: per-person timings and error occurrences (Settings → System health → Speed & error log).
import { db } from "./db";

/** "Chrome · Android" from a user agent. */
export function deviceLabel(ua: string | null | undefined) {
  if (!ua) return null;
  const app = /AMSApp|; wv\)/.test(ua) ? "AMS app" : /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return [app, os].filter(Boolean).join(" · ").slice(0, 160);
}

export type Cause = "ok" | "server" | "internet" | "device" | "offline";
/** Why one timing was slow, in plain words. */
export function causeOf(e: { ms: number; ttfb: number | null; rtt: number | null; net: string | null; down: number | null }, slowMs: number): Cause {
  if (e.ms < slowMs) return "ok";
  const weakNet = (e.rtt ?? 0) >= 450 || ["slow-2g", "2g", "3g"].includes(e.net ?? "") || (e.down != null && e.down < 0.8);
  if (e.net === "offline") return "offline";
  if (weakNet) return "internet";
  if (e.ttfb != null && e.ttfb >= e.ms * 0.55) return "server";
  if (e.ttfb != null && e.ms - e.ttfb >= 2000) return "device";
  return "server";
}
export const CAUSE_LABEL: Record<Cause, string> = { ok: "Fast", server: "AMS server slow", internet: "Their internet slow", device: "Their phone/computer slow", offline: "No internet" };

export type PerfSettings = { slowMs: number; keepDays: number; record: "all" | "slow" | "off" };
export async function perfSettings(): Promise<PerfSettings> {
  const v = (await db.setting.findUnique({ where: { key: "perf.settings" } }))?.value;
  let j: Partial<PerfSettings> = {};
  try { j = JSON.parse(v ?? "{}"); } catch { j = {}; }
  return { slowMs: Math.min(20000, Math.max(800, Number(j.slowMs) || 3000)), keepDays: Math.min(90, Math.max(3, Number(j.keepDays) || 30)), record: j.record === "slow" || j.record === "off" ? j.record : "all" };
}

export async function prunePerf() {
  const s = await perfSettings();
  const before = new Date(Date.now() - s.keepDays * 86_400_000);
  await db.perfEvent.deleteMany({ where: { at: { lt: before } } });
  await db.errorEvent.deleteMany({ where: { at: { lt: new Date(Date.now() - 90 * 86_400_000) } } });
}

export function pct(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]!;
}
