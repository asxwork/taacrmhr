// A deal's title when nobody typed one (the deal form shows the same rule as you type).
/** Deal title from what's filled: "Apartment · Sea View Towers A-1203 — Ahmed Khan". Same rule on the server. */
export function autoDealTitle(d: { projectName?: string | null; unitNo?: string | null; community?: string | null; client?: string | null; dealType?: string | null }) {
  const place = [d.projectName?.trim() || d.community?.trim(), d.unitNo?.trim()].filter(Boolean).join(" ");
  const head = [d.dealType?.trim(), place].filter(Boolean).join(" · ");
  return [head, d.client?.trim()].filter(Boolean).join(" — ").slice(0, 190);
}
