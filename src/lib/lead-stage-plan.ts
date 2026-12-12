// The suggested lead stage order (Dec 2026): one clear sequence from new to closed, similar stages merged, Broker
// added, On Hold free for anyone (with remarks) and a separate "Not Contacted" stage that only automations set.
// Settings → CRM shows the plan with lead counts; "Apply" makes it so. Nothing is deleted: merged stages are
// switched off after their leads move, and saved automations / filters are pointed at the new stage.
import { db } from "./db";
import { forget } from "./memo";

type Want = {
  name: string; kind: "open" | "converted" | "junk"; color: string; systemKey?: "new" | "onhold" | "hold";
  /** Normalised names of existing stages that become this one (the first found is kept, the rest merge into it). */
  match: string[]; optional?: boolean; why: string;
};

export const STAGE_PLAN: Want[] = [
  { name: "New Request", kind: "open", color: "yellow", systemKey: "new", match: ["newrequest", "new", "newlead"], why: "Every new lead starts here." },
  { name: "Not Contacted", kind: "open", color: "orange", systemKey: "onhold", match: ["notcontacted", "uncontacted"], why: "Set only by automations, when nobody called a new lead in time." },
  { name: "Not Answered", kind: "open", color: "blue", match: ["notanswered", "noanswer", "busy", "notansweredbusy", "unanswered"], why: "Called, no answer or busy." },
  { name: "In Progress", kind: "open", color: "green", match: ["inprogress", "contacted", "working"], why: "Talking to the client." },
  { name: "Follow-up Cycle", kind: "open", color: "cyan", match: ["followupcycle", "followup", "followups"], optional: true, why: "Interested, needs regular follow-ups." },
  { name: "Appointment", kind: "open", color: "sky", match: ["appointment", "meeting", "meetingscheduled"], optional: true, why: "Meeting booked." },
  { name: "Site Visit", kind: "open", color: "teal", match: ["sitevisit", "visit", "sitevisitdone"], why: "Visited or visiting the site." },
  { name: "Finalizing", kind: "open", color: "gold", match: ["finalizing", "finalising", "negotiation", "token"], why: "Agreeing the deal." },
  { name: "Complete lead", kind: "converted", color: "lime", match: ["completelead", "complete", "converted", "won"], why: "Converted to a deal (set by Convert)." },
  { name: "On Hold", kind: "open", color: "slate", systemKey: "hold", match: ["onhold", "hold", "paused"], why: "Paused for now. Anyone can choose it; remarks are required." },
  { name: "Broker", kind: "junk", color: "violet", match: ["broker", "agent", "dealer"], why: "The contact is a broker, not a client." },
  { name: "Not Interested", kind: "junk", color: "red", match: ["notinterested", "notvalid", "junklead", "junk", "invalid", "donotcall", "dnc", "wrongnumber", "spam"], why: "Closed: not interested, not valid or junk (merged)." },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export type StagePlan = {
  rows: { name: string; why: string; kind: string; existing: { id: string; name: string; leads: number }[]; isNew: boolean }[];
  extras: { id: string; name: string; kind: string; leads: number }[];
  moves: number;
  applied: boolean;
};

async function load() {
  const stages = await db.leadStatus.findMany({ include: { _count: { select: { leads: true } } }, orderBy: { sortOrder: "asc" } });
  const used = new Set<string>();
  const rows = STAGE_PLAN.map((w) => {
    const hits = stages.filter((s) => !used.has(s.id) && (
      w.systemKey === "new" ? s.systemKey === "new" || w.match.includes(norm(s.name))
      // Only a stage already called "Not Contacted" is reused; the old automatic On-hold becomes the free On Hold.
      : w.systemKey === "onhold" ? w.match.includes(norm(s.name))
      : w.systemKey === "hold" ? s.systemKey === "onhold" || s.systemKey === "hold" || w.match.includes(norm(s.name))
      : s.systemKey !== "new" && w.match.includes(norm(s.name))
    ));
    // The stage that is kept comes first: the system one, else the one already named right, else the biggest.
    const rank = (s: (typeof stages)[number]) => (w.systemKey && s.systemKey === (w.systemKey === "hold" ? "onhold" : w.systemKey) ? 0 : norm(s.name) === norm(w.name) ? 1 : 2);
    hits.sort((x, y) => rank(x) - rank(y) || y._count.leads - x._count.leads);
    // Complete lead also takes any other converted stage.
    const pick = w.kind === "converted" ? [...hits, ...stages.filter((s) => s.kind === "converted" && !hits.includes(s) && !used.has(s.id))] : hits;
    pick.forEach((s) => used.add(s.id));
    return { want: w, hits: pick };
  });
  const extras = stages.filter((s) => !used.has(s.id) && s.active);
  return { stages, rows, extras };
}

/** The plan with lead counts, for Settings → CRM. */
export async function stagePlan(): Promise<StagePlan> {
  const { rows, extras, stages } = await load();
  const moves = rows.reduce((n, r) => n + r.hits.slice(1).reduce((a, s) => a + s._count.leads, 0), 0);
  // Already applied: same names in the same order, nothing left to merge.
  const active = stages.filter((s) => s.active).map((s) => s.name);
  const target = rows.filter((r) => r.hits.length || !r.want.optional).map((r) => r.want.name);
  const applied = moves === 0 && target.every((n, i) => active[i] === n);
  return {
    rows: rows.filter((r) => r.hits.length || !r.want.optional).map((r) => ({ name: r.want.name, why: r.want.why, kind: r.want.kind, existing: r.hits.map((s) => ({ id: s.id, name: s.name, leads: s._count.leads })), isNew: !r.hits.length })),
    extras: extras.map((s) => ({ id: s.id, name: s.name, kind: s.kind, leads: s._count.leads })),
    moves, applied,
  };
}

/** Swaps merged stage ids for the kept one inside saved JSON (automations, rules, saved filters). */
function remap(text: string, map: Map<string, string>) {
  let out = text;
  for (const [from, to] of map) out = out.split(from).join(to);
  return out;
}

/** Applies the plan. Returns a short summary. */
export async function applyStagePlan() {
  const { rows, extras } = await load();
  const merged = new Map<string, string>();
  let order = 0, moved = 0, created = 0;
  const openExtras = extras.filter((e) => e.kind === "open"), junkExtras = extras.filter((e) => e.kind !== "open");
  // Nobody else may hold the system keys while they are handed out.
  await db.leadStatus.updateMany({ where: { systemKey: { in: ["onhold", "hold"] } }, data: { systemKey: null } });
  for (const { want, hits } of rows) {
    if (!hits.length && want.optional) continue;
    let keepId: string;
    if (hits.length) {
      keepId = hits[0]!.id;
      await db.leadStatus.update({ where: { id: keepId }, data: { name: want.name, kind: want.kind, color: want.color, sortOrder: order++, active: true, systemKey: want.systemKey ?? (hits[0]!.systemKey === "new" ? "new" : null) } });
      for (const s of hits.slice(1)) {
        moved += (await db.lead.updateMany({ where: { statusId: s.id }, data: { statusId: keepId } })).count;
        // The name must stay unique: the switched-off stage keeps its old name with a note.
        await db.leadStatus.update({ where: { id: s.id }, data: { active: false, systemKey: null, sortOrder: 900 + order, name: `${s.name} (merged into ${want.name})`.slice(0, 180) } });
        merged.set(s.id, keepId);
      }
    } else {
      const clash = await db.leadStatus.findUnique({ where: { name: want.name } });
      if (clash) await db.leadStatus.update({ where: { id: clash.id }, data: { name: `${clash.name} (old)` } });
      keepId = (await db.leadStatus.create({ data: { name: want.name, kind: want.kind, color: want.color, sortOrder: order++, systemKey: want.systemKey ?? null } })).id;
      created++;
    }
    // Other open stages the company added sit just before Finalizing; other closed ones go at the end.
    if (want.name === "Site Visit") for (const e of openExtras) await db.leadStatus.update({ where: { id: e.id }, data: { sortOrder: order++ } });
  }
  for (const e of junkExtras) await db.leadStatus.update({ where: { id: e.id }, data: { sortOrder: order++ } });
  if (merged.size) {
    for (const r of await db.leadRule.findMany()) {
      const conditions = remap(r.conditions, merged), actions = remap(r.actions, merged);
      if (conditions !== r.conditions || actions !== r.actions) await db.leadRule.update({ where: { id: r.id }, data: { conditions, actions } });
    }
    for (const a of await db.automation.findMany()) { const config = remap(a.config, merged); if (config !== a.config) await db.automation.update({ where: { id: a.id }, data: { config } }); }
    for (const f of await db.savedFilter.findMany({ where: { module: { contains: "lead" } } })) { const query = remap(f.query, merged); if (query !== f.query) await db.savedFilter.update({ where: { id: f.id }, data: { query } }); }
  }
  forget("leadStatus:system");
  return { moved, created, merged: merged.size };
}

/**
 * Splits the old automatic "On-hold" (Dec 2026): the automations get their own new stage "Not Contacted", and the
 * old stage becomes a free "On Hold" anyone can choose (with remarks). Leads in it that were never contacted (no
 * call, meeting or visit done) move to Not Contacted, as the rules put them there; the rest stay On Hold.
 * Runs at start-up; does nothing once a free On Hold exists. Returns how many leads moved, or -1 when nothing to do.
 */
export async function splitOnHold() {
  const [auto, free] = await Promise.all([
    db.leadStatus.findFirst({ where: { systemKey: "onhold" } }),
    db.leadStatus.findFirst({ where: { systemKey: "hold" } }),
  ]);
  if (!auto || free) return -1;
  // Already called "Not Contacted": it is the automation stage; only a free On Hold is missing.
  if (["notcontacted", "uncontacted"].includes(norm(auto.name))) {
    const clash = await db.leadStatus.findUnique({ where: { name: "On Hold" } });
    if (clash) await db.leadStatus.update({ where: { id: clash.id }, data: { systemKey: "hold", active: true, kind: "open" } });
    else await db.leadStatus.create({ data: { name: "On Hold", kind: "open", color: "slate", sortOrder: auto.sortOrder + 1, systemKey: "hold" } });
    forget("leadStatus:system");
    return 0;
  }
  // Make room right after the old stage, then hand the automation key to the new stage.
  await db.leadStatus.updateMany({ where: { sortOrder: { gt: auto.sortOrder } }, data: { sortOrder: { increment: 1 } } });
  await db.leadStatus.update({ where: { id: auto.id }, data: { systemKey: "hold", name: auto.name === "On-hold" || norm(auto.name) === "onhold" ? "On Hold" : auto.name } });
  const clash = await db.leadStatus.findUnique({ where: { name: "Not Contacted" } });
  const target = clash
    ? await db.leadStatus.update({ where: { id: clash.id }, data: { systemKey: "onhold", active: true, kind: "open" } })
    : await db.leadStatus.create({ data: { name: "Not Contacted", kind: "open", color: "orange", sortOrder: auto.sortOrder + 1, systemKey: "onhold" } });
  const never = await db.lead.findMany({ where: { statusId: auto.id, activities: { none: { doneAt: { not: null }, type: { in: ["call", "meeting", "visit", "whatsapp"] } } } }, select: { id: true } });
  let moved = 0;
  for (let i = 0; i < never.length; i += 500) moved += (await db.lead.updateMany({ where: { id: { in: never.slice(i, i + 500).map((l) => l.id) } }, data: { statusId: target.id } })).count;
  // Automations and saved filters that pointed at the old automatic stage now point at Not Contacted.
  const map = new Map([[auto.id, target.id]]);
  for (const r of await db.leadRule.findMany()) {
    const conditions = remap(r.conditions, map), actions = remap(r.actions, map);
    if (conditions !== r.conditions || actions !== r.actions) await db.leadRule.update({ where: { id: r.id }, data: { conditions, actions } });
  }
  for (const a of await db.automation.findMany()) { const config = remap(a.config, map); if (config !== a.config) await db.automation.update({ where: { id: a.id }, data: { config } }); }
  forget("leadStatus:system");
  return moved;
}
