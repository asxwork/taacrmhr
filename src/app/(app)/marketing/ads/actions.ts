"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { forget } from "@/lib/memo";
import type { FormState } from "@/lib/utils";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Connect Meta: the System User token (kept sealed) and which ad accounts to show. */
export async function saveMetaAds(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("marketing", "edit");
  const { metaAccountsForToken, metaConfig, saveMetaConfig } = await import("@/lib/meta-ads");
  const token = str(fd, "token");
  const typed = str(fd, "accounts").split(/[\s,]+/).filter(Boolean);
  const picked = [...fd.getAll("account").map(String), ...typed];
  if (token) {
    try {
      const found = await metaAccountsForToken(token);
      await saveMetaConfig({ token, accounts: picked.length ? picked : found.map((a) => a.id) });
      await audit(user.id, "update", "settings", null, "Connected Meta ad accounts");
      revalidatePath("/marketing/ads");
      return { ok: true, message: `Connected. ${found.length} ad account(s) found${picked.length ? `, showing ${picked.length}` : ""}.` };
    } catch (e) { return { error: (e as Error).message }; }
  }
  if (!(await metaConfig()).token) return { error: "Paste the Meta access token first." };
  await saveMetaConfig({ accounts: picked });
  await audit(user.id, "update", "settings", null, "Changed which Meta ad accounts are shown");
  revalidatePath("/marketing/ads");
  return { ok: true, message: "Saved." };
}

export async function disconnectMetaAds() {
  const user = await requirePermission("marketing", "edit");
  await (await import("@/lib/meta-ads")).saveMetaConfig({ token: "", accounts: [] });
  await audit(user.id, "update", "settings", null, "Disconnected Meta ad accounts");
  revalidatePath("/marketing/ads");
}

export async function refreshMetaAds() {
  await requirePermission("marketing");
  forget("meta:ads");
  revalidatePath("/marketing/ads");
}
