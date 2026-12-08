"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { TAX_KEYS } from "@/lib/tax-certificate";
import { str, type FormState } from "@/lib/utils";

export async function saveTaxCertificateSettings(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("hr.payroll", "edit");
  for (const [field, key] of Object.entries(TAX_KEYS)) {
    const value = str(fd, field).slice(0, 300);
    await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  await audit(user.id, "update", "settings", null, "Tax certificate details updated");
  revalidatePath("/hr/payroll/tax-certificates");
  return { ok: true, message: "Saved." };
}
