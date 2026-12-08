"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/permissions";
import { db } from "@/lib/db";
import { HR_REPORTS } from "@/lib/hr-report-tables";
import { str, type FormState } from "@/lib/utils";

/** Reports → HR → Save: keep a report with its filters (and a custom report's columns) in the library. */
export async function saveReport(_: FormState, fd: FormData): Promise<FormState & { id?: string }> {
  const user = await requirePermission("reports.hr");
  const name = str(fd, "name").slice(0, 120);
  const base = str(fd, "base");
  if (!name) return { error: "Give the report a name." };
  if (base !== "custom" && !HR_REPORTS.some((r) => r.value === base)) return { error: "Unknown report." };
  const query = str(fd, "query").replace(/^\?/, "").slice(0, 2000);
  const columns = base === "custom" ? str(fd, "columns").slice(0, 4000) || null : null;
  const shared = fd.get("shared") === "on";
  const id = str(fd, "id");
  if (id) {
    const own = await db.savedReport.findFirst({ where: { id, ...(user.isSuperAdmin ? {} : { userId: user.id }) } });
    if (!own) return { error: "You can only change reports you saved." };
    await db.savedReport.update({ where: { id }, data: { name, query, columns, shared } });
  } else {
    await db.savedReport.create({ data: { userId: user.id, name, base, query, columns, shared } });
  }
  revalidatePath("/reports/hr");
  return { ok: true, message: `Saved “${name}” to your reports${shared ? " (shared with HR)" : ""}.` };
}

export async function deleteSavedReport(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("reports.hr");
  const id = str(fd, "id");
  const r = await db.savedReport.findFirst({ where: { id, ...(user.isSuperAdmin ? {} : { userId: user.id }) } });
  if (!r) return { error: "You can only remove reports you saved." };
  await db.savedReport.delete({ where: { id } });
  revalidatePath("/reports/hr");
  return { ok: true, message: "Removed." };
}
