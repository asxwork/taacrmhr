import { checkKey, finishSync, recordFailure, syncBatch, type ZListing } from "@/lib/zameen";
import { disabledFeatures } from "@/lib/features";

// The "Send to AMS" bookmark posts here from the Zameen page (another site), as plain text so the browser sends it
// without a pre-check; the sync key decides who it is. Only Zameen pages may read the answer.
const ORIGINS = /^https:\/\/(www\.)?zameen\.com$/;
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ORIGINS.test(o) ? o : "https://www.zameen.com", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", Vary: "Origin" };
};
const json = (req: Request, body: unknown, status = 200) => Response.json(body, { status, headers: cors(req) });

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

export async function POST(req: Request) {
  if ((await disabledFeatures()).has("inv-zameen")) return json(req, { error: "Zameen sync is switched off in AMS." }, 403);
  const text = await req.text();
  if (text.length > 5_000_000) return json(req, { error: "Too much at once." }, 413);
  let body: { key?: string; status?: boolean; failed?: boolean; reason?: string; listings?: ZListing[]; done?: boolean; full?: boolean; purpose?: string; seen?: string[]; totals?: { added: number; updated: number } };
  try { body = JSON.parse(text); } catch { return json(req, { error: "Not readable." }, 400); }
  const cfg = await checkKey(String(body.key ?? ""));
  if (!cfg) return json(req, { error: "Not allowed: this sync key is old or wrong." }, 401);
  // The extension asks first whether another computer already synced today.
  if (body.status) return json(req, { ok: true, lastSale: cfg.lastByPurpose?.sale ?? null, lastRent: cfg.lastByPurpose?.rent ?? null });
  if (body.failed) { await recordFailure(cfg, String(body.reason ?? "Unknown problem")); return json(req, { ok: true }); }
  if (body.done) {
    const seen = Array.isArray(body.seen) ? body.seen.map(String).slice(0, 20_000) : [];
    const gone = body.full ? await finishSync(cfg, seen, body.purpose === "rent" ? "rent" : body.purpose === "sale" ? "sale" : null, body.totals ?? { added: 0, updated: 0 }) : 0;
    return json(req, { ok: true, gone });
  }
  if (!Array.isArray(body.listings)) return json(req, { error: "No listings." }, 400);
  return json(req, { ok: true, ...(await syncBatch(cfg, body.listings)) });
}
