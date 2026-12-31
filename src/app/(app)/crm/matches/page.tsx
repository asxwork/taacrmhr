import Link from "@/components/link";
import { formatDistanceToNowStrict } from "date-fns";
import { Bell, MessageCircle, Search, Sparkles, X } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { fieldAccess } from "@/lib/field-rules";
import { fmtPKR, waHref } from "@/lib/crm-shared";
import { unitWhere, sizeLabel, unitLabel } from "@/lib/inventory";
import { leadDefaults, matchContext, passesRequest, scoreUnit } from "@/lib/lead-matches";
import { disabledFeatures } from "@/lib/features";
import { unitToken } from "@/lib/unit-public";
import { APP_URL } from "@/lib/notify";
import { fileUrl } from "@/lib/files";
import { cn } from "@/lib/utils";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { hrefWith } from "@/components/crm/bits";
import { Avatar, Card, EmptyState, PageHeader } from "@/components/ui";
import { SafeImg } from "@/components/safe-img";
import { PropertyArt } from "@/components/inventory/property-art";
import { dismissMatch } from "./actions";
import { scoreProject } from "@/lib/project-matches";
import { projectStage } from "@/lib/inventory-shared";

export const metadata = { title: "Property matches" };

type SP = { q?: string; agent?: string; min?: string; fresh?: string; sort?: string; n?: string; show?: string };

/**
 * Leads → Matches: every open lead (the ones this person may see) checked live against everything available, with
 * the best properties for each, why they fit and a WhatsApp offer. New-match alerts (a property just added or back
 * on the market) are listed on top until dismissed.
 */
export default async function MatchesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.matches");
  const sp = await searchParams;
  const scope = (await scopeWhere(user, "crm.matches"))!;
  const minScore = sp.min === "75" ? 75 : sp.min === "any" ? 0 : 50;
  const fresh = sp.fresh === "1";
  const shown = Math.min(200, Math.max(20, Number(sp.n) || 30));

  const [visible, fields, off] = await Promise.all([unitWhere(user, "view"), fieldAccess(user), disabledFeatures()]);
  const showPhone = fields["lead.phone"] === "full", showBudget = fields["lead.budget"] !== "hidden";
  const [alerts, leads, units] = await Promise.all([
    db.propertyMatch.findMany({
      where: { dismissedAt: null, createdAt: { gte: new Date(Date.now() - 14 * 86_400_000) }, lead: { ...scope, status: { kind: "open" } }, unit: { status: "available" } },
      include: { lead: { select: { id: true, name: true, phone: true, owner: { select: { name: true } } } }, unit: { select: { id: true, unitNo: true, title: true, type: true, price: true, purpose: true, project: { select: { name: true } } } } },
      orderBy: [{ createdAt: "desc" }], take: 8,
    }),
    db.lead.findMany({
      where: {
        AND: [scope, { status: { kind: "open" }, convertedAt: null, NOT: { interest: "sell" } },
          { OR: [{ propertyType: { not: null } }, { location: { not: null } }, { budgetMax: { not: null } }, { budgetMin: { not: null } }, { projectId: { not: null } }, { notes: { not: null } }, { sourceInfo: { not: null } }] },
          ...(sp.agent ? [{ ownerId: sp.agent }] : []),
          ...(sp.q ? [{ OR: [{ name: { contains: sp.q } }, { phone: { contains: sp.q } }, { location: { contains: sp.q } }] }] : [])],
      },
      select: { id: true, name: true, phone: true, interest: true, propertyType: true, location: true, budgetMin: true, budgetMax: true, projectId: true, developerName: true, notes: true, sourceInfo: true, lastActivityAt: true, createdAt: true, owner: { select: { id: true, name: true } } },
      orderBy: [{ lastActivityAt: "desc" }, { createdAt: "desc" }], take: 400,
    }),
    visible ? db.unit.findMany({
      where: { AND: [visible, { status: "available" }, ...(fresh ? [{ createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }] : [])] },
      select: { id: true, unitNo: true, title: true, area: true, address: true, type: true, notes: true, bedrooms: true, bathrooms: true, size: true, sizeUnit: true, price: true, purpose: true, listingType: true, createdAt: true, updatedAt: true,
        project: { select: { id: true, name: true, location: true } }, block: { select: { name: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { path: true } }, _count: { select: { images: true } } },
      take: 4000,
    }) : [],
  ]);

  // Each lead's best matches (hard filters from its request first, then the score).
  const rows = leads.map((l) => {
    const f = leadDefaults(l);
    const ctx = matchContext(l, f);
    const all = units.filter((u) => passesRequest(f, u)).map((u) => ({ u, ...scoreUnit(ctx, u) })).filter((m) => m.score >= minScore).sort((a, b) => b.score - a.score);
    return { l, f, all };
  }).filter((r) => r.all.length);
  rows.sort((a, b) => sp.sort === "most" ? b.all.length - a.all.length : sp.sort === "recent" ? +(b.l.lastActivityAt ?? b.l.createdAt) - +(a.l.lastActivityAt ?? a.l.createdAt) : b.all[0]!.score - a.all[0]!.score || b.all.length - a.all.length);
  const page = rows.slice(0, shown);
  const strong = rows.filter((r) => r.all[0]!.score >= 75).length;
  const totalMatches = rows.reduce((a, r) => a + r.all.length, 0);
  const agents = [...new Map(leads.filter((l) => l.owner).map((l) => [l.owner!.id, l.owner!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const tokens = off.has("inv-share") ? new Map<string, string | null>() : new Map(await Promise.all([...new Set(page.map((r) => r.all[0]!.u.id))].map(async (id) => [id, await unitToken(id, "public")] as const)));
  const keep = { q: sp.q, agent: sp.agent, min: sp.min, fresh: sp.fresh, sort: sp.sort, show: sp.show };
  // Projects mode: each lead against the active projects (area, budget vs price range, type, the project asked about).
  const projMode = sp.show === "projects";
  const [projList, areaRecs] = projMode ? await Promise.all([
    db.project.findMany({ where: { active: true }, select: { id: true, name: true, location: true, developer: true, launchPrice: true, priceTo: true, propertyTypes: true, possession: true, status: true, kind: true, images: { select: { path: true }, orderBy: { sortOrder: "asc" }, take: 1 } } }),
    db.inventoryArea.findMany({ select: { name: true } }),
  ]) : [[], []];
  const areaNamesList = areaRecs.map((a) => a.name);
  const projRows = projMode ? leads.map((l) => ({ l, all: projList.map((p) => ({ p, m: scoreProject(p, l, areaNamesList) })).filter((x): x is { p: (typeof projList)[number]; m: { score: number; why: string[] } } => !!x.m && x.m.score >= minScore).sort((a, b) => b.m.score - a.m.score) })).filter((r) => r.all.length)
    .sort((a, b) => sp.sort === "most" ? b.all.length - a.all.length : sp.sort === "recent" ? +(b.l.lastActivityAt ?? b.l.createdAt) - +(a.l.lastActivityAt ?? a.l.createdAt) : b.all[0]!.m.score - a.all[0]!.m.score) : [];
  const range = (a: number | null, b: number | null) => (a && b && a !== b ? `${fmtPKR(a)} – ${fmtPKR(b, { prefix: false })}` : a || b ? fmtPKR(a ?? b) : "Price on request");

  return (
    <>
      <PageHeader title="Property matches" description="Your open leads checked against everything available right now: the best listings or projects for each client, why they fit, and a WhatsApp offer in one tap."
        actions={off.has("crm-ai-matcher") ? undefined : <Link href="/crm/matches/find" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800"><Sparkles className="size-4" /> Find with AI</Link>} />
      <div className="mb-4 flex rounded-xl bg-black/5 p-1 text-sm sm:w-fit" role="tablist" aria-label="Match against">
        {([["", "Listings"], ["projects", "Projects"]] as const).map(([v, label]) => (
          <Link key={label} href={hrefWith("/crm/matches", { ...keep, n: undefined }, { show: v || undefined })} scroll={false} role="tab" aria-selected={(sp.show ?? "") === v} className={cn("flex-1 rounded-lg px-4 py-1.5 text-center", (sp.show ?? "") === v ? "bg-surface font-semibold shadow-sm" : "text-muted hover:text-ink")}>{label}</Link>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(projMode
          ? [["Leads with matches", projRows.length, "of " + leads.length + " open leads with a request"], ["Strong matches", projRows.filter((r) => r.all[0]!.m.score >= 75).length, "leads with a 75%+ project"], ["Projects matched", projRows.reduce((a, r) => a + r.all.length, 0), "lead × project pairs"], ["Active projects", projList.length, "in Inventory → Projects"]]
          : [["Leads with matches", rows.length, "of " + leads.length + " open leads with a request"], ["Strong matches", strong, "leads with a 75%+ property"], ["Properties matched", totalMatches, "lead × property pairs"], ["Available stock", units.length, fresh ? "added in the last 7 days" : "listings and project units"]]).map(([k, v, sub]) => (
          <Card key={k as string} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p><p className="text-xs text-muted">{sub}</p></Card>
        ))}
      </div>

      {alerts.length > 0 && (
        <Card className="mb-4 overflow-hidden">
          <p className="flex items-center gap-2 border-b border-line bg-violet-50/60 px-4 py-2.5 text-sm font-medium text-violet-900"><Bell className="size-4" /> New: a property just came in or back on the market that fits</p>
          <ul className="divide-y divide-line">
            {alerts.map((m) => {
              const unit = m.unit.title || `${m.unit.project?.name ? `${m.unit.project.name} · ` : ""}${m.unit.unitNo}`;
              const text = `Hi ${m.lead.name.split(" ")[0]}, a ${m.unit.type.toLowerCase()} you may like just became available: ${unit}${m.unit.price ? ` at ${fmtPKR(m.unit.price)}` : ""}. Shall I share details?`;
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", m.score >= 70 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{m.score}%</span>
                  <p className="min-w-0 flex-1 truncate"><Link href={`/crm/leads/${m.lead.id}?tab=units`} className="font-medium text-navy-900 hover:underline">{m.lead.name}</Link><span className="text-muted"> ↔ </span><Link href={`/inventory/units/${m.unit.id}`} className="hover:underline">{unit}</Link>
                    <span className="text-xs text-muted"> · {m.why}{m.lead.owner ? ` · ${m.lead.owner.name}` : ""} · {formatDistanceToNowStrict(m.createdAt, { addSuffix: true })}</span></p>
                  {showPhone && m.lead.phone && <a href={`${waHref(m.lead.phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700"><MessageCircle className="size-3.5" /> Offer</a>}
                  <form action={dismissMatch}><input type="hidden" name="id" value={m.id} /><button title="Dismiss" aria-label="Dismiss" className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-red-600"><X className="size-4" /></button></form>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <div className="sticky top-0 z-20 -mx-3 mb-4 border-b border-line/70 bg-canvas/85 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-surface/90 sm:px-4">
        <AutoFilterForm className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:min-w-56 sm:flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={sp.q} placeholder="Search lead name, phone or area…" aria-label="Search" className="input h-10 rounded-full pl-9" />
          </div>
          {agents.length > 1 && <select name="agent" defaultValue={sp.agent ?? ""} aria-label="Agent" className="input h-10 w-auto max-w-48 rounded-full text-sm"><option value="">All agents</option>{agents.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>}
          <select name="min" defaultValue={sp.min ?? ""} aria-label="Match strength" className="input h-10 w-auto rounded-full text-sm"><option value="">Good matches (50%+)</option><option value="75">Strong only (75%+)</option><option value="any">Every match</option></select>
          <select name="sort" defaultValue={sp.sort ?? ""} aria-label="Sort" className="input h-10 w-auto rounded-full text-sm"><option value="">Best match first</option><option value="most">Most matches</option><option value="recent">Recently active leads</option></select>
          {projMode ? <input type="hidden" name="show" value="projects" /> : <label className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-3 text-sm"><input type="checkbox" name="fresh" value="1" defaultChecked={fresh} /> New properties (7 days)</label>}
        </AutoFilterForm>
      </div>

      {projMode ? (projRows.length === 0 ? <Card><EmptyState title="No project matches" description="Leads need an area, budget, property type or a chosen project to be matched with projects. Try Every match." /></Card> : (
        <div className="space-y-3">
          {projRows.slice(0, shown).map(({ l, all }) => {
            const top = all[0]!;
            const text = `Assalam o Alaikum ${l.name.split(" ")[0]}, this project may suit you:\n*${top.p.name}*${top.p.location ? ` — ${top.p.location}` : ""}\n${range(top.p.launchPrice, top.p.priceTo)}${top.p.possession ? ` · Delivery ${top.p.possession}` : ""}${top.p.developer ? `\nBy ${top.p.developer}` : ""}\nShall I send the brochure and payment plan?`;
            return (
              <Card key={l.id} className="p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <Avatar name={l.name} className="size-10" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2"><Link href={`/crm/leads/${l.id}`} className="font-semibold text-navy-900 hover:underline">{l.name}</Link><span className="text-xs text-muted">{l.owner?.name ?? "Unassigned"} · active {formatDistanceToNowStrict(l.lastActivityAt ?? l.createdAt, { addSuffix: true })}</span></p>
                    <div className="mt-1 flex flex-wrap gap-1">{[l.propertyType, l.location, showBudget && (l.budgetMin || l.budgetMax) ? range(l.budgetMin, l.budgetMax) : null].filter(Boolean).map((c) => <span key={c as string} className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-900 ring-1 ring-violet-200">{c}</span>)}</div>
                  </div>
                  {showPhone && l.phone && <a href={`${waHref(l.phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"><MessageCircle className="size-4" /> Offer best project</a>}
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {all.slice(0, 3).map(({ p, m }) => (
                    <Link key={p.id} href={`/inventory/projects/${p.id}`} className="group flex gap-3 rounded-xl border border-line bg-surface p-2 transition hover:border-navy-900/25 hover:shadow-sm">
                      <div className="relative size-20 shrink-0 overflow-hidden rounded-lg">
                        <PropertyArt type="building" className="absolute inset-0" />
                        {p.images[0] && <SafeImg src={fileUrl(p.images[0].path, 240)} alt="" className="relative size-full object-cover" />}
                        <span className={cn("absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold shadow", m.score >= 75 ? "bg-emerald-600 text-white" : m.score >= 50 ? "bg-amber-400 text-amber-950" : "bg-white text-slate-700")}>{m.score}%</span>
                      </div>
                      <div className="min-w-0 py-0.5">
                        <p className="truncate text-sm font-semibold">{p.name}</p>
                        <p className="truncate text-xs tabular-nums">{range(p.launchPrice, p.priceTo)}</p>
                        <p className="truncate text-[11px] text-muted">{[p.location, p.possession && `Delivery ${p.possession}`, projectStage(p.status)].filter(Boolean).join(" · ")}</p>
                        <p className="mt-0.5 truncate text-[11px] text-violet-800">{m.why.slice(0, 3).join(" · ")}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              </Card>
            );
          })}
          {projRows.length > shown && <div className="text-center"><Link href={hrefWith("/crm/matches", keep, { n: String(shown + 30) })} scroll={false} className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas">Show more ({projRows.length - shown} more leads)</Link></div>}
        </div>
      )) : page.length === 0 ? (
        <Card><EmptyState title="No matches with these filters" description={leads.length ? "Try Every match, or another agent. Leads need a type, area, budget or a description to be matched." : "Open leads need a type, area, budget or a description (what the client wants) to be matched."} /></Card>
      ) : (
        <div className="space-y-3">
          {page.map(({ l, f, all }) => {
            const top = all[0]!;
            const first = l.name.split(" ")[0];
            const pub = tokens.get(top.u.id);
            const text = `Assalam o Alaikum ${first}, this ${top.u.type.toLowerCase()} may suit you:\n${top.u.title || unitLabel(top.u)}\n${fmtPKR(top.u.price)}${top.u.purpose === "rent" ? " / month" : ""}${top.u.size ? ` · ${sizeLabel(top.u.size, top.u.sizeUnit)}` : ""}${pub ? `\nPhotos and details: ${APP_URL()}/p/${pub}?a=${user.id}` : ""}`;
            const chips = [f.purpose === "rent" ? "Rent" : "Buy", f.type, l.location, f.beds ? `${f.beds} bed` : null, showBudget && (f.min || f.max) ? (f.min && f.max && f.min !== f.max ? `${fmtPKR(f.min)} – ${fmtPKR(f.max, { prefix: false })}` : fmtPKR(f.max ?? f.min)) : null].filter(Boolean) as string[];
            return (
              <Card key={l.id} className="p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <Avatar name={l.name} className="size-10" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2"><Link href={`/crm/leads/${l.id}`} className="font-semibold text-navy-900 hover:underline">{l.name}</Link>
                      <span className="text-xs text-muted">{l.owner?.name ?? "Unassigned"} · active {formatDistanceToNowStrict(l.lastActivityAt ?? l.createdAt, { addSuffix: true })}</span></p>
                    <div className="mt-1 flex flex-wrap gap-1">{chips.map((c) => <span key={c} className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-900 ring-1 ring-violet-200">{c}</span>)}</div>
                  </div>
                  <div className="flex w-full items-center gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
                    {showPhone && l.phone && <a href={`${waHref(l.phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"><MessageCircle className="size-4" /> Offer best match</a>}
                    <Link href={`/crm/leads/${l.id}?tab=units`} className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas"><Sparkles className="size-4 text-violet-600" /> All {all.length}</Link>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {all.slice(0, 3).map((m) => (
                    <Link key={m.u.id} href={`/inventory/units/${m.u.id}`} className="group flex gap-3 rounded-xl border border-line bg-surface p-2 transition hover:border-navy-900/25 hover:shadow-sm">
                      <div className="relative size-20 shrink-0 overflow-hidden rounded-lg">
                        <PropertyArt type={m.u.type} className="absolute inset-0" />
                        {m.u.images[0] && <SafeImg src={fileUrl(m.u.images[0].path, 240)} alt="" className="relative size-full object-cover" />}
                        <span className={cn("absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold shadow", m.score >= 75 ? "bg-emerald-600 text-white" : m.score >= 50 ? "bg-amber-400 text-amber-950" : "bg-white text-slate-700")}>{m.score}%</span>
                      </div>
                      <div className="min-w-0 py-0.5">
                        <p className="text-sm font-semibold tabular-nums">{fmtPKR(m.u.price)}{m.u.purpose === "rent" && <span className="text-xs font-normal text-muted"> /mo</span>}</p>
                        <p className="truncate text-xs font-medium">{m.u.title || unitLabel(m.u)}</p>
                        <p className="truncate text-[11px] text-muted">{[m.u.bedrooms && `${m.u.bedrooms} bed`, m.u.size && sizeLabel(m.u.size, m.u.sizeUnit), m.u.area || m.u.project?.location].filter(Boolean).join(" · ")}</p>
                        <p className="mt-0.5 truncate text-[11px] text-violet-800">{m.why.filter((w) => w !== "Updated recently").slice(0, 2).join(" · ")}{m.budgetNote && showBudget && m.budgetNote.tone === "warn" ? ` · ${m.budgetNote.text}` : ""}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              </Card>
            );
          })}
          {rows.length > page.length && (
            <div className="text-center"><Link href={hrefWith("/crm/matches", keep, { n: String(shown + 30) })} scroll={false} className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas">Show more ({rows.length - page.length} more leads)</Link></div>
          )}
        </div>
      )}
    </>
  );
}
