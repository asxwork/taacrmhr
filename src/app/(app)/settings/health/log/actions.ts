"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { str, type FormState } from "@/lib/utils";

async function sa() {
  const u = await requireUser();
  if (!u.isSuperAdmin) throw new Error("Only Super Admins can change this.");
  return u;
}

export async function savePerfSettings(_: FormState, fd: FormData): Promise<FormState> {
  const u = await sa();
  const slow = Math.round(Number(str(fd, "slowSec")) * 1000);
  const keep = Math.round(Number(str(fd, "keepDays")));
  const value = JSON.stringify({ slowMs: Math.min(20000, Math.max(800, slow || 3000)), keepDays: Math.min(90, Math.max(3, keep || 30)), record: ["slow", "off"].includes(str(fd, "record")) ? str(fd, "record") : "all" });
  await db.setting.upsert({ where: { key: "perf.settings" }, create: { key: "perf.settings", value }, update: { value } });
  await audit(u.id, "update", "setting", "perf.settings", "Changed speed log settings");
  revalidatePath("/settings/health/log");
  return { ok: true, message: "Saved." };
}

/** Marks an error as dealt with: removed from the list (it comes back if it happens again). */
export async function resolveError(fd: FormData) {
  const u = await sa();
  const id = str(fd, "id");
  const e = await db.errorLog.findUnique({ where: { id }, select: { message: true } });
  if (!e) return;
  await db.errorEvent.deleteMany({ where: { errorId: id } });
  await db.errorLog.delete({ where: { id } });
  await audit(u.id, "delete", "error", id, `Marked an error as fixed: ${e.message.slice(0, 120)}`);
  revalidatePath("/settings/health/log");
}
