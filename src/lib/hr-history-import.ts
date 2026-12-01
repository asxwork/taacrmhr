// Shared bits for importing history from the old HR system (ResourceInn exports / copied tables): reading the rows,
// finding the employee by code or name, dates and amounts. Server only.
import Papa from "papaparse";
import { db } from "./db";
import { normHeader, readSheetFile } from "./sheet-read";

export type Row = Record<string, string>;

/** Rows from an uploaded .xlsx / .csv, or a pasted table (tab or comma separated, first line = headers). */
export async function rowsFrom(fd: FormData): Promise<Row[]> {
  const file = fd.get("file");
  if (file instanceof File && file.size) {
    if (file.size > 10_000_000) throw new Error("The file is larger than 10 MB.");
    return (await readSheetFile(file)).rows;
  }
  const text = String(fd.get("text") ?? "").replace(/^﻿/, "").trim();
  if (!text) return [];
  const tab = text.split("\n")[0]!.includes("\t");
  return Papa.parse<Row>(text, { header: true, skipEmptyLines: "greedy", delimiter: tab ? "\t" : "", transformHeader: normHeader }).data;
}

/** The value of the first column whose header contains one of the words (in order of preference). */
export function col(row: Row, ...words: (string | RegExp)[]) {
  for (const w of words) {
    const k = Object.keys(row).find((h) => (typeof w === "string" ? h === w || h.includes(w) : w.test(h)));
    if (k && row[k]?.trim()) return row[k]!.trim();
  }
  return "";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Thu, 26 Nov 2026", "October 1, 2026", "2026-10-01", "01/10/2026" (day first), ISO from Excel. */
export function parseDay(v: string): Date | null {
  const s = v.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 7));
  m = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return new Date(Date.UTC(+m[3]!, +m[2]! - 1, +m[1]!, 7));
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})/);
  if (m && MONTHS.includes(m[2]!.slice(0, 3).toLowerCase())) return new Date(Date.UTC(+m[3]!, MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()), +m[1]!, 7));
  m = s.match(/([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS.includes(m[1]!.slice(0, 3).toLowerCase())) return new Date(Date.UTC(+m[3]!, MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()), +m[2]!, 7));
  return null;
}

export const amount = (v: string) => { const n = parseFloat(v.replace(/[^\d.]/g, "")); return Number.isFinite(n) ? n : NaN; };

/**
 * Finds employees by code (exact, ignoring dashes: TA109 = TA-109; or the same number with any prefix: TAA125 = TA125
 * when only one employee has it) or, failing that, by full name (when only one matches).
 */
export async function employeeFinder() {
  const emps = await db.employee.findMany({ select: { id: true, code: true, fullName: true, status: true, userId: true } });
  const norm = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const num = (c: string) => String(Number(c.replace(/\D/g, "")) || "");
  const byCode = new Map(emps.map((e) => [norm(e.code), e]));
  const byNum = new Map<string, typeof emps>();
  for (const e of emps) { const n = num(e.code); if (n) byNum.set(n, [...(byNum.get(n) ?? []), e]); }
  const byName = new Map<string, typeof emps>();
  for (const e of emps) { const n = e.fullName.toLowerCase().replace(/\s+/g, " ").trim(); byName.set(n, [...(byName.get(n) ?? []), e]); }
  const fromCode = (raw: string) => {
    const c = norm(raw);
    if (!c || !/\d/.test(c)) return null;
    if (byCode.has(c)) return byCode.get(c)!;
    const list = byNum.get(num(c)) ?? [];
    return list.length === 1 && /^[A-Z]{1,5}\d+$/.test(c) ? list[0]! : null;
  };
  return (codeCell: string, nameCell: string, wholeRow?: Row) => {
    // A code cell, or any code-looking word in the row (the employee column often reads "Urwah TAA125").
    const tokens = [codeCell, ...`${nameCell} ${codeCell}`.split(/\s+/), ...(wholeRow ? Object.values(wholeRow).flatMap((v) => v.split(/\s+/)) : [])].filter((t) => /^[A-Za-z]{1,5}-?\d{1,6}$/.test(t.trim()) && !/^SR-?\d+$/i.test(t.trim()));
    for (const t of tokens) { const e = fromCode(t); if (e) return e; }
    const name = nameCell.replace(/\b[A-Za-z]{1,5}-?\d{1,6}\b/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const list = name ? byName.get(name) ?? [] : [];
    return list.length === 1 ? list[0]! : null;
  };
}
