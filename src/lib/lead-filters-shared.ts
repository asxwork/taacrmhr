// Lead list filters live in the URL so every filter (and saved preset) is a link.
// Multi-value params are comma-separated ids. "me" in owner means the signed-in user.
export const LEAD_FILTER_KEYS = ["q", "name", "project", "pname", "group", "stage", "phone", "owner", "source", "activity", "created", "cfrom", "cto", "modified", "mfrom", "mto", "stale", "reshuffled", "branch", "sort", "broker",
  // Extra fields added with "+ Add field": source information, campaign, e-mail, location, interest, property type,
  // budget from / to, created by, and the company's own lead fields (cf = "fieldId~value;fieldId~value").
  "sinfo", "campaign", "csr", "email", "location", "interest", "ptype", "bmin", "bmax", "cby", "cf",
  // Smart search: number starts with (pfx), exclusions (x… = NOT these), and "all" = explicitly every lead (skips the pinned view).
  "pfx", "xstage", "xsource", "xowner", "xbranch", "xproject", "xq", "all"] as const;
export type LeadFilters = Partial<Record<(typeof LEAD_FILTER_KEYS)[number], string>>;

/** "" = every lead (the default). "all" is the old spelling of the same, still accepted in saved links. */
export const STATUS_GROUPS = [
  { value: "", label: "All" },
  { value: "open", label: "In progress" },
  { value: "converted", label: "Completed" },
  { value: "junk", label: "Closed" },
] as const;

export const ACTIVITY_FILTERS = [
  { value: "", label: "Any" },
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "planned", label: "Has planned activity" },
  { value: "none", label: "Nothing planned" },
] as const;

export const DATE_FILTERS = [
  { value: "", label: "Any date" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "custom", label: "Exact dates" },
] as const;

/** Normalised query string of just the filter params (for matching presets and saving). */
export function filterQuery(f: LeadFilters) {
  const p = new URLSearchParams();
  for (const k of LEAD_FILTER_KEYS) if (k !== "q" && k !== "sort" && f[k]) p.set(k, f[k]!);
  p.sort();
  return p.toString();
}

/** Fields that can be added to the filter panel ("+ Add field"). */
export const EXTRA_FILTER_FIELDS = [
  ["sinfo", "Source information"], ["campaign", "Campaign"], ["email", "E-mail"], ["location", "Location"],
  ["interest", "Interest"], ["ptype", "Property type"], ["budget", "Budget"], ["cby", "Created by"],
] as const;
