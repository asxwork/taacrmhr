// Client-safe inventory constants and helpers.
import { addMonths } from "date-fns";

export const UNIT_STATUSES = [
  { value: "available", label: "Available", color: "green" },
  { value: "hold", label: "On hold", color: "amber" },
  { value: "booked", label: "Booked", color: "blue" },
  { value: "sold", label: "Sold", color: "red" },
  { value: "rented", label: "Rented", color: "violet" },
  { value: "offmarket", label: "Off-market", color: "slate" },
] as const;
export const unitStatus = (v: string) => UNIT_STATUSES.find((s) => s.value === v) ?? UNIT_STATUSES[5];

export const UNIT_TYPES = ["Apartment", "House", "Plot", "Shop", "Office", "Penthouse", "Farmhouse", "Building"] as const;
export const SIZE_UNITS = [
  { value: "sqft", label: "sq ft" },
  { value: "sqyd", label: "sq yd" },
  { value: "marla", label: "marla" },
  { value: "kanal", label: "kanal" },
] as const;
export const sizeLabel = (size: number | null, unit: string) => (size ? `${size.toLocaleString("en-PK")} ${SIZE_UNITS.find((u) => u.value === unit)?.label ?? unit}` : "—");

/** Common Karachi areas offered as suggestions (any other area can be typed). */
export const KNOWN_AREAS = [
  "DHA Phase 1", "DHA Phase 2", "DHA Phase 2 Ext", "DHA Phase 4", "DHA Phase 5", "DHA Phase 6", "DHA Phase 7", "DHA Phase 7 Ext", "DHA Phase 8", "DHA City",
  "Clifton", "Bahria Town Karachi", "Scheme 33", "Scheme 45", "Gulshan-e-Iqbal", "Gulistan-e-Jauhar", "PECHS", "Bahadurabad", "Tariq Road",
  "North Nazimabad", "Federal B Area", "Saddar", "Shahrah-e-Faisal", "Malir Cantt", "Karachi Cantt", "KDA Scheme 1", "Naya Nazimabad", "Gadap", "Super Highway",
] as const;

/** Best guess of a listing's area from its address: the longest known area (or project location) it mentions. */
export function guessArea(address: string | null | undefined, extra: string[] = []) {
  if (!address) return null;
  const a = address.toLowerCase();
  const hit = [...extra, ...KNOWN_AREAS].filter((k) => k && a.includes(k.toLowerCase())).sort((x, y) => y.length - x.length)[0];
  return hit ?? null;
}

/** A unit's area: its own, else its project's location, else guessed from the address. */
export const areaOf = (u: { area?: string | null; address?: string | null; project?: { location: string | null } | null }) => u.area || u.project?.location || guessArea(u.address);

export const LISTING_TYPES = [
  { value: "resale", label: "Sale" },
  { value: "rental", label: "Rental" },
  { value: "project", label: "Off-plan" },
] as const;

export const FREQUENCIES = [
  { value: "monthly", label: "Monthly", months: 1 },
  { value: "quarterly", label: "Quarterly", months: 3 },
  { value: "biannual", label: "Every 6 months", months: 6 },
] as const;

export const PAYMENT_METHODS = ["Cash", "Cheque", "Bank transfer", "Pay order", "Online"] as const;

/** Down payment → equal installments → optional possession amount. Rounds to whole rupees; remainder goes on the last row. */
export function buildSchedule(p: { total: number; downPct: number; installments: number; frequency: string; possessionPct: number; startDate: Date }) {
  const months = FREQUENCIES.find((f) => f.value === p.frequency)?.months ?? 1;
  const down = Math.round((p.total * p.downPct) / 100);
  const possession = Math.round((p.total * p.possessionPct) / 100);
  const remaining = p.total - down - possession;
  const each = p.installments > 0 ? Math.floor(remaining / p.installments) : 0;

  const rows: { seq: number; label: string; dueDate: Date; amount: number }[] = [];
  if (down > 0) rows.push({ seq: 0, label: "Down payment", dueDate: p.startDate, amount: down });
  for (let i = 1; i <= p.installments; i++) {
    const amount = i === p.installments ? remaining - each * (p.installments - 1) : each;
    rows.push({ seq: i, label: `Installment ${i}`, dueDate: addMonths(p.startDate, i * months), amount });
  }
  if (possession > 0) rows.push({ seq: p.installments + 1, label: "On possession", dueDate: addMonths(p.startDate, (p.installments + 1) * months), amount: possession });
  return rows;
}

/** PKR in Cr / Lac for cards ("1.5 Cr", "90.0 Lac"). */
export const pkShort = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(n >= 1e9 ? 0 : 1)} Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)} Lac` : n.toLocaleString("en-PK"));
export const pkRange = (a: number | null | undefined, b: number | null | undefined) => (a && b ? (a === b ? pkShort(a) : `${pkShort(a)} – ${pkShort(b)}`) : "—");

/** Files kept on a project (Inventory → Projects → Files). Brochure, payment plan and price list make the summary. */
export const PROJECT_FILE_KINDS = [
  { value: "brochure", label: "Brochure" },
  { value: "payment_plan", label: "Payment plan" },
  { value: "price_list", label: "Price list" },
  { value: "floor_plan", label: "Floor plan" },
  { value: "map", label: "Map / master plan" },
  { value: "noc", label: "NOC / approvals" },
  { value: "agreement", label: "Agreement / booking form" },
  { value: "other", label: "Other" },
] as const;

/** Saved company page designs (our cover and back page), reused whenever a PDF's first / last page is replaced. */
export const DESIGN_KEYS = { first: "pdf.design.first", last: "pdf.design.last" } as const;

/** Size in square feet (marla taken as 225 sq ft, kanal as 20 marla) — for price per sq ft across units. */
export function toSqft(size: number | null | undefined, unit: string | null | undefined) {
  if (!size || size <= 0) return null;
  const f = unit === "sqyd" ? 9 : unit === "marla" ? 225 : unit === "kanal" ? 4500 : 1;
  return size * f;
}

/** What a project offers (Project.propertyTypes, comma separated). */
export const PROJECT_PROPERTY_TYPES = ["Apartment", "Penthouse", "Townhouse", "Villa", "House", "Plot", "Shop", "Office", "Studio", "Duplex"] as const;
/** Common amenities offered as quick ticks on the project form (anything else goes in "More amenities"). */
export const COMMON_AMENITIES = ["Swimming pool", "Gym", "Kids play area", "Mosque", "Park / green area", "Gated & 24/7 security", "Backup power", "Lifts", "Parking", "Community centre", "Commercial area", "Jogging track", "School nearby", "Hospital nearby", "CCTV", "Water supply", "Rooftop / sky lounge", "Cinema", "Spa & sauna", "Food court / café", "Sports courts", "Solar power", "Fire safety", "Reception & lobby", "Wi-Fi / fibre internet", "Gas supply", "Maintenance team", "BBQ area"] as const;
/** Inventory → Areas: what kind of place an area is. */
export const AREA_KINDS = ["Housing society", "Gated community", "Phase / sector", "Commercial area", "Town", "Scheme / block"] as const;
/** Text with one item per line → list. */
export const lines = (s: string | null | undefined) => (s ?? "").split(/\r?\n/).map((l) => l.replace(/^[•\-*]\s*/, "").trim()).filter(Boolean);
/** "Apartment, Villa" → ["Apartment", "Villa"]. */
export const csv = (s: string | null | undefined) => (s ?? "").split(",").map((t) => t.trim()).filter(Boolean);
/** Label for the coloured badge on project cards. */
export const projectStage = (status: string) => (status === "upcoming" ? "Upcoming" : status === "completed" ? "Ready" : "Off-plan");
