import Link from "@/components/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { subDays } from "date-fns";
import { ExternalLink, Flame, MapPin, MessageCircle, Pencil, Trash2 } from "lucide-react";
import { PropertyArt } from "@/components/inventory/property-art";
import { ProjectCard, projectShareText, type ProjectCardData } from "@/components/inventory/project-card";
import { fileUrl } from "@/lib/files";
import { toSqft } from "@/lib/inventory-shared";
import { SafeImg } from "@/components/safe-img";
import { CopyButton } from "@/components/copy-button";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can, scopeWhere } from "@/lib/permissions";
import { areaWhere, pkRange, pkShort, unitWhere } from "@/lib/inventory";
import { Badge, Card, Drawer, EmptyState } from "@/components/ui";
import { StatusPill } from "@/components/crm/bits";
import { AreaForm } from "../../catalog-forms";
import { MapSearch } from "@/components/inventory/map-search";
import { deleteArea } from "../../catalog-actions";

export const metadata = { title: "Area" };

/**
 * Inventory → Area (targeting): free stock by type and price, the projects there, and the leads who asked for this
 * area in the last 90 days, so agents can call them with the right units.
 */
export default async function AreaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; view?: string }> }) {
  const user = await requireUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const a = await db.inventoryArea.findUnique({ where: { id } });
  if (!a) notFound();
  const visible = (await unitWhere(user, "view")) ?? { id: "" };
  const canEdit = user.isSuperAdmin || can(user, "inventory.projects", "edit") || can(user, "inventory.projects", "create");
  const since = subDays(new Date(), 90);
  const leadScope = ((await scopeWhere(user, "crm.leads")) ?? { id: "" }) as Prisma.LeadWhereInput;
  const asked: Prisma.LeadWhereInput = { createdAt: { gte: since }, OR: [{ location: { contains: a.name } }, { project: { location: a.name } }] };
  const [units, projects, leads, leadCount] = await Promise.all([
    db.unit.findMany({ where: { AND: [visible, areaWhere(a.name)] }, select: { id: true, status: true, type: true, price: true, purpose: true, projectId: true, size: true, sizeUnit: true, unitNo: true, title: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
    db.project.findMany({ where: { OR: [{ location: a.name }, { location: { contains: a.name } }] }, include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } }, orderBy: { name: "asc" } }),
    db.lead.findMany({ where: { AND: [can(user, "crm.leads") ? leadScope : { id: "" }, asked] }, include: { status: true, owner: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 25 }),
    db.lead.count({ where: asked }),
  ]);
  // Map: this area's available listings that have a location.
  const pins = await db.unit.findMany({ where: { AND: [visible, areaWhere(a.name), { status: "available", lat: { not: null }, lng: { not: null } }] }, select: { id: true, title: true, unitNo: true, price: true, lat: true, lng: true, area: true, type: true, purpose: true }, take: 1500, orderBy: { updatedAt: "desc" } });
  const [subAreas, budgets, logos, planFiles] = await Promise.all([
    db.inventoryArea.findMany({ where: { parent: a.name }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.lead.findMany({ where: { ...asked, budgetMax: { not: null } }, select: { budgetMax: true } }),
    db.developer.findMany({ where: { logo: { not: null } }, select: { name: true, logo: true } }),
    db.projectFile.groupBy({ by: ["projectId"], where: { kind: "payment_plan" }, _count: true }),
  ]);
  // Everything here by property type (all statuses), sale and rent apart.
  const mix = [...units.reduce((m, u) => { const r = m.get(u.type) ?? { t: u.type, all: 0, sale: 0, rent: 0 }; r.all++; if (u.status === "available") { if (u.purpose === "rent") r.rent++; else r.sale++; } return m.set(u.type, r); }, new Map<string, { t: string; all: number; sale: number; rent: number }>()).values()].sort((x, y) => y.all - x.all);
  const mixMax = Math.max(1, ...mix.map((m) => m.all));
  // Average price per sq ft of free stock, sale and rent apart.
  const perSqft = (purpose: "sale" | "rent") => {
    const v = units.filter((u) => u.status === "available" && (purpose === "rent" ? u.purpose === "rent" : u.purpose !== "rent")).map((u) => { const ft = toSqft(u.size, u.sizeUnit); return ft && u.price ? u.price / ft : null; }).filter((x): x is number => !!x);
    return v.length ? Math.round(v.reduce((x, y) => x + y, 0) / v.length) : null;
  };
  const saleSqft = perSqft("sale"), rentSqft = perSqft("rent");
  // What buyers asking for this area can spend.
  const BANDS: [string, number, number][] = [["Under 1 Cr", 0, 1e7], ["1–2 Cr", 1e7, 2e7], ["2–4 Cr", 2e7, 4e7], ["4–8 Cr", 4e7, 8e7], ["8 Cr +", 8e7, Infinity]];
  const bands = BANDS.map(([label, lo, hi]) => ({ label, n: budgets.filter((b) => b.budgetMax! >= lo && b.budgetMax! < hi).length }));
  const bandMax = Math.max(1, ...bands.map((b) => b.n));
  const tags = (a.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  const landmarks = (a.landmarks ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const newest = units.slice(0, 6);
  const free = units.filter((u) => u.status === "available");
  const types = [...new Set(free.map((u) => u.type))].map((t) => {
    const us = free.filter((u) => u.type === t), ps = us.map((u) => u.price).filter((x): x is number => !!x);
    return { t, n: us.length, rent: us.filter((u) => u.purpose === "rent").length, min: ps.length ? Math.min(...ps) : null, max: ps.length ? Math.max(...ps) : null };
  }).sort((x, y) => y.n - x.n);
  const value = free.reduce((s, u) => s + (u.price ?? 0), 0);
  const hot = leadCount > free.length && leadCount > 0;
  const enc = encodeURIComponent(a.name);
  const share = [
    `*${a.name}*${a.parent ? ` (${a.parent})` : ""}, ${a.city}`,
    tags.length ? `Good for: ${tags.join(", ")}` : "",
    `${free.length} unit${free.length === 1 ? "" : "s"} available${saleSqft ? ` · around PKR ${pkShort(saleSqft)} per sq ft` : ""}`,
    types.length ? types.slice(0, 5).map((r) => `• ${r.t}: ${r.n} free, ${pkRange(r.min, r.max)}`).join("\n") : "",
    landmarks.length ? `Nearby: ${landmarks.slice(0, 6).join(", ")}` : "",
    a.mapUrl ? `Map: ${a.mapUrl}` : "",
  ].filter(Boolean).join("\n\n");

  return (
    <>
      <div className="relative mb-5 overflow-hidden rounded-2xl bg-navy-950 text-white">
        <div className="absolute inset-0">
          {a.photo ? <SafeImg src={fileUrl(a.photo, 1200)} alt="" className="size-full object-cover" /> : <PropertyArt type={mix[0]?.t ?? "house"} />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />
        </div>
        <div className="relative flex min-h-56 flex-col justify-end gap-3 p-5 sm:min-h-64 sm:p-7">
          <div className="flex flex-wrap gap-1.5">
            {a.kind && <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-navy-900">{a.kind}</span>}
            {hot && <span className="inline-flex items-center rounded-full bg-orange-500 px-2.5 py-0.5 text-xs font-semibold"><Flame className="mr-1 size-3" />Hot area</span>}
            {tags.map((t) => <span key={t} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium backdrop-blur">{t}</span>)}
          </div>
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{a.name}</h1>
            <p className="mt-1 text-sm text-white/80">{[a.city, a.parent && `part of ${a.parent}`, `${units.length} units`, `${projects.length} project${projects.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/inventory?area=${enc}&status=available`} className="inline-flex h-9 items-center rounded-lg bg-white px-3 text-sm font-semibold text-navy-900 hover:bg-white/90">{free.length} available</Link>
            {a.mapUrl && <a href={a.mapUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-sm font-medium backdrop-blur hover:bg-white/25"><ExternalLink className="size-4" /> Open map</a>}
            <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium hover:bg-emerald-700"><MessageCircle className="size-4" /> WhatsApp</a>
            {canEdit && <Link href={`/inventory/areas/${a.id}?edit=1`} scroll={false} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-sm font-medium backdrop-blur hover:bg-white/25"><Pencil className="size-4" /> Edit</Link>}
            {canEdit && units.length === 0 && projects.length === 0 && <form action={deleteArea}><input type="hidden" name="id" value={a.id} /><button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600/80 px-3 text-sm font-medium hover:bg-red-600"><Trash2 className="size-4" /> Delete</button></form>}
          </div>
        </div>
      </div>
      {/* Listings or projects in this area (Areas → Projects opens this page on Projects). */}
      <div className="mb-4 flex rounded-xl bg-black/5 p-1 text-sm sm:w-fit" role="tablist" aria-label="Show">
        {([["", `Listings (${units.length})`], ["projects", `Projects (${projects.length})`]] as const).map(([v, label]) => (
          <Link key={v} href={`/inventory/areas/${a.id}${v ? `?view=${v}` : ""}`} scroll={false} role="tab" aria-selected={(sp.view ?? "") === v} className={(sp.view ?? "") === v ? "flex-1 whitespace-nowrap rounded-lg bg-surface px-4 py-1.5 text-center font-semibold shadow-sm" : "flex-1 whitespace-nowrap rounded-lg px-4 py-1.5 text-center text-muted hover:text-ink"}>{label}</Link>
        ))}
      </div>
      {sp.view === "projects" && projects.length === 0 && <Card className="mb-5 p-6 text-center text-sm text-muted">No projects in {a.name} yet.</Card>}
      {sp.view !== "projects" && <><div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">About {a.name}</h2>
              <span className="flex-1" />
              <CopyButton text={share} label="Copy for WhatsApp" />
            </div>
            {a.notes ? <p className="whitespace-pre-line text-sm">{a.notes}</p> : <p className="text-sm text-muted">No notes yet{canEdit ? " — press Edit to add what sells here, typical sizes and prices." : "."}</p>}
            {subAreas.length > 0 && <p className="text-sm">Sub-areas: {subAreas.map((x, i) => <span key={x.id}>{i ? ", " : ""}<Link href={`/inventory/areas/${x.id}`} className="font-medium hover:underline">{x.name}</Link></span>)}</p>}
          </div>
          {mix.length > 0 && (
            <div className="border-t border-line p-4">
              <p className="mb-2 text-sm font-semibold">What&apos;s here</p>
              <ul className="space-y-2">
                {mix.map((m) => (
                  <li key={m.t} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-sm">
                    <Link href={`/inventory?area=${enc}&type=${encodeURIComponent(m.t)}`} className="truncate font-medium hover:underline">{m.t}</Link>
                    <span className="h-2 overflow-hidden rounded-full bg-canvas"><span className="block h-full rounded-full bg-gold-500" style={{ width: `${(m.all / mixMax) * 100}%` }} /></span>
                    <span className="text-xs tabular-nums text-muted"><b className="text-ink">{m.all}</b> · {m.sale} sale · {m.rent} rent</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <div className="space-y-4">
          <Card className="p-4">
            <p className="mb-2 text-sm font-semibold">Price per sq ft (free stock)</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-canvas px-3 py-2"><p className="text-[11px] uppercase tracking-wide text-muted">Sale</p><p className="font-semibold tabular-nums">{saleSqft ? `PKR ${pkShort(saleSqft)}` : "—"}</p></div>
              <div className="rounded-lg bg-canvas px-3 py-2"><p className="text-[11px] uppercase tracking-wide text-muted">Rent / month</p><p className="font-semibold tabular-nums">{rentSqft ? `PKR ${pkShort(rentSqft)}` : "—"}</p></div>
            </div>
          </Card>
          <Card className="p-4">
            <p className="mb-2 text-sm font-semibold">What buyers here can spend <span className="font-normal text-muted">({budgets.length} leads with a budget, 90 days)</span></p>
            <ul className="space-y-1.5">
              {bands.map((b) => (
                <li key={b.label} className="grid grid-cols-[80px_1fr_28px] items-center gap-2 text-xs">
                  <span className="text-muted">{b.label}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-canvas"><span className="block h-full rounded-full bg-navy-900" style={{ width: `${(b.n / bandMax) * 100}%` }} /></span>
                  <span className="text-right tabular-nums">{b.n}</span>
                </li>
              ))}
            </ul>
          </Card>
          {landmarks.length > 0 && (
            <Card className="p-4">
              <p className="mb-2 text-sm font-semibold">Nearby</p>
              <ul className="flex flex-wrap gap-1.5">{landmarks.map((l) => <li key={l} className="rounded-md bg-canvas px-2 py-1 text-xs">{l}</li>)}</ul>
            </Card>
          )}
        </div>
      </div>

      <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Link href={`/inventory?area=${enc}&status=available`} className="rounded-xl bg-surface p-4 ring-1 ring-line hover:ring-navy-900/30"><dt className="text-xs uppercase tracking-wide text-muted">Free units</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{free.length}</dd></Link>
        <div className="rounded-xl bg-surface p-4 ring-1 ring-line"><dt className="text-xs uppercase tracking-wide text-muted">Free stock value</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{value ? `PKR ${pkShort(value)}` : "—"}</dd></div>
        <div className="rounded-xl bg-surface p-4 ring-1 ring-line"><dt className="text-xs uppercase tracking-wide text-muted">Leads · 90 days</dt><dd className="mt-1 flex items-center gap-2 text-lg font-semibold tabular-nums">{leadCount}{hot && <Badge tone="amber"><Flame className="mr-1 inline size-3" />Hot</Badge>}</dd></div>
        <div className="rounded-xl bg-surface p-4 ring-1 ring-line"><dt className="text-xs uppercase tracking-wide text-muted">Booked / sold</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{units.filter((u) => ["booked", "sold"].includes(u.status)).length}</dd></div>
      </dl>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Free stock by type</h2>
          {types.length === 0 ? <EmptyState title="Nothing free here right now" /> : (
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Type</th><th className="px-4 py-2 text-right">Free</th><th className="px-4 py-2">Price</th><th className="px-4 py-2" /></tr></thead>
              <tbody className="divide-y divide-line">
                {types.map((r) => (
                  <tr key={r.t}>
                    <td className="px-4 py-2.5 font-medium">{r.t}{r.rent ? <span className="ml-1.5 text-xs font-normal text-muted">{r.rent} for rent</span> : null}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.n}</td>
                    <td className="px-4 py-2.5 tabular-nums text-muted">{pkRange(r.min, r.max)}</td>
                    <td className="px-4 py-2.5 text-right"><Link href={`/inventory?area=${enc}&status=available&type=${encodeURIComponent(r.t)}`} className="text-xs font-medium hover:underline">See units</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card className="overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Newest listings here</h2>
          {newest.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">No listings yet.</p> : (
            <ul className="divide-y divide-line">
              {newest.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <Link href={`/inventory/units/${u.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{u.title || `${u.type} ${u.unitNo}`}</Link>
                  <span className="text-xs text-muted">{u.price ? `PKR ${pkShort(u.price)}` : "—"}</span>
                  <Badge tone={u.status === "available" ? "green" : "neutral"}>{u.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div></>}

      <section className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><MapPin className="size-5 text-navy-700" /> {a.name} on the map</h2>
          <span className="flex gap-2 text-sm">
            {a.mapUrl && <a href={a.mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 hover:bg-canvas"><ExternalLink className="size-3.5" /> Google Maps</a>}
            <Link href={`/inventory/map?area=${encodeURIComponent(a.name)}`} className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 hover:bg-canvas">Big map</Link>
          </span>
        </div>
        {pins.length ? <MapSearch listings={pins.map((u) => ({ id: u.id, title: u.title || u.unitNo, price: u.price, lat: u.lat!, lng: u.lng!, area: u.area, type: u.type, purpose: u.purpose, href: `/inventory/units/${u.id}` }))} />
          : <Card><EmptyState title="No listings with a location here yet" description="Listings from Zameen come with their location; others get one when edited (paste a Google Maps link)." /></Card>}
      </section>

      {projects.length > 0 && (
        <section className={sp.view === "projects" ? "mb-6" : "mt-6"}>
          <h2 className="mb-3 font-display text-lg font-semibold">Projects in {a.name}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {projects.map((p) => {
              const n = units.filter((u) => u.projectId === p.id);
              const minP = n.filter((u) => u.status === "available" && u.price).map((u) => u.price!).sort((x, y) => x - y)[0] ?? null;
              const data: ProjectCardData = { id: p.id, name: p.name, location: p.location, city: p.city, developer: p.developer, status: p.status, possession: p.possession, launchPrice: p.launchPrice ?? minP, cover: p.images[0]?.path ?? null, logo: logos.find((l) => l.name === p.developer)?.logo ?? null, plans: (planFiles.find((f) => f.projectId === p.id)?._count ?? 0) || (p.planDownPct != null ? 1 : 0), units: n.length, free: n.filter((u) => u.status === "available").length, propertyTypes: p.propertyTypes };
              return <ProjectCard key={p.id} p={data} share={projectShareText(data, p.summary)} />;
            })}
          </div>
        </section>
      )}

      <Card className="mt-5 overflow-hidden">
        <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold"><MapPin className="size-4 text-muted" /> Leads who asked for {a.name} (last 90 days)</h2>
        {leads.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">No recent leads for this area{can(user, "crm.leads") ? "" : " that you can see"}.</p> : (
          <ul className="divide-y divide-line">
            {leads.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <Link href={`/crm/leads/${l.id}`} className="min-w-40 flex-1 font-medium hover:underline">{l.name}</Link>
                <span className="text-xs text-muted">{[l.propertyType, l.budgetMax ? `up to ${pkShort(l.budgetMax)}` : null].filter(Boolean).join(" · ")}</span>
                <StatusPill name={l.status.name} colorName={l.status.color} />
                <span className="w-28 truncate text-xs text-muted">{l.owner?.name ?? "Unassigned"}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {sp.edit && canEdit && <Drawer title={`Edit ${a.name}`} closeHref={`/inventory/areas/${a.id}`}><AreaForm a={a} areas={(await db.inventoryArea.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((x) => x.name)} /></Drawer>}
    </>
  );
}
