"use client";

import { useState } from "react";
import { CheckCircle2, Clock, ListChecks, Mail, MessageCircle, Phone, Users } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cn } from "@/lib/utils";
import type { ProcessOutcome, ProcessStep } from "@/lib/lead-process-shared";

const ICON = { call: Phone, whatsapp: MessageCircle, email: Mail, meeting: Users } as const;

function ago(ms: number) {
  const m = Math.round(Math.abs(ms) / 60_000);
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? "" : "s"}`;
}

/**
 * Lead page: where this lead is in the contact process. Shows every step (done / now / later), what to do now with
 * the tip and ready message, and a small "what happened?" form. Agents still change stages and plan calls themselves.
 */
export function ContactProcessCard({ leadId, steps, outcomes, index, dueAt, tries, ended, message, waHref, telHref, action, skip, canAct }: {
  leadId: string; steps: ProcessStep[]; outcomes: ProcessOutcome[]; index: number; dueAt: string | null;
  tries: { stepId: string; outcome: string; by: string | null; at: string }[]; ended: { at: string; why: string } | null;
  message: string; waHref: string | null; telHref: string | null; canAct: boolean;
  action: Parameters<typeof ActionForm>[0]["action"]; skip: (fd: FormData) => Promise<void>;
}) {
  const [outcome, setOutcome] = useState("");
  const chosen = outcomes.find((o) => o.id === outcome);
  const step = ended ? null : steps[index] ?? null;
  const late = dueAt ? Date.now() - +new Date(dueAt) : 0;
  const Icon = step ? ICON[step.channel] : ListChecks;

  return (
    <div className="mb-4 rounded-xl border border-line bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg bg-navy-900 text-white"><ListChecks className="size-4" /></span>
        <span className="text-sm font-semibold">Contact process</span>
        <span className="text-xs text-muted">{ended ? `Finished · ${ended.why}` : `Step ${index + 1} of ${steps.length}`}</span>
        {!ended && canAct && <form action={skip} className="ml-auto" onSubmit={(e) => { if (!confirm("End the contact process for this lead?")) e.preventDefault(); }}><input type="hidden" name="leadId" value={leadId} /><button className="text-xs text-muted hover:text-ink hover:underline">End process</button></form>}
      </div>

      {/* The steps as a strip: done ✓, now (highlighted), later. */}
      <ol className="mb-3 flex gap-1 overflow-x-auto pb-1">
        {steps.map((s, i) => { const t = tries[i]; const I = ICON[s.channel]; const now = !ended && i === index; return (
          <li key={s.id} title={t ? `${s.title}: ${t.outcome}${t.by ? ` · ${t.by}` : ""}` : s.title} className={cn("flex min-w-28 flex-1 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs", t ? "border-emerald-200 bg-emerald-50 text-emerald-900" : now ? "border-navy-900 bg-navy-900/[0.05] font-medium text-navy-900" : "border-line text-muted")}>
            {t ? <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" /> : <I className="size-3.5 shrink-0" />}
            <span className="truncate">{s.title}</span>
          </li>); })}
      </ol>

      {step && (
        <div className="rounded-lg bg-canvas/70 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="size-4 text-navy-900" />
            <span className="font-medium">Now: {step.title}</span>
            {dueAt && <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", late > 0 ? "bg-red-50 text-red-700" : "bg-sky-50 text-sky-800")}><Clock className="size-3" />{late > 0 ? `${ago(late)} late` : `due in ${ago(late)}`}</span>}
            <span className="ml-auto flex gap-1.5">
              {step.channel === "call" && telHref && <a href={telHref} className="inline-flex h-8 items-center gap-1 rounded-lg bg-navy-900 px-3 text-xs font-medium text-white hover:bg-navy-800"><Phone className="size-3.5" /> Call</a>}
              {step.channel === "whatsapp" && waHref && <a href={waHref} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700"><MessageCircle className="size-3.5" /> Open WhatsApp</a>}
            </span>
          </div>
          {step.tip && <p className="mt-1.5 text-sm text-ink/80">{step.tip}</p>}
          {message && <p className="mt-2 whitespace-pre-line rounded-md border border-dashed border-line bg-surface px-3 py-2 text-sm">{message}</p>}

          {canAct && (
            <ActionForm action={action} review={false} className="mt-3 space-y-2">
              <input type="hidden" name="leadId" value={leadId} />
              <p className="text-xs font-medium text-muted">Done it? What happened:</p>
              <div className="flex flex-wrap gap-1.5">
                {outcomes.map((o) => (
                  <label key={o.id} className={cn("cursor-pointer rounded-full border px-3 py-1 text-xs", outcome === o.id ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas")}>
                    <input type="radio" name="outcome" value={o.id} checked={outcome === o.id} onChange={() => setOutcome(o.id)} className="sr-only" />{o.label}
                  </label>
                ))}
              </div>
              {outcome && (
                <>
                  <textarea name="note" rows={2} required={chosen?.needNote} placeholder={chosen?.needNote ? "Short note (required): what did they say?" : "Note (optional)"} className="input min-h-14 py-2 text-sm" />
                  <div className="flex flex-wrap items-center gap-2">
                    <SubmitButton pendingText="Saving…">Save</SubmitButton>
                    <span className="text-xs text-muted">{chosen?.action === "next" ? (index + 1 < steps.length ? `Next: ${steps[index + 1]!.title}` : "That was the last step.") : chosen?.action === "followup" ? `Plans a follow-up call in ${chosen.days} day${chosen.days === 1 ? "" : "s"}.` : "Ends the process."} Change the stage yourself if needed.</span>
                  </div>
                </>
              )}
            </ActionForm>
          )}
        </div>
      )}
    </div>
  );
}
