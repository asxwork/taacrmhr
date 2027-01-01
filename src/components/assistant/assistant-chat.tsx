"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import NextLink from "next/link";
import { ArrowUp, Check, Copy, MessageSquarePlus, Mic, MicOff, PanelLeft, Phone, PhoneOff, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Homi, HOMI_MOOD_TEXT, type HomiMood } from "./homi";

type Turn = { role: "user" | "assistant"; text: string };
type Proposal = { token: string; tool: string; summary: string; state?: "done" | "cancelled" | "error"; note?: string; link?: string };
type Msg = Turn & { proposals?: Proposal[]; error?: boolean };

// Browser speech: Chrome / Edge / Android have it (webkit prefix); Safari has it on iOS 14.5+.
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; abort: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const getRec = (): Rec | null => {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? new C() : null;
};
const LANGS = [["en-PK", "English / Roman Urdu"], ["ur-PK", "اردو"]] as const;
const STORE = "ams.assistant.chats";
type Chat = { id: string; title: string; at: number; msgs: Msg[] };
const loadChats = (): Chat[] => { try { const v = JSON.parse(localStorage.getItem(STORE) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };

/** Only AMS links (starting with /) become links; anything else stays text, so data can't plant a bad link. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]{1,120}\]\(\/[^)\s]{0,300}\)|\*\*[^*]{1,200}\*\*)/g);
  return (
    <>{parts.map((p, i) => {
      const l = p.match(/^\[([^\]]+)\]\((\/[^)\s]*)\)$/);
      if (l) return <NextLink key={i} href={l[2]!} className="font-medium text-navy-900 underline">{l[1]}</NextLink>;
      const b = p.match(/^\*\*([^*]+)\*\*$/);
      if (b) return <b key={i}>{b[1]}</b>;
      return <span key={i}>{p}</span>;
    })}</>
  );
}

export function AssistantChat({ canAct, voice, name, className, compact, history, onMood }: { canAct: boolean; voice: boolean; name: string; className?: string; compact?: boolean; history?: boolean; onMood?: (m: HomiMood) => void }) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState<string>("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [agent, setAgent] = useState(false);
  const [lang, setLang] = useState<(typeof LANGS)[number][0]>("en-PK");
  const [speak, setSpeak] = useState(false);
  const [listening, setListening] = useState(false);
  const [call, setCall] = useState(false);
  const [side, setSide] = useState(true);
  const [copied, setCopied] = useState(-1);
  const recRef = useRef<Rec | null>(null);
  const callRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;
  const [justDone, setJustDone] = useState(false);
  const pending = msgs.some((m) => m.proposals?.some((p) => !p.state));
  // Homi's mood: what the assistant is doing right now.
  const mood: HomiMood = listening ? "listening" : busy ? "thinking" : pending ? "alert" : justDone ? "done" : msgs.length ? "idle" : "wave";
  useEffect(() => { onMood?.(mood); }, [mood, onMood]);

  // Past chats stay on this computer (cleared on sign-out); the pop-up, the page and the window share them.
  useEffect(() => {
    const all = loadChats();
    setChats(all);
    const last = all[0];
    if (last && Date.now() - last.at < 6 * 3600_000) { setChatId(last.id); setMsgs(last.msgs); }
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    if (!msgs.length) return;
    const id = chatId || `c${Date.now()}`;
    if (!chatId) setChatId(id);
    const title = msgs.find((m) => m.role === "user")?.text.slice(0, 60) ?? "New chat";
    const next = [{ id, title, at: Date.now(), msgs: msgs.slice(-40) }, ...loadChats().filter((c) => c.id !== id)].slice(0, 25);
    setChats(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* full */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs]);
  const newChat = () => { setChatId(""); setMsgs([]); setText(""); };
  const openChat = (c: Chat) => { setChatId(c.id); setMsgs(c.msgs); };
  const dropChat = (id: string) => {
    const next = loadChats().filter((c) => c.id !== id);
    setChats(next); try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* none */ }
    if (id === chatId) newChat();
  };

  const say = useCallback((t: string, then?: () => void) => {
    if (!("speechSynthesis" in window)) { then?.(); return; }
    const u = new SpeechSynthesisUtterance(t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*#]/g, "").slice(0, 900));
    const want = /[\u0600-\u06FF]/.test(t) ? "ur" : "en";
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(want));
    if (v) u.voice = v;
    u.lang = v?.lang ?? (want === "ur" ? "ur-PK" : "en-GB");
    u.onend = () => then?.();
    u.onerror = () => then?.();
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }, []);

  const send = useCallback(async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    const history: Turn[] = [...msgsRef.current.filter((m) => !m.error).map(({ role, text }) => ({ role, text })), { role: "user", text: question }];
    setMsgs((m) => [...m, { role: "user", text: question }]);
    setText("");
    setBusy(true);
    let reply = "";
    try {
      const r = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ history, actions: canAct && agent }) });
      const j = (await r.json()) as { reply?: string; error?: string; proposals?: Proposal[] };
      reply = j.error ?? j.reply ?? "";
      setMsgs((m) => [...m, { role: "assistant", text: reply || "No answer.", proposals: j.proposals, error: !!j.error }]);
    } catch {
      reply = "Couldn't reach AMS. Check the internet and try again.";
      setMsgs((m) => [...m, { role: "assistant", text: reply, error: true }]);
    } finally { setBusy(false); }
    if (callRef.current) say(reply, () => { if (callRef.current) listen(); });
    else if (speak) say(reply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, canAct, agent, speak, say]);

  const listen = useCallback(() => {
    const rec = getRec();
    if (!rec) { alert("This browser can't listen. Use Chrome on Android or a computer."); setCall(false); callRef.current = false; return; }
    recRef.current?.abort();
    recRef.current = rec;
    rec.lang = lang; rec.interimResults = true; rec.continuous = false;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = 0; i < e.results.length; i++) { const r = e.results[i]!; if (r.isFinal) finalText += r[0]!.transcript; else interim += r[0]!.transcript; }
      setText(finalText || interim);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) void send(finalText);
      else if (callRef.current) setTimeout(() => { if (callRef.current) listen(); }, 400);
    };
    setListening(true);
    rec.start();
  }, [lang, send]);

  useEffect(() => {
    const on = (e: Event) => { const q = (e as CustomEvent<string>).detail; if (typeof q === "string") void send(q); };
    window.addEventListener("ams:assistant-ask", on);
    return () => window.removeEventListener("ams:assistant-ask", on);
  }, [send]);

  const startCall = () => { callRef.current = true; setCall(true); say(lang === "ur-PK" ? "جی، بتائیں" : `Hi ${name.split(" ")[0]}, I'm listening.`, () => listen()); };
  const endCall = () => { callRef.current = false; setCall(false); recRef.current?.abort(); if ("speechSynthesis" in window) speechSynthesis.cancel(); setListening(false); };

  const decide = async (mi: number, pi: number, yes: boolean) => {
    const p = msgs[mi]?.proposals?.[pi];
    if (!p || p.state) return;
    const set = (patch: Partial<Proposal>) => setMsgs((m) => m.map((x, i) => (i !== mi ? x : { ...x, proposals: x.proposals!.map((y, j) => (j === pi ? { ...y, ...patch } : y)) })));
    if (!yes) { set({ state: "cancelled" }); return; }
    try {
      const r = await fetch("/api/assistant/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: p.token }) });
      const j = (await r.json()) as { ok?: string; error?: string; link?: string };
      set(j.ok ? { state: "done", note: j.ok, link: j.link } : { state: "error", note: j.error ?? "Didn't save." });
      if (j.ok) { setJustDone(true); setTimeout(() => setJustDone(false), 3500); }
    } catch { set({ state: "error", note: "Couldn't reach AMS." }); }
  };

  const examples = ["Aaj mere kitne follow-ups hain?", "Leads this month by source", "10 marla ghar Bahria 2.5 crore tak", "میری چھٹیاں کتنی باقی ہیں؟", "How do I request a leave?"];
  const first = name.split(" ")[0];
  const copy = (i: number, t: string) => { void navigator.clipboard?.writeText(t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "")); setCopied(i); setTimeout(() => setCopied(-1), 1500); };

  const composer = (big: boolean) => (
    <form onSubmit={(e) => { e.preventDefault(); void send(text); }}
      className={cn("flex items-end gap-2 rounded-3xl border border-line bg-surface p-2 shadow-sm transition focus-within:border-gold-400 focus-within:shadow-md", big ? "px-3 py-3" : "")}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }}
        rows={big ? 2 : 1} dir="auto" aria-label="Ask AMS" placeholder={agent ? "e.g. Add a follow-up with Ali Raza tomorrow 4 pm" : "Ask anything…"}
        className={cn("max-h-40 min-h-10 flex-1 resize-none border-0 bg-transparent px-2 py-2 outline-none focus:ring-0", big ? "text-base" : "text-sm")} />
      {voice && <button type="button" onClick={() => (listening ? recRef.current?.stop() : listen())} className={cn("grid size-10 shrink-0 place-items-center rounded-full", listening ? "animate-pulse bg-red-50 text-red-700" : "text-muted hover:bg-canvas hover:text-ink")} title={listening ? "Stop" : "Speak"} aria-label={listening ? "Stop listening" : "Speak"}>{listening ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}</button>}
      <button disabled={busy || !text.trim()} className="grid size-10 shrink-0 place-items-center rounded-full bg-gold-400 text-navy-950 transition hover:bg-gold-300 disabled:bg-line disabled:text-muted" title="Send" aria-label="Send"><ArrowUp className="size-5" /></button>
    </form>
  );

  const showSide = history && side && !compact;
  return (
    <div className={cn("flex min-w-0 bg-surface", className ?? "h-[calc(100dvh-11rem)] min-h-[28rem] overflow-hidden rounded-2xl border border-line")}>
      {showSide && (
        <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-canvas/60 md:flex">
          <div className="p-3"><button type="button" onClick={newChat} className="flex w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium hover:border-gold-400"><MessageSquarePlus className="size-4" /> New chat</button></div>
          <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Recent</p>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {!chats.length && <p className="px-2 py-1 text-xs text-muted">Your chats show here.</p>}
            {chats.map((c) => (
              <div key={c.id} className={cn("group flex items-center rounded-lg", c.id === chatId ? "bg-surface shadow-sm ring-1 ring-line" : "hover:bg-surface/70")}>
                <button type="button" onClick={() => openChat(c)} className="min-w-0 flex-1 truncate px-2.5 py-2 text-left text-sm" dir="auto">{c.title}</button>
                <button type="button" onClick={() => dropChat(c.id)} className="mr-1 hidden size-7 place-items-center rounded-md text-muted hover:text-red-700 group-hover:grid" aria-label={`Delete chat: ${c.title}`}><Trash2 className="size-3.5" /></button>
              </div>
            ))}
          </nav>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
          {history && !compact && <button type="button" onClick={() => setSide(!side)} className="hidden rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink md:block" title={side ? "Hide chats" : "Show chats"} aria-label={side ? "Hide chats" : "Show chats"}><PanelLeft className="size-4" /></button>}
          {!compact && <span className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-full bg-navy-900"><Homi mood={mood} size={24} small /></span><b>Ask AMS</b></span>}
          {canAct && (
            <label className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-xs" title="Let Homi prepare changes for you to confirm">
              <input type="checkbox" checked={agent} onChange={(e) => setAgent(e.target.checked)} className="size-3.5 accent-navy-900" /> Do things for me
            </label>
          )}
          <span className="ml-auto flex items-center gap-1">
            {voice && <>
              <select value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} className="h-8 rounded-lg border border-line bg-surface px-2 text-xs" aria-label="Voice language">{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <button type="button" onClick={() => setSpeak(!speak)} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink" title={speak ? "Stop reading answers aloud" : "Read answers aloud"} aria-label={speak ? "Stop reading answers aloud" : "Read answers aloud"}>{speak ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}</button>
              {!call && <button type="button" onClick={startCall} className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-3 py-1 text-xs font-medium text-white hover:bg-navy-800"><Phone className="size-3.5" /> Call</button>}
            </>}
            {!!msgs.length && <button type="button" onClick={newChat} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink" title="New chat" aria-label="New chat"><MessageSquarePlus className="size-4" /></button>}
          </span>
        </div>

        {call ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 p-6 text-center">
            <div className="grid size-44 place-items-center rounded-full bg-navy-900 ring-8 ring-gold-400/20">
              <Homi mood={listening ? "listening" : busy ? "thinking" : "idle"} size={compact ? 110 : 140} label={`Homi: ${listening ? "listening" : busy ? "thinking" : "speaking"}`} />
            </div>
            <p className="text-sm text-muted">{listening ? "Listening… speak now" : busy ? "Thinking…" : "Speaking…"}</p>
            {text && <p className="max-w-md text-sm">“{text}”</p>}
            {msgs.at(-1)?.role === "assistant" && <p className="max-w-lg text-sm text-ink/80"><Rich text={msgs.at(-1)!.text} /></p>}
            <button type="button" onClick={endCall} className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700"><PhoneOff className="size-4" /> End call</button>
            <p className="text-xs text-muted">Hands-free: Homi listens, answers out loud, then listens again. Changes still need you to press Confirm.</p>
          </div>
        ) : !msgs.length ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-8">
            <div className="w-full max-w-2xl text-center">
              <div className="mx-auto mb-2 grid place-items-center"><Homi mood="wave" size={compact ? 80 : 112} label="Homi waving hello" /></div>
              <h2 className={cn("font-semibold tracking-tight", compact ? "text-xl" : "text-3xl")}>Salam {first}, what can I help with?</h2>
              <p className="mt-1 text-sm text-muted">English, Urdu or Roman Urdu. I only see what you&apos;re allowed to see.</p>
              <div className="mt-5 text-left">{composer(!compact)}</div>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {examples.map((e) => <button key={e} type="button" onClick={() => void send(e)} dir="auto" className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs text-ink/80 transition hover:border-gold-400 hover:text-ink">{e}</button>)}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className={cn("mx-auto w-full max-w-3xl space-y-6 py-4", compact ? "px-3" : "px-4")}>
                {msgs.map((m, mi) => m.role === "user" ? (
                  <div key={mi} className="flex justify-end">
                    <div className="max-w-[80%] whitespace-pre-wrap rounded-3xl bg-navy-900 px-4 py-2.5 text-sm text-white" dir="auto">{m.text}</div>
                  </div>
                ) : (
                  <div key={mi} className="flex gap-3">
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-navy-900"><Homi mood={m.error ? "alert" : "idle"} size={24} small /></span>
                    <div className="min-w-0 flex-1">
                      <div className={cn("whitespace-pre-wrap text-[15px] leading-relaxed", m.error && "rounded-xl bg-red-50 px-3 py-2 text-red-800")} dir="auto"><Rich text={m.text} /></div>
                      {m.proposals?.map((p, pi) => (
                        <div key={p.token.slice(-12)} className="mt-3 rounded-2xl border border-gold-400/50 bg-gold-400/5 p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-gold-700">To confirm</p>
                          <p className="mt-0.5 text-sm">{p.summary}</p>
                          {!p.state ? (
                            <div className="mt-2 flex gap-2">
                              <button type="button" onClick={() => void decide(mi, pi, true)} className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-3.5 py-1.5 text-xs font-medium text-white"><Check className="size-3.5" /> Confirm</button>
                              <button type="button" onClick={() => void decide(mi, pi, false)} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs"><X className="size-3.5" /> Cancel</button>
                            </div>
                          ) : <p className={cn("mt-1 text-xs", p.state === "done" ? "text-emerald-700" : p.state === "error" ? "text-red-700" : "text-muted")}>{p.state === "cancelled" ? "Cancelled." : p.note}{p.link && <> · <NextLink href={p.link} className="underline">Open</NextLink></>}</p>}
                        </div>
                      ))}
                      {!m.error && (
                        <div className="mt-1.5 flex gap-1 text-muted">
                          <button type="button" onClick={() => copy(mi, m.text)} className="rounded-md p-1 hover:bg-canvas hover:text-ink" title="Copy" aria-label="Copy answer">{copied === mi ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}</button>
                          {voice && <button type="button" onClick={() => say(m.text)} className="rounded-md p-1 hover:bg-canvas hover:text-ink" title="Read aloud" aria-label="Read answer aloud"><Volume2 className="size-3.5" /></button>}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {busy && <div className="flex items-center gap-3 text-sm text-muted"><span className="grid size-8 place-items-center rounded-full bg-navy-900"><Homi mood="thinking" size={24} small /></span> {HOMI_MOOD_TEXT.thinking}</div>}
                <div ref={endRef} />
              </div>
            </div>
            <div className={cn("mx-auto w-full max-w-3xl pb-3 pt-1", compact ? "px-2" : "px-4")}>
              {composer(false)}
              {!compact && <p className="mt-1.5 text-center text-[11px] text-muted">Homi can make mistakes. Check important numbers. Nothing changes until you press Confirm.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
