import { KNOWN_AREAS } from "./inventory-shared";

/**
 * Reads a lead's source info (and notes) the way a person would: who sent it from the calling team, and what the
 * client wants. Calling-team leads start with "Calling team · <campaign> · <CSR agent>", then the agent's remarks,
 * e.g. "Client is interested in purchasing a plot in Scheme 33, with plot sizes of 120, 200, or 240 sq. yd. and a
 * budget of PKR 1–1.5 Crore." Only plain rules — no AI — so it is instant and free. Safe in client code.
 */
export type ReadRequirement = {
  cc: { campaign: string | null; agent: string | null } | null;
  remarks: string | null;
  interest: "buy" | "rent" | "invest" | "sell" | null;
  propertyType: string | null;
  location: string | null;
  size: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
};

const TYPES: [RegExp, string][] = [
  [/\b(pent ?house)\b/i, "Penthouse"],
  [/\b(apartment|flat|flats|apartments)\b/i, "Apartment"],
  [/\b(bungalow|villa|house|houses|home)\b/i, "House"],
  [/\b(farm ?house)\b/i, "Farmhouse"],
  [/\b(plot|plots)\b/i, "Plot"],
  [/\b(shop|shops)\b/i, "Shop"],
  [/\b(office|offices)\b/i, "Office"],
  [/\b(building)\b/i, "Building"],
  [/\bcommercial\b/i, "Commercial"],
];

const UNIT = String.raw`(sq\.?\s*(?:yd|yds|yard|yards)\.?|square\s+yards?|sq\.?\s*ft\.?|square\s+feet|sqft|marla|marlas|kanal|kanals)`;
const unitName = (u: string) => (/ft|feet/i.test(u) ? "sq ft" : /marla/i.test(u) ? "marla" : /kanal/i.test(u) ? "kanal" : "sq yd");

const money = (n: string, unit: string | undefined) => {
  const v = parseFloat(n.replace(/,/g, ""));
  if (Number.isNaN(v)) return null;
  const u = (unit ?? "").toLowerCase();
  const mult = /^(cr|crore|crores)/.test(u) ? 1e7 : /^(l|lac|lacs|lakh|lakhs)/.test(u) ? 1e5 : /^(m|mn|million)/.test(u) ? 1e6 : /^(k|thousand)/.test(u) ? 1e3 : 1;
  const r = Math.round(v * mult);
  return r >= 10_000 ? r : null; // a bare "120" is a size, not a budget
};

export function readRequirement(sourceInfo: string | null | undefined, notes?: string | null): ReadRequirement {
  const lines = (sourceInfo ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let cc: ReadRequirement["cc"] = null;
  const head = lines[0]?.match(/^Calling team\s*·\s*(.*?)(?:\s*·\s*([^·]+))?$/i);
  if (head) { cc = { campaign: head[1]?.trim() || null, agent: head[2]?.trim() || null }; lines.shift(); }
  const remarks = lines.join("\n").trim() || null;
  // Facebook form answers come as "270_sq_yd_villa".
  const text = [remarks, notes].filter(Boolean).join("\n").replace(/_/g, " ");

  const interest = /\b(rent|rental|tenant|lease)\b/i.test(text) ? "rent"
    : /\b(sell|selling|sale of his|list (his|her|their))\b/i.test(text) && !/\b(buy|purchas)/i.test(text) ? "sell"
    : /\b(invest|investment|investor)\b/i.test(text) ? "invest"
    : /\b(buy|buying|purchas\w*|looking for|interested in)\b/i.test(text) ? "buy" : null;

  const propertyType = TYPES.find(([re]) => re.test(text))?.[1] ?? null;

  // Location: a known area first, else "in <Place>" (capitalised words / numbers after "in").
  const location = (() => {
    const known = [...KNOWN_AREAS].filter((k) => text.toLowerCase().includes(k.toLowerCase())).sort((a, b) => b.length - a.length)[0];
    if (known) return known;
    const m = text.match(/\b(?:in|at|near)\s+((?:[A-Z][\w-]*|\d+)(?:\s+(?:[A-Z][\w-]*|\d+|Phase|Block|Sector|Town|City|Scheme)){0,4})/);
    const place = m?.[1]?.trim();
    return place && !/^(PKR|Rs|The|A|An)$/i.test(place) ? place : null;
  })();

  // Sizes: "120, 200, or 240 sq. yd." / "10 marla" / "1 kanal".
  const size = (() => {
    const m = text.match(new RegExp(String.raw`((?:\d+(?:\.\d+)?(?:\s*(?:,|/|or|and|-|–|to))*\s*)+)\s*` + UNIT, "i"));
    if (!m) return null;
    const nums = (m[1]!.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 6);
    return nums.length ? `${nums.join(" / ")} ${unitName(m[2]!)}` : null;
  })();

  // Budget: "PKR 1–1.5 Crore", "1.5 cr", "80 lac to 1 crore", "budget of 50 lakh".
  let budgetMin: number | null = null, budgetMax: number | null = null;
  const UNITS = String.raw`(?:(crores?|cr|lakhs?|lacs?|lac|l|million|mn|m|thousand|k)\b)`;
  const range = text.match(new RegExp(String.raw`(\d+(?:\.\d+)?)\s*${UNITS}?\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*${UNITS}`, "i"));
  if (range) {
    budgetMin = money(range[1]!, range[2] ?? range[4]); budgetMax = money(range[3]!, range[4]);
  } else {
    const one = text.match(new RegExp(String.raw`(\d+(?:\.\d+)?)\s*${UNITS}`, "i"));
    if (one) budgetMin = budgetMax = money(one[1]!, one[2]);
  }
  if (budgetMin && budgetMax && budgetMin > budgetMax) [budgetMin, budgetMax] = [budgetMax, budgetMin];

  return { cc, remarks, interest, propertyType, location, size, budgetMin, budgetMax };
}
