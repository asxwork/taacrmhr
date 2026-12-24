import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/permissions";
import { db } from "@/lib/db";
import { areaWhere, unitWhere } from "@/lib/inventory";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { MapSearch } from "@/components/inventory/map-search";

export const metadata = { title: "Listings map" };

/** Inventory → Map: available listings with a location on a map; draw an area to see only what's inside it. */
export default async function ListingsMap({ searchParams }: { searchParams: Promise<{ area?: string }> }) {
  const { area } = await searchParams;
  const user = await requirePermission("inventory.units");
  const scope = await unitWhere(user, "view");
  if (!scope) redirect("/no-access");
  const rows = await db.unit.findMany({
    where: { AND: [scope, { status: "available", lat: { not: null }, lng: { not: null }, projectId: null }, ...(area ? [areaWhere(area)] : [])] },
    select: { id: true, title: true, unitNo: true, price: true, lat: true, lng: true, area: true, type: true, purpose: true }, take: 3000, orderBy: { updatedAt: "desc" },
  });
  const listings = rows.map((u) => ({ id: u.id, title: u.title || u.unitNo, price: u.price, lat: u.lat!, lng: u.lng!, area: u.area, type: u.type, purpose: u.purpose, href: `/inventory/units/${u.id}` }));
  return (
    <>
      <PageHeader eyebrow="Inventory" title="Listings map" description="Every available listing with a location. Press Draw an area, then drag a box on the map to see only the listings inside it." />
      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        <select name="area" defaultValue={area ?? ""} className="input h-9 w-auto max-w-72" aria-label="Area"><option value="">All areas</option>{(await db.inventoryArea.findMany({ orderBy: { name: "asc" }, select: { name: true } })).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</select>
      </AutoFilterForm>
      {listings.length === 0 ? <Card><EmptyState title="No listings with a location yet" description="Listings from Zameen come with their location; others can get one when edited." /></Card> : <MapSearch listings={listings} />}
    </>
  );
}
