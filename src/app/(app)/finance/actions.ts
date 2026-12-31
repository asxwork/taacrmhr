"use server";

import { inBackground } from "@/lib/notify";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { can, requirePermission } from "@/lib/permissions";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { saveUpload } from "@/lib/files";
import { allowedCategories, ownHolderWhere, transferToWhere, balances, checkBudget, cleanTags, financeLimit, holderLimit, holderPick, listLimit, payeeKey, financeApproverIds, financeConfig, isClosed, pkr, saveFinanceConfig } from "@/lib/finance";
import { notify } from "@/lib/notify";
import { str, type FormState } from "@/lib/utils";

/** Branch / own-scope users may only use their own money holders and entries (Access permissions → Finance → Read). */
async function holderAllowed(user: Awaited<ReturnType<typeof requirePermission>>, ...ids: (string | null | undefined)[]) {
  const lim = { ...holderPick(user), ...(await ownHolderWhere(user)) };
  if (!Object.keys(lim).length) return true;
  const ok = new Set((await db.finAccount.findMany({ where: lim, select: { id: true } })).map((a) => a.id));
  return ids.filter(Boolean).every((id) => ok.has(id!));
}
/** The receiving holder of a transfer: anyone, unless "Can send transfers to" limits it (Who can use what). */
async function transferToAllowed(user: Awaited<ReturnType<typeof requirePermission>>, id: string) {
  const lim = { ...holderPick(user), ...(await transferToWhere(user)) };
  return !Object.keys(lim).length || !!(await db.finAccount.findFirst({ where: { AND: [{ id }, lim] }, select: { id: true } }));
}
async function entryAllowed(user: Awaited<ReturnType<typeof requirePermission>>, id: string) {
  const lim = listLimit(user);
  return !lim || !!(await db.finEntry.findFirst({ where: { AND: [{ id }, lim] }, select: { id: true } }));
}
/** Status for an expense AMS creates for someone (claims, supplier bills, advances, bank lines): big ones wait for approval too. */
async function autoStatus(user: Awaited<ReturnType<typeof requirePermission>>, amount: number) {
  const cfg = await financeConfig();
  return cfg.approvalAbove > 0 && amount >= cfg.approvalAbove && !can(user, "finance", "approve") ? "pending" : "approved";
}

const refresh = () => ["/finance", "/finance/entries", "/finance/holders", "/finance/categories"].forEach((p) => revalidatePath(p));

/** Add or edit one entry: an expense, money received, or a transfer between holders. */
export async function saveEntry(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id");
  const wasPersonal = id ? (await db.finEntry.findUnique({ where: { id }, select: { personal: true } }))?.personal : false;
  const user = await requirePermission(fd.get("personal") === "on" || wasPersonal ? "finance.personal" : "finance", id ? "edit" : "create");
  const kind = ["expense", "in", "transfer"].includes(str(fd, "kind")) ? str(fd, "kind") : "expense";
  const amount = parseFloat(str(fd, "amount").replace(/,/g, ""));
  const date = new Date(`${str(fd, "date")}T12:00:00`);
  const accountId = str(fd, "accountId");
  const toAccountId = kind === "transfer" ? str(fd, "toAccountId") : "";
  const categoryId = kind === "expense" ? str(fd, "categoryId") : "";
  let description = str(fd, "description").slice(0, 300);
  // Quick add: no description typed → use the category name.
  if (!description && fd.get("quick") && categoryId) description = (await db.finCategory.findUnique({ where: { id: categoryId } }))?.name ?? "";
  if (!(amount > 0)) return { error: "Enter the amount." };
  if (kind === "transfer" && !can(user, "finance.transfer", "create")) return { error: "You don't have access to transfer money between holders." };
  if (kind === "in" && !can(user, "finance.income", "create")) return { error: "You don't have access to record money received." };
  if (Number.isNaN(date.getTime())) return { error: "Enter the date." };
  if (!accountId) return { error: kind === "in" ? "Who received the money?" : "Who paid?" };
  if (kind === "transfer" && (!toAccountId || toAccountId === accountId)) return { error: "Choose who the money went to (someone else)." };
  // Sir personal: the category is optional.
  // Sir personal (the page, or paid from Sir personal cash / the owner): the category is optional.
  if (kind === "expense" && !categoryId && fd.get("personal") !== "on") {
    const payer = await db.finAccount.findUnique({ where: { id: accountId }, select: { name: true, kind: true } });
    if (!(payer && (payer.kind === "owner" || /personal/i.test(payer.name)))) return { error: "Choose the category." };
  }
  if (!description) return { error: "Write what it was for." };
  const okCats = await allowedCategories(user);
  if (categoryId && okCats && !okCats.has(categoryId)) return { error: "You can't use that category (Finance → Settings → Who can use what)." };
  const cat = categoryId ? await db.finCategory.findUnique({ where: { id: categoryId }, include: { parent: true } }) : null;
  const personal = !!(cat?.personal || cat?.parent?.personal || fd.get("personal") === "on");
  if (personal && !can(user, "finance.personal", id ? "edit" : "create")) return { error: "You don't have access to Sir personal expenses." };
  if (id && !(await entryAllowed(user, id))) return { error: "You can't edit this entry." };
  if (!(await holderAllowed(user, accountId))) return { error: kind === "transfer" ? "You can't send money from that holder (Finance → Settings → Who can use what)." : "You can't use that money holder (Finance → Settings → Who can use what)." };
  if (toAccountId && !(await transferToAllowed(user, toAccountId))) return { error: "You can't send money to that holder (Finance → Settings → Who can use what)." };
  const cfg = await financeConfig();
  const before = id ? await db.finEntry.findUnique({ where: { id } }) : null;
  if ((isClosed(date, cfg) || (before && isClosed(before.date, cfg))) && !can(user, "finance.closed", "edit")) return { error: `${cfg.closedThrough} and earlier months are closed. Ask a Super Admin to reopen the month in Finance → Settings.` };
  // Big expenses wait for the boss (unless the person saving can approve).
  const needsApproval = kind === "expense" && cfg.approvalAbove > 0 && amount >= cfg.approvalAbove && !can(user, "finance", "approve");
  // A rejected entry that is corrected goes back for approval (or straight through when no approval is needed).
  const status = needsApproval && (!before || before.status !== "approved" || amount > before.amount) ? "pending" : before && before.status !== "rejected" ? before.status : "approved";
  // Proof: any number of bills / receipts / transfer screenshots, from files or the phone camera.
  const files = [...fd.getAll("proofs"), ...fd.getAll("photo")].filter((f): f is File => f instanceof File && f.size > 0);
  const hadProof = id ? (await db.finProof.count({ where: { entryId: id } })) + ((await db.finEntry.findUnique({ where: { id }, select: { receipt: true } }))?.receipt ? 1 : 0) : 0;
  if (cfg.proofAbove > 0 && amount >= cfg.proofAbove && !files.length && !hadProof) return { error: `Attach the bill, receipt or transfer screenshot: proof is required for ${pkr(cfg.proofAbove)} and above.` };
  const saved: { path: string; name: string; size: number; original: Buffer }[] = [];
  for (const f of files.slice(0, 10)) {
    // The original photo is kept in memory for reading its text (the saved copy becomes a PDF).
    const original = Buffer.from(await f.arrayBuffer());
    const res = await saveUpload(f, "finance", { maxBytes: 10_000_000, allowPdf: true, toPdf: true });
    if ("error" in res) return { error: `Proof: ${res.error}` };
    saved.push({ path: res.path, name: f.name.slice(0, 120), size: res.size, original });
  }
  const data = {
    kind, amount, date, accountId, toAccountId: toAccountId || null, categoryId: categoryId || null, description,
    party: await samePayee(str(fd, "party").slice(0, 120)), tags: cleanTags(str(fd, "tags")), personal, notes: str(fd, "notes").slice(0, 1000) || null,
    status, ...(status === "pending" && { approvedAt: null, approvedById: null, rejectReason: null }),
    ...(str(fd, "recurringId") && { recurringId: str(fd, "recurringId") }),
    // Card and bill details (only when the form has them, so other forms don't wipe them).
    ...(fd.has("cardId") && { cardId: kind === "expense" && str(fd, "cardId") && (await db.finCard.findUnique({ where: { id: str(fd, "cardId") }, select: { id: true } })) ? str(fd, "cardId") : null }),
    ...(fd.has("billNo") && {
      billNo: str(fd, "billNo").slice(0, 80) || null, vendorNtn: str(fd, "vendorNtn").slice(0, 40) || null, vendorPhone: str(fd, "vendorPhone").slice(0, 40) || null,
      taxAmount: (() => { const t = parseFloat(str(fd, "taxAmount").replace(/,/g, "")); return Number.isFinite(t) && t >= 0 ? t : null; })(),
      billDetails: str(fd, "billDetails").slice(0, 3000) || null,
    }),
    // The bill text read by AMS can be corrected by hand (only when the form shows it).
    ...(fd.has("ocrText") && { ocrText: str(fd, "ocrText").slice(0, 20_000) || null }),
  };
  const e = id ? await db.finEntry.update({ where: { id }, data }) : await db.finEntry.create({ data: { ...data, createdById: user.id } });
  if (!id) void import("@/lib/workflows").then((w) => w.expenseEvent(e.id));
  if (data.recurringId) await db.finRecurring.update({ where: { id: data.recurringId }, data: { lastPaid: date.toISOString().slice(0, 7) } }).catch(() => {});
  if (saved.length) {
    const made = [];
    for (const { original, ...p } of saved) made.push({ id: (await db.finProof.create({ data: { ...p, entryId: e.id, createdById: user.id } })).id, original });
    readBillsLater(made);
  }
  // Alerts (big expense, low cash, budget, approvers) go out after the save has answered: each one reads users,
  // settings and totals, and waiting for them made Quick entry saves take up to a minute (System health).
  const wasNew = !before, wasPending = before?.status === "pending";
  inBackground(async () => {
    if (wasNew && kind === "expense" && !personal) await (await import("@/lib/finance-weekly")).alertBigExpense(e, user.name, cfg.alertAbove).catch(() => {});
    if (status === "approved" && kind !== "in") await checkLowCash(accountId, amount).catch(() => {});
    if (status === "approved" && kind === "expense" && !personal) await checkBudget(e.categoryId, e.date).catch(() => {});
    if (status === "pending" && !wasPending) {
      for (const uid of await financeApproverIds()) await notify(uid, `Approve expense: ${pkr(amount)}`, { body: `${description} — entered by ${user.name}`, link: `/finance/entries/${e.id}` });
    }
  });
  await audit(user.id, id ? "update" : "create", "finEntry", e.id, `${id ? "Edited" : "Added"} ${kind === "in" ? "money in" : kind} ${pkr(amount)}: ${description}`);
  refresh();
  redirect(str(fd, "back") || "/finance/entries");
}

export async function deleteEntry(fd: FormData) {
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e) return;
  const user = await requirePermission(e.personal ? "finance.personal" : "finance", "delete");
  if (isClosed(e.date, await financeConfig()) || !(await entryAllowed(user, e.id))) return;
  await db.finEntry.delete({ where: { id: e.id } });
  // Undo what the entry stood for, so nothing is left marked "paid" with no payment behind it.
  if (e.sourceType === "expense" && e.sourceId) await db.expense.updateMany({ where: { id: e.sourceId, status: "paid", runId: null }, data: { status: "approved" } });
  if (e.sourceType === "payable" && e.sourceId) await db.finPayable.updateMany({ where: { id: e.sourceId }, data: { status: "open", entryId: null } });
  await db.finBankLine.updateMany({ where: { entryId: e.id }, data: { entryId: null } });
  await db.finTopup.updateMany({ where: { entryId: e.id }, data: { entryId: null } });
  await audit(user.id, "delete", "finEntry", e.id, `Deleted ${e.kind} ${pkr(e.amount)}: ${e.description}`);
  refresh();
}

/** Add or edit a money holder (petty cash, person, owner, bank, card). */
export async function saveHolder(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id");
  const user = await requirePermission("finance.holders", id ? "edit" : "create");
  const name = str(fd, "name").slice(0, 60);
  if (name.length < 2) return { error: "Enter a name." };
  const clash = await db.finAccount.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: `“${name}” already exists.` };
  const data = { name, kind: str(fd, "kind") || "person", opening: parseFloat(str(fd, "opening").replace(/,/g, "")) || 0, notes: str(fd, "notes") || null, branch: str(fd, "branch").slice(0, 40) || null, lowAlert: parseFloat(str(fd, "lowAlert").replace(/,/g, "")) || null, active: id ? fd.get("active") === "on" : true, ...(fd.has("restrictedShown") && { restricted: fd.get("restricted") === "on", viewers: fd.get("restricted") === "on" ? fd.getAll("viewers").map(String).filter(Boolean).join(",") || null : null }) };
  if (id) await db.finAccount.update({ where: { id }, data });
  else await db.finAccount.create({ data });
  await audit(user.id, id ? "update" : "create", "finAccount", id || null, `${id ? "Updated" : "Added"} money holder ${name}`);
  refresh();
  redirect("/finance/holders");
}

export async function deleteHolder(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.holders", "delete");
  const a = await db.finAccount.findUnique({ where: { id: str(fd, "id") }, include: { _count: { select: { entries: true, incoming: true } } } });
  if (!a) return { error: "Already deleted." };
  if (a._count.entries + a._count.incoming) return { error: `${a.name} has ${a._count.entries + a._count.incoming} entries. Untick Active to hide it instead.` };
  await db.finAccount.delete({ where: { id: a.id } });
  await audit(user.id, "delete", "finAccount", a.id, `Deleted money holder ${a.name}`);
  refresh();
  return { ok: true, message: "Deleted." };
}

/** Add, rename or remove a category / sub-category. */
export async function saveCategory(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.categories", "edit");
  const op = str(fd, "op");
  const id = str(fd, "id");
  if (op === "move") {
    // Merge: every entry (and budget / bill) on this category moves to another one; an empty sub-category is then removed.
    const to = str(fd, "to");
    const [c, target] = await Promise.all([db.finCategory.findUnique({ where: { id }, include: { _count: { select: { children: true } } } }), db.finCategory.findUnique({ where: { id: to } })]);
    if (!c || !target || c.id === target.id) return { error: "Choose where to move them." };
    await (await import("@/lib/data-safety")).safetySnapshot("finance", "category merge");
    const moved = (await db.finEntry.updateMany({ where: { categoryId: c.id }, data: { categoryId: target.id, ...(target.personal ? { personal: true } : {}) } })).count;
    await db.finRecurring.updateMany({ where: { categoryId: c.id }, data: { categoryId: target.id } }).catch(() => {});
    await db.finBudget.deleteMany({ where: { categoryId: c.id } }).catch(() => {});
    // Merging a main category into another main one: its sub-categories move along (same name = merged too).
    if (!c.parentId && !target.parentId && c._count.children) {
      const [kids, have] = await Promise.all([db.finCategory.findMany({ where: { parentId: c.id } }), db.finCategory.findMany({ where: { parentId: target.id } })]);
      for (const k of kids) {
        const same = have.find((h) => h.name.toLowerCase() === k.name.toLowerCase());
        if (same) { await db.finEntry.updateMany({ where: { categoryId: k.id }, data: { categoryId: same.id } }); await db.finRecurring.updateMany({ where: { categoryId: k.id }, data: { categoryId: same.id } }).catch(() => {}); await db.finBudget.deleteMany({ where: { categoryId: k.id } }).catch(() => {}); await db.finCategory.delete({ where: { id: k.id } }).catch(() => {}); }
        else await db.finCategory.update({ where: { id: k.id }, data: { parentId: target.id, personal: target.personal } });
      }
      await db.finCategory.delete({ where: { id: c.id } }).catch(() => {});
    } else if (!c._count.children) await db.finCategory.delete({ where: { id: c.id } }).catch(() => {});
    await audit(user.id, "update", "finCategory", c.id, `Moved ${moved} entries from ${c.name} to ${target.name}`);
    refresh();
    return { ok: true, message: `${moved} entr${moved === 1 ? "y" : "ies"} moved to ${target.name}.` };
  }
  if (op === "delete") {
    const c = await db.finCategory.findUnique({ where: { id }, include: { _count: { select: { entries: true } }, children: { include: { _count: { select: { entries: true } } } } } });
    if (!c) return { error: "Already deleted." };
    const used = c._count.entries + c.children.reduce((s, x) => s + x._count.entries, 0);
    if (used) return { error: `${c.name} is used by ${used} entries. Rename it instead.` };
    await db.finCategory.delete({ where: { id } });
    await audit(user.id, "delete", "finCategory", id, `Deleted category ${c.name}`);
  } else {
    const name = str(fd, "name").slice(0, 60);
    if (name.length < 2) return { error: "Enter a name." };
    if (id) {
      const isPersonal = fd.get("personal") === "on";
      const before = await db.finCategory.findUnique({ where: { id }, select: { personal: true, parentId: true } });
      await db.finCategory.update({ where: { id }, data: { name, personal: isPersonal } });
      // Owner personal turned on / off for a main category: its sub-categories and all their entries follow.
      if (before && before.personal !== isPersonal && !before.parentId) {
        const subs = (await db.finCategory.findMany({ where: { parentId: id }, select: { id: true } })).map((x) => x.id);
        await db.finCategory.updateMany({ where: { id: { in: subs } }, data: { personal: isPersonal } });
        await db.finEntry.updateMany({ where: { categoryId: { in: [id, ...subs] } }, data: { personal: isPersonal } });
      }
    }
    else await db.finCategory.create({ data: { name, parentId: str(fd, "parentId") || null, personal: fd.get("personal") === "on", sortOrder: 99 } });
    await audit(user.id, id ? "update" : "create", "finCategory", id || null, `${id ? "Renamed" : "Added"} category ${name}`);
  }
  refresh();
  return { ok: true, message: "Saved." };
}

export type ImportState = { error?: string; ok?: boolean; message?: string; imported?: boolean; preview?: import("@/lib/finance-import").PreviewRow[]; totals?: Record<string, { in: number; out: number; transfers: number; first: string | null; last: string | null }>; skipped?: number; holders?: string[] } | undefined;

/**
 * Import the expense workbook: Preview first (what would be added, nothing saved), then Import. Only the ticked sheets,
 * and only rows from the chosen day on; rows already imported are skipped, so the same sheet can be uploaded again.
 */
export async function importWorkbook(_: ImportState, fd: FormData): Promise<ImportState> {
  const user = await requirePermission("finance.import", "import");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose your Excel file (.xlsx)." };
  if (!/\.xlsx$/i.test(file.name)) return { error: "Only .xlsx files can be imported." };
  if (file.size > 20_000_000) return { error: "File is larger than 20 MB." };
  const { importExpenseWorkbook, SHEET_TYPES } = await import("@/lib/finance-import");
  const sheets = SHEET_TYPES.map(([k]) => k).filter((k) => fd.get(`sheet_${k}`) === "on");
  if (!sheets.length) return { error: "Tick at least one sheet to import." };
  const fromRaw = str(fd, "from");
  const from = fromRaw ? new Date(`${fromRaw}T00:00:00Z`) : null;
  if (from && Number.isNaN(+from)) return { error: "Choose a valid start date." };
  const dryRun = str(fd, "op") !== "import";
  if (!dryRun) await (await import("@/lib/data-safety")).safetySnapshot("finance", "import");
  try {
    const r = await importExpenseWorkbook(await file.arrayBuffer(), user.id, { replace: false, from, sheets, dryRun, again: fd.get("skipImported") !== "on" });
    if (dryRun) return { ok: true, preview: r.preview, totals: r.totals, skipped: r.skipped, holders: r.holders, message: r.added ? `${r.added} entries would be added${r.skipped ? ` (${r.skipped} already in AMS, skipped)` : ""}. Check them below, then press Import.` : `Nothing new to add${r.skipped ? `: all ${r.skipped} rows from that day on are already in AMS` : " from that day on in the ticked sheets"}.${r.notes.length ? ` What AMS found: ${r.notes.join(" ")}` : ""}` };
    await audit(user.id, "import", "finImport", null, `Imported ${r.added} finance entries from ${file.name}${from ? ` (from ${fromRaw})` : ""}, sheets ${sheets.join(", ")} (${r.skipped} already there)`);
    revalidatePath("/finance");
    const per = Object.entries(r.perSheet).map(([k, v]) => `${k}: ${v}`).join(", ");
    return { ok: true, imported: true, message: `${r.removed ? `Removed ${r.removed} entries from the earlier import. ` : ""}Added ${r.added} entries${per ? ` (${per})` : ""}. ${r.skipped} were already imported and skipped.${r.holders.length ? ` New money holders: ${r.holders.join(", ")}.` : ""}` };
  } catch (e) {
    return { error: `Could not read the file: ${e instanceof Error ? e.message : "unknown error"}` };
  }
}

/** Reads the text of new bills after the reply (OCR), into each proof and the entry's "Bill text" field. */
function readBillsLater(proofs: { id: string; original: Buffer }[]) {
  if (!proofs.length) return;
  inBackground(async () => {
    if ((await (await import("@/lib/features")).disabledFeatures()).has("fin-billtext")) return;
    const { ocrProof } = await import("@/lib/bill-ocr-server");
    for (const p of proofs) await ocrProof(p.id, p.original);
  });
}

/** Reads the entry's bills again (e.g. after a clearer photo was added). */
export async function rereadBills(fd: FormData) {
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") }, include: { proofs: { select: { id: true } } } });
  if (!e) return;
  const user = await requirePermission(e.personal ? "finance.personal" : "finance", "create");
  if (!(await entryAllowed(user, e.id))) return;
  await db.finProof.updateMany({ where: { entryId: e.id }, data: { ocrText: null } });
  await db.finEntry.update({ where: { id: e.id }, data: { ocrText: null } });
  inBackground(async () => { const { ocrProof } = await import("@/lib/bill-ocr-server"); for (const p of e.proofs) await ocrProof(p.id); });
  revalidatePath(`/finance/entries/${e.id}`);
}

/** Older bills attached before AMS kept their text: read in the background (Finance → Settings). */
export async function readOlderBills(_: FormState, _fd: FormData): Promise<FormState> {
  void _fd;
  const user = await requirePermission("finance.settings", "edit");
  const left = await db.finProof.count({ where: { ocrText: null } });
  if (!left) return { ok: true, message: "Every bill already has its text." };
  inBackground(async () => { const { ocrOlderProofs } = await import("@/lib/bill-ocr-server"); await ocrOlderProofs(400); });
  await audit(user.id, "update", "setting", "finance.ocr", `Started reading ${Math.min(left, 400)} older bill(s)`);
  return { ok: true, message: `Reading ${Math.min(left, 400)} of ${left} older bill(s) in the background (about a second each). Press again later for the rest.` };
}

/** Add more proof to an entry (bill, receipt, screenshot). */
export async function addProof(_: FormState, fd: FormData): Promise<FormState> {
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e) return { error: "Entry not found." };
  const user = await requirePermission(e.personal ? "finance.personal" : "finance", "create");
  if (!(await entryAllowed(user, e.id))) return { error: "You can't change this entry." };
  const files = [...fd.getAll("proofs"), ...fd.getAll("photo")].filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Choose a file or take a photo." };
  const made: { id: string; original: Buffer }[] = [];
  for (const f of files.slice(0, 10)) {
    const original = Buffer.from(await f.arrayBuffer());
    const res = await saveUpload(f, "finance", { maxBytes: 10_000_000, allowPdf: true, toPdf: true });
    if ("error" in res) return { error: res.error };
    made.push({ id: (await db.finProof.create({ data: { entryId: e.id, path: res.path, name: f.name.slice(0, 120), size: res.size, createdById: user.id } })).id, original });
  }
  readBillsLater(made);
  // New proof needs checking again.
  if (e.verifiedAt) await db.finEntry.update({ where: { id: e.id }, data: { verifiedAt: null, verifiedById: null } });
  await audit(user.id, "update", "finEntry", e.id, `Added ${files.length} proof file(s) to ${e.description} (${pkr(e.amount)})`);
  revalidatePath(`/finance/entries/${e.id}`);
  refresh();
  return { ok: true, message: "Proof added." };
}

export async function deleteProof(fd: FormData) {
  const p = await db.finProof.findUnique({ where: { id: str(fd, "id") }, include: { entry: true } });
  if (!p) return;
  const user = await requirePermission(p.entry.personal ? "finance.personal" : "finance", "delete");
  if (!(await entryAllowed(user, p.entryId))) return;
  await db.finProof.delete({ where: { id: p.id } });
  await (await import("@/lib/bill-ocr-server")).refreshEntryText(p.entryId).catch(() => {});
  await audit(user.id, "update", "finEntry", p.entryId, `Removed proof ${p.name} from ${p.entry.description}`);
  revalidatePath(`/finance/entries/${p.entryId}`);
}

/** Boss / accounts: mark the proof as checked (or undo). */
export async function verifyEntry(fd: FormData) {
  const user = await requirePermission("finance", "approve");
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e) return;
  const undo = str(fd, "undo") === "1";
  await db.finEntry.update({ where: { id: e.id }, data: undo ? { verifiedAt: null, verifiedById: null } : { verifiedAt: new Date(), verifiedById: user.id } });
  await audit(user.id, "update", "finEntry", e.id, `${undo ? "Un-verified" : "Verified"} proof of ${e.description} (${pkr(e.amount)})`);
  revalidatePath(`/finance/entries/${e.id}`);
  refresh();
}

/** Finance settings (Super Admin): proof limit, approval limit, month close. */
export async function saveFinanceSettings(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.settings", "edit");
  const num = (k: string) => Math.max(0, parseFloat(str(fd, k).replace(/,/g, "")) || 0);
  const patch: Record<string, number | string> = {};
  if (fd.has("proofAbove")) patch.proofAbove = num("proofAbove");
  if (fd.has("approvalAbove")) patch.approvalAbove = num("approvalAbove");
  if (fd.has("alertAbove")) patch.alertAbove = num("alertAbove");
  if (fd.has("closedThrough")) patch.closedThrough = /^\d{4}-\d{2}$/.test(str(fd, "closedThrough")) ? str(fd, "closedThrough") : "";
  await saveFinanceConfig(patch);
  await audit(user.id, "update", "setting", "finance.config", `Finance settings: ${JSON.stringify(patch)}`);
  revalidatePath("/finance/settings");
  return { ok: true, message: "Saved." };
}

/** Boss: approve or reject an expense waiting for approval. */
export async function decideEntry(fd: FormData) {
  const user = await requirePermission("finance", "approve");
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e || e.status !== "pending") return;
  const approve = str(fd, "op") === "approve";
  const reason = str(fd, "reason").slice(0, 300) || null;
  // Only one decision counts (two approvers clicking at once).
  const claimed = await db.finEntry.updateMany({ where: { id: e.id, status: "pending" }, data: { status: approve ? "approved" : "rejected" } });
  if (!claimed.count) return;
  await db.finEntry.update({ where: { id: e.id }, data: approve ? { status: "approved", approvedById: user.id, approvedAt: new Date(), rejectReason: null } : { status: "rejected", approvedById: user.id, approvedAt: new Date(), rejectReason: reason } });
  if (approve && !e.personal) await checkBudget(e.categoryId, e.date).catch(() => {});
  await audit(user.id, approve ? "approve" : "reject", "finEntry", e.id, `${approve ? "Approved" : "Rejected"} ${e.description} (${pkr(e.amount)})${reason ? `: ${reason}` : ""}`);
  if (e.createdById && e.createdById !== user.id) await notify(e.createdById, `${approve ? "Approved" : "Rejected"}: ${e.description} (${pkr(e.amount)})`, { body: reason ?? undefined, link: `/finance/entries/${e.id}` });
  revalidatePath("/finance/approvals");
  revalidatePath(`/finance/entries/${e.id}`);
  refresh();
}

/** Monthly budgets per main category (blank = no budget). */
export async function saveBudgets(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.budgets", "edit");
  const cats = await db.finCategory.findMany({ where: { parentId: null, personal: false } });
  for (const c of cats) {
    if (!fd.has(`b_${c.id}`)) continue;
    const amount = parseFloat(str(fd, `b_${c.id}`).replace(/,/g, "")) || 0;
    const alertPct = Math.min(99, Math.max(30, parseInt(str(fd, `p_${c.id}`)) || 80));
    if (amount > 0) await db.finBudget.upsert({ where: { categoryId: c.id }, update: { amount, alertPct }, create: { categoryId: c.id, amount, alertPct } });
    else await db.finBudget.deleteMany({ where: { categoryId: c.id } });
  }
  await audit(user.id, "update", "finCategory", null, "Updated monthly budgets");
  revalidatePath("/finance/budgets");
  return { ok: true, message: "Budgets saved." };
}

/** Add / edit / stop a monthly bill. */
export async function saveBill(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.bills", "create");
  const id = str(fd, "id");
  if (str(fd, "op") === "delete") {
    await db.finRecurring.delete({ where: { id } }).catch(() => {});
    await audit(user.id, "delete", "finCategory", id, "Removed a monthly bill");
    revalidatePath("/finance/bills");
    redirect("/finance/bills");
  }
  const name = str(fd, "name").slice(0, 80);
  const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || 0;
  const day = Math.min(31, Math.max(1, parseInt(str(fd, "dayOfMonth")) || 1));
  if (name.length < 2) return { error: "Name the bill, e.g. K-Electric (DHA office)." };
  if (!(amount > 0)) return { error: "Enter the usual amount." };
  const data = { name, amount, dayOfMonth: day, categoryId: str(fd, "categoryId") || null, accountId: str(fd, "accountId") || null, party: str(fd, "party").slice(0, 120) || null, notes: str(fd, "notes") || null, active: id ? fd.get("active") === "on" : true };
  if (id) await db.finRecurring.update({ where: { id }, data });
  else await db.finRecurring.create({ data });
  await audit(user.id, id ? "update" : "create", "finCategory", id || null, `${id ? "Updated" : "Added"} monthly bill ${name} (${pkr(amount)})`);
  revalidatePath("/finance/bills");
  redirect("/finance/bills");
}

/** Entries → "Monthly bill" (calendar icon on an expense): this entry becomes a monthly bill (K-Electric, maintenance…),
 * with its amount, day, category, holder and payee; the entry counts as this month's payment. Again = no longer monthly. */
export async function markMonthlyBill(fd: FormData) {
  const user = await requirePermission("finance.bills", "create");
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e || e.kind !== "expense") return;
  if (e.recurringId) {
    const others = await db.finEntry.count({ where: { recurringId: e.recurringId, id: { not: e.id } } });
    await db.finEntry.update({ where: { id: e.id }, data: { recurringId: null } });
    if (!others) await db.finRecurring.update({ where: { id: e.recurringId }, data: { active: false } }).catch(() => {});
    await audit(user.id, "update", "finCategory", e.recurringId, `“${e.description}” is no longer a monthly bill`);
  } else {
    // Same payee/description already a monthly bill → just link this payment to it.
    const name = (e.party || e.description).slice(0, 80);
    const existing = await db.finRecurring.findFirst({ where: { active: true, OR: [{ name }, ...(e.party ? [{ party: e.party }] : [])] } });
    const b = existing ?? await db.finRecurring.create({ data: { name, amount: e.amount, dayOfMonth: Math.min(28, Math.max(1, e.date.getDate())), categoryId: e.categoryId, accountId: e.accountId, party: e.party?.slice(0, 120) ?? null, lastPaid: e.date.toISOString().slice(0, 7) } });
    await db.finEntry.update({ where: { id: e.id }, data: { recurringId: b.id } });
    await audit(user.id, "create", "finCategory", b.id, `Marked “${e.description}” as monthly bill ${b.name}`);
  }
  revalidatePath("/finance/entries"); revalidatePath("/finance/bills");
}

/** Monthly bills → Found in your entries: add a suggested bill; its past payments are linked so they show as paid. */
export async function addSuggestedBill(key: string) {
  const user = await requirePermission("finance.bills", "create");
  const { suggestBills } = await import("@/lib/bill-suggest");
  const s = (await suggestBills()).find((x) => x.key === key);
  if (!s) return { error: "Already added or not found." };
  const last = s.last.date.toISOString().slice(0, 7);
  const b = await db.finRecurring.create({ data: { name: s.name.slice(0, 80), amount: s.amount, dayOfMonth: Math.min(28, Math.max(1, s.day)), categoryId: s.categoryId, accountId: s.accountId, party: s.party?.slice(0, 120) ?? null, lastPaid: last } });
  await db.finEntry.updateMany({ where: { id: { in: s.entryIds } }, data: { recurringId: b.id } });
  await audit(user.id, "create", "finCategory", b.id, `Added monthly bill ${b.name} (${pkr(b.amount)}) from ${s.entryIds.length} past entries`);
  revalidatePath("/finance/bills");
  return { ok: true };
}
/** "Not a monthly bill": stop suggesting it. */
export async function dismissSuggestedBill(key: string) {
  await requirePermission("finance.bills", "create");
  const { DISMISSED_KEY } = await import("@/lib/bill-suggest");
  const row = await db.setting.findUnique({ where: { key: DISMISSED_KEY } });
  const value = JSON.stringify([...new Set([...JSON.parse(row?.value || "[]"), key])]);
  await db.setting.upsert({ where: { key: DISMISSED_KEY }, update: { value }, create: { key: DISMISSED_KEY, value } });
  revalidatePath("/finance/bills");
  return { ok: true };
}

/** Turn an existing entry into a monthly bill. */
export async function makeBill(fd: FormData) {
  const user = await requirePermission("finance.bills", "create");
  const e = await db.finEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e) return;
  const b = await db.finRecurring.create({ data: { name: e.party || e.description.slice(0, 80), amount: e.amount, dayOfMonth: e.date.getDate(), categoryId: e.categoryId, accountId: e.accountId, party: e.party, lastPaid: e.date.toISOString().slice(0, 7) } });
  await db.finEntry.update({ where: { id: e.id }, data: { recurringId: b.id } });
  await audit(user.id, "create", "finCategory", b.id, `Made ${b.name} a monthly bill`);
  redirect(`/finance/bills?edit=${b.id}`);
}

/** Warn approvers when this payment takes a holder below their low-cash level. */
async function checkLowCash(accountId: string, amount: number) {
  const h = (await balances()).find((a) => a.id === accountId);
  if (!h?.lowAlert || h.balance >= h.lowAlert || h.balance + amount < h.lowAlert) return;
  for (const uid of await financeApproverIds()) await notify(uid, `${h.name} is low on cash: ${pkr(h.balance)}`, { body: `Below the ${pkr(h.lowAlert)} level. Top it up from Money holders.`, link: "/finance/holders" });
}

/** Ask for more cash for a holder (e.g. Bushra's petty cash running low). */
export async function requestTopup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.holders", "create");
  const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || 0;
  const a = await db.finAccount.findUnique({ where: { id: str(fd, "accountId") } });
  if (!a) return { error: "Choose the holder." };
  if (!(amount > 0)) return { error: "Enter the amount needed." };
  const t = await db.finTopup.create({ data: { accountId: a.id, amount, note: str(fd, "note").slice(0, 300) || null, requestedById: user.id } });
  for (const uid of await financeApproverIds()) if (uid !== user.id) await notify(uid, `Top-up request: ${pkr(amount)} for ${a.name}`, { body: `${user.name}${t.note ? `: ${t.note}` : ""}`, link: "/finance/holders" });
  await audit(user.id, "create", "finAccount", a.id, `Requested a ${pkr(amount)} top-up for ${a.name}`);
  revalidatePath("/finance/holders");
  redirect("/finance/holders");
}

/** Approve (money goes from the chosen holder, or comes in from outside) or reject a top-up request. */
export async function decideTopup(fd: FormData) {
  const user = await requirePermission("finance.holders", "approve");
  const t = await db.finTopup.findUnique({ where: { id: str(fd, "id") }, include: { account: true } });
  if (!t || t.status !== "pending") return;
  if (!(await db.finTopup.updateMany({ where: { id: t.id, status: "pending" }, data: { status: "deciding" } })).count) return;
  if (str(fd, "op") === "reject") {
    await db.finTopup.update({ where: { id: t.id }, data: { status: "rejected", decidedById: user.id, decidedAt: new Date() } });
    if (t.requestedById) await notify(t.requestedById, `Top-up of ${pkr(t.amount)} for ${t.account.name} was not approved`, { link: "/finance/holders" });
  } else {
    const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || t.amount;
    const from = str(fd, "fromId");
    const e = await db.finEntry.create({ data: from
      ? { kind: "transfer", amount, date: new Date(), accountId: from, toAccountId: t.accountId, description: `Top-up for ${t.account.name}`, createdById: user.id, approvedById: user.id, approvedAt: new Date() }
      : { kind: "in", amount, date: new Date(), accountId: t.accountId, description: "Top-up approved", party: str(fd, "party") || null, createdById: user.id, approvedById: user.id, approvedAt: new Date() } });
    await db.finTopup.update({ where: { id: t.id }, data: { status: "approved", decidedById: user.id, decidedAt: new Date(), entryId: e.id, amount } });
    if (t.requestedById) await notify(t.requestedById, `Top-up approved: ${pkr(amount)} for ${t.account.name}`, { body: "Attach the transfer screenshot on the entry.", link: `/finance/entries/${e.id}` });
  }
  await audit(user.id, "update", "finAccount", t.accountId, `${str(fd, "op") === "reject" ? "Rejected" : "Approved"} top-up of ${pkr(t.amount)} for ${t.account.name}`);
  refresh();
}

/** Pay back someone the company owes (negative balance): a transfer from the chosen holder. */
export async function settleHolder(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.holders", "create");
  const to = await db.finAccount.findUnique({ where: { id: str(fd, "id") } });
  const from = str(fd, "fromId");
  const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || 0;
  if (!to || !from || from === to.id) return { error: "Choose who pays them back." };
  if (!(await holderAllowed(user, from)) || !(await transferToAllowed(user, to.id))) return { error: "You can't send money between those holders (Finance → Settings → Who can use what)." };
  if (!(amount > 0)) return { error: "Enter the amount." };
  const e = await db.finEntry.create({ data: { kind: "transfer", amount, date: new Date(), accountId: from, toAccountId: to.id, description: `Paid back to ${to.name}`, notes: str(fd, "note") || null, createdById: user.id } });
  await audit(user.id, "create", "finEntry", e.id, `Paid back ${pkr(amount)} to ${to.name}`);
  refresh();
  redirect(`/finance/entries/${e.id}`);
}

/** Use the payee's existing spelling when the same name is typed differently. */
async function samePayee(name: string) {
  if (!name) return null;
  const key = payeeKey(name);
  const known = await db.finEntry.findMany({ where: { party: { not: null } }, select: { party: true }, distinct: ["party"], take: 5000 });
  return known.find((k) => k.party && payeeKey(k.party) === key)?.party ?? name;
}

/** Payees: rename one or merge several spellings into one name. */
export async function mergePayees(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.payees", "edit");
  const names = fd.getAll("names").map(String).filter(Boolean);
  const to = str(fd, "to").slice(0, 120);
  if (!names.length) return { error: "Tick the names to merge." };
  if (to.length < 2) return { error: "Write the correct name." };
  const r = await db.finEntry.updateMany({ where: { party: { in: names } }, data: { party: to } });
  await db.finRecurring.updateMany({ where: { party: { in: names } }, data: { party: to } });
  await audit(user.id, "update", "finEntry", null, `Payees ${names.join(", ")} → ${to} (${r.count} entries)`);
  refresh();
  revalidatePath("/finance/payees");
  return { ok: true, message: `${r.count} entries now say “${to}”.` };
}

/** Pay an approved HR expense claim in cash from a holder: records the expense (with the claim's receipt) and marks the claim paid so payroll skips it. */
export async function payClaim(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.claims", "create");
  const c = await db.expense.findUnique({ where: { id: str(fd, "id") }, include: { employee: true } });
  const accountId = str(fd, "accountId");
  if (!c || c.status !== "approved" || c.runId) return { error: "This claim is no longer waiting for payment." };
  if (!accountId) return { error: "Choose who pays it." };
  if (!(await holderAllowed(user, accountId))) return { error: "You can only use your own office's money holders." };
  // Mark it paid first, so a double click can't pay the same claim twice.
  if (!(await db.expense.updateMany({ where: { id: c.id, status: "approved", runId: null }, data: { status: "paid" } })).count) return { error: "This claim was just paid." };
  const { categoryForClaim } = await import("@/lib/finance");
  const e = await db.finEntry.create({ data: {
    status: await autoStatus(user, c.amount), kind: "expense", amount: c.amount, date: new Date(), accountId, categoryId: await categoryForClaim(c.category), description: `Claim: ${c.category}${c.description ? ` — ${c.description}` : ""} (${c.employee.fullName})`,
    party: c.employee.fullName, sourceType: "expense", sourceId: c.id, createdById: user.id,
  } });
  if (c.receipt) await db.finProof.create({ data: { entryId: e.id, path: c.receipt, name: "Claim receipt", createdById: user.id } });
  if (c.employee.userId) await notify(c.employee.userId, `Your ${c.category} claim of ${pkr(c.amount)} was paid`, { link: "/me/expenses" });
  await audit(user.id, "create", "finEntry", e.id, `Paid claim of ${c.employee.fullName}: ${pkr(c.amount)}`);
  refresh();
  revalidatePath("/finance/claims");
  return { ok: true, message: `Paid ${pkr(c.amount)} to ${c.employee.fullName}.` };
}

/** Record a paid HR payroll month in Finance as one salary expense (only the part not already entered by hand). */
export async function recordPayroll(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.payroll", "create");
  const run = await db.payrollRun.findUnique({ where: { id: str(fd, "id") } });
  const accountId = str(fd, "accountId");
  const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || 0;
  if (!run) return { error: "Payroll month not found." };
  if (!accountId) return { error: "Choose the account the salaries were paid from." };
  if (!(await holderAllowed(user, accountId))) return { error: "You can only use your own office's money holders." };
  if (!(amount > 0)) return { error: "Nothing to record." };
  if (await db.finEntry.findFirst({ where: { sourceType: "payroll", sourceId: run.id } })) return { error: "This month is already recorded." };
  const main = await db.finCategory.findFirst({ where: { parentId: null, name: "Employee & HR" } });
  const sal = main && (await db.finCategory.findFirst({ where: { parentId: main.id, name: "Salaries" } }));
  const [y, m] = run.month.split("-").map(Number);
  const e = await db.finEntry.create({ data: {
    kind: "expense", amount, date: run.paidAt ?? new Date(y!, m!, 0, 12), accountId, categoryId: sal?.id ?? main?.id ?? null,
    description: `Salaries ${run.month} (HR payroll)`, party: "Staff salaries", sourceType: "payroll", sourceId: run.id, createdById: user.id,
  } });
  await audit(user.id, "create", "finEntry", e.id, `Recorded payroll ${run.month} in Finance: ${pkr(amount)}`);
  refresh();
  revalidatePath("/finance/payroll");
  return { ok: true, message: `Recorded ${pkr(amount)}. Attach the bank transfer sheet on the entry.` };
}

/** Day-end cash count: what was physically counted vs what AMS calculated. A difference can be booked as cash short / extra. */
export async function saveCashCount(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.cashcount", "create");
  const accountId = str(fd, "accountId");
  const counted = parseFloat(str(fd, "counted").replace(/,/g, ""));
  if (!accountId) return { error: "Choose whose cash you counted." };
  if (!(await holderAllowed(user, accountId))) return { error: "You can only count your own office's cash." };
  if (Number.isNaN(counted)) return { error: "Enter the cash you counted." };
  const h = (await balances()).find((a) => a.id === accountId);
  if (!h) return { error: "Holder not found." };
  const diff = Math.round((counted - h.balance) * 100) / 100;
  const note = str(fd, "note").slice(0, 300) || null;
  if (diff !== 0 && !note) return { error: `Counted cash is ${pkr(Math.abs(diff))} ${diff < 0 ? "less" : "more"} than AMS shows. Write the reason (e.g. forgot to enter a bill).` };
  await db.finCashCount.create({ data: { accountId, date: new Date(), counted, expected: h.balance, note, createdById: user.id } });
  if (diff !== 0 && fd.get("book") === "on") {
    const misc = await db.finCategory.findFirst({ where: { parentId: null, name: "Miscellaneous" } });
    await db.finEntry.create({ data: diff < 0
      ? { kind: "expense", amount: -diff, date: new Date(), accountId, categoryId: misc?.id ?? null, description: `Cash short at count: ${note}`, createdById: user.id }
      : { kind: "in", amount: diff, date: new Date(), accountId, description: `Extra cash at count: ${note}`, createdById: user.id } });
  }
  if (Math.abs(diff) >= 1000) for (const uid of await financeApproverIds()) if (uid !== user.id) await notify(uid, `Cash count difference: ${h.name} ${diff < 0 ? "short" : "extra"} ${pkr(Math.abs(diff))}`, { body: note ?? undefined, link: "/finance/cash-count" });
  await audit(user.id, "create", "finAccount", accountId, `Cash count ${h.name}: counted ${pkr(counted)}, AMS ${pkr(h.balance)}${diff ? ` (${diff < 0 ? "short" : "extra"} ${pkr(Math.abs(diff))})` : " — matches"}`);
  refresh();
  revalidatePath("/finance/cash-count");
  return { ok: true, message: diff === 0 ? "Matches exactly." : `Saved with a difference of ${pkr(Math.abs(diff))}.` };
}

/** Give an advance / loan to an employee: creates the HR loan (installments come off salary) and the Finance payout. */
export async function giveAdvance(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.advances", "create");
  const loanId = str(fd, "loanId");
  const accountId = str(fd, "accountId");
  if (!accountId) return { error: "Choose who pays it out." };
  if (!(await holderAllowed(user, accountId))) return { error: "You can only use your own office's money holders." };
  let loan;
  if (loanId) {
    loan = await db.loan.findUnique({ where: { id: loanId }, include: { employee: true } });
    if (!loan || loan.status !== "active") return { error: "This loan is not approved / active." };
  } else {
    const emp = await db.employee.findUnique({ where: { id: str(fd, "employeeId") } });
    const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || 0;
    const installment = parseFloat(str(fd, "installment").replace(/,/g, "")) || amount;
    const startMonth = /^\d{4}-\d{2}$/.test(str(fd, "startMonth")) ? str(fd, "startMonth") : "";
    if (!emp) return { error: "Choose the employee." };
    if (!(amount > 0)) return { error: "Enter the amount." };
    if (!startMonth) return { error: "Choose the first salary month to deduct from." };
    loan = await db.loan.create({ data: { employeeId: emp.id, kind: str(fd, "kind") === "loan" ? "loan" : "advance", amount, installment: Math.min(installment, amount), startMonth, reason: str(fd, "reason") || null, status: "active" }, include: { employee: true } });
  }
  if (await db.finEntry.findFirst({ where: { sourceType: "loan", sourceId: loan.id } })) return { error: "Already paid out." };
  const main = await db.finCategory.findFirst({ where: { parentId: null, name: "Employee & HR" } });
  const sub = main && (await db.finCategory.findFirst({ where: { parentId: main.id, name: "Advance/Loan" } }));
  const e = await db.finEntry.create({ data: { status: await autoStatus(user, loan.amount), kind: "expense", amount: loan.amount, date: new Date(), accountId, categoryId: sub?.id ?? main?.id ?? null, description: `${loan.kind === "loan" ? "Loan" : "Advance"} to ${loan.employee.fullName}${loan.reason ? ` — ${loan.reason}` : ""}`, party: loan.employee.fullName, sourceType: "loan", sourceId: loan.id, createdById: user.id } });
  await audit(user.id, "create", "finEntry", e.id, `Paid ${loan.kind} of ${pkr(loan.amount)} to ${loan.employee.fullName}`);
  if (loan.employee.userId) await notify(loan.employee.userId, `Your ${loan.kind} of ${pkr(loan.amount)} was paid`, { body: `${pkr(loan.installment)} per month from your ${loan.startMonth} salary.`, link: "/me/expenses" });
  refresh();
  revalidatePath("/finance/advances");
  return { ok: true, message: `Paid ${pkr(loan.amount)} to ${loan.employee.fullName}.` };
}

/** A supplier bill not paid yet (what the company owes a vendor). */
export async function savePayable(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.vendors", "create");
  const party = await samePayee(str(fd, "party").slice(0, 120));
  const amount = parseFloat(str(fd, "amount").replace(/,/g, "")) || 0;
  const billDate = new Date(`${str(fd, "billDate")}T12:00:00`);
  const due = str(fd, "dueDate") ? new Date(`${str(fd, "dueDate")}T12:00:00`) : null;
  if (!party) return { error: "Who is the supplier?" };
  if (!(amount > 0)) return { error: "Enter the bill amount." };
  if (Number.isNaN(billDate.getTime())) return { error: "Enter the bill date." };
  let proof: string | null = null;
  const f = [...fd.getAll("proofs"), ...fd.getAll("photo")].find((x): x is File => x instanceof File && x.size > 0);
  if (f) { const r = await saveUpload(f, "finance", { maxBytes: 10_000_000, allowPdf: true, toPdf: true }); if ("error" in r) return { error: r.error }; proof = r.path; }
  const p = await db.finPayable.create({ data: { party, description: str(fd, "description").slice(0, 200) || "Bill", amount, billDate, dueDate: due, categoryId: str(fd, "categoryId") || null, proof, createdById: user.id } });
  await audit(user.id, "create", "finEntry", p.id, `Supplier bill from ${party}: ${pkr(amount)}`);
  revalidatePath("/finance/vendors");
  return { ok: true, message: `Bill from ${party} saved.` };
}

/** Pay a supplier bill: records the expense (bill attached as proof) and closes the bill. */
export async function payPayable(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.vendors", "create");
  const p = await db.finPayable.findUnique({ where: { id: str(fd, "id") } });
  const accountId = str(fd, "accountId");
  if (!p || p.status !== "open") return { error: "This bill is not open." };
  if (!accountId) return { error: "Choose who pays it." };
  if (!(await holderAllowed(user, accountId))) return { error: "You can only use your own office's money holders." };
  if (!(await db.finPayable.updateMany({ where: { id: p.id, status: "open" }, data: { status: "paid" } })).count) return { error: "This bill was just paid." };
  const e = await db.finEntry.create({ data: { status: await autoStatus(user, p.amount), kind: "expense", amount: p.amount, date: new Date(), accountId, categoryId: p.categoryId, description: `${p.description} (${p.party})`, party: p.party, sourceType: "payable", sourceId: p.id, createdById: user.id } });
  if (p.proof) await db.finProof.create({ data: { entryId: e.id, path: p.proof, name: "Supplier bill", createdById: user.id } });
  await db.finPayable.update({ where: { id: p.id }, data: { entryId: e.id } });
  await audit(user.id, "create", "finEntry", e.id, `Paid ${p.party} bill ${pkr(p.amount)}`);
  refresh();
  revalidatePath("/finance/vendors");
  return { ok: true, message: `Paid ${pkr(p.amount)} to ${p.party}.` };
}

export async function cancelPayable(fd: FormData) {
  const user = await requirePermission("finance.vendors", "delete");
  const p = await db.finPayable.findUnique({ where: { id: str(fd, "id") } });
  if (!p || p.status !== "open") return;
  await db.finPayable.update({ where: { id: p.id }, data: { status: "cancelled" } });
  await audit(user.id, "delete", "finEntry", p.id, `Cancelled ${p.party} bill ${pkr(p.amount)}`);
  revalidatePath("/finance/vendors");
}

/** Upload a bank / JazzCash / Easypaisa statement (Excel or CSV) for a holder and match it to entries. */
export async function uploadStatement(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.bank", "import");
  const accountId = str(fd, "accountId");
  const file = fd.get("file");
  if (!accountId) return { error: "Choose the account this statement is for." };
  if (!(await holderAllowed(user, accountId))) return { error: "You can only use your own office's accounts." };
  if (!(file instanceof File) || !file.size) return { error: "Choose the statement file (.xlsx or .csv)." };
  if (!/\.(xlsx|csv)$/i.test(file.name)) return { error: "Save the statement as Excel (.xlsx) or CSV first." };
  try {
    const { readStatement, importStatement } = await import("@/lib/finance-bank");
    const lines = await readStatement(file.name, await file.arrayBuffer());
    if (!lines.length) return { error: "No transactions found in the file." };
    const r = await importStatement(accountId, lines);
    await audit(user.id, "import", "finImport", accountId, `Bank statement ${file.name}: ${r.added} new lines, ${r.matched} matched`);
    revalidatePath("/finance/bank");
    return { ok: true, message: `${lines.length} lines read · ${r.added} new · ${r.matched} matched to entries.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read the file." };
  }
}

/** A bank line with no entry: create the entry from it, link it to an existing entry (a suggested match), ignore it,
 * or add entries for every line with a learned category in one go. */
export async function bankLineAction(fd: FormData) {
  const user = await requirePermission("finance.bank", "create");
  const bank = await import("@/lib/finance-bank");
  const op = str(fd, "op");
  if (op === "bulk") {
    // Every open line on this holder that a learned rule recognises (expenses only), with that category / payee.
    const accountId = str(fd, "accountId");
    const open = await db.finBankLine.findMany({ where: { accountId, entryId: null, ignored: false, direction: "out" } });
    const rules = await bank.ruleSuggestions(open);
    let n = 0;
    for (const l of open) {
      const r = rules.get(l.id);
      if (!r?.categoryId) continue;
      const e = await db.finEntry.create({ data: { status: await autoStatus(user, l.amount), kind: "expense", amount: l.amount, date: l.date, accountId: l.accountId, categoryId: r.categoryId, party: r.party, description: l.description, sourceType: "bank", sourceId: l.id, createdById: user.id } });
      await db.finBankLine.update({ where: { id: l.id }, data: { entryId: e.id } });
      await db.finBankRule.update({ where: { id: r.id }, data: { uses: { increment: 1 } } }).catch(() => {});
      n++;
    }
    await audit(user.id, "create", "finEntry", accountId, `${n} entries added from bank lines (learned categories)`);
    revalidatePath("/finance/bank");
    return;
  }
  const l = await db.finBankLine.findUnique({ where: { id: str(fd, "id") } });
  if (!l || l.entryId) return;
  if (op === "ignore") await db.finBankLine.update({ where: { id: l.id }, data: { ignored: true } });
  else if (op === "rematch") await bank.matchLines(l.accountId);
  else if (op === "match") {
    const entryId = str(fd, "entryId");
    if (entryId && !(await db.finBankLine.findFirst({ where: { entryId } }))) {
      await db.finBankLine.update({ where: { id: l.id }, data: { entryId } });
      await audit(user.id, "update", "finBankLine", l.id, `Matched bank line ${l.description} to an entry`);
    }
  } else {
    const categoryId = str(fd, "categoryId") || null, party = str(fd, "party").slice(0, 120) || null;
    const e = await db.finEntry.create({ data: l.direction === "out"
      ? { status: await autoStatus(user, l.amount), kind: "expense", amount: l.amount, date: l.date, accountId: l.accountId, categoryId, party, description: l.description, sourceType: "bank", sourceId: l.id, createdById: user.id }
      : { kind: "in", amount: l.amount, date: l.date, accountId: l.accountId, party, description: l.description, sourceType: "bank", sourceId: l.id, createdById: user.id } });
    await db.finBankLine.update({ where: { id: l.id }, data: { entryId: e.id } });
    // Learn it: the next "K ELECTRIC …" line gets the same category and payee suggested.
    if (!(await disabledFeatures()).has("fin-bankrules")) await bank.learnRule(l.description, categoryId, party).catch(() => {});
    await audit(user.id, "create", "finEntry", e.id, `Entry from bank line: ${l.description} ${pkr(l.amount)}`);
  }
  revalidatePath("/finance/bank");
}

/** "Add bill" straight from the entries list (one file or photo). */
export async function quickProof(fd: FormData): Promise<string | null> {
  const r = await addProof(undefined, fd);
  return r?.error ?? null;
}

/** The view (holder, sort, filters) the Entries list opens on for this user; empty = remove. */
export async function setDefaultView(fd: FormData) {
  const user = await requirePermission("finance");
  const key = `fin.defaultView.${user.id}`;
  const view = str(fd, "view").slice(0, 300);
  await db.setting.deleteMany({ where: { key: `fin.defaultHolder.${user.id}` } });
  if (view) await db.setting.upsert({ where: { key }, update: { value: view }, create: { key, value: view } });
  else await db.setting.deleteMany({ where: { key } });
  revalidatePath("/finance/entries");
}

/** Finance → Cards: add or change a company payment card. */
export async function saveCard(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id");
  const user = await requirePermission("finance.cards", id ? "edit" : "create");
  const name = str(fd, "name").slice(0, 80);
  if (name.length < 2) return { error: "Give the card a name, e.g. Meezan Visa." };
  const last4 = str(fd, "last4").replace(/\D/g, "").slice(-4) || null;
  const lim = parseFloat(str(fd, "limit").replace(/,/g, ""));
  const data = { name, last4, kind: str(fd, "kind") === "credit" ? "credit" : "debit", holder: str(fd, "holder").slice(0, 80) || null, accountId: str(fd, "accountId") || null, limit: Number.isFinite(lim) && lim > 0 ? lim : null, active: fd.get("active") !== "off" };
  if (id) await db.finCard.update({ where: { id }, data }); else await db.finCard.create({ data });
  await audit(user.id, id ? "update" : "create", "finCard", id || null, `${id ? "Updated" : "Added"} card ${name}${last4 ? ` ••${last4}` : ""}`);
  revalidatePath("/finance/cards"); revalidatePath("/finance/entries");
  redirect("/finance/cards");
}

export async function toggleCard(fd: FormData) {
  const user = await requirePermission("finance.cards", "edit");
  const c = await db.finCard.findUnique({ where: { id: str(fd, "id") } });
  if (!c) return;
  await db.finCard.update({ where: { id: c.id }, data: { active: !c.active } });
  await audit(user.id, "update", "finCard", c.id, `${c.active ? "Switched off" : "Switched on"} card ${c.name}`);
  revalidatePath("/finance/cards");
}

/** Entries list → tick rows → one action: category, paid by, add tag, verify proof, or delete. Closed months and
 *  entries the person can't see are left alone. */
export async function bulkEntries(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = fd.getAll("ids").map(String);
  const op = str(fd, "op"), value = str(fd, "value");
  if (!ids.length) return { error: "Tick at least one entry." };
  const cfg = await financeConfig();
  const lim = listLimit(user);
  const rows = await db.finEntry.findMany({ where: { AND: [{ id: { in: ids } }, ...(lim ? [lim] : [])] } });
  const modOf = (e: (typeof rows)[number]) => (e.personal ? "finance.personal" : "finance");
  const need = op === "delete" ? "delete" : op === "verify" || op === "approve" ? "approve" : "edit";
  const ok = rows.filter((e) => !isClosed(e.date, cfg) && can(user, need === "approve" ? "finance" : modOf(e), need));
  if (!ok.length) return { error: "None of these can be changed (closed month or no access)." };
  if (ok.length >= 5 || op === "delete") await (await import("@/lib/data-safety")).safetySnapshot("finance", `bulk ${op}`);
  let n = 0;
  if (op === "category") {
    const cat = await db.finCategory.findUnique({ where: { id: value }, include: { parent: true } });
    if (!cat) return { error: "Choose the category." };
    const exp = ok.filter((e) => e.kind === "expense");
    // The entry follows its category: a Sir personal category makes it personal, a company one makes it company spending.
    const toPersonal = !!(cat.personal || cat.parent?.personal);
    if (exp.some((e) => e.personal !== toPersonal) && !can(user, "finance.personal", "edit")) return { error: "Moving entries between company and Sir personal needs Sir personal access." };
    n = (await db.finEntry.updateMany({ where: { id: { in: exp.map((e) => e.id) } }, data: { categoryId: cat.id, personal: toPersonal } })).count;
  } else if (op === "holder") {
    if (!(await holderAllowed(user, value, null))) return { error: "You can't use that money holder." };
    const list = ok.filter((e) => e.toAccountId !== value);
    n = (await db.finEntry.updateMany({ where: { id: { in: list.map((e) => e.id) } }, data: { accountId: value } })).count;
  } else if (op === "tag") {
    for (const e of ok) { await db.finEntry.update({ where: { id: e.id }, data: { tags: cleanTags(`${e.tags ?? ""},${value}`) } }); n++; }
  } else if (op === "verify") {
    n = (await db.finEntry.updateMany({ where: { id: { in: ok.map((e) => e.id) }, verifiedAt: null }, data: { verifiedAt: new Date(), verifiedById: user.id } })).count;
  } else if (op === "approve") {
    n = (await db.finEntry.updateMany({ where: { id: { in: ok.map((e) => e.id) }, status: "pending" }, data: { status: "approved" } })).count;
  } else if (op === "delete") {
    for (const e of ok) {
      await db.finEntry.delete({ where: { id: e.id } });
      if (e.sourceType === "expense" && e.sourceId) await db.expense.updateMany({ where: { id: e.sourceId, status: "paid", runId: null }, data: { status: "approved" } });
      if (e.sourceType === "payable" && e.sourceId) await db.finPayable.updateMany({ where: { id: e.sourceId }, data: { status: "open", entryId: null } });
      await db.finBankLine.updateMany({ where: { entryId: e.id }, data: { entryId: null } });
      await db.finTopup.updateMany({ where: { entryId: e.id }, data: { entryId: null } });
      n++;
    }
  } else return { error: "Choose an action." };
  await audit(user.id, op === "delete" ? "delete" : "update", "finEntry", null, `Bulk ${op} on ${n} entr${n === 1 ? "y" : "ies"}`);
  refresh();
  const skipped = ids.length - n;
  return { ok: true, message: `${n} entr${n === 1 ? "y" : "ies"} updated${skipped > 0 ? ` · ${skipped} skipped (closed month, no access or not applicable)` : ""}.` };
}

/** Finance → Settings → Who can use what: one person's money holders and categories (nothing ticked = no limit). */
export async function saveUserLimit(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.settings", "edit");
  const { USER_LIMITS_KEY, financeUserLimits } = await import("@/lib/finance");
  const who = str(fd, "userId");
  const target = await db.user.findUnique({ where: { id: who }, select: { id: true, name: true } });
  if (!target) return { error: "Person not found." };
  const all = await financeUserLimits();
  const holders = fd.getAll("holder").map(String).filter(Boolean);
  const categories = fd.getAll("category").map(String).filter(Boolean);
  const transferTo = fd.getAll("transferTo").map(String).filter(Boolean);
  if (holders.length || categories.length || transferTo.length) all[who] = { holders, categories, transferTo }; else delete all[who];
  const value = JSON.stringify(all);
  await db.setting.upsert({ where: { key: USER_LIMITS_KEY }, update: { value }, create: { key: USER_LIMITS_KEY, value } });
  await audit(user.id, "update", "setting", null, `Finance: ${target.name} can use ${holders.length || "all"} holder(s), ${categories.length || "all"} categor(ies), transfers to ${transferTo.length || "anyone"}`);
  revalidatePath("/finance/settings"); revalidatePath("/finance/entries"); revalidatePath("/finance/quick");
  return { ok: true, message: `Saved for ${target.name}.` };
}

/** Finance → Check against my sheet: match every row of the workbook with AMS (nothing is saved). */
export async function reconcileSheet(fd: FormData) {
  const user = await requirePermission("finance.import", "import");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose your Excel file (.xlsx)." };
  if (!/\.xlsx$/i.test(file.name)) return { error: "Only .xlsx files can be checked." };
  if (file.size > 20_000_000) return { error: "File is larger than 20 MB." };
  const { SHEET_TYPES } = await import("@/lib/finance-import");
  const sheets = SHEET_TYPES.map(([k]) => k).filter((k) => fd.get(`sheet_${k}`) === "on");
  const fromRaw = str(fd, "from");
  const from = fromRaw ? new Date(`${fromRaw}T00:00:00Z`) : null;
  try {
    const { reconcileWorkbook } = await import("@/lib/finance-reconcile");
    return { ok: true as const, result: await reconcileWorkbook(await file.arrayBuffer(), user.id, { from, sheets: sheets.length ? sheets : undefined }) };
  } catch (e) {
    return { error: `Could not read the file: ${e instanceof Error ? e.message : "unknown error"}` };
  }
}

/** Import only the rows ticked on the sheet check. */
export async function importPickedRows(fd: FormData) {
  const user = await requirePermission("finance.import", "import");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the file again." };
  const keys = new Set(fd.getAll("key").map(String).filter(Boolean));
  if (!keys.size) return { error: "Tick the rows to import." };
  const { importExpenseWorkbook } = await import("@/lib/finance-import");
  const r = await importExpenseWorkbook(await file.arrayBuffer(), user.id, { onlyKeys: keys });
  await audit(user.id, "import", "finImport", null, `Imported ${r.added} missing entr(ies) from ${file.name} after the sheet check`);
  revalidatePath("/finance"); revalidatePath("/finance/entries");
  return { ok: true as const, added: r.added, message: `Added ${r.added} entr${r.added === 1 ? "y" : "ies"} to AMS.` };
}

/** Sir personal → Delete all (Super Admin, typed DELETE): removes every Sir personal entry so the sheet can be imported fresh. Copies go to the Recycle bin. */
export async function deleteAllPersonal(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("finance.personal", "delete");
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can delete all Sir personal entries." };
  if (str(fd, "confirm").toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  await (await import("@/lib/data-safety")).safetySnapshot("finance", "delete all sir personal");
  const ids = (await db.finEntry.findMany({ where: { personal: true }, select: { id: true } })).map((e) => e.id);
  if (!ids.length) return { ok: true, message: "There are no Sir personal entries." };
  await db.finBankLine.updateMany({ where: { entryId: { in: ids } }, data: { entryId: null } });
  await db.finTopup.updateMany({ where: { entryId: { in: ids } }, data: { entryId: null } });
  const { count } = await db.finEntry.deleteMany({ where: { id: { in: ids } } });
  await audit(user.id, "delete", "finEntry", null, `Deleted all ${count} Sir personal entries`);
  refresh(); revalidatePath("/finance/personal");
  return { ok: true, message: `Deleted ${count} Sir personal entries. Import the sheet again (Finance → Import, tick Sir Personal, empty the “Only rows from” box).` };
}
