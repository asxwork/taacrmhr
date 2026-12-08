"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, CheckCheck } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import Link from "@/components/link";
import { cn } from "@/lib/utils";

type Item = { id: string; title: string; body: string | null; createdAt: string; readAt: string | null; priority: string; category: string };

/** The bell: shows the unread count, and opens a pop-up panel with the newest notifications (no page change). */
export function NotificationBell({ unread, urgent, className, iconClass, badgeClass }: { unread: number; urgent: number; className?: string; iconClass?: string; badgeClass?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [pos, setPos] = useState<React.CSSProperties>({});

  const load = () => fetch("/api/notifications/recent", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setItems(d.items)).catch(() => {});
  const toggle = () => {
    if (open) return setOpen(false);
    const r = btn.current!.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
    const width = Math.min(380, W - 16);
    const p: React.CSSProperties = { width };
    // In the left sidebar: open to its right. In a top bar: drop down under the bell, kept on screen.
    if (r.right < 120) p.left = r.right + 8; else p.left = Math.max(8, Math.min(r.right - width, W - width - 8));
    if (r.top < H / 2) p.top = r.bottom + 8; else p.bottom = Math.max(8, H - r.bottom);
    setPos(p); setOpen(true); void load();
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const readAll = async () => {
    await fetch("/api/notifications/recent", { method: "POST" }).catch(() => {});
    setItems((l) => l?.map((i) => ({ ...i, readAt: i.readAt ?? new Date().toISOString() })) ?? l);
    window.dispatchEvent(new CustomEvent("ams:counts", { detail: { unread: 0, urgent: 0 } }));
  };

  return (
    <>
      <button ref={btn} type="button" onClick={toggle} className={cn("relative", className)} title="Notifications" aria-expanded={open} aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}>
        <Bell className={iconClass} />
        {unread > 0 && <span title={urgent ? `${urgent} urgent` : undefined} className={cn("absolute flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold", badgeClass, urgent ? "animate-pulse bg-red-500 text-white" : "bg-gold-400 text-navy-950")}>{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && createPortal(
        <div ref={panel} role="dialog" aria-label="Notifications" style={pos} className="anim-fade fixed z-50 flex max-h-[min(560px,80svh)] flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-semibold">Notifications{unread > 0 && <span className="ml-1.5 text-sm font-normal text-muted">{unread} unread</span>}</p>
            {unread > 0 && <button type="button" onClick={readAll} className="inline-flex items-center gap-1 text-xs font-medium text-navy-900 hover:underline"><CheckCheck className="size-3.5" /> Mark all read</button>}
          </div>
          <ul className="flex-1 divide-y divide-line overflow-y-auto overscroll-contain">
            {items === null && <li className="px-4 py-8 text-center text-sm text-muted">Loading…</li>}
            {items?.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted">No notifications yet.</li>}
            {items?.map((n) => (
              <li key={n.id}>
                <a href={`/notifications/open?id=${n.id}`} className={cn("flex gap-3 px-4 py-3 hover:bg-canvas", !n.readAt && "bg-navy-900/[0.03]")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : n.priority === "urgent" ? "bg-red-500" : "bg-gold-600")} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", !n.readAt && "font-medium")}>{n.title}</span>
                    {n.body && <span className="line-clamp-2 block text-xs text-muted">{n.body}</span>}
                    <span className="mt-0.5 block text-[11px] text-muted">{formatDistanceToNowStrict(new Date(n.createdAt), { addSuffix: true })}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <Link href="/notifications" onClick={() => setOpen(false)} className="border-t border-line px-4 py-2.5 text-center text-sm font-medium text-navy-900 hover:bg-canvas">See all notifications</Link>
        </div>, document.body)}
    </>
  );
}
