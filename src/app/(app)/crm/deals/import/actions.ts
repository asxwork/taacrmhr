"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { ownerBranch } from "@/lib/crm";
import { parseAmount, phoneKey } from "@/lib/crm-shared";

export type DealRow = Partial<Record<"title" | "client" | "phone" | "value" | "commissionPct" | "commissionAmount" | "agentSharePct" | "companySharePct" | "otherAgents" | "source" | "agent" | "closed" | "project" | "unitNo" | "community" | "developer" | "dealType" | "notes", string>>;

const pct = (v?: string) => { const n = parseFloat(String(v ?? "").replace(/[%,\s]/g, "")); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };
/** "2.32 LAC", "58K", "2LAC82K", "5LAC 65K", "1 Cr 20 Lac", "Rs 1,20,000" → rupees. */
const money = (v?: string) => {
  const s = String(v ?? "").replace(/rs\.?|pkr/gi, "").replace(/,/g, "").trim().toLowerCase();
  if (!s) return null;
  if (/^[\d.]+$/.test(s)) { const n = Number(s); return Number.isFinite(n) ? n : null; }
  const unit: Record<string, number> = { cr: 1e7, crore: 1e7, crores: 1e7, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, k: 1e3, m: 1e6 };
  const parts = [...s.matchAll(/([\d.]+)\s*(crores?|cr|lakhs?|lacs?|lac|l|k|m)?/g)].filter((m) => m[1] && m[1] !== ".");
  if (!parts.length) return parseAmount(s);
  const total = parts.reduce((a, m) => a + Number(m[1]) * (unit[m[2] ?? ""] ?? 1), 0);
  return Number.isFinite(total) && total > 0 ? Math.round(total) : null;
};
/** Excel dates arrive as text: 2026-11-12, 12/11/2026 (day first), 12 Nov 2026, or an Excel day number. */
function toDate(v?: string) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 86_400_000);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const y = Number(m[3]!.length === 2 ? `20${m[3]}` : m[3]); const d = new Date(`${y}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}T12:00:00+05:00`); return Number.isNaN(+d) ? null : d; }
  const d = new Date(s);
  return Number.isNaN(+d) ? null : d;
}
const nameKey = (s: string) => s.trim().toLowerCase().replace(/[.\s]+/g, " ");

/** One part of a deals import (up to 300 rows): each row becomes a closed (Won) deal with its commission form. */
export async function importDealRows(input: { rows: DealRow[]; defaultOwnerId?: string | null }): Promise<{ error?: string; added?: number; skipped?: number; unknownAgents?: string[] }> {
  const user = await requirePermission("crm.deals", "create");
  if (scopeFor(user, "crm.deals", "create") !== "all" && !user.isSuperAdmin) return { error: "Only people who can create deals for everyone can import." };
  if (!Array.isArray(input.rows) || input.rows.length > 300) return { error: "Send at most 300 rows at a time." };
  const pipeline = (await db.pipeline.findFirst({ where: { isDefault: true }, include: { stages: true } })) ?? (await db.pipeline.findFirst({ include: { stages: true }, orderBy: { sortOrder: "asc" } }));
  const won = pipeline?.stages.find((s) => s.kind === "won");
  if (!pipeline || !won) return { error: "The deals pipeline has no Won stage (Settings → CRM)." };
  const [users, employees] = await Promise.all([db.user.findMany({ where: { active: true }, select: { id: true, name: true } }), db.employee.findMany({ where: { userId: { not: null } }, select: { userId: true, fullName: true } })]);
  const byName = new Map<string, string>([...employees.map((e) => [nameKey(e.fullName), e.userId!] as const), ...users.map((u) => [nameKey(u.name), u.id] as const)]);
  const findAgent = (n?: string) => { if (!n?.trim()) return null; const k = nameKey(n); return byName.get(k) ?? [...byName.entries()].find(([x]) => x.startsWith(k) || k.startsWith(x))?.[1] ?? null; };
  const sources = await db.leadSource.findMany({ select: { id: true, name: true } });
  const findSource = (n?: string) => { const k = (n ?? "").trim().toLowerCase(); if (!k) return null; return sources.find((x) => x.name.toLowerCase() === k)?.id ?? sources.find((x) => x.name.toLowerCase().startsWith(k) || k.startsWith(x.name.toLowerCase()))?.id ?? null; };
  let added = 0, skipped = 0;
  const unknown = new Set<string>();
  for (const r of input.rows) {
    const client = String(r.client ?? "").trim().slice(0, 190);
    const title = (String(r.title ?? "").trim() || [client, r.project, r.unitNo].filter(Boolean).join(" · ")).slice(0, 190);
    if (!title) { skipped++; continue; }
    const value = money(r.value), closedAt = toDate(r.closed) ?? new Date();
    // The same deal imported twice (same title, value, commission and closing day) is skipped; two deals that only share
    // a client and month (e.g. two rentals) are both kept.
    const dayStart = new Date(closedAt); dayStart.setHours(0, 0, 0, 0);
    const commissionIn = money(r.commissionAmount);
    if (await db.deal.findFirst({ where: { title, value, ...(commissionIn != null && { commissionAmount: commissionIn }), closedAt: { gte: dayStart, lt: new Date(+dayStart + 86_400_000) } }, select: { id: true } })) { skipped++; continue; }
    const ownerId = findAgent(r.agent) ?? input.defaultOwnerId ?? null;
    if (r.agent?.trim() && !findAgent(r.agent)) unknown.add(r.agent.trim());
    let contactId: string | null = null;
    if (client) {
      const key = phoneKey(r.phone ?? "");
      const have = key ? await db.contact.findFirst({ where: { phoneKey: key }, select: { id: true } }) : await db.contact.findFirst({ where: { name: client }, select: { id: true } });
      contactId = have?.id ?? (await db.contact.create({ data: { name: client, phone: r.phone?.trim() || null, phoneKey: key, ownerId, branchId: await ownerBranch(ownerId) } })).id;
    }
    const commissionPct = pct(r.commissionPct);
    await db.deal.create({ data: {
      title, pipelineId: pipeline.id, stageId: won.id, contactId, value, commissionPct, ownerId, branchId: await ownerBranch(ownerId), closedAt, stageChangedAt: closedAt,
      commissionAmount: money(r.commissionAmount) ?? (value && commissionPct != null ? Math.round((value * commissionPct) / 100) : null),
      sourceId: findSource(r.source),
      agentSharePct: pct(r.agentSharePct), companySharePct: pct(r.companySharePct), otherAgents: r.otherAgents?.trim().slice(0, 300) || null, projectName: r.project?.trim().slice(0, 190) || null, unitNo: r.unitNo?.trim().slice(0, 60) || null,
      community: r.community?.trim().slice(0, 120) || null, developer: r.developer?.trim().slice(0, 120) || null, dealType: r.dealType?.trim().slice(0, 60) || null,
      notes: r.notes?.trim().slice(0, 5000) || null,
    } });
    added++;
  }
  if (added) await audit(user.id, "create", "deal", null, `Imported ${added} deal(s) from Excel`);
  revalidatePath("/crm/deals");
  return { added, skipped, unknownAgents: [...unknown] };
}
