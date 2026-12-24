// Daily report templates: each department / designation fills its own numbered list (the format teams already send
// on WhatsApp), with the numbers AMS knows filled in for them. Plain data so the browser can use it too.

export type AutoKey =
  | "arrival" | "departure" | "calls" | "reached" | "whatsapp" | "leadsAssigned" | "leadsConnected" | "prospective"
  | "visits" | "meetings" | "followups" | "leadsAdded" | "deals" | "tasksDone";

/** What AMS can fill in by itself, from the day's attendance, calls, leads and activities. */
export const AUTO: { key: AutoKey; label: string; kind: "time" | "number" }[] = [
  { key: "arrival", label: "Check-in time", kind: "time" },
  { key: "departure", label: "Check-out time", kind: "time" },
  { key: "calls", label: "Calls made", kind: "number" },
  { key: "reached", label: "Calls answered", kind: "number" },
  { key: "whatsapp", label: "WhatsApp messages", kind: "number" },
  { key: "leadsAssigned", label: "Leads given to me", kind: "number" },
  { key: "leadsConnected", label: "Leads I spoke to", kind: "number" },
  { key: "prospective", label: "Leads moved to interested / hot", kind: "number" },
  { key: "visits", label: "Site visits done", kind: "number" },
  { key: "meetings", label: "Meetings done", kind: "number" },
  { key: "followups", label: "Follow-ups done", kind: "number" },
  { key: "leadsAdded", label: "New leads added", kind: "number" },
  { key: "deals", label: "Deals closed", kind: "number" },
  { key: "tasksDone", label: "To-dos done", kind: "number" },
];

export type FieldKind = "number" | "yesno" | "time" | "text";
export type ReportField = { label: string; kind: FieldKind; auto?: AutoKey | ""; target?: number | null };
export type ReportTemplate = {
  id: string; name: string;
  /** Who fills it: department / designation ids picked in the editor. */
  departments: string[]; designations: string[];
  /** Specific people (user ids) — beats department and designation. */
  users?: string[];
  /** Fallback until someone picks: a designation or department whose name contains one of these words. */
  keywords: string[];
  fields: ReportField[];
  /** Show the free "Notes" box under the list. */
  notes?: boolean;
};

const f = (label: string, kind: FieldKind, auto?: AutoKey, target?: number): ReportField => ({ label, kind, ...(auto ? { auto } : {}), ...(target ? { target } : {}) });
const inOut = [f("Arrival Time", "time", "arrival"), f("Departure Time", "time", "departure")];

export const DEFAULT_TEMPLATES: ReportTemplate[] = [
  {
    id: "sales", name: "Sales", departments: [], designations: [], keywords: ["sales", "agent", "consultant", "realtor", "property advisor", "business development"],
    fields: [
      ...inOut,
      f("Total Calls", "number", "calls", 50),
      f("Total Group Postings", "number", undefined, 10),
      f("Total Leads Assigned", "number", "leadsAssigned"),
      f("Total Leads Connected", "number", "leadsConnected"),
      f("Total Prospective Leads", "number", "prospective"),
      f("Total Client Visits", "number", "visits"),
      f("Total Client Meetings", "number", "meetings"),
      f("Location Shared in Group", "yesno"),
      f("Follow-ups Completed", "yesno"),
    ],
  },
  {
    id: "videographer", name: "Videographer", departments: [], designations: [], keywords: ["videographer", "video", "editor", "cinematographer"],
    fields: [
      ...inOut,
      f("Shoots Done", "number"),
      f("Videos Edited", "number", undefined, 3),
      f("Reels / Videos Delivered", "number"),
      f("Videos Posted", "number"),
      f("Raw Footage Backed Up", "yesno"),
      f("Pending Edits", "number"),
      f("Shoot Planned for Tomorrow", "text"),
    ],
  },
  {
    id: "social", name: "Social media manager", departments: [], designations: [], keywords: ["social media", "smm", "content"],
    fields: [
      ...inOut,
      f("Posts Published", "number", undefined, 3),
      f("Stories Posted", "number", undefined, 10),
      f("Reels Posted", "number", undefined, 1),
      f("Comments / DMs Replied", "number"),
      f("Leads from Social Media", "number"),
      f("Ad Spend Today (PKR)", "number"),
      f("Content Calendar Updated", "yesno"),
    ],
  },
  {
    id: "designer", name: "Graphic designer", departments: [], designations: [], keywords: ["graphic", "designer", "creative"],
    fields: [
      ...inOut,
      f("Designs Completed", "number", undefined, 5),
      f("Revisions Done", "number"),
      f("Designs Pending", "number"),
      f("Shared with Team for Approval", "yesno"),
    ],
  },
  {
    id: "marketing", name: "Marketing", departments: [], designations: [], keywords: ["marketing", "digital"],
    fields: [
      ...inOut,
      f("Campaigns Running", "number"),
      f("Ad Spend Today (PKR)", "number"),
      f("Leads Generated", "number"),
      f("Posts / Creatives Published", "number"),
      f("Reports Shared", "yesno"),
    ],
  },
  {
    id: "csr", name: "Calling (CSR)", departments: [], designations: [], keywords: ["csr", "calling", "call centre", "call center", "telesales", "telemarketing"],
    fields: [
      ...inOut,
      f("Total Calls", "number", "calls", 150),
      f("Calls Answered", "number", "reached"),
      f("WhatsApp Messages", "number", "whatsapp"),
      f("Interested Clients", "number", "prospective"),
      f("Leads Sent to Sales", "number", "leadsAdded"),
      f("Callbacks Scheduled", "number"),
      f("Batch Completed", "yesno"),
    ],
  },
  {
    id: "hr", name: "HR", departments: [], designations: [], keywords: ["hr", "human resource", "people", "talent", "recruit"],
    fields: [
      ...inOut,
      f("Attendance Checked", "yesno"),
      f("Leave / Correction Requests Handled", "number"),
      f("Interviews Held", "number"),
      f("New Joiners Onboarded", "number"),
      f("Payroll / Salary Work Done", "yesno"),
      f("Employee Issues Resolved", "number"),
      f("Pending HR Tasks", "text"),
    ],
  },
  {
    id: "admin", name: "Admin / Office", departments: [], designations: [], keywords: ["admin", "office", "reception", "front desk", "operations", "coordinator"],
    fields: [
      ...inOut,
      f("Visitors / Clients Received", "number"),
      f("Calls Handled", "number"),
      f("Office Purchases Made", "number"),
      f("Bills Paid / Collected", "number"),
      f("Office Clean & Ready", "yesno"),
      f("Tasks Completed", "number", "tasksDone"),
      f("Pending Admin Work", "text"),
    ],
  },
  {
    id: "finance", name: "Finance / Accounts", departments: [], designations: [], keywords: ["finance", "account", "accountant", "cashier"],
    fields: [
      ...inOut,
      f("Payments Received (count)", "number"),
      f("Expenses Entered", "number"),
      f("Bills Paid", "number"),
      f("Bank / Cash Reconciled", "yesno"),
      f("Commission Releases Done", "number"),
      f("Pending Approvals", "text"),
    ],
  },
  {
    id: "lead", name: "Team lead / Manager", departments: [], designations: [], keywords: ["manager", "team lead", "head", "supervisor", "director"],
    fields: [
      ...inOut,
      f("Team Members Present", "number"),
      f("Team Calls Today", "number"),
      f("Team Site Visits", "number"),
      f("Deals in Progress", "number"),
      f("Deals Closed", "number", "deals"),
      f("Team Meeting Held", "yesno"),
      f("Issues / Escalations", "text"),
    ],
  },
  {
    id: "general", name: "Everyone else", departments: [], designations: [], keywords: [], notes: true,
    fields: [...inOut, f("Tasks Completed", "number", "tasksDone")],
  },
];

export type Totals = Partial<Record<AutoKey, number | Date | null>>;

const hm = (d: Date) => { const h = d.getHours(), m = d.getMinutes(); return `${h % 12 || 12}:${String(m).padStart(2, "0")}`; };

/** What AMS would write in this line (empty when it doesn't know). Times are Karachi time. */
export function autoValue(field: ReportField, t: Totals): string {
  if (!field.auto) return "";
  const v = t[field.auto];
  if (v == null) return "";
  if (v instanceof Date) return hm(new Date(+v + (5 * 60 + new Date().getTimezoneOffset()) * 60_000));
  return field.kind === "yesno" ? (v ? "Yes" : "No") : String(v);
}

/** "10/50", "02", "Yes" — the value as it goes in the WhatsApp text and the email. */
export function shown(field: ReportField, value: string) {
  const v = value.trim();
  if (field.kind === "number" && field.target) return `${v === "" ? "0" : v}/${field.target}`;
  return v || (field.kind === "number" ? "0" : "—");
}

/** Template for a person: designation picked > department picked > name keywords (designation, then department) > Everyone else. */
export function pickTemplate(list: ReportTemplate[], who: { userId?: string | null; departmentId?: string | null; designationId?: string | null; department?: string | null; designation?: string | null }) {
  const has = (name: string | null | undefined, t: ReportTemplate) => !!name && t.keywords.some((k) => k && name.toLowerCase().includes(k.toLowerCase()));
  return (who.userId && list.find((t) => t.users?.includes(who.userId!)))
    || (who.designationId && list.find((t) => t.designations.includes(who.designationId!)))
    || (who.departmentId && list.find((t) => t.departments.includes(who.departmentId!)))
    || list.find((t) => has(who.designation, t))
    || list.find((t) => has(who.department, t))
    || list.find((t) => t.id === "general")
    || list.at(-1)!;
}

/** The report as the team sends it on WhatsApp. */
export function reportText(o: { name: string; date: string; fields: ReportField[]; values: string[]; notes?: string; tomorrow?: string; blockers?: string; todos?: { done: boolean; text: string; at?: string }[] }) {
  const [y, m, d] = o.date.split("-");
  const lines = [`*Name:* ${o.name}`, `*Date:* ${d}-${m}-${y}`, "", ...o.fields.map((fl, i) => `${i + 1}. ${fl.label}: ${shown(fl, o.values[i] ?? "")}`)];
  const done = (o.todos ?? []).filter((t) => t.done), open = (o.todos ?? []).filter((t) => !t.done);
  if (o.notes?.trim()) lines.push("", `*Notes:* ${o.notes.trim()}`);
  if (done.length) lines.push("", "*Done today:*", ...done.map((t) => `✅ ${t.text}`));
  if (open.length) lines.push("", "*To-do:*", ...open.map((t) => `▫️ ${t.text}${t.at ? ` (${t.at})` : ""}`));
  if (o.tomorrow?.trim()) lines.push("", `*Plan for tomorrow:* ${o.tomorrow.trim()}`);
  if (o.blockers?.trim()) lines.push("", `*Blocked by:* ${o.blockers.trim()}`);
  return lines.join("\n");
}
