"use server";

import { brandFiles } from "@/lib/pdf-brand";
import { findMatchesForUnit } from "@/lib/matches";
import { holdUntilFromNow } from "@/lib/unit-holds";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { logSystem, ownerBranch, parseAmount, resolveOwner } from "@/lib/crm";
import { FREQUENCIES, SIZE_UNITS, UNIT_TYPES, guessArea, attachUnitToDeal, releaseUnit, unitAllows, unitWhere } from "@/lib/inventory";
import { deleteUpload, saveImage } from "@/lib/files";
import { str, type FormState } from "@/lib/utils";
import { PROJECT_PROPERTY_TYPES } from "@/lib/inventory-shared";
import { addProjectFiles } from "@/lib/project-files";
import { clearBigUploads, filesIn } from "@/lib/big-upload";

const num = (fd: FormData, k: string) => {
  const n = parseFloat(str(fd, k).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

// ─── Projects & blocks ───────────────────────────────────────

export async function saveProject(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "id");
  const user = await requirePermission("inventory.projects", id ? "edit" : "create");
  const name = str(fd, "name");
  if (name.length < 2) return { error: "Project name is required." };
  const clash = await db.project.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: "A project with this name already exists." };

  const freq = str(fd, "planFrequency");
  const int = (k: string) => { const n = num(fd, k); return n == null ? null : Math.max(0, Math.round(n)); };
  const pct = (k: string) => { const n = num(fd, k); return n == null ? null : Math.min(100, Math.max(0, n)); };
  const text = (k: string, max = 200) => str(fd, k).slice(0, max) || null;
  const link = (k: string) => { const v = text(k, 500); return v && !/^https?:\/\//.test(v) ? `https://${v}` : v; };
  const price = (k: string) => { const v = str(fd, k); return v ? parseAmount(v) : null; };
  const amenities = [...fd.getAll("amenity").map(String), ...str(fd, "moreAmenities").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)].slice(0, 60);
  const data = {
    name, code: text("code", 40), developer: text("developer", 120), location: text("location", 80),
    city: str(fd, "city") || "Karachi", kind: ["residential", "commercial", "mixed"].includes(str(fd, "kind")) ? str(fd, "kind") : "residential",
    status: ["upcoming", "active", "completed"].includes(str(fd, "status")) ? str(fd, "status") : "active",
    description: str(fd, "description").slice(0, 20_000) || null,
    planDownPct: pct("planDownPct"), planInstallments: int("planInstallments"),
    planFrequency: FREQUENCIES.some((f) => f.value === freq) ? freq : null, planPossessionPct: pct("planPossessionPct"),
    possession: text("possession", 40), launchPrice: price("launchPrice"), priceTo: price("priceTo"),
    propertyTypes: fd.getAll("propertyTypes").map(String).filter((t) => (PROJECT_PROPERTY_TYPES as readonly string[]).includes(t)).join(", ") || null,
    totalUnits: int("totalUnits"), floors: int("floors"), buildings: int("buildings"), landArea: text("landArea", 60),
    amenities: amenities.length ? amenities.join("\n") : null, nearby: str(fd, "nearby").slice(0, 4000) || null,
    mapUrl: link("mapUrl"), videoUrl: link("videoUrl"),
    launchDate: text("launchDate", 40), constructionStart: text("constructionStart", 40), handover: text("handover", 40),
  };
  // Edits: a Super Admin's apply now; anyone else's wait for a Super Admin's approval. Both are kept as history.
  let pendingNote = "";
  let project: { id: string };
  if (id) {
    const cur = await db.project.findUnique({ where: { id } });
    if (!cur) return { error: "Project not found." };
    const r = await (await import("@/lib/project-changes")).recordProjectEdit(id, cur.name, cur as unknown as Record<string, unknown>, data, user);
    if (r.kind === "pending") pendingNote = `?pending=${r.n}`;
    project = cur;
  } else project = await db.project.create({ data });
  if (!id) {
    if (photoFiles(fd, "photos").length) {
      // AI mode (Super Admin) brings many brochure pictures at once.
      const maxPhotos = user.isSuperAdmin && fd.get("ai") === "1" ? 40 : MAX_PHOTOS;
      await addPhotos(photoFiles(fd, "photos").slice(0, maxPhotos), `projects/${project.id}`, 0, (path, sortOrder) => db.projectImage.create({ data: { projectId: project.id, path, sortOrder } }), maxPhotos);
    }
    for (const [field, kind] of [["brochure", "brochure"], ["otherFiles", "other"]] as const) {
      let files = await filesIn(fd, field, user.id);
      // Brochure with our cover / back page, when ticked on the form.
      if (field === "brochure" && files.length) { const b = await brandFiles(files, fd, "brand"); if (!("error" in b)) files = b; else console.error("Brochure pages:", b.error); }
      if (files.length) await addProjectFiles(project.id, kind, files, user.id);
    }
  }
  // Payment plan files can be added when editing too.
  const plans = await filesIn(fd, "planFiles", user.id);
  if (plans.length) await addProjectFiles(project.id, "payment_plan", plans, user.id);
  await clearBigUploads(fd, ["brochure", "otherFiles", "planFiles"], user.id);
  await audit(user.id, id ? "update" : "create", "project", project.id, `${id ? "Updated" : "Created"} project ${name}`);
  revalidatePath("/inventory");
  revalidatePath(`/inventory/projects/${project.id}`);
  redirect(`/inventory/projects/${project.id}${pendingNote}`);
}

/** Super Admin / Projects → Approve: approve or reject someone's project change. */
export async function decideProjectChange(fd: FormData) {
  const user = await requirePermission("inventory.projects");
  const { canApproveProjects } = await import("@/lib/project-changes");
  if (!canApproveProjects(user)) return;
  const r = await (await import("@/lib/project-changes")).decideProjectChange(str(fd, "id"), str(fd, "op") === "approve", user, str(fd, "note").slice(0, 300));
  if (r && "ok" in r) await audit(user.id, "update", "project", str(fd, "projectId"), `${str(fd, "op") === "approve" ? "Approved" : "Rejected"} a project change`);
  revalidatePath(`/inventory/projects/${str(fd, "projectId")}`);
}

export async function saveBlock(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("inventory.projects", "edit");
  const id = str(fd, "id");
  const projectId = str(fd, "projectId");
  const name = str(fd, "name");
  if (!name) return { error: "Block name is required." };
  const clash = await db.block.findFirst({ where: { projectId, name, NOT: id ? { id } : undefined } });
  if (clash) return { error: "This project already has a block with that name." };
  const sortOrder = num(fd, "sortOrder") ?? 0;
  if (id) await db.block.update({ where: { id }, data: { name, sortOrder } });
  else await db.block.create({ data: { projectId, name, sortOrder } });
  await audit(user.id, id ? "update" : "create", "block", id || null, `${id ? "Updated" : "Added"} block ${name}`);
  revalidatePath(`/inventory/projects/${projectId}`);
  return { ok: true };
}

/** Creates a numbered run of units, e.g. prefix "A-" 101…120. Skips numbers that already exist in the block. */
export async function bulkCreateUnits(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("inventory.projects", "create");
  const projectId = str(fd, "projectId");
  const block = await db.block.findFirst({ where: { id: str(fd, "blockId"), projectId } });
  if (!block) return { error: "Choose a block." };
  const from = Math.round(num(fd, "from") ?? NaN);
  const to = Math.round(num(fd, "to") ?? NaN);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return { error: "Enter a valid number range." };
  if (to - from > 499) return { error: "Up to 500 units at a time." };
  const type = str(fd, "type");
  if (!UNIT_TYPES.includes(type as (typeof UNIT_TYPES)[number])) return { error: "Choose a unit type." };

  const prefix = str(fd, "prefix");
  const existing = new Set((await db.unit.findMany({ where: { blockId: block.id }, select: { unitNo: true } })).map((u) => u.unitNo));
  const sizeUnit = SIZE_UNITS.some((s) => s.value === str(fd, "sizeUnit")) ? str(fd, "sizeUnit") : "sqft";
  const rows = [];
  for (let n = from; n <= to; n++) {
    const unitNo = `${prefix}${n}`;
    if (existing.has(unitNo)) continue;
    rows.push({
      projectId, blockId: block.id, unitNo, type, listingType: "project", purpose: "sale",
      size: num(fd, "size"), sizeUnit, bedrooms: num(fd, "bedrooms"), price: parseAmount(str(fd, "price")), floor: str(fd, "floor") || null,
    });
  }
  if (rows.length) await db.unit.createMany({ data: rows.map((r) => ({ ...r, bedrooms: r.bedrooms && Math.round(r.bedrooms) })) });
  await audit(user.id, "create", "unit", null, `Added ${rows.length} unit(s) to ${block.name}`);
  revalidatePath(`/inventory/projects/${projectId}`);
  return { ok: true, message: `Added ${rows.length} unit(s)${to - from + 1 > rows.length ? `, skipped ${to - from + 1 - rows.length} existing` : ""}.` };
}

// ─── Units ───────────────────────────────────────────────────

export async function saveUnit(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = str(fd, "id");
  const existing = id ? await db.unit.findUnique({ where: { id } }) : null;
  if (id && (!existing || !(await unitAllows(user, existing, "edit")))) return { error: "Unit not found or you can't edit it." };

  const listingType = existing?.listingType ?? str(fd, "listingType");
  if (!["project", "resale", "rental"].includes(listingType)) return { error: "Choose a listing type." };
  if (!id && !(await unitAllows(user, { listingType, ownerId: user.id, branchId: user.branchId }, "create"))) {
    return { error: listingType === "project" ? "Your role can't add project stock." : "Your role can't add listings." };
  }

  const unitNo = str(fd, "unitNo");
  const type = str(fd, "type");
  if (!unitNo) return { error: "Unit / plot number is required." };
  if (!UNIT_TYPES.includes(type as (typeof UNIT_TYPES)[number])) return { error: "Choose a property type." };

  let projectId: string | null = str(fd, "projectId") || null;
  let blockId: string | null = str(fd, "blockId") || null;
  if (blockId) {
    const block = await db.block.findUnique({ where: { id: blockId } });
    if (!block) blockId = null;
    else projectId = block.projectId;
  }
  if (listingType === "project" && !projectId) return { error: "Project stock must belong to a project." };

  const isListing = listingType !== "project";
  const ownerId = isListing ? await resolveOwner(user, "inventory.units", str(fd, "ownerId"), existing?.ownerId) : null;
  const sizeUnit = SIZE_UNITS.some((s) => s.value === str(fd, "sizeUnit")) ? str(fd, "sizeUnit") : "sqft";
  const beds = num(fd, "bedrooms");
  const baths = num(fd, "bathrooms");
  const data = {
    listingType, purpose: listingType === "rental" ? "rent" : str(fd, "purpose") === "rent" ? "rent" : "sale",
    ...(fd.has("dealType") && { dealType: str(fd, "dealType").slice(0, 60) || null }),
    projectId, blockId, unitNo, type, size: num(fd, "size"), sizeUnit,
    bedrooms: beds && Math.round(beds), bathrooms: baths && Math.round(baths),
    floor: str(fd, "floor") || null, facing: str(fd, "facing") || null,
    corner: fd.get("corner") === "on", parkFacing: fd.get("parkFacing") === "on", mainRoad: fd.get("mainRoad") === "on",
    price: parseAmount(str(fd, "price")), address: str(fd, "address") || null,
    area: isListing ? (str(fd, "area").slice(0, 80) || guessArea(str(fd, "address"))) : null,
    lat: num(fd, "lat"), lng: num(fd, "lng"),
    propertyOwner: isListing ? str(fd, "propertyOwner") || null : null,
    propertyOwnerPhone: isListing ? str(fd, "propertyOwnerPhone") || null : null,
    notes: str(fd, "notes") || null, ownerId, branchId: isListing ? await ownerBranch(ownerId) : null,
  };

  const unit = existing ? await db.unit.update({ where: { id }, data }) : await db.unit.create({ data });
  // Photos picked in the Add unit form (editing uses the gallery on the unit page).
  if (!existing && photoFiles(fd, "photos").length) {
    await addPhotos(photoFiles(fd, "photos").slice(0, MAX_PHOTOS), `units/${unit.id}`, 0, (path, sortOrder) => db.unitImage.create({ data: { unitId: unit.id, path, sortOrder } }));
  }
  await audit(user.id, existing ? "update" : "create", "unit", unit.id, `${existing ? "Updated" : "Added"} unit ${unitNo}`);
  if (!existing || existing.status !== "available" || existing.price !== unit.price) findMatchesForUnit(unit.id);
  // Price history (and a price-drop alert to agents with matching leads).
  if (!existing ? unit.price != null : existing.price !== unit.price) await (await import("@/lib/unit-public")).recordPriceChange(unit.id, existing?.price ?? null, unit.price, user.id).catch(() => {});
  revalidatePath("/inventory");
  redirect(`/inventory/units/${unit.id}`);
}

/** Manual status: only available / hold / off-market, and only when no deal holds the unit. */
export async function setUnitStatus(fd: FormData) {
  const user = await requireUser();
  const unit = await db.unit.findUnique({ where: { id: str(fd, "id") } });
  const status = str(fd, "status");
  if (!unit || !(await unitAllows(user, unit, "edit"))) return;
  if (unit.activeDealId || !["available", "hold", "offmarket"].includes(status)) return;
  await db.unit.update({ where: { id: unit.id }, data: { status, holdUntil: status === "hold" ? await holdUntilFromNow() : null } });
  if (status === "available") findMatchesForUnit(unit.id);
  await audit(user.id, "update", "unit", unit.id, `Unit ${unit.unitNo} set to ${status}`);
  revalidatePath(`/inventory/units/${unit.id}`);
}

export async function deleteUnit(fd: FormData) {
  const user = await requireUser();
  const unit = await db.unit.findUnique({ where: { id: str(fd, "id") }, include: { images: true, _count: { select: { deals: true } } } });
  if (!unit || !(await unitAllows(user, unit, "delete")) || unit._count.deals > 0) return;
  for (const img of unit.images) await deleteUpload(img.path);
  await db.unit.delete({ where: { id: unit.id } });
  await audit(user.id, "delete", "unit", unit.id, `Deleted unit ${unit.unitNo}`);
  redirect(unit.projectId ? `/inventory/projects/${unit.projectId}` : "/inventory");
}

// ─── Photos (units and projects) ─────────────────────────────

const MAX_PHOTOS = 12;
const photoFiles = (fd: FormData, field: string) => fd.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);

/** Saves uploaded photos after the existing ones (the first photo overall is the cover). */
async function addPhotos(files: File[], dir: string, existing: number, create: (path: string, sortOrder: number) => Promise<unknown>, max = MAX_PHOTOS): Promise<FormState> {
  if (!files.length) return { error: "Choose at least one photo." };
  if (existing + files.length > max) return { error: `Up to ${max} photos; there's room for ${Math.max(0, max - existing)} more.` };
  let order = existing;
  for (const file of files) {
    const res = await saveImage(file, dir, 20_000_000);
    if ("error" in res) return { error: res.error };
    await create(res.path, order++);
  }
  return { ok: true, message: `Uploaded ${files.length} photo(s).` };
}

/** Moves one photo to the front (cover) and renumbers the rest in their current order. */
async function makeCover(images: { id: string; sortOrder: number }[], coverId: string, update: (id: string, sortOrder: number) => Promise<unknown>) {
  const ordered = [...images].sort((a, b) => a.sortOrder - b.sortOrder);
  const next = [...ordered.filter((i) => i.id === coverId), ...ordered.filter((i) => i.id !== coverId)];
  for (const [i, img] of next.entries()) if (img.sortOrder !== i) await update(img.id, i);
}

export async function uploadUnitImages(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const unit = await db.unit.findUnique({ where: { id: str(fd, "unitId") }, include: { _count: { select: { images: true } } } });
  if (!unit || !(await unitAllows(user, unit, "edit"))) return { error: "You can't edit this unit." };
  const res = await addPhotos(photoFiles(fd, "images"), `units/${unit.id}`, unit._count.images, (path, sortOrder) => db.unitImage.create({ data: { unitId: unit.id, path, sortOrder } }));
  revalidatePath(`/inventory/units/${unit.id}`);
  return res;
}

export async function setUnitCover(fd: FormData) {
  const user = await requireUser();
  const img = await db.unitImage.findUnique({ where: { id: str(fd, "id") }, include: { unit: { include: { images: true } } } });
  if (!img || !(await unitAllows(user, img.unit, "edit"))) return;
  await makeCover(img.unit.images, img.id, (id, sortOrder) => db.unitImage.update({ where: { id }, data: { sortOrder } }));
  revalidatePath(`/inventory/units/${img.unitId}`);
}

export async function uploadProjectImages(_: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("inventory.projects", "edit");
  const project = await db.project.findUnique({ where: { id: str(fd, "projectId") }, include: { _count: { select: { images: true } } } });
  if (!project) return { error: "Project not found." };
  const res = await addPhotos(photoFiles(fd, "images"), `projects/${project.id}`, project._count.images, (path, sortOrder) => db.projectImage.create({ data: { projectId: project.id, path, sortOrder } }));
  revalidatePath(`/inventory/projects/${project.id}`);
  revalidatePath("/inventory");
  return res;
}

export async function setProjectCover(fd: FormData) {
  await requirePermission("inventory.projects", "edit");
  const img = await db.projectImage.findUnique({ where: { id: str(fd, "id") }, include: { project: { include: { images: true } } } });
  if (!img) return;
  await makeCover(img.project.images, img.id, (id, sortOrder) => db.projectImage.update({ where: { id }, data: { sortOrder } }));
  revalidatePath(`/inventory/projects/${img.projectId}`);
}

export async function deleteProjectImage(fd: FormData) {
  await requirePermission("inventory.projects", "edit");
  const img = await db.projectImage.findUnique({ where: { id: str(fd, "id") } });
  if (!img) return;
  await deleteUpload(img.path);
  await db.projectImage.delete({ where: { id: img.id } });
  revalidatePath(`/inventory/projects/${img.projectId}`);
}

export async function deleteUnitImage(fd: FormData) {
  const user = await requireUser();
  const img = await db.unitImage.findUnique({ where: { id: str(fd, "id") }, include: { unit: true } });
  if (!img || !(await unitAllows(user, img.unit, "edit"))) return;
  await deleteUpload(img.path);
  await db.unitImage.delete({ where: { id: img.id } });
  revalidatePath(`/inventory/units/${img.unitId}`);
}

// ─── Deal ↔ unit ─────────────────────────────────────────────

export async function linkUnitToDeal(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals", "edit");
  const dealScope = await scopeWhere(user, "crm.deals", "edit");
  const deal = dealScope ? await db.deal.findFirst({ where: { id: str(fd, "dealId"), ...dealScope } }) : null;
  if (!deal) return { error: "You can't edit this deal." };

  const visible = await unitWhere(user, "view");
  const unit = visible ? await db.unit.findFirst({ where: { id: str(fd, "unitId"), ...visible }, include: { project: true, block: true } }) : null;
  if (!unit) return { error: "Choose a unit." };
  const error = await attachUnitToDeal(deal, unit, user.id);
  if (error) return { error };
  revalidatePath(`/crm/deals/${deal.id}`);
  return { ok: true };
}

export async function unlinkUnitFromDeal(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  const dealScope = await scopeWhere(user, "crm.deals", "edit");
  const deal = dealScope ? await db.deal.findFirst({ where: { id: str(fd, "dealId"), ...dealScope } }) : null;
  if (!deal) return;
  const unitId = str(fd, "unitId");
  const link = await db.dealUnit.findUnique({ where: { dealId_unitId: { dealId: deal.id, unitId } }, include: { unit: true } });
  if (!link) return;
  await db.dealUnit.delete({ where: { dealId_unitId: { dealId: deal.id, unitId } } });
  await releaseUnit(unitId, deal.id);
  await logSystem({ dealId: deal.id }, `Unlinked unit ${link.unit.unitNo}`, user.id);
  revalidatePath(`/crm/deals/${deal.id}`);
}

// ---------- Demo projects (Super Admin): load / remove a set of sample projects to see the project pages ----------

export async function toggleDemoProjects(fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return;
  const { loadDemoProjects, removeDemoProjects } = await import("@/lib/demo-projects");
  const res = fd.get("op") === "remove" ? await removeDemoProjects() : await loadDemoProjects();
  if ("ok" in res) await audit(user.id, fd.get("op") === "remove" ? "delete" : "create", "project", "demo", `${fd.get("op") === "remove" ? "Removed" : "Loaded"} ${res.projects} demo projects`);
  revalidatePath("/inventory", "layout");
}


/** Inventory → "need an update": the agent confirms in one click that their stale listings are still available. */
export async function confirmStillAvailable() {
  const user = await requireUser();
  const r = await db.unit.updateMany({ where: { ownerId: user.id, status: "available", updatedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } }, data: { staleAskedAt: null } });
  await audit(user.id, "update", "unit", null, `Confirmed ${r.count} listing(s) still available`);
  revalidatePath("/inventory", "layout");
}
