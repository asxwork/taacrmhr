import { format } from "date-fns";
import { ListLink } from "@/components/list-memory";
import Link from "@/components/link";
import { unitTypeOf } from "@/lib/deal-types-shared";
import { notFound, redirect } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, ImagePlus, Navigation } from "lucide-react";
import { KeyNav } from "@/components/inventory/key-nav";
import { amenitiesIn, factsIn, plainText } from "@/lib/listing-text";
import { ArrowLeft, Bath, BedDouble, Building2, CalendarDays, Compass, ExternalLink, Eye, Handshake, Layers, MapPin, Pencil, Phone, Ruler, Sparkles, Tag, Trash2, TrendingDown, TrendingUp, UserRound } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can, scopeWhere } from "@/lib/permissions";
import { assignableUsers, fmtPKR } from "@/lib/crm";
import { LISTING_TYPES, sizeLabel, unitAllows, unitStatus, unitWhere } from "@/lib/inventory";
import { fmtDate } from "@/lib/utils";
import { Avatar, Button, Card, Drawer, LinkButton } from "@/components/ui";
import { ListingGallery, ReadMore } from "@/components/inventory/listing-gallery";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { fileUrl } from "@/lib/files";
import { differenceInCalendarDays } from "date-fns";
import { StatusPill } from "@/components/crm/bits";
import { UnitForm } from "../../forms";
import { deleteUnit, deleteUnitImage, setUnitCover, setUnitStatus, uploadUnitImages } from "../../actions";
import { PhotoManager } from "@/components/photo-manager";
import { CopyLink } from "@/components/copy-link";
import { disabledFeatures } from "@/lib/features";
import { APP_URL } from "@/lib/notify";
import { pricePerSqft, sqftOf, unitToken } from "@/lib/unit-public";
import { MessageCircle } from "lucide-react";

export const metadata = { title: "Listing" };

export default async function UnitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; photo?: string }> }) {
  const user = await requireUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const visible = await unitWhere(user, "view");
  const unit = visible
    ? await db.unit.findFirst({
        where: { id, ...visible },
        include: { project: true, block: true, owner: true, branch: true, images: { orderBy: { sortOrder: "asc" } }, deals: { include: { deal: { include: { stage: true, owner: true } } } } },
      })
    : null;
  if (!unit) notFound();
  // Project units are no longer shown: open the project instead.
  if (unit.listingType === "project" && unit.projectId) redirect(`/inventory/projects/${unit.projectId}`);

  const path = `/inventory/units/${id}`;
  const [canEdit, canDelete] = await Promise.all([unitAllows(user, unit, "edit"), unitAllows(user, unit, "delete")]);
  const st = unitStatus(unit.status);
  const dealScope = await scopeWhere(user, "crm.deals");
  const visibleDealIds = dealScope
    ? new Set((await db.deal.findMany({ where: { id: { in: unit.deals.map((d) => d.dealId) }, ...dealScope }, select: { id: true } })).map((d) => d.id))
    : new Set<string>();
  // Leads that came in about this exact unit (only the ones this user may see).
  const leadScope = await scopeWhere(user, "crm.leads");
  const enquiries = leadScope
    ? await db.lead.findMany({ where: { unitId: unit.id, ...leadScope }, include: { status: true, owner: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 20 })
    : [];
  const title = unit.title || (unit.project ? `${unit.project.name} · ${unit.unitNo}` : unit.unitNo);
  const canCreateDeal = can(user, "crm.deals", "create") && !unit.activeDealId && ["available", "hold"].includes(unit.status);
  const rentalPipelineId = unit.purpose === "rent" ? (await db.pipeline.findFirst({ where: { name: { contains: "Rent" } }, select: { id: true } }))?.id : undefined;

  // Sharing: public listing link (WhatsApp), the owner's progress link, and the price history.
  const off = await disabledFeatures();
  const isListing = unit.listingType !== "project";
  const [publicToken, ownerToken, prices] = await Promise.all([
    off.has("inv-share") ? null : unitToken(unit.id, "public"),
    off.has("inv-owner") || !isListing || !canEdit ? null : unitToken(unit.id, "owner"),
    off.has("inv-prices") ? [] : db.unitPrice.findMany({ where: { unitId: unit.id }, orderBy: { changedAt: "desc" }, take: 10 }),
  ]);
  const publicUrl = publicToken ? `${APP_URL()}/p/${publicToken}?a=${user.id}` : null;
  const ownerUrl = ownerToken ? `${APP_URL()}/o/${ownerToken}` : null;
  const ppsf = pricePerSqft(unit.price, unit.size, unit.sizeUnit);
  const shareText = publicUrl ? `${[unit.bedrooms ? `${unit.bedrooms} bed` : null, unit.type, unit.project?.name ?? unit.area].filter(Boolean).join(" · ")}\n${fmtPKR(unit.price)}${unit.purpose === "rent" ? " / month" : ""} · ${sizeLabel(unit.size, unit.sizeUnit)}\nPhotos and details: ${publicUrl}` : "";

  // Similar listings and how the price compares with the area (same kind, same area or project).
  const place = unit.area || unit.project?.location || null;
  const similarOn = !off.has("inv-similar");
  const near = [...(unit.projectId ? [{ projectId: unit.projectId }] : []), ...(place ? [{ area: place }] : [])];
  const [similar, peers, matchCount] = await Promise.all([
    similarOn && visible ? db.unit.findMany({
      where: { ...visible, id: { not: unit.id }, status: "available", purpose: unit.purpose, type: unit.type,
        OR: near.length ? near : [{ id: "-" }],
        ...(unit.price && { price: { gte: unit.price * 0.65, lte: unit.price * 1.35 } }) },
      select: { id: true, title: true, unitNo: true, price: true, size: true, sizeUnit: true, bedrooms: true, bathrooms: true, area: true, purpose: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { path: true } } },
      orderBy: { updatedAt: "desc" }, take: 4,
    }) : [],
    similarOn && place && unit.purpose !== "rent" ? db.unit.findMany({ where: { area: place, type: unit.type, purpose: unit.purpose, price: { not: null }, size: { not: null }, id: { not: unit.id } }, select: { price: true, size: true, sizeUnit: true }, take: 400 }) : [],
    can(user, "crm.matches") ? db.propertyMatch.count({ where: { unitId: unit.id } }) : Promise.resolve(null),
  ]);
  const peerRates = peers.map((p) => pricePerSqft(p.price, p.size, p.sizeUnit)).filter((x): x is number => !!x);
  const areaAvg = peerRates.length >= 3 ? peerRates.reduce((a, b) => a + b, 0) / peerRates.length : null;
  const vsArea = areaAvg && ppsf ? Math.round(((ppsf - areaAvg) / areaAvg) * 100) : null;
  const daysListed = differenceInCalendarDays(new Date(), unit.createdAt);
  const sqft = sqftOf(unit.size, unit.sizeUnit);
  const about = plainText(unit.notes);
  const amenities = [...new Set([...perks0(unit), ...amenitiesIn(`${title}\n${about}`)])];
  const adFacts = factsIn(about);

  // Previous / next listing (same list: listings or project units, newest first), for browsing without going back.
  const sameList = { AND: [visible ?? { id: "" }, isListing ? { listingType: { not: "project" } } : { listingType: "project" }] };
  const [newer, older, listTotal, listPos] = await Promise.all([
    db.unit.findFirst({ where: { AND: [sameList, { OR: [{ createdAt: { gt: unit.createdAt } }, { createdAt: unit.createdAt, id: { gt: unit.id } }] }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } }),
    db.unit.findFirst({ where: { AND: [sameList, { OR: [{ createdAt: { lt: unit.createdAt } }, { createdAt: unit.createdAt, id: { lt: unit.id } }] }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }),
    db.unit.count({ where: sameList }),
    db.unit.count({ where: { AND: [sameList, { OR: [{ createdAt: { gt: unit.createdAt } }, { createdAt: unit.createdAt, id: { gt: unit.id } }] }] } }),
  ]);
  const prevHref = newer ? `/inventory/units/${newer.id}` : null, nextHref = older ? `/inventory/units/${older.id}` : null;

  // Everything that happened to this listing, newest first.
  const timeline = [
    { at: unit.createdAt, text: unit.externalSource === "zameen" ? "Added from Zameen" : "Listed in AMS", tone: "muted" },
    ...prices.filter((p) => p.oldPrice).map((p) => ({ at: p.changedAt, text: `Price ${p.price! < p.oldPrice! ? "dropped" : "raised"}: ${fmtPKR(p.oldPrice)} → ${fmtPKR(p.price)}`, tone: p.price! < p.oldPrice! ? "good" : "bad" })),
    ...enquiries.map((l) => ({ at: l.createdAt, text: `New lead: ${l.name}`, tone: "info", href: `/crm/leads/${l.id}` })),
    ...unit.deals.filter(({ deal }) => visibleDealIds.has(deal.id)).map(({ deal }) => ({ at: deal.createdAt, text: `Deal: ${deal.title}`, tone: "info", href: `/crm/deals/${deal.id}` })),
    ...(unit.offPortalAt ? [{ at: unit.offPortalAt, text: "Removed from Zameen", tone: "bad" }] : []),
  ].sort((x, y) => +y.at - +x.at).slice(0, 12) as { at: Date; text: string; tone: string; href?: string }[];

  const facts = [
    unit.bedrooms ? { icon: BedDouble, label: `${unit.bedrooms} Bed${unit.bedrooms === 1 ? "" : "s"}` } : null,
    unit.bathrooms ? { icon: Bath, label: `${unit.bathrooms} Bath${unit.bathrooms === 1 ? "" : "s"}` } : null,
    unit.size ? { icon: Ruler, label: sizeLabel(unit.size, unit.sizeUnit) + (sqft && unit.sizeUnit !== "sqft" ? ` · ${Math.round(sqft).toLocaleString()} sq ft` : "") } : null,
    { icon: Building2, label: unit.type },
    unit.floor ? { icon: Layers, label: `Floor ${unit.floor}` } : null,
    unit.facing ? { icon: Compass, label: `${unit.facing} facing` } : null,
  ].filter(Boolean) as { icon: typeof Ruler; label: string }[];
  const perks = perks0(unit);
  const mapQ = unit.lat && unit.lng ? `${unit.lat},${unit.lng}` : [unit.address, place].filter(Boolean).join(", ");
  const details: [string, React.ReactNode][] = ([
    ["Type", unitTypeOf(unit)], ["Listing", LISTING_TYPES.find((l) => l.value === unit.listingType)?.label], ["Purpose", unit.purpose === "rent" ? "For rent" : "For sale"],
    ["Unit no.", unit.unitNo], ["Project", unit.project ? <Link href={`/inventory/projects/${unit.project.id}`} className="hover:underline">{unit.project.name}</Link> : null], ["Block", unit.block?.name],
    ["Size", unit.size ? sizeLabel(unit.size, unit.sizeUnit) : null], ["Price / " + unit.sizeUnit, unit.price && unit.size ? fmtPKR(unit.price / unit.size) : null],
    ["Floor", unit.floor], ["Facing", unit.facing], ["Branch", unit.branch?.name], ["Added", fmtDate(unit.createdAt)],
  ] as [string, React.ReactNode][]).filter(([, v]) => v !== null && v !== undefined && v !== "");

  const editData = sp.edit && canEdit
    ? await Promise.all([
        db.project.findMany({ include: { blocks: { orderBy: { sortOrder: "asc" } } }, orderBy: { name: "asc" } }),
        assignableUsers(user, "inventory.units"),
      ])
    : null;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <ListLink href={unit.projectId ? `/inventory/projects/${unit.projectId}` : isListing ? "/inventory" : "/inventory?tab=units"} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft className="size-4" /> {unit.project?.name ?? (isListing ? "Listings" : "Projects")}
        </ListLink>
        <div className="flex flex-wrap items-center gap-2">
          <KeyNav prev={prevHref} next={nextHref} />
          <div className="flex items-center overflow-hidden rounded-lg border border-line bg-surface text-sm">
            {prevHref ? <Link href={prevHref} title="Previous (←)" className="inline-flex h-9 items-center gap-1 px-2.5 hover:bg-canvas"><ChevronLeft className="size-4" /> <span className="max-sm:hidden">Previous</span></Link> : <span className="inline-flex h-9 items-center gap-1 px-2.5 text-muted/50"><ChevronLeft className="size-4" /> <span className="max-sm:hidden">Previous</span></span>}
            <span className="border-x border-line px-2.5 text-xs tabular-nums text-muted">{listPos + 1} / {listTotal}</span>
            {nextHref ? <Link href={nextHref} title="Next (→)" className="inline-flex h-9 items-center gap-1 px-2.5 hover:bg-canvas"><span className="max-sm:hidden">Next</span> <ChevronRight className="size-4" /></Link> : <span className="inline-flex h-9 items-center gap-1 px-2.5 text-muted/50"><span className="max-sm:hidden">Next</span> <ChevronRight className="size-4" /></span>}
          </div>
          {unit.externalUrl && <a href={unit.externalUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><ExternalLink className="size-4" /> Zameen</a>}
          {canEdit && <LinkButton href={`${path}?edit=1`} variant="secondary" scroll={false}><Pencil className="size-4" /> Edit</LinkButton>}
        </div>
      </div>

      <ListingGallery
        type={unit.type}
        photos={unit.images}
        title={title}
        emptyText={unit.externalSource === "zameen" ? "Photos are on their way from Zameen" : canEdit ? "No photos yet — add them below" : "No photos yet"}
        badges={<>
          <span className="rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-900 shadow">{unit.purpose === "rent" ? "For rent" : "For sale"}</span>
          {unit.status !== "available" && <span className="rounded-full bg-slate-900/85 px-2.5 py-1 text-xs font-semibold text-white shadow">{st.label}</span>}
          {unit.externalSource === "zameen" && <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow">Zameen</span>}
          {prices[0]?.oldPrice && prices[0].price && prices[0].price < prices[0].oldPrice && <span className="rounded-full bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white shadow">Price dropped</span>}
        </>}
      />

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="min-w-0 space-y-8">
          <section>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill name={st.label} colorName={st.color} />
              {perks.map((p) => <span key={p} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">{p}</span>)}
            </div>
            <h1 className="mt-2 font-display text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{title}</h1>
            {(place || unit.address) && <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted"><MapPin className="size-4 shrink-0" /> {[unit.block?.name, unit.address || place].filter(Boolean).join(" · ")}</p>}
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              {facts.map((f) => (
                <div key={f.label} className="rounded-xl border border-line bg-surface px-3 py-3">
                  <f.icon className="size-5 text-navy-900/60" />
                  <p className="mt-1.5 text-sm font-semibold leading-tight">{f.label}</p>
                </div>
              ))}
            </div>
            {/* Phones: price and the main actions right under the title (the full card is further down). */}
            <div className="mt-5 rounded-2xl border border-line bg-surface p-4 lg:hidden">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="font-display text-2xl font-semibold text-navy-900">{fmtPKR(unit.price)}{unit.purpose === "rent" && <span className="text-sm font-normal text-muted"> / month</span>}</p>
                  {ppsf && unit.purpose !== "rent" && !off.has("inv-prices") && <p className="text-xs text-muted">{fmtPKR(ppsf)} per sq ft</p>}
                </div>
                {vsArea !== null && Math.abs(vsArea) >= 1 && <span className={`rounded-lg px-2 py-1 text-xs font-medium ${vsArea < 0 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{Math.abs(vsArea)}% {vsArea < 0 ? "below" : "above"} area avg</span>}
              </div>
              <div className="mt-3 flex gap-2">
                {canCreateDeal && <LinkButton href={`/crm/deals/new?unit=${unit.id}${unit.purpose === "rent" ? "&pipeline=" + (rentalPipelineId ?? "") : ""}`} className="flex-1 justify-center"><Handshake className="size-4" /> Deal</LinkButton>}
                {publicUrl && <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white"><MessageCircle className="size-4" /> Share</a>}
                {canEdit && unit.propertyOwnerPhone && <a href={`tel:${unit.propertyOwnerPhone}`} aria-label="Call owner" className="inline-flex h-9 items-center justify-center rounded-lg border border-line px-3"><Phone className="size-4" /></a>}
              </div>
            </div>
          </section>

          {about && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">About this property</h2>
              <ReadMore text={about} />
            </section>
          )}

          {amenities.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">Features &amp; amenities</h2>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
                {amenities.map((a) => <li key={a} className="flex items-center gap-2 text-sm"><span className="flex size-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Check className="size-3.5" /></span>{a}</li>)}
              </ul>
              {unit.externalSource && <p className="mt-2 text-xs text-muted">Picked out from the listing&apos;s description.</p>}
            </section>
          )}

          <section>
            <h2 className="mb-3 text-lg font-semibold">Details</h2>
            <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-surface sm:grid-cols-3">
              {details.map(([k, v]) => (
                <div key={k} className="-mb-px -mr-px border-b border-r border-line px-4 py-3">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="mt-0.5 truncate text-sm font-medium">{v}</dd>
                </div>
              ))}
              {adFacts.filter(([k]) => !details.some(([d]) => d.toLowerCase() === k.toLowerCase())).map(([k, v]) => (
                <div key={"ad" + k} className="-mb-px -mr-px border-b border-r border-line px-4 py-3">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="mt-0.5 truncate text-sm font-medium" title={v}>{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {mapQ && (
            <section>
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">Location</h2>
                <span className="flex gap-2">
                  <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapQ)}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-xs font-medium text-white hover:bg-navy-800"><Navigation className="size-3.5" /> Directions</a>
                  <a href={`https://www.google.com/maps?q=${encodeURIComponent(mapQ)}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg border border-line bg-surface px-3 text-xs font-medium hover:bg-canvas">Google Maps</a>
                </span>
              </div>
              <div className="overflow-hidden rounded-xl border border-line">
                <iframe title="Map" loading="lazy" referrerPolicy="no-referrer-when-downgrade" className="h-64 w-full sm:h-80" src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQ)}&z=${unit.lat ? 15 : 13}&output=embed`} />
              </div>
              {(place || unit.project?.developer) && (
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                  {place && <Link href={`/inventory?area=${encodeURIComponent(place)}&status=available`} className="hover:text-ink hover:underline">More in {place} →</Link>}
                  {unit.project?.developer && <Link href={`/inventory?developer=${encodeURIComponent(unit.project.developer)}&status=available`} className="hover:text-ink hover:underline">By {unit.project.developer} →</Link>}
                </p>
              )}
            </section>
          )}

          {canEdit && (
            <details className="group rounded-xl border border-line bg-surface" open={!unit.images.length}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
                <span className="flex items-center gap-2"><ImagePlus className="size-4 text-muted" /> Manage photos <span className="font-normal text-muted">{unit.images.length}</span></span>
                <ChevronRight className="size-4 text-muted transition group-open:rotate-90" />
              </summary>
              <div className="border-t border-line p-3">
                <PhotoManager editOnly photos={unit.images} title={title} path={path} selectedId={sp.photo} canEdit={canEdit} owner={{ name: "unitId", value: id }} upload={uploadUnitImages} setCover={setUnitCover} remove={deleteUnitImage} />
              </div>
            </details>
          )}

          {similar.length > 0 && (
            <section>
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">Similar listings</h2>
                {place && <Link href={`/inventory?area=${encodeURIComponent(place)}&status=available`} className="text-sm font-medium text-navy-900 hover:underline">See all</Link>}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {similar.map((u) => (
                  <Link key={u.id} href={`/inventory/units/${u.id}`} className="group flex gap-3 rounded-xl border border-line bg-surface p-2.5 transition hover:border-navy-900/25 hover:shadow-sm">
                    <div className="relative size-24 shrink-0 overflow-hidden rounded-lg bg-canvas">
                      <PropertyArt type={unit.type} className="absolute inset-0" />
                      {u.images[0] && <SafeImg src={fileUrl(u.images[0].path, 300)} alt="" className="relative size-full object-cover transition group-hover:scale-105" />}
                    </div>
                    <div className="min-w-0 py-0.5">
                      <p className="font-semibold text-navy-900">{fmtPKR(u.price)}{u.purpose === "rent" && <span className="text-xs font-normal text-muted"> /mo</span>}</p>
                      <p className="truncate text-sm font-medium">{u.title || u.unitNo}</p>
                      <p className="mt-0.5 text-xs text-muted">{[u.bedrooms && `${u.bedrooms} bed`, u.bathrooms && `${u.bathrooms} bath`, sizeLabel(u.size, u.sizeUnit)].filter(Boolean).join(" · ")}</p>
                      {u.price && unit.price && <p className={`mt-1 text-xs font-medium ${u.price < unit.price ? "text-emerald-700" : "text-muted"}`}>{u.price === unit.price ? "Same price" : `${fmtPKR(Math.abs(u.price - unit.price))} ${u.price < unit.price ? "cheaper" : "more"}`}</p>}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {timeline.length > 1 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">Activity</h2>
              <ol className="relative space-y-4 border-l border-line pl-5">
                {timeline.map((t, i) => (
                  <li key={i} className="relative">
                    <span className={`absolute -left-[25px] top-1 size-2.5 rounded-full ring-4 ring-canvas ${t.tone === "good" ? "bg-emerald-500" : t.tone === "bad" ? "bg-rose-500" : t.tone === "info" ? "bg-sky-500" : "bg-slate-400"}`} />
                    <p className="text-sm">{t.href ? <Link href={t.href} className="font-medium hover:underline">{t.text}</Link> : t.text}</p>
                    <p className="text-xs text-muted">{format(t.at, "d MMM yyyy")}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Card className="overflow-hidden p-0">
            <div className="p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{unit.purpose === "rent" ? "Monthly rent" : "Demand"}</p>
              <p className="mt-1 font-display text-3xl font-semibold text-navy-900">{fmtPKR(unit.price)}{unit.purpose === "rent" && <span className="text-base font-normal text-muted"> / month</span>}</p>
              {ppsf && unit.purpose !== "rent" && !off.has("inv-prices") && <p className="mt-0.5 text-sm text-muted">{fmtPKR(ppsf)} per sq ft</p>}
              {vsArea !== null && Math.abs(vsArea) >= 1 && (
                <p className={`mt-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${vsArea < 0 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                  {vsArea < 0 ? <TrendingDown className="size-3.5" /> : <TrendingUp className="size-3.5" />}
                  {Math.abs(vsArea)}% {vsArea < 0 ? "below" : "above"} the average {unit.type.toLowerCase()} in {place} ({fmtPKR(Math.round(areaAvg!))}/sq ft, {peerRates.length} listings)
                </p>
              )}
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <Stat icon={CalendarDays} n={daysListed} label={daysListed === 1 ? "day listed" : "days listed"} />
                <Stat icon={Eye} n={unit.publicViews ?? 0} label="link views" />
                <Stat icon={UserRound} n={enquiries.length} label={enquiries.length === 1 ? "lead" : "leads"} />
              </div>
              <div className="mt-4 grid gap-2">
                {canCreateDeal && <LinkButton href={`/crm/deals/new?unit=${unit.id}${unit.purpose === "rent" ? "&pipeline=" + (rentalPipelineId ?? "") : ""}`} prefetch className="w-full justify-center"><Handshake className="size-4" /> Create deal</LinkButton>}
                {publicUrl && (
                  <div className="flex gap-2">
                    <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"><MessageCircle className="size-4" /> Share on WhatsApp</a>
                    <CopyLink url={publicUrl} />
                  </div>
                )}
              </div>
              {publicUrl && <p className="mt-2 text-xs text-muted">Shares a page with the photos, price and your contact. Owner details and notes stay private. <a href={publicUrl} target="_blank" rel="noreferrer" className="font-medium text-navy-900 hover:underline">Preview</a></p>}
            </div>
            {matchCount !== null && matchCount > 0 && (
              <Link href="/crm/matches" className="flex items-center gap-2 border-t border-line bg-violet-50 px-5 py-3 text-sm font-medium text-violet-900 hover:bg-violet-100">
                <Sparkles className="size-4" /> {matchCount} matching buyer{matchCount === 1 ? "" : "s"} for this property →
              </Link>
            )}
          </Card>

          {canEdit && (
            <Card className="p-5">
              <h2 className="mb-2 text-sm font-semibold">Status</h2>
              {unit.activeDealId ? (
                <p className="text-sm text-muted">Managed by its deal. Change the deal stage to update it.</p>
              ) : (
                <>
                  {/* One form per button: the clicked button's value isn't sent with a server-action form. */}
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-canvas p-1">
                    {(["available", "hold", "offmarket"] as const).map((s) => (
                      <form key={s} action={setUnitStatus}>
                        <input type="hidden" name="id" value={id} />
                        <input type="hidden" name="status" value={s} />
                        <button disabled={unit.status === s} className="w-full rounded-md px-2 py-1.5 text-sm text-muted enabled:hover:text-ink disabled:bg-surface disabled:font-medium disabled:text-ink disabled:shadow-sm">
                          {unitStatus(s).label}
                        </button>
                      </form>
                    ))}
                  </div>
                  {unit.status === "hold" && (
                    <p className="mt-2 text-xs text-muted">{unit.holdUntil ? `On hold until ${format(unit.holdUntil, "d MMM yyyy")}, then it becomes available again automatically.` : "On hold with no end date."}</p>
                  )}
                </>
              )}
            </Card>
          )}

          <Card className="divide-y divide-line p-0">
            {unit.owner && (
              <div className="flex items-center gap-3 p-4">
                <Avatar name={unit.owner.name} className="size-10" />
                <div className="min-w-0 flex-1"><p className="text-xs text-muted">Listing agent</p><p className="truncate text-sm font-medium">{unit.owner.name}</p></div>
                {unit.owner.phone && <a href={`tel:${unit.owner.phone}`} aria-label="Call agent" className="rounded-full border border-line p-2 hover:bg-canvas"><Phone className="size-4" /></a>}
              </div>
            )}
            {/* Owner (seller) details: only for people who may edit this listing — its agent, Listings Manager, Super Admin. */}
            {canEdit && unit.propertyOwner && (
              <div className="flex items-center gap-3 p-4">
                <div className="flex size-10 items-center justify-center rounded-full bg-amber-50 text-amber-700"><Tag className="size-4" /></div>
                <div className="min-w-0 flex-1"><p className="text-xs text-muted">Property owner</p><p className="truncate text-sm font-medium">{unit.propertyOwner}</p>{unit.propertyOwnerPhone && <p className="text-xs text-muted">{unit.propertyOwnerPhone}</p>}</div>
                {unit.propertyOwnerPhone && <>
                  <a href={`https://wa.me/${unit.propertyOwnerPhone.replace(/\D/g, "").replace(/^0/, "92")}`} target="_blank" rel="noreferrer" aria-label="WhatsApp owner" className="rounded-full border border-line p-2 hover:bg-canvas"><MessageCircle className="size-4 text-emerald-600" /></a>
                  <a href={`tel:${unit.propertyOwnerPhone}`} aria-label="Call owner" className="rounded-full border border-line p-2 hover:bg-canvas"><Phone className="size-4" /></a>
                </>}
              </div>
            )}
            {ownerUrl && (
              <div className="p-4">
                <p className="text-sm font-medium">Owner link</p>
                <p className="mb-2 text-xs text-muted">The owner sees views, enquiries, matching buyers, visits and price history (counts only).</p>
                <div className="flex flex-wrap gap-2">
                  {unit.propertyOwnerPhone && <a href={`https://wa.me/${unit.propertyOwnerPhone.replace(/\D/g, "").replace(/^0/, "92")}?text=${encodeURIComponent(`Assalam o Alaikum${unit.propertyOwner ? ` ${unit.propertyOwner}` : ""}, you can see how your property is doing here any time: ${ownerUrl}`)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><MessageCircle className="size-4 text-emerald-600" /> Send to owner</a>}
                  <CopyLink url={ownerUrl} />
                </div>
              </div>
            )}
          </Card>

          {enquiries.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-2 text-sm font-semibold">Leads for this property <span className="font-normal text-muted">{enquiries.length}</span></h2>
              <ul className="divide-y divide-line">
                {enquiries.map((l) => (
                  <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
                    <Link href={`/crm/leads/${l.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{l.name}</Link>
                    <StatusPill name={l.status.name} colorName={l.status.color} />
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-5">
            <h2 className="mb-2 text-sm font-semibold">Deals <span className="font-normal text-muted">{unit.deals.length}</span></h2>
            {unit.deals.length === 0 ? (
              <p className="text-sm text-muted">Not linked to any deal yet.</p>
            ) : (
              <ul className="space-y-2.5 text-sm">
                {unit.deals.map(({ deal }) => (
                  <li key={deal.id} className="flex items-center justify-between gap-2">
                    {visibleDealIds.has(deal.id) ? <Link href={`/crm/deals/${deal.id}`} className="truncate font-medium hover:underline">{deal.title}</Link> : <span className="truncate text-muted">{deal.owner?.name ?? "Another agent"}’s deal</span>}
                    <StatusPill name={deal.stage.name} colorName={deal.stage.color} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {prices.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-2 text-sm font-semibold">Price history</h2>
              <ul className="divide-y divide-line text-sm">
                {prices.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="text-xs text-muted">{format(p.changedAt, "d MMM yyyy")}</span>
                    <span className={p.oldPrice && p.price && p.price < p.oldPrice ? "text-emerald-700" : p.oldPrice && p.price && p.price > p.oldPrice ? "text-red-700" : ""}>{p.oldPrice ? `${fmtPKR(p.oldPrice)} → ` : ""}<b className="font-medium">{fmtPKR(p.price)}</b></span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {unit.externalSource === "zameen" && (
            <p className="px-1 text-xs text-muted">From Zameen{unit.externalId ? ` #${unit.externalId}` : ""}{unit.syncedAt ? ` · synced ${unit.syncedAt.toLocaleDateString("en-GB")}` : ""}{unit.offPortalAt ? " · no longer on Zameen" : ""}</p>
          )}
          {canDelete && unit.deals.length === 0 && (
            <form action={deleteUnit}>
              <input type="hidden" name="id" value={id} />
              <Button variant="ghost" className="text-muted hover:text-red-600"><Trash2 className="size-4" /> {isListing ? "Delete listing" : "Delete unit"}</Button>
            </form>
          )}
        </aside>
      </div>

      {editData && (
        <Drawer title={isListing ? "Edit listing" : "Edit unit"} closeHref={path}>
          <UnitForm unit={unit} projects={editData[0]} owners={editData[1]} currentUserId={user.id} cancelHref={path} allowedTypes={[]} />
        </Drawer>
      )}
    </>
  );
}

function Stat({ icon: Icon, n, label }: { icon: typeof Eye; n: number; label: string }) {
  return (
    <div className="rounded-lg bg-canvas px-2 py-2.5">
      <Icon className="mx-auto size-4 text-muted" />
      <p className="mt-1 text-base font-semibold tabular-nums">{n}</p>
      <p className="text-[11px] leading-tight text-muted">{label}</p>
    </div>
  );
}

const perks0 = (u: { corner: boolean; parkFacing: boolean; mainRoad: boolean }) => [u.corner && "Corner", u.parkFacing && "Park facing", u.mainRoad && "Main road"].filter(Boolean) as string[];
