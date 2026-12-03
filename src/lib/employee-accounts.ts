// Employee accounts: one running statement per employee — opening balance, advances and loans given, repayments
// (payroll deductions or by hand) and adjustments. Balance > 0 = the employee owes the company. Server only.
import { db } from "./db";

export type StatementRow = { date: Date; kind: "opening" | "loan" | "advance" | "repayment" | "adjustment"; label: string; debit: number; credit: number; balance: number; ref?: string };

/** One employee's statement, oldest first, with the running balance. */
export async function employeeStatement(employeeId: string) {
  const [entries, loans] = await Promise.all([
    db.employeeAccountEntry.findMany({ where: { employeeId } }),
    db.loan.findMany({ where: { employeeId, status: { in: ["active", "closed"] } }, include: { repayments: true } }),
  ]);
  const raw: Omit<StatementRow, "balance">[] = [];
  for (const e of entries) raw.push({ date: e.date, kind: e.kind === "opening" ? "opening" : "adjustment", label: e.note || (e.kind === "opening" ? "Opening balance" : "Adjustment"), debit: e.amount > 0 ? e.amount : 0, credit: e.amount < 0 ? -e.amount : 0, ref: e.id });
  for (const l of loans) {
    raw.push({ date: l.createdAt, kind: l.kind === "advance" ? "advance" : "loan", label: `${l.kind === "advance" ? "Advance" : "Loan"} given${l.reason ? ` — ${l.reason}` : ""} (${l.installment.toLocaleString("en-PK")}/month from ${l.startMonth})`, debit: l.amount, credit: 0 });
    for (const r of l.repayments) raw.push({ date: r.createdAt, kind: "repayment", label: r.runId ? `Deducted in payroll${r.note ? ` — ${r.note}` : ""}` : `Repaid${r.note ? ` — ${r.note}` : ""}`, debit: 0, credit: r.amount });
  }
  raw.sort((a, b) => +a.date - +b.date || (a.kind === "opening" ? -1 : b.kind === "opening" ? 1 : 0));
  let bal = 0;
  const rows: StatementRow[] = raw.map((r) => { bal += r.debit - r.credit; return { ...r, balance: Math.round(bal * 100) / 100 }; });
  return { rows, balance: bal, debit: rows.reduce((a, r) => a + r.debit, 0), credit: rows.reduce((a, r) => a + r.credit, 0) };
}

/** Everyone's current balance (owed by the employee), for the list. */
export async function accountBalances() {
  const [entries, loans] = await Promise.all([
    db.employeeAccountEntry.groupBy({ by: ["employeeId"], _sum: { amount: true } }),
    db.loan.findMany({ where: { status: { in: ["active", "closed"] } }, select: { employeeId: true, amount: true, repayments: { select: { amount: true } } } }),
  ]);
  const m = new Map<string, number>();
  for (const e of entries) m.set(e.employeeId, (m.get(e.employeeId) ?? 0) + (e._sum.amount ?? 0));
  for (const l of loans) m.set(l.employeeId, (m.get(l.employeeId) ?? 0) + l.amount - l.repayments.reduce((a, r) => a + r.amount, 0));
  return m;
}
