"use client";

import { useEffect, useState } from "react";
import { NotificationBell } from "./notification-bell";

/** Round bell at the bottom right (big screens), just above the "?" Tutorials button; opens the notifications pop-up. */
export function FloatingBell({ unread: unread0, urgent: urgent0 }: { unread: number; urgent: number }) {
  const [c, setC] = useState({ unread: unread0, urgent: urgent0 });
  useEffect(() => setC({ unread: unread0, urgent: urgent0 }), [unread0, urgent0]);
  useEffect(() => {
    const on = (e: Event) => setC((x) => ({ ...x, ...(e as CustomEvent<Partial<typeof x>>).detail }));
    window.addEventListener("ams:counts", on);
    return () => window.removeEventListener("ams:counts", on);
  }, []);
  return (
    <div className="fixed bottom-24 right-6 z-40 hidden lg:block print:hidden [html[data-page-help]_&]:bottom-[9.5rem]">
      <NotificationBell unread={c.unread} urgent={c.urgent}
        className="flex size-11 items-center justify-center rounded-full bg-surface text-navy-900 shadow-lg ring-4 ring-white/60 transition hover:scale-105"
        iconClass="size-5" badgeClass="-right-1 -top-1 h-5 min-w-5 text-[11px]" />
    </div>
  );
}
