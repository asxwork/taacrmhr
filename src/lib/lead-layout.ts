// Lead page layout (like Bitrix's "custom / standard layout"): the order of the blocks on the left of a lead, and which
// are hidden. Each person can keep their own; a Super Admin can set the standard one for everybody.
import { db } from "./db";

import { LEAD_BLOCKS, type LeadBlock, type LeadLayout } from "./lead-layout-shared";
export { LEAD_BLOCKS, type LeadBlock, type LeadLayout };

export const STANDARD_KEY = "leadLayout.standard";
export const mineKey = (userId: string) => `leadLayout.user.${userId}`;
const KEYS = LEAD_BLOCKS.map((b) => b.key) as LeadBlock[];

export function cleanLayout(raw: unknown): LeadLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { order?: unknown; hidden?: unknown };
  const order = (Array.isArray(r.order) ? r.order : []).filter((k): k is LeadBlock => KEYS.includes(k as LeadBlock));
  const hidden = (Array.isArray(r.hidden) ? r.hidden : []).filter((k): k is LeadBlock => KEYS.includes(k as LeadBlock));
  // Blocks added later go at the end, so nobody loses them.
  return { order: [...new Set([...order, ...KEYS])], hidden: [...new Set(hidden)].filter((k) => k !== "contact") };
}
const parse = (v: string | null | undefined) => { try { return v ? cleanLayout(JSON.parse(v)) : null; } catch { return null; } };

/** The layout this person sees: their own if they made one, else the standard one, else the built-in order. */
export async function leadLayoutFor(userId: string): Promise<LeadLayout & { from: "mine" | "standard" | "default" }> {
  const rows = await db.setting.findMany({ where: { key: { in: [mineKey(userId), STANDARD_KEY] } } });
  const mine = parse(rows.find((r) => r.key === mineKey(userId))?.value), std = parse(rows.find((r) => r.key === STANDARD_KEY)?.value);
  if (mine) return { ...mine, from: "mine" };
  if (std) return { ...std, from: "standard" };
  return { order: [...KEYS], hidden: [], from: "default" };
}
