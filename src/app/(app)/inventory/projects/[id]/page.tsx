import Link from "@/components/link";
import { ListLink } from "@/components/list-memory";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Layers, Pencil, Plus, Rows3, Sparkles, Trash2, UserCog } from "lucide-react";
import { format } from "date-fns";
import { fileUrl } from "@/lib/files";
import { DESIGN_KEYS, PROJECT_FILE_KINDS } from "@/lib/inventory-shared";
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

type SP = { edit?: string; blocks?: string; bulk?: string; add?: string; status?: string; photo?: string; summary?: string; pages?: string };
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

  return (
    <>
      <ListLink href="/inventory?tab=projects" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Projects
      </ListLink>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]">{project.name}</h1>
            <Badge tone={project.status === "active" ? "green" : "neutral"}>{project.status}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">
            {[project.location, project.city].filter(Boolean).join(", ")}{project.developer ? ` · ${project.developer}` : ""} · <span className="capitalize">{project.kind}</span>{project.possession ? ` · possession ${project.possession}` : ""}{manager ? ` · managed by ${manager.name}` : ""}
          </p>
          {project.planDownPct != null && (
            <p className="mt-1 text-sm">
              Plan: <b className="font-medium">{project.planDownPct}% down</b>, {project.planInstallments} {freq} installments
              {project.planPossessionPct ? `, ${project.planPossessionPct}% on possession` : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && <LinkButton href={`${path}?edit=1`} variant="secondary" scroll={false}><Pencil className="size-4" /> Edit</LinkButton>}
          {canEdit && <LinkButton href={`${path}?blocks=1`} variant="secondary" scroll={false}><Layers className="size-4" /> Blocks</LinkButton>}
          {canCreate && project.blocks.length > 0 && <LinkButton href={`${path}?bulk=1`} variant="secondary" scroll={false}><Rows3 className="size-4" /> Bulk add</LinkButton>}
          {canCreate && project.blocks.length > 0 && <LinkButton href={`${path}?add=1`} scroll={false}><Plus className="size-4" /> Add unit</LinkButton>}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted">Total units</p><p className="mt-1 text-xl font-semibold">{units.length}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Available</p><p className="mt-1 text-xl font-semibold text-emerald-700">{counts.available} · {fmtPKR(availableValue)}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Booked + sold</p><p className="mt-1 text-xl font-semibold">{(counts.booked ?? 0) + (counts.sold ?? 0)} · {fmtPKR(soldValue)}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">On hold</p><p className="mt-1 text-xl font-semibold text-amber-700">{counts.hold}</p></Card>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <Link href={path} className={cn("rounded-full border px-2.5 py-1", !sp.status ? "border-navy-900 bg-navy-900 text-white" : "border-line text-muted hover:text-ink")}>All</Link>
        {UNIT_STATUSES.map((s) => (
          <Link key={s.value} href={`${path}?status=${s.value}`} className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1", sp.status === s.value ? "border-navy-900 bg-navy-900 text-white" : "border-line text-muted hover:text-ink")}>
            <span className={cn("size-2 rounded-full", color(s.color).dot)} /> {s.label} {counts[s.value]}
          </Link>
        ))}
      </div>

      {filesOn && <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <Sparkles className="size-4 text-gold-500" />
            <h2 className="font-medium">Project summary</h2>
            {project.summaryAt && <span className="text-xs text-muted">{project.summaryBy === "manual" ? "edited" : project.summaryBy === "ai" ? "read from the files" : "made from the files' text"} · {format(project.summaryAt, "d MMM yyyy")}</span>}
            <span className="flex-1" />
            {project.summary && <CopyButton text={project.summary} label="Copy for WhatsApp" />}
            {canEdit && <LinkButton href={`${path}?summary=1`} variant="secondary" scroll={false}><Pencil className="size-4" /> Edit</LinkButton>}
          </div>
          {project.summary ? (
            <div className="whitespace-pre-line p-4 text-sm leading-relaxed">{project.summary.replace(/\*/g, "")}</div>
          ) : (
            <EmptyState title="No summary yet" description="Upload the brochure and payment plan on the right; the summary is made from them automatically." />
          )}
          {canEdit && project.files.some((f) => ["brochure", "payment_plan", "price_list"].includes(f.kind)) && (
            <ActionForm action={remakeProjectSummary} className="border-t border-line px-4 py-2.5">
              <input type="hidden" name="projectId" value={id} />
              <SubmitButton variant="secondary" className="h-8 text-xs" pendingText="Reading the files…"><Sparkles className="size-3.5" /> Make the summary again from the files</SubmitButton>
              {!summaryAiOn() && <span className="ml-2 text-xs text-muted">Tip: with a Claude key on the server, pictures and tables in the brochure are read too.</span>}
            </ActionForm>
          )}
        </Card>
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 font-medium"><FileText className="size-4 text-muted" /> Project files <span className="text-sm font-normal text-muted">({project.files.length})</span></h2>
            {project.files.length === 0 ? <p className="px-4 py-3 text-sm text-muted">No files yet.</p> : (
              <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                {project.files.map((f) => (
                  <li key={f.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <a href={fileUrl(f.path)} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{f.title}</a>
                      <span className="block text-xs text-muted">{PROJECT_FILE_KINDS.find((k) => k.value === f.kind)?.label ?? "Other"} · {(f.size / 1_000_000).toFixed(1)} MB · {format(f.createdAt, "d MMM yyyy")}</span>
                    </span>
                    {canEdit && /\.pdf$/i.test(f.path) && <Link href={`${path}?pages=${f.id}`} scroll={false} className="shrink-0 rounded-md border border-line px-2 py-1 text-xs hover:bg-canvas">Replace pages</Link>}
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
          <Card className="p-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-medium"><UserCog className="size-4 text-muted" /> Projects manager</p>
            {canEdit ? (
              <form action={setProjectManager} className="flex gap-2">
                <input type="hidden" name="projectId" value={id} />
                <select name="managerId" defaultValue={project.managerId ?? ""} className="input flex-1" aria-label="Projects manager">
                  <option value="">— Nobody —</option>
                  {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button className="rounded-lg border border-line px-3 text-sm hover:bg-canvas">Save</button>
              </form>
            ) : <p className="text-sm">{manager?.name ?? "Nobody yet"}</p>}
            {canEdit && managers.length === 0 && <p className="mt-2 text-xs text-muted">Give someone the “Projects Manager” role in Settings → Access permissions to choose them here.</p>}
          </Card>
        </div>
      </div>}

      {(project.images.length > 0 || canEdit) && (
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <PhotoManager
              photos={project.images}
              title={project.name}
              path={path}
              selectedId={sp.photo}
              canEdit={canEdit}
              owner={{ name: "projectId", value: id }}
              upload={uploadProjectImages}
              setCover={setProjectCover}
              remove={deleteProjectImage}
            />
          </div>
          {project.description && project.description !== project.summary && <Card className="h-fit whitespace-pre-line p-5 text-sm">{project.description}</Card>}
        </div>
      )}

      {sales.length > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {sales.map(([label, n, sub]) => {
            const inner = (
              <>
                <p className="text-xs text-muted">{label}</p>
                <p className="text-xl font-semibold tabular-nums">{n}</p>
                {sub && <p className="truncate text-xs text-muted">{sub}</p>}
              </>
            );
            return label === "Interested leads"
              ? <Link key={label} href={`/crm/leads?project=${id}`} className="rounded-xl border border-line bg-surface p-4 shadow-xs hover:bg-canvas">{inner}</Link>
              : <div key={label} className="rounded-xl border border-line bg-surface p-4 shadow-xs">{inner}</div>;
          })}
        </div>
      )}

      {project.blocks.length === 0 ? (
        <Card><EmptyState title="No blocks yet" description="Add a block, tower or phase, then generate its units." action={canEdit && <LinkButton href={`${path}?blocks=1`}>Add block</LinkButton>} /></Card>
      ) : (
        <div className="space-y-4">
          {project.blocks.map((b) => {
            const shown = sp.status ? b.units.filter((u) => u.status === sp.status) : b.units;
            return (
              <Card key={b.id} className="p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-medium">{b.name}</h2>
                  <span className="text-xs text-muted">{b.units.length} units</span>
                </div>
                {shown.length === 0 ? (
                  <p className="text-sm text-muted">No units{sp.status ? " with this status" : ""}.</p>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5">
                    {shown.map((u) => {
                      const st = unitStatus(u.status);
                      return (
                        <Link
                          key={u.id}
                          href={`/inventory/units/${u.id}`}
                          title={`${u.unitNo} · ${u.type} · ${sizeLabel(u.size, u.sizeUnit)} · ${fmtPKR(u.price)} · ${st.label}`}
                          className={cn("rounded-md px-2 py-1.5 text-xs transition hover:ring-2 hover:ring-navy-900/30", color(st.color).pill)}
                        >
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
