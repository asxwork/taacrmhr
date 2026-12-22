// Leads → Matches → Projects: each open lead's request checked against the active projects — the project it asked
// about, the area (the city in "DHA Phase 8, Karachi" is ignored), the budget against the project's price range
// (10% leeway), the property type and the developer. Pure functions; the page loads the data.
import { matchArea } from "./inventory-shared";

export type ProjectLite = { id: string; name: string; location: string | null; developer: string | null; launchPrice: number | null; priceTo: number | null; propertyTypes: string | null; possession: string | null; status: string; kind: string };
export type LeadLite = { projectId: string | null; interest: string | null; propertyType: string | null; location: string | null; budgetMin: number | null; budgetMax: number | null; developerName?: string | null };

const norm = (s: string) => s.toLowerCase().replace(/s$/, "").trim();

/** 0–100 and the reasons, or null when the project clearly doesn't fit the request. */
export function scoreProject(p: ProjectLite, l: LeadLite, areaNames: string[]) {
  if (l.interest === "sell" || l.interest === "rent") return null; // projects are sold
  const why: string[] = [];
  let score = 0;
  if (l.projectId === p.id) { score += 70; why.push("asked about this project"); }
  // Area: the lead's wanted area against the project's (both matched to the saved areas).
  if (l.location) {
    const want = (matchArea(l.location, areaNames) ?? l.location).toLowerCase();
    const has = (matchArea(p.location, areaNames) ?? p.location ?? "").toLowerCase();
    if (has && (has === want || has.includes(want) || want.includes(has))) { score += 35; why.push(matchArea(p.location, areaNames) ?? p.location!); }
  }
  // Budget against the price range, 10% leeway either side.
  const lo = l.budgetMin, hi = l.budgetMax, from = p.launchPrice, to = p.priceTo ?? p.launchPrice;
  if ((lo || hi) && (from || to)) {
    if ((hi && from && from > hi * 1.1) || (lo && to && to < lo * 0.9)) { if (l.projectId !== p.id) return null; }
    else { score += 30; why.push("in budget"); }
  }
  // Property type: must be offered when both sides say.
  if (l.propertyType && p.propertyTypes) {
    const offered = p.propertyTypes.split(",").map((t) => norm(t)).filter(Boolean);
    if (offered.includes(norm(l.propertyType))) { score += 25; why.push(l.propertyType); }
    else if (l.projectId !== p.id) return null;
  }
  if (l.developerName && p.developer && norm(l.developerName) === norm(p.developer)) { score += 15; why.push(`by ${p.developer}`); }
  return score >= 40 ? { score: Math.min(100, score), why } : null;
}
