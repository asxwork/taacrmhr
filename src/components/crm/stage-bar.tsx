"use client";

// The stage bar at the top of a lead / deal (Dec 2026 style): numbered steps on one progress track, filled up to the
// current stage in its colour. Side stages (On Hold) sit apart as a pill, and ask for remarks before moving.
import { useRef, useState } from "react";
import { Lock, PauseCircle } from "lucide-react";
import { color } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";

export type StageStep = { id: string; name: string; color: string; locked?: boolean; systemKey?: string | null };

export function StageBar({
  steps,
  currentId,
  action,
  hidden,
  disabled,
  size = "sm",
  after,
}: {
  /** locked: shown but not clickable (stages only automations set, e.g. Not Contacted). systemKey "hold" = side stage with remarks. */
  steps: StageStep[];
  currentId: string;
  action: (fd: FormData) => Promise<void>;
  hidden: Record<string, string>;
  disabled?: boolean;
  /** "lg" is the full-width bar at the top of a record page. */
  size?: "sm" | "lg";
  /** Extra content after the steps (e.g. a "Close lead" menu). */
  after?: React.ReactNode;
}) {
  const flow = steps.filter((s) => s.systemKey !== "hold");
  const side = steps.filter((s) => s.systemKey === "hold");
  const currentIndex = flow.findIndex((s) => s.id === currentId);
  const onSide = side.find((s) => s.id === currentId);
  const active = color(flow[currentIndex]?.color ?? onSide?.color ?? "slate");
  const [asking, setAsking] = useState<StageStep | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const lg = size === "lg";

  return (
    <form ref={form} action={action} className="min-w-0">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className={cn("flex items-stretch gap-2 rounded-xl border border-line bg-surface p-1.5 shadow-xs", onSide && "opacity-95")}>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {flow.map((s, i) => {
            const reached = !onSide && currentIndex >= 0 && i <= currentIndex;
            const current = s.id === currentId;
            return (
              <button
                key={s.id}
                name="stepId"
                value={s.id}
                formNoValidate
                disabled={disabled || current || s.locked}
                title={s.locked ? `${s.name}: set by automations` : `Move to ${s.name}`}
                className={cn(
                  "group flex min-w-0 flex-1 flex-col gap-1.5 rounded-lg text-left transition disabled:cursor-default",
                  lg ? "min-w-28 px-2.5 pb-2 pt-1.5" : "min-w-24 px-2 pb-1.5 pt-1",
                  current ? "bg-canvas ring-1 ring-inset ring-navy-900/10" : "enabled:hover:bg-canvas",
                )}
              >
                <span className={cn("h-1.5 w-full rounded-full transition", reached ? active.bar : "bg-black/[0.07] group-enabled:group-hover:bg-black/15")} />
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold tabular-nums",
                    current ? cn(active.bar, active.on) : reached ? "bg-navy-900/10 text-ink" : "bg-black/5 text-muted")}>
                    {s.locked ? <Lock className="size-2.5" /> : i + 1}
                  </span>
                  <span className={cn("min-w-0 leading-tight", lg ? "line-clamp-2 text-[13px]" : "truncate text-xs", current ? "font-semibold text-ink" : reached ? "font-medium text-ink/90" : "text-ink/60")}>{s.name}</span>
                </span>
              </button>
            );
          })}
        </div>
        {side.map((s) => {
          const current = s.id === currentId;
          return (
            <button
              key={s.id}
              type="button"
              disabled={disabled || current}
              onClick={() => setAsking(s)}
              title={current ? `${s.name} now` : `Put on hold (asks for remarks)`}
              className={cn("flex shrink-0 items-center gap-1.5 self-center rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-default",
                current ? cn(color(s.color).bar, color(s.color).on, "border-transparent") : "border-line text-ink/70 enabled:hover:border-navy-900/30 enabled:hover:text-ink")}
            >
              <PauseCircle className="size-3.5" /> {s.name}
            </button>
          );
        })}
        {after}
      </div>
      {asking && (
        <div className="mt-2 rounded-xl border border-line bg-surface p-3 shadow-sm">
          <label className="block text-sm font-medium" htmlFor="stage-note">Why is this lead going {asking.name}?</label>
          <textarea id="stage-note" name="note" required autoFocus rows={2} maxLength={1000} placeholder="e.g. Client is abroad until March, call back after Eid" className="input mt-1.5 w-full" />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setAsking(null)} className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-canvas">Cancel</button>
            <button name="stepId" value={asking.id} className="rounded-lg bg-navy-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-navy-800">Put {asking.name.toLowerCase()}</button>
          </div>
        </div>
      )}
    </form>
  );
}
