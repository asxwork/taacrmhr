// Project card (Inventory → Projects, developer and area pages): the cover photo fills the card, with the stage and
// delivery date on top, the developer's logo, name, location, launch price, payment plans and a WhatsApp share button.
import Link from "@/components/link";
import { CalendarClock, MessageCircle } from "lucide-react";
import { fileUrl } from "@/lib/files";
import { pkShort, projectStage } from "@/lib/inventory-shared";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { cn } from "@/lib/utils";

export type ProjectCardData = {
  id: string; name: string; location: string | null; city: string; developer: string | null; status: string; possession: string | null;
  launchPrice: number | null; cover: string | null; logo: string | null; plans: number; units?: number; free?: number; propertyTypes?: string | null;
};

export const projectShareText = (p: Pick<ProjectCardData, "name" | "location" | "city" | "developer" | "launchPrice" | "possession">, summary?: string | null) =>
  summary?.trim() || [`*${p.name}*`, [p.location, p.city].filter(Boolean).join(", "), p.developer && `By ${p.developer}`, p.launchPrice && `Launch price: PKR ${pkShort(p.launchPrice)}`, p.possession && `Delivery: ${p.possession}`].filter(Boolean).join("\n");

export function ProjectCard({ p, share, className }: { p: ProjectCardData; share: string; className?: string }) {
  const href = `/inventory/projects/${p.id}`;
  return (
    <div className={cn("group relative isolate flex aspect-[4/5] min-h-[22rem] flex-col overflow-hidden rounded-2xl bg-navy-950 text-white shadow-sm ring-1 ring-black/5", className)}>
      <div className="absolute inset-0 -z-10">
        {p.cover ? <SafeImg src={fileUrl(p.cover, 800)} alt="" className="size-full object-cover transition duration-500 group-hover:scale-[1.03]" loading="lazy" /> : <PropertyArt type="building" />}
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/10" />
      </div>
      <div className="flex flex-wrap items-start gap-1.5 p-3">
        <span className="rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold backdrop-blur">{projectStage(p.status)}</span>
        {p.possession && <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold backdrop-blur"><CalendarClock className="size-3.5" /> Delivery: {p.possession}</span>}
      </div>
      <div className="mt-auto space-y-1.5 p-4">
        {p.logo ? (
          <span className="inline-flex h-11 max-w-40 items-center rounded-md bg-white px-2.5"><SafeImg src={fileUrl(p.logo, 400)} alt={p.developer ?? ""} className="max-h-8 w-auto object-contain" /></span>
        ) : p.developer ? <span className="inline-flex rounded-md bg-white px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-navy-900">{p.developer}</span> : null}
        <Link href={href} className="block font-display text-xl font-semibold leading-tight after:absolute after:inset-0 after:content-['']">{p.name}</Link>
        <p className="truncate text-sm text-white/80">{[p.city, p.location].filter(Boolean).join(", ")}</p>
        {p.launchPrice ? (
          <div><p className="text-xs text-white/75">Launch price</p><p className="text-xl font-bold tabular-nums">PKR {pkShort(p.launchPrice)}</p></div>
        ) : p.free != null ? <p className="text-sm text-white/80">{p.free} of {p.units} units available</p> : null}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {p.plans > 0 && <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-navy-900">{p.plans} Payment plan{p.plans === 1 ? "" : "s"}</span>}
          {p.propertyTypes && <span className="truncate rounded-full bg-white/15 px-2.5 py-0.5 text-xs backdrop-blur">{p.propertyTypes}</span>}
        </div>
        <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" className="relative z-10 mt-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-navy-900 transition hover:bg-white/90">
          <MessageCircle className="size-4 text-emerald-600" /> WhatsApp
        </a>
      </div>
    </div>
  );
}
