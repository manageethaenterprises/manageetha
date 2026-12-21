const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain, Notification } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");

const GITHUB_RELEASE_API = "https://api.github.com/repos/manageethaenterprises/manageetha/releases/latest";

const PROD_URL = "https://manageetha.in/admin/";
const LOCAL_URL = "http://localhost:3000/admin/";
const PARTITION = "persist:manageetha-erp";
const ICON_PATH = path.join(__dirname, "assets", "icon.ico");
const PNG_ICON_PATH = path.join(__dirname, "assets", "icon.png");

function resolveInitialUrl() {
  const cliArg = process.argv.find((a) => a.startsWith("--url="));
  if (cliArg) {
    return cliArg.slice("--url=".length).trim() || PROD_URL;
  }
  if (process.env.ERP_APP_URL && process.env.ERP_APP_URL.trim()) {
    return process.env.ERP_APP_URL.trim();
  }
  return PROD_URL;
}

function isTrustedErpOrigin(urlStr) {
  if (!urlStr || urlStr === "about:blank") return true;
  try {
    const u = new URL(urlStr);
    if (u.protocol === "file:") return true;
    const host = (u.hostname || "").toLowerCase();
    return (
      host === "manageetha.in" ||
      host.endsWith(".manageetha.in") ||
      host === "localhost" ||
      host === "127.0.0.1"
    );
  } catch (_) {
    return false;
  }
}

let mainWindow = null;
let currentTargetUrl = resolveInitialUrl();
let latestAvailableUpdate = null;
let otaCheckInFlight = false;
let otaDownloadInFlight = false;

function compareSemver(a, b) {
  const pa = String(a || "0").replace(/^[^0-9]*/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").replace(/^[^0-9]*/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function isTrustedGitHubAssetUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    return h === "github.com" || h.endsWith(".github.com") || h.endsWith(".githubusercontent.com");
  } catch (_) {
    return false;
  }
}

function fetchJsonHttps(urlStr, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, {
      headers: {
        "User-Agent": `Inspenox-Business-Suite/${app.getVersion()}`,
        "Accept": "application/vnd.github+json"
      },
      timeout: 10000
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectCount < 4) {
        res.resume();
        return resolve(fetchJsonHttps(res.headers.location, redirectCount + 1));
      }
      let raw = "";
      res.on("data", (c) => { raw += c; });
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(raw)); } catch (err) { reject(err); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("Request timeout")));
    req.on("error", reject);
  });
}

async function checkDesktopOtaUpdate({ manual = false } = {}) {
  if (otaCheckInFlight) return { checking: true };
  otaCheckInFlight = true;
  try {
    const release = await fetchJsonHttps(GITHUB_RELEASE_API);
    const remoteTag = String(release.tag_name || "").trim();
    const remoteVer = remoteTag.replace(/^desktop-v/i, "").replace(/^v/i, "");
    const currentVer = app.getVersion();
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const setupAsset = assets.find((a) => /Inspenox-Business-Suite-Setup-.*\.exe$/i.test(a.name || "")) ||
      assets.find((a) => /-Setup-.*\.exe$/i.test(a.name || ""));

    if (remoteVer && setupAsset && setupAsset.browser_download_url && compareSemver(remoteVer, currentVer) > 0) {
      latestAvailableUpdate = {
        version: remoteVer,
        tag: remoteTag,
        assetName: setupAsset.name,
        downloadUrl: setupAsset.browser_download_url,
        size: Number(setupAsset.size || 0),
        htmlUrl: release.html_url || ""
      };
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("erp:desktop-update-available", latestAvailableUpdate);
      }
      try {
        if (Notification.isSupported()) {
          const notif = new Notification({
            title: `Inspenox Business Suite v${remoteVer} Update`,
            body: "A new desktop update is ready. Click 'Download & Install Update' inside the app.",
            icon: fs.existsSync(ICON_PATH) ? ICON_PATH : PNG_ICON_PATH
          });
          notif.on("click", () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.focus();
            }
          });
          notif.show();
        }
      } catch (_) {}
      if (manual && mainWindow && !mainWindow.isDestroyed()) {
        const res = await dialog.showMessageBox(mainWindow, {
          type: "info",
          title: "Software Update Available",
          message: `Inspenox Business Suite v${remoteVer} is available (currently running v${currentVer}).`,
          detail: "All web ERP billing & inventory updates sync automatically, and this desktop installer includes shell improvements.",
          buttons: ["Download & Install Now", "Later"],
          defaultId: 0
        });
        if (res.response === 0) {
          startDesktopInstallerDownload().catch(() => {});
        }
      }
      return { updateAvailable: true, ...latestAvailableUpdate };
    }

    if (manual && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Inspenox Business Suite",
        message: `You are on the latest desktop version (v${currentVer}).`,
        detail: "Note: ERP features, GST formats, billing & stock updates from manageetha.in sync live automatically on every refresh."
      }).catch(() => {});
    }
    return { updateAvailable: false, currentVersion: currentVer, latestVersion: remoteVer || currentVer };
  } catch (err) {
    if (manual && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "Update Check",
        message: "Could not reach release server right now.",
        detail: String(err && err.message ? err.message : "Network error")
      }).catch(() => {});
    }
    return { updateAvailable: false, error: err && err.message ? err.message : "Check failed" };
  } finally {
    otaCheckInFlight = false;
  }
}

function downloadFileWithProgress(urlStr, destPath, expectedSize, onProgress, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (!isTrustedGitHubAssetUrl(urlStr)) {
      return reject(new Error("Untrusted release download URL blocked."));
    }
    const req = https.get(urlStr, {
      headers: { "User-Agent": `Inspenox-Business-Suite/${app.getVersion()}` },
      timeout: 30000
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectCount < 6) {
        res.resume();
        return resolve(downloadFileWithProgress(res.headers.location, destPath, expectedSize, onProgress, redirectCount + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download failed with HTTP ${res.statusCode}`));
      }
      const total = Number(res.headers["content-length"] || expectedSize || 0);
      let received = 0;
      const out = fs.createWriteStream(destPath);
      let lastReport = 0;

      res.on("data", (chunk) => {
        received += chunk.length;
        const now = Date.now();
        if (now - lastReport > 200 || received === total) {
          lastReport = now;
          const pct = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0;
          onProgress({
            status: "downloading",
            percent: pct,
            receivedMB: (received / (1024 * 1024)).toFixed(1),
            totalMB: total > 0 ? (total / (1024 * 1024)).toFixed(1) : "?"
          });
        }
      });
      res.pipe(out);
      out.on("finish", () => {
        out.close(() => {
          try {
            const st = fs.statSync(destPath);
            if (st.size < 10 * 1024 * 1024 || (expectedSize > 0 && st.size !== expectedSize)) {
              return reject(new Error("Downloaded installer is incomplete."));
            }
            resolve(destPath);
          } catch (e) {
            reject(e);
          }
        });
      });
      out.on("error", (err) => {
        try { fs.unlinkSync(destPath); } catch (_) {}
        reject(err);
      });
    });
    req.on("timeout", () => req.destroy(new Error("Download timed out")));
    req.on("error", reject);
  });
}

async function startDesktopInstallerDownload() {
  if (otaDownloadInFlight) return { ok: false, error: "Update download already in progress." };
  if (!latestAvailableUpdate || !latestAvailableUpdate.downloadUrl) {
    const chk = await checkDesktopOtaUpdate({ manual: false });
    if (!chk || !chk.updateAvailable) return { ok: false, error: "No newer desktop installer is available." };
  }
  otaDownloadInFlight = true;
  const emitProgress = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("erp:desktop-update-progress", payload);
    }
  };
  try {
    const safeName = path.basename(latestAvailableUpdate.assetName || "Inspenox-Business-Suite-Setup.exe");
    const dest = path.join(app.getPath("temp"), safeName);
    await downloadFileWithProgress(latestAvailableUpdate.downloadUrl, dest, latestAvailableUpdate.size, emitProgress);
    emitProgress({ status: "launching", percent: 100 });
    const openErr = await shell.openPath(dest);
    if (openErr) throw new Error(openErr);
    setTimeout(() => { app.quit(); }, 900);
    return { ok: true, launched: dest };
  } catch (err) {
    const msg = (err && err.message) || "OTA download failed";
    emitProgress({ status: "error", error: msg });
    return { ok: false, error: msg };
  } finally {
    otaDownloadInFlight = false;
  }
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function configurePermissions(ses) {
  const allowedPermissions = new Set([
    "notifications",
    "media",
    "clipboard-sanitized-write",
    "fullscreen"
  ]);

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (!allowedPermissions.has(permission)) return false;
    return isTrustedErpOrigin(requestingOrigin);
  });

  ses.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const origin = details?.requestingUrl || "";
    callback(allowedPermissions.has(permission) && isTrustedErpOrigin(origin));
  });
}

function createPopupPrintMenu(win) {
  const menu = Menu.buildFromTemplate([
    {
      label: "Print",
      submenu: [
        {
          label: "Print / Save as PDF",
          accelerator: "CmdOrCtrl+P",
          click: () => {
            if (!win.isDestroyed()) win.webContents.print({ printBackground: true });
          }
        },
        {
          label: "Export PDF...",
          click: async () => {
            if (win.isDestroyed()) return;
            try {
              const { canceled, filePath } = await dialog.showSaveDialog(win, {
                title: "Save ERP Document as PDF",
                defaultPath: `ERP-Document-${Date.now()}.pdf`,
                filters: [{ name: "PDF Document", extensions: ["pdf"] }]
              });
              if (!canceled && filePath) {
                const pdfBuf = await win.webContents.printToPDF({ printBackground: true });
                fs.writeFileSync(filePath, pdfBuf);
              }
            } catch (_) {}
          }
        },
        { type: "separator" },
        { role: "close", label: "Close Print Preview" }
      ]
    },
    {
      label: "View",
      submenu: [
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "resetZoom" }
      ]
    }
  ]);
  win.setMenu(menu);
}

function attachWindowOpenHandlers(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Allow blank print popups (Tax Invoice, DC, Payment Receipt, Sales Return, Warranty Replacement Receipt)
    // and internal ERP links, while routing external websites/WhatsApp links to the default OS browser.
    if (!url || url === "about:blank" || isTrustedErpOrigin(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 980,
          height: 820,
          title: "Print Preview — Inspenox Business Suite",
          icon: fs.existsSync(ICON_PATH) ? ICON_PATH : PNG_ICON_PATH,
          autoHideMenuBar: false,
          backgroundColor: "#ffffff",
          webPreferences: {
            partition: PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    }
    shell.openExternal(url).catch(() => {});
    return { action: "deny" };
  });

  win.webContents.on("did-create-window", (childWin) => {
    if (process.platform === "win32" && fs.existsSync(ICON_PATH)) {
      try { childWin.setIcon(ICON_PATH); } catch (_) {}
    }
    createPopupPrintMenu(childWin);
    attachWindowOpenHandlers(childWin);
  });
}

function buildMainMenu() {
  const isDebug = process.argv.includes("--dev") || process.env.ERP_DEBUG === "1";
  const template = [
    {
      label: "Inspenox",
      submenu: [
        {
          label: "Reload App",
          accelerator: "CmdOrCtrl+R",
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              const cur = mainWindow.webContents.getURL() || "";
              if (!cur || cur.startsWith("file://")) {
                mainWindow.loadURL(currentTargetUrl);
              } else {
                mainWindow.webContents.reload();
              }
            }
          }
        },
        {
          label: "Print Active Page",
          accelerator: "CmdOrCtrl+P",
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.print({ printBackground: true });
            }
          }
        },
        { type: "separator" },
        {
          label: "Connect to Cloud (manageetha.in)",
          click: () => {
            currentTargetUrl = PROD_URL;
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(currentTargetUrl);
          }
        },
        {
          label: "Connect to Local Dev Server (localhost:3000)",
          click: () => {
            currentTargetUrl = LOCAL_URL;
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(currentTargetUrl);
          }
        },
        {
          label: "Check for Software Updates...",
          click: () => { checkDesktopOtaUpdate({ manual: true }); }
        },
        { type: "separator" },
        { role: "quit", label: "Exit Inspenox Business Suite" }
      ]
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" }
      ]
    },
    {
      label: "View",
      submenu: [
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "resetZoom" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(isDebug ? [{ type: "separator" }, { role: "toggleDevTools" }] : [])
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const ses = session.fromPartition(PARTITION);
  configurePermissions(ses);

  const winIcon = fs.existsSync(ICON_PATH) ? ICON_PATH : PNG_ICON_PATH;

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: "Inspenox Business Suite",
    icon: winIcon,
    backgroundColor: "#0f172a",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  if (process.platform === "win32" && fs.existsSync(ICON_PATH)) {
    try { mainWindow.setIcon(ICON_PATH); } catch (_) {}
  }

  mainWindow.on("page-title-updated", (event, newTitle) => {
    if (!newTitle) return;
    if (/Business ERP/i.test(newTitle)) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setTitle(newTitle.replace(/Business ERP/gi, "Inspenox Business Suite"));
      }
    }
  });

  attachWindowOpenHandlers(mainWindow);

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.maximize();
      mainWindow.show();
    }
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    // Ignore benign aborted navigations (-3)
    if (!isMainFrame || errorCode === -3) return;
    const offlineFile = path.join(__dirname, "offline.html");
    mainWindow.loadFile(offlineFile, { query: { url: validatedURL || currentTargetUrl } });
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (latestAvailableUpdate && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("erp:desktop-update-available", latestAvailableUpdate);
    }
  });

  mainWindow.loadURL(currentTargetUrl);
}

ipcMain.handle("erp:get-version", () => app.getVersion());
ipcMain.handle("erp:check-updates", () => checkDesktopOtaUpdate({ manual: true }));
ipcMain.handle("erp:download-update", () => startDesktopInstallerDownload());

ipcMain.on("erp:print-current", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    win.webContents.print({ printBackground: true });
  }
});

ipcMain.on("erp:switch-server", (_event, mode) => {
  currentTargetUrl = mode === "local" ? LOCAL_URL : PROD_URL;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(currentTargetUrl);
  }
});

app.whenReady().then(() => {
  app.setName("Inspenox Business Suite");
  if (process.platform === "win32") {
    app.setAppUserModelId("in.inspenox.business.suite");
  }
  buildMainMenu();
  createMainWindow();

  setTimeout(() => { checkDesktopOtaUpdate({ manual: false }); }, 4500);
  setInterval(() => { checkDesktopOtaUpdate({ manual: false }); }, 4 * 60 * 60 * 1000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
