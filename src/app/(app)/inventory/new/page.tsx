import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { assignableUsers } from "@/lib/crm";
import { FormPage } from "@/components/ui";
import { ProjectForm, UnitForm } from "../forms";
import { developerNames } from "@/lib/inventory";

export const metadata = { title: "Add to inventory" };

export default async function NewInventoryPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  if ((await searchParams).tab === "projects") {
    if (!can(user, "inventory.projects", "create")) redirect("/inventory?tab=projects");
    return (
      <FormPage title="New project" backHref="/inventory?tab=projects" backLabel="Projects" wide>
        <ProjectForm cancelHref="/inventory?tab=projects" developers={await developerNames()} />
      </FormPage>
    );
  }
  // Listings (sale / rent, Zameen or agents') and project units are added separately.
  const isUnit = (await searchParams).tab === "units";
  const allowedTypes = isUnit
    ? (can(user, "inventory.projects", "create") ? ["project"] : [])
    : (can(user, "inventory.units", "create") ? ["resale", "rental"] : []);
  const back = isUnit ? "/inventory?tab=units" : "/inventory";
  if (!allowedTypes.length) redirect(back);
  const [projects, owners] = await Promise.all([
    db.project.findMany({ include: { blocks: { orderBy: { sortOrder: "asc" } } }, orderBy: { name: "asc" } }),
    assignableUsers(user, "inventory.units"),
  ]);
  return (
    <FormPage title={isUnit ? "Add unit to a project" : "Add listing"} backHref={back} backLabel={isUnit ? "Projects" : "Listings"}>
      <UnitForm projects={projects} owners={owners} currentUserId={user.id} cancelHref={back} allowedTypes={allowedTypes} />
    </FormPage>
  );
}
