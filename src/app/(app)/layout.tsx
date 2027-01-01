import { FlashToast } from "@/components/after-save";
import { Suspense } from "react";
import { cookies, headers } from "next/headers";
import { Eye, UserCog } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { appsForUser } from "@/lib/apps";
import { appForPathFrom, sidebarMode, type AppKey } from "@/lib/nav";
import { Sidebar } from "@/components/sidebar";
import { PageTransition } from "@/components/page-transition";
import { CommandPalette } from "@/components/command-palette";
import { NavProgress } from "@/components/nav-progress";
import { unreadCount, urgentUnread } from "@/lib/notify";
import { chatUnread } from "@/lib/chat";
import { maybeRunHoldRules } from "@/lib/lead-hold";
import { maybeRunBitrixSync } from "@/lib/bitrix-sync";
import { maybeCleanupRawStages } from "@/lib/bitrix-import";
import { isCallSupervisor } from "@/lib/calls";
import { db } from "@/lib/db";
import { memo } from "@/lib/memo";
import { UndoBar } from "@/components/undo-bar";
import { FloatingDock } from "@/components/floating-dock";
import { HomiLauncher } from "@/components/assistant/homi-launcher";
import { OfflineSync } from "@/components/offline/offline-sync";
import { PerfReporter } from "@/components/perf/perf-reporter";
import { PhoneTableCards } from "@/components/phone-table-cards";
import { WhatsNewPop } from "@/components/whats-new-pop";
import { freshPaths, unseenRelease } from "@/lib/whats-new";
import { GlobalEdgeScroll } from "@/components/global-edge-scroll";
import { PageSearchKey } from "@/components/page-search-key";
import { isTestSite } from "@/lib/test-site";
import { ReportDensity } from "@/components/report-density";
import { PageHelp } from "@/components/page-help";
import { BackLink } from "@/components/back-link";
import { NavHistory } from "@/components/nav-history";
import { visibleTutorials } from "@/lib/tutorial-access";
import { sectionVideos, videoUrl, videoVersions } from "@/lib/section-videos";
import { SECTIONS, type SectionTab } from "@/lib/sections";
import { SectionTabs } from "@/components/section-tabs";
import { NotificationPulse } from "@/components/notification-pulse";
import { ListMemory } from "@/components/list-memory";
import { redirect } from "next/navigation";
import { securitySettings, twoStepRequired } from "@/lib/security";
import { IdleSignOut } from "@/components/idle-sign-out";
import { logout } from "@/app/login/actions";
import { disabledFeatures, featureForPath } from "@/lib/features";
import { can } from "@/lib/permissions";
import { FeatureOff } from "@/components/feature-off";
import { MainWidth } from "@/components/main-width";
import { fileUrl } from "@/lib/files";
import { PostPopup } from "@/components/marketing/post-popup";
import { needsTerms, termsSettings } from "@/lib/terms";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Phones still on AMS app 1.x (signed with the old key, no built-in update check) are told to reinstall once.
  const oldApp = /AMSApp\/1\./.test((await headers()).get("user-agent") ?? "");
  maybeRunHoldRules(); // background, at most every 5 minutes
  maybeCleanupRawStages(); // background, hourly: removes nameless "UC_…" stages left by old Bitrix imports
  maybeRunBitrixSync(); // background, when a Bitrix sync is due (Settings → CRM → Bitrix sync)
  // Everything the frame needs, fetched side by side (each is a database round trip on the live server).
  // apps = only the apps and pages this user's roles allow — this is what makes Admin and Agent see different apps.
  const [jar, h, apps, me, off, security, unread, banner, videos, versions] = await Promise.all([
    cookies(), headers(), appsForUser(user),
    db.employee.findUnique({ where: { userId: user.id }, select: { photo: true } }),
    disabledFeatures(), securitySettings(), Promise.all([unreadCount(user.id), urgentUnread(user.id), can(user, "chat") ? disabledFeatures().then((o) => (o.has("app-chat") ? -1 : chatUnread(user.id))) : Promise.resolve(-1)]),
    memo("setting:banner", 30_000, async () => (await db.setting.findUnique({ where: { key: "maintenance.banner" } }))?.value ?? ""),
    sectionVideos(), videoVersions(),
  ]);

  // "What's new": the newest release this person hasn't seen (once), and menu dots for things changed this week.
  // Run side by side (each was its own wait on the database before).
  const [[whatsNew, fresh], popupPosts, terms] = await Promise.all([
    user.viewAs ? Promise.resolve([null, [] as string[]] as const) : Promise.all([unseenRelease(user, off).catch(() => null), freshPaths(user, off).catch(() => [] as string[])]),
    popupPostsFor(user, off),
    off.has("hr-terms") ? Promise.resolve(null) : termsSettings(),
  ]);
  // "We just posted" pop-ups: live posts this person hasn't acted on (Later = asked again after 4 hours).
  void 0;
  async function popupPostsFor(user: Awaited<ReturnType<typeof requireUser>>, off: Set<string>) { return user.viewAs || off.has("app-marketing") || off.has("mkt-posts") ? [] : await (async () => {
    const live = await memo("mktPosts:live", 30_000, () => db.mktPost.findMany({ where: { until: { gt: new Date() } }, orderBy: { createdAt: "asc" }, take: 5 }));
    const mine = live.filter((p) => p.createdById !== user.id);
    if (!mine.length) return [];
    const acks = await db.mktPostAck.findMany({ where: { userId: user.id, postId: { in: mine.map((p) => p.id) } } });
    const later = Date.now() - 4 * 3_600_000;
    const due = mine.filter((p) => { const a = acks.find((x) => x.postId === p.id); return !a || (!a.doneAt && !a.openedAt && (!a.laterAt || +a.laterAt < later)); });
    const names = due.length ? await db.user.findMany({ where: { id: { in: due.map((p) => p.createdById).filter((x): x is string => !!x) } }, select: { id: true, name: true } }) : [];
    return due.map((p) => ({ id: p.id, url: p.url, title: p.title, note: p.note, image: p.image ? fileUrl(p.image, 800) : null, platform: p.platform, by: names.find((n) => n.id === p.createdById)?.name ?? null }));
  })().catch(() => []); }
  const collapsed = jar.get("sidebar")?.value === "collapsed";
  const myPhoto = me?.photo ?? null;
  const last = apps.find((a) => a.key === jar.get("app")?.value);
  const current = appForPathFrom(apps, h.get("x-pathname") ?? "", last?.key) ?? last ?? apps[0]!;
  // Pages of a feature switched off in Settings → Features show a notice instead.
  const offFeature = featureForPath(h.get("x-pathname") ?? "", off);
  // My Space is its own permission (Settings → Access permissions): without it, its pages show a notice.
  const pathNow = (h.get("x-pathname") ?? "").split("?")[0]!;
  const noMySpace = !user.isSuperAdmin && !can(user, "myspace") && (pathNow.startsWith("/me/") || (pathNow === "/me" && !user.mustChangePassword));
  // Two-step login required by policy (Settings → Security) and not set up yet: set it up first.
  const needs2fa = !user.viewAs && !user.totpEnabled && twoStepRequired(user, security, can(user, "finance") || can(user, "finance.boss"));
  if (needs2fa && (h.get("x-pathname") ?? "") !== "/profile/security") redirect("/profile/security");
  // Password given from a format (Settings → Users): choose your own first.
  if (!needs2fa && !user.viewAs && user.mustChangePassword && (h.get("x-pathname") ?? "") !== "/me") redirect("/me?password=change");
  // Company terms (HR → Settings → Terms on first login): accepted once per version, before anything else.
  if (!needs2fa && !user.mustChangePassword && terms && needsTerms(user, terms)) redirect("/accept-terms");
  // Section tabs (CRM: Leads / Deals / Calls / Contacts / Inventory / Reports), filtered by permission and features.
  const tabAllowed = (t: SectionTab) => (!t.module || can(user, t.module, t.action ?? "view")) && (!t.superAdmin || user.isSuperAdmin) && (!t.callSupervisor || isCallSupervisor(user)) && !featureForPath(t.href, off);
  // Every page with where it lives (App › Section › Sub-menu), for search and the back links. The same name in two
  // apps (e.g. "My Space" in Tutorials and the My Space app) is told apart by its path.
  type PageHit = { href: string; label: string; icon: string; path: string[] };
  const pageItems: PageHit[] = apps.flatMap((a) => a.groups.flatMap((g) => g.items.flatMap((item) =>
    (item.children ? item.children.map((c) => ({ ...c, trail: [a.name, g.label, item.label] })) : [{ ...item, trail: [a.name, g.label] }])
      .filter((x) => !x.phase)
      .map((x) => ({ href: x.href, label: x.label, icon: x.icon, path: x.trail.filter((t, i, all): t is string => !!t && t !== x.label && t !== all[i - 1]) })))));
  const appFor = (href: string) => [...apps].sort((x, y) => Math.max(0, ...y.prefixes.map((p) => (href.startsWith(p) ? p.length : 0))) - Math.max(0, ...x.prefixes.map((p) => (href.startsWith(p) ? p.length : 0))))[0];
  const sectionPages: PageHit[] = SECTIONS.flatMap((sec) => sec.tabs.filter(tabAllowed).map((t) => ({ href: t.href, label: t.label, icon: "list", path: [apps.find((a) => a.key === sec.app)?.name ?? appFor(t.href)?.name ?? ""].filter(Boolean) })));
  const appPages: PageHit[] = apps.map((a) => ({ href: a.start, label: a.name, icon: a.icon, path: ["App"] }));
  // Each area of an app (CRM › Calls, CRM › Leads, HR › Payroll…) is a result of its own, opening the area's first page.
  const areaPages: PageHit[] = apps.flatMap((a) => a.groups.filter((g) => g.label && g.label !== "Home" && g.label !== a.name).map((g) => {
    const first = g.items.flatMap((i) => i.children ?? [i]).find((i) => !i.phase);
    return first ? { href: g.home ?? first.href, label: g.label!, icon: g.icon ?? first.icon, path: [a.name] } : null;
  }).filter((x): x is PageHit => !!x));
  const pages = [...new Map([...appPages, ...areaPages, ...pageItems, ...sectionPages].map((p) => [`${p.href}|${p.label}`, p])).values()];

  return (
    <div className="app-wallpaper min-h-screen" data-app={current.key} data-sidebar={sidebarMode(current.layout, collapsed)}>
      <NavProgress />
      {!user.viewAs && <NotificationPulse unread={unread[0]} chat={unread[2]} />}
      <Suspense><ListMemory /></Suspense>
      <GlobalEdgeScroll />
      <PageSearchKey />
      <ReportDensity />
      {/* Inside a pop-up (Messenger / Tutorials from the round buttons): just the page, no menu. */}
      <script dangerouslySetInnerHTML={{ __html: "if(window.top!==window.self)document.documentElement.dataset.embed='1'" }} />
      {!user.viewAs && <Suspense><UndoBar userId={user.id} /></Suspense>}
      {!user.viewAs && <PerfReporter />}
      {!user.viewAs && <OfflineSync on={!off.has("offline-mode")} />}
      {!user.viewAs && !off.has("app-ai") && !off.has("ai-homi") && <HomiLauncher canAct={!off.has("ai-agent-actions")} voice={!off.has("ai-voice")} name={user.name} />}
      {!user.viewAs && <FloatingDock unread={unread[0]} urgent={unread[1] ?? 0} chat={unread[2] ?? -1} />}
      {/* "?" help button: the guide for the page you're on, from the sections you use. */}
      <PhoneTableCards />
      <PageHelp items={visibleTutorials(user, off).filter((t) => t.href || t.paths?.length).map((t) => ({ key: t.key, title: t.title, summary: t.summary, paths: [...(t.href ? [t.href] : []), ...(t.paths ?? [])], video: videos[t.key] ? videoUrl(t.key, versions[t.key]) : undefined }))} />
      <Sidebar
        apps={apps}
        initialApp={current.key as AppKey}
        user={{ name: user.name, roles: user.roleNames.join(", ") || "No role", branch: user.branchName, photo: myPhoto ? fileUrl(myPhoto, 160) : null }}
        unread={unread[0]}
        urgent={unread[1]}
        chat={unread[2]}
        initiallyCollapsed={collapsed}
        fresh={fresh}
        news={!!whatsNew}
      />
      <main className="app-main">
        {banner && <div className="sticky top-0 z-30 bg-sky-600 px-4 py-2 text-center text-sm font-medium text-white print:hidden" role="status">{banner}</div>}
        {isTestSite() && (
          <div className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-3 bg-fuchsia-700 px-4 py-1.5 text-center text-sm font-medium text-white print:hidden">
            TEST SITE · newest changes · nothing here touches the real AMS
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            {user.isSuperAdmin && <a href="/settings/test-site" className="rounded-md bg-white/15 px-2.5 py-0.5 text-xs font-semibold hover:bg-white/25">Copy live data</a>}
          </div>
        )}
        {user.viewAs?.edit && (
          <div className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-red-600 px-4 py-2 text-center text-sm font-medium text-white print:hidden">
            <UserCog className="size-4" aria-hidden />
            Acting as <b>{user.name}</b> ({user.roleNames.join(", ") || "no role"}) · full access, changes are saved as them
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/act-as?exit=1" className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">Stop, back to {user.viewAs.realName}</a>
          </div>
        )}
        {user.viewAs && !user.viewAs.edit && (
          <div className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-400 px-4 py-2 text-center text-sm font-medium text-navy-950 print:hidden">
            <Eye className="size-4" aria-hidden />
            Viewing as <b>{user.name}</b> ({user.roleNames.join(", ") || "no role"}) · read-only, changes are blocked
            {/* A full page load: the route clears the cookie and redirects. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/view-as?exit=1" className="rounded-md bg-navy-950 px-3 py-1 text-xs font-semibold text-white hover:bg-navy-800">Exit, back to {user.viewAs.realName}</a>
          </div>
        )}
        <MainWidth>
          <PageTransition>
            {/* View as is read-only: every input and button on the page is disabled (the server refuses writes too). */}
            <fieldset disabled={!!user.viewAs && !user.viewAs.edit} className="m-0 min-w-0 border-0 p-0">
              <Suspense><NavHistory /></Suspense>
              <Suspense><BackLink pages={pages.map((x) => ({ href: x.href, label: x.label }))} apps={apps.map((a) => ({ key: a.key, name: a.name, home: a.home, prefixes: a.prefixes }))} /></Suspense>
              <Suspense><FlashToast /></Suspense>
              {oldApp && (
                <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <span className="min-w-0 flex-1"><b>New AMS app (version 2.0) is ready</b>, safer and built for the latest Android. Uninstall this app once, then install the new one. Your data stays in AMS.</span>
                  {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                  <a href="/app/AMS.apk" className="rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white">Download new app</a>
                </div>
              )}
              {!offFeature && <Suspense><SectionTabs sections={SECTIONS
                // In My Space (e.g. a manager's My team pages) HR's own tabs — shifts, machines, logs — stay hidden.
                .filter((sec) => current.key !== "me" || sec.app === "me" || !sec.tabs.some((t) => t.href.startsWith("/hr")))
                .map((sec) => ({ ...sec, tabs: sec.tabs.filter(tabAllowed) })).filter((sec) => sec.tabs.length > 1)} app={current.key} /></Suspense>}
              {offFeature ? <FeatureOff label={offFeature.label} canManage={user.isSuperAdmin || can(user, "settings.company", "edit")} /> : noMySpace ? (
                <div className="mx-auto mt-16 max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
                  <p className="text-lg font-semibold">My Space isn&apos;t part of your access</p>
                  <p className="mt-2 text-sm text-muted">Ask an administrator to give your role &ldquo;My Space&rdquo; in Settings → Access permissions.</p>
                </div>
              ) : children}
            </fieldset>
          </PageTransition>
        </MainWidth>
      </main>
      <CommandPalette pages={pages} />
      {popupPosts.length > 0 && <PostPopup posts={popupPosts} />}
      {popupPosts.length === 0 && whatsNew && <WhatsNewPop release={{ id: whatsNew.id, title: whatsNew.title, date: whatsNew.date, items: whatsNew.items.map((i) => ({ id: i.id, title: i.title, body: i.body, href: i.href })) }} />}
      {!user.viewAs && <IdleSignOut minutes={security.idleMinutes} signOut={logout} />}
    </div>
  );
}
