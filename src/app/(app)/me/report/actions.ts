"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { str, type FormState } from "@/lib/utils";

/** My daily report: what I did, tomorrow's plan, anything blocking me. One per person per day; can be edited that day. */
export async function saveWorkReport(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.viewAs && !user.viewAs.edit) return { error: "Read-only." };
  const date = str(fd, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick the day." };
  const done = str(fd, "done").slice(0, 5000);
  if (done.length < 5) return { error: "Write what you did today." };
  const data = { done, tomorrow: str(fd, "tomorrow").slice(0, 3000) || null, blockers: str(fd, "blockers").slice(0, 2000) || null };
  await db.workReport.upsert({ where: { userId_date: { userId: user.id, date } }, update: data, create: { userId: user.id, date, ...data } });
  // The manager hears when there's something blocking.
  const managerId = (await db.user.findUnique({ where: { id: user.id }, select: { managerId: true } }))?.managerId;
  if (data.blockers && managerId) await (await import("@/lib/notify")).notify(managerId, `${user.name} is blocked`, { body: data.blockers.slice(0, 300), link: `/reports/day-reports?date=${date}&open=${user.id}` }).catch(() => {});
  revalidatePath("/me/report"); revalidatePath("/reports/day-reports");
  return { ok: true, message: "Report saved. Your manager can see it." };
}
