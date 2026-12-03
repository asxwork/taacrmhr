// Database passwords often contain characters that break a connection link (| / # ? @ :). This writes the user name
// and password in the link's safe form, so a password typed as-is in hPanel still works. Plain JS: used by the
// build script and the app.
export function fixDbUrl(raw) {
  const url = (raw ?? "").trim();
  const m = url.match(/^(mysql:\/\/)(.*)@([^@/]+(?::\d+)?)(\/[^?#]*)?(\?.*)?$/s);
  if (!m) return url;
  const [, scheme, cred, host, dbPath = "", query = ""] = m;
  const i = cred.indexOf(":");
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const user = i < 0 ? cred : cred.slice(0, i), pass = i < 0 ? null : cred.slice(i + 1);
  const safe = `${encodeURIComponent(dec(user))}${pass == null ? "" : `:${encodeURIComponent(dec(pass))}`}`;
  return `${scheme}${safe}@${host}${dbPath}${query}`;
}
