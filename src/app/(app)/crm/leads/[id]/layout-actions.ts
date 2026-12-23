"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { STANDARD_KEY, cleanLayout, mineKey } from "@/lib/lead-layout";

/** Lead page layout: save mine, save as the standard for everyone (Super Admin), or go back to the standard. */
export async function saveLeadLayout(fd: FormData) {
  const user = await requireUser();
  const op = String(fd.get("op") ?? "");
  const path = String(fd.get("path") ?? "/crm/leads");
  if (op === "useStandard") await db.setting.deleteMany({ where: { key: mineKey(user.id) } });
  else {
    const layout = cleanLayout({ order: String(fd.get("order") ?? "").split(","), hidden: fd.getAll("hidden").map(String) });
    if (!layout) return;
    const key = op === "standard" && user.isSuperAdmin ? STANDARD_KEY : mineKey(user.id);
    await db.setting.upsert({ where: { key }, update: { value: JSON.stringify(layout) }, create: { key, value: JSON.stringify(layout) } });
    if (key === STANDARD_KEY) {
      // "For everyone": their own layouts give way to the new standard.
      if (fd.get("resetAll") === "on") await db.setting.deleteMany({ where: { key: { startsWith: "leadLayout.user." } } });
      await audit(user.id, "update", "setting", null, `Lead page standard layout set${fd.get("resetAll") === "on" ? " (everyone's own layouts reset)" : ""}`);
    }
  }
  revalidatePath(path.startsWith("/crm/leads/") ? path : "/crm/leads");
}
