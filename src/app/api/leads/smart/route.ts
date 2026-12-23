import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { can, scopeWhere } from "@/lib/permissions";
import { db } from "@/lib/db";
import { memo } from "@/lib/memo";
import { leadWhere } from "@/lib/lead-filters";
import { filtersFrom } from "@/lib/lead-list";
import type { Prisma } from "@prisma/client";

/**
 * Smart search helper for the leads list.
 * POST { counts: ["stage=…&owner=…", …] } → { counts: [12, 40, …] } (how many leads each suggestion would show).
 * POST { number: 9451 } → { lead: { id, name } | null } (open a lead by its number).
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "crm.leads")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { counts?: string[]; number?: number };
  if (body.number) {
    const scope = (await scopeWhere(user, "crm.leads")) as Prisma.LeadWhereInput;
    const lead = await db.lead.findFirst({ where: { AND: [scope, { number: Number(body.number) }] }, select: { id: true, name: true } });
    return NextResponse.json({ lead });
  }
  const statuses = await memo("leadStatus:list", 5 * 60_000, () => db.leadStatus.findMany({ where: { active: true }, select: { id: true, kind: true, sortOrder: true }, orderBy: { sortOrder: "asc" } }));
  const qs = (body.counts ?? []).slice(0, 8);
  const counts = await Promise.all(qs.map(async (q) => db.lead.count({ where: await leadWhere(user, filtersFrom(Object.fromEntries(new URLSearchParams(q))), statuses) }).catch(() => null)));
  return NextResponse.json({ counts });
}
