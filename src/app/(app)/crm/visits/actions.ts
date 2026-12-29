"use server";

import { siteVisitSource } from "@/lib/site-visit-source";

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
  // A visit done just now: the person saving it must share where they are (their phone's location).
  const myLat = Number(s("myLat")), myLng = Number(s("myLng")), myAcc = Number(s("myAcc")) || null;
  const iAmThere = Number.isFinite(myLat) && Number.isFinite(myLng) && myLat !== 0 && Math.abs(myLat) <= 90 && Math.abs(myLng) <= 180;
  if (done && !iAmThere) return { error: "Tap “Share my current location” — every site visit needs your current location." };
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

  if (forWho === "simple") {
    // Each person logs their own visit: name (phone optional), remarks, address, location.
    if (!clientName) return { error: "Enter the client's name." };
    if (clientPhone && (phoneKey(clientPhone) ?? "").length < 7) return { error: "That phone number looks too short — fix it or leave it empty." };
    // "Nazia's client" in the remarks → the visit is linked to Nazia (full name first, then a first name only one person has).
    const t = ` ${notes.toLowerCase().replace(/[^a-z\s]/g, " ")} `;
    const people = await db.user.findMany({ where: { active: true, id: { not: user.id } }, select: { id: true, name: true } });
    const full = people.filter((c) => c.name.length > 2 && t.includes(` ${c.name.toLowerCase().replace(/[^a-z\s]/g, " ").trim()} `));
    const first = people.filter((c) => { const f = c.name.split(/\s+/)[0]!.toLowerCase(); return f.length > 2 && t.includes(` ${f} `); });
    const named = full.length === 1 ? full[0] : first.length === 1 ? first[0] : null;
    if (named) { onBehalfOfId = named.id; note = ` Linked to ${named.name} (named in the remarks) — they've been told.`; }
    const key = clientPhone ? phoneKey(clientPhone) : null;
    const isBroker = fd.get("isBroker") === "on";
    // Already a lead with this number (main or another of its numbers)? No new lead: the visit goes on it and the lead
    // is brought up to date (Site visit source if it had none, broker tick, latest activity).
    const match = key ? await db.lead.findFirst({ where: { OR: [{ phoneKey: key }, { phones: { contains: key.slice(-10) } }] }, select: { id: true, name: true, ownerId: true, sourceId: true, location: true, owner: { select: { name: true } } }, orderBy: { createdAt: "desc" } }) : null;
    if (match) {
      leadId = match.id;
      if (match.ownerId && match.ownerId !== user.id) onBehalfOfId = match.ownerId;
      const sameAgent = match.ownerId === (onBehalfOfId ?? user.id);
      await db.lead.update({ where: { id: match.id }, data: {
        lastActivityAt: new Date(),
        ...(!match.sourceId && { sourceId: await siteVisitSource() }),
        ...(!match.location && place && { location: place }),
        ...(isBroker && { isBroker: true }),
      } });
      const { logSystem } = await import("@/lib/crm");
      await logSystem({ leadId: match.id }, `Site visit logged by ${user.name}${place ? ` at ${place}` : ""}${isBroker ? " · marked as broker" : ""}`, user.id);
      note += ` This number is already a lead (${match.name}${match.owner && !sameAgent ? `, ${match.owner.name}'s` : ""}): the visit is on that lead and it was updated, no new lead made.`;
    } else if (key) {
      const owner = onBehalfOfId ?? user.id;
      const status = await db.leadStatus.findFirst({ where: { kind: "open", active: true }, orderBy: { sortOrder: "asc" }, select: { id: true } });
      const { nextNumber } = await import("@/lib/sequence");
      const { ownerBranch, logSystem } = await import("@/lib/crm");
      const lead = await db.lead.create({ data: {
        name: clientName, phone: clientPhone!, phoneKey: key, phones: JSON.stringify([{ type: "Mobile", value: clientPhone }]), isBroker,
        location: place || null, sourceId: await siteVisitSource(), sourceInfo: "Site visit", ownerId: owner, branchId: await ownerBranch(owner),
        statusId: status!.id, number: await nextNumber("lead"), createdById: user.id,
      } });
      await logSystem({ leadId: lead.id }, `Lead created from a site visit by ${user.name}`, user.id);
      leadId = lead.id;
      note += ` ${clientName} is now a lead too.`;
    }
  } else if (forWho === "lead") {
    const id = s("leadId");
    const scope = await scopeWhere(user, "crm.leads");
    const lead = id && scope ? await db.lead.findFirst({ where: { id, ...scope }, select: { id: true } }) : null;
    if (!lead) return { error: "Pick one of your leads." };
    leadId = lead.id; clientName = clientPhone = null;
  } else if (forWho === "colleague" && !clientName && !clientPhone) {
    // A colleague's client: their name and number can be left out — the colleague is asked to fill them in.
    const c = await db.user.findFirst({ where: { id: s("colleagueId"), active: true }, select: { id: true } });
    if (!c) return { error: "Pick whose client it is." };
    if (c.id === user.id) return { error: "That's you — pick one of your leads or enter the client's details." };
    onBehalfOfId = c.id;
    note = " Their agent has been asked to fill in the client's details.";
  } else if (forWho === "colleague" || forWho === "client") {
    // Your own client: pick one of your leads, or enter name and phone (a new number becomes a lead below).
    if (!clientName || !clientPhone || (phoneKey(clientPhone) ?? "").length < 7) return { error: forWho === "colleague" ? "Enter the client's name and phone number, or leave both empty for their agent to fill in." : "Your own client: pick one of your leads, or enter the client's name and phone number." };
    if (forWho === "colleague") {
      const c = await db.user.findFirst({ where: { id: s("colleagueId"), active: true }, select: { id: true } });
      if (!c) return { error: "Pick the colleague you went for." };
      if (c.id === user.id) return { error: "That's you — choose “One of my leads” instead." };
      onBehalfOfId = c.id;
    }
    // Already a lead? Link the visit to it, and to its agent if it's someone else's client.
    const key = phoneKey(clientPhone);
    const match = key ? await db.lead.findFirst({ where: { phoneKey: key }, select: { id: true, name: true, ownerId: true, owner: { select: { name: true } } }, orderBy: { createdAt: "desc" } }) : null;
    if (match) {
      leadId = match.id;
      if (match.ownerId && match.ownerId !== user.id) onBehalfOfId = match.ownerId;
      note = ` This number is already a lead (${match.name}${match.owner && match.ownerId !== user.id ? `, ${match.owner.name}'s` : ""}) — the visit is on that lead.`;
    } else {
      // A new number: the client becomes a lead (owned by whose client it is), with this visit on it.
      const owner = onBehalfOfId ?? user.id;
      const status = await db.leadStatus.findFirst({ where: { kind: "open", active: true }, orderBy: { sortOrder: "asc" }, select: { id: true } });
      const { nextNumber } = await import("@/lib/sequence");
      const { ownerBranch, logSystem } = await import("@/lib/crm");
      const lead = await db.lead.create({ data: {
        name: clientName, phone: clientPhone, phoneKey: key, phones: JSON.stringify([{ type: "Mobile", value: clientPhone }]), email: clientEmail, notes: clientNote,
        location: place || null, sourceId: await siteVisitSource(), sourceInfo: "Site visit", ownerId: owner, branchId: await ownerBranch(owner),
        statusId: status!.id, number: await nextNumber("lead"), createdById: user.id,
      } });
      await logSystem({ leadId: lead.id }, `Lead created from a site visit by ${user.name}`, user.id);
      leadId = lead.id;
      note = ` ${clientName} is now a lead too.`;
    }
  } else return { error: "Choose who the visit is for." };

  const who = clientName ?? (leadId ? (await db.lead.findUnique({ where: { id: leadId }, select: { name: true } }))?.name : null) ?? "client";
  const visit = await db.activity.create({ data: {
    type: "visit", subject: `Site visit${place ? ` · ${place}` : ""}${who ? ` with ${who}` : ""}`.slice(0, 190), body: notes || null,
    dueAt: due, doneAt: done ? due : null, leadId, onBehalfOfId, clientName, clientPhone, clientEmail, clientNote,
    meetPlace: meetPlace ?? (pinOk ? "Pinned location" : null), meetLat: pinOk ? meetLat : null, meetLng: pinOk ? meetLng : null,
    ownerId: goer.id, createdById: user.id, branchId: goer.branchId,
    // Done now and I'm the one who went: my location is the visit's check-in.
    ...(done && iAmThere && goer.id === user.id ? { checkInAt: due, checkInLat: myLat, checkInLng: myLng, checkInAcc: myAcc } : {}),
  } });
  if (leadId && done) await db.lead.update({ where: { id: leadId }, data: { lastActivityAt: new Date() } });
  // Going together: each colleague is asked to confirm (they see it in Site visits and get a notification).
  const companions = [...new Set(fd.getAll("companionIds").map(String))].filter((id) => id && id !== goer.id).slice(0, 10);
  if (companions.length) {
    const ok = await db.user.findMany({ where: { id: { in: companions }, active: true }, select: { id: true } });
    for (const c of ok) {
      const me = c.id === user.id;
      await db.visitCompanion.create({ data: { activityId: visit.id, userId: c.id, status: me ? "confirmed" : "pending", respondedAt: me ? new Date() : null, ...(me && done && iAmThere ? { checkInAt: due, checkInLat: myLat, checkInLng: myLng, checkInAcc: myAcc } : {}) } });
      if (c.id !== user.id) await notify(c.id, `${user.name} added you to a site visit — are you going?`, { body: `${who}${place ? ` · ${place}` : ""}${due ? ` · ${due.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}. Open Site visits to confirm.`, link: "/crm/visits?confirm=1", watch: true });
    }
  }
  if (goer.id !== user.id) await notify(goer.id, `${user.name} booked a site visit for you`, { body: `${who}${place ? ` · ${place}` : ""}${due ? ` · ${due.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}${meetPlace ? ` · meet at ${meetPlace}` : ""}`, link: "/crm/visits", watch: true });
  if (onBehalfOfId && onBehalfOfId !== goer.id) await notify(onBehalfOfId, `${user.name} ${done ? "did" : "will do"} a site visit for your client${!leadId && !clientName ? " — please fill in the client's details" : ""}`, { body: `${who}${place ? ` · ${place}` : ""}`, link: leadId ? `/crm/leads/${leadId}` : `/crm/visits?edit=${visit.id}`, watch: true });
  revalidatePath("/crm/visits");
  return { ok: true, message: `Visit saved${goer.id !== user.id ? ` for ${goer.name} (they've been told)` : ""}.${note}`};
}

/** Agent at the site: saves the phone's location on the visit and marks it done. */
export async function checkInVisit(activityId: string, lat: number, lng: number, acc: number | null): Promise<FormState> {
  const user = await requirePermission("crm.visits", "create");
  if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { error: "Couldn't read your location." };
  const a = await db.activity.findUnique({ where: { id: activityId }, select: { id: true, type: true, ownerId: true, branchId: true, leadId: true, checkInAt: true } });
  const goingToo = a ? !!(await db.visitCompanion.findFirst({ where: { activityId: a.id, userId: user.id, status: { not: "declined" } }, select: { id: true } })) : false;
  if (!a || a.type !== "visit" || !(goingToo || (await scopeMatcher(user, "crm.visits", "create"))(a))) return { error: "You can't check in to this visit." };
  const now = new Date();
  // A colleague on the visit (asked or confirmed): their own check-in, which also confirms they went.
  const comp = await db.visitCompanion.findFirst({ where: { activityId: a.id, userId: user.id, status: { not: "declined" } } });
  if (comp && a.ownerId !== user.id) {
    if (comp.checkInAt) return { error: "Already checked in." };
    await db.visitCompanion.update({ where: { id: comp.id }, data: { status: "confirmed", respondedAt: comp.respondedAt ?? now, checkInAt: now, checkInLat: lat, checkInLng: lng, checkInAcc: acc } });
    revalidatePath("/crm/visits");
    return { ok: true, message: "Checked in." };
  }
  if (a.checkInAt) return { error: "Already checked in." };
  await db.activity.update({ where: { id: a.id }, data: { checkInAt: now, checkInLat: lat, checkInLng: lng, checkInAcc: acc, doneAt: now } });
  if (a.leadId) await db.lead.update({ where: { id: a.leadId }, data: { lastActivityAt: now } });
  revalidatePath("/crm/visits");
  return { ok: true, message: "Checked in." };
}

/** Who may change a visit: its agent, the person who booked it, or anyone whose access covers it. */
async function editableVisit(id: string) {
  const user = await requirePermission("crm.visits", "edit").catch(async () => requirePermission("crm.visits", "create"));
  const a = await db.activity.findUnique({ where: { id }, select: { id: true, type: true, ownerId: true, createdById: true, onBehalfOfId: true, branchId: true, leadId: true, subject: true } });
  if (!a || a.type !== "visit") return { user, a: null };
  const ok = user.isSuperAdmin || a.ownerId === user.id || a.createdById === user.id || a.onBehalfOfId === user.id || (await scopeMatcher(user, "crm.visits", "edit").catch(() => () => false))(a);
  return { user, a: ok ? a : null };
}

/** Edit a site visit: when, client, meeting point, notes, who does it. */
export async function updateVisit(_: FormState, fd: FormData): Promise<FormState> {
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const { user, a } = await editableVisit(s("id"));
  if (!a) return { error: "You can't edit this visit." };
  const due = s("dueAt") ? new Date(s("dueAt")) : null;
  if (due && Number.isNaN(+due)) return { error: "Pick a valid date and time." };
  let ownerId = a.ownerId;
  if (s("agentId") && s("agentId") !== a.ownerId) {
    const ag = await db.user.findFirst({ where: { id: s("agentId"), active: true }, select: { id: true, name: true } });
    if (!ag) return { error: "Pick the agent." };
    ownerId = ag.id;
    if (ag.id !== user.id) await notify(ag.id, `${user.name} gave you a site visit`, { body: s("clientName") || a.subject, link: "/crm/visits", watch: true });
  }
  const place = s("place").slice(0, 160), client = s("clientName").slice(0, 120);
  let meetLat: number | null | undefined, meetLng: number | null | undefined;
  const link = s("meetLink");
  if (link) {
    const m = link.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ?? link.match(/[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ?? link.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/);
    if (m) { meetLat = Number(m[1]); meetLng = Number(m[2]); }
  }
  // Client's phone filled in later (e.g. by the agent whose client it is): an existing lead gets the visit.
  const newPhone = s("clientPhone").slice(0, 30);
  let linkLead: string | null = null;
  if (newPhone && !a.leadId) {
    const key = phoneKey(newPhone);
    if (!key || key.length < 7) return { error: "Enter a valid phone number." };
    linkLead = (await db.lead.findFirst({ where: { phoneKey: key }, select: { id: true }, orderBy: { createdAt: "desc" } }))?.id ?? null;
  }
  await db.activity.update({ where: { id: a.id }, data: {
    ...(due && { dueAt: due }), ownerId,
    ...(newPhone && !a.leadId ? { clientPhone: newPhone, ...(linkLead ? { leadId: linkLead } : {}) } : {}),
    ...(fd.has("clientName") && !a.leadId && { clientName: client || null }),
    subject: `Site visit${place ? ` · ${place}` : ""}${client || a.subject.includes(" with ") ? ` with ${client || a.subject.replace(/^.* with /, "")}` : ""}`.slice(0, 190),
    meetPlace: s("meetPlace").slice(0, 200) || null, ...(meetLat != null && { meetLat, meetLng }),
    clientNote: s("clientNote").slice(0, 2000) || null, body: s("notes").slice(0, 2000) || null,
  } });
  revalidatePath("/crm/visits");
  return { ok: true, message: "Visit updated." };
}

/** Super Admin: archive (hide from lists and reports) or bring back; or delete for good (a copy goes to the Recycle bin). */
export async function visitAdmin(fd: FormData) {
  const user = await requirePermission("crm.visits");
  if (!user.isSuperAdmin) return;
  const id = String(fd.get("id") ?? ""), op = String(fd.get("op") ?? "");
  const a = await db.activity.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!a || a.type !== "visit") return;
  if (op === "archive") await db.activity.update({ where: { id }, data: { archivedAt: new Date() } });
  else if (op === "restore") await db.activity.update({ where: { id }, data: { archivedAt: null } });
  else if (op === "delete") await db.activity.delete({ where: { id } });
  revalidatePath("/crm/visits");
}

/** A colleague added to a visit: yes, I'm going / no, I'm not. */
export async function answerVisitCompanion(fd: FormData) {
  const user = await requirePermission("crm.visits");
  const c = await db.visitCompanion.findFirst({ where: { activityId: String(fd.get("activityId") ?? ""), userId: user.id }, include: { activity: { select: { ownerId: true, subject: true } } } });
  if (!c) return;
  const yes = fd.get("answer") === "yes";
  await db.visitCompanion.update({ where: { id: c.id }, data: { status: yes ? "confirmed" : "declined", respondedAt: new Date() } });
  if (c.activity.ownerId && c.activity.ownerId !== user.id) await notify(c.activity.ownerId, `${user.name} ${yes ? "confirmed they're going" : "isn't going"} on your site visit`, { body: c.activity.subject, link: "/crm/visits" }).catch(() => {});
  revalidatePath("/crm/visits");
}

