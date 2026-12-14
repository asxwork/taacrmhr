import { CheckCircle2, Circle, FileDown, HeartPulse, Users } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";
import { fmtPKR } from "@/lib/crm-shared";
import { HANDOVER_STEPS, SPLIT_ROLES, readHandover } from "@/lib/deal-health";
import { addDealSplit, toggleHandover, updateDealSplit } from "@/app/(app)/crm/deals/extra-actions";

const TONE = { green: "bg-emerald-50 text-emerald-800 ring-emerald-200", amber: "bg-amber-50 text-amber-800 ring-amber-200", red: "bg-red-50 text-red-700 ring-red-200", slate: "bg-slate-100 text-slate-600 ring-slate-200" } as const;

/** Deal health: score, label and what to fix. */
export function DealHealthCard({ health }: { health: { score: number | null; tone: keyof typeof TONE; label: string; reasons: string[] } }) {
  return (
    <Card className={cn("p-4 ring-1", TONE[health.tone])}>
      <div className="flex items-center gap-2">
        <HeartPulse className="size-4" />
        <span className="text-sm font-semibold">Deal health: {health.label}</span>
        {health.score != null && <span className="ml-auto text-lg font-bold tabular-nums">{health.score}</span>}
      </div>
      {health.reasons.length > 0 ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm">{health.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      ) : health.score != null ? <p className="mt-1 text-sm">Payments on time, papers in, nothing stuck.</p> : null}
    </Card>
  );
}

/** Handover checklist (closed deals): tick each step; who and when are kept. */
export function DealHandoverCard({ dealId, handover, canEdit }: { dealId: string; handover: string | null; canEdit: boolean }) {
  const h = readHandover(handover);
  const done = HANDOVER_STEPS.filter(([k]) => h[k]?.done).length;
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-medium">Handover</h2><span className="text-xs text-muted">{done} of {HANDOVER_STEPS.length} done</span></div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-black/5"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / HANDOVER_STEPS.length) * 100}%` }} /></div>
      <ul className="space-y-1">
        {HANDOVER_STEPS.map(([k, label]) => {
          const s = h[k];
          const row = <>{s?.done ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <Circle className="size-4 shrink-0 text-muted" />}<span className={cn("flex-1", s?.done && "text-muted line-through")}>{label}</span>{s?.done && s.at && <span className="text-[11px] text-muted">{s.by} · {fmtDate(new Date(s.at))}</span>}</>;
          return (
            <li key={k}>
              {canEdit ? (
                <form action={toggleHandover}><input type="hidden" name="dealId" value={dealId} /><input type="hidden" name="step" value={k} /><button className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-canvas">{row}</button></form>
              ) : <div className="flex items-center gap-2 px-1.5 py-1 text-sm">{row}</div>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

type Split = { id: string; name: string; role: string; pct: number | null; amount: number | null; paidAt: Date | null };

/** Commission split: who shares the commission (agents, CSR, partner), each person's amount, and paid or not. */
export function DealSplitCard({ dealId, splits, commission, people, canEdit }: { dealId: string; splits: Split[]; commission: number | null; people: { id: string; name: string }[]; canEdit: boolean }) {
  const amountOf = (s: Split) => (s.pct != null ? (commission != null ? (commission * s.pct) / 100 : null) : s.amount);
  const totalPct = splits.reduce((n, s) => n + (s.pct ?? 0), 0);
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-medium"><Users className="size-4 text-muted" /> Commission split</h2>{commission != null && <span className="text-xs text-muted">of {fmtPKR(commission)}{totalPct ? ` · ${totalPct}% shared` : ""}</span>}</div>
      {splits.length === 0 ? <p className="text-sm text-muted">Nobody added yet. Add the agents, CSR or partner who share this deal&apos;s commission.</p> : (
        <ul className="divide-y divide-line text-sm">
          {splits.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><span className="font-medium">{s.name}</span> <span className="text-xs text-muted">· {SPLIT_ROLES.find(([r]) => r === s.role)?.[1] ?? s.role}{s.pct != null ? ` · ${s.pct}%` : ""}</span></span>
              <span className="tabular-nums">{fmtPKR(amountOf(s))}</span>
              {canEdit ? (
                <>
                  <form action={updateDealSplit}><input type="hidden" name="id" value={s.id} /><button className={cn("rounded-full px-2 py-0.5 text-xs font-medium", s.paidAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")} title="Click to change">{s.paidAt ? `Paid ${fmtDate(s.paidAt)}` : "Not paid"}</button></form>
                  <form action={updateDealSplit}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="delete" /><button className="rounded px-1.5 text-xs text-muted hover:text-red-600" title="Remove">×</button></form>
                </>
              ) : <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", s.paidAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{s.paidAt ? "Paid" : "Not paid"}</span>}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <ActionForm action={addDealSplit} className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
          <input type="hidden" name="dealId" value={dealId} />
          <select name="userId" className="input col-span-2 h-9" defaultValue=""><option value="">Pick a person… (or type a name below)</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input name="name" placeholder="Name, if not in the list" className="input col-span-2 h-9" />
          <select name="role" className="input h-9" defaultValue="agent">{SPLIT_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <input name="pct" placeholder="Share %" inputMode="decimal" className="input h-9" aria-label="Share %" />
          <input name="amount" placeholder="…or a fixed amount, e.g. 50,000" className="input col-span-2 h-9" />
          <div className="col-span-2"><SubmitButton variant="secondary" pendingText="Adding…">Add to the split</SubmitButton></div>
        </ActionForm>
      )}
    </Card>
  );
}

/** Ready-to-print papers made from the deal. */
export function DealPapersCard({ dealId }: { dealId: string }) {
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm hover:bg-canvas";
  return (
    <Card className="p-5">
      <h2 className="mb-1 text-sm font-medium">Papers</h2>
      <p className="mb-3 text-xs text-muted">Made from this deal&apos;s client, property and amounts, ready to print and sign.</p>
      <div className="flex flex-wrap gap-2">
        <a href={`/api/deals/${dealId}/paper?kind=token`} target="_blank" rel="noreferrer" className={btn}><FileDown className="size-4" /> Token receipt</a>
        <a href={`/api/deals/${dealId}/paper?kind=booking`} target="_blank" rel="noreferrer" className={btn}><FileDown className="size-4" /> Booking form</a>
      </div>
    </Card>
  );
}
