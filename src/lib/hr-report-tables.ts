// HR → Reports → Generate Reports: employee, probation, travel, expense and loan reports as tables (page + CSV).
import { differenceInMonths, differenceInYears, format, getYear, setYear, startOfDay } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { attendanceReport } from "./attendance-reports";
import { balancesFor } from "./leave";

// `group` places a report in the library on Reports → HR; `dated` shows a date range; `ahead` makes that range start
// today and look 30 days forward (birthdays, documents); `payroll` reports show pay data, so they need Payroll access.
export const HR_REPORTS = [
  { value: "employees", label: "Employee Reports", group: "People", about: "Everyone on staff with job, contact and custom fields", dated: false },
  { value: "headcount", label: "Headcount Report", group: "People", about: "How many people by department, branch, designation, gender and type", dated: false },
  { value: "joiners", label: "New Joiners Report", group: "People", about: "Who joined in the period, with department and probation end", dated: true },
  { value: "leavers", label: "Leavers & Turnover Report", group: "People", about: "Who left, why, after how long, and the turnover rate", dated: true },
  { value: "attrition", label: "Attrition Trend Report", group: "People", about: "Month by month: headcount, joiners, leavers and turnover rate, with why people left", dated: true },
  { value: "service", label: "Length of Service Report", group: "People", about: "Years of service and age of each employee, longest first", dated: false },
  { value: "probation", label: "Employee Probation Reports", group: "People", about: "Probation end dates, review scores and decisions", dated: false },
  { value: "contacts", label: "Emergency Contacts Report", group: "People", about: "Emergency contact, relation and phone for everyone", dated: false },
  { value: "birthdays", label: "Birthdays Report", group: "Celebrations", about: "Birthdays coming up in the period", dated: true, ahead: true },
  { value: "anniversaries", label: "Work Anniversaries Report", group: "Celebrations", about: "Work anniversaries coming up, with years completed", dated: true, ahead: true },
  { value: "documents", label: "Document Expiry Report", group: "Compliance", about: "CNIC, passport, licence and uploaded documents expiring (or already expired)", dated: true, ahead: true },
  { value: "missing-records", label: "Missing Records (Compliance) Report", group: "Compliance", about: "Who is missing CNIC, date of birth, phone, emergency contact, department, manager, shift or a CNIC copy", dated: false },
  { value: "assets", label: "Assets Report", group: "Compliance", about: "Company equipment and who holds it", dated: false },
  { value: "leave-balances", label: "Leave Balance Report", group: "Leave & time", about: "Entitled, used, pending and available days per leave type", dated: false },
  { value: "leave-taken", label: "Leave Taken Report", group: "Leave & time", about: "Approved leave in the period, by employee and type", dated: true },
  { value: "travel", label: "Travel Reports", group: "Leave & time", about: "Business travel and official duty days", dated: true },
  { value: "expenses", label: "Expense Reports", group: "Money", about: "Expense claims in the period with status", dated: true },
  { value: "loans", label: "Loan & Advances Reports", group: "Money", about: "Loans and advances with repaid and outstanding amounts", dated: false },
  { value: "increments", label: "Increments & Promotions Report", group: "Money", about: "Salary changes in the period: old and new salary and the change", dated: true, payroll: true },
  { value: "salaries", label: "Salary Report", group: "Money", about: "Current gross salary, payment method and next increment date", dated: false, payroll: true },
  { value: "banks", label: "Bank Details Report", group: "Money", about: "Bank, account title and account number for salary transfer", dated: false, payroll: true },
] as const satisfies readonly { value: string; label: string; group: string; about: string; dated: boolean; ahead?: boolean; payroll?: boolean }[];
export type HrReport = (typeof HR_REPORTS)[number]["value"];
export const HR_REPORT_GROUPS = ["People", "Celebrations", "Compliance", "Leave & time", "Money"] as const;
/** Reports that show pay data: only for people with Payroll access. */
export const isPayrollReport = (t: string) => HR_REPORTS.some((r) => r.value === t && "payroll" in r && r.payroll);

const d = (v: Date | null | undefined) => (v ? format(v, "yyyy-MM-dd") : "");

export async function hrTable(type: HrReport, from: Date, to: Date, scope: Prisma.EmployeeWhereInput): Promise<{ head: string[]; rows: (string | number)[][] }> {
  switch (type) {
    case "employees": {
      const [rows, custom] = await Promise.all([
        db.employee.findMany({ where: { ...scope, status: { not: "left" } }, include: { department: true, designation: true, branch: true, manager: true }, orderBy: { code: "asc" } }),
        db.customField.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
      ]);
      const cf = (json: string | null) => { try { return json ? (JSON.parse(json) as Record<string, string>) : {}; } catch { return {}; } };
      return {
        head: ["Code", "Name", "Department", "Designation", "Branch", "Line manager", "Joined", "Status", "Type", "Gender", "D.O.B", "CNIC", "Mobile", "Email", "Blood group", ...custom.map((f) => f.label)],
        rows: rows.map((e) => [e.code, e.fullName, e.department?.name ?? "", e.designation?.name ?? "", e.branch?.name ?? "", e.manager?.fullName ?? "", d(e.joiningDate), e.status, e.employmentType, e.gender ?? "", d(e.dob), e.cnic ?? "", e.phone ?? "", e.officialEmail ?? e.personalEmail ?? "", e.bloodGroup ?? "", ...custom.map((f) => cf(e.customData)[f.id] ?? "")]),
      };
    }
    case "probation": {
      const rows = await db.employee.findMany({ where: { ...scope, OR: [{ status: "probation" }, { probationReviews: { some: {} } }] }, include: { designation: true, manager: true, probationReviews: { orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { probationEnd: "asc" } });
      return {
        head: ["Code", "Name", "Designation", "Line manager", "Joined", "Probation ends", "Status", "Review score", "Recommendation", "Decision"],
        rows: rows.map((e) => { const r = e.probationReviews[0]; return [e.code, e.fullName, e.designation?.name ?? "", e.manager?.fullName ?? "", d(e.joiningDate), d(e.probationEnd), e.status, r ? Number(r.overall.toFixed(1)) : "", r?.recommendation ?? "", r?.decision ?? ""]; }),
      };
    }
    case "travel":
      return attendanceReport("travel", from, to, scope);
    case "expenses": {
      const rows = await db.expense.findMany({ where: { employee: scope, date: { gte: from, lte: to } }, include: { employee: { select: { code: true, fullName: true } } }, orderBy: { date: "desc" } });
      const total = rows.filter((x) => x.status !== "rejected" && x.status !== "cancelled").reduce((s, x) => s + x.amount, 0);
      return {
        head: ["Date", "Code", "Employee", "Category", "Description", "Amount", "Status"],
        rows: [...rows.map((x) => [d(x.date), x.employee.code, x.employee.fullName, x.category, x.description ?? "", Math.round(x.amount), x.status]), ["Total", "", "", "", "excluding rejected", Math.round(total), ""]],
      };
    }
    case "headcount": {
      const rows = await db.employee.findMany({ where: { ...scope, status: { not: "left" } }, select: { gender: true, employmentType: true, status: true, department: { select: { name: true } }, branch: { select: { name: true } }, designation: { select: { name: true } } } });
      const total = rows.length || 1;
      const out: (string | number)[][] = [];
      const add = (by: string, pick: (e: (typeof rows)[number]) => string) => {
        const m = new Map<string, number>();
        for (const e of rows) m.set(pick(e), (m.get(pick(e)) ?? 0) + 1);
        for (const [k, n] of [...m.entries()].sort((a, b) => b[1] - a[1])) out.push([by, k, n, `${Math.round((n / total) * 100)}%`]);
      };
      add("Department", (e) => e.department?.name ?? "Not set");
      add("Branch", (e) => e.branch?.name ?? "Not set");
      add("Designation", (e) => e.designation?.name ?? "Not set");
      add("Gender", (e) => (e.gender ? e.gender[0]!.toUpperCase() + e.gender.slice(1) : "Not set"));
      add("Employment type", (e) => e.employmentType);
      add("Status", (e) => e.status);
      return { head: ["By", "Group", "People", "Share"], rows: [...out, ["Total", "", rows.length, "100%"]] };
    }
    case "joiners": {
      const rows = await db.employee.findMany({ where: { ...scope, joiningDate: { gte: from, lte: to } }, include: { department: true, designation: true, branch: true, manager: true }, orderBy: { joiningDate: "asc" } });
      return {
        head: ["Joined", "Code", "Name", "Department", "Designation", "Branch", "Line manager", "Type", "Probation ends", "Status"],
        rows: rows.map((e) => [d(e.joiningDate), e.code, e.fullName, e.department?.name ?? "", e.designation?.name ?? "", e.branch?.name ?? "", e.manager?.fullName ?? "", e.employmentType, d(e.probationEnd), e.status]),
      };
    }
    case "leavers": {
      // Left in the period: by left date, or by last working day when no left date was recorded.
      const [rows, startCount, endCount] = await Promise.all([
        db.employee.findMany({ where: { ...scope, OR: [{ leftAt: { gte: from, lte: to } }, { status: "left", leftAt: null, lastWorkingDay: { gte: from, lte: to } }] }, include: { department: true, designation: true }, orderBy: { leftAt: "asc" } }),
        db.employee.count({ where: { ...scope, joiningDate: { lte: from }, OR: [{ leftAt: null, status: { not: "left" } }, { leftAt: { gt: from } }] } }),
        db.employee.count({ where: { ...scope, joiningDate: { lte: to }, OR: [{ leftAt: null, status: { not: "left" } }, { leftAt: { gt: to } }] } }),
      ]);
      const avg = (startCount + endCount) / 2;
      const rate = avg ? `${((rows.length / avg) * 100).toFixed(1)}%` : "—";
      return {
        head: ["Left on", "Code", "Name", "Department", "Designation", "Joined", "Service", "Exit type", "Reason"],
        rows: [
          ...rows.map((e) => { const left = e.leftAt ?? e.lastWorkingDay; const m = left ? differenceInMonths(left, e.joiningDate) : 0; return [d(left), e.code, e.fullName, e.department?.name ?? "", e.designation?.name ?? "", d(e.joiningDate), `${Math.floor(m / 12)}y ${m % 12}m`, e.exitType ?? "", e.exitReason ?? ""]; }),
          ["Total", "", `${rows.length} left`, "", "", "", "", "Turnover", `${rate} (headcount ${startCount} → ${endCount})`],
        ],
      };
    }
    case "attrition": {
      // One row per month in the range: headcount at the start and end, joiners, leavers, monthly turnover.
      const emps = await db.employee.findMany({ where: scope, select: { joiningDate: true, leftAt: true, lastWorkingDay: true, status: true, exitType: true } });
      const leftOn = (e: (typeof emps)[number]) => e.leftAt ?? (e.status === "left" ? e.lastWorkingDay : null);
      const on = (at: Date) => emps.filter((e) => e.joiningDate <= at && (!leftOn(e) || leftOn(e)! > at)).length;
      const out: (string | number)[][] = [];
      let totalLeft = 0, totalJoined = 0;
      for (let m = new Date(from.getFullYear(), from.getMonth(), 1); m <= to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
        const end = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
        const startN = on(new Date(m.getTime() - 1)), endN = on(end);
        const joined = emps.filter((e) => e.joiningDate >= m && e.joiningDate <= end).length;
        const leavers = emps.filter((e) => { const l = leftOn(e); return !!l && l >= m && l <= end; });
        const why = new Map<string, number>();
        for (const e of leavers) why.set(e.exitType || "not set", (why.get(e.exitType || "not set") ?? 0) + 1);
        const avg = (startN + endN) / 2;
        totalLeft += leavers.length; totalJoined += joined;
        out.push([format(m, "MMM yyyy"), startN, joined, leavers.length, endN, avg ? `${((leavers.length / avg) * 100).toFixed(1)}%` : "—", [...why].map(([k, n]) => `${k} ${n}`).join(", ")]);
      }
      return { head: ["Month", "Headcount at start", "Joined", "Left", "Headcount at end", "Turnover", "Why they left"], rows: [...out, ["Total", "", totalJoined, totalLeft, "", "", ""]] };
    }
    case "missing-records": {
      const rows = await db.employee.findMany({
        where: { ...scope, status: { not: "left" } }, orderBy: { fullName: "asc" },
        select: { code: true, fullName: true, cnic: true, dob: true, phone: true, emergencyPhone: true, departmentId: true, designationId: true, managerId: true, shiftId: true, department: { select: { name: true } }, documents: { select: { type: true, title: true } }, relatives: { where: { emergency: true }, select: { id: true }, take: 1 } },
      });
      const list = rows.map((e) => {
        const miss: string[] = [];
        if (!e.cnic) miss.push("CNIC number");
        if (!e.documents.some((x) => /cnic/i.test(`${x.type} ${x.title}`))) miss.push("CNIC copy");
        if (!e.dob) miss.push("Date of birth");
        if (!e.phone) miss.push("Phone");
        if (!e.emergencyPhone && !e.relatives.length) miss.push("Emergency contact");
        if (!e.departmentId) miss.push("Department");
        if (!e.designationId) miss.push("Designation");
        if (!e.managerId) miss.push("Line manager");
        if (!e.shiftId) miss.push("Shift");
        return { e, miss };
      }).filter((x) => x.miss.length).sort((a, b) => b.miss.length - a.miss.length);
      return { head: ["Code", "Name", "Department", "Missing", "What's missing"], rows: [...list.map(({ e, miss }) => [e.code, e.fullName, e.department?.name ?? "", miss.length, miss.join(", ")]), ["Total", `${list.length} of ${rows.length} people`, "", "", ""]] };
    }
    case "service": {
      const now = new Date();
      const rows = await db.employee.findMany({ where: { ...scope, status: { not: "left" } }, include: { department: true, designation: true }, orderBy: { joiningDate: "asc" } });
      return {
        head: ["Code", "Name", "Department", "Designation", "Joined", "Service", "Age", "Status"],
        rows: rows.map((e) => { const m = differenceInMonths(now, e.joiningDate); return [e.code, e.fullName, e.department?.name ?? "", e.designation?.name ?? "", d(e.joiningDate), `${Math.floor(m / 12)}y ${m % 12}m`, e.dob ? differenceInYears(now, e.dob) : "", e.status]; }),
      };
    }
    case "contacts": {
      const rows = await db.employee.findMany({ where: { ...scope, status: { not: "left" } }, include: { department: true, relatives: { where: { emergency: true }, take: 1 } }, orderBy: { fullName: "asc" } });
      return {
        head: ["Code", "Name", "Department", "Mobile", "Blood group", "Emergency contact", "Relation", "Emergency phone"],
        rows: rows.map((e) => { const r = e.relatives[0]; return [e.code, e.fullName, e.department?.name ?? "", e.phone ?? "", e.bloodGroup ?? "", e.emergencyName ?? r?.name ?? "", e.emergencyRelation ?? r?.relation ?? "", e.emergencyPhone ?? r?.phone ?? ""]; }),
      };
    }
    case "birthdays":
    case "anniversaries": {
      const rows = await db.employee.findMany({ where: { ...scope, status: { not: "left" }, ...(type === "birthdays" && { dob: { not: null } }) }, include: { department: true, designation: true } });
      // The next occurrence of the date on or after `from`, kept when it falls inside the range.
      const next = (date: Date) => { let x = setYear(startOfDay(date), getYear(from)); if (x < startOfDay(from)) x = setYear(x, getYear(from) + 1); return x; };
      const list = rows.flatMap((e) => {
        const base = type === "birthdays" ? e.dob! : e.joiningDate;
        const on = next(base);
        if (on > to) return [];
        const years = getYear(on) - getYear(base);
        if (type === "anniversaries" && years < 1) return [];
        return [{ e, on, years }];
      }).sort((a, b) => +a.on - +b.on);
      return {
        head: [type === "birthdays" ? "Birthday" : "Anniversary", "Day", "Code", "Name", "Department", "Designation", type === "birthdays" ? "Turns" : "Years"],
        rows: list.map(({ e, on, years }) => [format(on, "d MMM yyyy"), format(on, "EEEE"), e.code, e.fullName, e.department?.name ?? "", e.designation?.name ?? "", years]),
      };
    }
    case "documents": {
      const today = startOfDay(new Date());
      const [emps, docs] = await Promise.all([
        db.employee.findMany({ where: { ...scope, status: { not: "left" }, OR: [{ cnicExpiry: { lte: to } }, { passportExpiry: { lte: to } }, { licenseExpiry: { lte: to } }] }, select: { code: true, fullName: true, cnicExpiry: true, passportExpiry: true, licenseExpiry: true } }),
        db.employeeDocument.findMany({ where: { employee: { ...scope, status: { not: "left" } }, expiresAt: { lte: to } }, include: { employee: { select: { code: true, fullName: true } } } }),
      ]);
      const list: { on: Date; code: string; name: string; doc: string }[] = [];
      for (const e of emps) for (const [k, label] of [["cnicExpiry", "CNIC"], ["passportExpiry", "Passport"], ["licenseExpiry", "Driving licence"]] as const) { const v = e[k]; if (v && v <= to) list.push({ on: v, code: e.code, name: e.fullName, doc: label }); }
      for (const x of docs) list.push({ on: x.expiresAt!, code: x.employee.code, name: x.employee.fullName, doc: x.title || x.type });
      list.sort((a, b) => +a.on - +b.on);
      return {
        head: ["Expires", "Code", "Name", "Document", "Status"],
        rows: list.map((x) => { const days = Math.round((+startOfDay(x.on) - +today) / 86_400_000); return [d(x.on), x.code, x.name, x.doc, days < 0 ? `expired ${-days} day(s) ago` : days === 0 ? "expires today" : `in ${days} day(s)`]; }),
      };
    }
    case "assets": {
      const rows = await db.asset.findMany({ where: { OR: [{ assignedToId: null }, { assignedTo: scope }] }, include: { assignedTo: { select: { code: true, fullName: true } } }, orderBy: [{ status: "asc" }, { tag: "asc" }] });
      return {
        head: ["Tag", "Asset", "Category", "Serial", "Status", "Held by", "Since", "Cost"],
        rows: rows.map((a) => [a.tag, a.name, a.category, a.serial ?? "", a.status, a.assignedTo ? `${a.assignedTo.fullName} (${a.assignedTo.code})` : "", d(a.assignedAt), a.cost != null ? Math.round(a.cost) : ""]),
      };
    }
    case "leave-balances": {
      const year = getYear(new Date());
      const emps = await db.employee.findMany({ where: { ...scope, status: { not: "left" } }, select: { id: true, code: true, fullName: true }, orderBy: { fullName: "asc" } });
      const out: (string | number)[][] = [];
      for (const e of emps) {
        for (const b of await balancesFor(e.id, year)) {
          out.push([e.code, e.fullName, b.type.name, b.unlimited ? "no limit" : b.entitled, b.carried + b.adjusted, b.used, b.pending, b.unlimited ? "no limit" : Number(b.available.toFixed(1))]);
        }
      }
      return { head: ["Code", "Name", `Leave type (${year})`, "Entitled", "Carried / adjusted", "Used", "Pending", "Available"], rows: out };
    }
    case "leave-taken": {
      const rows = await db.leaveRequest.findMany({ where: { employee: scope, status: "approved", from: { lte: to }, to: { gte: from } }, include: { employee: { select: { code: true, fullName: true } }, type: { select: { name: true, paid: true } } }, orderBy: { from: "asc" } });
      const total = rows.reduce((s, r) => s + r.days, 0);
      return {
        head: ["From", "To", "Code", "Name", "Leave type", "Paid", "Days", "Reason"],
        rows: [...rows.map((r) => [d(r.from), d(r.to), r.employee.code, r.employee.fullName, r.type.name, r.type.paid ? "yes" : "no", r.days, r.reason ?? ""]), ["Total", "", "", "", "", "", total, ""]],
      };
    }
    case "increments": {
      const rows = await db.salaryRevision.findMany({ where: { employee: scope, effectiveFrom: { gte: from, lte: to }, status: { not: "rejected" } }, include: { employee: { select: { code: true, fullName: true } } }, orderBy: { effectiveFrom: "asc" } });
      return {
        head: ["Effective", "Code", "Name", "Type", "Old salary", "New salary", "Change", "Change %", "Status", "Reason"],
        rows: rows.map((r) => [d(r.effectiveFrom), r.employee.code, r.employee.fullName, r.kind, Math.round(r.oldGross), Math.round(r.newGross), Math.round(r.newGross - r.oldGross), r.oldGross ? `${(((r.newGross - r.oldGross) / r.oldGross) * 100).toFixed(1)}%` : "", r.status, r.reason ?? ""]),
      };
    }
    case "salaries": {
      const rows = await db.employee.findMany({ where: { ...scope, status: { not: "left" } }, include: { department: true, designation: true, salary: { select: { gross: true, paymentMethod: true, nextIncrementAt: true } } }, orderBy: { fullName: "asc" } });
      const total = rows.reduce((s, e) => s + (e.salary?.gross ?? 0), 0);
      return {
        head: ["Code", "Name", "Department", "Designation", "Gross salary", "Paid by", "Next increment"],
        rows: [...rows.map((e) => [e.code, e.fullName, e.department?.name ?? "", e.designation?.name ?? "", e.salary ? Math.round(e.salary.gross) : "not set", e.salary?.paymentMethod ?? "", d(e.salary?.nextIncrementAt)]), ["Total", `${rows.length} people`, "", "", Math.round(total), "", ""]],
      };
    }
    case "banks": {
      const rows = await db.employee.findMany({ where: { ...scope, status: { not: "left" } }, select: { code: true, fullName: true, bankName: true, accountTitle: true, accountNumber: true, salary: { select: { paymentMethod: true } } }, orderBy: { fullName: "asc" } });
      return {
        head: ["Code", "Name", "Paid by", "Bank", "Account title", "Account / IBAN"],
        rows: rows.map((e) => [e.code, e.fullName, e.salary?.paymentMethod ?? "bank", e.bankName ?? "", e.accountTitle ?? "", e.accountNumber ?? (e.salary?.paymentMethod === "bank" || !e.salary ? "missing" : "")]),
      };
    }
    case "loans": {
      const rows = await db.loan.findMany({ where: { employee: scope, status: { in: ["active", "closed", "pending"] } }, include: { employee: { select: { code: true, fullName: true } }, repayments: true }, orderBy: { createdAt: "desc" } });
      return {
        head: ["Code", "Employee", "Type", "Amount", "Installment", "Repaid", "Outstanding", "From month", "Status"],
        rows: rows.map((l) => { const repaid = l.repayments.reduce((s, r) => s + r.amount, 0); return [l.employee.code, l.employee.fullName, l.kind, Math.round(l.amount), Math.round(l.installment), Math.round(repaid), Math.round(Math.max(0, l.amount - repaid)), l.startMonth, l.status]; }),
      };
    }
  }
}
