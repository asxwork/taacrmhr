// Company terms everyone accepts before using AMS (HR → Settings → Terms on first login). Raising the version asks
// everyone again; each acceptance keeps the version, time and IP on the user.
import { db } from "./db";
import { memo, forget } from "./memo";

export const TERMS_KEYS = { on: "terms.on", title: "terms.title", text: "terms.text", version: "terms.version" } as const;

export type Terms = { on: boolean; title: string; text: string; version: number };

export function termsSettings(): Promise<Terms> {
  return memo("setting:terms", 60_000, async () => {
    const rows = await db.setting.findMany({ where: { key: { in: Object.values(TERMS_KEYS) } } });
    const get = (k: string) => rows.find((r) => r.key === k)?.value ?? "";
    return { on: get(TERMS_KEYS.on) === "1", title: get(TERMS_KEYS.title) || "Company terms and policies", text: get(TERMS_KEYS.text), version: Number(get(TERMS_KEYS.version)) || 1 };
  });
}

export const forgetTerms = () => forget("setting:terms");

/** Must this person accept the terms before going on? Super Admins and "view as" sessions never are asked. */
export function needsTerms(user: { isSuperAdmin: boolean; termsVersion?: number | null; viewAs?: unknown }, t: Terms) {
  return t.on && !!t.text.trim() && !user.isSuperAdmin && !user.viewAs && (user.termsVersion ?? null) !== t.version;
}
