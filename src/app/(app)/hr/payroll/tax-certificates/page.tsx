import Link from "@/components/link";
import { Printer } from "lucide-react";
import { can, requirePermission } from "@/lib/permissions";
import { payrollEmployeeWhere } from "@/lib/payroll";
import { taxSettings, taxYearOf, taxYearRows, validTaxYear } from "@/lib/tax-certificate";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { Badge, Card, EmptyState, Field, PageHeader } from "@/components/ui";
import { saveTaxCertificateSettings } from "./actions";

export const metadata = { title: "Tax certificates" };
const n = (v: number) => Math.round(v).toLocaleString("en-PK");

/** Payroll → Tax certificates: each employee's salary and income tax deducted for a tax year, printed as a certificate. */
export default async function TaxCertificates({ searchParams }: { searchParams: Promise<{ fy?: string; q?: string }> }) {
  const user = await requirePermission("hr.payroll");
  const sp = await searchParams;
  const fy = validTaxYear(sp.fy);
  const where = (await payrollEmployeeWhere(user)) ?? { id: "" };
  const [rows, t] = await Promise.all([taxYearRows(fy, where), taxSettings()]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = rows.filter((r) => !q || r.emp.fullName.toLowerCase().includes(q) || r.emp.code.toLowerCase().includes(q));
  const start = Number(taxYearOf().slice(0, 4));
  const years = Array.from({ length: 6 }, (_, i) => { const y = start - i; return `${y}-${String((y + 1) % 100).padStart(2, "0")}`; });
  const total = shown.reduce((a, r) => ({ gross: a.gross + r.gross, tax: a.tax + r.tax }), { gross: 0, tax: 0 });
  const canEdit = can(user, "hr.payroll", "edit");
  const allIds = shown.map((r) => r.emp.id).join(",");
  return (
    <>
      <PageHeader eyebrow="Payroll" title="Tax certificates" description="Salary paid and income tax deducted for the tax year (1 July – 30 June), from approved payslips. Print one, or all at once, and send it through HR → Documents when an employee asks."
        actions={shown.length > 0 && <a href={`/print/tax-certificate?fy=${fy}&ids=${allIds}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800"><Printer className="size-4" /> Print all ({shown.length})</a>} />
      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        <select name="fy" defaultValue={fy} className="input w-44" aria-label="Tax year">{years.map((y) => <option key={y} value={y}>Tax year {y}</option>)}</select>
        <input name="q" defaultValue={sp.q} placeholder="Find an employee" className="input w-60" />
      </AutoFilterForm>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-x-auto">
          {shown.length === 0 ? <EmptyState title="No approved payslips in this tax year" description="Certificates are made from approved or paid payroll runs." /> : (
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2.5">Employee</th><th className="px-4 py-2.5">Months</th><th className="px-4 py-2.5 text-right">Salary paid</th><th className="px-4 py-2.5 text-right">Tax deducted</th><th className="px-4 py-2.5" /></tr></thead>
              <tbody className="divide-y divide-line">
                {shown.map((r) => (
                  <tr key={r.emp.id}>
                    <td className="px-4 py-2.5"><Link href={`/hr/employees/${r.emp.id}`} className="font-medium hover:underline">{r.emp.fullName}</Link><span className="block text-xs text-muted">{[r.emp.code, r.emp.designation?.name].filter(Boolean).join(" · ")}{!r.emp.cnic ? " · no CNIC on file" : ""}</span></td>
                    <td className="px-4 py-2.5">{r.slips.length}{r.emp.status === "left" && <span className="ml-1.5"><Badge>left</Badge></span>}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{n(r.gross)}</td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums">{n(r.tax)}</td>
                    <td className="px-4 py-2.5 text-right"><a href={`/print/tax-certificate?fy=${fy}&ids=${r.emp.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs hover:bg-canvas"><Printer className="size-3.5" /> Certificate</a></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-line font-semibold"><tr><td className="px-4 py-2.5" colSpan={2}>Total (PKR)</td><td className="px-4 py-2.5 text-right tabular-nums">{n(total.gross)}</td><td className="px-4 py-2.5 text-right tabular-nums">{n(total.tax)}</td><td /></tr></tfoot>
            </table>
          )}
        </Card>
        <Card className="h-fit p-4">
          <p className="mb-3 text-sm font-semibold">Printed on every certificate</p>
          <ActionForm action={saveTaxCertificateSettings} className="space-y-3">
            <Field label="Company NTN"><input name="ntn" defaultValue={t.ntn} disabled={!canEdit} className="input" /></Field>
            <Field label="Company address"><textarea name="address" rows={2} defaultValue={t.address} disabled={!canEdit} className="input" /></Field>
            <Field label="Signed by"><input name="signName" defaultValue={t.signName} disabled={!canEdit} placeholder="Name" className="input" /></Field>
            <Field label="Signatory's designation"><input name="signTitle" defaultValue={t.signTitle} disabled={!canEdit} placeholder="e.g. HR Manager" className="input" /></Field>
            {canEdit && <SubmitButton variant="secondary">Save</SubmitButton>}
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
