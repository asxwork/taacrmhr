// The "Site visit" lead source: every lead made from a site visit counts under it (owner, Dec 2026).
import { db } from "./db";

/** The source's id (made the first time it's needed; switched back on if someone switched it off). */
export async function siteVisitSource() {
  const found = await db.leadSource.findFirst({ where: { name: { contains: "visit" } }, orderBy: { active: "desc" }, select: { id: true, active: true } });
  if (found) { if (!found.active) await db.leadSource.update({ where: { id: found.id }, data: { active: true } }); return found.id; }
  return (await db.leadSource.create({ data: { name: "Site visit" } })).id;
}

/** Once: leads made from a site visit before the source existed get it (only those with no source). */
export async function backfillSiteVisitSource() {
  const flag = "leads.siteVisitSource.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return -1;
  const visitLeads = await db.lead.findMany({ where: { sourceId: null, OR: [{ sourceInfo: "Site visit" }, { activities: { some: { type: "visit" } } }] }, select: { id: true } });
  let n = 0;
  if (visitLeads.length) n = (await db.lead.updateMany({ where: { id: { in: visitLeads.map((l) => l.id) } }, data: { sourceId: await siteVisitSource() } })).count;
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return n;
}
