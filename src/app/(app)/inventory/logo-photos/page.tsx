import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { repeatedPhotos } from "@/lib/listing-logos";
import { fileUrl } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { replaceLogos } from "./actions";

export const metadata = { title: "Logo photos" };

/** Pictures repeated on many listings (usually our logo or an agency logo instead of a real photo). */
export default async function LogoPhotos() {
  const user = await requireUser();
  if (!(user.isSuperAdmin || (can(user, "inventory.units", "edit") && scopeFor(user, "inventory.units", "edit") === "all"))) redirect("/inventory");
  const groups = await repeatedPhotos(3);
  return (
    <>
      <PageHeader eyebrow="Inventory" title="Logo photos" description="The same picture on 3 or more listings is almost always a logo, not a photo of the property. Tick the ones to remove: those listings then show the default picture for their type, and the Zameen sync won't bring them back." />
      {groups.length === 0 ? (
        <Card><EmptyState title="No repeated pictures" description="Every listing photo is used on fewer than 3 listings." /></Card>
      ) : (
        <ActionForm action={replaceLogos} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {groups.map((g) => (
              <label key={g.hash} className="group relative cursor-pointer overflow-hidden rounded-xl border border-line bg-surface has-[:checked]:border-red-400 has-[:checked]:ring-2 has-[:checked]:ring-red-300">
                <input type="checkbox" name="hash" value={g.hash} defaultChecked={!g.known && g.listings >= 5} className="absolute left-2 top-2 z-10 size-4 accent-red-600" />
                <SafeImg src={fileUrl(g.sample, 400)} alt="" className="aspect-[4/3] w-full bg-canvas object-contain" loading="lazy" />
                <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span><b className="text-sm">{g.listings}</b> listings</span>
                  {g.known && <Badge tone="amber">marked logo</Badge>}
                </div>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3">
            <div className="relative h-12 w-16 overflow-hidden rounded-md"><PropertyArt type="house" /></div>
            <p className="flex-1 text-sm text-muted">Ticked pictures are removed from every listing (files kept in the recycle bin for 30 days). Listings left with no photo show a default picture like this one.</p>
            <SubmitButton variant="danger" pendingText="Replacing…">Replace ticked with default picture</SubmitButton>
          </div>
        </ActionForm>
      )}
    </>
  );
}
