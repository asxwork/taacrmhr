"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { undoChange } from "@/lib/change-log";
import { str, type FormState } from "@/lib/utils";

/** Settings → Change log → Undo one change (Super Admin). */
export async function undoOne(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can undo changes." };
  const r = await undoChange(db, str(fd, "id"), user.id);
  if ("error" in r) return { error: r.error };
  await audit(user.id, "update", "changeLog", str(fd, "id"), `Undid a change (${r.ok} record(s))`);
  revalidatePath("/", "layout");
  return { ok: true, message: `Undone: ${r.ok} record(s) have their old values back.${r.failed ? ` ${r.failed} no longer exist.` : ""}` };
}

/** Undo everything one person changed on a day, newest first. */
export async function undoPersonDay(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can undo changes." };
  const who = str(fd, "userId"), day = str(fd, "day");
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "UNDO") return { error: "Type UNDO to confirm." };
  const start = new Date(`${day}T00:00:00+05:00`), end = new Date(+start + 86_400_000);
  const logs = await db.changeLog.findMany({ where: { userId: who, undoneAt: null, at: { gte: start, lt: end } }, orderBy: { at: "desc" }, select: { id: true } });
  let records = 0;
  for (const l of logs) { const r = await undoChange(db, l.id, user.id); if (!("error" in r)) records += r.ok; }
  await audit(user.id, "update", "changeLog", null, `Undid ${logs.length} change(s) by one person on ${day} (${records} record(s))`);
  revalidatePath("/", "layout");
  return { ok: true, message: `Undone ${logs.length} change(s): ${records} record(s) have their old values back.` };
}
