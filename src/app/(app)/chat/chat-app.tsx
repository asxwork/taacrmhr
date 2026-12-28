"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, BarChart3, BellOff, Check, CheckCheck, CornerUpLeft, FileText, Forward, ListTodo, LogOut, Megaphone, MessagesSquare, Mic, MoreHorizontal, Paperclip, Pin,
  PinOff, Plus, RefreshCw, Search, SendHorizontal, Settings2, SmilePlus, Square, Trash2, UserPlus, Users, X,
} from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar } from "@/components/ui";
import { SafeImg } from "@/components/safe-img";
import { cn } from "@/lib/utils";
import type { MessageRow, ThreadRow } from "@/lib/chat";
import {
  addMembers, createGroup, createPoll, deleteMessage, forwardMessage, leaveGroup, manageGroup, messageToTask, pinMessage, reactMessage, searchChats, sendMessage, setChatFlag, startDirect, syncTeams, votePoll,
} from "./actions";

const REACTIONS = ["👍", "❤️", "✅", "😂", "🙏", "🔥"];
type Person = { id: string; name: string; sub: string; photo: string | null };
export type Active = {
  id: string; kind: string; title: string; photo: string | null; online: boolean; members: { id: string; name: string; admin: boolean }[];
  canManage: boolean; adminsOnly: boolean; canPost: boolean; team: boolean; muted: boolean; pinned: boolean;
} | null;
type Initial = { messages: MessageRow[]; seenAt: string | null; readers?: { name: string; at: string }[]; pinned?: { id: string; name: string; text: string } | null } | null;

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" });
const dayLabel = (iso: string) => {
  const d = new Date(iso), today = new Date(), y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};
const ago = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? time(iso) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

/** Links in a message: web addresses and AMS pages (/crm/leads/…) become clickable; @names stand out. */
function Linked({ text, mine }: { text: string; mine: boolean }) {
  const parts = text.split(/(https?:\/\/[^\s]+|\/(?:crm|hr|finance|inventory|calls|me|invoices)\/[^\s]*|@[A-Z][\w]+(?: [A-Z][\w]+)?)/g);
  return <>{parts.map((p, i) => (i % 2
    ? p.startsWith("@") ? <span key={i} className={cn("rounded px-0.5 font-semibold", mine ? "bg-white/15" : "bg-sky-100 text-sky-800")}>{p}</span>
      : <a key={i} href={p} target={p.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="break-all underline underline-offset-2">{p.startsWith("/") ? `🔗 ${cardLabel(p)}` : p}</a>
    : <Fragment key={i}>{p}</Fragment>))}</>;
}
const cardLabel = (p: string) => (p.startsWith("/crm/leads/") ? "Lead in AMS" : p.startsWith("/crm/deals/") ? "Deal in AMS" : p.startsWith("/inventory/") ? "Listing in AMS" : p.startsWith("/crm/contacts/") ? "Contact in AMS" : p);

const tomorrow11 = () => { const d = new Date(Date.now() + 86_400_000); return `${d.toISOString().slice(0, 10)}T11:00`; };

export function ChatApp({ me, threads: initialThreads, people, active, initial }: {
  me: { id: string; name: string; canGroup: boolean; canFiles: boolean; canVoice: boolean; canPolls: boolean; canTeams: boolean };
  threads: ThreadRow[]; people: Person[]; active: Active; initial: Initial;
}) {
  const router = useRouter();
  const [threads, setThreads] = useState(initialThreads);
  const [messages, setMessages] = useState<MessageRow[]>(initial?.messages ?? []);
  const [seenAt, setSeenAt] = useState(initial?.seenAt ?? null);
  const [readers, setReaders] = useState(initial?.readers ?? []);
  const [pinned, setPinned] = useState(initial?.pinned ?? null);
  const [q, setQ] = useState("");
  const [panel, setPanel] = useState<null | "new" | "group" | "add" | "manage" | "poll" | "search">(null);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [older, setOlder] = useState((initial?.messages.length ?? 0) >= 50);
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [forwardId, setForwardId] = useState<string | null>(null);
  const [taskFor, setTaskFor] = useState<string | null>(null);
  const [recording, setRecording] = useState<null | { rec: MediaRecorder; started: number }>(null);
  const [recSecs, setRecSecs] = useState(0);
  const [pollQ, setPollQ] = useState("");
  const [pollOpts, setPollOpts] = useState(["", ""]);
  const [searchQ, setSearchQ] = useState("");
  const [hits, setHits] = useState<Awaited<ReturnType<typeof searchChats>>>([]);
  const listEnd = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lastAt = useRef<string | null>(null);
  const tick = useRef(0);

  useEffect(() => { setThreads(initialThreads); }, [initialThreads]);
  useEffect(() => {
    setMessages(initial?.messages ?? []); setSeenAt(initial?.seenAt ?? null); setReaders(initial?.readers ?? []); setPinned(initial?.pinned ?? null);
    setOlder((initial?.messages.length ?? 0) >= 50); setDraft(""); setFile(null); setError(null); setReplyTo(null); setMenu(null);
  }, [active?.id, initial]);
  useEffect(() => { lastAt.current = new Date().toISOString(); }, [active?.id]);
  useEffect(() => { listEnd.current?.scrollIntoView({ block: "end" }); }, [messages.length, active?.id]);
  useEffect(() => { if (!recording) return; const t = setInterval(() => setRecSecs(Math.round((Date.now() - recording.started) / 1000)), 500); return () => clearInterval(t); }, [recording]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 3500); return () => clearTimeout(t); }, [notice]);

  // New messages every 3 s while the page is visible; the conversation list (and reactions, votes, pins) every 9 s.
  const poll = useCallback(async (full = false) => {
    if (document.hidden) return;
    const withList = tick.current++ % 3 === 0 || !active || full;
    const since = withList ? null : lastAt.current;
    lastAt.current = new Date().toISOString();
    const qs = new URLSearchParams({ list: withList ? "1" : "0", ...(active ? { thread: active.id } : {}), ...(active && since ? { after: since } : {}) });
    try {
      const r = await fetch(`/api/chat?${qs}`, { cache: "no-store" });
      if (!r.ok) return;
      const j = await r.json() as { threads: ThreadRow[] | null; messages?: MessageRow[]; seenAt?: string | null; readers?: { name: string; at: string }[]; pinned?: Initial extends null ? never : { id: string; name: string; text: string } | null };
      if (j.threads) setThreads(j.threads.map((t) => (t.id === active?.id ? { ...t, unread: 0 } : t)));
      if (j.messages?.length) setMessages((cur) => { const map = new Map(cur.map((m) => [m.id, m])); for (const m of j.messages!) map.set(m.id, m); return [...map.values()].sort((a, b) => a.at.localeCompare(b.at)); });
      if (j.seenAt !== undefined) setSeenAt(j.seenAt);
      if (j.readers) setReaders(j.readers);
      if (j.pinned !== undefined) setPinned(j.pinned);
    } catch { /* offline: try again next time */ }
  }, [active]);
  useEffect(() => { const t = setInterval(poll, 3000); const v = () => !document.hidden && poll(); document.addEventListener("visibilitychange", v); return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); }; }, [poll]);

  async function send(voice?: Blob) {
    if (!active || sending || (!voice && !draft.trim() && !file)) return;
    setSending(true); setError(null);
    const fd = new FormData();
    fd.set("threadId", active.id); fd.set("body", voice ? "" : draft);
    if (replyTo) fd.set("replyToId", replyTo.id);
    if (voice) fd.set("voice", new File([voice], "voice.webm", { type: voice.type || "audio/webm" }));
    else if (file) fd.set("file", file);
    const res = await sendMessage(fd);
    setSending(false);
    if (res.error) { setError(res.error); return; }
    if (!voice) { setDraft(""); setFile(null); if (fileInput.current) fileInput.current.value = ""; }
    setReplyTo(null);
    await poll();
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); const blob = new Blob(chunks, { type: rec.mimeType }); if ((rec as MediaRecorder & { cancelled?: boolean }).cancelled || blob.size < 1500) return; void send(blob); };
      rec.start(); setRecSecs(0); setRecording({ rec, started: Date.now() });
    } catch { setError("Allow the microphone to record a voice note."); }
  }
  function stopRecording(cancel = false) {
    if (!recording) return;
    if (cancel) (recording.rec as MediaRecorder & { cancelled?: boolean }).cancelled = true;
    recording.rec.stop(); setRecording(null);
  }

  async function loadOlder() {
    if (!active || !messages.length) return;
    const h = scroller.current?.scrollHeight ?? 0;
    const r = await fetch(`/api/chat?list=0&thread=${active.id}&before=${encodeURIComponent(messages[0]!.at)}`, { cache: "no-store" });
    const j = await r.json() as { messages: MessageRow[] };
    setOlder(j.messages.length >= 50);
    setMessages((cur) => [...j.messages, ...cur]);
    requestAnimationFrame(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight - h; });
  }

  const jump = (id: string) => { const el = document.getElementById(`m-${id}`); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("ring-2", "ring-amber-300"); setTimeout(() => el.classList.remove("ring-2", "ring-amber-300"), 1600); } };

  // @mention suggestions while typing "@Na…" in a group.
  const mentionQ = active?.kind === "group" ? /(?:^|\s)@(\w*)$/.exec(draft)?.[1] : undefined;
  const mentionList = mentionQ !== undefined ? (active?.members ?? []).filter((m) => m.id !== me.id && m.name.toLowerCase().startsWith(mentionQ.toLowerCase())).slice(0, 5) : [];
  const pickMention = (name: string) => { setDraft((d) => d.replace(/@(\w*)$/, `@${name} `)); box.current?.focus(); };

  const shownThreads = threads.filter((t) => !q || t.title.toLowerCase().includes(q.toLowerCase()));
  const lastMine = useMemo(() => [...messages].reverse().find((m) => m.userId === me.id && !m.deleted), [messages, me.id]);
  const other = (name: string) => people.find((p) => p.name === name);

  const threadIcon = (t: { kind: string; photo: string | null; title: string; channel?: boolean; team?: boolean; online?: boolean }, size: string) => (
    <span className={cn("relative shrink-0", size)}>
      {t.kind === "group" ? (t.photo ? <SafeImg src={t.photo} alt="" className={cn("rounded-full object-cover", size)} />
        : <span className={cn("flex items-center justify-center rounded-full", size, t.channel ? "bg-amber-100 text-amber-700" : t.team ? "bg-sky-100 text-sky-700" : "bg-violet-100 text-violet-700")}>{t.channel ? <Megaphone className="size-1/2" /> : <Users className="size-1/2" />}</span>)
        : t.photo ? <SafeImg src={t.photo} alt="" className={cn("rounded-full object-cover", size)} /> : <Avatar name={t.title} className={cn(size, "text-xs")} />}
      {t.kind === "direct" && t.online && <span className="absolute bottom-0 right-0 size-3 rounded-full border-2 border-surface bg-emerald-500" title="Online now" />}
    </span>
  );

  const list = (
    <div className={cn("flex min-h-0 flex-col border-line md:w-80 md:shrink-0 md:border-r", active ? "hidden md:flex" : "flex flex-1")}>
      <div className="flex items-center gap-1.5 border-b border-line p-3">
        <h1 className="flex-1 font-display text-xl font-semibold">Messages</h1>
        <button type="button" onClick={() => setPanel(panel === "search" ? null : "search")} className="rounded-lg p-2 text-muted hover:bg-canvas hover:text-ink" title="Search all messages" aria-label="Search all messages"><Search className="size-4" /></button>
        {me.canTeams && <button type="button" onClick={async () => { const r = await syncTeams(); setNotice(r.message ?? r.error ?? null); router.refresh(); }} className="rounded-lg p-2 text-muted hover:bg-canvas hover:text-ink" title="Set up / refresh team groups from HR" aria-label="Team groups"><RefreshCw className="size-4" /></button>}
        <button type="button" onClick={() => setPanel(panel === "new" ? null : "new")} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800"><Plus className="size-4" /> New</button>
      </div>
      <div className="relative border-b border-line p-2">
        <Search className="pointer-events-none absolute left-5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" className="input h-9 pl-9" aria-label="Search chats" />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shownThreads.length === 0 && <li className="px-6 py-12 text-center text-sm text-muted">{threads.length ? "No chat matches." : "No chats yet. Press New to message a colleague."}</li>}
        {shownThreads.map((t) => (
          <li key={t.id}>
            <Link href={`/chat?t=${t.id}`} scroll={false} className={cn("flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-canvas", t.id === active?.id && "bg-navy-900/[0.06]")}>
              {threadIcon(t, "size-10")}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-1.5"><span className={cn("min-w-0 flex-1 truncate text-sm", t.unread && !t.muted ? "font-semibold" : "font-medium")}>{t.title}</span>{t.pinned && <Pin className="size-3 shrink-0 text-muted" aria-label="Pinned" />}{t.muted && <BellOff className="size-3 shrink-0 text-muted" aria-label="Muted" />}<span className="shrink-0 text-[11px] text-muted" suppressHydrationWarning>{ago(t.lastAt)}</span></span>
                <span className="flex items-center gap-2"><span className={cn("min-w-0 flex-1 truncate text-xs", t.unread && !t.muted ? "text-ink" : "text-muted")}>{t.last}</span>{t.unread > 0 && <span className={cn("flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white", t.muted ? "bg-slate-400" : "bg-emerald-500")}>{t.unread}</span>}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  const closeBtn = <button type="button" onClick={() => setPanel(null)} className="rounded-md p-1.5 text-muted hover:bg-canvas" aria-label="Close"><X className="size-4" /></button>;

  const picker = (mode: "new" | "group" | "add") => {
    const existing = new Set(active?.members.map((m) => m.id));
    const choices = people.filter((p) => mode !== "add" || !existing.has(p.id));
    const rows = (input: boolean) => (
      <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {choices.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).map((p) => (
          <li key={p.id}>
            {input ? (
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-canvas"><input type="checkbox" name="members" value={p.id} className="size-4 accent-navy-900" />{p.photo ? <SafeImg src={p.photo} alt="" className="size-8 rounded-full object-cover" /> : <Avatar name={p.name} className="size-8 text-[10px]" />}<span className="min-w-0"><span className="block truncate text-sm">{p.name}</span><span className="block truncate text-xs text-muted">{p.sub}</span></span></label>
            ) : (
              <form action={startDirect}><input type="hidden" name="userId" value={p.id} /><button className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-canvas">{p.photo ? <SafeImg src={p.photo} alt="" className="size-8 rounded-full object-cover" /> : <Avatar name={p.name} className="size-8 text-[10px]" />}<span className="min-w-0"><span className="block truncate text-sm">{p.name}</span><span className="block truncate text-xs text-muted">{p.sub}</span></span></button></form>
            )}
          </li>
        ))}
      </ul>
    );
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        <div className="mb-3 flex items-center gap-2"><h2 className="flex-1 font-medium">{mode === "new" ? "New chat" : mode === "group" ? "New group" : `Add people to ${active?.title}`}</h2>{closeBtn}</div>
        {mode === "new" && me.canGroup && <button type="button" onClick={() => setPanel("group")} className="mb-3 flex items-center gap-3 rounded-lg border border-dashed border-line px-3 py-2.5 text-sm font-medium text-navy-900 hover:bg-canvas"><Users className="size-4" /> New group or announcement channel</button>}
        <div className="relative mb-3"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" className="input h-9 pl-9" autoFocus /></div>
        {mode === "new" ? rows(false) : (
          <ActionForm action={mode === "group" ? createGroup : addMembers} onSuccess={() => { setPanel(null); router.refresh(); }} className="space-y-3">
            {mode === "group" ? <>
              <input name="name" required maxLength={60} placeholder="Group name, e.g. Skyline sales team" className="input" />
              <label className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm"><input type="checkbox" name="adminsOnly" className="mt-0.5 size-4 accent-amber-600" /><span><b>Announcement channel</b>: only admins post, everyone else reads.</span></label>
            </> : <input type="hidden" name="threadId" value={active?.id} />}
            {rows(true)}
            <SubmitButton>{mode === "group" ? "Create group" : "Add"}</SubmitButton>
          </ActionForm>
        )}
      </div>
    );
  };

  const managePanel = active && (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
      <div className="mb-3 flex items-center gap-2"><h2 className="flex-1 font-medium">Group settings</h2>{closeBtn}</div>
      {active.canManage ? (
        <ActionForm action={manageGroup} onSuccess={() => { setPanel(null); router.refresh(); }} className="space-y-3">
          <input type="hidden" name="threadId" value={active.id} />
          <label className="block text-sm font-medium">Name<input name="name" defaultValue={active.title} maxLength={60} className="input mt-1" /></label>
          <label className="block text-sm font-medium">Group picture<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full text-sm" /></label>
          <label className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm"><input type="checkbox" name="adminsOnly" defaultChecked={active.adminsOnly} className="mt-0.5 size-4 accent-amber-600" /><span><b>Announcement channel</b>: only admins post.</span></label>
          <SubmitButton>Save</SubmitButton>
        </ActionForm>
      ) : <p className="rounded-lg bg-canvas px-3 py-2 text-sm text-muted">Only group admins can change the name, picture and who can post.</p>}
      {active.team && <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">Team group: AMS adds joiners and takes out leavers every day, following HR.</p>}
      <h3 className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-muted">{active.members.length} people</h3>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {active.members.map((m) => (
          <li key={m.id} className="flex items-center gap-2 px-3 py-2 text-sm">
            <Avatar name={m.name} className="size-7 text-[10px]" />
            <span className="min-w-0 flex-1 truncate">{m.id === me.id ? "You" : m.name}{m.admin && <span className="ml-1.5 rounded bg-navy-900/10 px-1.5 py-0.5 text-[10px] font-semibold text-navy-900">Admin</span>}</span>
            {active.canManage && m.id !== me.id && <>
              <ActionForm action={manageGroup} onSuccess={() => router.refresh()}><input type="hidden" name="threadId" value={active.id} /><input type="hidden" name="op" value="admin" /><input type="hidden" name="userId" value={m.id} /><button className="rounded px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-ink">{m.admin ? "Remove admin" : "Make admin"}</button></ActionForm>
              <ActionForm action={manageGroup} onSuccess={() => router.refresh()}><input type="hidden" name="threadId" value={active.id} /><input type="hidden" name="op" value="remove" /><input type="hidden" name="userId" value={m.id} /><button className="rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50" onClick={(e) => { if (!confirm(`Remove ${m.name}?`)) e.preventDefault(); }}>Remove</button></ActionForm>
            </>}
          </li>
        ))}
      </ul>
    </div>
  );

  const pollPanel = active && (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
      <div className="mb-3 flex items-center gap-2"><h2 className="flex-1 font-medium">New poll</h2>{closeBtn}</div>
      <input value={pollQ} onChange={(e) => setPollQ(e.target.value)} placeholder="Question, e.g. Team lunch on Friday?" className="input mb-3" autoFocus maxLength={200} />
      {pollOpts.map((o, i) => <input key={i} value={o} onChange={(e) => setPollOpts((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Answer ${i + 1}`} className="input mb-2" maxLength={80} />)}
      {pollOpts.length < 6 && <button type="button" onClick={() => setPollOpts((c) => [...c, ""])} className="mb-3 self-start text-sm text-navy-900 hover:underline">+ Add answer</button>}
      <button type="button" onClick={async () => { const r = await createPoll(active.id, pollQ, pollOpts); if (r.error) { setError(r.error); return; } setPollQ(""); setPollOpts(["", ""]); setPanel(null); await poll(); }} className="btn-primary self-start">Send poll</button>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );

  const searchPanel = (
    <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto p-4", !active && "fixed inset-0 z-30 bg-surface md:static")}>
      <div className="mb-3 flex items-center gap-2"><h2 className="flex-1 font-medium">Search all messages</h2>{closeBtn}</div>
      <form onSubmit={async (e) => { e.preventDefault(); setHits(await searchChats(searchQ)); }} className="relative mb-3"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="A word, a name, a plot number… then Enter" className="input h-10 pl-9" autoFocus /></form>
      <ul className="divide-y divide-line">
        {hits.map((h, i) => <li key={i}><Link href={`/chat?t=${h.threadId}`} onClick={() => setPanel(null)} className="block px-1 py-2.5 hover:bg-canvas"><span className="flex justify-between text-xs text-muted"><b className="text-ink">{h.chat}</b><span suppressHydrationWarning>{ago(h.at)}</span></span><span className="line-clamp-2 text-sm">{h.name.split(" ")[0]}: {h.body}</span></Link></li>)}
        {searchQ.length >= 2 && !hits.length && <li className="py-6 text-center text-sm text-muted">Press Enter to search.</li>}
      </ul>
    </div>
  );

  const groupSeen = active?.kind === "group" && lastMine ? readers.filter((r) => r.at >= lastMine.at).map((r) => r.name.split(" ")[0]) : [];

  const bubble = (m: MessageRow, mine: boolean, grouped: boolean) => (
    <div id={`m-${m.id}`} className={cn("relative max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-xs transition sm:max-w-[70%]", mine ? "rounded-br-md bg-navy-900 text-white" : "rounded-bl-md bg-surface text-ink", m.deleted && "italic opacity-70")}>
      {!mine && active?.kind === "group" && !grouped && <p className="mb-0.5 text-xs font-semibold text-violet-700">{m.name}</p>}
      {m.fwd && !m.deleted && <p className={cn("mb-0.5 flex items-center gap-1 text-[11px] italic", mine ? "text-white/60" : "text-muted")}><Forward className="size-3" /> Forwarded from {m.fwd}</p>}
      {m.reply && !m.deleted && <button type="button" onClick={() => jump(m.reply!.id)} className={cn("mb-1 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-xs", mine ? "border-white/50 bg-white/10" : "border-violet-400 bg-canvas")}><b className="block">{m.reply.name}</b><span className="line-clamp-2 opacity-80">{m.reply.text}</span></button>}
      {m.deleted ? "Message deleted" : <>
        {m.file && (m.audio ? <audio controls src={m.file} className="mb-1 h-10 max-w-60" preload="none" />
          : m.image ? <a href={m.file} target="_blank" rel="noopener noreferrer" className="mb-1 block"><SafeImg src={m.file} alt={m.fileName ?? ""} className="max-h-72 rounded-lg object-cover" /></a>
          : <a href={m.file} target="_blank" rel="noopener noreferrer" className={cn("mb-1 flex items-center gap-2 rounded-lg px-2.5 py-2", mine ? "bg-white/10" : "bg-canvas")}><FileText className="size-5 shrink-0" /><span className="min-w-0 truncate underline-offset-2 hover:underline">{m.fileName ?? "File"}</span></a>)}
        {m.poll ? (
          <div className="min-w-56">
            <p className="mb-2 flex items-center gap-1.5 font-semibold"><BarChart3 className="size-4" /> {m.poll.q}</p>
            {m.poll.options.map((o, i) => { const pct = m.poll!.total ? Math.round((o.n / m.poll!.total) * 100) : 0; return (
              <button key={i} type="button" onClick={async () => { await votePoll(m.id, i); await poll(true); }} className={cn("relative mb-1.5 block w-full overflow-hidden rounded-lg border px-2.5 py-1.5 text-left text-sm", mine ? "border-white/20" : "border-line", m.poll!.mine === i && (mine ? "border-white" : "border-navy-900"))}>
                <span className={cn("absolute inset-y-0 left-0", mine ? "bg-white/15" : "bg-navy-900/10")} style={{ width: `${pct}%` }} />
                <span className="relative flex justify-between gap-2"><span>{m.poll!.mine === i && "✓ "}{o.text}</span><span className="opacity-70">{o.n}</span></span>
              </button>); })}
            <p className={cn("text-[11px]", mine ? "text-white/60" : "text-muted")}>{m.poll.total} vote{m.poll.total === 1 ? "" : "s"} · tap to vote</p>
          </div>
        ) : m.body && <p className="whitespace-pre-wrap break-words"><Linked text={m.body} mine={mine} /></p>}
      </>}
      <p className={cn("mt-0.5 flex items-center justify-end gap-1 text-[10px]", mine ? "text-white/60" : "text-muted")} suppressHydrationWarning>
        {m.pinned && <Pin className="size-3" aria-label="Pinned" />}{m.edited && "edited · "}{time(m.at)}
        {mine && !m.deleted && m.id === lastMine?.id && active?.kind === "direct" && (seenAt && seenAt >= m.at ? <CheckCheck className="size-3.5 text-emerald-300" aria-label="Seen" /> : <Check className="size-3.5" aria-label="Sent" />)}
      </p>
      {m.reactions.length > 0 && <div className={cn("absolute -bottom-3 flex gap-0.5", mine ? "right-2" : "left-2")}>{m.reactions.map((r) => <button key={r.emoji} type="button" title={r.who} onClick={async () => { await reactMessage(m.id, r.emoji); await poll(true); }} className={cn("rounded-full border bg-surface px-1.5 text-xs text-ink shadow-xs", r.mine ? "border-sky-400" : "border-line")}>{r.emoji}{r.n > 1 && <span className="ml-0.5 text-[10px]">{r.n}</span>}</button>)}</div>}
    </div>
  );

  const actionsMenu = (m: MessageRow, mine: boolean) => menu === m.id && (
    <div className={cn("absolute z-20 top-full mt-1 w-56 rounded-xl border border-line bg-surface p-1 text-sm text-ink shadow-lg", mine ? "right-0" : "left-0")} onMouseLeave={() => setMenu(null)}>
      <div className="flex justify-between border-b border-line px-1 pb-1">{REACTIONS.map((e) => <button key={e} type="button" onClick={async () => { setMenu(null); await reactMessage(m.id, e); await poll(true); }} className="rounded p-1 text-lg hover:bg-canvas">{e}</button>)}</div>
      {active?.canPost && <button type="button" onClick={() => { setReplyTo(m); setMenu(null); box.current?.focus(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-canvas"><CornerUpLeft className="size-4" /> Reply</button>}
      <button type="button" onClick={() => { setForwardId(m.id); setMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-canvas"><Forward className="size-4" /> Forward</button>
      <button type="button" onClick={() => { setTaskFor(m.id); setMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-canvas"><ListTodo className="size-4" /> Make it a task</button>
      {(active?.kind === "direct" || active?.canManage) && <button type="button" onClick={async () => { setMenu(null); const r = await pinMessage(m.id); if (r.error) setNotice(r.error); await poll(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-canvas">{m.pinned ? <><PinOff className="size-4" /> Unpin</> : <><Pin className="size-4" /> Pin at the top</>}</button>}
      {m.body && <button type="button" onClick={() => { void navigator.clipboard.writeText(m.body); setMenu(null); setNotice("Copied."); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-canvas"><FileText className="size-4" /> Copy text</button>}
      {mine && <button type="button" onClick={async () => { setMenu(null); if (confirm("Delete this message for everyone?")) { await deleteMessage(m.id); await poll(true); } }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-red-600 hover:bg-red-50"><Trash2 className="size-4" /> Delete</button>}
    </div>
  );

  const conversation = active ? (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <Link href="/chat" className="rounded-md p-1.5 text-muted hover:bg-canvas md:hidden" aria-label="Back to chats"><ArrowLeft className="size-5" /></Link>
        {threadIcon({ kind: active.kind, photo: active.photo ?? other(active.title)?.photo ?? null, title: active.title, channel: active.adminsOnly, team: active.team, online: active.online }, "size-9")}
        <button type="button" onClick={() => active.kind === "group" && setPanel(panel === "manage" ? null : "manage")} className="min-w-0 flex-1 text-left">
          <p className="truncate font-medium">{active.title}{active.adminsOnly && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Announcements</span>}</p>
          <p className="truncate text-xs text-muted">{active.kind === "group" ? `${active.members.length} people · ${active.members.slice(0, 6).map((m) => (m.id === me.id ? "You" : m.name.split(" ")[0])).join(", ")}` : active.online ? <span className="text-emerald-600">Online now</span> : other(active.title)?.sub}</p>
        </button>
        <button type="button" onClick={async () => { await setChatFlag(active.id, "pinned"); router.refresh(); }} className={cn("rounded-md p-2 hover:bg-canvas", active.pinned ? "text-navy-900" : "text-muted")} title={active.pinned ? "Unpin chat" : "Pin chat to the top"} aria-label="Pin chat"><Pin className="size-4" /></button>
        <button type="button" onClick={async () => { await setChatFlag(active.id, "muted"); router.refresh(); }} className={cn("rounded-md p-2 hover:bg-canvas", active.muted ? "text-amber-600" : "text-muted")} title={active.muted ? "Unmute (you still get @mentions)" : "Mute: no badge (you still get @mentions)"} aria-label="Mute chat"><BellOff className="size-4" /></button>
        {active.kind === "group" && <>
          {active.canManage && <button type="button" onClick={() => setPanel("add")} className="rounded-md p-2 text-muted hover:bg-canvas hover:text-ink" title="Add people" aria-label="Add people"><UserPlus className="size-4" /></button>}
          <button type="button" onClick={() => setPanel(panel === "manage" ? null : "manage")} className="rounded-md p-2 text-muted hover:bg-canvas hover:text-ink" title="Group settings and people" aria-label="Group settings"><Settings2 className="size-4" /></button>
          {!active.team && <form action={leaveGroup}><input type="hidden" name="threadId" value={active.id} /><button className="rounded-md p-2 text-muted hover:bg-red-50 hover:text-red-600" title="Leave group" aria-label="Leave group" onClick={(e) => { if (!confirm("Leave this group?")) e.preventDefault(); }}><LogOut className="size-4" /></button></form>}
        </>}
      </div>
      {pinned && panel !== "manage" && <button type="button" onClick={() => jump(pinned.id)} className="flex items-center gap-2 border-b border-line bg-amber-50/70 px-4 py-1.5 text-left text-xs"><Pin className="size-3.5 shrink-0 text-amber-700" /><span className="min-w-0 flex-1 truncate"><b>Pinned · {pinned.name.split(" ")[0]}:</b> {pinned.text}</span></button>}
      {panel === "add" ? picker("add") : panel === "manage" ? managePanel : panel === "poll" ? pollPanel : <>
        <div ref={scroller} className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-canvas/40 px-3 py-4 sm:px-6" onClick={(e) => { if (!(e.target as HTMLElement).closest("[data-menu]")) setMenu(null); }}>
          {older && <div className="mb-2 text-center"><button type="button" onClick={loadOlder} className="rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted hover:text-ink">Load older messages</button></div>}
          {messages.length === 0 && <p className="py-16 text-center text-sm text-muted">Say hello 👋</p>}
          {messages.map((m, i) => {
            const mine = m.userId === me.id, prev = messages[i - 1];
            const newDay = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString();
            const grouped = !newDay && prev?.userId === m.userId && +new Date(m.at) - +new Date(prev.at) < 5 * 60_000 && !prev.reactions.length;
            const system = !m.file && m.kind === "text" && / (created the group|added |left the group|removed |renamed the group)/.test(m.body) && active.kind === "group" && m.body.startsWith(m.name) || m.body.startsWith("Team group “");
            return (
              <Fragment key={m.id}>
                {newDay && <div className="py-2 text-center"><span className="rounded-full bg-surface px-3 py-1 text-[11px] font-medium text-muted shadow-xs" suppressHydrationWarning>{dayLabel(m.at)}</span></div>}
                {system ? <p className="py-1 text-center text-xs text-muted">{m.body}</p> : (
                  <div className={cn("group relative flex items-center gap-1", mine ? "justify-end" : "justify-start", !grouped && "pt-2", m.reactions.length > 0 && "pb-3")} data-menu>
                    {mine && !m.deleted && <button type="button" onClick={() => setMenu(menu === m.id ? null : m.id)} className="rounded-full p-1 text-muted opacity-0 transition hover:bg-surface hover:text-ink group-hover:opacity-100 max-sm:opacity-60" aria-label="Message options"><MoreHorizontal className="size-4" /></button>}
                    {bubble(m, mine, grouped)}
                    {!mine && !m.deleted && <button type="button" onClick={() => setMenu(menu === m.id ? null : m.id)} className="rounded-full p-1 text-muted opacity-0 transition hover:bg-surface hover:text-ink group-hover:opacity-100 max-sm:opacity-60" aria-label="React or reply"><SmilePlus className="size-4" /></button>}
                    {actionsMenu(m, mine)}
                  </div>
                )}
              </Fragment>
            );
          })}
          {groupSeen.length > 0 && <p className="pr-1 text-right text-[11px] text-muted">Seen by {groupSeen.slice(0, 5).join(", ")}{groupSeen.length > 5 ? ` +${groupSeen.length - 5}` : ""}</p>}
          <div ref={listEnd} />
        </div>
        {forwardId && (
          <div className="border-t border-line bg-surface p-3">
            <div className="mb-2 flex items-center gap-2"><p className="flex-1 text-sm font-medium">Forward to…</p><button type="button" onClick={() => setForwardId(null)} aria-label="Cancel"><X className="size-4" /></button></div>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">{threads.filter((t) => t.id !== active.id).map((t) => <button key={t.id} type="button" onClick={async () => { const r = await forwardMessage(forwardId, t.id); setForwardId(null); setNotice(r.error ?? `Forwarded to ${t.title}.`); }} className="rounded-full border border-line px-3 py-1 text-xs hover:bg-canvas">{t.title}</button>)}</div>
          </div>
        )}
        {taskFor && (
          <form className="flex flex-wrap items-center gap-2 border-t border-line bg-surface p-3" onSubmit={async (e) => { e.preventDefault(); const due = String(new FormData(e.currentTarget).get("due") ?? ""); const r = await messageToTask(taskFor, due); setTaskFor(null); setNotice(r.error ?? r.message ?? null); }}>
            <ListTodo className="size-4 text-muted" /><span className="text-sm">Task due</span>
            <input type="datetime-local" name="due" defaultValue={tomorrow11()} className="input h-9 w-auto" />
            <button className="btn-primary h-9">Add to my tasks</button><button type="button" onClick={() => setTaskFor(null)} className="text-sm text-muted">Cancel</button>
          </form>
        )}
        {active.canPost ? (
          <div className="relative border-t border-line bg-surface p-2 sm:p-3">
            {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
            {mentionList.length > 0 && <ul className="absolute bottom-full left-3 mb-1 w-56 rounded-xl border border-line bg-surface p-1 shadow-lg">{mentionList.map((m) => <li key={m.id}><button type="button" onClick={() => pickMention(m.name)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-canvas"><Avatar name={m.name} className="size-6 text-[9px]" />{m.name}</button></li>)}</ul>}
            {replyTo && <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-violet-400 bg-canvas px-3 py-1.5 text-xs"><CornerUpLeft className="size-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate"><b>{replyTo.userId === me.id ? "You" : replyTo.name}</b>: {replyTo.body || replyTo.fileName || "Message"}</span><button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X className="size-3.5" /></button></div>}
            {file && <p className="mb-2 flex items-center gap-2 rounded-lg bg-canvas px-3 py-1.5 text-xs"><Paperclip className="size-3.5" /><span className="min-w-0 flex-1 truncate">{file.name}</span><button type="button" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = ""; }} aria-label="Remove file"><X className="size-3.5" /></button></p>}
            {recording ? (
              <div className="flex items-center gap-3">
                <span className="size-3 animate-pulse rounded-full bg-red-500" /><span className="flex-1 text-sm">Recording… {Math.floor(recSecs / 60)}:{String(recSecs % 60).padStart(2, "0")}</span>
                <button type="button" onClick={() => stopRecording(true)} className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-canvas">Cancel</button>
                <button type="button" onClick={() => stopRecording()} className="flex h-10 items-center gap-1.5 rounded-full bg-navy-900 px-4 text-sm font-medium text-white"><Square className="size-3.5" /> Send</button>
              </div>
            ) : (
              <div className="flex items-end gap-1">
                {me.canFiles && (
                  <label className="relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink" title="Attach a photo or PDF">
                    <Paperclip className="size-5" />
                    <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </label>
                )}
                {me.canPolls && active.kind === "group" && <button type="button" onClick={() => { setError(null); setPanel("poll"); }} className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink" title="Poll" aria-label="New poll"><BarChart3 className="size-5" /></button>}
                <textarea ref={box} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} placeholder={active.kind === "group" ? "Type a message · @name to mention" : "Type a message"}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (mentionList.length) pickMention(mentionList[0]!.name); else void send(); } if (e.key === "Escape") setReplyTo(null); }}
                  className="input max-h-32 min-h-10 flex-1 resize-none py-2" style={{ fieldSizing: "content" } as React.CSSProperties} aria-label="Message" />
                {!draft.trim() && !file && me.canVoice && typeof window !== "undefined" && "MediaRecorder" in window
                  ? <button type="button" onClick={() => void startRecording()} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-navy-900 text-white hover:bg-navy-800" aria-label="Record a voice note" title="Record a voice note"><Mic className="size-5" /></button>
                  : <button type="button" onClick={() => void send()} disabled={sending || (!draft.trim() && !file)} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-navy-900 text-white transition hover:bg-navy-800 disabled:opacity-40" aria-label="Send"><SendHorizontal className="size-5" /></button>}
              </div>
            )}
            <p className="mt-1 hidden text-[11px] text-muted sm:block">Enter to send · Shift + Enter for a new line · hover a message to react, reply, forward or make it a task</p>
          </div>
        ) : <p className="flex items-center justify-center gap-2 border-t border-line bg-amber-50/60 p-3 text-xs text-amber-800"><Megaphone className="size-4" /> Announcement channel: only admins post here. You can react to messages.</p>}
      </>}
    </div>
  ) : (
    <div className="hidden flex-1 flex-col items-center justify-center gap-3 text-center text-muted md:flex">
      <MessagesSquare className="size-12 text-navy-900/20" />
      <p className="font-medium text-ink">Choose a chat</p>
      <p className="max-w-xs text-sm">Talk to colleagues one-to-one or in groups. Reply, react, send voice notes and polls, and share links to leads or deals.</p>
    </div>
  );

  return (
    <div className="relative -mx-3 -my-4 flex h-[calc(100dvh-11.5rem)] overflow-hidden border-line bg-surface sm:mx-0 sm:my-0 sm:rounded-xl sm:border lg:h-[calc(100dvh-7rem)]">
      {list}
      {panel === "new" || panel === "group" ? <div className={cn("flex min-h-0 flex-1 flex-col", !active && "fixed inset-0 z-30 bg-surface md:static")}>{picker(panel)}</div> : panel === "search" ? searchPanel : conversation}
      {notice && <p className="absolute bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full bg-navy-900 px-4 py-2 text-sm text-white shadow-lg">{notice}</p>}
    </div>
  );
}
