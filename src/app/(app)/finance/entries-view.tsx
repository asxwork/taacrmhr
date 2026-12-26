import { memo } from "@/lib/memo";
import Link from "@/components/link";
import { format, parse } from "date-fns";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, CalendarDays, Download, Paperclip, Plus, Search, ShieldCheck, Tag, Trash2, Copy, CalendarClock, Lock, FileText, UserRound, Wallet } from "lucide-react";
import { ProofInputs } from "./proof-inputs";
import { EdgeScrollBox } from "@/components/edge-scroll-box";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import type { SessionUser } from "@/lib/auth";
import type { Prisma } from "@prisma/client";
import { categoryTree, ensureFinanceDefaults, entryWhere, financeConfig, holderPick, isClosed, listLimit, ownHolderWhere, transferToWhere, allowedCategories, pkr, tagList } from "@/lib/finance";
import { cn } from "@/lib/utils";
import { ActionForm } from "@/components/action-form";
import { Card, Dialog, EmptyState, Field, PageHeader } from "@/components/ui";
import { BigAmount, SaveWithAmount } from "./entry-pop";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { ConfirmButton } from "@/components/confirm-button";
import { bulkEntries, deleteAllPersonal, deleteEntry, markMonthlyBill, saveEntry, setDefaultView } from "./actions";
import { BulkAll, BulkBar, BulkTick } from "@/components/calls/bulk-bar";
import { SORTS, defaultViewFor, viewQuery } from "./entry-view-prefs";
import { QuickProof } from "./quick-proof";
import { BillFields } from "./bill-fields";

export type EntrySP = { card?: string; sort?: string; party?: string; tag?: string; bill?: string; copy?: string; month?: string; holder?: string; cat?: string; kind?: string; q?: string; proof?: string; status?: string; new?: string; edit?: string; page?: string; wipe?: string };
const PAGE = 50;

/** The entries list (all, or Sir personal) with filters, totals and the add/edit panel. */
export async function EntriesView({ user, sp, personal, base }: { user: SessionUser; sp: EntrySP; personal: boolean; base: string }) {
  // Round 1, together: categories, this user's default view, finance settings and the entry being edited/copied.
  const [, tree, defaultView, cfg, editing, copyRow, bill0] = await Promise.all([
    ensureFinanceDefaults(), categoryTree(), defaultViewFor(user.id), financeConfig(),
    sp.edit ? db.finEntry.findUnique({ where: { id: sp.edit } }) : null,
    sp.copy ? db.finEntry.findUnique({ where: { id: sp.copy } }) : null,
    sp.bill ? db.finRecurring.findUnique({ where: { id: sp.bill } }) : null,
  ]);
  const limit = listLimit(user), hLimit = { ...holderPick(user), ...(await ownHolderWhere(user)) };
  const okCats = await allowedCategories(user);
  // Moving entries between company and Sir personal categories needs Sir personal access.
  const seePersonalCats = user.isSuperAdmin || can(user, "finance.personal", "edit");
  const canPersonal = user.isSuperAdmin || can(user, "finance.personal");
  // Sir personal is now just a category in Entries: picking it lists Mubeen sir's entries; Super Admin can delete them all.
  const catPersonal = !!sp.cat && !!tree.find((c) => c.id === sp.cat || c.subs.some((x) => x.id === sp.cat))?.personal;
  const wipeOk = user.isSuperAdmin && (personal || catPersonal);
  const ew = entryWhere(sp, personal, tree, { bothWithHolder: !personal && (user.isSuperAdmin || can(user, "finance.personal")) });
  const base0: Prisma.FinEntryWhereInput = limit ? { AND: [ew, limit] } : ew;
  const where: Prisma.FinEntryWhereInput = sp.card ? { AND: [base0, { cardId: sp.card }] } : base0;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? parse(sp.month, "yyyy-MM", new Date()) : null;
  const q = sp.q?.trim();
  const page = Math.max(1, Number(sp.page) || 1);
  // Transfers can go to more holders than the person may pay from (e.g. Bushra sends cash to anyone).
  const toHoldersP = db.finAccount.findMany({ where: { active: true, ...holderPick(user), ...(await transferToWhere(user)) }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } });
  const [entries, count, sums, holders, payees, tagRows, cards] = await Promise.all([
    db.finEntry.findMany({ where, include: { account: true, toAccount: true, category: { include: { parent: true } }, _count: { select: { proofs: true } } }, orderBy: SORTS[sp.sort ?? ""]?.[1] ?? SORTS[""]![1], skip: (page - 1) * PAGE, take: PAGE }),
    db.finEntry.count({ where }),
    db.finEntry.groupBy({ by: ["kind"], where: { AND: [where, { status: "approved" }] }, _sum: { amount: true } }),
    db.finAccount.findMany({ where: { active: true, ...hLimit }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    // Payee and tag suggestions scan the whole table: cached, and cleared whenever an entry is saved.
    memo("fin:payees", 10 * 60_000, () => db.finEntry.groupBy({ by: ["party"], where: { party: { not: null } }, _count: true, orderBy: { _count: { party: "desc" } }, take: 400 })),
    memo("fin:tags", 10 * 60_000, () => db.finEntry.findMany({ where: { tags: { not: null } }, select: { tags: true }, distinct: ["tags"], take: 500 })),
    db.finCard.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] }),
  ]);
  const toHolders = await toHoldersP;
  // "Delete all Sir personal": show exactly what would go, per holder, before anyone types DELETE.
  const wipePlan = wipeOk && sp.wipe ? await db.finEntry.groupBy({ by: ["accountId"], where: { personal: true }, _count: true, _sum: { amount: true } }) : [];
  const holderName = new Map((wipePlan.length ? await db.finAccount.findMany({ where: { id: { in: wipePlan.map((w) => w.accountId) } }, select: { id: true, name: true } }) : []).map((h) => [h.id, h.name]));
  const cardName = new Map(cards.map((c) => [c.id, `${c.name}${c.last4 ? ` ••${c.last4}` : ""}`]));
  const allTags = [...new Set(tagRows.flatMap((t) => tagList(t.tags)))].sort();
  const total = (k: string) => sums.find((s) => s.kind === k)?._sum.amount ?? 0;
  const keep = { card: sp.card, sort: sp.sort, month: sp.month, holder: sp.holder, cat: sp.cat, kind: sp.kind, q: sp.q, proof: sp.proof, status: sp.status, party: sp.party, tag: sp.tag };
  const href = (patch: Partial<EntrySP>) => {
    const p = new URLSearchParams(Object.entries({ ...keep, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `${base}${p.size ? `?${p}` : ""}`;
  };
  const mod = personal ? "finance.personal" : "finance";
  const canAdd = can(user, mod, "create"), canEdit = can(user, mod, "edit"), canDel = can(user, mod, "delete"), canBills = can(user, "finance.bills", "create");
  const canApprove = can(user, "finance", "approve");
  const canBulk = canEdit || canDel || canApprove;
  // Default view (holder, sort, filters) the Entries list opens on for this user: defaultView, loaded above.
  const defaultHolder = new URLSearchParams(defaultView ?? "").get("holder");
  const currentView = viewQuery(sp);
  // Duplicate: a copy of an entry (e.g. last month's K-Electric bill) with today's date and no proof.
  const copy = !editing ? copyRow : null;
  const bill = !editing ? bill0 : null;
  const src = editing ?? copy ?? (bill && { kind: "expense", amount: bill.amount, accountId: bill.accountId ?? "", toAccountId: null, categoryId: bill.categoryId, description: `${bill.name} · ${format(new Date(), "MMMM yyyy")}`, party: bill.party, notes: null, date: new Date() });
  const newKind = copy ? copy.kind : bill ? "expense" : sp.new === "in" || sp.new === "transfer" ? sp.new : sp.new ? "expense" : null;
  const formKind = editing?.kind ?? newKind;
  const proofRequired = cfg.proofAbove > 0 ? `Required for ${pkr(cfg.proofAbove)} and above` : "Bill, receipt or transfer screenshot. Your boss sees it on the entry.";
  const catName = (c: { name: string; parent: { name: string } | null } | null) => (c ? (c.parent ? `${c.parent.name} › ${c.name}` : c.name) : "");
  const exportHref = `/api/finance/export?${new URLSearchParams(Object.entries({ ...keep, personal: personal ? "1" : "" }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <PageHeader title={personal ? "Sir personal" : "Entries"} description={personal ? "Mubeen sir's own spending, kept out of company totals." : "Every expense, money received and transfer between money holders."}
        actions={<div className="flex flex-wrap gap-2">
          {wipeOk && <Link href={href({ wipe: "1" })} scroll={false} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-surface px-3 py-2 text-sm text-red-700 hover:bg-red-50"><Trash2 className="size-4" /> Delete all Sir personal</Link>}
          {can(user, mod, "export") && <a href={exportHref} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-canvas"><Download className="size-4" /> Excel</a>}
          {canAdd && <>
            <Link href={href({ new: "expense" })} scroll={false} className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-2 text-sm font-medium text-white hover:bg-navy-800"><Plus className="size-4" /> Expense</Link>
            {(personal || can(user, "finance.income", "create")) && <Link href={href({ new: "in" })} scroll={false} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-canvas"><ArrowDownLeft className="size-4 text-emerald-600" /> Money in</Link>}
            {!personal && can(user, "finance.transfer", "create") && <Link href={href({ new: "transfer" })} scroll={false} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-canvas"><ArrowRight className="size-4 text-sky-600" /> Transfer</Link>}
          </>}
        </div>} />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([["Spent", total("expense"), "text-red-600"], ["Money in", total("in"), "text-emerald-600"], ["Transfers", total("transfer"), "text-sky-700"]] as const).map(([l, v, c]) => (
          <Card key={l} className="p-4"><p className="text-xs text-muted">{l}{month ? ` · ${format(month, "MMMM yyyy")}` : ""}</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", c)}>{pkr(v)}</p></Card>
        ))}
      </div>

      {/* Stays at the top while scrolling the entries. */}
      <div className="sticky top-0 z-20 -mx-1 mb-3 border-b border-line bg-canvas/95 px-1 py-2 backdrop-blur">
      <AutoFilterForm className="flex flex-wrap gap-2">
        <label className="relative min-w-52 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={q} placeholder="Search what, paid to, notes" aria-label="Search" className="input pl-9" /></label>
        <input name="month" type="month" defaultValue={sp.month} aria-label="Month" className="input w-auto" />
        <select name="holder" defaultValue={sp.holder ?? ""} aria-label="Money holder" className="input w-auto min-w-40"><option value={defaultHolder ? "all" : ""}>Everyone</option>{holders.map((h) => <option key={h.id} value={h.id}>{h.name}{h.id === defaultHolder ? " ★" : ""}</option>)}</select>
        {!personal && <select name="cat" defaultValue={sp.cat ?? ""} aria-label="Category" className="input w-auto min-w-44"><option value="">All categories</option>{tree.filter((c) => !c.personal || canPersonal).map((c) => <option key={c.id} value={c.id}>{c.name}{c.personal ? " (Sir personal)" : ""}</option>)}</select>}
        {!personal && <select name="kind" defaultValue={sp.kind ?? ""} aria-label="Type" className="input w-auto"><option value="">All types</option><option value="expense">Expenses</option><option value="in">Money in</option><option value="transfer">Transfers</option></select>}
        {allTags.length > 0 && <select name="tag" defaultValue={sp.tag ?? ""} aria-label="Tag" className="input w-auto"><option value="">Any tag</option>{allTags.map((t) => <option key={t} value={t}>#{t}</option>)}</select>}
        <label className="relative w-48"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted">To</span><input name="party" list="fin-payees-filter" defaultValue={sp.party ?? ""} autoComplete="off" placeholder="anyone" aria-label="Paid to" className="input pl-8" /></label>
        <datalist id="fin-payees-filter">{payees.map((p) => <option key={p.party} value={p.party!} />)}</datalist>
        <select name="sort" defaultValue={sp.sort ?? ""} aria-label="Sort" className="input w-auto">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <select name="proof" defaultValue={sp.proof ?? ""} aria-label="Proof" className="input w-auto"><option value="">Any proof</option><option value="missing">No proof yet</option><option value="unverified">Proof not checked</option><option value="verified">Checked ✓</option></select>
        {cards.length > 0 && <select name="card" defaultValue={sp.card ?? ""} aria-label="Card" className="input w-auto"><option value="">Any card</option>{cards.map((c) => <option key={c.id} value={c.id}>{cardName.get(c.id)}</option>)}</select>}
      </AutoFilterForm>
      </div>
      {!personal && (currentView ? currentView !== defaultView : !!defaultView) && (
        <form action={setDefaultView} className="-mt-1 mb-3 text-xs">
          <input type="hidden" name="view" value={currentView} />
          <button className="text-navy-900 hover:underline">{currentView ? "★ Make this my default view (Entries always opens like this)" : "Remove my default view"}</button>
        </form>
      )}

      {sp.party && <p className="mb-3 text-sm">To <b>{sp.party}</b> · <Link href={href({ party: undefined })} className="text-navy-900 hover:underline">show everyone</Link></p>}
      <Card className="overflow-hidden">
        {entries.length === 0 ? <EmptyState title="No entries" description={canAdd ? "Add an expense, money in or a transfer above, or import your Excel sheet." : undefined} /> : (
          <EdgeScrollBox>
            <table className="w-full min-w-[880px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>{canBulk && <th className="w-8 pl-4"><BulkAll form="fin-bulk" /></th>}<th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">What</th><th className="px-4 py-2.5">Category</th><th className="px-4 py-2.5">By</th><th className="px-4 py-2.5">To / from</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-3 py-2.5">Proof</th><th className="w-20" /></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((e) => (
                  <tr key={e.id} className="group hover:bg-canvas/50">
                    {canBulk && <td className="pl-4">{!isClosed(e.date, cfg) && <BulkTick form="fin-bulk" id={e.id} label={e.description} />}</td>}
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted">{format(e.date, "d MMM yyyy")}</td>
                    <td className="max-w-80 px-4 py-2.5">
                      <span className="flex items-center gap-1.5">
                        {e.kind === "in" ? <ArrowDownLeft className="size-3.5 shrink-0 text-emerald-600" /> : e.kind === "transfer" ? <ArrowRight className="size-3.5 shrink-0 text-sky-600" /> : <ArrowUpRight className="size-3.5 shrink-0 text-red-500" />}
                        <Link href={`/finance/entries/${e.id}`} className={cn("truncate hover:underline", e.status === "rejected" && "line-through opacity-60")} title={e.description}>{e.description}</Link>
                        {e.recurringId && <Link href="/finance/bills" title="Monthly bill" className="shrink-0 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">Monthly</Link>}
                        {e.status === "pending" && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">Waiting approval</span>}
                        {e.status === "rejected" && <span className="shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">Rejected</span>}
                      </span>
                      {e.notes && <span className="block truncate text-xs text-muted" title={e.notes}>{e.notes}</span>}
                      {e.tags && <span className="mt-0.5 flex flex-wrap gap-1">{tagList(e.tags).map((t) => <Link key={t} href={href({ tag: t })} className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-muted hover:text-ink">#{t}</Link>)}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted">{e.kind === "expense" ? catName(e.category) : e.kind === "in" ? "Money in" : "Transfer"}{!personal && e.personal && <span className="mt-0.5 block w-fit rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">Sir personal</span>}</td>
                    <td className="px-4 py-2.5">{e.account.name}{e.cardId && cardName.get(e.cardId) && <span className="block text-xs text-muted">💳 {cardName.get(e.cardId)}</span>}</td>
                    <td className="px-4 py-2.5 text-muted">{e.kind === "transfer" ? <span className="text-sky-700">→ {e.toAccount?.name ?? "—"}</span> : e.party ? <Link href={href({ party: e.party })} className="hover:text-ink hover:underline">{e.party}</Link> : "—"}</td>
                    <td className={cn("whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums", e.kind === "in" ? "text-emerald-700" : e.kind === "transfer" ? "text-sky-700" : "")}>{e.kind === "in" ? "+" : ""}{pkr(e.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {(() => { const n = e._count.proofs + (e.receipt ? 1 : 0); return n === 0
                        ? (canAdd ? <QuickProof id={e.id} /> : <Link href={`/finance/entries/${e.id}`} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100">No proof</Link>)
                        : <Link href={`/finance/entries/${e.id}`} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", e.verifiedAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>{e.verifiedAt ? <ShieldCheck className="size-3" /> : <Paperclip className="size-3" />}{n}{e.verifiedAt ? " checked" : ""}</Link>; })()}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <span className="flex items-center justify-end gap-1 opacity-60 group-hover:opacity-100">
                        {isClosed(e.date, cfg) && <span title={`${cfg.closedThrough} and earlier are closed`} className="p-1 text-muted"><Lock className="size-3.5" /></span>}
                        {canEdit && !isClosed(e.date, cfg) && <Link href={href({ edit: e.id })} scroll={false} className="rounded px-2 py-1 text-xs font-medium text-navy-900 hover:bg-canvas">Edit</Link>}
                        {canBills && e.kind === "expense" && <form action={markMonthlyBill}><input type="hidden" name="id" value={e.id} /><button title={e.recurringId ? "Monthly bill: click to stop treating it as monthly" : "Mark as monthly bill (K-Electric, maintenance…)"} className={cn("rounded p-1 hover:text-ink", e.recurringId ? "text-sky-700" : "text-muted")}><CalendarClock className="size-3.5" /></button></form>}
                        {canAdd && <Link href={href({ copy: e.id })} scroll={false} title="Duplicate (same details, new date / amount / bill)" className="rounded p-1 text-muted hover:text-ink"><Copy className="size-3.5" /></Link>}
                        <a href={`/print/finance/voucher/${e.id}`} target="_blank" rel="noopener" title="Payment voucher (print / PDF)" className="rounded p-1 text-muted hover:text-ink"><FileText className="size-3.5" /></a>
                        {canDel && !isClosed(e.date, cfg) && <form action={deleteEntry}><input type="hidden" name="id" value={e.id} /><ConfirmButton message={`Delete “${e.description}” (${pkr(e.amount)})?`} title="Delete" className="rounded p-1 text-muted hover:text-red-600"><Trash2 className="size-3.5" /></ConfirmButton></form>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </EdgeScrollBox>
        )}
        {canBulk && <BulkBar form="fin-bulk" action={bulkEntries} noun="entries" ops={[
          ...(canEdit ? [
            { value: "category", label: "Change category (expenses)", choices: [...tree.filter((c) => c.personal === personal), ...(seePersonalCats ? tree.filter((c) => c.personal !== personal) : [])].flatMap((c) => [{ id: c.id, name: `${c.name}${c.personal ? " (Sir personal)" : ""}` }, ...c.subs.map((x) => ({ id: x.id, name: `${c.name} › ${x.name}${c.personal ? " (Sir personal)" : ""}` }))]), choiceLabel: "Choose category…" },
            { value: "holder", label: "Change who paid", choices: holders.map((h) => ({ id: h.id, name: h.name })), choiceLabel: "Choose money holder…" },
            { value: "tag", label: "Add a tag", needsText: "Tag, e.g. Office move" },
          ] : []),
          ...(canApprove ? [{ value: "approve", label: "Approve (waiting ones)" }, { value: "verify", label: "Mark proof checked" }] : []),
          ...(canDel ? [{ value: "delete", label: "Delete", danger: true }] : []),
        ]} />}
        {count > PAGE && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
            <span className="text-muted">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, count)} of {count}</span>
            <span className="flex gap-3">{page > 1 && <Link href={href({ page: String(page - 1) })} className="font-medium text-navy-900 hover:underline">← Newer</Link>}{page * PAGE < count && <Link href={href({ page: String(page + 1) })} className="font-medium text-navy-900 hover:underline">Older →</Link>}</span>
          </div>
        )}
      </Card>

      {formKind && (canAdd || canEdit) && (() => {
        const title = editing ? "Edit entry" : copy ? "Duplicate entry" : formKind === "in" ? "Money in" : formKind === "transfer" ? "Transfer between holders" : personal ? "Sir personal expense" : "New expense";
        const kinds = ([["expense", "− Expense", "bg-red-700"], ...(personal || can(user, "finance.income", "create") ? [["in", "+ Money in", "bg-emerald-700"]] : []), ...(personal || !can(user, "finance.transfer", "create") ? [] : [["transfer", "⇄ Transfer", "bg-sky-700"]])] as const);
        const canSwitch = !editing && !copy && !bill;
        const control = "block w-full truncate bg-transparent text-sm font-semibold text-ink outline-none";
        const tile = "flex min-h-14 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 focus-within:border-navy-900 focus-within:ring-2 focus-within:ring-navy-900/10";
        const ico = "grid size-8 shrink-0 place-items-center rounded-lg";
        return (
          <Dialog title={title} closeHref={href({})} top={canSwitch ? (
            <div className="flex gap-1 rounded-full bg-canvas p-1" role="tablist" aria-label="Type">
              {kinds.map(([k, l, on]) => (
                <Link key={k} href={href({ new: k })} scroll={false} role="tab" aria-selected={formKind === k} className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium", formKind === k ? `${on} text-white` : "text-ink/75 hover:text-ink")}>{l}</Link>
              ))}
            </div>
          ) : <h2 className="font-semibold">{title}</h2>}>
            <ActionForm action={saveEntry}>
              {editing && <input type="hidden" name="id" value={editing.id} />}
              <input type="hidden" name="kind" value={formKind} />
              {bill && <input type="hidden" name="recurringId" value={bill.id} />}
              <input type="hidden" name="back" value={href({})} />
              {personal && <input type="hidden" name="personal" value="on" />}
              {(formKind === "transfer" || bill || copy) && (
                <p className={cn("mx-4 mt-3 rounded-lg p-3 text-sm sm:mx-6", formKind === "transfer" ? "bg-sky-50 text-sky-900" : "bg-emerald-50 text-emerald-900")}>
                  {formKind === "transfer" ? <>Money moving inside the company, e.g. Bushra gives Samad Rs 6,000. It changes both balances but isn&apos;t spending: Samad then adds the actual expense.</>
                    : bill ? <>Paying the monthly bill “{bill.name}”. Check the amount on this month&apos;s bill and attach it.</>
                    : copy ? <>Copied from “{copy.description}” ({format(copy.date, "d MMM yyyy")}). Change the date, amount and attach this month&apos;s bill.</> : null}
                </p>
              )}

              <BigAmount defaultValue={src?.amount} />

              <div className="grid grid-cols-1 gap-2.5 px-4 py-3 sm:grid-cols-2 sm:px-6">
                {formKind === "expense" && (
                  <label className={tile}>
                    <span className={cn(ico, "bg-gold-100 text-gold-700")}><Tag className="size-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted">Category{personal ? " (optional)" : ""}</span>
                      <select name="categoryId" defaultValue={src?.categoryId ?? ""} className={control}>
                        <option value="">{personal ? "No category" : "Choose… (optional for Sir personal cash)"}</option>
                        {tree.filter((c) => (c.personal === personal || (!personal && !c.personal)) && (!okCats || okCats.has(c.id) || c.subs.some((x) => okCats.has(x.id)))).map((c) => (
                          <optgroup key={c.id} label={c.name}>
                            {(!okCats || okCats.has(c.id)) && <option value={c.id}>{c.name} (general)</option>}
                            {c.subs.filter((x) => !okCats || okCats.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </span>
                  </label>
                )}
                <label className={tile}>
                  <span className={cn(ico, "bg-sky-50 text-sky-800")}><Wallet className="size-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted">{formKind === "in" ? "Received by" : formKind === "transfer" ? "From" : "Paid by"}</span>
                    <select name="accountId" required defaultValue={src?.accountId ?? sp.holder ?? ""} className={control}><option value="">Choose…</option>{holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
                  </span>
                </label>
                {formKind === "transfer" && (
                  <label className={tile}>
                    <span className={cn(ico, "bg-sky-50 text-sky-800")}><ArrowRight className="size-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted">To</span>
                      <select name="toAccountId" required defaultValue={src?.toAccountId ?? ""} className={control}><option value="">Choose…</option>{toHolders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
                    </span>
                  </label>
                )}
                <label className={tile}>
                  <span className={cn(ico, "bg-canvas text-ink/70")}><CalendarDays className="size-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted">Date</span>
                    <input name="date" type="date" required defaultValue={format(editing?.date ?? new Date(), "yyyy-MM-dd")} className={control} />
                  </span>
                </label>
                {formKind !== "transfer" && (
                  <label className={tile}>
                    <span className={cn(ico, "bg-canvas text-ink/70")}><UserRound className="size-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted">{formKind === "in" ? "Received from" : "Paid to"}</span>
                      <input name="party" list="fin-payees" autoComplete="off" defaultValue={src?.party ?? ""} className={control} placeholder={formKind === "in" ? "e.g. Mubeen sir" : "e.g. K-Electric, Imtiaz"} />
                      <datalist id="fin-payees">{payees.map((p) => <option key={p.party} value={p.party!} />)}</datalist>
                    </span>
                  </label>
                )}
                <input name="description" required defaultValue={src?.description} aria-label={formKind === "in" ? "What for" : "Description"}
                  placeholder={formKind === "in" ? "What for? e.g. Petty cash top-up" : "What was it for? e.g. Lunch for guest"} className="input h-12 rounded-xl sm:col-span-2" />
              </div>

              <div className="space-y-3 border-t border-line px-4 py-4 sm:px-6">
                <ProofInputs required={proofRequired} />
                <details className="group rounded-xl border border-line px-3 py-2" open={!!(src && ((("tags" in src) && src.tags) || src.notes || (("cardId" in src) && src.cardId)))}>
                  <summary className="cursor-pointer select-none text-sm font-medium">More details <span className="font-normal text-muted">· tags, card, notes{formKind !== "transfer" ? ", bill no. & tax" : ""}</span></summary>
                  <div className="mt-3 space-y-3">
                    <Field label="Tags" hint={allTags.length ? `Comma separated. Used: ${allTags.slice(0, 8).join(", ")}` : "Comma separated, e.g. DHA office, Skyline project"}><input name="tags" defaultValue={(src && "tags" in src ? src.tags : null) ?? ""} className="input" /></Field>
                    {formKind === "expense" && cards.some((c) => c.active) && (
                      <Field label="Paid with card">
                        <select name="cardId" defaultValue={(src && "cardId" in src ? src.cardId : null) ?? ""} className="input">
                          <option value="">Not a card / cash</option>
                          {cards.filter((c) => c.active || c.id === (src && "cardId" in src ? src.cardId : null)).map((c) => <option key={c.id} value={c.id}>{cardName.get(c.id)}{c.holder ? ` · ${c.holder}` : ""}</option>)}
                        </select>
                      </Field>
                    )}
                    <Field label="Notes"><input name="notes" defaultValue={src?.notes ?? ""} className="input" /></Field>
                    {formKind !== "transfer" && <BillFields d={src && "billNo" in src ? src : null} />}
                  </div>
                </details>
              </div>

              <div className="sticky bottom-0 border-t border-line bg-canvas/80 px-4 py-4 backdrop-blur sm:px-6">
                <SaveWithAmount label={editing ? "Save changes" : formKind === "in" ? "Save money in" : formKind === "transfer" ? "Save transfer" : "Save expense"} />
              </div>
            </ActionForm>
          </Dialog>
        );
      })()}
      {wipeOk && sp.wipe && (
        <Dialog title="Delete all Sir personal entries" closeHref={href({})}>
          <ActionForm action={deleteAllPersonal} review={false} className="space-y-4 px-4 pb-5 sm:px-6">
            <p className="text-sm">This deletes <b>{wipePlan.reduce((a, w) => a + w._count, 0).toLocaleString()} Sir personal entries</b> — nothing else:</p>
            <ul className="rounded-lg bg-canvas/60 p-3 text-sm">{wipePlan.map((w) => <li key={w.accountId} className="flex justify-between gap-3"><span>{holderName.get(w.accountId) ?? "—"}</span><span className="tabular-nums">{w._count.toLocaleString()} · {pkr(w._sum.amount ?? 0)}</span></li>)}</ul>
            <p className="text-xs text-muted">A safety copy is taken first and copies go to Settings → Recycle bin; an Undo bar stays on screen for 30 minutes. Then import the sheet again: Finance → Import, tick Sir Personal only and empty the “Only rows from” box.</p>
            <Field label="Type DELETE to confirm"><input name="confirm" autoComplete="off" required className="input" /></Field>
            <button type="submit" className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700"><Trash2 className="size-4" /> Delete all Sir personal entries</button>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
