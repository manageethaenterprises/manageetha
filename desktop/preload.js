const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("erpDesktop", {
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  versions: {
    electron: process.versions.electron || "",
    chrome: process.versions.chrome || ""
  },
  printCurrentWindow: () => ipcRenderer.send("erp:print-current"),
  openServerTarget: (mode) => ipcRenderer.send("erp:switch-server", mode)
});
