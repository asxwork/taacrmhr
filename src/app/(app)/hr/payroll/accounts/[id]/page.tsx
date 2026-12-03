import { notFound } from "next/navigation";
import { format } from "date-fns";
import { Trash2 } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { employeeStatement } from "@/lib/employee-accounts";
import { Card, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { PrintButton } from "@/components/print-button";
import { deleteAccountEntry } from "../actions";

export const metadata = { title: "Account statement · Payroll" };
const rs = (n: number) => (n ? `Rs ${Math.round(n).toLocaleString("en-PK")}` : "");

/** One employee's account statement, oldest first, with the running balance. */
export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("hr.payroll");
  const { id } = await params;
  const emp = await db.employee.findUnique({ where: { id }, select: { id: true, code: true, fullName: true, department: { select: { name: true } }, designation: { select: { name: true } } } });
  if (!emp) notFound();
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.payroll", "edit") === "all";
  const s = await employeeStatement(id);
  return (
    <>
      <Link href="/hr/payroll/accounts" className="mb-3 inline-block text-sm text-muted hover:text-ink" data-print-hide>← Employee accounts</Link>
      <PageHeader eyebrow="Account statement" title={emp.fullName} description={[emp.code, emp.designation?.name, emp.department?.name].filter(Boolean).join(" · ")} actions={<PrintButton />} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-muted">Given (advances, loans, opening)</p><p className="mt-1 text-xl font-semibold tabular-nums">{rs(s.debit) || "Rs 0"}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-muted">Repaid / deducted</p><p className="mt-1 text-xl font-semibold tabular-nums">{rs(s.credit) || "Rs 0"}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-muted">Balance</p><p className={`mt-1 text-xl font-semibold tabular-nums ${s.balance > 0 ? "text-amber-700" : s.balance < 0 ? "text-sky-700" : ""}`}>{Math.abs(s.balance) < 1 ? "Settled" : `Rs ${Math.round(Math.abs(s.balance)).toLocaleString("en-PK")} ${s.balance > 0 ? "owed by employee" : "owed to employee"}`}</p></Card>
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead><tr className="th text-left text-xs text-muted"><th className="px-4 py-2.5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Details</th><th className="px-3 py-2.5 text-right font-medium">Given</th><th className="px-3 py-2.5 text-right font-medium">Repaid</th><th className="px-3 py-2.5 text-right font-medium">Balance</th>{canEdit && <th className="w-8" />}</tr></thead>
          <tbody className="divide-y divide-line">
            {s.rows.map((r, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap px-4 py-2 text-muted">{format(r.date, "d MMM yyyy")}</td>
                <td className="px-3 py-2">{r.label}</td>
                <td className="px-3 py-2 text-right tabular-nums">{rs(r.debit)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{rs(r.credit)}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{Math.round(r.balance).toLocaleString("en-PK")}</td>
                {canEdit && <td className="px-2">{r.ref && <form action={deleteAccountEntry}><input type="hidden" name="id" value={r.ref} /><ConfirmButton message="Remove this entry?" title="Remove" className="rounded p-1 text-muted hover:text-red-600"><Trash2 className="size-3.5" /></ConfirmButton></form>}</td>}
              </tr>
            ))}
            {!s.rows.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">Nothing on this account yet.</td></tr>}
          </tbody>
        </table>
      </Card>
    </>
  );
}
