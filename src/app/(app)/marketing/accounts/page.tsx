import { FileText, Landmark, Paperclip, Plus, Trash2, Wallet } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { bankCandidates, channelName, CHANNELS, DEFAULT_BANK_WORDS, nearbyCharges, pkr, platformBalances } from "@/lib/marketing";
import { fileUrl } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Drawer, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { TopUpForm } from "@/components/marketing/topup-form";
import { attachReceipt, deleteTopUp, savePlatform } from "../actions";

export const metadata = { title: "Ad accounts & payments · Marketing" };
const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Marketing → Ad accounts & payments. Each ad account (Meta, Google…) works like a prepaid wallet: payments go in as
 * ad credit (tax and bank charges split off), campaign spend comes out. Bank lines that look like ad payments are
 * offered for matching, with their charge lines grouped.
 */
export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ pay?: string; p?: string; account?: string; attach?: string }> }) {
  const user = await requirePermission("marketing");
  const sp = await searchParams;
  const [wallets, tops, finAccounts] = await Promise.all([
    platformBalances(),
    db.mktTopUp.findMany({ orderBy: { date: "desc" }, take: 60 }),
    db.finAccount.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const accName = new Map(finAccounts.map((a) => [a.id, a.name]));
  // Bank lines waiting to be matched, per ad account, each with the small charge lines next to it.
  const candidates = await Promise.all(wallets.filter((w) => w.active).map(async (w) => {
    const lines = await bankCandidates(w, 25);
    return { id: w.id, lines: await Promise.all(lines.map(async (l) => ({
      id: l.id, date: fmt(l.date), description: l.description, amount: l.amount, account: accName.get(l.accountId) ?? "Bank",
      charges: (await nearbyCharges(l)).map((c) => ({ id: c.id, description: c.description, amount: c.amount })),
    }))) };
  }));
  // A charge line offered under two payments would be counted twice: keep it under the first only.
  const seen = new Set<string>();
  for (const c of candidates) for (const l of c.lines) { seen.add(l.id); }
  for (const c of candidates) for (const l of c.lines) l.charges = l.charges.filter((x) => !seen.has(x.id) && (seen.add(x.id), true));
  const waiting = candidates.reduce((s, c) => s + c.lines.length, 0);
  const canEdit = can(user, "marketing", "edit"), canAdd = can(user, "marketing", "create"), canDel = can(user, "marketing", "delete");
  const editing = sp.account && sp.account !== "new" ? wallets.find((w) => w.id === sp.account) : null;
  const attachTo = sp.attach ? tops.find((t) => t.id === sp.attach) : null;
  const totals = wallets.reduce((a, w) => ({ paid: a.paid + w.paid, credit: a.credit + w.credit, extra: a.extra + w.tax + w.charges, balance: a.balance + w.balance }), { paid: 0, credit: 0, extra: 0, balance: 0 });

  return (
    <>
      <PageHeader eyebrow="Marketing" title="Ad accounts & payments" description="Every payment to Facebook, Google and the rest, split into ad credit, tax and bank charges, and matched with the bank statement."
        actions={<>
          {canAdd && <LinkButton href="?account=new" variant="secondary"><Plus className="size-4" /> Ad account</LinkButton>}
          {canAdd && wallets.length > 0 && <LinkButton href="?pay=1"><Wallet className="size-4" /> Add payment</LinkButton>}
        </>} />

      {!wallets.length ? (
        <Card><EmptyState title="No ad accounts yet" description="Add your Facebook / Instagram ad account first (and Google, TikTok… if you use them), with the tax rate the platform charges." action={canAdd && <LinkButton href="?account=new"><Plus className="size-4" /> Add ad account</LinkButton>} /></Card>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[["Paid in total", totals.paid, "Everything that left the bank"], ["Ad credit", totals.credit, "What the ads could actually use"], ["Tax + bank charges", totals.extra, totals.credit ? `+${((totals.extra / totals.credit) * 100).toFixed(1)}% on top of every rupee of ads` : ""], ["Balance left", totals.balance, "Ad credit minus spend given to campaigns"]].map(([k, v, h]) => (
              <Card key={k as string} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{pkr(v as number)}</p><p className="mt-0.5 text-xs text-muted">{h}</p></Card>
            ))}
          </div>

          {waiting > 0 && canAdd && (
            <Link href="?pay=1" className="mb-4 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100">
              <Landmark className="size-5 shrink-0" />
              <span className="flex-1"><b>{waiting} bank line{waiting === 1 ? "" : "s"}</b> look like ad payments and aren&apos;t matched yet. Tick them to record the payment in one go.</span>
              <span className="font-semibold">Match →</span>
            </Link>
          )}

          <div className="mb-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {wallets.map((w) => {
              const used = w.credit ? Math.min(100, (w.spent / w.credit) * 100) : 0;
              const n = candidates.find((c) => c.id === w.id)?.lines.length ?? 0;
              return (
                <Card key={w.id} className={`p-4 ${w.active ? "" : "opacity-60"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><p className="truncate font-semibold">{w.name}</p><p className="text-xs text-muted">{channelName(w.channel)}{w.taxPct ? ` · tax ${w.taxPct}%` : ""}{!w.active && " · off"}</p></div>
                    {canEdit && <Link href={`?account=${w.id}`} className="text-xs text-muted hover:text-ink">Edit</Link>}
                  </div>
                  <p className={`mt-3 text-2xl font-semibold tabular-nums ${w.balance < 0 ? "text-red-600" : ""}`}>{pkr(w.balance)}</p>
                  <p className="text-xs text-muted">balance · {pkr(w.credit)} loaded, {pkr(w.spent)} spent</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-gradient-to-r from-pink-500 to-rose-600" style={{ width: `${used}%` }} /></div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{w.topUps} payment{w.topUps === 1 ? "" : "s"}</span><span>Tax {pkr(w.tax)}</span><span>Charges {pkr(w.charges)}</span>
                  </div>
                  {canAdd && w.active && <div className="mt-3 flex gap-2"><LinkButton href={`?pay=1&p=${w.id}`} variant="secondary" className="h-8 flex-1 text-xs"><Plus className="size-3.5" /> Payment</LinkButton>{n > 0 && <Badge tone="amber">{n} to match</Badge>}</div>}
                </Card>
              );
            })}
          </div>

          <h2 className="mb-2 font-semibold">Payments</h2>
          <Card className="overflow-hidden">
            {!tops.length ? <EmptyState title="No payments yet" description="Add a payment, or tick the matching lines from your bank statement (Finance → Bank)." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="th border-b border-line text-left text-xs text-muted">
                    <th className="px-4 py-2.5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Account</th><th className="px-3 py-2.5 text-right font-medium">Paid</th>
                    <th className="px-3 py-2.5 text-right font-medium">Ad credit</th><th className="px-3 py-2.5 text-right font-medium">Tax</th><th className="px-3 py-2.5 text-right font-medium">Charges</th>
                    <th className="px-3 py-2.5 font-medium">Receipt</th><th className="px-3 py-2.5 font-medium">Bank / Finance</th><th className="px-3 py-2.5" />
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {tops.map((t) => {
                      const nLines = t.bankLineIds ? (JSON.parse(t.bankLineIds) as string[]).length : 0;
                      return (
                        <tr key={t.id} className="hover:bg-canvas/60">
                          <td className="whitespace-nowrap px-4 py-2.5">{fmt(t.date)}{t.invoiceNo && <span className="block text-xs text-muted">#{t.invoiceNo}</span>}</td>
                          <td className="px-3 py-2.5">{wallets.find((w) => w.id === t.platformId)?.name ?? "—"}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{pkr(t.total)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{pkr(t.credit)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-amber-700">{t.tax ? pkr(t.tax) : "—"}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-red-700">{t.charges ? pkr(t.charges) : "—"}</td>
                          <td className="px-3 py-2.5">{t.receipt ? <a href={fileUrl(t.receipt)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-navy-900 hover:underline"><FileText className="size-3.5" /> View</a> : canEdit ? <Link href={`?attach=${t.id}`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><Paperclip className="size-3.5" /> Attach</Link> : <span className="text-xs text-muted">—</span>}</td>
                          <td className="px-3 py-2.5 text-xs">{nLines ? <Badge tone="green">{nLines} bank line{nLines === 1 ? "" : "s"} matched</Badge> : t.finEntryId ? <Badge tone="navy">In Finance</Badge> : <span className="text-muted">Not in Finance</span>}</td>
                          <td className="px-3 py-2.5 text-right">{canDel && <form action={deleteTopUp}><input type="hidden" name="id" value={t.id} /><ConfirmButton message="Delete this payment? Its Finance entry is removed and the bank lines become unmatched again." title="Delete" className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></ConfirmButton></form>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {sp.pay && canAdd && wallets.length > 0 && (
        <Drawer title="Add payment to an ad account" closeHref="/marketing/accounts" width="max-w-xl">
          <TopUpForm canFinance={can(user, "finance", "create")} platformId={sp.p} accounts={finAccounts}
            platforms={wallets.filter((w) => w.active).map((w) => ({ id: w.id, name: w.name, taxPct: w.taxPct, payAccountId: w.payAccountId, lines: candidates.find((c) => c.id === w.id)?.lines ?? [] }))} />
        </Drawer>
      )}

      {sp.account && (canAdd || canEdit) && (
        <Drawer title={editing ? `Edit ${editing.name}` : "New ad account"} closeHref="/marketing/accounts">
          <ActionForm action={savePlatform} className="space-y-4">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <Field label="Name"><input name="name" required defaultValue={editing?.name} placeholder="e.g. Meta – TAA main" className="input" /></Field>
            <Field label="Platform">
              <select name="channel" defaultValue={editing?.channel ?? "meta"} className="input">{CHANNELS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </Field>
            <Field label="Tax the platform adds (%)" hint="e.g. Meta in Pakistan usually adds tax on top of ad credit; check one receipt. 0 if none."><input name="taxPct" inputMode="decimal" defaultValue={editing?.taxPct ?? ""} placeholder="0" className="input" /></Field>
            <Field label="Words on the bank statement" hint={`Comma separated. Empty = ${DEFAULT_BANK_WORDS.meta} for Meta, GOOGLE ADS for Google…`}><input name="bankWords" defaultValue={editing?.bankWords ?? ""} placeholder="FACEBK, META" className="input" /></Field>
            <Field label="Usually paid from (Finance account)">
              <select name="payAccountId" defaultValue={editing?.payAccountId ?? ""} className="input"><option value="">—</option>{finAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </Field>
            {editing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={editing.active} className="accent-navy-900" /> Active</label>}
            <SubmitButton className="w-full">Save</SubmitButton>
          </ActionForm>
          {editing && canDel && (
            <ActionForm action={savePlatform} className="mt-6 border-t border-line pt-4">
              <input type="hidden" name="op" value="delete" /><input type="hidden" name="id" value={editing.id} />
              <ConfirmButton message={`Delete ${editing.name}?`} className="text-sm text-red-600 hover:underline">Delete this ad account</ConfirmButton>
            </ActionForm>
          )}
        </Drawer>
      )}

      {attachTo && canEdit && (
        <Drawer title="Attach receipt" closeHref="/marketing/accounts">
          <p className="mb-4 text-sm text-muted">{fmt(attachTo.date)} · {pkr(attachTo.total)}</p>
          <ActionForm action={attachReceipt} className="space-y-4">
            <input type="hidden" name="id" value={attachTo.id} />
            <Field label="Receipt (PDF or photo)"><input type="file" name="receipt" required accept="application/pdf,image/*" className="input py-1.5" /></Field>
            <Field label="Invoice no."><input name="invoiceNo" defaultValue={attachTo.invoiceNo ?? ""} className="input" /></Field>
            <SubmitButton className="w-full">Attach</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}
