import { redirect } from "next/navigation";

/** The "Agent report" picker on Calls → Reports posts here (GET form) and lands on that agent's report. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const agent = sp.get("agent");
  const q = new URLSearchParams({ ...(sp.get("from") ? { from: sp.get("from")! } : {}), ...(sp.get("to") ? { to: sp.get("to")! } : {}) });
  redirect(agent && /^[\w-]+$/.test(agent) ? `/calls/reports/agent/${agent}?${q}` : "/calls/reports");
}
