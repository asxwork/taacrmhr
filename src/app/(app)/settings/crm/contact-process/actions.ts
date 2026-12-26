"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { str, type FormState } from "@/lib/utils";
import { PROCESS_KEY } from "@/lib/lead-process";
import { cleanProcess, DEFAULT_PROCESS } from "@/lib/lead-process-shared";

export async function saveContactProcess(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  let value: string;
  if (str(fd, "reset")) value = JSON.stringify(DEFAULT_PROCESS);
  else {
    try { value = JSON.stringify(cleanProcess(JSON.parse(str(fd, "process")))); } catch { return { error: "Couldn't read the process. Reload and try again." }; }
  }
  await db.setting.upsert({ where: { key: PROCESS_KEY }, create: { key: PROCESS_KEY, value }, update: { value } });
  await audit(user.id, "update", "setting", PROCESS_KEY, str(fd, "reset") ? "Reset the lead contact process" : "Changed the lead contact process");
  revalidatePath("/settings/crm/contact-process");
  return { ok: true, message: str(fd, "reset") ? "Back to the standard process." : "Contact process saved. Agents see it on new leads straight away." };
}
