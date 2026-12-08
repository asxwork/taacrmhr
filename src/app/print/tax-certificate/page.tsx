import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { monthDate, payrollEmployeeWhere } from "@/lib/payroll";
import { rupeesInWords, taxSettings, taxYearRows, validTaxYear } from "@/lib/tax-certificate";
import { PrintButton } from "../employee/[id]/print-button";

export const metadata = { title: "Tax certificate" };
const n = (v: number) => Math.round(v).toLocaleString("en-PK");

/** Certificate of income tax deducted from salary for a tax year, one A4 page per employee (HR / payroll only). */
export default async function TaxCertificatePrint({ searchParams }: { searchParams: Promise<{ fy?: string; ids?: string }> }) {
  const user = await requireUser();
  if (!can(user, "hr.payroll")) redirect("/no-access");
  const sp = await searchParams;
  const fy = validTaxYear(sp.fy);
  const ids = (sp.ids ?? "").split(",").filter(Boolean).slice(0, 500);
  const scope = (await payrollEmployeeWhere(user)) ?? { id: "" };
  const [rows, t] = await Promise.all([taxYearRows(fy, { AND: [scope, { id: { in: ids } }] }), taxSettings()]);
  const y = Number(fy.slice(0, 4));
  return (
    <main className="mx-auto min-h-screen max-w-3xl bg-white p-10 text-[#0a223c] print:max-w-none print:p-0">
      <style>{`@page { size: A4; margin: 16mm } body { background: #fff !important } .cert + .cert { break-before: page }`}</style>
      <div className="mb-8 flex justify-end print:hidden"><PrintButton target="main" fileName={rows.length === 1 ? `Tax certificate ${fy} ${rows[0]!.emp.fullName}` : `Tax certificates ${fy}`} dark /></div>
      {rows.length === 0 && <p className="text-sm text-slate-500">No approved payslips for these employees in tax year {fy}.</p>}
      {rows.map((r) => (
        <section key={r.emp.id} className="cert">
          <header className="mb-6 flex items-center justify-between border-b-2 border-[#d4b26a] pb-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- static brand asset */}
            <img src="/brand/logo-blue.svg" alt={t.company} className="h-12" />
            <p className="text-right text-[10px] leading-snug text-slate-500">{t.company}{t.ntn ? <><br />NTN {t.ntn}</> : null}{t.address ? <><br />{t.address}</> : null}</p>
          </header>
          <h1 className="text-center font-serif text-xl font-semibold uppercase tracking-wide">Certificate of deduction of income tax on salary</h1>
          <p className="mt-1 text-center text-xs text-slate-500">Tax year {fy} · 1 July {y} to 30 June {y + 1}</p>
          <p className="mt-6 text-sm leading-relaxed">
            Certified that a sum of <b>Rs. {n(r.tax)}</b> (Rupees {rupeesInWords(r.tax)} only) on account of income tax has been deducted from the salary of
            {" "}<b>{r.emp.fullName}</b>{r.emp.cnic ? <>, CNIC <b>{r.emp.cnic}</b></> : null}{r.emp.ntn ? <>, NTN <b>{r.emp.ntn}</b></> : null}{r.emp.designation ? <>, {r.emp.designation.name}</> : null}{r.emp.department ? <> ({r.emp.department.name})</> : null},
            {" "}on payment of total salary of <b>Rs. {n(r.gross)}</b> (Rupees {rupeesInWords(r.gross)} only) during the tax year {fy}, and deposited with the Federal Board of Revenue as per the details below.
          </p>
          <table className="mt-5 w-full text-sm">
            <thead className="border-b border-slate-300 text-left text-xs uppercase text-slate-500"><tr><th className="py-2">Month</th><th className="py-2 text-right">Gross salary</th><th className="py-2 text-right">Income tax deducted</th><th className="py-2 text-right">Net paid</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.slips.map((s) => <tr key={s.id}><td className="py-1.5">{format(monthDate(s.run.month), "MMMM yyyy")}</td><td className="py-1.5 text-right tabular-nums">{n(s.earnings)}</td><td className="py-1.5 text-right tabular-nums">{n(s.tax)}</td><td className="py-1.5 text-right tabular-nums">{n(s.net)}</td></tr>)}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 font-semibold"><tr><td className="py-2">Total (PKR)</td><td className="py-2 text-right tabular-nums">{n(r.gross)}</td><td className="py-2 text-right tabular-nums">{n(r.tax)}</td><td className="py-2 text-right tabular-nums">{n(r.net)}</td></tr></tfoot>
          </table>
          <div className="mt-16 flex items-end justify-between text-sm">
            <p className="text-xs text-slate-500">Issued {format(new Date(), "d MMMM yyyy")}<br />Employee code {r.emp.code}</p>
            <div className="w-56 border-t border-slate-400 pt-2 text-center"><p className="font-medium">{t.signName || "Authorised signatory"}</p><p className="text-xs text-slate-500">{t.signTitle || "Human Resources"}, {t.company}</p></div>
          </div>
          <footer className="mt-12 border-t border-slate-200 pt-3 text-center text-[10px] text-slate-400">Computer-generated from the payroll on record · {t.company}</footer>
        </section>
      ))}
    </main>
  );
}
