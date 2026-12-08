import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

/** The bell's pop-up panel: the newest notifications (GET), or mark them all read (POST). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ signedOut: true }, { status: 401 });
  const items = await db.notification.findMany({
    where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 15,
    select: { id: true, title: true, body: true, createdAt: true, readAt: true, priority: true, category: true },
  });
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ signedOut: true }, { status: 401 });
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  return Response.json({ ok: true });
}
