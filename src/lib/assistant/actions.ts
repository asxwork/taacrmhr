// Agent mode: the assistant only PROPOSES a change; the person sees exactly what will happen and presses Confirm.
// A proposal is signed (HMAC with AUTH_SECRET) for that person, that tool and that input, and expires in 15 minutes,
// so it can't be altered, replayed by someone else, or made up by text in a lead. On Confirm the change goes
// through the same checks as the normal pages (permissions, lead scope, field rules).
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "../db";
import { can } from "../permissions";
import { audit } from "../audit";
import { disabledFeatures } from "../features";
import type { SessionUser } from "../auth";

type Proposal = { u: string; tool: string; input: Record<string, unknown>; exp: number };
const secret = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "ams-dev";
const sign = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");

export function makeProposal(user: SessionUser, tool: string, input: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify({ u: user.id, tool, input, exp: Date.now() + 15 * 60_000 } satisfies Proposal)).toString("base64url");
  return `${body}.${sign(body)}`;
}

function readProposal(user: SessionUser, token: string): Proposal | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Proposal;
    return p.u === user.id && p.exp > Date.now() ? p : null;
  } catch { return null; }
}

const S = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

/** Do a confirmed proposal. Returns what happened in plain words. */
export async function confirmProposal(user: SessionUser, token: string): Promise<{ ok?: string; error?: string; link?: string }> {
  const off = await disabledFeatures();
  if (off.has("app-ai") || off.has("ai-agent-actions")) return { error: "Assistant actions are switched off." };
  const p = readProposal(user, token);
  if (!p) return { error: "This action has expired or isn't yours. Ask again." };
  const i = p.input;
  switch (p.tool) {
    case "add_lead": {
      if (!can(user, "crm.leads", "create")) return { error: "You can't add leads." };
      const { saveLead } = await import("@/app/(app)/crm/leads/actions");
      try {
        const r = await saveLead({}, fd({ name: S(i.name, 120), phone: S(i.phone, 30), notes: S(i.notes, 2000), source: "" }));
        if (r?.error) return { error: r.error };
        // A lead with this phone already exists: never saved twice from here.
        if ((r as { confirm?: string })?.confirm) return { error: `${(r as { confirm: string }).confirm.replace(/ Tick to save anyway\.?/, "")} Open Leads → New lead if it really is a new client.` };
      } catch (e) {
        // saveLead ends with redirect() to the new lead: that is success.
        const digest = (e as { digest?: string })?.digest ?? "";
        if (!digest.startsWith("NEXT_REDIRECT")) throw e;
        const to = digest.split(";")[2];
        await audit(user.id, "create", "lead", null, `AMS Assistant: added lead ${S(i.name, 80)}`).catch(() => {});
        return { ok: `Lead ${S(i.name, 80)} added.`, link: to };
      }
      return { ok: `Lead ${S(i.name, 80)} added.` };
    }
    case "add_followup":
    case "add_note": {
      if (!can(user, "crm.activities", "create")) return { error: "You can't add activities." };
      const { createActivity } = await import("../activity-ops");
      const leadId = S(i.leadId, 40);
      const r = p.tool === "add_note"
        ? await createActivity(user, fd({ leadId, type: "note", body: S(i.text, 2000) }))
        : await createActivity(user, fd({ leadId, type: S(i.type, 10) || "task", subject: S(i.subject, 180), dueAt: S(i.dueAt, 16) }));
      if (r?.error) return { error: r.error };
      await audit(user.id, "create", "activity", leadId, `AMS Assistant: ${p.tool === "add_note" ? "note" : "follow-up"} on a lead`).catch(() => {});
      return { ok: p.tool === "add_note" ? "Note added." : "Follow-up added.", link: `/crm/leads/${leadId}` };
    }
    case "change_lead_status": {
      if (!can(user, "crm.leads", "edit")) return { error: "You can't change leads." };
      const st = await db.leadStatus.findFirst({ where: { active: true, name: { contains: S(i.status, 60) } }, select: { id: true, name: true } });
      if (!st) return { error: "That status doesn't exist." };
      const { applyLeadStatus } = await import("../lead-ops");
      const leadId = S(i.leadId, 40);
      const r = await applyLeadStatus(user, leadId, st.id, S(i.note, 500));
      if (r?.error) return { error: r.error };
      return { ok: `Moved to ${st.name}.`, link: `/crm/leads/${leadId}` };
    }
  }
  return { error: "Unknown action." };
}
