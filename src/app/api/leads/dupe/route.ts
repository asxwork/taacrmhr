import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can, scopeWhere } from "@/lib/permissions";
import { phoneKey } from "@/lib/crm-shared";

/**
 * Lead form, while typing: is this phone / email already a lead? /api/leads/dupe?phone=…&email=…&except=<lead id>
 * Returns the lead's name, stage and owner (what the save warning already says), and whether this person may open it.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "crm.leads")) return NextResponse.json({ lead: null }, { status: 401 });
  const url = new URL(req.url);
  const key = phoneKey(url.searchParams.get("phone"));
  const email = (url.searchParams.get("email") ?? "").trim().toLowerCase() || null;
  if ((!key || key.length < 7) && !email) return NextResponse.json({ lead: null });
  const except = url.searchParams.get("except") || undefined;
  const or = [...(key && key.length >= 7 ? [{ phoneKey: key }] : []), ...(email ? [{ email }] : [])];
  const lead = await db.lead.findFirst({ where: { OR: or, ...(except ? { NOT: { id: except } } : {}) }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, status: { select: { name: true } }, owner: { select: { name: true } }, createdAt: true } });
  if (!lead) return NextResponse.json({ lead: null });
  const scope = await scopeWhere(user, "crm.leads");
  const canOpen = !!scope && !!(await db.lead.findFirst({ where: { id: lead.id, ...scope }, select: { id: true } }));
  return NextResponse.json({ lead: { id: lead.id, name: lead.name, stage: lead.status.name, owner: lead.owner?.name ?? "Unassigned", added: lead.createdAt, canOpen } });
}
