import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/permissions";
import { OUTCOMES, dialerOutcomes, isCallSupervisor } from "@/lib/calls";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { saveOutcomeSettings } from "../actions";
import { OutcomeEditor } from "./editor";

export const metadata = { title: "Result buttons · Calls" };

/** Calls → Manage → Result buttons: the owner builds the dialer's "What happened?" buttons. */
export default async function OutcomesPage() {
  const user = await requirePermission("calls");
  if (!user.isSuperAdmin && !isCallSupervisor(user)) redirect("/calls");
  const list = await dialerOutcomes({ withHidden: true });
  const base = new Map<string, string>(OUTCOMES.map((o) => [o.value, o.label]));
  return (
    <>
      <PageHeader title="Result buttons" description="The “What happened?” buttons on the dialer. Rename, hide or reorder the built-in ones, and add your own — choose its colour, whether it counts as reached, and what happens to the number. Keys 1–9 and 0 follow this order." />
      <Card className="max-w-5xl p-5">
        <ActionForm action={saveOutcomeSettings} review={false} className="space-y-4">
          <OutcomeEditor initial={list.map((o) => ({ value: o.value, label: o.label, tone: o.tone, reached: o.reached, after: o.after, custom: !!o.custom, hidden: o.hidden, base: base.get(o.value) }))} />
          <p className="text-xs text-muted">Built-in buttons keep what they do: Interested makes a lead, Call back asks for a time, Do not call adds the number to the do-not-call list. A button you add appears in History, Reports and the daily report under its name. Hidden buttons stay in old reports.</p>
          <SubmitButton>Save buttons</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
