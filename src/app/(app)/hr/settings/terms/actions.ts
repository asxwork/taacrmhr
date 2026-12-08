"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { TERMS_KEYS, forgetTerms, termsSettings } from "@/lib/terms";
import { str, type FormState } from "@/lib/utils";

const put = (key: string, value: string) => db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });

export async function saveTerms(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const on = fd.get("on") === "on";
  const text = str(fd, "text").slice(0, 50_000);
  if (on && !text.trim()) return { error: "Write the terms first, then switch them on." };
  const cur = await termsSettings();
  const again = fd.get("again") === "on";
  const version = again ? cur.version + 1 : cur.version;
  await Promise.all([put(TERMS_KEYS.on, on ? "1" : "0"), put(TERMS_KEYS.title, str(fd, "title").slice(0, 120)), put(TERMS_KEYS.text, text), put(TERMS_KEYS.version, String(version))]);
  forgetTerms();
  await audit(user.id, "update", "settings", null, `Terms on first login: ${on ? "on" : "off"}${again ? `, everyone asked again (version ${version})` : ""}`);
  revalidatePath("/hr/settings/terms");
  return { ok: true, message: again ? "Saved. Everyone will be asked to accept the new version at their next page." : "Saved." };
}
