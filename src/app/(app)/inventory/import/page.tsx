import { redirect } from "next/navigation";
import { Globe } from "lucide-react";
import Link from "@/components/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { assignableUsers } from "@/lib/crm";
import { Card, FormPage } from "@/components/ui";
import { ImportListings } from "./import-listings";

export const metadata = { title: "Import listings · Inventory" };

export default async function ImportListingsPage() {
  const user = await requireUser();
  if (!can(user, "inventory.units", "create")) redirect("/inventory");
  const agents = await assignableUsers(user, "inventory.units");
  return (
    <FormPage title="Import listings" backHref="/inventory" backLabel="Inventory" wide>
      <ImportListings agents={agents.map((a) => ({ id: a.id, name: a.name }))} />
      <Card className="mt-6 flex items-center gap-3 bg-canvas/50 p-4 text-sm">
        <Globe className="size-5 shrink-0 text-emerald-600" />
        <span className="flex-1">Listings on Zameen? Bring them in with their photos, and keep them in sync.</span>
        <Link href="/inventory/zameen" className="font-medium text-navy-900 hover:underline">Zameen sync →</Link>
      </Card>
    </FormPage>
  );
}
