import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { assignableUsers } from "@/lib/crm";
import { unitOptions } from "@/lib/inventory";
import { FormPage } from "@/components/ui";
import { customInputs } from "@/lib/lead-fields";
import { LeadForm } from "../lead-form";

export const metadata = { title: "New lead" };

/** Full-page create in the "Add new" layout (numbered sections and a live summary). */
export default async function NewLeadPage({ searchParams }: { searchParams: Promise<{ name?: string; phone?: string; visit?: string }> }) {
  const sp = await searchParams;
  const user = await requirePermission("crm.leads", "create");
  const [stages, sources, projects, owners, units] = await Promise.all([
    db.leadStatus.findMany({ where: { active: true, kind: "open" }, orderBy: { sortOrder: "asc" } }),
    db.leadSource.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    db.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    assignableUsers(user, "crm.leads"),
    unitOptions(user),
  ]);

  return (
    <FormPage title="New lead" backHref="/crm/leads" backLabel="Leads">
      <LeadForm custom={(await customInputs(user, null)).filter((f) => f.editable)} sources={sources} projects={projects} units={units} owners={owners} stages={stages} developers={await (await import("@/lib/inventory")).developerNames()} {...await (await import("@/lib/lead-pick-lists")).leadPickLists()} currentUserId={user.id} cancelHref="/crm/leads" prefill={{ name: sp.name?.slice(0, 120), phone: sp.phone?.slice(0, 30), visitId: sp.visit }} />
    </FormPage>
  );
}
