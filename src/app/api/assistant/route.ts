import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { askAssistant, type Turn } from "@/lib/assistant/engine";
import { sameOrigin } from "@/lib/assistant/same-origin";

export const maxDuration = 120;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const off = await disabledFeatures();
  if (off.has("app-ai")) return NextResponse.json({ error: "The assistant is switched off." }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { history?: Turn[]; actions?: boolean } | null;
  if (!body || !Array.isArray(body.history)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const res = await askAssistant(user, body.history.slice(-30), { actions: !!body.actions && !off.has("ai-agent-actions") });
    return NextResponse.json(res);
  } catch (e) {
    console.error("Assistant failed", e);
    return NextResponse.json({ error: "The assistant couldn't answer just now. Try again in a minute." }, { status: 500 });
  }
}
