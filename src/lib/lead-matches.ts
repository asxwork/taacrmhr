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
type LeadIn = { interest: string | null; propertyType: string | null; location: string | null; budgetMin: number | null; budgetMax: number | null; projectId: string | null };

/** The lead's own request as filters (what the tab starts with). */
export function leadDefaults(l: LeadIn): MatchFilters {
  return {
    kind: "all", purpose: l.interest === "rent" ? "rent" : "sale", type: l.propertyType || null, area: null, beds: null,
    min: l.budgetMin ?? l.budgetMax ?? null, max: l.budgetMax ?? l.budgetMin ?? null, q: null, sort: "best",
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
  const words = (lead.location ?? "").toLowerCase().split(/[\s,·/-]+/).filter((w) => w.length > 2 && !/^(phase|block|sector|karachi|lahore|islamabad|near)$/.test(w));
  const lo = f.min, hi = f.max;
  const scored = units.map((u) => {
    const why: string[] = [];
    let score = 0;
    let budgetNote: { text: string; tone: "good" | "warn" } | null = null;
    if (u.price && (lo != null || hi != null)) {
      if ((lo == null || u.price >= lo) && (hi == null || u.price <= hi)) { score += 35; why.push("In budget"); budgetNote = { text: "In budget", tone: "good" }; }
      else {
        score += 18;
        const pct = hi != null && u.price > hi ? Math.round(((u.price - hi) / hi) * 100) : lo != null ? Math.round(((lo - u.price) / lo) * 100) : 0;
        budgetNote = { text: hi != null && u.price > hi ? `${pct}% over budget` : `${pct}% under budget`, tone: hi != null && u.price > hi ? "warn" : "good" };
      }
    } else score += 12;
    if (lead.propertyType && u.type.toLowerCase() === lead.propertyType.toLowerCase()) { score += 20; why.push(u.type); }
    if (lead.projectId && u.project?.id === lead.projectId) { score += 25; why.push("Asked-for project"); }
    const hay = [u.project?.name, u.project?.location, u.area, u.address, u.title].join(" ").toLowerCase();
    const hits = words.filter((w) => hay.includes(w)).length;
    if (hits) { score += Math.min(25, 12 + hits * 6); why.push(u.area || u.project?.location || "Area matches"); }
    if (u._count.images > 0) score += 5;
    if (+u.updatedAt > Date.now() - 30 * 86_400_000) { score += 5; why.push("Updated recently"); }
    return { unit: u, score: Math.min(100, score), why, budgetNote };
  });
  scored.sort((a, b) =>
    f.sort === "price" ? (a.unit.price ?? Infinity) - (b.unit.price ?? Infinity)
    : f.sort === "-price" ? (b.unit.price ?? 0) - (a.unit.price ?? 0)
    : f.sort === "new" ? +b.unit.createdAt - +a.unit.createdAt
    : b.score - a.score || +b.unit.updatedAt - +a.unit.updatedAt);
  return { items: scored.slice(0, limit), total: scored.length };
}
