import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { sameOrigin } from "@/lib/assistant/same-origin";
import { recordLeak } from "@/lib/leak-guard";

/** Copy / print on lead pages and the leads list (sent by LeakWatch). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const b = (await req.json().catch(() => null)) as { kind?: string; leadId?: string; detail?: string } | null;
  if (!b || (b.kind !== "copy" && b.kind !== "print")) return new NextResponse(null, { status: 400 });
  await recordLeak(user, b.kind, typeof b.leadId === "string" ? b.leadId.slice(0, 40) : null, typeof b.detail === "string" ? b.detail.slice(0, 120) : undefined);
  return new NextResponse(null, { status: 204 });
}
