"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { OVERHEAD_KEY } from "@/lib/agent-profit";
import { str, type FormState } from "@/lib/utils";

export async function saveOverhead(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !user.isBoss) return { error: "Only the owner can change this." };
  const n = Number(str(fd, "overhead").replace(/[,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return { error: "Enter a monthly amount, e.g. 15000." };
  await db.setting.upsert({ where: { key: OVERHEAD_KEY }, update: { value: String(Math.round(n)) }, create: { key: OVERHEAD_KEY, value: String(Math.round(n)) } });
  revalidatePath("/boss/profit");
  return { ok: true, message: "Saved." };
}
