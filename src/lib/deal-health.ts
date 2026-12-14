// Deal health and the handover checklist. Client-safe (no database).
import { requiredDocs } from "./deal-docs";

export const HANDOVER_STEPS = [
  ["payment", "Final payment cleared"],
  ["possession", "Possession / allotment letter given"],
  ["keys", "Keys handed over"],
  ["utilities", "Electricity, gas & water transferred"],
  ["noc", "Society / maintenance NOC"],
  ["feedback", "Client feedback taken"],
] as const;
export type HandoverKey = (typeof HANDOVER_STEPS)[number][0];
export type Handover = Partial<Record<HandoverKey, { done: boolean; by?: string; at?: string }>>;
export const readHandover = (json: string | null | undefined): Handover => { try { return json ? (JSON.parse(json) as Handover) : {}; } catch { return {}; } };

export const SPLIT_ROLES = [["agent", "Agent"], ["csr", "CSR agent"], ["partner", "Partner / broker"], ["other", "Other"]] as const;

type DealForHealth = {
  stage: { kind: string; name: string };
  pipeline: { name: string };
  stageChangedAt: Date;
  closedAt: Date | null;
  downPaymentDue: Date | null;
  downPaymentPaidAt: Date | null;
  documents: { kind: string }[];
  handover: string | null;
  paymentPlan: { items: { dueDate: Date; amount: number; paidAmount: number }[] } | null;
};

/**
 * Red / amber / green from what can go wrong on a deal: payments overdue, stuck in a stage, papers missing and (once
 * closed) the handover not done. Each problem takes points off 100; the reasons say what to fix.
 */
export function dealHealth(d: DealForHealth, now = new Date()) {
  const reasons: { text: string; weight: number }[] = [];
  const day = 86_400_000;
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  if (d.stage.kind === "lost") return { score: null, tone: "slate" as const, label: "Cancelled", reasons: [] as string[] };

  const overdue = (d.paymentPlan?.items ?? []).filter((i) => i.paidAmount < i.amount && i.dueDate < today);
  if (overdue.length) {
    const late = Math.max(...overdue.map((i) => Math.floor((+today - +i.dueDate) / day)));
    reasons.push({ text: `${overdue.length} installment${overdue.length === 1 ? "" : "s"} overdue (up to ${late} days)`, weight: late > 30 ? 40 : 25 });
  }
  if (d.downPaymentDue && !d.downPaymentPaidAt && d.downPaymentDue < today) reasons.push({ text: `Down payment ${Math.floor((+today - +d.downPaymentDue) / day)} days late`, weight: 30 });

  if (d.stage.kind === "open") {
    const days = Math.floor((+now - +d.stageChangedAt) / day);
    if (days > 45) reasons.push({ text: `${days} days in ${d.stage.name}`, weight: 25 });
    else if (days > 21) reasons.push({ text: `${days} days in ${d.stage.name}`, weight: 12 });
  }

  const have = new Set(d.documents.map((x) => x.kind));
  const missing = requiredDocs(d.pipeline.name).filter((k) => !have.has(k));
  if (missing.length) reasons.push({ text: `${missing.length} paper${missing.length === 1 ? "" : "s"} missing`, weight: d.stage.kind === "won" ? 20 : 8 });

  if (d.stage.kind === "won" && d.closedAt) {
    const h = readHandover(d.handover);
    const left = HANDOVER_STEPS.filter(([k]) => !h[k]?.done).length;
    const since = Math.floor((+now - +d.closedAt) / day);
    if (left && since > 14) reasons.push({ text: `Handover: ${left} step${left === 1 ? "" : "s"} left`, weight: since > 60 ? 20 : 10 });
  }

  const score = Math.max(0, 100 - reasons.reduce((s, r) => s + r.weight, 0));
  const tone = score >= 80 ? ("green" as const) : score >= 55 ? ("amber" as const) : ("red" as const);
  return { score, tone, label: tone === "green" ? "Healthy" : tone === "amber" ? "Needs attention" : "At risk", reasons: reasons.sort((a, b) => b.weight - a.weight).map((r) => r.text) };
}

/** Follow-up plans for a lead: call on these days from today (Leads → Follow-up plan). */
export const CADENCES = [
  ["standard", "Standard: day 1, 3, 7, 14", [1, 3, 7, 14]],
  ["fast", "Hot lead: today, day 1, 2, 4, 7", [0, 1, 2, 4, 7]],
  ["slow", "Slow: day 3, 10, 30, 60", [3, 10, 30, 60]],
] as const;
