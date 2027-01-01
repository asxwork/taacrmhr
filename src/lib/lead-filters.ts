import type { Prisma } from "@prisma/client";
import { addDays, startOfDay, startOfMonth, startOfWeek, subDays } from "date-fns";
import { scopeWhere } from "./permissions";
import type { SessionUser } from "./auth";
import { parseAmount, phoneKey } from "./crm-shared";

import type { LeadFilters } from "./lead-filters-shared";

export * from "./lead-filters-shared";

const list = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

function dateRange(preset?: string, from?: string, to?: string): { gte?: Date; lt?: Date } | null {
  const today = startOfDay(new Date());
  switch (preset) {
    case "today": return { gte: today };
    case "yesterday": return { gte: subDays(today, 1), lt: today };
    case "week": return { gte: startOfWeek(today, { weekStartsOn: 1 }) };
    case "month": return { gte: startOfMonth(today) };
    case "7d": return { gte: subDays(today, 6) };
    case "30d": return { gte: subDays(today, 29) };
    case "custom": {
      const f = from ? new Date(`${from}T00:00:00`) : null;
      const t = to ? addDays(new Date(`${to}T00:00:00`), 1) : null;
      return { ...(f && !Number.isNaN(+f) && { gte: f }), ...(t && !Number.isNaN(+t) && { lt: t }) };
    }
    default: return null;
  }
}

/** Prisma filter for the lead list: the user's scope AND every active filter. */
export async function leadWhere(user: SessionUser, f: LeadFilters, statuses: { id: string; kind: string }[]): Promise<Prisma.LeadWhereInput> {
  const scope = (await scopeWhere(user, "crm.leads")) as Prisma.LeadWhereInput;
  const and: Prisma.LeadWhereInput[] = [scope];
  const now = new Date();

  const stages = list(f.stage);
  if (stages.length) and.push({ statusId: { in: stages } });
  else if (f.group && f.group !== "all") {
    const kinds = f.group === "converted" ? ["converted"] : f.group === "junk" ? ["junk"] : ["open"];
    and.push({ statusId: { in: statuses.filter((s) => kinds.includes(s.kind)).map((s) => s.id) } });
  }

  const q = f.q?.trim();
  if (q) {
    const key = phoneKey(q);
    and.push({ OR: [{ name: { contains: q } }, { email: { contains: q } }, { location: { contains: q } }, { sourceInfo: { contains: q } }, { phones: { contains: q } }, { emails: { contains: q } }, ...(key && key.length >= 4 ? [{ phoneKey: { contains: key } }] : []), ...(/^\d+$/.test(q) ? [{ number: Number(q) }] : [])] });
  }
  if (f.name?.trim()) and.push({ name: { contains: f.name.trim() } });
  if (f.phone?.trim()) {
    const key = phoneKey(f.phone);
    and.push({ OR: [{ phone: { contains: f.phone.trim() } }, ...(key ? [{ phoneKey: { contains: key } }, { phone2: { contains: key } }] : [])] });
  }
  if (list(f.project).length) and.push({ projectId: { in: list(f.project) } });
  // Project by name: the Inventory project of that name, or the name typed in / imported from Bitrix.
  if (f.pname?.trim()) and.push({ OR: [{ projectName: f.pname.trim() }, { project: { name: f.pname.trim() } }] });
  if (list(f.source).length) and.push({ sourceId: { in: list(f.source) } });
  if (list(f.branch).length) and.push({ branchId: { in: list(f.branch) } });
  const owners = list(f.owner).map((o) => (o === "me" ? user.id : o));
  if (owners.length) and.push({ ownerId: { in: owners } });

  const open = { doneAt: null, dueAt: { not: null } };
  if (f.activity === "overdue") and.push({ activities: { some: { doneAt: null, dueAt: { lt: now } } } });
  else if (f.activity === "today") and.push({ activities: { some: { doneAt: null, dueAt: { gte: startOfDay(now), lt: addDays(startOfDay(now), 1) } } } });
  else if (f.activity === "planned") and.push({ activities: { some: open } });
  else if (f.activity === "none") and.push({ activities: { none: open } });

  const stale = Number(f.stale);
  if (stale > 0) {
    const cutoff = subDays(now, stale);
    and.push({ OR: [{ lastActivityAt: { lt: cutoff } }, { lastActivityAt: null, createdAt: { lt: cutoff } }] });
  }
  if (f.reshuffled === "0") and.push({ reshuffledAt: null });
  else if (f.reshuffled) and.push({ reshuffledAt: { not: null } });
  if (f.broker === "only") and.push({ isBroker: true }); else if (f.broker === "hide") and.push({ isBroker: false });
  const created = dateRange(f.created, f.cfrom, f.cto);
  if (created) and.push({ createdAt: created });
  const modified = dateRange(f.modified, f.mfrom, f.mto);
  if (modified) and.push({ updatedAt: modified });

  // Fields added with "+ Add field".
  const like = (v?: string) => v?.trim() || "";
  if (like(f.sinfo)) and.push({ sourceInfo: { contains: like(f.sinfo) } });
  if (like(f.campaign)) and.push({ campaign: { contains: like(f.campaign) } });
  // CSR agent: one or more names picked from the list (comma-separated).
  if (f.csr) { const names = f.csr.split(",").map((x) => x.trim()).filter(Boolean); if (names.length) and.push({ csrAgent: { in: names } }); }
  if (like(f.email)) and.push({ OR: [{ email: { contains: like(f.email) } }, { emails: { contains: like(f.email) } }] });
  if (like(f.location)) and.push({ location: { contains: like(f.location) } });
  if (list(f.interest).length) and.push({ interest: { in: list(f.interest) } });
  if (list(f.ptype).length) and.push({ propertyType: { in: list(f.ptype) } });
  const bmin = parseAmount(f.bmin ?? ""), bmax = parseAmount(f.bmax ?? "");
  if (bmin) and.push({ OR: [{ budgetMax: { gte: bmin } }, { budgetMax: null, budgetMin: { gte: bmin } }] });
  if (bmax) and.push({ OR: [{ budgetMin: { lte: bmax } }, { budgetMin: null, budgetMax: { lte: bmax } }] });
  if (list(f.cby).length) and.push({ createdById: { in: list(f.cby).map((o) => (o === "me" ? user.id : o)) } });
  // The company's own fields: only those this person may see can filter.
  if (f.cf) {
    const { leadFields, canSeeField } = await import("./lead-fields");
    const visible = new Map((await leadFields()).filter((x) => canSeeField(user, x)).map((x) => [x.id, x]));
    for (const part of f.cf.split(";")) {
      const [id, ...rest] = part.split("~");
      const v = rest.join("~").trim();
      const fd = id ? visible.get(id) : undefined;
      if (!fd || !v) continue;
      // A tick-box field set to "No": not ticked, including leads where it was never filled in.
      if (fd.kind === "checkbox" && v === "no") { and.push({ OR: [{ customData: null }, { NOT: { customData: { contains: `"${id}":true` } } }] }); continue; }
      and.push({ customData: { contains: `"${id}":` } });
      and.push({ customData: { contains: fd.kind === "checkbox" ? `"${id}":true` : v } });
    }
  }

  // Smart search extras: phone starts with (e.g. +4420 / 0333), and NOT filters.
  if (f.pfx?.trim()) {
    const raw = f.pfx.trim().replace(/[\s-]/g, "");
    const digits = raw.replace(/\D/g, "");
    // Numbers are stored as 03xx… (Pakistan) or the bare international digits (44…, 1…): +92 333 → 0333, +4420 → 4420.
    const intl = raw.startsWith("+") || raw.startsWith("00") ? digits.replace(/^00/, "") : null;
    const key = intl ? (intl.startsWith("92") ? `0${intl.slice(2)}` : intl) : digits;
    if (key) and.push({ OR: [{ phoneKey: { startsWith: key } }, { phone: { startsWith: f.pfx.trim() } }] });
  }
  const xs = (v?: string) => list(v);
  if (xs(f.xstage).length) and.push({ statusId: { notIn: xs(f.xstage) } });
  if (xs(f.xsource).length) and.push({ OR: [{ sourceId: null }, { sourceId: { notIn: xs(f.xsource) } }] });
  if (xs(f.xowner).length) and.push({ OR: [{ ownerId: null }, { ownerId: { notIn: xs(f.xowner).map((o) => (o === "me" ? user.id : o)) } }] });
  if (xs(f.xbranch).length) and.push({ OR: [{ branchId: null }, { branchId: { notIn: xs(f.xbranch) } }] });
  if (xs(f.xproject).length) and.push({ OR: [{ projectId: null }, { projectId: { notIn: xs(f.xproject) } }] });
  if (f.xq?.trim()) for (const w of f.xq.split(",").map((x) => x.trim()).filter(Boolean)) and.push({ NOT: { OR: [{ name: { contains: w } }, { sourceInfo: { contains: w } }, { location: { contains: w } }] } });

  return { AND: and };
}
