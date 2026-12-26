import { db } from "./db";
import { cleanProcess, DEFAULT_PROCESS, stepMinutes, type LeadProcess } from "./lead-process-shared";

export const PROCESS_KEY = "crm.contactProcess";

export async function leadProcess(): Promise<LeadProcess> {
  const row = await db.setting.findUnique({ where: { key: PROCESS_KEY } });
  if (!row?.value) return DEFAULT_PROCESS;
  try { return cleanProcess(JSON.parse(row.value)); } catch { return DEFAULT_PROCESS; }
}

/**
 * Where a lead is in the contact process. Each logged try is a LeadEvent "process" (fromName = step id,
 * toName = outcome label); the process ends with a "process-end" event (good outcome, stop, or all steps done).
 */
export async function processState(leadId: string, createdAt: Date, p?: LeadProcess) {
  const proc = p ?? await leadProcess();
  const evs = await db.leadEvent.findMany({ where: { leadId, kind: { in: ["process", "process-end"] } }, orderBy: { at: "asc" } });
  const ended = evs.find((e) => e.kind === "process-end") ?? null;
  const tries = evs.filter((e) => e.kind === "process");
  const index = Math.min(tries.length, proc.steps.length);
  const step = ended || index >= proc.steps.length ? null : proc.steps[index]!;
  const dueAt = step ? new Date(+createdAt + stepMinutes(step) * 60_000) : null;
  return { proc, tries: tries.map((t) => ({ stepId: t.fromName ?? "", outcome: t.toName ?? "", by: t.byName, at: t.at })), index, step, dueAt, ended: ended ? { at: ended.at, why: ended.toName ?? "" } : null };
}
