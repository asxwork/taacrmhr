"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { LEAK_DEFAULTS, LEAK_KEY, type LeakSettings } from "@/lib/leak-guard";

export async function saveLeakSettings(_: unknown, fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Super Admins only." };
  const n = (k: keyof LeakSettings, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(fd.get(k)) || LEAK_DEFAULTS[k])));
  const s: LeakSettings = { viewsPerHour: n("viewsPerHour", 5, 2000), viewsPerDay: n("viewsPerDay", 10, 10000), nightViews: n("nightViews", 1, 1000), copiesPerDay: n("copiesPerDay", 1, 1000), nightFrom: n("nightFrom", 0, 23), nightTo: n("nightTo", 0, 23) };
  await db.setting.upsert({ where: { key: LEAK_KEY }, create: { key: LEAK_KEY, value: JSON.stringify(s) }, update: { value: JSON.stringify(s) } });
  await audit(user.id, "update", "setting", LEAK_KEY, "Changed leak guard limits");
  revalidatePath("/settings/leak-guard");
  return { ok: true, message: "Saved." };
}
