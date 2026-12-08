"use client";

// The "Add new" layout used across AMS (Option B): numbered section cards on the left, a live summary on the right
// that fills in as you type, and a save bar that stays at the bottom. It sizes itself to where it sits: two columns
// on a full page, one column (no summary) inside a drawer.
import { useEffect, useRef, useState } from "react";
import { fmtPKR, parseAmount } from "@/lib/crm-shared";
import { SubmitButton } from "./action-form";
import { LinkButton } from "./ui";
import { cn } from "@/lib/utils";

/** Two-column body: sections, plus the summary on wide screens. */
export function FormBody({ summary, children }: { summary?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="@container">
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_320px] @4xl:gap-6">
        <div className="min-w-0 space-y-4">{children}</div>
        {summary && <aside className="sticky top-4 hidden @4xl:block">{summary}</aside>}
      </div>
    </div>
  );
}

/** One numbered card ("1  Client"). Optional sections get a grey number and "· optional". */
export function FormSection({ n, title, hint, optional, children, className }: { n?: number; title: string; hint?: string; optional?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-surface p-4 shadow-xs sm:p-5", className)}>
      <div className="mb-4 flex items-start gap-3">
        {n != null && <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold", optional ? "bg-canvas text-ink/70 ring-1 ring-line" : "bg-navy-900 text-white")}>{n}</span>}
        <div className="min-w-0">
          <h2 className="font-semibold leading-7">{title}{optional && <span className="ml-1.5 text-[13px] font-normal text-muted">· optional</span>}</h2>
          {hint && <p className="text-xs text-muted">{hint}</p>}
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export type SummaryRow = { name: string; label: string; /** Shown when the field is empty. */ empty?: string; /** Highlight an empty value (e.g. "Not added"). */ warn?: boolean; money?: boolean };

/** Reads one field of the form as display text (selected option text, ticked boxes, file names). */
function readField(form: HTMLFormElement, name: string): string {
  const els = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${CSS.escape(name)}"]`)];
  const out: string[] = [];
  for (const el of els) {
    if (el instanceof HTMLSelectElement) { const o = el.selectedOptions[0]; if (el.value && o) out.push(o.text.trim()); }
    else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) { if (el.checked) out.push(el.closest("label")?.textContent?.trim() || el.value); }
    else if (el instanceof HTMLInputElement && el.type === "file") { const n = el.files?.length ?? 0; if (n) out.push(n === 1 ? el.files![0]!.name : `${n} files`); }
    else if (el.value.trim()) out.push(el.value.trim());
  }
  return out.join(", ");
}

const money = (s: string) => { const n = parseAmount(s); return n ? `PKR ${fmtPKR(n, { prefix: false })}` : s; };

/**
 * Summary card that fills in as the form is typed in: a big headline value (e.g. the amount or the name), a line under
 * it, and label → value rows. Only the field names are passed; values are read from the form around it.
 */
export function LiveSummary({ heading = "Summary", main, mainEmpty = "—", sub, rows, note }: {
  heading?: string; main: { name: string; money?: boolean }; mainEmpty?: string; sub?: string[]; rows: SummaryRow[]; note?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const names = [main.name, ...(sub ?? []), ...rows.map((r) => r.name)];
    const read = () => {
      const next = Object.fromEntries(names.map((n) => [n, readField(form, n)]));
      setVals((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    };
    read();
    form.addEventListener("input", read); form.addEventListener("change", read);
    // Fields some forms fill from code (pickers) don't fire events: check now and then too.
    const t = setInterval(read, 1500);
    return () => { form.removeEventListener("input", read); form.removeEventListener("change", read); clearInterval(t); };
  }, [main.name, sub, rows]);
  const headline = vals[main.name] ? (main.money ? money(vals[main.name]!) : vals[main.name]) : mainEmpty;
  const subLine = (sub ?? []).map((n) => vals[n]).filter(Boolean).join(" · ");
  return (
    <div ref={ref} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      <div className="bg-navy-900 px-5 py-4 text-white">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/70">{heading}</p>
        <p className="mt-1 break-words text-2xl font-bold leading-tight">{headline}</p>
        {subLine && <p className="mt-1 text-[13px] text-gold-300">{subLine}</p>}
      </div>
      <dl className="px-5 py-1.5 text-sm">
        {rows.map((r) => {
          const v = vals[r.name];
          return (
            <div key={r.name} className="flex items-baseline justify-between gap-3 border-b border-line/70 py-2.5 last:border-0">
              <dt className="shrink-0 text-muted">{r.label}</dt>
              <dd className={cn("min-w-0 truncate text-right font-medium", !v && (r.warn ? "text-amber-700" : "font-normal text-muted"))}>{v ? (r.money ? money(v) : v) : r.empty ?? "—"}</dd>
            </div>
          );
        })}
      </dl>
      {note && <div className="border-t border-line bg-canvas/60 px-5 py-3 text-xs text-muted">{note}</div>}
    </div>
  );
}

/** Save bar fixed to the bottom of the form, with how many required fields are filled. */
export function SaveBar({ submitLabel, pendingText = "Saving…", cancelHref, extra, submitVariant = "primary" }: { submitLabel: string; pendingText?: string; cancelHref?: string; extra?: React.ReactNode; submitVariant?: "primary" | "secondary" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [req, setReq] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const count = () => {
      const els = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[required]")].filter((e) => !e.disabled && e.type !== "hidden");
      setReq({ total: els.length, done: els.filter((e) => (e instanceof HTMLInputElement && (e.type === "checkbox" || e.type === "radio") ? e.checked : !!e.value.trim())).length });
    };
    count();
    form.addEventListener("input", count); form.addEventListener("change", count);
    return () => { form.removeEventListener("input", count); form.removeEventListener("change", count); };
  }, []);
  return (
    <div ref={ref} className="sticky bottom-0 z-10 -mx-1 mt-2 flex flex-wrap items-center gap-2 rounded-t-xl border-t border-line bg-surface/95 px-3 py-3 shadow-[0_-8px_24px_-12px_rgba(11,31,58,0.18)] backdrop-blur">
      <span className="mr-auto text-[13px] text-muted">
        {req.total ? (req.done === req.total ? <span className="font-medium text-emerald-700">✓ Everything needed is filled</span> : <>{req.done} of {req.total} needed fields filled</>) : null}
      </span>
      {cancelHref && <LinkButton href={cancelHref} variant="ghost" scroll={false}>Cancel</LinkButton>}
      <SubmitButton pendingText={pendingText} variant={submitVariant}>{submitLabel}</SubmitButton>
      {extra}
    </div>
  );
}
