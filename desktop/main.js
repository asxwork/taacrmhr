// AMS for Windows: a window onto the live AMS (ams.theadvisorassociates.com). Nothing is copied to the PC, so it always
// shows the latest code (GitHub → Hostinger deploy) and the same live data as the website and phones.
const { app, BrowserWindow, shell, Menu, session } = require("electron");
const path = require("node:path");

const HOME = process.env.AMS_URL || "https://ams.theadvisorassociates.com";
const HOST = new URL(HOME).host;

if (!app.requestSingleInstanceLock()) app.quit();
let win;

function create() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 380, minHeight: 600,
    title: "AMS", icon: path.join(__dirname, "build", "icon.png"), backgroundColor: "#0A223C", show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  });
  win.once("ready-to-show", () => { win.maximize(); win.show(); });
  // Always the newest version of the site, never an old copy.
  win.loadURL(HOME, { extraHeaders: "pragma: no-cache\n" });

  // Links to other websites (WhatsApp, Google Maps, Zameen…) open in the normal browser.
  const outside = (url) => { try { return new URL(url).host !== HOST; } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (outside(url)) { shell.openExternal(url); return { action: "deny" }; }
    return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, "build", "icon.png") } };
  });
  win.webContents.on("will-navigate", (e, url) => { if (outside(url) && !url.startsWith("blob:")) { e.preventDefault(); shell.openExternal(url); } });

  // No internet: a friendly page with Try again.
  win.webContents.on("did-fail-load", (_e, code, _d, url, isMain) => {
    if (isMain && code !== -3) win.loadFile(path.join(__dirname, "offline.html"), { query: { u: url || HOME } });
  });

  // Keys: F5 / Ctrl+R reload, Ctrl+Shift+R full reload, Alt+Left back, Ctrl + / - / 0 zoom.
  win.webContents.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    if (i.key === "F5" || (i.control && i.key.toLowerCase() === "r")) { e.preventDefault(); i.shift ? win.webContents.reloadIgnoringCache() : win.webContents.reload(); }
    if (i.alt && i.key === "ArrowLeft" && win.webContents.navigationHistory.canGoBack()) win.webContents.navigationHistory.goBack();
  });
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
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
  create();
});
app.on("window-all-closed", () => app.quit());
