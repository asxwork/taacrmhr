"use client";

import { useEffect, useState } from "react";
import { Check, Clock, Copy, ExternalLink, Megaphone, X } from "lucide-react";
import { ackPost } from "@/app/(app)/marketing/actions";
import { SafeImg } from "@/components/safe-img";

export type PopupPost = { id: string; url: string; title: string; note: string | null; image: string | null; platform: string; by: string | null };

const PLATFORM: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn", other: "our page" };
export const waShare = (title: string, url: string) => `https://wa.me/?text=${encodeURIComponent(`${title}\n${url}`)}`;

/** "We just posted": a pop-up for each new post nobody has acted on yet, asking to like / share / repost it. */
export function PostPopup({ posts }: { posts: PopupPost[] }) {
  const [list, setList] = useState(posts);
  const [copied, setCopied] = useState(false);
  const post = list[0];
  useEffect(() => { if (post) void ackPost(post.id, "seen").catch(() => {}); setCopied(false); }, [post?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!post) return null;
  const next = (what: "done" | "later") => { void ackPost(post.id, what).catch(() => {}); setList((l) => l.slice(1)); };
  const open = () => { void ackPost(post.id, "open").catch(() => {}); window.open(post.url, "_blank", "noopener"); };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-navy-950/45 p-3 sm:items-center print:hidden" role="dialog" aria-modal="true" aria-label="New post">
      <div className="anim-fade w-full max-w-md overflow-hidden rounded-2xl bg-surface shadow-2xl">
        <div className="relative bg-gradient-to-br from-pink-500 to-rose-700 px-5 pb-4 pt-5 text-white">
          <button type="button" onClick={() => next("later")} className="absolute right-3 top-3 rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white" aria-label="Later"><X className="size-4" /></button>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/85"><Megaphone className="size-4" /> We just posted on {PLATFORM[post.platform] ?? "our page"}</p>
          <h2 className="mt-1.5 text-lg font-semibold leading-snug">{post.title}</h2>
          {post.by && <p className="mt-0.5 text-xs text-white/75">Shared by {post.by}{list.length > 1 ? ` · ${list.length - 1} more after this` : ""}</p>}
        </div>
        {post.image && <SafeImg src={post.image} alt="" className="max-h-64 w-full bg-canvas object-cover" />}
        <div className="space-y-3 p-5">
          <p className="text-sm text-ink/80">{post.note || "Please take a minute: like it, leave a comment and share it on your profile, groups and WhatsApp status. Every share brings us more leads."}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={open} className="col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-navy-900 text-sm font-semibold text-white hover:bg-navy-800"><ExternalLink className="size-4" /> Open the post</button>
            <a href={waShare(post.title, post.url)} target="_blank" rel="noreferrer" onClick={() => void ackPost(post.id, "open").catch(() => {})} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 text-sm font-medium text-emerald-800 hover:bg-emerald-100">WhatsApp</a>
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(post.url).then(() => setCopied(true)); }} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium hover:bg-canvas">{copied ? <><Check className="size-4 text-emerald-600" /> Copied</> : <><Copy className="size-4" /> Copy link</>}</button>
          </div>
          <div className="flex gap-2 border-t border-line pt-3">
            <button type="button" onClick={() => next("done")} className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><Check className="size-4" /> I&apos;ve liked / shared it</button>
            <button type="button" onClick={() => next("later")} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-sm text-muted hover:bg-canvas hover:text-ink"><Clock className="size-4" /> Later</button>
          </div>
        </div>
      </div>
    </div>
  );
}
