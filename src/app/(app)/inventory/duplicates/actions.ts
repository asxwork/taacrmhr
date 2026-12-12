"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { findDuplicates, ignoreGroups, mergeDuplicates } from "@/lib/listing-duplicates";
import { type FormState } from "@/lib/utils";

async function canClean() {
  const user = await requireUser();
  return { user, ok: user.isSuperAdmin || (can(user, "inventory.units", "edit") && scopeFor(user, "inventory.units", "edit") === "all") };
}

/**
 * Inventory → Duplicates. Each ticked group keeps the chosen listing ("keep:<groupKey>") and merges the others into it.
 * op=all merges every group with its suggested listing; op=ignore marks the ticked groups as "not duplicates".
 */
export async function removeDuplicates(_: FormState, fd: FormData): Promise<FormState> {
  const { user, ok } = await canClean();
  if (!ok) return { error: "Only someone who can edit all listings can do this." };
  const groups = await findDuplicates();
  const op = String(fd.get("op") ?? "merge");
  const ticked = op === "all" ? groups : groups.filter((g) => fd.getAll("group").includes(g.key));
  if (!ticked.length) return { error: "Tick at least one group." };
  if (op === "ignore") {
    await ignoreGroups(ticked.map((g) => g.key));
    revalidatePath("/inventory/duplicates");
    return { ok: true, message: `${ticked.length} group(s) marked as not duplicates. They won't show here again.` };
  }
  let removed = 0;
  for (const g of ticked) {
    const chosen = String(fd.get(`keep:${g.key}`) ?? "");
    const keepId = g.listings.some((l) => l.id === chosen) ? chosen : g.keepId;
    removed += await mergeDuplicates(keepId, g.listings.map((l) => l.id).filter((id) => id !== keepId));
  }
  await audit(user.id, "delete", "unit", null, `Removed ${removed} duplicate listing(s) from ${ticked.length} group(s)`);
  revalidatePath("/inventory", "layout");
  return { ok: true, message: `Done: ${removed} duplicate listing(s) removed from ${ticked.length} group(s). Their leads and matches moved to the listing kept.` };
}
