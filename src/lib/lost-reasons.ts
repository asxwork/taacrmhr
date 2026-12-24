// Reasons a lead is closed without a deal (Close lead → reason). The list is editable on Reports → Lost reasons.
import { db } from "./db";

export const LOST_REASONS_KEY = "crm.leadLostReasons";
export const DEFAULT_LOST_REASONS = ["Too expensive / over budget", "Wrong location", "Bought elsewhere / went to another agent", "Not reachable", "Just browsing / not serious", "Investor, not end user (wrong product)", "Possession too far", "Payment plan didn't suit", "Duplicate lead", "Fake / wrong number", "Other"];

export async function lostReasons(): Promise<string[]> {
  const v = (await db.setting.findUnique({ where: { key: LOST_REASONS_KEY } }))?.value;
  try { const list = v ? (JSON.parse(v) as string[]).filter(Boolean) : []; return list.length ? list : DEFAULT_LOST_REASONS; } catch { return DEFAULT_LOST_REASONS; }
}
