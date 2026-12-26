"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { str, type FormState } from "@/lib/utils";
import { endCover, startCover } from "@/lib/lead-cover";

export async function startLeaveCover(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const res = await startCover(user, str(fd, "fromId"), str(fd, "toId"), str(fd, "until"), fd.get("giveBack") === "on");
  if ("error" in res) return { error: res.error };
  await audit(user.id, "update", "lead", null, `Leave cover: ${res.message}`);
  revalidatePath("/settings/crm/leave-cover");
  return res;
}

export async function giveBackNow(fd: FormData) {
  const user = await requirePermission("settings.company", "edit");
  const n = await endCover(str(fd, "id"));
  await audit(user.id, "update", "lead", null, `Leave cover ended early: ${n} lead(s) given back`);
  revalidatePath("/settings/crm/leave-cover");
}
