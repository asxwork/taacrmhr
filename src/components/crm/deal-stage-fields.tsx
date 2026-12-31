"use client";

import { useState } from "react";
import { Field } from "@/components/ui";

type P = { id: string; name: string; isDefault: boolean; stages: { id: string; name: string; kind: string }[] };
const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

/**
 * Where the deal starts: Token / Booking, Finalizing, Down payment due or Closed (a deal is a committed deal).
 * Asks for the token (always, unless closed), the down payment day (Down payment due) or the closing date (Closed).
 */
export function DealStageFields({ pipelines, plain, superAdmin }: { pipelines: P[]; /** Inside a form section: no box of its own. */ plain?: boolean; /** Can set any closing date without approval. */ superAdmin?: boolean }) {
  const [pid, setPid] = useState((pipelines.find((p) => p.isDefault) ?? pipelines[0])?.id ?? "");
  const p = pipelines.find((x) => x.id === pid);
  const stages = p?.stages.filter((s) => s.kind === "open" || s.kind === "won") ?? [];
  const [sid, setSid] = useState(stages[0]?.id ?? "");
  const stage = stages.find((s) => s.id === sid) ?? stages[0];
  const closed = stage?.kind === "won";
  const downDue = !!stage && /down ?payment/i.test(stage.name);

  return (
    <div className={plain ? "space-y-3" : "space-y-3 rounded-xl border border-line bg-canvas/40 p-4"}>
      {pipelines.length > 1 ? (
        <Field label="Pipeline">
          <select name="pipelineId" value={pid} onChange={(e) => { setPid(e.target.value); setSid(pipelines.find((x) => x.id === e.target.value)?.stages[0]?.id ?? ""); }} className="input">
            {pipelines.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
      ) : <input type="hidden" name="pipelineId" value={pid} />}
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-ink/85">Where is the deal now?</p>
        <div className="flex flex-wrap gap-1.5">
          {stages.map((s) => (
            <label key={s.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${stage?.id === s.id ? (s.kind === "won" ? "border-emerald-600 bg-emerald-600 text-white" : "border-navy-900 bg-navy-900 text-white") : "border-line bg-surface hover:bg-canvas"}`}>
              <input type="radio" name="stageId" value={s.id} checked={stage?.id === s.id} onChange={() => setSid(s.id)} className="sr-only" />{s.name}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted">Still talking, no token yet? Keep it as a lead — deals are only for committed clients.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={closed ? "Token paid (if any)" : "Token amount"}><input name="tokenAmount" required={!closed} placeholder="e.g. 5 lac" className="input" /></Field>
        <Field label="Token date"><input type="date" name="tokenDate" defaultValue={today()} className="input" /></Field>
        {!closed && <Field label="Down payment"><input name="downPaymentAmount" placeholder={downDue ? "e.g. 50 lac" : "If known"} className="input" /></Field>}
        {!closed && <Field label="Down payment day"><input type="date" name="downPaymentDue" required={downDue} className="input" /></Field>}
        {closed && <Field label="Closing date"><input type="date" name="closedAt" required max={today()} defaultValue={today()} className="input" /></Field>}
      </div>
      {closed && !superAdmin && <p className="text-xs text-muted">Closed on another day? Pick it: the deal is saved as closed today and the Super Admin approves the date.</p>}
    </div>
  );
}
