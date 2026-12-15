"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { OVERRIDES_KEY, RELEASES, overrides, releasesFor } from "@/lib/whats-new";
import { str, type FormState } from "@/lib/utils";

/** The pop-up's "Got it" / "Show me": this release won't pop up again for this person. */
export async function markWhatsNewSeen(releaseId: string) {
  const user = await requireUser();
  if (user.viewAs || !RELEASES.some((r) => r.id === releaseId)) return;
  await db.whatsNewSeen.upsert({ where: { userId_releaseId: { userId: user.id, releaseId } }, update: {}, create: { userId: user.id, releaseId } });
}

/** Super Admin: hide / show an item, or change its words, before (or after) staff see it. */
export async function saveWhatsNewItem(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can change this." };
  const key = str(fd, "key");
  const ov = await overrides();
  const hidden = new Set(ov.hidden ?? []);
  const op = str(fd, "op");
  if (op === "hide") hidden.add(key); else if (op === "show") hidden.delete(key);
  else {
    const title = str(fd, "title").slice(0, 120), body = str(fd, "body").slice(0, 600);
    ov.text = { ...ov.text, [key]: { ...(title && { title }), ...(body && { body }) } };
  }
  ov.hidden = [...hidden];
  await db.setting.upsert({ where: { key: OVERRIDES_KEY }, update: { value: JSON.stringify(ov) }, create: { key: OVERRIDES_KEY, value: JSON.stringify(ov) } });
  revalidatePath("/help/whats-new");
  return { ok: true, message: op === "hide" ? "Hidden from staff." : op === "show" ? "Shown to staff again." : "Saved." };
}

/** Super Admin: also put this release in everyone's bell (only people with something in it). */
export async function sendWhatsNewBell(fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return;
  const id = str(fd, "id");
  const rel = RELEASES.find((r) => r.id === id);
  if (!rel) return;
  const { disabledFeatures } = await import("@/lib/features");
  const { loadUserById } = await import("@/lib/auth");
  const off = await disabledFeatures();
  const users = await db.user.findMany({ where: { active: true }, select: { id: true } });
  const { notify } = await import("@/lib/notify");
  let n = 0;
  for (const u of users) {
    const su = await loadUserById(u.id).catch(() => null);
    if (!su) continue;
    const mine = (await releasesFor(su, off)).find((r) => r.id === id);
    if (!mine?.items.length) continue;
    await notify(u.id, `New in AMS: ${rel.title}`, { body: mine.items.slice(0, 4).map((i) => `• ${i.title}`).join("\n"), link: "/help/whats-new" }).catch(() => {});
    n++;
  }
  await audit(user.id, "create", "setting", OVERRIDES_KEY, `Sent "What's new ${id}" to ${n} people's bell`);
  revalidatePath("/help/whats-new");
}
