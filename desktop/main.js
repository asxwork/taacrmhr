// AMS for Windows: a window onto the live AMS (ams.theadvisorassociates.com). Nothing is copied to the PC, so it always
// shows the latest code (GitHub → Hostinger deploy) and the same live data as the website and phones.
// v1.2: Chrome-style tabs (pinned tabs, right-click menu, drag a tab out into its own window, hover preview, tab search,
// coloured by app), split view, Windows pop-up notifications with an unread badge, tray icon, start with Windows,
// Ctrl+Alt+A from anywhere, and it updates itself.
const { app, BaseWindow, WebContentsView, shell, Menu, Tray, Notification, nativeImage, session, ipcMain, nativeTheme, globalShortcut, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn } = require("node:child_process");

const HOME = process.env.AMS_URL || "https://ams.theadvisorassociates.com";
const HOST = new URL(HOME).host;
const STRIP = 38;
const NAVY = "#0A223C";
const ICON = path.join(__dirname, "build", "icon.png");
const PORTABLE = process.env.PORTABLE_EXECUTABLE_FILE || null; // the AMS-Windows.exe the user double-clicked

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.commandLine.appendSwitch("enable-gpu-rasterization");

// ─── Settings (tabs, window size, tray, start with Windows) ─────────────────────────────────────────────
const file = (n) => path.join(app.getPath("userData"), n);
let prefs = { tray: true, startup: false, notify: true, bounds: null };
const loadPrefs = () => { try { prefs = { ...prefs, ...JSON.parse(fs.readFileSync(file("settings.json"), "utf8")) }; } catch {} };
const savePrefs = () => { try { fs.writeFileSync(file("settings.json"), JSON.stringify(prefs)); } catch {} };

const isAms = (url) => { try { return new URL(url).host === HOST; } catch { return false; } };
/** Which part of AMS a page is in, for the tab colour. */
function section(url) {
  try {
    const p = new URL(url).pathname.split("/")[1] || "";
    if (/^(leads|crm|deals|reports|meetings|day|clients)$/.test(p)) return "crm";
    if (/^(hr|me|approvals|people)$/.test(p)) return "hr";
    if (/^(finance|invoices|payroll)$/.test(p)) return "finance";
    if (/^(calls|dialer)$/.test(p)) return "calls";
    if (/^(inventory|listings|projects|areas)$/.test(p)) return "inventory";
    if (/^(chat|messenger)$/.test(p)) return "chat";
    if (/^settings$/.test(p)) return "settings";
  } catch {}
  return "home";
}

// ─── Windows and tabs ────────────────────────────────────────────────────────────────────────────────
/** @typedef {{ id: number, view: any, title: string, url: string, loading: boolean, pinned: boolean, thumb: string | null }} Tab */
/** @typedef {{ win: any, strip: any, tabs: Tab[], active: number, split: number | null, overlay: boolean }} Win */
/** @type {Win[]} */
const wins = [];
let nextTab = 1;
const closed = []; // recently closed tab URLs (Ctrl+Shift+T)
let quitting = false;
let updateReady = null;

const ofTab = (id) => { for (const w of wins) { const i = w.tabs.findIndex((t) => t.id === id); if (i >= 0) return { w, i, t: w.tabs[i] }; } return null; };
const focused = () => wins.find((w) => w.win.isFocused()) ?? wins[0];

function layout(w) {
  const { width, height } = w.win.getContentBounds();
  const h = Math.max(0, height - STRIP);
  w.strip.setBounds({ x: 0, y: 0, width, height: w.overlay ? Math.min(height, STRIP + 380) : STRIP });
  const a = w.tabs[w.active];
  const right = w.split != null ? w.tabs.find((t) => t.id === w.split && t !== a) : null;
  for (const t of w.tabs) {
    if (t === a) t.view.setBounds(right ? { x: 0, y: STRIP, width: Math.floor(width / 2) - 1, height: h } : { x: 0, y: STRIP, width, height: h });
    else if (t === right) t.view.setBounds({ x: Math.floor(width / 2) + 1, y: STRIP, width: width - Math.floor(width / 2) - 1, height: h });
    else t.view.setBounds({ x: 0, y: STRIP, width: 0, height: 0 });
  }
}

function send(w) {
  if (!w || w.strip.webContents.isDestroyed()) return;
  const a = w.tabs[w.active];
  w.strip.webContents.send("tabs", {
    tabs: w.tabs.map((t) => ({ id: t.id, title: t.title || "AMS", loading: t.loading, pinned: t.pinned, section: section(t.url), split: w.split === t.id })),
    active: a ? a.id : null,
    canBack: !!a && a.view.webContents.navigationHistory.canGoBack(),
    canForward: !!a && a.view.webContents.navigationHistory.canGoForward(),
    update: updateReady ? updateReady.version : null,
  });
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const data = wins.map((w) => ({ active: w.active, tabs: w.tabs.filter((t) => isAms(t.url)).map((t) => ({ url: t.url, pinned: t.pinned })) }));
    try { fs.writeFileSync(file("tabs.json"), JSON.stringify({ windows: data })); } catch {}
    const w = wins[0];
    if (w && !w.win.isMaximized() && !w.win.isMinimized()) { prefs.bounds = w.win.getBounds(); savePrefs(); }
  }, 600);
}

function capture(t) {
  // A small picture of the page for the hover preview, taken when you leave the tab.
  if (!t || t.view.webContents.isDestroyed()) return;
  t.view.webContents.capturePage().then((img) => { if (!img.isEmpty()) t.thumb = img.resize({ width: 280 }).toDataURL(); }).catch(() => {});
}

function keys(wc) {
  wc.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    const w = wins.find((x) => x.strip.webContents === wc || x.tabs.some((t) => t.view.webContents === wc));
    if (!w) return;
    const k = i.key.toLowerCase();
    const t = w.tabs[w.active];
    const run = (fn) => { e.preventDefault(); fn(); };
    const nav = t?.view.webContents.navigationHistory;
    if (i.key === "F5" || (i.control && k === "r")) return run(() => t && (i.shift ? t.view.webContents.reloadIgnoringCache() : t.view.webContents.reload()));
    if (i.alt && i.key === "ArrowLeft") return run(() => nav?.canGoBack() && nav.goBack());
    if (i.alt && i.key === "ArrowRight") return run(() => nav?.canGoForward() && nav.goForward());
    if (i.key === "F11") return run(() => w.win.setFullScreen(!w.win.isFullScreen()));
    if (!i.control) return;
    if (k === "t" && i.shift) return run(() => { const u = closed.pop(); if (u) openTab(w, u); });
    if (k === "t") return run(() => openTab(w, HOME));
    if (k === "n" && !i.shift) return run(() => newWindow([{ url: HOME }]));
    if (k === "w") return run(() => t && closeTab(t.id));
    if (k === "a" && i.shift) return run(() => toggleOverlay(w, "search"));
    if (k === "s" && i.shift) return run(() => toggleSplit(w));
    if (i.key === "Tab") return run(() => w.tabs.length && select(w, (w.active + (i.shift ? -1 : 1) + w.tabs.length) % w.tabs.length));
    if (/^[1-9]$/.test(i.key)) return run(() => select(w, i.key === "9" ? w.tabs.length - 1 : Math.min(w.tabs.length - 1, Number(i.key) - 1)));
    if (k === "=" || k === "+") return run(() => t && t.view.webContents.setZoomLevel(Math.min(5, t.view.webContents.getZoomLevel() + 0.5)));
    if (k === "-") return run(() => t && t.view.webContents.setZoomLevel(Math.max(-3, t.view.webContents.getZoomLevel() - 0.5)));
    if (k === "0") return run(() => t && t.view.webContents.setZoomLevel(0));
    if (k === "p") return run(() => t && t.view.webContents.print());
  });
}

function makeTab(url, pinned = false) {
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false } });
  view.setBackgroundColor("#F4F6FA");
  /** @type {Tab} */
  const tab = { id: nextTab++, view, title: "AMS", url, loading: true, pinned, thumb: null };
  const wc = view.webContents;
  keys(wc);
  const here = () => ofTab(tab.id);
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    if (u.startsWith("blob:") || u === "about:blank") return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON } };
    if (!isAms(u)) { shell.openExternal(u); return { action: "deny" }; }
    const h = here();
    if (h) { if (disposition === "new-window") newWindow([{ url: u }]); else openTab(h.w, u, { focus: disposition !== "background-tab", at: h.i + 1 }); }
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, u) => { if (!isAms(u) && !u.startsWith("blob:") && !u.startsWith("file:")) { e.preventDefault(); shell.openExternal(u); } });
  wc.on("page-title-updated", (_e, title) => {
    tab.title = title.replace(/\s*[·|–-]\s*The Advisor Associates\s*$/, "") || "AMS";
    const h = here(); if (h) { send(h.w); if (h.i === h.w.active) h.w.win.setTitle(`${tab.title} · AMS`); }
  });
  wc.on("did-start-loading", () => { tab.loading = true; send(here()?.w); });
  wc.on("did-stop-loading", () => { tab.loading = false; send(here()?.w); });
  const moved = (u) => { if (isAms(u)) tab.url = u; send(here()?.w); save(); };
  wc.on("did-navigate", (_e, u) => moved(u));
  wc.on("did-navigate-in-page", (_e, u, main) => { if (main) moved(u); });
  wc.on("did-fail-load", (_e, code, _d, u, isMain) => { if (isMain && code !== -3) wc.loadFile(path.join(__dirname, "offline.html"), { query: { u: u || HOME } }); });
  wc.on("render-process-gone", () => wc.reload());
  // Right-click on the page: the usual copy / paste / open link in new tab.
  wc.on("context-menu", (_e, p) => {
    const items = [];
    if (p.linkURL && isAms(p.linkURL)) items.push({ label: "Open link in new tab", click: () => { const h = here(); if (h) openTab(h.w, p.linkURL, { focus: false, at: h.i + 1 }); } },
      { label: "Open link in split view", click: () => { const h = here(); if (h) { const t = openTab(h.w, p.linkURL, { focus: false, at: h.i + 1 }); h.w.split = t.id; layout(h.w); send(h.w); } } },
      { label: "Open link in new window", click: () => newWindow([{ url: p.linkURL }]) }, { type: "separator" });
    if (p.linkURL) items.push({ label: "Copy link", click: () => require("electron").clipboard.writeText(p.linkURL) }, { type: "separator" });
    if (p.isEditable) items.push({ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" });
    else if (p.selectionText) items.push({ role: "copy" });
    items.push({ type: "separator" }, { label: "Back", enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: "Reload", click: () => wc.reload() }, { label: "Print…", click: () => wc.print() });
    Menu.buildFromTemplate(items.filter((x, i, a) => !(x.type === "separator" && (i === 0 || a[i - 1]?.type === "separator")))).popup();
  });
  wc.loadURL(url);
  return tab;
}

function attach(w, tab, { focus = true, at } = {}) {
  let index = at ?? w.tabs.length;
  if (!tab.pinned) index = Math.max(index, w.tabs.filter((t) => t.pinned).length); // pinned tabs stay on the left
  w.tabs.splice(index, 0, tab);
  w.win.contentView.addChildView(tab.view, 0);
  if (focus || w.active < 0) select(w, index);
  else { if (index <= w.active) w.active++; layout(w); send(w); }
  save();
}

function openTab(w, url, opts = {}) { const t = makeTab(url, opts.pinned); attach(w, t, opts); return t; }

function detach(w, i) {
  const [t] = w.tabs.splice(i, 1);
  w.win.contentView.removeChildView(t.view);
  if (w.split === t.id) w.split = null;
  if (w.active >= w.tabs.length || i < w.active) w.active = Math.max(0, w.active - 1);
  return t;
}

function closeTab(id) {
  const h = ofTab(id); if (!h) return;
  const { w, i, t } = h;
  if (w.tabs.length === 1) {
    if (wins.length > 1) { w.win.close(); return; }
    t.view.webContents.loadURL(HOME); return; // the last tab goes home instead of closing AMS
  }
  closed.push(t.url);
  detach(w, i);
  t.view.webContents.close();
  select(w, w.active);
  save();
}

function select(w, i) {
  const t = w.tabs[i]; if (!t) return;
  const prev = w.tabs[w.active];
  if (prev && prev !== t) capture(prev);
  // Picking a tab that isn't half of the split ends the split.
  if (w.split != null && t.id !== w.split && prev && prev.id !== w.split && w.tabs[i] !== prev) w.split = null;
  if (w.split === t.id && prev) w.split = prev.id; // clicking the right half swaps focus, keeps the pair
  w.active = i;
  layout(w);
  t.view.webContents.focus();
  w.win.setTitle(`${t.title} · AMS`);
  send(w); save();
}

function toggleSplit(w, otherId) {
  if (w.split != null && otherId == null) { w.split = null; layout(w); send(w); return; }
  const a = w.tabs[w.active];
  const other = otherId != null ? w.tabs.find((t) => t.id === otherId) : w.tabs[w.active + 1] ?? w.tabs[w.active - 1];
  if (!a || !other || other === a) { const t = openTab(w, HOME, { focus: false, at: w.active + 1 }); w.split = t.id; }
  else w.split = other.id;
  layout(w); send(w);
}

function toggleOverlay(w, kind, payload) {
  w.overlay = !!kind;
  layout(w);
  if (kind) { w.win.contentView.removeChildView(w.strip); w.win.contentView.addChildView(w.strip); } // on top of the page
  w.strip.webContents.send("overlay", kind ? { kind, ...payload } : null);
}

function newWindow(tabs, { bounds, show = true } = {}) {
  const b = bounds ?? (wins.length ? undefined : prefs.bounds) ?? undefined;
  const win = new BaseWindow({
    width: b?.width ?? 1400, height: b?.height ?? 900, x: b?.x, y: b?.y, minWidth: 420, minHeight: 600, show: false,
    title: "AMS", icon: ICON, backgroundColor: NAVY,
    titleBarStyle: "hidden", titleBarOverlay: { color: NAVY, symbolColor: "#FFFFFF", height: STRIP },
  });
  const strip = new WebContentsView({ webPreferences: { preload: path.join(__dirname, "tabs-preload.js"), contextIsolation: true, sandbox: true } });
  strip.setBackgroundColor("#00000000");
  win.contentView.addChildView(strip);
  /** @type {Win} */
  const w = { win, strip, tabs: [], active: -1, split: null, overlay: false };
  wins.push(w);
  strip.webContents.loadFile(path.join(__dirname, "tabs.html"));
  keys(strip.webContents);
  strip.webContents.once("did-finish-load", () => { if (show) { if (!bounds && !b) win.maximize(); win.show(); } send(w); });
  for (const x of tabs) { if (x.tab) attach(w, x.tab, { focus: true }); else openTab(w, x.url, { focus: !!x.focus || tabs.length === 1, pinned: x.pinned }); }
  if (w.active < 0 && w.tabs.length) select(w, 0);
  win.on("resize", () => { layout(w); save(); });
  win.on("move", save);
  win.on("focus", () => w.tabs[w.active]?.view.webContents.focus());
  win.on("close", (e) => {
    // Closing the last window keeps AMS running in the tray (so notifications still come), unless you chose Quit.
    if (!quitting && prefs.tray && wins.length === 1) { e.preventDefault(); win.hide(); trayHint(); return; }
  });
  win.on("closed", () => {
    const i = wins.indexOf(w); if (i >= 0) wins.splice(i, 1);
    for (const t of w.tabs) { if (!t.view.webContents.isDestroyed()) t.view.webContents.close(); }
    save();
  });
  return w;
}

function showMain() {
  const w = wins[0] ?? newWindow([{ url: HOME }]);
  if (!w.win.isVisible()) w.win.show();
  if (w.win.isMinimized()) w.win.restore();
  w.win.focus();
  return w;
}

// ─── Tab strip messages ──────────────────────────────────────────────────────────────────────────────
ipcMain.on("tab", (e, msg) => {
  const w = wins.find((x) => x.strip.webContents === e.sender); if (!w) return;
  const h = msg.id != null ? ofTab(msg.id) : null;
  const a = w.tabs[w.active];
  switch (msg.do) {
    case "select": return h && select(h.w, h.i);
    case "close": return closeTab(msg.id);
    case "new": return openTab(w, HOME);
    case "back": return a?.view.webContents.navigationHistory.canGoBack() && a.view.webContents.navigationHistory.goBack();
    case "forward": return a?.view.webContents.navigationHistory.canGoForward() && a.view.webContents.navigationHistory.goForward();
    case "reload": return a?.view.webContents.reload();
    case "home": return a?.view.webContents.loadURL(HOME);
    case "update": return applyUpdate();
    case "unsplit": w.split = null; layout(w); send(w); return;
    case "move": {
      if (!h || h.w !== w) return;
      const cur = w.tabs[w.active];
      const [t] = w.tabs.splice(h.i, 1);
      const pins = w.tabs.filter((x) => x.pinned).length;
      const to = Math.max(t.pinned ? 0 : pins, Math.min(t.pinned ? pins : w.tabs.length, msg.to));
      w.tabs.splice(to, 0, t);
      w.active = w.tabs.indexOf(cur);
      send(w); save(); return;
    }
    case "tearoff": {
      // A tab dragged out of the strip opens in its own window where it was dropped.
      if (!h) return;
      const { x, y } = screen.getCursorScreenPoint();
      if (h.w.tabs.length === 1) { h.w.win.setPosition(Math.max(0, x - 120), Math.max(0, y - 18)); return; }
      const t = detach(h.w, h.i); select(h.w, h.w.active);
      const size = h.w.win.getBounds();
      newWindow([{ tab: t }], { bounds: { x: Math.max(0, x - 120), y: Math.max(0, y - 18), width: Math.round(size.width * 0.8), height: Math.round(size.height * 0.8) } });
      return;
    }
    case "peek": {
      if (!h || h.i === w.active) return toggleOverlay(w, null);
      return toggleOverlay(w, "peek", { id: h.t.id, x: msg.x, title: h.t.title, url: h.t.url.replace(/^https?:\/\/[^/]+/, "") || "/", thumb: h.t.thumb });
    }
    case "unpeek": return w.overlay && toggleOverlay(w, null);
    case "search": return toggleOverlay(w, "search", { all: wins.flatMap((x, wi) => x.tabs.map((t) => ({ id: t.id, title: t.title, url: t.url.replace(/^https?:\/\/[^/]+/, "") || "/", section: section(t.url), win: wi + 1 }))) });
    case "goto": { toggleOverlay(w, null); if (h) { select(h.w, h.i); h.w.win.show(); h.w.win.focus(); } return; }
    case "menu": return h && tabMenu(h);
    case "barmenu": return appMenu(w);
  }
});

function tabMenu({ w, i, t }) {
  const others = w.tabs.filter((x) => x !== t);
  Menu.buildFromTemplate([
    { label: "New tab to the right", click: () => openTab(w, HOME, { at: i + 1 }) },
    { label: "Reload", click: () => t.view.webContents.reload() },
    { label: "Duplicate", click: () => openTab(w, t.url, { at: i + 1 }) },
    { label: t.pinned ? "Unpin" : "Pin", click: () => { t.pinned = !t.pinned; const cur = w.tabs[w.active]; w.tabs.splice(w.tabs.indexOf(t), 1); const pins = w.tabs.filter((x) => x.pinned).length; w.tabs.splice(t.pinned ? pins : pins, 0, t); w.active = w.tabs.indexOf(cur); send(w); save(); } },
    { type: "separator" },
    { label: w.split === t.id || (w.split != null && w.tabs[w.active] === t) ? "Close split view" : "Open in split view", enabled: w.tabs.length > 1 || true,
      click: () => { if (w.split === t.id || (w.split != null && w.tabs[w.active] === t)) { w.split = null; layout(w); send(w); } else if (w.tabs[w.active] === t) toggleSplit(w); else toggleSplit(w, t.id); } },
    { label: "Move to new window", enabled: w.tabs.length > 1, click: () => { const x = detach(w, w.tabs.indexOf(t)); select(w, w.active); newWindow([{ tab: x }], { bounds: { ...w.win.getBounds(), x: w.win.getBounds().x + 40, y: w.win.getBounds().y + 40 } }); } },
    ...(wins.length > 1 ? [{ label: "Move to window", submenu: wins.filter((x) => x !== w).map((x, n) => ({ label: `Window ${n + 1}: ${x.tabs[x.active]?.title ?? "AMS"}`, click: () => { const tab = detach(w, w.tabs.indexOf(t)); if (w.tabs.length) select(w, w.active); else w.win.close(); attach(x, tab); x.win.focus(); } })) }] : []),
    { type: "separator" },
    { label: "Close", accelerator: "Ctrl+W", click: () => closeTab(t.id) },
    { label: "Close other tabs", enabled: others.some((x) => !x.pinned), click: () => others.filter((x) => !x.pinned).forEach((x) => closeTab(x.id)) },
    { label: "Close tabs to the right", enabled: i < w.tabs.length - 1, click: () => w.tabs.slice(i + 1).filter((x) => !x.pinned).forEach((x) => closeTab(x.id)) },
    { label: "Reopen closed tab", accelerator: "Ctrl+Shift+T", enabled: closed.length > 0, click: () => { const u = closed.pop(); if (u) openTab(w, u); } },
  ]).popup({ window: w.win });
}

function appMenu(w) {
  Menu.buildFromTemplate([
    { label: "New tab", accelerator: "Ctrl+T", click: () => openTab(w, HOME) },
    { label: "New window", accelerator: "Ctrl+N", click: () => newWindow([{ url: HOME }]) },
    { label: "Search open tabs", accelerator: "Ctrl+Shift+A", click: () => toggleOverlay(w, "search") },
    { label: w.split != null ? "Close split view" : "Split view", accelerator: "Ctrl+Shift+S", click: () => toggleSplit(w) },
    { type: "separator" },
    ...settingsItems(),
    { type: "separator" },
    { label: `AMS ${app.getVersion()} · check for updates`, click: () => checkUpdate(true) },
    { label: "Quit AMS", click: quit },
  ]).popup({ window: w.win });
}

function settingsItems() {
  return [
    { label: "Windows pop-up notifications", type: "checkbox", checked: prefs.notify, click: (m) => { prefs.notify = m.checked; savePrefs(); } },
    { label: "Keep running in the tray when closed", type: "checkbox", checked: prefs.tray, click: (m) => { prefs.tray = m.checked; savePrefs(); } },
    { label: "Start with Windows", type: "checkbox", checked: prefs.startup, click: (m) => { prefs.startup = m.checked; savePrefs(); startup(); } },
  ];
}

// ─── Tray, start with Windows, Ctrl+Alt+A ────────────────────────────────────────────────────────────
let tray = null, hinted = false;
function makeTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip("AMS");
  tray.on("click", showMain);
  const rebuild = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open AMS", click: showMain },
    { label: "New tab", click: () => openTab(showMain(), HOME) },
    { type: "separator" }, ...settingsItems(), { type: "separator" },
    { label: "Quit AMS", click: quit },
  ]));
  rebuild();
  tray.on("right-click", rebuild);
}
function trayHint() {
  if (hinted || !Notification.isSupported()) return;
  hinted = true;
  new Notification({ title: "AMS is still running", body: "It's in the tray by the clock, so you still get notifications. Right-click it to quit.", icon: ICON, silent: true }).show();
}
function startup() {
  app.setLoginItemSettings({ openAtLogin: prefs.startup, path: PORTABLE || process.execPath, args: ["--hidden"] });
}
function quit() { quitting = true; save(); app.quit(); }

// ─── Notifications and unread badge ──────────────────────────────────────────────────────────────────
function dot(n) {
  // A red circle for the taskbar icon (no image files needed).
  const s = 16, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5), o = (y * s + x) * 4;
    if (d <= 7.5) { buf[o] = 0x3b; buf[o + 1] = 0x30; buf[o + 2] = 0xe0; buf[o + 3] = 255; }
    if (d <= 2.2 && n > 0) { buf[o] = buf[o + 1] = buf[o + 2] = 255; }
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}
let lastSeen = undefined, lastBadge = -1;
async function pulse() {
  try {
    const r = await session.defaultSession.fetch(`${HOME}/api/notifications/pulse`, { credentials: "include", cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    const n = (d.unread || 0) + Math.max(0, d.chat || 0);
    if (n !== lastBadge) {
      lastBadge = n;
      for (const w of wins) w.win.setOverlayIcon?.(n ? dot(n) : null, n ? `${n} unread` : "");
      tray?.setToolTip(n ? `AMS · ${n} unread` : "AMS");
    }
    const latest = d.latest;
    if (lastSeen !== undefined && latest && latest.id !== lastSeen && prefs.notify && Notification.isSupported()) {
      const anyFocused = wins.some((w) => w.win.isFocused());
      if (!anyFocused) {
        const note = new Notification({ title: latest.title, body: latest.body || "Open AMS to see it", icon: ICON, urgency: latest.priority === "urgent" ? "critical" : "normal" });
        note.on("click", () => { const w = showMain(); openTab(w, latest.link ? new URL(latest.link, HOME).toString() : `${HOME}/notifications`); });
        note.show();
        if (latest.priority !== "normal") wins.forEach((w) => w.win.flashFrame(true));
      }
    }
    lastSeen = latest?.id ?? null;
  } catch {}
}

// ─── Updates itself ──────────────────────────────────────────────────────────────────────────────────
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate(manual = false) {
  try {
    const r = await session.defaultSession.fetch(`${HOME}/app/desktop-version.json`, { cache: "no-store" });
    const v = await r.json();
    if (!v?.version || !newer(v.version, app.getVersion())) {
      if (manual) new Notification({ title: "AMS is up to date", body: `You have version ${app.getVersion()}.`, icon: ICON, silent: true }).show();
      return;
    }
    if (!PORTABLE) { if (manual) shell.openExternal(v.url); return; }
    const target = path.join(path.dirname(PORTABLE), "AMS-Windows.update.exe");
    if (!(updateReady && updateReady.version === v.version)) {
      const res = await session.defaultSession.fetch(v.url, { cache: "no-store" });
      if (!res.ok) return;
      fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()));
      updateReady = { version: v.version, file: target, notes: v.notes };
    }
    wins.forEach(send);
    if (manual) applyUpdate();
  } catch {}
}
function applyUpdate() {
  if (!updateReady || !PORTABLE) return;
  // A small script swaps in the new AMS-Windows.exe once this one has closed, then starts it again.
  const cmd = path.join(os.tmpdir(), "ams-update.cmd");
  fs.writeFileSync(cmd, [
    "@echo off", "set n=0", ":retry", "timeout /t 2 /nobreak >nul",
    `move /y "${updateReady.file}" "${PORTABLE}" >nul 2>&1`, "if errorlevel 1 (set /a n+=1 & if %n% lss 30 goto retry)",
    `start "" "${PORTABLE}"`, "del \"%~f0\"",
  ].join("\r\n"));
  spawn("cmd.exe", ["/c", cmd], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  quit();
}

// ─── Start ───────────────────────────────────────────────────────────────────────────────────────────
app.on("second-instance", showMain);
app.whenReady().then(() => {
  loadPrefs();
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = "light";
  app.setAppUserModelId("com.theadvisorassociates.ams");
  session.defaultSession.on("will-download", (_e, item) => {
    item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
    const w = focused();
    item.on("updated", () => { const t = item.getTotalBytes(); w?.win.setProgressBar(t ? item.getReceivedBytes() / t : 2); });
    item.once("done", (_ev, state) => { w?.win.setProgressBar(-1); if (state === "completed") shell.showItemInFolder(item.getSavePath()); });
  });
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => {
    try { cb(new URL(wc.getURL()).host === HOST && ["media", "notifications", "geolocation", "clipboard-sanitized-write", "fullscreen"].includes(perm)); } catch { cb(false); }
  });
  session.defaultSession.preconnect({ url: HOME, numSockets: 4 });

  // Reopen the windows and tabs from last time (AMS pages only).
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(file("tabs.json"), "utf8")); } catch {}
  const list = saved?.windows ?? (saved?.urls ? [{ active: saved.active, tabs: saved.urls.map((url) => ({ url })) }] : []);
  const hidden = process.argv.includes("--hidden");
  const good = list.map((w) => ({ ...w, tabs: (w.tabs || []).filter((t) => isAms(t.url)).slice(0, 15) })).filter((w) => w.tabs.length).slice(0, 4);
  if (good.length) good.forEach((w, n) => newWindow(w.tabs.map((t, i) => ({ ...t, focus: i === Math.min(w.active ?? 0, w.tabs.length - 1) })), { show: !hidden, bounds: n ? undefined : prefs.bounds }));
  else newWindow([{ url: HOME }], { show: !hidden });

  makeTray();
  startup();
  // Ctrl+Alt+A brings AMS to the front from any program.
  globalShortcut.register("Control+Alt+A", () => { const w = focused() ?? showMain(); if (w.win.isFocused()) w.win.minimize(); else { w.win.show(); w.win.focus(); } });
  // Developer self-test only (AMS_SELFTEST=1): split view, tab search, then a tab moved to a new window.
  if (process.env.AMS_SELFTEST) {
    const w = wins[0];
    setTimeout(() => toggleSplit(w), 9000);
    setTimeout(() => toggleOverlay(w, "search", { all: w.tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, section: section(t.url), win: 1 })) }), 13000);
    setTimeout(() => { toggleOverlay(w, null); const x = detach(w, w.tabs.length - 1); select(w, w.active); newWindow([{ tab: x }], { bounds: { x: 300, y: 200, width: 700, height: 500 } }); }, 17000);
    setTimeout(() => console.log("SELFTEST", JSON.stringify(wins.map((v) => v.tabs.map((t) => t.title)))), 21000);
  }
  setTimeout(pulse, 8000); setInterval(pulse, 30_000);
  setTimeout(checkUpdate, 20_000); setInterval(checkUpdate, 3 * 60 * 60 * 1000);
});
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => { if (quitting || !prefs.tray) app.quit(); });
