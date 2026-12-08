import Link from "@/components/link";
import { format } from "date-fns";
import { Download, FileCheck2, FileQuestion, PenLine, X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fileUrl } from "@/lib/files";
import { policiesFor } from "@/lib/policies";
import { REQUESTABLE_DOCS } from "@/lib/hr-shared";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, PageHeader } from "@/components/ui";
import { cancelDocumentRequest, requestDocument } from "./actions";

export const metadata = { title: "HR documents" };

const TONE = { pending: "amber", sent: "green", declined: "neutral" } as const;
const LABEL = { pending: "Waiting for HR", sent: "Ready", declined: "Answered" } as const;

/**
 * My Space → HR documents. HR keeps every employee's files, letters and payslips; employees don't browse them here.
 * They ask HR for what they need, open what HR sends back, sign what HR asks them to sign, and read the policies.
 */
export default async function MyDocumentsPage({ searchParams }: { searchParams: Promise<{ signed?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const emp = await db.employee.findUnique({ where: { userId: user.id }, select: { id: true } });
  if (!emp) return (<><PageHeader title="HR documents" /><Card><EmptyState title="No employee record" description="Ask HR to link your login to your employee profile." /></Card></>);
  const [requests, letters, docsToSign, policies] = await Promise.all([
    db.documentRequest.findMany({ where: { employeeId: emp.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.employeeLetter.findMany({ where: { employeeId: emp.id, requireSign: true, signedAt: null }, orderBy: { issuedAt: "desc" }, select: { id: true, title: true, issuedAt: true } }),
    db.employeeDocument.findMany({ where: { employeeId: emp.id, requireSign: true, signedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, createdAt: true } }),
    policiesFor(emp.id),
  ]);
  const sentDocs = await db.employeeDocument.findMany({ where: { id: { in: requests.map((r) => r.documentId).filter((x): x is string => !!x) }, employeeId: emp.id }, select: { id: true, path: true, title: true } });
  const docOf = new Map(sentDocs.map((d) => [d.id, d]));
  const toAck = policies.filter((p) => p.requireAck && !p.ackAt).length;
  const signList = [
    ...letters.map((l) => ({ key: `l${l.id}`, title: l.title, href: `/me/documents/sign?letter=${l.id}`, at: l.issuedAt })),
    ...docsToSign.map((d) => ({ key: `d${d.id}`, title: d.title, href: `/me/documents/sign?doc=${d.id}`, at: d.createdAt })),
  ];

  return (
    <>
      <PageHeader title="HR documents" description="HR keeps your files, letters and payslips. Ask for any document you need; it appears here when HR sends it." />
      {sp.signed && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">Signed. HR has been told and keeps the signed copy.</p>}
      {signList.length > 0 && (
        <Card className="mb-6 overflow-hidden border-amber-200">
          <h2 className="flex items-center gap-2 border-b border-line bg-amber-50 px-4 py-3 font-medium text-amber-900"><PenLine className="size-4" /> Waiting for your signature ({signList.length})</h2>
          <ul className="divide-y divide-line">
            {signList.map((x) => (
              <li key={x.key} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="flex-1 font-medium">{x.title}<span className="block text-xs font-normal text-muted">from HR · {format(x.at, "d MMM yyyy")}</span></span>
                <Link href={x.href} className="rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800">Read and sign</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
          <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 font-medium"><FileQuestion className="size-4 text-muted" /> My requests <span className="text-sm font-normal text-muted">({requests.length})</span></h2>
          {requests.length === 0 ? <EmptyState title="No requests yet" description="Need a salary certificate, experience letter or a payslip? Ask HR on the right." /> : (
            <ul className="divide-y divide-line">
              {requests.map((r) => {
                const doc = r.documentId ? docOf.get(r.documentId) : undefined;
                const status = (r.status in LABEL ? r.status : "pending") as keyof typeof LABEL;
                return (
                  <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{r.kind}</span>
                      <span className="block text-xs text-muted">Asked {format(r.createdAt, "d MMM yyyy")}{r.neededBy ? ` · needed by ${format(r.neededBy, "d MMM")}` : ""}{r.handledAt ? ` · answered ${format(r.handledAt, "d MMM")}` : ""}</span>
                      {r.details && <span className="mt-1 block text-xs text-muted">{r.details}</span>}
                      {r.reply && <span className="mt-1.5 block rounded-lg bg-canvas px-2.5 py-1.5 text-xs"><b className="font-medium">HR:</b> {r.reply}</span>}
                    </span>
                    <Badge tone={TONE[status]}>{LABEL[status]}</Badge>
                    {doc && <a href={fileUrl(doc.path)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"><Download className="size-3.5" /> Open</a>}
                    {status === "pending" && (
                      <form action={cancelDocumentRequest}><input type="hidden" name="id" value={r.id} /><button className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink" aria-label="Cancel request" title="Cancel request"><X className="size-4" /></button></form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <Card className="p-4">
            <p className="mb-1 font-medium">Ask HR for a document</p>
            <p className="mb-3 text-xs text-muted">HR gets a notice and sends it back here.</p>
            <ActionForm action={requestDocument} className="space-y-3">
              <Field label="Document"><select name="kind" className="input">{REQUESTABLE_DOCS.map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Details" hint="Which month, who it's addressed to, the purpose…"><textarea name="details" rows={3} maxLength={2000} className="input" /></Field>
              <Field label="Needed by (optional)"><input type="date" name="neededBy" className="input" /></Field>
              <SubmitButton pendingText="Sending…">Send to HR</SubmitButton>
            </ActionForm>
          </Card>
          <Link href="/me/policies" className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4 text-sm transition hover:shadow-md">
            <span className="flex size-10 items-center justify-center rounded-lg bg-canvas text-navy-900"><FileCheck2 className="size-5" /></span>
            <span className="flex-1"><span className="block font-medium">Company policies</span><span className="block text-xs text-muted">{policies.length} policies{toAck ? ` · ${toAck} to read and accept` : ""}</span></span>
            {toAck > 0 && <Badge tone="amber">{toAck}</Badge>}
          </Link>
        </div>
      </div>
    </>
  );
}
