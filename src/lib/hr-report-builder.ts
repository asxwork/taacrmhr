// Reports → HR → Build a report: pick any employee columns (and the shared filters), see it as a sheet, save it.
// Client-safe: keys, labels, groups. The table itself is built in hr-report-builder-server.ts.

export const FIELD_GROUPS = ["Basic", "Job", "Dates", "Personal", "Contact", "Emergency", "Pay"] as const;
type Group = (typeof FIELD_GROUPS)[number];
export type FieldDef = { key: string; label: string; group: Group; payroll?: boolean };

export const FIELDS: FieldDef[] = [
  { key: "code", label: "Code", group: "Basic" },
  { key: "fullName", label: "Name", group: "Basic" },
  { key: "status", label: "Status", group: "Basic" },
  { key: "employmentType", label: "Employment type", group: "Basic" },
  { key: "department", label: "Department", group: "Job" },
  { key: "designation", label: "Designation", group: "Job" },
  { key: "jobTitle", label: "Job title", group: "Job" },
  { key: "grade", label: "Grade", group: "Job" },
  { key: "branch", label: "Branch", group: "Job" },
  { key: "location", label: "Work location", group: "Job" },
  { key: "company", label: "Company", group: "Job" },
  { key: "manager", label: "Line manager", group: "Job" },
  { key: "shift", label: "Shift", group: "Job" },
  { key: "groups", label: "Groups", group: "Job" },
  { key: "joiningDate", label: "Joined", group: "Dates" },
  { key: "service", label: "Service (years)", group: "Dates" },
  { key: "probationEnd", label: "Probation ends", group: "Dates" },
  { key: "confirmedAt", label: "Confirmed", group: "Dates" },
  { key: "lastWorkingDay", label: "Last working day", group: "Dates" },
  { key: "exitType", label: "Exit type", group: "Dates" },
  { key: "exitReason", label: "Exit reason", group: "Dates" },
  { key: "fatherName", label: "Father's name", group: "Personal" },
  { key: "gender", label: "Gender", group: "Personal" },
  { key: "dob", label: "Date of birth", group: "Personal" },
  { key: "age", label: "Age", group: "Personal" },
  { key: "maritalStatus", label: "Marital status", group: "Personal" },
  { key: "bloodGroup", label: "Blood group", group: "Personal" },
  { key: "religion", label: "Religion", group: "Personal" },
  { key: "nationality", label: "Nationality", group: "Personal" },
  { key: "cnic", label: "CNIC", group: "Personal" },
  { key: "cnicExpiry", label: "CNIC expiry", group: "Personal" },
  { key: "phone", label: "Mobile", group: "Contact" },
  { key: "officialEmail", label: "Official email", group: "Contact" },
  { key: "personalEmail", label: "Personal email", group: "Contact" },
  { key: "address", label: "Address", group: "Contact" },
  { key: "city", label: "City", group: "Contact" },
  { key: "emergencyName", label: "Emergency contact", group: "Emergency" },
  { key: "emergencyRelation", label: "Relation", group: "Emergency" },
  { key: "emergencyPhone", label: "Emergency phone", group: "Emergency" },
  { key: "gross", label: "Gross salary", group: "Pay", payroll: true },
  { key: "paymentMethod", label: "Payment method", group: "Pay", payroll: true },
  { key: "bankName", label: "Bank", group: "Pay", payroll: true },
  { key: "accountTitle", label: "Account title", group: "Pay", payroll: true },
  { key: "accountNumber", label: "Account number", group: "Pay", payroll: true },
  { key: "ntn", label: "NTN", group: "Pay", payroll: true },
];
export const DEFAULT_COLUMNS = ["code", "fullName", "department", "designation", "branch", "joiningDate", "status"];

/** Column keys from a URL/saved list: known ones only, in the order given, pay columns only with Payroll access. */
export function cleanColumns(keys: string[], payroll: boolean) {
  const ok = new Set(FIELDS.filter((f) => payroll || !f.payroll).map((f) => f.key));
  const out = [...new Set(keys.filter((k) => ok.has(k)))];
  return out.length ? out : DEFAULT_COLUMNS;
}

