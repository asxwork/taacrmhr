import Link from "@/components/link";
import { Bath, BedDouble, MapPin, MessageCircle, RotateCcw, Ruler, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { CardPhotos } from "@/components/inventory/card-photos";
import { PropertyArt } from "@/components/inventory/property-art";
import { EmptyState } from "@/components/ui";
import { hrefWith } from "@/components/crm/bits";
import { fmtPKR, parseAmount } from "@/lib/crm-shared";
import { UNIT_TYPES } from "@/lib/inventory-shared";
import { areaNames, sizeLabel, unitLabel } from "@/lib/inventory";
import { descriptionOf, findLeadMatches, leadDefaults, parseRequirement, type MatchFilters } from "@/lib/lead-matches";
import { APP_URL } from "@/lib/notify";
import { unitToken } from "@/lib/unit-public";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/auth";

export type MatchSP = { mk?: string; mp?: string; mt?: string; ma?: string; mb?: string; mmin?: string; mmax?: string; mnb?: string; mq?: string; ms?: string };
const KINDS = [["all", "All"], ["listings", "Listings"], ["units", "Project units"]] as const;
const SORTS = [["best", "Best match"], ["price", "Price: low to high"], ["-price", "Price: high to low"], ["new", "Newest"]] as const;

/** The lead's "Matching units" tab: filters (starting from the client's request), score and reasons, photo cards. */
export async function MatchingUnits({ user, lead, sp, path, budgetVisible, phone, canShare }: {
  user: SessionUser; path: string; budgetVisible: boolean; phone: string | null; canShare: boolean;
  lead: { name: string; interest: string | null; propertyType: string | null; location: string | null; budgetMin: number | null; budgetMax: number | null; projectId: string | null; notes: string | null; sourceInfo: string | null };
  sp: MatchSP;
}) {
  const d = leadDefaults(lead);
  const pick = (v: string | undefined, def: string | null) => (v === undefined ? def : v === "any" ? null : v);
  const f: MatchFilters = {
    kind: (KINDS.some(([k]) => k === sp.mk) ? sp.mk : "all") as MatchFilters["kind"],
    purpose: sp.mp === "rent" || sp.mp === "sale" ? sp.mp : d.purpose,
    type: pick(sp.mt, d.type), area: pick(sp.ma, null), beds: Number(sp.mb) || null,
    min: sp.mnb ? null : sp.mmin ? parseAmount(sp.mmin) : d.min,
    max: sp.mnb ? null : sp.mmax ? parseAmount(sp.mmax) : d.max,
    q: sp.mq?.trim() || null, sort: (SORTS.some(([k]) => k === sp.ms) ? sp.ms : "best") as MatchFilters["sort"],
  };
  const [{ items, total }, areas] = await Promise.all([findLeadMatches(user, lead, f), areaNames()]);
  const tokens = canShare ? await Promise.all(items.map((m) => unitToken(m.unit.id, "public"))) : [];
  const keep = { tab: "units", ...sp };
  const changed = Object.entries(sp).some(([, v]) => v);
  const request = [lead.interest === "rent" ? "Rent" : lead.interest === "invest" ? "Invest" : "Buy", lead.propertyType, lead.location,
    budgetVisible && (lead.budgetMin || lead.budgetMax) ? (lead.budgetMin && lead.budgetMax && lead.budgetMin !== lead.budgetMax ? `${fmtPKR(lead.budgetMin)} – ${fmtPKR(lead.budgetMax, { prefix: false })}` : fmtPKR(lead.budgetMax ?? lead.budgetMin)) : null].filter(Boolean);
  const desc = parseRequirement(descriptionOf(lead));
  const fromDesc = [desc.rent ? "Rent" : null, desc.type, desc.beds ? `${desc.beds} bed` : null, desc.size, budgetVisible && desc.max ? (desc.min && desc.min !== desc.max ? `${fmtPKR(desc.min)} – ${fmtPKR(desc.max, { prefix: false })}` : fmtPKR(desc.max)) : null, ...desc.words.slice(0, 4)].filter(Boolean) as string[];
  const wa = (phone ?? "").replace(/\D/g, "").replace(/^0/, "92");
  const first = lead.name.split(" ")[0];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <Sparkles className="size-4 text-violet-600" />
          <span className="text-muted">{first} is looking for</span>
          {request.length ? request.map((r) => <span key={String(r)} className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-900 ring-1 ring-violet-200">{r}</span>) : <span className="text-muted">— nothing filled in yet. Add type, location or budget on the lead for better matches.</span>}
          {changed && <Link href={hrefWith(path, {}, { tab: "units" })} scroll={false} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-navy-900 hover:underline"><RotateCcw className="size-3.5" /> Back to {first}&apos;s request</Link>}
        </div>
        {fromDesc.length > 0 && (
          <div className="-mt-1 mb-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted">Matched first by the description:</span>
            {fromDesc.map((w) => <span key={w} className="rounded-md bg-sky-50 px-1.5 py-0.5 font-medium text-sky-900 ring-1 ring-sky-200">{w}</span>)}
          </div>
        )}
        <AutoFilterForm className="space-y-2.5">
          <input type="hidden" name="tab" value="units" />
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input name="mq" defaultValue={sp.mq} placeholder="Search title, project, area, unit no.…" aria-label="Search" className="input h-10 rounded-full pl-9" />
            </div>
            <div className="flex rounded-full bg-black/5 p-0.5 text-sm" role="tablist" aria-label="Listings or project units">
              {KINDS.map(([k, l]) => <Link key={k} href={hrefWith(path, keep, { mk: k === "all" ? undefined : k })} scroll={false} role="tab" aria-selected={f.kind === k} className={cn("whitespace-nowrap rounded-full px-3 py-1.5", f.kind === k ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink")}>{l}</Link>)}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select name="mp" defaultValue={f.purpose} aria-label="Buy or rent" className="input h-9 w-auto rounded-full text-sm"><option value="sale">For sale</option><option value="rent">For rent</option></select>
            <select name="mt" defaultValue={f.type ?? "any"} aria-label="Type" className="input h-9 w-auto rounded-full text-sm"><option value="any">Any type</option>{UNIT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            <select name="ma" defaultValue={f.area ?? "any"} aria-label="Area" className="input h-9 w-auto max-w-48 rounded-full text-sm"><option value="any">Any area</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
            <select name="mb" defaultValue={sp.mb ?? ""} aria-label="Bedrooms" className="input h-9 w-auto rounded-full text-sm"><option value="">Any beds</option>{[1, 2, 3, 4].map((b) => <option key={b} value={b}>{b} bed</option>)}<option value="5">5+ bed</option></select>
            {budgetVisible && (
              <div className="flex items-center gap-1">
                <input name="mmin" defaultValue={sp.mmin} placeholder={d.min && !sp.mnb ? `Min ${fmtPKR(d.min, { prefix: false })}` : "Min price"} aria-label="Min price" className="input h-9 w-32 rounded-full text-sm" />
                <span className="text-muted">–</span>
                <input name="mmax" defaultValue={sp.mmax} placeholder={d.max && !sp.mnb ? `Max ${fmtPKR(d.max, { prefix: false })}` : "Max price"} aria-label="Max price" className="input h-9 w-32 rounded-full text-sm" />
              </div>
            )}
            {budgetVisible && (d.min || d.max) && <label className="inline-flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" name="mnb" value="1" defaultChecked={!!sp.mnb} /> Ignore budget</label>}
            <select name="ms" defaultValue={f.sort} aria-label="Sort" className="input ml-auto h-9 w-auto rounded-full text-sm">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
        </AutoFilterForm>
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted"><SlidersHorizontal className="size-3.5" /> {total} available match{total === 1 ? "" : "es"}{total > items.length ? `, best ${items.length} shown` : ""}{f.min != null || f.max != null ? " · 10% leeway on the budget" : ""}</p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface"><EmptyState title="Nothing available fits yet" description={changed ? "Try fewer filters, or go back to the client's request." : "Try a wider budget, another area or Any type above."} /></div>
      ) : (
        <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(({ unit: u, score, why, budgetNote }, i) => {
            const area = u.area || u.project?.location;
            const name = u.title || unitLabel(u);
            const pub = tokens[i] ? `${APP_URL()}/p/${tokens[i]}?a=${user.id}` : null;
            const text = pub ? `Assalam o Alaikum ${first}, this ${u.type.toLowerCase()} may suit you:\n${name}\n${fmtPKR(u.price)}${u.purpose === "rent" ? " / month" : ""} · ${sizeLabel(u.size, u.sizeUnit)}${area ? ` · ${area}` : ""}\nPhotos and details: ${pub}` : "";
            return (
              <div key={u.id} className="group relative">
                <Link href={`/inventory/units/${u.id}`} className="block">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-xl">
                    <PropertyArt type={u.type} className="absolute inset-0" />
                    {u.images.length > 0 && <div className="absolute inset-0"><CardPhotos paths={u.images.map((im) => im.path)} total={u._count.images} /></div>}
                    <span className={cn("pointer-events-none absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-bold shadow", score >= 75 ? "bg-emerald-600 text-white" : score >= 50 ? "bg-amber-400 text-amber-950" : "bg-white/95 text-slate-700")}>{score}% match</span>
                    <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">{u.listingType === "project" ? `Project · ${u.project?.name ?? "unit"}` : u.externalSource === "zameen" ? "Zameen listing" : "Listing"}</span>
                  </div>
                  <div className="px-0.5 pt-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[17px] font-semibold tabular-nums">{fmtPKR(u.price)}{u.purpose === "rent" && <span className="text-xs font-normal text-muted"> /month</span>}</p>
                      {budgetNote && budgetVisible && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", budgetNote.tone === "good" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>{budgetNote.text}</span>}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-sm text-ink/90">{name}</p>
                    {area && <p className="mt-0.5 flex items-center gap-1 text-xs text-muted"><MapPin className="size-3 shrink-0" /><span className="truncate">{area}</span></p>}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink/80">
                      {u.bedrooms ? <span className="inline-flex items-center gap-1"><BedDouble className="size-3.5 text-muted" />{u.bedrooms}</span> : null}
                      {u.bathrooms ? <span className="inline-flex items-center gap-1"><Bath className="size-3.5 text-muted" />{u.bathrooms}</span> : null}
                      {u.size ? <span className="inline-flex items-center gap-1"><Ruler className="size-3.5 text-muted" />{sizeLabel(u.size, u.sizeUnit)}</span> : null}
                      <span className="text-muted">{u.type}</span>
                    </div>
                    {why.filter((w) => w !== "In budget").length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">{why.filter((w) => w !== "In budget").slice(0, 3).map((w) => <span key={w} className="rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-800">✓ {w}</span>)}</div>
                    )}
                  </div>
                </Link>
                <div className="mt-2.5 flex gap-2 px-0.5">
                  {pub && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700"><MessageCircle className="size-3.5" /> Send to {first}</a>}
                  <Link href={`/inventory/units/${u.id}`} className="inline-flex h-8 flex-1 items-center justify-center rounded-lg border border-line bg-surface px-3 text-xs font-medium hover:bg-canvas">Open</Link>
                </div>
                {u.owner && <p className="mt-1.5 px-0.5 text-[11px] text-muted">Listed by {u.owner.name}</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
