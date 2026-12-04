// Listing descriptions from portals come with HTML (<br />, &amp;…): turned into plain text, and the useful facts
// (amenities, "Key: value" lines) picked out for the listing page. Client-safe.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—" };

/** Plain text: <br> and </p> become new lines, other tags go, entities are decoded, blank lines squeezed. */
export function plainText(s: string | null | undefined) {
  if (!s) return "";
  return s
    .replace(/<\s*br\s*\/?\s*>/gi, "\n").replace(/<\/\s*(p|div|li|h\d)\s*>/gi, "\n").replace(/<\s*li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (m, e: string) => e[0] === "#" ? String.fromCodePoint(e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m)
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** Amenities mentioned in the description (for the "Features" chips). */
const AMENITIES: [string, RegExp][] = [
  ["Lift", /\b(lift|elevator)s?\b/i], ["Parking", /\bparking|car porch|garage\b/i], ["Generator / backup", /\bgenerator|back ?up\b/i],
  ["Solar", /\bsolar\b/i], ["Gas", /\bsui gas|gas connection|\bgas\b/i], ["Water / boring", /\bboring|water (supply|tank)|underground tank\b/i],
  ["Servant quarter", /\bservant/i], ["Security", /\bsecurity|guard|cctv|gated\b/i], ["Furnished", /\b(fully |semi[- ])?furnished\b/i],
  ["Sea facing", /\bsea ?(facing|view)\b/i], ["Park facing", /\bpark ?(facing|view)\b/i], ["Corner", /\bcorner\b/i], ["West open", /\bwest ?open\b/i],
  ["Leased", /\blease[d]?\b/i], ["Brand new", /\bbrand new|newly built|new construction\b/i], ["Basement", /\bbasement\b/i],
  ["Roof / terrace", /\broof|terrace\b/i], ["Lawn", /\blawn|garden\b/i], ["Drawing / dining", /\bdrawing|dining\b/i], ["Kitchen", /\bkitchen\b/i],
  ["Mosque nearby", /\bmosque|masjid\b/i], ["School nearby", /\bschool\b/i], ["Market nearby", /\bmarket|commercial\b/i],
];
export function amenitiesIn(text: string) {
  return AMENITIES.filter(([, re]) => re.test(text)).map(([n]) => n);
}

/** "Location: Clifton Block 4" style lines from the description (short key, short value). */
export function factsIn(text: string) {
  const out: [string, string][] = [];
  for (const line of text.split("\n")) {
    const m = line.replace(/^[•\-*\d.)\s]+/, "").match(/^([A-Za-z][A-Za-z /&]{1,24}?)\s*[:=]\s*(.{1,80})$/);
    if (m && !/https?$/i.test(m[1]!.trim()) && !out.some(([k]) => k.toLowerCase() === m[1]!.trim().toLowerCase())) out.push([m[1]!.trim(), m[2]!.trim()]);
  }
  return out.slice(0, 12);
}
