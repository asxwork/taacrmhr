// Scheduling → Create: which days a repeating schedule lands on. Shared by the wizard's review step and the server.
import { addDays, differenceInCalendarDays, format, getISODay, startOfWeek } from "date-fns";

export type ScheduleInput = {
  /** yyyy-MM-dd */
  start: string;
  /** "never" = only the start date; otherwise every N weeks */
  repeat: string;
  /** yyyy-MM-dd, last day when repeating */
  until?: string;
  /** ISO weekdays 1 (Mon) … 7 (Sun) the shift is on, when repeating */
  days: number[];
};

export const MAX_SCHEDULE_DAYS = 370;
export const REPEAT_OPTIONS: [string, string][] = [["never", "Never (only the start date)"], ...Array.from({ length: 8 }, (_, i) => [String(i + 1), i ? `Every ${i + 1} weeks` : "Every week"] as [string, string])];

const day = (s: string) => { const d = new Date(`${s}T00:00:00`); return Number.isNaN(d.getTime()) ? null : d; };

/** The dates the shift goes on, and (with rest days on) the other days in the range, which become days off. */
export function scheduleDates(i: ScheduleInput): { on: string[]; rest: string[]; error?: string } {
  const start = day(i.start);
  if (!start) return { on: [], rest: [], error: "Pick a start date." };
  if (i.repeat === "never") return { on: [i.start], rest: [] };
  const every = Math.max(1, Math.min(8, Number(i.repeat) || 1));
  const until = i.until ? day(i.until) : null;
  if (!until) return { on: [], rest: [], error: "Pick the last date (To)." };
  if (until < start) return { on: [], rest: [], error: "“To” is before the start date." };
  if (differenceInCalendarDays(until, start) > MAX_SCHEDULE_DAYS) return { on: [], rest: [], error: "Up to a year at a time." };
  if (!i.days.length) return { on: [], rest: [], error: "Pick at least one weekday." };
  const week0 = startOfWeek(start, { weekStartsOn: 1 });
  const on: string[] = [], rest: string[] = [];
  for (let d = start; d <= until; d = addDays(d, 1)) {
    const weekNo = Math.floor(differenceInCalendarDays(startOfWeek(d, { weekStartsOn: 1 }), week0) / 7);
    if (weekNo % every !== 0) continue; // an "off" week of an every-N-weeks pattern: left as it is
    (i.days.includes(getISODay(d)) ? on : rest).push(format(d, "yyyy-MM-dd"));
  }
  return { on, rest };
}
