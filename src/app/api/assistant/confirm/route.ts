import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { confirmProposal } from "@/lib/assistant/actions";
import { sameOrigin } from "@/lib/assistant/same-origin";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  if (!body?.token || typeof body.token !== "string" || body.token.length > 8000) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try { return NextResponse.json(await confirmProposal(user, body.token)); }
  catch (e) { console.error("Assistant action failed", e); return NextResponse.json({ error: "That didn't save. Try it from the page." }, { status: 500 }); }
}
