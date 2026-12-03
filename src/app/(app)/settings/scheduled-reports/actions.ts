"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { reportOf, sendSchedule } from "@/lib/scheduled-reports";
import type { FormState } from "@/lib/utils";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function admin() { const u = await requireUser(); return u.isSuperAdmin || can(u, "settings.company", "edit") ? u : null; }

export async function saveSchedule(_: FormState, fd: FormData): Promise<FormState> {
  const u = await admin();
  if (!u) return { error: "Only admins can schedule reports." };
  const r = reportOf(str(fd, "report"));
  if (!r) return { error: "Choose a report." };
  const frequency = (r.frequencies as string[]).includes(str(fd, "frequency")) ? str(fd, "frequency") : r.frequencies[0]!;
  const recipients = [...new Set(fd.getAll("recipients").map(String).filter(Boolean))];
  if (!recipients.length) return { error: "Choose who gets it." };
  const id = str(fd, "id");
  const data = { report: r.key, frequency, recipients: JSON.stringify(recipients), active: id ? fd.get("active") === "on" : true };
  if (id) await db.reportSchedule.update({ where: { id }, data }); else await db.reportSchedule.create({ data: { ...data, createdById: u.id } });
  await audit(u.id, id ? "update" : "create", "reportSchedule", id || null, `Scheduled ${r.label} (${frequency}) to ${recipients.length} people`);
  revalidatePath("/settings/scheduled-reports");
  return { ok: true, message: "Saved." };
}

export async function deleteSchedule(fd: FormData) {
  if (!(await admin())) return;
  await db.reportSchedule.deleteMany({ where: { id: str(fd, "id") } });
  revalidatePath("/settings/scheduled-reports");
}

export async function sendNow(_: FormState, fd: FormData): Promise<FormState> {
  if (!(await admin())) return { error: "Not allowed." };
  const n = await sendSchedule(str(fd, "id"));
  revalidatePath("/settings/scheduled-reports");
  return { ok: true, message: n ? `Sent to ${n} people.` : "Nobody could receive it (check that the people chosen can see this report)." };
}
