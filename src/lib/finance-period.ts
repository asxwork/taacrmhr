import { addDays, addMonths, addQuarters, addWeeks, addYears, endOfMonth, endOfQuarter, endOfWeek, endOfYear, format, getQuarter, startOfMonth, startOfQuarter, startOfWeek, startOfYear } from "date-fns";

/** Finance report periods: one week (Mon–Sun), month, quarter or year around a date. */
export type FinPeriod = "week" | "month" | "quarter" | "year";
export const FIN_PERIODS: { key: FinPeriod; label: string }[] = [
  { key: "week", label: "Week" }, { key: "month", label: "Month" }, { key: "quarter", label: "Quarter" }, { key: "year", label: "Year" },
];
const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export function finPeriod(kind: FinPeriod, at: Date) {
  const from = kind === "week" ? startOfWeek(at, { weekStartsOn: 1 }) : kind === "month" ? startOfMonth(at) : kind === "quarter" ? startOfQuarter(at) : startOfYear(at);
  const to = kind === "week" ? endOfWeek(at, { weekStartsOn: 1 }) : kind === "month" ? endOfMonth(at) : kind === "quarter" ? endOfQuarter(at) : endOfYear(at);
  const step = (n: number) => (kind === "week" ? addWeeks(from, n) : kind === "month" ? addMonths(from, n) : kind === "quarter" ? addQuarters(from, n) : addYears(from, n));
  const prev = finPeriodRange(kind, step(-1));
  const label = kind === "week" ? `${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}` : kind === "month" ? format(from, "MMMM yyyy") : kind === "quarter" ? `Q${getQuarter(from)} ${format(from, "yyyy")} (${format(from, "MMM")}–${format(to, "MMM")})` : format(from, "yyyy");
  // The printable / PDF report's address for exactly this period.
  const printKey = kind === "week" ? `${ymd(from)}_${ymd(to)}` : kind === "month" ? format(from, "yyyy-MM") : kind === "quarter" ? `${format(from, "yyyy-MM")}_${format(to, "yyyy-MM")}` : format(from, "yyyy");
  // Bars inside the period: days (week), weeks (month), months (quarter, year).
  const buckets: { label: string; from: Date; to: Date }[] = [];
  if (kind === "week") for (let i = 0; i < 7; i++) { const d = addDays(from, i); buckets.push({ label: format(d, "EEE d"), from: d, to: new Date(+addDays(d, 1) - 1) }); }
  else if (kind === "month") for (let d = from; d <= to; d = addDays(d, 7)) { const e = new Date(Math.min(+addDays(d, 7) - 1, +to)); buckets.push({ label: `${format(d, "d")}–${format(e, "d MMM")}`, from: d, to: e }); }
  else for (let d = from; d <= to; d = addMonths(d, 1)) buckets.push({ label: format(d, "MMM"), from: d, to: endOfMonth(d) });
  return { kind, from, to, label, printKey, from_: ymd(from), to_: ymd(to), prev, prevAt: ymd(step(-1)), nextAt: ymd(step(1)), buckets };
}
function finPeriodRange(kind: FinPeriod, at: Date) {
  const from = kind === "week" ? startOfWeek(at, { weekStartsOn: 1 }) : kind === "month" ? startOfMonth(at) : kind === "quarter" ? startOfQuarter(at) : startOfYear(at);
  const to = kind === "week" ? endOfWeek(at, { weekStartsOn: 1 }) : kind === "month" ? endOfMonth(at) : kind === "quarter" ? endOfQuarter(at) : endOfYear(at);
  return { from, to };
}
