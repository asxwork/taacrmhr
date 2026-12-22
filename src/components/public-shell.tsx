import { MessageCircle, Phone } from "lucide-react";
import { telHref, waHref } from "@/lib/crm-shared";

/** Header + contact card + sticky phone bar shared by the public listing and project pages. */
export function PublicShell({ children, phone, agentName, message, aside }: { children: React.ReactNode; phone: string | null; agentName: string | null; message: string; aside?: React.ReactNode }) {
  const wa = phone ? `${waHref(phone)}?text=${encodeURIComponent(message)}` : null;
  return (
    <div className="min-h-dvh bg-[#f5f6f8] pb-24 lg:pb-10">
      <header className="bg-navy-950">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-gold.svg" alt="The Advisor Associates" className="h-9 w-auto" />
          {phone && <a href={telHref(phone)} className="hidden items-center gap-2 rounded-full border border-white/20 px-4 py-1.5 text-sm text-white hover:bg-white/10 sm:inline-flex"><Phone className="size-4" /> {phone}</a>}
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">{children}</div>
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          {phone && (
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Talk to</p>
              <p className="mt-1 font-display text-xl font-semibold">{agentName ?? "The Advisor Associates"}</p>
              <p className="text-sm text-muted">Usually replies within minutes</p>
              <div className="mt-4 grid gap-2">
                <a href={wa!} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-700"><MessageCircle className="size-5" /> WhatsApp</a>
                <a href={telHref(phone)} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-line font-semibold hover:bg-canvas"><Phone className="size-5" /> Call {phone}</a>
              </div>
            </div>
          )}
          {aside}
        </aside>
      </main>
      <footer className="mx-auto max-w-6xl px-4 text-center text-xs text-muted">© The Advisor Associates · Pakistan · UAE · KSA</footer>
      {phone && (
        <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 gap-2 border-t border-line bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          <a href={wa!} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white"><MessageCircle className="size-5" /> WhatsApp</a>
          <a href={telHref(phone)} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-line font-semibold"><Phone className="size-5" /> Call</a>
        </div>
      )}
    </div>
  );
}
