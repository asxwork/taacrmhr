"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { BRANCH_TARGETS_KEY, branchTargets } from "@/lib/branch-compare";
import { str, type FormState } from "@/lib/utils";

const money = (v: string) => {
  const t = v.replace(/[,\s]/g, "").toLowerCase();
  const m = t.match(/^(\d+(?:\.\d+)?)(crore|cr|lakh|lac|k)?$/);
  if (!m) return 0;
  const n = Number(m[1]);
  return Math.round(m[2]?.startsWith("c") ? n * 1e7 : m[2]?.startsWith("la") ? n * 1e5 : m[2] === "k" ? n * 1e3 : n);
};

/** Boss → Branches: one office's monthly targets. */
export async function saveBranchTarget(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !user.isBoss) return { error: "Only the owner can set branch targets." };
  const branch = await db.branch.findUnique({ where: { id: str(fd, "branchId") }, select: { id: true, name: true } });
  if (!branch) return { error: "Branch not found." };
  const int = (k: string) => Math.max(0, Math.min(100000, Math.round(Number(str(fd, k)) || 0)));
  const all = await branchTargets();
  all[branch.id] = { leads: int("leads"), visits: int("visits"), deals: int("deals"), commission: money(str(fd, "commission")) };
  const value = JSON.stringify(all);
  await db.setting.upsert({ where: { key: BRANCH_TARGETS_KEY }, update: { value }, create: { key: BRANCH_TARGETS_KEY, value } });
  await audit(user.id, "update", "setting", BRANCH_TARGETS_KEY, `Set monthly targets for ${branch.name}`).catch(() => {});
  revalidatePath("/boss/branches");
  return { ok: true, message: `${branch.name} targets saved.` };
}
