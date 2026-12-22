import type { Metadata } from "next";
import { PropertyArt } from "@/components/inventory/property-art";
import { notFound } from "next/navigation";
import { BedDouble, Bath, MapPin, Ruler } from "lucide-react";
import { PublicGallery } from "@/components/public-gallery";
import { PublicShell } from "@/components/public-shell";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { fmtPKR } from "@/lib/crm-shared";
import { sizeLabel } from "@/lib/inventory-shared";
import { pricePerSqft } from "@/lib/unit-public";
import { APP_URL } from "@/lib/notify";

type P = { params: Promise<{ token: string }>; searchParams: Promise<{ a?: string }> };

async function load(token: string) {
  if (token.length < 20 || (await disabledFeatures()).has("inv-share")) return null;
  return db.unit.findFirst({ where: { publicToken: token }, include: { project: { select: { name: true, developer: true, location: true } }, block: { select: { name: true } }, owner: { select: { name: true, phone: true, active: true } }, images: { orderBy: { sortOrder: "asc" }, select: { id: true } } } });
}
const titleOf = (u: NonNullable<Awaited<ReturnType<typeof load>>>) => [u.bedrooms ? `${u.bedrooms} bed` : null, u.type, u.project?.name ?? u.area ?? u.address].filter(Boolean).join(" · ");

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const u = await load((await params).token);
  if (!u) return { title: "Listing", robots: { index: false } };
  const t = titleOf(u);
  return { title: t, description: `${fmtPKR(u.price)}${u.purpose === "rent" ? " / month" : ""} · ${sizeLabel(u.size, u.sizeUnit)}`, robots: { index: false }, openGraph: { title: t, images: u.images.length ? [`/p/${(await params).token}/photo/0`] : [] } };
}

/** A listing shared on WhatsApp: photos, price, size, location and the agent to contact. No login. */
export default async function PublicListing({ params, searchParams }: P) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const u = await load(token);
  if (!u) notFound();
  await db.unit.update({ where: { id: u.id }, data: { publicViews: { increment: 1 } } }).catch(() => {});
  // The agent who shared it (?a=), else the listing agent, else the company number.
  const sharer = sp.a ? await db.user.findFirst({ where: { id: sp.a.slice(0, 40), active: true }, select: { name: true, phone: true } }) : null;
  const agent = sharer?.phone ? sharer : u.owner?.active && u.owner.phone ? u.owner : null;
  const companyPhone = agent ? null : (await db.setting.findUnique({ where: { key: "company.phone" } }))?.value ?? null;
  const phone = agent?.phone ?? companyPhone;
  const ppsf = pricePerSqft(u.price, u.size, u.sizeUnit);
  const where = [u.block?.name, u.project?.name, u.area ?? u.project?.location].filter(Boolean).join(", ");
  const gone = !["available", "hold"].includes(u.status);
  const title = titleOf(u);
  const msg = `Hi, I'm interested in ${title} (${fmtPKR(u.price)}) — ${APP_URL()}/p/${token}`;
  const facts = [
    u.size && { icon: <Ruler className="size-5" />, k: "Size", v: sizeLabel(u.size, u.sizeUnit) },
    u.bedrooms && { icon: <BedDouble className="size-5" />, k: "Bedrooms", v: String(u.bedrooms) },
    u.bathrooms && { icon: <Bath className="size-5" />, k: "Bathrooms", v: String(u.bathrooms) },
    ppsf && u.purpose !== "rent" && { icon: <Ruler className="size-5" />, k: "Per sq ft", v: fmtPKR(ppsf) },
  ].filter(Boolean) as { icon: React.ReactNode; k: string; v: string }[];
  const extras = [u.floor && `Floor ${u.floor}`, u.facing && `${u.facing} facing`, u.corner && "Corner", u.parkFacing && "Park facing", u.mainRoad && "Main road", u.project?.developer && `By ${u.project.developer}`].filter(Boolean) as string[];
  return (
    <PublicShell phone={phone} agentName={agent?.name ?? null} message={msg}>
      {gone && <p className="rounded-xl bg-amber-50 px-4 py-3 text-center text-sm text-amber-800">This property is no longer available. Contact us for similar options.</p>}
      {u.images.length > 0 ? <PublicGallery srcs={u.images.map((_, i) => `/p/${token}/photo/${i}`)} title={title} /> : <div className="relative aspect-[16/9] overflow-hidden rounded-2xl"><PropertyArt type={u.type} /></div>}
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-7">
        <p className="inline-flex rounded-full bg-navy-900 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white">{u.purpose === "rent" ? "For rent" : u.listingType === "project" ? "Off-plan" : "For sale"}</p>
        <h1 className="mt-3 font-display text-3xl font-semibold leading-tight">{title}</h1>
        {where && <p className="mt-1.5 flex items-center gap-1.5 text-muted"><MapPin className="size-4" /> {where}</p>}
        <p className="mt-4 text-4xl font-bold tracking-tight text-navy-900">{fmtPKR(u.price)}{u.purpose === "rent" && <span className="text-lg font-normal text-muted"> / month</span>}</p>
        {facts.length > 0 && (
          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {facts.map((f) => <div key={f.k} className="rounded-xl bg-[#f5f6f8] p-3"><dt className="flex items-center gap-1.5 text-xs text-muted">{f.icon}{f.k}</dt><dd className="mt-1 text-lg font-semibold">{f.v}</dd></div>)}
          </dl>
        )}
        {extras.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{extras.map((x) => <span key={x} className="rounded-full bg-[#f5f6f8] px-3 py-1 text-sm">{x}</span>)}</div>}
      </section>
      {u.lat && u.lng && (
        <a href={`https://www.google.com/maps?q=${u.lat},${u.lng}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 hover:bg-canvas"><MapPin className="size-6 text-red-500" /><span><b>See the location on Google Maps</b><span className="block text-sm text-muted">{where}</span></span></a>
      )}
    </PublicShell>
  );
}
