import { requirePermission } from "@/lib/permissions";
import { categoryTree, financeConfig, financeUserLimits } from "@/lib/finance";
import { receiptReadingOn } from "@/lib/finance-receipt";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, LinkButton, PageHeader } from "@/components/ui";
import { LayoutTemplate } from "lucide-react";
import { readOlderBills, saveFinanceSettings, saveUserLimit } from "../actions";
import { db } from "@/lib/db";

export const metadata = { title: "Settings · Finance" };

export default async function FinanceSettings() {
  const user = await requirePermission("finance.settings", "edit");
  const [cfg, withoutText, limits, holders, tree, people] = await Promise.all([financeConfig(), db.finProof.count({ where: { ocrText: null } }), financeUserLimits(),
    db.finAccount.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }), categoryTree(),
    // People who can add finance entries (their role has Finance → create), Super Admins left out (never limited).
    // Anyone who can add finance entries: by role, by their own access, or who has entered money before.
    db.user.findMany({ where: { active: true, isSuperAdmin: false, OR: [
      { roles: { some: { role: { permissions: { some: { module: { startsWith: "finance" }, action: "create", scope: { not: "none" } } } } } } },
      { permissionOverrides: { some: { module: { startsWith: "finance" }, action: "create", scope: { not: "none" } } } },
      { id: { in: (await db.finEntry.groupBy({ by: ["createdById"], where: { createdById: { not: null } } })).map((g) => g.createdById!).filter(Boolean) } },
    ] }, orderBy: { name: "asc" }, select: { id: true, name: true, title: true } })]);
  return (
    <>
      <PageHeader title="Finance settings" description="Rules for proof, approvals and closing months." actions={user.isSuperAdmin && <LinkButton href="/finance/layouts" variant="secondary"><LayoutTemplate className="size-4" /> Finance layouts</LinkButton>} />
      <div className="grid max-w-3xl grid-cols-1 gap-6">
        <Card id="who-can-use" className="scroll-mt-24 p-5">
          <h2 className="mb-1 font-semibold">Who can use what</h2>
          <p className="mb-4 text-sm text-muted">For each person who adds entries: the money holders they may pay from, who they can send transfers to, and the categories they see. Nothing ticked = everything. Super Admins always see everything.</p>
          {people.length === 0 ? <p className="text-sm text-muted">Nobody besides Super Admins can add finance entries yet.</p> : (
            <div className="space-y-2">
              {people.map((p) => {
                const lim = limits[p.id] ?? {};
                const hs = new Set(lim.holders ?? []), cs = new Set(lim.categories ?? []), ts = new Set(lim.transferTo ?? []);
                return (
                  <details key={p.id} className="rounded-xl border border-line">
                    <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm"><span><b className="font-medium">{p.name}</b>{p.title && <span className="text-muted"> · {p.title}</span>}</span><span className="text-xs text-muted">{hs.size ? `${hs.size} holder(s)` : "All holders"} · {cs.size ? `${cs.size} categor${cs.size === 1 ? "y" : "ies"}` : "All categories"} · {ts.size ? `sends to ${ts.size}` : "sends to anyone"}</span></summary>
                    <ActionForm action={saveUserLimit} review={false} className="space-y-4 border-t border-line px-4 py-4">
                      <input type="hidden" name="userId" value={p.id} />
                      <fieldset><legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Money holders they can pay from</legend>
                        <div className="flex flex-wrap gap-1.5">{holders.map((h) => <label key={h.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.05]"><input type="checkbox" name="holder" value={h.id} defaultChecked={hs.has(h.id)} className="accent-navy-900" /> {h.name}</label>)}</div></fieldset>
                      <fieldset><legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Transfers: holders they can send money to</legend>
                        <p className="mb-1.5 text-xs text-muted">The money must come from one of the holders above; it can go to anyone ticked here. Nothing ticked = anyone.</p>
                        <div className="flex flex-wrap gap-1.5">{holders.map((h) => <label key={h.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.05]"><input type="checkbox" name="transferTo" value={h.id} defaultChecked={ts.has(h.id)} className="accent-navy-900" /> {h.name}</label>)}</div></fieldset>
                      <fieldset><legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Categories they see</legend>
                        <div className="space-y-2">{tree.map((c) => (
                          <div key={c.id}><p className="mb-1 text-xs font-medium text-muted">{c.name}{c.personal ? " · Sir personal" : ""}</p>
                            <div className="flex flex-wrap gap-1.5">
                              <label className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.05]"><input type="checkbox" name="category" value={c.id} defaultChecked={cs.has(c.id)} className="accent-navy-900" /> {c.name} (general)</label>
                              {c.subs.map((x) => <label key={x.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.05]"><input type="checkbox" name="category" value={x.id} defaultChecked={cs.has(x.id)} className="accent-navy-900" /> {x.name}</label>)}
                            </div></div>
                        ))}</div></fieldset>
                      <SubmitButton>Save for {p.name}</SubmitButton>
                    </ActionForm>
                  </details>
                );
              })}
            </div>
          )}
        </Card>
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
