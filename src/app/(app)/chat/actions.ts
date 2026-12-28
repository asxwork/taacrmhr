"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { directThread } from "@/lib/chat";
import { saveUpload, UPLOAD_ROOT } from "@/lib/files";
import { REACTIONS, syncTeamGroups } from "@/lib/chat";
import { notify } from "@/lib/notify";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { str, type FormState } from "@/lib/utils";
import { disabledFeatures } from "@/lib/features";

async function chatUser() {
  const user = await requireUser();
  if (!can(user, "chat") || user.viewAs) throw new Error("Not allowed");
  return user;
}

/** Sends a message (text and/or one file: photo or PDF up to 10 MB). */
export async function sendMessage(fd: FormData): Promise<{ ok?: true; error?: string }> {
  const user = await chatUser();
  const threadId = str(fd, "threadId");
  const me = await db.chatMember.findFirst({ where: { threadId, userId: user.id }, include: { thread: { include: { members: true } } } });
  if (!me) return { error: "You're not in this conversation." };
  if (me.thread.adminsOnly && !me.isAdmin && !user.isSuperAdmin) return { error: "Only the group admins can post in this announcement channel." };
  const body = String(fd.get("body") ?? "").trim().slice(0, 4000);
  const f = fd.get("file");
  const voice = fd.get("voice");
  let file: string | null = null, fileName: string | null = null, kind: string | null = null;
  if (voice instanceof File && voice.size > 0) {
    // Voice note (recorded in the browser): WebM / Ogg / M4A, up to 5 MB.
    if ((await disabledFeatures()).has("chat-voice")) return { error: "Voice notes are switched off." };
    if (voice.size > 5_000_000) return { error: "Voice note too long (5 MB at most)." };
    const buf = Buffer.from(await voice.arrayBuffer());
    const ext = buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) ? "webm" : buf.subarray(4, 8).toString() === "ftyp" ? "m4a" : buf.subarray(0, 4).toString() === "OggS" ? "ogg" : null;
    if (!ext) return { error: "That recording couldn't be read." };
    const rel = path.posix.join(`chat/${threadId}`, `${Date.now()}-${randomBytes(6).toString("hex")}.${ext}`);
    await mkdir(path.dirname(path.join(UPLOAD_ROOT, rel)), { recursive: true });
    await writeFile(path.join(UPLOAD_ROOT, rel), buf);
    file = rel; fileName = "Voice note"; kind = "voice";
  } else if (f instanceof File && f.size > 0) {
    if ((await disabledFeatures()).has("chat-files")) return { error: "Sending files is switched off." };
    const up = await saveUpload(f, `chat/${threadId}`, { maxBytes: 10_000_000, allowPdf: true });
    if ("error" in up) return { error: up.error };
    file = up.path; fileName = f.name.slice(0, 120);
  }
  if (!body && !file) return { error: "Type a message." };
  const now = new Date();
  const replyToId = str(fd, "replyToId") || null;
  const reply = replyToId ? await db.chatMessage.findFirst({ where: { id: replyToId, threadId } }) : null;
  await db.chatMessage.create({ data: { threadId, userId: user.id, body, file, fileName, kind, replyToId: reply?.id ?? null, createdAt: now } });
  // @mentions: "@Ali" or "@Ali Raza" reaches that member as an urgent notification (even if they muted the chat).
  if (body.includes("@") && me.thread.kind === "group") {
    const people = await db.user.findMany({ where: { id: { in: me.thread.members.map((m) => m.userId).filter((id) => id !== user.id) } }, select: { id: true, name: true } });
    const low = body.toLowerCase();
    const hit = people.filter((p) => low.includes(`@${p.name.toLowerCase()}`) || low.includes(`@${p.name.split(" ")[0]!.toLowerCase()}`));
    const everyone = /@(everyone|all)\b/i.test(body) && (me.isAdmin || user.isSuperAdmin);
    for (const p of everyone ? people : hit) await notify(p.id, `${user.name} mentioned you in ${me.thread.name ?? "a group"}`, { body: body.slice(0, 140), link: `/chat?t=${threadId}`, priority: "urgent", watch: true }).catch(() => {});
  }
  await db.chatThread.update({ where: { id: threadId }, data: { lastMessageAt: now } });
  await db.chatMember.updateMany({ where: { threadId, userId: user.id }, data: { lastReadAt: now } });
  return { ok: true };
}

export async function startDirect(fd: FormData) {
  const user = await chatUser();
  const other = str(fd, "userId");
  if (!other || other === user.id || !(await db.user.findFirst({ where: { id: other, active: true } }))) redirect("/chat");
  redirect(`/chat?t=${await directThread(user.id, other)}`);
}

export async function createGroup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await chatUser();
  if (!can(user, "chat", "create")) return { error: "Your role can't start group chats." };
  if ((await disabledFeatures()).has("chat-groups")) return { error: "Group chats are switched off." };
  const name = str(fd, "name").slice(0, 60);
  const ids = [...new Set(fd.getAll("members").map(String).filter((id) => id && id !== user.id))];
  if (!name) return { error: "Give the group a name." };
  if (!ids.length) return { error: "Add at least one person." };
  const valid = await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true } });
  const t = await db.chatThread.create({ data: { kind: "group", name, adminsOnly: fd.get("adminsOnly") === "on", createdById: user.id, members: { create: [{ userId: user.id, isAdmin: true }, ...valid.map((v) => ({ userId: v.id }))] } } });
  await db.chatMessage.create({ data: { threadId: t.id, userId: user.id, body: `${user.name} created the group “${name}”` } });
  redirect(`/chat?t=${t.id}`);
}

export async function addMembers(_: FormState, fd: FormData): Promise<FormState> {
  const user = await chatUser();
  const threadId = str(fd, "threadId");
  const me = await db.chatMember.findFirst({ where: { threadId, userId: user.id }, include: { thread: true } });
  if (!me || me.thread.kind !== "group") return { error: "Not a group." };
  const ids = fd.getAll("members").map(String).filter(Boolean);
  const valid = await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, name: true } });
  for (const v of valid) await db.chatMember.upsert({ where: { threadId_userId: { threadId, userId: v.id } }, update: {}, create: { threadId, userId: v.id } });
  if (valid.length) await db.chatMessage.create({ data: { threadId, userId: user.id, body: `${user.name} added ${valid.map((v) => v.name).join(", ")}` } });
  return { ok: true, message: "Added." };
}

export async function leaveGroup(fd: FormData) {
  const user = await chatUser();
  const threadId = str(fd, "threadId");
  const me = await db.chatMember.findFirst({ where: { threadId, userId: user.id }, include: { thread: true } });
  if (me?.thread.kind === "group") {
    await db.chatMember.delete({ where: { id: me.id } });
    await db.chatMessage.create({ data: { threadId, userId: user.id, body: `${user.name} left the group` } });
  }
  redirect("/chat");
}

/** Your own message: removed for everyone (shows "Message deleted"). */
export async function deleteMessage(id: string) {
  const user = await chatUser();
  const m = await db.chatMessage.findUnique({ where: { id } });
  if (!m || (m.userId !== user.id && !user.isSuperAdmin)) return { error: "You can only delete your own messages." };
  await db.chatMessage.update({ where: { id }, data: { deletedAt: new Date() } });
  return { ok: true };
}


async function member(threadId: string, userId: string) {
  return db.chatMember.findFirst({ where: { threadId, userId }, include: { thread: true } });
}

/** Emoji reaction on a message: tap again to take it back. */
export async function reactMessage(id: string, emoji: string) {
  const user = await chatUser();
  if (!REACTIONS.includes(emoji)) return;
  const m = await db.chatMessage.findUnique({ where: { id } });
  if (!m || !(await member(m.threadId, user.id))) return;
  const had = await db.chatReaction.findUnique({ where: { messageId_userId_emoji: { messageId: id, userId: user.id, emoji } } });
  if (had) await db.chatReaction.delete({ where: { id: had.id } });
  else await db.chatReaction.create({ data: { messageId: id, userId: user.id, emoji } });
}

/** A poll: question and 2–6 answers; everyone in the chat votes once (they can change their vote). */
export async function createPoll(threadId: string, q: string, options: string[]) {
  const user = await chatUser();
  if ((await disabledFeatures()).has("chat-polls")) return { error: "Polls are switched off." };
  const me = await member(threadId, user.id);
  if (!me) return { error: "Not in this chat." };
  if (me.thread.adminsOnly && !me.isAdmin && !user.isSuperAdmin) return { error: "Only admins post here." };
  const opts = options.map((o) => o.trim().slice(0, 80)).filter(Boolean).slice(0, 6);
  if (q.trim().length < 3 || opts.length < 2) return { error: "Write the question and at least two answers." };
  const now = new Date();
  await db.chatMessage.create({ data: { threadId, userId: user.id, body: q.trim().slice(0, 200), kind: "poll", meta: JSON.stringify({ q: q.trim().slice(0, 200), options: opts }), createdAt: now } });
  await db.chatThread.update({ where: { id: threadId }, data: { lastMessageAt: now } });
  return { ok: true };
}
export async function votePoll(id: string, option: number) {
  const user = await chatUser();
  const m = await db.chatMessage.findUnique({ where: { id } });
  if (!m || m.kind !== "poll" || !(await member(m.threadId, user.id))) return;
  await db.chatVote.upsert({ where: { messageId_userId: { messageId: id, userId: user.id } }, update: { option }, create: { messageId: id, userId: user.id, option } });
}

/** Pin a message at the top of the chat (group admins; anyone in a direct chat). Pin again to unpin. */
export async function pinMessage(id: string) {
  const user = await chatUser();
  const m = await db.chatMessage.findUnique({ where: { id } });
  const me = m ? await member(m.threadId, user.id) : null;
  if (!m || !me) return { error: "Not in this chat." };
  if (me.thread.kind === "group" && !me.isAdmin && !user.isSuperAdmin) return { error: "Only group admins can pin." };
  if (!m.pinnedAt) await db.chatMessage.updateMany({ where: { threadId: m.threadId, pinnedAt: { not: null } }, data: { pinnedAt: null } });
  await db.chatMessage.update({ where: { id }, data: { pinnedAt: m.pinnedAt ? null : new Date() } });
  return { ok: true };
}

/** Forward a message (text / file) to another of my chats. */
export async function forwardMessage(id: string, toThreadId: string) {
  const user = await chatUser();
  const m = await db.chatMessage.findUnique({ where: { id } });
  if (!m || m.deletedAt || !(await member(m.threadId, user.id))) return { error: "Message not found." };
  const to = await member(toThreadId, user.id);
  if (!to) return { error: "Choose one of your chats." };
  if (to.thread.adminsOnly && !to.isAdmin && !user.isSuperAdmin) return { error: "Only admins post in that channel." };
  const from = await db.user.findUnique({ where: { id: m.userId }, select: { name: true } });
  const now = new Date();
  await db.chatMessage.create({ data: { threadId: toThreadId, userId: user.id, body: m.body, file: m.file, fileName: m.fileName, kind: m.kind === "voice" ? "voice" : "forward", meta: JSON.stringify({ fwd: from?.name ?? "a colleague" }), createdAt: now } });
  await db.chatThread.update({ where: { id: toThreadId }, data: { lastMessageAt: now } });
  return { ok: true };
}

/** Message → task in Tasks & calendar (for me), due when picked (default tomorrow 11:00). */
export async function messageToTask(id: string, due: string) {
  const user = await chatUser();
  const m = await db.chatMessage.findUnique({ where: { id } });
  if (!m || !(await member(m.threadId, user.id))) return { error: "Message not found." };
  const from = await db.user.findUnique({ where: { id: m.userId }, select: { name: true } });
  const dueAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(due) ? new Date(`${due}:00+05:00`) : new Date(new Date(Date.now() + 5 * 3_600_000 + 86_400_000).toISOString().slice(0, 10) + "T11:00:00+05:00");
  await db.activity.create({ data: { type: "task", subject: (m.body || m.fileName || "Follow up").slice(0, 180), body: `From Messenger (${from?.name ?? "a colleague"}): /chat?t=${m.threadId}`, dueAt, ownerId: user.id, createdById: user.id, branchId: user.branchId ?? null } });
  return { ok: true, message: "Added to your tasks." };
}

/** Mute or pin a chat for me. */
export async function setChatFlag(threadId: string, flag: "muted" | "pinned") {
  const user = await chatUser();
  const me = await member(threadId, user.id);
  if (!me) return;
  await db.chatMember.update({ where: { id: me.id }, data: flag === "muted" ? { muted: !me.muted } : { pinned: !me.pinned } });
  revalidatePath("/chat");
}

/** Group admins: rename, picture, announcement-only, remove people, make admin. */
export async function manageGroup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await chatUser();
  const threadId = str(fd, "threadId");
  const me = await member(threadId, user.id);
  if (!me || me.thread.kind !== "group") return { error: "Not a group." };
  if (!me.isAdmin && !user.isSuperAdmin) return { error: "Only group admins can change the group." };
  const op = str(fd, "op");
  if (op === "remove" || op === "admin") {
    const target = await db.chatMember.findFirst({ where: { threadId, userId: str(fd, "userId") } });
    if (!target) return { error: "Not in the group." };
    const who = await db.user.findUnique({ where: { id: target.userId }, select: { name: true } });
    if (op === "remove") { await db.chatMember.delete({ where: { id: target.id } }); await db.chatMessage.create({ data: { threadId, userId: user.id, body: `${user.name} removed ${who?.name ?? "someone"}` } }); }
    else await db.chatMember.update({ where: { id: target.id }, data: { isAdmin: !target.isAdmin } });
    revalidatePath("/chat");
    return { ok: true, message: "Done." };
  }
  const name = str(fd, "name").slice(0, 60);
  const data: { name?: string; adminsOnly: boolean; photo?: string } = { adminsOnly: fd.get("adminsOnly") === "on" };
  if (name && name !== me.thread.name) data.name = name;
  const pic = fd.get("photo");
  if (pic instanceof File && pic.size > 0) { const up = await saveUpload(pic, `chat/${threadId}`, { maxBytes: 3_000_000 }); if ("error" in up) return { error: up.error }; data.photo = up.path; }
  await db.chatThread.update({ where: { id: threadId }, data });
  if (data.name) await db.chatMessage.create({ data: { threadId, userId: user.id, body: `${user.name} renamed the group to “${data.name}”` } });
  revalidatePath("/chat");
  return { ok: true, message: "Group saved." };
}

/** Admins: make / refresh the team groups (company, each department, each branch) from HR. */
export async function syncTeams() {
  const user = await chatUser();
  if (!user.isSuperAdmin && !can(user, "settings.company", "edit")) return { error: "Only admins can set up team groups." };
  const r = await syncTeamGroups(user.id);
  revalidatePath("/chat");
  return { ok: true, message: `Team groups: ${r.made} new, ${r.added} people added, ${r.removed} taken out.` };
}

/** Search my chats for a word. */
export async function searchChats(q: string) {
  const user = await chatUser();
  const term = q.trim();
  if (term.length < 2) return [];
  const mine = await db.chatMember.findMany({ where: { userId: user.id }, select: { threadId: true } });
  const hits = await db.chatMessage.findMany({ where: { threadId: { in: mine.map((m) => m.threadId) }, deletedAt: null, body: { contains: term } }, orderBy: { createdAt: "desc" }, take: 30, include: { thread: { select: { name: true, kind: true } } } });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(hits.map((h) => h.userId))] } }, select: { id: true, name: true } });
  return hits.map((h) => ({ threadId: h.threadId, chat: h.thread.kind === "group" ? h.thread.name ?? "Group" : users.find((u) => u.id === h.userId)?.name ?? "Chat", name: users.find((u) => u.id === h.userId)?.name ?? "", body: h.body.slice(0, 140), at: h.createdAt.toISOString() }));
}
