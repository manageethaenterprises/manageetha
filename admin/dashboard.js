// ═══════════════════════════════════════════════════
// BUSINESS ERP DASHBOARD — dashboard.js
// Core: Auth, Tab Routing, Company Switcher, Utilities
// ═══════════════════════════════════════════════════

const API_BASE = "/api";
let activeTab = null;
let currentUser = null;
let currentMenus = [];
let currentCompanies = [];
let selectedCompanyId = localStorage.getItem("selectedCompanyId") || "all"; // superadmin context

function getEffectiveCompanyId() {
  const user = window.currentUser || currentUser;
  if (!user || user.role !== "superadmin") {
    return user?.company_id ? parseInt(user.company_id, 10) : "all";
  }
  const sel = window.selectedCompanyId || selectedCompanyId;
  return (sel && sel !== "all") ? parseInt(sel, 10) : "all";
}
window.getEffectiveCompanyId = getEffectiveCompanyId;

// Universal 300ms trailing debounce helper for search boxes across all modules
window.SEARCH_DEBOUNCE_MS = 300;
window.debounceSearch = function (fn, delay = window.SEARCH_DEBOUNCE_MS) {
  let timer = null;
  const debounced = function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, delay);
  };
  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return debounced;
};

// ═══════════════ UNIVERSAL BUTTON LOADING & DOUBLE-CLICK GUARD ═══════════════

if (typeof window.setButtonLoading !== "function") {
  window.setButtonLoading = function (btn, isLoading, loadingText = "Please wait...", originalHtml = null) {
    if (!btn) return;
    if (!document.getElementById("btnSpinStyle")) {
      const styleEl = document.createElement("style");
      styleEl.id = "btnSpinStyle";
      styleEl.textContent = `
        @keyframes btnSpin { to { transform: rotate(360deg); } }
        .btn-spinner-inline {
          display: inline-block;
          width: 13px;
          height: 13px;
          border: 2px solid currentColor;
          border-top-color: transparent !important;
          border-radius: 50%;
          animation: btnSpin 0.6s linear infinite;
          margin-right: 6px;
          vertical-align: middle;
        }
      `;
      document.head.appendChild(styleEl);
    }

    if (isLoading) {
      if (btn.dataset.btnLoading === "true") return;
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = originalHtml || btn.innerHTML;
      }
      const rect = btn.getBoundingClientRect();
      if (rect.width > 0 && !btn.style.minWidth) {
        btn.style.minWidth = Math.ceil(rect.width) + "px";
        btn.dataset.hadAutoMinWidth = "true";
      }
      btn.disabled = true;
      btn.style.pointerEvents = "none";
      btn.style.opacity = "0.78";
      btn.dataset.btnLoading = "true";
      btn.innerHTML = `<span class="btn-spinner-inline"></span>${loadingText}`;

      // Watchdog timeout to prevent buttons from remaining permanently stuck
      if (btn._loadingWatchdog) clearTimeout(btn._loadingWatchdog);
      btn._loadingWatchdog = setTimeout(() => {
        window.setButtonLoading(btn, false);
      }, 15000);
    } else {
      if (btn._loadingWatchdog) {
        clearTimeout(btn._loadingWatchdog);
        delete btn._loadingWatchdog;
      }
      btn.disabled = false;
      btn.style.pointerEvents = "";
      btn.style.opacity = "";
      if (btn.dataset.hadAutoMinWidth === "true") {
        btn.style.minWidth = "";
        delete btn.dataset.hadAutoMinWidth;
      }
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
      }
      delete btn.dataset.btnLoading;
    }
  };
}
window.setButtonLoading = window.setButtonLoading;

window.withButtonLoading = async function(btn, asyncFn, loadingText = "Loading...") {
  if (!btn || btn.disabled) return;
  window.setButtonLoading(btn, true, loadingText);
  try {
    return await asyncFn();
  } catch (err) {
    console.error("Button action error:", err);
    throw err;
  } finally {
    setTimeout(() => window.setButtonLoading(btn, false), 350);
  }
};

// Universal delegated button loading animation for all modules
document.addEventListener("click", function (e) {
  const btn = e.target.closest("button.btn, button.btn-primary, button.btn-secondary, button.btn-outline, button.btn-success, button.btn-danger, button.btn-warning, button.btn-info, button.btn-dark");
  if (!btn) return;

  // Skip if button is already handled, disabled, or loading
  if (btn.disabled || btn.dataset.btnLoading === "true" || btn.dataset.noAutoLoading === "true") return;

  // Skip tab switcher pills, navigation links, and subtabs
  if (btn.classList.contains("tab-btn") || btn.classList.contains("subtab-btn") || btn.classList.contains("nav-item") || btn.classList.contains("inv-report-pill") || btn.classList.contains("reports-preset-btn") || btn.classList.contains("date-preset-btn") || btn.hasAttribute("data-tab") || btn.hasAttribute("data-subtab") || btn.hasAttribute("data-repkey") || btn.hasAttribute("data-preset")) return;

  // Skip pagination, sorting, row expanders, or dismiss buttons
  if (btn.hasAttribute("data-page") || btn.hasAttribute("data-sort-key") || btn.classList.contains("modal-close") || btn.classList.contains("close") || btn.classList.contains("closeModalBtn") || btn.classList.contains("closeSupModal") || btn.classList.contains("closeDispModal") || btn.classList.contains("closeImpModal") || btn.classList.contains("closeRecModal") || btn.classList.contains("closeQpModal") || btn.textContent.trim() === "×" || btn.textContent.trim().toLowerCase() === "cancel") return;

  // Provide tactile loading feedback for action buttons that don't have explicit handlers
  const capturedHtmlAtClick = btn.innerHTML;
  setTimeout(() => {
    // If the button's own click handler already took control or modified it, don't interfere
    if (btn.disabled || btn.dataset.btnLoading === "true" || !document.body.contains(btn) || btn.innerHTML !== capturedHtmlAtClick) return;

    // Detect contextual label
    const rawText = (btn.textContent || "").trim();
    let label = "Loading...";
    if (/export|download/i.test(rawText)) label = "Exporting...";
    else if (/print/i.test(rawText)) label = "Preparing...";
    else if (/save|record|submit/i.test(rawText)) label = "Saving...";
    else if (/update/i.test(rawText)) label = "Updating...";
    else if (/delete|remove/i.test(rawText)) label = "Deleting...";
    else if (/add|create|new|register|dispatch|reorder/i.test(rawText)) label = "Please wait...";

    window.setButtonLoading(btn, true, label);
    setTimeout(() => {
      window.setButtonLoading(btn, false);
    }, 450);
  }, 10);
}, true);

// ═══════════════ HELPERS ═══════════════

function getToken() { return localStorage.getItem("erp_token"); }
function getUser() {
  try { return JSON.parse(localStorage.getItem("erp_user")); } catch { return null; }
}

function authHeaders() {
  const token = getToken();
  const headers = { "Content-Type": "application/json" };
  if (token && token !== "null" && token !== "undefined" && token !== "__httponly__" && token !== "__cookie__") {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

// Global SQL Injection Input Guard across ALL forms, inputs, and API requests
const CLIENT_SQLI_PATTERNS = [
  /\bUNION\s+(?:ALL\s+)?(?:\/\*[\s\S]*?\*\/\s*)?SELECT\b/i,
  /;\s*(?:SELECT|INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE|EXEC(?:UTE)?|CALL|COPY|DO)\b/i,
  /(?:['"`]|\))\s*(?:OR|AND)\s+(?:['"`]?[A-Za-z0-9_]+['"`]?\s*(?:=|!=|<>|LIKE|ILIKE)\s*['"`]?[A-Za-z0-9_]+|TRUE\b|FALSE\b)/i,
  /(?:['"`]\s*;\s*--|^\s*['"`]\s*--|['"`]\s*--(?:\s|$))/i,
  /\b(?:PG_SLEEP|SLEEP|WAITFOR\s+DELAY|BENCHMARK|DBMS_PIPE\.RECEIVE_MESSAGE|XP_CMDSHELL|LO_IMPORT|LO_EXPORT|PG_READ_FILE)\s*\(/i,
  /\b(?:INFORMATION_SCHEMA\.(?:TABLES|COLUMNS|SCHEMATA|ROUTINES)|PG_CATALOG\.|SQLITE_MASTER)\b/i,
  /\/\*![0-9]*[\s\S]*?\*\/|['"`]\s*\/\*[\s\S]*?\*\//i
];

const CLIENT_SQLI_EXEMPT_KEYS = /(password|passcode|app_password|dataUrl|logo_data|opening_balance_doc|doc_data|signature_data|image_data|attachments_json|custom_menus_json|body_html|html_content)/i;

window.containsSqlInjectionPattern = function (val) {
  if (typeof val !== "string") return false;
  const clean = val.replace(/\u0000/g, "");
  if (clean.length < 3) return false;
  if (/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(clean)) return false;
  return CLIENT_SQLI_PATTERNS.some((re) => re.test(clean));
};

window.sanitizeSafeInputValue = function (val) {
  return String(val || "").replace(/\u0000/g, "");
};

function scanPayloadForSqli(val, keyPath = "", depth = 0) {
  if (depth > 14 || val === null || val === undefined) return false;
  if (typeof val === "string") {
    if (CLIENT_SQLI_EXEMPT_KEYS.test(keyPath)) return false;
    return window.containsSqlInjectionPattern(val);
  }
  if (Array.isArray(val)) {
    return val.some((item, idx) => scanPayloadForSqli(item, `${keyPath}[${idx}]`, depth + 1));
  }
  if (typeof val === "object") {
    for (const [k, v] of Object.entries(val)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") return true;
      if (scanPayloadForSqli(v, keyPath ? `${keyPath}.${k}` : k, depth + 1)) return true;
    }
  }
  return false;
}

document.addEventListener("input", function (e) {
  const el = e.target;
  if (!el || (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA")) return;
  if (el.type === "password" || el.type === "file" || el.dataset?.allowRawHtml === "true") return;
  if (typeof el.value === "string" && el.value.includes("\u0000")) {
    el.value = el.value.replace(/\u0000/g, "");
  }
  if (window.containsSqlInjectionPattern(el.value)) {
    el.setCustomValidity("Unsafe SQL syntax is blocked for security.");
  } else {
    el.setCustomValidity("");
  }
}, true);

document.addEventListener("submit", function (e) {
  const form = e.target;
  if (!form || !form.querySelectorAll) return;
  const fields = form.querySelectorAll("input:not([type='password']):not([type='file']):not([data-allow-raw-html='true']), textarea:not([data-allow-raw-html='true'])");
  for (const field of fields) {
    if (window.containsSqlInjectionPattern(field.value || "")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      field.setCustomValidity("Unsafe SQL syntax is blocked for security.");
      field.reportValidity();
      if (typeof showToast === "function") {
        showToast("Invalid SQL syntax blocked in input field.", "error");
      }
      return;
    }
  }
}, true);

function esc(str) {
  if (!str) return "";
  const d = document.createElement("div");
  d.textContent = String(str);
  return d.innerHTML;
}

function sanitizeCsvCell(val) {
  if (val === null || val === undefined) return "";
  const s = String(val);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}
window.sanitizeCsvCell = sanitizeCsvCell;

window.isSafePreviewDataUrl = function (url) {
  if (!url || typeof url !== "string") return false;
  return /^data:(application\/pdf|image\/(png|jpeg|jpg|webp|gif));base64,[A-Za-z0-9+/=\s]+$/i.test(url.trim());
};

function formatCurrency(amount) {
  const num = parseFloat(amount) || 0;
  return "₹" + num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function formatDateTime(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function today() { return new Date().toISOString().split("T")[0]; }

const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab",
  "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
  "Other / International"
];
window.INDIAN_STATES = INDIAN_STATES;

const GST_STATE_MAP = {
  "37": "Andhra Pradesh",
  "12": "Arunachal Pradesh",
  "18": "Assam",
  "10": "Bihar",
  "22": "Chhattisgarh",
  "30": "Goa",
  "24": "Gujarat",
  "06": "Haryana",
  "02": "Himachal Pradesh",
  "20": "Jharkhand",
  "29": "Karnataka",
  "32": "Kerala",
  "23": "Madhya Pradesh",
  "27": "Maharashtra",
  "14": "Manipur",
  "17": "Meghalaya",
  "15": "Mizoram",
  "13": "Nagaland",
  "21": "Odisha",
  "03": "Punjab",
  "08": "Rajasthan",
  "11": "Sikkim",
  "33": "Tamil Nadu",
  "36": "Telangana",
  "16": "Tripura",
  "09": "Uttar Pradesh",
  "05": "Uttarakhand",
  "19": "West Bengal",
  "35": "Andaman and Nicobar Islands",
  "04": "Chandigarh",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "07": "Delhi",
  "01": "Jammu and Kashmir",
  "38": "Ladakh",
  "31": "Lakshadweep",
  "34": "Puducherry"
};
window.GST_STATE_MAP = GST_STATE_MAP;

function generateIndianStateOptionsHtml(selectedVal, companyStateName = "") {
  const compStateNorm = (companyStateName || "").trim().toLowerCase();
  const selNorm = (selectedVal || companyStateName || "").trim().toLowerCase();

  return INDIAN_STATES.map(state => {
    const stNorm = state.trim().toLowerCase();
    const isSameState = compStateNorm && stNorm === compStateNorm;
    const isSelected = selNorm ? (stNorm === selNorm) : isSameState;
    const label = isSameState ? `${state} (Same State - Intra State)` : state;
    return `<option value="${esc(state)}" ${isSelected ? 'selected' : ''}>${esc(label)}</option>`;
  }).join("");
}
window.generateIndianStateOptionsHtml = generateIndianStateOptionsHtml;

function on(id, event, handler) {
  const el = typeof id === "string" ? document.getElementById(id) : id;
  if (el) el.addEventListener(event, handler);
}

// ═══════════════ TOAST NOTIFICATIONS ═══════════════

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  toast.style.cssText = "max-width:480px;word-break:break-word;white-space:pre-wrap;box-shadow:0 10px 25px rgba(0,0,0,0.3);line-height:1.4;font-size:13px;padding:12px 16px;";
  container.appendChild(toast);
  const duration = (type === "error" || (message && message.length > 40)) ? 10000 : 4000;
  setTimeout(() => { if (toast.parentNode) toast.remove(); }, duration);
}

// ═══════════════ CONFIRM MODAL ═══════════════

let modalResolve = null;
function confirmDialog(title, message) {
  return new Promise((resolve) => {
    modalResolve = resolve;
    document.getElementById("modalHeader").textContent = title;
    document.getElementById("modalBody").textContent = message;
    document.getElementById("modalOverlay").style.display = "flex";
  });
}
on("modalConfirm", "click", () => {
  document.getElementById("modalOverlay").style.display = "none";
  if (modalResolve) modalResolve(true);
});
on("modalCancel", "click", () => {
  document.getElementById("modalOverlay").style.display = "none";
  if (modalResolve) modalResolve(false);
});

// ═══════════════ PAGINATION RENDERER ═══════════════

function renderPagination(container, currentPage, totalPages, onPageChange) {
  if (totalPages <= 1) { container.innerHTML = ""; return; }
  let html = "";
  html += `<button ${currentPage === 1 ? "disabled" : ""} data-page="${currentPage - 1}">‹ Prev</button>`;
  
  const maxVisible = 5;
  let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
  let end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);

  if (start > 1) html += `<button data-page="1">1</button>`;
  if (start > 2) html += `<button disabled>…</button>`;

  for (let i = start; i <= end; i++) {
    html += `<button class="${i === currentPage ? "active" : ""}" data-page="${i}">${i}</button>`;
  }

  if (end < totalPages - 1) html += `<button disabled>…</button>`;
  if (end < totalPages) html += `<button data-page="${totalPages}">${totalPages}</button>`;

  html += `<button ${currentPage === totalPages ? "disabled" : ""} data-page="${currentPage + 1}">Next ›</button>`;
  container.innerHTML = html;

  container.querySelectorAll("button[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const page = parseInt(btn.dataset.page);
      if (page >= 1 && page <= totalPages) onPageChange(page);
    });
  });
}

window.renderPagination = renderPagination;

window.sortDataArray = function(arr, sortKey, sortDir = "asc") {
  if (!Array.isArray(arr) || !sortKey) return arr;
  const multiplier = sortDir === "desc" ? -1 : 1;
  return [...arr].sort((a, b) => {
    let valA = a[sortKey];
    let valB = b[sortKey];

    if (valA === null || valA === undefined) valA = "";
    if (valB === null || valB === undefined) valB = "";

    const numA = Number(valA);
    const numB = Number(valB);
    if (!isNaN(numA) && !isNaN(numB) && String(valA).trim() !== "" && String(valB).trim() !== "") {
      return (numA - numB) * multiplier;
    }

    const strA = String(valA);
    const strB = String(valB);
    return strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' }) * multiplier;
  });
};

// Shared accurate Inventory / Product / SKU search helper (sku-001, sku001, sku1, 001, 1, product names, multi-word)
window.ErpProductSearch = (function () {
  const SKU_EXTRACT_RE = /^(?:DEL-\d+-)*SKU[-_\s#:]*0*(\d+)$/i;

  function extractSkuNumber(skuVal) {
    if (!skuVal) return null;
    const m = String(skuVal).trim().match(SKU_EXTRACT_RE);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return !isNaN(n) ? n : null;
  }

  function parse(rawQuery) {
    const trimmed = String(rawQuery || "").replace(/\u0000/g, "").trim();
    if (!trimmed) return { hasSearch: false };
    const trimmedLower = trimmed.toLowerCase();
    const cleanAlnum = trimmedLower.replace(/[^a-z0-9]/g, "");
    const expMatch = trimmed.match(/^(?:DEL-\d+-)*SKU[\s\-_#:]*0*(\d+)$/i);
    const pureDigitsMatch = /^\d+$/.test(trimmed) ? trimmed.match(/^0*(\d+)$/) : null;
    const isExplicitSku = Boolean(expMatch);
    const isPureDigits = Boolean(pureDigitsMatch);
    const hasDigits = /\d/.test(trimmed);

    let skuNum = null;
    if (expMatch) {
      const n = parseInt(expMatch[1], 10);
      if (!isNaN(n)) skuNum = n;
    } else if (pureDigitsMatch && trimmed.length <= 6) {
      const n = parseInt(pureDigitsMatch[1], 10);
      if (!isNaN(n)) skuNum = n;
    }

    const hasLeadingZeroDigits = Boolean(isPureDigits && skuNum !== null && trimmed.length > String(skuNum).length);
    const isShortNumeric = Boolean(isPureDigits && trimmed.length <= 3);
    const tokens = trimmedLower.split(/[\s,]+/).map(x => x.trim()).filter(Boolean).slice(0, 6);

    return {
      hasSearch: true,
      trimmed,
      trimmedLower,
      cleanAlnum,
      isExplicitSku,
      isPureDigits,
      isShortNumeric,
      hasLeadingZeroDigits,
      hasDigits,
      skuNum,
      tokens,
      hasMultiTokens: tokens.length > 1
    };
  }

  function score(p, rawQuery) {
    if (!p || typeof p !== "object") return -1;
    const t = parse(rawQuery);
    if (!t.hasSearch) return 0;

    const skuCandidates = [p.all_companies_sku, p.display_sku, p.sku, p.original_sku]
      .map(v => String(v || "").trim())
      .filter(Boolean);
    const nameLower = String(p.name || p.product_name || "").toLowerCase();
    const brandLower = String(p.brand || "").toLowerCase();
    const modelLower = String(p.model || "").toLowerCase();
    const serialLower = String(p.serial_no || p.serial_number || "").toLowerCase();
    const hsnLower = String(p.hsn_sac || p.hsn_code || "").toLowerCase();
    const barcodeLower = String(p.barcode || "").toLowerCase();
    const rackLower = String(p.rack_no || "").toLowerCase();
    const supplierLower = String(p.supplier_name || p.legal_name || "").toLowerCase();
    const companyLower = String(p.company_name || "").toLowerCase();

    for (const cand of skuCandidates) {
      const candLower = cand.toLowerCase();
      const candAlnum = candLower.replace(/[^a-z0-9]/g, "");
      const candNum = extractSkuNumber(cand);
      if (candLower === t.trimmedLower || (t.cleanAlnum && candAlnum === t.cleanAlnum)) return 0;
      if (t.skuNum !== null && candNum !== null && candNum === t.skuNum) return 0;
    }

    if (
      nameLower.trim() === t.trimmedLower ||
      (serialLower && serialLower.trim() === t.trimmedLower) ||
      (barcodeLower && barcodeLower.trim() === t.trimmedLower) ||
      (hsnLower && hsnLower.trim() === t.trimmedLower)
    ) {
      return 1;
    }

    if (t.isShortNumeric) {
      if (t.hasLeadingZeroDigits) {
        if (nameLower.startsWith(t.trimmedLower)) return 2;
        if (nameLower.includes(t.trimmedLower)) return 3;
        if (brandLower.includes(t.trimmedLower) || modelLower.includes(t.trimmedLower) || rackLower.includes(t.trimmedLower)) return 4;
        for (const cand of skuCandidates) {
          if (extractSkuNumber(cand) === null && cand.toLowerCase().includes(t.trimmedLower)) return 4;
        }
        return -1;
      }
      const numRe = new RegExp(`(^|[^0-9])0*${t.skuNum}([^0-9]|$)`, "i");
      if (numRe.test(nameLower)) return 2;
      if (numRe.test(brandLower) || numRe.test(modelLower) || numRe.test(rackLower)) return 4;
      for (const cand of skuCandidates) {
        if (extractSkuNumber(cand) === null && numRe.test(cand)) return 4;
      }
      return -1;
    }

    if (nameLower.startsWith(t.trimmedLower)) return 2;
    if (nameLower.includes(t.trimmedLower)) return 3;

    if (t.cleanAlnum.length >= 2) {
      if (nameLower.replace(/[^a-z0-9]/g, "").includes(t.cleanAlnum)) return 3;
      for (const cand of skuCandidates) {
        if (extractSkuNumber(cand) === null && cand.toLowerCase().replace(/[^a-z0-9]/g, "").includes(t.cleanAlnum)) {
          return 4;
        }
      }
    }

    if (t.isExplicitSku) {
      if (modelLower.includes(t.trimmedLower) || barcodeLower.includes(t.trimmedLower)) return 4;
      return -1;
    }

    if (!t.hasDigits && skuCandidates.some(c => c.toLowerCase().includes(t.trimmedLower))) return 4;
    if (brandLower.includes(t.trimmedLower) || modelLower.includes(t.trimmedLower) || rackLower.includes(t.trimmedLower)) return 4;
    if (
      serialLower.includes(t.trimmedLower) ||
      hsnLower.includes(t.trimmedLower) ||
      barcodeLower.includes(t.trimmedLower) ||
      supplierLower.includes(t.trimmedLower) ||
      companyLower.includes(t.trimmedLower)
    ) {
      return 5;
    }

    if (Array.isArray(p.suppliers)) {
      for (const s of p.suppliers) {
        if (`${s.supplier_name || ""} ${s.trade_name || ""}`.toLowerCase().includes(t.trimmedLower)) return 5;
      }
    }

    if (t.hasMultiTokens) {
      const skuVariants = [];
      for (const cand of skuCandidates) {
        const cNum = extractSkuNumber(cand);
        if (cNum !== null) {
          skuVariants.push(`sku-${String(cNum).padStart(3, "0")}`, `sku${String(cNum).padStart(3, "0")}`, `sku${cNum}`, `sku-${cNum}`);
        } else {
          skuVariants.push(cand);
        }
      }
      const supNames = Array.isArray(p.suppliers)
        ? p.suppliers.map(s => `${s.supplier_name || ""} ${s.trade_name || ""}`).join(" ")
        : "";
      const textFields = `${nameLower} ${brandLower} ${modelLower} ${rackLower}`;
      const combinedAll = `${skuVariants.join(" ")} ${textFields} ${serialLower} ${hsnLower} ${barcodeLower} ${supplierLower} ${companyLower} ${supNames}`.toLowerCase();

      const allOk = t.tokens.every((tok) => {
        const tokSkuM = tok.match(/^(?:del-\d+-)*sku[\s\-_#:]*0*(\d+)$/i);
        if (tokSkuM) {
          const tokSkuNum = parseInt(tokSkuM[1], 10);
          return skuCandidates.some(c => extractSkuNumber(c) === tokSkuNum) || textFields.includes(tok);
        }
        if (/^\d{1,3}$/.test(tok)) {
          const tokNum = parseInt(tok, 10);
          const skuHit = skuCandidates.some(c => extractSkuNumber(c) === tokNum);
          const numRe = new RegExp(`(^|[^0-9])0*${tokNum}([^0-9]|$)`, "i");
          return skuHit || numRe.test(textFields);
        }
        return combinedAll.includes(tok);
      });
      if (allOk) return 5;
    }

    return -1;
  }

  function match(p, rawQuery) {
    return score(p, rawQuery) >= 0;
  }

  function filterAndSort(products, rawQuery) {
    const list = Array.isArray(products) ? products : [];
    const t = parse(rawQuery);
    if (!t.hasSearch) return list;
    return list
      .map((item, idx) => ({ item, r: score(item, rawQuery), idx }))
      .filter(x => x.r >= 0)
      .sort((a, b) => a.r - b.r || a.idx - b.idx)
      .map(x => x.item);
  }

  return { parse, extractSkuNumber, score, match, filterAndSort };
})();

window.attachTableSorting = function(tableOrSelector, onSort) {
  const table = typeof tableOrSelector === 'string' ? document.getElementById(tableOrSelector) || document.querySelector(tableOrSelector) : tableOrSelector;
  if (!table) return;
  const ths = table.querySelectorAll("thead th[data-sort-key]");
  ths.forEach(th => {
    th.style.cursor = "pointer";
    th.style.userSelect = "none";
    th.title = "Click to sort by " + (th.textContent.trim().replace(/[↕️🔼🔽]/g, ''));

    if (!th.dataset.sortListenerAttached) {
      th.dataset.sortListenerAttached = "true";
      th.addEventListener("click", () => {
        const key = th.dataset.sortKey;
        const currentDir = th.dataset.sortDir || "asc";
        const newDir = currentDir === "asc" ? "desc" : "asc";

        ths.forEach(otherTh => {
          delete otherTh.dataset.sortDir;
          const oldIcon = otherTh.querySelector(".sort-icon");
          if (oldIcon) oldIcon.remove();
        });

        th.dataset.sortDir = newDir;
        let icon = th.querySelector(".sort-icon");
        if (!icon) {
          icon = document.createElement("span");
          icon.className = "sort-icon";
          icon.style.marginLeft = "4px";
          icon.style.fontSize = "11px";
          th.appendChild(icon);
        }
        icon.textContent = newDir === "asc" ? " 🔼" : " 🔽";

        if (typeof onSort === "function") {
          onSort(key, newDir);
        }
      });
    }
  });
};

window.isCurrentUserSuperadmin = function() {
  try {
    const u = (typeof currentUser !== "undefined" && currentUser) ? currentUser : window.currentUser;
    const role = String(u?.role || (typeof localStorage !== "undefined" ? localStorage.getItem("role") : "") || "").toLowerCase().trim();
    const uname = String(u?.username || (typeof localStorage !== "undefined" ? localStorage.getItem("username") : "") || "").toLowerCase().trim();
    return role === "superadmin" || role === "super_admin" || uname === "superadmin";
  } catch (_) {
    return false;
  }
};

window.openErpDeleteConfirmModal = function({
  title = "Confirm Permanent Deletion",
  subtitle = "Please review all warning terms below before deleting.",
  itemLabel = "",
  warnings = [],
  confirmText = "OK, Delete Permanently",
  cancelText = "Cancel"
} = {}) {
  return new Promise((resolve) => {
    const safeEsc = typeof esc === "function"
      ? esc
      : (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    const cleanWarnings = Array.isArray(warnings) && warnings.length > 0
      ? warnings
      : [{ lead: "Permanent action:", text: "Once deleted, this record cannot be recovered or undone." }];

    const warningsHtml = cleanWarnings.map((w) => {
      if (w && typeof w === "object") {
        const leadHtml = w.lead ? `<strong>${safeEsc(w.lead)}</strong> ` : "";
        return `<li>${leadHtml}${safeEsc(w.text || "")}</li>`;
      }
      return `<li>${safeEsc(String(w || ""))}</li>`;
    }).join("");

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay erp-delete-confirm-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.72);z-index:10060;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

    overlay.innerHTML = `
      <div class="modal-box" role="alertdialog" aria-modal="true" aria-labelledby="erpDelConfirmTitle" style="max-width:520px;width:100%;background:var(--bg-primary,#ffffff);border-radius:12px;padding:22px 24px;border:2px solid rgba(220,38,38,0.45);box-shadow:0 24px 48px -12px rgba(0,0,0,0.45);">
        <div style="display:flex;align-items:flex-start;gap:12px;margin-bottom:14px;">
          <div style="width:42px;height:42px;border-radius:50%;background:rgba(220,38,38,0.14);color:#dc2626;display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">🗑️</div>
          <div style="flex:1;min-width:0;">
            <h3 id="erpDelConfirmTitle" style="font-size:16px;font-weight:800;color:#dc2626;margin:0;line-height:1.3;">${safeEsc(title)}</h3>
            ${subtitle ? `<div style="font-size:12px;color:var(--text3,#64748b);margin-top:3px;">${safeEsc(subtitle)}</div>` : ""}
          </div>
          <button type="button" class="btn btn-sm btn-outline erpDelConfirmCloseBtn" style="padding:2px 8px;flex-shrink:0;">&times;</button>
        </div>

        ${itemLabel ? `
          <div style="background:var(--bg-secondary,#f8fafc);border:1px solid var(--border,#e2e8f0);border-radius:8px;padding:9px 12px;font-size:12.5px;color:var(--text1,#0f172a);margin-bottom:12px;word-break:break-word;">
            <strong>Record to Delete:</strong> ${safeEsc(itemLabel)}
          </div>
        ` : ""}

        <div style="background:rgba(220,38,38,0.06);border:1.5px solid rgba(220,38,38,0.32);border-radius:8px;padding:12px 14px;margin-bottom:18px;font-size:12.5px;color:var(--text1,#0f172a);line-height:1.55;">
          <div style="font-weight:800;color:#b91c1c;margin-bottom:6px;display:flex;align-items:center;gap:6px;">
            <span>⚠️ Warning &amp; Terms Upon Deletion</span>
          </div>
          <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:5px;">
            ${warningsHtml}
          </ul>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary erpDelConfirmCloseBtn" id="erpDelCancelBtn" style="padding:8px 16px;font-weight:600;">${safeEsc(cancelText)}</button>
          <button type="button" class="btn btn-danger" id="erpDelOkBtn" style="background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff;border:none;padding:8px 20px;font-weight:800;">${safeEsc(confirmText)}</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      resolve(accepted);
    };

    const onKeyDown = (ev) => {
      if (ev.key === "Escape") finish(false);
    };
    document.addEventListener("keydown", onKeyDown);

    overlay.querySelectorAll(".erpDelConfirmCloseBtn").forEach((btn) => {
      btn.addEventListener("click", () => finish(false));
    });
    overlay.querySelector("#erpDelOkBtn")?.addEventListener("click", () => finish(true));
    overlay.querySelector("#erpDelCancelBtn")?.focus();
  });
};

window.formatIstAuditDateTime = function(val) {
  if (!val) return "—";
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val).slice(0, 22);
    return d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  } catch (_) {
    return String(val).slice(0, 22);
  }
};

window.resolveSuperadminActorName = function(row) {
  if (!row || typeof row !== "object") return "";
  const isSyntheticIdLabel = (val) => /^User #\d+$/i.test(String(val || "").trim());
  const candidates = [
    row.modified_by_name,
    row.modified_by_username,
    row.updated_by_name,
    row.created_by_username,
    row.created_by_name,
    row.created_by_user,
    row.changed_by_user,
    row.uploaded_by_name,
    row.assigned_by_name,
    row.validated_by_name,
    row.sent_by_name,
    row.user_name,
    row.cashier_name
  ];
  for (const c of candidates) {
    const s = String(c || "").trim();
    if (s && !isSyntheticIdLabel(s)) return s;
  }
  const fallbackRaw = String(row.modified_by_name || "").trim();
  if (fallbackRaw) return fallbackRaw;
  const fallbackId = row.modified_by || row.created_by || row.cashier_id || row.changed_by || row.uploaded_by || row.marked_by || row.updated_by;
  return fallbackId ? `User #${fallbackId}` : "";
};

window.formatSuperadminAuditCellHtml = function(row) {
  if (!row || typeof row !== "object") {
    return `<div class="sa-audit-cell"><span class="sa-audit-date">—</span></div>`;
  }
  const actorRaw = window.resolveSuperadminActorName(row);
  const dtRaw = row.modified_at || row.updated_at || row.uploaded_at || row.created_at || row.timestamp || "";
  if (!actorRaw && !dtRaw) {
    return `<div class="sa-audit-cell"><span class="sa-audit-date">—</span></div>`;
  }
  const actorText = actorRaw ? String(actorRaw).trim() : "System";
  const dtText = dtRaw ? window.formatIstAuditDateTime(dtRaw) : "—";
  return `
    <div class="sa-audit-cell">
      <span class="sa-audit-actor" title="${esc(actorText)}">${esc(actorText)}</span>
      <span class="sa-audit-date" title="Modified Date (IST)">${esc(dtText)}</span>
    </div>
  `;
};

window.renderSuperadminAuditStrip = function(row, label = "Audit Record") {
  if (!window.isCurrentUserSuperadmin() || !row) return "";
  const actor = window.resolveSuperadminActorName(row) || "System";
  const dt = window.formatIstAuditDateTime(row.modified_at || row.updated_at || row.created_at);
  return `
    <div class="sa-audit-strip">
      <span>🛡️ <strong>${esc(label)}:</strong> Modified by <strong>${esc(actor)}</strong></span>
      <span>🕒 Modified Date: <strong>${esc(dt)}</strong></span>
    </div>
  `;
};

const SA_AUDIT_SKIP_TBODY_IDS = new Set([
  "secLogsTableBody",
  "secBlockedTableBody",
  "srvEpTableBody",
  "srvReqTableBody",
  "srvDbTablesBody",
  "srvTopIpsBody",
  "saAuditLogsTableBody",
  "cartTableBody",
  "mpItemsTableBody",
  "pSuppliersTableBody",
  "invPreviewTbody",
  "bcProductTableBody",
  "processModalEmpList",
  "reconcileTableBody",
  "notifCenterTableBody"
]);

window.applySuperadminTableAuditColumn = function(targetTableOrTbody, rows, options = {}) {
  try {
    if (!window.isCurrentUserSuperadmin() || typeof document === "undefined") return;
    const el = typeof targetTableOrTbody === "string"
      ? (document.getElementById(targetTableOrTbody) || document.querySelector(targetTableOrTbody))
      : targetTableOrTbody;
    if (!el || typeof el.closest !== "function") return;

    const table = el.tagName === "TABLE" ? el : el.closest("table");
    if (!table || table.dataset?.skipSaAudit === "1") return;

    const tbody = el.tagName === "TBODY" ? el : table.querySelector("tbody");
    if (!tbody || (tbody.id && SA_AUDIT_SKIP_TBODY_IDS.has(tbody.id))) return;

    const thead = table.querySelector("thead");
    if (thead && !thead.querySelector("th.sa-audit-col")) {
      const hdrRows = Array.from(thead.children).filter(r => r.tagName === "TR");
      if (hdrRows.length > 0) {
        const lastHdrRow = hdrRows[hdrRows.length - 1];
        let targetHdrRow = lastHdrRow;
        let insertBeforeTh = null;
        let rowSpanVal = 1;

        if (hdrRows.length > 1) {
          const topHdrRow = hdrRows[0];
          const topLastTh = topHdrRow.lastElementChild;
          if (topLastTh && topLastTh.rowSpan > 1 && /^(actions?|act\.?)$/i.test((topLastTh.textContent || "").replace(/[^\w\s]/g, "").trim())) {
            targetHdrRow = topHdrRow;
            insertBeforeTh = topLastTh;
            rowSpanVal = hdrRows.length;
          } else {
            if (topLastTh) topLastTh.colSpan = (topLastTh.colSpan || 1) + 1;
            const subLast = lastHdrRow.lastElementChild;
            if (subLast && /^(actions?|act\.?)$/i.test((subLast.textContent || "").replace(/[^\w\s]/g, "").trim())) {
              insertBeforeTh = subLast;
            }
          }
        } else {
          const lastTh = lastHdrRow.lastElementChild;
          if (lastTh && /^(actions?|act\.?)$/i.test((lastTh.textContent || "").replace(/[^\w\s]/g, "").trim())) {
            insertBeforeTh = lastTh;
          }
        }

        const beforeAction = Boolean(insertBeforeTh) && !options.appendAtEnd;
        table.dataset.saAuditBeforeAction = beforeAction ? "1" : "0";

        const colgroup = table.querySelector("colgroup");
        if (colgroup && !colgroup.querySelector("col.sa-audit-col-spec")) {
          const colEl = document.createElement("col");
          colEl.className = "sa-audit-col-spec";
          colEl.style.width = "155px";
          if (beforeAction && colgroup.lastElementChild) {
            colgroup.insertBefore(colEl, colgroup.lastElementChild);
          } else {
            colgroup.appendChild(colEl);
          }
        }

        const th = document.createElement("th");
        th.className = "sa-audit-col" + (options.noPrint ? " no-print" : "");
        th.textContent = "Modified By / Date";
        if (rowSpanVal > 1) th.rowSpan = rowSpanVal;
        if (beforeAction && insertBeforeTh) {
          targetHdrRow.insertBefore(th, insertBeforeTh);
        } else {
          targetHdrRow.appendChild(th);
        }
      }
    }

    let totalCols = 0;
    if (thead) {
      const topRow = Array.from(thead.children).find(r => r.tagName === "TR");
      if (topRow) {
        totalCols = Array.from(topRow.children).reduce((s, c) => s + (c.colSpan || 1), 0);
      }
    }

    const tfoot = table.querySelector("tfoot");
    if (tfoot && !tfoot.dataset.saAuditTfoot) {
      tfoot.dataset.saAuditTfoot = "1";
      Array.from(tfoot.children).filter(r => r.tagName === "TR").forEach(tr => {
        const lastTd = tr.lastElementChild;
        if (lastTd && lastTd.colSpan > 1) {
          lastTd.colSpan += 1;
        } else {
          const spacer = document.createElement("td");
          spacer.className = "sa-audit-col" + (options.noPrint ? " no-print" : "");
          if (table.dataset.saAuditBeforeAction === "1" && tr.lastElementChild) {
            tr.insertBefore(spacer, tr.lastElementChild);
          } else {
            tr.appendChild(spacer);
          }
        }
      });
    }

    const beforeAction = table.dataset.saAuditBeforeAction === "1";
    const itemsList = Array.isArray(rows) ? rows : [];
    const trList = Array.from(tbody.children).filter(r => r.tagName === "TR");
    let itemIdx = 0;

    trList.forEach(tr => {
      const children = Array.from(tr.children);
      const isColspanRow = children.length === 1 && (children[0].colSpan || 1) >= 2;
      const isSubRow = tr.classList.contains("bill-accordion-row") || tr.dataset.subrow === "1" || isColspanRow;

      if (isSubRow) {
        if (children.length === 1 && children[0].colSpan > 1 && children[0].colSpan < 100 && totalCols > children[0].colSpan) {
          children[0].colSpan = totalCols;
        }
        return;
      }

      if (options.skipRows) return;
      const rowData = itemsList[itemIdx++] || null;
      if (children.some(td => td.classList.contains("sa-audit-col"))) return;

      const td = document.createElement("td");
      td.className = "sa-audit-col" + (options.noPrint ? " no-print" : "");
      td.innerHTML = window.formatSuperadminAuditCellHtml(rowData);
      if (beforeAction && tr.lastElementChild) {
        tr.insertBefore(td, tr.lastElementChild);
      } else {
        tr.appendChild(td);
      }
    });
  } catch (_) {}
};

window.renderPaginatedTable = function(optionsOrData, argRenderRow, argPageSize, argTbody, argPagContainer, argInfoContainer, argCurrentPage) {
  let opts = {};
  if (Array.isArray(optionsOrData)) {
    opts = {
      data: optionsOrData,
      renderRow: argRenderRow,
      pageSize: argPageSize || 10,
      tbody: argTbody,
      paginationContainer: argPagContainer,
      infoContainer: argInfoContainer,
      currentPage: argCurrentPage || 1
    };
  } else if (optionsOrData && typeof optionsOrData === "object") {
    opts = optionsOrData;
  }

  const {
    data = [],
    pageSize = 10,
    currentPage = 1,
    tbody,
    paginationContainer,
    infoContainer,
    renderRow,
    onRender
  } = opts;

  const tbodyEl = typeof tbody === "string" ? document.getElementById(tbody) || document.querySelector(tbody) : tbody;
  if (!tbodyEl) return;

  if (typeof renderRow !== "function") {
    console.error("renderPaginatedTable error: renderRow is not a function", renderRow);
    return;
  }

  const totalItems = data.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const curPage = Math.max(1, Math.min(currentPage, totalPages));

  const startIdx = (curPage - 1) * pageSize;
  const endIdx = Math.min(totalItems, startIdx + pageSize);
  const pageItems = data.slice(startIdx, endIdx);

  if (totalItems === 0) {
    tbodyEl.innerHTML = `<tr><td colspan="100" style="text-align:center;padding:20px;color:var(--text3);">No records found.</td></tr>`;
    if (typeof window.applySuperadminTableAuditColumn === "function") {
      window.applySuperadminTableAuditColumn(tbodyEl, [], { skipRows: true });
    }
    const pagEl = typeof paginationContainer === "string" ? document.getElementById(paginationContainer) || document.querySelector(paginationContainer) : paginationContainer;
    if (pagEl) pagEl.innerHTML = "";
    const infoEl = typeof infoContainer === "string" ? document.getElementById(infoContainer) || document.querySelector(infoContainer) : infoContainer;
    if (infoEl) infoEl.innerHTML = "";
    return;
  }

  tbodyEl.innerHTML = pageItems.map((item, i) => renderRow(item, startIdx + i)).join("");
  if (typeof window.applySuperadminTableAuditColumn === "function") {
    window.applySuperadminTableAuditColumn(tbodyEl, pageItems);
  }

  const infoEl = typeof infoContainer === "string" ? document.getElementById(infoContainer) || document.querySelector(infoContainer) : infoContainer;
  if (infoEl) {
    infoEl.innerHTML = `<span style="font-size:12px;color:var(--text3);font-weight:500;">Showing <strong>${startIdx + 1}</strong> to <strong>${endIdx}</strong> of <strong>${totalItems}</strong> entries</span>`;
  }

  const pagEl = typeof paginationContainer === "string" ? document.getElementById(paginationContainer) || document.querySelector(paginationContainer) : paginationContainer;
  if (pagEl) {
    renderPagination(pagEl, curPage, totalPages, (newPage) => {
      window.renderPaginatedTable({
        ...opts,
        currentPage: newPage
      });
    });
  }

  if (typeof onRender === "function") {
    onRender(pageItems, curPage);
  }
};

/**
 * Lookahead-1 Server-Side Paged Table Engine:
 * - Initially loads Page 1 (e.g. 10 rows).
 * - Once rendered, silently prefetches ONLY Page 2 (next 10 rows) in background and STOPS.
 * - Navigating to Page N displays immediately if prefetched, then prefetches ONLY Page N+1 and STOPS.
 * - Changing search/filters/sorting aborts stale prefetches and resets cleanly to Page 1.
 */
window.createServerPagedTable = function(config = {}) {
  const pageSize = Math.max(1, parseInt(config.pageSize, 10) || 10);
  const state = {
    generation: 0,
    currentPage: 1,
    total: 0,
    lastMeta: null,
    cache: new Map(), // page -> { items, total, meta }
    inflight: new Map() // page -> { promise, controller }
  };

  function getEl(target) {
    if (!target) return null;
    return typeof target === "string"
      ? (document.getElementById(target) || document.querySelector(target))
      : target;
  }

  function abortUnusedPrefetches(keepPage) {
    for (const [pg, entry] of state.inflight.entries()) {
      if (pg !== keepPage) {
        try { entry.controller.abort(); } catch (_) {}
        state.inflight.delete(pg);
      }
    }
  }

  function reset() {
    state.generation++;
    abortUnusedPrefetches(-1);
    state.cache.clear();
    state.inflight.clear();
    state.currentPage = 1;
  }

  function fetchOrJoinPage(pageNum, gen) {
    if (state.cache.has(pageNum)) {
      return Promise.resolve(state.cache.get(pageNum));
    }
    if (state.inflight.has(pageNum)) {
      return state.inflight.get(pageNum).promise;
    }

    const controller = new AbortController();
    const promise = (async () => {
      try {
        const res = await config.fetchPage(pageNum, pageSize, controller.signal);
        if (gen !== state.generation || controller.signal.aborted) {
          return null;
        }
        const items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
        const total = res && typeof res.total === "number"
          ? res.total
          : (res?.pagination?.total ?? items.length);
        const normalized = { items, total, meta: res };
        state.cache.set(pageNum, normalized);
        return normalized;
      } finally {
        const cur = state.inflight.get(pageNum);
        if (cur && cur.controller === controller) {
          state.inflight.delete(pageNum);
        }
      }
    })();

    state.inflight.set(pageNum, { promise, controller });
    return promise;
  }

  function scheduleNextPrefetch(curPage, totalPages, gen) {
    const nextPage = curPage + 1;
    if (nextPage > totalPages) return;
    if (state.cache.has(nextPage) || state.inflight.has(nextPage)) return;

    setTimeout(() => {
      if (gen !== state.generation || state.currentPage !== curPage) return;
      if (state.cache.has(nextPage) || state.inflight.has(nextPage)) return;
      fetchOrJoinPage(nextPage, gen).catch(() => {});
    }, 80);
  }

  function renderResolvedPage(resolved, curPage, gen) {
    if (!resolved || gen !== state.generation) return;
    const tbodyEl = getEl(config.tbody);
    const pagEl = getEl(config.paginationContainer);
    const infoEl = getEl(config.infoContainer);
    if (!tbodyEl) return;

    const { items, total, meta } = resolved;
    state.total = total;
    state.lastMeta = meta;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.max(1, Math.min(curPage, totalPages));
    state.currentPage = safePage;

    if (typeof config.onDataLoaded === "function") {
      config.onDataLoaded(meta, items, safePage, total);
    }

    if (total === 0 || items.length === 0) {
      const emptyMarkup = typeof config.emptyHtml === "function" ? config.emptyHtml(meta) : config.emptyHtml;
      tbodyEl.innerHTML = emptyMarkup || `<tr><td colspan="100" style="text-align:center;padding:24px;color:var(--text3);">No records found.</td></tr>`;
      if (typeof window.applySuperadminTableAuditColumn === "function") {
        window.applySuperadminTableAuditColumn(tbodyEl, [], { skipRows: true });
      }
      if (pagEl) pagEl.innerHTML = "";
      if (infoEl) infoEl.innerHTML = `<span style="font-size:12px;color:var(--text3);font-weight:500;">Showing 0 entries</span>`;
      if (typeof config.onRender === "function") config.onRender([], safePage, meta);
      return;
    }

    const startIdx = (safePage - 1) * pageSize;
    const endIdx = Math.min(total, startIdx + items.length);

    tbodyEl.innerHTML = items.map((item, i) => config.renderRow(item, startIdx + i, meta)).join("");
    if (typeof window.applySuperadminTableAuditColumn === "function") {
      window.applySuperadminTableAuditColumn(tbodyEl, items, config.auditOptions || {});
    }

    if (infoEl) {
      infoEl.innerHTML = `<span style="font-size:12px;color:var(--text3);font-weight:500;">Showing <strong>${startIdx + 1}</strong> to <strong>${endIdx}</strong> of <strong>${total}</strong> entries</span>`;
    }

    if (pagEl) {
      renderPagination(pagEl, safePage, totalPages, (newPage) => {
        goToPage(newPage);
      });
    }

    if (typeof config.onRender === "function") {
      config.onRender(items, safePage, meta);
    }

    // Strict 1-page lookahead in background, then STOP until user advances
    scheduleNextPrefetch(safePage, totalPages, gen);
  }

  async function goToPage(pageNum = 1) {
    const targetPage = Math.max(1, parseInt(pageNum, 10) || 1);
    const gen = state.generation;
    state.currentPage = targetPage;

    // Cancel any obsolete background prefetch for other pages while keeping targetPage if in-flight
    abortUnusedPrefetches(targetPage);

    const tbodyEl = getEl(config.tbody);
    const cached = state.cache.get(targetPage);
    if (cached) {
      renderResolvedPage(cached, targetPage, gen);
      return cached;
    }

    if (tbodyEl) {
      tbodyEl.innerHTML = `<tr><td colspan="100" style="text-align:center;padding:24px;color:var(--text3);"><div class="spinner" style="display:inline-block;margin-right:8px;vertical-align:middle;"></div> Loading page ${targetPage}...</td></tr>`;
    }

    try {
      const resolved = await fetchOrJoinPage(targetPage, gen);
      if (!resolved || gen !== state.generation) return null;
      // Handle rare case where items were deleted and targetPage > new totalPages
      const maxPage = Math.max(1, Math.ceil((resolved.total || 0) / pageSize));
      if (targetPage > maxPage) {
        return goToPage(maxPage);
      }
      renderResolvedPage(resolved, targetPage, gen);
      return resolved;
    } catch (err) {
      if (err && err.name === "AbortError") return null;
      if (typeof config.onError === "function" && gen === state.generation) {
        try { config.onError(err); } catch (_) {}
      }
      if (tbodyEl && gen === state.generation) {
        tbodyEl.innerHTML = `<tr><td colspan="100" style="text-align:center;padding:20px;color:var(--danger);">Error loading data: ${esc(err?.message || 'Network error')}</td></tr>`;
      }
      return null;
    }
  }

  async function reload(page = 1) {
    reset();
    return goToPage(page);
  }

  function getCachedPageItems(page = state.currentPage) {
    return state.cache.get(page)?.items || [];
  }

  return {
    reload,
    goToPage,
    reset,
    getCurrentPage: () => state.currentPage,
    getTotal: () => state.total,
    getLastMeta: () => state.lastMeta,
    getCachedPageItems,
    _getState: () => state
  };
};

window.applyTablePagination = function(tableOrSelector, pageSize = 10, defaultPage = 1) {
  const table = typeof tableOrSelector === "string" ? document.querySelector(tableOrSelector) : tableOrSelector;
  if (!table) return;

  const tbody = table.querySelector("tbody");
  if (!tbody) return;

  const allRows = Array.from(tbody.children).filter(r => r.tagName === "TR");
  if (allRows.length === 0) return;

  let container = table.parentElement.querySelector(".table-pagination-footer");
  if (!container) {
    container = document.createElement("div");
    container.className = "table-pagination-footer";
    container.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;";
    container.innerHTML = `
      <div class="table-pagination-info" style="font-size:12px;color:var(--text3);"></div>
      <div class="pagination table-pagination-controls"></div>
    `;
    table.parentElement.appendChild(container);
  }

  const infoEl = container.querySelector(".table-pagination-info");
  const controlsEl = container.querySelector(".table-pagination-controls");

  function showPage(page) {
    const totalItems = allRows.length;
    const totalPages = Math.ceil(totalItems / pageSize) || 1;
    const curPage = Math.max(1, Math.min(page, totalPages));

    const startIdx = (curPage - 1) * pageSize;
    const endIdx = Math.min(totalItems, startIdx + pageSize);

    allRows.forEach((row, idx) => {
      if (idx >= startIdx && idx < endIdx) {
        row.style.display = "";
      } else {
        row.style.display = "none";
      }
    });

    if (infoEl) {
      infoEl.innerHTML = `<span style="font-size:12px;color:var(--text3);font-weight:500;">Showing <strong>${startIdx + 1}</strong> to <strong>${endIdx}</strong> of <strong>${totalItems}</strong> entries</span>`;
    }

    if (controlsEl) {
      renderPagination(controlsEl, curPage, totalPages, (newPage) => {
        showPage(newPage);
      });
    }
  }

  showPage(defaultPage);
};

// ═══════════════ AUTH CHECK ═══════════════

async function initDashboard() {
  const token = getToken();
  if (!token) { window.location.replace("/admin"); return; }

  try {
    const res = await fetch(`${API_BASE}/auth/me`, { headers: authHeaders() });
    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error("Session expired");
    }

    window.currentUser = currentUser = data.user;
    window.currentMenus = currentMenus = (data.menus || []).filter(m => {
      if (currentUser.role === 'superadmin') {
        const isToday = (m.menu_label && m.menu_label.toLowerCase().includes("today task")) ||
                        (m.menu_key && m.menu_key.toLowerCase().includes("today_tasks"));
        return !isToday;
      }
      return true;
    });
    window.currentCompanies = currentCompanies = data.companies || [];

    // Lock company selection to logged-in user's assigned company if not superadmin
    if (currentUser.role !== "superadmin") {
      window.selectedCompanyId = selectedCompanyId = currentUser.company_id ? String(currentUser.company_id) : "all";
      localStorage.setItem("selectedCompanyId", selectedCompanyId);
    } else {
      window.selectedCompanyId = selectedCompanyId = localStorage.getItem("selectedCompanyId") || "all";
    }

    // Update stored user
    localStorage.setItem("erp_user", JSON.stringify(currentUser));

    // Render UI
    renderUserInfo();
    renderSidebar();
    renderCompanySwitcher();
    renderTopbarQuickActions();
    setDate();

    // Load modules
    loadModules();

    // Preserve active route across refresh
    const hashRoute = location.hash.replace(/^#/, '');
    const savedRoute = hashRoute || localStorage.getItem("currentRoute");
    const isSuper = currentUser.role === "superadmin";
    const isTodayRoute = savedRoute && (savedRoute.includes("today_tasks") || savedRoute === "today_tasks");

    if (savedRoute && window.hasMenuAccess(savedRoute) && !(isSuper && isTodayRoute)) {
      switchTab(savedRoute);
    } else if (!isSuper) {
      // Default dashboard for employees/staff is Today Tasks
      const todayTasksMenu = currentMenus.find(m => m.menu_key && m.menu_key.includes("today_tasks") && window.hasMenuAccess(m.menu_key)) || currentMenus[0];
      if (todayTasksMenu) switchTab(todayTasksMenu.menu_key);
      else if (currentMenus.length > 0) switchTab(currentMenus[0].menu_key);
    } else if (currentMenus.length > 0) {
      const saDefault = currentMenus.find(m => m.menu_key === 'sa_dashboard' || m.menu_key === 'sa_companies' || m.menu_key === 'sa_superpanel') ||
                        currentMenus.find(m => !m.menu_key.includes('today_tasks')) ||
                        currentMenus[0];
      if (saDefault) switchTab(saDefault.menu_key);
    }

    // Start activity heartbeat (keeps online status accurate)
    startHeartbeat();

    // Start 10-minute session timeout for all users except superadmin
    initSessionTimeout(data);

    // Initialize system-wide web & in-app notification center
    if (window.ErpNotifications && typeof window.ErpNotifications.start === "function") {
      window.ErpNotifications.start();
    }

  } catch (err) {
    console.error("Auth check failed:", err);
    localStorage.removeItem("erp_token");
    localStorage.removeItem("erp_user");
    localStorage.removeItem("erp_session_expires_at");
    window.location.replace("/admin");
  }
}

// ═══════════════ ACTIVITY HEARTBEAT ═══════════════

let heartbeatTimer = null;
const SHARED_HEARTBEAT_KEY = "erp_last_heartbeat_at";
const SHARED_NOTIF_POLL_KEY = "erp_notif_shared_poll_v1";
const SHARED_NOTIF_LOCK_KEY = "erp_notif_poll_lock_v1";
const SHARED_WRITE_TS_KEY = "erp_last_write_ts";

function recordSharedHeartbeat(ts = Date.now()) {
  try { localStorage.setItem(SHARED_HEARTBEAT_KEY, String(ts)); } catch (_) {}
}

function getLastSharedHeartbeat() {
  try { return parseInt(localStorage.getItem(SHARED_HEARTBEAT_KEY) || "0", 10) || 0; } catch (_) { return 0; }
}

function isSharedHeartbeatDue(minIntervalMs = 110000) {
  return (Date.now() - getLastSharedHeartbeat()) >= minIntervalMs;
}

function startHeartbeat() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  // /api/auth/me just verified session & pulsed last_login_at
  recordSharedHeartbeat();

  async function sendPing() {
    if (!getToken()) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (!isSharedHeartbeatDue(110000)) return;
    const u = window.currentUser || getUser();
    if (u && u.role !== "superadmin") {
      const exp = parseInt(localStorage.getItem("erp_session_expires_at") || "0", 10);
      if (exp && exp <= Date.now()) {
        checkSessionTimeout();
        return;
      }
    }
    recordSharedHeartbeat();
    try {
      const res = await fetch(`${API_BASE}/auth?action=heartbeat`, { headers: authHeaders() });
      if (res && res.status === 401) {
        triggerAutoLogout("Your session has expired due to 10 minutes of inactivity. Please sign in again.");
      }
    } catch (e) {}
  }
  heartbeatTimer = setInterval(sendPing, 120000); // Fallback pulse check every 2 min (piggybacked on active polls)
}

// ═══════════════ RENDER USER INFO ═══════════════

function renderUserInfo() {
  const u = currentUser;
  if (!u) return;
  document.getElementById("userName").textContent = u.username;
  document.getElementById("userRole").textContent = u.role.replace(/_/g, " ");
  document.getElementById("headerAvatar").textContent = u.username.charAt(0).toUpperCase();

  const userInfoEl = document.getElementById("userInfo");
  if (userInfoEl && !userInfoEl.dataset.hasSettingsClick) {
    userInfoEl.dataset.hasSettingsClick = "true";
    userInfoEl.style.cursor = "pointer";
    userInfoEl.title = "Click to view Profile & Settings (Email OTP)";
    userInfoEl.addEventListener("click", (e) => {
      e.preventDefault();
      if (typeof switchTab === "function") {
        switchTab("gen_settings");
      }
    });
  }

  // Update brand
  if (u.company_logo) {
    const logoBox = document.getElementById("logoBox");
    logoBox.innerHTML = `<img src="${u.company_logo}" style="width:100%;height:100%;object-fit:contain;border-radius:8px;" alt="Logo">`;
  }
  document.getElementById("brandText").innerHTML = `${esc(u.company_name)}<span id="portalLabel">${esc(u.role.replace(/_/g, " "))}</span>`;
}

// ═══════════════ RENDER SIDEBAR MENUS ═══════════════

function getOpenNavGroupKeys() {
  try {
    const raw = localStorage.getItem("erp_open_nav_groups");
    if (!raw) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : null;
  } catch (_) {
    return null;
  }
}

function saveOpenNavGroupKeys(keysSet) {
  try {
    localStorage.setItem("erp_open_nav_groups", JSON.stringify([...keysSet]));
  } catch (_) {}
}

function setNavGroupOpen(groupEl, shouldOpen, persist = true, collapseOthers = true) {
  if (!groupEl) return;
  if (shouldOpen && collapseOthers) {
    document.querySelectorAll("#sidebarNav .nav-group").forEach((otherEl) => {
      if (otherEl !== groupEl) {
        otherEl.classList.remove("is-open");
        const oBtn = otherEl.querySelector(".nav-category");
        const oPanel = otherEl.querySelector(".nav-group-items");
        if (oBtn) oBtn.setAttribute("aria-expanded", "false");
        if (oPanel) oPanel.setAttribute("aria-hidden", "true");
      }
    });
  }
  groupEl.classList.toggle("is-open", shouldOpen);
  const btn = groupEl.querySelector(".nav-category");
  const panel = groupEl.querySelector(".nav-group-items");
  if (btn) btn.setAttribute("aria-expanded", String(shouldOpen));
  if (panel) panel.setAttribute("aria-hidden", String(!shouldOpen));

  if (persist) {
    const openSet = new Set();
    document.querySelectorAll("#sidebarNav .nav-group.is-open").forEach((el) => {
      if (el.dataset.cat) openSet.add(el.dataset.cat);
    });
    saveOpenNavGroupKeys(openSet);
  }
}

function renderSidebar() {
  const nav = document.getElementById("sidebarNav");
  nav.innerHTML = "";

  const isSuper = currentUser.role === "superadmin";
  if (!isSuper && currentMenus.length === 0) {
    nav.innerHTML = `<div class="empty-state" style="padding:20px;"><p style="color:#64748b;font-size:12px;">No menus assigned to your role. Contact your administrator.</p></div>`;
    return;
  }

  const grouped = {};
  let seenTodayTasks = false;

  currentMenus.forEach((m) => {
    const isTodayTask = (m.menu_label && m.menu_label.toLowerCase().includes("today task")) ||
                        (m.menu_key && m.menu_key.toLowerCase().includes("today_tasks"));
    if (isTodayTask) {
      if (isSuper) return; // Superadmin excludes module Today Tasks
      if (seenTodayTasks) return; // Deduplicate Today Tasks for regular roles
      seenTodayTasks = true;
    }

    const catKey = m.category_key || "general";
    if (!grouped[catKey]) {
      grouped[catKey] = { label: m.category_label || catKey, icon: m.category_icon || "📋", items: [] };
    }
    grouped[catKey].items.push(m);
  });

  const groupEntries = Object.entries(grouped).filter(([, cat]) => cat.items && cat.items.length > 0);
  const savedOpen = getOpenNavGroupKeys();
  const routeKey = (activeTab || localStorage.getItem("currentRoute") || "").trim();
  const canonicalRouteKey = routeKey
    ? ((typeof ALIAS_TO_CANONICAL_MAP !== "undefined" && ALIAS_TO_CANONICAL_MAP[routeKey.toLowerCase()]) || routeKey)
    : "";
  const canonicalRouteLower = canonicalRouteKey.toLowerCase();
  const activeCatKey = canonicalRouteKey
    ? (groupEntries.find(([, cat]) => cat.items.some((m) => {
        const mk = (m.menu_key || "").trim().toLowerCase();
        return mk === routeKey.toLowerCase() || mk === canonicalRouteLower;
      }))?.[0] || null)
    : null;
  const singleSavedKey = (!activeCatKey && savedOpen && savedOpen.size > 0)
    ? Array.from(savedOpen).find(k => groupEntries.some(([ck]) => ck === k)) || null
    : null;
  const targetOpenCat = activeCatKey || singleSavedKey || (!routeKey && groupEntries[0]?.[0]) || null;

  let html = "";
  groupEntries.forEach(([catKey, cat], idx) => {
    const shouldOpen = (targetOpenCat !== null && catKey === targetOpenCat);
    const safePanelId = `navGroup_${catKey.replace(/[^a-zA-Z0-9_-]/g, "_")}_${idx}`;

    const itemsHtml = cat.items.map((m) => {
      const rawKey = (m.menu_key || "").trim();
      const cleanKey = esc(rawKey);
      const isItemActive = Boolean(canonicalRouteLower && (rawKey.toLowerCase() === canonicalRouteLower || rawKey.toLowerCase() === routeKey.toLowerCase()));
      return `
        <a href="#" class="nav-item${isItemActive ? ' active' : ''}" data-tab="${cleanKey}" data-cat="${esc(catKey)}" title="${esc(m.menu_label)}">
          <span class="nav-icon">${esc(m.icon)}</span>
          <span class="nav-item-text">${esc(m.menu_label)}</span>
        </a>`;
    }).join("");

    html += `
      <div class="nav-group${shouldOpen ? " is-open" : ""}" data-cat="${esc(catKey)}">
        <button type="button" class="nav-category" data-cat="${esc(catKey)}" aria-expanded="${shouldOpen ? "true" : "false"}" aria-controls="${safePanelId}">
          <span class="nav-cat-main">
            ${cat.icon ? `<span class="nav-cat-icon">${esc(cat.icon)}</span>` : ""}
            <span class="nav-cat-label">${esc(cat.label)}</span>
          </span>
          <span class="nav-cat-chevron" aria-hidden="true">▸</span>
        </button>
        <div class="nav-group-items" id="${safePanelId}" aria-hidden="${shouldOpen ? "false" : "true"}">
          <div class="nav-group-inner">${itemsHtml}</div>
        </div>
      </div>`;
  });

  // Add divider + logout
  html += `<div class="nav-divider"></div>`;
  html += `<a href="#" class="nav-item" id="navLogout" title="Logout"><span class="nav-icon">🚪</span> <span class="nav-item-text">Logout</span></a>`;
  nav.innerHTML = html;

  // Collapsible group dropdown handlers (accordion: only clicked category remains open)
  nav.querySelectorAll(".nav-category").forEach((catBtn) => {
    catBtn.addEventListener("click", () => {
      const groupEl = catBtn.closest(".nav-group");
      if (!groupEl) return;
      const isOpen = groupEl.classList.contains("is-open");
      setNavGroupOpen(groupEl, !isOpen, true, true);
    });
  });

  // Attach item click handlers
  nav.querySelectorAll(".nav-item[data-tab]").forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      switchTab(item.dataset.tab);
    });
  });

  on("navLogout", "click", (e) => { e.preventDefault(); logout(); });
}

// ═══════════════ COMPANY SWITCHER (Superadmin) ═══════════════

function renderCompanySwitcher() {
  const switcher = document.getElementById("companySwitcher");
  const select = document.getElementById("companySelect");

  if (currentUser.role !== "superadmin" || currentCompanies.length === 0) {
    switcher.style.display = "none";
    return;
  }

  switcher.style.display = "block";
  let html = `<option value="all">📊 All Companies</option>`;

  // Group by parent
  const parents = currentCompanies.filter((c) => !c.parent_company_id);
  const children = currentCompanies.filter((c) => c.parent_company_id);

  parents.forEach((p) => {
    html += `<option value="${p.id}">${esc(p.name)}${p.gstin ? " (" + p.gstin + ")" : ""}</option>`;
    children
      .filter((c) => c.parent_company_id === p.id)
      .forEach((c) => {
        html += `<option value="${c.id}">&nbsp;&nbsp;↳ ${esc(c.name)}</option>`;
      });
  });

  select.innerHTML = html;
  select.value = selectedCompanyId;

  select.addEventListener("change", () => {
    window.selectedCompanyId = selectedCompanyId = select.value;
    localStorage.setItem("selectedCompanyId", selectedCompanyId);
    // Refresh current tab data
    if (activeTab) switchTab(activeTab);
  });
}

function renderTopbarQuickActions() {
  const wrap = document.getElementById("topbarQuickActions");
  const saleBtn = document.getElementById("topbarAddSaleBtn");
  const purchaseBtn = document.getElementById("topbarAddPurchaseBtn");
  if (!wrap || !saleBtn || !purchaseBtn) return;

  const canSale = typeof window.hasMenuAccess === "function" && window.hasMenuAccess("sales_dc_payments");
  const canPurchase = typeof window.hasMenuAccess === "function" && window.hasMenuAccess("inv_stock_receipt");

  saleBtn.style.display = canSale ? "inline-flex" : "none";
  purchaseBtn.style.display = canPurchase ? "inline-flex" : "none";
  wrap.style.display = (canSale || canPurchase) ? "inline-flex" : "none";

  if (!saleBtn.dataset.quickBound) {
    saleBtn.dataset.quickBound = "true";
    saleBtn.addEventListener("click", () => {
      if (typeof switchTab === "function") {
        switchTab("sales_dc_payments");
        try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (_) {}
      }
    });
  }

  if (!purchaseBtn.dataset.quickBound) {
    purchaseBtn.dataset.quickBound = "true";
    purchaseBtn.addEventListener("click", () => {
      if (typeof switchTab === "function") {
        switchTab("inv_stock_receipt");
        try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (_) {}
      }
    });
  }
}

// ═══════════════ TAB ROUTING & MODULE REGISTRY ═══════════════

window.moduleRoutes = window.moduleRoutes || {};

window.registerModuleRoute = function (keys, renderFn) {
  const routeKeys = Array.isArray(keys) ? keys : [keys];
  routeKeys.forEach((k) => {
    window.moduleRoutes[k] = renderFn;
  });

  if (activeTab && routeKeys.includes(activeTab)) {
    const contentArea = document.getElementById("contentArea");
    if (contentArea) {
      window.renderModuleTab(activeTab, contentArea);
    }
  }
};

window.renderModuleTab = async function (tabKey, container) {
  const clean = String(tabKey || "").trim();
  const canonical = ALIAS_TO_CANONICAL_MAP[clean.toLowerCase()];
  const handler = window.moduleRoutes[clean] || (canonical && window.moduleRoutes[canonical]);
  if (typeof handler === "function") {
    await handler(tabKey, container);
  } else {
    container.innerHTML = `
      <div class="welcome-section">
        <div class="welcome-card">
          <h2>🚧 ${esc(tabKey)}</h2>
          <p>This module is under development. Coming soon!</p>
        </div>
      </div>`;
  }
};

// ═══════════════ ROLE & MENU PERMISSION GUARDS ═══════════════

const ALIAS_TO_CANONICAL_MAP = {
  // HR
  'hr_today_tasks': 'hr_today_tasks', 'hr_tasks': 'hr_today_tasks',
  'hr_employees': 'hr_employees', 'employees': 'hr_employees',
  'hr_dealers': 'hr_dealers', 'dealers': 'hr_dealers',
  'hr_financers': 'hr_financers', 'financers': 'hr_financers',
  'hr_customers': 'hr_customers', 'customers': 'hr_customers',
  'hr_attendance': 'hr_attendance', 'attendance': 'hr_attendance',
  'hr_leave_mgmt': 'hr_leave_mgmt', 'leaves': 'hr_leave_mgmt', 'leave_mgmt': 'hr_leave_mgmt',
  'hr_process_salary': 'hr_process_salary', 'payroll': 'hr_process_salary', 'process_salary': 'hr_process_salary', 'salary': 'hr_process_salary',
  'hr_advances': 'hr_advances', 'advances': 'hr_advances',
  'hr_payslips': 'hr_payslips', 'payslips': 'hr_payslips',
  'hr_incentives': 'hr_incentives', 'incentives': 'hr_incentives',
  'hr_reports': 'hr_reports',

  // Inventory
  'inv_today_tasks': 'inv_today_tasks', 'inv_tasks': 'inv_today_tasks',
  'inv_suppliers': 'inv_suppliers', 'suppliers': 'inv_suppliers',
  'inv_inventory': 'inv_inventory', 'inventory': 'inv_inventory', 'products': 'inv_inventory',
  'inv_branch_transfer': 'inv_branch_transfer', 'branch_transfer': 'inv_branch_transfer', 'transfers': 'inv_branch_transfer',
  'inv_purchase_order': 'inv_purchase_order', 'reorder': 'inv_purchase_order', 'po': 'inv_purchase_order',
  'inv_stock_receipt': 'inv_stock_receipt', 'stock': 'inv_stock_receipt', 'stock_receipt': 'inv_stock_receipt',
  'inv_payables': 'inv_payables', 'payables': 'inv_payables',
  'inv_hsn': 'inv_hsn', 'hsn_master': 'inv_hsn', 'hsn': 'inv_hsn',
  'inv_reports': 'inv_reports',

  // Sales
  'sales_today_tasks': 'sales_today_tasks', 'sales_tasks': 'sales_today_tasks',
  'sales_dc_payments': 'sales_dc_payments', 'sales': 'sales_dc_payments', 'pos': 'sales_dc_payments', 'dc': 'sales_dc_payments',
  'sales_invoices': 'sales_invoices', 'invoices': 'sales_invoices',
  'sales_receipts': 'sales_receipts', 'sales_history': 'sales_receipts', 'receipts': 'sales_receipts',
  'sales_returns': 'sales_returns', 'returns': 'sales_returns',

  // Services
  'svc_today_tasks': 'svc_today_tasks', 'svc_tasks': 'svc_today_tasks',
  'svc_get_details': 'svc_get_details', 'service': 'svc_get_details', 'get_details': 'svc_get_details',
  'svc_warranty': 'svc_warranty', 'warranty': 'svc_warranty',
  'svc_paid': 'svc_paid', 'paid': 'svc_paid',
  'svc_mechanics': 'svc_mechanics', 'mechanics': 'svc_mechanics', 'staff': 'svc_mechanics', 'technicians': 'svc_mechanics',
  'svc_payments': 'svc_payments', 'payments': 'svc_payments',
  'svc_receipts': 'svc_receipts',
  'svc_replacement': 'svc_replacement', 'replacement': 'svc_replacement',

  // Accountant
  'acc_today_tasks': 'acc_today_tasks', 'acc_tasks': 'acc_today_tasks',
  'acc_capital': 'acc_capital', 'capital': 'acc_capital',
  'acc_loans': 'acc_loans', 'loans': 'acc_loans',
  'acc_expenses': 'acc_expenses', 'expenses': 'acc_expenses',
  'acc_assets_liabilities': 'acc_assets_liabilities', 'assets_liabilities': 'acc_assets_liabilities', 'assets': 'acc_assets_liabilities',
  'acc_settings': 'acc_settings',
  'rpt_auditor_gst': 'rpt_auditor_gst', 'acc_reports': 'rpt_auditor_gst', 'gst_report': 'rpt_auditor_gst', 'audit': 'rpt_auditor_gst', 'transactions': 'rpt_auditor_gst', 'reports': 'rpt_auditor_gst', 'gsttab': 'rpt_auditor_gst',

  // Marketing
  'mkt_today_tasks': 'mkt_today_tasks', 'mkt_tasks': 'mkt_today_tasks',
  'mkt_email': 'mkt_email', 'email': 'mkt_email', 'marketing': 'mkt_email',
  'mkt_templates': 'mkt_templates', 'templates': 'mkt_templates',
  'mkt_smtp': 'mkt_smtp', 'smtp': 'mkt_smtp',
  'mkt_logs': 'mkt_logs', 'logs': 'mkt_logs',
  'mkt_sms': 'mkt_sms', 'sms': 'mkt_sms',

  // Accountant Reports / Sales Analytics
  'rpt_sales_analytics': 'rpt_sales_analytics', 'sales_report': 'rpt_sales_analytics', 'salestab': 'rpt_sales_analytics',

  // Superadmin
  'sa_dashboard': 'sa_dashboard', 'dashboard': 'sa_dashboard',
  'sa_companies': 'sa_companies', 'sa_superpanel': 'sa_companies', 'superpanel': 'sa_companies', 'companies': 'sa_companies', 'companiestab': 'sa_companies',
  'sa_menu_mapping': 'sa_menu_mapping', 'menumappingtab': 'sa_menu_mapping',
  'sa_users': 'sa_users', 'userstab': 'sa_users',
  'sa_controls': 'sa_controls', 'controlstab': 'sa_controls',
  'sa_work_mgmt': 'sa_work_mgmt', 'work_management': 'sa_work_mgmt',
  'sa_work_schedule': 'sa_work_schedule', 'work_schedule': 'sa_work_schedule',
  'sa_inventory_stock': 'sa_inventory_stock',
  'sa_login_logs': 'sa_login_logs', 'login_logs': 'sa_login_logs', 'security_logs': 'sa_login_logs',
  'sa_server_monitor': 'sa_server_monitor', 'server_monitor': 'sa_server_monitor', 'api_monitor': 'sa_server_monitor',

  // General
  'gen_today_tasks': 'gen_today_tasks', 'today_tasks': 'gen_today_tasks',
  'gen_apply_leave': 'gen_apply_leave', 'apply_leave': 'gen_apply_leave',
  'gen_settings': 'gen_settings', 'settings': 'gen_settings', 'profile_settings': 'gen_settings', 'profile': 'gen_settings', 'profiletab': 'gen_settings',
  'gen_security': 'gen_security', 'securitytab': 'gen_security',
  'gen_manage_users': 'gen_manage_users', 'manageuserstab': 'gen_manage_users',
  'gen_notifications': 'gen_notifications', 'notifications': 'gen_notifications', 'notif_center': 'gen_notifications'
};
window.ALIAS_TO_CANONICAL_MAP = ALIAS_TO_CANONICAL_MAP;

window.hasMenuAccess = function (tabOrMenuKey) {
  if (!tabOrMenuKey) return false;
  const user = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  if (!user) return false;
  const clean = String(tabOrMenuKey).trim().toLowerCase();
  const resolvedCanonical = ALIAS_TO_CANONICAL_MAP[clean] || clean;
  if (['sa_login_logs', 'sa_server_monitor'].includes(resolvedCanonical)) {
    const emailLower = String(user.email || '').trim().toLowerCase();
    return user.role === 'superadmin' && (!emailLower || emailLower === 'info@inspenox.in' || emailLower === 'inspenox@gmail.com');
  }
  if (user.role === 'superadmin') {
    if (clean.includes('today_tasks') || clean === 'today_tasks') {
      return false;
    }
    return true;
  }

  // My Profile Settings & Notifications Center are always accessible to authenticated users
  if (['gen_settings', 'profile_settings', 'profile', 'profiletab', 'gen_notifications', 'notifications', 'notif_center'].includes(clean)) {
    return true;
  }

  const menus = window.currentMenus || (typeof currentMenus !== 'undefined' ? currentMenus : []);
  if (!Array.isArray(menus) || menus.length === 0) return false;

  // 1. Direct match on menu_key
  if (menus.some(m => (m.menu_key || '').trim().toLowerCase() === clean)) {
    return true;
  }

  // 2. Canonical & alias match (strictly controlled per configured menu key in Super Panel)
  const canonical = ALIAS_TO_CANONICAL_MAP[clean];
  if (canonical) {
    if (menus.some(m => {
      const mk = (m.menu_key || '').trim().toLowerCase();
      return mk === canonical || ALIAS_TO_CANONICAL_MAP[mk] === canonical;
    })) {
      return true;
    }
  }

  // 3. Category-level access check (e.g. 'hr', 'inventory', 'sales', 'service', etc.)
  const categoryPrefixes = {
    'hr': 'hr_',
    'inventory': 'inv_',
    'sales': 'sales_',
    'service': 'svc_',
    'accountant': 'acc_',
    'marketing': 'mkt_',
    'reports': 'rpt_',
    'superadmin': 'sa_',
    'general': 'gen_'
  };
  if (categoryPrefixes[clean]) {
    const pfx = categoryPrefixes[clean];
    return menus.some(m => (m.category_key || '').toLowerCase() === clean || (m.menu_key && m.menu_key.startsWith(pfx)));
  }

  return false;
};

window.renderModuleSubTabsBar = function (allTabs, activeKey) {
  const user = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSuper = user && user.role === 'superadmin';
  let candidateTabs = allTabs;
  if (isSuper) {
    candidateTabs = allTabs.filter(t => {
      const isToday = (t.label && t.label.toLowerCase().includes("today task")) ||
                      (t.key && (t.key.toLowerCase().includes("today_tasks") || t.key.toLowerCase().includes("tasks")));
      return !isToday;
    });
  }
  const permitted = isSuper ? candidateTabs : candidateTabs.filter(t => window.hasMenuAccess(t.key));

  if (permitted.length === 0) {
    return {
      html: `
        <div class="card" style="padding:40px;text-align:center;margin:16px;">
          <div style="font-size:44px;margin-bottom:12px;">🚫</div>
          <h3 style="font-size:18px;font-weight:600;color:var(--text1);margin-bottom:8px;">Access Restricted</h3>
          <p style="color:var(--text3);font-size:14px;max-width:440px;margin:0 auto;">You do not have permission to access any submodules in this section. Please contact your system administrator.</p>
        </div>`,
      activeKey: null,
      permittedTabs: []
    };
  }

  // Find which permitted tab should be active
  const cleanActive = String(activeKey || '').trim().toLowerCase();
  const canonicalActive = (cleanActive && ALIAS_TO_CANONICAL_MAP[cleanActive]) || cleanActive;
  let activeTab = permitted.find(t => String(t.key || '').toLowerCase() === cleanActive);
  if (!activeTab && cleanActive) {
    activeTab = permitted.find(t => {
      if (String(t.key || '').toLowerCase() === canonicalActive) return true;
      if (t.aliases && Array.isArray(t.aliases)) {
        return t.aliases.some(a => String(a).toLowerCase() === cleanActive || String(a).toLowerCase() === canonicalActive);
      }
      return false;
    });
  }

  // If still not matched, default to the FIRST permitted tab
  if (!activeTab) {
    activeTab = permitted[0];
  }

  const html = `
    <div class="sub-tabs-bar">
      ${permitted.map(t => `
        <button class="sub-tab ${t.key === activeTab.key ? 'active' : ''}" data-tabkey="${t.key}">
          ${t.icon ? t.icon + ' ' : ''}${t.label}
        </button>
      `).join('')}
    </div>
  `;

  return {
    html,
    activeKey: activeTab.key,
    permittedTabs: permitted
  };
};

function switchTab(tabKey) {
  if (!tabKey) return;
  const cleanKey = String(tabKey).trim();

  // Permission guard: prevent unauthorized submodules from loading
  if (typeof window.hasMenuAccess === "function" && !window.hasMenuAccess(cleanKey)) {
    console.warn(`[Access Restricted] User has no permission for menu: ${cleanKey}`);
    if (typeof showToast === "function") {
      showToast("Access Restricted: You do not have permission for this section.", "error");
    }
    const fallbackMenu = (window.currentMenus && window.currentMenus.length > 0)
      ? (window.currentUser && window.currentUser.role === 'superadmin'
          ? (window.currentMenus.find(m => !m.menu_key.includes('today_tasks')) || window.currentMenus[0]).menu_key
          : window.currentMenus[0].menu_key)
      : null;
    if (fallbackMenu && fallbackMenu !== cleanKey && window.hasMenuAccess(fallbackMenu)) {
      return switchTab(fallbackMenu);
    }
    const contentArea = document.getElementById("contentArea");
    if (contentArea) {
      contentArea.innerHTML = `
        <div class="card" style="padding:40px;text-align:center;margin:20px;">
          <div style="font-size:44px;margin-bottom:12px;">🚫</div>
          <h3 style="font-size:18px;font-weight:600;color:var(--text1);margin-bottom:8px;">Access Restricted</h3>
          <p style="color:var(--text3);font-size:14px;max-width:440px;margin:0 auto;">You do not have permission to access this section. Please contact your administrator.</p>
        </div>`;
    }
    return;
  }

  
  const canonicalKey = ALIAS_TO_CANONICAL_MAP[cleanKey.toLowerCase()] || cleanKey;
  const routeToPersist = document.querySelector(`.nav-item[data-tab="${cleanKey}"]`) ? cleanKey : canonicalKey;

  activeTab = routeToPersist;
  localStorage.setItem("currentRoute", routeToPersist);
  if (location.hash !== `#${routeToPersist}`) {
    try { history.replaceState(null, '', `#${routeToPersist}`); } catch (e) { location.hash = routeToPersist; }
  }

  const contentArea = document.getElementById("contentArea");

  // Update sidebar active item & ensure its dropdown group is opened
  document.querySelectorAll(".nav-item").forEach((el) => el.classList.remove("active"));

  const cleanLower = cleanKey.toLowerCase();
  const canonicalLower = canonicalKey.toLowerCase();
  let activeNav = document.querySelector(`.nav-item[data-tab="${cleanKey}"]`);
  if (!activeNav && canonicalKey !== cleanKey) {
    activeNav = document.querySelector(`.nav-item[data-tab="${canonicalKey}"]`);
  }
  if (!activeNav) {
    document.querySelectorAll(".nav-item[data-tab]").forEach(navEl => {
      const dt = (navEl.dataset.tab || "").trim().toLowerCase();
      if (dt === cleanLower || dt === canonicalLower) activeNav = navEl;
    });
  }

  if (activeNav) {
    activeNav.classList.add("active");

    const parentGroup = activeNav.closest(".nav-group");
    if (parentGroup) {
      setNavGroupOpen(parentGroup, true, true, true);
    }

    // Auto scroll active menu item into view in sidebarNav
    setTimeout(() => {
      activeNav.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 120);
  }

  // Update page title neatly
  let displayTitle = "";
  if (activeNav) {
    displayTitle = activeNav.querySelector(".nav-item-text")?.textContent.trim() || activeNav.textContent.trim();
  } else {
    const knownTitles = {
      'rpt_auditor_gst': 'Auditor & GST Reports',
      'rpt_sales_analytics': 'Sales Analytics',
      'acc_reports': 'Auditor & GST Reports',
      'reports': 'Auditor & GST Reports',
      'inv_reports': 'Inventory Reports',
      'inv_payables': 'Supplier Payables & Interest',
      'inv_hsn': 'HSN Master / GST Rates',
      'mkt_templates': 'Email Templates',
      'mkt_smtp': 'SMTP Server Settings',
      'mkt_logs': 'Sent Email Audit Logs',
      'sa_companies': 'Companies & Branches',
      'sa_menu_mapping': 'Roles & Menu Permissions',
      'sa_users': 'User Accounts',
      'sa_controls': 'System Toggles',
      'gen_settings': 'My Profile',
      'gen_security': 'Security & Password Reset',
      'gen_manage_users': 'Manage User Profiles',
      'gen_notifications': 'Notifications Center',
      'hr_reports': 'HR Reports'
    };
    displayTitle = knownTitles[canonicalLower] || knownTitles[cleanKey] || canonicalKey.replace(/^(sa_|acc_|inv_|hr_|sales_|svc_|rpt_|mkt_|gen_)/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }
  document.getElementById("pageTitle").textContent = displayTitle;

  // Close mobile sidebar and overlay
  const sidebarEl = document.getElementById("sidebar");
  const overlayEl = document.getElementById("sidebarOverlay");
  if (sidebarEl) sidebarEl.classList.remove("open");
  if (overlayEl) overlayEl.classList.remove("open");
  if (typeof window._syncSidebarToggleUI === "function") {
    window._syncSidebarToggleUI();
  }

  // Show loading
  contentArea.innerHTML = `<div class="loading-spinner"><div class="spinner"></div> Loading...</div>`;

  // Route to module
  window.renderModuleTab(tabKey, contentArea);
}

window.addEventListener("hashchange", () => {
  const hashRoute = location.hash.replace(/^#/, '');
  if (hashRoute && hashRoute !== activeTab) {
    if (window.hasMenuAccess(hashRoute)) {
      switchTab(hashRoute);
    } else {
      if (typeof showToast === "function") {
        showToast("Access Restricted: You do not have permission for this section.", "error");
      }
      if (activeTab && window.hasMenuAccess(activeTab)) {
        try { history.replaceState(null, '', `#${activeTab}`); } catch(e) {}
      } else if (window.currentMenus && window.currentMenus.length > 0) {
        const fallback = (window.currentUser && window.currentUser.role === 'superadmin')
          ? (window.currentMenus.find(m => !m.menu_key.includes('today_tasks')) || window.currentMenus[0]).menu_key
          : window.currentMenus[0].menu_key;
        switchTab(fallback);
      }
    }
  }
});

// ═══════════════ LOAD MODULES ═══════════════

const ERP_MODULE_VERSION = "20261221_v32";

function loadModules() {
  // Load module scripts dynamically with cache-busting version query parameter
  const scripts = [
    "/admin/modules/today-tasks.js",
    "/admin/modules/super-panel.js",
    "/admin/modules/hr.js",
    "/admin/modules/inventory.js",
    "/admin/modules/sales.js",
    "/admin/modules/services.js",
    "/admin/modules/reports.js",
    "/admin/modules/accountant.js",
    "/admin/modules/marketing.js",
    "/admin/modules/settings.js",
    "/admin/modules/notifications.js",
  ];

  scripts.forEach((src) => {
    const versionedSrc = `${src}?v=${ERP_MODULE_VERSION}`;
    const existing = document.querySelector(`script[src^="${src}"]`);
    if (!existing) {
      const script = document.createElement("script");
      script.src = versionedSrc;
      script.async = false;
      document.head.appendChild(script);
    }
  });
}

// ═══════════════ DATE ═══════════════

function setDate() {
  const d = new Date();
  document.getElementById("topbarDate").textContent = d.toLocaleDateString("en-IN", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });
}

// ═══════════════ AUTOMATIC SESSION TIMEOUT (10 MINUTES INACTIVITY) ═══════════════
// Applies to all users EXCEPT superadmin.
// Automatically logs out only after 10 minutes of complete inactivity.
// Any user interaction (typing, clicking, scrolling, mouse movement, API calls) resets the timer.

const IDLE_WATCHDOG_DELAY_MS = 60 * 1000; // Appear after 1 minute of inactivity
const IDLE_WATCHDOG_SIT_MS = 10 * 1000;   // Sit patiently for 10 seconds at each corner
const IDLE_WATCHDOG_STAND_MS = 320;       // Rise smoothly before turning
const IDLE_WATCHDOG_TURN_MS = 850;        // Animated 3D turnaround duration
let sessionTimeoutTimer = null;
let sessionWatchdogTimer = null;
let idleWatchdogAppearTimer = null;
let idleWatchdogTickTimer = null;
let idleWatchdogPhaseTimer = null;
let idleWatchdogTurnTimer = null;
let idleWatchdogVisible = false;
let sessionTimeoutDurationMs = 600 * 1000; // 10 minutes default (600 seconds)
let lastActivityResetTime = 0;
let sessionActivityListenersAttached = false;

function formatWatchdogRemaining(ms) {
  const totalSecs = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getIdleWatchdogWalkMs() {
  const isNarrow = typeof window !== "undefined" && Number(window.innerWidth) > 0 && Number(window.innerWidth) <= 640;
  return isNarrow ? 14000 : 24000;
}

function ensureIdleWatchdogElement() {
  if (typeof document === "undefined" || !document.body) return null;
  let el = document.getElementById("erpIdleWatchdog");
  if (el) return el;

  el = document.createElement("div");
  el.id = "erpIdleWatchdog";
  el.className = "erp-idle-watchdog";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = `
    <div class="erp-watchdog-walker">
      <div class="erp-watchdog-sign-carrier">
        <div class="erp-watchdog-sign">
          <span class="erp-watchdog-sign-icon" aria-hidden="true">⏱</span>
          <span class="erp-watchdog-sign-label">IDLE</span>
          <span class="erp-watchdog-sign-time" id="erpWatchdogCountdown">09:00</span>
        </div>
        <div class="erp-watchdog-sign-pole"></div>
      </div>
      <div class="erp-watchdog-sprite-wrap">
        <svg class="erp-watchdog-svg" viewBox="0 0 88 56" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Session idle watchdog">
          <g class="wd-hind-legs">
            <rect class="wd-leg-b" x="24" y="34" width="5" height="17" rx="2.5" fill="#9a5b1e" />
            <g class="wd-leg-a">
              <rect x="19.5" y="34" width="5.8" height="18" rx="2.9" fill="#d98a36" />
              <ellipse cx="22.8" cy="51.2" rx="3.4" ry="1.9" fill="#fde68a" />
            </g>
          </g>
          <g class="wd-front-legs">
            <rect class="wd-leg-a" x="45" y="34" width="5" height="17" rx="2.5" fill="#9a5b1e" />
            <g class="wd-leg-b">
              <rect x="48" y="34" width="5.8" height="18" rx="2.9" fill="#d98a36" />
              <ellipse cx="51.2" cy="51.2" rx="3.4" ry="1.9" fill="#fde68a" />
            </g>
          </g>
          <g class="wd-torso-group">
            <path class="wd-tail" d="M 19 25 Q 9 15 12 8" fill="none" stroke="#c97a2b" stroke-width="4.8" stroke-linecap="round" />
            <rect x="18" y="21" width="35" height="16.5" rx="8.2" fill="#d98a36" />
            <ellipse cx="35" cy="32.5" rx="12" ry="4.4" fill="#f3bd75" opacity="0.92" />
            <rect x="37" y="21" width="7" height="16.5" rx="2.5" fill="#4f46e5" />
            <circle cx="40.5" cy="28.5" r="2.2" fill="#fbbf24" />
            <g class="wd-head-group">
              <g class="wd-head-tilt">
                <path d="M 46 22 L 55 16 L 57 27 L 47 31 Z" fill="#d98a36" />
                <path d="M 47 21 L 56 18.5 L 57 22.5 L 48 25 Z" fill="#ef4444" />
                <circle cx="55.5" cy="24.5" r="2.9" fill="#fbbf24" stroke="#92400e" stroke-width="0.9" />
                <rect x="50" y="9" width="18" height="16" rx="7.5" fill="#e5973f" />
                <rect x="63" y="15.5" width="13" height="9" rx="4.5" fill="#f7c888" />
                <ellipse cx="75" cy="17.5" rx="3" ry="2.3" fill="#1e293b" />
                <g class="wd-eye">
                  <circle cx="62" cy="15" r="2.1" fill="#0f172a" />
                  <circle cx="62.7" cy="14.3" r="0.75" fill="#ffffff" />
                </g>
                <path class="wd-tongue" d="M 67.5 23.2 Q 69.2 28.2 71.2 23.2 Z" fill="#fb7185" />
                <path d="M 65.5 21.5 Q 69 23.6 72 21.5" fill="none" stroke="#7c2d12" stroke-width="1.3" stroke-linecap="round" />
                <ellipse class="wd-ear" cx="53.5" cy="14" rx="4" ry="7" transform="rotate(14 53.5 14)" fill="#8c4a12" />
              </g>
            </g>
          </g>
        </svg>
      </div>
    </div>
  `;
  document.body.appendChild(el);
  return el;
}

function clearIdleWatchdogPatrolTimers() {
  if (idleWatchdogPhaseTimer) {
    clearTimeout(idleWatchdogPhaseTimer);
    idleWatchdogPhaseTimer = null;
  }
  if (idleWatchdogTurnTimer) {
    clearTimeout(idleWatchdogTurnTimer);
    idleWatchdogTurnTimer = null;
  }
}

function runWatchdogPatrolStep(el, phase) {
  if (!el || !idleWatchdogVisible) return;
  clearIdleWatchdogPatrolTimers();
  if (!el.dataset) el.dataset = {};

  const walkMs = getIdleWatchdogWalkMs();
  if (el.style && typeof el.style.setProperty === "function") {
    el.style.setProperty("--wd-walk-duration", `${Math.round(walkMs / 1000)}s`);
  }

  if (phase === "walk-right") {
    el.dataset.wdTurning = "false";
    el.dataset.wdFacing = "right";
    el.dataset.wdPhase = "walk-right";
    idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "sit-right"), walkMs);
  } else if (phase === "sit-right") {
    el.dataset.wdTurning = "false";
    el.dataset.wdFacing = "right";
    el.dataset.wdPhase = "sit-right";
    idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "turn-left"), IDLE_WATCHDOG_SIT_MS);
  } else if (phase === "turn-left") {
    el.dataset.wdPhase = "stand-right";
    el.dataset.wdTurning = "true";
    idleWatchdogTurnTimer = setTimeout(() => {
      if (!idleWatchdogVisible) return;
      el.dataset.wdFacing = "left";
    }, IDLE_WATCHDOG_STAND_MS);
    idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "walk-left"), IDLE_WATCHDOG_STAND_MS + IDLE_WATCHDOG_TURN_MS);
  } else if (phase === "walk-left") {
    el.dataset.wdTurning = "false";
    el.dataset.wdFacing = "left";
    el.dataset.wdPhase = "walk-left";
    idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "sit-left"), walkMs);
  } else if (phase === "sit-left") {
    el.dataset.wdTurning = "false";
    el.dataset.wdFacing = "left";
    el.dataset.wdPhase = "sit-left";
    idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "turn-right"), IDLE_WATCHDOG_SIT_MS);
  } else if (phase === "turn-right") {
    el.dataset.wdPhase = "stand-left";
    el.dataset.wdTurning = "true";
    idleWatchdogTurnTimer = setTimeout(() => {
      if (!idleWatchdogVisible) return;
      el.dataset.wdFacing = "right";
    }, IDLE_WATCHDOG_STAND_MS);
    idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "walk-right"), IDLE_WATCHDOG_STAND_MS + IDLE_WATCHDOG_TURN_MS);
  }
}

function startIdleWatchdogPatrol(el) {
  if (!el) return;
  clearIdleWatchdogPatrolTimers();
  if (!el.dataset) el.dataset = {};
  el.dataset.wdTurning = "false";
  el.dataset.wdFacing = "right";
  el.dataset.wdPhase = "idle-start";
  const walkerEl = el.querySelector ? el.querySelector(".erp-watchdog-walker") : null;
  if (walkerEl) { void walkerEl.offsetWidth; }
  idleWatchdogPhaseTimer = setTimeout(() => runWatchdogPatrolStep(el, "walk-right"), 60);
}

function stopIdleWatchdogTimers(clearAppear = false) {
  if (idleWatchdogTickTimer) {
    clearInterval(idleWatchdogTickTimer);
    idleWatchdogTickTimer = null;
  }
  clearIdleWatchdogPatrolTimers();
  if (clearAppear && idleWatchdogAppearTimer) {
    clearTimeout(idleWatchdogAppearTimer);
    idleWatchdogAppearTimer = null;
  }
}

function hideIdleWatchdog(clearAppear = false) {
  stopIdleWatchdogTimers(clearAppear);
  idleWatchdogVisible = false;
  if (typeof document !== "undefined") {
    const el = document.getElementById("erpIdleWatchdog");
    if (el) {
      el.classList.remove("is-visible", "is-warning", "is-critical");
      if (el.dataset) {
        el.dataset.wdPhase = "idle-start";
        el.dataset.wdTurning = "false";
        el.dataset.wdFacing = "right";
      }
    }
  }
}

function updateIdleWatchdogVisual(remainingMs) {
  const formatted = formatWatchdogRemaining(remainingMs);
  const isCritical = remainingMs <= 30 * 1000;
  const isWarning = !isCritical && remainingMs <= 120 * 1000;
  const wasVisible = idleWatchdogVisible;
  idleWatchdogVisible = true;

  const el = ensureIdleWatchdogElement();
  if (!el) return;

  const timeEl = el.querySelector("#erpWatchdogCountdown") || (typeof document !== "undefined" ? document.getElementById("erpWatchdogCountdown") : null);
  if (timeEl && timeEl.textContent !== formatted) {
    timeEl.textContent = formatted;
  }
  const labelEl = el.querySelector(".erp-watchdog-sign-label");
  const targetLabel = isCritical ? "LOGOUT" : (isWarning ? "SOON" : "IDLE");
  if (labelEl && labelEl.textContent !== targetLabel) {
    labelEl.textContent = targetLabel;
  }

  el.classList.toggle("is-critical", isCritical);
  el.classList.toggle("is-warning", isWarning);
  el.classList.add("is-visible");

  const tabVisible = typeof document === "undefined" || !document.hidden;
  if (!wasVisible || (tabVisible && !idleWatchdogPhaseTimer)) {
    startIdleWatchdogPatrol(el);
  }
}

function syncIdleWatchdogState() {
  const user = window.currentUser || getUser();
  if (!user || user.role === "superadmin") {
    hideIdleWatchdog(true);
    return;
  }

  let expiresAt = 0;
  try {
    expiresAt = parseInt(localStorage.getItem("erp_session_expires_at") || "0", 10);
  } catch (_) {}
  if (!expiresAt || isNaN(expiresAt)) {
    hideIdleWatchdog(true);
    return;
  }

  const remaining = expiresAt - Date.now();
  if (remaining <= 0) {
    hideIdleWatchdog(true);
    return;
  }

  const idleMs = sessionTimeoutDurationMs - remaining;
  if (idleMs < IDLE_WATCHDOG_DELAY_MS) {
    hideIdleWatchdog(true);
    const isTabHidden = typeof document !== "undefined" && document.hidden;
    if (!isTabHidden) {
      const waitMs = Math.max(250, IDLE_WATCHDOG_DELAY_MS - idleMs + 50);
      idleWatchdogAppearTimer = setTimeout(syncIdleWatchdogState, waitMs);
    }
    return;
  }

  if (idleWatchdogAppearTimer) {
    clearTimeout(idleWatchdogAppearTimer);
    idleWatchdogAppearTimer = null;
  }

  updateIdleWatchdogVisual(remaining);

  if (typeof document !== "undefined" && document.hidden) {
    stopIdleWatchdogTimers(false);
    return;
  }

  if (!idleWatchdogTickTimer) {
    idleWatchdogTickTimer = setInterval(() => {
      let curExpiresAt = 0;
      try {
        curExpiresAt = parseInt(localStorage.getItem("erp_session_expires_at") || "0", 10);
      } catch (_) {}
      if (!curExpiresAt || isNaN(curExpiresAt)) {
        hideIdleWatchdog(true);
        return;
      }
      const rem = curExpiresAt - Date.now();
      const curIdle = sessionTimeoutDurationMs - rem;
      if (rem <= 0) {
        checkSessionTimeout();
        return;
      }
      if (curIdle < IDLE_WATCHDOG_DELAY_MS) {
        syncIdleWatchdogState();
        return;
      }
      updateIdleWatchdogVisual(rem);
    }, 1000);
  }
}

function clearClientAuthStorageAndCache() {
  try {
    localStorage.removeItem("erp_token");
    localStorage.removeItem("erp_user");
    localStorage.removeItem("currentRoute");
    localStorage.removeItem("erp_session_expires_at");
    localStorage.removeItem(SHARED_HEARTBEAT_KEY);
    localStorage.removeItem(SHARED_NOTIF_POLL_KEY);
    localStorage.removeItem(SHARED_NOTIF_LOCK_KEY);
    localStorage.removeItem(SHARED_WRITE_TS_KEY);
    sessionStorage.removeItem("erp_notif_perm_prompted");
    sessionStorage.removeItem("erp_just_logged_in");
    sessionStorage.removeItem("erp_notif_digest_done");
    sessionStorage.removeItem("erp_sec_otp_token");
    if (typeof caches !== "undefined" && caches.keys) {
      caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("erp-app-shell-")).map((k) => caches.delete(k)))).catch(() => {});
    }
  } catch (_) {}
}

function triggerAutoLogout(reason = "Your session has expired due to 10 minutes of inactivity. Please sign in again.") {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
  if (sessionWatchdogTimer) clearInterval(sessionWatchdogTimer);
  hideIdleWatchdog(true);

  const token = getToken();
  if (token) {
    fetch(`${API_BASE}/auth?action=logout`, {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: authHeaders(),
      body: JSON.stringify({ explicit_logout: true })
    }).catch(() => {});
  }

  clearClientAuthStorageAndCache();
  sessionStorage.setItem("erp_session_expired", reason);
  window.location.replace("/admin");
}

function checkSessionTimeout() {
  const user = window.currentUser || getUser();
  if (!user || user.role === "superadmin") return;

  const expiresAt = parseInt(localStorage.getItem("erp_session_expires_at") || "0", 10);
  if (!expiresAt) return;

  const remaining = expiresAt - Date.now();
  if (remaining <= 0) {
    triggerAutoLogout("Your session has expired due to 10 minutes of inactivity. Please sign in again.");
  } else {
    // Session is still active; ensure timer fires when remaining time actually runs out
    if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
    sessionTimeoutTimer = setTimeout(checkSessionTimeout, remaining);
    syncIdleWatchdogState();
  }
}

// Reset session activity whenever the user interacts (typing, clicking, etc.)
function resetSessionActivity() {
  const user = window.currentUser || getUser();
  if (!user || user.role === "superadmin") return;

  const now = Date.now();
  // Throttle updates to at most once every 2 seconds to avoid overhead during fast typing
  if (now - lastActivityResetTime < 2000) return;
  lastActivityResetTime = now;

  const newExpiresAt = now + sessionTimeoutDurationMs;
  try {
    localStorage.setItem("erp_session_expires_at", newExpiresAt.toString());
  } catch (e) {}

  if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
  sessionTimeoutTimer = setTimeout(checkSessionTimeout, sessionTimeoutDurationMs);
  syncIdleWatchdogState();
}

function initSessionTimeout(authData) {
  const user = window.currentUser || getUser();
  if (!user) return;

  // Superadmin is completely exempt from the 10-minute session timeout
  if (user.role === "superadmin") {
    localStorage.removeItem("erp_session_expires_at");
    if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
    if (sessionWatchdogTimer) clearInterval(sessionWatchdogTimer);
    hideIdleWatchdog(true);
    return;
  }

  const durationSeconds = (authData && authData.session_timeout_seconds) ? authData.session_timeout_seconds : 600;
  sessionTimeoutDurationMs = durationSeconds * 1000;

  // Set fresh expiry from current time
  const now = Date.now();
  let expiresAt = parseInt(localStorage.getItem("erp_session_expires_at") || "0", 10);
  if (!expiresAt || isNaN(expiresAt) || expiresAt <= now) {
    expiresAt = now + sessionTimeoutDurationMs;
    localStorage.setItem("erp_session_expires_at", expiresAt.toString());
  }

  const remaining = expiresAt - now;
  if (remaining <= 0) {
    triggerAutoLogout("Your session has expired due to 10 minutes of inactivity. Please sign in again.");
    return;
  }

  // 1. Inactivity countdown timer
  if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
  sessionTimeoutTimer = setTimeout(checkSessionTimeout, remaining);

  // 2. Watchdog interval (every 15 seconds): catches wake-up from sleep or throttled timers
  if (sessionWatchdogTimer) clearInterval(sessionWatchdogTimer);
  sessionWatchdogTimer = setInterval(checkSessionTimeout, 15000);
  syncIdleWatchdogState();

  // 3. Attach activity listeners to track user typing, mouse movement, clicks, scrolling, etc.
  if (!sessionActivityListenersAttached) {
    const activityEvents = [
      "keydown", "keyup", "input",
      "mousedown", "pointerdown", "touchstart",
      "click", "scroll", "wheel", "mousemove"
    ];

    activityEvents.forEach((evt) => {
      window.addEventListener(evt, resetSessionActivity, { capture: true, passive: true });
    });

    // Multi-tab sync: if user is active in another tab, reset timer in this tab too
    window.addEventListener("storage", (e) => {
      if (e.key === "erp_session_expires_at") {
        const otherExpiresAt = parseInt(e.newValue || "0", 10);
        if (otherExpiresAt > Date.now()) {
          const rem = otherExpiresAt - Date.now();
          if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
          sessionTimeoutTimer = setTimeout(checkSessionTimeout, rem);
        }
        syncIdleWatchdogState();
      } else if (e.key === "erp_token" && !e.newValue) {
        triggerAutoLogout("You have been signed out.");
      }
    });

    // Tab visibility and focus: check if timed out while away, or pause/resume visual tick
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        checkSessionTimeout();
      } else {
        stopIdleWatchdogTimers(true);
      }
    });
    window.addEventListener("focus", checkSessionTimeout);

    sessionActivityListenersAttached = true;
  }
}

// Global API interceptor to enforce SQLi checks, client read-caching, activity & 401 expiry
(function setupApiAuthInterceptor() {
  const nativeFetch = window.fetch;
  const CLIENT_CACHE_MAX = 80;
  const clientReadCache = new Map();
  const clientInflightGet = new Map();
  let cacheSyncChannel = null;

  try {
    if (typeof BroadcastChannel !== "undefined") {
      cacheSyncChannel = new BroadcastChannel("erp_cache_sync");
      cacheSyncChannel.onmessage = (ev) => {
        if (ev?.data?.type === "invalidate_cache") {
          clientReadCache.clear();
        }
      };
    }
  } catch (_) {}

  window.addEventListener("storage", (e) => {
    if (e.key === SHARED_WRITE_TS_KEY) {
      clientReadCache.clear();
    }
  });

  function isBackgroundPollingUrl(rawUrl) {
    return rawUrl.includes("/auth?action=heartbeat") ||
      rawUrl.includes("/notifications?action=poll") ||
      rawUrl.includes("action=poll") ||
      rawUrl.includes("bg_sync=1");
  }

  function getClientCachePolicy(parsedUrl, method, init) {
    if (method !== "GET" || !parsedUrl.pathname.startsWith("/api/")) return null;
    if (init && init.cache === "no-store") return null;
    if (String(parsedUrl.searchParams.get("_nocache") || "") === "1" || String(parsedUrl.searchParams.get("refresh") || "") === "1") return null;

    const p = parsedUrl.pathname.toLowerCase();
    const act = String(parsedUrl.searchParams.get("action") || "").toLowerCase();

    if (p.startsWith("/api/auth") || p.startsWith("/api/notifications")) return null;
    if (act === "view-doc" || act === "document-get" || act === "heartbeat" || act.startsWith("security-") || act.startsWith("resequence-")) return null;

    if (p.startsWith("/api/reports")) return { ttlMs: 25000 };
    if (p.startsWith("/api/super") && ["dashboard-stats", "dashboard-summary", "companies-list", "menu-categories-list", "get-modification-alert-config"].includes(act)) {
      return { ttlMs: 25000 };
    }
    if (p.startsWith("/api/inventory") && ["suppliers-list", "hsn-list", "inventory-reports", "categories-list"].includes(act)) {
      return { ttlMs: 20000 };
    }
    if (p.startsWith("/api/sales") && ["financers-list"].includes(act)) return { ttlMs: 20000 };
    if (p.startsWith("/api/services") && ["mechanics-list"].includes(act)) return { ttlMs: 20000 };
    if (p.startsWith("/api/employees") && ["customers-list", "dealers-list", "financers-list"].includes(act)) return { ttlMs: 20000 };
    if (p.startsWith("/api/payroll") && act.startsWith("leave-types")) return { ttlMs: 30000 };
    return null;
  }

  function invalidateAllClientCaches() {
    clientReadCache.clear();
    try { localStorage.setItem(SHARED_WRITE_TS_KEY, String(Date.now())); } catch (_) {}
    try { if (cacheSyncChannel) cacheSyncChannel.postMessage({ type: "invalidate_cache", ts: Date.now() }); } catch (_) {}
  }

  function buildBufferedResponse(entry) {
    return new Response(entry.text, {
      status: entry.status,
      statusText: entry.statusText || "OK",
      headers: entry.headersObj || { "Content-Type": "application/json" }
    });
  }

  window.fetch = async function (...args) {
    // Reset inactivity timer only for genuine activity / non-background calls
    const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url ? args[0].url : '');
    const init = (args[1] && typeof args[1] === 'object') ? args[1] : null;
    const reqMethod = String(init?.method || (args[0] && typeof args[0] === 'object' && args[0].method) || "GET").toUpperCase();

    if (url.includes('/api/') && !isBackgroundPollingUrl(url)) {
      resetSessionActivity();
    }

    let parsedUrl = null;
    if (url.includes('/api/')) {
      try {
        parsedUrl = new URL(url, window.location.origin);
        for (const [qk, qv] of parsedUrl.searchParams.entries()) {
          if (scanPayloadForSqli(qv, qk)) {
            if (typeof showToast === "function") showToast("Unsafe SQL syntax blocked in request query.", "error");
            return new Response(JSON.stringify({ error: "Invalid characters or unsafe SQL syntax detected in input.", sql_injection_blocked: true }), {
              status: 400,
              headers: { "Content-Type": "application/json" }
            });
          }
        }
        if (init && typeof init.body === "string" && init.body.trim().startsWith("{")) {
          const parsedBody = JSON.parse(init.body);
          if (scanPayloadForSqli(parsedBody, "body")) {
            if (typeof showToast === "function") showToast("Unsafe SQL syntax blocked in form submission.", "error");
            return new Response(JSON.stringify({ error: "Invalid characters or unsafe SQL syntax detected in input.", sql_injection_blocked: true }), {
              status: 400,
              headers: { "Content-Type": "application/json" }
            });
          }
        }
      } catch (_) {}
    }

    // Ensure same-origin HttpOnly session cookies always attach to API calls
    if (url.includes('/api/')) {
      if (!args[1] || typeof args[1] !== 'object') {
        args[1] = { credentials: 'same-origin' };
      } else if (!args[1].credentials) {
        args[1] = { ...args[1], credentials: 'same-origin' };
      }
    }

    const cachePolicy = parsedUrl ? getClientCachePolicy(parsedUrl, reqMethod, init) : null;
    const cacheKey = cachePolicy ? `${reqMethod}:${parsedUrl.pathname}${parsedUrl.search}` : null;
    const lastWriteTs = (() => {
      try { return parseInt(localStorage.getItem(SHARED_WRITE_TS_KEY) || "0", 10) || 0; } catch (_) { return 0; }
    })();

    if (cachePolicy && cacheKey && clientReadCache.has(cacheKey)) {
      const entry = clientReadCache.get(cacheKey);
      if (entry && entry.expiresAt > Date.now() && entry.createdAt >= lastWriteTs) {
        clientReadCache.delete(cacheKey);
        clientReadCache.set(cacheKey, entry);
        return buildBufferedResponse(entry);
      }
      clientReadCache.delete(cacheKey);
    }

    // Attach X-Skip-Cache immediately after recent mutations so separate serverless containers don't serve stale data
    if (cachePolicy && lastWriteTs > 0 && (Date.now() - lastWriteTs) < 20000) {
      const curHeaders = args[1]?.headers;
      if (curHeaders instanceof Headers) {
        curHeaders.set("X-Skip-Cache", "1");
      } else {
        args[1] = { ...args[1], headers: { ...(curHeaders || {}), "X-Skip-Cache": "1" } };
      }
    }

    const canCoalesce = Boolean(cacheKey && !(init && init.signal) && !(args[0] instanceof Request));
    if (canCoalesce && clientInflightGet.has(cacheKey)) {
      const buffered = await clientInflightGet.get(cacheKey);
      if (buffered) return buildBufferedResponse(buffered);
    }

    const doFetchPromise = (async () => {
      const res = await nativeFetch.apply(this, args);
      if (cachePolicy && cacheKey && res && res.ok) {
        const cType = String(res.headers?.get?.("Content-Type") || "").toLowerCase();
        if (cType.includes("application/json")) {
          const text = await res.text();
          const headersObj = {};
          try {
            res.headers.forEach((v, k) => { headersObj[k] = v; });
          } catch (_) {}
          const cachedObj = {
            text,
            status: res.status,
            statusText: res.statusText,
            headersObj,
            createdAt: Date.now(),
            expiresAt: Date.now() + cachePolicy.ttlMs
          };
          clientReadCache.set(cacheKey, cachedObj);
          while (clientReadCache.size > CLIENT_CACHE_MAX) {
            const oldK = clientReadCache.keys().next().value;
            if (oldK === undefined) break;
            clientReadCache.delete(oldK);
          }
          return { res: buildBufferedResponse(cachedObj), buffered: cachedObj };
        }
      }
      return { res, buffered: null };
    })();

    if (canCoalesce) {
      clientInflightGet.set(cacheKey, doFetchPromise.then((x) => x.buffered).catch(() => null));
    }

    let wrapped;
    try {
      wrapped = await doFetchPromise;
    } finally {
      if (canCoalesce) clientInflightGet.delete(cacheKey);
    }

    const res = wrapped.res;
    try {
      const hdrBuild = res && res.headers && typeof res.headers.get === "function"
        ? res.headers.get("X-App-Build-Id")
        : null;
      const hdrSeq = res && res.headers && typeof res.headers.get === "function"
        ? res.headers.get("X-App-Build-Seq")
        : null;
      if ((hdrBuild || hdrSeq) && window.ErpAppShell && typeof window.ErpAppShell.reportServerBuildId === "function") {
        window.ErpAppShell.reportServerBuildId(hdrBuild, hdrSeq);
      }
    } catch (_) {}
    if (res && res.status === 401) {
      if (url.includes('/api/') && !url.includes('/auth/login') && !url.includes('/auth?action=logout')) {
        const user = window.currentUser || getUser();
        const msg = (!user || user.role !== 'superadmin')
          ? "Your session has expired or was signed out. Please sign in again."
          : "Your session was invalidated or signed out. Please re-authenticate.";
        triggerAutoLogout(msg);
      }
    } else if (
      res && res.ok &&
      ["POST", "PUT", "PATCH", "DELETE"].includes(reqMethod) &&
      url.includes('/api/') &&
      !url.includes('/auth?action=heartbeat') &&
      !url.includes('/auth?action=logout') &&
      !url.includes('/auth/login')
    ) {
      invalidateAllClientCaches();
      if (
        !url.includes('/notifications') &&
        !url.includes('notifications-') &&
        window.ErpNotifications && typeof window.ErpNotifications.syncSoon === "function"
      ) {
        window.ErpNotifications.syncSoon();
      }
    }
    return res;
  };
})();

// ═══════════════ LOGOUT ═══════════════

function logout() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (sessionTimeoutTimer) clearTimeout(sessionTimeoutTimer);
  if (sessionWatchdogTimer) clearInterval(sessionWatchdogTimer);
  hideIdleWatchdog(true);

  const token = getToken();
  if (token) {
    fetch(`${API_BASE}/auth?action=logout`, {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: authHeaders(),
      body: JSON.stringify({ explicit_logout: true })
    }).catch(() => {});
  }
  clearClientAuthStorageAndCache();
  sessionStorage.removeItem("erp_session_expired");
  window.location.replace("/admin");
}

window.addEventListener("pageshow", (event) => {
  if (event.persisted || !getToken()) {
    window.location.replace("/admin");
  } else {
    checkSessionTimeout();
  }
});

window.addEventListener("beforeunload", () => {
  const token = getToken();
  if (token) {
    const data = new Blob([JSON.stringify({ unload_beacon: true })], { type: 'application/json' });
    navigator.sendBeacon(`${API_BASE}/auth?action=logout`, data);
  }
});

// ═══════════════ THEME SWITCHER ═══════════════

function initTheme() {
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const savedTheme = localStorage.getItem("erp_theme") || "dark";

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("erp_theme", theme);
    if (themeToggleBtn) {
      const isDark = theme === "dark";
      themeToggleBtn.innerHTML = isDark
        ? '<span class="theme-icon">☀️</span><span class="theme-label">Light</span>'
        : '<span class="theme-icon">🌙</span><span class="theme-label">Dark</span>';
      themeToggleBtn.setAttribute("title", isDark ? "Switch to Light Mode" : "Switch to Dark Mode");
    }
  }

  applyTheme(savedTheme);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      const currentTheme = document.documentElement.getAttribute("data-theme") || "dark";
      const newTheme = currentTheme === "dark" ? "light" : "dark";
      applyTheme(newTheme);
    });
  }
}
initTheme();

// ═══════════════ SIDEBAR TOGGLE & ANYWHERE CLICK TO CLOSE ═══════════════

function initSidebarToggle() {
  const menuToggleBtn = document.getElementById("menuToggle");
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebarOverlay");
  const sidebarCloseBtn = document.getElementById("sidebarClose");
  const isDesktop = () => window.innerWidth > 1024;

  function updateSidebarToggleUI() {
    const desktop = isDesktop();
    const isOpen = desktop
      ? !document.body.classList.contains("sidebar-collapsed")
      : Boolean(sidebar && sidebar.classList.contains("open"));

    if (menuToggleBtn) {
      menuToggleBtn.textContent = isOpen ? "✕" : "☰";
      menuToggleBtn.title = desktop
        ? (isOpen ? "Collapse Sidebar (Full Screen Width)" : "Expand Sidebar")
        : (isOpen ? "Close Navigation Menu" : "Open Navigation Menu");
      menuToggleBtn.setAttribute("aria-expanded", String(isOpen));
      menuToggleBtn.setAttribute("aria-label", menuToggleBtn.title);
    }
  }
  window._syncSidebarToggleUI = updateSidebarToggleUI;

  function setDesktopCollapsed(collapsed) {
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    try {
      localStorage.setItem("erp_sidebar_collapsed", collapsed ? "true" : "false");
    } catch (_) {}
    updateSidebarToggleUI();
  }

  function closeMobileSidebar() {
    if (sidebar) sidebar.classList.remove("open");
    if (overlay) overlay.classList.remove("open");
    updateSidebarToggleUI();
  }

  function syncSidebarForViewport() {
    if (isDesktop()) {
      let savedCollapsed = false;
      try {
        savedCollapsed = localStorage.getItem("erp_sidebar_collapsed") === "true";
      } catch (_) {}
      document.body.classList.toggle("sidebar-collapsed", savedCollapsed);
      if (sidebar) sidebar.classList.remove("open");
      if (overlay) overlay.classList.remove("open");
    } else {
      document.body.classList.remove("sidebar-collapsed");
    }
    updateSidebarToggleUI();
  }

  syncSidebarForViewport();
  window.addEventListener("resize", syncSidebarForViewport);

  if (menuToggleBtn) {
    menuToggleBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isDesktop()) {
        const willOpen = sidebar ? !sidebar.classList.contains("open") : false;
        if (sidebar) sidebar.classList.toggle("open", willOpen);
        if (overlay) overlay.classList.toggle("open", willOpen);
        updateSidebarToggleUI();
      } else {
        setDesktopCollapsed(!document.body.classList.contains("sidebar-collapsed"));
      }
    });
  }

  if (sidebarCloseBtn) {
    sidebarCloseBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeMobileSidebar();
    });
  }

  // Close mobile drawer when clicking backdrop overlay or anywhere outside
  if (overlay) overlay.addEventListener("click", closeMobileSidebar);

  document.addEventListener("click", (e) => {
    if (sidebar && sidebar.classList.contains("open")) {
      if (!sidebar.contains(e.target) && menuToggleBtn && !menuToggleBtn.contains(e.target)) {
        closeMobileSidebar();
      }
    }
  });
}
initSidebarToggle();

on("logoutBtn", "click", logout);

// ═══════════════ GLOBAL BANK ACCOUNTS CACHE & DROPDOWN HELPER ═══════════════
window._companyBankAccountsCache = window._companyBankAccountsCache || {};

function cacheCompanyBankAccountsList(accounts, requestedCompanyId = null) {
  if (!Array.isArray(accounts)) return;
  const byComp = {};
  accounts.forEach(b => {
    if (!b || b.is_active === false) return;
    const cid = b.company_id ? String(b.company_id) : (requestedCompanyId ? String(requestedCompanyId) : null);
    if (!cid) return;
    if (!byComp[cid]) byComp[cid] = [];
    byComp[cid].push(b);
  });
  Object.entries(byComp).forEach(([cid, list]) => {
    const primary = list.find(b => b.is_primary) || list[0] || null;
    window._companyBankAccountsCache[cid] = { all: list, primary };
  });
  if (requestedCompanyId && requestedCompanyId !== "all" && !byComp[String(requestedCompanyId)]) {
    window._companyBankAccountsCache[String(requestedCompanyId)] = { all: [], primary: null };
  }
}

window.prefetchCompanyBankAccounts = async function (companyId = "all", forceRefresh = false) {
  const compKey = companyId && companyId !== "all" ? String(companyId) : "all";
  if (!forceRefresh && compKey !== "all" && window._companyBankAccountsCache[compKey]) {
    return window._companyBankAccountsCache[compKey];
  }
  try {
    const url = `${API_BASE}/accountant?action=bank-accounts-list${compKey !== "all" ? `&company_id=${compKey}` : ''}`;
    const res = await fetch(url, { headers: authHeaders() });
    const data = await res.json();
    const accounts = (data.success && data.bank_accounts) ? data.bank_accounts.filter(b => b.is_active !== false) : [];
    cacheCompanyBankAccountsList(accounts, compKey !== "all" ? compKey : null);
    return compKey !== "all"
      ? (window._companyBankAccountsCache[compKey] || { all: [], primary: null })
      : { all: accounts, primary: accounts.find(b => b.is_primary) || accounts[0] || null };
  } catch (err) {
    return { all: [], primary: null };
  }
};

window.populateBankAccountDropdown = async function (selectElementOrId, companyId, selectedAccountId = null) {
  const selectEl = typeof selectElementOrId === "string" ? document.getElementById(selectElementOrId) : selectElementOrId;
  if (!selectEl) return [];

  const compId = companyId && companyId !== "all" ? companyId : (selectedCompanyId && selectedCompanyId !== "all" ? selectedCompanyId : "");
  selectEl.innerHTML = `<option value="">⏳ Loading bank accounts...</option>`;

  try {
    const url = `${API_BASE}/accountant?action=bank-accounts-list${compId ? `&company_id=${compId}` : ''}`;
    const res = await fetch(url, { headers: authHeaders() });
    const data = await res.json();
    const accounts = (data.success && data.bank_accounts) ? data.bank_accounts.filter(b => b.is_active !== false) : [];
    cacheCompanyBankAccountsList(accounts, compId || null);

    if (accounts.length === 0) {
      selectEl.innerHTML = `<option value="">-- No Bank Accounts Found (Set in Settings) --</option>`;
      return [];
    }

    let html = `<option value="">-- Select Bank Account --</option>`;
    accounts.forEach(b => {
      const isSel = selectedAccountId && (b.id == selectedAccountId);
      const isPriBadge = b.is_primary ? " ⭐ [Primary]" : "";
      const lastDigits = b.account_number.length > 4 ? `...${b.account_number.slice(-4)}` : b.account_number;
      const balStr = parseFloat(b.current_balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      
      html += `<option value="${b.id}" data-bank-name="${esc(b.bank_name)}" data-acc-no="${esc(b.account_number)}" data-acc-holder="${esc(b.account_name || '')}" data-ifsc="${esc(b.ifsc_code || '')}" data-branch="${esc(b.branch_name || '')}" data-upi="${esc(b.upi_vpa || '')}" ${isSel ? 'selected' : ''}>
        ${esc(b.bank_name)} - A/C ${esc(lastDigits)} (${esc(b.account_type || 'Acc')})${isPriBadge} — Bal: ₹${balStr}
      </option>`;
    });

    selectEl.innerHTML = html;
    return accounts;
  } catch (err) {
    console.error("Error fetching bank accounts for dropdown:", err);
    selectEl.innerHTML = `<option value="">-- Error loading bank accounts --</option>`;
    return [];
  }
};

window.resolveCompanyPrintMeta = function (compOrId, fallbackRecord = {}) {
  const rec = (typeof fallbackRecord === "object" && fallbackRecord) ? fallbackRecord : {};
  const matchedComp = window.getCompanyRecord(compOrId || rec) || {};
  const compId = matchedComp.id || rec.company_id || (compOrId && typeof compOrId !== "object" ? compOrId : 1);

  const compName = matchedComp.name || rec.company_name || 'MANASWINI ENTERPRISES';
  const rawAddr = matchedComp.address || rec.company_address || matchedComp.full_address || '';
  const city = matchedComp.city || rec.company_city || '';
  const state = matchedComp.state || rec.company_state || '';
  const stateCode = matchedComp.state_code || rec.company_state_code || '';
  const pincode = matchedComp.pincode || rec.company_pincode || '';

  const fullAddrParts = [];
  if (rawAddr) fullAddrParts.push(rawAddr);
  if (city && !rawAddr.toLowerCase().includes(city.toLowerCase())) fullAddrParts.push(city);
  if (state && !rawAddr.toLowerCase().includes(state.toLowerCase())) fullAddrParts.push(state);
  if (pincode && !rawAddr.includes(pincode)) fullAddrParts.push(pincode);
  const fullAddrStr = fullAddrParts.join(', ') || '—';

  const compGstin = matchedComp.gstin || rec.company_gstin || '—';
  const compState = state ? `${state}${stateCode ? `, Code: ${stateCode}` : ''}` : '—';
  const compPhone = matchedComp.phone || matchedComp.contact_no || rec.company_phone || rec.company_cell || '—';
  const compEmail = matchedComp.email || matchedComp.contact_email || rec.company_email || '—';
  const compHsn = matchedComp.hsn_code || rec.company_hsn || '';
  const rawWebsite = matchedComp.website || rec.company_website || rec.website || 'https://manageetha.in';
  const websiteUrl = String(rawWebsite || 'https://manageetha.in').trim() || 'https://manageetha.in';

  const cachedPrimary = compId ? window._companyBankAccountsCache?.[String(compId)]?.primary : null;
  const explicitBank = rec.bank_details && typeof rec.bank_details === "object" ? rec.bank_details : null;

  const bankName = explicitBank?.bank_name || cachedPrimary?.bank_name || matchedComp.bank_name || rec.bank_name || 'STATE BANK OF INDIA';
  const bankAcName = explicitBank?.account_name || cachedPrimary?.account_name || matchedComp.account_name || matchedComp.account_holder_name || compName;
  const bankAcNo = explicitBank?.account_number || cachedPrimary?.account_number || matchedComp.bank_account || matchedComp.account_number || matchedComp.ac_no || rec.bank_account || '42262088984';
  const bankIfsc = explicitBank?.ifsc_code || cachedPrimary?.ifsc_code || matchedComp.bank_ifsc || matchedComp.ifsc_code || matchedComp.ifsc || rec.bank_ifsc || 'SBIN000907';
  const bankBranch = explicitBank?.branch_name || cachedPrimary?.branch_name || matchedComp.bank_branch || matchedComp.branch_name || matchedComp.branch || rec.bank_branch || 'RAMACHANDRAPURAM';
  const bankUpi = explicitBank?.upi_vpa || cachedPrimary?.upi_vpa || matchedComp.upi_vpa || '';

  return {
    compId,
    matchedComp,
    compName,
    fullAddrStr,
    compGstin,
    state,
    stateCode,
    compState,
    compPhone,
    compEmail,
    compHsn,
    websiteUrl,
    bankName,
    bankAcName,
    bankAcNo,
    bankIfsc,
    bankBranch,
    bankUpi
  };
};

// ═══════════════ GLOBAL COMPANIES DROPDOWN HELPER ═══════════════
window.getCompaniesOptionsHtml = async function (selectedId = null) {
  let list = window.currentCompanies || currentCompanies || [];
  if (!list || list.length === 0) {
    try {
      const res = await fetch(`${API_BASE}/super?action=companies-list`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.companies) {
        list = data.companies;
        window.currentCompanies = list;
        currentCompanies = list;
      }
    } catch (e) {}
  }
  if (!list || list.length === 0) return `<option value="1">Default Company</option>`;
  const activeId = selectedId || (selectedCompanyId !== 'all' ? selectedCompanyId : list[0]?.id);
  return list.map(c => `<option value="${c.id}" ${c.id == activeId ? 'selected' : ''}>${esc(c.name)}</option>`).join("");
};

window.getCompaniesList = async function () {
  let list = window.currentCompanies || currentCompanies || [];
  if (!list || list.length === 0) {
    try {
      const res = await fetch(`${API_BASE}/super?action=companies-list`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.companies) {
        list = data.companies;
        window.currentCompanies = list;
        currentCompanies = list;
      }
    } catch (e) {}
  }
  return list;
};

// ═══════════════ SHARED COMPANY LOGO & PRINT HEADER HELPERS ═══════════════
window.getCompanyRecord = function (compOrIdOrName) {
  const list = window.currentCompanies || currentCompanies || [];
  if (!compOrIdOrName) {
    if (selectedCompanyId && selectedCompanyId !== "all") {
      return list.find(c => String(c.id) === String(selectedCompanyId)) || null;
    }
    if (currentUser?.company_id) {
      return list.find(c => String(c.id) === String(currentUser.company_id)) || null;
    }
    return list[0] || null;
  }
  if (typeof compOrIdOrName === "object") {
    const cid = compOrIdOrName.company_id || compOrIdOrName.id;
    const cname = compOrIdOrName.company_name || compOrIdOrName.name;
    let found = cid ? list.find(c => String(c.id) === String(cid)) : null;
    if (!found && cname) {
      const lc = String(cname).trim().toLowerCase();
      found = list.find(c => String(c.name || "").trim().toLowerCase() === lc);
    }
    return found ? { ...found, ...compOrIdOrName } : compOrIdOrName;
  }
  const byId = list.find(c => String(c.id) === String(compOrIdOrName));
  if (byId) return byId;
  const lcName = String(compOrIdOrName).trim().toLowerCase();
  return list.find(c => String(c.name || "").trim().toLowerCase() === lcName) || null;
};

window.getCompanyLogoSrc = function (compOrIdOrName) {
  if (compOrIdOrName && typeof compOrIdOrName === "object") {
    const direct = compOrIdOrName.company_logo || compOrIdOrName.logo_data;
    if (direct && typeof direct === "string" && (direct.startsWith("data:image/") || direct.startsWith("http") || direct.startsWith("/"))) {
      return direct;
    }
  }
  const rec = window.getCompanyRecord(compOrIdOrName);
  const recLogo = rec?.company_logo || rec?.logo_data;
  if (recLogo && typeof recLogo === "string" && (recLogo.startsWith("data:image/") || recLogo.startsWith("http") || recLogo.startsWith("/"))) {
    return recLogo;
  }
  if (currentUser?.company_logo && rec?.id && String(rec.id) === String(currentUser.company_id)) {
    return currentUser.company_logo;
  }
  return "";
};

window.renderPrintCompanyBlock = function (compOrIdOrName, contentHtml, opts = {}) {
  const logoSrc = window.getCompanyLogoSrc(compOrIdOrName);
  if (!logoSrc) return contentHtml || "";
  const size = parseInt(opts.size || 56, 10);
  const gap = parseInt(opts.gap || 12, 10);
  const centered = Boolean(opts.centered);
  const align = opts.alignItems || "center";
  const extraImgStyle = opts.extraImgStyle || "";
  const wrapStyle = centered
    ? `display:inline-flex;align-items:${align};justify-content:center;gap:${gap}px;text-align:left;max-width:100%;margin:0 auto;`
    : `display:flex;align-items:${align};gap:${gap}px;text-align:left;`;
  return `
    <div style="${wrapStyle}">
      <img src="${logoSrc}" alt="Company Logo" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:6px;flex-shrink:0;background:#fff;${extraImgStyle}">
      <div style="flex:1;min-width:0;">${contentHtml || ""}</div>
    </div>
  `;
};

window.MAX_SAFE_UPLOAD_BYTES = 10 * 1024 * 1024 - 1; // Strictly below 10 MB

(function initSharedUploadSecurityHelpers() {
  const BLOCKED_EXT_RE = /\.(exe|dll|bat|cmd|ps1|vbs|vbe|js|jse|hta|scr|msi|com|pif|jar|apk|sh|php|svg|svgz|html|htm|xhtml|rar|7z|gz|bz2|xz|zip|iso|img)$/i;
  const ALLOWED_MODE_MIMES = {
    image: new Set(["image/jpeg", "image/png", "image/webp"]),
    doc_or_image: new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
    spreadsheet_or_doc: new Set([
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "text/csv"
    ])
  };

  function readAscii(bytes, start, len) {
    let out = "";
    const end = Math.min(bytes.length, start + len);
    for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function u16LE(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32LE(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function u32BE(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

  function checkXlsxZipBombClient(bytes) {
    if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
      return null;
    }
    const minOff = Math.max(0, bytes.length - 65557);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error("Corrupt XLSX/ZIP archive (missing End of Central Directory)");
    const entries = u16LE(bytes, eocd + 10);
    const cdSize = u32LE(bytes, eocd + 12);
    const cdOffset = u32LE(bytes, eocd + 16);
    if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw new Error("ZIP64 oversized workbook is blocked for server security");
    }
    if (entries === 0 || entries > 300 || cdOffset + cdSize > eocd) {
      throw new Error("Unsafe or corrupted XLSX entry count/bounds blocked");
    }
    let cursor = cdOffset;
    let totalUncomp = 0;
    let hasContentTypes = false;
    let hasXl = false;
    for (let idx = 0; idx < entries; idx++) {
      if (cursor + 46 > bytes.length || u32LE(bytes, cursor) !== 0x02014b50) {
        throw new Error("Corrupt ZIP directory header");
      }
      const cSize = u32LE(bytes, cursor + 20);
      const uSize = u32LE(bytes, cursor + 24);
      const nLen = u16LE(bytes, cursor + 28);
      const eLen = u16LE(bytes, cursor + 30);
      const cLen = u16LE(bytes, cursor + 32);
      if (cSize === 0xffffffff || uSize === 0xffffffff || cursor + 46 + nLen + eLen + cLen > bytes.length) {
        throw new Error("ZIP64 or truncated archive entry blocked");
      }
      const entryName = readAscii(bytes, cursor + 46, nLen);
      const lowerName = entryName.toLowerCase();
      if (entryName.includes("..") || entryName.startsWith("/") || entryName.startsWith("\\")) {
        throw new Error("Path traversal detected in archive");
      }
      if (lowerName.includes("vbaproject.bin") || BLOCKED_EXT_RE.test(lowerName)) {
        throw new Error(`Macro or executable payload inside workbook (${entryName}) is blocked`);
      }
      if (uSize > 15 * 1024 * 1024) {
        throw new Error("Spreadsheet entry exceeds 15 MB uncompressed limit (zip bomb prevention)");
      }
      if (uSize > 100 * 1024 && (cSize === 0 || uSize / cSize > 80)) {
        throw new Error("Suspicious compression ratio blocked (zip bomb prevention)");
      }
      totalUncomp += uSize;
      if (totalUncomp > 25 * 1024 * 1024) {
        throw new Error("Spreadsheet total uncompressed size exceeds 25 MB limit (zip bomb prevention)");
      }
      if (lowerName === "[content_types].xml") hasContentTypes = true;
      if (lowerName.startsWith("xl/")) hasXl = true;
      cursor += 46 + nLen + eLen + cLen;
    }
    if (!hasContentTypes || !hasXl) {
      throw new Error("Generic ZIP archives are blocked; upload a genuine .xlsx Excel workbook");
    }
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }

  window.validateSafeUploadFile = async function (file, opts = {}) {
    if (!(file instanceof Blob)) throw new Error("Please select a valid file");
    const mode = opts.mode || "doc_or_image";
    const allowedSet = ALLOWED_MODE_MIMES[mode] || ALLOWED_MODE_MIMES.doc_or_image;
    const rawName = String(file.name || "document");

    if (file.size <= 0) throw new Error("Selected file is empty (0 bytes)");
    if (file.size > window.MAX_SAFE_UPLOAD_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(2);
      throw new Error(`File "${rawName}" (${mb} MB) exceeds the strict < 10 MB upload security limit`);
    }
    if (BLOCKED_EXT_RE.test(rawName)) {
      throw new Error(`File type not allowed for security: "${rawName}"`);
    }
    const declType = String(file.type || "").toLowerCase();
    if (declType.includes("svg")) {
      throw new Error("SVG files are blocked for security. Upload PNG, JPG, WEBP, or PDF");
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    // Executable / dangerous magic byte blocks
    if (bytes.length >= 2 && ((bytes[0] === 0x4d && bytes[1] === 0x5a) || (bytes[0] === 0x5a && bytes[1] === 0x4d))) {
      throw new Error("Executable binary (MZ/EXE/DLL) is blocked");
    }
    if (bytes.length >= 4) {
      const head32 = u32BE(bytes, 0);
      if (head32 === 0x7f454c46 || head32 === 0xfeedface || head32 === 0xfeedfacf || head32 === 0xcefaedfe || head32 === 0xcffaedfe || head32 === 0xcafebabe) {
        throw new Error("Executable / bytecode binary is blocked");
      }
      if (head32 === 0x52617221 || head32 === 0x377abcaf || head32 === 0x4d534346 || (bytes[0] === 0x1f && bytes[1] === 0x8b) || (bytes[0] === 0x42 && bytes[1] === 0x5a && bytes[2] === 0x68)) {
        throw new Error("Compressed archive formats (RAR/7Z/GZ/CAB) are blocked");
      }
    }

    const headSample = readAscii(bytes, 0, 4096).trimStart().toLowerCase();
    if (headSample.startsWith("<?php") || headSample.startsWith("<script") || headSample.startsWith("<svg") || headSample.startsWith("<html") || headSample.startsWith("<!doctype") || headSample.startsWith("#!") || (headSample.startsWith("<?xml") && /<svg[\s>]/i.test(headSample))) {
      throw new Error("Script / HTML / SVG payload detected and blocked");
    }

    let detectedMime = null;
    if (bytes.length >= 33 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
      if (readAscii(bytes, 12, 4) !== "IHDR") throw new Error("Corrupt PNG header");
      const w = u32BE(bytes, 16);
      const h = u32BE(bytes, 20);
      if (!w || !h || w > 10000 || h > 10000 || w * h > 40000000) {
        throw new Error(`PNG dimensions (${w}x${h}) exceed safe limits`);
      }
      detectedMime = "image/png";
    } else if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      detectedMime = "image/jpeg";
    } else if (bytes.length >= 16 && readAscii(bytes, 0, 4) === "RIFF" && readAscii(bytes, 8, 4) === "WEBP") {
      detectedMime = "image/webp";
    } else if (readAscii(bytes, 0, 32).includes("%PDF-")) {
      const tail = readAscii(bytes, Math.max(0, bytes.length - 4096), 4096);
      if (!tail.includes("%%EOF")) throw new Error("Corrupt or incomplete PDF (missing %%EOF)");
      const decoder = new TextDecoder("latin1");
      const pdfStr = decoder.decode(bytes);
      if (/\/JavaScript(?=[\s\/<\[\(>]|$)/.test(pdfStr) || /(?:\/S\s*\/JS(?=[\s\/<\[\(>]|$)|\/JS\s*(?:\(|<|\d+\s+\d+\s+R))/.test(pdfStr) || /\/Launch(?=[\s\/<\[\(>])/.test(pdfStr) || /\/EmbeddedFile(?:s)?(?=[\s\/<\[\(>]|$)/.test(pdfStr) || /\/RichMedia(?=[\s\/<\[\(>])/.test(pdfStr) || /\/SubmitForm(?=[\s\/<\[\(>])/.test(pdfStr) || /\/ImportData(?=[\s\/<\[\(>])/.test(pdfStr) || /\/XFA(?=[\s\/<\[\(>])/.test(pdfStr)) {
        throw new Error("PDF contains active scripts, launch actions, or embedded files (blocked)");
      }
      if (/\[\s*(\/[A-Za-z0-9]+\s*){6,}\]/.test(pdfStr)) {
        throw new Error("PDF contains suspicious nested compression filters (blocked)");
      }
      detectedMime = "application/pdf";
    } else if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      if (!allowedSet.has("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) {
        throw new Error("Spreadsheets / ZIP containers are not allowed here");
      }
      detectedMime = checkXlsxZipBombClient(bytes);
    } else if (bytes.length >= 512 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 && bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1) {
      if (!allowedSet.has("application/vnd.ms-excel")) {
        throw new Error("Legacy .xls spreadsheets are not allowed on this field");
      }
      const utf16 = new TextDecoder("utf-16le", { fatal: false }).decode(bytes).toLowerCase();
      if (utf16.includes("_vba_project") || utf16.includes("vbaproject")) {
        throw new Error("Macro-enabled .xls workbook is blocked for security");
      }
      detectedMime = "application/vnd.ms-excel";
    } else if (allowedSet.has("text/csv") && (/\.csv$/i.test(rawName) || declType.includes("csv") || declType === "text/plain")) {
      if (bytes.indexOf(0x00) !== -1) throw new Error("Binary bytes detected inside CSV file");
      const preview = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 65536)).toLowerCase();
      if (preview.includes("<script") || preview.includes("<svg") || preview.includes("<?php") || preview.includes("<iframe")) {
        throw new Error("Active HTML/script payload inside CSV is blocked");
      }
      detectedMime = "text/csv";
    }

    if (!detectedMime || !allowedSet.has(detectedMime)) {
      throw new Error(`Invalid or spoofed file signature in "${rawName}". Please upload a genuine file of the allowed type.`);
    }

    return { mime: detectedMime, bytes, arrayBuffer, size: file.size, name: rawName };
  };

  function arrayBufferToDataUrl(arrayBuffer, mime) {
    const bytes = new Uint8Array(arrayBuffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return `data:${mime};base64,${btoa(binary)}`;
  }

  window.prepareSafeUploadDocument = async function (file, opts = {}) {
    const verified = await window.validateSafeUploadFile(file, opts);
    const { mime, arrayBuffer, name } = verified;

    // Optimize raster images on canvas (shrinks multi-MB photos to ~120-350 KB WebP/JPEG)
    if (mime.startsWith("image/") && opts.optimizeImage !== false) {
      const maxDim = opts.maxDim || 1600;
      const quality = opts.quality || 0.84;
      const blobUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: mime }));
      try {
        const result = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            try {
              const iw = img.naturalWidth || img.width || maxDim;
              const ih = img.naturalHeight || img.height || maxDim;
              if (iw > 10000 || ih > 10000 || iw * ih > 40000000) {
                return reject(new Error(`Image resolution (${iw}x${ih}) exceeds safe limits`));
              }
              const scale = Math.min(1, maxDim / Math.max(iw, ih));
              const w = Math.max(1, Math.round(iw * scale));
              const h = Math.max(1, Math.round(ih * scale));
              const canvas = document.createElement("canvas");
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext("2d");
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = "high";
              ctx.drawImage(img, 0, 0, w, h);

              let outUrl = canvas.toDataURL("image/webp", quality);
              let outMime = "image/webp";
              if (!outUrl.startsWith("data:image/webp")) {
                outUrl = canvas.toDataURL(mime === "image/png" ? "image/png" : "image/jpeg", quality);
                outMime = mime === "image/png" ? "image/png" : "image/jpeg";
              }
              // Keep smaller of optimized vs original when original is already tiny
              const origUrl = arrayBufferToDataUrl(arrayBuffer, mime);
              if (origUrl.length < outUrl.length && iw <= maxDim && ih <= maxDim) {
                outUrl = origUrl;
                outMime = mime;
              }
              resolve({
                dataUrl: outUrl,
                mime: outMime,
                bytes: Math.round((outUrl.length * 3) / 4),
                originalBytes: verified.size,
                fileName: name
              });
            } catch (err) {
              reject(err);
            }
          };
          img.onerror = () => reject(new Error("Corrupt or unreadable image binary"));
          img.src = blobUrl;
        });
        return result;
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }

    const dataUrl = arrayBufferToDataUrl(arrayBuffer, mime);
    return {
      dataUrl,
      mime,
      bytes: verified.size,
      originalBytes: verified.size,
      fileName: name,
      arrayBuffer: opts.includeArrayBuffer ? arrayBuffer : undefined
    };
  };

  window.openSecureErpDocument = async function (apiUrl, title = "Document Preview") {
    try {
      const res = await fetch(apiUrl, { headers: authHeaders(), credentials: "same-origin" });
      if (!res.ok) {
        let errText = "";
        try { errText = await res.text(); } catch (_) {}
        throw new Error(errText || `Failed to load document (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const win = window.open("", "_blank");
      if (win && (blob.type.startsWith("image/") || blob.type === "application/pdf")) {
        win.location.href = objUrl;
        setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (_) {} }, 60000);
      } else {
        const a = document.createElement("a");
        a.href = objUrl;
        a.download = String(title || "document").replace(/[^\w.\-]+/g, "_");
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (_) {} }, 15000);
        if (win) win.close();
      }
    } catch (err) {
      if (typeof showToast === "function") showToast(err.message || "Unable to open document", "error");
    }
  };
})();

window.processCompanyLogoFile = function (fileOrDataUrl, targetSize = 720, fitMode = "contain") {
  return new Promise(async (resolve, reject) => {
    try {
      const dim = parseInt(targetSize, 10) || 720;
      let srcUrl = null;
      if (fileOrDataUrl instanceof Blob) {
        await window.validateSafeUploadFile(fileOrDataUrl, { mode: "image" });
        srcUrl = URL.createObjectURL(fileOrDataUrl);
      } else if (typeof fileOrDataUrl === "string") {
        srcUrl = fileOrDataUrl;
      } else {
        return reject(new Error("No file provided"));
      }

      const img = new Image();
      img.onload = () => {
        try {
          const iw = img.naturalWidth || img.width || dim;
          const ih = img.naturalHeight || img.height || dim;
          if (iw > 10000 || ih > 10000 || iw * ih > 40000000) {
            if (fileOrDataUrl instanceof Blob) URL.revokeObjectURL(srcUrl);
            return reject(new Error(`Logo image resolution (${iw}x${ih}) exceeds safe limits`));
          }
          const canvas = document.createElement("canvas");
          canvas.width = dim;
          canvas.height = dim;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, dim, dim);
          const scale = fitMode === "cover"
            ? Math.max(dim / iw, dim / ih)
            : Math.min(dim / iw, dim / ih);
          const dw = iw * scale;
          const dh = ih * scale;
          const dx = (dim - dw) / 2;
          const dy = (dim - dh) / 2;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, dx, dy, dw, dh);
          let dataUrl = canvas.toDataURL("image/png");
          if (dataUrl.length > 420000) {
            const webp = canvas.toDataURL("image/webp", 0.9);
            if (webp.startsWith("data:image/webp") && webp.length < dataUrl.length) {
              dataUrl = webp;
            }
          }
          if (fileOrDataUrl instanceof Blob) URL.revokeObjectURL(srcUrl);
          resolve({ dataUrl, width: dim, height: dim, bytes: Math.round((dataUrl.length * 3) / 4) });
        } catch (err) {
          if (fileOrDataUrl instanceof Blob) URL.revokeObjectURL(srcUrl);
          reject(err);
        }
      };
      img.onerror = () => {
        if (fileOrDataUrl instanceof Blob) URL.revokeObjectURL(srcUrl);
        reject(new Error("Invalid or unreadable image file"));
      };
      img.src = srcUrl;
    } catch (err) {
      reject(err);
    }
  });
};

window.COMPANY_PAYMENT_TERM_MODES = [
  { key: "all", icon: "🌐", label: "All Payment Types (Default)", placeholder: "Default company terms shown on bills when payment mode has no custom note..." },
  { key: "cash", icon: "💵", label: "Cash", placeholder: "Terms for Cash sales & receipts..." },
  { key: "bank", icon: "🏦", label: "Bank Transfer / Cheque / NEFT / RTGS", placeholder: "Terms for Bank transfers, Cheque / DD subject to realization..." },
  { key: "upi", icon: "📱", label: "UPI / QR / Digital Pay", placeholder: "Terms for UPI / QR / Wallet payments..." },
  { key: "finance", icon: "📄", label: "Finance / Loan / Hypothecation", placeholder: "Terms for Financed / HP / EMI orders..." },
  { key: "credit", icon: "🕒", label: "Credit / Pay Later", placeholder: "Terms for Credit sales (e.g. due period, overdue interest, RC/warranty hold)..." },
  { key: "split", icon: "⚡", label: "Split / Multi-Mode", placeholder: "Terms for Split / Combined multi-mode payments..." },
  { key: "warranty_replacement", icon: "🔄", label: "Warranty Replacement", placeholder: "Terms for Warranty Replacement invoices (e.g. replaced unit & serial tracking, warranty balance)..." }
];

window.fetchCompanyPaymentTerms = async function (companyId) {
  const cId = companyId && companyId !== "all" ? parseInt(companyId, 10) : (currentUser?.company_id || 1);
  try {
    const res = await fetch(`${API_BASE}/super?action=get-payment-terms&company_id=${cId}`, { headers: authHeaders() });
    const data = await res.json();
    const exact = {};
    const parent = {};
    (data.parent_terms || []).forEach(r => {
      if (r && r.payment_mode) parent[String(r.payment_mode).toLowerCase()] = r.terms_text || "";
    });
    (data.terms || []).forEach(r => {
      if (r && r.payment_mode) exact[String(r.payment_mode).toLowerCase()] = r.terms_text || "";
    });
    return { company_id: cId, exact, parent };
  } catch (e) {
    return { company_id: cId, exact: {}, parent: {} };
  }
};

window.resolveModePaymentTermText = function (termsBundle, modeKey) {
  const k = String(modeKey || "cash").toLowerCase().trim();
  const ex = termsBundle?.exact || {};
  const par = termsBundle?.parent || {};
  if (ex[k] && ex[k].trim()) return ex[k].trim();
  if (ex["all"] && ex["all"].trim()) return ex["all"].trim();
  if (par[k] && par[k].trim()) return par[k].trim();
  if (par["all"] && par["all"].trim()) return par["all"].trim();
  return "";
};

window.formatPrintTermsHtml = function (termsText) {
  const txt = String(termsText || "").trim();
  if (!txt) return "";
  return esc(txt).replace(/\r?\n/g, "<br>");
};

window.mountPaymentTermsEditor = async function (containerEl, initialCompId, canSwitchCompany = true) {
  if (!containerEl) return;
  const comps = await window.getCompaniesList();
  const resolvedInitComp = (initialCompId && initialCompId !== "all")
    ? initialCompId
    : (currentUser?.company_id || comps[0]?.id || 1);

  const modes = window.COMPANY_PAYMENT_TERM_MODES || [];
  containerEl.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <div style="font-weight:700;color:var(--primary-light);font-size:15px;">📝 Company Terms / Notes (For All Payment Types)</div>
        <div style="font-size:12.5px;color:var(--text3);margin-top:3px;">
          Configure default Terms & Conditions / Notes per payment type. These auto-populate in Sales billing and appear on Tax Invoices, Custom Invoices, Delivery Challans & Receipts.
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${canSwitchCompany ? `
          <select class="form-select ptCompSelect" style="min-width:210px;font-size:12.5px;">
            ${comps.map(c => `<option value="${c.id}" ${String(c.id) === String(resolvedInitComp) ? 'selected' : ''}>🏢 ${esc(c.name)}</option>`).join("")}
          </select>
        ` : `<input type="hidden" class="ptCompSelect" value="${resolvedInitComp}">`}
        <button type="button" class="btn btn-primary btn-sm ptSaveAllBtn" style="font-weight:700;padding:8px 14px;">
          💾 Save All Payment Terms
        </button>
      </div>
    </div>
    <div class="ptModesGrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px;">
      ${modes.map(m => `
        <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <label style="font-size:12.5px;font-weight:700;color:var(--text1);margin:0;">${m.icon} ${esc(m.label)}</label>
            <button type="button" class="btn btn-secondary btn-sm ptSaveOneBtn" data-mode="${m.key}" style="font-size:11px;padding:3px 9px;">Save</button>
          </div>
          <textarea class="form-input ptTermInput" data-mode="${m.key}" rows="3" placeholder="${esc(m.placeholder)}" style="font-size:12px;resize:vertical;line-height:1.4;"></textarea>
        </div>
      `).join("")}
    </div>
  `;

  const compSel = containerEl.querySelector(".ptCompSelect");
  const saveAllBtn = containerEl.querySelector(".ptSaveAllBtn");

  async function loadTermsIntoEditor() {
    const cId = compSel?.value || resolvedInitComp;
    containerEl.querySelectorAll(".ptTermInput").forEach(el => {
      el.disabled = true;
    });
    const bundle = await window.fetchCompanyPaymentTerms(cId);
    containerEl.querySelectorAll(".ptTermInput").forEach(el => {
      const mKey = el.dataset.mode;
      el.value = bundle.exact[mKey] || "";
      if (!bundle.exact[mKey] && bundle.parent[mKey]) {
        el.placeholder = `Inherited from Parent: ${bundle.parent[mKey].slice(0, 80)}...`;
      }
      el.disabled = false;
    });
  }

  async function saveModes(entries, triggerBtn) {
    const cId = compSel?.value || resolvedInitComp;
    const origHtml = triggerBtn ? triggerBtn.innerHTML : "";
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = "Saving...";
    }
    try {
      const res = await fetch(`${API_BASE}/super?action=save-payment-terms`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ company_id: parseInt(cId, 10), terms_list: entries })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Payment terms saved!", "success");
      } else {
        showToast(data.error || "Failed to save payment terms", "error");
      }
    } catch (err) {
      showToast("Error saving terms: " + err.message, "error");
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = origHtml;
      }
    }
  }

  if (compSel && compSel.tagName === "SELECT") {
    compSel.addEventListener("change", loadTermsIntoEditor);
  }
  if (saveAllBtn) {
    saveAllBtn.addEventListener("click", () => {
      const list = Array.from(containerEl.querySelectorAll(".ptTermInput")).map(el => ({
        payment_mode: el.dataset.mode,
        terms_text: el.value.trim()
      }));
      saveModes(list, saveAllBtn);
    });
  }
  containerEl.querySelectorAll(".ptSaveOneBtn").forEach(btn => {
    btn.addEventListener("click", () => {
      const mKey = btn.dataset.mode;
      const inp = containerEl.querySelector(`.ptTermInput[data-mode="${mKey}"]`);
      saveModes([{ payment_mode: mKey, terms_text: inp ? inp.value.trim() : "" }], btn);
    });
  });

  await loadTermsIntoEditor();
};

// ═══════════════ SHARED PARTY ORDERS COUNT BADGES (CUSTOMERS & DEALERS) ═══════════════
window.renderPartyOrdersBadge = function (totalOrders, fyOrders = null, entityLabel = "Customer") {
  const cnt = Math.max(0, parseInt(totalOrders || 0, 10) || 0);
  const fyCnt = fyOrders !== null && fyOrders !== undefined ? (parseInt(fyOrders || 0, 10) || 0) : null;
  const unit = cnt === 1 ? "Order" : "Orders";
  const tip = fyCnt !== null ? `${entityLabel}: ${cnt} Total Orders (${fyCnt} in current FY)` : `${entityLabel}: ${cnt} Total Orders`;
  if (cnt >= 10) {
    return `<span class="badge badge-warning" style="font-size:10.5px;font-weight:700;white-space:nowrap;" title="${esc(tip)}">🌟 VIP • ${cnt} ${unit}</span>`;
  }
  if (cnt > 0) {
    return `<span class="badge badge-success" style="font-size:10.5px;font-weight:700;white-space:nowrap;" title="${esc(tip)}">🛒 ${cnt} ${unit}</span>`;
  }
  return `<span class="badge badge-outline" style="font-size:10px;color:var(--text3);white-space:nowrap;" title="${esc(tip)}">🆕 0 Orders</span>`;
};

window.formatPartyOrdersOptionSuffix = function (totalOrders) {
  const cnt = Math.max(0, parseInt(totalOrders || 0, 10) || 0);
  const unit = cnt === 1 ? "Order" : "Orders";
  if (cnt >= 10) return ` [🌟 VIP • ${cnt} ${unit}]`;
  if (cnt > 0) return ` [🛒 ${cnt} ${unit}]`;
  return ` [0 Orders]`;
};

// ═══════════════ REUSABLE INTERACTIVE SVG CHARTS ═══════════════
window.ErpCharts = (function () {
  function safeEsc(v) {
    if (typeof esc === "function") return esc(v);
    return String(v ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
  }

  function formatCompactINR(val) {
    const n = Number(val || 0);
    if (!Number.isFinite(n)) return "₹0";
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(abs >= 1e8 ? 1 : 2)}Cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(abs >= 1e6 ? 1 : 2)}L`;
    if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}K`;
    return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
  }

  function formatFullINR(val) {
    if (typeof formatCurrency === "function") return formatCurrency(val || 0);
    const n = Number(val || 0);
    return `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function formatBucketLabel(bucket, granularity) {
    const s = String(bucket || "");
    if (granularity === "day" && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const m = parseInt(s.slice(5, 7), 10) - 1;
      const d = parseInt(s.slice(8, 10), 10);
      return `${d} ${MONTH_NAMES[m] || ""}`;
    }
    if (/^\d{4}-\d{2}$/.test(s)) {
      const m = parseInt(s.slice(5, 7), 10) - 1;
      return `${MONTH_NAMES[m] || s.slice(5)} '${s.slice(2, 4)}`;
    }
    return s;
  }

  function fillTimeBuckets(series, granularity) {
    if (!Array.isArray(series) || series.length === 0) return [];
    if (series.length === 1) return series.slice();

    const byKey = new Map(series.map(d => [String(d.bucket), d]));
    const first = String(series[0].bucket);
    const last = String(series[series.length - 1].bucket);
    const emptyRow = (b) => ({ bucket: b, sales: 0, services: 0, returns: 0, expenses: 0, salaries: 0, purchases: 0, inflow: 0, outflow: 0, net: 0 });

    if (granularity === "day" && /^\d{4}-\d{2}-\d{2}$/.test(first) && /^\d{4}-\d{2}-\d{2}$/.test(last)) {
      const start = new Date(`${first}T00:00:00Z`);
      const end = new Date(`${last}T00:00:00Z`);
      const days = Math.round((end - start) / 86400000);
      if (days > 0 && days <= 45) {
        const out = [];
        for (let i = 0; i <= days; i++) {
          const cur = new Date(start.getTime() + i * 86400000);
          const key = cur.toISOString().slice(0, 10);
          out.push(byKey.get(key) || emptyRow(key));
        }
        return out;
      }
      return series.slice();
    }

    if (/^\d{4}-\d{2}$/.test(first) && /^\d{4}-\d{2}$/.test(last)) {
      const fy = parseInt(first.slice(0, 4), 10), fm = parseInt(first.slice(5, 7), 10) - 1;
      const ly = parseInt(last.slice(0, 4), 10), lm = parseInt(last.slice(5, 7), 10) - 1;
      const months = (ly - fy) * 12 + (lm - fm);
      if (months > 0 && months <= 24) {
        const out = [];
        for (let i = 0; i <= months; i++) {
          const tot = fy * 12 + fm + i;
          const y = Math.floor(tot / 12);
          const m = (tot % 12) + 1;
          const key = `${y}-${String(m).padStart(2, "0")}`;
          out.push(byKey.get(key) || emptyRow(key));
        }
        return out;
      }
    }
    return series.slice(-24);
  }

  function niceMax(rawMax) {
    const val = Math.max(100, Number(rawMax || 0));
    const pow = Math.pow(10, Math.floor(Math.log10(val)));
    const norm = val / pow;
    const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return step * pow;
  }

  function renderCashflowTrendChart(hostEl, rawSeries, opts = {}) {
    if (!hostEl) return;
    const granularity = opts.granularity === "day" ? "day" : "month";
    const mode = opts.mode === "line" ? "line" : "bar";
    const data = fillTimeBuckets(rawSeries, granularity);

    if (data.length === 0) {
      hostEl.innerHTML = `<div class="erp-chart-empty">📊 No sales, service, purchase, salary, or expense entries recorded for this date filter.<br><span style="font-size:11.5px;color:var(--text4);">Try switching to <strong>This Month</strong> or <strong>All Time</strong> to explore trends.</span></div>`;
      return;
    }

    const W = 720, H = 255;
    const padL = 74, padR = 20, padT = 18, padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxSeriesVal = data.reduce((mx, d) => Math.max(mx, Math.abs(Number(d.inflow || 0)), Math.abs(Number(d.outflow || 0))), 0);
    const yMax = niceMax(maxSeriesVal);
    const gridSteps = 4;

    const gridSvg = [];
    for (let i = 0; i <= gridSteps; i++) {
      const ratio = i / gridSteps;
      const y = (padT + plotH - ratio * plotH).toFixed(1);
      const tickVal = yMax * ratio;
      gridSvg.push(
        `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${i === 0 ? "none" : "4 4"}"/>`,
        `<text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="10.5" font-weight="600" fill="var(--text3)">${safeEsc(formatCompactINR(tickVal))}</text>`
      );
    }

    const n = data.length;
    const stepX = plotW / n;
    const xLabelStep = n > 8 ? Math.ceil(n / 8) : 1;
    const uid = `erpTrend${Math.random().toString(36).slice(2, 8)}`;

    const pts = data.map((d, idx) => {
      const cx = padL + stepX * (idx + 0.5);
      const inflowVal = Math.max(0, Number(d.inflow || 0));
      const outflowVal = Math.max(0, Number(d.outflow || 0));
      const yIn = padT + plotH - (inflowVal / yMax) * plotH;
      const yOut = padT + plotH - (outflowVal / yMax) * plotH;
      return { d, idx, cx, inflowVal, outflowVal, yIn, yOut };
    });

    let visualSvg = "";
    if (mode === "bar") {
      const barW = Math.max(5, Math.min(22, stepX * 0.34));
      const gap = Math.max(2, Math.min(6, stepX * 0.08));
      visualSvg = pts.map(p => {
        const hIn = Math.max(p.inflowVal > 0 ? 3 : 0, padT + plotH - p.yIn);
        const hOut = Math.max(p.outflowVal > 0 ? 3 : 0, padT + plotH - p.yOut);
        const xIn = p.cx - barW - gap / 2;
        const xOut = p.cx + gap / 2;
        return `
          <rect class="erp-hover-band" data-idx="${p.idx}" x="${(padL + stepX * p.idx).toFixed(1)}" y="${padT}" width="${stepX.toFixed(1)}" height="${plotH}" fill="var(--primary)" opacity="0" rx="6"/>
          <rect x="${xIn.toFixed(1)}" y="${(padT + plotH - hIn).toFixed(1)}" width="${barW.toFixed(1)}" height="${hIn.toFixed(1)}" rx="4" fill="url(#${uid}InGrad)"/>
          <rect x="${xOut.toFixed(1)}" y="${(padT + plotH - hOut).toFixed(1)}" width="${barW.toFixed(1)}" height="${hOut.toFixed(1)}" rx="4" fill="url(#${uid}OutGrad)"/>
        `;
      }).join("");
    } else {
      const pathIn = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.yIn.toFixed(1)}`).join(" ");
      const pathOut = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.yOut.toFixed(1)}`).join(" ");
      const baseY = (padT + plotH).toFixed(1);
      const areaIn = `${pathIn} L${pts[pts.length - 1].cx.toFixed(1)},${baseY} L${pts[0].cx.toFixed(1)},${baseY} Z`;
      const areaOut = `${pathOut} L${pts[pts.length - 1].cx.toFixed(1)},${baseY} L${pts[0].cx.toFixed(1)},${baseY} Z`;
      visualSvg = `
        <path d="${areaIn}" fill="url(#${uid}InArea)"/>
        <path d="${areaOut}" fill="url(#${uid}OutArea)"/>
        <path d="${pathOut}" fill="none" stroke="#f43f5e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${pathIn}" fill="none" stroke="#10b981" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"/>
        ${pts.map(p => `
          <line class="erp-hover-guide" data-idx="${p.idx}" x1="${p.cx.toFixed(1)}" y1="${padT}" x2="${p.cx.toFixed(1)}" y2="${baseY}" stroke="var(--primary)" stroke-width="1.2" stroke-dasharray="3 3" opacity="0"/>
          <circle class="erp-dot-out" data-idx="${p.idx}" cx="${p.cx.toFixed(1)}" cy="${p.yOut.toFixed(1)}" r="${n > 20 ? 3 : 4.2}" fill="#f43f5e" stroke="var(--bg-secondary)" stroke-width="1.8"/>
          <circle class="erp-dot-in" data-idx="${p.idx}" cx="${p.cx.toFixed(1)}" cy="${p.yIn.toFixed(1)}" r="${n > 20 ? 3.2 : 4.5}" fill="#10b981" stroke="var(--bg-secondary)" stroke-width="1.8"/>
        `).join("")}
      `;
    }

    const xLabelsSvg = pts.map(p => {
      if (p.idx % xLabelStep !== 0 && p.idx !== n - 1) return "";
      const lbl = formatBucketLabel(p.d.bucket, granularity);
      return `<text x="${p.cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--text3)">${safeEsc(lbl)}</text>`;
    }).join("");

    const hitRectsSvg = pts.map(p =>
      `<rect class="erp-chart-hit" data-idx="${p.idx}" x="${(padL + stepX * p.idx).toFixed(1)}" y="${padT}" width="${stepX.toFixed(1)}" height="${plotH + 10}" fill="transparent" style="cursor:crosshair;"/>`
    ).join("");

    hostEl.innerHTML = `
      <svg class="erp-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cashflow and Revenue Trend Graph">
        <defs>
          <linearGradient id="${uid}InGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.96"/>
            <stop offset="100%" stop-color="#059669" stop-opacity="0.72"/>
          </linearGradient>
          <linearGradient id="${uid}OutGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fb7185" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#e11d48" stop-opacity="0.72"/>
          </linearGradient>
          <linearGradient id="${uid}InArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.24"/>
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.01"/>
          </linearGradient>
          <linearGradient id="${uid}OutArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.18"/>
            <stop offset="100%" stop-color="#f43f5e" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        ${gridSvg.join("")}
        ${visualSvg}
        ${xLabelsSvg}
        ${hitRectsSvg}
      </svg>
      <div class="erp-chart-tooltip"></div>
    `;

    const tip = hostEl.querySelector(".erp-chart-tooltip");
    const hideTip = () => {
      if (tip) tip.classList.remove("visible");
      hostEl.querySelectorAll(".erp-hover-band,.erp-hover-guide").forEach(el => el.setAttribute("opacity", "0"));
    };

    hostEl.querySelectorAll(".erp-chart-hit").forEach(hit => {
      const showIdx = (e) => {
        const idx = parseInt(hit.dataset.idx, 10);
        const item = pts[idx];
        if (!item || !tip) return;
        const d = item.d;
        hostEl.querySelectorAll(".erp-hover-band").forEach(el => el.setAttribute("opacity", el.dataset.idx === String(idx) ? "0.07" : "0"));
        hostEl.querySelectorAll(".erp-hover-guide").forEach(el => el.setAttribute("opacity", el.dataset.idx === String(idx) ? "0.7" : "0"));

        const netVal = Number(d.net || 0);
        const netCol = netVal >= 0 ? "#34d399" : "#fb7185";
        tip.innerHTML = `
          <div class="erp-chart-tooltip-title">
            <span>${safeEsc(formatBucketLabel(d.bucket, granularity))}</span>
            <span style="color:${netCol};font-weight:800;">${netVal >= 0 ? "+" : ""}${safeEsc(formatCompactINR(netVal))}</span>
          </div>
          <div class="erp-chart-tooltip-row"><span style="color:#6ee7b7;">● Sales</span><strong>${safeEsc(formatFullINR(d.sales))}</strong></div>
          ${d.services > 0 ? `<div class="erp-chart-tooltip-row"><span style="color:#93c5fd;">● Services</span><strong>${safeEsc(formatFullINR(d.services))}</strong></div>` : ""}
          ${d.returns > 0 ? `<div class="erp-chart-tooltip-row"><span style="color:#fda4af;">● Returns</span><strong>-${safeEsc(formatFullINR(d.returns))}</strong></div>` : ""}
          <div class="erp-chart-tooltip-row"><span style="color:#fbbf24;">● Purchases</span><strong>${safeEsc(formatFullINR(d.purchases))}</strong></div>
          <div class="erp-chart-tooltip-row"><span style="color:#fca5a5;">● Expenses</span><strong>${safeEsc(formatFullINR(d.expenses))}</strong></div>
          ${d.salaries > 0 ? `<div class="erp-chart-tooltip-row"><span style="color:#c4b5fd;">● Salaries</span><strong>${safeEsc(formatFullINR(d.salaries))}</strong></div>` : ""}
          <div class="erp-chart-tooltip-row" style="border-top:1px solid rgba(148,163,184,0.22);margin-top:5px;padding-top:5px;">
            <span style="color:#cbd5e1;">Net Result</span>
            <strong style="color:${netCol};">${safeEsc(formatFullINR(netVal))}</strong>
          </div>
        `;
        tip.classList.add("visible");

        const hostRect = hostEl.getBoundingClientRect();
        const pctX = (item.cx / W);
        const leftPx = pctX > 0.62
          ? Math.max(8, pctX * hostRect.width - 210)
          : Math.min(Math.max(8, hostRect.width - 210), pctX * hostRect.width + 14);
        const relY = e && typeof e.clientY === "number" && hostRect.height > 0
          ? Math.max(6, Math.min(hostRect.height - 140, e.clientY - hostRect.top - 30))
          : 12;
        tip.style.left = `${leftPx}px`;
        tip.style.top = `${relY}px`;
      };
      hit.addEventListener("mouseenter", showIdx);
      hit.addEventListener("mousemove", showIdx);
      hit.addEventListener("touchstart", showIdx, { passive: true });
    });

    const svgEl = hostEl.querySelector("svg");
    if (svgEl) svgEl.addEventListener("mouseleave", hideTip);
  }

  function renderMixDonutChart(hostEl, segments, opts = {}) {
    if (!hostEl) return;
    const valid = (segments || []).filter(s => Number(s.value || 0) > 0);
    const totalSum = valid.reduce((sum, s) => sum + Number(s.value || 0), 0);

    if (totalSum <= 0) {
      hostEl.innerHTML = `<div class="erp-chart-empty">🍩 No financial volume recorded for this filter.</div>`;
      return;
    }

    const r = 64, cx = 88, cy = 88;
    const circ = 2 * Math.PI * r;
    let offsetAcc = 0;

    // Give tiny non-zero slices at least 2.5% visual arc so all categories remain visible & hoverable while keeping percentages accurate
    const weights = valid.map(s => Number(s.value) / totalSum);
    const visualFracs = weights.map(w => Math.max(w, 0.025));
    const visualSum = visualFracs.reduce((a, b) => a + b, 0);

    const arcs = valid.map((seg, i) => {
      const segLen = (visualFracs[i] / visualSum) * circ;
      const gap = valid.length > 1 ? Math.min(3.5, segLen * 0.18) : 0;
      const dash = Math.max(1.5, segLen - gap);
      const rot = -90 + (offsetAcc / circ) * 360;
      offsetAcc += segLen;
      const realPct = ((Number(seg.value) / totalSum) * 100).toFixed(1);
      return { ...seg, dash, rot, realPct };
    });

    const centerLabel = opts.centerLabel || "Total Turnover";
    const centerVal = opts.centerValue || formatCompactINR(totalSum);
    const centerColor = opts.centerColor || "var(--text1)";

    hostEl.innerHTML = `
      <div class="erp-donut-wrap">
        <div style="position:relative;width:176px;height:176px;flex-shrink:0;">
          <svg viewBox="0 0 176 176" width="176" height="176" role="img" aria-label="Cashflow Mix Donut Chart">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-primary)" stroke-width="24"/>
            ${arcs.map((a, idx) => `
              <circle class="erp-donut-slice" data-idx="${idx}" cx="${cx}" cy="${cy}" r="${r}"
                fill="none" stroke="${safeEsc(a.color)}" stroke-width="22"
                stroke-dasharray="${a.dash.toFixed(2)} ${circ.toFixed(2)}"
                transform="rotate(${a.rot.toFixed(2)} ${cx} ${cy})"
                style="cursor:pointer;transition:stroke-width 0.16s ease, opacity 0.16s ease;"/>
            `).join("")}
          </svg>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;padding:18px;text-align:center;">
            <div id="erpDonutCtrLbl" style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:var(--text3);line-height:1.2;">${safeEsc(centerLabel)}</div>
            <div id="erpDonutCtrVal" style="font-size:16px;font-weight:800;font-family:'Outfit',sans-serif;color:${centerColor};margin-top:2px;">${safeEsc(centerVal)}</div>
            <div id="erpDonutCtrSub" style="font-size:10px;color:var(--text3);margin-top:1px;">${safeEsc(opts.centerSub || "")}</div>
          </div>
        </div>
        <div class="erp-donut-legend">
          ${arcs.map((a, idx) => `
            <div class="erp-donut-row" data-idx="${idx}">
              <div style="display:flex;align-items:center;gap:7px;min-width:0;">
                <span class="erp-legend-dot" style="background:${safeEsc(a.color)};"></span>
                <span style="font-size:12px;font-weight:600;color:var(--text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeEsc(a.label)}</span>
              </div>
              <div style="text-align:right;white-space:nowrap;">
                <span style="font-size:12px;font-weight:700;color:var(--text1);">${safeEsc(formatCompactINR(a.value))}</span>
                <span style="font-size:10.5px;color:var(--text3);margin-left:3px;">(${a.realPct}%)</span>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    const ctrLbl = hostEl.querySelector("#erpDonutCtrLbl");
    const ctrVal = hostEl.querySelector("#erpDonutCtrVal");
    const ctrSub = hostEl.querySelector("#erpDonutCtrSub");

    const focusSlice = (idx) => {
      const a = arcs[idx];
      hostEl.querySelectorAll(".erp-donut-slice").forEach((el, i) => {
        el.setAttribute("stroke-width", i === idx ? "26" : "22");
        el.style.opacity = idx >= 0 && i !== idx ? "0.45" : "1";
      });
      hostEl.querySelectorAll(".erp-donut-row").forEach((el, i) => {
        el.classList.toggle("is-active", i === idx);
      });
      if (a && ctrLbl && ctrVal && ctrSub) {
        ctrLbl.textContent = a.label;
        ctrVal.textContent = formatCompactINR(a.value);
        ctrVal.style.color = a.color;
        ctrSub.textContent = `${a.realPct}% of volume`;
      } else if (ctrLbl && ctrVal && ctrSub) {
        ctrLbl.textContent = centerLabel;
        ctrVal.textContent = centerVal;
        ctrVal.style.color = centerColor;
        ctrSub.textContent = opts.centerSub || "";
      }
    };

    hostEl.querySelectorAll(".erp-donut-slice, .erp-donut-row").forEach(el => {
      const idx = parseInt(el.dataset.idx, 10);
      el.addEventListener("mouseenter", () => focusSlice(idx));
      el.addEventListener("mouseleave", () => focusSlice(-1));
      el.addEventListener("click", () => focusSlice(idx));
    });
  }

  function renderCompanyComparisonChart(hostEl, companies) {
    if (!hostEl) return;
    const rows = Array.isArray(companies) ? companies : [];
    if (rows.length === 0) {
      hostEl.innerHTML = `<div class="erp-chart-empty">🏢 No company breakdown data found.</div>`;
      return;
    }

    const enriched = rows.map(c => {
      const sales = Number(c.sales || 0);
      const services = Number(c.services || 0);
      const returns = Number(c.returns || 0);
      const expenses = Number(c.expenses || 0);
      const inflow = Math.max(0, sales - returns + services);
      const net = inflow - expenses;
      return { name: c.name || "Branch", city: c.city || "", inflow, expenses, net, sales, services };
    }).sort((a, b) => Math.max(b.inflow, b.expenses) - Math.max(a.inflow, a.expenses));

    const maxScale = Math.max(1, ...enriched.map(r => Math.max(r.inflow, r.expenses)));

    hostEl.innerHTML = `
      <div class="erp-comp-bars">
        ${enriched.map(r => {
          const inPct = r.inflow > 0 ? Math.max(3, (r.inflow / maxScale) * 100) : 0;
          const expPct = r.expenses > 0 ? Math.max(3, (r.expenses / maxScale) * 100) : 0;
          const netColor = r.net >= 0 ? "var(--success)" : "var(--error)";
          return `
            <div class="erp-comp-row" title="${safeEsc(`${r.name}: Inflow ${formatFullINR(r.inflow)} | Expenses ${formatFullINR(r.expenses)} | Net ${formatFullINR(r.net)}`)}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div style="font-size:12.5px;font-weight:700;color:var(--text1);">${safeEsc(r.name)}</div>
                <span style="font-size:11.5px;font-weight:700;color:${netColor};">Net ${r.net >= 0 ? "+" : ""}${safeEsc(formatCompactINR(r.net))}</span>
              </div>
              <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
                <span style="font-size:10.5px;color:var(--text3);width:54px;">Revenue</span>
                <div class="erp-comp-track" style="flex:1;margin:0;"><div class="erp-comp-fill" style="width:${inPct.toFixed(1)}%;background:linear-gradient(90deg,#10b981,#34d399);"></div></div>
                <span style="font-size:11px;font-weight:700;color:var(--text2);width:68px;text-align:right;">${safeEsc(formatCompactINR(r.inflow))}</span>
              </div>
              <div style="display:flex;align-items:center;gap:8px;margin-top:4px;">
                <span style="font-size:10.5px;color:var(--text3);width:54px;">Expenses</span>
                <div class="erp-comp-track" style="flex:1;margin:0;"><div class="erp-comp-fill" style="width:${expPct.toFixed(1)}%;background:linear-gradient(90deg,#f59e0b,#f43f5e);"></div></div>
                <span style="font-size:11px;font-weight:700;color:var(--text2);width:68px;text-align:right;">${safeEsc(formatCompactINR(r.expenses))}</span>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  return {
    formatCompactINR,
    formatBucketLabel,
    renderCashflowTrendChart,
    renderMixDonutChart,
    renderCompanyComparisonChart
  };
})();

// ═══════════════ SYSTEM-WIDE WEB & IN-APP NOTIFICATION ENGINE ═══════════════
window.ErpNotifications = (function () {
  const PRIO_RANK = { critical: 1, high: 2, medium: 3, low: 4 };
  const PRIO_LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
  const PRIO_ICON = { critical: "🚨", high: "🟠", medium: "🔵", low: "⚪" };
  const MOD_LABEL = {
    security: "Security",
    superadmin: "Superadmin",
    sales: "Sales",
    inventory: "Inventory",
    services: "Services",
    hr: "HR",
    attendance: "Attendance",
    payroll: "Payroll",
    accountant: "Accounting",
    marketing: "Marketing",
    general: "General"
  };

  let started = false;
  let pollTimer = null;
  let syncDebounceTimer = null;
  let isPolling = false;
  let drawerOpen = false;
  let drawerPriority = "all";
  let drawerModule = "all";
  let drawerUnreadOnly = false;
  let drawerSort = "priority";
  let drawerItems = [];
  let drawerTotal = 0;
  let drawerPage = 1;
  let drawerLoading = false;
  let drawerSyncedFilterKey = "";
  let drawerFetchAbort = null;
  let drawerFetchSeq = 0;
  const DRAWER_PAGE_LIMIT = 200;
  let lastSeenMaxId = 0;
  let initialBaselineSet = false;
  let swRegistration = null;
  let broadcastChannel = null;
  let baseDocTitle = document.title || "Dashboard — Inspenox Business Suite";
  const listeners = new Set();

  let state = {
    summary: { unread_count: 0, critical_count: 0, high_count: 0, medium_count: 0, low_count: 0, max_id: 0 },
    items: [],
    preferences: {
      min_web_push_priority: "high",
      min_toast_priority: "high",
      web_push_enabled: true,
      sound_enabled: true,
      default_sort: "priority",
      muted_modules: [],
      muted_priorities: []
    }
  };

  function getThresholdRank(thresh) {
    const t = String(thresh || "").toLowerCase();
    if (t === "off" || t === "none") return 0;
    return PRIO_RANK[t] || 2;
  }

  function meetsThreshold(priority, threshold) {
    const maxAllowed = getThresholdRank(threshold);
    if (maxAllowed <= 0) return false;
    const rank = PRIO_RANK[String(priority || "medium").toLowerCase()] || 3;
    return rank <= maxAllowed;
  }

  function formatRelTime(dtStr) {
    if (!dtStr) return "";
    const d = new Date(dtStr);
    if (isNaN(d.getTime())) return "";
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 45) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });
  }

  function playAlertTone(priority) {
    if (!state.preferences?.sound_enabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.06, now);

      const freqs = priority === "critical" ? [880, 1174.66] : [659.25, 880];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = priority === "critical" ? "triangle" : "sine";
        osc.frequency.setValueAtTime(f, now + idx * 0.13);
        osc.connect(gain);
        osc.start(now + idx * 0.13);
        osc.stop(now + idx * 0.13 + 0.11);
      });
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 500);
    } catch (_) {}
  }

  async function getReadySwRegistration(timeoutMs = 1500) {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
    if (swRegistration && swRegistration.active) return swRegistration;
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(() => resolve(swRegistration || null), timeoutMs))
      ]);
      if (reg) swRegistration = reg;
      return (reg && reg.active) ? reg : null;
    } catch (_) {
      return null;
    }
  }

  async function registerServiceWorkerAndSync() {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
    try {
      swRegistration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      if (!navigator.serviceWorker._erpNotifMsgBound) {
        navigator.serviceWorker._erpNotifMsgBound = true;
        navigator.serviceWorker.addEventListener("message", (event) => {
          if (event.data && event.data.type === "ERP_NOTIFICATION_CLICK") {
            const d = event.data;
            navigateToNotification({
              id: d.notification_id,
              target_route: d.target_route,
              company_id: d.company_id
            });
          }
        });
      }
      await getReadySwRegistration(1500);
      if ("Notification" in window && Notification.permission === "granted" && getToken()) {
        fetch(`${API_BASE}/notifications?action=push-subscribe`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            endpoint: `web-client://${(window.currentUser?.id || "0")}-${(navigator.userAgent || "browser").slice(0, 60)}`
          })
        }).catch(() => {});
      }
      return swRegistration;
    } catch (_) {
      return null;
    }
  }

  function getDesktopNotifLockKey(itemId) {
    const uid = window.currentUser?.id || "user";
    return `erp_webnotif_shown_${uid}_${itemId}`;
  }

  function isDesktopNotifAlreadyShown(itemId) {
    if (!itemId) return false;
    try {
      return Boolean(localStorage.getItem(getDesktopNotifLockKey(itemId)));
    } catch (_) {
      return false;
    }
  }

  function markDesktopNotifShown(itemId) {
    if (!itemId) return;
    try {
      localStorage.setItem(getDesktopNotifLockKey(itemId), String(Date.now()));
    } catch (_) {}
  }

  async function showBrowserNotification(item, opts = {}) {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return { delivered: false, reason: "unsupported" };
    }
    if (Notification.permission !== "granted") {
      return { delivered: false, reason: `permission_${Notification.permission}` };
    }

    const force = Boolean(opts.force);
    if (!force) {
      if (state.preferences?.web_push_enabled === false) {
        return { delivered: false, reason: "disabled_in_prefs" };
      }
      const prioChk = String(item.priority || "medium").toLowerCase();
      if (!meetsThreshold(prioChk, state.preferences?.min_web_push_priority || "high")) {
        return { delivered: false, reason: "below_threshold" };
      }
      if (!opts.skipLocalLock && item.id && isDesktopNotifAlreadyShown(item.id)) {
        return { delivered: false, reason: "already_shown" };
      }
    }

    const prio = String(item.priority || "medium").toLowerCase();
    const origin = (window.location && window.location.origin) ? window.location.origin : "";
    const title = `${item.icon || PRIO_ICON[prio] || "🔔"} [${PRIO_LABEL[prio] || "Notice"}] ${item.title || "Inspenox Business Suite"}`;
    const tagVal = opts.skipLocalLock || !item.id
      ? `erp-notif-instant-${Date.now()}`
      : `erp-notif-${item.id}`;

    const windowOptions = {
      body: item.message || "",
      icon: `${origin}/assets/favicon-192x192.png`,
      tag: tagVal,
      renotify: true,
      silent: false,
      requireInteraction: prio === "critical"
    };

    const swOptions = {
      ...windowOptions,
      badge: `${origin}/assets/favicon-48x48.png`,
      data: {
        notification_id: item.id || null,
        target_route: item.target_route || "gen_notifications",
        company_id: item.company_id || null
      }
    };

    const tryWindowNotif = () => new Promise((resolve) => {
      try {
        const n = new Notification(title, windowOptions);
        let settled = false;
        const done = (ok, errReason = null) => {
          if (settled) return;
          settled = true;
          resolve(ok ? { delivered: true, method: "window" } : { delivered: false, reason: errReason || "window_error" });
        };
        n.onerror = () => done(false, "window_onerror");
        n.onshow = () => done(true);
        n.onclick = () => {
          try { window.focus(); } catch (_) {}
          n.close();
          if (item.target_route || item.id) navigateToNotification(item);
        };
        // Chrome/Edge on Windows may not fire onshow synchronously; treat non-errored handle as delivered
        setTimeout(() => done(true), 120);
      } catch (err) {
        resolve({ delivered: false, reason: err?.message || "window_ctor_failed" });
      }
    });

    const trySwNotif = async () => {
      try {
        const readyReg = await getReadySwRegistration(1500);
        if (readyReg && typeof readyReg.showNotification === "function") {
          await readyReg.showNotification(title, swOptions);
          return { delivered: true, method: "service_worker" };
        }
      } catch (err) {
        return { delivered: false, reason: err?.message || "sw_failed" };
      }
      return { delivered: false, reason: "no_active_sw" };
    };

    let result;
    if (document.visibilityState === "hidden") {
      result = await trySwNotif();
      if (!result.delivered) result = await tryWindowNotif();
    } else {
      result = await tryWindowNotif();
      if (!result.delivered) result = await trySwNotif();
    }

    if (result.delivered && !opts.skipLocalLock && item.id) {
      markDesktopNotifShown(item.id);
    }
    return result;
  }

  async function replayRecentUnreadDesktopAlerts(maxCount = 2) {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    if (state.preferences?.web_push_enabled === false) return;
    const cutoffMs = Date.now() - 30 * 60 * 1000;
    const recentUnread = (state.items || []).filter((n) => {
      if (n.is_read) return false;
      const t = n.created_at ? new Date(n.created_at).getTime() : 0;
      if (!t || t < cutoffMs) return false;
      if (isDesktopNotifAlreadyShown(n.id)) return false;
      return meetsThreshold(n.priority, state.preferences?.min_web_push_priority || "high");
    });

    let dispatched = 0;
    for (const item of recentUnread.slice(0, maxCount)) {
      const res = await showBrowserNotification(item);
      if (res.delivered) {
        dispatched++;
        showLiveToastForItem(item);
      }
    }
    if (dispatched > 0) {
      playAlertTone(recentUnread[0]?.priority || "high");
    }
  }

  function showLiveToastForItem(item) {
    const prio = String(item.priority || "medium").toLowerCase();
    if (!meetsThreshold(prio, state.preferences?.min_toast_priority || "high")) return;
    const container = document.getElementById("toastContainer");
    if (!container) return;

    const lockKey = `erp_toast_shown_${item.id}`;
    try {
      if (sessionStorage.getItem(lockKey)) return;
      sessionStorage.setItem(lockKey, "1");
    } catch (_) {}

    const toast = document.createElement("div");
    const toastKind = prio === "critical" ? "error" : (prio === "high" ? "warning" : "info");
    toast.className = `toast toast-${toastKind} toast-notif-clickable prio-${prio}`;
    toast.style.cssText = "max-width:440px;word-break:break-word;box-shadow:0 12px 28px rgba(0,0,0,0.34);line-height:1.4;font-size:12.5px;padding:11px 14px;";
    toast.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px;">
        <strong style="font-size:12.5px;">${esc((item.icon || PRIO_ICON[prio] || "🔔") + " " + (item.title || "Notification"))}</strong>
        <span style="font-size:10px;font-weight:800;text-transform:uppercase;opacity:0.9;">${esc(PRIO_LABEL[prio] || prio)}</span>
      </div>
      <div style="font-size:11.5px;opacity:0.92;">${esc((item.message || "").slice(0, 160))}</div>
    `;
    toast.addEventListener("click", () => {
      toast.remove();
      navigateToNotification(item);
    });
    container.appendChild(toast);
    const ms = prio === "critical" ? 11000 : 6500;
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, ms);
  }

  function updateBellAndTitle() {
    const s = state.summary || {};
    const unread = parseInt(s.unread_count || 0, 10);
    const crit = parseInt(s.critical_count || 0, 10);
    const high = parseInt(s.high_count || 0, 10);

    const btn = document.getElementById("notifBellBtn");
    const badge = document.getElementById("notifUnreadBadge");
    if (btn && badge) {
      btn.classList.toggle("has-critical", crit > 0);
      btn.classList.toggle("has-high", crit === 0 && high > 0);
      if (unread > 0) {
        badge.style.display = "inline-flex";
        badge.textContent = unread > 99 ? "99+" : String(unread);
      } else {
        badge.style.display = "none";
        badge.textContent = "0";
      }
      btn.title = unread > 0
        ? `${unread} unread (${crit} critical, ${high} high)`
        : "Notifications & Alerts (All caught up)";
    }

    if (!baseDocTitle || baseDocTitle.startsWith("(")) {
      baseDocTitle = document.title.replace(/^\(\d+\+?\)\s*/, "") || "Dashboard — Inspenox Business Suite";
    }
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${baseDocTitle}` : baseDocTitle;
  }

  function ensureDrawerElement() {
    let drawer = document.getElementById("notifDrawer");
    if (drawer) return drawer;
    drawer = document.createElement("div");
    drawer.id = "notifDrawer";
    drawer.className = "notif-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-label", "System Notifications");
    document.body.appendChild(drawer);
    return drawer;
  }

  function renderDrawer() {
    const drawer = ensureDrawerElement();
    if (!drawerOpen) {
      drawer.classList.remove("open");
      const btn = document.getElementById("notifBellBtn");
      if (btn) btn.setAttribute("aria-expanded", "false");
      return;
    }

    const s = state.summary || {};
    const perm = (typeof Notification !== "undefined") ? Notification.permission : "unsupported";
    const activeFilterKey = `${drawerPriority}|${drawerModule}|${drawerUnreadOnly ? 1 : 0}|${drawerSort}`;
    const hasSyncedDrawerFeed = drawerSyncedFilterKey === activeFilterKey;
    const rawSource = hasSyncedDrawerFeed ? drawerItems : (state.items || []);
    const items = rawSource.filter((n) => {
      if (drawerUnreadOnly && n.is_read) return false;
      if (drawerPriority !== "all" && String(n.priority || "medium").toLowerCase() !== drawerPriority) return false;
      if (drawerModule !== "all" && String(n.module || "general").toLowerCase() !== drawerModule) return false;
      return true;
    });
    const hasMoreInDrawer = hasSyncedDrawerFeed && drawerTotal > drawerItems.length;

    const isSuper = (typeof window.isCurrentUserSuperadmin === "function")
      ? window.isCurrentUserSuperadmin()
      : (String(window.currentUser?.role || "").toLowerCase() === "superadmin");

    const prevListEl = drawer.querySelector("#notifDrawerList");
    const prevScrollTop = prevListEl ? prevListEl.scrollTop : 0;

    drawer.innerHTML = `
      <div class="notif-drawer-header">
        <div class="notif-drawer-title">
          <span>🔔 Notifications</span>
          ${s.unread_count > 0 ? `<span class="notif-prio-badge ${s.critical_count > 0 ? "prio-critical" : (s.high_count > 0 ? "prio-high" : "prio-medium")}">${s.unread_count} unread</span>` : `<span class="notif-prio-badge prio-low">Caught up</span>`}
        </div>
        <div class="notif-drawer-actions">
          ${s.unread_count > 0 ? `<button type="button" class="notif-icon-action" id="notifMarkAllBtn" data-no-auto-loading="true" title="Mark all visible as read">✓ Read All</button>` : ""}
          <button type="button" class="notif-icon-action" id="notifSoundBtn" data-no-auto-loading="true" title="${state.preferences?.sound_enabled ? "Mute alert sound" : "Enable alert sound"}">${state.preferences?.sound_enabled ? "🔊" : "🔇"}</button>
          <button type="button" class="notif-icon-action" id="notifCloseDrawerBtn" data-no-auto-loading="true" title="Close">✕</button>
        </div>
      </div>

      ${perm === "default" ? `
        <div class="notif-web-banner">
          <span>🖥️ <strong>Web Alerts:</strong> Enable browser popups for critical & high alerts?</span>
          <button type="button" class="btn btn-primary btn-xs" id="notifEnableWebBtn" data-no-auto-loading="true" style="padding:4px 10px;font-size:11px;white-space:nowrap;">Enable</button>
        </div>
      ` : (perm === "denied" ? `
        <div class="notif-web-banner" style="background:rgba(239,68,68,0.08);border-color:rgba(239,68,68,0.25);">
          <span>🔕 Browser notifications are blocked in site settings.</span>
          <button type="button" class="btn btn-danger btn-xs" id="notifDrawerFixDeniedBtn" data-no-auto-loading="true" style="padding:4px 9px;font-size:11px;white-space:nowrap;">Unblock Guide</button>
        </div>
      ` : "")}

      <div class="notif-prio-bar">
        <button type="button" class="notif-prio-chip ${drawerPriority === "all" ? "active" : ""}" data-prio="all">All (${s.unread_count || 0})</button>
        <button type="button" class="notif-prio-chip prio-critical ${drawerPriority === "critical" ? "active" : ""}" data-prio="critical">🚨 Critical (${s.critical_count || 0})</button>
        <button type="button" class="notif-prio-chip prio-high ${drawerPriority === "high" ? "active" : ""}" data-prio="high">🟠 High (${s.high_count || 0})</button>
        <button type="button" class="notif-prio-chip ${drawerPriority === "medium" ? "active" : ""}" data-prio="medium">🔵 Medium (${s.medium_count || 0})</button>
        <button type="button" class="notif-prio-chip ${drawerPriority === "low" ? "active" : ""}" data-prio="low">⚪ Low (${s.low_count || 0})</button>
      </div>

      <div class="notif-drawer-subbar">
        <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
          <input type="checkbox" id="notifUnreadOnlyChk" ${drawerUnreadOnly ? "checked" : ""}> Unread only
        </label>
        <div style="display:flex;align-items:center;gap:6px;">
          <select id="notifDrawerModSel" style="font-size:11px;padding:2px 6px;border-radius:6px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text1);">
            <option value="all" ${drawerModule === "all" ? "selected" : ""}>All Modules</option>
            ${Object.entries(MOD_LABEL).map(([k, lbl]) => `<option value="${k}" ${drawerModule === k ? "selected" : ""}>${esc(lbl)}</option>`).join("")}
          </select>
          <button type="button" class="notif-icon-action" id="notifSortToggleBtn" data-no-auto-loading="true" title="Toggle sort order">${drawerSort === "priority" ? "⬇ Important First" : "🕒 Latest"}</button>
        </div>
      </div>

      <div class="notif-drawer-list" id="notifDrawerList">
        ${(drawerLoading && items.length === 0) ? `
          <div style="text-align:center;padding:34px 16px;color:var(--text3);">
            <div class="spinner" style="margin-bottom:8px;"></div>
            <div style="font-weight:700;font-size:13px;color:var(--text2);">Loading notifications...</div>
          </div>
        ` : (items.length === 0 ? `
          <div style="text-align:center;padding:34px 16px;color:var(--text3);">
            <div style="font-size:28px;margin-bottom:6px;">🔕</div>
            <div style="font-weight:700;font-size:13px;color:var(--text2);">No notifications here</div>
            <div style="font-size:11.5px;margin-top:3px;">Try clearing filters or check again shortly.</div>
          </div>
        ` : `${items.map((n) => {
          const prio = String(n.priority || "medium").toLowerCase();
          const mod = String(n.module || "general").toLowerCase();
          return `
            <div class="notif-item prio-${esc(prio)} ${n.is_read ? "" : "unread"}" data-notif-id="${n.id}">
              <div class="notif-item-top">
                <div class="notif-item-title">
                  ${!n.is_read ? `<span class="notif-unread-dot" title="Unread"></span>` : ""}
                  <span>${esc((n.icon || PRIO_ICON[prio] || "🔔") + " " + (n.title || "Notification"))}</span>
                </div>
                <div class="notif-item-btns">
                  ${!n.is_read ? `<button type="button" class="notif-mini-btn notif-btn-read" data-id="${n.id}" data-no-auto-loading="true" title="Mark Read">✓</button>` : ""}
                  <button type="button" class="notif-mini-btn notif-btn-dismiss" data-id="${n.id}" data-no-auto-loading="true" title="Dismiss">✕</button>
                </div>
              </div>
              <div class="notif-item-msg">${esc(n.message || "")}</div>
              <div class="notif-item-meta">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  <span class="notif-prio-badge prio-${esc(prio)}">${esc(PRIO_LABEL[prio] || prio)}</span>
                  <span class="notif-mod-tag">${esc(MOD_LABEL[mod] || mod)}</span>
                  ${n.company_name && isSuper ? `<span class="notif-mod-tag">${esc(n.company_name)}</span>` : ""}
                </div>
                <span>${esc(formatRelTime(n.created_at))}</span>
              </div>
            </div>
          `;
        }).join("")}${hasMoreInDrawer ? `
          <div style="padding:8px 4px 2px;text-align:center;">
            <button type="button" class="notif-icon-action" id="notifDrawerLoadMoreBtn" data-no-auto-loading="true" style="width:100%;padding:7px 12px;font-weight:700;" ${drawerLoading ? "disabled" : ""}>
              ${drawerLoading ? "Loading more..." : `Load More (${drawerItems.length} of ${drawerTotal}) ↓`}
            </button>
          </div>
        ` : ""}`)}
      </div>

      <div class="notif-drawer-footer">
        <button type="button" class="btn btn-primary btn-xs" id="notifOpenCenterBtn" data-no-auto-loading="true" style="padding:6px 12px;font-size:11.5px;">
          ${isSuper ? "📋 View All &amp; Preferences →" : "📋 View All Notifications →"}
        </button>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${(isSuper && perm === "granted") ? `<button type="button" class="notif-icon-action" id="notifDrawerTestDesktopBtn" data-no-auto-loading="true" title="Send a Windows / Desktop popup check">🖥️ Test Popup</button>` : ""}
          ${isSuper ? `<button type="button" class="notif-icon-action" id="notifQuickBroadcastBtn" data-no-auto-loading="true">📣 Broadcast</button>` : ""}
          <button type="button" class="notif-icon-action" id="notifClearReadBtn" data-no-auto-loading="true">🧹 Clear Read</button>
        </div>
      </div>
    `;

    drawer.classList.add("open");
    const newListEl = drawer.querySelector("#notifDrawerList");
    if (newListEl && prevScrollTop > 0 && hasSyncedDrawerFeed) {
      newListEl.scrollTop = prevScrollTop;
    }
    const btn = document.getElementById("notifBellBtn");
    if (btn) btn.setAttribute("aria-expanded", "true");

    drawer.querySelector("#notifCloseDrawerBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDrawer(false);
    });

    drawer.querySelector("#notifMarkAllBtn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      await markAllRead({
        priority: drawerPriority !== "all" ? drawerPriority : undefined,
        module: drawerModule !== "all" ? drawerModule : undefined
      });
    });

    drawer.querySelector("#notifClearReadBtn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      await clearRead();
    });

    drawer.querySelector("#notifSoundBtn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      const nextSound = !state.preferences?.sound_enabled;
      state.preferences.sound_enabled = nextSound;
      renderDrawer();
      await savePreferences({ ...state.preferences, sound_enabled: nextSound });
    });

    drawer.querySelector("#notifEnableWebBtn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      await requestBrowserPermission({ sendTestConfirmation: true });
      renderDrawer();
    });

    drawer.querySelector("#notifDrawerTestDesktopBtn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      await testDesktopNotification();
    });

    drawer.querySelector("#notifDrawerFixDeniedBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDrawer(false);
      showPermissionPromptModal(true);
    });

    drawer.querySelector("#notifOpenCenterBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDrawer(false);
      if (typeof switchTab === "function") switchTab("gen_notifications");
    });

    drawer.querySelector("#notifQuickBroadcastBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDrawer(false);
      window._openNotifSubtab = "broadcast";
      if (typeof switchTab === "function") switchTab("gen_notifications");
    });

    drawer.querySelectorAll(".notif-prio-chip").forEach((chip) => {
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        drawerPriority = chip.dataset.prio || "all";
        fetchDrawerNotifications(1, false);
      });
    });

    drawer.querySelector("#notifUnreadOnlyChk")?.addEventListener("change", (e) => {
      drawerUnreadOnly = Boolean(e.target.checked);
      fetchDrawerNotifications(1, false);
    });

    drawer.querySelector("#notifDrawerModSel")?.addEventListener("change", (e) => {
      drawerModule = e.target.value || "all";
      fetchDrawerNotifications(1, false);
    });

    drawer.querySelector("#notifSortToggleBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      drawerSort = drawerSort === "priority" ? "latest" : "priority";
      fetchDrawerNotifications(1, false);
    });

    drawer.querySelector("#notifDrawerLoadMoreBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      fetchDrawerNotifications(drawerPage + 1, true);
    });

    drawer.querySelectorAll(".notif-btn-read").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        await markRead(parseInt(b.dataset.id, 10));
      });
    });

    drawer.querySelectorAll(".notif-btn-dismiss").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        await dismiss(parseInt(b.dataset.id, 10));
      });
    });

    drawer.querySelectorAll(".notif-item").forEach((card) => {
      card.addEventListener("click", () => {
        const nid = parseInt(card.dataset.notifId, 10);
        const found = drawerItems.find((x) => x.id === nid) || (state.items || []).find((x) => x.id === nid);
        if (found) navigateToNotification(found);
      });
    });
  }

  async function fetchDrawerNotifications(page = 1, append = false, opts = {}) {
    if (!getToken()) return;
    if (drawerFetchAbort) {
      try { drawerFetchAbort.abort(); } catch (_) {}
    }
    drawerFetchAbort = new AbortController();
    const mySeq = ++drawerFetchSeq;
    const filterKey = `${drawerPriority}|${drawerModule}|${drawerUnreadOnly ? 1 : 0}|${drawerSort}`;
    const isBackgroundRefresh = Boolean(opts.background) && !append && drawerSyncedFilterKey === filterKey;

    if (!append && !isBackgroundRefresh) {
      drawerSyncedFilterKey = "";
      drawerItems = [];
      drawerTotal = 0;
      drawerPage = 1;
    }
    drawerLoading = !isBackgroundRefresh;
    if (drawerOpen && !isBackgroundRefresh) renderDrawer();

    try {
      const requestLimit = isBackgroundRefresh
        ? Math.min(500, Math.max(DRAWER_PAGE_LIMIT, drawerPage * DRAWER_PAGE_LIMIT))
        : DRAWER_PAGE_LIMIT;
      const qs = new URLSearchParams({
        action: "list",
        page: String(page),
        limit: String(requestLimit),
        priority: drawerPriority,
        module: drawerModule,
        status: drawerUnreadOnly ? "unread" : "all",
        sort: drawerSort
      });
      if (isBackgroundRefresh) qs.set("bg_sync", "1");
      const res = await fetch(`${API_BASE}/notifications?${qs.toString()}`, {
        headers: authHeaders(),
        signal: drawerFetchAbort.signal
      });
      if (!res || !res.ok) return;
      const data = await res.json();
      if (!data.success || mySeq !== drawerFetchSeq) return;

      if (data.summary) state.summary = { ...state.summary, ...data.summary };
      const rows = Array.isArray(data.notifications) ? data.notifications : [];
      drawerTotal = data.pagination?.total ?? rows.length;
      drawerPage = isBackgroundRefresh ? Math.max(1, Math.ceil(rows.length / DRAWER_PAGE_LIMIT)) : page;
      drawerSyncedFilterKey = filterKey;

      if (append) {
        const seenIds = new Set(drawerItems.map((x) => x.id));
        rows.forEach((r) => {
          if (!seenIds.has(r.id)) {
            seenIds.add(r.id);
            drawerItems.push(r);
          }
        });
      } else {
        drawerItems = rows;
      }

      updateBellAndTitle();
      notifySubscribers();
    } catch (err) {
      if (err && err.name === "AbortError") return;
    } finally {
      if (mySeq === drawerFetchSeq) {
        drawerLoading = false;
        if (drawerOpen) renderDrawer();
      }
    }
  }

  function toggleDrawer(forceOpen = null) {
    drawerOpen = forceOpen === null ? !drawerOpen : Boolean(forceOpen);
    renderDrawer();
    if (drawerOpen) {
      fetchDrawerNotifications(1, false);
    }
  }

  async function navigateToNotification(item) {
    if (!item) return;
    if (item.id && !item.is_read) {
      markRead(item.id).catch(() => {});
    }
    toggleDrawer(false);

    // For superadmin viewing a company-specific notification, sync company switcher cleanly when needed
    const u = window.currentUser;
    if (u && u.role === "superadmin" && item.company_id) {
      const sel = document.getElementById("companySelect");
      if (sel && String(window.selectedCompanyId || "all") !== "all" && String(window.selectedCompanyId) !== String(item.company_id)) {
        window.selectedCompanyId = String(item.company_id);
        sel.value = String(item.company_id);
        try { localStorage.setItem("selectedCompanyId", String(item.company_id)); } catch (_) {}
      }
    }

    if (item.target_subtab) {
      window._openNotifSubtab = item.target_subtab;
    }

    const route = String(item.target_route || "gen_notifications").replace(/^#/, "");
    if (typeof window.hasMenuAccess === "function" && window.hasMenuAccess(route)) {
      switchTab(route);
    } else if (typeof switchTab === "function") {
      switchTab("gen_notifications");
    }
  }

  function removePermissionPromptUI() {
    document.getElementById("erpNotifPermModal")?.remove();
    document.getElementById("erpNotifPermTopBar")?.remove();
  }

  function syncPermissionTopBanner() {
    const existing = document.getElementById("erpNotifPermTopBar");
    if (typeof Notification === "undefined" || Notification.permission === "granted") {
      if (existing) existing.remove();
      return;
    }
    const mainEl = document.getElementById("mainContent");
    const contentEl = document.getElementById("contentArea");
    if (!mainEl || !contentEl) return;

    const perm = Notification.permission;
    const isDenied = perm === "denied";
    const bar = existing || document.createElement("div");
    bar.id = "erpNotifPermTopBar";
    bar.className = `erp-notif-perm-topbar${isDenied ? " is-denied" : ""}`;
    bar.innerHTML = isDenied
      ? `
        <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:220px;">
          <span>🔕</span>
          <span><strong>Desktop Notifications Blocked:</strong> Click the lock/tune icon beside <code>${esc(location.host)}</code>, set <strong>Notifications → Allow</strong>, then click Re-check.</span>
        </div>
        <button type="button" class="btn btn-danger btn-xs" id="erpTopBarFixNotifBtn" data-no-auto-loading="true" style="white-space:nowrap;font-weight:700;">🔄 Unblock Guide / Re-check</button>
      `
      : `
        <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:220px;">
          <span>🔔</span>
          <span><strong>Enable Desktop Notifications:</strong> Allow browser &amp; Windows alerts so urgent ERP notices appear on your screen immediately.</span>
        </div>
        <button type="button" class="btn btn-primary btn-xs" id="erpTopBarAllowNotifBtn" data-no-auto-loading="true" style="white-space:nowrap;font-weight:700;">🔔 Allow Notifications</button>
      `;

    if (!existing) {
      mainEl.insertBefore(bar, contentEl);
    }

    bar.querySelector("#erpTopBarAllowNotifBtn")?.addEventListener("click", async () => {
      await requestBrowserPermission({ sendTestConfirmation: true });
    });
    bar.querySelector("#erpTopBarFixNotifBtn")?.addEventListener("click", () => {
      showPermissionPromptModal(true);
    });
  }

  function showPermissionPromptModal(forceOpen = false) {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "granted") {
      removePermissionPromptUI();
      return;
    }
    syncPermissionTopBanner();

    if (!forceOpen && sessionStorage.getItem("erp_notif_perm_prompted") === "1") {
      return;
    }
    if (document.getElementById("erpNotifPermModal")) return;

    const perm = Notification.permission;
    const isDenied = perm === "denied";
    const u = window.currentUser || {};
    const displayName = u.full_name || u.username || "Team Member";

    const backdrop = document.createElement("div");
    backdrop.id = "erpNotifPermModal";
    backdrop.className = "erp-notif-perm-modal-backdrop";
    backdrop.innerHTML = `
      <div class="erp-notif-perm-modal-card" role="dialog" aria-modal="true" aria-labelledby="erpPermModalTitle">
        <div style="background:${isDenied ? "linear-gradient(135deg,#991b1b,#dc2626)" : "linear-gradient(135deg,#312e81,#4f46e5)"};color:#fff;padding:18px 22px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.9px;text-transform:uppercase;opacity:0.85;">System Alert Setup • ${esc(displayName)}</div>
          <h3 id="erpPermModalTitle" style="margin:5px 0 0;font-size:18px;font-weight:800;color:#fff;">
            ${isDenied ? "🔕 Desktop Notifications Are Blocked" : "🔔 Allow Desktop & Windows Notifications"}
          </h3>
        </div>
        <div style="padding:20px 22px;">
          ${isDenied ? `
            <p style="margin:0 0 12px;font-size:13px;color:var(--text2);line-height:1.55;">
              Your browser has currently blocked notifications for <strong>${esc(location.host)}</strong>. To receive Windows &amp; browser desktop alerts automatically after login:
            </p>
            <ol style="margin:0 0 14px;padding-left:18px;font-size:12.5px;color:var(--text1);line-height:1.65;">
              <li>Click the <strong>Tune / Lock icon</strong> to the left of the address bar.</li>
              <li>Turn <strong>Notifications</strong> ON (<strong>Allow</strong>).</li>
              <li>Click <strong>Re-check &amp; Test Desktop Alert</strong> below.</li>
            </ol>
            <div style="padding:9px 12px;border-radius:8px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);font-size:11.5px;color:var(--text2);margin-bottom:16px;">
              💡 On Windows 11, also verify <strong>Settings → System → Notifications</strong> has Chrome/Edge enabled and <strong>Do Not Disturb</strong> is off.
            </div>
          ` : `
            <p style="margin:0 0 12px;font-size:13.5px;color:var(--text2);line-height:1.55;">
              Please allow desktop notifications so critical security alerts, invoice edits, stockouts, leave approvals, and announcements appear immediately on your screen — even when this tab is minimized.
            </p>
            <div style="padding:10px 12px;border-radius:8px;background:var(--bg-secondary);border:1px solid var(--border);font-size:12px;color:var(--text2);line-height:1.5;margin-bottom:16px;">
              ✅ Click <strong>Allow Notifications</strong> below, then select <strong>Allow</strong> in your browser popup at the top-left of the window.
            </div>
          `}
          <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="erpModalLaterNotifBtn" data-no-auto-loading="true">Ask Again Next Login</button>
            ${isDenied
              ? `<button type="button" class="btn btn-primary btn-sm" id="erpModalRecheckNotifBtn" data-no-auto-loading="true" style="font-weight:700;">🔄 Re-check &amp; Test Desktop Alert</button>`
              : `<button type="button" class="btn btn-primary btn-sm" id="erpModalAllowNotifBtn" data-no-auto-loading="true" style="font-weight:700;">🔔 Allow Notifications</button>`}
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    backdrop.querySelector("#erpModalAllowNotifBtn")?.addEventListener("click", async () => {
      const permRes = await requestBrowserPermission({ sendTestConfirmation: true });
      if (permRes === "granted") {
        backdrop.remove();
      } else if (permRes === "denied") {
        backdrop.remove();
        showPermissionPromptModal(true);
      }
    });

    backdrop.querySelector("#erpModalRecheckNotifBtn")?.addEventListener("click", async () => {
      if (Notification.permission === "granted") {
        backdrop.remove();
        syncPermissionTopBanner();
        await registerServiceWorkerAndSync();
        await testDesktopNotification();
        await replayRecentUnreadDesktopAlerts(2);
      } else if (Notification.permission === "default") {
        const permRes = await requestBrowserPermission({ sendTestConfirmation: true });
        if (permRes === "granted") backdrop.remove();
      } else {
        showToast("Still blocked in browser site settings. Click the tune/lock icon left of the URL bar and set Notifications to Allow.", "warning");
      }
    });

    backdrop.querySelector("#erpModalLaterNotifBtn")?.addEventListener("click", () => {
      try { sessionStorage.setItem("erp_notif_perm_prompted", "1"); } catch (_) {}
      backdrop.remove();
      syncPermissionTopBanner();
    });
  }

  async function requestBrowserPermission(opts = {}) {
    if (typeof Notification === "undefined") {
      showToast("This browser does not support Web Notifications.", "error");
      return "unsupported";
    }
    try {
      const perm = await Notification.requestPermission();
      syncPermissionTopBanner();
      if (perm === "granted") {
        removePermissionPromptUI();
        try { sessionStorage.removeItem("erp_notif_perm_prompted"); } catch (_) {}
        await registerServiceWorkerAndSync();
        showToast("Desktop Web Notifications enabled!", "success");
        if (opts.sendTestConfirmation !== false) {
          await showBrowserNotification({
            id: `welcome-${Date.now()}`,
            priority: "high",
            icon: "✅",
            title: "Desktop Notifications Enabled",
            message: "Manageetha ERP desktop notifications are active on this device.",
            target_route: "gen_notifications"
          }, { force: true, skipLocalLock: true });
        }
        await replayRecentUnreadDesktopAlerts(2);
        renderDrawer();
        notifySubscribers();
      } else if (perm === "denied") {
        showToast("Browser Web Notifications were blocked. Re-enable them in site permissions.", "warning");
        renderDrawer();
        notifySubscribers();
      }
      return perm;
    } catch (err) {
      showToast("Could not request notification permission: " + err.message, "error");
      return "default";
    }
  }

  async function testDesktopNotification() {
    if (typeof Notification === "undefined") {
      showToast("Desktop notifications are not supported in this browser.", "error");
      return false;
    }
    if (Notification.permission === "default") {
      const perm = await requestBrowserPermission({ sendTestConfirmation: true });
      return perm === "granted";
    }
    if (Notification.permission === "denied") {
      showPermissionPromptModal(true);
      return false;
    }
    const res = await showBrowserNotification({
      id: `desktop-test-${Date.now()}`,
      priority: "high",
      icon: "🖥️",
      title: "Windows & Desktop Alert Check",
      message: "If you see this popup banner on your desktop, Windows/Browser alerts are working properly!",
      target_route: "gen_notifications"
    }, { force: true, skipLocalLock: true });

    if (res.delivered) {
      playAlertTone("high");
      showToast("Desktop popup dispatched! If hidden, check Windows Settings → Notifications → Chrome/Edge & Focus Assist (Do Not Disturb).", "success");
      return true;
    }
    showToast("Desktop alert failed (" + (res.reason || "unknown") + "). Check browser/Windows notification settings.", "warning");
    return false;
  }

  function notifySubscribers() {
    listeners.forEach((fn) => {
      try { fn(state); } catch (_) {}
    });
  }

  function notifyOtherTabs(evtType, extra = null) {
    try {
      const payload = { type: evtType, ts: Date.now(), ...(extra || {}) };
      if (broadcastChannel) broadcastChannel.postMessage(payload);
      else localStorage.setItem("erp_notif_sync_ping", `${evtType}:${Date.now()}`);
    } catch (_) {}
  }

  function readSharedPollCache(uid, maxAgeMs) {
    try {
      const raw = localStorage.getItem(SHARED_NOTIF_POLL_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.data) return null;
      if (String(parsed.uid || "") !== String(uid || "") || parsed.sort !== drawerSort) return null;
      if ((Date.now() - Number(parsed.ts || 0)) > maxAgeMs) return null;
      return parsed.data;
    } catch (_) {
      return null;
    }
  }

  function writeSharedPollCache(uid, data) {
    try {
      const payload = { ts: Date.now(), uid: String(uid || ""), sort: drawerSort, data };
      localStorage.setItem(SHARED_NOTIF_POLL_KEY, JSON.stringify(payload));
      if (broadcastChannel) broadcastChannel.postMessage({ type: "poll_data", ...payload });
    } catch (_) {}
  }

  async function applyPollPayload(data, { fromCache = false } = {}) {
    if (!data || !data.success) return;
    const prevMax = lastSeenMaxId;
    const prevUnread = Number(state.summary?.unread_count || 0);
    const prevTotalActive = Number(state.summary?.total_active || 0);
    state.summary = data.summary || state.summary;
    state.items = Array.isArray(data.notifications) ? data.notifications : state.items;
    if (data.preferences) {
      state.preferences = { ...state.preferences, ...data.preferences };
      if (!drawerSort && data.preferences.default_sort) drawerSort = data.preferences.default_sort;
    }

    const nextMax = parseInt(data.summary?.max_id || 0, 10) || prevMax;
    if (nextMax > lastSeenMaxId) lastSeenMaxId = nextMax;

    if (!fromCache) {
      if (initialBaselineSet && Array.isArray(data.new_items) && data.new_items.length > 0) {
        let highestPrioRank = 99;
        let topPriority = "low";
        for (const item of data.new_items) {
          const rank = PRIO_RANK[String(item.priority || "medium").toLowerCase()] || 3;
          if (rank < highestPrioRank) {
            highestPrioRank = rank;
            topPriority = String(item.priority || "medium").toLowerCase();
          }
          showLiveToastForItem(item);
          await showBrowserNotification(item);
        }
        if (highestPrioRank <= 2) {
          playAlertTone(topPriority);
        }
      } else if (!initialBaselineSet) {
        replayRecentUnreadDesktopAlerts(2).catch(() => {});
      }
    }
    initialBaselineSet = true;

    updateBellAndTitle();
    const curUnread = Number(state.summary?.unread_count || 0);
    const curTotalActive = Number(state.summary?.total_active || 0);
    const summaryChanged = curUnread !== prevUnread || curTotalActive !== prevTotalActive || nextMax !== prevMax;
    if (drawerOpen && summaryChanged) {
      fetchDrawerNotifications(1, false, { background: true });
    }
    notifySubscribers();
  }

  async function pollNow(includeDigest = false, force = false) {
    if (isPolling || !getToken()) return;
    const uid = window.currentUser?.id || getUser()?.id || "";
    const isHidden = typeof document !== "undefined" && document.visibilityState === "hidden";

    if (!force && !includeDigest) {
      const fresh = readSharedPollCache(uid, isHidden ? 150000 : 35000);
      if (fresh) {
        await applyPollPayload(fresh, { fromCache: true });
        return;
      }
      // If another open tab already acquired the poll lock within 8s, let it populate shared cache
      try {
        const lockTs = parseInt(localStorage.getItem(SHARED_NOTIF_LOCK_KEY) || "0", 10) || 0;
        if (lockTs && (Date.now() - lockTs) < 8000) return;
      } catch (_) {}
    }

    isPolling = true;
    try { localStorage.setItem(SHARED_NOTIF_LOCK_KEY, String(Date.now())); } catch (_) {}
    try {
      const qs = new URLSearchParams({
        action: "poll",
        since_id: String(lastSeenMaxId || 0),
        sort: drawerSort,
        limit: "25"
      });
      if (includeDigest) qs.set("include_digest", "1");

      // Piggyback session heartbeat onto the active poll when overdue (eliminates separate /api/auth?action=heartbeat calls)
      const shouldPulseHeartbeat = !isHidden && isSharedHeartbeatDue(110000);
      if (shouldPulseHeartbeat) {
        qs.set("heartbeat", "1");
        recordSharedHeartbeat();
      }

      const res = await fetch(`${API_BASE}/notifications?${qs.toString()}`, { headers: authHeaders() });
      if (!res || !res.ok) return;
      const data = await res.json();
      if (!data.success) return;

      writeSharedPollCache(uid, data);
      await applyPollPayload(data, { fromCache: false });
    } catch (_) {
    } finally {
      isPolling = false;
      try { localStorage.removeItem(SHARED_NOTIF_LOCK_KEY); } catch (_) {}
    }
  }

  function syncSoon() {
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      pollNow(false, true);
    }, 380);
  }

  async function markRead(idOrIds) {
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    state.items = (state.items || []).map((n) => (ids.includes(n.id) ? { ...n, is_read: true } : n));
    drawerItems = (drawerItems || []).map((n) => (ids.includes(n.id) ? { ...n, is_read: true } : n));
    renderDrawer();
    await fetch(`${API_BASE}/notifications?action=mark-read`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ ids })
    }).catch(() => {});
    await pollNow(false, true);
  }

  async function markAllRead(filters = {}) {
    await fetch(`${API_BASE}/notifications?action=mark-all-read`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(filters)
    }).catch(() => {});
    await pollNow(false, true);
  }

  async function dismiss(idOrIds) {
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    state.items = (state.items || []).filter((n) => !ids.includes(n.id));
    drawerItems = (drawerItems || []).filter((n) => !ids.includes(n.id));
    renderDrawer();
    await fetch(`${API_BASE}/notifications?action=dismiss`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ ids })
    }).catch(() => {});
    await pollNow(false, true);
  }

  async function clearRead() {
    await fetch(`${API_BASE}/notifications?action=clear-read`, {
      method: "POST",
      headers: authHeaders()
    }).catch(() => {});
    await pollNow(false, true);
  }

  async function savePreferences(prefs) {
    const res = await fetch(`${API_BASE}/notifications?action=save-preferences`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(prefs || {})
    });
    const data = await res.json();
    if (data.success && data.preferences) {
      state.preferences = { ...state.preferences, ...data.preferences };
      drawerSort = state.preferences.default_sort || "priority";
      notifyOtherTabs("prefs_changed", { preferences: state.preferences });
      notifySubscribers();
    }
    return data;
  }

  function scheduleAdaptivePoll() {
    if (pollTimer) clearInterval(pollTimer);
    const intervalMs = document.visibilityState === "hidden" ? 180000 : 45000;
    pollTimer = setInterval(() => {
      if (getToken()) pollNow(false, false);
    }, intervalMs);
  }

  function start() {
    if (started) {
      pollNow(false);
      return;
    }
    started = true;

    const bellBtn = document.getElementById("notifBellBtn");
    if (bellBtn && !bellBtn.dataset.notifAttached) {
      bellBtn.dataset.notifAttached = "true";
      bellBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleDrawer();
      });
    }

    document.addEventListener("click", (e) => {
      if (!drawerOpen) return;
      const drawer = document.getElementById("notifDrawer");
      const wrap = document.getElementById("notifBellWrap");
      if (drawer && !drawer.contains(e.target) && wrap && !wrap.contains(e.target)) {
        toggleDrawer(false);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawerOpen) toggleDrawer(false);
    });

    document.addEventListener("visibilitychange", () => {
      scheduleAdaptivePoll();
      if (document.visibilityState === "visible" && getToken()) {
        const uid = window.currentUser?.id || getUser()?.id || "";
        const fresh = readSharedPollCache(uid, 20000);
        if (fresh) {
          applyPollPayload(fresh, { fromCache: true });
        } else {
          pollNow(false, false);
        }
      }
    });

    if (typeof BroadcastChannel !== "undefined") {
      try {
        broadcastChannel = new BroadcastChannel("erp_notifications_sync");
        broadcastChannel.onmessage = (ev) => {
          const msg = ev?.data;
          if (!msg) return;
          if (msg.type === "poll_data" && msg.data) {
            const uid = window.currentUser?.id || getUser()?.id || "";
            if (String(msg.uid || "") === String(uid || "") && msg.sort === drawerSort) {
              applyPollPayload(msg.data, { fromCache: true });
            }
          } else if (msg.type === "prefs_changed" && msg.preferences) {
            state.preferences = { ...state.preferences, ...msg.preferences };
            drawerSort = state.preferences.default_sort || "priority";
            notifySubscribers();
          } else if (msg.type === "notif_changed") {
            pollNow(false, false);
          }
        };
      } catch (_) {}
    }

    registerServiceWorkerAndSync();

    // Ask every user on login until browser notification permission is granted
    if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
      syncPermissionTopBanner();
      setTimeout(() => {
        if (getToken() && typeof Notification !== "undefined" && Notification.permission !== "granted") {
          showPermissionPromptModal(false);
        }
      }, 450);
    } else {
      removePermissionPromptUI();
    }

    let runDigest = false;
    try {
      if (!sessionStorage.getItem("erp_notif_digest_done")) {
        sessionStorage.setItem("erp_notif_digest_done", "1");
        runDigest = true;
      }
    } catch (_) {}

    pollNow(runDigest);
    scheduleAdaptivePoll();
  }

  return {
    start,
    pollNow,
    syncSoon,
    toggleDrawer,
    markRead,
    markAllRead,
    dismiss,
    clearRead,
    savePreferences,
    requestBrowserPermission,
    testDesktopNotification,
    showPermissionPromptModal,
    navigateToNotification,
    getState: () => state,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    PRIO_LABEL,
    PRIO_ICON,
    MOD_LABEL
  };
})();

initDashboard();



