// ═══════════════════════════════════════════════════
// Inspenox Business Suite — App Shell, PWA Install & Connectivity Helper
// Loaded on both Login (/admin/) & Dashboard (/admin/dashboard)
// ═══════════════════════════════════════════════════
(function () {
  if (typeof window === "undefined") return;

  let deferredInstallPrompt = null;
  let installStateListeners = [];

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
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    });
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
    });
  }

  window.ErpAppShell = {
    isDesktopElectron,
    isStandaloneMode,
    canPromptInstall: () => Boolean(deferredInstallPrompt),
    triggerInstall,
    bindInstallButton
  };
})();
