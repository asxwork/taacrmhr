"use client";

import { useCallback, useState } from "react";
import { AssistantChat } from "./assistant-chat";
import { Homi, HOMI_MOOD_TEXT, type HomiMood } from "./homi";

const QUICK = [
  ["Today's follow-ups", "Aaj mere kitne follow-ups hain? List bana do."],
  ["New leads this week", "How many new leads came this week, by source?"],
  ["Find a property", "Mujhe DHA mein 1 kanal ghar chahiye, 5 crore tak. Kya available hai?"],
  ["My leave balance", "How many leaves do I have left this year?"],
] as const;

/** Ask AMS in a window of its own: Homi large on the left (shows what it's doing), quick questions, the chat on the right. */
export function AssistantWindow({ canAct, voice, name }: { canAct: boolean; voice: boolean; name: string }) {
  const [mood, setMood] = useState<HomiMood>("wave");
  const onMood = useCallback((m: HomiMood) => setMood(m), []);
  return (
    <div className="flex h-dvh flex-col bg-canvas md:flex-row">
      <aside className="flex shrink-0 items-center gap-4 bg-navy-900 p-4 text-white md:w-64 md:flex-col md:justify-start md:gap-3 md:p-6">
        <div className="grid place-items-center"><Homi mood={mood} size={150} className="hidden md:block" label={`Homi: ${HOMI_MOOD_TEXT[mood]}`} /><Homi mood={mood} size={56} className="md:hidden" /></div>
        <div className="md:text-center">
          <p className="text-lg font-semibold">Homi</p>
          <p className="text-xs text-white/70" aria-live="polite">{HOMI_MOOD_TEXT[mood]}</p>
        </div>
        <div className="hidden w-full flex-col gap-2 pt-2 md:flex">
          {QUICK.map(([label, q]) => (
            <button key={label} type="button" onClick={() => window.dispatchEvent(new CustomEvent("ams:assistant-ask", { detail: q }))}
              className="rounded-lg bg-white/10 px-3 py-2 text-left text-sm hover:bg-white/15">{label}</button>
          ))}
        </div>
        <p className="mt-auto hidden text-center text-[11px] text-white/50 md:block">Homi only sees what you&apos;re allowed to see. Nothing is saved until you press Confirm.</p>
      </aside>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AssistantChat canAct={canAct} voice={voice} name={name} onMood={onMood} className="min-h-0 flex-1" />
      </main>
    </div>
  );
}
