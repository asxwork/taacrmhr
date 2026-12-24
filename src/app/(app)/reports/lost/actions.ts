"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { LOST_REASONS_KEY } from "@/lib/lost-reasons";

/** Super Admin: the reasons agents pick from when closing a lead without a deal. */
export async function saveLostReasons(fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return;
  const list = [...new Set(String(fd.get("reasons") ?? "").split("\n").map((x) => x.trim().slice(0, 120)).filter(Boolean))].slice(0, 40);
  await db.setting.upsert({ where: { key: LOST_REASONS_KEY }, update: { value: JSON.stringify(list) }, create: { key: LOST_REASONS_KEY, value: JSON.stringify(list) } });
  await audit(user.id, "update", "setting", null, `Lost reasons list: ${list.length} reason(s)`);
  revalidatePath("/reports/lost");
}
