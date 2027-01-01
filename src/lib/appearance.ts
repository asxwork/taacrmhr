// Client-safe appearance options. Accent palettes remap the --color-navy-* tokens used across the app.

/** Themes with what their preview shows: page background, cards, text. */
export const THEMES = [
  { value: "light", label: "Light", canvas: "#f6f7f9", card: "#ffffff", text: "#0f1a2a" },
  { value: "soft", label: "Soft grey", canvas: "#e3e8ee", card: "#ffffff", text: "#0f1a2a" },
  { value: "sand", label: "Sand", canvas: "#efe8dc", card: "#fffdf8", text: "#2a2117" },
  { value: "contrast", label: "Night & Day", canvas: "#0e1a2b", card: "#ffffff", text: "#0f1a2a" },
  { value: "dark", label: "Dark", canvas: "#0b1420", card: "#121d2b", text: "#e6ebf2" },
  { value: "system", label: "Match device", canvas: "linear-gradient(90deg,#f6f7f9 50%,#0b1420 50%)", card: "#ffffff", text: "#0f1a2a" },
] as const;

export const DENSITIES = [
  { value: "comfortable", label: "Comfortable", hint: "Roomy, easy to read" },
  { value: "compact", label: "Compact", hint: "Smaller text and spacing: more on screen" },
] as const;

export const ACCENTS = [
  { value: "navy", label: "Navy", shades: ["#06111d", "#0a223c", "#12304f", "#1c3f63"] },
  { value: "midnight", label: "Midnight", shades: ["#020617", "#0f172a", "#1e293b", "#334155"] },
  { value: "royal", label: "Royal", shades: ["#0b1437", "#1e3a8a", "#1d4ed8", "#2563eb"] },
  { value: "emerald", label: "Emerald", shades: ["#022c22", "#064e3b", "#065f46", "#047857"] },
  { value: "maroon", label: "Maroon", shades: ["#2a0a10", "#5b1220", "#7a1a2c", "#9b2338"] },
  { value: "charcoal", label: "Charcoal", shades: ["#0b0b0f", "#18181b", "#27272a", "#3f3f46"] },
  { value: "teal", label: "Teal", shades: ["#042f2e", "#134e4a", "#115e59", "#0f766e"] },
  { value: "plum", label: "Plum", shades: ["#1e0b2e", "#3b0764", "#581c87", "#6b21a8"] },
  { value: "ocean", label: "Ocean", shades: ["#05202e", "#0c4a6e", "#075985", "#0369a1"] },
  { value: "copper", label: "Copper", shades: ["#2a1308", "#5c2c0f", "#7c3a12", "#9a4a18"] },
] as const;

/** Preset wallpapers are pure CSS so they cost nothing to load. Uploaded ones are stored as "upload:<path>". */
export const WALLPAPERS = [
  { value: "none", label: "None", css: "none" },
  { value: "dawn", label: "Dawn", css: "linear-gradient(135deg, #fdf6e3 0%, #f5e1b8 45%, #e8eef6 100%)" },
  { value: "harbour", label: "Harbour", css: "linear-gradient(160deg, #0a223c 0%, #1c3f63 55%, #b8894a 140%)" },
  { value: "mist", label: "Mist", css: "radial-gradient(circle at 20% 20%, #e0e7ff 0, transparent 40%), radial-gradient(circle at 80% 0%, #fde68a 0, transparent 35%), linear-gradient(180deg, #f8fafc, #eef2f7)" },
  { value: "skyline", label: "Skyline", css: "linear-gradient(0deg, rgba(10,34,60,.06) 1px, transparent 1px) 0 0 / 28px 28px, linear-gradient(90deg, rgba(10,34,60,.06) 1px, transparent 1px) 0 0 / 28px 28px, linear-gradient(180deg, #eef3f8, #f8fafc)" },
  { value: "gold", label: "Gold leaf", css: "linear-gradient(120deg, #f7fecf 0%, #f9c877 50%, #8c6a45 120%)" },
  { value: "night", label: "Night", css: "radial-gradient(circle at 70% 10%, #1c3f63 0, transparent 45%), linear-gradient(180deg, #06111d, #0a223c)" },
] as const;

// ─── Detailed look options (Settings → Company → Appearance, and each person's My profile) ───
/** Highlight colours: the gold used for active menu items, main buttons (when chosen), bars and badges. */
export const HIGHLIGHTS = [
  { value: "gold", label: "Gold", hex: "#d9ad5b" },
  { value: "champagne", label: "Champagne", hex: "#e0b47a" },
  { value: "sapphire", label: "Sapphire", hex: "#4f7cff" },
  { value: "emerald", label: "Emerald", hex: "#10b981" },
  { value: "teal", label: "Teal", hex: "#1fb5a5" },
  { value: "rose", label: "Rose", hex: "#f43f5e" },
  { value: "violet", label: "Violet", hex: "#8b5cf6" },
  { value: "copper", label: "Copper", hex: "#d97745" },
  { value: "silver", label: "Silver", hex: "#a7b1c2" },
] as const;

/** Each option: its choices (first = default). "look" classic = AMS exactly as before. */
export const UI_OPTIONS = {
  look: { label: "Style", choices: [["polished", "New look", "Polished cards, glow, gradient sidebar"], ["classic", "Old look", "AMS as it was before"]] },
  buttons: { label: "Main buttons", choices: [["highlight", "Highlight colour", "Gold (or your highlight) buttons"], ["accent", "Accent colour", "Navy (or your accent) buttons"]] },
  sidebar: { label: "Sidebar", choices: [["gradient", "Gradient", "Soft fade from top to bottom"], ["solid", "Solid", "One flat colour"], ["deep", "Extra dark", "Nearly black"]] },
  corners: { label: "Corners", choices: [["round", "Round", ""], ["normal", "Normal", ""], ["sharp", "Sharp", ""], ["extra", "Extra round", ""]] },
  shadows: { label: "Card shadows", choices: [["soft", "Soft", ""], ["flat", "Flat", "No shadow, just a border"], ["deep", "Deep", "Cards float more"]] },
  text: { label: "Text size", choices: [["normal", "Normal", ""], ["small", "Small", ""], ["large", "Large", ""], ["xl", "Extra large", ""]] },
  headings: { label: "Page titles", choices: [["serif", "Elegant (serif)", ""], ["sans", "Modern (plain)", ""]] },
  glow: { label: "Page background glow", choices: [["brand", "Brand (blue and warm)", ""], ["app", "Each app's colour", ""], ["off", "Off", "Plain background"]] },
  stripes: { label: "Table rows", choices: [["off", "Plain", ""], ["on", "Striped", "Every other row tinted"]] },
  tints: { label: "Card tints", choices: [["off", "White cards", ""], ["on", "Coloured tints", "Side-by-side cards get soft colours"]] },
  motion: { label: "Animations", choices: [["on", "On", ""], ["off", "Off", "Nothing moves or fades"]] },
} as const;
export type UiKey = keyof typeof UI_OPTIONS;
export type UiPrefs = { [K in UiKey]: string } & { highlight: string };
export const DEFAULT_UI: UiPrefs = { ...Object.fromEntries(Object.entries(UI_OPTIONS).map(([k, o]) => [k, o.choices[0][0]])) as { [K in UiKey]: string }, highlight: "gold" };

/** Keeps only known keys with allowed values (highlight may also be a #rrggbb colour). */
export function cleanUi(raw: unknown): Partial<UiPrefs> {
  let j: Record<string, unknown> = {};
  try { j = typeof raw === "string" ? JSON.parse(raw) : (raw as Record<string, unknown>) ?? {}; } catch { j = {}; }
  const out: Partial<UiPrefs> = {};
  for (const [k, o] of Object.entries(UI_OPTIONS)) { const v = j[k]; if (typeof v === "string" && o.choices.some((c) => c[0] === v)) out[k as UiKey] = v; }
  const h = j.highlight;
  if (typeof h === "string" && (HIGHLIGHTS.some((x) => x.value === h) || /^#[0-9a-f]{6}$/i.test(h))) out.highlight = h.toLowerCase();
  return out;
}
export function highlightHex(v: string) { return v.startsWith("#") ? v : HIGHLIGHTS.find((h) => h.value === v)?.hex ?? HIGHLIGHTS[0].hex; }
/** Black or white text on the highlight colour, whichever reads better. */
export function onColor(hex: string) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#1d1505" : "#ffffff";
}
/** data-* attributes for <html> (CSS in globals.css reads them). */
export function uiAttrs(u: UiPrefs): Record<string, string> {
  return { "data-look": u.look, "data-buttons": u.buttons, "data-sidebar-style": u.sidebar, "data-corners": u.corners, "data-shadows": u.shadows, "data-text": u.text, "data-headings": u.headings, "data-glow": u.glow, "data-stripes": u.stripes, "data-tints": u.tints, "data-motion": u.motion, "data-hl": u.highlight === "gold" ? "gold" : "custom" };
}

export type Appearance = { theme: string; accent: string; wallpaper: string; density: string; ui: UiPrefs };
export const DEFAULT_APPEARANCE: Appearance = { theme: "light", accent: "navy", wallpaper: "none", density: "comfortable", ui: DEFAULT_UI };

export function wallpaperCss(value: string, fileUrl: (p: string) => string) {
  if (value.startsWith("upload:")) return `url("${fileUrl(value.slice(7))}") center / cover no-repeat`;
  return WALLPAPERS.find((w) => w.value === value)?.css ?? "none";
}

/** Inline CSS variables for <html>: accent palette + wallpaper. */
export function appearanceStyle(a: Appearance, fileUrl: (p: string) => string): Record<string, string> {
  const accent = ACCENTS.find((x) => x.value === a.accent) ?? ACCENTS[0];
  const [c950, c900, c800, c700] = accent.shades;
  return {
    "--color-navy-950": c950,
    "--color-navy-900": c900,
    "--color-navy-800": c800,
    "--color-navy-700": c700,
    "--wallpaper": wallpaperCss(a.wallpaper, fileUrl),
    "--hl": highlightHex(a.ui.highlight),
    "--hl-ink": onColor(highlightHex(a.ui.highlight)),
  };
}
