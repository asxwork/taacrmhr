// Lead page layout blocks (shared with the browser; no database here).
export const LEAD_BLOCKS = [
  { key: "score", label: "Lead score" },
  { key: "followup", label: "Follow-up plan" },
  { key: "contact", label: "Contact" },
  { key: "source", label: "Where it came from" },
  { key: "requirement", label: "Requirement" },
  { key: "more", label: "More (responsible, branch, dates, notes)" },
] as const;
export type LeadBlock = (typeof LEAD_BLOCKS)[number]["key"];
export type LeadLayout = { order: LeadBlock[]; hidden: LeadBlock[] };
