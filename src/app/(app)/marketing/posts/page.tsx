import { Megaphone, Trash2, Trophy } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fileUrl } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar, Badge, Card, Drawer, EmptyState, Field, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { SafeImg } from "@/components/safe-img";
import { PostActions } from "@/components/marketing/share-actions";
import { createPost, deletePost, endPost } from "../actions";

export const metadata = { title: "Post reminders · Marketing" };
const ago = (d: Date) => { const m = Math.round((Date.now() - +d) / 60_000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
const PLATFORMS = [["facebook", "Facebook"], ["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"], ["linkedin", "LinkedIn"], ["other", "Other"]] as const;

/**
 * Marketing → Post reminders. The marketing team pastes the link of a new post; everyone gets a pop-up and a
 * notification asking to like / share it. Everyone sees the posts here; the marketing team also sees who engaged.
 */
export default async function PostsPage({ searchParams }: { searchParams: Promise<{ stats?: string; open?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const canPost = can(user, "marketing.posts", "create"), canStats = can(user, "marketing.posts", "view"), canDel = can(user, "marketing.posts", "delete");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [posts, people] = await Promise.all([
    db.mktPost.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true } }),
  ]);
  const ids = posts.map((p) => p.id);
  const [acks, mine, board] = await Promise.all([
    canStats && ids.length ? db.mktPostAck.groupBy({ by: ["postId"], where: { postId: { in: ids } }, _count: { seenAt: true, openedAt: true, doneAt: true } }) : [],
    ids.length ? db.mktPostAck.findMany({ where: { userId: user.id, postId: { in: ids } }, select: { postId: true, doneAt: true } }) : [],
    canStats ? db.mktPostAck.groupBy({ by: ["userId"], where: { doneAt: { gte: since } }, _count: { doneAt: true }, orderBy: { _count: { doneAt: "desc" } }, take: 10 }) : [],
  ]);
  const name = new Map(people.map((p) => [p.id, p.name]));
  const now = Date.now();
  const statsPost = sp.stats && canStats ? posts.find((p) => p.id === sp.stats) : null;
  const statsRows = statsPost ? await db.mktPostAck.findMany({ where: { postId: statsPost.id } }) : [];

  return (
    <>
      <PageHeader eyebrow="Marketing" title="Post reminders" description="New posts from our pages. Open them, like, comment and share — every share brings more leads." />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {!posts.length && <Card><EmptyState title="No posts yet" description={canPost ? "Paste the link of your next post and everyone gets a reminder to like and share it." : "When the marketing team posts something, it shows here and as a pop-up."} /></Card>}
          {posts.map((p) => {
            const a = acks.find((x) => x.postId === p.id)?._count;
            const live = p.until && +p.until > now;
            const done = !!mine.find((m) => m.postId === p.id)?.doneAt;
            return (
              <Card key={p.id} className={`overflow-hidden ${sp.open === p.id ? "ring-2 ring-pink-500" : ""}`}>
                <div className="flex gap-4 p-4">
                  {p.image ? <SafeImg src={fileUrl(p.image, 400)} alt="" className="size-20 shrink-0 rounded-lg bg-canvas object-cover sm:size-24" /> : <span className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-pink-500 to-rose-700 text-white sm:size-24"><Megaphone className="size-7" /></span>}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <Badge tone={live ? "green" : "neutral"}>{live ? "Live" : "Ended"}</Badge>
                      <span>{PLATFORMS.find(([k]) => k === p.platform)?.[1] ?? p.platform} · {ago(p.createdAt)}{p.createdById && name.get(p.createdById) ? ` · ${name.get(p.createdById)}` : ""}</span>
                    </div>
                    <p className="mt-1 font-semibold leading-snug">{p.title}</p>
                    {p.note && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{p.note}</p>}
                    <div className="mt-2.5"><PostActions id={p.id} url={p.url} title={p.title} done={done} /></div>
                  </div>
                </div>
                {canStats && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-canvas/40 px-4 py-2 text-xs">
                    <span><b className="tabular-nums">{a?.seenAt ?? 0}</b> saw it</span>
                    <span><b className="tabular-nums">{a?.openedAt ?? 0}</b> opened</span>
                    <span className="text-emerald-700"><b className="tabular-nums">{a?.doneAt ?? 0}</b> liked / shared</span>
                    <span className="text-muted">of {people.length}</span>
                    <span className="flex-1" />
                    <Link href={`?stats=${p.id}`} scroll={false} className="font-medium text-navy-900 hover:underline">Who →</Link>
                    {canPost && live && <form action={endPost}><input type="hidden" name="id" value={p.id} /><button className="text-muted hover:text-ink">End pop-up</button></form>}
                    {canDel && <form action={deletePost}><input type="hidden" name="id" value={p.id} /><ConfirmButton message="Delete this post reminder?" title="Delete" className="rounded p-1 text-muted hover:text-red-600"><Trash2 className="size-3.5" /></ConfirmButton></form>}
                  </div>
                )}
              </Card>
            );
          })}
        </div>

        <div className="space-y-4">
          {canPost && (
            <Card className="p-5">
              <p className="mb-3 flex items-center gap-2 font-semibold"><Megaphone className="size-4 text-pink-600" /> We just posted</p>
              <ActionForm action={createPost} className="space-y-3">
                <Field label="Link of the post"><input name="url" required placeholder="https://facebook.com/…" className="input" /></Field>
                <Field label="Title" hint="What people see in the pop-up"><input name="title" placeholder="New: Skyline Heights 3-bed launch offer" className="input" /></Field>
                <Field label="Message (optional)"><textarea name="note" rows={2} placeholder="Like + share in your groups and status please 🙏" className="input h-auto py-2" /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Platform"><select name="platform" className="input"><option value="">Detect from link</option>{PLATFORMS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                  <Field label="Pop-up for"><select name="days" defaultValue="3" className="input"><option value="1">1 day</option><option value="3">3 days</option><option value="7">1 week</option></select></Field>
                </div>
                <Field label="Picture (optional)"><input type="file" name="image" accept="image/*" className="input py-1.5" /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" value="off" className="accent-navy-900" /> Pop-up only, no notification / push</label>
                <SubmitButton className="w-full">Send to everyone</SubmitButton>
              </ActionForm>
            </Card>
          )}
          {canStats && (
            <Card className="p-5">
              <p className="mb-3 flex items-center gap-2 font-semibold"><Trophy className="size-4 text-amber-500" /> Top sharers <span className="font-normal text-muted">· 30 days</span></p>
              {!board.length ? <p className="text-sm text-muted">Nobody has marked a post as shared yet.</p> : (
                <ol className="space-y-2 text-sm">
                  {board.map((b, i) => (
                    <li key={b.userId} className="flex items-center gap-2.5">
                      <span className={`w-5 text-center text-xs font-bold ${i < 3 ? "text-amber-600" : "text-muted"}`}>{i + 1}</span>
                      <Avatar name={name.get(b.userId) ?? "?"} className="size-7" />
                      <span className="min-w-0 flex-1 truncate">{name.get(b.userId) ?? "Former user"}</span>
                      <span className="font-semibold tabular-nums">{b._count.doneAt}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}
        </div>
      </div>

      {statsPost && (
        <Drawer title="Who engaged" closeHref="/marketing/posts">
          <p className="mb-4 text-sm font-medium">{statsPost.title}</p>
          {(["done", "open", "seen", "none"] as const).map((k) => {
            const list = people.filter((p) => {
              const r = statsRows.find((x) => x.userId === p.id);
              return k === "done" ? r?.doneAt : k === "open" ? r && !r.doneAt && r.openedAt : k === "seen" ? r && !r.doneAt && !r.openedAt && r.seenAt : !r?.seenAt;
            });
            const label = { done: "Liked / shared", open: "Opened, not marked done", seen: "Saw the pop-up only", none: "Not seen yet" }[k];
            return (
              <details key={k} open={k !== "none"} className="mb-3 rounded-xl border border-line">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{label} <span className="text-muted">({list.length})</span></summary>
                <div className="flex flex-wrap gap-1.5 px-3 pb-3">{list.map((p) => <span key={p.id} className="rounded-full bg-canvas px-2.5 py-1 text-xs">{p.name}</span>)}{!list.length && <span className="text-xs text-muted">Nobody</span>}</div>
              </details>
            );
          })}
        </Drawer>
      )}
    </>
  );
}
