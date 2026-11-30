import { redirect } from "next/navigation";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { assignableUsers } from "@/lib/crm";
import { Card, PageHeader } from "@/components/ui";
import { ImportDeals } from "./import-deals";

export const metadata = { title: "Import deals" };

export default async function ImportDealsPage() {
  const user = await requirePermission("crm.deals", "create");
  if (!user.isSuperAdmin && scopeFor(user, "crm.deals", "create") !== "all") redirect("/crm/deals");
  const agents = await assignableUsers(user, "crm.deals");
  return (
    <>
      <PageHeader title="Import deals from Excel" description="Bring closed deals in from a spreadsheet: client, value, commission, agent, project, unit and closing date." />
      <Card className="p-5"><ImportDeals agents={agents.map((a) => ({ id: a.id, name: a.name }))} /></Card>
    </>
  );
}
