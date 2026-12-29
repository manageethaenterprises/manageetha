// ═══════════════════════════════════════════════════════════════
// SYSTEM-WIDE NOTIFICATIONS CENTER MODULE — Multi-Tenant ERP
// Unified feed from Critical -> Low across all modules, Web Push
// & Priority Preferences, and Superadmin/Storeadmin Broadcasts
// ═══════════════════════════════════════════════════════════════

(function () {
  const PRIO_LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
  const PRIO_ICON = { critical: "🚨", high: "🟠", medium: "🔵", low: "⚪" };
  const MOD_OPTIONS = [
    { key: "security", label: "🔐 Security & Login Guard" },
    { key: "superadmin", label: "🛡️ Superadmin Panel" },
    { key: "sales", label: "🛒 Sales, DC & Invoices" },
    { key: "inventory", label: "📦 Inventory & Procurement" },
    { key: "services", label: "🔧 Workshop & Services" },
    { key: "hr", label: "👥 HR & Leave Management" },
    { key: "attendance", label: "📅 Attendance" },
    { key: "payroll", label: "💵 Payroll & Advances" },
    { key: "accountant", label: "📊 Accounting & Banking" },
    { key: "marketing", label: "📢 Marketing (Email / SMS)" },
    { key: "general", label: "📋 General & Work Tasks" }
  ];

  const MOD_MAP = Object.fromEntries(MOD_OPTIONS.map((m) => [m.key, m.label]));

  let notifCenterLoader = null;
  let activeSubTab = "feed";
  let notifSubUnsub = null;

  function formatNotifDateTime(dtStr) {
    if (!dtStr) return "—";
    try {
      return new Date(dtStr).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      });
    } catch (_) {
      return String(dtStr);
    }
  }

  async function renderNotificationsModule(tabKey, container) {
    if (!container) return;

    const u = window.currentUser || {};
    const roleLower = String(u.role || "").toLowerCase();
    const isSuper = (typeof window.isCurrentUserSuperadmin === "function")
      ? window.isCurrentUserSuperadmin()
      : (roleLower === "superadmin");

    if (window._openNotifSubtab && ["feed", "prefs", "broadcast"].includes(window._openNotifSubtab)) {
      activeSubTab = isSuper ? window._openNotifSubtab : "feed";
      delete window._openNotifSubtab;
    } else if (!isSuper && activeSubTab !== "feed") {
      activeSubTab = "feed";
    }

    const perm = (typeof Notification !== "undefined") ? Notification.permission : "unsupported";
    const permBadge = perm === "granted"
      ? `<span class="badge badge-success" style="font-size:11.5px;padding:4px 10px;">🖥️ Desktop Alerts: ON</span>${isSuper ? `<button type="button" class="btn btn-xs" id="notifHdrTestDesktopBtn" style="background:rgba(255,255,255,0.22);color:#fff;border:1px solid rgba(255,255,255,0.35);font-weight:700;padding:4px 10px;border-radius:999px;" data-no-auto-loading="true">🖥️ Test Popup</button>` : ""}`
      : (perm === "denied"
          ? `<button type="button" class="btn btn-xs" id="notifHdrFixDeniedBtn" style="background:#fee2e2;color:#991b1b;font-weight:700;padding:4px 10px;border-radius:999px;" data-no-auto-loading="true">🔕 Desktop Blocked (Fix Guide)</button>`
          : `<button type="button" class="btn btn-xs" id="notifHdrEnableWebBtn" style="background:#ffffff;color:#1e293b;font-weight:700;padding:4px 10px;border-radius:999px;" data-no-auto-loading="true">🔔 Allow Desktop Alerts</button>`);

    container.innerHTML = `
      <div class="card" style="padding:0;overflow:hidden;margin-bottom:20px;">
        <div style="background:linear-gradient(135deg, #312e81 0%, var(--primary) 100%);color:#fff;padding:18px 24px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <h2 style="margin:0;font-size:20px;font-weight:800;display:flex;align-items:center;gap:10px;color:#fff;">
                <span>🔔</span> System-Wide Notifications Center
              </h2>
              <div style="font-size:12.5px;opacity:0.92;margin-top:4px;">
                Live alerts prioritized from Critical to Low across Security, Sales, Inventory, Services, HR, Payroll &amp; Accounting.
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              ${permBadge}
              ${isSuper ? `
                <button type="button" class="btn btn-xs" id="notifHdrTestBtn" data-no-auto-loading="true" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.32);padding:5px 11px;border-radius:8px;font-weight:700;">
                  🔔 Send Test Alert
                </button>
              ` : ""}
            </div>
          </div>
        </div>

        ${isSuper ? `
          <div class="sub-tabs-bar" id="notifCenterSubTabs">
            <button type="button" class="sub-tab ${activeSubTab === "feed" ? "active" : ""}" data-nsub="feed">📥 Notifications Feed</button>
            <button type="button" class="sub-tab ${activeSubTab === "prefs" ? "active" : ""}" data-nsub="prefs">⚙️ Web &amp; Priority Preferences</button>
            <button type="button" class="sub-tab ${activeSubTab === "broadcast" ? "active" : ""}" data-nsub="broadcast">📣 Send Announcement</button>
          </div>
        ` : ""}

        <div class="sub-content-area" id="notifCenterContent" style="padding:20px;"></div>
      </div>
    `;

    container.querySelectorAll("#notifCenterSubTabs .sub-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSubTab = btn.dataset.nsub || "feed";
        renderNotificationsModule(tabKey, container);
      });
    });

    document.getElementById("notifHdrEnableWebBtn")?.addEventListener("click", async () => {
      if (window.ErpNotifications) {
        await window.ErpNotifications.requestBrowserPermission({ sendTestConfirmation: true });
        renderNotificationsModule(tabKey, container);
      }
    });

    document.getElementById("notifHdrFixDeniedBtn")?.addEventListener("click", () => {
      if (window.ErpNotifications && typeof window.ErpNotifications.showPermissionPromptModal === "function") {
        window.ErpNotifications.showPermissionPromptModal(true);
      }
    });

    document.getElementById("notifHdrTestDesktopBtn")?.addEventListener("click", async () => {
      if (window.ErpNotifications && typeof window.ErpNotifications.testDesktopNotification === "function") {
        await window.ErpNotifications.testDesktopNotification();
      }
    });

    document.getElementById("notifHdrTestBtn")?.addEventListener("click", async () => {
      try {
        const res = await fetch(`${API_BASE}/notifications?action=send-test`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ priority: "high" })
        });
        const data = await res.json();
        if (data.success) {
          showToast("Test notification queued cleanly!", "success");
          if (window.ErpNotifications) window.ErpNotifications.pollNow(false);
        } else {
          showToast(data.error || "Failed to send test notification", "error");
        }
      } catch (err) {
        showToast("Error: " + err.message, "error");
      }
    });

    const host = document.getElementById("notifCenterContent");
    if (activeSubTab === "prefs" && isSuper) {
      await loadPrefsSubTab(host);
    } else if (activeSubTab === "broadcast" && isSuper) {
      await loadBroadcastSubTab(host);
    } else {
      await loadFeedSubTab(host);
    }
  }

  function updateSummaryCardsUI(summary) {
    const s = summary || {};
    const map = {
      ncSumUnread: s.unread_count || 0,
      ncSumCrit: s.critical_count || 0,
      ncSumHigh: s.high_count || 0,
      ncSumMed: s.medium_count || 0,
      ncSumLow: s.low_count || 0
    };
    Object.entries(map).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    });
  }

  async function loadFeedSubTab(host) {
    if (!host) return;
    notifCenterLoader = null;

    const curState = window.ErpNotifications?.getState?.() || {};
    const initSum = curState.summary || {};

    host.innerHTML = `
      <!-- PRIORITY KPI FILTER STRIP -->
      <div class="stats-grid" style="grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;margin-bottom:18px;">
        <div class="stat-card nc-prio-card" data-prio="all" style="cursor:pointer;border:1.5px solid var(--primary);">
          <div class="stat-icon blue">🔔</div>
          <div>
            <div class="stat-value" id="ncSumUnread">${initSum.unread_count || 0}</div>
            <div class="stat-label">All Unread</div>
          </div>
        </div>
        <div class="stat-card nc-prio-card" data-prio="critical" style="cursor:pointer;border-left:4px solid #ef4444;">
          <div class="stat-icon red">🚨</div>
          <div>
            <div class="stat-value" id="ncSumCrit" style="color:#ef4444;">${initSum.critical_count || 0}</div>
            <div class="stat-label">Critical (Urgent)</div>
          </div>
        </div>
        <div class="stat-card nc-prio-card" data-prio="high" style="cursor:pointer;border-left:4px solid #f59e0b;">
          <div class="stat-icon amber">🟠</div>
          <div>
            <div class="stat-value" id="ncSumHigh" style="color:#f59e0b;">${initSum.high_count || 0}</div>
            <div class="stat-label">High Importance</div>
          </div>
        </div>
        <div class="stat-card nc-prio-card" data-prio="medium" style="cursor:pointer;border-left:4px solid #3b82f6;">
          <div class="stat-icon purple">🔵</div>
          <div>
            <div class="stat-value" id="ncSumMed">${initSum.medium_count || 0}</div>
            <div class="stat-label">Medium (Ops)</div>
          </div>
        </div>
        <div class="stat-card nc-prio-card" data-prio="low" style="cursor:pointer;border-left:4px solid #64748b;">
          <div class="stat-icon green">⚪</div>
          <div>
            <div class="stat-value" id="ncSumLow">${initSum.low_count || 0}</div>
            <div class="stat-label">Low (Info)</div>
          </div>
        </div>
      </div>

      <!-- FILTER & ACTION TOOLBAR -->
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px;padding:12px;background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;">
          <input type="text" id="ncSearchInp" class="form-input" placeholder="🔍 Search title, message, actor..." style="min-width:210px;max-width:260px;">
          <select id="ncPrioSel" class="form-select" style="width:auto;">
            <option value="all">All Priorities</option>
            <option value="critical">🚨 Critical</option>
            <option value="high">🟠 High</option>
            <option value="medium">🔵 Medium</option>
            <option value="low">⚪ Low</option>
          </select>
          <select id="ncModSel" class="form-select" style="width:auto;">
            <option value="all">All Modules</option>
            ${MOD_OPTIONS.map((m) => `<option value="${m.key}">${esc(m.label)}</option>`).join("")}
          </select>
          <select id="ncStatusSel" class="form-select" style="width:auto;">
            <option value="all">All Statuses</option>
            <option value="unread">📩 Unread Only</option>
            <option value="read">✅ Read Only</option>
          </select>
          <select id="ncSortSel" class="form-select" style="width:auto;">
            <option value="priority">Sort: Important First</option>
            <option value="latest">Sort: Latest First</option>
          </select>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="ncRefreshBtn">🔄 Refresh</button>
          <button type="button" class="btn btn-primary btn-sm" id="ncMarkAllReadBtn">✓ Mark All Read</button>
          <button type="button" class="btn btn-outline btn-sm" id="ncClearReadBtn">🧹 Clear Read</button>
        </div>
      </div>

      <!-- PAGINATED TABLE -->
      <div class="table-container">
        <table class="data-table notif-center-table">
          <thead>
            <tr>
              <th style="width:110px;">Priority</th>
              <th style="width:140px;">Module</th>
              <th>Notification Details</th>
              <th style="width:165px;">Time / Source</th>
              <th style="width:160px;">Actions</th>
            </tr>
          </thead>
          <tbody id="notifCenterTableBody">
            <tr><td colspan="5" style="text-align:center;padding:28px;"><div class="spinner"></div> Loading notifications...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px;">
        <div id="notifCenterInfo"></div>
        <div id="notifCenterPagination" class="pagination"></div>
      </div>
    `;

    notifCenterLoader = window.createServerPagedTable({
      pageSize: 10,
      tbody: "notifCenterTableBody",
      paginationContainer: "notifCenterPagination",
      infoContainer: "notifCenterInfo",
      emptyHtml: () => `
        <tr>
          <td colspan="5" style="text-align:center;padding:36px;color:var(--text3);">
            <div style="font-size:32px;margin-bottom:8px;">🔕</div>
            <div style="font-size:15px;font-weight:700;color:var(--text1);">No notifications match this filter</div>
            <p style="font-size:12.5px;margin-top:4px;">Events across Security, Sales, Inventory, Services, HR, Payroll, and Accounting appear here automatically.</p>
          </td>
        </tr>
      `,
      fetchPage: async (page, limit, signal) => {
        const qs = new URLSearchParams({
          action: "list",
          page: String(page),
          limit: String(limit),
          priority: document.getElementById("ncPrioSel")?.value || "all",
          module: document.getElementById("ncModSel")?.value || "all",
          status: document.getElementById("ncStatusSel")?.value || "all",
          sort: document.getElementById("ncSortSel")?.value || "priority"
        });
        const q = (document.getElementById("ncSearchInp")?.value || "").trim();
        if (q) qs.set("search", q);

        const res = await fetch(`${API_BASE}/notifications?${qs.toString()}`, { headers: authHeaders(), signal });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || "Failed to load notifications");
        if (data.summary) updateSummaryCardsUI(data.summary);
        return {
          items: data.notifications || [],
          total: data.pagination?.total ?? (data.notifications || []).length,
          pagination: data.pagination
        };
      },
      renderRow: (n) => {
        const prio = String(n.priority || "medium").toLowerCase();
        const mod = String(n.module || "general").toLowerCase();
        const unreadStyle = n.is_read ? "" : "background:var(--primary-glow);font-weight:600;";
        const leftBorder = prio === "critical" ? "#ef4444" : (prio === "high" ? "#f59e0b" : (prio === "medium" ? "#3b82f6" : "#64748b"));

        return `
          <tr style="border-left:4px solid ${leftBorder};${unreadStyle}">
            <td data-label="Priority">
              <span class="notif-prio-badge prio-${esc(prio)}">${esc(PRIO_ICON[prio] || "🔵")} ${esc(PRIO_LABEL[prio] || prio)}</span>
              ${!n.is_read ? `<div style="font-size:10px;color:var(--primary);font-weight:700;margin-top:4px;">● Unread</div>` : `<div style="font-size:10px;color:var(--text3);margin-top:4px;">Read</div>`}
            </td>
            <td data-label="Module">
              <span class="notif-mod-tag" style="display:inline-block;padding:3px 8px;font-size:11px;">${esc(MOD_MAP[mod] || mod)}</span>
              ${n.company_name ? `<div style="font-size:11px;color:var(--text3);margin-top:4px;">${esc(n.company_name)}</div>` : ""}
            </td>
            <td data-label="Details" class="notif-detail-cell">
              <div style="font-size:13px;font-weight:700;color:var(--text1);margin-bottom:3px;">
                ${esc((n.icon || PRIO_ICON[prio] || "🔔") + " " + (n.title || "Notification"))}
              </div>
              <div style="font-size:12px;color:var(--text2);line-height:1.45;">${esc(n.message || "")}</div>
            </td>
            <td data-label="Time / Source" style="font-size:11.5px;color:var(--text2);">
              <div>${esc(formatNotifDateTime(n.created_at))}</div>
              ${n.actor_name ? `<div style="font-size:11px;color:var(--text3);margin-top:3px;">By: <strong>${esc(n.actor_name)}</strong></div>` : ""}
            </td>
            <td data-label="Actions">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${n.target_route && n.target_route !== "gen_notifications" ? `
                  <button type="button" class="btn btn-primary btn-xs nc-open-btn" data-id="${n.id}" data-route="${esc(n.target_route)}" data-comp="${esc(n.company_id || "")}">Open →</button>
                ` : ""}
                ${!n.is_read ? `<button type="button" class="btn btn-secondary btn-xs nc-read-btn" data-id="${n.id}">✓ Read</button>` : ""}
                <button type="button" class="btn btn-outline btn-xs nc-dismiss-btn" data-id="${n.id}" title="Dismiss">✕</button>
              </div>
            </td>
          </tr>
        `;
      },
      onRender: (items) => {
        const tbody = document.getElementById("notifCenterTableBody");
        if (!tbody) return;
        tbody.querySelectorAll(".nc-open-btn").forEach((b) => {
          b.addEventListener("click", () => {
            const nid = parseInt(b.dataset.id, 10);
            const found = items.find((x) => x.id === nid) || { id: nid, target_route: b.dataset.route, company_id: b.dataset.comp };
            if (window.ErpNotifications) window.ErpNotifications.navigateToNotification(found);
          });
        });
        tbody.querySelectorAll(".nc-read-btn").forEach((b) => {
          b.addEventListener("click", async () => {
            const nid = parseInt(b.dataset.id, 10);
            if (window.ErpNotifications) await window.ErpNotifications.markRead(nid);
            notifCenterLoader.reload(notifCenterLoader.getCurrentPage());
          });
        });
        tbody.querySelectorAll(".nc-dismiss-btn").forEach((b) => {
          b.addEventListener("click", async () => {
            const nid = parseInt(b.dataset.id, 10);
            if (window.ErpNotifications) await window.ErpNotifications.dismiss(nid);
            notifCenterLoader.reload(notifCenterLoader.getCurrentPage());
          });
        });
      }
    });

    // Always invoke initial load unconditionally
    notifCenterLoader.reload(1);

    // Filter interactions
    host.querySelectorAll(".nc-prio-card").forEach((card) => {
      card.addEventListener("click", () => {
        const p = card.dataset.prio || "all";
        const sel = document.getElementById("ncPrioSel");
        if (sel) sel.value = p;
        notifCenterLoader.reload(1);
      });
    });

    let searchTimer = null;
    document.getElementById("ncSearchInp")?.addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => notifCenterLoader.reload(1), 300);
    });

    ["ncPrioSel", "ncModSel", "ncStatusSel", "ncSortSel"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => notifCenterLoader.reload(1));
    });

    document.getElementById("ncRefreshBtn")?.addEventListener("click", () => {
      notifCenterLoader.reload(1);
      if (window.ErpNotifications) window.ErpNotifications.pollNow(false);
    });

    document.getElementById("ncMarkAllReadBtn")?.addEventListener("click", async () => {
      const p = document.getElementById("ncPrioSel")?.value || "all";
      const m = document.getElementById("ncModSel")?.value || "all";
      if (window.ErpNotifications) {
        await window.ErpNotifications.markAllRead({
          priority: p !== "all" ? p : undefined,
          module: m !== "all" ? m : undefined
        });
      }
      showToast("Selected notifications marked as read!", "success");
      notifCenterLoader.reload(1);
    });

    document.getElementById("ncClearReadBtn")?.addEventListener("click", async () => {
      if (window.ErpNotifications) await window.ErpNotifications.clearRead();
      showToast("Cleared read notifications!", "info");
      notifCenterLoader.reload(1);
    });

    if (notifSubUnsub) notifSubUnsub();
    if (window.ErpNotifications && typeof window.ErpNotifications.subscribe === "function") {
      notifSubUnsub = window.ErpNotifications.subscribe((st) => {
        if (st && st.summary) updateSummaryCardsUI(st.summary);
      });
    }
  }

  function buildSmtpProfileOptionsHtml(profiles = [], selectedId = null, autoLabel = "⚡ Auto (Company Default SMTP / System Fallback)") {
    const opts = [`<option value="auto" ${!selectedId ? "selected" : ""}>${esc(autoLabel)}</option>`];
    for (const p of (profiles || [])) {
      const pid = parseInt(p.id, 10);
      const scopeTag = p.company_name ? p.company_name : (p.user_name ? `User: ${p.user_name}` : "Global");
      const defTag = p.is_default ? " [DEFAULT]" : "";
      opts.push(`<option value="${pid}" ${Number(selectedId) === pid ? "selected" : ""}>${esc(p.profile_name || "SMTP")} — ${esc(p.from_email)} (${esc(scopeTag)})${defTag}</option>`);
    }
    return opts.join("");
  }

  async function loadPrefsSubTab(host) {
    if (!host) return;
    host.innerHTML = `<div style="text-align:center;padding:30px;"><div class="spinner"></div> Loading preferences...</div>`;

    let prefs = window.ErpNotifications?.getState?.()?.preferences || {
      min_web_push_priority: "high",
      min_toast_priority: "high",
      web_push_enabled: true,
      sound_enabled: true,
      default_sort: "priority",
      muted_modules: [],
      muted_priorities: [],
      email_enabled: false,
      min_email_priority: "critical",
      email_smtp_id: null,
      email_to_user_account: true,
      email_cc_addresses: ""
    };
    let smtpProfiles = [];
    let fallbackAvailable = false;

    try {
      const res = await fetch(`${API_BASE}/notifications?action=get-preferences`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.preferences) prefs = { ...prefs, ...data.preferences };
      if (Array.isArray(data.smtp_profiles)) smtpProfiles = data.smtp_profiles;
      if (data.fallback_available !== undefined) fallbackAvailable = Boolean(data.fallback_available);
    } catch (_) {}

    const perm = (typeof Notification !== "undefined") ? Notification.permission : "unsupported";
    const mutedMods = new Set((prefs.muted_modules || []).map((x) => String(x).toLowerCase()));
    const mutedPrios = new Set((prefs.muted_priorities || []).map((x) => String(x).toLowerCase()));

    host.innerHTML = `
      <form id="notifPrefsForm" style="max-width:860px;">
        <div class="card" style="padding:18px;margin-bottom:18px;background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <h4 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);">🖥️ Browser Web Desktop Notifications</h4>
              <div style="font-size:12px;color:var(--text3);margin-top:3px;">
                Receive real browser &amp; Windows desktop notifications even when working in another tab or window.
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${perm === "granted"
                ? `<span class="badge badge-success">✅ Allowed by Browser</span>
                   <button type="button" class="btn btn-outline btn-xs" id="prefTestDesktopBtn">🖥️ Test Desktop</button>`
                : (perm === "denied"
                    ? `<button type="button" class="btn btn-danger btn-xs" id="prefFixDeniedBtn">❌ Blocked (Fix Guide)</button>`
                    : `<button type="button" class="btn btn-primary btn-sm" id="prefEnableWebPushBtn">🔔 Allow Browser Notifications</button>`)}
            </div>
          </div>

          <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin-top:16px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">Browser Popup Threshold (Imp → Less Imp)</label>
              <select id="prefMinWebPush" class="form-select">
                <option value="critical" ${prefs.min_web_push_priority === "critical" ? "selected" : ""}>🚨 Critical Only</option>
                <option value="high" ${prefs.min_web_push_priority === "high" ? "selected" : ""}>🟠 High &amp; Critical (Recommended)</option>
                <option value="medium" ${prefs.min_web_push_priority === "medium" ? "selected" : ""}>🔵 Medium, High &amp; Critical</option>
                <option value="low" ${prefs.min_web_push_priority === "low" ? "selected" : ""}>⚪ All Priorities (Incl. Low)</option>
                <option value="off" ${prefs.min_web_push_priority === "off" ? "selected" : ""}>🔕 Off (Drawer Badge Only)</option>
              </select>
            </div>

            <div class="form-group" style="margin:0;">
              <label class="form-label">In-App Live Banner Threshold</label>
              <select id="prefMinToast" class="form-select">
                <option value="critical" ${prefs.min_toast_priority === "critical" ? "selected" : ""}>🚨 Critical Only</option>
                <option value="high" ${prefs.min_toast_priority === "high" ? "selected" : ""}>🟠 High &amp; Critical (Recommended)</option>
                <option value="medium" ${prefs.min_toast_priority === "medium" ? "selected" : ""}>🔵 Medium &amp; Above</option>
                <option value="low" ${prefs.min_toast_priority === "low" ? "selected" : ""}>⚪ All Notifications</option>
                <option value="off" ${prefs.min_toast_priority === "off" ? "selected" : ""}>🔕 Off</option>
              </select>
            </div>

            <div class="form-group" style="margin:0;">
              <label class="form-label">Default Notification Sorting</label>
              <select id="prefDefaultSort" class="form-select">
                <option value="priority" ${prefs.default_sort === "priority" ? "selected" : ""}>⬇ Important First (Critical → Low)</option>
                <option value="latest" ${prefs.default_sort === "latest" ? "selected" : ""}>🕒 Chronological (Latest First)</option>
              </select>
            </div>
          </div>

          <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:16px;">
            <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
              <input type="checkbox" id="prefWebPushChk" ${prefs.web_push_enabled !== false ? "checked" : ""}> Enable Desktop Web Popups
            </label>
            <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
              <input type="checkbox" id="prefSoundChk" ${prefs.sound_enabled !== false ? "checked" : ""}> Play Gentle Alert Sound for Critical/High
            </label>
          </div>
        </div>

        <div class="card" style="padding:18px;margin-bottom:18px;background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
            <div>
              <h4 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);">📧 Email Notification Delivery (Configured SMTP)</h4>
              <div style="font-size:12px;color:var(--text3);margin-top:2px;">
                Forward ERP notifications automatically to Email via the SMTP server configured in Settings / Marketing.
              </div>
            </div>
            <button type="button" class="btn btn-outline btn-xs" id="prefAddSmtpBtn">⚙️ Configure SMTP Profile</button>
          </div>

          ${smtpProfiles.length === 0 ? `
            <div style="padding:9px 12px;border-radius:8px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);font-size:12px;color:var(--text2);margin-bottom:12px;">
              ⚠️ No custom Company SMTP profile configured yet. ${fallbackAvailable ? "System fallback mailer (<strong>inspenox@gmail.com</strong>) is ready, or click <strong>⚙️ Configure SMTP Profile</strong> above." : "Click <strong>⚙️ Configure SMTP Profile</strong> to add SMTP credentials."}
            </div>
          ` : ""}

          <div style="margin-bottom:12px;">
            <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:700;color:var(--text1);">
              <input type="checkbox" id="prefEmailEnabledChk" ${prefs.email_enabled ? "checked" : ""}> Send System Notifications to Email automatically
            </label>
          </div>

          <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">Email Notification Threshold</label>
              <select id="prefMinEmailPrio" class="form-select">
                <option value="critical" ${prefs.min_email_priority === "critical" ? "selected" : ""}>🚨 Critical Only (Recommended)</option>
                <option value="high" ${prefs.min_email_priority === "high" ? "selected" : ""}>🟠 High &amp; Critical</option>
                <option value="medium" ${prefs.min_email_priority === "medium" ? "selected" : ""}>🔵 Medium, High &amp; Critical</option>
                <option value="low" ${prefs.min_email_priority === "low" ? "selected" : ""}>⚪ All Notifications (Incl. Low)</option>
                <option value="off" ${prefs.min_email_priority === "off" ? "selected" : ""}>🔕 Off (Manual Announcements Only)</option>
              </select>
            </div>

            <div class="form-group" style="margin:0;">
              <label class="form-label">Configured SMTP Server Profile</label>
              <select id="prefEmailSmtpId" class="form-select">
                ${buildSmtpProfileOptionsHtml(smtpProfiles, prefs.email_smtp_id)}
              </select>
            </div>
          </div>

          <div style="margin-top:12px;">
            <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px;font-weight:600;margin-bottom:10px;">
              <input type="checkbox" id="prefEmailToUserChk" ${prefs.email_to_user_account !== false ? "checked" : ""}> Email matched ERP target users (using their registered account email)
            </label>
            <div class="form-group" style="margin:0;">
              <label class="form-label">Additional / Fallback Email Recipients (comma-separated)</label>
              <input type="text" id="prefEmailCcAddresses" class="form-input" value="${esc(prefs.email_cc_addresses || "")}" placeholder="e.g. alerts@manageetha.in, owner@manageetha.in">
            </div>
          </div>

          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px dashed var(--border);">
            <input type="text" id="prefTestEmailTarget" class="form-input" style="max-width:290px;font-size:12px;" placeholder="Optional test recipient email (defaults to yours)">
            <button type="button" class="btn btn-secondary btn-sm" id="prefTestEmailBtn">📧 Test Email Notification</button>
          </div>
        </div>

        <div class="card" style="padding:18px;margin-bottom:18px;background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;">
          <h4 style="margin:0 0 6px 0;font-size:15px;font-weight:700;color:var(--text1);">🎚️ Priority &amp; Module Delivery Filters</h4>
          <p style="font-size:12px;color:var(--text3);margin:0 0 14px 0;">
            Uncheck any less-important modules or tiers you want to mute. Critical security alerts always remain active for administrators.
          </p>

          <div style="margin-bottom:14px;">
            <div style="font-size:11.5px;font-weight:700;color:var(--text2);text-transform:uppercase;margin-bottom:8px;">Receive Priority Levels</div>
            <div style="display:flex;gap:14px;flex-wrap:wrap;">
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;opacity:0.85;">
                <input type="checkbox" checked disabled> 🚨 Critical (Always Active)
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" class="pref-prio-enable" value="high" ${!mutedPrios.has("high") ? "checked" : ""}> 🟠 High
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" class="pref-prio-enable" value="medium" ${!mutedPrios.has("medium") ? "checked" : ""}> 🔵 Medium
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" class="pref-prio-enable" value="low" ${!mutedPrios.has("low") ? "checked" : ""}> ⚪ Low (Informational)
              </label>
            </div>
          </div>

          <div>
            <div style="font-size:11.5px;font-weight:700;color:var(--text2);text-transform:uppercase;margin-bottom:8px;">Receive Module Alerts</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
              ${MOD_OPTIONS.map((m) => `
                <label style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;font-size:12.5px;cursor:pointer;">
                  <input type="checkbox" class="pref-mod-enable" value="${m.key}" ${!mutedMods.has(m.key) ? "checked" : ""}>
                  <span>${esc(m.label)}</span>
                </label>
              `).join("")}
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="submit" class="btn btn-primary" style="padding:9px 22px;font-weight:700;">💾 Save Notification Preferences</button>
        </div>
      </form>
    `;

    document.getElementById("prefEnableWebPushBtn")?.addEventListener("click", async () => {
      if (window.ErpNotifications) {
        await window.ErpNotifications.requestBrowserPermission({ sendTestConfirmation: true });
        loadPrefsSubTab(host);
      }
    });

    document.getElementById("prefTestDesktopBtn")?.addEventListener("click", async () => {
      if (window.ErpNotifications && typeof window.ErpNotifications.testDesktopNotification === "function") {
        await window.ErpNotifications.testDesktopNotification();
      }
    });

    document.getElementById("prefFixDeniedBtn")?.addEventListener("click", () => {
      if (window.ErpNotifications && typeof window.ErpNotifications.showPermissionPromptModal === "function") {
        window.ErpNotifications.showPermissionPromptModal(true);
      }
    });

    document.getElementById("prefAddSmtpBtn")?.addEventListener("click", () => {
      if (typeof window.openErpSmtpModal === "function") {
        window.openErpSmtpModal(null, () => loadPrefsSubTab(host));
      } else if (window.switchTab) {
        window.switchTab("mkt_smtp");
      }
    });

    document.getElementById("prefTestEmailBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("prefTestEmailBtn");
      const targetEmail = (document.getElementById("prefTestEmailTarget")?.value || "").trim()
        || (document.getElementById("prefEmailCcAddresses")?.value || "").split(",")[0]?.trim();
      const smtpVal = document.getElementById("prefEmailSmtpId")?.value || "auto";
      if (typeof setButtonLoading === "function") setButtonLoading(btn, true, "Sending...");
      try {
        const res = await fetch(`${API_BASE}/notifications?action=test-email`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ smtp_id: smtpVal, target_email: targetEmail })
        });
        const data = await res.json();
        if (data.success) showToast(data.message || "Test notification email sent!", "success");
        else showToast(data.error || "Test email failed", "error");
      } catch (err) {
        showToast("Test email error: " + err.message, "error");
      } finally {
        if (typeof setButtonLoading === "function") setButtonLoading(btn, false);
      }
    });

    document.getElementById("notifPrefsForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const mutedModules = Array.from(host.querySelectorAll(".pref-mod-enable"))
        .filter((chk) => !chk.checked)
        .map((chk) => chk.value);
      const mutedPriorities = Array.from(host.querySelectorAll(".pref-prio-enable"))
        .filter((chk) => !chk.checked)
        .map((chk) => chk.value);
      const smtpSel = document.getElementById("prefEmailSmtpId")?.value || "auto";

      const payload = {
        min_web_push_priority: document.getElementById("prefMinWebPush")?.value || "high",
        min_toast_priority: document.getElementById("prefMinToast")?.value || "high",
        default_sort: document.getElementById("prefDefaultSort")?.value || "priority",
        web_push_enabled: Boolean(document.getElementById("prefWebPushChk")?.checked),
        sound_enabled: Boolean(document.getElementById("prefSoundChk")?.checked),
        muted_modules: mutedModules,
        muted_priorities: mutedPriorities,
        email_enabled: Boolean(document.getElementById("prefEmailEnabledChk")?.checked),
        min_email_priority: document.getElementById("prefMinEmailPrio")?.value || "critical",
        email_smtp_id: smtpSel !== "auto" ? parseInt(smtpSel, 10) : null,
        email_to_user_account: Boolean(document.getElementById("prefEmailToUserChk")?.checked),
        email_cc_addresses: (document.getElementById("prefEmailCcAddresses")?.value || "").trim()
      };

      try {
        const res = window.ErpNotifications
          ? await window.ErpNotifications.savePreferences(payload)
          : await (await fetch(`${API_BASE}/notifications?action=save-preferences`, { method: "POST", headers: authHeaders(), body: JSON.stringify(payload) })).json();
        if (res && res.success) {
          showToast("Notification & Email preferences saved cleanly!", "success");
        } else {
          showToast(res?.error || "Failed to save preferences", "error");
        }
      } catch (err) {
        showToast("Save error: " + err.message, "error");
      }
    });
  }

  async function loadBroadcastSubTab(host) {
    if (!host) return;
    const isSuper = String(window.currentUser?.role || "").toLowerCase() === "superadmin";
    const [companiesHtml, smtpData] = await Promise.all([
      isSuper ? window.getCompaniesOptionsHtml("all") : Promise.resolve(""),
      isSuper
        ? fetch(`${API_BASE}/notifications?action=smtp-profiles`, { headers: authHeaders() })
            .then((r) => r.json())
            .catch(() => ({ profiles: [], fallback_available: false }))
        : Promise.resolve({ profiles: [], fallback_available: false })
    ]);
    const smtpProfiles = Array.isArray(smtpData?.profiles) ? smtpData.profiles : [];
    const defaultEmailSmtpId = window.ErpNotifications?.getState?.()?.preferences?.email_smtp_id || null;

    host.innerHTML = `
      <div class="card" style="max-width:760px;padding:20px;background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;">
        <h4 style="margin:0 0 6px 0;font-size:15.5px;font-weight:800;color:var(--text1);">📣 Broadcast System Announcement</h4>
        <p style="font-size:12.5px;color:var(--text3);margin:0 0 18px 0;">
          Push a targeted web, desktop &amp; optional Email announcement (via configured SMTP) across branches, roles, or all active ERP users.
        </p>

        <form id="notifBroadcastForm">
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">Priority Level *</label>
              <select id="bcPriority" class="form-select">
                <option value="critical">🚨 Critical (Urgent Desktop Alert)</option>
                <option value="high" selected>🟠 High (Important Notice)</option>
                <option value="medium">🔵 Medium (Standard Update)</option>
                <option value="low">⚪ Low (General Info)</option>
              </select>
            </div>

            <div class="form-group" style="margin:0;">
              <label class="form-label">Related Module</label>
              <select id="bcModule" class="form-select">
                ${MOD_OPTIONS.map((m) => `<option value="${m.key}" ${m.key === "superadmin" ? "selected" : ""}>${esc(m.label)}</option>`).join("")}
              </select>
            </div>

            ${isSuper ? `
              <div class="form-group" style="margin:0;">
                <label class="form-label">Target Company / Branch</label>
                <select id="bcCompany" class="form-select">
                  <option value="all">🌐 All Companies &amp; Branches</option>
                  ${companiesHtml}
                </select>
              </div>
            ` : ""}

            <div class="form-group" style="margin:0;">
              <label class="form-label">Target Department / Role</label>
              <select id="bcRole" class="form-select">
                <option value="all">👥 All Roles</option>
                <option value="storeadmin">Store Admin / Managers</option>
                <option value="sales">Sales &amp; Billing</option>
                <option value="inventory">Inventory &amp; Procurement</option>
                <option value="service">Workshop &amp; Services</option>
                <option value="hr">HR Management</option>
                <option value="accountant">Accountants</option>
                <option value="marketing">Marketing</option>
              </select>
            </div>
          </div>

          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Notification Title *</label>
            <input type="text" id="bcTitle" class="form-input" required maxlength="180" placeholder="e.g. Monthly GST Audit Deadline Today at 6:00 PM">
          </div>

          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label">Message Details *</label>
            <textarea id="bcMessage" class="form-textarea" rows="3" required maxlength="1000" placeholder="Enter clear instructions or announcement details..."></textarea>
          </div>

          <div style="padding:14px;border-radius:10px;background:var(--bg-secondary);border:1px solid var(--border);margin-bottom:16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:700;color:var(--text1);">
                <input type="checkbox" id="bcSendEmail"> 📧 Also Send Announcement via Email (Configured SMTP)
              </label>
              <button type="button" class="btn btn-outline btn-xs" id="bcAddSmtpBtn">⚙️ Configure SMTP</button>
            </div>

            <div id="bcEmailOptionsBox" style="display:none;margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);">
              ${smtpProfiles.length === 0 ? `
                <div style="padding:8px 10px;border-radius:6px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);font-size:11.5px;color:var(--text2);margin-bottom:10px;">
                  ⚠️ No custom SMTP profile saved yet. ${smtpData?.fallback_available ? "Fallback system mailer is available, or click <strong>⚙️ Configure SMTP</strong>." : "Click <strong>⚙️ Configure SMTP</strong> above to configure outgoing email."}
                </div>
              ` : ""}
              <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;margin-bottom:10px;">
                <div class="form-group" style="margin:0;">
                  <label class="form-label">SMTP Server Profile</label>
                  <select id="bcSmtpId" class="form-select">
                    ${buildSmtpProfileOptionsHtml(smtpProfiles, defaultEmailSmtpId, "⚡ Auto (Target Company Default SMTP)")}
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label">Custom Email Subject (optional)</label>
                  <input type="text" id="bcEmailSubject" class="form-input" maxlength="200" placeholder="Auto: [Priority] Notification Title">
                </div>
              </div>
              <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;font-weight:600;margin-bottom:8px;">
                <input type="checkbox" id="bcIncludeMatchedUsers" checked> Send to all matched ERP target users who have registered email addresses
              </label>
              <div class="form-group" style="margin:0;">
                <label class="form-label">Additional / Custom Recipient Email(s) (comma-separated)</label>
                <input type="text" id="bcExtraEmails" class="form-input" placeholder="e.g. director@manageetha.in, office@manageetha.in">
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="submit" class="btn btn-primary" style="padding:9px 22px;font-weight:700;">📣 Dispatch Notification</button>
          </div>
        </form>
      </div>
    `;

    const bcSendEmailChk = document.getElementById("bcSendEmail");
    const bcEmailBox = document.getElementById("bcEmailOptionsBox");
    bcSendEmailChk?.addEventListener("change", () => {
      if (bcEmailBox) bcEmailBox.style.display = bcSendEmailChk.checked ? "block" : "none";
    });

    document.getElementById("bcAddSmtpBtn")?.addEventListener("click", () => {
      if (typeof window.openErpSmtpModal === "function") {
        window.openErpSmtpModal(null, () => loadBroadcastSubTab(host));
      } else if (window.switchTab) {
        window.switchTab("mkt_smtp");
      }
    });

    document.getElementById("notifBroadcastForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const sendEmail = Boolean(document.getElementById("bcSendEmail")?.checked);
      const smtpVal = document.getElementById("bcSmtpId")?.value || "auto";
      const body = {
        priority: document.getElementById("bcPriority")?.value || "high",
        module: document.getElementById("bcModule")?.value || "superadmin",
        company_id: document.getElementById("bcCompany")?.value || "all",
        target_role: document.getElementById("bcRole")?.value || "all",
        title: document.getElementById("bcTitle")?.value?.trim(),
        message: document.getElementById("bcMessage")?.value?.trim(),
        send_email: sendEmail,
        smtp_id: sendEmail && smtpVal !== "auto" ? parseInt(smtpVal, 10) : null,
        email_include_matched_users: Boolean(document.getElementById("bcIncludeMatchedUsers")?.checked),
        extra_emails: (document.getElementById("bcExtraEmails")?.value || "").trim(),
        email_subject: (document.getElementById("bcEmailSubject")?.value || "").trim()
      };

      try {
        const res = await fetch(`${API_BASE}/notifications?action=broadcast`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(body)
        });
        const data = await res.json();
        if (data.success) {
          const toastKind = (data.email_requested && !data.email_sent) ? "warning" : "success";
          showToast(data.message || "Announcement broadcasted!", toastKind);
          document.getElementById("notifBroadcastForm")?.reset();
          if (bcEmailBox) bcEmailBox.style.display = "none";
          if (window.ErpNotifications) window.ErpNotifications.pollNow(false);
        } else {
          showToast(data.error || "Broadcast failed", "error");
        }
      } catch (err) {
        showToast("Broadcast error: " + err.message, "error");
      }
    });
  }

  window.renderNotificationsModule = renderNotificationsModule;
  if (typeof window.registerModuleRoute === "function") {
    window.registerModuleRoute(["gen_notifications", "notifications", "notif_center"], renderNotificationsModule);
  }
})();
