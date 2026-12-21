"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission, scopeMatcher, scopeWhere } from "@/lib/permissions";
import { phoneKey } from "@/lib/crm-shared";
import { notify } from "@/lib/notify";
import type { FormState } from "@/lib/utils";

/**
 * Log a site visit for: one of my leads, a colleague's client (covering for e.g. Saima), or a client who isn't in AMS.
 * A phone that matches a lead links the visit to it (and to its agent when it's someone else's), so nothing is
 * counted twice and the lead's timeline shows the visit. ownerId = who went; onBehalfOfId = whose client it is.
 */
export async function logVisit(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.visits", "create");
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const forWho = s("for");
  const place = s("place").slice(0, 160), notes = s("notes").slice(0, 2000);
  const done = s("when") !== "later";
  const due = done ? new Date() : s("dueAt") ? new Date(s("dueAt")) : null;
  if (!done && (!due || Number.isNaN(due.getTime()))) return { error: "Pick the date and time of the visit." };
  let leadId: string | null = null, onBehalfOfId: string | null = null;
  let clientName = s("clientName").slice(0, 120) || null, clientPhone = s("clientPhone").slice(0, 30) || null;
  let note = "";
  // Who goes: me, or another agent I'm booking it for (they get it in their visits and a notification).
  let goer = { id: user.id, name: user.name, branchId: user.branchId ?? null };
  if (s("agentId") && s("agentId") !== user.id) {
    const a = await db.user.findFirst({ where: { id: s("agentId"), active: true }, select: { id: true, name: true, branchId: true } });
    if (!a) return { error: "Pick the agent who will do the visit." };
    goer = a;
  }
  // Where to meet: an address / landmark and (optional) a map pin — from "Use my location" or a pasted Google Maps link.
  const meetPlace = s("meetPlace").slice(0, 200) || null;
  let meetLat = Number(s("meetLat")), meetLng = Number(s("meetLng"));
  const link = s("meetLink");
  if (link && !(meetLat && meetLng)) {
    const m = link.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ?? link.match(/[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ?? link.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/);
    if (m) { meetLat = Number(m[1]); meetLng = Number(m[2]); }
  }
  const pinOk = Number.isFinite(meetLat) && Number.isFinite(meetLng) && meetLat !== 0 && Math.abs(meetLat) <= 90 && Math.abs(meetLng) <= 180;
  const clientEmail = s("clientEmail").slice(0, 120) || null, clientNote = s("clientNote").slice(0, 2000) || null;

  if (forWho === "lead") {
    const id = s("leadId");
    const scope = await scopeWhere(user, "crm.leads");
    const lead = id && scope ? await db.lead.findFirst({ where: { id, ...scope }, select: { id: true } }) : null;
    if (!lead) return { error: "Pick one of your leads." };
    leadId = lead.id; clientName = clientPhone = null;
  } else if (forWho === "colleague" || forWho === "client") {
    if (forWho === "colleague") {
      const c = await db.user.findFirst({ where: { id: s("colleagueId"), active: true }, select: { id: true } });
      if (!c) return { error: "Pick the colleague you went for." };
      if (c.id === user.id) return { error: "That's you — choose “One of my leads” instead." };
      onBehalfOfId = c.id;
    }
    if (forWho === "client" && !clientName && !clientPhone) return { error: "Enter the client's name or phone." };
    // Already a lead? Link the visit to it, and to its agent if it's someone else's client.
    const key = phoneKey(clientPhone);
    const match = key ? await db.lead.findFirst({ where: { phoneKey: key }, select: { id: true, name: true, ownerId: true, owner: { select: { name: true } } }, orderBy: { createdAt: "desc" } }) : null;
    if (match) {
      leadId = match.id;
      if (match.ownerId && match.ownerId !== user.id) onBehalfOfId = match.ownerId;
      note = ` This number is already a lead (${match.name}${match.owner && match.ownerId !== user.id ? `, ${match.owner.name}'s` : ""}) — the visit is on that lead.`;
    }
  } else return { error: "Choose who the visit is for." };

  const who = clientName ?? (leadId ? (await db.lead.findUnique({ where: { id: leadId }, select: { name: true } }))?.name : null) ?? "client";
  await db.activity.create({ data: {
    type: "visit", subject: `Site visit${place ? ` · ${place}` : ""}${who ? ` with ${who}` : ""}`.slice(0, 190), body: notes || null,
    dueAt: due, doneAt: done ? due : null, leadId, onBehalfOfId, clientName, clientPhone, clientEmail, clientNote,
    meetPlace: meetPlace ?? (pinOk ? "Pinned location" : null), meetLat: pinOk ? meetLat : null, meetLng: pinOk ? meetLng : null,
    ownerId: goer.id, createdById: user.id, branchId: goer.branchId,
  } });
  if (leadId && done) await db.lead.update({ where: { id: leadId }, data: { lastActivityAt: new Date() } });
  if (goer.id !== user.id) await notify(goer.id, `${user.name} booked a site visit for you`, { body: `${who}${place ? ` · ${place}` : ""}${due ? ` · ${due.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}${meetPlace ? ` · meet at ${meetPlace}` : ""}`, link: "/crm/visits", watch: true });
  if (onBehalfOfId && onBehalfOfId !== goer.id) await notify(onBehalfOfId, `${user.name} ${done ? "did" : "will do"} a site visit for you`, { body: `${who}${place ? ` · ${place}` : ""}`, link: leadId ? `/crm/leads/${leadId}` : "/crm/visits", watch: true });
  revalidatePath("/crm/visits");
  return { ok: true, message: `Visit saved${goer.id !== user.id ? ` for ${goer.name} (they've been told)` : ""}.${note}${!leadId && forWho === "client" ? " Not in AMS yet — use “Add as lead” on the visit." : ""}`};
}

/** Agent at the site: saves the phone's location on the visit and marks it done. */
export async function checkInVisit(activityId: string, lat: number, lng: number, acc: number | null): Promise<FormState> {
  const user = await requirePermission("crm.visits", "create");
  if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { error: "Couldn't read your location." };
  const a = await db.activity.findUnique({ where: { id: activityId }, select: { id: true, type: true, ownerId: true, branchId: true, leadId: true, checkInAt: true } });
  if (!a || a.type !== "visit" || !(await scopeMatcher(user, "crm.visits", "create"))(a)) return { error: "You can't check in to this visit." };
  if (a.checkInAt) return { error: "Already checked in." };
  const now = new Date();
  await db.activity.update({ where: { id: a.id }, data: { checkInAt: now, checkInLat: lat, checkInLng: lng, checkInAcc: acc, doneAt: now } });
  if (a.leadId) await db.lead.update({ where: { id: a.leadId }, data: { lastActivityAt: now } });
  revalidatePath("/crm/visits");
  return { ok: true, message: "Checked in." };
}
