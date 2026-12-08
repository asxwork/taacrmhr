// Annual salary income-tax certificates (Pakistan tax year 1 July – 30 June) from the approved / paid payslips.
import { db } from "./db";
import type { Prisma } from "@prisma/client";

export const TAX_KEYS = { ntn: "tax.companyNtn", address: "tax.companyAddress", signName: "tax.signName", signTitle: "tax.signTitle" } as const;

/** "2025-26" for a date in that tax year. */
export function taxYearOf(d = new Date()) {
  const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
export function taxYearMonths(fy: string) {
  const y = Number(fy.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => { const m = (6 + i) % 12, yr = y + (6 + i >= 12 ? 1 : 0); return `${yr}-${String(m + 1).padStart(2, "0")}`; });
}
export const validTaxYear = (fy: string | undefined) => (fy && /^\d{4}-\d{2}$/.test(fy) && (Number(fy.slice(0, 4)) + 1) % 100 === Number(fy.slice(5)) ? fy : taxYearOf());

export async function taxSettings() {
  const rows = await db.setting.findMany({ where: { key: { in: [...Object.values(TAX_KEYS), "company.name"] } } });
  const g = (k: string) => rows.find((r) => r.key === k)?.value ?? "";
  return { company: g("company.name") || "The Advisor Associates", ntn: g(TAX_KEYS.ntn), address: g(TAX_KEYS.address), signName: g(TAX_KEYS.signName), signTitle: g(TAX_KEYS.signTitle) };
}

/** Per employee: the payslips of that tax year with totals. */
export async function taxYearRows(fy: string, where: Prisma.EmployeeWhereInput) {
  const months = taxYearMonths(fy);
  const slips = await db.payslip.findMany({
    where: { employee: where, run: { status: { in: ["approved", "paid"] }, month: { in: months } } },
    include: { run: { select: { month: true } }, employee: { select: { id: true, fullName: true, code: true, cnic: true, ntn: true, status: true, joiningDate: true, designation: { select: { name: true } }, department: { select: { name: true } } } } },
    orderBy: { run: { month: "asc" } },
  });
  const by = new Map<string, { emp: (typeof slips)[number]["employee"]; slips: typeof slips; gross: number; tax: number; net: number }>();
  for (const s of slips) {
    const r = by.get(s.employeeId) ?? { emp: s.employee, slips: [], gross: 0, tax: 0, net: 0 };
    r.slips.push(s); r.gross += s.earnings; r.tax += s.tax; r.net += s.net;
    by.set(s.employeeId, r);
  }
  return [...by.values()].sort((a, b) => a.emp.fullName.localeCompare(b.emp.fullName));
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r]! : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ""}`;
  return [h ? `${ONES[h]} Hundred` : "", rest].filter(Boolean).join(" ");
}
/** 1234567 → "Twelve Lac Thirty Four Thousand Five Hundred Sixty Seven" (Pakistani grouping). */
export function rupeesInWords(amount: number) {
  let n = Math.round(Math.abs(amount));
  if (!n) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lac = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${crore >= 1000 ? rupeesInWords(crore) : below1000(crore)} Crore`);
  if (lac) parts.push(`${below1000(lac)} Lac`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}
