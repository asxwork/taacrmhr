"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { restoreItem } from "@/lib/recycle";
import { str, type FormState } from "@/lib/utils";

/** Settings → Recycle bin → Restore (Super Admins only). */
export async function restoreDeleted(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can restore." };
  const id = str(fd, "id");
  const r = await restoreItem(db, id, user.id);
  if ("error" in r) return { error: r.error };
  const item = await db.recycleItem.findUnique({ where: { id }, select: { model: true, label: true, recordId: true } });
  await audit(user.id, "restore", item?.model ?? "record", item?.recordId ?? null, `Restored from the recycle bin: ${item?.label ?? ""}${r.back ? ` (+${r.back} attached item(s))` : ""}`);
  revalidatePath("/settings/recycle-bin");
  return { ok: true, message: `Restored${r.back ? ` with ${r.back} attached item(s)` : ""}${r.skipped ? ` · ${r.skipped} could not come back` : ""}.` };
}
