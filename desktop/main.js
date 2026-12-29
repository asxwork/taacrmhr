// AMS for Windows: a window onto the live AMS (ams.theadvisorassociates.com). Nothing is copied to the PC, so it always
// shows the latest code (GitHub → Hostinger deploy) and the same live data as the website and phones.
// v1.1: tabs like a browser, a slim AMS-coloured top strip instead of the Windows title bar, tabs remembered between
// runs, a loading bar, zoom keys and print.
const { app, BaseWindow, WebContentsView, shell, Menu, session, ipcMain, nativeTheme } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

const HOME = process.env.AMS_URL || "https://ams.theadvisorassociates.com";
const HOST = new URL(HOME).host;
const STRIP = 38; // height of the tab strip
const NAVY = "#0A223C";
const ICON = path.join(__dirname, "build", "icon.png");

if (!app.requestSingleInstanceLock()) app.quit();
// Faster start and scrolling: GPU rasterisation, and no throttling of the tab you're looking at.
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");

let win, strip;
/** @type {{ id: number, view: WebContentsView, title: string, url: string, loading: boolean }[]} */
const tabs = [];
let active = -1;
let nextId = 1;
const stateFile = () => path.join(app.getPath("userData"), "tabs.json");

const isAms = (url) => { try { return new URL(url).host === HOST; } catch { return false; } };

function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  strip.setBounds({ x: 0, y: 0, width, height: STRIP });
  tabs.forEach((t, i) => t.view.setBounds(i === active ? { x: 0, y: STRIP, width, height: Math.max(0, height - STRIP) } : { x: 0, y: STRIP, width: 0, height: 0 }));
}

function send() {
  if (!strip || strip.webContents.isDestroyed()) return;
  const t = tabs[active];
  strip.webContents.send("tabs", {
    tabs: tabs.map((x) => ({ id: x.id, title: x.title || "AMS", loading: x.loading })),
    active: t ? t.id : null,
    canBack: !!t && t.view.webContents.navigationHistory.canGoBack(),
    canForward: !!t && t.view.webContents.navigationHistory.canGoForward(),
    maximized: win.isMaximized(),
  });
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(stateFile(), JSON.stringify({ urls: tabs.map((t) => t.url).filter(isAms), active })); } catch {}
  }, 500);
}

function keys(wc) {
  // F5 / Ctrl+R reload, Ctrl+Shift+R full reload, Alt+←/→ back/forward, Ctrl+T new tab, Ctrl+W close, Ctrl+Tab next,
  // Ctrl+1…9 go to tab, Ctrl+Shift+T reopen closed tab, Ctrl + / − / 0 zoom, Ctrl+P print.
  wc.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    const k = i.key.toLowerCase();
    const t = tabs[active];
    const run = (fn) => { e.preventDefault(); fn(); };
    if (i.key === "F5" || (i.control && k === "r")) return run(() => t && (i.shift ? t.view.webContents.reloadIgnoringCache() : t.view.webContents.reload()));
    if (i.alt && i.key === "ArrowLeft") return run(() => t?.view.webContents.navigationHistory.canGoBack() && t.view.webContents.navigationHistory.goBack());
    if (i.alt && i.key === "ArrowRight") return run(() => t?.view.webContents.navigationHistory.canGoForward() && t.view.webContents.navigationHistory.goForward());
    if (!i.control) return;
    if (k === "t" && i.shift) return run(reopen);
    if (k === "t") return run(() => openTab(HOME));
    if (k === "w") return run(() => closeTab(active));
    if (i.key === "Tab") return run(() => tabs.length && select((active + (i.shift ? -1 : 1) + tabs.length) % tabs.length));
    if (/^[1-9]$/.test(i.key)) return run(() => select(i.key === "9" ? tabs.length - 1 : Math.min(tabs.length - 1, Number(i.key) - 1)));
    if (k === "=" || k === "+") return run(() => t && t.view.webContents.setZoomLevel(Math.min(5, t.view.webContents.getZoomLevel() + 0.5)));
    if (k === "-") return run(() => t && t.view.webContents.setZoomLevel(Math.max(-3, t.view.webContents.getZoomLevel() - 0.5)));
    if (k === "0") return run(() => t && t.view.webContents.setZoomLevel(0));
    if (k === "p") return run(() => t && t.view.webContents.print());
  });
}

function openTab(url, { focus = true, at } = {}) {
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: true } });
  view.setBackgroundColor("#F4F6FA");
  const tab = { id: nextId++, view, title: "AMS", url, loading: true };
  const index = at ?? tabs.length;
  tabs.splice(index, 0, tab);
  win.contentView.addChildView(view);
  const wc = view.webContents;
  keys(wc);

  // Links: AMS links that ask for a new window open in a new tab; other websites (WhatsApp, Maps, Zameen…) open in
  // the normal browser.
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    if (!isAms(u) && !u.startsWith("blob:") && u !== "about:blank") { shell.openExternal(u); return { action: "deny" }; }
    if (u.startsWith("blob:") || u === "about:blank") return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON } };
    openTab(u, { focus: disposition !== "background-tab", at: tabs.indexOf(tab) + 1 });
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, u) => { if (!isAms(u) && !u.startsWith("blob:") && !u.startsWith("file:")) { e.preventDefault(); shell.openExternal(u); } });
  wc.on("page-title-updated", (_e, title) => { tab.title = title.replace(/\s*[·|–-]\s*The Advisor Associates\s*$/, "") || "AMS"; send(); });
  wc.on("did-start-loading", () => { tab.loading = true; send(); });
  wc.on("did-stop-loading", () => { tab.loading = false; send(); });
  wc.on("did-navigate", (_e, u) => { if (isAms(u)) tab.url = u; send(); save(); });
  wc.on("did-navigate-in-page", (_e, u, main) => { if (main && isAms(u)) tab.url = u; send(); save(); });
  // No internet: a friendly page with Try again.
  wc.on("did-fail-load", (_e, code, _d, u, isMain) => {
    if (isMain && code !== -3) wc.loadFile(path.join(__dirname, "offline.html"), { query: { u: u || HOME } });
  });
  wc.on("render-process-gone", () => wc.reload());

  wc.loadURL(url);
  if (focus || active < 0) select(index); else { if (index <= active) active++; layout(); send(); }
  save();
  return tab;
}

const closed = [];
function closeTab(i) {
  const t = tabs[i];
  if (!t) return;
  if (tabs.length === 1) { t.view.webContents.loadURL(HOME); return; } // the last tab goes home instead of closing AMS
  closed.push(t.url);
  tabs.splice(i, 1);
  win.contentView.removeChildView(t.view);
  t.view.webContents.close();
  if (active >= tabs.length || i < active) active = Math.max(0, active - 1);
  else if (i === active) active = Math.min(i, tabs.length - 1);
  select(active);
  save();
}
function reopen() { const u = closed.pop(); if (u) openTab(u); }

function select(i) {
  if (!tabs[i]) return;
  active = i;
  layout();
  tabs[i].view.webContents.focus();
  win.setTitle(`${tabs[i].title} · AMS`);
  send();
  save();
}

function create() {
  win = new BaseWindow({
    width: 1400, height: 900, minWidth: 420, minHeight: 600, show: false,
    title: "AMS", icon: ICON, backgroundColor: NAVY,
    // The Windows title bar is hidden; minimise / maximise / close are drawn on the AMS-coloured tab strip.
    titleBarStyle: "hidden",
    titleBarOverlay: { color: NAVY, symbolColor: "#FFFFFF", height: STRIP },
  });
  strip = new WebContentsView({ webPreferences: { preload: path.join(__dirname, "tabs-preload.js"), contextIsolation: true, sandbox: true } });
  strip.setBackgroundColor(NAVY);
  win.contentView.addChildView(strip);
  strip.webContents.loadFile(path.join(__dirname, "tabs.html"));
  keys(strip.webContents);
  strip.webContents.once("did-finish-load", () => { win.maximize(); win.show(); send(); });

  // Reopen the tabs from last time (AMS pages only), else the home page.
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(stateFile(), "utf8")); } catch {}
  const urls = saved?.urls?.filter(isAms).slice(0, 12) ?? [];
  if (urls.length) { urls.forEach((u, i) => openTab(u, { focus: i === Math.min(saved.active ?? 0, urls.length - 1) })); }
  else openTab(HOME);

  win.on("resize", layout);
  win.on("maximize", send);
  win.on("unmaximize", send);
  win.on("closed", () => { win = null; });
}

ipcMain.on("tab", (_e, msg) => {
  const i = tabs.findIndex((t) => t.id === msg.id);
  const t = tabs[active];
  switch (msg.do) {
    case "select": return select(i);
    case "close": return closeTab(i);
    case "new": return openTab(HOME);
    case "back": return t?.view.webContents.navigationHistory.canGoBack() && t.view.webContents.navigationHistory.goBack();
    case "forward": return t?.view.webContents.navigationHistory.canGoForward() && t.view.webContents.navigationHistory.goForward();
    case "reload": return t?.view.webContents.reload();
    case "home": return t?.view.webContents.loadURL(HOME);
    case "duplicate": return tabs[i] && openTab(tabs[i].url, { at: i + 1 });
    case "move": {
      const to = Math.max(0, Math.min(tabs.length - 1, msg.to));
      if (i < 0 || i === to) return;
      const cur = tabs[active];
      const [moved] = tabs.splice(i, 1);
      tabs.splice(to, 0, moved);
      active = tabs.indexOf(cur);
      send(); save();
      return;
    }
  }
});

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = "light";
  app.setAppUserModelId("com.theadvisorassociates.ams");
  // Downloads (Excel, PDFs, payslips) go to the Downloads folder and open when done.
  session.defaultSession.on("will-download", (_e, item) => {
    item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
    item.once("done", (_ev, state) => { if (state === "completed") shell.showItemInFolder(item.getSavePath()); });
  });
  // Camera / microphone / notifications / location for AMS itself (check-in selfie, softphone, alerts).
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => {
    try { cb(new URL(wc.getURL()).host === HOST && ["media", "notifications", "geolocation", "clipboard-sanitized-write", "fullscreen"].includes(perm)); } catch { cb(false); }
  });
  // Open the server connection before the first page asks for it.
  session.defaultSession.preconnect({ url: HOME, numSockets: 4 });
  create();
});
app.on("window-all-closed", () => app.quit());
