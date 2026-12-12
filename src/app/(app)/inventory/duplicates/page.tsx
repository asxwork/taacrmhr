import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { requireUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { findDuplicates } from "@/lib/listing-duplicates";
import { fileUrl } from "@/lib/files";
import { fmtPKR } from "@/lib/crm-shared";
import { sizeLabel } from "@/lib/inventory-shared";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { removeDuplicates } from "./actions";

export const metadata = { title: "Duplicate listings" };

/** Inventory → Duplicates: the same property saved more than once; keep one, merge the rest into it. */
export default async function DuplicateListings() {
  const user = await requireUser();
  if (!(user.isSuperAdmin || (can(user, "inventory.units", "edit") && scopeFor(user, "inventory.units", "edit") === "all"))) redirect("/inventory");
  const groups = await findDuplicates();
  const extra = groups.reduce((s, g) => s + g.listings.length - 1, 0);
  return (
    <>
      <PageHeader eyebrow="Inventory" title="Duplicate listings" description="The same property saved more than once: same Zameen number, same title + size + price, same owner phone + size, or same address + size + price. In each group pick the one to keep; the others are merged into it (their leads, matches and photos move over) and removed." />
      {groups.length === 0 ? (
        <Card><EmptyState title="No duplicates" description="Every listing is saved only once." /></Card>
      ) : (
        <>
          <ActionForm action={removeDuplicates} className="mb-4">
            <input type="hidden" name="op" value="all" />
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="flex-1 text-sm"><b>{groups.length}</b> group(s) · <b>{extra}</b> extra copies. The suggested copy to keep has the most deals, leads and photos.</p>
              <SubmitButton variant="danger" pendingText="Removing…">Remove all {extra} duplicates</SubmitButton>
            </div>
          </ActionForm>
          <ActionForm action={removeDuplicates} className="space-y-4">
            {groups.map((g) => (
              <Card key={g.key} className="overflow-hidden">
                <label className="flex items-center gap-3 border-b border-line bg-canvas px-4 py-2.5 text-sm">
                  <input type="checkbox" name="group" value={g.key} defaultChecked className="size-4 accent-navy-900" />
                  <span className="font-medium">{g.listings.length} copies</span>
                  <span className="text-xs text-muted">{g.listings[0]!.reason}</span>
                </label>
                <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
                  {g.listings.map((l) => (
                    <label key={l.id} className="relative flex cursor-pointer gap-3 rounded-lg border border-line p-2.5 text-sm has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50/50 has-[:checked]:ring-1 has-[:checked]:ring-emerald-400">
                      <input type="radio" name={`keep:${g.key}`} value={l.id} defaultChecked={l.id === g.keepId} className="peer absolute right-2.5 top-2.5 size-4 accent-emerald-600" />
                      <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-md bg-canvas">
                        {l.images[0] ? <SafeImg src={fileUrl(l.images[0].path, 200)} alt="" className="h-full w-full object-cover" loading="lazy" /> : <PropertyArt type={l.type} />}
                      </div>
                      <div className="min-w-0 flex-1 pr-5">
                        <Link href={`/inventory/units/${l.id}`} target="_blank" className="line-clamp-2 font-medium hover:underline">{l.title || l.unitNo}</Link>
                        <p className="text-xs text-muted">{[l.price ? fmtPKR(l.price) : null, sizeLabel(l.size, l.sizeUnit), l.area].filter(Boolean).join(" · ")}</p>
                        <p className="text-xs text-muted">{[l.owner?.name ?? "No agent", l.externalSource, format(l.createdAt, "d MMM yy")].filter(Boolean).join(" · ")}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {l._count.deals > 0 && <Badge tone="green">{l._count.deals} deal</Badge>}
                          {l._count.leads > 0 && <Badge tone="navy">{l._count.leads} lead(s)</Badge>}
                          <Badge tone="neutral">{l._count.images} photo(s)</Badge>
                          {l.status !== "available" && <Badge tone="amber">{l.status}</Badge>}
                          <span className="hidden text-xs font-medium text-emerald-700 peer-checked:inline">Keep</span>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </Card>
            ))}
            <div className="sticky bottom-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-lg">
              <p className="flex-1 text-sm text-muted">Ticked groups: the green one stays. A copy linked to a deal is set off-market instead of deleted. Removed photos go to the recycle bin for 30 days.</p>
              <button type="submit" name="op" value="ignore" className={buttonClass("secondary")}>Not duplicates</button>
              <button type="submit" name="op" value="merge" className={buttonClass("danger")}>Merge ticked groups</button>
            </div>
          </ActionForm>
        </>
      )}
    </>
  );
}
