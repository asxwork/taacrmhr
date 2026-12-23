import { Clock, MessageCircle, Phone, PhoneMissed, Sparkles, UserRound, Footprints, Flag, StickyNote, Users } from "lucide-react";
import { cn } from "@/lib/utils";

type Touch = { at: Date; kind: string; label: string; by?: string | null };
const ICON: Record<string, typeof Phone> = { created: Sparkles, assigned: UserRound, stage: Flag, call: Phone, missed: PhoneMissed, whatsapp: MessageCircle, meeting: Users, visit: Footprints, note: StickyNote, task: Clock };
const TONE: Record<string, string> = { created: "bg-navy-900 text-white", assigned: "bg-slate-100 text-slate-700", stage: "bg-violet-50 text-violet-700", call: "bg-sky-50 text-sky-700", missed: "bg-red-50 text-red-700", whatsapp: "bg-emerald-50 text-emerald-700", meeting: "bg-amber-50 text-amber-800", visit: "bg-teal-50 text-teal-700", note: "bg-slate-50 text-slate-600", task: "bg-slate-50 text-slate-600" };

const gap = (ms: number) => {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
};
const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Lead journey: every touch on one line — created, assigned, calls, WhatsApp, visits, stage changes — with the time
 * between each, so you see at a glance how fast the lead was handled and where it waited. The first gap (created →
 * first contact) is the speed to lead.
 */
export function LeadJourney({ createdAt, events, activities }: {
  createdAt: Date;
  events: { kind: string; at: Date; toName: string | null; byName: string | null }[];
  activities: { type: string; subject: string; doneAt: Date | null; owner?: { name: string } | null }[];
}) {
  const touches: Touch[] = [{ at: createdAt, kind: "created", label: "Lead came in" }];
  for (const e of events) {
    if (e.kind === "assigned" && e.toName) touches.push({ at: e.at, kind: "assigned", label: `Given to ${e.toName}`, by: e.byName });
    else if (e.kind === "stage" && e.toName) touches.push({ at: e.at, kind: "stage", label: `→ ${e.toName}`, by: e.byName });
  }
  for (const a of activities) {
    if (!a.doneAt) continue;
    const s = a.subject.toLowerCase();
    const kind = /whats ?app|wa\b/.test(s) ? "whatsapp" : a.type === "call" && /not answer|no answer|missed|busy|switched off|not respond/.test(s) ? "missed" : a.type in ICON ? a.type : "note";
    touches.push({ at: a.doneAt, kind, label: a.subject.length > 34 ? `${a.subject.slice(0, 34)}…` : a.subject, by: a.owner?.name });
  }
  touches.sort((a, b) => +a.at - +b.at);
  const firstContact = touches.find((t) => ["call", "missed", "whatsapp", "meeting", "visit"].includes(t.kind));
  const speed = firstContact ? +firstContact.at - +createdAt : null;
  if (touches.length < 2) return null;
  return (
    <div className="mb-4 rounded-2xl border border-line bg-surface/80 p-3 shadow-xs">
      <div className="mb-2 flex flex-wrap items-center gap-2 px-1 text-xs text-muted">
        <span className="font-semibold uppercase tracking-wider text-ink/70">Journey</span>
        <span>{touches.length} touches</span>
        {speed != null ? <span className={cn("rounded-full px-2 py-0.5 font-semibold", speed <= 15 * 60000 ? "bg-emerald-50 text-emerald-700" : speed <= 2 * 3600000 ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700")}>first contact after {gap(speed)}</span>
          : <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">not contacted yet</span>}
      </div>
      <ol className="thin-scroll flex items-center gap-1 overflow-x-auto pb-1">
        {touches.map((t, i) => {
          const Icon = ICON[t.kind] ?? StickyNote;
          const g = i > 0 ? +t.at - +touches[i - 1]!.at : 0;
          return (
            <li key={i} className="flex shrink-0 items-center gap-1">
              {i > 0 && <span className={cn("px-1 text-[10.5px] font-semibold tabular-nums", g > 3 * 864e5 ? "text-red-600" : g > 864e5 ? "text-amber-700" : "text-muted")}>— {gap(g)} —</span>}
              <span title={`${when(t.at)}${t.by ? ` · ${t.by}` : ""}`} className={cn("flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium", TONE[t.kind] ?? TONE.note)}>
                <Icon className="size-3.5 shrink-0" /><span className="max-w-[14rem] truncate">{t.label}</span><span className="opacity-60">{when(t.at).split(",")[0]}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
