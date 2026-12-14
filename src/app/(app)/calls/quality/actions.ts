"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { isCallSupervisor } from "@/lib/calls";
import { str, type FormState } from "@/lib/utils";

/** Calls → Quality: a supervisor scores one call on four points (1–5) with an optional note for the agent. */
export async function saveCallReview(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("calls");
  if (!isCallSupervisor(user)) return { error: "Only calling supervisors review calls." };
  const log = await db.callLog.findUnique({ where: { id: str(fd, "logId") }, select: { id: true, agentId: true } });
  if (!log) return { error: "Call not found." };
  const pt = (k: string) => { const n = Number(str(fd, k)); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null; };
  const [greeting, needs, product, nextStep] = [pt("greeting"), pt("needs"), pt("product"), pt("nextStep")];
  if (!greeting || !needs || !product || !nextStep) return { error: "Score all four points (1 to 5)." };
  const score = Math.round(((greeting + needs + product + nextStep) / 4) * 20);
  const note = str(fd, "note").slice(0, 1000) || null;
  await db.callReview.create({ data: { logId: log.id, agentId: log.agentId, reviewerId: user.id, greeting, needs, product, nextStep, score, note } });
  await (await import("@/lib/notify")).notify(log.agentId, `Your call was reviewed: ${score}/100`, { body: note ?? "See Calls → Quality for the details.", link: "/calls/quality" }).catch(() => {});
  revalidatePath("/calls/quality");
  return { ok: true, message: `Saved: ${score}/100. The agent has been told.` };
}
