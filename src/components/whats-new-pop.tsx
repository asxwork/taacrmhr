"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { markWhatsNewSeen } from "@/app/(app)/help/whats-new/actions";

type Item = { id: string; title: string; body: string; href?: string };

/** Once per release: what's new in AMS for this person, with "Show me" to open each thing. */
export function WhatsNewPop({ release }: { release: { id: string; title: string; date: string; items: Item[] } }) {
  const [open, setOpen] = useState(true);
  const [, start] = useTransition();
  const router = useRouter();
  if (!open) return null;
  const done = (href?: string) => {
    setOpen(false);
    start(async () => { await markWhatsNewSeen(release.id); if (href) router.push(href); });
  };
  const date = new Date(`${release.date}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-navy-950/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="What's new in AMS">
      <div className="anim-pop flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl">
        <div className="relative bg-gradient-to-br from-navy-900 to-[#1d3f6b] px-5 py-5 text-white">
          <button onClick={() => done()} aria-label="Close" className="absolute right-3 top-3 grid size-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"><X className="size-4" /></button>
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-400"><Sparkles className="size-3.5" /> New in AMS · {date}</p>
          <h2 className="mt-1.5 text-lg font-semibold leading-snug">{release.title}</h2>
          <p className="mt-0.5 text-xs text-white/60">{release.items.length} thing{release.items.length === 1 ? "" : "s"} for you</p>
        </div>
        <ul className="flex-1 divide-y divide-line overflow-y-auto">
          {release.items.map((i, n) => (
            <li key={i.id} className="flex gap-3 px-5 py-3.5">
              <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-navy-900/[0.07] text-xs font-semibold text-navy-900">{n + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{i.title}</p>
                <p className="mt-0.5 text-sm text-muted">{i.body}</p>
                {i.href && <button onClick={() => done(i.href)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-navy-900 hover:underline">Show me <ArrowRight className="size-3" /></button>}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <button onClick={() => done("/help/whats-new")} className="text-xs text-muted hover:text-ink">All updates</button>
          <button onClick={() => done()} className="h-10 rounded-xl bg-navy-900 px-5 text-sm font-semibold text-white hover:bg-navy-800">Got it</button>
        </div>
      </div>
    </div>
  );
}
