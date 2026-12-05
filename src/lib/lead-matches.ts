// Matching units on a lead: available listings and project units that fit what the client asked for, each with a
// match score (0–100) and the reasons, filtered by what the agent picks (starting from the lead's own request).
// Server only.
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { areaWhere, unitWhere } from "./inventory";
import type { SessionUser } from "./auth";

export type MatchFilters = {
  kind: "all" | "listings" | "units"; purpose: "sale" | "rent"; type: string | null; area: string | null;
  beds: number | null; min: number | null; max: number | null; q: string | null; sort: "best" | "price" | "-price" | "new";
};
type LeadIn = { interest: string | null; propertyType: string | null; location: string | null; budgetMin: number | null; budgetMax: number | null; projectId: string | null; notes?: string | null; sourceInfo?: string | null };

const TYPE_WORDS: [string, RegExp][] = [
  ["Penthouse", /\bpent ?house/i], ["Farmhouse", /\bfarm ?house/i], ["Apartment", /\b(apartment|flat|portion)s?\b/i], ["House", /\b(house|bungalow|villa|home)s?\b/i],
  ["Plot", /\bplots?\b/i], ["Shop", /\bshops?\b/i], ["Office", /\boffices?\b/i], ["Building", /\bbuilding\b/i],
];
const UNIT_MULT: Record<string, number> = { arab: 1e9, crore: 1e7, cr: 1e7, crores: 1e7, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, lak: 1e5, l: 1e5, million: 1e6, m: 1e6, mn: 1e6, k: 1e3, thousand: 1e3 };
const STOP = new Set("calling team campaign broadcast reply replied message msg inquiry enquiry facebook instagram form lead leads ad ads post group groups via under above around upto approx max min maximum minimum asap urgent ready demand location area remarks remark said told whatsapp number contact sir madam the and for with want wants looking look need needs client required require interested in a an of to on at is are be it this that his her their from near any some good best only also please call back sale rent buy purchase budget price property house flat apartment plot bed beds bedroom bedrooms bath baths room rooms crore lac lakh million marla kanal yards sq ft feet karachi lahore islamabad pakistan phase block sector".split(" "));

/** What the client wrote / told us (lead description and source information): type, beds, budget, size, rent, key words. */
export function parseRequirement(text: string) {
  // The calling team's first line (team · campaign · agent) is not part of the requirement.
  const t = text.replace(/<[^>]+>/g, " ").split("\n").filter((l) => !/^calling team ·/i.test(l.trim())).join("\n");
  const type = TYPE_WORDS.find(([, re]) => re.test(t))?.[0] ?? null;
  const beds = Number(t.match(/\b(\d)\s*(?:-|\s)?(?:bed|bd|br|bhk|bedroom)/i)?.[1]) || null;
  const amounts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(arab|crores?|cr|lakhs?|lacs?|lak|million|mn|thousand|k|m|l)\b/gi)].map((m) => Number(m[1]) * (UNIT_MULT[m[2]!.toLowerCase()] ?? 1)).filter((n) => n >= 50_000);
  const rent = /\b(rent|rental|on rent|kiraya)\b/i.test(t) && !/\b(buy|purchase|for sale)\b/i.test(t);
  const size = t.match(/(\d+(?:\.\d+)?)\s*(marla|kanal|sq\.?\s*yd|yards?|sq\.?\s*ft|sqft)/i)?.[0] ?? null;
  const words = [...new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d/.test(w)))].slice(0, 25);
  const upTo = amounts.length === 1 && /\b(under|upto|up to|below|max(imum)?|within|less than)\b/i.test(t);
  return { type, beds, min: amounts.length && !upTo ? Math.min(...amounts) : null, max: amounts.length ? Math.max(...amounts) : null, rent, size, words };
}
export const descriptionOf = (l: LeadIn) => [l.notes, l.sourceInfo].filter(Boolean).join("\n");

/** The lead's own request as filters (what the tab starts with): the description first, then the lead's fields. */
export function leadDefaults(l: LeadIn): MatchFilters {
  const d = parseRequirement(descriptionOf(l));
  return {
    kind: "all", purpose: l.interest === "rent" || (!l.interest && d.rent) ? "rent" : "sale", type: d.type || l.propertyType || null, area: null, beds: d.beds,
    min: d.min ?? l.budgetMin ?? l.budgetMax ?? null, max: d.max ?? l.budgetMax ?? l.budgetMin ?? null, q: null, sort: "best",
  };
}

export async function findLeadMatches(user: SessionUser, lead: LeadIn, f: MatchFilters, limit = 24, photos = true) {
  const visible = await unitWhere(user, "view");
  if (!visible) return { items: [], total: 0 };
  const where: Prisma.UnitWhereInput = {
    AND: [
      visible,
      { status: "available", purpose: f.purpose },
      ...(f.kind === "listings" ? [{ listingType: { not: "project" } }] : f.kind === "units" ? [{ listingType: "project" }] : []),
      ...(f.type ? [{ type: f.type }] : []),
      ...(f.area ? [areaWhere(f.area)] : []),
      ...(f.beds ? [{ bedrooms: f.beds >= 5 ? { gte: 5 } : f.beds }] : []),
      // 10% leeway either side of the budget: agents can negotiate.
      ...(f.min != null || f.max != null ? [{ price: { ...(f.min != null && { gte: f.min * 0.9 }), ...(f.max != null && { lte: f.max * 1.1 }) } }] : []),
      ...(f.q ? [{ OR: [{ title: { contains: f.q } }, { unitNo: { contains: f.q } }, { area: { contains: f.q } }, { address: { contains: f.q } }, { project: { name: { contains: f.q } } }] }] : []),
    ],
  };
  const units = await db.unit.findMany({
    where, take: 400,
    include: { project: { select: { id: true, name: true, location: true } }, block: { select: { name: true } }, owner: { select: { name: true } }, images: { orderBy: { sortOrder: "asc" }, take: photos ? 6 : 0, select: { path: true } }, _count: { select: { images: true } } },
  });
  const ctx = matchContext(lead, f);
  const scored = units.map((u) => ({ unit: u, ...scoreUnit(ctx, u) }));
  scored.sort((a, b) =>
    f.sort === "price" ? (a.unit.price ?? Infinity) - (b.unit.price ?? Infinity)
    : f.sort === "-price" ? (b.unit.price ?? 0) - (a.unit.price ?? 0)
    : f.sort === "new" ? +b.unit.createdAt - +a.unit.createdAt
    : b.score - a.score || +b.unit.updatedAt - +a.unit.updatedAt);
  return { items: scored.slice(0, limit), total: scored.length };
}

type ScoreUnitIn = {
  title: string | null; area: string | null; address: string | null; type: string; notes: string | null; bedrooms: number | null; price: number | null;
  updatedAt: Date; project: { id: string; name: string; location: string | null } | null; block: { name: string } | null; _count: { images: number };
};
export type MatchContext = ReturnType<typeof matchContext>;
/** What scoring needs from a lead, worked out once (the description parsed, location words, budget). */
export function matchContext(lead: LeadIn, f: Pick<MatchFilters, "min" | "max">) {
  return {
    lead, req: parseRequirement(descriptionOf(lead)), lo: f.min, hi: f.max,
    words: (lead.location ?? "").toLowerCase().split(/[\s,·/-]+/).filter((w) => w.length > 2 && !/^(phase|block|sector|karachi|lahore|islamabad|near)$/.test(w)),
  };
}
/** How well one unit fits (0–100), why, and how it sits against the budget. The description counts first. */
export function scoreUnit({ lead, req, words, lo, hi }: MatchContext, u: ScoreUnitIn) {
  const why: string[] = [];
  let score = 0;
  if (req.words.length) {
    const text = [u.title, u.area, u.address, u.project?.name, u.project?.location, u.block?.name, u.type, u.notes].join(" ").toLowerCase();
    const hit = req.words.filter((w) => text.includes(w));
    if (hit.length) { score += Math.min(30, 10 + hit.length * 7); why.push(`Description: ${hit.slice(0, 3).join(", ")}`); }
  }
  if (req.beds && u.bedrooms === req.beds) { score += 8; why.push(`${req.beds} bed`); }
  let budgetNote: { text: string; tone: "good" | "warn" } | null = null;
  if (u.price && (lo != null || hi != null)) {
    if ((lo == null || u.price >= lo) && (hi == null || u.price <= hi)) { score += 35; why.push("In budget"); budgetNote = { text: "In budget", tone: "good" }; }
    else {
      score += 18;
      const pct = hi != null && u.price > hi ? Math.round(((u.price - hi) / hi) * 100) : lo != null ? Math.round(((lo - u.price) / lo) * 100) : 0;
      budgetNote = { text: hi != null && u.price > hi ? `${pct}% over budget` : `${pct}% under budget`, tone: hi != null && u.price > hi ? "warn" : "good" };
    }
  } else score += 12;
  const wantType = req.type || lead.propertyType;
  if (wantType && u.type.toLowerCase() === wantType.toLowerCase()) { score += 15; why.push(u.type); }
  if (lead.projectId && u.project?.id === lead.projectId) { score += 25; why.push("Asked-for project"); }
  const hay = [u.project?.name, u.project?.location, u.area, u.address, u.title].join(" ").toLowerCase();
  const hits = words.filter((w) => hay.includes(w)).length;
  if (hits) { score += Math.min(20, 10 + hits * 5); why.push(u.area || u.project?.location || "Area matches"); }
  if (u._count.images > 0) score += 5;
  if (+u.updatedAt > Date.now() - 30 * 86_400_000) { score += 5; why.push("Updated recently"); }
  return { score: Math.min(100, score), why, budgetNote };
}

/** Does a unit pass the hard filters a lead's request sets (sale / rent, type, budget with 10% leeway)? */
export function passesRequest(f: MatchFilters, u: { purpose: string; type: string; price: number | null }) {
  if (u.purpose !== f.purpose) return false;
  if (f.type && u.type.toLowerCase() !== f.type.toLowerCase()) return false;
  if (u.price != null && ((f.min != null && u.price < f.min * 0.9) || (f.max != null && u.price > f.max * 1.1))) return false;
  if (u.price == null && (f.min != null || f.max != null)) return false;
  return true;
}
