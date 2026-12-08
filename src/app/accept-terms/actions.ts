"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { termsSettings } from "@/lib/terms";
import { str, type FormState } from "@/lib/utils";

export async function acceptTerms(_: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (fd.get("agree") !== "on") return { error: "Tick the box to say you have read and accept the terms." };
  const t = await termsSettings();
  if (Number(str(fd, "version")) !== t.version) return { error: "The terms were just updated. Please read them again." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || h.get("x-real-ip") || null;
  await db.user.update({ where: { id: user.id }, data: { termsVersion: t.version, termsAcceptedAt: new Date(), termsIp: ip } });
  await audit(user.id, "update", "user", user.id, `Accepted the company terms (version ${t.version})`);
  redirect("/home");
}
