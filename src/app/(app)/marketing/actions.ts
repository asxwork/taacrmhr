"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, requirePermission } from "@/lib/permissions";
import { saveUpload, deleteUpload } from "@/lib/files";
import { inBackground, notify } from "@/lib/notify";
import { adsCategory, CHARGE_WORDS, splitTopUp } from "@/lib/marketing";
import type { FormState } from "@/lib/utils";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string) => str(fd, k) || null;
const num = (fd: FormData, k: string) => { const n = parseFloat(str(fd, k).replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : null; };
const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00`) : null);

// ───────────── Ad accounts (wallets) ─────────────

export async function savePlatform(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id");
  if (str(fd, "op") === "delete") {
    await requirePermission("marketing", "delete");
    if (await db.mktTopUp.count({ where: { platformId: id } })) return { error: "This account has payments. Switch it off instead (untick Active)." };
    await db.mktCampaign.updateMany({ where: { platformId: id }, data: { platformId: null } });
    await db.mktPlatform.delete({ where: { id } });
    revalidatePath("/marketing");
    return { ok: true, message: "Ad account deleted." };
  }
  await requirePermission("marketing", id ? "edit" : "create");
  const name = str(fd, "name");
  if (!name) return { error: "Give the account a name, e.g. Meta – main ad account." };
  const data = { name, channel: str(fd, "channel") || "meta", taxPct: Math.max(0, Math.min(100, num(fd, "taxPct") ?? 0)), bankWords: opt(fd, "bankWords"), payAccountId: opt(fd, "payAccountId"), active: id ? fd.get("active") === "on" : true };
  if (id) await db.mktPlatform.update({ where: { id }, data }); else await db.mktPlatform.create({ data });
  revalidatePath("/marketing");
  return { ok: true, message: "Ad account saved." };
}

/**
 * A payment into an ad account. The amount that left the bank is split into ad credit and tax by the account's rate;
 * bank charges are added on top (typed, or the small charge lines picked from the bank statement). Bank lines picked
 * are marked as matched, and the payment is recorded in Finance as one expense (unless switched off).
 */
export async function saveTopUp(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("marketing", "create");
  const platform = await db.mktPlatform.findUnique({ where: { id: str(fd, "platformId") } });
  if (!platform) return { error: "Pick the ad account." };
  const lineIds = fd.getAll("bankLine").map(String).filter(Boolean);
  const lines = lineIds.length ? await db.finBankLine.findMany({ where: { id: { in: lineIds }, entryId: null, direction: "out" } }) : [];
  if (lineIds.length && lines.length !== lineIds.length) return { error: "One of the bank lines was already matched to something else. Reload and pick again." };
  const chargeLines = lines.filter((l) => CHARGE_WORDS.test(l.description) && lines.some((m) => m.amount > l.amount * 4));
  let total = num(fd, "total"), charges = num(fd, "charges") ?? 0;
  if (lines.length) { total = lines.reduce((s, l) => s + l.amount, 0); charges = chargeLines.reduce((s, l) => s + l.amount, 0); }
  if (!total || total <= 0) return { error: "Enter the amount that left the bank (or pick the bank lines)." };
  if (charges >= total) return { error: "Bank charges can't be more than the payment." };
  const date = day(str(fd, "date")) ?? (lines.length ? new Date(Math.min(...lines.map((l) => +l.date))) : new Date());
  // Tax: the rate on the account, unless the receipt shows the exact tax.
  const split = splitTopUp(total, platform.taxPct, charges);
  const taxTyped = num(fd, "tax");
  if (taxTyped != null && taxTyped >= 0 && taxTyped < total - charges) { split.tax = taxTyped; split.credit = Math.round((total - charges - taxTyped) * 100) / 100; }

  let receipt: string | null = null;
  const file = fd.get("receipt");
  if (file instanceof File && file.size) {
    const r = await saveUpload(file, "marketing/receipts", { maxBytes: 10_000_000, allowPdf: true, toPdf: true });
    if ("error" in r) return { error: r.error };
    receipt = r.path;
  }

  const top = await db.mktTopUp.create({ data: {
    platformId: platform.id, date, total: split.total, credit: split.credit, tax: split.tax, charges: split.charges,
    reference: opt(fd, "reference"), invoiceNo: opt(fd, "invoiceNo"), receipt, notes: opt(fd, "notes"),
    bankLineIds: lines.length ? JSON.stringify(lines.map((l) => l.id)) : null, createdById: user.id,
  } });

  // Finance: one expense for the whole payment, from the bank account the lines came from (or the account's usual one).
  const accountId = lines[0]?.accountId ?? opt(fd, "accountId") ?? platform.payAccountId;
  if (fd.get("toFinance") === "on" && accountId && can(user, "finance", "create")) {
    const entry = await db.finEntry.create({ data: {
      date, kind: "expense", amount: split.total, accountId, categoryId: await adsCategory(),
      description: `${platform.name} top-up${top.invoiceNo ? ` · invoice ${top.invoiceNo}` : ""}`, party: platform.name,
      receipt, taxAmount: split.tax || null, billNo: top.invoiceNo,
      notes: `Ad credit ${split.credit.toFixed(2)} + tax ${split.tax.toFixed(2)} + bank charges ${split.charges.toFixed(2)} (from Marketing → Ad accounts)`,
      sourceType: "marketing", sourceId: top.id, tags: "Marketing ads", createdById: user.id,
    } });
    await db.mktTopUp.update({ where: { id: top.id }, data: { finEntryId: entry.id } });
    if (lines.length) await db.finBankLine.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { entryId: entry.id } });
  }
  revalidatePath("/marketing");
  return { ok: true, message: `Payment saved: ${Math.round(split.credit).toLocaleString()} ad credit, ${Math.round(split.tax).toLocaleString()} tax, ${Math.round(split.charges).toLocaleString()} charges.` };
}

export async function deleteTopUp(fd: FormData) {
  await requirePermission("marketing", "delete");
  const top = await db.mktTopUp.findUnique({ where: { id: str(fd, "id") } });
  if (!top) return;
  if (top.finEntryId) {
    await db.finBankLine.updateMany({ where: { entryId: top.finEntryId }, data: { entryId: null } });
    await db.finEntry.deleteMany({ where: { id: top.finEntryId, sourceType: "marketing" } });
  }
  if (top.receipt) await deleteUpload(top.receipt).catch(() => {});
  await db.mktTopUp.delete({ where: { id: top.id } });
  revalidatePath("/marketing");
}

/** A receipt uploaded on its own (e.g. Meta's monthly PDF): attached to a payment that has none yet. */
export async function attachReceipt(_: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("marketing", "edit");
  const top = await db.mktTopUp.findUnique({ where: { id: str(fd, "id") } });
  const file = fd.get("receipt");
  if (!top || !(file instanceof File) || !file.size) return { error: "Pick the receipt file." };
  const r = await saveUpload(file, "marketing/receipts", { maxBytes: 10_000_000, allowPdf: true, toPdf: true });
  if ("error" in r) return { error: r.error };
  await db.mktTopUp.update({ where: { id: top.id }, data: { receipt: r.path, invoiceNo: top.invoiceNo ?? opt(fd, "invoiceNo") } });
  if (top.finEntryId) await db.finEntry.updateMany({ where: { id: top.finEntryId, receipt: null }, data: { receipt: r.path } });
  revalidatePath("/marketing");
  return { ok: true, message: "Receipt attached." };
}

// ───────────── Campaigns ─────────────

export async function saveCampaign(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = str(fd, "id");
  if (str(fd, "op") === "delete") {
    await requirePermission("marketing", "delete");
    await db.mktSpend.deleteMany({ where: { campaignId: id } });
    await db.mktCampaign.delete({ where: { id } });
    revalidatePath("/marketing");
    return { ok: true, message: "Campaign deleted." };
  }
  await requirePermission("marketing", id ? "edit" : "create");
  const name = str(fd, "name"), startDate = day(str(fd, "startDate"));
  if (!name) return { error: "Give the campaign a name." };
  if (!startDate) return { error: "When did it start?" };
  const endDate = day(str(fd, "endDate"));
  if (endDate && endDate < startDate) return { error: "The end date is before the start." };
  const data = {
    name, channel: str(fd, "channel") || "meta", platformId: opt(fd, "platformId"), projectId: opt(fd, "projectId"), sourceId: opt(fd, "sourceId"),
    matchText: opt(fd, "matchText"), startDate, endDate, budget: num(fd, "budget"), status: str(fd, "status") || "active", notes: opt(fd, "notes"),
    ownerId: opt(fd, "ownerId") ?? user.id,
  };
  const c = id ? await db.mktCampaign.update({ where: { id }, data }) : await db.mktCampaign.create({ data });
  // The first spend can be given with a new campaign.
  const spent = num(fd, "spent");
  if (!id && spent && spent > 0) await db.mktSpend.create({ data: { campaignId: c.id, date: endDate ?? new Date(), amount: spent, note: "Spend so far" } });
  revalidatePath("/marketing");
  return { ok: true, message: id ? "Campaign saved." : "Campaign added." };
}

export async function addSpend(_: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("marketing", "edit");
  const amount = num(fd, "amount"), campaignId = str(fd, "campaignId");
  if (!amount || amount <= 0) return { error: "Enter the amount spent (from the Ads Manager)." };
  if (!(await db.mktCampaign.count({ where: { id: campaignId } }))) return { error: "Campaign not found." };
  await db.mktSpend.create({ data: { campaignId, amount, date: day(str(fd, "date")) ?? new Date(), note: opt(fd, "note") } });
  revalidatePath("/marketing");
  return { ok: true, message: "Spend added." };
}

export async function deleteSpend(fd: FormData) {
  await requirePermission("marketing", "edit");
  await db.mktSpend.deleteMany({ where: { id: str(fd, "id") } });
  revalidatePath("/marketing");
}

// ───────────── "We just posted" ─────────────

export async function createPost(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("marketing.posts", "create");
  let url = str(fd, "url");
  if (!url) return { error: "Paste the link of the post." };
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try { new URL(url); } catch { return { error: "That doesn't look like a link." }; }
  const title = str(fd, "title") || "New post on our page";
  const platform = str(fd, "platform") || (/instagram/i.test(url) ? "instagram" : /tiktok/i.test(url) ? "tiktok" : /youtu/i.test(url) ? "youtube" : /linkedin/i.test(url) ? "linkedin" : "facebook");
  let image: string | null = null;
  const file = fd.get("image");
  if (file instanceof File && file.size) {
    const r = await saveUpload(file, "marketing/posts", { maxBytes: 8_000_000 });
    if ("error" in r) return { error: r.error };
    image = r.path;
  }
  const days = Math.max(1, Math.min(14, num(fd, "days") ?? 3));
  const post = await db.mktPost.create({ data: { url, platform, title, note: opt(fd, "note"), image, until: new Date(Date.now() + days * 86_400_000), createdById: user.id } });
  // Everyone gets a notification (and a phone push when they turned it on); the pop-up shows on their next page.
  if (fd.get("notify") !== "off") {
    const people = await db.user.findMany({ where: { active: true, id: { not: user.id } }, select: { id: true } });
    inBackground(async () => { for (const p of people) await notify(p.id, `📣 ${title}`, { body: "Please like, comment and share. Tap to open it.", link: `/marketing/posts?open=${post.id}`, category: "system", watch: true }).catch(() => {}); });
  }
  revalidatePath("/marketing");
  return { ok: true, message: "Posted. Everyone will see it as a pop-up." };
}

export async function deletePost(fd: FormData) {
  await requirePermission("marketing.posts", "delete");
  const id = str(fd, "id");
  const p = await db.mktPost.findUnique({ where: { id } });
  if (!p) return;
  await db.mktPostAck.deleteMany({ where: { postId: id } });
  if (p.image) await deleteUpload(p.image).catch(() => {});
  await db.mktPost.delete({ where: { id } });
  revalidatePath("/marketing");
}

export async function endPost(fd: FormData) {
  await requirePermission("marketing.posts", "create");
  await db.mktPost.update({ where: { id: str(fd, "id") }, data: { until: new Date() } });
  revalidatePath("/marketing");
}

/** What someone did with the pop-up: seen, opened the post, done (liked / shared) or later. */
export async function ackPost(postId: string, what: "seen" | "open" | "done" | "later") {
  const user = await requireUser();
  if (user.viewAs) return;
  if (!(await db.mktPost.count({ where: { id: postId } }))) return;
  const now = new Date();
  const field = { seen: { seenAt: now }, open: { openedAt: now, seenAt: now }, done: { doneAt: now, seenAt: now }, later: { laterAt: now, seenAt: now } }[what];
  const row = await db.mktPostAck.findUnique({ where: { postId_userId: { postId, userId: user.id } } });
  if (!row) await db.mktPostAck.create({ data: { postId, userId: user.id, ...field } });
  else await db.mktPostAck.update({ where: { id: row.id }, data: Object.fromEntries(Object.entries(field).filter(([k]) => k === "laterAt" || !(row as Record<string, unknown>)[k])) });
}

// ───────────── Creative library ─────────────

export async function saveCreative(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = str(fd, "id");
  await requirePermission("marketing.library", id ? "edit" : "create");
  const title = str(fd, "title");
  let link = opt(fd, "link");
  if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`;
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  const base = { kind: str(fd, "kind") || "graphic", projectId: opt(fd, "projectId"), tags: opt(fd, "tags") };
  if (id) {
    if (!title) return { error: "Give it a title." };
    await db.mktCreative.update({ where: { id }, data: { ...base, title, link, archived: fd.get("archived") === "on" } });
    revalidatePath("/marketing");
    return { ok: true, message: "Saved." };
  }
  if (!files.length && !link) return { error: "Choose the file(s) to upload, or paste a video / Drive link." };
  // Several files at once: one item each (named after the file when no title is given, or "Title 1, 2…").
  if (files.length) {
    let n = 0;
    for (const f of files) {
      const r = await saveUpload(f, "marketing/library", { maxBytes: 25_000_000, allowPdf: true });
      if ("error" in r) return { error: n ? `${n} uploaded, then: ${r.error}` : r.error };
      n++;
      const name = title ? (files.length > 1 ? `${title} ${n}` : title) : f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
      await db.mktCreative.create({ data: { ...base, title: name.slice(0, 160), file: r.path, size: r.size, link: files.length === 1 ? link : null, createdById: user.id } });
    }
    revalidatePath("/marketing");
    return { ok: true, message: `${n} item${n === 1 ? "" : "s"} added to the library.` };
  }
  if (!title) return { error: "Give the video / link a title." };
  await db.mktCreative.create({ data: { ...base, title, link, kind: base.kind === "graphic" ? "video" : base.kind, createdById: user.id } });
  revalidatePath("/marketing");
  return { ok: true, message: "Added to the library." };
}

export async function deleteCreative(fd: FormData) {
  await requirePermission("marketing.library", "delete");
  const c = await db.mktCreative.findUnique({ where: { id: str(fd, "id") } });
  if (!c) return;
  if (c.file) await deleteUpload(c.file).catch(() => {});
  await db.mktCreative.delete({ where: { id: c.id } });
  revalidatePath("/marketing");
}
