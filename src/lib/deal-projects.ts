// Inventory projects for the deal form's Project box: picking one fills developer, area and payment plan.
import { db } from "./db";

export async function dealProjectOptions() {
  const rows = await db.project.findMany({
    where: { active: true },
    select: { name: true, developer: true, location: true, planDownPct: true, planInstallments: true, planFrequency: true, planPossessionPct: true },
    orderBy: { name: "asc" }, take: 1000,
  });
  return rows.map((p) => ({
    name: p.name, developer: p.developer, location: p.location, downPct: p.planDownPct, handoverPct: p.planPossessionPct,
    installments: p.planInstallments ? `${p.planInstallments} ${p.planFrequency ?? "monthly"}` : null,
  }));
}
