import { db } from "./db";
import { readRequirement } from "./lead-requirement";

/**
 * Once (start-up, Dec 2026): existing leads get their CSR agent, campaign and requirement read from the source
 * info, filling only fields that are empty; calling-team leads' source info keeps just what the CSR agent wrote. Returns how many leads were filled, or -1 when it already ran.
 */
export async function fillLeadRequirements() {
  const KEY = "leads.requirementFilled";
  if (await db.setting.findUnique({ where: { key: KEY } })) return -1;
  let filled = 0;
  for (let cursor: string | undefined; ;) {
    const rows = await db.lead.findMany({
      where: { sourceInfo: { not: null } }, take: 500, orderBy: { id: "asc" }, ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: { id: true, sourceInfo: true, notes: true, campaign: true, csrAgent: true, sizeWanted: true, interest: true, propertyType: true, location: true, budgetMin: true, budgetMax: true },
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1]!.id;
    for (const l of rows) {
      const r = readRequirement(l.sourceInfo, l.notes);
      const data: Record<string, unknown> = {};
      if (!l.campaign && r.cc?.campaign) data.campaign = r.cc.campaign;
      if (!l.csrAgent && r.cc?.agent) data.csrAgent = r.cc.agent;
      // Source info keeps only what the CSR agent wrote; the "Calling team · campaign · agent" line is in the fields now.
      if (r.cc && r.remarks && (l.campaign || r.cc.campaign) && (l.csrAgent || r.cc.agent)) data.sourceInfo = r.remarks;
      if (!l.sizeWanted && r.size) data.sizeWanted = r.size;
      if (!l.interest && r.interest) data.interest = r.interest;
      if (!l.propertyType && r.propertyType) data.propertyType = r.propertyType;
      if (!l.location && r.location) data.location = r.location;
      if (l.budgetMin == null && l.budgetMax == null && (r.budgetMin || r.budgetMax)) { data.budgetMin = r.budgetMin; data.budgetMax = r.budgetMax; }
      // updateMany: no "updated" timestamp noise on the lead's history.
      if (Object.keys(data).length) { await db.lead.updateMany({ where: { id: l.id }, data }); filled++; }
    }
  }
  await db.setting.create({ data: { key: KEY, value: new Date().toISOString() } });
  return filled;
}
