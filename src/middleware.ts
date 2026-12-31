import { NextResponse, type NextRequest } from "next/server";

// Cheap gate: no session cookie → login. Real validation happens server-side in getCurrentUser().
export function middleware(req: NextRequest) {
  const hasSession = req.cookies.has("tad_session");
  const isPublic = req.nextUrl.pathname === "/login" || req.nextUrl.pathname === "/verify-email" || req.nextUrl.pathname === "/set-password" || req.nextUrl.pathname.startsWith("/onboard/") || req.nextUrl.pathname.startsWith("/i/") || req.nextUrl.pathname.startsWith("/p/") || req.nextUrl.pathname.startsWith("/pp/") || req.nextUrl.pathname.startsWith("/o/") || req.nextUrl.pathname.startsWith("/d/") || req.nextUrl.pathname === "/api/status" || req.nextUrl.pathname === "/privacy" || req.nextUrl.pathname === "/tv" || req.nextUrl.pathname === "/terms";
  if (!hasSession && !isPublic) return NextResponse.redirect(new URL("/login", req.url));
  // "View as" is read-only: refuse every change (server actions and API writes) until the Super Admin exits.
  if (req.cookies.has("taa_view_as") && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !isPublic && !req.nextUrl.pathname.startsWith("/api/view-as")) {
    return new NextResponse("Read-only: you are viewing the app as another user. Exit “View as” to make changes.", { status: 403 });
  }
  // The layout reads this to pick the app (CRM/HR/…) and sidebar width before the page renders.
  const headers = new Headers(req.headers);
  headers.set("x-pathname", req.nextUrl.pathname);
  const res = NextResponse.next({ request: { headers } });
  // Sliding sign-in: once a day while AMS is used, the session cookie gets another 30 days (the server renews the
  // session itself in getCurrentUser), so a device that is used never signs out by itself.
  const token = req.cookies.get("tad_session")?.value;
  if (token && !req.cookies.has("tad_renewed")) {
    const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };
    res.cookies.set("tad_session", token, { ...opts, maxAge: 30 * 86_400 });
    res.cookies.set("tad_renewed", "1", { ...opts, maxAge: 86_400 });
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/|brand/|app/AMS.apk|app/AMS-Windows.exe|app/version.json|app/desktop-version.json|icon.png|manifest.webmanifest|sw.js|offline.html|api/cron|api/zameen/sync|api/webhooks|api/v1|api/rest/|api/mcp|api/version|ocr/|iclock|tutorials/).*)"],
};
