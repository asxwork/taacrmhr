import Link from "@/components/link";
import { format } from "date-fns";
import { FileText, Search } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { db } from "@/lib/db";
import { employeeWhere } from "@/lib/hr";
import { fileUrl } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { Badge, Card, EmptyState, Field, PageHeader } from "@/components/ui";
import { DocumentForm } from "../employees/forms";
import { declineDocumentRequest, sendRequestedDocument } from "./actions";

export const metadata = { title: "Document requests" };

const fileInput = "block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white";

/**
 * HR → Documents. Requests: what employees asked for in My Space; HR sends the file (only that file opens for
 * them) or answers. All documents: every employee's files in one place, with Add for anyone.
 */
export default async function DocumentRequestsPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; q?: string; emp?: string }> }) {
  const user = await requirePermission("hr.employees", "edit");
  const sp = await searchParams;
  const scope = await employeeWhere(user, "edit");
  const tab = sp.tab === "all" ? "all" : sp.tab === "done" ? "done" : "open";
  const tabs = [["open", "Waiting"], ["done", "Answered"], ["all", "All employee documents"]] as const;
  const pendingCount = scope ? await db.documentRequest.count({ where: { status: "pending", employee: scope } }) : 0;

  const header = (
    <>
      <PageHeader title="Documents" description="HR keeps every employee's files, letters and payslips. Employees ask here from My Space; you send the file back." />
      <div className="mb-5 flex flex-wrap gap-1 border-b border-line">
        {tabs.map(([k, label]) => (
          <Link key={k} href={k === "open" ? "/hr/document-requests" : `/hr/document-requests?tab=${k}`} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? "border-navy-900 font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}>
            {label}{k === "open" && pendingCount ? <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-xs text-amber-800">{pendingCount}</span> : null}
          </Link>
        ))}
      </div>
    </>
  );
  if (!scope) return (<>{header}<Card><EmptyState title="No employees in your access" description="Your role doesn't cover any employee records." /></Card></>);

  if (tab === "all") {
    const q = (sp.q ?? "").trim();
    const emps = await db.employee.findMany({
      where: { AND: [scope, { status: { not: "left" } }, q ? { OR: [{ fullName: { contains: q } }, { code: { contains: q } }] } : {}] },
      select: { id: true, fullName: true, code: true, designation: { select: { name: true } }, _count: { select: { documents: true, letters: true } } },
      orderBy: { fullName: "asc" }, take: 300,
    });
    const chosen = sp.emp ? emps.find((e) => e.id === sp.emp) : undefined;
    const docs = chosen ? await db.employeeDocument.findMany({ where: { employeeId: chosen.id }, orderBy: { createdAt: "desc" } }) : [];
    return (
      <>
        {header}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
          <Card className="overflow-hidden">
            <AutoFilterForm className="border-b border-line p-3">
              <input type="hidden" name="tab" value="all" />
              <label className="relative block"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={q} placeholder="Find an employee" className="input pl-9" /></label>
            </AutoFilterForm>
            <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
              {emps.map((e) => (
                <li key={e.id}>
                  <Link href={`/hr/document-requests?tab=all&emp=${e.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-canvas/60 ${chosen?.id === e.id ? "bg-canvas" : ""}`}>
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.fullName}</span><span className="block truncate text-xs text-muted">{e.code}{e.designation ? ` · ${e.designation.name}` : ""}</span></span>
                    <Badge tone={e._count.documents ? "navy" : "neutral"}>{e._count.documents}</Badge>
                  </Link>
                </li>
              ))}
              {emps.length === 0 && <li className="p-4 text-sm text-muted">No one found.</li>}
            </ul>
          </Card>
          {chosen ? (
            <div className="space-y-4">
              <Card className="overflow-hidden">
                <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 font-medium">{chosen.fullName}<span className="text-sm font-normal text-muted">· {docs.length} file{docs.length === 1 ? "" : "s"} · {chosen._count.letters} letter{chosen._count.letters === 1 ? "" : "s"}</span><span className="flex-1" /><Link href={`/hr/employees/${chosen.id}?tab=documents`} className="text-xs font-medium text-navy-900 hover:underline">Open profile →</Link></h2>
                {docs.length === 0 ? <EmptyState title="No files yet" description="Add their CNIC, contract, letters or payslips below." /> : (
                  <ul className="divide-y divide-line">
                    {docs.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                        <FileText className="size-4 text-muted" />
                        <a href={fileUrl(d.path)} target="_blank" rel="noreferrer" className="font-medium hover:underline">{d.title}</a>
                        <span className="text-xs text-muted">{d.type} · {format(d.createdAt, "d MMM yyyy")}{d.expiresAt ? ` · expires ${format(d.expiresAt, "d MMM yyyy")}` : ""}</span>
                        <span className="flex-1" />
                        {d.requireSign && <Badge tone={d.signedAt ? "green" : "amber"}>{d.signedAt ? "Signed" : "To sign"}</Badge>}
                        {!d.verified && <Badge tone="amber">Check</Badge>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card className="p-4">
                <p className="mb-3 font-medium">Add a document for {chosen.fullName.split(" ")[0]}</p>
                <DocumentForm employeeId={chosen.id} askSign />
              </Card>
            </div>
          ) : <Card><EmptyState title="Choose an employee" description="Pick someone on the left to see and add their documents." /></Card>}
        </div>
      </>
    );
  }

  const rows = await db.documentRequest.findMany({
    where: { employee: scope, ...(tab === "open" ? { status: "pending" } : { status: { not: "pending" } }) },
    include: { employee: { select: { id: true, fullName: true, code: true } } },
    orderBy: tab === "open" ? [{ neededBy: "asc" }, { createdAt: "asc" }] : { handledAt: "desc" }, take: 200,
  });
  const handlers = new Map((await db.user.findMany({ where: { id: { in: rows.map((r) => r.handledById).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const sent = await db.employeeDocument.findMany({ where: { id: { in: rows.map((r) => r.documentId).filter((x): x is string => !!x) } }, select: { id: true, path: true } });
  const pathOf = new Map(sent.map((d) => [d.id, d.path]));

  return (
    <>
      {header}
      {rows.length === 0 ? <Card><EmptyState title={tab === "open" ? "Nothing waiting" : "Nothing answered yet"} description={tab === "open" ? "When an employee asks for a document in My Space, it shows here." : ""} /></Card> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id} className={`p-4 ${sp.open === r.id ? "ring-2 ring-gold-400" : ""}`}>
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{r.kind} <span className="font-normal text-muted">for</span> <Link href={`/hr/employees/${r.employee.id}?tab=documents`} className="hover:underline">{r.employee.fullName}</Link> <span className="text-xs text-muted">({r.employee.code})</span></p>
                  <p className="text-xs text-muted">Asked {format(r.createdAt, "d MMM yyyy, h:mm a")}{r.neededBy ? ` · needed by ${format(r.neededBy, "d MMM")}` : ""}{r.handledAt ? ` · answered ${format(r.handledAt, "d MMM")} by ${handlers.get(r.handledById ?? "") ?? "HR"}` : ""}</p>
                  {r.details && <p className="mt-1.5 text-sm">{r.details}</p>}
                  {r.reply && <p className="mt-1.5 rounded-lg bg-canvas px-2.5 py-1.5 text-xs"><b className="font-medium">Reply:</b> {r.reply}</p>}
                </div>
                {r.status === "sent" && r.documentId && pathOf.get(r.documentId) && <a href={fileUrl(pathOf.get(r.documentId)!)} target="_blank" rel="noreferrer" className="text-xs font-medium text-navy-900 hover:underline">Open sent file</a>}
                {r.status !== "pending" && <Badge tone={r.status === "sent" ? "green" : "neutral"}>{r.status === "sent" ? "Sent" : "Declined"}</Badge>}
              </div>
              {r.status === "pending" && (
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-line pt-3 md:grid-cols-[1fr_280px]">
                  <ActionForm action={sendRequestedDocument} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input type="hidden" name="id" value={r.id} />
                    <Field label="File (PDF or photo)"><input name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" className={fileInput} /></Field>
                    <Field label="Title"><input name="title" defaultValue={r.kind} className="input" /></Field>
                    <Field label="Note (optional)" className="sm:col-span-2"><input name="reply" className="input" placeholder="e.g. Signed copy will be at reception" /></Field>
                    <div className="sm:col-span-2"><SubmitButton pendingText="Sending…">Send to {r.employee.fullName.split(" ")[0]}</SubmitButton></div>
                  </ActionForm>
                  <ActionForm action={declineDocumentRequest} className="space-y-2 rounded-lg bg-canvas/60 p-3">
                    <input type="hidden" name="id" value={r.id} />
                    <Field label="Or answer without a file"><textarea name="reply" rows={2} required className="input" placeholder="Why, or what to do instead" /></Field>
                    <SubmitButton variant="secondary" pendingText="Saving…">Answer</SubmitButton>
                  </ActionForm>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
