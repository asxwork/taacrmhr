import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { deviceLabel, perfSettings } from "@/lib/perf-log";

type Item = { kind?: string; path?: string; ms?: number; ttfb?: number | null; net?: string | null; rtt?: number | null; down?: number | null; at?: number };

/** Timings sent by each browser in small batches (speed log). Never fails loudly. */
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.viewAs) return new Response(null, { status: 204 });
    const s = await perfSettings();
    if (s.record === "off") return new Response(null, { status: 204 });
    const body = (await req.json().catch(() => null)) as { items?: Item[] } | null;
    const device = deviceLabel(req.headers.get("user-agent"));
    const now = Date.now();
    const rows = (body?.items ?? []).slice(0, 60).filter((i) => ["load", "nav", "action", "api"].includes(String(i.kind)) && typeof i.ms === "number" && i.ms >= 0 && i.ms < 600_000 && typeof i.path === "string")
      .filter((i) => s.record === "all" || i.ms! >= s.slowMs)
      .map((i) => ({
        userId: user.id, kind: String(i.kind), path: String(i.path).split("?")[0]!.slice(0, 300), ms: Math.round(i.ms!),
        ttfb: typeof i.ttfb === "number" && i.ttfb >= 0 ? Math.round(i.ttfb) : null,
        net: typeof i.net === "string" ? i.net.slice(0, 20) : null, rtt: typeof i.rtt === "number" ? Math.round(i.rtt) : null,
        down: typeof i.down === "number" ? i.down : null, device,
        at: typeof i.at === "number" && i.at > now - 7 * 86_400_000 && i.at <= now + 60_000 ? new Date(i.at) : new Date(),
      }));
    if (rows.length) await db.perfEvent.createMany({ data: rows });
  } catch { /* the speed log must never break anything */ }
  return new Response(null, { status: 204 });
}
