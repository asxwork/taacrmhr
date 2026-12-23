"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { matchMeta, readBankForMeta, readMetaFile, type BankDebit, type Match, type MetaCampaign, type MetaPayment } from "@/lib/meta-recon";

export type MetaAnalysis = { error?: string; debits: BankDebit[]; payments: MetaPayment[]; campaigns: MetaCampaign[]; matches: Match[]; notes: string[] };

/** Reads the uploaded bank statement(s) and Meta file(s); nothing is saved. */
export async function analyzeMeta(fd: FormData): Promise<MetaAnalysis> {
  await requirePermission("finance", "create");
  const empty: MetaAnalysis = { debits: [], payments: [], campaigns: [], matches: [], notes: [] };
  const bankFiles = fd.getAll("bank").filter((f): f is File => f instanceof File && f.size > 0);
  const metaFiles = fd.getAll("meta").filter((f): f is File => f instanceof File && f.size > 0);
  if (!metaFiles.length && !bankFiles.length) return { ...empty, error: "Add your Meta report and/or your bank statement." };
  const notes: string[] = [];
  let debits: BankDebit[] = [], payments: MetaPayment[] = [], campaigns: MetaCampaign[] = [];
  for (const f of bankFiles) {
    if (/\.pdf$/i.test(f.name)) { notes.push(`${f.name}: PDF statements can't be read — download the statement as Excel or CSV from your bank's app.`); continue; }
    try {
      const r = await readBankForMeta(f.name, await f.arrayBuffer());
      debits = debits.concat(r.debits);
      notes.push(`${f.name}: ${r.debits.length} Meta / Facebook debit(s) found among ${r.total} payments out.`);
    } catch (e) { notes.push(`${f.name}: ${(e as Error).message}`); }
  }
  for (const f of metaFiles) {
    try {
      const r = await readMetaFile(f.name, await f.arrayBuffer());
      if (r.kind === "unknown") { notes.push(`${f.name}: not a Meta export AMS knows (use Billing → Reports → “Invoice and campaign”).`); continue; }
      payments = payments.concat(r.payments); campaigns = campaigns.concat(r.campaigns);
      notes.push(`${f.name}: ${r.kind === "invoices" ? `${r.payments.length} invoice(s), ${r.campaigns.length} campaign line(s)` : r.kind === "payments" ? `${r.payments.length} payment(s)` : `${r.campaigns.length} campaign(s)`}.`);
    } catch (e) { notes.push(`${f.name}: ${(e as Error).message}`); }
  }
  // The same invoice in two files counts once.
  const seen = new Set<string>();
  payments = payments.filter((p) => { const k = p.txn ? `t:${p.txn}` : `d:${p.date}:${p.amount}:${p.account}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { debits, payments, campaigns, matches: matchMeta(debits, payments), notes };
}

type Row = { date: string; bankAmount: number | null; metaAmount: number | null; account: string; txn: string; metaTax: number | null };

/**
 * Creates the Finance entries: per matched charge, “Meta Ads · account” for Meta's amount and “Bank charges & tax on
 * Meta” for what the bank took on top. Re-running skips charges already entered (same invoice / date + amount).
 */
export async function createMetaEntries(input: { accountId: string; rows: Row[] }): Promise<{ error?: string; created?: number; skipped?: number }> {
  const user = await requirePermission("finance", "create");
  const acc = await db.finAccount.findUnique({ where: { id: input.accountId } });
  if (!acc) return { error: "Choose who paid (the bank account / card holder)." };
  const cat = async (name: string, parentRe: RegExp) => {
    const found = await db.finCategory.findFirst({ where: { name, personal: false } });
    if (found) return found.id;
    const parent = (await db.finCategory.findMany({ where: { parentId: null, personal: false } })).find((c) => parentRe.test(c.name));
    return (await db.finCategory.create({ data: { name, parentId: parent?.id ?? null } })).id;
  };
  const adsCat = await cat("Meta Ads", /marketing|advert/i);
  const feeCat = await cat("Bank charges & tax", /bank|charges|finance/i);
  let created = 0, skipped = 0;
  for (const r of input.rows.slice(0, 500)) {
    const date = new Date(`${r.date}T12:00:00`);
    if (Number.isNaN(date.getTime())) continue;
    const key = r.txn ? `meta:${r.txn}` : `meta:${r.date}:${r.metaAmount ?? r.bankAmount}:${r.account}`;
    if (await db.finEntry.findUnique({ where: { importKey: key } })) { skipped++; continue; }
    const meta = r.metaAmount ?? r.bankAmount ?? 0;
    if (!(meta > 0)) continue;
    await db.finEntry.create({ data: {
      date, kind: "expense", amount: Math.round(meta * 100) / 100, accountId: acc.id, categoryId: adsCat, party: "Meta Platforms",
      description: `Meta Ads · ${r.account}`.slice(0, 300), importKey: key, sourceType: "meta", tags: "Meta Ads",
      notes: [r.txn && `Meta invoice ${r.txn}`, r.metaTax ? `Incl. Meta's tax Rs ${r.metaTax.toLocaleString("en-PK")}` : null, r.bankAmount ? `Bank debit Rs ${r.bankAmount.toLocaleString("en-PK")}` : "No bank debit matched"].filter(Boolean).join(" · "),
      ...(r.metaTax ? { taxAmount: r.metaTax } : {}),
    } });
    created++;
    const fee = r.bankAmount && r.metaAmount ? Math.round((r.bankAmount - r.metaAmount) * 100) / 100 : 0;
    if (fee > 0) {
      await db.finEntry.create({ data: {
        date, kind: "expense", amount: fee, accountId: acc.id, categoryId: feeCat, party: acc.name,
        description: `Bank charges & tax on Meta payment · ${r.account}`.slice(0, 300), importKey: `metafee:${key.slice(5)}`, sourceType: "meta", tags: "Meta Ads",
        notes: `Bank took Rs ${r.bankAmount!.toLocaleString("en-PK")} for Meta's Rs ${r.metaAmount!.toLocaleString("en-PK")} (${((fee / r.metaAmount!) * 100).toFixed(1)}% extra: FX rate, bank fee, advance tax)`,
      } });
      created++;
    }
  }
  await audit(user.id, "create", "finEntry", null, `Meta ads reconciliation: ${created} entr${created === 1 ? "y" : "ies"} created, ${skipped} already there`);
  revalidatePath("/finance");
  revalidatePath("/finance/entries");
  return { created, skipped };
}
