import Link from "next/link";
import { LegalToc } from "./legal-toc";

/** Shell for the public legal pages (privacy, terms): no login needed, linked from Google's consent screen. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  const tab = (href: string, label: string) => <Link href={href} className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${title.toLowerCase().startsWith(label.toLowerCase().split(" ")[0]!) ? "bg-white text-navy-900" : "text-white/70 hover:bg-white/10 hover:text-white"}`}>{label}</Link>;
  return (
    <main className="min-h-screen bg-canvas">
      <header className="relative overflow-hidden bg-navy-950 px-4 pb-24 pt-8 text-white">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.05] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:44px_44px]" />
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-gold-400/20 blur-3xl" />
        <div className="relative mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand asset */}
          <img src="/brand/logo-gold.svg" alt="The Advisor Associates" className="h-12" />
          <nav className="flex gap-1 rounded-full border border-white/10 bg-white/[0.05] p-1">{tab("/privacy", "Privacy policy")}{tab("/terms", "Terms of service")}</nav>
        </div>
        <div className="relative mx-auto mt-12 max-w-5xl">
          <p className="text-xs font-medium uppercase tracking-[0.25em] text-gold-300/90">Advisor Management System</p>
          <h1 className="mt-2 font-display text-4xl font-semibold sm:text-5xl">{title}</h1>
          <p className="mt-2 text-sm text-white/60">Last updated {updated}</p>
        </div>
      </header>
      <div className="relative mx-auto -mt-16 grid max-w-5xl grid-cols-1 gap-6 px-4 pb-12 lg:grid-cols-[220px_1fr]">
        <LegalToc />
        <article id="legal" className="rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-black/5 sm:p-10">
          <div className="space-y-4 text-[15px] leading-relaxed text-ink/85 [&_h2]:mt-10 [&_h2]:scroll-mt-6 [&_h2]:border-t [&_h2]:border-line [&_h2]:pt-6 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-ink [&_h2:first-of-type]:mt-6 [&_li]:ml-5 [&_li]:list-disc [&_li]:marker:text-gold-600">{children}</div>
          <p className="mt-10 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-xs text-muted"><span>© {new Date().getFullYear()} The Advisor Associates</span><Link href="/privacy" className="hover:underline">Privacy policy</Link><Link href="/terms" className="hover:underline">Terms of service</Link><Link href="/login" className="font-medium text-navy-900 hover:underline">Sign in →</Link></p>
        </article>
      </div>
    </main>
  );
}
