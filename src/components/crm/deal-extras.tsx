import { CheckCircle2, Circle, ExternalLink, FileText, Link2, Trash2 } from "lucide-react";
import Link from "@/components/link";
import { format } from "date-fns";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { CopyButton } from "@/components/copy-button";
import { fmtPKR } from "@/lib/crm";
import { fileUrl } from "@/lib/files";
import { fmtDate } from "@/lib/utils";
import { DEAL_DOC_KINDS, docKindName, requiredDocs } from "@/lib/deal-docs";
import { clientLink, deleteDealDoc, markDownPaymentPaid, saveDealMoney, uploadDealDocs } from "@/app/(app)/crm/deals/extra-actions";

type Money = { id: string; tokenAmount: number | null; tokenDate: Date | null; downPaymentAmount: number | null; downPaymentDue: Date | null; downPaymentPaidAt: Date | null; clientToken: string | null; refundAmount: number | null };
const iso = (d: Date | null) => (d ? format(d, "yyyy-MM-dd") : "");

/** Token, down payment day (with Received), the payment plan link and the client's own page. */
export function DealMoneyCard({ deal, canEdit, showValue, plan, appUrl, editing, clientPage = true }: { deal: Money; canEdit: boolean; clientPage?: boolean; showValue: boolean; plan: { total: number; paid: number; overdue: number } | null; appUrl: string; editing: boolean }) {
  const path = `/crm/deals/${deal.id}`;
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const due = deal.downPaymentDue && !deal.downPaymentPaidAt ? deal.downPaymentDue : null;
  const late = due && due < today, isToday = due && +new Date(due).setHours(0, 0, 0, 0) === +today;
  return (
    <Card className="p-5">
      <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-medium">Payments</h2>{canEdit && !editing && <Link href={`${path}?money=1`} scroll={false} className="text-xs text-muted hover:text-ink">Edit</Link>}</div>
      {editing && canEdit ? (
        <ActionForm action={saveDealMoney} className="space-y-3" successHref={path}>
          <input type="hidden" name="dealId" value={deal.id} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Token"><input name="tokenAmount" defaultValue={deal.tokenAmount ?? ""} className="input h-9" /></Field>
            <Field label="Token date"><input type="date" name="tokenDate" defaultValue={iso(deal.tokenDate)} className="input h-9" /></Field>
            <Field label="Down payment"><input name="downPaymentAmount" defaultValue={deal.downPaymentAmount ?? ""} className="input h-9" /></Field>
            <Field label="Due on"><input type="date" name="downPaymentDue" defaultValue={iso(deal.downPaymentDue)} className="input h-9" /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="downPaid" defaultChecked={!!deal.downPaymentPaidAt} className="accent-navy-900" /> Down payment received</label>
          <div className="flex gap-2"><SubmitButton className="h-9 px-3 text-sm">Save</SubmitButton><Link href={path} scroll={false} className="inline-flex h-9 items-center px-3 text-sm text-muted">Cancel</Link></div>
        </ActionForm>
      ) : (
        <ul className="space-y-2 text-sm">
          <li className="flex items-center gap-2">{deal.tokenAmount ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className="size-4 text-line" />}<span className="flex-1">Token</span><span className="tabular-nums">{showValue && deal.tokenAmount ? fmtPKR(deal.tokenAmount) : deal.tokenAmount ? "Paid" : "—"}</span><span className="w-20 text-right text-xs text-muted">{fmtDate(deal.tokenDate)}</span></li>
          <li className="flex items-center gap-2">
            {deal.downPaymentPaidAt ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className={`size-4 ${late ? "text-red-500" : isToday ? "text-amber-500" : "text-line"}`} />}
            <span className="flex-1">Down payment{late && <b className="ml-1 text-xs text-red-600">overdue</b>}{isToday && <b className="ml-1 text-xs text-amber-600">today</b>}</span>
            <span className="tabular-nums">{showValue && deal.downPaymentAmount ? fmtPKR(deal.downPaymentAmount) : "—"}</span>
            <span className="w-20 text-right text-xs text-muted">{deal.downPaymentPaidAt ? fmtDate(deal.downPaymentPaidAt) : fmtDate(deal.downPaymentDue)}</span>
          </li>
          {due && canEdit && <li><form action={markDownPaymentPaid}><input type="hidden" name="dealId" value={deal.id} /><button className="w-full rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Down payment received</button></form></li>}
          {deal.refundAmount ? <li className="flex items-center gap-2 text-red-700"><Circle className="size-4" /><span className="flex-1">Refunded</span><span className="tabular-nums">{showValue ? fmtPKR(deal.refundAmount) : "Yes"}</span></li> : null}
          {showValue && <li className="border-t border-line pt-2"><Link href={`${path}/payments`} className="flex items-center justify-between text-sm hover:underline"><span>Payment plan</span><span className="text-xs text-muted">{plan ? `${fmtPKR(plan.paid)} of ${fmtPKR(plan.total)}${plan.overdue ? ` · ${plan.overdue} overdue` : ""}` : "Make a schedule →"}</span></Link></li>}
        </ul>
      )}
      {canEdit && clientPage && (
        <div className="mt-3 border-t border-line pt-3 text-xs">
          {deal.clientToken ? (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-muted"><Link2 className="size-3.5" /> Client page: payment schedule and what&apos;s paid (no login)</p>
              <div className="flex flex-wrap gap-1.5">
                <CopyButton text={`${appUrl}/d/${deal.clientToken}`} label="Copy link" />
                <a href={`/d/${deal.clientToken}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 hover:bg-canvas"><ExternalLink className="size-3" /> Open</a>
                <form action={clientLink}><input type="hidden" name="dealId" value={deal.id} /><input type="hidden" name="op" value="off" /><button className="rounded-md px-2 py-1 text-muted hover:text-red-600">Switch off</button></form>
              </div>
            </div>
          ) : (
            <form action={clientLink}><input type="hidden" name="dealId" value={deal.id} /><button className="inline-flex items-center gap-1.5 font-medium text-navy-900 hover:underline dark:text-ink"><Link2 className="size-3.5" /> Make a client page link (to send on WhatsApp)</button></form>
          )}
        </div>
      )}
    </Card>
  );
}

/** Papers: what's still missing before closing, and the files. */
export function DealDocsCard({ dealId, pipelineName, docs, canEdit }: { dealId: string; pipelineName: string; docs: { id: string; kind: string; name: string; path: string; createdAt: Date }[]; canEdit: boolean }) {
  const need = requiredDocs(pipelineName);
  const have = new Set(docs.map((d) => d.kind));
  const missing = need.filter((k) => !have.has(k));
  return (
    <Card className="p-5">
      <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-medium">Documents</h2><span className={`text-xs font-medium ${missing.length ? "text-amber-700" : "text-emerald-700"}`}>{need.length - missing.length}/{need.length} ready</span></div>
      <ul className="mb-3 flex flex-wrap gap-1.5">
        {need.map((k) => <li key={k} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${have.has(k) ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{have.has(k) ? <CheckCircle2 className="size-3" /> : <Circle className="size-3" />}{docKindName(k)}</li>)}
      </ul>
      {docs.length > 0 && (
        <ul className="mb-3 divide-y divide-line text-sm">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-1.5">
              <FileText className="size-4 shrink-0 text-muted" />
              <a href={fileUrl(d.path)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">{d.name}</a>
              <span className="shrink-0 text-[11px] text-muted">{docKindName(d.kind)}</span>
              {canEdit && <form action={deleteDealDoc}><input type="hidden" name="id" value={d.id} /><ConfirmButton message={`Remove ${d.name}?`} title="Remove" className="rounded p-1 text-muted hover:text-red-600"><Trash2 className="size-3.5" /></ConfirmButton></form>}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <ActionForm action={uploadDealDocs} className="flex flex-wrap gap-2">
          <input type="hidden" name="dealId" value={dealId} />
          <select name="kind" defaultValue={missing[0] ?? "other"} className="input h-9 w-40 text-sm" aria-label="Document type">{DEAL_DOC_KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input type="file" name="file" multiple accept="application/pdf,image/*" required className="input h-9 min-w-0 flex-1 py-1 text-xs" aria-label="Files" />
          <SubmitButton className="h-9 px-3 text-xs" pendingText="Uploading…">Upload</SubmitButton>
        </ActionForm>
      )}
    </Card>
  );
}
