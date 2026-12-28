/**
 * Minutes a person is expected to work on a shift day. Flexible shifts: the hours a day they need (9h by default),
 * not the whole window they may work in (10 am–3 am = 17h). Fixed shifts: start to end; a length over 13 hours is
 * almost always an AM/PM slip, so it counts as 9 hours.
 */
export function expectedShiftMin(sh: { start: string; end: string; mode?: string | null; needMin?: number | null } | null | undefined) {
  if (!sh) return 540;
  if (sh.mode === "flexible") return sh.needMin || 540;
  const m = (t: string) => { const [h, mm] = t.split(":").map(Number); return (h ?? 0) * 60 + (mm ?? 0); };
  const span = (m(sh.end) - m(sh.start) + 1440) % 1440 || 540;
  return span > 13 * 60 ? 540 : span;
}
