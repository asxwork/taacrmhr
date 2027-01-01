"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AppWindow, Maximize2, X } from "lucide-react";
import Link from "@/components/link";
import { AssistantChat } from "./assistant-chat";
import { Homi, HOMI_MOOD_TEXT, type HomiMood } from "./homi";

/** Opens Ask AMS in a window of its own (Homi large on the left). */
export function openAssistantWindow() {
  const w = Math.min(980, window.screen.availWidth - 40), h = Math.min(760, window.screen.availHeight - 60);
  const win = window.open("/assistant-window", "ams-assistant", `width=${w},height=${h},left=${window.screen.availWidth - w - 20},top=40`);
  win?.focus();
}

/**
 * Homi at the bottom right of every page: waves once a session, and opens Ask AMS as a pop-up over the page. The
 * window button moves the chat to a window of its own. Not shown on the Ask AMS page itself.
 */
export function HomiLauncher({ canAct, voice, name }: { canAct: boolean; voice: boolean; name: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [mood, setMood] = useState<HomiMood>("idle");
  const [greet, setGreet] = useState(false);
  useEffect(() => {
    try { if (!sessionStorage.getItem("ams.homi.waved")) { sessionStorage.setItem("ams.homi.waved", "1"); setGreet(true); setTimeout(() => setGreet(false), 4000); } } catch { /* private mode */ }
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const onMood = useCallback((m: HomiMood) => setMood(m), []);
  if (path?.startsWith("/assistant")) return null;

  return (
    <>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Close Ask AMS" : "Ask AMS: chat with Homi"} title="Ask AMS"
        className="fixed bottom-20 right-3 z-40 grid size-14 place-items-center rounded-full border-[3px] border-gold-400 bg-navy-900 shadow-xl transition hover:scale-105 lg:bottom-3 lg:right-16 print:hidden">
        <Homi mood={open ? mood : greet ? "wave" : "idle"} size={40} small />
        {greet && !open && <span className="anim-fade absolute bottom-full right-0 mb-2 whitespace-nowrap rounded-xl bg-navy-950 px-3 py-1.5 text-xs font-medium text-white shadow-lg">Salam! Kuch poochna hai?</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Ask AMS" className="fixed inset-x-2 bottom-36 top-16 z-50 flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl lg:inset-x-auto lg:bottom-20 lg:right-16 lg:top-auto lg:h-[min(620px,calc(100vh-7rem))] lg:w-[400px] print:hidden">
          <div className="flex items-center gap-2.5 bg-navy-900 px-3 py-2 text-white">
            <span className="grid size-9 place-items-center rounded-full bg-navy-800"><Homi mood={mood} size={30} small /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-tight">Ask AMS</p>
              <p className="truncate text-[11px] text-white/70">Homi · {HOMI_MOOD_TEXT[mood]}</p>
            </div>
            <button type="button" onClick={() => { setOpen(false); openAssistantWindow(); }} className="grid size-8 place-items-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white" title="Open in its own window" aria-label="Open in its own window"><AppWindow className="size-4" /></button>
            <Link href="/assistant" onClick={() => setOpen(false)} className="grid size-8 place-items-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white" title="Open the full page" aria-label="Open the full page"><Maximize2 className="size-4" /></Link>
            <button type="button" onClick={() => setOpen(false)} className="grid size-8 place-items-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white" title="Close" aria-label="Close"><X className="size-4" /></button>
          </div>
          <AssistantChat canAct={canAct} voice={voice} name={name} compact onMood={onMood} className="min-h-0 flex-1" />
        </div>
      )}
    </>
  );
}
