import { requirePermission } from "@/lib/permissions";
import { financeConfig } from "@/lib/finance";
import { receiptReadingOn } from "@/lib/finance-receipt";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, LinkButton, PageHeader } from "@/components/ui";
import { LayoutTemplate } from "lucide-react";
import { readOlderBills, saveFinanceSettings } from "../actions";
import { db } from "@/lib/db";

export const metadata = { title: "Settings · Finance" };

export default async function FinanceSettings() {
  const user = await requirePermission("finance.settings", "edit");
  const [cfg, withoutText] = await Promise.all([financeConfig(), db.finProof.count({ where: { ocrText: null } })]);
  return (
    <>
      <PageHeader title="Finance settings" description="Rules for proof, approvals and closing months." actions={user.isSuperAdmin && <LinkButton href="/finance/layouts" variant="secondary"><LayoutTemplate className="size-4" /> Finance layouts</LinkButton>} />
      <div className="grid max-w-3xl grid-cols-1 gap-6">
        <Card id="receipt-reading" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Receipt reading {receiptReadingOn() ? <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">On</span> : <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">Off</span>}</h2>
          <p className="text-sm text-muted">{receiptReadingOn() ? "When someone takes a photo of a bill, AMS reads the amount, date, shop and category and fills the form. They check it and save." : "To turn it on, add ANTHROPIC_API_KEY (from console.anthropic.com) to the environment variables in hPanel and redeploy. Each bill read costs a few rupees."}</p>
        </Card>
        <Card id="bill-text" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Bill text (OCR)</h2>
          <p className="mb-3 text-sm text-muted">Every bill attached to an entry is read by AMS on its own (free, no outside service): photos become PDFs and the words on the bill are kept in the entry&apos;s <b>Bill text</b> field, so you can search entries by anything printed on a bill — item, shop, invoice no. {withoutText ? `${withoutText.toLocaleString()} older bill(s) don't have their text yet.` : "All bills have their text."}</p>
          {withoutText > 0 && <ActionForm action={readOlderBills}><SubmitButton variant="secondary" pendingText="Starting…">Read older bills</SubmitButton></ActionForm>}
        </Card>
        <Card id="proof" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Proof (bills & receipts)</h2>
          <p className="mb-4 text-sm text-muted">Every entry shows whether it has proof. Entries without it appear under “No proof yet” and on the dashboard.</p>
          <ActionForm action={saveFinanceSettings} className="flex flex-wrap items-end gap-3">
            <Field label="Proof is required from (Rs)" hint="Entries of this amount or more can't be saved without a bill, receipt or screenshot. 0 = never blocked, only flagged.">
              <input name="proofAbove" inputMode="decimal" defaultValue={cfg.proofAbove} className="input w-48" />
            </Field>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Card>
        <Card id="approvals" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Approval for big expenses</h2>
          <p className="mb-4 text-sm text-muted">Expenses of this amount or more wait under Finance → Approvals and don&apos;t count until the boss approves. People with Finance → Approve skip it.</p>
          <ActionForm action={saveFinanceSettings} className="flex flex-wrap items-end gap-3">
            <Field label="Needs approval from (Rs)" hint="0 = no approval needed"><input name="approvalAbove" inputMode="decimal" defaultValue={cfg.approvalAbove} className="input w-48" /></Field>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Card>
        <Card id="alerts" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Alerts for the owner</h2>
          <p className="mb-4 text-sm text-muted">Every Monday the owner (and anyone with Finance: boss dashboard) gets last week&apos;s spending, biggest expenses, missing bills, bills due and cash in hand by email and notification. Also send an instant alert for big single expenses:</p>
          <ActionForm action={saveFinanceSettings} className="flex flex-wrap items-end gap-3">
            <Field label="Alert me for expenses from (Rs)" hint="0 = off"><input name="alertAbove" inputMode="decimal" defaultValue={cfg.alertAbove} className="input w-48" /></Field>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Card>
        <Card id="close-month" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Close a month</h2>
          <p className="mb-4 text-sm text-muted">After the month&apos;s accounts are checked, close it: entries in that month and earlier can&apos;t be added, changed or deleted (proof can still be attached). Clear the box to reopen.</p>
          <ActionForm action={saveFinanceSettings} className="flex flex-wrap items-end gap-3">
            <Field label="Closed up to and including"><input name="closedThrough" type="month" defaultValue={cfg.closedThrough} className="input w-48" /></Field>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
          {cfg.closedThrough && <p className="mt-3 text-sm text-emerald-700">Closed through {cfg.closedThrough}.</p>}
        </Card>
      </div>
    </>
  );
}
