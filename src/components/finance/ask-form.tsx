"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { askAboutEntry } from "@/app/(app)/finance/query-actions";

const QUICK = ["When was this spent exactly?", "Why was this needed?", "Please attach the bill / receipt.", "Who approved this?", "Who was it paid to, and how?"];

/** The boss's question box, with quick picks that fill it. */
export function AskForm({ entryId }: { entryId: string }) {
  const [q, setQ] = useState("");
  return (
    <ActionForm action={askAboutEntry} className="space-y-2" onSuccess={() => setQ("")}>
      <input type="hidden" name="entryId" value={entryId} />
      <textarea name="question" required rows={2} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this expense…" className="input h-auto py-2 text-sm" />
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((t) => <button key={t} type="button" onClick={() => setQ((v) => (v ? `${v}\n${t}` : t))} className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-muted hover:bg-canvas hover:text-ink">{t}</button>)}
      </div>
      <SubmitButton className="h-9 px-4 text-sm">Ask</SubmitButton>
    </ActionForm>
  );
}
