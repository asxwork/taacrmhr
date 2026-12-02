"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { autoSalesIds, saveSalesTeamConfig } from "@/lib/sales-people";
import type { FormState } from "@/lib/utils";

/** Saves who is in the sales team for reports: only the differences from AMS's suggestion are kept. */
export async function saveSalesTeam(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "settings.company", "edit")) return { error: "Only Super Admins can change this." };
  const shown = fd.getAll("shown").map(String);
  const ticked = new Set(fd.getAll("in").map(String));
  const auto = await autoSalesIds();
  const include = shown.filter((id) => ticked.has(id) && !auto.has(id));
  const exclude = shown.filter((id) => !ticked.has(id) && auto.has(id));
  await saveSalesTeamConfig({ include, exclude });
  await audit(user.id, "update", "setting", "reports.salesTeam", `Sales team in reports: ${ticked.size} people (${include.length} added, ${exclude.length} left out by hand)`);
  revalidatePath("/reports", "layout");
  revalidatePath("/boss");
  return { ok: true, message: `Saved: ${ticked.size} people count as the sales team in reports.` };
}
