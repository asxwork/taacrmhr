// Lead contact process (shared with the browser; no database here). The steps an agent follows with a new lead,
// and the outcome buttons after each try. Super Admins / CRM managers change it in Settings → CRM → Contact process.

export type ProcessChannel = "call" | "whatsapp" | "email" | "meeting";
export type ProcessStep = { id: string; title: string; channel: ProcessChannel; after: number; unit: "min" | "hour" | "day"; tip: string; message: string };
/** next: go on to the next step · followup: stop the process and plan a call in `days` · stop: end the process. */
export type ProcessOutcome = { id: string; label: string; action: "next" | "followup" | "stop"; days: number; statusId: string; needNote: boolean; good: boolean };
export type LeadProcess = { on: boolean; steps: ProcessStep[]; outcomes: ProcessOutcome[] };

export const CHANNELS: { value: ProcessChannel; label: string }[] = [
  { value: "call", label: "Call" }, { value: "whatsapp", label: "WhatsApp" }, { value: "email", label: "Email" }, { value: "meeting", label: "Meeting" },
];

/** The built-in process, a common real-estate standard: fast first call, WhatsApp if no answer, then retries. */
export const DEFAULT_PROCESS: LeadProcess = {
  on: true,
  steps: [
    { id: "s1", title: "First call", channel: "call", after: 5, unit: "min", tip: "Call within 5 minutes. Introduce yourself and The Advisor Associates, then ask budget, area, property type and when they want to buy.", message: "" },
    { id: "s2", title: "WhatsApp intro", channel: "whatsapp", after: 10, unit: "min", tip: "No answer? Send the intro on WhatsApp so they know who called.", message: "Assalam o Alaikum {name}, this is {agent} from The Advisor Associates about your property enquiry. When is a good time to call you?" },
    { id: "s3", title: "Second call", channel: "call", after: 3, unit: "hour", tip: "Try again later the same day, at a different time.", message: "" },
    { id: "s4", title: "Next-day call", channel: "call", after: 1, unit: "day", tip: "Call the next day. Mornings and evenings answer best.", message: "" },
    { id: "s5", title: "Day 3 call", channel: "call", after: 3, unit: "day", tip: "One more try on day 3.", message: "" },
    { id: "s6", title: "Last message", channel: "whatsapp", after: 7, unit: "day", tip: "Last try: a short WhatsApp asking if they're still looking.", message: "Hi {name}, {agent} from The Advisor Associates again. Are you still looking for a property? Reply anytime and I'll share the best options." },
  ],
  outcomes: [
    { id: "o1", label: "Talked: interested", action: "followup", days: 1, statusId: "", needNote: true, good: true },
    { id: "o2", label: "Talked: call later", action: "followup", days: 2, statusId: "", needNote: true, good: true },
    { id: "o3", label: "No answer", action: "next", days: 0, statusId: "", needNote: false, good: false },
    { id: "o4", label: "Busy / switched off", action: "next", days: 0, statusId: "", needNote: false, good: false },
    { id: "o5", label: "Not interested", action: "stop", days: 0, statusId: "", needNote: true, good: false },
  ],
};

/** Minutes from the lead's arrival to a step: each step's wait counts from the lead's arrival. */
export const stepMinutes = (s: Pick<ProcessStep, "after" | "unit">) => s.after * (s.unit === "day" ? 1440 : s.unit === "hour" ? 60 : 1);

export const fillMessage = (t: string, v: { name: string; agent: string }) => t.replace(/\{name\}/g, v.name.split(" ")[0] || v.name).replace(/\{agent\}/g, v.agent.split(" ")[0] || v.agent);

export function cleanProcess(raw: unknown): LeadProcess {
  const r = (raw ?? {}) as Partial<LeadProcess>;
  const ch = (c: unknown): ProcessChannel => (["call", "whatsapp", "email", "meeting"].includes(c as string) ? (c as ProcessChannel) : "call");
  const unit = (u: unknown): ProcessStep["unit"] => (u === "hour" || u === "day" ? u : "min");
  const n = (x: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
  const s = (x: unknown, max: number) => String(x ?? "").slice(0, max);
  const steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 12).map((x, i) => ({ id: s(x.id, 20) || `s${i + 1}`, title: s(x.title, 60).trim() || `Step ${i + 1}`, channel: ch(x.channel), after: n(x.after, 999), unit: unit(x.unit), tip: s(x.tip, 400), message: s(x.message, 600) }));
  const outcomes = (Array.isArray(r.outcomes) ? r.outcomes : []).slice(0, 10).map((x, i) => ({ id: s(x.id, 20) || `o${i + 1}`, label: s(x.label, 40).trim() || `Outcome ${i + 1}`, action: (["next", "followup", "stop"].includes(x.action as string) ? x.action : "next") as ProcessOutcome["action"], days: n(x.days, 60), statusId: s(x.statusId, 40), needNote: !!x.needNote, good: !!x.good }));
  return { on: r.on !== false, steps: steps.length ? steps : DEFAULT_PROCESS.steps, outcomes: outcomes.length ? outcomes : DEFAULT_PROCESS.outcomes };
}
