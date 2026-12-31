import { NextResponse } from "next/server";
import { addDays } from "date-fns";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { can } from "@/lib/permissions";
import { fieldAccess } from "@/lib/field-rules";

/**
 * Offline mode: the signed-in person's own work for the phone to keep — their open leads (phone only if they may see
 * it), follow-ups for the next 7 days, and the projects' prices and payment plans. Never other people's leads.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if ((await disabledFeatures()).has("offline-mode")) return NextResponse.json({ error: "off" }, { status: 403 });
  const fa = await fieldAccess(user);
  const showPhone = fa["lead.phone"] === "full";
  const [leads, todo, projects] = await Promise.all([
    can(user, "crm.leads") ? db.lead.findMany({
      where: { ownerId: user.id, status: { kind: "open" } }, orderBy: [{ lastActivityAt: "desc" }], take: 300,
      select: { id: true, number: true, name: true, phone: true, budgetMax: true, propertyType: true, location: true, projectName: true, status: { select: { name: true } }, project: { select: { name: true } }, lastActivityAt: true },
    }) : [],
    db.activity.findMany({
      where: { ownerId: user.id, doneAt: null, dueAt: { lte: addDays(new Date(), 7) } }, orderBy: { dueAt: "asc" }, take: 150,
      select: { id: true, type: true, subject: true, dueAt: true, leadId: true, lead: { select: { name: true } } },
    }),
    can(user, "inventory.projects") || can(user, "crm.leads") ? db.project.findMany({
      where: { status: { not: "archived" } }, orderBy: { name: "asc" }, take: 120,
      select: { id: true, name: true, developer: true, location: true, launchPrice: true, priceTo: true, planDownPct: true, planInstallments: true, planFrequency: true, planPossessionPct: true, possession: true },
    }).catch(() => []) : [],
  ]);
  if (leads.length) void (await import("@/lib/leak-guard")).recordLeak(user, "list", null, `Offline pack: ${leads.length} own leads saved on the phone`);
  return NextResponse.json({
    at: new Date().toISOString(), user: user.name,
    leads: leads.map((l) => ({ id: l.id, n: l.number, name: l.name, phone: showPhone ? l.phone : null, stage: l.status?.name ?? "", wants: [l.propertyType, l.location, l.project?.name ?? l.projectName].filter(Boolean).join(", "), budget: l.budgetMax ?? 0, last: l.lastActivityAt })),
    todo: todo.map((t) => ({ id: t.id, type: t.type, subject: t.subject, due: t.dueAt, leadId: t.leadId, lead: t.lead?.name ?? "" })),
    projects,
  }, { headers: { "Cache-Control": "no-store" } });
}
