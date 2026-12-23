import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { developerNames } from "@/lib/inventory";
import { FormPage } from "@/components/ui";
import { ProjectForm } from "../../../forms";

export const metadata = { title: "Edit project" };

/** Edit a project on its own full page, the same layout as New project (not squeezed into a side panel). */
export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("inventory.projects");
  const { id } = await params;
  const path = `/inventory/projects/${id}`;
  if (!can(user, "inventory.projects", "edit")) redirect(path);
  const project = await db.project.findUnique({ where: { id } });
  if (!project) notFound();
  return (
    <FormPage title={`Edit ${project.name}`} backHref={path} backLabel={project.name} wide>
      {!(user.isSuperAdmin || can(user, "inventory.projects", "approve")) && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Changes you save here go to a Super Admin or Projects Manager for approval first. The project page shows them as “waiting for approval” until then.</p>}
      <ProjectForm project={project} cancelHref={path} developers={await developerNames()} />
    </FormPage>
  );
}
