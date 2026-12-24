"use server";
import { isHrAdmin } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { applyRiFile, parseRiFile } from "@/lib/ri-sync";
import type { FormState } from "@/lib/utils";

export async function importResourceInn(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isHrAdmin(user)) return { error: "Only HR admins can import from ResourceInn." };
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the ResourceInn file." };
  const f = parseRiFile(await file.text());
  if (!f) return { error: "That isn't a ResourceInn attendance file." };
  const on = (k: string) => fd.get(k) === "on";
  const r = await applyRiFile(f, { punches: on("punches"), shifts: on("shifts"), sundayOff: on("sundayOff"), holidays: on("holidays"), leaves: on("leaves") }, user.id);
  revalidatePath("/hr/attendance");
  return { ok: true, message: `Done: ${r.punches} punches added${r.punchKinds ? ` (${r.punchKinds} given In/Out)` : ""}, ${r.moved} people moved to their ResourceInn shift${r.shiftsMade ? ` (${r.shiftsMade} new shift(s))` : ""}, ${r.joined} joining date(s) set to ResourceInn's, ${r.exempt} not scheduled in ResourceInn made attendance exempt, ${r.sundays} shift(s) now Sunday off, ${r.roster} schedule day(s) added, ${r.cleared} conflicting schedule day(s) cleared, ${r.holidays} holiday(s), ${r.leaves} leave day(s).${r.unmatched.length ? ` Not found in AMS: ${r.unmatched.join(", ")}.` : ""}` };
}
