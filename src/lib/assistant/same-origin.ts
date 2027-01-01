/** Same-site only: the page's own fetch, never a form posted from another site. */
export function sameOrigin(req: Request) {
  const o = req.headers.get("origin");
  if (!o) return req.headers.get("sec-fetch-site") !== "cross-site";
  try { return new URL(o).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host")); } catch { return false; }
}

