import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { requestTypeBySlug } from "@/lib/request-types";
import { requestableEmployees } from "@/lib/requests";
import { flowSteps } from "@/lib/approvals";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { sendRequest } from "../../actions";

export const metadata = { title: "New request" };

export default async function NewRequestPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const pre = await searchParams; // prefill from links, e.g. the timesheet's Relaxation button
  const t = requestTypeBySlug((await params).slug);
  if (!t) notFound();
  const sources = new Set(t.fields.map((f) => f.source).filter(Boolean));
  const me = await db.employee.findUnique({ where: { userId: user.id }, select: { id: true } });
  const [employees, branches, departments, designations, shifts, steps] = await Promise.all([
    requestableEmployees(user, t),
    sources.has("branches") ? db.branch.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    sources.has("departments") ? db.department.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    sources.has("designations") ? db.designation.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    sources.has("shifts") ? db.shift.findMany({ select: { id: true, name: true, start: true, end: true }, orderBy: { name: "asc" } }) : [],
    flowSteps(t.type),
  ]);
  const list = { branches, departments, designations, shifts: shifts.map((s) => ({ id: s.id, name: `${s.name} (${s.start}–${s.end})` })) };
  const chain = steps.map((s) => (s.kind === "manager" ? "your manager" : s.kind === "hr" ? "HR" : "a named approver")).join(" → ");

  return (
    <>
      <PageHeader title={t.label} description={t.description} actions={<LinkButton href="/hr/requests" variant="secondary">All request types</LinkButton>} />
      <Card className="max-w-2xl p-6">
        {employees.length === 0 ? (
          <EmptyState title="No employee record" description="Your login isn't linked to an employee record yet. Ask HR to link it." />
        ) : (
          <ActionForm action={sendRequest} className="space-y-4">
            <input type="hidden" name="slug" value={t.slug} />
            {(t.forOthers || employees.length > 1) && (
              <Field label={t.forOthers ? "Employee" : "Request for"} hint={t.forOthers ? undefined : "HR can file this on behalf of an employee; it goes through their normal approval chain."}>
                <select name="employeeId" required defaultValue={pre.employee && employees.some((e) => e.id === pre.employee) ? pre.employee : t.forOthers && employees.length > 1 ? "" : employees[0]!.id} className="input">
                  {t.forOthers && <option value="" disabled>Choose…</option>}
                  {employees.map((e, i) => <option key={e.id} value={e.id}>{e.fullName}{!t.forOthers && i === 0 && me?.id === e.id ? " (me)" : ""}</option>)}
                </select>
              </Field>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {t.fields.map((f) => (
                <Field key={f.name} label={`${f.label}${f.required ? "" : " (optional)"}`} hint={f.hint} className={f.kind === "textarea" ? "sm:col-span-2" : undefined}>
                  {f.kind === "textarea" ? <textarea name={f.name} rows={3} required={f.required} defaultValue={pre[f.name] ?? ""} className="input" />
                    : f.kind === "select" ? (
                      <select name={f.name} required={f.required} defaultValue={pre[f.name] ?? ""} className="input">
                        <option value="">—</option>
                        {(f.options ?? (f.source ? list[f.source] : []).map((o) => [o.id, o.name] as const)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    )
                    : <input name={f.name} type={f.kind} required={f.required} defaultValue={pre[f.name] ?? ""} min={f.kind === "number" ? 0 : undefined} step={f.kind === "number" ? "any" : undefined} className="input" />}
                </Field>
              ))}
            </div>
            <p className="text-xs text-muted">Goes to {chain} for approval.</p>
            <SubmitButton pendingText="Sending…">Send request</SubmitButton>
          </ActionForm>
        )}
      </Card>
    </>
  );
}
