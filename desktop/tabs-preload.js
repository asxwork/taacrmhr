// Bridge for the tab strip only (tabs.html, a local file): tells AMS which tab to show, close or move.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("ams", {
  tab: (msg) => ipcRenderer.send("tab", msg),
  onTabs: (fn) => ipcRenderer.on("tabs", (_e, s) => fn(s)),
});
