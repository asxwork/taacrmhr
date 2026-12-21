"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { inBackground } from "@/lib/notify";
import { type FormState } from "@/lib/utils";

/** Test site → copy the live data in (Super Admin). Runs in the background; the page shows progress. */
export async function startLiveCopy(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin || user.viewAs) return { error: "Only a Super Admin can do this." };
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "COPY") return { error: "Type COPY to confirm: everything on the test site is replaced." };
  const { canCopyLive, copyLiveData } = await import("@/lib/test-site-copy");
  const problem = canCopyLive();
  if (problem) return { error: problem };
  await audit(user.id, "update", "settings", null, "Test site: copying the live data in");
  inBackground(copyLiveData);
  revalidatePath("/settings/test-site");
  return { ok: true, message: "Copying started. This page shows the progress; you may have to sign in again when it's done." };
}

/** Test site → Restore rehearsal: rebuild the test site from the newest live backup and time it. */
export async function startRehearsal(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin || user.viewAs) return { error: "Only a Super Admin can do this." };
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "RESTORE") return { error: "Type RESTORE to confirm: everything on the test site is replaced by the newest backup." };
  const { runRehearsal } = await import("@/lib/test-site-copy");
  const { isTestSite } = await import("@/lib/test-site");
  if (!isTestSite()) return { error: "The rehearsal only runs on the test site." };
  await audit(user.id, "update", "settings", null, "Test site: restore rehearsal from the newest backup");
  inBackground(runRehearsal);
  revalidatePath("/settings/test-site");
  return { ok: true, message: "Rehearsal started: the test site is being rebuilt from the newest backup. Refresh in a few minutes; you may have to sign in again." };
}
