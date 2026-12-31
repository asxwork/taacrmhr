import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { aiOn, aiSearch, understand } from "@/lib/ai-matcher";
import { descriptionOf } from "@/lib/lead-matches";
import { fmtPKR } from "@/lib/crm-shared";
import { sizeLabel } from "@/lib/inventory-shared";
import { unitLabel } from "@/lib/inventory";
import { unitToken } from "@/lib/unit-public";
import { APP_URL } from "@/lib/notify";
import { fileUrl } from "@/lib/files";
import { audit } from "@/lib/audit";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { SafeImg } from "@/components/safe-img";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/utils";

export const metadata = { title: "Find with AI" };

type SP = { q?: string; lead?: string };

export default async function FindWithAi({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.matches");
  const off = await disabledFeatures();
  if (off.has("crm-ai-matcher")) redirect("/crm/matches");
  const sp = await searchParams;
  // Start from a lead's own request when opened from a lead (only a lead this person may see).
  const lead = sp.lead ? await db.lead.findFirst({ where: { AND: [(await scopeWhere(user, "crm.leads")) ?? { id: "-" }, { id: sp.lead }] }, select: { id: true, name: true, phone: true, notes: true, sourceInfo: true, location: true, propertyType: true, budgetMax: true, interest: true } }) : null;
  const text = (sp.q ?? (lead ? [descriptionOf({ ...lead, budgetMin: null, projectId: null }), lead.propertyType, lead.location, lead.budgetMax ? `budget ${lead.budgetMax}` : ""].filter(Boolean).join(" ") : "")).trim().slice(0, 2000);

  const got = text ? await understand(text) : null;
  const res = got ? await aiSearch(user, got.want, text) : null;
  if (got) await audit(user.id, "view", "aiMatcher", lead?.id ?? null, `Find with AI: ${text.slice(0, 120)}`).catch(() => {});
  const all = res ? [...res.exact, ...res.similar] : [];
  const tokens = off.has("inv-share") ? new Map<string, string | null>() : new Map(await Promise.all(all.slice(0, 12).map(async (x) => [x.u.id, await unitToken(x.u.id, "public")] as const)));
  const link = (id: string) => (tokens.get(id) ? `${APP_URL()}/p/${tokens.get(id)}?a=${user.id}` : "");
  const shortlist = res ? [`Assalam o Alaikum${lead ? ` ${lead.name.split(" ")[0]}` : ""}, here are some options for you:`, ...res.exact.slice(0, 5).map((x, i) => `${i + 1}. ${x.u.title || unitLabel(x.u)} — ${fmtPKR(x.u.price)}${x.u.size ? ` · ${sizeLabel(x.u.size, x.u.sizeUnit)}` : ""}${link(x.u.id) ? `\n${link(x.u.id)}` : ""}`), ...(res.exact.length ? [] : res.similar.slice(0, 5).map((x, i) => `${i + 1}. ${x.u.title || unitLabel(x.u)} — ${fmtPKR(x.u.price)}${link(x.u.id) ? `\n${link(x.u.id)}` : ""}`)), "Shall I arrange a visit?"].join("\n") : "";
  const w = got?.want;

  const Card1 = ({ x }: { x: (typeof all)[number] }) => (
    <Card className="overflow-hidden">
      <div className="aspect-[16/9] bg-canvas">{x.u.images[0] ? <SafeImg src={fileUrl(x.u.images[0].path)} alt="" className="size-full object-cover" /> : null}</div>
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          <Link href={`/inventory/units/${x.u.id}`} className="font-medium hover:underline">{x.u.title || unitLabel(x.u)}</Link>
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", x.score >= 75 ? "bg-emerald-100 text-emerald-800" : x.score >= 50 ? "bg-sky-100 text-sky-800" : "bg-canvas text-muted")}>{x.score}</span>
        </div>
        <p className="text-sm">{fmtPKR(x.u.price)}{x.u.purpose === "rent" ? " / month" : ""}{x.u.size ? ` · ${sizeLabel(x.u.size, x.u.sizeUnit)}` : ""}{x.u.bedrooms ? ` · ${x.u.bedrooms} bed` : ""}</p>
        <p className="text-xs text-muted">{x.u.area || x.u.project?.name || x.u.address}</p>
        {!!x.why.length && <p className="mt-1 text-xs text-emerald-700">✓ {x.why.slice(0, 3).join(" · ")}</p>}
        {!!x.diffs.length && <p className="text-xs text-amber-700">≈ {x.diffs.join(" · ")}</p>}
        {link(x.u.id) && <div className="mt-2"><CopyButton text={`${x.u.title || unitLabel(x.u)} — ${fmtPKR(x.u.price)}\n${link(x.u.id)}`} label="Copy for client" /></div>}
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader title="Find with AI" description="Type or paste what the client wants, in English, Urdu or Roman Urdu. AMS finds what fits, then similar options, from the listings and projects you can see." />
      <Card className="mb-4 p-4">
        <form action="/crm/matches/find" className="flex flex-col gap-2 sm:flex-row">
          {lead && <input type="hidden" name="lead" value={lead.id} />}
          <textarea name="q" defaultValue={text} rows={2} placeholder="e.g. 10 marla ghar Bahria Town mein, 2.5 crore tak, corner ho to behtar" className="input min-h-[3rem] flex-1" />
          <button className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800"><Sparkles className="size-4" /> Find</button>
        </form>
        {lead && <p className="mt-2 text-xs text-muted">For <Link href={`/crm/leads/${lead.id}`} className="underline">{lead.name}</Link></p>}
        {!aiOn() && <p className="mt-2 text-xs text-muted">The AI isn&apos;t set up on the server, so simple rules read the request (English words work best).</p>}
      </Card>

      {w && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{got!.by === "ai" ? "AI understood:" : "Read as:"}</span>
          {[w.purpose === "rent" ? "Rent" : "Buy", w.type, w.beds ? `${w.beds} bed` : "", w.size ? `${w.size} ${w.sizeUnit}` : "", w.area, w.minPrice ? `from ${fmtPKR(w.minPrice)}` : "", w.maxPrice ? `up to ${fmtPKR(w.maxPrice)}` : "", ...w.keywords].filter(Boolean).map((c) => <span key={c} className="rounded-full bg-canvas px-2.5 py-0.5">{c}</span>)}
          {shortlist && <span className="ml-auto flex gap-2"><CopyButton text={shortlist} label="Copy shortlist" />{lead?.phone && <a href={`https://wa.me/${lead.phone.replace(/\D/g, "").replace(/^0/, "92")}?text=${encodeURIComponent(shortlist)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-emerald-600/40 px-3 text-emerald-700 hover:bg-emerald-50">Send on WhatsApp</a>}</span>}
        </div>
      )}

      {res && (!all.length && !res.projects.length ? <EmptyState title="Nothing fits yet" description="Try a wider budget or another area, or turn on alerts from the lead's Matches tab." /> : (
        <div className="space-y-6">
          {!!res.exact.length && <section><h2 className="mb-2 font-semibold">Best matches ({res.exact.length})</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{res.exact.map((x) => <Card1 key={x.u.id} x={x} />)}</div></section>}
          {!!res.similar.length && <section><h2 className="mb-2 font-semibold">Similar options ({res.similar.length})</h2><p className="mb-2 text-xs text-muted">Close to what was asked; the amber line says what&apos;s different.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{res.similar.map((x) => <Card1 key={x.u.id} x={x} />)}</div></section>}
          {!!res.projects.length && <section><h2 className="mb-2 font-semibold">Projects</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{res.projects.map(({ p, m }) => (
            <Card key={p.id} className="p-3"><Link href={`/inventory/projects/${p.id}`} className="font-medium hover:underline">{p.name}</Link><p className="text-xs text-muted">{p.location}{p.developer ? ` · ${p.developer}` : ""}</p>{p.launchPrice ? <p className="text-sm">from {fmtPKR(p.launchPrice)}</p> : null}<p className="mt-1 text-xs text-emerald-700">✓ {m.why.join(" · ")}</p></Card>
          ))}</div></section>}
        </div>
      ))}
    </>
  );
}
