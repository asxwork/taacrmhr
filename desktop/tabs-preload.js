// Bridge for the tab strip only (tabs.html, a local file): tells AMS which tab to show, close, move or preview.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("ams", {
  tab: (msg) => ipcRenderer.send("tab", msg),
  onTabs: (fn) => ipcRenderer.on("tabs", (_e, s) => fn(s)),
  onOverlay: (fn) => ipcRenderer.on("overlay", (_e, o) => fn(o)),
});
