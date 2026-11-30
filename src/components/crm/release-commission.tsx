import { ActionForm, SubmitButton } from "@/components/action-form";
import { releaseCommissionAction } from "@/app/(app)/crm/commissions/actions";

/** Release a deal's commission: amount (empty = the agent's share), which money holder pays, the date. */
export function ReleaseCommission({ dealId, share, holders, compact }: { dealId: string; share: number | null; holders: { id: string; name: string }[]; compact?: boolean }) {
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  return (
    <details className={compact ? "group relative" : "group"}>
      <summary className="inline-flex cursor-pointer list-none items-center rounded-md bg-navy-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-navy-800 [&::-webkit-details-marker]:hidden">Release commission</summary>
      <ActionForm action={releaseCommissionAction} className={compact ? "absolute right-0 z-20 mt-1 w-72 space-y-2 rounded-xl border border-line bg-surface p-3 text-left shadow-xl" : "mt-3 space-y-2 rounded-lg bg-canvas p-3"}>
        <input type="hidden" name="id" value={dealId} />
        <label className="block text-xs text-muted">Amount (Rs)<input name="amount" inputMode="decimal" placeholder={share ? String(Math.round(share)) : "Amount"} className="input mt-1 h-9" /></label>
        <label className="block text-xs text-muted">Paid from<select name="accountId" required defaultValue="" className="input mt-1 h-9"><option value="" disabled>Choose money holder…</option>{holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
        <label className="block text-xs text-muted">Date<input type="date" name="date" defaultValue={today} className="input mt-1 h-9" /></label>
        <input name="note" placeholder="Note (cheque no., transfer ref…)" className="input h-9" aria-label="Note" />
        <SubmitButton className="h-9 w-full" pendingText="Releasing…">Release and record in Finance</SubmitButton>
        <p className="text-[11px] text-muted">Empty amount = the agent&apos;s share. The agent is notified; an expense “Commission: …” is added in Finance.</p>
      </ActionForm>
    </details>
  );
}
