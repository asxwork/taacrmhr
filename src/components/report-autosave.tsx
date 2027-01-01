"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { autosaveWorkReport } from "@/app/(app)/me/report/actions";
import { cn } from "@/lib/utils";

/**
 * Daily report: shows how many lines are filled in, and once every line is filled it saves by itself
 * (as a draft until the person presses Send report; a sent report is just kept up to date). Photos are left alone.
 */
export function ReportAutosave({ sent }: { sent: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const last = useRef<string>("");
  const [state, setState] = useState<{ filled: number; total: number; saving: boolean; at: Date | null; error?: string }>({ filled: 0, total: 0, saving: false, at: null });

  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      // The numbered lines say whether they're filled; extra questions count when they have an answer.
      const lines = [...form.querySelectorAll<HTMLInputElement>('input[name="a"]')];
      const filled = lines.filter((i) => (i.dataset.filled ? i.dataset.filled === "1" : !!i.value.trim())).length;
      const done = form.querySelector<HTMLTextAreaElement>('[name="done"]');
      const needsNotes = !lines.length;
      const total = lines.length + (needsNotes ? 1 : 0);
      const all = filled + (needsNotes && (done?.value.trim().length ?? 0) >= 5 ? 1 : 0);
      const fd = new FormData(form);
      fd.delete("files"); fd.delete("keep"); fd.delete("email"); fd.delete("intent");
      const sig = JSON.stringify([...fd.entries()].map(([k, v]) => [k, String(v)]));
      return { filled: all, total, complete: total > 0 && all === total, fd, sig };
    };
    last.current = read().sig; // what's on screen when the page opens is already saved
    const tick = () => {
      const r = read();
      setState((s) => ({ ...s, filled: r.filled, total: r.total }));
      if (!r.complete || r.sig === last.current) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const now = read();
        if (!now.complete || now.sig === last.current) return;
        setState((s) => ({ ...s, saving: true, error: undefined }));
        const res: { at?: string; error?: string } = await autosaveWorkReport(now.fd).catch(() => ({ error: "Couldn't save. Check the internet." }));
        if (!res.error) last.current = now.sig;
        setState((s) => ({ ...s, saving: false, at: res.at ? new Date(res.at) : s.at, error: res.error }));
      }, 1500);
    };
    tick();
    // Typing, the Yes/No buttons and the AMS chips all change the form; check it a moment later.
    const later = () => setTimeout(tick, 50);
    form.addEventListener("input", later); form.addEventListener("change", later); form.addEventListener("click", later);
    return () => { clearTimeout(timer); form.removeEventListener("input", later); form.removeEventListener("change", later); form.removeEventListener("click", later); };
  }, []);

  const { filled, total, saving, at, error } = state;
  return (
    <span ref={anchor} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {total > 0 && (
        <span className={cn("inline-flex items-center gap-1.5 font-medium", filled === total ? "text-emerald-700" : "text-muted")}>
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((filled / total) * 100)}%` }} /></span>
          {filled} of {total} filled
        </span>
      )}
      {saving ? <span className="inline-flex items-center gap-1 text-muted"><Loader2 className="size-3.5 animate-spin" /> Saving…</span>
        : error ? <span className="text-red-600">{error}</span>
        : at ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-3.5" /> Auto-saved {at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" })}{sent ? "" : " · not sent yet"}</span>
        : filled < total ? <span className="text-muted">Fill every line and it saves by itself</span> : null}
    </span>
  );
}
