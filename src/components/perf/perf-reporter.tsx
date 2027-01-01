"use client";

import { useEffect } from "react";

type Item = { kind: "load" | "nav" | "action" | "api"; path: string; ms: number; ttfb?: number | null; net?: string | null; rtt?: number | null; down?: number | null; at: number };
type Conn = { effectiveType?: string; rtt?: number; downlink?: number };

/**
 * Speed log: times every page opened, every save and slow lookups in this browser, with the internet quality at
 * that moment, and sends them in small batches (Settings → System health → Speed & error log).
 */
export function PerfReporter() {
  useEffect(() => {
    const queue: Item[] = [];
    const net = () => {
      if (!navigator.onLine) return { net: "offline", rtt: null, down: null };
      const c = (navigator as Navigator & { connection?: Conn }).connection;
      return { net: c?.effectiveType ?? null, rtt: c?.rtt ?? null, down: c?.downlink ?? null };
    };
    const push = (i: Omit<Item, "at" | "net" | "rtt" | "down">) => { queue.push({ ...i, ...net(), at: Date.now() }); if (queue.length >= 40) flush(); };
    // Anything not sent before the page closed is kept on the device and sent next time.
    const restore = () => { try { const saved = JSON.parse(localStorage.getItem("ams.perf.q") ?? "[]") as Item[]; localStorage.removeItem("ams.perf.q"); if (Array.isArray(saved)) queue.unshift(...saved.slice(-60)); } catch { /* ignore */ } };
    restore();
    const keep = () => { try { restore(); if (queue.length) localStorage.setItem("ams.perf.q", JSON.stringify(queue.slice(-60))); } catch { /* ignore */ } };
    const flush = (leaving = false) => {
      if (!queue.length) return;
      // Leaving the page: a request started now is often cut off, so keep them on the device for the next page.
      if (leaving) { keep(); queue.length = 0; return; }
      const body = JSON.stringify({ items: queue.splice(0, queue.length) });
      void window.fetch("/api/perf", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
    };

    // The page opened fresh (typed address, refresh, first open).
    const first = () => {
      const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!n) return;
      const end = n.loadEventEnd || n.domContentLoadedEventEnd || performance.now();
      push({ kind: "load", path: location.pathname, ms: end - n.startTime, ttfb: n.responseStart - n.startTime });
    };
    if (queue.length) setTimeout(() => flush(), 3000);
    if (document.readyState === "complete") setTimeout(first, 0); else window.addEventListener("load", () => setTimeout(first, 0), { once: true });

    // Moving between pages inside AMS (sent by the top progress bar when the new page has arrived).
    const onNav = (e: Event) => {
      const d = (e as CustomEvent<{ to: string; ms: number; started: number }>).detail;
      const rsc = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((r) => r.startTime >= d.started - 50 && r.name.includes(d.to)).pop();
      push({ kind: "nav", path: d.to, ms: d.ms, ttfb: rsc ? rsc.responseStart - rsc.startTime : null });
    };
    window.addEventListener("ams:nav-done", onNav);

    // Saves (server actions) and lookups (/api/…).
    const orig = window.fetch;
    const wrapped: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const h = init?.headers;
      const isAction = !!h && (h instanceof Headers ? h.has("next-action") : Array.isArray(h) ? h.some(([k]) => k.toLowerCase() === "next-action") : Object.keys(h).some((k) => k.toLowerCase() === "next-action"));
      const api = !isAction && /^(\/|https?:\/\/[^/]*\/)api\//.test(url.replace(location.origin, "")) && !/\/api\/(perf|errors)/.test(url);
      if (!isAction && !api) return orig(input, init);
      const t = performance.now();
      try { return await orig(input, init); }
      finally {
        const ms = performance.now() - t;
        if (isAction) push({ kind: "action", path: location.pathname, ms, ttfb: ms });
        else if (ms >= 1000) push({ kind: "api", path: new URL(url, location.href).pathname, ms, ttfb: ms });
      }
    };
    window.fetch = wrapped;

    const t = setInterval(() => flush(), 15_000);
    const hide = () => { if (document.visibilityState === "hidden") flush(true); else { restore(); flush(); } };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", () => flush(true));
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", hide); window.removeEventListener("ams:nav-done", onNav); if (window.fetch === wrapped) window.fetch = orig; flush(true); };
  }, []);
  return null;
}
