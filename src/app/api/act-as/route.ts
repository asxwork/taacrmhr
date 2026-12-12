import { redirectTo } from "@/lib/redirect";
import { cookies } from "next/headers";
import { ACT_AS_COOKIE, VIEW_AS_COOKIE, getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

/**
 * Super Admin "Act as": /api/act-as?user=<id> starts (full access, 2 hours max), /api/act-as?exit=1 ends.
 * Unlike View as, changes are saved — as that user — and every audit entry names the real Super Admin.
 * Another Super Admin can't be acted as.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const me = await getCurrentUser();
  if (url.searchParams.has("exit")) {
    if (me?.viewAs?.edit) await audit(me.viewAs.realId, "act_as", "user", me.id, `Stopped acting as ${me.name}`);
    jar.delete(ACT_AS_COOKIE);
    return redirectTo("/settings/users");
  }
  const real = me?.viewAs ? await db.user.findUnique({ where: { id: me.viewAs.realId } }) : me;
  if (!real?.isSuperAdmin) return new Response("Not found", { status: 404 });
  const target = await db.user.findUnique({ where: { id: url.searchParams.get("user") ?? "" } });
  if (!target || !target.active || target.id === real.id || target.isSuperAdmin) return redirectTo("/settings/users");
  jar.delete(VIEW_AS_COOKIE);
  jar.set(ACT_AS_COOKIE, target.id, { httpOnly: true, sameSite: "lax", secure: url.protocol === "https:", path: "/", maxAge: 2 * 3600 });
  await audit(real.id, "act_as", "user", target.id, `Started acting as ${target.name} (full access)`);
  return redirectTo("/home");
}
