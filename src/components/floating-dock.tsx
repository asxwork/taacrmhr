"use client";

import { useEffect, useState } from "react";
import { ChevronDown, GraduationCap, MessagesSquare, X, LifeBuoy } from "lucide-react";
import { NotificationBell } from "./notification-bell";
import { cn } from "@/lib/utils";

type Panel = { title: string; src: string } | null;

/**
 * Small round buttons at the bottom right (big screens): Messenger, Notifications and Tutorials. Each opens as a
 * pop-up over the page (the bell has its own pop-up; Messenger and Tutorials open their page in a panel), so you
 * never leave what you were doing.
 */
export function FloatingDock({ unread: unread0, urgent: urgent0, chat: chat0 = -1 }: { unread: number; urgent: number; chat?: number }) {
  const [c, setC] = useState({ unread: unread0, urgent: urgent0, chat: chat0 });
  const [panel, setPanel] = useState<Panel>(null);
  // Folded into one small button so it never covers tables; opens on click (remembered on this computer).
  const [open, setOpen] = useState(false);
  useEffect(() => { try { setOpen(localStorage.getItem("ams:dock") === "1"); } catch {} }, []);
  const setDock = (v: boolean) => { setOpen(v); try { localStorage.setItem("ams:dock", v ? "1" : "0"); } catch {} if (!v) setPanel(null); };
  useEffect(() => setC({ unread: unread0, urgent: urgent0, chat: chat0 }), [unread0, urgent0, chat0]);
  useEffect(() => {
    const on = (e: Event) => setC((x) => ({ ...x, ...(e as CustomEvent<Partial<typeof x>>).detail }));
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPanel(null); };
    window.addEventListener("ams:counts", on);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("ams:counts", on); window.removeEventListener("keydown", esc); };
  }, []);
  const round = "relative flex size-11 items-center justify-center rounded-full bg-surface text-navy-900 shadow-lg ring-1 ring-black/5 transition hover:scale-105 hover:shadow-xl";
  const toggle = (p: NonNullable<Panel>) => setPanel((cur) => (cur?.src === p.src ? null : p));
  return (
    <>
      {!open && (
        <button type="button" data-dock onClick={() => setDock(true)} className="fixed bottom-3 right-3 z-40 hidden size-10 items-center justify-center rounded-full bg-navy-900 text-white shadow-lg ring-1 ring-black/10 transition hover:scale-105 lg:flex print:hidden" title="Messenger, notifications and help" aria-label="Open Messenger, notifications and help">
          <LifeBuoy className="size-5" />
          {c.unread + Math.max(c.chat, 0) > 0 && <span className={cn("absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white", c.urgent ? "bg-red-500" : "bg-amber-500")}>{c.unread + Math.max(c.chat, 0) > 99 ? "99+" : c.unread + Math.max(c.chat, 0)}</span>}
        </button>
      )}
      <div data-dock className={cn("fixed bottom-3 right-3 z-40 hidden flex-col items-center gap-2 rounded-full bg-surface/80 p-1.5 shadow-xl ring-1 ring-black/5 backdrop-blur print:hidden", open && "lg:flex")}>
        {c.chat >= 0 && (
          <button type="button" onClick={() => toggle({ title: "Messenger", src: "/chat" })} className={cn(round, panel?.src === "/chat" && "ring-2 ring-navy-900")} title="Messenger" aria-label={`Messenger${c.chat ? ` (${c.chat} unread)` : ""}`}>
            <MessagesSquare className="size-[22px]" />
            {c.chat > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-semibold text-white">{c.chat > 99 ? "99+" : c.chat}</span>}
          </button>
        )}
        <NotificationBell unread={c.unread} urgent={c.urgent} className={round} iconClass="size-[22px]" badgeClass="-right-1 -top-1 h-5 min-w-5 text-[11px]" />
        <button type="button" onClick={() => {
          // The guide for exactly this page when there is one (opens as a pop-up); otherwise all tutorials in the panel.
          if (document.documentElement.dataset.pageHelp) { setPanel(null); window.dispatchEvent(new Event("ams:help")); }
          else toggle({ title: "Tutorials", src: "/help" });
        }} className={cn(round, panel?.src === "/help" && "ring-2 ring-navy-900")} title="Tutorial for this page" aria-label="Tutorials">
          <GraduationCap className="size-[22px]" />
        </button>
        <button type="button" onClick={() => setDock(false)} className="flex size-7 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink" title="Fold away" aria-label="Fold away"><ChevronDown className="size-4" /></button>
      </div>
      {panel && (
        <div role="dialog" aria-label={panel.title} className="fixed bottom-4 right-20 z-50 hidden h-[min(640px,calc(100vh-2rem))] w-[min(440px,calc(100vw-6rem))] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl lg:flex print:hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <p className="text-sm font-semibold">{panel.title}</p>
            <div className="flex items-center gap-1">
              <a href={panel.src} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-ink">Open full page</a>
              <button type="button" onClick={() => setPanel(null)} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink"><X className="size-4" /></button>
            </div>
          </div>
          <iframe key={panel.src} src={panel.src} title={panel.title} className="min-h-0 flex-1 border-0" />
        </div>
      )}
    </>
  );
}
