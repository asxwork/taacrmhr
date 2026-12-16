"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MessagesSquare } from "lucide-react";
import { NotificationBell } from "./notification-bell";

/** Round Messenger and bell buttons at the bottom right (big screens), above the "?" Tutorials button. */
export function FloatingBell({ unread: unread0, urgent: urgent0, chat: chat0 = -1 }: { unread: number; urgent: number; chat?: number }) {
  const [c, setC] = useState({ unread: unread0, urgent: urgent0, chat: chat0 });
  useEffect(() => setC({ unread: unread0, urgent: urgent0, chat: chat0 }), [unread0, urgent0, chat0]);
  useEffect(() => {
    const on = (e: Event) => setC((x) => ({ ...x, ...(e as CustomEvent<Partial<typeof x>>).detail }));
    window.addEventListener("ams:counts", on);
    return () => window.removeEventListener("ams:counts", on);
  }, []);
  const round = "flex size-11 items-center justify-center rounded-full bg-surface text-navy-900 shadow-lg ring-4 ring-white/60 transition hover:scale-105";
  return (
    <div className="fixed bottom-24 right-6 z-40 hidden flex-col items-center gap-3 lg:flex print:hidden [html[data-page-help]_&]:bottom-[9.5rem]">
      {c.chat >= 0 && (
        <Link href="/chat" className={`relative ${round}`} title="Messenger" aria-label={`Messenger${c.chat ? ` (${c.chat} unread)` : ""}`}>
          <MessagesSquare className="size-5" />
          {c.chat > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[11px] font-semibold text-white">{c.chat > 99 ? "99+" : c.chat}</span>}
        </Link>
      )}
      <NotificationBell unread={c.unread} urgent={c.urgent} className={round} iconClass="size-5" badgeClass="-right-1 -top-1 h-5 min-w-5 text-[11px]" />
    </div>
  );
}
