"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import NextLink from "next/link";
import { Check, Loader2, Mic, MicOff, Phone, PhoneOff, Send, Sparkles, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { cn } from "@/lib/utils";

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
const STORE = "ams.assistant.chat";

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

export function AssistantChat({ canAct, voice, name }: { canAct: boolean; voice: boolean; name: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [agent, setAgent] = useState(false);
  const [lang, setLang] = useState<(typeof LANGS)[number][0]>("en-PK");
  const [speak, setSpeak] = useState(false);
  const [listening, setListening] = useState(false);
  const [call, setCall] = useState(false);
  const recRef = useRef<Rec | null>(null);
  const callRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;

  useEffect(() => { try { const s = sessionStorage.getItem(STORE); if (s) setMsgs(JSON.parse(s)); } catch { /* none */ } }, []);
  useEffect(() => { try { sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-40))); } catch { /* full */ } endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs]);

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
    } catch { set({ state: "error", note: "Couldn't reach AMS." }); }
  };

  const examples = ["Aaj mere kitne follow-ups hain?", "How many leads came this month by source?", "10 marla ghar Bahria 2.5 crore tak — kya available hai?", "میری چھٹیاں کتنی باقی ہیں؟", "How do I request a leave?"];

  return (
    <div className="flex h-[calc(100dvh-11rem)] min-h-[28rem] flex-col rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-sm">
        <Sparkles className="size-4 text-amber-500" /><b>AMS Assistant</b>
        {canAct && (
          <label className="ml-2 flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-xs" title="Let the assistant prepare changes for you to confirm">
            <input type="checkbox" checked={agent} onChange={(e) => setAgent(e.target.checked)} className="size-3.5 accent-navy-900" /> Do things for me
          </label>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          {voice && <>
            <select value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} className="h-8 rounded-lg border border-line bg-surface px-2 text-xs" aria-label="Voice language">{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button type="button" onClick={() => setSpeak(!speak)} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink" title={speak ? "Stop reading answers aloud" : "Read answers aloud"}>{speak ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}</button>
            {!call ? <button type="button" onClick={startCall} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"><Phone className="size-3.5" /> Call mode</button> : null}
          </>}
          {!!msgs.length && <button type="button" onClick={() => { setMsgs([]); sessionStorage.removeItem(STORE); }} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink" title="Clear chat"><Trash2 className="size-4" /></button>}
        </span>
      </div>

      {call ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-6 text-center">
          <div className={cn("grid size-36 place-items-center rounded-full", listening ? "animate-pulse bg-emerald-100" : busy ? "bg-amber-100" : "bg-sky-100")}>
            {busy ? <Loader2 className="size-12 animate-spin text-amber-600" /> : <Mic className={cn("size-12", listening ? "text-emerald-700" : "text-sky-700")} />}
          </div>
          <p className="text-sm text-muted">{listening ? "Listening… speak now" : busy ? "Thinking…" : "Speaking…"}</p>
          {text && <p className="max-w-md text-sm">“{text}”</p>}
          {msgs.at(-1)?.role === "assistant" && <p className="max-w-lg text-sm text-ink/80"><Rich text={msgs.at(-1)!.text} /></p>}
          <button type="button" onClick={endCall} className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700"><PhoneOff className="size-4" /> End call</button>
          <p className="text-xs text-muted">Hands-free: it listens, answers out loud, then listens again. Changes still need you to press Confirm in the chat.</p>
        </div>
      ) : (
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {!msgs.length && (
            <div className="mx-auto max-w-xl py-6 text-center">
              <p className="text-lg font-semibold">Assalam o Alaikum {name.split(" ")[0]} 👋</p>
              <p className="mt-1 text-sm text-muted">Ask anything about your work in AMS, in English, Urdu or Roman Urdu. I only see what you&apos;re allowed to see.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">{examples.map((e) => <button key={e} type="button" onClick={() => void send(e)} className="rounded-full border border-line px-3 py-1 text-xs hover:bg-canvas">{e}</button>)}</div>
            </div>
          )}
          {msgs.map((m, mi) => (
            <div key={mi} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm", m.role === "user" ? "bg-navy-900 text-white" : m.error ? "bg-red-50 text-red-800" : "bg-canvas")} dir="auto">
                {m.role === "assistant" ? <Rich text={m.text} /> : m.text}
                {m.proposals?.map((p, pi) => (
                  <div key={p.token.slice(-12)} className="mt-2 rounded-xl border border-line bg-surface p-2.5 text-ink">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">To confirm</p>
                    <p className="mt-0.5">{p.summary}</p>
                    {!p.state ? (
                      <div className="mt-2 flex gap-2">
                        <button type="button" onClick={() => void decide(mi, pi, true)} className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1 text-xs font-medium text-white"><Check className="size-3.5" /> Confirm</button>
                        <button type="button" onClick={() => void decide(mi, pi, false)} className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1 text-xs"><X className="size-3.5" /> Cancel</button>
                      </div>
                    ) : <p className={cn("mt-1 text-xs", p.state === "done" ? "text-emerald-700" : p.state === "error" ? "text-red-700" : "text-muted")}>{p.state === "cancelled" ? "Cancelled." : p.note}{p.link && <> · <NextLink href={p.link} className="underline">Open</NextLink></>}</p>}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Thinking…</div>}
          <div ref={endRef} />
        </div>
      )}

      {!call && (
        <form onSubmit={(e) => { e.preventDefault(); void send(text); }} className="flex items-end gap-2 border-t border-line p-3">
          {voice && <button type="button" onClick={() => (listening ? recRef.current?.stop() : listen())} className={cn("grid size-10 shrink-0 place-items-center rounded-full border", listening ? "animate-pulse border-red-300 bg-red-50 text-red-700" : "border-line text-muted hover:text-ink")} title={listening ? "Stop" : "Speak"}>{listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}</button>}
          <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }} rows={1} dir="auto" placeholder={agent ? "e.g. Add a follow-up with Ali Raza tomorrow 4 pm" : "Ask about your leads, follow-ups, properties, attendance…"} className="input max-h-32 min-h-10 flex-1 resize-none py-2" />
          <button disabled={busy || !text.trim()} className="grid size-10 shrink-0 place-items-center rounded-full bg-navy-900 text-white disabled:opacity-40" title="Send"><Send className="size-4" /></button>
        </form>
      )}
    </div>
  );
}
