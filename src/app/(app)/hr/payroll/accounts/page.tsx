import Link from "@/components/link";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { accountBalances } from "@/lib/employee-accounts";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Drawer, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { addAccountEntry, importOpeningBalances } from "./actions";

export const metadata = { title: "Employee accounts · Payroll" };
const rs = (n: number) => `Rs ${Math.round(Math.abs(n)).toLocaleString("en-PK")}`;

/** Payroll → Employee accounts: what each employee owes the company (advances, loans) or is owed, with statements. */
export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ add?: string; import?: string; all?: string; q?: string }> }) {
  const user = await requirePermission("hr.payroll");
  const sp = await searchParams;
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.payroll", "edit") === "all";
  const [bal, emps] = await Promise.all([accountBalances(), db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, code: true, fullName: true, department: { select: { name: true } } }, orderBy: { fullName: "asc" } })]);
  const left = sp.all ? await db.employee.findMany({ where: { status: "left", id: { in: [...bal.keys()] } }, select: { id: true, code: true, fullName: true, department: { select: { name: true } } } }) : [];
  const q = (sp.q ?? "").toLowerCase();
  const rows = [...emps, ...left].map((e) => ({ ...e, balance: bal.get(e.id) ?? 0 })).filter((e) => (sp.all || Math.abs(e.balance) >= 1) && (!q || `${e.fullName} ${e.code}`.toLowerCase().includes(q))).sort((a, b) => b.balance - a.balance);
  const owed = rows.filter((r) => r.balance > 0).reduce((a, r) => a + r.balance, 0), owing = rows.filter((r) => r.balance < 0).reduce((a, r) => a - r.balance, 0);
  return (
    <>
      <PageHeader eyebrow="Payroll" title="Employee accounts" description="One running statement per employee: opening balance, advances and loans given, payroll deductions and repayments, adjustments."
        actions={canEdit && <><LinkButton href="?import=1" variant="secondary">Import opening balances</LinkButton><LinkButton href="?add=1">Add balance / adjustment</LinkButton></>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Employees owe the company</p><p className="mt-1 text-2xl font-semibold tabular-nums text-amber-700">{rs(owed)}</p></Card>
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Company owes employees</p><p className="mt-1 text-2xl font-semibold tabular-nums text-sky-700">{rs(owing)}</p></Card>
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Accounts with a balance</p><p className="mt-1 text-2xl font-semibold tabular-nums">{rows.filter((r) => Math.abs(r.balance) >= 1).length}</p></Card>
      </div>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Search employee" className="input h-9 w-60" />
        <label className="flex items-center gap-1.5 text-sm text-muted"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} className="accent-navy-900" /> Show everyone (incl. zero balance, people who left)</label>
        <button className="h-9 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas">Show</button>
      </form>
      <Card className="overflow-hidden">
        {!rows.length ? <EmptyState title="No balances" description="Advances and loans given appear here by themselves; add opening balances from your old system with Import." /> : (
          <table className="w-full text-sm">
            <thead><tr className="th text-left text-xs text-muted"><th className="px-4 py-2.5 font-medium">Employee</th><th className="px-3 py-2.5 font-medium">Department</th><th className="px-3 py-2.5 text-right font-medium">Balance</th><th className="px-3 py-2.5" /></tr></thead>
            <tbody className="divide-y divide-line">{rows.map((r) => (
              <tr key={r.id} className="hover:bg-canvas/60">
                <td className="px-4 py-2.5"><Link href={`/hr/payroll/accounts/${r.id}`} className="font-medium hover:underline">{r.fullName}</Link> <span className="text-xs text-muted">{r.code}</span></td>
                <td className="px-3 py-2.5 text-muted">{r.department?.name ?? "—"}</td>
                <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${r.balance > 0 ? "text-amber-700" : r.balance < 0 ? "text-sky-700" : "text-muted"}`}>{Math.abs(r.balance) < 1 ? "—" : `${rs(r.balance)} ${r.balance > 0 ? "owed by employee" : "owed to employee"}`}</td>
                <td className="px-3 py-2.5 text-right"><Link href={`/hr/payroll/accounts/${r.id}`} className="text-xs font-medium text-navy-900 hover:underline">Statement →</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Card>
      {sp.add && canEdit && (
        <Drawer title="Opening balance or adjustment" closeHref="/hr/payroll/accounts">
          <ActionForm action={addAccountEntry} className="space-y-4">
            <Field label="Employee"><select name="employeeId" required className="input"><option value="">Choose…</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.code})</option>)}</select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type"><select name="kind" className="input"><option value="opening">Opening balance</option><option value="adjustment">Adjustment</option></select></Field>
              <Field label="Date"><input type="date" name="date" className="input" /></Field>
              <Field label="Amount (Rs)"><input name="amount" inputMode="decimal" required className="input" /></Field>
              <Field label="Who owes"><select name="direction" className="input"><option value="employee_owes">Employee owes the company</option><option value="company_owes">Company owes the employee / repaid</option></select></Field>
            </div>
            <Field label="Note"><input name="note" placeholder="e.g. Balance from ResourceInn, 30 Nov 2026" className="input" /></Field>
            <SubmitButton className="w-full">Save</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
      {sp.import && canEdit && (
        <Drawer title="Import opening balances" closeHref="/hr/payroll/accounts">
          <p className="mb-3 text-sm text-muted">A sheet with the employee code (or name) and the balance. Positive = the employee owes the company; negative or “(…)” = the company owes them. Optional: date, note.</p>
          <ActionForm action={importOpeningBalances} className="space-y-3">
            <input type="file" name="file" accept=".xlsx,.csv" className="input py-1.5" />
            <textarea name="text" rows={6} placeholder={"Employee Code\tName\tBalance\nTA109\tAbdul Samad\t25000"} className="input h-auto py-2 font-mono text-xs" />
            <SubmitButton className="w-full" pendingText="Importing…">Import</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}
