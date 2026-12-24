import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { allQuestions, reportTemplates } from "@/lib/work-report";
import { ReportTemplateEditor } from "@/components/report-template-editor";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { assignReportFormat, saveReportQuestions, saveReportTemplates } from "@/app/(app)/me/report/actions";
import { pickTemplate } from "@/lib/report-templates";

export const metadata = { title: "Daily report templates" };

const EXAMPLES: Record<string, string> = {
  sales: "Meetings fixed today?\nSite visits done (client names)?\nHot leads to push tomorrow?",
  finance: "Payments received today?\nBills paid?\nAnything pending approval?",
  hr: "Interviews held?\nNew joiners / leavers?\nAttendance issues?",
  marketing: "Ads running / spend today?\nPosts published?\nLeads from campaigns?",
};
const example = (name: string) => Object.entries(EXAMPLES).find(([k]) => name.toLowerCase().includes(k))?.[1] ?? "One question per line";

/** Super Admin / HR: extra questions each department answers on its daily report, under "What I did". */
export default async function ReportQuestions() {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) redirect("/no-access");
  const [qs, depts, desigs, templates] = await Promise.all([allQuestions(), db.department.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, _count: { select: { employees: true } } } }),
    db.designation.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }), reportTemplates()]);
  const people = await db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, employee: { select: { departmentId: true, designationId: true, department: { select: { name: true } }, designation: { select: { name: true } } } } } });
  // Each person's format right now (a person picked on a layout first, then designation, department, name words).
  const formatOf = (p: (typeof people)[number]) => pickTemplate(templates, { userId: p.id, departmentId: p.employee?.departmentId, designationId: p.employee?.designationId, department: p.employee?.department?.name, designation: p.employee?.designation?.name });
  return (
    <>
      <PageHeader title="Daily report templates" description="Each department and designation fills its own numbered report (the list sent on WhatsApp). Lines marked AMS are filled in from the day's attendance, calls and leads; people can correct them." />
      <Card className="mb-6 max-w-4xl overflow-x-auto">
        <div className="border-b border-line px-5 py-3"><h2 className="font-semibold">Who gets which format</h2><p className="text-xs text-muted">Pick a layout for anyone, or make a custom copy just for them (then edit its lines below).</p></div>
        <table className="w-full min-w-[620px] text-sm">
          <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Person</th><th className="px-4 py-2">Department · designation</th><th className="px-4 py-2">Format</th></tr></thead>
          <tbody className="divide-y divide-line">
            {people.map((p) => {
              const cur = formatOf(p);
              const own = !!cur.users?.includes(p.id);
              return (
                <tr key={p.id}>
                  <td className="px-4 py-2 font-medium">{p.name}</td>
                  <td className="px-4 py-2 text-xs text-muted">{[p.employee?.department?.name, p.employee?.designation?.name].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="px-4 py-2">
                    <form action={assignReportFormat} className="flex flex-wrap items-center gap-1.5">
                      <input type="hidden" name="userId" value={p.id} />
                      <select name="templateId" defaultValue={cur.id} className="input h-8 w-52 text-xs" aria-label={`Format for ${p.name}`}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                      <button name="op" value="assign" className="h-8 rounded-lg border border-line px-2.5 text-xs hover:bg-canvas">Set</button>
                      <button name="op" value="custom" className="h-8 rounded-lg border border-line px-2.5 text-xs hover:bg-canvas" title="Copy this layout as a personal one you can edit">Custom for {p.name.split(" ")[0]}</button>
                      {own && <span className="rounded bg-navy-900/[0.06] px-1.5 py-0.5 text-[11px] text-navy-900">picked by name</span>}
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <Card className="mb-6 max-w-4xl p-5">
        <ActionForm action={saveReportTemplates} review={false} className="space-y-4">
          <ReportTemplateEditor initial={templates} departments={depts.map((d) => ({ id: d.id, name: d.name }))} designations={desigs} people={people} />
          <p className="text-xs text-muted">Who gets which: a person picked on a template first, then a designation picked, then a department picked, then a designation or department whose name has one of the words, otherwise “Everyone else”.</p>
          <SubmitButton>Save templates</SubmitButton>
        </ActionForm>
      </Card>
      <h2 className="mb-2 font-medium">Extra questions</h2>
      <p className="mb-3 text-sm text-muted">Optional questions under the numbered list, one per line (up to 8).</p>
      <Card className="max-w-3xl p-5">
        <ActionForm action={saveReportQuestions} review={false} className="space-y-5">
          <label className="block"><span className="mb-1 block text-sm font-medium">Everyone</span><span className="mb-1.5 block text-xs text-muted">Asked of every person, whatever their department.</span>
            <textarea name="dept:all" rows={2} defaultValue={(qs.all ?? []).join("\n")} placeholder="e.g. What was your biggest win today?" className="input" /></label>
          {depts.map((d) => (
            <label key={d.id} className="block"><span className="mb-1.5 block text-sm font-medium">{d.name} <span className="font-normal text-muted">· {d._count.employees} people</span></span>
              <textarea name={`dept:${d.id}`} rows={3} defaultValue={(qs[d.id] ?? []).join("\n")} placeholder={example(d.name)} className="input" /></label>
          ))}
          <SubmitButton>Save questions</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
