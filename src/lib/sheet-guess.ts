// What each column of an uploaded calling sheet probably is (client-safe: the browser reads the file now).
export const CALL_COLUMN_ROLES = [["phone", "Phone number"], ["phone2", "Second phone"], ["name", "Full name"], ["first", "First name"], ["last", "Last name"], ["detail", "Show to agent"], ["keep", "Keep, hide from agents"], ["skip", "Don't import"]] as const;

/** Best guesses: the first phone-like column is Phone, the next one Second phone, a name column is Name; the rest are shown to the agent. */
export function guessCallColumns(headers: string[], rows: Record<string, string>[]) {
  let phones = 0;
  const guess = headers.map((h) => {
    const looksPhone = /phone|mobile|cell|contact|whatsapp|number|tel/.test(h) && !/unit|plot|flat|cnic|passport|file|id$/.test(h);
    if (looksPhone) return phones++ === 0 ? "phone" : "phone2"; // every number column is kept
    if (/^first ?name|^given name|^fname$/.test(h)) return "first";
    if (/^last ?name|^surname|^family name|^lname$/.test(h)) return "last";
    if (/(^|\b)(full )?name$|^name\b|client|customer|buyer|owner name|contact name/.test(h) && !/project|unit|building|company|agent|developer|tower|file|deal(?! ?owner)/.test(h)) return "name";
    return "detail";
  });
  // One column per role: keep the first guess for name / first / last.
  for (const r of ["name", "first", "last"]) { let seen = false; guess.forEach((g, i) => { if (g === r) { if (seen) guess[i] = "detail"; seen = true; } }); }
  if (!guess.includes("phone")) {
    const i = headers.findIndex((h) => rows.slice(0, 20).some((r) => (r[h] ?? "").replace(/\D/g, "").length >= 9));
    if (i >= 0) guess[i] = "phone";
  }
  return guess;
}

const digits = (s: string) => s.replace(/\D/g, "").length;

/** The rows to import with the chosen column roles. Every role can be given to several columns:
 *  - Phone / Second phone: the first real number across those columns is the number to call; every other number
 *    (from any phone column, or a cell holding "0300… / 0321…") is kept as "Other phone".
 *  - Full name / First / Last name: the filled columns are joined.
 *  - Show to agent / Keep hidden: each column is its own detail; two columns with the same label become "Label", "Label 2". */
export function buildCallRows(headers: string[], rows: Record<string, string>[], role: string[], label: string[]) {
  const cols = (r: string) => role.flatMap((x, i) => (x === r ? [i] : []));
  const phoneCols = [...cols("phone"), ...cols("phone2")], nameCols = cols("name"), firstCols = cols("first"), lastCols = cols("last");
  // Unique detail labels, worked out once for the whole sheet.
  const seen = new Map<string, number>();
  const key = role.map((x, i) => {
    if (x !== "detail" && x !== "keep") return "";
    const base = (label[i] || headers[i] || `Column ${i + 1}`).trim();
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1; seen.set(base.toLowerCase(), n);
    return n === 1 ? base : `${base} ${n}`;
  });
  return rows.map((r) => {
    const v = (i: number) => (i >= 0 ? (r[headers[i]!] ?? "").trim() : "");
    const join = (is: number[]) => is.map(v).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const extra: Record<string, string> = {};
    role.forEach((x, i) => { if ((x === "detail" || x === "keep") && v(i)) extra[key[i]!] = v(i).slice(0, 500); });
    // Every number in the phone columns, in column order, without repeats.
    const numbers = [...new Set(phoneCols.flatMap((i) => v(i).split(/[/,;|\n]| or /i).map((x) => x.trim()).filter((x) => digits(x) >= 7)))];
    const phone = numbers[0] ?? v(phoneCols[0] ?? -1);
    if (numbers.length > 1) extra["Other phone"] = numbers.slice(1).join(" / ").slice(0, 100);
    const name = join(nameCols) || join([...firstCols, ...lastCols]);
    return { phone: phone.slice(0, 40), name: name ? name.slice(0, 190) : null, extra: Object.keys(extra).length ? extra : null };
  }).filter((r) => digits(r.phone) >= 7); // a real number, not a name or a unit code
}
