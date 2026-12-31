"use client";

import { useRef, useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { reportText, shown, type ReportField } from "@/lib/report-templates";
import { cn } from "@/lib/utils";

type Todo = { done: boolean; text: string; at?: string };

/**
 * The numbered daily report for this person's department / designation (the list teams send on WhatsApp).
 * AMS fills in what it knows; the person can correct anything. "Copy for WhatsApp" gives the exact text.
 */
export function ReportFields({ fields, initial, autos, name, date, todos }: { fields: ReportField[]; initial: string[]; autos: string[]; name: string; date: string; todos: Todo[] }) {
  const [vals, setVals] = useState(initial);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const set = (i: number, v: string) => setVals((x) => x.map((y, j) => (j === i ? v : y)));

  const text = () => {
    const form = box.current?.closest("form");
    const get = (n: string) => (form?.querySelector<HTMLTextAreaElement>(`[name="${n}"]`)?.value ?? "");
    return reportText({ name, date, fields, values: vals, notes: get("done"), tomorrow: get("tomorrow"), blockers: get("blockers"), todos });
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text()); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };

  return (
    <div ref={box} className="space-y-1.5">
      {fields.map((f, i) => {
        const v = vals[i] ?? "";
        const ams = autos[i];
        return (
          <div key={f.label} className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2">
            <input type="hidden" name="q" value={f.label} />
            <input type="hidden" name="a" value={shown(f, v)} data-filled={v.trim() ? "1" : "0"} />
            <span className="w-5 shrink-0 text-right text-xs font-semibold tabular-nums text-muted">{i + 1}.</span>
            <span className="min-w-0 flex-1 text-sm leading-tight">
              {f.label}
              {ams && ams !== v && <button type="button" onClick={() => set(i, ams)} className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-700 hover:bg-sky-100" title="What AMS recorded — tap to use it">AMS: {ams}</button>}
            </span>
            {f.kind === "yesno" ? (
              <div className="flex shrink-0 overflow-hidden rounded-lg border border-line text-xs font-medium">
                {["Yes", "No"].map((o) => (
                  <button key={o} type="button" onClick={() => set(i, v === o ? "" : o)} aria-pressed={v === o}
                    className={cn("px-3 py-1.5", v === o ? (o === "Yes" ? "bg-emerald-600 text-white" : "bg-red-500 text-white") : "hover:bg-canvas")}>{o}</button>
                ))}
              </div>
            ) : (
              <span className="flex shrink-0 items-center gap-1">
                <input value={v} onChange={(e) => set(i, e.target.value)} inputMode={f.kind === "number" ? "numeric" : undefined}
                  placeholder={f.kind === "time" ? "11:30" : f.kind === "number" ? "0" : ""} aria-label={f.label}
                  className={cn("input h-8 text-right tabular-nums", f.kind === "text" ? "w-44 text-left" : "w-20")} />
                {f.kind === "number" && f.target ? <span className="w-9 text-xs tabular-nums text-muted">/ {f.target}</span> : f.kind === "number" ? <span className="w-9" /> : null}
              </span>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" onClick={copy} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas">
          {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy for WhatsApp"}
        </button>
        <button type="button" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(text())}`, "_blank")} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm text-emerald-700 hover:bg-emerald-50">
          <MessageCircle className="size-4" /> Send on WhatsApp
        </button>
      </div>
    </div>
  );
}
