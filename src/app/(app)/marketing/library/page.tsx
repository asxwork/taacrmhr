import { FileText, Film, Image as ImageIcon, Pencil, Plus, Search, Trash2 } from "lucide-react";
import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fileUrl } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Drawer, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { SafeImg } from "@/components/safe-img";
import { CreativeActions } from "@/components/marketing/share-actions";
import { deleteCreative, saveCreative } from "../actions";

export const metadata = { title: "Creative library · Marketing" };
const KINDS = [["graphic", "Post graphics"], ["video", "Videos"], ["brochure", "Brochures"], ["payment-plan", "Payment plans"], ["floor-plan", "Floor plans"], ["render", "Renders / photos"], ["logo", "Logos"], ["other", "Other"]] as const;
const kindName = (k: string) => KINDS.find(([x]) => x === k)?.[1] ?? k;
const ytId = (u: string | null) => u?.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/)?.[1] ?? null;
const sizeText = (n: number | null) => (!n ? "" : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);

/**
 * Marketing → Creative library: every graphic, video, brochure, payment plan, floor plan, render and logo, by project,
 * for everyone to view, download and share on WhatsApp. Only the marketing team uploads.
 */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; project?: string; old?: string; add?: string; edit?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const canAdd = can(user, "marketing.library", "create"), canEdit = can(user, "marketing.library", "edit"), canDel = can(user, "marketing.library", "delete");
  const where: Prisma.MktCreativeWhereInput = { archived: sp.old === "1" };
  if (sp.kind) where.kind = sp.kind;
  if (sp.project) where.projectId = sp.project === "none" ? null : sp.project;
  if (sp.q?.trim()) where.OR = [{ title: { contains: sp.q.trim() } }, { tags: { contains: sp.q.trim() } }];
  const [items, projects, counts] = await Promise.all([
    db.mktCreative.findMany({ where, orderBy: { createdAt: "desc" }, take: 120 }),
    db.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.mktCreative.groupBy({ by: ["projectId"], where: { archived: false }, _count: true }),
  ]);
  const projName = new Map(projects.map((p) => [p.id, p.name]));
  const usedProjects = projects.filter((p) => counts.some((c) => c.projectId === p.id));
  const editing = sp.edit && canEdit ? await db.mktCreative.findUnique({ where: { id: sp.edit } }) : null;
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: sp.q, kind: sp.kind, project: sp.project, old: sp.old, ...patch }).filter(([, v]) => v) as [string, string][]);
    return p.size ? `?${p}` : "/marketing/library";
  };
  const chip = (on: boolean) => `whitespace-nowrap rounded-full border px-3 py-1 text-sm ${on ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas"}`;

  return (
    <>
      <PageHeader eyebrow="Marketing" title="Creative library" description="Post graphics, videos, brochures, payment plans and floor plans for every project. Download or share them with clients."
        actions={canAdd && <LinkButton href={`${qs({ add: "1" })}`}><Plus className="size-4" /> Upload</LinkButton>} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form className="relative min-w-[220px] flex-1 sm:max-w-xs">
          {sp.kind && <input type="hidden" name="kind" value={sp.kind} />}{sp.project && <input type="hidden" name="project" value={sp.project} />}
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={sp.q} placeholder="Search title or tags" className="input h-9 pl-9" />
        </form>
        <div className="flex flex-wrap gap-1.5">
          <Link href={qs({ project: undefined })} className={chip(!sp.project)}>All projects</Link>
          {usedProjects.map((p) => <Link key={p.id} href={qs({ project: p.id })} className={chip(sp.project === p.id)}>{p.name}</Link>)}
          {counts.some((c) => !c.projectId) && <Link href={qs({ project: "none" })} className={chip(sp.project === "none")}>General</Link>}
        </div>
      </div>
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
        <Link href={qs({ kind: undefined })} className={chip(!sp.kind)}>Everything</Link>
        {KINDS.map(([k, v]) => <Link key={k} href={qs({ kind: k })} className={chip(sp.kind === k)}>{v}</Link>)}
        <Link href={qs({ old: sp.old ? undefined : "1" })} className={chip(sp.old === "1")}>Old / archived</Link>
      </div>

      {!items.length ? <Card><EmptyState title="Nothing here yet" description={canAdd ? "Upload graphics, brochures and payment plans (several at once), or add a video link." : "The marketing team adds graphics, videos, brochures and payment plans here."} /></Card> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {items.map((c) => {
            const isPdf = c.file?.toLowerCase().endsWith(".pdf");
            const yt = ytId(c.link);
            const thumb = c.file && !isPdf ? fileUrl(c.file, 400) : yt ? `https://img.youtube.com/vi/${yt}/hqdefault.jpg` : null;
            const ext = c.file?.split(".").pop() ?? "";
            return (
              <Card key={c.id} className="group relative flex flex-col overflow-hidden">
                <a href={c.file ? fileUrl(c.file) : c.link ?? "#"} target="_blank" rel="noreferrer" className="relative block aspect-[4/3] bg-canvas">
                  <span className="absolute inset-0 flex items-center justify-center text-muted">{isPdf ? <FileText className="size-10" /> : c.link ? <Film className="size-10" /> : <ImageIcon className="size-10" />}</span>
                  {thumb && <SafeImg src={thumb} alt="" className="absolute inset-0 size-full object-cover" />}
                  {c.link && <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">▶ Video</span>}
                  {isPdf && <span className="absolute left-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">PDF</span>}
                </a>
                {(canEdit || canDel) && (
                  <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100 max-sm:opacity-100">
                    {canEdit && <Link href={qs({ edit: c.id })} scroll={false} className="rounded-md bg-white/90 p-1.5 text-ink shadow-sm hover:bg-white" aria-label="Edit"><Pencil className="size-3.5" /></Link>}
                    {canDel && <form action={deleteCreative}><input type="hidden" name="id" value={c.id} /><ConfirmButton message={`Delete ${c.title}?`} title="Delete" className="rounded-md bg-white/90 p-1.5 text-red-600 shadow-sm hover:bg-white"><Trash2 className="size-3.5" /></ConfirmButton></form>}
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-medium leading-snug">{c.title}</p>
                    <p className="mt-0.5 truncate text-xs text-muted">{kindName(c.kind)}{c.projectId ? ` · ${projName.get(c.projectId) ?? ""}` : ""}{c.size ? ` · ${sizeText(c.size)}` : ""}</p>
                  </div>
                  <div className="mt-auto"><CreativeActions title={c.title} fileHref={c.file ? fileUrl(c.file) : null} link={c.link} fileName={`${c.title.replace(/[^\w\- ]+/g, "").trim() || "file"}.${ext || "jpg"}`} /></div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {(sp.add && canAdd || editing) && (
        <Drawer title={editing ? "Edit item" : "Upload to the library"} closeHref={qs({ add: undefined, edit: undefined })}>
          <ActionForm action={saveCreative} className="space-y-4">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            {!editing && <Field label="Files" hint="JPG, PNG, WebP or PDF. Pick several at once (up to about 30 MB per upload)."><input type="file" name="file" multiple accept="image/*,application/pdf" className="input py-1.5" /></Field>}
            <Field label="Video / Drive link" hint={editing ? undefined : "For videos paste the YouTube, Drive or Facebook link (add a cover picture above if you like)"}><input name="link" defaultValue={editing?.link ?? ""} placeholder="https://…" className="input" /></Field>
            <Field label="Title" hint={editing ? undefined : "Empty = the file name"}><input name="title" defaultValue={editing?.title} className="input" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type"><select name="kind" defaultValue={editing?.kind ?? sp.kind ?? "graphic"} className="input">{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Project"><select name="projectId" defaultValue={editing?.projectId ?? (sp.project && sp.project !== "none" ? sp.project : "")} className="input"><option value="">General</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            </div>
            <Field label="Tags" hint="Comma separated, e.g. launch, 3 bed, Dec offer"><input name="tags" defaultValue={editing?.tags ?? ""} className="input" /></Field>
            {editing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={editing.archived} className="accent-navy-900" /> Old / archived (kept, shown under Old)</label>}
            <SubmitButton className="w-full" pendingText="Uploading…">{editing ? "Save" : "Upload"}</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}
