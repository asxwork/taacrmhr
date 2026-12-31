import Link from "@/components/link";
import { ListLink } from "@/components/list-memory";
import { BigFileInput } from "@/components/upload/big-file-input";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Building2, CalendarClock, Home, Wallet, Camera, Download, FileText, MapPin, MessageCircle, Pencil, PlayCircle, Sparkles, Trash2, UserCog } from "lucide-react";
import { format } from "date-fns";
import { fileUrl } from "@/lib/files";
import { DESIGN_KEYS, PROJECT_FILE_KINDS, lines, pkShort, projectStage } from "@/lib/inventory-shared";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { projectShareText, type ProjectCardData } from "@/components/inventory/project-card";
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
import { fmtPKR } from "@/lib/crm";
import { FREQUENCIES } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import { Card, Drawer, LinkButton } from "@/components/ui";
import { AmenityGrid } from "@/components/inventory/amenity-icon";
import { BrandPagesFields } from "@/components/inventory/brand-pages-fields";
import { PdfPreviewButton } from "@/components/inventory/pdf-preview-button";
import { deleteProjectImage, setProjectCover, uploadProjectImages } from "../../actions";
import { PhotoManager } from "@/components/photo-manager";
import { decideProjectChange } from "../../actions";
import { formatDistanceToNowStrict } from "date-fns";
import { ProjectGallery } from "@/components/inventory/project-gallery";

export const metadata = { title: "Project" };

type SP = { photos?: string; edit?: string; blocks?: string; bulk?: string; add?: string; status?: string; photo?: string; summary?: string; pages?: string; pending?: string };
const fileInput = "block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white";

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const user = await requirePermission("inventory.projects");
  const approver = (await import("@/lib/project-changes")).canApproveProjects(user);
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
  const saved = can(user, "inventory.projects", "edit") ? new Set((await db.setting.findMany({ where: { key: { in: Object.values(DESIGN_KEYS) } }, select: { key: true } })).map((r) => r.key)) : new Set<string>();

  const path = `/inventory/projects/${id}`;
  const canEdit = can(user, "inventory.projects", "edit");
  if (sp.edit && canEdit) redirect(`/inventory/projects/${id}/edit`);
  const units = project.blocks.flatMap((b) => b.units);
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
    // Candidates: same area, developer or city, or a launch price near this one; ranked below.
    db.project.findMany({ where: { id: { not: id }, active: true, OR: [
      ...(project.location ? [{ location: project.location }] : []), ...(project.developer ? [{ developer: project.developer }] : []), ...(project.city ? [{ city: project.city }] : []),
      ...(project.launchPrice ? [{ launchPrice: { gte: project.launchPrice * 0.6, lte: project.launchPrice * 1.5 } }] : []),
    ] }, include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } }, take: 40 }),
    db.developer.findMany({ where: { logo: { not: null } }, select: { name: true, logo: true } }),
    db.projectFile.groupBy({ by: ["projectId"], where: { kind: "payment_plan" }, _count: true }),
  ]);
  // Why each one is similar, best matches first.
  const nearPrice = (x: number | null) => !!(x && project.launchPrice && x >= project.launchPrice * 0.75 && x <= project.launchPrice * 1.33);
  const typesOf = (t: string | null) => new Set((t ?? "").toLowerCase().split(/[,/·]+/).map((x) => x.trim()).filter(Boolean));
  const myTypes = typesOf(project.propertyTypes);
  const ranked = similarRaw.map((p) => {
    const why: string[] = [];
    if (project.location && p.location === project.location) why.push("Same area");
    else if (project.city && p.city === project.city) why.push(`Also in ${p.city}`);
    if (project.developer && p.developer === project.developer) why.push("Same developer");
    if (nearPrice(p.launchPrice)) why.push("Similar price");
    if (p.status === project.status) why.push(projectStage(p.status));
    if ([...typesOf(p.propertyTypes)].some((t) => myTypes.has(t))) why.push("Same types");
    const score = (why.includes("Same area") ? 4 : why.some((w) => w.startsWith("Also in")) ? 1 : 0) + (why.includes("Same developer") ? 3 : 0) + (why.includes("Similar price") ? 3 : 0) + (why.includes("Same types") ? 2 : 0) + (p.status === project.status ? 1 : 0);
    return { p, why, score };
  }).filter((r) => r.score >= 2).sort((a, b) => b.score - a.score).slice(0, 6);
  const similar = ranked.map(({ p, why }) => {
    const data: ProjectCardData = { id: p.id, name: p.name, location: p.location, city: p.city, developer: p.developer, status: p.status, possession: p.possession, launchPrice: p.launchPrice, cover: p.images[0]?.path ?? null, logo: logos.find((l) => l.name === p.developer)?.logo ?? null, plans: (planFileCount.find((f) => f.projectId === p.id)?._count ?? 0) || (p.planDownPct != null ? 1 : 0), propertyTypes: p.propertyTypes };
    return { data, why, share: projectShareText(data, p.summary) };
  });
  const fromPrice = project.launchPrice ?? (units.filter((u) => u.status === "available" && u.price).map((u) => u.price!).sort((a, b) => a - b)[0] ?? null);
  const brochure = project.files.find((f) => f.kind === "brochure");
  const planFiles = project.files.filter((f) => f.kind === "payment_plan");
  const during = project.planDownPct != null ? Math.max(0, 100 - project.planDownPct - (project.planPossessionPct ?? 0)) : null;
  const planLabel = project.planDownPct != null ? [project.planDownPct, during, project.planPossessionPct ?? 0].map((n) => Math.round(n ?? 0)).join("/") : null;
  const amenities = lines(project.amenities);
  const nearby = lines(project.nearby);
  const timeline = ([["Project announced", project.launchDate], ["Construction started", project.constructionStart], ["Expected delivery", project.possession], ["Handover", project.handover]] as const).filter(([, v]) => v);
  const card: ProjectCardData = { id, name: project.name, location: project.location, city: project.city, developer: project.developer, status: project.status, possession: project.possession, launchPrice: fromPrice, cover: project.images[0]?.path ?? null, logo: dev?.logo ?? null, plans: planFiles.length || (planLabel ? 1 : 0) };
  // The client page (no login), with this agent as the contact: shared in the WhatsApp text and copyable on its own.
  const pubToken = (await disabledFeatures()).has("inv-share") ? null : await (await import("@/lib/unit-public")).projectToken(project.id);
  const clientLink = pubToken ? `${(await import("@/lib/notify")).APP_URL()}/pp/${pubToken}?a=${user.id}` : null;
  const share = `${projectShareText(card, project.summary)}${clientLink ? `\n\nPhotos, prices and payment plan: ${clientLink}` : ""}`;
  const info: [string, React.ReactNode][] = ([
    ["Delivery date", project.possession], ["Location", [project.location, project.city].filter(Boolean).join(", ")], ["Payment plan", planLabel],
    ["Property types", project.propertyTypes], ["Number of units", project.totalUnits], ["Buildings / towers", project.buildings],
    ["Floors", project.floors], ["Land area", project.landArea], ["Category", <span key="k" className="capitalize">{project.kind}</span>], ["Stage", projectStage(project.status)],
  ] as [string, React.ReactNode][]).filter(([, v]) => v != null && v !== "");
  const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="mb-3 font-display text-lg font-semibold">{children}</h2>;

  // Changes: pending ones (Super Admin decides) and the history of everything applied or decided.
  const changes = (await db.projectChange.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 40 }))
    .map((c) => ({ ...c, list: JSON.parse(c.changes) as { field: string; label: string; from: string; to: string }[] }));
  const pendingChanges = changes.filter((c) => c.status === "pending");
  return (
    <>
      {sp.pending && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your {sp.pending} change{sp.pending === "1" ? "" : "s"} went to a Super Admin for approval. They show on the project once approved.</p>}
      {approver && pendingChanges.length > 0 && <a href="#changes" className="mb-4 flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-amber-600">{pendingChanges.length} change{pendingChanges.length === 1 ? "" : "s"} waiting for your approval → review</a>}
      <ListLink href="/inventory?tab=projects" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Projects
      </ListLink>

      {/* Gallery: arrows, counter, thumbnails; any photo opens the full-screen viewer. */}
      <ProjectGallery title={project.name} placeholder={<PropertyArt type="building" />}
        photos={project.images.map((ph) => ({ id: ph.id, big: fileUrl(ph.path), mid: fileUrl(ph.path, 1200), thumb: fileUrl(ph.path, 160) }))}
        overlayTop={<>
          <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">{projectStage(project.status)}</span>
          {project.possession && <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">Delivery: {project.possession}</span>}
        </>}
        overlayBottom={<>
          {brochure && <a href={fileUrl(brochure.path)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-sm font-medium text-navy-900 shadow hover:bg-white"><Download className="size-4" /> Download brochure</a>}
          {project.videoUrl && <a href={project.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-sm font-medium text-navy-900 shadow hover:bg-white"><PlayCircle className="size-4" /> Video</a>}
          {canEdit && <Link href={`${path}?photos=1`} scroll={false} className="inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-3 py-1.5 text-sm font-medium text-white backdrop-blur hover:bg-black/70"><Camera className="size-4" /> {project.images.length ? `Manage photos (${project.images.length})` : "Add photos"}</Link>}
        </>} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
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

          {/* At a glance */}
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            {([
              [CalendarClock, "Delivery", project.possession ?? "—"],
              [Wallet, "Payment plan", planLabel ? `${planLabel}${project.planInstallments ? ` · ${project.planInstallments} installments` : ""}` : "—"],
              [Home, "Types", project.propertyTypes || "—"],
              [Sparkles, "Amenities", amenities.length ? `${amenities.length} listed` : "—"],
            ] as const).map(([Icon, k, v]) => (
              <div key={k} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-surface p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gold-400/15 text-gold-700"><Icon className="size-4" /></span>
                <span className="min-w-0"><span className="block text-[11px] text-muted">{k}</span><span className="block break-words text-sm font-semibold leading-snug">{v}</span></span>
              </div>
            ))}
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
              {planLabel && (() => {
                const parts = ([[project.planDownPct ?? 0, "Down payment", "On booking", "bg-navy-900"], [during ?? 0, "During construction", project.planInstallments ? `${project.planInstallments} ${freq ?? ""} installments` : "Installments", "bg-amber-400"], [project.planPossessionPct ?? 0, "On handover", project.possession ?? "At possession", "bg-emerald-500"]] as const);
                const price = fromPrice;
                return (
                  <Card className="p-4">
                    <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-black/5">{parts.map(([pc, l, , c]) => pc > 0 && <div key={l} className={c} style={{ width: `${pc}%` }} title={`${l} ${Math.round(pc)}%`} />)}</div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {parts.map(([pc, label, sub, c], i) => {
                        const amount = price ? (price * pc) / 100 : null;
                        const each = i === 1 && amount && project.planInstallments ? amount / project.planInstallments : null;
                        return (
                          <div key={label} className="min-w-0 rounded-lg bg-canvas/60 p-3">
                            <div className="flex items-center gap-2"><span className={cn("size-2.5 shrink-0 rounded-full", c)} /><span className="text-sm font-medium">{label}</span></div>
                            <p className="mt-1 text-2xl font-bold tabular-nums">{Math.round(pc)}%</p>
                            {amount ? <p className="text-sm tabular-nums">PKR {pkShort(amount)}{each ? <span className="block text-xs text-muted">PKR {pkShort(each)} each</span> : null}</p> : null}
                            <p className="text-xs text-muted">{sub}</p>
                          </div>
                        );
                      })}
                    </div>
                    {price ? <p className="mt-3 text-xs text-muted">Amounts on the launch price of PKR {pkShort(price)}.</p> : null}
                  </Card>
                );
              })()}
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
          {amenities.length > 0 && (
            <section>
              <H2>Amenities</H2>
              <AmenityGrid items={amenities} />
            </section>
          )}

          {(nearby.length > 0 || project.mapUrl) && (
            <section>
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
            </section>
          )}

          {/* Changes: approval and history */}
          {changes.length > 0 && (
            <section id="changes" className="scroll-mt-4">
              <H2>Changes</H2>
              <ul className="space-y-3">
                {changes.map((c) => (
                  <li key={c.id} className={cn("rounded-xl border bg-surface p-4", c.status === "pending" ? "border-amber-300 ring-1 ring-amber-200" : "border-line")}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <b>{c.byName ?? "Someone"}</b>
                      <span className="text-muted">{c.status === "pending" ? "wants to change" : "changed"} {c.list.length} field{c.list.length === 1 ? "" : "s"} · {formatDistanceToNowStrict(c.createdAt, { addSuffix: true })}</span>
                      <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold", c.status === "pending" ? "bg-amber-100 text-amber-800" : c.status === "rejected" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700")}>
                        {c.status === "pending" ? "Waiting for approval" : c.status === "rejected" ? `Rejected by ${c.decidedBy ?? "admin"}` : c.status === "approved" ? `Approved by ${c.decidedBy ?? "admin"}` : "Applied"}
                      </span>
                    </div>
                    <table className="mt-2 w-full text-sm">
                      <tbody>
                        {c.list.map((d) => (
                          <tr key={d.field} className="border-t border-line align-top">
                            <td className="w-40 py-1.5 pr-3 text-muted">{d.label}</td>
                            <td className="py-1.5 pr-3 text-red-700/80 line-through decoration-red-300">{d.from}</td>
                            <td className="py-1.5 font-medium text-emerald-800">{d.to}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {c.note && <p className="mt-2 text-xs text-muted">Note: {c.note}</p>}
                    {c.status === "pending" && approver && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <form action={decideProjectChange}>
                          <input type="hidden" name="id" value={c.id} /><input type="hidden" name="projectId" value={id} /><input type="hidden" name="op" value="approve" />
                          <button className="h-9 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Approve</button>
                        </form>
                        <form action={decideProjectChange} className="flex min-w-0 flex-1 gap-2">
                          <input type="hidden" name="id" value={c.id} /><input type="hidden" name="projectId" value={id} /><input type="hidden" name="op" value="reject" />
                          <input name="note" placeholder="Reason for rejecting (optional)" className="input h-9 min-w-0 flex-1 text-sm" />
                          <button className="h-9 rounded-lg border border-line px-4 text-sm font-medium text-red-600 hover:bg-red-50">Reject</button>
                        </form>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Similar projects */}
          {similar.length > 0 && (
            <section>
              <H2>Similar projects</H2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {similar.map(({ data: c, why, share }) => (
                  <div key={c.id} className="group relative flex gap-3 overflow-hidden rounded-xl border border-line bg-surface p-2.5 transition hover:shadow-md">
                    <div className="relative h-24 w-28 shrink-0 overflow-hidden rounded-lg bg-canvas sm:h-28 sm:w-36">
                      {c.cover ? <SafeImg src={fileUrl(c.cover, 400)} alt="" className="size-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" /> : <PropertyArt type="building" />}
                      <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">{projectStage(c.status)}</span>
                    </div>
                    <div className="min-w-0 flex-1 py-0.5">
                      <Link href={`/inventory/projects/${c.id}`} className="line-clamp-1 font-semibold after:absolute after:inset-0 after:content-['']">{c.name}</Link>
                      <p className="truncate text-xs text-muted">{[c.developer, [c.location, c.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
                      <p className="mt-1 text-sm">{c.launchPrice ? <><span className="text-xs text-muted">From </span><b className="tabular-nums">PKR {pkShort(c.launchPrice)}</b></> : <span className="text-xs text-muted">Price on request</span>}{c.possession && <span className="text-xs text-muted"> · Delivery {c.possession}</span>}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">{why.slice(0, 3).map((w) => <span key={w} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">{w}</span>)}</div>
                    </div>
                    <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" title="Share on WhatsApp" className="relative z-10 grid size-8 shrink-0 place-items-center self-start rounded-lg text-emerald-600 hover:bg-emerald-50"><MessageCircle className="size-4" /></a>
                  </div>
                ))}
              </div>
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
              {clientLink && <CopyButton text={clientLink} label="Copy client page link" />}
              {clientLink && <a href={clientLink} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas">Client page</a>}
              {brochure && <a href={fileUrl(brochure.path)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Brochure</a>}
              {canEdit && <LinkButton href={`${path}/edit`} variant="secondary"><Pencil className="size-4" /> Edit project</LinkButton>}
            </div>
          </Card>

          {sales.length > 0 && (
            <Card className="grid divide-x divide-line overflow-hidden" style={{ gridTemplateColumns: `repeat(${sales.length}, minmax(0, 1fr))` }}>
              {sales.map(([label, n]) => {
                const inner = <><p className="text-xl font-semibold tabular-nums">{n}</p><p className="text-[11px] leading-tight text-muted">{label}</p></>;
                return label === "Interested leads"
                  ? <Link key={label} href={`/crm/leads?project=${id}`} className="p-3 text-center hover:bg-canvas">{inner}</Link>
                  : <div key={label} className="p-3 text-center">{inner}</div>;
              })}
            </Card>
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
                <details className="border-t border-line">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-navy-900 hover:bg-canvas [&::-webkit-details-marker]:hidden">+ Add a document</summary>
                <ActionForm action={uploadProjectFile} className="space-y-2 px-4 pb-4">
                  <input type="hidden" name="projectId" value={id} />
                  <div className="grid grid-cols-2 gap-2">
                    <select name="kind" className="input" aria-label="File type">{PROJECT_FILE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
                    <input name="title" className="input" placeholder="Title (optional)" aria-label="Title" />
                  </div>
                  <BigFileInput name="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className={fileInput} />
                  <BrandPagesFields fileInput="file" saved={{ first: saved.has(DESIGN_KEYS.first), last: saved.has(DESIGN_KEYS.last) }} />
                  <SubmitButton pendingText="Uploading…">Upload</SubmitButton>
                </ActionForm>
                </details>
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
            <div className="flex flex-wrap items-start gap-2">
              <PdfPreviewButton fileId={pagesFile.id} label="Preview first" />
              <SubmitButton pendingText="Replacing pages…">Replace pages</SubmitButton>
            </div>
            <p className="text-xs text-muted">Preview shows the whole PDF with the new pages before anything is saved.</p>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}
