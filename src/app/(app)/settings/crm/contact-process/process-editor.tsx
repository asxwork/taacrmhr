"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, MessageCircle, Phone, Plus, Trash2, Mail, Users } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card } from "@/components/ui";
import { CHANNELS, type LeadProcess, type ProcessOutcome, type ProcessStep } from "@/lib/lead-process-shared";
import { saveContactProcess } from "./actions";

const ICON = { call: Phone, whatsapp: MessageCircle, email: Mail, meeting: Users } as const;
const uid = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;

/** Edit the steps and outcomes; everything is saved together as one JSON setting. */
export function ProcessEditor({ initial, statuses }: { initial: LeadProcess; statuses: { id: string; name: string; kind: string }[] }) {
  const [p, setP] = useState<LeadProcess>(initial);
  const setStep = (i: number, v: Partial<ProcessStep>) => setP((x) => ({ ...x, steps: x.steps.map((s, j) => (j === i ? { ...s, ...v } : s)) }));
  const setOut = (i: number, v: Partial<ProcessOutcome>) => setP((x) => ({ ...x, outcomes: x.outcomes.map((s, j) => (j === i ? { ...s, ...v } : s)) }));
  const move = <T,>(list: T[], i: number, d: number) => { const l = [...list]; const [it] = l.splice(i, 1); l.splice(i + d, 0, it!); return l; };

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={p.on} onChange={(e) => setP({ ...p, on: e.target.checked })} className="size-4 accent-navy-900" /> Show the contact process on new leads</label>
        <span className="text-xs text-muted">It shows on open leads from the last 30 days until the process ends. Agents can still do everything by hand.</span>
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="font-display text-lg font-semibold">Steps</h2>
        <p className="mb-4 text-sm text-muted">In order. “When” counts from the moment the lead came in. In a message, {"{name}"} becomes the client&apos;s first name and {"{agent}"} the agent&apos;s.</p>
        <ol className="space-y-3">
          {p.steps.map((s, i) => { const I = ICON[s.channel]; return (
            <li key={s.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-sm font-semibold text-white">{i + 1}</span>
                <I className="size-4 text-muted" />
                <input value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} maxLength={60} className="input h-9 min-w-40 flex-1" aria-label="Step name" />
                <select value={s.channel} onChange={(e) => setStep(i, { channel: e.target.value as ProcessStep["channel"] })} className="input h-9 w-32" aria-label="How">{CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
                <span className="text-xs text-muted">within</span>
                <input type="number" min={0} max={999} value={s.after} onChange={(e) => setStep(i, { after: Number(e.target.value) })} className="input h-9 w-20" aria-label="When" />
                <select value={s.unit} onChange={(e) => setStep(i, { unit: e.target.value as ProcessStep["unit"] })} className="input h-9 w-28" aria-label="Unit"><option value="min">minutes</option><option value="hour">hours</option><option value="day">days</option></select>
                <span className="ml-auto flex gap-1">
                  <button type="button" disabled={i === 0} onClick={() => setP({ ...p, steps: move(p.steps, i, -1) })} className="rounded-md p-1.5 text-muted hover:bg-canvas disabled:opacity-30" aria-label="Move up"><ArrowUp className="size-4" /></button>
                  <button type="button" disabled={i === p.steps.length - 1} onClick={() => setP({ ...p, steps: move(p.steps, i, 1) })} className="rounded-md p-1.5 text-muted hover:bg-canvas disabled:opacity-30" aria-label="Move down"><ArrowDown className="size-4" /></button>
                  <button type="button" disabled={p.steps.length === 1} onClick={() => setP({ ...p, steps: p.steps.filter((_, j) => j !== i) })} className="rounded-md p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30" aria-label="Remove step"><Trash2 className="size-4" /></button>
                </span>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <textarea value={s.tip} onChange={(e) => setStep(i, { tip: e.target.value })} maxLength={400} rows={2} placeholder="What the agent should do or say" className="input min-h-16 py-2 text-sm" aria-label="Tip for the agent" />
                <textarea value={s.message} onChange={(e) => setStep(i, { message: e.target.value })} maxLength={600} rows={2} placeholder={s.channel === "whatsapp" || s.channel === "email" ? "Message to send (optional)" : "Message (optional, for WhatsApp/email steps)"} className="input min-h-16 py-2 text-sm" aria-label="Message" />
              </div>
            </li>); })}
        </ol>
        {p.steps.length < 12 && <button type="button" onClick={() => setP({ ...p, steps: [...p.steps, { id: uid("s"), title: "New step", channel: "call", after: 1, unit: "day", tip: "", message: "" }] })} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted hover:bg-canvas hover:text-ink"><Plus className="size-4" /> Add step</button>}
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="font-display text-lg font-semibold">After each try: what happened?</h2>
        <p className="mb-4 text-sm text-muted">The choices an agent picks after a step. “Next step” keeps the process going; “Follow-up” ends it and plans a call; “End” just ends it. Changing the stage is optional: leave it on “Agent decides” so agents keep moving stages themselves.</p>
        <div className="space-y-2">
          {p.outcomes.map((o, i) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2.5">
              <input value={o.label} onChange={(e) => setOut(i, { label: e.target.value })} maxLength={40} className="input h-9 min-w-40 flex-1" aria-label="Outcome" />
              <select value={o.action} onChange={(e) => setOut(i, { action: e.target.value as ProcessOutcome["action"] })} className="input h-9 w-40" aria-label="Then"><option value="next">Go to next step</option><option value="followup">Follow-up call in…</option><option value="stop">End the process</option></select>
              {o.action === "followup" && <><input type="number" min={1} max={60} value={o.days || 1} onChange={(e) => setOut(i, { days: Number(e.target.value) })} className="input h-9 w-16" aria-label="Days" /><span className="text-xs text-muted">days</span></>}
              <select value={o.statusId} onChange={(e) => setOut(i, { statusId: e.target.value })} className="input h-9 w-44" aria-label="Stage"><option value="">Stage: agent decides</option>{statuses.map((s) => <option key={s.id} value={s.id}>Stage → {s.name}</option>)}</select>
              <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={o.needNote} onChange={(e) => setOut(i, { needNote: e.target.checked })} className="accent-navy-900" /> Note required</label>
              <button type="button" disabled={p.outcomes.length === 1} onClick={() => setP({ ...p, outcomes: p.outcomes.filter((_, j) => j !== i) })} className="ml-auto rounded-md p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30" aria-label="Remove outcome"><Trash2 className="size-4" /></button>
            </div>
          ))}
        </div>
        {p.outcomes.length < 10 && <button type="button" onClick={() => setP({ ...p, outcomes: [...p.outcomes, { id: uid("o"), label: "New outcome", action: "next", days: 0, statusId: "", needNote: false, good: false }] })} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted hover:bg-canvas hover:text-ink"><Plus className="size-4" /> Add outcome</button>}
      </Card>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 p-3 shadow-lg backdrop-blur">
        <ActionForm action={saveContactProcess} review={false} className="flex items-center gap-3">
          <input type="hidden" name="process" value={JSON.stringify(p)} />
          <SubmitButton pendingText="Saving…">Save process</SubmitButton>
        </ActionForm>
        <ActionForm action={saveContactProcess} review={false}>
          <input type="hidden" name="reset" value="1" />
          <button className="h-10 rounded-lg border border-line px-3 text-sm text-muted hover:bg-canvas hover:text-ink" onClick={(e) => { if (!confirm("Go back to the standard process? Your changes are replaced.")) e.preventDefault(); }}>Reset to standard</button>
        </ActionForm>
      </div>
    </div>
  );
}
