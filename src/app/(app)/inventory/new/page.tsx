import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { assignableUsers } from "@/lib/crm";
import { FormPage } from "@/components/ui";
import { ProjectForm, UnitForm } from "../forms";
import { developerNames } from "@/lib/inventory";
import { DESIGN_KEYS } from "@/lib/inventory-shared";

/** Which company page designs (cover / back page) are saved. */
async function savedDesignFlags() {
  const keys = new Set((await db.setting.findMany({ where: { key: { in: Object.values(DESIGN_KEYS) } }, select: { key: true } })).map((r) => r.key));
  return { first: keys.has(DESIGN_KEYS.first), last: keys.has(DESIGN_KEYS.last) };
}

export const metadata = { title: "Add to inventory" };

export default async function NewInventoryPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  if ((await searchParams).tab === "projects") {
    if (!can(user, "inventory.projects", "create")) redirect("/inventory?tab=projects");
    return (
      <FormPage title="New project" backHref="/inventory?tab=projects" backLabel="Projects" wide>
        <ProjectForm cancelHref="/inventory?tab=projects" developers={await developerNames()} savedDesigns={await savedDesignFlags()} />
      </FormPage>
    );
  }
  // Listings (sale / rent, Zameen or agents') and project units are added separately.
  if ((await searchParams).tab === "units") redirect("/inventory?tab=projects"); // project units aren't added any more
  const isUnit = false;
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
