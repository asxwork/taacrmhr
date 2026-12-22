import { dealTypes } from "@/lib/deal-types";
import { unitTypeOf } from "@/lib/deal-types-shared";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { subDays } from "date-fns";
import { Bath, BedDouble, Building, Camera, ExternalLink, Eye, Flame, Globe, ImageOff, CopyX, BarChart3, Map as MapIcon, LayoutGrid, List, MapPin, Pencil, Plus, Ruler, Search, SlidersHorizontal, Sparkles, Upload } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can, scopeFor } from "@/lib/permissions";
import { color, fmtPKR, parseAmount } from "@/lib/crm";
import { LISTING_TYPES, UNIT_STATUSES, UNIT_TYPES, areaNames, areaOf, areaWhere, developerNames, guessArea, sizeLabel, syncInventoryCatalog, unitStatus, unitWhere } from "@/lib/inventory";
import { matchArea } from "@/lib/inventory-shared";
import { AREA_KINDS, PROJECT_PROPERTY_TYPES, csv, projectStage, toSqft } from "@/lib/inventory-shared";
import { ProjectCard, projectShareText, type ProjectCardData } from "@/components/inventory/project-card";
import { AreaForm, DeveloperForm } from "./catalog-forms";
import { fileUrl } from "@/lib/files";
import { cn } from "@/lib/utils";
import { Badge, Card, Drawer, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { Pagination, StatusPill, hrefWith } from "@/components/crm/bits";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { CardPhotos } from "@/components/inventory/card-photos";
import { plainText } from "@/lib/listing-text";
import { demoProjectsLoaded } from "@/lib/demo-projects";
import { confirmStillAvailable, toggleDemoProjects } from "./actions";

// Units with no Type of their own get one from their listing type.
const KIND_FROM_LISTING: Record<string, string> = { "Off-plan": "project", Sale: "resale", Rental: "rental" };

export const metadata = { title: "Inventory" };

const PAGE_SIZE = 48;
type SP = {
  kind?: string;
  tab?: string; q?: string; project?: string; type?: string; status?: string; listing?: string; purpose?: string;
  min?: string; max?: string; view?: string; page?: string; new?: string; aview?: string;
  developer?: string; area?: string; beds?: string; feat?: string; sort?: string; add?: string; city?: string;
  owner?: string; stale?: string; src?: string; preview?: string;
};
// Listings = properties for sale / rent (Zameen and agents' own); project units = off-plan units inside a project.
const TABS = [["listings", "Listings"], ["projects", "Projects"], ["developers", "Developers"], ["areas", "Areas"]] as const;
const SORTS = [["", "Project & unit"], ["price", "Price: low to high"], ["-price", "Price: high to low"], ["new", "Newest first"], ["size", "Size: large first"]] as const;
const FEATURES = [["corner", "Corner"], ["park", "Park facing"], ["road", "Main road"]] as const;
const ago = (d: Date) => { const days = Math.floor((Date.now() - +d) / 86_400_000); return days < 1 ? "today" : days === 1 ? "yesterday" : days < 30 ? `${days}d ago` : days < 365 ? `${Math.floor(days / 30)}mo ago` : `${Math.floor(days / 365)}y ago`; };
const short = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(n >= 1e9 ? 0 : 1)} Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)} Lac` : n.toLocaleString("en-PK"));
const range = (a: number | null | undefined, b: number | null | undefined) => (a && b ? (a === b ? short(a) : `${short(a)} – ${short(b)}`) : "—");

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  if (sp.new) redirect(hrefWith("/inventory/new", { tab: sp.tab }, {})); // old links
  const canProjects = can(user, "inventory.projects");
  const demoOn = user.isSuperAdmin ? await demoProjectsLoaded() : false;
  const off = user.isSuperAdmin ? await (await import("@/lib/features")).disabledFeatures() : new Set<string>();
  // Who may see which units, and the project / developer / area lists, in one round.
  const [visible, projects, developers, areas, kinds] = await Promise.all([
    unitWhere(user, "view"),
    db.project.findMany({ include: { blocks: { orderBy: { sortOrder: "asc" } }, images: { orderBy: { sortOrder: "asc" }, take: 1 }, _count: { select: { files: true } } }, orderBy: { name: "asc" } }),
    developerNames(), areaNames(), dealTypes(),
  ]);
  if (!visible && !canProjects) redirect("/no-access");
  // Project units aren't shown any more (kept in the data): old links go to Projects.
  if (sp.tab === "units" || sp.listing === "project") redirect("/inventory?tab=projects");
  const tab = (TABS.some(([t]) => t === sp.tab) ? sp.tab : visible ? "listings" : "projects") as (typeof TABS)[number][0] | "units";
  // Projects-only people (Projects Manager) land on Projects; listings-only people (Listings Manager) never see the catalogue tabs.
  if ((tab === "listings" || tab === "units") && !visible) redirect("/inventory?tab=projects");
  if ((tab === "developers" || tab === "areas") && !canProjects) redirect("/inventory");
  const stock = tab === "listings" || tab === "units";
  const word = tab === "units" ? "unit" : "listing";
  if (tab === "projects" && !canProjects) redirect("/inventory");
  const view = sp.view === "table" ? "table" : "grid";
  const page = Math.max(1, Number(sp.page) || 1);
  const keep = { tab: sp.tab, q: sp.q, project: sp.project, type: sp.type, status: sp.status, listing: sp.listing, kind: sp.kind, purpose: sp.purpose, min: sp.min, max: sp.max, view: sp.view, developer: sp.developer, area: sp.area, beds: sp.beds, feat: sp.feat, sort: sp.sort, owner: sp.owner, stale: sp.stale, src: sp.src };
  const allowedTypes = [
    ...(can(user, "inventory.projects", "create") ? ["project"] : []),
    ...(can(user, "inventory.units", "create") ? ["resale", "rental"] : []),
  ];

  const canCatalog = user.isSuperAdmin || can(user, "inventory.projects", "edit") || can(user, "inventory.projects", "create");
  if (tab === "developers" || tab === "areas") await syncInventoryCatalog();
  const [devRecs, areaRecs] = tab === "developers" || tab === "areas" ? await Promise.all([db.developer.findMany(), db.inventoryArea.findMany()]) : [[], []];
  const addDrawer = sp.add && canCatalog && (tab === "developers" || tab === "areas") ? (
    <Drawer title={tab === "developers" ? "Add developer" : "Add area"} closeHref={`/inventory?tab=${tab}`}>{tab === "developers" ? <DeveloperForm /> : <AreaForm areas={areaRecs.map((a) => a.name).sort()} />}</Drawer>
  ) : null;
  const header = (
    <>
      {addDrawer}
      <PageHeader
        title={tab === "units" ? "Project stock" : tab === "listings" ? "Listings" : tab === "projects" ? "Projects" : tab === "developers" ? "Developers" : tab === "areas" ? "Areas" : "Inventory"}
        eyebrow={stock ? "Inventory" : undefined}
        actions={
          <>
            {stock && (
              <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
                {([["grid", LayoutGrid, "Cards"], ["table", List, "Table"]] as const).map(([v, Icon, label]) => (
                  <Link key={v} href={hrefWith("/inventory", keep, { view: v === "grid" ? undefined : v, page: undefined })} className={cn("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm", view === v ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>
                    <Icon className="size-4" /> {label}
                  </Link>
                ))}
              </div>
            )}
            {(tab === "developers" || tab === "areas") && canCatalog && (
              <Link href={`/inventory?tab=${tab}&add=1`} scroll={false} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas"><Plus className="size-4" /> {tab === "developers" ? "Add developer" : "Add area"}</Link>
            )}
            {tab === "listings" && (user.isSuperAdmin || (can(user, "inventory.units", "create") && scopeFor(user, "inventory.units", "edit") === "all")) && (
              <LinkButton href="/inventory/zameen" variant="secondary"><Globe className="size-4" /> Zameen sync</LinkButton>
            )}
            {tab === "listings" && (user.isSuperAdmin || (can(user, "inventory.units", "edit") && scopeFor(user, "inventory.units", "edit") === "all")) && (
              <LinkButton href="/inventory/logo-photos" variant="secondary"><ImageOff className="size-4" /> Logo photos</LinkButton>
            )}
            {tab === "listings" && (user.isSuperAdmin || (can(user, "inventory.units", "edit") && scopeFor(user, "inventory.units", "edit") === "all")) && (
              <LinkButton href="/inventory/duplicates" variant="secondary"><CopyX className="size-4" /> Duplicates</LinkButton>
            )}
            {tab === "listings" && (
              <LinkButton href="/inventory/map" variant="secondary"><MapIcon className="size-4" /> Map</LinkButton>
            )}
            {tab === "projects" && (
              <LinkButton href="/inventory/projects/stock" variant="secondary"><BarChart3 className="size-4" /> Stock board</LinkButton>
            )}
            {tab === "projects" && user.isSuperAdmin && (
              <form action={toggleDemoProjects}>
                <input type="hidden" name="op" value={demoOn ? "remove" : "load"} />
                <button className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas" title={demoOn ? "Deletes only the demo projects, their units, photos and demo developers/areas" : "Adds 6 sample projects with photos, plans and units — remove them any time"}>
                  <Sparkles className="size-4" /> {demoOn ? "Remove demo projects" : "Load demo projects"}
                </button>
              </form>
            )}
            {tab === "listings" && allowedTypes.some((t) => t !== "project") && (
              <LinkButton href="/inventory/import" variant="secondary"><Upload className="size-4" /> Import</LinkButton>
            )}
            {tab === "projects" && user.isSuperAdmin && !off.has("inv-projects-ai") && (
              <LinkButton href="/inventory/projects/ai" variant="secondary"><Sparkles className="size-4" /> AI mode</LinkButton>
            )}
            {(tab === "projects" || tab === "developers" || tab === "units" ? can(user, "inventory.projects", "create") : tab === "listings" ? allowedTypes.some((t) => t !== "project") : false) && (
              <LinkButton href={hrefWith("/inventory/new", { tab: tab === "developers" ? "projects" : tab === "listings" ? undefined : tab }, {})} prefetch>
                <Plus className="size-4" /> {tab === "projects" || tab === "developers" ? "New project" : tab === "units" ? "Add unit" : "Add listing"}
              </LinkButton>
            )}
          </>
        }
      />
    </>
  );

  // ---------- Projects ----------
  if (tab === "projects") {
    const pq = (sp.q ?? "").trim().toLowerCase();
    const shown = projects.filter((p) => (!sp.developer || p.developer === sp.developer) && (!sp.area || p.location === sp.area || (!!p.location && (guessArea(p.location, areas) === sp.area || p.location.toLowerCase().includes(sp.area.toLowerCase())))) && (!sp.status || p.status === sp.status)
      && (!sp.type || csv(p.propertyTypes).includes(sp.type)) && (!pq || [p.name, p.location, p.developer, p.code].some((x) => (x ?? "").toLowerCase().includes(pq))));
    const [mins, planFiles, logos] = await Promise.all([
      db.unit.groupBy({ by: ["projectId"], where: { listingType: "project", status: "available", price: { gt: 0 } }, _min: { price: true } }),
      db.projectFile.groupBy({ by: ["projectId"], where: { kind: "payment_plan" }, _count: true }),
      db.developer.findMany({ where: { logo: { not: null } }, select: { name: true, logo: true } }),
    ]);
    const cards = shown.map((p) => {
      const plans = (planFiles.find((f) => f.projectId === p.id)?._count ?? 0) || (p.planDownPct != null ? 1 : 0);
      const data: ProjectCardData = {
        id: p.id, name: p.name, location: p.location, city: p.city, developer: p.developer, status: p.status, possession: p.possession,
        launchPrice: p.launchPrice ?? mins.find((m) => m.projectId === p.id)?._min.price ?? null, cover: p.images[0]?.path ?? null,
        logo: logos.find((l) => l.name === p.developer)?.logo ?? null, plans, propertyTypes: p.propertyTypes,
      };
      return { data, share: projectShareText(data, p.summary) };
    });
    return (
      <>
        {header}
        <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
          <input type="hidden" name="tab" value="projects" />
          <label className="relative min-w-52 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q} placeholder="Find a project, developer or area" className="input pl-9" /></label>
          <select name="developer" defaultValue={sp.developer ?? ""} className="input w-44" aria-label="Developer"><option value="">All developers</option>{developers.map((d) => <option key={d}>{d}</option>)}</select>
          <select name="area" defaultValue={sp.area ?? ""} className="input w-44" aria-label="Area"><option value="">All areas</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
          <select name="type" defaultValue={sp.type ?? ""} className="input w-40" aria-label="Property type"><option value="">Any property type</option>{PROJECT_PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <select name="status" defaultValue={sp.status ?? ""} className="input w-44" aria-label="Stage"><option value="">Any stage</option><option value="upcoming">Upcoming</option><option value="active">Off-plan</option><option value="completed">Ready</option></select>
        </AutoFilterForm>
        {cards.length === 0 ? (
          <Card><EmptyState title={projects.length ? "No projects match" : "No projects yet"} description={projects.length ? "Try clearing filters." : "Create a project with its photos, brochure and payment plan."} /></Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {cards.map((c) => <ProjectCard key={c.data.id} p={c.data} share={c.share} />)}
          </div>
        )}
      </>
    );
  }

  // ---------- Developers ----------
  if (tab === "developers") {
    const since = subDays(new Date(), 90);
    const [byStatus, avail, demand] = await Promise.all([
      db.unit.groupBy({ by: ["projectId", "status"], where: { AND: [visible ?? { id: "" }, { projectId: { not: null } }] }, _count: true }),
      db.unit.groupBy({ by: ["projectId"], where: { AND: [visible ?? { id: "" }, { projectId: { not: null }, status: "available" }] }, _sum: { price: true }, _min: { price: true }, _max: { price: true } }),
      db.lead.groupBy({ by: ["projectId"], where: { projectId: { not: null }, createdAt: { gte: since } }, _count: true }),
    ]);
    const groups = [...new Set([...devRecs.map((d) => d.name), ...projects.map((p) => p.developer ?? "")])].sort((a, b) => (a ? (b ? a.localeCompare(b) : -1) : 1)).map((dev) => {
      const ps = projects.filter((p) => (p.developer ?? "") === dev);
      const ids = new Set(ps.map((p) => p.id));
      const st = byStatus.filter((r) => r.projectId && ids.has(r.projectId));
      const av = avail.filter((r) => r.projectId && ids.has(r.projectId));
      const total = st.reduce((s, r) => s + r._count, 0);
      const statusRows = UNIT_STATUSES.map((s) => ({ status: s.value, n: st.filter((r) => r.status === s.value).reduce((a, r) => a + r._count, 0) })).filter((r) => r.n);
      const available = statusRows.find((r) => r.status === "available")?.n ?? 0;
      const moved = statusRows.filter((r) => ["booked", "sold"].includes(r.status)).reduce((a, r) => a + r.n, 0);
      const mins = av.map((r) => r._min.price).filter((x): x is number => !!x), maxs = av.map((r) => r._max.price).filter((x): x is number => !!x);
      const leads = demand.filter((r) => r.projectId && ids.has(r.projectId)).reduce((a, r) => a + r._count, 0);
      const rec = devRecs.find((d) => d.name === dev);
      return { dev, rec, ps, total, statusRows, available, moved, value: av.reduce((a, r) => a + (r._sum.price ?? 0), 0), min: mins.length ? Math.min(...mins) : null, max: maxs.length ? Math.max(...maxs) : null, leads };
    })
      .filter((g) => {
        const dq = (sp.q ?? "").trim().toLowerCase();
        return (!dq || g.dev.toLowerCase().includes(dq) || g.ps.some((p) => p.name.toLowerCase().includes(dq))) && (!sp.city || g.rec?.city === sp.city || g.ps.some((p) => p.city === sp.city))
          && (!sp.stale || (sp.stale === "free" ? g.available > 0 : sp.stale === "none" ? g.ps.length === 0 : true));
      })
      .sort((a, b) => (sp.sort === "name" ? a.dev.localeCompare(b.dev) : sp.sort === "stock" ? b.available - a.available : sp.sort === "leads" ? b.leads - a.leads : sp.sort === "projects" ? b.ps.length - a.ps.length : 0));
    const devCities = [...new Set([...devRecs.map((d) => d.city ?? ""), ...projects.map((p) => p.city)].filter(Boolean))].sort();
    return (
      <>
        {header}
        <AutoFilterForm className="mb-4 flex flex-wrap items-center gap-2">
          <input type="hidden" name="tab" value="developers" />
          <label className="relative min-w-52 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q} placeholder="Find a developer or project" className="input pl-9" /></label>
          {devCities.length > 1 && <select name="city" defaultValue={sp.city ?? ""} className="input w-40" aria-label="City"><option value="">All cities</option>{devCities.map((c) => <option key={c}>{c}</option>)}</select>}
          <select name="stale" defaultValue={sp.stale ?? ""} className="input w-48" aria-label="Show"><option value="">All developers</option><option value="none">No projects yet</option></select>
          <select name="sort" defaultValue={sp.sort ?? ""} className="input w-44" aria-label="Sort"><option value="">Name A–Z</option><option value="projects">Most projects</option><option value="leads">Most leads (90 days)</option></select>
        </AutoFilterForm>
        {groups.length === 0 ? <Card><EmptyState title={devRecs.length || projects.length ? "No developers match" : "No projects yet"} description="Add projects with their developer to see stock per developer." /></Card> : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {groups.map((g) => (
              <Card key={g.dev || "none"} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  {g.rec?.logo ? <span className="flex h-12 w-20 shrink-0 items-center justify-center rounded-lg border border-line bg-white p-1.5"><SafeImg src={fileUrl(g.rec.logo, 160)} alt="" className="max-h-9 w-auto object-contain" /></span>
                    : <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-navy-900/10 font-display text-lg font-semibold text-navy-900">{(g.dev || "?").slice(0, 1)}</span>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold">{g.rec ? <Link href={`/inventory/developers/${g.rec.id}`} className="hover:underline">{g.dev}</Link> : g.dev || "No developer set"}</p>
                    <p className="text-sm text-muted">{g.ps.length} project{g.ps.length === 1 ? "" : "s"}{g.rec?.city ? ` · ${g.rec.city}` : ""}{g.rec?.since ? ` · since ${g.rec.since}` : ""}</p>
                  </div>
                  {g.dev && <Link href={hrefWith("/inventory", {}, { tab: "projects", developer: g.dev })} className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-canvas">Projects</Link>}
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {([["Upcoming", g.ps.filter((p) => p.status === "upcoming").length], ["Off-plan", g.ps.filter((p) => p.status === "active").length], ["Ready", g.ps.filter((p) => p.status === "completed").length], ["Leads 90d", g.leads]] as const).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-canvas px-3 py-2"><dt className="text-[11px] uppercase tracking-wide text-muted">{k}</dt><dd className="text-sm font-semibold tabular-nums">{v}</dd></div>
                  ))}
                </dl>
                <ul className="mt-4 divide-y divide-line text-sm">
                  {g.ps.map((p) => {
                    const l = demand.find((r) => r.projectId === p.id)?._count ?? 0;
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                        <Link href={`/inventory/projects/${p.id}`} className="min-w-0 truncate font-medium hover:underline">{p.name}<span className="ml-2 text-xs font-normal text-muted">{p.location ?? ""}</span></Link>
                        <span className="flex shrink-0 items-center gap-3 text-xs text-muted">
                          <span>{projectStage(p.status)}{p.launchPrice ? ` · from ${short(p.launchPrice)}` : ""}</span>
                          {l > 0 && <Link href={`/crm/leads?project=${p.id}`} className="hover:underline">{l} leads</Link>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </>
    );
  }

  // ---------- Areas ----------
  if (tab === "areas") {
    const since = subDays(new Date(), 90);
    const projView = sp.aview === "projects";
    const [all, leads, projAll] = await Promise.all([
      db.unit.findMany({ where: visible ?? { id: "" }, select: { status: true, price: true, type: true, area: true, address: true, purpose: true, size: true, sizeUnit: true, createdAt: true, images: { select: { path: true }, orderBy: { sortOrder: "asc" }, take: 1 }, project: { select: { id: true, name: true, location: true } } } }),
      db.lead.findMany({ where: { createdAt: { gte: since }, OR: [{ location: { not: null } }, { projectId: { not: null } }] }, select: { location: true, project: { select: { location: true } } } }),
      // Projects per area (for the Projects view, and a real cover photo when the area has none).
      db.project.findMany({ where: { active: true }, select: { id: true, name: true, location: true, developer: true, possession: true, launchPrice: true, priceTo: true, status: true, images: { select: { path: true }, orderBy: { sortOrder: "asc" }, take: 1 } } }),
    ]);
    const projByArea = new Map<string, typeof projAll>();
    // Matched to the saved areas ("DHA Phase 8, Karachi" counts under DHA Phase 8), not split by spelling.
    const recNames = areaRecs.map((a) => a.name);
    for (const p of projAll) { const a = matchArea(p.location, recNames) ?? "Other / not set"; projByArea.set(a, [...(projByArea.get(a) ?? []), p]); }
    const map = new Map<string, typeof all>(areaRecs.map((a) => [a.name, []]));
    if (projView) for (const a of projByArea.keys()) if (!map.has(a)) map.set(a, []);
    for (const u of all) { const a = matchArea(areaOf(u) ?? guessArea(u.address, areas), recNames) ?? "Other / not set"; map.set(a, [...(map.get(a) ?? []), u]); }
    const leadArea = leads.map((l) => (l.project?.location ?? l.location ?? "").toLowerCase()).filter(Boolean);
    const week = subDays(new Date(), 7);
    const q = (sp.q ?? "").trim().toLowerCase();
    const cities = [...new Set(areaRecs.map((a) => a.city))].sort();
    const rows = [...map.entries()].map(([area, us]) => {
      const rec = areaRecs.find((a) => a.name === area);
      const free = us.filter((u) => u.status === "available");
      const prices = free.map((u) => u.price).filter((x): x is number => !!x);
      const perSqft = free.filter((u) => u.purpose !== "rent").map((u) => { const ft = toSqft(u.size, u.sizeUnit); return ft && u.price ? u.price / ft : null; }).filter((x): x is number => !!x);
      const typeCount = [...us.reduce((m, u) => m.set(u.type, (m.get(u.type) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
      const projs = [...new Map(us.filter((u) => u.project).map((u) => [u.project!.id, u.project!.name])).entries()];
      const want = area === "Other / not set" ? 0 : leadArea.filter((l) => l.includes(area.toLowerCase())).length;
      const subs = areaRecs.filter((a) => a.parent === area).length;
      const ps = projByArea.get(area) ?? [];
      const pPrices = ps.flatMap((p) => [p.launchPrice, p.priceTo]).filter((x): x is number => !!x);
      const cover = rec?.photo ?? us.find((u) => u.images[0])?.images[0]?.path ?? ps.find((p) => p.images[0])?.images[0]?.path ?? null;
      return { area, rec, cover, ps, pMin: pPrices.length ? Math.min(...pPrices) : null, pMax: pPrices.length ? Math.max(...pPrices) : null,
        devs: [...new Set(ps.map((p) => p.developer).filter(Boolean))] as string[], total: us.length, free: free.length, rent: free.filter((u) => u.purpose === "rent").length, min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null,
        sqft: perSqft.length ? Math.round(perSqft.reduce((a, b) => a + b, 0) / perSqft.length) : null, fresh: us.filter((u) => u.createdAt >= week).length, typeCount, projs, want, subs, sale: free.filter((u) => u.purpose !== "rent").length };
    })
      .filter((r) => (!projView || r.ps.length) && (!q || r.area.toLowerCase().includes(q) || (r.rec?.parent ?? "").toLowerCase().includes(q) || (r.rec?.tags ?? "").toLowerCase().includes(q)) && (!sp.city || r.rec?.city === sp.city) && (!sp.kind || r.rec?.kind === sp.kind) && (!sp.type || r.typeCount.some(([t]) => t === sp.type)))
      .sort((a, b) => (a.area === "Other / not set" ? 1 : b.area === "Other / not set" ? -1
        : projView && !sp.sort ? b.ps.length - a.ps.length || b.want - a.want : sp.sort === "demand" ? b.want - a.want : sp.sort === "name" ? a.area.localeCompare(b.area) : sp.sort === "price" ? (a.sqft ?? 9e15) - (b.sqft ?? 9e15) : sp.sort === "new" ? b.fresh - a.fresh : b.free - a.free || b.want - a.want));
    return (
      <>
        {header}
        <AutoFilterForm className="mb-4 flex flex-wrap items-center gap-2">
          <input type="hidden" name="tab" value="areas" />
          {sp.aview && <input type="hidden" name="aview" value={sp.aview} />}
          <label className="relative min-w-52 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q} placeholder="Find an area or tag, e.g. DHA, Family" className="input pl-9" /></label>
          {cities.length > 1 && <select name="city" defaultValue={sp.city ?? ""} className="input w-40" aria-label="City"><option value="">All cities</option>{cities.map((c) => <option key={c}>{c}</option>)}</select>}
          <select name="kind" defaultValue={sp.kind ?? ""} className="input w-44" aria-label="Type of area"><option value="">Any type of area</option>{AREA_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
          <select name="type" defaultValue={sp.type ?? ""} className="input w-40" aria-label="Has property type"><option value="">Any property</option>{UNIT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <select name="sort" defaultValue={sp.sort ?? ""} className="input w-48" aria-label="Sort">
            <option value="">Most free stock</option><option value="demand">Most demand</option><option value="price">Cheapest per sq ft</option><option value="new">Newest listings</option><option value="name">Name A–Z</option>
          </select>
        </AutoFilterForm>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg bg-black/5 p-0.5 text-sm" role="tablist" aria-label="Show">
            {([["", "Listings"], ["projects", "Projects"]] as const).map(([v, l]) => (
              <Link key={l} href={hrefWith("/inventory", { tab: "areas" }, { ...sp, tab: undefined, aview: v || undefined })} scroll={false} role="tab" aria-selected={(sp.aview ?? "") === v}
                className={cn("rounded-md px-3.5 py-1.5", (sp.aview ?? "") === v ? "bg-surface font-semibold shadow-sm" : "text-muted hover:text-ink")}>{l}</Link>
            ))}
          </div>
          <p className="text-sm text-muted">{projView ? "Projects in each area, with their price range, delivery and developers." : <>Stock per area, with how many leads asked for that area in the last 90 days. <Flame className="inline size-3.5 text-orange-500" /> = more demand than free stock.</>}</p>
        </div>
        {rows.length === 0 ? <Card><EmptyState title={q || sp.city ? "No areas match" : "No units yet"} /></Card> : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => {
              const hot = r.want > 0 && r.want > r.free;
              const tags = (r.rec?.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
              return (
                <Card key={r.area} className="group flex flex-col overflow-hidden transition hover:shadow-md">
                  <div className="relative h-36 overflow-hidden bg-navy-950">
                    {r.cover ? <SafeImg src={fileUrl(r.cover, 600)} alt="" className="size-full object-cover transition duration-500 group-hover:scale-[1.03]" loading="lazy" /> : <PropertyArt type={projView ? "building" : r.typeCount[0]?.[0] ?? "house"} />}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                    <div className="absolute left-3 top-3 flex flex-wrap gap-1">
                      {r.rec?.kind && <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-navy-900">{r.rec.kind}</span>}
                      {r.fresh > 0 && <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white">{r.fresh} new</span>}
                      {hot && <span className="inline-flex items-center rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white"><Flame className="mr-0.5 size-3" />Hot</span>}
                    </div>
                    <div className="absolute inset-x-3 bottom-2.5 text-white">
                      <p className="flex min-w-0 items-center gap-1.5 font-display text-lg font-semibold leading-tight"><MapPin className="size-4 shrink-0 opacity-80" />{r.rec ? <Link href={`/inventory/areas/${r.rec.id}${projView ? "?view=projects" : ""}`} className="truncate hover:underline">{r.area}</Link> : <span className="truncate">{r.area}</span>}</p>
                      <p className="truncate text-xs text-white/80">{[r.rec?.city, r.rec?.parent && `in ${r.rec.parent}`, r.subs ? `${r.subs} sub-area${r.subs === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ") || "\u00a0"}</p>
                    </div>
                  </div>
                  {projView ? (
                  <div className="flex flex-1 flex-col p-4">
                    <dl className="grid grid-cols-3 gap-2 text-center">
                      {([["Projects", r.ps.length], ["Leads 90d", r.want], ["From", r.pMin ? short(r.pMin) : "—"]] as const).map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-canvas py-1.5"><dt className="text-[10px] uppercase tracking-wide text-muted">{k}</dt><dd className="text-sm font-semibold tabular-nums">{v}</dd></div>
                      ))}
                    </dl>
                    <p className="mt-3 text-xs text-muted">Price <b className="text-ink">{range(r.pMin, r.pMax)}</b>{r.devs.length ? <> · by {r.devs.slice(0, 3).join(", ")}{r.devs.length > 3 ? ` +${r.devs.length - 3}` : ""}</> : null}</p>
                    <ul className="mt-2 space-y-1">
                      {r.ps.slice(0, 4).map((p) => (
                        <li key={p.id}><Link href={`/inventory/projects/${p.id}`} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-sm hover:bg-canvas">
                          {p.images[0] ? <SafeImg src={fileUrl(p.images[0].path, 160)} alt="" className="size-8 shrink-0 rounded-md object-cover" loading="lazy" /> : <span className="grid size-8 shrink-0 place-items-center rounded-md bg-canvas"><Building className="size-4 text-muted" /></span>}
                          <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                          <span className="shrink-0 text-xs text-muted">{p.possession ?? ""}</span>
                        </Link></li>
                      ))}
                      {r.ps.length > 4 && <li className="px-1.5 text-xs text-muted">+{r.ps.length - 4} more</li>}
                    </ul>
                    {r.area !== "Other / not set" && (
                      <div className="mt-auto flex gap-2 pt-3">
                        <Link href={hrefWith("/inventory", { tab: "projects" }, { area: r.area })} className="flex-1 rounded-lg bg-navy-900 px-3 py-1.5 text-center text-sm font-medium text-white hover:bg-navy-800">Projects here</Link>
                        {r.rec && <Link href={`/inventory/areas/${r.rec.id}?view=projects`} className="flex-1 rounded-lg border border-line px-3 py-1.5 text-center text-sm hover:bg-canvas">Details</Link>}
                      </div>
                    )}
                  </div>
                  ) : (
                  <div className="flex flex-1 flex-col p-4">
                    <dl className="grid grid-cols-4 gap-2 text-center">
                      {([["For sale", r.sale], ["For rent", r.rent], ["Leads 90d", r.want], ["Per sq ft", r.sqft ? short(r.sqft) : "—"]] as const).map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-canvas py-1.5"><dt className="text-[10px] uppercase tracking-wide text-muted">{k}</dt><dd className="text-sm font-semibold tabular-nums">{v}</dd></div>
                      ))}
                    </dl>
                    <p className="mt-3 text-xs text-muted">Price <b className="text-ink">{range(r.min, r.max)}</b> · {r.free} of {r.total} available</p>
                    {r.typeCount.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {r.typeCount.slice(0, 6).map(([t, n]) => <Link key={t} href={hrefWith("/inventory", {}, { area: r.area === "Other / not set" ? undefined : r.area, type: t })} className="rounded-md border border-line px-1.5 py-0.5 text-[11px] hover:bg-canvas">{t} <b className="tabular-nums">{n}</b></Link>)}
                      </div>
                    )}
                    {r.projs.length > 0 && <p className="mt-2 truncate text-xs text-muted"><Building className="mr-1 inline size-3.5" />{r.projs.length} project{r.projs.length === 1 ? "" : "s"}: {r.projs.map(([, n]) => n).join(", ")}</p>}
                    {tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="rounded-full bg-gold-400/15 px-2 py-0.5 text-[11px] font-medium text-navy-900">{t}</span>)}</div>}
                    {r.area !== "Other / not set" && (
                      <div className="mt-auto flex gap-2 pt-3">
                        <Link href={hrefWith("/inventory", {}, { area: r.area, status: "available" })} className="flex-1 rounded-lg bg-navy-900 px-3 py-1.5 text-center text-sm font-medium text-white hover:bg-navy-800">Available</Link>
                        {r.rec?.mapUrl && <a href={r.rec.mapUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-3 py-1.5 text-center text-sm hover:bg-canvas">Map</a>}
                        {r.rec && <Link href={`/inventory/areas/${r.rec.id}`} className="flex-1 rounded-lg border border-line px-3 py-1.5 text-center text-sm hover:bg-canvas">Details</Link>}
                      </div>
                    )}
                  </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </>
    );
  }

  // ---------- Units ----------
  const q = sp.q?.trim();
  const min = sp.min ? parseAmount(sp.min) : null;
  const max = sp.max ? parseAmount(sp.max) : null;
  const feats = (sp.feat ?? "").split(",").filter(Boolean);
  const beds = Number(sp.beds) || 0;
  const listingClause: Prisma.UnitWhereInput[] = sp.listing && tab === "listings" ? [{ listingType: sp.listing }] : [];
  const scope: Prisma.UnitWhereInput = tab === "units" ? { listingType: "project" } : { listingType: { not: "project" } };
  const base: Prisma.UnitWhereInput[] = [
    visible ?? { id: "" }, scope,
    ...(q ? [{ OR: [{ unitNo: { contains: q } }, { title: { contains: q } }, { externalId: { contains: q } }, { address: { contains: q } }, { area: { contains: q } }, { project: { name: { contains: q } } }, { project: { developer: { contains: q } } }, { propertyOwner: { contains: q } }] }] : []),
    ...(sp.project ? [{ projectId: sp.project }] : []),
    ...(sp.developer ? [{ project: { developer: sp.developer } }] : []),
    ...(sp.area ? [areaWhere(sp.area)] : []),
    ...(sp.type ? [{ type: sp.type }] : []),
    ...listingClause,
    // Type (Off-plan, Sale, Rental…): set on the unit, or from its listing type when not set.
    ...(sp.kind ? [{ OR: [{ dealType: sp.kind }, ...(KIND_FROM_LISTING[sp.kind] ? [{ dealType: null, listingType: KIND_FROM_LISTING[sp.kind] }] : [])] }] : []),
    ...(sp.purpose ? [{ purpose: sp.purpose }] : []),
    ...(beds ? [{ bedrooms: beds >= 5 ? { gte: 5 } : beds }] : []),
    ...(feats.includes("corner") ? [{ corner: true }] : []),
    ...(feats.includes("park") ? [{ parkFacing: true }] : []),
    ...(feats.includes("road") ? [{ mainRoad: true }] : []),
    ...(sp.owner ? [{ ownerId: sp.owner }] : []),
    ...(sp.stale ? [{ status: "available", updatedAt: { lt: subDays(new Date(), 30) } }] : []),
    ...(sp.src === "zameen" ? [{ externalSource: "zameen" }] : sp.src === "offportal" ? [{ externalSource: "zameen", offPortalAt: { not: null } }] : sp.src === "manual" ? [{ externalSource: null }] : []),
    ...(min != null || max != null ? [{ price: { ...(min != null && { gte: min }), ...(max != null && { lte: max }) } }] : []),
  ];
  const where: Prisma.UnitWhereInput = { AND: [...base, ...(sp.status ? [{ status: sp.status }] : [])] };
  const orderBy: Prisma.UnitOrderByWithRelationInput[] =
    sp.sort === "price" ? [{ price: "asc" }] : sp.sort === "-price" ? [{ price: "desc" }] : sp.sort === "new" ? [{ createdAt: "desc" }] : sp.sort === "size" ? [{ size: "desc" }] : tab === "listings" ? [{ createdAt: "desc" }] : [{ project: { name: "asc" } }, { unitNo: "asc" }];
  const [units, total, statusCounts, freeValue] = await Promise.all([
    db.unit.findMany({
      where, orderBy, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      include: { project: { select: { name: true, developer: true, location: true } }, block: true, owner: { select: { name: true } }, images: { orderBy: { sortOrder: "asc" }, take: 8 }, _count: { select: { images: true } } },
    }),
    db.unit.count({ where }),
    db.unit.groupBy({ by: ["status"], where: { AND: base }, _count: true }),
    db.unit.aggregate({ where: { AND: [...base, { status: "available" }] }, _sum: { price: true } }),
  ]);
  const extraOn = [sp.listing, sp.kind, sp.purpose, sp.beds, sp.feat, sp.min, sp.max, sp.sort, sp.src].filter(Boolean).length;
  const visibleW: Prisma.UnitWhereInput = { AND: [visible ?? { id: "" }, scope] };
  const [staleN, newMonth, listers, zameenN, preview] = await Promise.all([
    db.unit.count({ where: { AND: [visibleW, { status: "available", updatedAt: { lt: subDays(new Date(), 30) } }] } }),
    db.unit.count({ where: { AND: [visibleW, { createdAt: { gte: subDays(new Date(), 30) } }] } }),
    db.unit.groupBy({ by: ["ownerId"], where: { AND: [visibleW, { ownerId: { not: null } }] }, _count: true }).then(async (g) => {
      const people = await db.user.findMany({ where: { id: { in: g.map((x) => x.ownerId!) } }, select: { id: true, name: true } });
      return g.map((x) => ({ id: x.ownerId!, name: people.find((p) => p.id === x.ownerId)?.name ?? "—", n: x._count })).sort((a, b) => b.n - a.n);
    }),
    db.unit.count({ where: { AND: [visibleW, { externalSource: "zameen" }] } }),
    sp.preview ? db.unit.findFirst({ where: { AND: [visibleW, { id: sp.preview }] }, include: { project: true, block: true, owner: { select: { name: true, phone: true } }, images: { orderBy: { sortOrder: "asc" }, take: 12 } } }) : null,
  ]);
  const availN = statusCounts.find((r) => r.status === "available")?._count ?? 0;
  const allCount = statusCounts.reduce((s, r) => s + r._count, 0);
  // Sale / Rental / Off-plan tabs, with how many units each has (within the other filters).
  const typeCounts = await db.unit.groupBy({ by: ["listingType"], where: { AND: [...base.filter((w) => !listingClause.includes(w)), ...(sp.status ? [{ status: sp.status }] : [])] }, _count: true }).catch(() => []);
  const typeN = (v: string) => typeCounts.find((r) => r.listingType === v)?._count ?? 0;
  // Project units: each project's stock, as quick links above the units.
  const projectStock = new Map<string, { total: number; free: number }>();
  if (tab === "units") for (const g of await db.unit.groupBy({ by: ["projectId", "status"], where: { AND: [visible ?? { id: "" }, scope] }, _count: true })) {
    if (!g.projectId) continue;
    const c = projectStock.get(g.projectId) ?? { total: 0, free: 0 };
    c.total += g._count; if (g.status === "available") c.free += g._count;
    projectStock.set(g.projectId, c);
  }

  return (
    <>
      {header}
      {/* One slim line of numbers instead of big boxes. */}
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted">
        <span><b className="text-ink tabular-nums">{availN.toLocaleString()}</b> available of {allCount.toLocaleString()}</span>
        {(freeValue._sum.price ?? 0) > 0 && <span>Stock <b className="text-ink">PKR {short(freeValue._sum.price!)}</b></span>}
        <Link href={hrefWith("/inventory", {}, { sort: "new" })} className="hover:text-ink"><b className="text-ink tabular-nums">{newMonth}</b> added in 30 days</Link>
        {zameenN > 0 && <Link href={hrefWith("/inventory", {}, { src: "zameen" })} className="hover:text-ink"><b className="text-ink tabular-nums">{zameenN}</b> from Zameen</Link>}
        {staleN > 0 && <Link href={hrefWith("/inventory", keep, { stale: sp.stale ? undefined : "1", page: undefined })} className={cn("hover:text-ink", sp.stale && "font-medium text-amber-700")}><b className="text-amber-700 tabular-nums">{staleN}</b> need an update</Link>}
      </div>

      {sp.stale && tab === "listings" && staleN > 0 && (
        <form action={confirmStillAvailable} className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm">
          <span className="flex-1">These listings haven&apos;t been updated in 30 days. Not confirmed within 7 days of the reminder, they go off market by themselves.</span>
          <button className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700">Yes, my listings here are still available</button>
        </form>
      )}

      {tab === "units" && projectStock.size > 0 && (
        <div className="mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {projects.filter((p) => projectStock.has(p.id)).map((p) => {
            const c = projectStock.get(p.id)!, on = sp.project === p.id;
            return (
              <Link key={p.id} href={hrefWith("/inventory", keep, { project: on ? undefined : p.id, page: undefined })} className={cn("flex min-w-44 shrink-0 items-center gap-2.5 rounded-xl border bg-surface p-2 pr-3 transition", on ? "border-navy-900 ring-1 ring-navy-900" : "border-line hover:border-navy-900/30")}>
                <div className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-canvas"><PropertyArt type="building" className="absolute inset-0" />{p.images[0] && <SafeImg src={fileUrl(p.images[0].path, 120)} alt="" className="size-full object-cover" />}</div>
                <div className="min-w-0"><p className="truncate text-sm font-medium">{p.name}</p><p className="text-xs text-muted"><b className="text-emerald-700">{c.free}</b> of {c.total} available</p></div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Search and filters: one bar that stays at the top while scrolling. */}
      <div className="sticky top-0 z-20 -mx-3 mb-4 border-b border-line/70 bg-canvas/85 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-surface/90 sm:px-4">
        <AutoFilterForm className="space-y-2.5">
          {sp.view && <input type="hidden" name="view" value={sp.view} />}
          {tab === "units" && <input type="hidden" name="tab" value="units" />}
          {sp.listing && <input type="hidden" name="listing" value={sp.listing} />}
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          {sp.stale && <input type="hidden" name="stale" value="1" />}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-60 flex-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input name="q" defaultValue={q} aria-label="Search" placeholder={tab === "units" ? "Search unit no., project, block, developer…" : "Search title, area, owner, Zameen ID…"} className="input h-10 rounded-full pl-9" />
            </div>
            {tab === "listings" && <div className="flex rounded-full bg-black/5 p-0.5 text-sm" role="tablist" aria-label="For sale or for rent">
              {[{ value: "", label: "All" }, ...LISTING_TYPES.filter((l) => l.value !== "project")].map((l) => {
                const on = (sp.listing ?? "") === l.value;
                return <Link key={l.value || "all"} href={hrefWith("/inventory", keep, { listing: l.value || undefined, page: undefined })} role="tab" aria-selected={on} className={cn("whitespace-nowrap rounded-full px-3 py-1.5", on ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink")}>{l.value === "resale" ? "For sale" : l.value === "rental" ? "For rent" : l.label} <span className="text-xs tabular-nums opacity-60">{l.value ? typeN(l.value) : typeCounts.reduce((a, r) => a + r._count, 0)}</span></Link>;
              })}
            </div>}
            {tab === "units" && <select name="project" defaultValue={sp.project ?? ""} className="input h-10 w-auto max-w-60 rounded-full text-sm" aria-label="Project"><option value="">All projects</option>{projects.filter((p) => p.blocks.length || projectStock.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select name="type" defaultValue={sp.type ?? ""} className="input h-9 w-auto rounded-full text-sm" aria-label="Type"><option value="">Any type</option>{UNIT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            <select name="area" defaultValue={sp.area ?? ""} className="input h-9 w-auto max-w-44 rounded-full text-sm" aria-label="Area"><option value="">Any area</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
            <select name="beds" defaultValue={sp.beds ?? ""} className="input h-9 w-auto rounded-full text-sm" aria-label="Bedrooms"><option value="">Any beds</option>{[1, 2, 3, 4].map((b) => <option key={b} value={b}>{b} bed</option>)}<option value="5">5+ bed</option></select>
            <div className="flex items-center gap-1"><input name="min" defaultValue={sp.min} placeholder="Min price" aria-label="Min price" className="input h-9 w-28 rounded-full text-sm" /><span className="text-muted">–</span><input name="max" defaultValue={sp.max} placeholder="Max price" aria-label="Max price" className="input h-9 w-28 rounded-full text-sm" /></div>
            {listers.length > 1 && <select name="owner" defaultValue={sp.owner ?? ""} className="input h-9 w-auto max-w-44 rounded-full text-sm" aria-label="Listed by"><option value="">Anyone&apos;s listings</option>{listers.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.n})</option>)}</select>}
            <select name="sort" defaultValue={sp.sort ?? ""} className="input h-9 w-auto rounded-full text-sm" aria-label="Sort">{SORTS.filter(([k]) => !(tab === "listings" && k === "new")).map(([k, l]) => <option key={k} value={k}>{k === "" && tab === "listings" ? "Newest first" : l}</option>)}</select>
            <details className="group relative" open={extraOn > 0 && !!(sp.developer || sp.project || sp.feat || sp.src || sp.kind || sp.purpose)}>
              <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm text-muted hover:text-ink"><SlidersHorizontal className="size-4" /> More{[sp.developer, sp.project, sp.feat, sp.src, sp.kind, sp.purpose].filter(Boolean).length ? ` (${[sp.developer, sp.project, sp.feat, sp.src, sp.kind, sp.purpose].filter(Boolean).length})` : ""}</summary>
              <div className="mt-2 flex flex-wrap gap-2 sm:absolute sm:left-0 sm:z-30 sm:w-[min(40rem,90vw)] sm:rounded-xl sm:border sm:border-line sm:bg-surface sm:p-3 sm:shadow-lg">
                <select name="developer" defaultValue={sp.developer ?? ""} className="input h-9 w-44 text-sm" aria-label="Developer"><option value="">All developers</option>{developers.map((d) => <option key={d}>{d}</option>)}</select>
                {tab === "listings" && <select name="project" defaultValue={sp.project ?? ""} className="input h-9 w-44 text-sm" aria-label="Project"><option value="">All projects</option>{projects.filter((p) => !sp.developer || p.developer === sp.developer).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
                <select name="feat" defaultValue={sp.feat ?? ""} className="input h-9 w-36 text-sm" aria-label="Feature"><option value="">Any feature</option>{FEATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <select name="src" defaultValue={sp.src ?? ""} className="input h-9 w-40 text-sm" aria-label="Source"><option value="">Any source</option><option value="zameen">From Zameen</option><option value="offportal">Gone from Zameen</option><option value="manual">Added in AMS</option></select>
                <select name="kind" defaultValue={sp.kind ?? ""} className="input h-9 w-36 text-sm" aria-label="Deal type"><option value="">All deal types</option>{kinds.map((k) => <option key={k} value={k}>{k}</option>)}</select>
                <select name="purpose" defaultValue={sp.purpose ?? ""} className="input h-9 w-32 text-sm" aria-label="Sale or rent"><option value="">Sale & rent</option><option value="sale">For sale</option><option value="rent">For rent</option></select>
              </div>
            </details>
            {Object.entries(keep).some(([k, v]) => v && !["tab", "view"].includes(k)) && <Link href={hrefWith("/inventory", { view: sp.view, tab: sp.tab }, {})} className="px-1 text-sm text-muted hover:text-ink hover:underline">Clear</Link>}
          </div>
        </AutoFilterForm>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <Link href={hrefWith("/inventory", keep, { status: undefined, page: undefined })} className={cn("rounded-full px-2.5 py-0.5 text-xs", !sp.status ? "bg-navy-900 font-medium text-white" : "text-muted hover:bg-canvas hover:text-ink")}>All {allCount}</Link>
          {UNIT_STATUSES.map((st) => {
            const n = statusCounts.find((r) => r.status === st.value)?._count ?? 0;
            if (!n && sp.status !== st.value) return null;
            return <Link key={st.value} href={hrefWith("/inventory", keep, { status: sp.status === st.value ? undefined : st.value, page: undefined })} className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs", sp.status === st.value ? "bg-navy-900 font-medium text-white" : "text-muted hover:bg-canvas hover:text-ink")}><span className={cn("size-1.5 rounded-full", color(st.color).bar)} />{st.label} {n}</Link>;
          })}
          <span className="ml-auto text-xs text-muted">{total.toLocaleString()} result{total === 1 ? "" : "s"}</span>
        </div>
      </div>

      {units.length === 0 ? (
        <Card><EmptyState title={`No ${word}s match`} description={allCount ? "Try fewer filters, or Clear." : tab === "units" ? "Add units inside a project (Projects → a project → Add unit)." : "Add a listing, import from Excel, or bring them in with Zameen sync."} /></Card>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {units.map((u) => {
            const st = unitStatus(u.status);
            const area = areaOf(u);
            const name = u.title || (u.project ? `${u.project.name} · ${u.unitNo}` : `${u.type}${area ? ` in ${area}` : ""}`);
            const stale = u.status === "available" && +u.updatedAt < Date.now() - 30 * 86_400_000;
            return (
              <div key={u.id} className="group relative">
                <Link href={`/inventory/units/${u.id}`} className="block">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-xl">
                    <PropertyArt type={u.type} className="absolute inset-0" label={u.images[0] ? null : u.externalSource === "zameen" ? "Photos coming" : null} />
                    {u.images[0] && <div className="absolute inset-0"><CardPhotos paths={u.images.map((im) => im.path)} total={u._count.images} /></div>}
                    <span className="absolute left-2 top-2 flex gap-1">
                      {u.status !== "available" && <StatusPill name={st.label} colorName={st.color} />}
                      {u.externalSource === "zameen" && <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 shadow-sm">Zameen{u.offPortalAt ? " · removed" : ""}</span>}
                    </span>
                    {u._count.images > 1 && <span className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white"><Camera className="size-3" />{u._count.images}</span>}
                    <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">{u.purpose === "rent" ? "For rent" : u.listingType === "project" ? "Off-plan" : "For sale"}</span>
                  </div>
                  <div className="px-0.5 pt-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[17px] font-semibold tabular-nums text-ink">{u.price ? `PKR ${short(u.price)}` : "Price on call"}{u.purpose === "rent" && <span className="text-xs font-normal text-muted"> /month</span>}</p>
                      <span className={cn("shrink-0 text-[11px]", stale ? "font-medium text-amber-700" : "text-muted")}>{stale ? "Update?" : ago(u.updatedAt)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-sm text-ink/90">{name}</p>
                    {area && <p className="mt-0.5 flex items-center gap-1 text-xs text-muted"><MapPin className="size-3 shrink-0" /><span className="truncate">{area}</span></p>}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/70 pt-2 text-xs text-ink/80">
                      {u.bedrooms ? <span className="inline-flex items-center gap-1"><BedDouble className="size-3.5 text-muted" />{u.bedrooms}</span> : null}
                      {u.bathrooms ? <span className="inline-flex items-center gap-1"><Bath className="size-3.5 text-muted" />{u.bathrooms}</span> : null}
                      {u.size ? <span className="inline-flex items-center gap-1"><Ruler className="size-3.5 text-muted" />{sizeLabel(u.size, u.sizeUnit)}</span> : null}
                      <span className="text-muted">{u.type}</span>
                      {u.owner && <span className="ml-auto truncate text-[11px] text-muted">{u.owner.name}</span>}
                    </div>
                  </div>
                </Link>
                <Link href={hrefWith("/inventory", keep, { preview: u.id, page: sp.page })} scroll={false} aria-label="Quick look" className="absolute right-2 top-2 hidden rounded-full bg-white/95 p-1.5 text-navy-900 shadow group-hover:block max-sm:hidden"><Eye className="size-4" /></Link>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line bg-canvas/60">
                <tr>
                  <th className="th">Unit</th>
                  <th className="th">Area · developer</th>
                  <th className="th">Type</th>
                  <th className="th">Size</th>
                  <th className="th">Price</th>
                  <th className="th">Status</th>
                  <th className="th">Listing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {units.map((u) => {
                  const st = unitStatus(u.status);
                  return (
                    <tr key={u.id} className="hover:bg-canvas/60">
                      <td className="td">
                        <Link href={`/inventory/units/${u.id}`} className="font-medium hover:underline">{u.unitNo}</Link>
                        <p className="text-xs text-muted">{[u.project?.name, u.block?.name].filter(Boolean).join(" · ") || u.address}</p>
                      </td>
                      <td className="td text-sm text-muted">{[areaOf(u), u.project?.developer].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="td text-muted">{u.type}{u.bedrooms ? ` · ${u.bedrooms} bed` : ""}</td>
                      <td className="td whitespace-nowrap text-muted">{sizeLabel(u.size, u.sizeUnit)}</td>
                      <td className="td whitespace-nowrap">{fmtPKR(u.price)}{u.purpose === "rent" ? " /mo" : ""}</td>
                      <td className="td"><StatusPill name={st.label} colorName={st.color} /></td>
                      <td className="td text-muted">{unitTypeOf(u)}{u.owner ? ` · ${u.owner.name}` : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Pagination base="/inventory" sp={keep} page={page} pageSize={PAGE_SIZE} total={total} />
      {preview && (
        <Drawer title="Quick look" closeHref={hrefWith("/inventory", keep, { page: sp.page })} width="max-w-2xl">
          <div className="space-y-4">
            {preview.images[0] ? (
              <div className="grid grid-cols-4 gap-1.5">
                <SafeImg src={fileUrl(preview.images[0].path, 1200)} alt="" className="col-span-4 aspect-[16/10] w-full rounded-xl object-cover" />
                {preview.images.slice(1, 9).map((im) => <a key={im.id} href={fileUrl(im.path)} target="_blank" rel="noreferrer"><SafeImg src={fileUrl(im.path, 400)} alt="" className="aspect-square w-full rounded-lg object-cover" /></a>)}
              </div>
            ) : <div className="relative aspect-[16/9] overflow-hidden rounded-xl"><PropertyArt type={preview.type} label="No photos yet" /></div>}
            <div>
              <div className="flex flex-wrap items-center gap-2"><StatusPill name={unitStatus(preview.status).label} colorName={unitStatus(preview.status).color} />{preview.externalSource === "zameen" && <Badge tone="green">Zameen {preview.externalId}</Badge>}</div>
              <h2 className="mt-2 text-xl font-semibold">{preview.title || (preview.project ? `${preview.project.name} · ${preview.unitNo}` : preview.unitNo)}</h2>
              <p className="text-sm text-muted">{[areaOf(preview), preview.address].filter(Boolean).join(" · ")}</p>
              <p className="mt-2 text-2xl font-semibold text-navy-900">{fmtPKR(preview.price)}{preview.purpose === "rent" ? <span className="text-sm font-normal text-muted"> /month</span> : null}</p>
            </div>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([["Type", preview.type], ["Size", sizeLabel(preview.size, preview.sizeUnit)], ["Beds", preview.bedrooms ?? "—"], ["Baths", preview.bathrooms ?? "—"], ["Floor", preview.floor ?? "—"], ["Facing", preview.facing ?? "—"], ["Listed by", preview.owner?.name ?? "—"], ["Updated", ago(preview.updatedAt)]] as const).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas px-3 py-2"><dt className="text-[11px] uppercase tracking-wide text-muted">{k}</dt><dd className="truncate text-sm font-medium">{v}</dd></div>
              ))}
            </dl>
            {preview.notes && <p className="line-clamp-6 whitespace-pre-line text-sm text-ink/80">{plainText(preview.notes)}</p>}
            <div className="flex flex-wrap gap-2">
              <LinkButton href={`/inventory/units/${preview.id}`}>Open listing</LinkButton>
              <LinkButton href={`/inventory/units/${preview.id}?edit=1`} variant="secondary"><Pencil className="size-4" /> Edit</LinkButton>
              {preview.externalUrl && <a href={preview.externalUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-4 text-sm hover:bg-canvas"><ExternalLink className="size-4" /> On Zameen</a>}
            </div>
          </div>
        </Drawer>
      )}
    </>
  );
}

