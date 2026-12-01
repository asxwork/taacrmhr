"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { agentFinder, upsertListing, type ListingIn } from "@/lib/listing-import";

export type SheetRow = Partial<Record<"externalId" | "title" | "purpose" | "type" | "price" | "size" | "sizeUnit" | "beds" | "baths" | "area" | "address" | "description" | "agent" | "ownerName" | "ownerPhone" | "unitNo" | "externalUrl" | "images", string>>;

/** One part of an inventory import (up to 200 rows). Rows seen before (same Listing ID, or same title + price + size) are updated. */
export async function importListingRows(input: { rows: SheetRow[]; defaultOwnerId?: string | null; purpose?: string }): Promise<{ error?: string; added?: number; updated?: number; skipped?: number; unknownAgents?: string[] }> {
  const user = await requireUser();
  if (!can(user, "inventory.units", "create")) return { error: "Your role can't add listings." };
  if (!Array.isArray(input.rows) || input.rows.length > 200) return { error: "Send at most 200 rows at a time." };
  const findAgent = await agentFinder();
  let added = 0, updated = 0, skipped = 0;
  const unknown = new Set<string>();
  for (const r of input.rows) {
    const ownerId = findAgent(r.agent) ?? input.defaultOwnerId ?? user.id;
    if (r.agent?.trim() && !findAgent(r.agent)) unknown.add(r.agent.trim());
    const l: ListingIn = { ...r, purpose: r.purpose || input.purpose, images: (r.images ?? "").split(/[\s,|]+/).filter((u) => /^https:\/\//i.test(u)) };
    const res = await upsertListing("excel", l, { ownerId, userId: user.id });
    if (res.status === "added") added++; else if (res.status === "updated") updated++; else skipped++;
  }
  if (added || updated) await audit(user.id, "create", "unit", null, `Imported listings: ${added} added, ${updated} updated`);
  revalidatePath("/inventory");
  return { added, updated, skipped, unknownAgents: [...unknown] };
}
