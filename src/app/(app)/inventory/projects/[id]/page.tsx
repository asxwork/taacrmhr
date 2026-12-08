import Link from "@/components/link";
import { ListLink } from "@/components/list-memory";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Camera, Check, Download, FileText, Layers, MapPin, MessageCircle, Pencil, PlayCircle, Plus, Rows3, Sparkles, Trash2, UserCog } from "lucide-react";
import { format } from "date-fns";
import { fileUrl } from "@/lib/files";
import { DESIGN_KEYS, PROJECT_FILE_KINDS, lines, pkShort, projectStage } from "@/lib/inventory-shared";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { ProjectCard, projectShareText, type ProjectCardData } from "@/components/inventory/project-card";
import { readFile } from "node:fs/promises";
import { resolveUpload } from "@/lib/files";
import { pdfPageCount } from "@/lib/pdf-pages";
import { summaryAiOn } from "@/lib/project-summary";
import { disabledFeatures } from "@/lib/features";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteProjectFile, replaceProjectFilePages, remakeProjectSummary, saveProjectSummary, setProjectManager, uploadProjectFile } from "../../project-actions";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { color, fmtPKR } from "@/lib/crm";
import { FREQUENCIES, UNIT_STATUSES, sizeLabel, unitStatus } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import { Badge, Card, Drawer, EmptyState, LinkButton } from "@/components/ui";
import { BlockForm, BulkUnitsForm, ProjectForm, UnitForm } from "../../forms";
import { developerNames } from "@/lib/inventory";
import { deleteProjectImage, setProjectCover, uploadProjectImages } from "../../actions";
import { PhotoManager } from "@/components/photo-manager";

export const metadata = { title: "Project" };

type SP = { photos?: string; edit?: string; blocks?: string; bulk?: string; add?: string; status?: string; photo?: string; summary?: string; pages?: string };
const fileInput = "block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white";

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const user = await requirePermission("inventory.projects");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const project = await db.project.findUnique({
    where: { id },
    include: {
      blocks: { orderBy: { sortOrder: "asc" }, include: { units: { where: { listingType: "project" }, orderBy: { unitNo: "asc" } } } },
      images: { orderBy: { sortOrder: "asc" } },
      files: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!project) notFound();
  // Projects managers to choose from: people with the Projects Manager role (plus whoever is set now).
  const managers = await db.user.findMany({ where: { active: true, OR: [{ roles: { some: { role: { name: "Projects Manager" } } } }, ...(project.managerId ? [{ id: project.managerId }] : [])] }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const manager = managers.find((m) => m.id === project.managerId);
  const filesOn = !(await disabledFeatures()).has("inv-projectfiles");
  // Replace pages drawer: the PDF's page count and whether company cover / back designs are saved.
  const pagesFile = sp.pages && can(user, "inventory.projects", "edit") ? project.files.find((f) => f.id === sp.pages && /\.pdf$/i.test(f.path)) : undefined;
  const pagesTotal = pagesFile ? await (async () => { const abs = resolveUpload(pagesFile.path); const b = abs ? await readFile(abs).catch(() => null) : null; return b ? await pdfPageCount(b).catch(() => null) : null; })() : null;
  const saved = pagesFile ? new Set((await db.setting.findMany({ where: { key: { in: Object.values(DESIGN_KEYS) } }, select: { key: true } })).map((r) => r.key)) : new Set<string>();

  const path = `/inventory/projects/${id}`;
  const canEdit = can(user, "inventory.projects", "edit");
  const canCreate = can(user, "inventory.projects", "create");
  const units = project.blocks.flatMap((b) => b.units);
  const counts = Object.fromEntries(UNIT_STATUSES.map((s) => [s.value, units.filter((u) => u.status === s.value).length]));
  const availableValue = units.filter((u) => u.status === "available").reduce((s, u) => s + (u.price ?? 0), 0);
  const soldValue = units.filter((u) => u.status === "sold" || u.status === "booked").reduce((s, u) => s + (u.price ?? 0), 0);
  const freq = FREQUENCIES.find((f) => f.value === project.planFrequency)?.label.toLowerCase();

  // Sales on this project: deals on its units and leads asking about it (each within the user's own scope).
  const [dealScope, leadScope] = await Promise.all([scopeWhere(user, "crm.deals"), scopeWhere(user, "crm.leads")]);
  const onProject = { units: { some: { unit: { projectId: id } } } };
  const [openDeals, wonDeals, leadCount] = await Promise.all([
    dealScope ? db.deal.aggregate({ where: { ...dealScope, ...onProject, closedAt: null }, _count: true, _sum: { value: true } }) : null,
    dealScope ? db.deal.aggregate({ where: { ...dealScope, ...onProject, stage: { kind: "won" } }, _count: true, _sum: { value: true } }) : null,
    leadScope ? db.lead.count({ where: { ...leadScope, projectId: id, status: { kind: "open" } } }) : null,
  ]);
  const sales: [string, string, string?][] = [
    ...(openDeals ? [["Open deals", `${openDeals._count}`, fmtPKR(openDeals._sum.value)] as [string, string, string]] : []),
    ...(wonDeals ? [["Won deals", `${wonDeals._count}`, fmtPKR(wonDeals._sum.value)] as [string, string, string]] : []),
    ...(leadCount != null ? [["Interested leads", `${leadCount}`, "open, asking about this project"] as [string, string, string]] : []),
  ];

  // Developer (logo + link), similar projects (same area or developer) and the units grouped by type / bedrooms.
  const [dev, similarRaw, logos, planFileCount] = await Promise.all([
    project.developer ? db.developer.findUnique({ where: { name: project.developer }, select: { id: true, name: true, logo: true } }) : null,
    db.project.findMany({ where: { id: { not: id }, active: true, OR: [...(project.location ? [{ location: project.location }] : []), ...(project.developer ? [{ developer: project.developer }] : [])] }, include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } }, take: 4 }),
    db.developer.findMany({ where: { logo: { not: null } }, select: { name: true, logo: true } }),
    db.projectFile.groupBy({ by: ["projectId"], where: { kind: "payment_plan" }, _count: true }),
  ]);
  const similar = similarRaw.map((p) => {
    const data: ProjectCardData = { id: p.id, name: p.name, location: p.location, city: p.city, developer: p.developer, status: p.status, possession: p.possession, launchPrice: p.launchPrice, cover: p.images[0]?.path ?? null, logo: logos.find((l) => l.name === p.developer)?.logo ?? null, plans: (planFileCount.find((f) => f.projectId === p.id)?._count ?? 0) || (p.planDownPct != null ? 1 : 0), propertyTypes: p.propertyTypes };
    return { data, share: projectShareText(data, p.summary) };
  });
  const groups = [...units.reduce((m, u) => {
    const key = `${u.bedrooms ? `${u.bedrooms} Bed ` : ""}${u.type}`;
    const g = m.get(key) ?? { key, n: 0, free: 0, min: null as number | null, max: null as number | null, sizes: [] as string[] };
    g.n++;
    if (u.status === "available") { g.free++; if (u.price) { g.min = Math.min(g.min ?? u.price, u.price); g.max = Math.max(g.max ?? u.price, u.price); } }
    const sz = sizeLabel(u.size, u.sizeUnit); if (sz && sz !== "—" && !g.sizes.includes(sz)) g.sizes.push(sz);
    return m.set(key, g);
  }, new Map<string, { key: string; n: number; free: number; min: number | null; max: number | null; sizes: string[] }>()).values()].sort((a, b) => a.key.localeCompare(b.key));
  const fromPrice = project.launchPrice ?? (units.filter((u) => u.status === "available" && u.price).map((u) => u.price!).sort((a, b) => a - b)[0] ?? null);
  const brochure = project.files.find((f) => f.kind === "brochure");
  const planFiles = project.files.filter((f) => f.kind === "payment_plan");
  const during = project.planDownPct != null ? Math.max(0, 100 - project.planDownPct - (project.planPossessionPct ?? 0)) : null;
  const planLabel = project.planDownPct != null ? [project.planDownPct, during, project.planPossessionPct ?? 0].map((n) => Math.round(n ?? 0)).join("/") : null;
  const amenities = lines(project.amenities);
  const nearby = lines(project.nearby);
  const timeline = ([["Project announced", project.launchDate], ["Construction started", project.constructionStart], ["Expected delivery", project.possession], ["Handover", project.handover]] as const).filter(([, v]) => v);
  const card: ProjectCardData = { id, name: project.name, location: project.location, city: project.city, developer: project.developer, status: project.status, possession: project.possession, launchPrice: fromPrice, cover: project.images[0]?.path ?? null, logo: dev?.logo ?? null, plans: planFiles.length || (planLabel ? 1 : 0) };
  const share = projectShareText(card, project.summary);
  const main = project.images.find((p) => p.id === sp.photo) ?? project.images[0];
  const side = project.images.filter((p) => p.id !== main?.id).slice(0, 2);
  const info: [string, React.ReactNode][] = ([
    ["Delivery date", project.possession], ["Location", [project.location, project.city].filter(Boolean).join(", ")], ["Payment plan", planLabel],
    ["Property types", project.propertyTypes], ["Number of units", project.totalUnits ?? (units.length || null)], ["Buildings / towers", project.buildings ?? (project.blocks.length || null)],
    ["Floors", project.floors], ["Land area", project.landArea], ["Category", <span key="k" className="capitalize">{project.kind}</span>], ["Stage", projectStage(project.status)],
  ] as [string, React.ReactNode][]).filter(([, v]) => v != null && v !== "");
  const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="mb-3 font-display text-lg font-semibold">{children}</h2>;

  return (
    <>
      <ListLink href="/inventory?tab=projects" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Projects
      </ListLink>

      {/* Gallery */}
      <div className="mb-5 grid h-[clamp(14rem,42vw,26rem)] grid-cols-1 gap-2 overflow-hidden rounded-2xl md:grid-cols-[2fr_1fr]">
        <div className="relative min-h-0 overflow-hidden rounded-2xl bg-canvas md:rounded-r-none">
          {main ? <SafeImg src={fileUrl(main.path, 1200)} alt={project.name} className="absolute inset-0 size-full object-cover" /> : <PropertyArt type="building" />}
          <span className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">{projectStage(project.status)}</span>
            {project.possession && <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">Delivery: {project.possession}</span>}
          </span>
          <span className="absolute bottom-3 left-3 flex flex-wrap gap-2">
            {brochure && <a href={fileUrl(brochure.path)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-sm font-medium text-navy-900 shadow hover:bg-white"><Download className="size-4" /> Download brochure</a>}
            {project.videoUrl && <a href={project.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-sm font-medium text-navy-900 shadow hover:bg-white"><PlayCircle className="size-4" /> Video</a>}
            {canEdit && <Link href={`${path}?photos=1`} scroll={false} className="inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-3 py-1.5 text-sm font-medium text-white backdrop-blur hover:bg-black/70"><Camera className="size-4" /> {project.images.length ? `Photos (${project.images.length})` : "Add photos"}</Link>}
          </span>
        </div>
        <div className="hidden min-h-0 grid-rows-2 gap-2 md:grid">
          {[0, 1].map((i) => {
            const ph = side[i];
            const more = i === 1 ? project.images.length - 3 : 0;
            return ph ? (
              <Link key={ph.id} href={`${path}?photo=${ph.id}`} scroll={false} className="relative min-h-0 overflow-hidden rounded-r-2xl bg-canvas first:rounded-br-none last:rounded-tr-none">
                <SafeImg src={fileUrl(ph.path, 800)} alt="" className="absolute inset-0 size-full object-cover transition hover:scale-[1.02]" />
                {more > 0 && <span className="absolute inset-0 grid place-items-center bg-black/45 text-lg font-semibold text-white">+{more} photos</span>}
              </Link>
            ) : <div key={i} className="relative min-h-0 overflow-hidden rounded-r-2xl bg-canvas first:rounded-br-none last:rounded-tr-none"><PropertyArt type={i ? "plot" : "apartment"} /></div>;
          })}
        </div>
      </div>
      {project.images.length > 3 && (
        <div className="-mt-2 mb-5 flex gap-2 overflow-x-auto pb-1">
          {project.images.map((ph) => (
            <Link key={ph.id} href={`${path}?photo=${ph.id}`} scroll={false} className={cn("shrink-0 overflow-hidden rounded-lg ring-2", ph.id === main?.id ? "ring-navy-900" : "ring-transparent hover:ring-line")}>
              <SafeImg src={fileUrl(ph.path, 160)} alt="" className="h-14 w-20 object-cover" />
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {/* Title */}
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[30px]">{project.name}</h1>
            {fromPrice ? <p className="mt-1 text-lg">{project.launchPrice ? "Launch price" : "From"} <b className="font-semibold">PKR {pkShort(fromPrice)}</b>{project.priceTo ? <span className="text-muted"> – {pkShort(project.priceTo)}</span> : null}</p> : null}
            {project.developer && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
                <div className="flex min-w-0 items-center gap-3">
                  {dev?.logo ? <span className="flex h-11 w-20 shrink-0 items-center justify-center rounded-md border border-line bg-white p-1"><SafeImg src={fileUrl(dev.logo, 160)} alt="" className="max-h-9 w-auto object-contain" /></span> : <span className="grid size-11 shrink-0 place-items-center rounded-md bg-navy-900/10"><Building2 className="size-5 text-navy-900" /></span>}
                  <div className="min-w-0"><p className="text-xs text-muted">Developer</p><p className="truncate font-medium">{project.developer}</p></div>
                </div>
                {dev && <Link href={`/inventory/developers/${dev.id}`} className="shrink-0 text-sm font-medium text-navy-900 hover:underline">View other projects</Link>}
              </div>
            )}
          </div>

          {/* Key information */}
          <section>
            <H2>Key information</H2>
            <Card className="p-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
                {info.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="mt-0.5 text-sm font-medium">{v}</dd></div>)}
                {manager && <div><dt className="text-xs text-muted">Projects manager</dt><dd className="mt-0.5 text-sm font-medium">{manager.name}</dd></div>}
              </dl>
            </Card>
          </section>

          {/* Payment plan */}
          {(planLabel || planFiles.length > 0) && (
            <section>
              <H2>Payment plan</H2>
              {planLabel && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {([[project.planDownPct, "Down payment", "On booking"], [during, "During construction", project.planInstallments ? `${project.planInstallments} ${freq ?? ""} installments` : "Installments"], [project.planPossessionPct ?? 0, "On handover", project.possession ?? "At possession"]] as const).map(([pc, label, sub], i) => (
                    <Card key={label} className="relative overflow-hidden p-4">
                      <span className="absolute inset-x-0 top-0 h-1 bg-navy-900" style={{ opacity: 0.35 + i * 0.3 }} />
                      <p className="text-2xl font-bold tabular-nums">{Math.round(pc ?? 0)}%</p>
                      <p className="text-sm font-medium">{label}</p>
                      <p className="text-xs text-muted">{sub}</p>
                    </Card>
                  ))}
                </div>
              )}
              {planFiles.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {planFiles.map((f) => <a key={f.id} href={fileUrl(f.path)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm hover:bg-canvas"><FileText className="size-4 text-muted" /> {f.title}</a>)}
                </div>
              )}
            </section>
          )}

          {/* Timeline */}
          {timeline.length > 0 && (
            <section>
              <H2>Project timeline</H2>
              <Card className="p-4">
                <ol className="relative ml-2 space-y-4 border-l-2 border-line pl-5">
                  {timeline.map(([label, v]) => (
                    <li key={label} className="relative"><span className="absolute -left-[27px] top-1 size-3 rounded-full border-2 border-surface bg-navy-900 ring-2 ring-navy-900/20" /><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted">{v}</p></li>
                  ))}
                </ol>
              </Card>
            </section>
          )}

          {/* About */}
          {(project.description || (filesOn && project.summary)) && (
            <section>
              <H2>About the project</H2>
              <Card className="p-4 text-sm leading-relaxed">
                {project.description ? <p className="whitespace-pre-line">{project.description}</p> : <p className="whitespace-pre-line">{project.summary!.replace(/\*/g, "")}</p>}
              </Card>
            </section>
          )}

          {/* Location & amenities */}
          {(nearby.length > 0 || project.mapUrl || amenities.length > 0) && (
            <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {(nearby.length > 0 || project.mapUrl) && (
                <div>
                  <H2>Location & nearby</H2>
                  <Card className="p-4">
                    <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><MapPin className="size-4 text-muted" />{[project.location, project.city].filter(Boolean).join(", ")}</p>
                    {nearby.length > 0 && <ul className="space-y-1 text-sm">{nearby.map((n) => <li key={n} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-gold-500" />{n}</li>)}</ul>}
                    {project.mapUrl && <a href={project.mapUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-canvas"><MapPin className="size-4" /> View on map</a>}
                  </Card>
                </div>
              )}
              {amenities.length > 0 && (
                <div>
                  <H2>Amenities</H2>
                  <Card className="p-4"><ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">{amenities.map((a) => <li key={a} className="flex items-center gap-2"><Check className="size-4 shrink-0 text-emerald-600" />{a}</li>)}</ul></Card>
                </div>
              )}
            </section>
          )}

          {/* Units by type */}
          {groups.length > 0 && (
            <section>
              <H2>Units</H2>
              <Card className="divide-y divide-line">
                {groups.map((g) => (
                  <div key={g.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="min-w-0"><b className="font-medium">{g.key}</b>{g.sizes.length > 0 && <span className="ml-2 text-xs text-muted">{g.sizes.slice(0, 3).join(" · ")}</span>}</span>
                    <span className="flex items-center gap-4 text-sm">
                      <span className="text-muted">{g.min ? <>from <b className="text-ink">PKR {pkShort(g.min)}</b></> : "—"}</span>
                      <Badge tone={g.free ? "green" : "neutral"}>{g.free}/{g.n} available</Badge>
                    </span>
                  </div>
                ))}
              </Card>
            </section>
          )}

          {/* Stock by block */}
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Inventory by block</h2>
              <div className="flex flex-wrap gap-2">
                {canEdit && <LinkButton href={`${path}?blocks=1`} variant="secondary" scroll={false}><Layers className="size-4" /> Blocks</LinkButton>}
                {canCreate && project.blocks.length > 0 && <LinkButton href={`${path}?bulk=1`} variant="secondary" scroll={false}><Rows3 className="size-4" /> Bulk add</LinkButton>}
                {canCreate && project.blocks.length > 0 && <LinkButton href={`${path}?add=1`} scroll={false}><Plus className="size-4" /> Add unit</LinkButton>}
              </div>
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
              {([["Total units", units.length, ""], ["Available", `${counts.available}`, fmtPKR(availableValue)], ["Booked + sold", `${(counts.booked ?? 0) + (counts.sold ?? 0)}`, fmtPKR(soldValue)], ["On hold", `${counts.hold}`, ""]] as const).map(([k, v, sub]) => (
                <Card key={k} className="p-3"><p className="text-xs text-muted">{k}</p><p className="text-lg font-semibold tabular-nums">{v}</p>{sub && <p className="truncate text-xs text-muted">{sub}</p>}</Card>
              ))}
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <Link href={path} className={cn("rounded-full border px-2.5 py-1", !sp.status ? "border-navy-900 bg-navy-900 text-white" : "border-line text-muted hover:text-ink")}>All</Link>
              {UNIT_STATUSES.map((s) => (
                <Link key={s.value} href={`${path}?status=${s.value}`} className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1", sp.status === s.value ? "border-navy-900 bg-navy-900 text-white" : "border-line text-muted hover:text-ink")}>
                  <span className={cn("size-2 rounded-full", color(s.color).dot)} /> {s.label} {counts[s.value]}
                </Link>
              ))}
            </div>
            {project.blocks.length === 0 ? (
              <Card><EmptyState title="No blocks yet" description="Add a block, tower or phase, then generate its units." action={canEdit && <LinkButton href={`${path}?blocks=1`}>Add block</LinkButton>} /></Card>
            ) : (
              <div className="space-y-3">
                {project.blocks.map((b) => {
                  const shown = sp.status ? b.units.filter((u) => u.status === sp.status) : b.units;
                  return (
                    <Card key={b.id} className="p-4">
                      <div className="mb-3 flex items-center justify-between"><h3 className="font-medium">{b.name}</h3><span className="text-xs text-muted">{b.units.length} units</span></div>
                      {shown.length === 0 ? <p className="text-sm text-muted">No units{sp.status ? " with this status" : ""}.</p> : (
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5">
                          {shown.map((u) => {
                            const st = unitStatus(u.status);
                            return (
                              <Link key={u.id} href={`/inventory/units/${u.id}`} title={`${u.unitNo} · ${u.type} · ${sizeLabel(u.size, u.sizeUnit)} · ${fmtPKR(u.price)} · ${st.label}`} className={cn("rounded-md px-2 py-1.5 text-xs transition hover:ring-2 hover:ring-navy-900/30", color(st.color).pill)}>
                                <span className="block font-semibold">{u.unitNo}</span>
                                <span className="block truncate opacity-80">{fmtPKR(u.price, { prefix: false })}</span>
                                {(u.corner || u.parkFacing) && <span className="block truncate text-[10px] opacity-70">{[u.corner && "Corner", u.parkFacing && "Park"].filter(Boolean).join(" · ")}</span>}
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          {/* Similar projects */}
          {similar.length > 0 && (
            <section>
              <H2>Similar projects</H2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{similar.map((c) => <ProjectCard key={c.data.id} p={c.data} share={c.share} className="min-h-[19rem]" />)}</div>
            </section>
          )}
        </div>

        {/* Side column */}
        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Card className="p-4">
            {fromPrice ? <><p className="text-xs text-muted">{project.launchPrice ? "Launch price" : "Starting from"}</p><p className="text-2xl font-bold tabular-nums">PKR {pkShort(fromPrice)}</p></> : <p className="text-sm text-muted">No price set yet.</p>}
            <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><MessageCircle className="size-4" /> Share on WhatsApp</a>
            <div className="mt-2 flex flex-wrap gap-2">
              <CopyButton text={share} label="Copy details" />
              {brochure && <a href={fileUrl(brochure.path)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Brochure</a>}
              {canEdit && <LinkButton href={`${path}?edit=1`} variant="secondary" scroll={false}><Pencil className="size-4" /> Edit project</LinkButton>}
            </div>
          </Card>

          {sales.length > 0 && (
            <div className="grid grid-cols-1 gap-2">
              {sales.map(([label, n, sub]) => {
                const inner = <><p className="text-xs text-muted">{label}</p><p className="text-lg font-semibold tabular-nums">{n}</p>{sub && <p className="truncate text-xs text-muted">{sub}</p>}</>;
                return label === "Interested leads"
                  ? <Link key={label} href={`/crm/leads?project=${id}`} className="rounded-xl border border-line bg-surface p-3 shadow-xs hover:bg-canvas">{inner}</Link>
                  : <div key={label} className="rounded-xl border border-line bg-surface p-3 shadow-xs">{inner}</div>;
              })}
            </div>
          )}

          {filesOn && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <Sparkles className="size-4 text-gold-500" />
                <h2 className="font-medium">Summary</h2>
                <span className="flex-1" />
                {project.summary && <CopyButton text={project.summary} label="Copy" />}
                {canEdit && <Link href={`${path}?summary=1`} scroll={false} className="rounded-md p-1 text-muted hover:bg-canvas" title="Edit summary"><Pencil className="size-4" /></Link>}
              </div>
              {project.summary ? <div className="max-h-64 overflow-y-auto whitespace-pre-line p-4 text-sm leading-relaxed">{project.summary.replace(/\*/g, "")}</div> : <p className="p-4 text-sm text-muted">Upload the brochure and payment plan below; the summary is made from them.</p>}
              {project.summaryAt && <p className="border-t border-line px-4 py-2 text-xs text-muted">{project.summaryBy === "manual" ? "Edited" : project.summaryBy === "ai" ? "Read from the files" : "Made from the files' text"} · {format(project.summaryAt, "d MMM yyyy")}</p>}
              {canEdit && project.files.some((f) => ["brochure", "payment_plan", "price_list"].includes(f.kind)) && (
                <ActionForm action={remakeProjectSummary} className="border-t border-line px-4 py-2.5">
                  <input type="hidden" name="projectId" value={id} />
                  <SubmitButton variant="secondary" className="h-8 text-xs" pendingText="Reading the files…"><Sparkles className="size-3.5" /> Make it again from the files</SubmitButton>
                  {!summaryAiOn() && <p className="mt-1 text-xs text-muted">With a Claude key on the server, pictures and tables in the brochure are read too.</p>}
                </ActionForm>
              )}
            </Card>
          )}

          {filesOn && (
            <Card className="overflow-hidden">
              <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 font-medium"><FileText className="size-4 text-muted" /> Documents <span className="text-sm font-normal text-muted">({project.files.length})</span></h2>
              {project.files.length === 0 ? <p className="px-4 py-3 text-sm text-muted">No files yet.</p> : (
                <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                  {project.files.map((f) => (
                    <li key={f.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <a href={fileUrl(f.path)} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{f.title}</a>
                        <span className="block text-xs text-muted">{PROJECT_FILE_KINDS.find((k) => k.value === f.kind)?.label ?? "Other"} · {(f.size / 1_000_000).toFixed(1)} MB</span>
                      </span>
                      {canEdit && /\.pdf$/i.test(f.path) && <Link href={`${path}?pages=${f.id}`} scroll={false} className="shrink-0 rounded-md border border-line px-2 py-1 text-xs hover:bg-canvas">Pages</Link>}
                      {canEdit && (
                        <form><input type="hidden" name="id" value={f.id} /><ConfirmButton formAction={deleteProjectFile} message={`Delete ${f.title}?`} title="Delete file" className="rounded-md p-1 text-muted hover:bg-canvas hover:text-red-600"><Trash2 className="size-4" /></ConfirmButton></form>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit && (
                <ActionForm action={uploadProjectFile} className="space-y-2 border-t border-line p-4">
                  <input type="hidden" name="projectId" value={id} />
                  <div className="grid grid-cols-2 gap-2">
                    <select name="kind" className="input" aria-label="File type">{PROJECT_FILE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
                    <input name="title" className="input" placeholder="Title (optional)" aria-label="Title" />
                  </div>
                  <input name="file" type="file" multiple required accept="application/pdf,image/jpeg,image/png,image/webp" className={fileInput} aria-label="Files" />
                  <SubmitButton pendingText="Uploading…">Upload</SubmitButton>
                </ActionForm>
              )}
            </Card>
          )}

          {filesOn && canEdit && (
            <Card className="p-4">
              <p className="mb-2 flex items-center gap-2 text-sm font-medium"><UserCog className="size-4 text-muted" /> Projects manager</p>
              <form action={setProjectManager} className="flex gap-2">
                <input type="hidden" name="projectId" value={id} />
                <select name="managerId" defaultValue={project.managerId ?? ""} className="input flex-1" aria-label="Projects manager">
                  <option value="">— Nobody —</option>
                  {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button className="rounded-lg border border-line px-3 text-sm hover:bg-canvas">Save</button>
              </form>
              {managers.length === 0 && <p className="mt-2 text-xs text-muted">Give someone the “Projects Manager” role in Settings → Access permissions to choose them here.</p>}
            </Card>
          )}
        </aside>
      </div>

      {sp.photos && canEdit && (
        <Drawer title="Project photos" closeHref={path}>
          <PhotoManager editOnly photos={project.images} title={project.name} path={path} selectedId={sp.photo} canEdit={canEdit} owner={{ name: "projectId", value: id }} upload={uploadProjectImages} setCover={setProjectCover} remove={deleteProjectImage} />
        </Drawer>
      )}
      {sp.edit && canEdit && (
        <Drawer title="Edit project" closeHref={path}>
          <ProjectForm project={project} cancelHref={path} developers={await developerNames()} />
        </Drawer>
      )}
      {sp.summary && canEdit && (
        <Drawer title="Edit project summary" closeHref={path}>
          <ActionForm action={saveProjectSummary} className="space-y-3" successHref={path}>
            <input type="hidden" name="projectId" value={id} />
            <textarea name="summary" rows={22} defaultValue={project.summary ?? ""} className="input font-mono text-xs" aria-label="Summary" />
            <p className="text-xs text-muted">Words between *stars* show in bold on WhatsApp. An edited summary isn&apos;t replaced by new uploads; press “Make the summary again” to replace it.</p>
            <SubmitButton>Save summary</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
      {pagesFile && (
        <Drawer title={`Replace pages · ${pagesFile.title}`} closeHref={path}>
          <ActionForm action={replaceProjectFilePages} className="space-y-4" successHref={path}>
            <input type="hidden" name="id" value={pagesFile.id} />
            <p className="text-sm text-muted">{pagesTotal ? `This PDF has ${pagesTotal} pages.` : "This PDF couldn't be opened to count its pages."} Each design (PDF, PNG or JPG) is fitted to the page it replaces.</p>
            {(["first", "last"] as const).map((w) => (
              <div key={w} className="space-y-2 rounded-xl border border-line p-3">
                <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name={w} defaultChecked /> Replace the {w} page{w === "last" && pagesTotal ? ` (page ${pagesTotal})` : ""}</label>
                <input name={`${w}Design`} type="file" accept="application/pdf,image/png,image/jpeg" className={fileInput} aria-label={`${w} page design`} />
                <p className="text-xs text-muted">{saved.has(DESIGN_KEYS[w]) ? `Leave empty to use the saved ${w === "first" ? "cover" : "back page"} design.` : `No saved ${w === "first" ? "cover" : "back page"} design yet — upload one.`}</p>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" name={`${w}Save`} defaultChecked={!saved.has(DESIGN_KEYS[w])} /> Save this design for next time</label>
              </div>
            ))}
            <div className="space-y-2 rounded-xl border border-line p-3">
              <p className="text-sm font-medium">Custom pages</p>
              <p className="text-xs text-muted">Page numbers like 3, or 3,5, or 4-6 — each row with its own design.</p>
              {[0, 1, 2].map((i) => (
                <div key={i} className="grid grid-cols-[90px_1fr] items-center gap-2">
                  <input name={`custom${i}Pages`} className="input" placeholder="Page(s)" aria-label={`Custom pages ${i + 1}`} />
                  <input name={`custom${i}Design`} type="file" accept="application/pdf,image/png,image/jpeg" className={fileInput} aria-label={`Custom design ${i + 1}`} />
                </div>
              ))}
            </div>
            <fieldset className="space-y-1 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="mode" value="copy" defaultChecked /> Save as a new file (keep the original)</label>
              <label className="flex items-center gap-2"><input type="radio" name="mode" value="replace" /> Replace the original file</label>
            </fieldset>
            <SubmitButton pendingText="Replacing pages…">Replace pages</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
      {sp.blocks && canEdit && (
        <Drawer title="Blocks, towers & phases" closeHref={path}>
          <div className="space-y-4">
            {project.blocks.map((b) => (
              <BlockForm key={b.id} projectId={id} block={b} />
            ))}
            <div className="border-t border-line pt-4">
              <BlockForm projectId={id} />
            </div>
          </div>
        </Drawer>
      )}
      {sp.bulk && canCreate && (
        <Drawer title="Bulk add units" closeHref={path}>
          <BulkUnitsForm projectId={id} blocks={project.blocks} />
        </Drawer>
      )}
      {sp.add && canCreate && (
        <Drawer title="Add unit" closeHref={path}>
          <UnitForm projects={[project]} owners={[]} currentUserId={user.id} cancelHref={path} allowedTypes={["project"]} defaults={{ blockId: project.blocks[0]?.id }} />
        </Drawer>
      )}
    </>
  );
}
