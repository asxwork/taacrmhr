"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { playAmsSound, unlockSound } from "@/lib/ams-sound";

/**
 * Checks for new notifications every 20 seconds while AMS is open (paused in a hidden tab). Something new: the AMS
 * chime plays (urgent and chat have their own sound) and the page refreshes its badges.
 */
export function NotificationPulse({ unread, chat }: { unread: number; chat: number }) {
  const router = useRouter();
  const seen = useRef<{ unread: number; chat: number; latest: string | null }>({ unread, chat, latest: null });
  // A new notification also pops up in the corner for a few seconds (click it to open).
  const [toast, setToast] = useState<{ id: string; title: string; priority: string } | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.priority === "urgent" ? 15_000 : 7_000); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    const unlock = () => unlockSound();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      try {
        const r = await fetch("/api/notifications/pulse", { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as { unread: number; urgent: number; chat: number; latest: { id: string; title: string; priority: string } | null };
        const s = seen.current;
        const newNote = d.unread > s.unread || (!!d.latest && !!s.latest && d.latest.id !== s.latest && d.unread >= s.unread);
        const newChat = d.chat > s.chat && s.chat >= 0;
        if (newNote) { playAmsSound(d.latest?.priority === "urgent" ? "urgent" : "notify"); if (d.latest) setToast(d.latest); }
        else if (newChat) playAmsSound("chat");
        const changed = d.unread !== s.unread || d.chat !== s.chat;
        seen.current = { unread: d.unread, chat: d.chat, latest: d.latest?.id ?? null };
        // Only the counts change: update the bell and chat badges in place. Reloading the whole page here made
        // agents' screens refresh in the middle of their work every time a notification arrived.
        if (changed) {
          window.dispatchEvent(new CustomEvent("ams:counts", { detail: { unread: d.unread, urgent: d.urgent, chat: d.chat } }));
          if (/^\/(notifications|chat)/.test(location.pathname)) router.refresh();
        }
      } catch { /* offline: try again next time */ }
    };
    // First check just records the newest one (no sound for what was already there when the page opened).
    void fetch("/api/notifications/pulse", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => { if (d) seen.current.latest = d.latest?.id ?? null; }).catch(() => {});
    const t = setInterval(tick, 30_000);
    const onShow = () => { if (!document.hidden) void tick(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, [router]);
  // Server-rendered counts change after a refresh: keep the baseline in step.
  useEffect(() => { seen.current.unread = unread; seen.current.chat = chat; }, [unread, chat]);
  if (!toast) return null;
  return (
    <div role="status" className="anim-fade fixed bottom-20 right-3 z-50 flex w-[min(360px,calc(100vw-24px))] items-start gap-3 rounded-2xl border border-line bg-surface p-3 shadow-2xl md:bottom-5 md:right-5">
      <span className={toast.priority === "urgent" ? "rounded-full bg-red-500/10 p-2 text-red-600" : "rounded-full bg-gold-400/20 p-2 text-gold-700"}><Bell className="size-4" /></span>
      <a href={`/notifications/open?id=${toast.id}`} onClick={() => setToast(null)} className="min-w-0 flex-1">
        <span className="block text-xs font-medium uppercase tracking-wide text-muted">{toast.priority === "urgent" ? "Urgent" : "New notification"}</span>
        <span className="block text-sm font-medium text-ink">{toast.title}</span>
      </a>
      <button type="button" onClick={() => setToast(null)} className="rounded-md p-1 text-muted hover:bg-canvas" aria-label="Close"><X className="size-4" /></button>
    </div>
  );
}
