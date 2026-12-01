// Deals are committed deals only: a client who paid a token, is finalizing, is paying the down payment, or has
// closed. Talks that are still in progress stay leads. This moves the Sales and Rentals pipelines to those stages
// once (on server start), keeping every deal: old "in progress" stages that still hold deals are retired (hidden
// for new deals) and listed on the Deals page for review.
import { db } from "./db";

type Want = { name: string; match: RegExp; kind: "open" | "won" | "lost"; color: string; probability: number; unitStatus: string | null };
const SALES: Want[] = [
  { name: "Token / Booking", match: /token|booking/i, kind: "open", color: "amber", probability: 50, unitStatus: "booked" },
  { name: "Finalizing", match: /finaliz|agreement/i, kind: "open", color: "teal", probability: 70, unitStatus: "booked" },
  { name: "Down payment due", match: /down ?payment|payment plan/i, kind: "open", color: "gold", probability: 85, unitStatus: "booked" },
  { name: "Closed", match: /^(won|closed)$/i, kind: "won", color: "green", probability: 100, unitStatus: "sold" },
  { name: "Cancelled", match: /^(lost|cancel)/i, kind: "lost", color: "red", probability: 0, unitStatus: null },
];
const RENTALS: Want[] = [
  { name: "Token", match: /token|booking/i, kind: "open", color: "amber", probability: 60, unitStatus: "hold" },
  { name: "Agreement signing", match: /agreement/i, kind: "open", color: "teal", probability: 85, unitStatus: "hold" },
  { name: "Closed", match: /^(won|closed)$/i, kind: "won", color: "green", probability: 100, unitStatus: "rented" },
  { name: "Cancelled", match: /^(lost|cancel)/i, kind: "lost", color: "red", probability: 0, unitStatus: null },
];
export const COMMITTED_STAGES = { sales: SALES.map((s) => s.name), rentals: RENTALS.map((s) => s.name) };

const KEY = "crm.dealStages.committed.v1";

export async function migrateDealStages() {
  if (await db.setting.findUnique({ where: { key: KEY } })) return 0;
  const pipelines = await db.pipeline.findMany({ include: { stages: { include: { _count: { select: { deals: true } } } } } });
  let retired = 0;
  for (const p of pipelines) {
    const want = /rent/i.test(p.name) ? RENTALS : /sale/i.test(p.name) || p.isDefault ? SALES : null;
    if (!want) continue; // the company's own extra pipelines are left as they are
    const used = new Set<string>();
    for (const [i, w] of want.entries()) {
      const hit = p.stages.find((s) => !used.has(s.id) && (w.kind === "open" ? s.kind === "open" && w.match.test(s.name) : s.kind === w.kind));
      if (hit) {
        used.add(hit.id);
        await db.stage.update({ where: { id: hit.id }, data: { name: w.name, sortOrder: i, probability: w.probability, color: w.color, retired: false, ...(w.unitStatus !== undefined && { unitStatus: w.unitStatus }) } });
      } else {
        await db.stage.create({ data: { pipelineId: p.id, name: w.name, kind: w.kind, color: w.color, probability: w.probability, sortOrder: i, unitStatus: w.unitStatus } });
      }
    }
    // Everything else (New, Negotiation, Viewing…): removed when empty, otherwise kept out of sight for review.
    for (const s of p.stages.filter((x) => !used.has(x.id))) {
      if (s._count.deals) { await db.stage.update({ where: { id: s.id }, data: { retired: true, sortOrder: 50 + s.sortOrder } }); retired++; }
      else await db.stage.delete({ where: { id: s.id } });
    }
  }
  await db.setting.create({ data: { key: KEY, value: new Date().toISOString() } });
  return retired;
}

/** Stages offered for deals (not retired), in order. */
export const liveStages = <T extends { retired: boolean }>(stages: T[]) => stages.filter((s) => !s.retired);
