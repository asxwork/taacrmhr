// Messenger: direct and group conversations between staff. Polled by the page (no live socket needed on shared hosting).
import { db } from "./db";
import { fileUrl } from "./files";

export const CHAT_PAGE = 50;
export const REACTIONS = ["👍", "❤️", "✅", "😂", "🙏", "🔥"];
const ONLINE_MS = 5 * 60_000;

/** Total unread messages for the sidebar badge (muted chats left out). */
export async function chatUnread(userId: string) {
  const mine = await db.chatMember.findMany({ where: { userId, muted: false }, select: { threadId: true, lastReadAt: true } });
  if (!mine.length) return 0;
  const counts = await Promise.all(mine.map((m) => db.chatMessage.count({ where: { threadId: m.threadId, createdAt: { gt: m.lastReadAt }, userId: { not: userId }, deletedAt: null } })));
  return counts.reduce((s, n) => s + n, 0);
}

export type ThreadRow = { id: string; kind: string; title: string; photo: string | null; members: number; last: string; lastAt: string; unread: number; online?: boolean; muted?: boolean; pinned?: boolean; channel?: boolean; team?: boolean };

const preview = (m: { body: string; fileName: string | null; kind: string | null; deletedAt: Date | null; meta: string | null }) => {
  if (m.deletedAt) return "Message deleted";
  if (m.kind === "voice") return "🎤 Voice note";
  if (m.kind === "poll") { try { return `📊 ${(JSON.parse(m.meta ?? "{}") as { q?: string }).q ?? "Poll"}`; } catch { return "📊 Poll"; } }
  return m.body || (m.fileName ? `📎 ${m.fileName}` : "");
};

/** My conversations, pinned first then newest, with the last message and unread count. */
export async function myThreads(userId: string): Promise<ThreadRow[]> {
  const rows = await db.chatMember.findMany({
    where: { userId },
    include: { thread: { include: { members: true, messages: { orderBy: { createdAt: "desc" }, take: 1 } } } },
    orderBy: { thread: { lastMessageAt: "desc" } },
    take: 200,
  });
  const otherIds = [...new Set(rows.flatMap((r) => r.thread.members.map((m) => m.userId)).filter((id) => id !== userId))];
  const users = await db.user.findMany({ where: { id: { in: [...otherIds, ...rows.map((r) => r.thread.messages[0]?.userId).filter((x): x is string => !!x)] } }, select: { id: true, name: true, lastSeenAt: true, employee: { select: { photo: true } } } });
  const u = (id: string) => users.find((x) => x.id === id);
  const list = await Promise.all(rows.map(async (r) => {
    const t = r.thread;
    const other = t.kind === "direct" ? u(t.members.find((m) => m.userId !== userId)?.userId ?? "") : undefined;
    const last = t.messages[0];
    const unread = await db.chatMessage.count({ where: { threadId: t.id, createdAt: { gt: r.lastReadAt }, userId: { not: userId }, deletedAt: null } });
    const who = last && last.userId !== userId && t.kind === "group" ? `${u(last.userId)?.name.split(" ")[0] ?? ""}: ` : last?.userId === userId ? "You: " : "";
    return {
      id: t.id, kind: t.kind,
      title: t.kind === "group" ? t.name ?? "Group" : other?.name ?? "Former colleague",
      photo: t.kind === "group" ? (t.photo ? fileUrl(t.photo, 160) : null) : other?.employee?.photo ? fileUrl(other.employee.photo, 160) : null,
      members: t.members.length,
      last: last ? `${who}${preview(last)}`.slice(0, 90) : "No messages yet",
      lastAt: (last?.createdAt ?? t.createdAt).toISOString(),
      unread,
      online: !!other?.lastSeenAt && Date.now() - +other.lastSeenAt < ONLINE_MS,
      muted: r.muted, pinned: r.pinned, channel: t.adminsOnly, team: !!t.autoKey,
    };
  }));
  return list.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
}

export type MessageRow = {
  id: string; userId: string; name: string; body: string; file: string | null; fileName: string | null; image: boolean; audio: boolean; at: string; edited: boolean; deleted: boolean;
  kind: string; reply: { id: string; name: string; text: string } | null; reactions: { emoji: string; n: number; mine: boolean; who: string }[];
  poll: { q: string; options: { text: string; n: number }[]; mine: number | null; total: number } | null; pinned: boolean; fwd: string | null;
};

/** Messages of a conversation the user is in (newest page, or those after a time). Marks it read. */
export async function threadMessages(userId: string, threadId: string, after?: Date, before?: Date) {
  const member = await db.chatMember.findFirst({ where: { threadId, userId } });
  if (!member) return null;
  const msgs = await db.chatMessage.findMany({
    where: { threadId, ...(after ? { OR: [{ createdAt: { gt: after } }, { editedAt: { gt: after } }, { deletedAt: { gt: after } }] } : {}), ...(before ? { createdAt: { lt: before } } : {}) },
    orderBy: { createdAt: "desc" }, take: CHAT_PAGE,
  });
  msgs.reverse();
  // After a poll: reactions / votes / pins change without a new message, so the last 50 are refreshed with them.
  const ids = msgs.map((m) => m.id);
  const [reactions, votes, replies, pinned] = await Promise.all([
    db.chatReaction.findMany({ where: { messageId: { in: ids } } }),
    db.chatVote.findMany({ where: { messageId: { in: msgs.filter((m) => m.kind === "poll").map((m) => m.id) } } }),
    db.chatMessage.findMany({ where: { id: { in: msgs.map((m) => m.replyToId).filter((x): x is string => !!x) } } }),
    db.chatMessage.findFirst({ where: { threadId, pinnedAt: { not: null }, deletedAt: null }, orderBy: { pinnedAt: "desc" } }),
  ]);
  const users = await db.user.findMany({ where: { id: { in: [...new Set([...msgs.map((m) => m.userId), ...replies.map((m) => m.userId), ...reactions.map((r) => r.userId), ...(pinned ? [pinned.userId] : [])])] } }, select: { id: true, name: true } });
  const nameOf = (id: string) => users.find((x) => x.id === id)?.name ?? "Former colleague";
  await db.chatMember.update({ where: { id: member.id }, data: { lastReadAt: new Date() } });
  // Others' read times: "Seen" (direct) or "Seen by …" (group) under my last message.
  const others = await db.chatMember.findMany({ where: { threadId, userId: { not: userId } }, select: { userId: true, lastReadAt: true } });
  const seenAt = others.length ? new Date(Math.min(...others.map((o) => +o.lastReadAt))).toISOString() : null;
  const otherNames = await db.user.findMany({ where: { id: { in: others.map((o) => o.userId) } }, select: { id: true, name: true } });
  const readers = others.map((o) => ({ name: otherNames.find((x) => x.id === o.userId)?.name ?? "", at: o.lastReadAt.toISOString() }));
  const row = (m: (typeof msgs)[number]): MessageRow => {
    const rx = reactions.filter((r) => r.messageId === m.id);
    let poll: MessageRow["poll"] = null, fwd: string | null = null;
    try {
      const meta = m.meta ? (JSON.parse(m.meta) as { q?: string; options?: string[]; fwd?: string }) : {};
      fwd = meta.fwd ?? null;
      if (m.kind === "poll" && meta.options) {
        const v = votes.filter((x) => x.messageId === m.id);
        poll = { q: meta.q ?? "", options: meta.options.map((text, i) => ({ text, n: v.filter((x) => x.option === i).length })), mine: v.find((x) => x.userId === userId)?.option ?? null, total: v.length };
      }
    } catch { /* bad meta: plain message */ }
    const rep = m.replyToId ? replies.find((x) => x.id === m.replyToId) : null;
    return {
      id: m.id, userId: m.userId, name: nameOf(m.userId),
      body: m.deletedAt ? "" : m.body, file: m.deletedAt || !m.file ? null : fileUrl(m.file), fileName: m.deletedAt ? null : m.fileName,
      image: !!m.file && /\.(jpe?g|png|webp)$/i.test(m.file), audio: !!m.file && /\.(webm|ogg|m4a)$/i.test(m.file),
      at: m.createdAt.toISOString(), edited: !!m.editedAt, deleted: !!m.deletedAt, kind: m.kind ?? "text",
      reply: rep ? { id: rep.id, name: nameOf(rep.userId), text: rep.deletedAt ? "Message deleted" : preview(rep).slice(0, 120) } : null,
      reactions: [...new Set(rx.map((r) => r.emoji))].map((e) => { const of = rx.filter((r) => r.emoji === e); return { emoji: e, n: of.length, mine: of.some((r) => r.userId === userId), who: of.map((r) => nameOf(r.userId).split(" ")[0]).join(", ") }; }),
      poll, pinned: !!m.pinnedAt, fwd,
    };
  };
  return {
    seenAt, readers,
    pinned: pinned ? { id: pinned.id, name: nameOf(pinned.userId), text: preview(pinned).slice(0, 140) } : null,
    messages: msgs.map(row),
  };
}

/** The two-person conversation, made the first time. */
export async function directThread(a: string, b: string) {
  const pairKey = [a, b].sort().join(":");
  const found = await db.chatThread.findUnique({ where: { pairKey } });
  if (found) return found.id;
  const t = await db.chatThread.create({ data: { kind: "direct", pairKey, createdById: a, members: { create: [{ userId: a }, { userId: b }] } } });
  return t.id;
}

/**
 * Team groups: one group for the whole company, one per department and one per branch, kept in step with HR (people
 * who join are added, people who leave or move are taken out). Run from Messenger (admins) and every day.
 */
export async function syncTeamGroups(byId?: string) {
  const [users, depts, branches] = await Promise.all([
    db.user.findMany({ where: { active: true }, select: { id: true, branchId: true, employee: { select: { departmentId: true } } } }),
    db.department.findMany({ select: { id: true, name: true } }),
    db.branch.findMany({ select: { id: true, name: true } }),
  ]);
  const wanted: { key: string; name: string; ids: string[] }[] = [
    { key: "all", name: "Everyone · The Advisor Associates", ids: users.map((u) => u.id) },
    ...depts.map((d) => ({ key: `dept:${d.id}`, name: `${d.name} team`, ids: users.filter((u) => u.employee?.departmentId === d.id).map((u) => u.id) })),
    ...branches.map((b) => ({ key: `branch:${b.id}`, name: `${b.name} office`, ids: users.filter((u) => u.branchId === b.id).map((u) => u.id) })),
  ].filter((g) => g.ids.length >= 2);
  let made = 0, added = 0, removed = 0;
  for (const g of wanted) {
    let t = await db.chatThread.findFirst({ where: { autoKey: g.key }, include: { members: true } });
    if (!t) {
      t = await db.chatThread.create({ data: { kind: "group", name: g.name, autoKey: g.key, createdById: byId ?? null, members: { create: g.ids.map((id) => ({ userId: id })) } }, include: { members: true } });
      await db.chatMessage.create({ data: { threadId: t.id, userId: byId ?? g.ids[0]!, body: `Team group “${g.name}”: AMS keeps its members in step with HR.` } });
      made++; continue;
    }
    const have = new Set(t.members.map((m) => m.userId));
    for (const id of g.ids) if (!have.has(id)) { await db.chatMember.create({ data: { threadId: t.id, userId: id } }); added++; }
    const out = t.members.filter((m) => !g.ids.includes(m.userId) && !m.isAdmin);
    if (out.length) { await db.chatMember.deleteMany({ where: { id: { in: out.map((m) => m.id) } } }); removed += out.length; }
  }
  return { made, added, removed };
}
