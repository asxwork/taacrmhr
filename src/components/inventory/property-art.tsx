// The picture shown for a listing with no photo (or whose photo file is missing): a navy-and-gold illustration that
// matches the property type: house, apartment / building, plot, shop / office. Plain SVG, works on server and client.
import { cn } from "@/lib/utils";

type Kind = "house" | "apartment" | "plot" | "shop";
export const artKind = (type?: string | null): Kind => {
  const t = (type ?? "").toLowerCase();
  if (/plot|land|file/.test(t)) return "plot";
  if (/shop|office|commercial|warehouse|showroom/.test(t)) return "shop";
  if (/apartment|flat|penthouse|building|tower|portion/.test(t)) return "apartment";
  return "house";
};

const NAVY = "#0a223c", NAVY2 = "#1c3f63", GOLD = "#f9c877", GOLD2 = "#b8894a", SKY1 = "#e8eef6", SKY2 = "#f8fafc";

/** Fills its box (use inside a sized, relative container). `label` adds a small caption at the bottom. */
export function PropertyArt({ type, label, className }: { type?: string | null; label?: string | null; className?: string }) {
  const kind = artKind(type);
  return (
    <div className={cn("relative size-full overflow-hidden", className)} aria-hidden>
      <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
        <defs>
          <linearGradient id="pa-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={SKY1} /><stop offset="1" stopColor={SKY2} /></linearGradient>
          <linearGradient id="pa-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dfe7f1" /><stop offset="1" stopColor="#cfd9e6" /></linearGradient>
        </defs>
        <rect width="400" height="300" fill="url(#pa-sky)" />
        <circle cx="320" cy="72" r="26" fill={GOLD} opacity=".9" />
        <circle cx="320" cy="72" r="40" fill={GOLD} opacity=".18" />
        {/* far skyline */}
        <g fill={NAVY2} opacity=".1">
          <rect x="20" y="150" width="40" height="80" /><rect x="66" y="128" width="30" height="102" /><rect x="300" y="140" width="34" height="90" /><rect x="340" y="160" width="44" height="70" />
        </g>
        <rect y="228" width="400" height="72" fill="url(#pa-ground)" />
        <rect y="226" width="400" height="3" fill={NAVY} opacity=".12" />

        {kind === "house" && (
          <g>
            <rect x="112" y="150" width="176" height="78" rx="3" fill="#fff" stroke={NAVY} strokeOpacity=".15" />
            <path d="M100 154 L200 92 L300 154 Z" fill={NAVY} />
            <path d="M100 154 L200 92 L300 154" fill="none" stroke={GOLD} strokeWidth="4" strokeLinejoin="round" />
            <rect x="244" y="102" width="16" height="30" fill={NAVY2} />
            <rect x="184" y="182" width="32" height="46" rx="2" fill={GOLD} /><circle cx="209" cy="206" r="2" fill={NAVY} />
            <rect x="130" y="172" width="34" height="28" rx="2" fill={NAVY2} opacity=".85" /><path d="M147 172v28M130 186h34" stroke="#fff" strokeOpacity=".6" />
            <rect x="236" y="172" width="34" height="28" rx="2" fill={NAVY2} opacity=".85" /><path d="M253 172v28M236 186h34" stroke="#fff" strokeOpacity=".6" />
            <circle cx="78" cy="206" r="18" fill={NAVY2} opacity=".25" /><rect x="76" y="210" width="4" height="18" fill={NAVY2} opacity=".4" />
            <circle cx="324" cy="204" r="20" fill={NAVY2} opacity=".25" /><rect x="322" y="208" width="4" height="20" fill={NAVY2} opacity=".4" />
          </g>
        )}
        {kind === "apartment" && (
          <g>
            <rect x="150" y="70" width="100" height="158" rx="3" fill={NAVY} />
            <rect x="150" y="66" width="100" height="8" rx="2" fill={GOLD} />
            {[0, 1, 2, 3, 4, 5].map((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={164 + c * 26} y={86 + r * 22} width="18" height="13" rx="1.5" fill={(r + c) % 3 === 0 ? GOLD : "#fff"} opacity={(r + c) % 3 === 0 ? 0.95 : 0.25} />))}
            <rect x="188" y="206" width="24" height="22" fill={GOLD} />
            <rect x="96" y="128" width="58" height="100" rx="3" fill={NAVY2} />
            {[0, 1, 2, 3].map((r) => [0, 1].map((c) => <rect key={`l${r}${c}`} x={106 + c * 22} y={140 + r * 20} width="14" height="11" rx="1.5" fill="#fff" opacity=".3" />))}
            <rect x="246" y="146" width="58" height="82" rx="3" fill={NAVY2} />
            {[0, 1, 2].map((r) => [0, 1].map((c) => <rect key={`r${r}${c}`} x={256 + c * 22} y={158 + r * 20} width="14" height="11" rx="1.5" fill="#fff" opacity=".3" />))}
          </g>
        )}
        {kind === "plot" && (
          <g>
            <path d="M70 252 L130 196 L330 196 L370 252 Z" fill="#e9dcb8" stroke={GOLD2} strokeWidth="2" strokeDasharray="6 5" />
            {[90, 130, 170, 210, 250, 290, 330].map((x, i) => <rect key={x} x={x + i * 2} y={236 - (i % 2) * 2} width="4" height="18" fill={NAVY2} opacity=".5" />)}
            <path d="M220 104c-20 0-34 15-34 33 0 25 34 57 34 57s34-32 34-57c0-18-14-33-34-33Z" fill={NAVY} />
            <circle cx="220" cy="137" r="12" fill={GOLD} />
            <ellipse cx="220" cy="198" rx="22" ry="5" fill={NAVY} opacity=".15" />
          </g>
        )}
        {kind === "shop" && (
          <g>
            <rect x="110" y="120" width="180" height="108" rx="3" fill="#fff" stroke={NAVY} strokeOpacity=".15" />
            <rect x="104" y="96" width="192" height="26" rx="3" fill={NAVY} />
            <rect x="160" y="102" width="80" height="14" rx="2" fill={GOLD} opacity=".9" />
            {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${110 + i * 22.5} 122 h22.5 v14 a11.25 11.25 0 0 1 -22.5 0 Z`} fill={i % 2 ? GOLD : NAVY2} />)}
            <rect x="124" y="156" width="70" height="56" rx="2" fill={NAVY2} opacity=".85" /><path d="M124 168h70" stroke="#fff" strokeOpacity=".35" />
            <rect x="210" y="156" width="64" height="72" rx="2" fill={GOLD} /><path d="M242 156v72" stroke={NAVY} strokeOpacity=".3" />
          </g>
        )}
      </svg>
      {label && <span className="absolute inset-x-0 bottom-2 text-center text-[11px] font-medium text-navy-900/60">{label}</span>}
    </div>
  );
}
