import { db } from "./db";

/**
 * Lists for the lead form's Campaign and CSR agent fields: calling campaigns and the campaigns already on leads;
 * CSR agents of the calling team and the names already on leads. Any other name can still be typed.
 */
export async function leadPickLists() {
  const [camps, leadCamps, leadAgents, people] = await Promise.all([
    db.callCampaign.findMany({ where: { roundOf: null }, select: { name: true }, orderBy: { createdAt: "desc" } }),
    db.lead.findMany({ where: { campaign: { not: null } }, select: { campaign: true }, distinct: ["campaign"], take: 300 }),
    db.lead.findMany({ where: { csrAgent: { not: null } }, select: { csrAgent: true }, distinct: ["csrAgent"], take: 300 }),
    (await import("./calls")).dialerPeople(),
  ]);
  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
  return {
    campaigns: uniq([...camps.map((c) => c.name), ...leadCamps.map((l) => l.campaign)]),
    csrAgents: uniq([...people.filter((p) => p.kind === "csr").map((p) => p.name), ...leadAgents.map((l) => l.csrAgent)]),
  };
}
