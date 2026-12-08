"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { scopeFor, can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { replaceLogoPhotos } from "@/lib/listing-logos";
import { type FormState } from "@/lib/utils";

async function canClean() {
  const user = await requireUser();
  return { user, ok: user.isSuperAdmin || (can(user, "inventory.units", "edit") && scopeFor(user, "inventory.units", "edit") === "all") };
}

/** Inventory → Listings → Logo photos: remove the chosen repeated pictures from every listing. */
export async function replaceLogos(_: FormState, fd: FormData): Promise<FormState> {
  const { user, ok } = await canClean();
  if (!ok) return { error: "Only someone who can edit all listings can do this." };
  const hashes = fd.getAll("hash").map(String).filter((h) => /^[a-f0-9]{40}$/.test(h));
  if (!hashes.length) return { error: "Tick at least one picture." };
  const r = await replaceLogoPhotos(hashes);
  await audit(user.id, "update", "unit", null, `Replaced ${r.removed} logo photo(s) on ${r.listings} listing(s) with the default picture`);
  revalidatePath("/inventory", "layout");
  return { ok: true, message: `Done: ${r.removed} logo photo(s) removed from ${r.listings} listing(s). They now show the default picture.` };
}
