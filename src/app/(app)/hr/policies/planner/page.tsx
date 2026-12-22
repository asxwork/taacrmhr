import Link from "@/components/link";
import { AlarmClock, CircleSlash, Hourglass, TimerReset } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { attendancePolicy } from "@/lib/attendance-policy";
import { payrollSettings } from "@/lib/payroll";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, PageHeader } from "@/components/ui";
import { savePolicyPlanner } from "./actions";

export const metadata = { title: "Policy Planner" };

/** Compliance → Policy Planner: absent, missing, short-duration and overtime rules in one place. */
export default async function PolicyPlanner() {
  const user = await requirePermission("hr.employees");
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.employees", "edit") === "all";
  const [policy, pay, shifts] = await Promise.all([attendancePolicy(), payrollSettings(), db.shift.findMany({ orderBy: { name: "asc" } })]);

  return (
    <>
      <PageHeader title="Policy Planner" description="How attendance is counted. These rules apply everywhere at once: daily attendance, the HR dashboard, reports and payroll deductions." />
      <ActionForm action={savePolicyPlanner} className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section icon={<CircleSlash className="size-5 text-red-500" />} title="Absent Policy" text="A work day with no check-in, no leave and no holiday is absent and deducted at one day's pay (gross ÷ 30).">
          <Field label="Count a day as absent if worked less than (hours)" hint="0 = off. Otherwise shorter days are absent rather than half days.">
            <input name="absentUnderHours" type="number" step="0.5" min={0} max={12} defaultValue={policy.absentUnderMin / 60} disabled={!canEdit} className="input w-32" />
          </Field>
        </Section>
        <Section icon={<TimerReset className="size-5 text-orange-500" />} title="Missing Policy" text="Someone checked in but never checked out (and didn't get a correction approved).">
          <Field label="Count it as">
            <select name="missingAs" defaultValue={policy.missingAs} disabled={!canEdit} className="input w-56">
              <option value="present">Present (just flag it)</option>
              <option value="half">Half day</option>
              <option value="absent">Absent</option>
            </select>
          </Field>
        </Section>
        <Section icon={<Hourglass className="size-5 text-amber-500" />} title="Late & half day (fixed timing)" text="Late = after the shift start plus its grace minutes (set on each shift). Half days for very late or very early days.">
          <div className="flex flex-wrap gap-4">
            <Field label="Every Nth late = 1 day's pay" hint="e.g. 4: the 4th, 8th… late takes a day. 0 = never.">
              <input name="latesPerDay" type="number" min={0} max={31} defaultValue={pay.latesPerDay} disabled={!canEdit} className="input w-32" />
            </Field>
            <Field label="Half day if this late (hours)" hint="e.g. 3. 0 = off.">
              <input name="halfLateHours" type="number" step="0.25" min={0} max={12} defaultValue={policy.halfLateMin / 60} disabled={!canEdit} className="input w-32" />
            </Field>
            <Field label="Half day if left this early (hours)" hint="e.g. 3. 0 = off.">
              <input name="halfEarlyHours" type="number" step="0.25" min={0} max={12} defaultValue={policy.halfEarlyMin / 60} disabled={!canEdit} className="input w-32" />
            </Field>
          </div>
          <ul className="mt-3 space-y-1 text-xs text-muted">
            {shifts.map((s) => <li key={s.id}>{s.name}: late after {s.graceMin} min · half day under {Math.round(s.halfDayMin / 6) / 10} h</li>)}
          </ul>
          <Link href="/settings/hr?tab=shifts" className="mt-1 inline-block text-xs text-navy-700 hover:underline">Edit shifts</Link>
        </Section>
        <Section icon={<AlarmClock className="size-5 text-emerald-600" />} title="Overtime Policy" text="Only for shifts with “Pays overtime” ticked (e.g. peons). Staying longer than the minutes below past the shift end counts — the whole time after the end; staying less doesn't count at all.">
          <div className="flex flex-wrap gap-4">
            <Field label="Counts when more than (minutes past shift end)" hint="e.g. 15: a 7:30 pm shift counts only after 7:45 pm."><input name="overtimeAfterMin" type="number" min={0} max={600} defaultValue={policy.overtimeAfterMin} disabled={!canEdit} className="input w-32" /></Field>
            <Field label="Paid at (× hourly rate)" hint="0 = not paid"><input name="overtimeRate" type="number" step="0.25" min={0} max={5} defaultValue={pay.overtimeRate} disabled={!canEdit} className="input w-32" /></Field>
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" name="overtimeRequests" defaultChecked={policy.overtimeRequests} disabled={!canEdit} className="mt-0.5 accent-navy-900" /><span><b>Overtime needs HR&apos;s OK</b><span className="block text-xs text-muted">Every morning, yesterday&apos;s overtime becomes an overtime request (Approvals). Payroll pays only the accepted ones.</span></span></label>
        </Section>
        <Section icon={<TimerReset className="size-5 text-sky-600" />} title="Flexible timing pay" text="For people on a flexible shift (e.g. sales: 9 hours any time between 10 am and 3 am).">
          <Field label="How their pay is worked out">
            <select name="flexPay" defaultValue={pay.flexPay} disabled={!canEdit} className="input w-full max-w-xl">
              <option value="hours">By hours: no absent, late or half-day rules — only hours short are deducted</option>
              <option value="days">By days: absent and half days like fixed timing</option>
            </select>
          </Field>
          <p className="mt-2 text-xs text-muted">By hours: hourly rate = monthly salary ÷ (working days in the month × hours a day), e.g. 31 days − 5 Sundays = 26 × 9 h = 234 h. Hours short = hours due (working days so far, not leave or holidays) − hours worked.</p>
        </Section>
        {canEdit && <div className="lg:col-span-2"><SubmitButton>Save policies</SubmitButton></div>}
      </ActionForm>
    </>
  );
}


function Section({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-start gap-3">{icon}<div><h2 className="font-semibold">{title}</h2><p className="text-sm text-muted">{text}</p></div></div>
      {children}
    </Card>
  );
}
