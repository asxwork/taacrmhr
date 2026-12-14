"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { SLA_KEY } from "@/lib/lead-sla";
import { str, type FormState } from "@/lib/utils";

export async function saveSlaMinutes(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can change this." };
  const n = Math.round(Number(str(fd, "minutes")));
  if (!Number.isFinite(n) || n < 5 || n > 1440) return { error: "Minutes from 5 to 1440." };
  await db.setting.upsert({ where: { key: SLA_KEY }, update: { value: String(n) }, create: { key: SLA_KEY, value: String(n) } });
  revalidatePath("/reports/sla");
  return { ok: true, message: `New leads must now be contacted within ${n} minutes.` };
}
