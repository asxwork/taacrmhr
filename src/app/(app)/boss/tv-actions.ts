"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

/** New private TV link: the old one stops working (e.g. a TV was replaced or the link was shared). */
export async function renewTvLink() {
  const user = await requireUser();
  if (!user.isBoss && !user.isSuperAdmin) throw new Error("Not allowed.");
  await (await import("@/lib/boss-tv")).renewTvKey();
  await audit(user.id, "update", "settings", null, "Made a new Boss TV link (the old one stopped working)");
  revalidatePath("/boss");
}
