"use server";

import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { notify } from "@/lib/notify";
import { audit } from "@/lib/audit";
import type { FormState } from "@/lib/utils";

/**
 * Reports → Actions → Send email: emails a report's link (with the filters on it) to colleagues, with an optional note.
 * They open it in AMS, where their own access decides what they see.
 */
export async function emailReport(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const title = String(fd.get("title") ?? "Report").slice(0, 200);
  const link = String(fd.get("link") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  const ids = [...new Set(String(fd.get("recipients") ?? "").split(",").filter(Boolean))];
  if (!link.startsWith("/") || link.startsWith("//")) return { error: "This report can't be emailed." };
  if (!ids.length) return { error: "Pick at least one person." };
  const users = await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true } });
  const body = `${user.name} sent you this report.${note ? `\n\n${note}` : ""}`;
  for (const u of users) await notify(u.id, `${title} (from ${user.name})`, { body, link, email: true, watch: true }).catch(() => {});
  await audit(user.id, "send", "report", null, `Emailed "${title}" to ${users.length} people`);
  return { ok: true, message: `Sent to ${users.length} ${users.length === 1 ? "person" : "people"}.` };
}
