"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser, type SessionUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { parseAmount, phoneKey } from "@/lib/crm-shared";
import { isPickableOutcome, outcome, applyCallOrder, convertToLead, importNumbers, isCallSupervisor, isCsrAgent, makeBatches, makeSecondRound, makeSecondRoundForBatch, parseNumbers, recordOutcome, type Outcome } from "@/lib/calls";
import { linkRecording } from "@/lib/softphone";
import { str, type FormState } from "@/lib/utils";

/** Campaigns, numbers and batches: supervisors (calls with company-wide create rights) and Super Admins. */
const manager = (u: SessionUser) => isCallSupervisor(u);
/** "uae,  Investors ,uae" → "uae, Investors" (no repeats, at most 12 tags of 30 letters). */
const cleanTags = (t: string) => [...new Map(t.split(",").map((x) => x.trim().slice(0, 30)).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()].slice(0, 12).join(", ") || null;
const refresh = () => ["/calls", "/calls/campaigns", "/calls/wallboard", "/calls/callbacks"].forEach((p) => revalidatePath(p));

export async function saveCampaign(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can manage campaigns." };
  const name = str(fd, "name").slice(0, 120);
  if (!name) return { error: "Name the campaign." };
  const data = {
    name, description: str(fd, "description") || null, script: str(fd, "script").slice(0, 8000) || null, waMessage: str(fd, "waMessage").slice(0, 1000) || null,
    maxAttempts: Math.max(1, Math.min(10, Number(str(fd, "maxAttempts")) || 3)), sourceName: str(fd, "sourceName") || null,
    dialPrefix: str(fd, "dialPrefix").replace(/[^0-9*#+]/g, "").slice(0, 10) || null,
    kind: str(fd, "kind") === "sales" ? "sales" : "csr",
    numbersFrom: str(fd, "numbersFrom").slice(0, 190) || null,
    ...(fd.has("groupId") && { groupId: str(fd, "groupId") || null }),
    ...(fd.has("tags") && { tags: cleanTags(str(fd, "tags")) }),
  };
  const id = str(fd, "id");
  const c = id ? await db.callCampaign.update({ where: { id }, data }) : await db.callCampaign.create({ data: { ...data, createdById: user.id } });
  await audit(user.id, id ? "update" : "create", "callCampaign", c.id, `Campaign ${name}`);
  refresh();
  redirect(`/calls/campaigns/${c.id}`);
}

export async function setCampaignStatus(fd: FormData) {
  const user = await requireUser();
  if (!manager(user)) return;
  const status = ["active", "paused", "done", "archived"].includes(str(fd, "status")) ? str(fd, "status") : "active";
  const c = await db.callCampaign.update({ where: { id: str(fd, "id") }, data: { status } });
  if (status === "archived") await audit(user.id, "update", "callCampaign", c.id, `Archived campaign ${c.name}`);
  refresh();
  revalidatePath(`/calls/campaigns/${str(fd, "id")}`);
}

/** Paste numbers or upload a CSV (columns: phone/mobile and optionally name and anything else). */
export async function uploadNumbers(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can add numbers." };
  const campaignId = str(fd, "campaignId");
  const file = fd.get("file");
  const text = [str(fd, "numbers"), file instanceof File && file.size ? await file.text() : ""].filter(Boolean).join("\n");
  if (file instanceof File && file.size > 5_000_000) return { error: "The file is larger than 5 MB." };
  const rows = parseNumbers(text);
  if (!rows.length) return { error: "No phone numbers found. Paste one per line, or upload a CSV with a phone column." };
  await (await import("@/lib/call-files")).keepImportFile(campaignId, file instanceof File && file.size ? file.name : "pasted numbers.txt", text, user.id).catch((e) => console.error("Keeping the imported numbers failed:", e));
  const res = await importNumbers(campaignId, rows.slice(0, 20_000), { again: true });
  await audit(user.id, "create", "callTarget", campaignId, `Imported ${res.added} number(s)`);
  revalidatePath(`/calls/campaigns/${campaignId}`);
  return { ok: true, message: `Added ${res.added} number${res.added === 1 ? "" : "s"}${res.again ? ` (${res.again} were already in the campaign and are fresh to call again)` : ""}${res.duplicates > 0 ? `, skipped ${res.duplicates} (an agent still has them to call, or repeated)` : ""}${res.dnc ? `, ${res.dnc} on the do-not-call list` : ""}.` };
}

export async function createBatches(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can assign numbers." };
  const campaignId = str(fd, "campaignId");
  const agents = fd.getAll("agents").map(String);
  const size = Math.max(1, Math.min(5000, Number(str(fd, "size")) || 100));
  if (!agents.length) return { error: "Tick at least one agent." };
  // "Give batches": each ticked agent gets their own number of batches. "Split all": everything left, shared equally.
  const plan = str(fd, "mode") === "all" ? undefined : Object.fromEntries(agents.map((a) => [a, Math.max(0, Math.min(100, Math.floor(Number(str(fd, `count_${a}`)) || 0)))]));
  if (plan && !Object.values(plan).some((n) => n > 0)) return { error: "Enter how many batches each ticked agent gets (or use Split all equally)." };
  const res = await makeBatches(campaignId, agents, size, plan, user.id);
  if (!res.numbers) return { error: "There are no unassigned numbers left in this campaign." };
  await audit(user.id, "assign", "callBatch", campaignId, `${res.batches} batch(es), ${res.numbers} numbers`);
  revalidatePath(`/calls/campaigns/${campaignId}`);
  refresh();
  return { ok: true, message: `Made ${res.batches} batch${res.batches === 1 ? "" : "es"} (${res.numbers} numbers).${res.left ? ` ${res.left} number(s) still unassigned.` : ""}` };
}

/**
 * More numbers into an existing batch: N from the campaign's unassigned numbers, and/or new numbers pasted or uploaded
 * (added to the campaign first, duplicates and do-not-call skipped). A completed batch opens again for the agent.
 */
export async function addNumbersToBatch(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can add numbers to a batch." };
  const batch = await db.callBatch.findUnique({ where: { id: str(fd, "batchId") } });
  if (!batch) return { error: "Batch not found." };
  const want = Math.max(0, Math.min(5000, Math.floor(Number(str(fd, "count")) || 0)));
  const file = fd.get("file");
  if (file instanceof File && file.size > 5_000_000) return { error: "The file is larger than 5 MB." };
  const text = [str(fd, "numbers"), file instanceof File && file.size ? await file.text() : ""].filter(Boolean).join("\n");
  if (!want && !text.trim()) return { error: "Enter how many unassigned numbers to add, or paste / upload new numbers." };
  const give = { batchId: batch.id, assigneeId: batch.assigneeId, givenById: user.id, givenAt: new Date() };
  let fromPool = 0, fresh = 0, skipped = 0;
  if (text.trim()) {
    const rows = parseNumbers(text);
    if (!rows.length) return { error: "No phone numbers found in what you pasted or uploaded." };
    await (await import("@/lib/call-files")).keepImportFile(batch.campaignId, file instanceof File && file.size ? file.name : `numbers for ${batch.name}.txt`, text, user.id).catch(() => {});
    // Numbers already in the campaign that are finished or unassigned come back fresh into this batch.
    await importNumbers(batch.campaignId, rows.slice(0, 20_000), { again: true });
    const keys = [...new Set(rows.map((r) => phoneKey(r.phone)!).filter(Boolean))];
    fresh = (await db.callTarget.updateMany({ where: { campaignId: batch.campaignId, phoneKey: { in: keys }, assigneeId: null, batchId: null, status: "new" }, data: give })).count;
    skipped = Math.max(0, keys.length - fresh);
  }
  if (want) {
    const pool = await db.callTarget.findMany({ where: { campaignId: batch.campaignId, assigneeId: null, status: { in: ["new", "retry"] } }, select: { id: true }, orderBy: [{ position: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], take: want });
    fromPool = (await db.callTarget.updateMany({ where: { id: { in: pool.map((p) => p.id) } }, data: give })).count;
  }
  const added = fresh + fromPool;
  if (!added) return { error: want ? "No unassigned numbers left in this campaign (and nothing new to add)." : `Nothing added: all ${skipped} number(s) were already in the campaign or on the do-not-call list.` };
  if (batch.completedAt) await db.callBatch.update({ where: { id: batch.id }, data: { completedAt: null } });
  const c = await db.callCampaign.findUnique({ where: { id: batch.campaignId }, select: { status: true } });
  if (c?.status === "done") await db.callCampaign.update({ where: { id: batch.campaignId }, data: { status: "active" } });
  await audit(user.id, "assign", "callBatch", batch.id, `Added ${added} number(s) to ${batch.name}`);
  if (batch.assigneeId && batch.assigneeId !== user.id) {
    const { notify } = await import("@/lib/notify");
    await notify(batch.assigneeId, `${added} more number(s) added to ${batch.name}`, { body: `${user.name} added them. They're in your dialer now.`, link: "/calls" }).catch(() => {});
  }
  revalidatePath(`/calls/campaigns/${batch.campaignId}`); revalidatePath(`/calls/batches/${batch.id}`);
  refresh();
  return { ok: true, message: `Added ${added} number(s) to ${batch.name}${fromPool ? ` (${fromPool} from unassigned` : ""}${fresh ? `${fromPool ? ", " : " ("}${fresh} new` : ""})${skipped ? ` · ${skipped} skipped (duplicates / do-not-call)` : ""}${batch.completedAt ? " · the batch is open again" : ""}.` };
}

/** Moves a batch's unfinished numbers to another agent, or back to unassigned. */
export async function reassignBatch(fd: FormData) {
  const user = await requireUser();
  if (!manager(user)) return;
  const batch = await db.callBatch.findUnique({ where: { id: str(fd, "batchId") } });
  if (!batch) return;
  const to = str(fd, "agentId") || null;
  // Given to someone else: it becomes their next batch (Batch N · their name); its 2nd round follows.
  const { batchCount } = await import("@/lib/calls");
  const toName = to ? (await db.user.findUnique({ where: { id: to }, select: { name: true } }))?.name : null;
  const rename = !batch.parentId && /^Batch \d+/.test(batch.name) && to !== batch.assigneeId
    ? `Batch ${(await batchCount(batch.campaignId, to, batch.id)) + 1}${toName ? ` · ${toName}` : ""}` : null;
  await db.callBatch.update({ where: { id: batch.id }, data: { assigneeId: to, ...(rename && { name: rename }) } });
  if (rename) await db.callBatch.updateMany({ where: { parentId: batch.id }, data: { name: `2nd round · ${rename}`.slice(0, 190) } });
  await db.callTarget.updateMany({ where: { batchId: batch.id, status: { in: ["new", "retry", "callback"] } }, data: { assigneeId: to } });
  revalidatePath(`/calls/campaigns/${batch.campaignId}`);
}

/** The agent's result for the number on screen (optionally sending an interested caller to the CRM). */
export async function logCall(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "calls", "edit")) return { error: "You can't log calls." };
  const target = await db.callTarget.findUnique({ where: { id: str(fd, "targetId") } });
  if (!target || (target.assigneeId !== user.id && !manager(user))) return { error: "This number isn't assigned to you." };
  const o = str(fd, "outcome") as Outcome;
  if (!(await isPickableOutcome(o))) return { error: "Choose what happened." };
  if (o === "interested" && str(fd, "notes").length < 3) return { error: "Write the remarks for an interested client (what they want, budget, area…)." };
  // Pressed twice (slow connection, Ctrl+Enter again): the first save counts, the repeat is ignored.
  if (await db.callLog.findFirst({ where: { targetId: target.id, agentId: user.id, startedAt: { gte: new Date(Date.now() - 30_000) } }, select: { id: true } })) {
    refresh();
    return { ok: true, message: "Saved. Next number loaded." };
  }
  const callbackAt = str(fd, "callbackAt") ? new Date(`${str(fd, "callbackAt")}${/[zZ]|[+-]\d\d:?\d\d$/.test(str(fd, "callbackAt")) ? "" : "+05:00"}`) : null;
  // A callback in the past would be due at once and bring the same number straight back.
  if (o === "callback" && callbackAt && +callbackAt < Date.now() + 60_000) return { error: "Choose a call-back time in the future." };
  // Softphone calls send the real talk time and the SIP Call-ID; phone-link calls are timed from the click.
  const started = Number(str(fd, "startedAt"));
  const talk = str(fd, "talkSec") === "" ? NaN : Number(str(fd, "talkSec"));
  const durationSec = Number.isFinite(talk) ? Math.max(0, Math.min(14_400, Math.round(talk))) : started > 0 ? Math.max(0, Math.min(7200, Math.round((Date.now() - started) / 1000))) : null;
  const pbxCallId = str(fd, "callId").slice(0, 200) || null;
  const res = await recordOutcome({ targetId: target.id, agentId: user.id, outcome: o, notes: str(fd, "notes").slice(0, 2000) || null, callbackAt, durationSec, pbxCallId });
  if ("error" in res) return { error: res.error };
  if (pbxCallId) await linkRecording(pbxCallId, user.id);
  let extra = "";
  if (o === "interested" && fd.get("toCrm") === "on") {
    const lead = await convertToLead(target.id, user.name, user.id, !isCsrAgent(user));
    extra = "error" in lead ? ` (${lead.error})` : lead.merged ? " · added to the existing lead in the CRM" : isCsrAgent(user) ? " · sent to the CRM as a new lead" : " · sent to the CRM as your lead";
  }
  refresh();
  return { ok: true, message: `Saved${extra}. Next number loaded.` };
}

export async function sendTargetToCrm(fd: FormData) {
  const user = await requireUser();
  const t = await db.callTarget.findUnique({ where: { id: str(fd, "targetId") } });
  if (!t || !can(user, "calls", "edit") || (t.assigneeId !== user.id && !manager(user))) return;
  await convertToLead(t.id, user.name, user.id, !isCsrAgent(user) && t.assigneeId === user.id);
  revalidatePath(`/calls/campaigns/${t.campaignId}`);
  refresh();
}

export async function addDnc(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can edit the do-not-call list." };
  const keys = str(fd, "numbers").split(/[\n,]/).map((x) => phoneKey(x.trim())).filter(Boolean) as string[];
  if (!keys.length) return { error: "Enter at least one number." };
  for (const k of keys) await db.dncNumber.upsert({ where: { phoneKey: k }, update: {}, create: { phoneKey: k, reason: str(fd, "reason") || "Added by supervisor" } });
  await db.callTarget.updateMany({ where: { phoneKey: { in: keys }, status: { in: ["new", "retry", "callback"] } }, data: { status: "dnc" } });
  revalidatePath("/calls/dnc");
  return { ok: true, message: `Added ${keys.length} number(s).` };
}

export async function removeDnc(fd: FormData) {
  const user = await requireUser();
  if (!manager(user)) return;
  await db.dncNumber.deleteMany({ where: { id: str(fd, "id") } });
  revalidatePath("/calls/dnc");
}

/** A practice campaign with clearly fake numbers (0300-0000xxx), to try the dialer, batches and reports safely. */
export async function createDemoCampaign() {
  const user = await requireUser();
  if (!manager(user)) return;
  const names = ["Ahmed Raza", "Sana Iqbal", "Bilal Khan", "Ayesha Siddiqui", "Usman Ali", "Hira Javed", "Faisal Mehmood", "Mariam Tariq", "Hamza Sheikh", "Zainab Akhtar", "Omar Farooq", "Nida Hassan", "Kamran Butt", "Saba Qureshi", "Imran Malik", "Fatima Noor", "Adeel Aslam", "Rabia Yousuf", "Junaid Iqbal", "Mehwish Anwar", "Talha Rauf", "Iqra Saleem", "Shahid Latif", "Amna Rashid", "Waqas Ahmed", "Komal Shah", "Danish Raza", "Sadia Khalid", "Arslan Haider", "Maham Zafar"];
  const areas = ["DHA Phase 8", "Bahria Town Karachi", "Scheme 33", "Clifton", "DHA Phase 6", "Gulshan-e-Iqbal"];
  const budgets = ["50 Lac", "90 Lac", "1.5 Cr", "2.5 Cr", "4 Cr"];
  const n = (await db.callCampaign.count({ where: { name: { startsWith: "Demo practice campaign" } } })) + 1;
  const c = await db.callCampaign.create({ data: {
    name: `Demo practice campaign${n > 1 ? ` ${n}` : ""}`, description: "DEMO: fake numbers (0300-0000xxx) for practice. Safe to delete.", createdById: user.id, sourceName: "Demo",
    script: "Assalam-o-Alaikum {{name}}, this is {{agent}} from The Advisor Associates.\n\nYou enquired about property earlier. We have new options in your area with easy installments.\n\nWould you like the details on WhatsApp, or shall we book a site visit this week?",
    waMessage: "Assalam-o-Alaikum {{name}}, {{agent}} here from The Advisor Associates. Sharing the details we discussed. Reply to book a site visit.",
  } });
  const rows = names.map((name, i) => ({ name, phone: `0300${String(n * 1000 + i + 1).padStart(7, "0")}`, extra: { area: areas[i % areas.length]!, budget: budgets[i % budgets.length]!, source: i % 2 ? "Facebook" : "Zameen" } }));
  await importNumbers(c.id, rows as never);
  await audit(user.id, "create", "callCampaign", c.id, `Demo campaign (${rows.length} fake numbers)`);
  refresh();
  redirect(`/calls/campaigns/${c.id}`);
}

/** The agent's end-of-day feedback for their calls report (can be updated until the day ends). */
export async function saveCallFeedback(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const feedback = str(fd, "feedback").slice(0, 2000);
  if (!feedback) return { error: "Write a line about how the calls went." };
  const { pkDay } = await import("@/lib/call-daily");
  const date = pkDay().date;
  await db.callDayNote.upsert({ where: { agentId_date: { agentId: user.id, date } }, update: { feedback }, create: { agentId: user.id, date, feedback } });
  revalidatePath("/calls");
  return { ok: true, message: "Saved. It goes into today's calls report." };
}

/** How this agent calls: "system" (click to call through AMS) or "landline" (dial the number by hand). */
export async function setCallMode(fd: FormData) {
  const user = await requireUser();
  const mode = str(fd, "mode") === "landline" ? "landline" : "system";
  const key = `calls.mode.${user.id}`;
  await db.setting.upsert({ where: { key }, update: { value: mode }, create: { key, value: mode } });
  revalidatePath("/calls");
}

// ── Sheet import: the browser reads the file and shows the column choice (no big file work on the server, which
// the host stops when it uses too much memory); the chosen rows then come in parts of up to 1,000.

/** The exact file, kept for Super Admins (Campaign → Imported files). Saved as is, never read here. */
export async function keepCallFile(fd: FormData) {
  const user = await requireUser();
  if (!manager(user)) return;
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size || file.size > 20_000_000) return;
  await (await import("@/lib/call-files")).keepImportFile(str(fd, "campaignId"), file.name, await file.arrayBuffer(), user.id).catch((e) => console.error("Keeping the imported file failed:", e));
}

type CallRow = { phone: string; name: string | null; extra: Record<string, string> | null };
/** One part of an import. `last`: the final part (the call order is applied once, hidden columns are saved). */
export async function importCallRows(input: { campaignId: string; rows: CallRow[]; last: boolean; keep: string[]; total: number; again?: boolean; keepRepeats?: boolean }): Promise<{ error?: string; added?: number; again?: number; duplicates?: number; dnc?: number }> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can add numbers." };
  const camp = await db.callCampaign.findUnique({ where: { id: input.campaignId }, select: { id: true, callOrder: true, hiddenFields: true } });
  if (!camp) return { error: "Campaign not found." };
  if (!Array.isArray(input.rows) || input.rows.length > 2000) return { error: "Send at most 2,000 rows at a time." };
  await (await import("@/lib/data-safety")).safetySnapshot("calls", "import numbers");
  const clipExtra = (e: unknown) => {
    if (!e || typeof e !== "object") return null;
    const out = Object.fromEntries(Object.entries(e as Record<string, unknown>).slice(0, 60).map(([k, v]) => [String(k).slice(0, 60), String(v ?? "").slice(0, 500)]).filter(([, v]) => v));
    return Object.keys(out).length ? out : null;
  };
  const rows = input.rows.map((r) => ({ phone: String(r?.phone ?? "").slice(0, 40), name: r?.name ? String(r.name).slice(0, 190) : null, extra: clipExtra(r?.extra) }))
    .filter((r) => (phoneKey(r.phone) ?? "").length >= 7);
  let res = { added: 0, again: 0, duplicates: 0, dnc: 0 };
  try {
    if (rows.length) res = await importNumbers(camp.id, rows, { order: false, again: input.again !== false, keepRepeats: !!input.keepRepeats });
    if (input.last) {
      if (camp.callOrder !== "top") await applyCallOrder(camp.id);
      const keep = (input.keep ?? []).map((k) => String(k).slice(0, 60)).filter(Boolean);
      if (keep.length) {
        const before: string[] = (() => { try { return JSON.parse(camp.hiddenFields ?? "[]"); } catch { return []; } })();
        await db.callCampaign.update({ where: { id: camp.id }, data: { hiddenFields: JSON.stringify([...new Set([...before, ...keep])]) } });
      }
      await audit(user.id, "create", "callTarget", camp.id, `Imported a sheet of ${input.total} row(s)`);
      revalidatePath(`/calls/campaigns/${camp.id}`);
    }
  } catch (e) {
    console.error("Call sheet import failed:", e);
    return { error: `The numbers couldn't be saved (${e instanceof Error ? e.message.split("\n").filter(Boolean).pop()?.slice(0, 200) : "unknown error"}). Try again; numbers already added aren't added twice.` };
  }
  return res;
}

/** Campaigns list → bulk: activate, pause, mark done or delete (numbers and batches go too; calls made stay in History). */
export async function bulkCampaigns(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can manage campaigns." };
  const ids = [...new Set(fd.getAll("ids").map(String).filter(Boolean))];
  const op = str(fd, "op");
  if (!ids.length) return { error: "Tick at least one campaign." };
  if (op === "delete") {
    const n = (await db.callCampaign.deleteMany({ where: { id: { in: ids } } })).count;
    await audit(user.id, "delete", "callCampaign", null, `Deleted ${n} campaign(s)`);
    refresh();
    return { ok: true, message: `${n} campaign(s) deleted.` };
  }
  if (op === "merge" || op === "asbatches") {
    // merge: the ticked campaigns' numbers, batches and calls go into the chosen one (batch names kept).
    // asbatches: the same, but each campaign becomes batches named after it there (its loose numbers become one batch).
    const into = await db.callCampaign.findUnique({ where: { id: str(fd, "value") }, select: { id: true, name: true } });
    if (!into) return { error: "Choose the campaign to move them into." };
    const from = await db.callCampaign.findMany({ where: { id: { in: ids.filter((i) => i !== into.id) } }, select: { id: true, name: true } });
    if (!from.length) return { error: "Tick at least one other campaign than the one you're moving into." };
    await (await import("@/lib/data-safety")).safetySnapshot("calls", `campaigns ${op}`);
    let nums = 0;
    for (const c of from) {
      if (op === "asbatches") {
        const loose = await db.callTarget.count({ where: { campaignId: c.id, batchId: null } });
        if (loose) {
          const b = await db.callBatch.create({ data: { campaignId: c.id, name: c.name.slice(0, 190), givenById: user.id } });
          await db.callTarget.updateMany({ where: { campaignId: c.id, batchId: null }, data: { batchId: b.id } });
        }
        for (const b of await db.callBatch.findMany({ where: { campaignId: c.id }, select: { id: true, name: true } }))
          if (!b.name.startsWith(c.name)) await db.callBatch.update({ where: { id: b.id }, data: { name: `${c.name} · ${b.name}`.slice(0, 190) } });
      }
      await db.callBatch.updateMany({ where: { campaignId: c.id }, data: { campaignId: into.id } });
      nums += (await db.callTarget.updateMany({ where: { campaignId: c.id }, data: { campaignId: into.id } })).count;
      await db.callLog.updateMany({ where: { campaignId: c.id }, data: { campaignId: into.id } });
      await db.callImportFile.updateMany({ where: { campaignId: c.id }, data: { campaignId: into.id } });
      await db.callTemplate.updateMany({ where: { campaignId: c.id }, data: { campaignId: into.id } });
      await db.callCampaign.delete({ where: { id: c.id } });
    }
    await audit(user.id, "update", "callCampaign", into.id, `${op === "merge" ? "Merged" : "Moved as batches"} ${from.map((c) => c.name).join(", ")} into ${into.name} (${nums} numbers)`);
    refresh(); revalidatePath(`/calls/campaigns/${into.id}`);
    return { ok: true, message: `${from.length} campaign(s) ${op === "merge" ? "merged" : "moved as batches"} into ${into.name}: ${nums.toLocaleString()} numbers, with their batches and calls.` };
  }
  if (op === "tag" || op === "untag") {
    const tag = str(fd, "value").trim().slice(0, 30);
    if (!tag) return { error: "Type the tag." };
    const rows = await db.callCampaign.findMany({ where: { id: { in: ids } }, select: { id: true, tags: true } });
    for (const r of rows) {
      const cur = (r.tags ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const next = op === "tag" ? [...cur, tag] : cur.filter((x) => x.toLowerCase() !== tag.toLowerCase());
      await db.callCampaign.update({ where: { id: r.id }, data: { tags: cleanTags(next.join(",")) } });
    }
    await audit(user.id, "update", "callCampaign", null, `${op === "tag" ? "Tagged" : "Untagged"} ${rows.length} campaign(s) "${tag}"`);
    refresh();
    return { ok: true, message: `${op === "tag" ? "Tag added to" : "Tag taken off"} ${rows.length} campaign(s).` };
  }
  if (op === "group") {
    const groupId = str(fd, "value") === "none" ? null : str(fd, "value") || null;
    const g = groupId ? await db.callCampaignGroup.findUnique({ where: { id: groupId } }) : null;
    if (groupId && !g) return { error: "Choose a group." };
    const n = (await db.callCampaign.updateMany({ where: { id: { in: ids } }, data: { groupId: g?.id ?? null } })).count;
    await audit(user.id, "update", "callCampaign", null, `${n} campaign(s) moved to ${g ? `group ${g.name}` : "no group"}`);
    refresh();
    return { ok: true, message: g ? `${n} campaign(s) moved to ${g.name}.` : `${n} campaign(s) taken out of their group.` };
  }
  if (!["active", "paused", "done", "archived"].includes(op)) return { error: "Choose what to do." };
  const n = (await db.callCampaign.updateMany({ where: { id: { in: ids } }, data: { status: op } })).count;
  if (op === "archived") await audit(user.id, "update", "callCampaign", null, `Archived ${n} campaign(s)`);
  refresh();
  return { ok: true, message: op === "archived" ? `${n} campaign(s) archived. They're under the Archived tab; nothing was deleted.` : `${n} campaign(s) set to ${op}.` };
}

export async function deleteCampaign(fd: FormData) {
  const user = await requireUser();
  if (!manager(user)) return;
  const c = await db.callCampaign.findUnique({ where: { id: str(fd, "id") } });
  if (!c) return;
  await db.callCampaign.delete({ where: { id: c.id } });
  await audit(user.id, "delete", "callCampaign", c.id, `Deleted campaign ${c.name}`);
  refresh();
  redirect("/calls/campaigns");
}

/** A campaign's numbers → bulk: give to an agent, back to unassigned, call again, do not call, or delete. */
export async function bulkTargets(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can change numbers." };
  const ids = [...new Set(fd.getAll("ids").map(String).filter(Boolean))];
  const op = str(fd, "op");
  if (!ids.length) return { error: "Tick at least one number." };
  if (ids.length >= 5) await (await import("@/lib/data-safety")).safetySnapshot("calls", `numbers ${op}`);
  const where = { id: { in: ids } };
  let n = 0, msg = "";
  if (op === "delete") { n = (await db.callTarget.deleteMany({ where })).count; msg = "deleted"; }
  else if (op === "unassign") { n = (await db.callTarget.updateMany({ where, data: { assigneeId: null, batchId: null } })).count; msg = "back to unassigned"; }
  else if (op === "assign") {
    const to = str(fd, "value");
    if (!(await db.user.findFirst({ where: { id: to, active: true } }))) return { error: "Choose an agent." };
    n = (await db.callTarget.updateMany({ where, data: { assigneeId: to, givenById: user.id, givenAt: new Date() } })).count; msg = "given to the agent";
  } else if (op === "reset") { n = (await db.callTarget.updateMany({ where, data: { status: "new", outcome: null, attempts: 0, callbackAt: null } })).count; msg = "set to call again"; }
  else if (op === "dnc") {
    const rows = await db.callTarget.findMany({ where, select: { phoneKey: true } });
    for (const k of new Set(rows.map((r) => r.phoneKey))) await db.dncNumber.upsert({ where: { phoneKey: k }, update: {}, create: { phoneKey: k, reason: `Bulk, by ${user.name}` } });
    n = (await db.callTarget.updateMany({ where, data: { status: "dnc" } })).count; msg = "put on the do-not-call list";
  } else return { error: "Choose what to do." };
  await audit(user.id, "update", "callTarget", null, `Bulk ${op} on ${n} number(s)`);
  refresh();
  revalidatePath("/calls/campaigns/[id]", "page");
  return { ok: true, message: `${n} number(s) ${msg}.` };
}

/** Campaign → "What agents see": tick the sheet columns agents see on the dialer; the rest stay hidden (still saved). */
export async function saveVisibleFields(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can change this." };
  const id = str(fd, "campaignId");
  const all = fd.getAll("field").map(String);
  const shown = new Set(fd.getAll("show").map(String));
  await db.callCampaign.update({ where: { id }, data: { hiddenFields: JSON.stringify(all.filter((f) => !shown.has(f))) } });
  revalidatePath(`/calls/campaigns/${id}`);
  revalidatePath("/calls");
  return { ok: true, message: "Saved. Agents see the ticked details on their next number." };
}

/** Campaign → Call order: top, bottom, random or by a column (A→Z / Z→A). Re-orders the numbers straight away. */
export async function saveCallOrder(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can change this." };
  const id = str(fd, "campaignId");
  const order = ["top", "bottom", "random", "column"].includes(str(fd, "order")) ? str(fd, "order") : "top";
  const field = str(fd, "field");
  if (order === "column" && !field) return { error: "Choose the column to sort by." };
  await db.callCampaign.update({ where: { id }, data: { callOrder: order, orderField: order === "column" ? field.slice(0, 120) : null, orderDesc: order === "column" && str(fd, "desc") === "1" } });
  const { applyCallOrder } = await import("@/lib/calls");
  const n = await applyCallOrder(id);
  await audit(user.id, "update", "callCampaign", id, `Call order: ${order}${order === "column" ? ` by ${field}${str(fd, "desc") === "1" ? " (Z→A)" : ""}` : ""}`);
  revalidatePath(`/calls/campaigns/${id}`);
  return { ok: true, message: `Call order saved: ${n.toLocaleString()} number(s) put in order. New batches and agents' next numbers follow it.` };
}

/**
 * Agent: "Mark as completed" for their share of a campaign once none of their numbers is still uncalled. Their numbers
 * waiting for another try stop coming back (due callbacks stay), their batches show as completed, supervisors are told,
 * and a campaign with nothing left to call becomes done.
 */
/**
 * The agent marks one batch (or their numbers given outside a batch) completed. Its not answered / switched off /
 * wrong numbers come back to them as a new 2nd-round batch in the same campaign (CSR).
 */
export async function completeMyNumbers(fd: FormData) {
  const user = await requireUser();
  if (!can(user, "calls", "edit")) return;
  const campaignId = str(fd, "campaignId");
  const batchId = str(fd, "batchId") || null;
  const mine = { campaignId, assigneeId: user.id, batchId };
  if (await db.callTarget.count({ where: { ...mine, status: "new" } })) return; // still uncalled numbers
  const closed = (await db.callTarget.updateMany({ where: { ...mine, status: "retry" }, data: { status: "done" } })).count;
  if (batchId) await db.callBatch.updateMany({ where: { id: batchId, assigneeId: user.id, completedAt: null }, data: { completedAt: new Date() } });
  const [c, batch] = await Promise.all([
    db.callCampaign.findUnique({ where: { id: campaignId }, select: { name: true, kind: true } }),
    batchId ? db.callBatch.findUnique({ where: { id: batchId }, select: { name: true } }) : null,
  ]);
  const what = batch?.name ?? `numbers in ${c?.name ?? "the campaign"}`;
  const total = await db.callTarget.count({ where: mine });
  await audit(user.id, "update", "callBatch", batchId ?? campaignId, `${user.name} completed ${what} (${total} number(s))${closed ? `, ${closed} not reached` : ""}`);
  const csr = isCsrAgent(user) || c?.kind === "csr";
  const round = !csr ? null : batchId ? await makeSecondRoundForBatch(batchId, user.id) : await makeSecondRound(campaignId, user.id);
  if (round?.added) await audit(user.id, "create", "callBatch", round.campaignId, `${round.added} number(s) from ${what} became a 2nd-round batch for ${user.name}`);
  // Nothing left to call anywhere in the campaign: it's done.
  const left = await db.callTarget.count({ where: { campaignId, status: { in: ["new", "retry", "callback"] } } });
  if (!left) await db.callCampaign.update({ where: { id: campaignId }, data: { status: "done" } });
  const { notify } = await import("@/lib/notify");
  const supervisors = await db.user.findMany({ where: { active: true, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { permissions: { some: { module: "calls", action: "assign", scope: "all" } } } } } }] }, select: { id: true } });
  // The batch report (both rounds) in WhatsApp format: sent when a round is completed, final when both are done.
  let report: { text: string; link: string; final: boolean } | null = null;
  if (batchId) {
    const { batchReport, batchReportText, rootBatch } = await import("@/lib/call-batch-report");
    const root = await rootBatch(batchId);
    const r = root ? await batchReport(root.id) : null;
    if (r) report = { text: batchReportText(r), link: `/calls/batches/${r.batch.id}`, final: r.done || (!r.second && !round?.added) };
  }
  const head = report ? (report.final ? `${user.name} finished ${what} (all rounds) — batch report ready` : `${user.name} completed round 1 of ${what}`) : `${user.name} completed ${what}`;
  const body = report ? report.text : `${total} number(s) in ${c?.name ?? "the campaign"}${left ? `, ${left} still open in the campaign` : ", campaign finished"}.${round?.added ? ` ${round.added} not answered / call back / switched off / wrong number(s) given back to them as a new 2nd-round batch.` : ""}`;
  for (const s of supervisors) if (s.id !== user.id) await notify(s.id, head, { body, link: report?.link ?? `/calls/campaigns/${campaignId}` }).catch(() => {});
  if (report?.final) await notify(user.id, `Well done! ${what} is finished`, { body: report.text, link: report.link }).catch(() => {});
  refresh();
}

/** Agent: fix the remarks of one of their own 3 latest calls (older calls can't be changed). */
export async function editCallRemarks(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = str(fd, "logId");
  const latest = await db.callLog.findMany({ where: { agentId: user.id }, orderBy: { startedAt: "desc" }, take: 3, select: { id: true, notes: true, targetId: true } });
  const log = latest.find((l) => l.id === id);
  if (!log) return { error: "Only your last 3 calls can be changed." };
  const notes = str(fd, "notes").slice(0, 4000) || null;
  await db.callLog.update({ where: { id }, data: { notes } });
  // The number's running notes carry the same words: swap the old remark for the new one there too.
  if (log.targetId && log.notes !== notes) {
    const t = await db.callTarget.findUnique({ where: { id: log.targetId }, select: { notes: true } });
    if (t) {
      const old = log.notes ?? "";
      const next = old && t.notes?.includes(old) ? t.notes.replace(old, notes ?? "").replace(/\n{2,}/g, "\n").trim() : [t.notes, notes].filter(Boolean).join("\n");
      await db.callTarget.update({ where: { id: log.targetId }, data: { notes: next || null } });
    }
  }
  await audit(user.id, "update", "callLog", id, `Remarks changed by ${user.name}`);
  revalidatePath("/calls");
  revalidatePath("/calls/history");
  return { ok: true, message: "Remarks saved." };
}

/** Same agent, same number, same result within 10 minutes of the one before: a repeated entry. */
async function duplicateLogIds(from: Date, to: Date) {
  const logs = await db.callLog.findMany({ where: { startedAt: { gte: from, lt: to } }, orderBy: { startedAt: "asc" }, select: { id: true, agentId: true, phone: true, outcome: true, startedAt: true } });
  const last = new Map<string, Date>();
  const dupes: string[] = [];
  for (const l of logs) {
    const k = `${l.agentId}|${l.phone.replace(/\D/g, "")}|${l.outcome}`;
    const prev = last.get(k);
    if (prev && +l.startedAt - +prev < 10 * 60_000) dupes.push(l.id);
    else last.set(k, l.startedAt);
  }
  return dupes;
}
export async function countDuplicateLogs(from: Date, to: Date) { return (await duplicateLogIds(from, to)).length; }

/** Calls → History (Super Admin): delete the repeated entries of that day, keeping the first of each. */
export async function deleteDuplicateLogs(fd: FormData) {
  const user = await requireUser();
  if (!user.isSuperAdmin) return;
  const day = new Date(`${str(fd, "date")}T00:00:00`);
  if (Number.isNaN(+day)) return;
  const ids = await duplicateLogIds(day, new Date(+day + 86_400_000));
  if (ids.length) await db.callLog.deleteMany({ where: { id: { in: ids } } });
  await audit(user.id, "delete", "callLog", null, `Deleted ${ids.length} duplicate call entr${ids.length === 1 ? "y" : "ies"} on ${str(fd, "date")}`);
  revalidatePath("/calls/history");
}

/** Calls → History (Super Admin): delete ticked entries. */
export async function bulkCallLogs(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can delete call history." };
  const ids = [...new Set(fd.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length || str(fd, "op") !== "delete") return { error: "Tick entries and choose Delete." };
  const n = (await db.callLog.deleteMany({ where: { id: { in: ids } } })).count;
  await audit(user.id, "delete", "callLog", null, `Deleted ${n} call history entr${n === 1 ? "y" : "ies"}`);
  revalidatePath("/calls/history");
  return { ok: true, message: `${n} entr${n === 1 ? "y" : "ies"} deleted.` };
}

/** Dialer: which of my campaigns to call from (empty = all of them, in queue order). */
/** The dialer's picker: all my numbers, one campaign (its id) or one batch ("b:<batchId>"). */
export async function setDialCampaign(fd: FormData) {
  const user = await requireUser();
  const key = `calls.camp.${user.id}`;
  const id = str(fd, "campaignId").slice(0, 60);
  if (id) await db.setting.upsert({ where: { key }, update: { value: id }, create: { key, value: id } });
  else await db.setting.deleteMany({ where: { key } });
  revalidatePath("/calls");
}

/**
 * Dialer → Listing (CSR agents): the person on the phone wants to sell or rent out a property, so it's added to
 * Inventory as a resale / rental listing with the agent as its responsible person.
 */
export async function createCallListing(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "calls", "edit")) return { error: "You can't add listings from the dialer." };
  const target = str(fd, "targetId") ? await db.callTarget.findUnique({ where: { id: str(fd, "targetId") }, include: { campaign: { select: { name: true } } } }) : null;
  if (target && target.assigneeId !== user.id && !manager(user)) return { error: "This number isn't assigned to you." };
  const { UNIT_TYPES, SIZE_UNITS, guessArea } = await import("@/lib/inventory-shared");
  const n = (k: string) => { const v = parseFloat(str(fd, k).replace(/,/g, "")); return Number.isFinite(v) ? v : null; };
  const listingType = str(fd, "listingType") === "rental" ? "rental" : "resale";
  const type = str(fd, "type");
  const unitNo = str(fd, "unitNo").slice(0, 60), area = str(fd, "area").slice(0, 80), address = str(fd, "address").slice(0, 300);
  const owner = str(fd, "propertyOwner").slice(0, 120), ownerPhone = str(fd, "propertyOwnerPhone").slice(0, 40);
  const size = n("size"), price = parseAmount(str(fd, "price"));
  if (!UNIT_TYPES.includes(type as (typeof UNIT_TYPES)[number])) return { error: "Choose the property type." };
  if (!unitNo) return { error: "Unit / plot / house number is required." };
  if (!area) return { error: "Area / society is required." };
  if (!size || size <= 0) return { error: "Size is required." };
  if (!price || price <= 0) return { error: listingType === "rental" ? "Monthly rent is required." : "Demand (price) is required." };
  if (!owner) return { error: "Owner's name is required." };
  if ((phoneKey(ownerPhone) ?? "").length < 7) return { error: "Owner's phone number is required." };
  const beds = n("bedrooms"), baths = n("bathrooms");
  const unit = await db.unit.create({ data: {
    listingType, purpose: listingType === "rental" ? "rent" : "sale", type, unitNo, area: area || guessArea(address), address: address || null,
    size, sizeUnit: SIZE_UNITS.some((s) => s.value === str(fd, "sizeUnit")) ? str(fd, "sizeUnit") : "sqft",
    bedrooms: beds && Math.round(beds), bathrooms: baths && Math.round(baths), floor: str(fd, "floor").slice(0, 40) || null, price,
    propertyOwner: owner, propertyOwnerPhone: ownerPhone,
    notes: [str(fd, "notes").slice(0, 2000), `Added from the dialer by ${user.name}${target ? ` (${target.campaign.name})` : ""}`].filter(Boolean).join("\n"),
    ownerId: user.id, branchId: user.branchId ?? null,
  } });
  if (target) await db.callTarget.update({ where: { id: target.id }, data: { notes: [target.notes, `Listing added: ${type} ${unitNo}, ${area}`].filter(Boolean).join("\n") } });
  await audit(user.id, "create", "unit", unit.id, `Added listing ${type} ${unitNo} (${area}) from the dialer`);
  (await import("@/lib/matches")).findMatchesForUnit(unit.id);
  revalidatePath("/inventory");
  return { ok: true, message: `Listing added to Inventory: ${type} ${unitNo}, ${area}.` };
}

// ── Calls → Templates: message texts agents pick in the dialer (own, or shared by a supervisor).
export async function saveCallTemplate(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "calls")) return { error: "You can't use Calls." };
  const id = str(fd, "id");
  const name = str(fd, "name").slice(0, 120), body = str(fd, "body").slice(0, 4000);
  if (!name) return { error: "Give the template a name." };
  if (body.length < 2) return { error: "Write the message." };
  const shared = manager(user) && fd.get("shared") === "on";
  // The campaign it's for: one of the agent's own campaigns (supervisors: any campaign); empty = every campaign.
  let campaignId: string | null = str(fd, "campaignId") || null;
  if (campaignId && !manager(user) && !(await db.callTarget.findFirst({ where: { campaignId, assigneeId: user.id }, select: { id: true } }))) campaignId = null;
  if (campaignId && !(await db.callCampaign.findUnique({ where: { id: campaignId }, select: { id: true } }))) campaignId = null;
  if (id) {
    const t = await db.callTemplate.findUnique({ where: { id } });
    if (!t || (t.ownerId !== user.id && !manager(user))) return { error: "You can't change this template." };
    await db.callTemplate.update({ where: { id }, data: { name, body, shared, campaignId } });
  } else await db.callTemplate.create({ data: { name, body, shared, campaignId, ownerId: user.id } });
  revalidatePath("/calls/templates"); revalidatePath("/calls");
  return { ok: true, message: "Template saved." };
}

export async function deleteCallTemplate(fd: FormData) {
  const user = await requireUser();
  const t = await db.callTemplate.findUnique({ where: { id: str(fd, "id") } });
  if (!t || (t.ownerId !== user.id && !manager(user))) return;
  await db.callTemplate.delete({ where: { id: t.id } });
  revalidatePath("/calls/templates"); revalidatePath("/calls");
}

/** Calls → Targets: save each agent's daily targets (empty = no target for that measure). Supervisors only. */
export async function saveCallGoals(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can set targets." };
  const { GOAL_METRICS, prefixKey } = await import("@/lib/call-goals");
  const ids = [...new Set(fd.getAll("agent").map(String).filter(Boolean))];
  const num = (k: string) => { const v = str(fd, k); if (!v) return null; const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 10_000 ? n : NaN; };
  // New prefix rows: boxes named after "@new<n>", saved under the prefix typed in that row.
  const fieldOf = new Map<string, string>();
  for (const k of ids.filter((i) => i.startsWith("@new"))) {
    const prefix = str(fd, `prefix_${k}`).trim();
    if (!prefix) continue;
    if (!/^[\p{L}\p{N} ._\-+#&/]{1,40}$/u.test(prefix)) return { error: `“${prefix}” can't be a prefix: letters, numbers, spaces and . _ - + # & / only, up to 40.` };
    fieldOf.set(prefixKey(prefix), k);
  }
  const keys = [...ids.filter((i) => !i.startsWith("@new")), ...fieldOf.keys()];
  let saved = 0;
  for (const agentId of [...new Set(keys)]) {
    const f = fieldOf.get(agentId) ?? agentId;
    for (const [metric] of GOAL_METRICS) {
      let lo = num(`${metric}_min_${f}`), hi = num(`${metric}_max_${f}`);
      // A new row for a prefix that's already listed: where the new row is empty, the listed row's boxes count.
      if (lo === null && hi === null && f !== agentId && ids.includes(agentId)) { lo = num(`${metric}_min_${agentId}`); hi = num(`${metric}_max_${agentId}`); }
      if (Number.isNaN(lo) || Number.isNaN(hi)) return { error: "Targets are whole numbers (0 to 10,000)." };
      if (lo === null && hi === null) { await db.callGoal.deleteMany({ where: { agentId, metric } }); continue; }
      // Only a "to" number: treat it as the exact target. "From" above "to": swapped.
      const min = Math.min(lo ?? hi!, hi ?? lo!), max = hi !== null && lo !== null && hi !== lo ? Math.max(lo, hi) : null;
      await db.callGoal.upsert({ where: { agentId_metric: { agentId, metric } }, update: { min, max, createdById: user.id }, create: { agentId, metric, min, max, createdById: user.id } });
      saved++;
    }
  }
  // Quick fill: "<key>|local" = 250–300 calls a day, "<key>|intl" = 550–600.
  const preset = str(fd, "preset");
  if (preset) {
    const [key, kind] = preset.split("|");
    const range = kind === "intl" ? { min: 550, max: 600 } : kind === "local" ? { min: 250, max: 300 } : null;
    if (key && range && (key === "@all" || key.startsWith("@c:") || key.startsWith("@p:") || ids.includes(key))) {
      await db.callGoal.upsert({ where: { agentId_metric: { agentId: key, metric: "calls" } }, update: { ...range, createdById: user.id }, create: { agentId: key, metric: "calls", ...range, createdById: user.id } });
      saved++;
    }
  }
  await audit(user.id, "update", "callGoal", null, `Saved daily call targets (${ids.filter((i) => !i.startsWith("@")).length} agent(s), campaigns and everyone's)`);
  revalidatePath("/calls/targets"); revalidatePath("/calls");
  return { ok: true, message: `Saved ${saved} target(s). Agents see theirs on the dialer straight away.` };
}

/**
 * History → Add on a call: a later remark on that number (the client replied, or called again). With a result it's
 * saved as a new call (counted like any call); without, the remark is added to the call and the number's notes.
 */
export async function addCallFollowUp(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "calls", "edit")) return { error: "You can't add to calls." };
  const log = await db.callLog.findUnique({ where: { id: str(fd, "logId") }, include: { target: { select: { id: true, assigneeId: true, notes: true } } } });
  if (!log) return { error: "Call not found." };
  if (log.agentId !== user.id && log.target?.assigneeId !== user.id && !manager(user)) return { error: "This isn't your call." };
  const notes = str(fd, "notes").slice(0, 2000);
  const o = str(fd, "outcome") as Outcome | "";
  if (!notes && !o) return { error: "Write the remark." };
  const { format } = await import("date-fns");
  if (!o) {
    const line = `${format(new Date(), "d MMM, h:mm a")} · ${user.name}: ${notes}`;
    await db.callLog.update({ where: { id: log.id }, data: { notes: [log.notes, line].filter(Boolean).join("\n").slice(0, 4000) } });
    if (log.target) await db.callTarget.update({ where: { id: log.target.id }, data: { notes: [log.target.notes, line].filter(Boolean).join("\n") } });
    revalidatePath("/calls/history");
    return { ok: true, message: "Remark added." };
  }
  if (!log.target) return { error: "This call has no number in a campaign, so only a remark can be added." };
  if (!(await isPickableOutcome(o))) return { error: "Choose what happened." };
  if (o === "interested" && notes.length < 3) return { error: "Write the remarks for an interested client." };
  const callbackAt = str(fd, "callbackAt") ? new Date(`${str(fd, "callbackAt")}+05:00`) : null;
  if (o === "callback" && (!callbackAt || +callbackAt < Date.now() + 60_000)) return { error: "Choose a call-back time in the future." };
  const res = await recordOutcome({ targetId: log.target.id, agentId: user.id, outcome: o, notes: notes || null, callbackAt });
  if ("error" in res) return { error: res.error };
  let extra = "";
  if (o === "interested" && fd.get("toCrm") === "on") {
    const lead = await convertToLead(log.target.id, user.name, user.id, !isCsrAgent(user));
    extra = "error" in lead ? ` (${lead.error})` : lead.merged ? " · added to the existing lead" : " · sent to the CRM";
  }
  refresh(); revalidatePath("/calls/history");
  return { ok: true, message: `Saved as a new call: ${outcome(o)?.label ?? o}${extra}.` };
}

/**
 * Before an import: which of these numbers (phone keys) are already in this campaign, on the do-not-call list,
 * already called in another campaign, or already leads in the CRM. Up to 5,000 per call.
 */
export async function checkCallNumbers(input: { campaignId: string; keys: string[] }): Promise<{ error?: string; inCampaign?: string[]; dnc?: string[]; otherCalled?: string[]; leads?: string[] }> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can add numbers." };
  const keys = [...new Set((input.keys ?? []).map((k) => String(k).slice(0, 20)))].slice(0, 5000);
  if (!keys.length) return { inCampaign: [], dnc: [], otherCalled: [], leads: [] };
  const [inCamp, dnc, other, leads] = await Promise.all([
    db.callTarget.findMany({ where: { campaignId: input.campaignId, phoneKey: { in: keys } }, select: { phoneKey: true } }),
    db.dncNumber.findMany({ where: { phoneKey: { in: keys } }, select: { phoneKey: true } }),
    db.callTarget.findMany({ where: { campaignId: { not: input.campaignId }, phoneKey: { in: keys }, attempts: { gt: 0 } }, select: { phoneKey: true } }),
    db.lead.findMany({ where: { phoneKey: { in: keys } }, select: { phoneKey: true } }),
  ]);
  const uniq = (a: { phoneKey: string | null }[]) => [...new Set(a.map((x) => x.phoneKey!).filter(Boolean))];
  return { inCampaign: uniq(inCamp), dnc: uniq(dnc), otherCalled: uniq(other), leads: uniq(leads) };
}

/** The agent ends their calling day. With no lead made, or a daily target missed, a reason is required; the
 * manager and call supervisors are told. Calling can continue afterwards (the day just shows as ended). */
export async function endCallingDay(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "calls", "edit")) return { error: "You don't have the dialer." };
  if ((await (await import("@/lib/features")).disabledFeatures()).has("calls-endday")) return { error: "Ending the day is switched off." };
  const { pkDay, agentDay } = await import("@/lib/call-daily");
  const { END_REASONS, endDayCheck } = await import("@/lib/call-goals");
  const day = pkDay();
  const s = await agentDay(user.id, day.start, day.end);
  const chk = await endDayCheck(user.id, day.date, s.leads, s.interested);
  const reason = (END_REASONS as readonly string[]).includes(str(fd, "reason")) ? str(fd, "reason") : null;
  const note = str(fd, "note").slice(0, 1000) || null;
  if (chk.needsReason && !reason) return { error: `Pick a reason: ${[chk.noLead && "no lead made today", ...chk.missed.map((m) => `target missed (${m})`)].filter(Boolean).join(", ")}.` };
  if (reason === "Other" && !note) return { error: "Write what happened." };
  await db.callDayNote.upsert({ where: { agentId_date: { agentId: user.id, date: day.date } }, update: { endedAt: new Date(), endReason: reason, endNote: note }, create: { agentId: user.id, date: day.date, feedback: "", endedAt: new Date(), endReason: reason, endNote: note } });
  const { notify } = await import("@/lib/notify");
  const line = `${s.calls} calls · ${s.reached} reached · ${s.interested} interested · ${s.leads} lead(s)${chk.missed.length ? ` · missed: ${chk.missed.join(", ")}` : ""}${reason ? `\nReason: ${reason}${note ? ` — ${note}` : ""}` : ""}`;
  const to = new Set<string>();
  const emp = await db.employee.findUnique({ where: { userId: user.id }, select: { manager: { select: { userId: true } } } });
  if (emp?.manager?.userId) to.add(emp.manager.userId);
  for (const u of await db.user.findMany({ where: { active: true, roles: { some: { role: { permissions: { some: { module: "calls", action: "assign", scope: "all" } } } } } }, select: { id: true } })) to.add(u.id);
  to.delete(user.id);
  for (const id of to) await notify(id, `${user.name} ended the calling day${chk.needsReason ? " (target / no lead)" : ""}`, { body: line, link: "/calls/targets" }).catch(() => {});
  await audit(user.id, "update", "callDayNote", null, `Ended calling day: ${line}`);
  revalidatePath("/calls");
  return { ok: true, message: "Day ended. Your manager has been told." };
}

/** Calls → Manage → Result buttons: the owner's own dialer buttons (names, order, hidden, new ones). */
export async function saveOutcomeSettings(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !manager(user)) return { error: "Only Super Admin or calling supervisors can change the buttons." };
  let raw: { order?: unknown; hidden?: unknown; labels?: unknown; custom?: unknown };
  try { raw = JSON.parse(str(fd, "settings")); } catch { return { error: "Couldn't read the buttons." }; }
  const { OUTCOMES: BUILT_IN, OUTCOME_SETTINGS_KEY, loadOutcomeSettings } = await import("@/lib/calls");
  const builtIn = new Set<string>(BUILT_IN.map((o) => o.value));
  const tones = new Set(["green", "blue", "teal", "amber", "red", "violet", "slate"]);
  const custom = (Array.isArray(raw.custom) ? raw.custom : []).slice(0, 20).map((c: Record<string, unknown>) => ({
    value: String(c.value ?? "").replace(/[^a-z0-9_]/g, "").slice(0, 40), label: String(c.label ?? "").trim().slice(0, 40),
    tone: tones.has(String(c.tone)) ? String(c.tone) : "blue", reached: !!c.reached, after: ["done", "retry", "dnc"].includes(String(c.after)) ? String(c.after) : "done",
  })).filter((c) => c.value.startsWith("c_") && c.label && !builtIn.has(c.value));
  const known = new Set([...builtIn, ...custom.map((c) => c.value)]);
  const labels = Object.fromEntries(Object.entries((raw.labels && typeof raw.labels === "object" ? raw.labels : {}) as Record<string, unknown>).filter(([k, v]) => builtIn.has(k) && String(v).trim()).map(([k, v]) => [k, String(v).trim().slice(0, 40)]));
  const order = (Array.isArray(raw.order) ? raw.order : []).map(String).filter((v) => known.has(v));
  const hidden = (Array.isArray(raw.hidden) ? raw.hidden : []).map(String).filter((v) => known.has(v));
  if (order.filter((v) => !hidden.includes(v)).length < 2) return { error: "Keep at least two buttons on the dialer." };
  const value = JSON.stringify({ order, hidden, labels, custom });
  await db.setting.upsert({ where: { key: OUTCOME_SETTINGS_KEY }, update: { value }, create: { key: OUTCOME_SETTINGS_KEY, value } });
  await loadOutcomeSettings(true);
  await audit(user.id, "update", "setting", null, `Changed the dialer result buttons (${custom.length} own button(s), ${hidden.length} hidden)`);
  refresh(); revalidatePath("/calls/outcomes");
  return { ok: true, message: "Saved. Agents see the new buttons on their next number." };
}

/** Calls → Numbers: an action on the ticked numbers, or (all=1) on every number matching the filters. */
export async function numbersAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !manager(user)) return { error: "Only calling supervisors can change numbers." };
  const { applyToNumbers, pickFilters } = await import("@/lib/call-numbers");
  const ids = [...new Set(fd.getAll("ids").map(String).filter(Boolean))];
  const all = str(fd, "all") === "1";
  if (all && ["delete", "dnc"].includes(str(fd, "op")) && str(fd, "sure").trim().toUpperCase() !== "DELETE") return { error: "Type DELETE in the box to remove or DNC every matching number." };
  if (all || ids.length >= 5) await (await import("@/lib/data-safety")).safetySnapshot("calls", `numbers ${str(fd, "op")}`);
  const filters = all ? pickFilters(Object.fromEntries([...fd.entries()].filter(([k]) => k.startsWith("f_")).map(([k, v]) => [k.slice(2), String(v)]))) : undefined;
  const value = ["new_batch", "fresh"].includes(str(fd, "op")) ? (all ? `${str(fd, "batchName")}|${str(fd, "value")}` : `${str(fd, "value")}|${str(fd, "value2")}`) : str(fd, "value");
  const r = await applyToNumbers(str(fd, "op"), value, all ? { filters } : { ids }, { id: user.id, name: user.name });
  if ("error" in r) return { error: r.error };
  await audit(user.id, "update", "callTarget", null, `Numbers: ${str(fd, "op")} on ${r.n} number(s)${all ? " (all matching a filter)" : ""}`);
  refresh(); revalidatePath("/calls/numbers"); revalidatePath("/calls/campaigns/[id]", "page");
  return { ok: true, message: r.message };
}

/**
 * Calls → campaign → Batches, ticked: give to an agent, unassign, merge into one named batch, call all again,
 * mark completed / reopen, dissolve (numbers back to unassigned), or delete with their numbers. A batch's 2nd round
 * goes along with it.
 */
export async function bulkBatches(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin && !manager(user)) return { error: "Only calling supervisors can change batches." };
  const picked = [...new Set(fd.getAll("ids").map(String).filter(Boolean))];
  if (!picked.length) return { error: "Tick some batches first." };
  const op = str(fd, "op"), value = str(fd, "value");
  const kids = await db.callBatch.findMany({ where: { parentId: { in: picked } }, select: { id: true } });
  const ids = [...new Set([...picked, ...kids.map((k) => k.id)])];
  const batches = await db.callBatch.findMany({ where: { id: { in: ids } }, select: { id: true, campaignId: true, name: true, parentId: true } });
  if (!batches.length) return { error: "Those batches are gone." };
  if (["delete", "dissolve", "merge"].includes(op)) await (await import("@/lib/data-safety")).safetySnapshot("calls", `batches ${op}`);
  const open = { status: { in: ["new", "retry", "callback"] } };
  let msg = "";
  if (op === "assign" || op === "unassign") {
    const to = op === "assign" ? (await db.user.findFirst({ where: { id: value, active: true }, select: { id: true, name: true } })) : null;
    if (op === "assign" && !to) return { error: "Choose the agent." };
    await db.callBatch.updateMany({ where: { id: { in: ids } }, data: { assigneeId: to?.id ?? null, ...(to ? { givenById: user.id } : {}) } });
    await db.callTarget.updateMany({ where: { batchId: { in: ids }, ...open }, data: { assigneeId: to?.id ?? null, ...(to ? { givenById: user.id, givenAt: new Date() } : {}) } });
    if (to && to.id !== user.id) await (await import("@/lib/notify")).notify(to.id, `${user.name} gave you ${picked.length} batch(es)`, { body: batches.filter((b) => !b.parentId).map((b) => b.name).join(", ").slice(0, 300), link: "/calls" }).catch(() => {});
    msg = to ? `given to ${to.name}` : "unassigned (numbers stay in their batches)";
  } else if (op === "duplicate") {
    // Same numbers, a second batch for another agent: both keep their own calls and results.
    const to = await db.user.findFirst({ where: { id: value, active: true }, select: { id: true, name: true } });
    if (!to) return { error: "Choose the agent to give the copy to." };
    let made = 0, copied = 0;
    for (const b of batches.filter((x) => picked.includes(x.id))) {
      const rows = await db.callTarget.findMany({ where: { batchId: b.id, status: { not: "dnc" } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { name: true, phone: true, phoneKey: true, extra: true, rowNo: true, position: true, bestHour: true } });
      if (!rows.length) continue;
      const no = (await db.callBatch.count({ where: { campaignId: b.campaignId, parentId: null, NOT: { name: { startsWith: "2nd round" } } } })) + 1;
      const base = b.name.replace(/^Batch \d+ · /, "").replace(/ · [^·]+$/, "") || b.name;
      const nb = await db.callBatch.create({ data: { campaignId: b.campaignId, name: `Batch ${no} · ${base} (copy) · ${to.name}`.slice(0, 190), assigneeId: to.id, givenById: user.id } });
      const now = new Date();
      for (let i = 0; i < rows.length; i += 500) {
        copied += (await db.callTarget.createMany({ data: rows.slice(i, i + 500).map((r) => ({ ...r, campaignId: b.campaignId, batchId: nb.id, assigneeId: to.id, givenById: user.id, givenAt: now, status: "new" })) })).count;
      }
      made++;
    }
    if (!made) return { error: "Those batches have no numbers to copy." };
    await audit(user.id, "create", "callBatch", null, `Duplicated ${made} batch(es) (${copied} numbers) for ${to.name}`);
    if (to.id !== user.id) await (await import("@/lib/notify")).notify(to.id, `${user.name} gave you ${copied.toLocaleString()} number(s) to call`, { body: `${made} new batch(es). They're in your dialer now.`, link: "/calls" }).catch(() => {});
    refresh(); revalidatePath("/calls/campaigns/[id]", "page");
    return { ok: true, message: `${made} batch(es) copied for ${to.name}: ${copied.toLocaleString()} numbers, called fresh. The original batches keep their own results.` };
  } else if (op === "reset") {
    await db.callTarget.updateMany({ where: { batchId: { in: ids }, status: { not: "dnc" } }, data: { status: "new", outcome: null, attempts: 0, callbackAt: null } });
    await db.callBatch.updateMany({ where: { id: { in: ids } }, data: { completedAt: null } });
    msg = "set to call every number again";
  } else if (op === "complete" || op === "reopen") {
    await db.callBatch.updateMany({ where: { id: { in: ids } }, data: { completedAt: op === "complete" ? new Date() : null } });
    msg = op === "complete" ? "marked completed" : "opened again";
  } else if (op === "merge") {
    const name = value.trim().slice(0, 120);
    if (!name) return { error: "Type a name for the merged batch." };
    const camps = [...new Set(batches.map((b) => b.campaignId))];
    if (camps.length > 1) return { error: "Only batches of the same campaign can be merged." };
    const keep = await db.callBatch.create({ data: { campaignId: camps[0]!, name, givenById: user.id } });
    await db.callTarget.updateMany({ where: { batchId: { in: ids } }, data: { batchId: keep.id, round: 1, assigneeId: null } });
    await db.callBatch.deleteMany({ where: { id: { in: ids } } });
    msg = `merged into “${name}” (unassigned — give it to an agent)`;
  } else if (op === "dissolve") {
    await db.callTarget.updateMany({ where: { batchId: { in: ids } }, data: { batchId: null, assigneeId: null, round: 1 } });
    await db.callBatch.deleteMany({ where: { id: { in: ids } } });
    msg = "removed; their numbers are back to unassigned in the campaign";
  } else if (op === "delete") {
    const n = (await db.callTarget.deleteMany({ where: { batchId: { in: ids } } })).count;
    await db.callBatch.deleteMany({ where: { id: { in: ids } } });
    msg = `deleted with their ${n.toLocaleString()} number(s) (calls already made stay in History and Reports)`;
  } else return { error: "Choose what to do." };
  await audit(user.id, "update", "callBatch", null, `Batches ${op}: ${batches.filter((b) => !b.parentId).map((b) => b.name).join(", ").slice(0, 400)}`);
  for (const c of new Set(batches.map((b) => b.campaignId))) revalidatePath(`/calls/campaigns/${c}`);
  refresh();
  return { ok: true, message: `${picked.length} batch(es) ${msg}.` };
}

/** Calls → Campaigns → Groups: add or rename a group (name + colour). */
export async function saveCampaignGroup(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!manager(user)) return { error: "Only calling supervisors can manage groups." };
  const name = str(fd, "name").trim().slice(0, 80);
  if (!name) return { error: "Name the group." };
  const color = /^#[0-9a-f]{6}$/i.test(str(fd, "color")) ? str(fd, "color") : "#2F6FEB";
  const id = str(fd, "id");
  const clash = await db.callCampaignGroup.findFirst({ where: { name, ...(id && { id: { not: id } }) } });
  if (clash) return { error: "There's already a group with that name." };
  const g = id ? await db.callCampaignGroup.update({ where: { id }, data: { name, color } })
    : await db.callCampaignGroup.create({ data: { name, color, sortOrder: await db.callCampaignGroup.count() } });
  const add = fd.getAll("campaignIds").map(String).filter(Boolean);
  if (add.length) await db.callCampaign.updateMany({ where: { id: { in: add } }, data: { groupId: g.id } });
  await audit(user.id, id ? "update" : "create", "callCampaignGroup", g.id, `Campaign group ${name}`);
  refresh();
  return { ok: true, message: id ? "Group saved." : `Group ${name} added${add.length ? ` with ${add.length} campaign(s)` : ""}.` };
}

/** Deletes a group; its campaigns stay, with no group. */
export async function deleteCampaignGroup(fd: FormData) {
  const user = await requireUser();
  if (!manager(user)) return;
  const g = await db.callCampaignGroup.findUnique({ where: { id: str(fd, "id") } });
  if (!g) return;
  await db.callCampaignGroup.delete({ where: { id: g.id } });
  await audit(user.id, "delete", "callCampaignGroup", g.id, `Deleted campaign group ${g.name} (campaigns kept)`);
  refresh();
  redirect("/calls/campaigns");
}
