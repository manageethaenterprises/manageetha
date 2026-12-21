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
  openServerTarget: (mode) => ipcRenderer.send("erp:switch-server", mode),
  getDesktopVersion: () => ipcRenderer.invoke("erp:get-version"),
  checkDesktopUpdates: () => ipcRenderer.invoke("erp:check-updates"),
  downloadAndInstallUpdate: () => ipcRenderer.invoke("erp:download-update"),
  onDesktopUpdateAvailable: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_e, data) => cb(data);
    ipcRenderer.on("erp:desktop-update-available", handler);
    return () => ipcRenderer.removeListener("erp:desktop-update-available", handler);
  },
  onDesktopUpdateProgress: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_e, data) => cb(data);
    ipcRenderer.on("erp:desktop-update-progress", handler);
    return () => ipcRenderer.removeListener("erp:desktop-update-progress", handler);
  }
});
