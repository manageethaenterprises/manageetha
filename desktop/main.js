const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");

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

  mainWindow.loadURL(currentTargetUrl);
}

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

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
