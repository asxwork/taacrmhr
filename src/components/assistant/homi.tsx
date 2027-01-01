import { cn } from "@/lib/utils";

export type HomiMood = "idle" | "wave" | "listening" | "thinking" | "done" | "alert";

const ROOF = "M22 72 Q20 65 27 61 L73 25 Q80 19 87 25 L133 61 Q140 65 138 72 Q136 79 127 77 L33 77 Q24 79 22 72 Z";
const MINT = "#7fe0c8";

/**
 * Homi, the Ask AMS house bot: gold roof, cream body, navy screen face. The chimney light and the eyes show what it's
 * doing (listening, thinking, done, needs you). `small` drops the arms, feet and attic window for button sizes.
 */
export function Homi({ mood = "idle", size = 48, small, className, label }: { mood?: HomiMood; size?: number; small?: boolean; className?: string; label?: string }) {
  const light = mood === "alert" ? "#e8893a" : mood === "thinking" ? "#d4a547" : MINT;
  return (
    <svg width={size} height={size} viewBox="0 0 160 160" className={cn("homi shrink-0", mood === "idle" || mood === "wave" ? "homi-bob" : "", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {!small && <>
        <rect x="52" y="136" width="20" height="12" rx="6" fill="#b8862b" />
        <rect x="88" y="136" width="20" height="12" rx="6" fill="#b8862b" />
        <rect x="18" y="96" width="20" height="12" rx="6" fill="#f7ecd3" />
        <g className={mood === "wave" ? "homi-wave" : undefined} style={{ transformOrigin: "130px 104px" }}>
          <rect x="124" y="80" width="12" height="28" rx="6" fill="#f7ecd3" />
          <circle cx="130" cy="80" r="7" fill="#f7ecd3" />
        </g>
      </>}
      <rect x="32" y="66" width="96" height="76" rx="20" fill="#f7ecd3" />
      <rect x="104" y="28" width="14" height="28" rx="4" fill="#b8862b" />
      <circle cx="111" cy="20" r={small ? 8 : 6} fill={light} className={mood === "listening" || mood === "alert" ? "homi-glow" : undefined} />
      {mood === "listening" && !small && <>
        <path d="M100 12 Q111 2 122 12" fill="none" stroke={MINT} strokeWidth="3" strokeLinecap="round" className="homi-glow" />
        <path d="M95 7 Q111 -6 127 7" fill="none" stroke={MINT} strokeWidth="3" strokeLinecap="round" opacity=".5" className="homi-glow" />
      </>}
      <path d={ROOF} fill="#d4a547" />
      {!small && <>
        <path d="M40 66 L78 36" stroke="#f0cf85" strokeWidth="4" strokeLinecap="round" />
        <circle cx="80" cy="56" r="8" fill="#ffffff" stroke="#b8862b" strokeWidth="3" />
      </>}
      <rect x="46" y="86" width="68" height="40" rx="15" fill="#12244d" />
      {mood === "listening" ? <>
        <circle cx="65" cy="103" r="8" fill={MINT} /><circle cx="95" cy="103" r="8" fill={MINT} />
        <ellipse cx="80" cy="118" rx="5" ry="4" fill={MINT} />
      </> : mood === "thinking" ? <>
        <rect x="64" y="94" width="9" height="9" rx="4.5" fill={MINT} /><rect x="94" y="94" width="9" height="9" rx="4.5" fill={MINT} />
        <circle cx="70" cy="117" r="3" fill={MINT} className="homi-dot1" /><circle cx="80" cy="117" r="3" fill={MINT} className="homi-dot2" /><circle cx="90" cy="117" r="3" fill={MINT} className="homi-dot3" />
      </> : mood === "done" ? <>
        <path d="M58 106 Q65 96 72 106" fill="none" stroke={MINT} strokeWidth="4" strokeLinecap="round" />
        <path d="M88 106 Q95 96 102 106" fill="none" stroke={MINT} strokeWidth="4" strokeLinecap="round" />
        <path d="M70 113 Q80 123 90 113" fill={MINT} />
      </> : mood === "alert" ? <>
        <rect x="60" y="98" width="10" height="11" rx="5" fill={MINT} /><rect x="90" y="98" width="10" height="11" rx="5" fill={MINT} />
        <path d="M57 93 L70 96" stroke={MINT} strokeWidth="3" strokeLinecap="round" /><path d="M103 93 L90 96" stroke={MINT} strokeWidth="3" strokeLinecap="round" />
        <path d="M72 118 L88 118" stroke={MINT} strokeWidth="3" strokeLinecap="round" />
      </> : <>
        <rect x="60" y="96" width="10" height="14" rx="5" fill={MINT} className="homi-blink" /><rect x="90" y="96" width="10" height="14" rx="5" fill={MINT} className="homi-blink" />
        {!small && <><circle cx="67" cy="99" r="2" fill="#ffffff" /><circle cx="97" cy="99" r="2" fill="#ffffff" /></>}
        <path d="M72 116 Q80 122 88 116" fill="none" stroke={MINT} strokeWidth="3" strokeLinecap="round" />
      </>}
      {!small && (mood === "idle" || mood === "wave" || mood === "done") && <>
        <circle cx="48" cy="132" r="5" fill="#f2b8a0" /><circle cx="112" cy="132" r="5" fill="#f2b8a0" />
      </>}
    </svg>
  );
}

export const HOMI_MOOD_TEXT: Record<HomiMood, string> = {
  idle: "Ready", wave: "Hello!", listening: "Listening… speak now", thinking: "Thinking…", done: "Done", alert: "Needs you to confirm",
};
