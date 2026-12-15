import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { allQuestions } from "@/lib/work-report";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { saveReportQuestions } from "@/app/(app)/me/report/actions";

export const metadata = { title: "Daily report questions" };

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
  const [qs, depts] = await Promise.all([allQuestions(), db.department.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, _count: { select: { employees: true } } } })]);
  return (
    <>
      <PageHeader title="Daily report questions" description="Each department's own questions on the daily report, one per line (up to 8). Leave a box empty for no extra questions." />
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
