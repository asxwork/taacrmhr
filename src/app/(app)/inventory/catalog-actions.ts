"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { str, type FormState } from "@/lib/utils";
import { deleteUpload, saveImage } from "@/lib/files";
import { AREA_KINDS } from "@/lib/inventory-shared";

async function editor() {
  const user = await requireUser();
  return user.isSuperAdmin || can(user, "inventory.projects", "edit") || can(user, "inventory.projects", "create") ? user : null;
}
const opt = (fd: FormData, k: string, max = 200) => str(fd, k).slice(0, max) || null;

/** Add / edit a developer. Renaming updates the projects that use the old name. */
export async function saveDeveloper(_: FormState, fd: FormData): Promise<FormState> {
  const user = await editor();
  if (!user) return { error: "Not allowed." };
  const id = str(fd, "id");
  const name = str(fd, "name").slice(0, 120);
  if (!name) return { error: "Developer name is required." };
  const clash = await db.developer.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: `“${name}” already exists.` };
  const website = opt(fd, "website");
  const data: { name: string; contactName: string | null; phone: string | null; email: string | null; website: string | null; notes: string | null; city: string | null; since: string | null; logo?: string } = {
    name, contactName: opt(fd, "contactName"), phone: opt(fd, "phone", 40), email: opt(fd, "email"), website: website && !/^https?:\/\//.test(website) ? `https://${website}` : website, notes: opt(fd, "notes", 2000),
    city: opt(fd, "city", 60), since: opt(fd, "since", 20),
  };
  const old = id ? await db.developer.findUnique({ where: { id } }) : null;
  const logo = fd.get("logo");
  if (logo instanceof File && logo.size > 0) {
    const res = await saveImage(logo, "developers", 3_000_000);
    if ("error" in res) return { error: res.error };
    data.logo = res.path;
    if (old?.logo) await deleteUpload(old.logo);
  }
  const d = old ? await db.developer.update({ where: { id: old.id }, data }) : await db.developer.create({ data });
  if (old && old.name !== name) await db.project.updateMany({ where: { developer: old.name }, data: { developer: name } });
  await audit(user.id, old ? "update" : "create", "developer", d.id, `Developer ${name}`);
  revalidatePath("/inventory", "layout");
  redirect(`/inventory/developers/${d.id}`);
}

export async function deleteDeveloper(fd: FormData) {
  const user = await editor();
  if (!user) return;
  const d = await db.developer.findUnique({ where: { id: str(fd, "id") } });
  if (!d || (await db.project.count({ where: { developer: d.name } }))) return;
  await db.developer.delete({ where: { id: d.id } });
  await audit(user.id, "delete", "developer", d.id, `Deleted developer ${d.name}`);
  revalidatePath("/inventory", "layout");
  redirect("/inventory?tab=developers");
}

/** Add / edit an area. Renaming updates projects (location) and listings (area) that use the old name. */
export async function saveArea(_: FormState, fd: FormData): Promise<FormState> {
  const user = await editor();
  if (!user) return { error: "Not allowed." };
  const id = str(fd, "id");
  const name = str(fd, "name").slice(0, 80);
  if (!name) return { error: "Area name is required." };
  const clash = await db.inventoryArea.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: `“${name}” already exists.` };
  const old = id ? await db.inventoryArea.findUnique({ where: { id } }) : null;
  const parent = opt(fd, "parent", 80);
  const mapUrl = opt(fd, "mapUrl", 500);
  const tags = str(fd, "tags").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 12).join(", ") || null;
  const kind = str(fd, "kind");
  const data: { name: string; city: string; notes: string | null; parent: string | null; mapUrl: string | null; landmarks: string | null; tags: string | null; kind: string | null; photo?: string | null } = {
    name, kind: (AREA_KINDS as readonly string[]).includes(kind) ? kind : null, city: str(fd, "city").slice(0, 60) || "Karachi", notes: opt(fd, "notes", 4000),
    parent: parent && parent !== name ? parent : null,
    mapUrl: mapUrl && /^https?:\/\//.test(mapUrl) ? mapUrl : mapUrl ? `https://${mapUrl}` : null,
    landmarks: opt(fd, "landmarks", 4000), tags,
  };
  const photo = fd.get("photo");
  if (photo instanceof File && photo.size > 0) {
    const res = await saveImage(photo, "areas", 8_000_000);
    if ("error" in res) return { error: res.error };
    data.photo = res.path;
    if (old?.photo) await deleteUpload(old.photo);
  }
  const a = old ? await db.inventoryArea.update({ where: { id: old.id }, data }) : await db.inventoryArea.create({ data });
  if (old && old.name !== name) {
    await db.project.updateMany({ where: { location: old.name }, data: { location: name } });
    await db.unit.updateMany({ where: { area: old.name }, data: { area: name } });
    await db.inventoryArea.updateMany({ where: { parent: old.name }, data: { parent: name } });
  }
  await audit(user.id, old ? "update" : "create", "area", a.id, `Area ${name}`);
  revalidatePath("/inventory", "layout");
  redirect(`/inventory/areas/${a.id}`);
}

export async function deleteArea(fd: FormData) {
  const user = await editor();
  if (!user) return;
  const a = await db.inventoryArea.findUnique({ where: { id: str(fd, "id") } });
  if (!a || (await db.project.count({ where: { location: a.name } })) || (await db.unit.count({ where: { area: a.name } }))) return;
  await db.inventoryArea.delete({ where: { id: a.id } });
  await audit(user.id, "delete", "area", a.id, `Deleted area ${a.name}`);
  revalidatePath("/inventory", "layout");
  redirect("/inventory?tab=areas");
}
