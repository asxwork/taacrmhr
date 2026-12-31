"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isHrAdmin } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { disabledFeatures } from "@/lib/features";
import { undoApproval } from "@/lib/approval-undo";
import { str, type FormState } from "@/lib/utils";

/** HR / Super Admin: turn a request that was approved by mistake (the Reject bug) into a rejection. */
export async function undoWrongApproval(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isHrAdmin(user)) return { error: "Only HR or a Super Admin can undo approvals." };
  if ((await disabledFeatures()).has("approvals-undo")) return { error: "This page is switched off." };
  const id = str(fd, "id");
  const res = await undoApproval(user, id, str(fd, "reason").slice(0, 500), fd.get("tell") === "1");
  if ("error" in res) return { error: res.error };
  await audit(user.id, "update", "approvalRequest", id, "Undid an approval made by mistake (Reject bug)").catch(() => {});
  revalidatePath("/approvals", "layout"); revalidatePath("/hr", "layout"); revalidatePath("/me", "layout");
  return { ok: true, message: res.manual.length ? `Rejected. Still to do by hand: ${res.manual.join(" · ")}` : "Rejected, and what it changed is put back." };
}
