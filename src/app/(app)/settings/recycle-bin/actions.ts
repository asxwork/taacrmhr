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

/** Settings → Recycle bin → "Restore all" for one delete (same type, same person, same minute), e.g. a whole import replaced. */
export async function restoreGroup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can restore." };
  const model = str(fd, "model"), at = new Date(str(fd, "at")), by = str(fd, "by");
  if (!model || Number.isNaN(+at)) return { error: "Nothing to restore." };
  const items = await db.recycleItem.findMany({ where: { model, restoredAt: null, deletedAt: { gte: at, lt: new Date(+at + 60_000) }, ...(by ? { deletedById: by } : { deletedById: null }) }, select: { id: true }, orderBy: { deletedAt: "asc" } });
  let ok = 0, failed = 0, firstError = "";
  for (const it of items) {
    const r = await restoreItem(db, it.id, user.id);
    if ("error" in r) { failed++; firstError ||= String(r.error); } else ok++;
  }
  await audit(user.id, "restore", model, null, `Restored ${ok} ${model} record(s) from the recycle bin in one go${failed ? ` (${failed} could not)` : ""}`);
  revalidatePath("/settings/recycle-bin"); revalidatePath("/finance"); revalidatePath("/finance/entries");
  return { ok: true, message: `Restored ${ok} record(s).${failed ? ` ${failed} could not come back (${firstError}) — usually because the same entry is already there again.` : ""}` };
}
