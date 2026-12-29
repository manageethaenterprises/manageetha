// ═══════════════════════════════════════════════════
// Inspenox Business Suite — App Shell, PWA Install & Connectivity Helper
// Loaded on both Login (/admin/) & Dashboard (/admin/dashboard)
// ═══════════════════════════════════════════════════
(function () {
  if (typeof window === "undefined") return;

  const CURRENT_WEB_SEQ = 32;
  const loadedScriptSrc = (typeof document !== "undefined" && document.currentScript && document.currentScript.src) ? String(document.currentScript.src) : "";
  const loadedTagVer = ((loadedScriptSrc.match(/[?&]v=([^&#]+)/) || [])[1] || "").trim();
  const loadedTagSeqMatch = loadedTagVer.match(/_v(\d+)$/i);
  const EFFECTIVE_WEB_SEQ = loadedTagSeqMatch ? Math.max(CURRENT_WEB_SEQ, parseInt(loadedTagSeqMatch[1], 10) || CURRENT_WEB_SEQ) : CURRENT_WEB_SEQ;
  const PAGE_BOOT_MS = Date.now();
  let deferredInstallPrompt = null;
  let installStateListeners = [];
  let baselineBuildId = null;
  let baselineBuildSeq = EFFECTIVE_WEB_SEQ;
  let candidateBuildId = null;
  let candidateBuildCount = 0;
  let baselineWebVersion = null;
  let activeShownKey = null;
  let updateDismissedVersion = null;
  let lastVersionCheckMs = 0;
  let pendingUpdateInfo = null;

  function canUseLiveHttp() {
    try {
      return Boolean(window.location && /^https?:$/i.test(window.location.protocol || ""));
    } catch (_) {
      return false;
    }
  }

  function isDesktopElectron() {
    return Boolean(
      (window.erpDesktop && window.erpDesktop.isDesktop) ||
      (typeof navigator !== "undefined" && /Electron/i.test(navigator.userAgent || ""))
    );
  }

  function isStandaloneMode() {
    try {
      if (isDesktopElectron()) return true;
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
      if (window.matchMedia && window.matchMedia("(display-mode: window-controls-overlay)").matches) return true;
      if (typeof navigator !== "undefined" && navigator.standalone === true) return true;
    } catch (_) {}
    return false;
  }

  function isIosSafari() {
    try {
      const ua = navigator.userAgent || "";
      const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const isWebkit = /WebKit/i.test(ua);
      const isCriOS = /CriOS|FxiOS|EdgiOS/i.test(ua);
      return isIos && isWebkit && !isCriOS;
    } catch (_) {
      return false;
    }
  }

  function notifyInstallListeners() {
    installStateListeners.forEach((fn) => {
      try { fn(); } catch (_) {}
    });
  }

  // Register Service Worker early on both login & dashboard for full PWA installability
  if ("serviceWorker" in navigator && !isDesktopElectron()) {
    const hadSwController = Boolean(navigator.serviceWorker.controller);
    let controllerReloadNotified = false;
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" })
        .then((reg) => {
          if (!reg || typeof reg.addEventListener !== "function") return;
          if (reg.waiting && hadSwController) {
            showUpdateBanner({
              kind: "web",
              version: "sw-waiting",
              title: "✨ New App Update Ready",
              message: "A fresh deployment is ready. Refresh to load the latest features & fixes."
            });
          }
          reg.addEventListener("updatefound", () => {
            const nw = reg.installing;
            if (!nw || typeof nw.addEventListener !== "function") return;
            nw.addEventListener("statechange", () => {
              if (nw.state === "installed" && navigator.serviceWorker.controller) {
                // Only prompt on SW update if page has been open or /version.json confirms a newer build
                if ((Date.now() - PAGE_BOOT_MS) > 20000) {
                  checkWebUpdate(true);
                }
              }
            });
          });
        })
        .catch(() => {});
    });
    if (typeof navigator.serviceWorker.addEventListener === "function") {
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadSwController || controllerReloadNotified) return;
        controllerReloadNotified = true;
        if ((Date.now() - PAGE_BOOT_MS) > 20000) {
          checkWebUpdate(true);
        }
      });
    }
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    notifyInstallListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    try { localStorage.setItem("erp_pwa_installed", "1"); } catch (_) {}
    notifyInstallListeners();
    if (typeof window.showToast === "function") {
      window.showToast("✅ Inspenox Business Suite App installed! Launch anytime from your desktop or home screen.", "success");
    }
  });

  async function triggerInstall() {
    if (isDesktopElectron()) {
      if (typeof window.showToast === "function") window.showToast("Running inside Inspenox Business Suite Desktop App.", "info");
      return { outcome: "desktop" };
    }
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          deferredInstallPrompt = null;
          notifyInstallListeners();
        }
        return choice || { outcome: "unknown" };
      } catch (err) {
        return { outcome: "error", error: err.message };
      }
    }
    // Helpful modal / guide on browsers that require manual Add to Home Screen (iOS Safari) or Edge/Chrome menu
    showManualInstallGuideModal();
    return { outcome: "manual_guide" };
  }

  function showManualInstallGuideModal() {
    const existing = document.getElementById("erpManualInstallModal");
    if (existing) existing.remove();

    const ios = isIosSafari();
    const overlay = document.createElement("div");
    overlay.id = "erpManualInstallModal";
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.72);backdrop-filter:blur(4px);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.innerHTML = `
      <div style="background:var(--bg-card, #1e293b);color:var(--text1, #f8fafc);border:1px solid var(--border, rgba(148,163,184,0.25));border-radius:14px;max-width:430px;width:100%;padding:20px;box-shadow:0 20px 48px rgba(0,0,0,0.45);font-family:inherit;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 style="margin:0;font-size:16px;font-weight:800;">📲 Install Inspenox Business Suite</h3>
          <button type="button" id="erpInstallGuideClose" style="background:transparent;border:1px solid var(--border, #475569);color:inherit;border-radius:8px;padding:3px 9px;cursor:pointer;font-size:14px;">✕</button>
        </div>
        ${ios ? `
          <p style="font-size:13px;line-height:1.5;margin:0 0 12px;opacity:0.9;">To install on iPhone / iPad:</p>
          <ol style="font-size:13px;line-height:1.65;padding-left:18px;margin:0 0 14px;">
            <li>Tap the <strong>Share</strong> icon (<strong>⬆️</strong>) at the bottom of Safari.</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong> in the top-right corner.</li>
          </ol>
        ` : `
          <p style="font-size:13px;line-height:1.5;margin:0 0 12px;opacity:0.9;">You can install this ERP as a standalone Desktop / Mobile App right now:</p>
          <ol style="font-size:13px;line-height:1.65;padding-left:18px;margin:0 0 14px;">
            <li>Open the browser menu (<strong>⋮</strong> in Chrome/Android or <strong>⋯</strong> in Edge) or look for the <strong>Install icon</strong> in the address bar.</li>
            <li>Click <strong>Install Inspenox Business Suite</strong> / <strong>Add to Home Screen</strong>.</li>
            <li>Or use the <strong>Windows Desktop Installer (.exe)</strong> for billing counter PCs.</li>
          </ol>
        `}
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" id="erpInstallGuideOk" style="background:#4f46e5;color:#fff;border:none;border-radius:8px;padding:8px 16px;font-weight:700;font-size:13px;cursor:pointer;">Got it</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector("#erpInstallGuideClose")?.addEventListener("click", () => overlay.remove());
    overlay.querySelector("#erpInstallGuideOk")?.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
  }

  function bindInstallButton(btnEl) {
    if (!btnEl) return;
    const syncBtn = () => {
      if (isStandaloneMode()) {
        btnEl.style.display = "none";
        return;
      }
      if (deferredInstallPrompt) {
        btnEl.style.display = "inline-flex";
        btnEl.title = "Install Inspenox Business Suite App onto this device";
      } else if (isIosSafari()) {
        btnEl.style.display = "inline-flex";
        btnEl.title = "Install Inspenox Business Suite on iPhone / iPad";
      } else {
        // Keep visible cleanly as quick install helper unless already standalone
        btnEl.style.display = "inline-flex";
      }
    };
    installStateListeners.push(syncBtn);
    if (!btnEl.dataset.erpInstallBound) {
      btnEl.dataset.erpInstallBound = "1";
      btnEl.addEventListener("click", () => triggerInstall());
    }
    syncBtn();
  }

  function fireUpdateOsNotification(title, body, tagKey) {
    try {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      if (typeof sessionStorage !== "undefined" && tagKey) {
        const seenKey = `erp_upd_notif_${tagKey}`;
        if (sessionStorage.getItem(seenKey)) return;
        sessionStorage.setItem(seenKey, "1");
      }
      new Notification(title, {
        body,
        icon: "/assets/favicon-192x192.png",
        tag: `erp-update-${tagKey || "web"}`
      });
    } catch (_) {}
  }

  async function applyWebUpdate() {
    try {
      if (typeof sessionStorage !== "undefined" && pendingUpdateInfo && pendingUpdateInfo.version) {
        sessionStorage.setItem("erp_reloaded_build", String(pendingUpdateInfo.version));
        const pSeqMatch = String(pendingUpdateInfo.version).match(/(\d+)$/);
        if (pSeqMatch) sessionStorage.setItem("erp_reloaded_seq", pSeqMatch[1]);
      }
      if (typeof caches !== "undefined" && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((k) => k.startsWith("erp-app-shell-")).map((k) => caches.delete(k))
        );
      }
      if ("serviceWorker" in navigator && navigator.serviceWorker.getRegistration) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.update === "function") {
          await reg.update().catch(() => {});
        }
        if (reg && reg.waiting) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
        }
      }
    } catch (_) {}
    if (window.location && typeof window.location.reload === "function") {
      window.location.reload();
    }
  }

  function showUpdateBanner(info) {
    if (!info || typeof document === "undefined" || !document.body) return;
    const key = `${info.kind || "web"}:${info.version || "latest"}`;
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(`erp_dismissed_${key}`) === "1") {
        return;
      }
    } catch (_) {}
    if (updateDismissedVersion === key || activeShownKey === key) return;
    activeShownKey = key;
    pendingUpdateInfo = info;

    let banner = document.getElementById("erpUpdatePromptBanner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "erpUpdatePromptBanner";
      banner.style.cssText = "position:fixed;bottom:18px;right:18px;z-index:10060;max-width:390px;width:calc(100vw - 28px);background:linear-gradient(135deg,#0f172a,#1e293b);color:#f8fafc;border:1px solid rgba(99,102,241,0.55);border-radius:14px;padding:14px 16px;box-shadow:0 18px 44px rgba(0,0,0,0.45);font-family:inherit;display:flex;flex-direction:column;gap:10px;";
      document.body.appendChild(banner);
    }
    const isDesktopOta = info.kind === "desktop";
    const verLabel = info.version && !String(info.version).startsWith("sw-")
      ? ` <span style="font-size:11px;padding:2px 7px;border-radius:999px;background:rgba(99,102,241,0.22);color:#c7d2fe;font-weight:700;">v${String(info.version).replace(/^desktop-v/i, "")}</span>`
      : "";
    const titleHtml = info.title || (isDesktopOta ? "🚀 Software Update Ready" : "✨ New Deployment Live");
    const msgHtml = info.message || (isDesktopOta
      ? "A new Inspenox Business Suite installer update is available."
      : "New features or fixes were deployed. Refresh when ready to load the update.");

    banner.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div style="font-size:13.5px;font-weight:800;line-height:1.35;">${titleHtml}${verLabel}</div>
        <button type="button" id="erpUpdateLaterBtn" title="Dismiss" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:15px;line-height:1;padding:0 2px;">✕</button>
      </div>
      <div style="font-size:12.5px;color:#cbd5e1;line-height:1.45;">${msgHtml}</div>
      <div id="erpUpdateProgressWrap" style="display:none;background:rgba(148,163,184,0.2);border-radius:999px;height:7px;overflow:hidden;">
        <div id="erpUpdateProgressBar" style="width:0%;height:100%;background:linear-gradient(90deg,#4f46e5,#10b981);transition:width 0.2s;"></div>
      </div>
      <div id="erpUpdateProgressText" style="display:none;font-size:11.5px;color:#a5b4fc;font-weight:600;"></div>
      <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
        <button type="button" id="erpUpdateDismissBtn" style="background:rgba(148,163,184,0.16);color:#e2e8f0;border:1px solid rgba(148,163,184,0.3);border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;">Later</button>
        <button type="button" id="erpUpdateActionBtn" style="background:linear-gradient(135deg,#4f46e5,#6366f1);color:#fff;border:none;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:700;cursor:pointer;">${isDesktopOta ? "⬇️ Download & Install Update" : "↻ Refresh Now"}</button>
      </div>
    `;
    banner.style.display = "flex";

    const close = () => {
      updateDismissedVersion = key;
      activeShownKey = null;
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem(`erp_dismissed_${key}`, "1");
      } catch (_) {}
      banner.style.display = "none";
    };
    banner.querySelector("#erpUpdateLaterBtn")?.addEventListener("click", close);
    banner.querySelector("#erpUpdateDismissBtn")?.addEventListener("click", close);
    banner.querySelector("#erpUpdateActionBtn")?.addEventListener("click", async () => {
      if (isDesktopOta && window.erpDesktop && typeof window.erpDesktop.downloadAndInstallUpdate === "function") {
        const btn = banner.querySelector("#erpUpdateActionBtn");
        if (btn) { btn.disabled = true; btn.textContent = "Downloading Update..."; }
        const wrap = banner.querySelector("#erpUpdateProgressWrap");
        const ptxt = banner.querySelector("#erpUpdateProgressText");
        if (wrap) wrap.style.display = "block";
        if (ptxt) { ptxt.style.display = "block"; ptxt.textContent = "Connecting to release server..."; }
        try {
          const res = await window.erpDesktop.downloadAndInstallUpdate();
          if (res && res.error) {
            if (btn) { btn.disabled = false; btn.textContent = "Retry Update"; }
            if (ptxt) ptxt.textContent = res.error;
          }
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = "Retry Update"; }
          if (ptxt) ptxt.textContent = (err && err.message) || "Download failed";
        }
      } else {
        await applyWebUpdate();
      }
    });

    fireUpdateOsNotification(
      isDesktopOta ? "Inspenox Business Suite Software Update" : "Inspenox Business Suite Updated",
      isDesktopOta ? `Version ${info.version} is ready to download and install.` : "New deployment live — refresh the app to load updates.",
      key
    );
  }

  function updateDesktopProgressUi(prog) {
    if (!prog || typeof document === "undefined") return;
    const wrap = document.getElementById("erpUpdateProgressWrap");
    const bar = document.getElementById("erpUpdateProgressBar");
    const txt = document.getElementById("erpUpdateProgressText");
    const btn = document.getElementById("erpUpdateActionBtn");
    if (wrap) wrap.style.display = "block";
    if (txt) txt.style.display = "block";
    if (bar && typeof prog.percent === "number") {
      bar.style.width = `${Math.max(2, Math.min(100, prog.percent))}%`;
    }
    if (prog.status === "downloading" && txt) {
      txt.textContent = `Downloading installer: ${prog.percent || 0}% (${prog.receivedMB || "0"} / ${prog.totalMB || "?"} MB)`;
    } else if (prog.status === "launching") {
      if (bar) bar.style.width = "100%";
      if (txt) txt.textContent = "Launching installer & restarting Inspenox Business Suite...";
      if (btn) btn.textContent = "Installing...";
    } else if (prog.status === "error") {
      if (txt) txt.textContent = prog.error || "Update download failed.";
      if (btn) { btn.disabled = false; btn.textContent = "Retry Update"; }
    }
  }

  function reportServerBuildId(buildId, buildSeq) {
    const seqNum = buildSeq ? (parseInt(String(buildSeq).trim(), 10) || 0) : 0;
    const clean = buildId ? String(buildId).trim() : "";
    if (!clean && !seqNum) return;

    // Never prompt backwards if an older cached/rolling lambda responds with a lower sequence
    if (seqNum > 0) {
      if (seqNum < EFFECTIVE_WEB_SEQ) return;
      if (seqNum > baselineBuildSeq) {
        baselineBuildSeq = seqNum;
        showUpdateBanner({
          kind: "web",
          version: `v${seqNum}`,
          title: "✨ New App Update Deployed",
          message: "New features or fixes are live. Refresh when ready to load the update."
        });
        return;
      }
    }

    if (!clean) return;
    if (loadedTagVer && clean === loadedTagVer) {
      baselineBuildId = clean;
      return;
    }
    if (!baselineBuildId) {
      baselineBuildId = clean;
      return;
    }
    if (clean !== baselineBuildId) {
      try {
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("erp_reloaded_build") === clean.slice(0, 12)) {
          return;
        }
      } catch (_) {}
      // Require 2 matching occurrences of a changed commit hash so transient single-lambda edge skew never false-fires
      if (candidateBuildId === clean) {
        candidateBuildCount++;
      } else {
        candidateBuildId = clean;
        candidateBuildCount = 1;
      }
      if (candidateBuildCount >= 2) {
        showUpdateBanner({
          kind: "web",
          version: clean.slice(0, 12),
          title: "✨ New Deployment Live",
          message: "A fresh backend update was deployed. Refresh to sync your session cleanly."
        });
      }
    } else {
      candidateBuildId = null;
      candidateBuildCount = 0;
    }
  }

  async function checkWebUpdate(force = false) {
    if (!canUseLiveHttp() || typeof fetch !== "function") return null;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
    const now = Date.now();
    if (!force && lastVersionCheckMs && (now - lastVersionCheckMs) < 55000) return null;
    if (!force) {
      try {
        const sharedCheck = parseInt(localStorage.getItem("erp_web_ver_check_at") || "0", 10) || 0;
        if (sharedCheck && (now - sharedCheck) < 90000) return null;
      } catch (_) {}
    }
    lastVersionCheckMs = now;
    try { localStorage.setItem("erp_web_ver_check_at", String(now)); } catch (_) {}
    try {
      const resp = await fetch(`/version.json?t=${now}`, { cache: "no-store" });
      if (!resp || !resp.ok) return null;
      const data = await resp.json();
      const remoteSeq = Number(data && data.seq ? data.seq : 0) || 0;
      const webVer = data && data.web_version ? String(data.web_version).trim() : "";
      if (!webVer && !remoteSeq) return null;

      if (loadedTagVer && webVer && webVer === loadedTagVer) {
        return { upToDate: true, web_version: webVer, seq: remoteSeq };
      }

      if (remoteSeq > EFFECTIVE_WEB_SEQ) {
        try {
          if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("erp_reloaded_build") === webVer) {
            return { upToDate: true, web_version: webVer, seq: remoteSeq };
          }
        } catch (_) {}
        showUpdateBanner({
          kind: "web",
          version: webVer || `v${remoteSeq}`,
          title: "✨ New App Update Deployed",
          message: "Latest UI & feature improvements are live. Click Refresh Now when you finish your current entry."
        });
        return { upToDate: false, web_version: webVer, seq: remoteSeq };
      }
      if (remoteSeq > 0 && remoteSeq <= EFFECTIVE_WEB_SEQ) {
        return { upToDate: true, web_version: webVer, seq: remoteSeq };
      }

      if (!baselineWebVersion) {
        baselineWebVersion = webVer;
        return { upToDate: true, web_version: webVer };
      }
      if (webVer !== baselineWebVersion) {
        showUpdateBanner({
          kind: "web",
          version: webVer,
          title: "✨ New App Update Deployed",
          message: "Latest UI & feature improvements are live. Click Refresh Now when you finish your current entry."
        });
        return { upToDate: false, web_version: webVer };
      }
      return { upToDate: true, web_version: webVer };
    } catch (_) {
      return null;
    }
  }

  // Live Offline / Online status indicator bar
  function initConnectivityBanner() {
    let bannerEl = null;
    const ensureBanner = () => {
      if (bannerEl && document.body.contains(bannerEl)) return bannerEl;
      bannerEl = document.getElementById("erpOfflineBanner");
      if (!bannerEl) {
        bannerEl = document.createElement("div");
        bannerEl.id = "erpOfflineBanner";
        bannerEl.style.cssText = "display:none;position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:10040;background:#b91c1c;color:#fff;padding:8px 16px;border-radius:999px;font-size:12.5px;font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,0.35);align-items:center;gap:8px;";
        bannerEl.innerHTML = `<span>📡 No Internet Connection — Waiting to reconnect...</span>`;
        document.body.appendChild(bannerEl);
      }
      return bannerEl;
    };

    const syncOnlineState = (showReconnected = false) => {
      const el = ensureBanner();
      if (!navigator.onLine) {
        el.style.display = "flex";
        document.documentElement.classList.add("erp-is-offline");
      } else {
        el.style.display = "none";
        document.documentElement.classList.remove("erp-is-offline");
        if (showReconnected && typeof window.showToast === "function") {
          window.showToast("🌐 Connection restored — ERP synced.", "success");
        }
      }
    };

    window.addEventListener("offline", () => syncOnlineState(false));
    window.addEventListener("online", () => syncOnlineState(true));
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => syncOnlineState(false));
    } else {
      syncOnlineState(false);
    }
  }

  if (typeof document !== "undefined") {
    initConnectivityBanner();
    document.addEventListener("DOMContentLoaded", () => {
      if (isDesktopElectron()) document.documentElement.classList.add("erp-desktop-mode");
      if (isStandaloneMode()) document.documentElement.classList.add("erp-standalone-app");
      bindInstallButton(document.getElementById("pwaInstallBtn"));
      bindInstallButton(document.getElementById("loginInstallAppBtn"));

      if (window.erpDesktop) {
        if (typeof window.erpDesktop.onDesktopUpdateAvailable === "function") {
          window.erpDesktop.onDesktopUpdateAvailable((info) => {
            showUpdateBanner({
              kind: "desktop",
              version: info && info.version ? info.version : "",
              title: "🚀 Desktop Software Update Available",
              message: `Inspenox Business Suite v${info && info.version ? info.version : "new"} is ready to download and install.`
            });
          });
        }
        if (typeof window.erpDesktop.onDesktopUpdateProgress === "function") {
          window.erpDesktop.onDesktopUpdateProgress(updateDesktopProgressUi);
        }
      }

      if (canUseLiveHttp()) {
        checkWebUpdate(true);
        if (typeof window.setInterval === "function") {
          window.setInterval(() => {
            if (typeof document !== "undefined" && document.hidden) return;
            checkWebUpdate(false);
          }, 180000);
        }
        if (typeof document.addEventListener === "function") {
          document.addEventListener("visibilitychange", () => {
            if (!document.hidden) checkWebUpdate(false);
          });
        }
      }
    });
  }

  window.ErpAppShell = {
    isDesktopElectron,
    isStandaloneMode,
    canPromptInstall: () => Boolean(deferredInstallPrompt),
    triggerInstall,
    bindInstallButton,
    reportServerBuildId,
    checkWebUpdate,
    applyWebUpdate,
    showUpdateBanner,
    getPendingUpdate: () => pendingUpdateInfo
  };
})();
