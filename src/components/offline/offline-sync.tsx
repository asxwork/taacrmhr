"use client";

import { useEffect } from "react";

const PACK = "ams.offline.pack", QUEUE = "ams.offline.queue", EVERY = 30 * 60_000;

/**
 * Offline mode (on): keeps this person's leads, follow-ups and projects on the phone (refreshed every 30 minutes),
 * installs the service worker that shows /offline.html when there's no internet, and sends notes written offline.
 * Off: removes anything saved.
 */
export function OfflineSync({ on }: { on: boolean }) {
  useEffect(() => {
    if (!on) { try { localStorage.removeItem(PACK); } catch { /* none */ } return; }
    let stop = false;
    const flush = async () => {
      let q: { id: string }[] = [];
      try { q = JSON.parse(localStorage.getItem(QUEUE) ?? "[]"); } catch { q = []; }
      if (!q.length) return;
      const r = await fetch("/api/offline/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: q }) }).catch(() => null);
      if (!r?.ok) return;
      const j = (await r.json()) as { done: string[]; failed: { id: string; error: string }[] };
      // Saved ones and ones AMS refused (e.g. the lead was moved to someone else) leave the queue.
      const gone = new Set([...j.done, ...j.failed.map((f) => f.id)]);
      let now: { id: string }[] = [];
      try { now = JSON.parse(localStorage.getItem(QUEUE) ?? "[]"); } catch { now = []; }
      localStorage.setItem(QUEUE, JSON.stringify(now.filter((x) => !gone.has(x.id))));
    };
    const refresh = async () => {
      if (stop || !navigator.onLine) return;
      await flush().catch(() => {});
      try {
        const last = JSON.parse(localStorage.getItem(PACK) ?? "null") as { at?: string } | null;
        if (last?.at && Date.now() - new Date(last.at).getTime() < EVERY) return;
      } catch { /* refetch */ }
      const r = await fetch("/api/offline/pack", { cache: "no-store" }).catch(() => null);
      if (r?.ok) { try { localStorage.setItem(PACK, await r.text()); } catch { /* storage full */ } }
      else if (r?.status === 403 || r?.status === 401) localStorage.removeItem(PACK);
    };
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    void refresh();
    const t = setInterval(() => void refresh(), 5 * 60_000);
    const online = () => void refresh();
    window.addEventListener("online", online);
    return () => { stop = true; clearInterval(t); window.removeEventListener("online", online); };
  }, [on]);
  return null;
}
