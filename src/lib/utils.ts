import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, formatDistanceToNow } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export const fmtDate = (d: Date | null | undefined) => (d ? format(d, "d MMM yyyy") : "—");
export const fmtDateTime = (d: Date | null | undefined) => (d ? format(d, "d MMM yyyy, h:mm a") : "—");
export const fmtAgo = (d: Date | null | undefined) => (d ? formatDistanceToNow(d, { addSuffix: true }) : "Never");

/** Shared shape returned by form server actions. */
/** `confirm`: a warning the user must tick to proceed (e.g. possible duplicate); resubmits with confirm=on. */
export type FormState = { error?: string; ok?: boolean; message?: string; confirm?: string; needCode?: boolean } | undefined;

export function str(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

/** Today's date in Pakistan as YYYY-MM-DD. The server runs on UTC, which is still "yesterday" from midnight to 5 am
 *  in Pakistan, so "is this date in the future?" checks compare against this, not the server clock. */
export function pkToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
}
/** True when a date (a YYYY-MM-DD form value or a Date) is after today in Pakistan. */
export function isAfterPkToday(v: string | Date) {
  const ymd = typeof v === "string" ? v.slice(0, 10) : v.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  return ymd > pkToday();
}
