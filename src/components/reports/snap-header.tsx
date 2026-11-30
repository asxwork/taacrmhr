/** Branded strip that appears only on the copied / downloaded report picture (not on screen). */
export function SnapHeader({ title, sub }: { title: string; sub?: string }) {
  return (
    <div data-snap-only="flex" style={{ display: "none" }} className="mb-5 items-center justify-between rounded-2xl bg-navy-950 px-6 py-4 text-white">
      <div>
        <p className="text-[11px] uppercase tracking-[0.18em] text-gold-400">The Advisor Associates · AMS</p>
        <p className="font-display text-2xl font-semibold">{title}</p>
      </div>
      {sub && <p className="text-right text-sm text-white/70">{sub}</p>}
    </div>
  );
}
