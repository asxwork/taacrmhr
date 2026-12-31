import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { disabledFeatures } from "@/lib/features";
import { sameOrigin } from "@/lib/assistant/same-origin";
import { createActivity } from "@/lib/activity-ops";

type Item = { id: string; leadId: string; type: "note" | "call"; text: string; at: string };

/** Offline mode: notes and call notes written without internet, saved once the phone is back online. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if ((await disabledFeatures()).has("offline-mode")) return NextResponse.json({ error: "Offline mode is off." }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { items?: Item[] } | null;
  const items = (body?.items ?? []).filter((i) => typeof i?.id === "string" && typeof i.leadId === "string" && typeof i.text === "string" && i.text.trim()).slice(0, 100);
  const done: string[] = [], failed: { id: string; error: string }[] = [];
  for (const it of items) {
    const key = `offline:${it.id.slice(0, 60)}`;
    // Sent twice (the reply was lost): saved only once.
    if (await db.auditLog.findFirst({ where: { entity: "offline", entityId: key, userId: user.id }, select: { id: true } })) { done.push(it.id); continue; }
    const when = new Date(it.at);
    const fd = new FormData();
    fd.set("leadId", it.leadId.slice(0, 40));
    fd.set("type", it.type === "call" ? "call" : "note");
    fd.set("body", `${it.text.trim().slice(0, 4000)}${Number.isNaN(+when) ? "" : `\n\n(Written offline at ${when.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })})`}`);
    if (it.type === "call") fd.set("subject", "Call (written offline)");
    const r = await createActivity(user, fd);
    if (r?.error) { failed.push({ id: it.id, error: r.error }); continue; }
    await audit(user.id, "create", "offline", key, "Saved a note written offline");
    done.push(it.id);
  }
  return NextResponse.json({ done, failed });
}
