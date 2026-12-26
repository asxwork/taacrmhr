import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { leadProcess } from "@/lib/lead-process";
import { ProcessEditor } from "./process-editor";

export const metadata = { title: "Lead contact process" };

/** Settings → CRM → Contact process: the steps agents follow with a new lead, and the outcomes after each try. */
export default async function ContactProcessPage() {
  await requirePermission("settings.company", "edit");
  const [proc, statuses] = await Promise.all([leadProcess(), db.leadStatus.findMany({ where: { active: true, kind: { in: ["open", "junk"] } }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, kind: true } })]);
  return (
    <>
      <PageHeader title="Lead contact process" description="The steps every agent follows when a new lead comes in. Change it any time (for example after talking to your sales head); agents see the new steps on their leads straight away." />
      <ProcessEditor initial={proc} statuses={statuses} />
    </>
  );
}
