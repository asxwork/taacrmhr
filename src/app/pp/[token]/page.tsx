import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Building2, CalendarClock, Layers, MapPin, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { FREQUENCIES, lines, pkShort, projectStage } from "@/lib/inventory-shared";
import { APP_URL } from "@/lib/notify";
import { PublicGallery } from "@/components/public-gallery";
import { PublicShell } from "@/components/public-shell";
import { AmenityGrid } from "@/components/inventory/amenity-icon";
import { PropertyArt } from "@/components/inventory/property-art";

type P = { params: Promise<{ token: string }>; searchParams: Promise<{ a?: string }> };

async function load(token: string) {
  if (token.length < 20 || (await disabledFeatures()).has("inv-share")) return null;
  return db.project.findFirst({ where: { publicToken: token, active: true }, include: { images: { orderBy: { sortOrder: "asc" }, select: { id: true } } } });
}
const price = (a: number | null, b: number | null) => (a && b && a !== b ? `PKR ${pkShort(a)} – ${pkShort(b)}` : a || b ? `From PKR ${pkShort((a ?? b)!)}` : "Price on request");

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { token } = await params;
  const p = await load(token);
  if (!p) return { title: "Project", robots: { index: false } };
  return { title: `${p.name}${p.location ? ` · ${p.location}` : ""}`, description: `${price(p.launchPrice, p.priceTo)}${p.possession ? ` · Delivery ${p.possession}` : ""}`, robots: { index: false }, openGraph: { title: p.name, images: p.images.length ? [`/pp/${token}/photo/0`] : [] } };
}

/** A project shared with a client (no login): photos, prices, payment plan, amenities, location and the agent to contact. */
export default async function PublicProject({ params, searchParams }: P) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const p = await load(token);
  if (!p) notFound();
  const sharer = sp.a ? await db.user.findFirst({ where: { id: sp.a.slice(0, 40), active: true }, select: { name: true, phone: true } }) : null;
  const agent = sharer?.phone ? sharer : null;
  const phone = agent?.phone ?? (await db.setting.findUnique({ where: { key: "company.phone" } }))?.value ?? null;
  const amenities = lines(p.amenities), nearby = lines(p.nearby);
  const types = (p.propertyTypes ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  const freq = FREQUENCIES.find((f) => f.value === p.planFrequency)?.label?.toLowerCase() ?? p.planFrequency ?? "";
  const mid = p.planDownPct != null && p.planPossessionPct != null ? Math.max(0, 100 - p.planDownPct - p.planPossessionPct) : null;
  const msg = `Hi, I'm interested in ${p.name}${p.location ? ` (${p.location})` : ""}. Please send the brochure and payment plan — ${APP_URL()}/pp/${token}`;
  const facts = [
    { icon: <CalendarClock className="size-5" />, k: "Delivery", v: p.possession ?? p.handover ?? "—" },
    { icon: <Building2 className="size-5" />, k: "Stage", v: projectStage(p.status) },
    { icon: <Layers className="size-5" />, k: "Floors", v: p.floors ? String(p.floors) : "—" },
    { icon: <Wallet className="size-5" />, k: "Plan", v: p.planDownPct != null ? `${p.planDownPct}% down` : "—" },
  ].filter((f) => f.v !== "—");
  return (
    <PublicShell phone={phone} agentName={agent?.name ?? null} message={msg}>
      {p.images.length ? <PublicGallery srcs={p.images.map((_, i) => `/pp/${token}/photo/${i}`)} title={p.name} /> : <div className="relative aspect-[16/9] overflow-hidden rounded-2xl"><PropertyArt type="building" /></div>}
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-7">
        <p className="inline-flex rounded-full bg-navy-900 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white">{projectStage(p.status)}</p>
        <h1 className="mt-3 font-display text-3xl font-semibold leading-tight sm:text-4xl">{p.name}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">{p.location && <span className="flex items-center gap-1.5"><MapPin className="size-4" /> {[p.location, p.city].filter(Boolean).join(", ")}</span>}{p.developer && <span>by <b className="text-ink">{p.developer}</b></span>}</p>
        <p className="mt-4 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">{price(p.launchPrice, p.priceTo)}</p>
        {types.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{types.map((t) => <span key={t} className="rounded-full bg-[#f5f6f8] px-3 py-1 text-sm">{t}</span>)}</div>}
        {facts.length > 0 && (
          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {facts.map((f) => <div key={f.k} className="rounded-xl bg-[#f5f6f8] p-3"><dt className="flex items-center gap-1.5 text-xs text-muted">{f.icon}{f.k}</dt><dd className="mt-1 font-semibold">{f.v}</dd></div>)}
          </dl>
        )}
      </section>

      {p.planDownPct != null && (
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-7">
          <h2 className="font-display text-xl font-semibold">Payment plan</h2>
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-[#f5f6f8]">
            <span className="bg-navy-900" style={{ width: `${p.planDownPct}%` }} />{mid != null && <span className="bg-amber-400" style={{ width: `${mid}%` }} />}{p.planPossessionPct != null && <span className="bg-emerald-500" style={{ width: `${p.planPossessionPct}%` }} />}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#f5f6f8] p-3"><p className="text-xs text-muted">Down payment</p><p className="text-2xl font-bold">{p.planDownPct}%</p><p className="text-xs text-muted">On booking</p></div>
            {mid != null && <div className="rounded-xl bg-[#f5f6f8] p-3"><p className="text-xs text-muted">During construction</p><p className="text-2xl font-bold">{mid}%</p><p className="text-xs text-muted">{p.planInstallments ? `${p.planInstallments} ${freq} installments` : "Installments"}</p></div>}
            {p.planPossessionPct != null && <div className="rounded-xl bg-[#f5f6f8] p-3"><p className="text-xs text-muted">On possession</p><p className="text-2xl font-bold">{p.planPossessionPct}%</p><p className="text-xs text-muted">{p.possession ?? "At handover"}</p></div>}
          </div>
        </section>
      )}

      {(p.description || p.summary) && (
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-7">
          <h2 className="font-display text-xl font-semibold">About the project</h2>
          <p className="mt-3 whitespace-pre-line leading-relaxed text-ink/85">{p.description || p.summary}</p>
        </section>
      )}

      {amenities.length > 0 && (
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-7">
          <h2 className="mb-4 font-display text-xl font-semibold">Amenities</h2>
          <AmenityGrid items={amenities} />
        </section>
      )}

      {(nearby.length > 0 || p.mapUrl) && (
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-7">
          <h2 className="font-display text-xl font-semibold">Location & nearby</h2>
          {nearby.length > 0 && <ul className="mt-3 grid gap-2 sm:grid-cols-2">{nearby.map((n) => <li key={n} className="flex items-start gap-2 text-sm"><MapPin className="mt-0.5 size-4 shrink-0 text-muted" />{n}</li>)}</ul>}
          {p.mapUrl && <a href={p.mapUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-medium hover:bg-canvas"><MapPin className="size-4 text-red-500" /> Open in Google Maps</a>}
        </section>
      )}
    </PublicShell>
  );
}
