"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { notify } from "@/lib/notify";
import { listLimit, pkr } from "@/lib/finance";
import type { FormState } from "@/lib/utils";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
/** Who may ask about any expense: the boss view, approvers and Super Admins. */
export async function canAsk(u: Awaited<ReturnType<typeof requireUser>>) { return u.isSuperAdmin || can(u, "finance.boss") || can(u, "finance", "approve"); }
async function visibleEntry(u: Awaited<ReturnType<typeof requireUser>>, id: string) {
  if (!can(u, "finance") && !can(u, "finance.personal")) return null;
  const lim = listLimit(u);
  return db.finEntry.findFirst({ where: { AND: [{ id }, ...(lim ? [lim] : [])] } });
}

/** The boss asks about an expense: the person who entered it is told and answers on the entry. */
export async function askAboutEntry(_: FormState, fd: FormData): Promise<FormState> {
  const u = await requireUser();
  if (!(await canAsk(u))) return { error: "Only the boss and Finance approvers can ask about expenses." };
  const e = await visibleEntry(u, str(fd, "entryId"));
  if (!e) return { error: "Entry not found." };
  const question = str(fd, "question").slice(0, 2000);
  if (question.length < 3) return { error: "Write your question." };
  const to = e.createdById && e.createdById !== u.id ? e.createdById : null;
  await db.finQuery.create({ data: { entryId: e.id, askedById: u.id, askedToId: to, question } });
  if (to) await notify(to, `${u.name} asked about an expense: ${e.description}`, { body: `${pkr(e.amount)} on ${e.date.toLocaleDateString("en-GB")}\n“${question}”`, link: `/finance/entries/${e.id}#questions`, category: "finance", priority: "high", watch: true });
  revalidatePath(`/finance/entries/${e.id}`);
  return { ok: true, message: to ? "Asked. They'll get a notification and answer here." : "Saved (this entry was imported, so nobody is notified — ask the person directly or forward the link)." };
}

/** An answer (by who entered it, anyone who can edit it, or the asker adding more). */
export async function replyToQuery(_: FormState, fd: FormData): Promise<FormState> {
  const u = await requireUser();
  const q = await db.finQuery.findUnique({ where: { id: str(fd, "queryId") } });
  if (!q) return { error: "Question not found." };
  const e = await visibleEntry(u, q.entryId);
  if (!e) return { error: "You can't see this entry." };
  const body = str(fd, "body").slice(0, 4000);
  if (!body) return { error: "Write your answer." };
  await db.finQueryReply.create({ data: { queryId: q.id, userId: u.id, body } });
  const fromAsker = u.id === q.askedById;
  await db.finQuery.update({ where: { id: q.id }, data: { status: fromAsker ? "open" : "answered" } });
  const tell = fromAsker ? q.askedToId : q.askedById;
  if (tell && tell !== u.id) await notify(tell, fromAsker ? `More about an expense: ${e.description}` : `${u.name} answered about: ${e.description}`, { body: body.slice(0, 300), link: `/finance/entries/${e.id}#questions`, category: "finance", watch: true });
  revalidatePath(`/finance/entries/${e.id}`);
  revalidatePath("/finance/questions");
  return { ok: true, message: "Sent." };
}

export async function closeQuery(fd: FormData) {
  const u = await requireUser();
  const q = await db.finQuery.findUnique({ where: { id: str(fd, "queryId") } });
  if (!q || (q.askedById !== u.id && !(await canAsk(u)))) return;
  await db.finQuery.update({ where: { id: q.id }, data: { status: str(fd, "op") === "reopen" ? "open" : "closed", closedAt: str(fd, "op") === "reopen" ? null : new Date() } });
  revalidatePath(`/finance/entries/${q.entryId}`);
  revalidatePath("/finance/questions");
}
