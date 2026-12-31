"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { GOAL_KEY, quarterOf } from "@/lib/goal-planner";
import { str, type FormState } from "@/lib/utils";

export async function saveGoal(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !user.isBoss) return { error: "Only the owner can set the goal." };
  const amount = Number(str(fd, "commission").replace(/[,\s]/g, "").replace(/(\d+(?:\.\d+)?)\s*(crore|cr)$/i, (_m, n) => String(Number(n) * 1e7)).replace(/(\d+(?:\.\d+)?)\s*(lakh|lac)$/i, (_m, n) => String(Number(n) * 1e5)));
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter the commission goal, e.g. 50000000 or 5 crore." };
  const value = JSON.stringify({ quarter: quarterOf(), commission: Math.round(amount) });
  await db.setting.upsert({ where: { key: GOAL_KEY }, update: { value }, create: { key: GOAL_KEY, value } });
  await audit(user.id, "update", "setting", GOAL_KEY, `Set the ${quarterOf()} commission goal`).catch(() => {});
  revalidatePath("/boss/goals");
  return { ok: true, message: "Goal saved." };
}
