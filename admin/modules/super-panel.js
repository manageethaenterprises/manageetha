// ═══════════════════════════════════════════════════
// BUSINESS ERP — super-panel.js
// Superadmin: Consolidated Dashboard, Multi-Company CRUD,
// Role & Menu Mappings, User Accounts, Work Management
// ═══════════════════════════════════════════════════

const SEC_OTP_STORAGE_KEY = "erp_sec_otp_token";

window.renderSuperPanelModule = async function (tabKey, container) {
  if (tabKey === "dashboard" || tabKey === "sa_dashboard") {
    await renderSuperDashboard(container);
  } else if (tabKey === "work_management" || tabKey === "sa_work_mgmt") {
    await renderWorkManagementUI(container);
  } else if (tabKey === "work_schedule" || tabKey === "sa_work_schedule") {
    await renderWorkScheduleUI(container);
  } else if (tabKey === "sa_login_logs" || tabKey === "login_logs" || tabKey === "security_logs") {
    await renderSecurityLoginLogsPage(container);
  } else if (tabKey === "sa_server_monitor" || tabKey === "server_monitor" || tabKey === "api_monitor") {
    await renderServerMonitorPage(container);
  } else if (tabKey === "sa_audit_logs" || tabKey === "audit_logs") {
    await renderAuditLogsPage(container);
  } else if (tabKey === "sa_inventory_stock") {
    if (window.renderInventoryModule) {
      await window.renderInventoryModule("inventory", container);
    } else {
      await renderSuperDashboard(container);
    }
  } else {
    await renderSuperpanelUI(container, tabKey);
  }
};

// ═══════════════════════════════════════════════════
// 1. SUPERADMIN DASHBOARD
// ═══════════════════════════════════════════════════

async function renderSuperDashboard(container) {
  const compId = selectedCompanyId || "all";
  const nowD = new Date();
  const firstDayOfMonth = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-01`;
  const endDay = today();
  
  container.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px;">
        <h2 style="font-size:18px;font-weight:600;color:var(--text1);">📊 Consolidated Executive Dashboard</h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="date" id="dashStart" class="form-input" style="width:auto;" value="${firstDayOfMonth}">
          <span style="color:var(--text3);">to</span>
          <input type="date" id="dashEnd" class="form-input" style="width:auto;" value="${endDay}">
          <button class="btn btn-primary" id="dashApplyBtn">Apply Filters</button>
          <div style="display:inline-flex;gap:4px;margin-left:6px;">
            <button class="btn btn-secondary btn-xs" id="presetTodayBtn">Today</button>
            <button class="btn btn-secondary btn-xs" id="presetMonthBtn">This Month</button>
            <button class="btn btn-secondary btn-xs" id="presetAllBtn">All Time</button>
          </div>
        </div>
      </div>

      <!-- STAT CARDS GRID -->
      <div class="stats-grid" id="dashStatsGrid">
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
        <div class="stat-card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="stat-info">
            <div class="skeleton-line title"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
      </div>

      <!-- ANALYTICS GRAPHS BELOW METRIC CARDS -->
      <div class="erp-charts-grid" id="dashChartsSection">
        <div class="erp-chart-card" id="dashTrendChartCard">
          <div class="erp-chart-header">
            <div>
              <div class="erp-chart-title">
                <span>📈 Revenue &amp; Cashflow Trend</span>
                <span class="badge badge-info" id="dashTrendGranularityBadge" style="font-size:10.5px;">Loading...</span>
              </div>
              <div class="erp-chart-sub" id="dashTrendSub">Gross inflow vs operational &amp; purchase outflow over time</div>
            </div>
            <div class="erp-chart-tabs" role="tablist" aria-label="Trend Chart Mode">
              <button type="button" class="erp-chart-tab active" data-trend-mode="bar">📊 Bars</button>
              <button type="button" class="erp-chart-tab" data-trend-mode="line">📈 Line</button>
            </div>
          </div>
          <div class="erp-chart-legend">
            <span class="erp-legend-item"><span class="erp-legend-dot" style="background:#10b981;"></span>Inflow (Sales + Services − Returns)</span>
            <span class="erp-legend-item"><span class="erp-legend-dot" style="background:#f43f5e;"></span>Outflow (Purchases + Expenses + Salaries)</span>
          </div>
          <div class="erp-chart-viewport" id="dashTrendChartWrap">
            <div class="skeleton-line medium" style="height:190px;width:100%;border-radius:10px;"></div>
          </div>
        </div>

        <div class="erp-chart-card" id="dashMixChartCard">
          <div class="erp-chart-header">
            <div>
              <div class="erp-chart-title">🧭 Financial Mix &amp; Branch Share</div>
              <div class="erp-chart-sub" id="dashMixSub">Inflow, purchases &amp; expense distribution</div>
            </div>
            <div class="erp-chart-tabs" role="tablist" aria-label="Distribution View">
              <button type="button" class="erp-chart-tab active" data-mix-mode="mix">🍩 Mix</button>
              <button type="button" class="erp-chart-tab" data-mix-mode="company">🏢 Branches</button>
            </div>
          </div>
          <div class="erp-chart-viewport" id="dashMixChartWrap">
            <div class="skeleton-line medium" style="height:190px;width:100%;border-radius:10px;"></div>
          </div>
        </div>
      </div>

      <!-- BREAKDOWN BY COMPANY (IF ALL SELECTED) -->
      <div id="companyBreakdownSec" style="margin-top:28px;">
        <h3 style="font-size:15px;font-weight:600;color:var(--text1);margin-bottom:12px;">🏢 Performance Breakdown by Company</h3>
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Location</th>
                <th>Total Sales</th>
                <th>Sales Returns</th>
                <th>Service Revenue</th>
                <th>Expenses</th>
                <th>Net Contribution</th>
              </tr>
            </thead>
            <tbody id="companyBreakdownBody">
              <tr>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
              </tr>
              <tr>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line medium"></div></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  let dashTrendMode = "bar";
  let dashMixMode = "mix";
  let lastDashData = null;

  function renderDashboardCharts() {
    if (!lastDashData || !window.ErpCharts) return;
    const stats = lastDashData.stats || {};
    const series = Array.isArray(lastDashData.chart_series) ? lastDashData.chart_series : [];
    const meta = lastDashData.chart_meta || {};
    const gran = meta.granularity === "day" ? "day" : "month";

    const granBadge = document.getElementById("dashTrendGranularityBadge");
    if (granBadge) {
      granBadge.textContent = gran === "day"
        ? `Daily (${series.length || 0} active days)`
        : `Monthly (${series.length || 0} active months)`;
    }

    const trendSub = document.getElementById("dashTrendSub");
    if (trendSub) {
      const purch = Number(stats.total_purchases || 0);
      const rev = Number(stats.total_revenue || 0);
      const net = Number(stats.net_profit || 0);
      const marginTxt = rev > 0 ? `${((net / rev) * 100).toFixed(1)}% net margin` : "No revenue";
      trendSub.innerHTML = `Purchases: <strong>${esc(window.ErpCharts.formatCompactINR(purch))}</strong> &bull; Expenses: <strong>${esc(window.ErpCharts.formatCompactINR(stats.total_expenses || 0))}</strong> &bull; <span style="color:${net >= 0 ? 'var(--success)' : 'var(--error)'};font-weight:700;">${esc(marginTxt)}</span>`;
    }

    const trendWrap = document.getElementById("dashTrendChartWrap");
    if (trendWrap) {
      window.ErpCharts.renderCashflowTrendChart(trendWrap, series, {
        granularity: gran,
        mode: dashTrendMode
      });
    }

    const mixWrap = document.getElementById("dashMixChartWrap");
    const mixSub = document.getElementById("dashMixSub");
    if (mixWrap) {
      if (dashMixMode === "company") {
        if (mixSub) mixSub.textContent = "Branch revenue vs operational expenses & contribution";
        window.ErpCharts.renderCompanyComparisonChart(mixWrap, lastDashData.company_breakdown || []);
      } else {
        if (mixSub) mixSub.textContent = "Sales, services, purchases, salaries & expense breakdown";
        const segments = [
          { label: "Sales", value: Number(stats.total_sales || 0), color: "#10b981" },
          { label: "Purchases", value: Number(stats.total_purchases || 0), color: "#f59e0b" },
          { label: "Expenses", value: Number(stats.total_expenses || 0), color: "#f43f5e" },
          { label: "Salaries", value: Number(stats.total_salaries || 0), color: "#8b5cf6" },
          { label: "Services", value: Number(stats.total_service || 0), color: "#3b82f6" },
          { label: "Returns", value: Number(stats.total_returns || 0), color: "#ec4899" }
        ];
        const netVal = Number(stats.net_profit || 0);
        window.ErpCharts.renderMixDonutChart(mixWrap, segments, {
          centerLabel: netVal >= 0 ? "Net Profit" : "Net Loss",
          centerValue: window.ErpCharts.formatCompactINR(netVal),
          centerColor: netVal >= 0 ? "var(--success)" : "var(--error)",
          centerSub: `Rev ${window.ErpCharts.formatCompactINR(stats.total_revenue || 0)}`
        });
      }
    }
  }

  container.querySelectorAll("[data-trend-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      dashTrendMode = btn.dataset.trendMode === "line" ? "line" : "bar";
      container.querySelectorAll("[data-trend-mode]").forEach(b => b.classList.toggle("active", b === btn));
      renderDashboardCharts();
    });
  });

  container.querySelectorAll("[data-mix-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      dashMixMode = btn.dataset.mixMode === "company" ? "company" : "mix";
      container.querySelectorAll("[data-mix-mode]").forEach(b => b.classList.toggle("active", b === btn));
      renderDashboardCharts();
    });
  });

  async function loadStats() {
    const sDate = document.getElementById("dashStart").value;
    const eDate = document.getElementById("dashEnd").value;

    try {
      const res = await fetch(`${API_BASE}/reports?action=dashboard-summary&company_id=${compId}&start_date=${sDate}&end_date=${eDate}`, {
        headers: authHeaders()
      });
      const data = await res.json();

      if (!data.success) {
        const tw = document.getElementById("dashTrendChartWrap");
        const mw = document.getElementById("dashMixChartWrap");
        if (tw) tw.innerHTML = `<div class="erp-chart-empty">Unable to load trend chart.</div>`;
        if (mw) mw.innerHTML = `<div class="erp-chart-empty">Unable to load breakdown chart.</div>`;
        showToast(data.error || "Failed to load dashboard stats", "error");
        return;
      }

      lastDashData = data;
      const s = data.stats;
      document.getElementById("dashStatsGrid").innerHTML = `
        <div class="stat-card green">
          <div class="stat-icon">💰</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.total_sales)}</div>
            <div class="stat-label">Total Sales (${s.count_sales} bills)</div>
          </div>
        </div>

        <div class="stat-card red">
          <div class="stat-icon">↩️</div>
          <div class="stat-info">
            <div class="stat-value" style="color:var(--danger);">${formatCurrency(s.total_returns)}</div>
            <div class="stat-label">Sales Returns (${s.count_returns} returns)</div>
          </div>
        </div>

        <div class="stat-card blue">
          <div class="stat-icon">🔧</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.total_service)}</div>
            <div class="stat-label">Services (${s.count_services} jobs)</div>
          </div>
        </div>

        <div class="stat-card purple">
          <div class="stat-icon">📈</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.total_revenue)}</div>
            <div class="stat-label">Gross Revenue (Net of Returns)</div>
          </div>
        </div>

        <div class="stat-card yellow">
          <div class="stat-icon">💸</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.total_expenses)}</div>
            <div class="stat-label">Operating Expenses</div>
          </div>
        </div>

        <div class="stat-card yellow">
          <div class="stat-icon">👥</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.total_salaries)}</div>
            <div class="stat-label">Salaries Paid</div>
          </div>
        </div>

        <div class="stat-card ${s.is_loss ? 'red' : 'green'}">
          <div class="stat-icon">${s.is_loss ? '📉' : '📊'}</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.net_profit)}</div>
            <div class="stat-label">${s.is_loss ? 'NET LOSS ⚠️' : 'NET PROFIT ✅'}</div>
          </div>
        </div>

        <div class="stat-card purple">
          <div class="stat-icon">🏦</div>
          <div class="stat-info">
            <div class="stat-value">${formatCurrency(s.current_capital)}</div>
            <div class="stat-label">Current Working Capital</div>
          </div>
        </div>
      `;

      renderDashboardCharts();

      // Company breakdown table
      const tbody = document.getElementById("companyBreakdownBody");
      if (!tbody) return;
      if (data.company_breakdown && data.company_breakdown.length > 0) {
        tbody.innerHTML = data.company_breakdown.map(c => {
          const retAmt = parseFloat(c.returns || 0);
          const contrib = (parseFloat(c.sales) - retAmt + parseFloat(c.services)) - parseFloat(c.expenses);
          return `
            <tr>
              <td style="font-weight:600;color:var(--text1);">${esc(c.name)}</td>
              <td>${esc(c.city || '—')}</td>
              <td style="color:var(--success);font-weight:500;">${formatCurrency(c.sales)}</td>
              <td style="color:var(--danger);font-weight:500;">${retAmt > 0 ? `-${formatCurrency(retAmt)}` : formatCurrency(0)}</td>
              <td style="color:var(--primary-light);font-weight:500;">${formatCurrency(c.services)}</td>
              <td style="color:var(--danger);font-weight:500;">${formatCurrency(c.expenses)}</td>
              <td style="font-weight:600;color:${contrib >= 0 ? 'var(--success)' : 'var(--danger)'};">
                ${formatCurrency(contrib)}
              </td>
            </tr>
          `;
        }).join("");
        if (window.applySuperadminTableAuditColumn) {
          window.applySuperadminTableAuditColumn(tbody, data.company_breakdown);
        }
      } else {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text3);padding:20px;">No performance records found for the selected filter.</td></tr>`;
        if (window.applySuperadminTableAuditColumn) {
          window.applySuperadminTableAuditColumn(tbody, [], { skipRows: true });
        }
      }

    } catch (err) {
      const tw = document.getElementById("dashTrendChartWrap");
      const mw = document.getElementById("dashMixChartWrap");
      if (tw) tw.innerHTML = `<div class="erp-chart-empty">Unable to load trend chart.</div>`;
      if (mw) mw.innerHTML = `<div class="erp-chart-empty">Unable to load breakdown chart.</div>`;
      showToast("Error loading stats: " + err.message, "error");
    }
  }

  on("dashApplyBtn", "click", async (e) => {
    const btn = e.target.closest("button") || document.getElementById("dashApplyBtn");
    if (btn && btn.disabled) return;
    const origHtml = btn ? btn.innerHTML : "Apply Filter";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Loading...`;
    }
    try {
      await loadStats();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });

  on("presetTodayBtn", "click", () => {
    document.getElementById("dashStart").value = today();
    document.getElementById("dashEnd").value = today();
    loadStats();
  });

  on("presetMonthBtn", "click", () => {
    const nD = new Date();
    document.getElementById("dashStart").value = `${nD.getFullYear()}-${String(nD.getMonth() + 1).padStart(2, '0')}-01`;
    document.getElementById("dashEnd").value = today();
    loadStats();
  });

  on("presetAllBtn", "click", () => {
    document.getElementById("dashStart").value = "1970-01-01";
    document.getElementById("dashEnd").value = "2099-12-31";
    loadStats();
  });

  loadStats();
}

// ═══════════════════════════════════════════════════
// 2. SUPERPANEL (COMPANIES, ROLES, MENU MAPPINGS, USERS, CONTROLS)
// ═══════════════════════════════════════════════════

async function renderSuperpanelUI(container, activeSubTabKey = "sa_companies") {
  const superPanelTabs = [
    { key: "sa_companies", label: "Companies & Branches", icon: "🏢", aliases: ["sa_superpanel", "superpanel", "companies", "companiesTab"] },
    { key: "sa_menu_mapping", label: "Roles & Menu Permissions", icon: "🔐", aliases: ["menuMappingTab"] },
    { key: "sa_users", label: "User Accounts", icon: "👤", aliases: ["usersTab"] },
    { key: "sa_controls", label: "System Toggles", icon: "⚙️", aliases: ["controlsTab"] }
  ];

  const subBar = window.renderModuleSubTabsBar(superPanelTabs, activeSubTabKey);
  if (!subBar.activeKey) {
    container.innerHTML = subBar.html;
    return;
  }

  const effectiveKey = subBar.activeKey;

  container.innerHTML = `
    <div class="card" style="padding:0;overflow:hidden;">
      ${subBar.html}
      <div class="sub-content-area" id="superpanelSubContent">
        <!-- Subcontent loaded here -->
      </div>
    </div>
  `;

  // Sub-tab handling (synced 1-to-1 with sidebar submenu & URL hash)
  const buttons = container.querySelectorAll(".sub-tab");
  buttons.forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.tabkey;
      if (key && window.switchTab) {
        window.switchTab(key);
      }
    });
  });

  if (effectiveKey === "sa_menu_mapping") {
    const pendingTarget = window._pendingSuperMenuTarget;
    window._pendingSuperMenuTarget = null;
    loadMenuMappingSubTab(pendingTarget?.userId, pendingTarget?.compId);
  } else if (effectiveKey === "sa_users") {
    loadUsersSubTab();
  } else if (effectiveKey === "sa_controls") {
    loadControlsSubTab();
  } else {
    loadCompaniesSubTab();
  }
}

// ── SubTab 1: Companies Management ──
async function loadCompaniesSubTab() {
  const subContent = document.getElementById("superpanelSubContent");
  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
      <h3 style="font-size:16px;font-weight:600;color:var(--text1);">Registered Business Entities & Branches</h3>
      <button class="btn btn-primary" id="addCompanyBtn">+ Add New Company / Location</button>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Company Name</th>
            <th>Group / Parent</th>
            <th>GSTIN</th>
            <th>City / State</th>
            <th>Phone</th>
            <th>Capital Edit Control</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="companiesTableBody">
          <tr><td colspan="10" style="text-align:center;padding:20px;">Loading companies...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px;">
      <div id="companiesInfo"></div>
      <div id="companiesPagination" class="pagination"></div>
    </div>

    <!-- ADD/EDIT COMPANY MODAL -->
    <div class="modal-overlay" id="companyModal" style="display:none;">
      <div class="modal-box" style="max-width:740px;max-height:92vh;overflow-y:auto;">
        <div class="modal-header">
          <h3 id="compModalTitle">Add New Business Entity</h3>
          <button class="modal-close" id="compModalClose">&times;</button>
        </div>
        <form id="companyForm">
          <input type="hidden" id="compEditId">
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">Company / Store Name *</label>
              <input type="text" id="compName" class="form-input" placeholder="e.g. Geetha Enterprises - Vijayawada" required>
            </div>
            <div class="form-group">
              <label class="form-label">Parent Company Group (Same GSTIN)</label>
              <select id="compParentId" class="form-select">
                <option value="">-- Standalone (No Parent) --</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Trade Name</label>
              <input type="text" id="compTradeName" class="form-input" placeholder="Trading name if different">
            </div>
            <div class="form-group">
              <label class="form-label">GSTIN Number</label>
              <input type="text" id="compGstin" class="form-input" placeholder="37AHMPH1933C1Z7">
              <div id="compGstinHelp" style="font-size:11px;margin-top:4px;"></div>
            </div>
            <div class="form-group">
              <label class="form-label">PAN Number</label>
              <input type="text" id="compPan" class="form-input" placeholder="AHMPH1933C">
              <div id="compPanHelp" style="font-size:11px;margin-top:4px;"></div>
            </div>
            <div class="form-group">
              <label class="form-label">Official Website URL (For Barcodes)</label>
              <input type="text" id="compWebsite" class="form-input" placeholder="https://manageetha.in">
            </div>
            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">Street Address</label>
              <input type="text" id="compAddress" class="form-input" placeholder="Door No, Street, Landmark">
            </div>
            <div class="form-group">
              <label class="form-label">City</label>
              <input type="text" id="compCity" class="form-input" placeholder="Vijayawada">
            </div>
            <div class="form-group">
              <label class="form-label">State</label>
              <input type="text" id="compState" class="form-input" placeholder="Andhra Pradesh">
            </div>
            <div class="form-group">
              <label class="form-label">State Code</label>
              <input type="text" id="compStateCode" class="form-input" placeholder="37">
            </div>
            <div class="form-group">
              <label class="form-label">Pincode</label>
              <input type="text" id="compPincode" class="form-input" placeholder="520001">
            </div>
            <div class="form-group">
              <label class="form-label">Contact Phone</label>
              <input type="text" id="compPhone" class="form-input" placeholder="+91 9876543210">
            </div>
            <div class="form-group">
              <label class="form-label">Contact Email</label>
              <input type="email" id="compEmail" class="form-input" placeholder="contact@company.com">
            </div>
          </div>

          <!-- COMPANY LOGO UPLOAD (720x720 / 1080x1080 FLEXIBLE SQUARE NORMALIZER) -->
          <div style="margin-top:14px;padding:14px;background:var(--bg-primary);border:1px dashed var(--border);border-radius:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
              <div>
                <div style="font-size:13px;font-weight:700;color:var(--text1);">🖼️ Company Logo (Invoices &amp; All Printables)</div>
                <div style="font-size:11px;color:var(--text3);">Displayed on the left side of the Company Name across all invoices, DCs, quotations &amp; receipts.</div>
              </div>
              <button type="button" class="btn btn-sm btn-danger" id="compLogoRemoveBtn" style="display:none;font-size:11px;padding:4px 10px;">🗑️ Remove Logo</button>
            </div>
            <input type="hidden" id="compLogoData" value="">
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
              <div id="compLogoPreviewBox" style="width:84px;height:84px;border-radius:10px;border:1px solid var(--border);background:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:11px;color:#64748b;text-align:center;padding:4px;">
                No Logo
              </div>
              <div style="flex:1;min-width:220px;display:flex;flex-direction:column;gap:8px;">
                <input type="file" id="compLogoFileInput" class="form-input" accept="image/png,image/jpeg,image/webp" style="font-size:12px;padding:6px;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    <label style="font-size:11px;color:var(--text3);font-weight:600;display:block;margin-bottom:2px;">Fixed Square Resolution</label>
                    <select id="compLogoSizeSelect" class="form-select" style="font-size:12px;padding:5px 8px;">
                      <option value="720" selected>720 × 720 px (Recommended)</option>
                      <option value="1080">1080 × 1080 px (HD Print)</option>
                    </select>
                  </div>
                  <div>
                    <label style="font-size:11px;color:var(--text3);font-weight:600;display:block;margin-bottom:2px;">Square Framing Mode</label>
                    <select id="compLogoFitSelect" class="form-select" style="font-size:12px;padding:5px 8px;">
                      <option value="contain" selected>Fit Full Logo (No Crop)</option>
                      <option value="cover">Fill Square (Center Crop)</option>
                    </select>
                  </div>
                </div>
                <div id="compLogoMetaText" style="font-size:11px;color:var(--text3);">Upload PNG, JPG, WEBP, or SVG — auto-formatted into crisp square resolution.</div>
              </div>
            </div>
          </div>

          <details id="compModalTermsDetails" style="display:none;margin-top:14px;padding:12px 14px;background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;">
            <summary style="cursor:pointer;font-size:13px;font-weight:700;color:var(--primary-light);user-select:none;">📝 Configure Company Terms / Notes (All Payment Types) ▾</summary>
            <div id="compModalTermsBody" style="margin-top:12px;"></div>
          </details>

          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-secondary" id="compModalCancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Company</button>
          </div>
        </form>
      </div>
    </div>
  `;

  let companiesList = [];
  let compRawLogoSrc = null;

  function renderCompLogoPreview(dataUrl, metaNote = "") {
    const prevBox = document.getElementById("compLogoPreviewBox");
    const remBtn = document.getElementById("compLogoRemoveBtn");
    const metaEl = document.getElementById("compLogoMetaText");
    const hiddenInp = document.getElementById("compLogoData");
    if (hiddenInp) hiddenInp.value = dataUrl || "";
    if (prevBox) {
      prevBox.innerHTML = dataUrl
        ? `<img src="${dataUrl}" alt="Preview" style="width:100%;height:100%;object-fit:contain;">`
        : "No Logo";
    }
    if (remBtn) remBtn.style.display = dataUrl ? "inline-flex" : "none";
    if (metaEl) {
      metaEl.textContent = metaNote || (dataUrl
        ? "Logo ready — printed on left of Company Name across all invoices & documents."
        : "Upload PNG, JPG, WEBP, or SVG — auto-formatted into crisp 720×720 or 1080×1080 square.");
    }
  }

  async function processAndPreviewCompanyLogo() {
    if (!compRawLogoSrc) return;
    const size = document.getElementById("compLogoSizeSelect")?.value || "720";
    const fit = document.getElementById("compLogoFitSelect")?.value || "contain";
    try {
      const processed = await window.processCompanyLogoFile(compRawLogoSrc, size, fit);
      const kb = Math.round(processed.bytes / 1024);
      renderCompLogoPreview(processed.dataUrl, `Normalized to ${processed.width}×${processed.height} px square (${fit === 'cover' ? 'Center Crop' : 'Full Fit'}, ~${kb} KB).`);
    } catch (err) {
      showToast("Logo processing error: " + err.message, "error");
    }
  }

  on("compLogoFileInput", "change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await window.validateSafeUploadFile(file, { mode: "image" });
      const reader = new FileReader();
      reader.onload = () => {
        compRawLogoSrc = reader.result;
        processAndPreviewCompanyLogo();
      };
      reader.onerror = () => showToast("Failed to read selected image", "error");
      reader.readAsDataURL(file);
    } catch (err) {
      e.target.value = "";
      showToast(err.message || "Blocked unsafe logo file", "error");
    }
  });
  on("compLogoSizeSelect", "change", processAndPreviewCompanyLogo);
  on("compLogoFitSelect", "change", processAndPreviewCompanyLogo);
  on("compLogoRemoveBtn", "click", () => {
    compRawLogoSrc = null;
    const fInp = document.getElementById("compLogoFileInput");
    if (fInp) fInp.value = "";
    renderCompLogoPreview("", "Logo removed — click Save Company to apply.");
  });

  function syncParentGstinLock() {
    const parentId = document.getElementById("compParentId")?.value;
    const gstinInp = document.getElementById("compGstin");
    const panInp = document.getElementById("compPan");
    const gstinHelp = document.getElementById("compGstinHelp");
    const panHelp = document.getElementById("compPanHelp");
    if (!gstinInp || !panInp) return;

    if (parentId) {
      const parent = companiesList.find(c => String(c.id) === String(parentId));
      if (parent) {
        gstinInp.value = parent.gstin || "";
        panInp.value = parent.pan || (parent.gstin && parent.gstin.length === 15 ? parent.gstin.slice(2, 12) : "");
        gstinInp.readOnly = true;
        panInp.readOnly = true;
        gstinInp.style.backgroundColor = "var(--bg-secondary, #f8fafc)";
        panInp.style.backgroundColor = "var(--bg-secondary, #f8fafc)";
        gstinInp.style.cursor = "not-allowed";
        panInp.style.cursor = "not-allowed";
        if (gstinHelp) {
          gstinHelp.innerHTML = `<span style="color:#10b981;font-weight:600;font-size:11px;">🔒 Auto-inherited from Parent (${esc(parent.name)})</span>`;
        }
        if (panHelp) {
          panHelp.innerHTML = `<span style="color:#10b981;font-weight:600;font-size:11px;">🔒 Auto-inherited from Parent PAN</span>`;
        }

        const stateInp = document.getElementById("compState");
        const stateCodeInp = document.getElementById("compStateCode");
        if (stateInp && !stateInp.value && parent.state) stateInp.value = parent.state;
        if (stateCodeInp && !stateCodeInp.value && parent.state_code) stateCodeInp.value = parent.state_code;
        return;
      }
    }

    // Standalone (no parent)
    gstinInp.readOnly = false;
    panInp.readOnly = false;
    gstinInp.style.backgroundColor = "";
    panInp.style.backgroundColor = "";
    gstinInp.style.cursor = "";
    panInp.style.cursor = "";
    if (gstinHelp) gstinHelp.innerHTML = "";
    if (panHelp) panHelp.innerHTML = "";
  }

  const compParentEl = document.getElementById("compParentId");
  if (compParentEl && !compParentEl.dataset.hasSyncListener) {
    compParentEl.dataset.hasSyncListener = "true";
    compParentEl.addEventListener("change", syncParentGstinLock);
  }

  let companiesTableLoader = null;

  async function fetchCompanies() {
    if (!companiesTableLoader) {
      companiesTableLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "companiesTableBody",
        paginationContainer: "companiesPagination",
        infoContainer: "companiesInfo",
        emptyHtml: `<tr><td colspan="9" style="text-align:center;padding:20px;color:var(--text3);">No companies found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/super?action=companies-list&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load companies");
          const rows = data.companies || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length,
            parent_options: data.parent_options || null
          };
        },
        onDataLoaded: (meta, items) => {
          companiesList = items || [];
          const parentSel = document.getElementById("compParentId");
          const optsSource = Array.isArray(meta?.parent_options) ? meta.parent_options : companiesList.filter(c => !c.parent_company_id);
          if (parentSel) {
            const cur = parentSel.value;
            parentSel.innerHTML = `<option value="">-- Standalone (No Parent) --</option>` +
              optsSource.map(c => `<option value="${c.id}">${esc(c.name)} (${esc(c.gstin || 'No GST')})</option>`).join("");
            if (cur) parentSel.value = cur;
          }
        },
        renderRow: (c) => `
        <tr>
          <td>#${c.id}</td>
          <td style="font-weight:600;color:var(--text1);">
            <div style="display:flex;align-items:center;gap:10px;">
              ${c.logo_data ? `<img src="${c.logo_data}" alt="Logo" style="width:32px;height:32px;object-fit:contain;border-radius:6px;background:#fff;border:1px solid var(--border);flex-shrink:0;">` : `<div style="width:32px;height:32px;border-radius:6px;background:rgba(148,163,184,0.12);border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--text3);flex-shrink:0;">🏢</div>`}
              <span>${esc(c.name)}</span>
            </div>
          </td>
          <td>${c.parent_name ? `↳ ${esc(c.parent_name)}` : '<span style="color:var(--text3);">Parent Group</span>'}</td>
          <td><span class="badge badge-purple">${esc(c.gstin || 'N/A')}</span></td>
          <td>${esc(c.city || '—')}, ${esc(c.state || '—')}</td>
          <td>${esc(c.phone || '—')}</td>
          <td>
            <label class="toggle-switch">
              <input type="checkbox" class="capitalToggle" data-id="${c.id}" ${c.capital_editable ? 'checked' : ''}>
              <span class="toggle-slider"></span>
            </label>
            <span style="font-size:12px;color:var(--text3);margin-left:6px;">${c.capital_editable ? 'Editable' : 'Locked'}</span>
          </td>
          <td>
            <span class="badge ${c.is_active ? 'badge-success' : 'badge-danger'}">
              ${c.is_active ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <button class="btn btn-sm btn-secondary editCompBtn" data-id="${c.id}">✏️ Edit</button>
          </td>
        </tr>
      `,
        onRender: (pageItems) => {
          companiesList = pageItems || [];
          const tbody = document.getElementById("companiesTableBody");
          if (!tbody) return;
          tbody.querySelectorAll(".capitalToggle").forEach(chk => {
            chk.addEventListener("change", async () => {
              const compId = chk.dataset.id;
              const editable = chk.checked;
              const res = await fetch(`${API_BASE}/super?action=capital-toggle`, {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ company_id: compId, capital_editable: editable })
              });
              const d = await res.json();
              if (d.success) showToast(d.message, "success");
              else { showToast(d.error, "error"); chk.checked = !editable; }
            });
          });

          tbody.querySelectorAll(".editCompBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const comp = companiesList.find(c => c.id == btn.dataset.id);
              if (!comp) return;
              document.getElementById("compModalTitle").textContent = "Edit Company #" + comp.id;
              document.getElementById("compEditId").value = comp.id;
              document.getElementById("compName").value = comp.name || "";
              document.getElementById("compParentId").value = comp.parent_company_id || "";
              document.getElementById("compTradeName").value = comp.trade_name || "";
              document.getElementById("compGstin").value = comp.gstin || "";
              document.getElementById("compPan").value = comp.pan || "";
              if (document.getElementById("compHsnCode")) document.getElementById("compHsnCode").value = comp.hsn_code || "";
              if (document.getElementById("compWebsite")) document.getElementById("compWebsite").value = comp.website || "https://manageetha.in";
              document.getElementById("compAddress").value = comp.address || "";
              document.getElementById("compCity").value = comp.city || "";
              document.getElementById("compState").value = comp.state || "";
              document.getElementById("compStateCode").value = comp.state_code || "";
              document.getElementById("compPincode").value = comp.pincode || "";
              document.getElementById("compPhone").value = comp.phone || "";
              document.getElementById("compEmail").value = comp.email || "";
              const fInp = document.getElementById("compLogoFileInput");
              if (fInp) fInp.value = "";
              compRawLogoSrc = comp.logo_data || null;
              renderCompLogoPreview(comp.logo_data || "");
              const termsDet = document.getElementById("compModalTermsDetails");
              const termsBody = document.getElementById("compModalTermsBody");
              if (termsDet && termsBody && typeof window.mountPaymentTermsEditor === "function") {
                termsDet.style.display = "block";
                termsDet.open = false;
                window.mountPaymentTermsEditor(termsBody, comp.id, false);
              }
              syncParentGstinLock();
              document.getElementById("companyModal").style.display = "flex";
            });
          });
        }
      });
    }
    return await companiesTableLoader.reload(1);
  }

  on("addCompanyBtn", "click", () => {
    document.getElementById("compModalTitle").textContent = "Add New Business Entity";
    document.getElementById("compEditId").value = "";
    document.getElementById("companyForm").reset();
    if (document.getElementById("compWebsite")) document.getElementById("compWebsite").value = "https://manageetha.in";
    compRawLogoSrc = null;
    renderCompLogoPreview("");
    const termsDet = document.getElementById("compModalTermsDetails");
    if (termsDet) { termsDet.style.display = "none"; termsDet.open = false; }
    syncParentGstinLock();
    document.getElementById("companyModal").style.display = "flex";
  });

  on("compModalClose", "click", () => { document.getElementById("companyModal").style.display = "none"; });
  on("compModalCancel", "click", () => { document.getElementById("companyModal").style.display = "none"; });

  on("companyForm", "submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "Save Company";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
    }

    const editId = document.getElementById("compEditId").value;
    const payload = {
      name: document.getElementById("compName").value.trim(),
      parent_company_id: document.getElementById("compParentId").value || null,
      trade_name: document.getElementById("compTradeName").value.trim(),
      gstin: document.getElementById("compGstin").value.trim(),
      pan: document.getElementById("compPan").value.trim(),
      hsn_code: document.getElementById("compHsnCode") ? document.getElementById("compHsnCode").value.trim() : "",
      website: document.getElementById("compWebsite") ? document.getElementById("compWebsite").value.trim() : "https://manageetha.in",
      address: document.getElementById("compAddress").value.trim(),
      city: document.getElementById("compCity").value.trim(),
      state: document.getElementById("compState").value.trim(),
      state_code: document.getElementById("compStateCode").value.trim(),
      pincode: document.getElementById("compPincode").value.trim(),
      phone: document.getElementById("compPhone").value.trim(),
      email: document.getElementById("compEmail").value.trim(),
      logo_data: document.getElementById("compLogoData") ? (document.getElementById("compLogoData").value || null) : undefined,
    };

    const action = editId ? `company-update&id=${editId}` : "company-create";
    try {
      const res = await fetch(`${API_BASE}/super?action=${action}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message, "success");
        document.getElementById("companyModal").style.display = "none";
        await fetchCompanies();
        window.currentCompanies = companiesList;
        const activeUser = typeof getUser === "function" ? getUser() : null;
        if (data.company && activeUser && String(activeUser.company_id) === String(data.company.id)) {
          activeUser.company_logo = data.company.logo_data || null;
          localStorage.setItem("erp_user", JSON.stringify(activeUser));
          if (typeof currentUser !== "undefined" && currentUser) currentUser.company_logo = activeUser.company_logo;
          const logoBox = document.getElementById("companyLogoBox");
          if (logoBox) {
            logoBox.innerHTML = activeUser.company_logo
              ? `<img src="${activeUser.company_logo}" style="width:100%;height:100%;object-fit:contain;border-radius:8px;" alt="Logo">`
              : "ERP";
          }
        }
      } else {
        showToast(data.error || "Failed to save company", "error");
      }
    } catch (err) {
      showToast("Save error: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });

  fetchCompanies();
}

// ── SubTab 2: Role & User Menu Permission Matrix ──
async function loadMenuMappingSubTab(preselectUserId, preselectCompanyId) {
  const subContent = document.getElementById("superpanelSubContent");
  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);">Role & User Menu Permissions Matrix</h3>
        <p style="font-size:13px;color:var(--text3);margin-top:2px;">
          Configure sidebar menu & submodule visibility either by <strong>Role Defaults</strong> or customize for an <strong>Individual User</strong>.
        </p>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <select id="matrixScopeSelect" class="form-select" style="min-width:180px;font-weight:600;">
          <option value="role">🏢 By System Role (Default)</option>
          <option value="user">👤 By Specific User (Override)</option>
        </select>
        <select id="matrixCompSelect" class="form-select" style="min-width:180px;">
          <!-- Loaded dynamically -->
        </select>
        <div id="roleSelectWrap" style="display:flex;align-items:center;">
          <select id="matrixRoleSelect" class="form-select" style="min-width:150px;">
            <option value="storeadmin">Store Admin</option>
            <option value="accountant">Accountant</option>
            <option value="financers">Financers</option>
            <option value="salesadmin">Sales Admin</option>
            <option value="serviceadmin">Service Admin</option>
            <option value="hr">HR Manager</option>
            <option value="marketing">Marketing</option>
          </select>
        </div>
        <div id="userSelectWrap" style="display:none;align-items:center;">
          <select id="matrixUserSelect" class="form-select" style="min-width:210px;">
            <option value="">Select User...</option>
          </select>
        </div>
        <button class="btn btn-primary" id="saveMatrixBtn">💾 Save Permissions</button>
        <button class="btn btn-outline-danger" id="resetUserPermBtn" style="display:none;" title="Revert user to role defaults">🔄 Reset to Defaults</button>
      </div>
    </div>

    <div id="matrixStatusBanner" style="margin-bottom:12px;"></div>

    <div class="card" style="background:var(--bg-primary);border:1px solid var(--border);">
      <div id="permissionMatrixContainer">
        <div style="text-align:center;padding:30px;"><div class="spinner"></div> Loading menu categories...</div>
      </div>
    </div>
  `;

  // Populate company select
  const compSelect = document.getElementById("matrixCompSelect");
  compSelect.innerHTML = currentCompanies.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  if (preselectCompanyId) {
    compSelect.value = preselectCompanyId;
  }

  const scopeSelect = document.getElementById("matrixScopeSelect");
  const roleSelectWrap = document.getElementById("roleSelectWrap");
  const userSelectWrap = document.getElementById("userSelectWrap");
  const roleSelect = document.getElementById("matrixRoleSelect");
  const userSelect = document.getElementById("matrixUserSelect");
  const resetBtn = document.getElementById("resetUserPermBtn");
  const statusBanner = document.getElementById("matrixStatusBanner");
  const saveBtn = document.getElementById("saveMatrixBtn");

  let companyUsers = [];

  // Function to load company users into userSelect
  async function loadCompanyUsers() {
    const compId = compSelect.value || "all";
    try {
      const res = await fetch(`${API_BASE}/super?action=users-list&company_id=${compId}`, { headers: authHeaders() });
      const data = await res.json();
      companyUsers = data.users || [];

      if (companyUsers.length === 0) {
        userSelect.innerHTML = `<option value="">No users found in this company</option>`;
      } else {
        userSelect.innerHTML = companyUsers.map(u => {
          const hasCustom = u.custom_menus_json && typeof u.custom_menus_json === "string" && u.custom_menus_json.trim() !== "" && u.custom_menus_json !== "[]";
          const roleLabel = (u.role || "").replace(/_/g, " ");
          return `<option value="${u.id}">${esc(u.username)} (${esc(roleLabel)})${hasCustom ? ' ⚡ Custom' : ''}</option>`;
        }).join("");
      }

      if (preselectUserId) {
        userSelect.value = preselectUserId;
      }
    } catch (e) {
      userSelect.innerHTML = `<option value="">Error loading users</option>`;
    }
  }

  // Handle scope change
  scopeSelect.addEventListener("change", async () => {
    const isUserScope = scopeSelect.value === "user";
    roleSelectWrap.style.display = isUserScope ? "none" : "flex";
    userSelectWrap.style.display = isUserScope ? "flex" : "none";
    saveBtn.innerHTML = isUserScope ? "💾 Save User Permissions" : "💾 Save Role Permissions";

    if (isUserScope) {
      await loadCompanyUsers();
    }
    loadMatrix();
  });

  compSelect.addEventListener("change", async () => {
    if (scopeSelect.value === "user") {
      await loadCompanyUsers();
    }
    loadMatrix();
  });

  roleSelect.addEventListener("change", () => {
    if (scopeSelect.value === "role") loadMatrix();
  });

  userSelect.addEventListener("change", () => {
    if (scopeSelect.value === "user") loadMatrix();
  });

  async function loadMatrix() {
    const compId = compSelect.value;
    const isUserScope = scopeSelect.value === "user";
    const container = document.getElementById("permissionMatrixContainer");

    if (isUserScope) {
      const userId = userSelect.value;
      if (!userId) {
        container.innerHTML = `<div style="text-align:center;padding:30px;color:var(--text3);">Please select a user to configure custom permissions.</div>`;
        statusBanner.innerHTML = "";
        resetBtn.style.display = "none";
        return;
      }
    } else {
      const roleName = roleSelect.value;
      if (!compId || !roleName) return;
    }

    try {
      // 1. Fetch menu categories + menus
      const catRes = await fetch(`${API_BASE}/super?action=menu-categories-list`, { headers: authHeaders() });
      const catData = await catRes.json();

      let mappedKeys = new Set();
      let isCustom = false;
      let targetInfo = {};

      if (isUserScope) {
        const userId = userSelect.value;
        const mapRes = await fetch(`${API_BASE}/super?action=get-user-menu-mapping&user_id=${userId}`, { headers: authHeaders() });
        const mapData = await mapRes.json();
        mappedKeys = new Set(mapData.mapped_keys || []);
        isCustom = mapData.is_custom;
        targetInfo = mapData.user || {};

        const selectedUserName = targetInfo.username || "Selected User";
        const selectedUserRole = (targetInfo.role || "").replace(/_/g, " ");

        if (isCustom) {
          statusBanner.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);border-radius:10px;font-size:13px;color:var(--text1);">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:16px;">⚡</span>
                <span><strong>Custom User Permissions Active:</strong> User <strong>${esc(selectedUserName)}</strong> has an individual menu configuration (${mappedKeys.size} menus) that overrides their <strong>${esc(selectedUserRole)}</strong> role defaults.</span>
              </div>
              <span class="badge badge-purple">Custom Override Active</span>
            </div>
          `;
          resetBtn.style.display = "inline-flex";
        } else {
          statusBanner.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.3);border-radius:10px;font-size:13px;color:var(--text1);">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:16px;">📋</span>
                <span><strong>Inheriting Role Defaults:</strong> User <strong>${esc(selectedUserName)}</strong> is currently using standard <strong>${esc(selectedUserRole)}</strong> menu permissions. Check or uncheck menus and save to set dedicated individual permissions for this user.</span>
              </div>
              <span class="badge badge-success">Role Defaults</span>
            </div>
          `;
          resetBtn.style.display = "none";
        }
      } else {
        const roleName = roleSelect.value;
        const mapRes = await fetch(`${API_BASE}/super?action=get-role-menu-mapping&role_name=${encodeURIComponent(roleName)}&company_id=${encodeURIComponent(compId)}`, { headers: authHeaders() });
        const mapData = await mapRes.json();
        mappedKeys = new Set(mapData.mapped_keys || []);
        resetBtn.style.display = "none";

        const compName = compSelect.options[compSelect.selectedIndex]?.text || "Selected Company";
        const roleLabel = roleSelect.options[roleSelect.selectedIndex]?.text || roleName;
        statusBanner.innerHTML = `
          <div style="display:flex;align-items:center;gap:8px;padding:10px 14px;background:rgba(14,165,233,0.08);border:1px solid rgba(14,165,233,0.3);border-radius:10px;font-size:13px;color:var(--text1);">
            <span style="font-size:16px;">🏢</span>
            <span>Editing standard role defaults for <strong>${esc(roleLabel)}</strong> in <strong>${esc(compName)}</strong>. All users with this role will receive these menus unless they have custom individual permissions configured.</span>
          </div>
        `;
      }

      let totalMenusCount = 0;
      let totalSelectedCount = 0;

      catData.categories.forEach(cat => {
        (cat.menus || []).forEach(m => {
          totalMenusCount++;
          if (mappedKeys.has(m.menu_key)) totalSelectedCount++;
        });
      });

      let html = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:8px 12px;background:var(--bg-secondary);border-radius:8px;margin-bottom:14px;border:1px solid var(--border);">
          <div style="font-size:13px;font-weight:600;color:var(--text1);" id="matrixCountDisplay">
            Selected Menus: <span style="color:var(--primary);">${totalSelectedCount}</span> of ${totalMenusCount}
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-secondary btn-xs" id="selectAllGlobalBtn">✅ Select All Everywhere</button>
            <button type="button" class="btn btn-secondary btn-xs" id="deselectAllGlobalBtn">❌ Deselect All</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(320px, 1fr));gap:16px;">
      `;

      catData.categories.forEach(cat => {
        const catMenus = cat.menus || [];
        const allSelected = catMenus.length > 0 && catMenus.every(m => mappedKeys.has(m.menu_key));

        html += `
          <div class="role-matrix-card">
            <div class="role-matrix-header">
              <span style="font-size:14px;color:var(--primary);font-weight:600;">${esc(cat.icon)} ${esc(cat.category_label)}</span>
              <label style="font-size:11px;color:var(--text3);cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
                <input type="checkbox" class="catSelectAll" data-cat="${cat.id}" ${allSelected ? 'checked' : ''}> Select All
              </label>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;">
        `;

        catMenus.forEach((m, idx) => {
          const isChecked = mappedKeys.has(m.menu_key);
          const isFirst = idx === 0;
          const isLast = idx === catMenus.length - 1;

          html += `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;border-radius:6px;background:var(--bg-secondary);margin-bottom:2px;">
              <label class="custom-checkbox" style="font-size:13px;color:var(--text1);cursor:pointer;display:flex;align-items:center;gap:8px;margin:0;flex:1;">
                <input type="checkbox" class="menuKeyCheck" data-key="${m.menu_key}" data-cat="${cat.id}" ${isChecked ? 'checked' : ''}>
                <span>${esc(m.icon)} ${esc(m.menu_label)}</span>
              </label>
              <div style="display:flex;gap:4px;align-items:center;">
                <button type="button" class="btn-icon moveMenuUpBtn" data-cat="${cat.id}" data-idx="${idx}" title="Move Up (Top)" ${isFirst ? 'disabled style="opacity:0.3;cursor:not-allowed;"' : 'style="cursor:pointer;"'}>⬆️</button>
                <button type="button" class="btn-icon moveMenuDownBtn" data-cat="${cat.id}" data-idx="${idx}" title="Move Down (Below)" ${isLast ? 'disabled style="opacity:0.3;cursor:not-allowed;"' : 'style="cursor:pointer;"'}>⬇️</button>
              </div>
            </div>
          `;
        });

        html += `</div></div>`;
      });

      html += `</div>`;
      container.innerHTML = html;

      function updateCounter() {
        const totalChecked = container.querySelectorAll(".menuKeyCheck:checked").length;
        const totalAll = container.querySelectorAll(".menuKeyCheck").length;
        const countEl = document.getElementById("matrixCountDisplay");
        if (countEl) {
          countEl.innerHTML = `Selected Menus: <span style="color:var(--primary);">${totalChecked}</span> of ${totalAll}`;
        }
      }

      function syncCatSelectAll(catId) {
        const catChk = container.querySelector(`.catSelectAll[data-cat="${catId}"]`);
        if (!catChk) return;
        const items = Array.from(container.querySelectorAll(`.menuKeyCheck[data-cat="${catId}"]`));
        catChk.checked = items.length > 0 && items.every(c => c.checked);
      }

      // Category "Select All" handlers
      container.querySelectorAll(".catSelectAll").forEach(chk => {
        chk.addEventListener("change", () => {
          const catId = chk.dataset.cat;
          container.querySelectorAll(`.menuKeyCheck[data-cat="${catId}"]`).forEach(mChk => {
            mChk.checked = chk.checked;
          });
          updateCounter();
        });
      });

      // Individual item change handlers to keep Category "Select All" in sync
      container.querySelectorAll(".menuKeyCheck").forEach(chk => {
        chk.addEventListener("change", () => {
          syncCatSelectAll(chk.dataset.cat);
          updateCounter();
        });
      });

      // Global Select All / Deselect All
      const selectAllGlobalBtn = document.getElementById("selectAllGlobalBtn");
      if (selectAllGlobalBtn) {
        selectAllGlobalBtn.addEventListener("click", () => {
          container.querySelectorAll(".menuKeyCheck").forEach(c => c.checked = true);
          container.querySelectorAll(".catSelectAll").forEach(c => c.checked = true);
          updateCounter();
        });
      }

      const deselectAllGlobalBtn = document.getElementById("deselectAllGlobalBtn");
      if (deselectAllGlobalBtn) {
        deselectAllGlobalBtn.addEventListener("click", () => {
          container.querySelectorAll(".menuKeyCheck").forEach(c => c.checked = false);
          container.querySelectorAll(".catSelectAll").forEach(c => c.checked = false);
          updateCounter();
        });
      }

      // Move Up / Move Down handlers
      async function handleReorder(catId, fromIdx, toIdx) {
        const catObj = catData.categories.find(c => c.id == catId);
        if (!catObj || !catObj.menus) return;

        // Swap items
        const temp = catObj.menus[fromIdx];
        catObj.menus[fromIdx] = catObj.menus[toIdx];
        catObj.menus[toIdx] = temp;

        // Re-assign sort_order
        const orders = catObj.menus.map((m, i) => ({ menu_key: m.menu_key, sort_order: i }));

        try {
          const res = await fetch(`${API_BASE}/super?action=menu-reorder`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({ menu_orders: orders })
          });
          const d = await res.json();
          if (d.success) {
            showToast("Menu order updated", "success");
            loadMatrix();
            if (typeof renderSidebar === "function") {
              fetch(`${API_BASE}/auth/me?menus_only=1`, { headers: authHeaders() }).then(r => r.json()).then(data => {
                if (data.success && data.menus) {
                  window.currentMenus = currentMenus = data.menus;
                  renderSidebar();
                }
              });
            }
          } else {
            showToast(d.error || "Failed to update order", "error");
          }
        } catch (err) {
          showToast("Reorder error: " + err.message, "error");
        }
      }

      container.querySelectorAll(".moveMenuUpBtn:not([disabled])").forEach(btn => {
        btn.addEventListener("click", () => {
          const catId = btn.dataset.cat;
          const idx = parseInt(btn.dataset.idx);
          if (idx > 0) handleReorder(catId, idx, idx - 1);
        });
      });

      container.querySelectorAll(".moveMenuDownBtn:not([disabled])").forEach(btn => {
        btn.addEventListener("click", () => {
          const catId = btn.dataset.cat;
          const idx = parseInt(btn.dataset.idx);
          handleReorder(catId, idx, idx + 1);
        });
      });

    } catch (err) {
      container.innerHTML = `<div style="color:var(--danger);padding:20px;">Failed to load permission matrix: ${err.message}</div>`;
    }
  }

  // Save Permissions handler
  on("saveMatrixBtn", "click", async (e) => {
    const btn = e.target.closest("button") || document.getElementById("saveMatrixBtn");
    if (btn && (btn.disabled || btn.dataset.btnLoading === "true")) return;
    const origHtml = btn ? (btn.dataset.origHtml || btn.innerHTML) : "💾 Save Permissions";
    if (btn) {
      if (typeof window.setButtonLoading === "function") {
        window.setButtonLoading(btn, true, "Saving...", origHtml);
      } else {
        btn.dataset.btnLoading = "true";
        btn.disabled = true;
        btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
      }
    }

    const isUserScope = scopeSelect.value === "user";
    const selectedKeys = Array.from(document.querySelectorAll(".menuKeyCheck:checked")).map(el => el.dataset.key);

    try {
      let res, data;
      if (isUserScope) {
        const userId = userSelect.value;
        if (!userId) throw new Error("Please select a user");

        res = await fetch(`${API_BASE}/super?action=save-user-menu-mapping`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ user_id: parseInt(userId), menu_keys: selectedKeys })
        });
        data = await res.json();
      } else {
        const compId = compSelect.value;
        const roleName = roleSelect.value;
        res = await fetch(`${API_BASE}/super?action=save-role-menu-mapping`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ company_id: compId, role_name: roleName, menu_keys: selectedKeys })
        });
        data = await res.json();
      }

      if (data.success) {
        showToast(data.message, "success");
        // If current logged in user modified their own permissions or role defaults, refresh me
        if (typeof renderSidebar === "function") {
          fetch(`${API_BASE}/auth/me?menus_only=1`, { headers: authHeaders() }).then(r => r.json()).then(meData => {
            if (meData.success && meData.menus) {
              window.currentMenus = currentMenus = meData.menus;
              renderSidebar();
            }
          }).catch(() => {});
        }
        await loadMatrix();
      } else {
        showToast(data.error || "Failed to save permissions", "error");
      }
    } catch (err) {
      showToast("Save error: " + err.message, "error");
    } finally {
      if (btn) {
        if (typeof window.setButtonLoading === "function") {
          window.setButtonLoading(btn, false);
        } else {
          btn.disabled = false;
          btn.innerHTML = origHtml;
          delete btn.dataset.btnLoading;
        }
      }
    }
  });

  // Reset to Role Defaults handler
  on("resetUserPermBtn", "click", async () => {
    const userId = userSelect.value;
    if (!userId) return;
    const userName = userSelect.options[userSelect.selectedIndex]?.text || "this user";

    if (!confirm(`Reset custom permissions for ${userName} back to their role defaults?`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/super?action=reset-user-menu-mapping`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ user_id: parseInt(userId) })
      });
      const data = await res.json();
      if (data.success) {
        showToast("User permissions reset to role defaults", "success");
        if (typeof renderSidebar === "function") {
          fetch(`${API_BASE}/auth/me?menus_only=1`, { headers: authHeaders() }).then(r => r.json()).then(meData => {
            if (meData.success && meData.menus) {
              window.currentMenus = currentMenus = meData.menus;
              renderSidebar();
            }
          });
        }
        await loadCompanyUsers();
        userSelect.value = userId;
        loadMatrix();
      } else {
        showToast(data.error || "Failed to reset permissions", "error");
      }
    } catch (err) {
      showToast("Reset error: " + err.message, "error");
    }
  });

  // Initial load
  if (preselectUserId) {
    scopeSelect.value = "user";
    roleSelectWrap.style.display = "none";
    userSelectWrap.style.display = "flex";
    saveBtn.innerHTML = "💾 Save User Permissions";
    await loadCompanyUsers();
    userSelect.value = preselectUserId;
    loadMatrix();
  } else {
    loadMatrix();
  }
}

// ── SubTab 3: User Accounts ──
async function loadUsersSubTab() {
  const subContent = document.getElementById("superpanelSubContent");
  const activeUser = typeof currentUser !== "undefined" && currentUser ? currentUser : JSON.parse(localStorage.getItem("erp_user") || "{}");
  const userRole = (activeUser.role || "").toLowerCase();
  const canManage = ["superadmin", "storeadmin", "hr", "hr_manager"].includes(userRole);

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);">System User Accounts</h3>
        <p style="font-size:13px;color:var(--text3);margin-top:2px;">Manage system logins, roles, and company access.</p>
      </div>
      ${canManage ? `<button class="btn btn-primary" id="addUserBtn">+ Create User Account</button>` : `<span class="badge badge-neutral" style="font-size:13px;padding:6px 12px;">🔒 Read Only Access</span>`}
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Username</th>
            <th>Assigned Company</th>
            <th>Role</th>
            <th>Permissions</th>
            <th>Last Login</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="usersTableBody">
          <tr><td colspan="8" style="text-align:center;padding:20px;">Loading user accounts...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="usersInfo"></div>
      <div id="usersPagination" class="pagination"></div>
    </div>

    <!-- CREATE / EDIT USER MODAL -->
    <div class="modal-overlay" id="userModal" style="display:none;">
      <div class="modal-box" style="max-width:550px;">
        <div class="modal-header">
          <h3 id="userModalTitle">Create New User Account</h3>
          <button class="modal-close" id="userModalClose">&times;</button>
        </div>
        <form id="userForm">
          <input type="hidden" id="uEditId">
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group" style="grid-column:span 2;">
              <label class="form-label">Username *</label>
              <input type="text" id="uUsername" class="form-input" required placeholder="e.g. john_doe">
            </div>
            <div class="form-group" style="grid-column:span 2;" id="uPassGroup">
              <label class="form-label" id="uPassLabel">Password *</label>
              <input type="password" id="uPassword" class="form-input" placeholder="••••••••">
              <small id="uPassHint" style="display:none;color:var(--text3);font-size:11px;">Leave blank to keep existing password</small>
            </div>
            <div class="form-group">
              <label class="form-label">Company Assignment *</label>
              <select id="uCompanyId" class="form-select">
                <!-- Populated dynamically -->
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">System Role *</label>
              <select id="uRole" class="form-select" required>
                <option value="storeadmin">Store Admin</option>
                <option value="accountant">Accountant</option>
                <option value="financers">Financers</option>
                <option value="salesadmin">Sales Admin</option>
                <option value="serviceadmin">Service Admin</option>
                <option value="hr">HR Manager</option>
                <option value="marketing">Marketing</option>
                <option value="superadmin">Super Admin</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Email</label>
              <input type="email" id="uEmail" class="form-input" placeholder="user@company.com">
            </div>
            <div class="form-group">
              <label class="form-label">Phone</label>
              <input type="text" id="uPhone" class="form-input" placeholder="+91 9876543210">
            </div>
          </div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-secondary" id="userModalCancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="userSubmitBtn">Create User</button>
          </div>
        </form>
      </div>
    </div>

    <!-- RESET PASSWORD MODAL -->
    <div class="modal-overlay" id="resetPassModal" style="display:none;">
      <div class="modal-box" style="max-width:420px;">
        <div class="modal-header">
          <h3>🔑 Reset User Password</h3>
          <button class="modal-close" id="resetPassModalClose">&times;</button>
        </div>
        <form id="resetPassForm">
          <input type="hidden" id="resetPassUserId">
          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">User Account</label>
            <input type="text" id="resetPassUsername" class="form-input" readonly style="background:var(--bg-secondary);font-weight:600;">
          </div>
          <div class="form-group" style="margin-bottom:16px;">
            <label class="form-label">New Password *</label>
            <input type="password" id="resetNewPass" class="form-input" required placeholder="Enter new password" minlength="4">
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-secondary" id="resetPassCancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Update Password</button>
          </div>
        </form>
      </div>
    </div>
  `;

  // Populate company select
  const uCompSel = document.getElementById("uCompanyId");
  if (uCompSel) {
    uCompSel.innerHTML = `<option value="">-- Superadmin (No Company Lock) --</option>` +
      currentCompanies.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  }

  let fetchedUsers = [];
  let usersTableLoader = null;

  async function fetchUsers() {
    if (!usersTableLoader) {
      usersTableLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "usersTableBody",
        paginationContainer: "usersPagination",
        infoContainer: "usersInfo",
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3);">No user accounts found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/super?action=users-list&company_id=all&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load users");
          const rows = data.users || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length
          };
        },
        onDataLoaded: (meta, items) => {
          fetchedUsers = items || [];
        },
        renderRow: (u) => {
          const hasCustom = u.custom_menus_json && typeof u.custom_menus_json === "string" && u.custom_menus_json.trim() !== "" && u.custom_menus_json !== "[]";
          let customCount = 0;
          if (hasCustom) {
            try { customCount = JSON.parse(u.custom_menus_json).length; } catch (e) {}
          }

          return `
          <tr>
            <td>#${u.id}</td>
            <td style="font-weight:600;color:var(--text1);">${esc(u.username)}</td>
            <td>${u.company_name ? esc(u.company_name) : '<span style="color:var(--primary-light);">Global (Superadmin)</span>'}</td>
            <td><span class="badge badge-purple">${esc((u.role || '').replace(/_/g, ' '))}</span></td>
            <td>
              ${hasCustom
                ? `<span class="badge badge-purple configUserPermBtn" data-id="${u.id}" data-comp="${u.company_id || ''}" style="font-size:11px;font-weight:600;padding:4px 8px;cursor:pointer;" title="Click to view/edit custom permissions">⚡ Custom (${customCount} menus)</span>`
                : `<span class="badge badge-neutral" style="font-size:11px;opacity:0.85;padding:4px 8px;" title="Inheriting role permissions">Role Default</span>`}
            </td>
            <td>${formatDateTime(u.last_login_at)}</td>
            <td>
              <span class="badge ${u.is_active ? 'badge-success' : 'badge-danger'}">
                ${u.is_active ? 'Active' : 'Disabled'}
              </span>
            </td>
            <td>
              ${canManage ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  <button class="btn btn-sm btn-outline-primary configUserPermBtn" data-id="${u.id}" data-comp="${u.company_id || ''}" title="Configure Menu Permissions">🛡️ Permissions</button>
                  <button class="btn btn-sm btn-secondary editUserBtn" data-id="${u.id}" title="Edit User">✏️ Edit</button>
                  <button class="btn btn-sm btn-outline-warning resetPassBtn" data-id="${u.id}" data-username="${esc(u.username)}" title="Reset Password">🔑 Password</button>
                  ${(u.role === 'superadmin' || String(u.username).toLowerCase().trim() === 'superadmin') ? `
                    <span class="badge badge-secondary" style="font-size:11px;opacity:0.85;" title="Superadmin account cannot be disabled or deleted">🔒 Protected Core Admin</span>
                  ` : `
                    <button class="btn btn-sm btn-secondary toggleUserBtn" data-id="${u.id}" data-active="${u.is_active}" title="${u.is_active ? 'Disable User' : 'Enable User'}">
                      ${u.is_active ? '🚫 Disable' : '✅ Enable'}
                    </button>
                    <button class="btn btn-sm btn-outline-danger deleteUserBtn" data-id="${u.id}" data-username="${esc(u.username)}" title="Delete User">🗑️ Delete</button>
                  `}
                </div>
              ` : `<span style="font-size:12px;color:var(--text3);">Read Only</span>`}
            </td>
          </tr>
        `;
        },
        onRender: (pageItems) => {
          fetchedUsers = pageItems || [];
          if (!canManage) return;
          const tb = document.getElementById("usersTableBody");
          if (!tb) return;

          tb.querySelectorAll(".configUserPermBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const userId = btn.dataset.id;
              const compId = btn.dataset.comp;
              window._pendingSuperMenuTarget = { userId, compId };
              if (window.switchTab) {
                window.switchTab("sa_menu_mapping");
              } else {
                loadMenuMappingSubTab(userId, compId);
              }
            });
          });

          tb.querySelectorAll(".editUserBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const user = fetchedUsers.find(u => u.id == btn.dataset.id);
              if (!user) return;

              document.getElementById("userModalTitle").textContent = `Edit User Account #${user.id}`;
              document.getElementById("uEditId").value = user.id;
              document.getElementById("uUsername").value = user.username || "";
              document.getElementById("uCompanyId").value = user.company_id || "";
              document.getElementById("uRole").value = user.role || "storeadmin";
              document.getElementById("uEmail").value = user.email || "";
              document.getElementById("uPhone").value = user.phone || "";
              
              const passInput = document.getElementById("uPassword");
              passInput.value = "";
              passInput.required = false;
              document.getElementById("uPassLabel").textContent = "Password (Optional)";
              document.getElementById("uPassHint").style.display = "block";
              document.getElementById("userSubmitBtn").textContent = "Save Changes";

              document.getElementById("userModal").style.display = "flex";
            });
          });

          tb.querySelectorAll(".resetPassBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              document.getElementById("resetPassUserId").value = btn.dataset.id;
              document.getElementById("resetPassUsername").value = btn.dataset.username;
              document.getElementById("resetNewPass").value = "";
              document.getElementById("resetPassModal").style.display = "flex";
            });
          });

          tb.querySelectorAll(".toggleUserBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              if (btn.disabled) return;
              const origHtml = btn.innerHTML;
              btn.disabled = true;
              btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;
              const uId = btn.dataset.id;
              const active = btn.dataset.active === "true";
              try {
                const res = await fetch(`${API_BASE}/super?action=user-toggle-active`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({ user_id: uId, is_active: !active })
                });
                const d = await res.json();
                if (d.success) { showToast(d.message, "success"); fetchUsers(); }
                else {
                  showToast(d.error, "error");
                  btn.disabled = false;
                  btn.innerHTML = origHtml;
                }
              } catch (err) {
                showToast("Error: " + err.message, "error");
                btn.disabled = false;
                btn.innerHTML = origHtml;
              }
            });
          });

          tb.querySelectorAll(".deleteUserBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              const uId = btn.dataset.id;
              const uName = btn.dataset.username;
              if (!confirm(`Are you sure you want to delete user account '${uName}'?\nThis action cannot be undone.`)) return;
              if (btn.disabled) return;
              const origHtml = btn.innerHTML;
              btn.disabled = true;
              btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;

              try {
                const res = await fetch(`${API_BASE}/super?action=user-delete`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({ user_id: uId })
                });
                const d = await res.json();
                if (d.success) {
                  showToast(d.message, "success");
                  fetchUsers();
                } else {
                  showToast(d.error || "Failed to delete user", "error");
                  btn.disabled = false;
                  btn.innerHTML = origHtml;
                }
              } catch (err) {
                showToast("Delete error: " + err.message, "error");
                btn.disabled = false;
                btn.innerHTML = origHtml;
              }
            });
          });
        }
      });
    }
    return await usersTableLoader.reload(1);
  }

  if (canManage) {
    on("addUserBtn", "click", () => {
      document.getElementById("userModalTitle").textContent = "Create New User Account";
      document.getElementById("uEditId").value = "";
      document.getElementById("userForm").reset();
      
      const passInput = document.getElementById("uPassword");
      passInput.required = true;
      document.getElementById("uPassLabel").textContent = "Password *";
      document.getElementById("uPassHint").style.display = "none";
      document.getElementById("userSubmitBtn").textContent = "Create User";

      document.getElementById("userModal").style.display = "flex";
    });

    on("userModalClose", "click", () => { document.getElementById("userModal").style.display = "none"; });
    on("userModalCancel", "click", () => { document.getElementById("userModal").style.display = "none"; });

    on("userForm", "submit", async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector("button[type='submit']");
      if (submitBtn && submitBtn.disabled) return;
      const origHtml = submitBtn ? submitBtn.innerHTML : "Save User";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
      }

      const editId = document.getElementById("uEditId").value;
      const payload = {
        username: document.getElementById("uUsername").value.trim(),
        password: document.getElementById("uPassword").value.trim(),
        company_id: document.getElementById("uCompanyId").value || null,
        role: document.getElementById("uRole").value,
        email: document.getElementById("uEmail").value.trim(),
        phone: document.getElementById("uPhone").value.trim(),
      };

      if (editId) {
        payload.user_id = editId;
      }

      const action = editId ? "user-update" : "user-create";
      try {
        const res = await fetch(`${API_BASE}/super?action=${action}`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, "success");
          document.getElementById("userModal").style.display = "none";
          fetchUsers();
        } else showToast(data.error || "Failed to save user", "error");
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = origHtml;
        }
      }
    });

    // Reset Password Modal Listeners
    on("resetPassModalClose", "click", () => { document.getElementById("resetPassModal").style.display = "none"; });
    on("resetPassCancel", "click", () => { document.getElementById("resetPassModal").style.display = "none"; });

    on("resetPassForm", "submit", async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector("button[type='submit']");
      if (submitBtn && submitBtn.disabled) return;
      const origHtml = submitBtn ? submitBtn.innerHTML : "Update Password";

      const uId = document.getElementById("resetPassUserId").value;
      const newPass = document.getElementById("resetNewPass").value.trim();
      if (!uId || !newPass) return;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Updating...`;
      }

      try {
        const res = await fetch(`${API_BASE}/super?action=user-reset-password`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ user_id: uId, new_password: newPass })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, "success");
          document.getElementById("resetPassModal").style.display = "none";
          fetchUsers();
        } else {
          showToast(data.error || "Failed to reset password", "error");
        }
      } catch (err) {
        showToast("Password reset error: " + err.message, "error");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = origHtml;
        }
      }
    });
  }

  fetchUsers();
}

// ── SubTab 4: Controls & Toggles ──
async function loadControlsSubTab() {
  const subContent = document.getElementById("superpanelSubContent");

  // Ensure currentCompanies is loaded
  if (!currentCompanies || currentCompanies.length === 0) {
    try {
      const res = await fetch(`${API_BASE}/super?action=companies-list`, { headers: authHeaders() });
      const d = await res.json();
      if (d.success) currentCompanies = d.companies || [];
    } catch (_) {}
  }

  const defaultCompId = (currentCompanies && currentCompanies.length > 0) ? currentCompanies[0].id : 1;

  subContent.innerHTML = `
    <div style="max-width:960px;margin:0 auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px;">
        <div>
          <h3 style="font-size:18px;font-weight:700;color:var(--text1);margin:0;">⚙️ System Toggles & Regulatory Policies</h3>
          <p style="font-size:13px;color:var(--text3);margin:3px 0 0 0;">Manage per-company invoice numbering sequences for ITR/GST filing, capital editing locks, and operational rules.</p>
        </div>
      </div>

      <!-- SECTION 1: INVOICE NUMBER & FORMAT ADJUSTMENT -->
      <div class="card" style="background:var(--bg-primary);margin-bottom:24px;border:1px solid rgba(99,102,241,0.2);box-shadow:0 4px 20px rgba(0,0,0,0.06);border-radius:12px;padding:22px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
          <div>
            <div style="font-size:16px;font-weight:700;color:var(--primary-light);display:flex;align-items:center;gap:8px;">
              <span>🧾 Invoice Numbering & Sequence Format Adjustment</span>
              <span class="badge badge-purple" style="font-size:11px;">ITR & GST Compliant</span>
            </div>
            <p style="font-size:12.5px;color:var(--text3);margin:4px 0 0 0;">
              Configure sequence numbering, custom prefixes, financial year tokens, padding, starting number, and effective date for each company.
              Next generated invoices automatically follow this format and continuous sequence for clean monthly ITR and GSTR-1 submission.
            </p>
          </div>
        </div>

        <!-- COMPANY SELECTION BAR -->
        <div style="background:var(--bg-card, rgba(255,255,255,0.03));border:1px solid var(--border-color, rgba(148,163,184,0.15));border-radius:10px;padding:14px 16px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
          <div style="flex:1;min-width:260px;">
            <label style="font-size:12px;font-weight:600;color:var(--text2);display:block;margin-bottom:4px;">🏢 Select Business Entity / Company:</label>
            <select id="ctrlInvCompanySelect" class="form-control" style="font-weight:600;font-size:14px;background:var(--bg-primary);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
              ${(currentCompanies || []).map(c => `
                <option value="${c.id}">${esc(c.name)} (${esc(c.city || 'HQ')}) ${c.gstin ? `— GST: ${esc(c.gstin)}` : ''}</option>
              `).join("")}
            </select>
          </div>
          <div id="ctrlInvCompanyBadge" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="badge badge-blue" id="ctrlInvGstinBadge">GST: Loading...</span>
            <span class="badge badge-gray" id="ctrlInvCityBadge">Location: Loading...</span>
          </div>
        </div>

        <!-- MULTI-BRANCH GST FAMILY SYNC BANNER -->
        <div id="ctrlMultiBranchInfo" style="display:none;margin-bottom:18px;"></div>

        <!-- CONFIGURED SERIES MATRIX OVERVIEW TABLE -->
        <div id="ctrlSeriesOverviewCard" style="background:var(--bg-card, rgba(255,255,255,0.03));border:1px solid var(--border-color, rgba(148,163,184,0.18));border-radius:10px;padding:14px 16px;margin-bottom:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <div>
              <div style="font-size:13.5px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
                <span>🗂️ Configured Invoice Series &amp; Sequences (Per Party Type &amp; Billing Type)</span>
              </div>
              <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">
                Each Party Type / Billing Type rule maintains its own independent format and continuous counter. Click ✏️ Configure on any series to edit, or add a new series rule.
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="badge badge-purple" id="ctrlSeriesCountBadge" style="font-size:11px;">Loading series...</span>
              <button type="button" id="ctrlNewSeriesRuleBtn" class="btn btn-sm btn-primary" style="font-size:11.5px;font-weight:700;padding:4px 11px;">➕ Add / Configure Series</button>
            </div>
          </div>
          <div class="table-container" style="overflow-x:auto;">
            <table class="data-table" style="font-size:12px;width:100%;">
              <thead>
                <tr>
                  <th>Party Type × Billing Type</th>
                  <th>Next Invoice Preview</th>
                  <th>Start # &amp; Effective Date</th>
                  <th>Active Invoices</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="ctrlSeriesMatrixTbody">
                <tr><td colspan="5" style="text-align:center;padding:12px;color:var(--text3);">Loading configured series...</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- SERIES EDITOR CONTAINER (COLLAPSED BY DEFAULT — OPENS ON CONFIGURE OR ADD NEW) -->
        <div id="ctrlSeriesEditorContainer" style="display:none;border:1.5px solid rgba(99,102,241,0.35);border-radius:12px;padding:16px;margin-bottom:20px;background:rgba(99,102,241,0.03);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid rgba(99,102,241,0.18);">
            <div style="font-size:13.5px;font-weight:700;color:var(--primary-light);display:flex;align-items:center;gap:8px;">
              <span>✏️ Series Rule Configuration Editor</span>
              <span id="ctrlEditingSeriesPill" class="badge badge-purple" style="font-size:11px;">Custom Series</span>
            </div>
            <button type="button" id="ctrlCloseSeriesEditorBtn" class="btn btn-sm btn-outline-secondary" style="font-size:11.5px;padding:4px 10px;font-weight:600;">✖️ Close Editor</button>
          </div>

        <!-- SERIES TARGET SELECTOR (PARTY TYPE × BILLING TYPE) -->
        <div style="background:linear-gradient(135deg,rgba(16,185,129,0.07),rgba(59,130,246,0.07));border:1.5px solid rgba(59,130,246,0.3);border-radius:10px;padding:14px 16px;margin-bottom:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <div style="font-size:13px;font-weight:700;color:var(--primary-light);display:flex;align-items:center;gap:6px;">
              <span>🎯 Select Party Type &amp; Billing Type Rule to Configure:</span>
            </div>
            <span id="ctrlInvRuleScopeStatus" class="badge badge-info" style="font-size:11px;">Loading rule scope...</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
            <div>
              <label style="font-size:11.5px;font-weight:600;color:var(--text2);display:block;margin-bottom:4px;">👤 Target Party / Recipient Type:</label>
              <select id="ctrlInvPartyType" class="form-control" style="font-weight:600;font-size:13px;background:var(--bg-primary);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:7px 10px;width:100%;">
                <option value="all">🌐 All Parties (Company Default)</option>
                <option value="customer">👤 Registered / Walk-in Customer</option>
                <option value="counter">⚡ Counter Customer (Quick Bill)</option>
                <option value="dealer">🏢 Registered Dealer</option>
                <option value="supplier">🏭 Registered Supplier</option>
              </select>
            </div>
            <div>
              <label style="font-size:11.5px;font-weight:600;color:var(--text2);display:block;margin-bottom:4px;">🧾 Target Billing / Supply Type:</label>
              <select id="ctrlInvBillingType" class="form-control" style="font-weight:600;font-size:13px;background:var(--bg-primary);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:7px 10px;width:100%;">
                <option value="all">📋 All Billing Types (Party Default)</option>
                <option value="Direct Sale">🛒 Direct Sale</option>
                <option value="Dealer Sale">🏢 Dealer Sale</option>
                <option value="Sub Dealer">🤝 Sub Dealer</option>
                <option value="Department Subsidy Scheme">🏛️ Department Subsidy Scheme</option>
                <option value="Custom Invoice">📄 Custom / Misc Invoice (Salary, Rent, Comm.)</option>
              </select>
            </div>
            <div>
              <label style="font-size:11.5px;font-weight:600;color:var(--text2);display:block;margin-bottom:4px;">🏷️ Series Label (Optional):</label>
              <input type="text" id="ctrlInvSeriesName" class="form-control" placeholder="e.g. Counter Quick Series, Dealer B2B" style="font-size:13px;background:var(--bg-primary);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:7px 10px;width:100%;">
            </div>
          </div>
          <div id="ctrlInvRuleInheritNotice" style="display:none;margin-top:10px;padding:8px 12px;border-radius:6px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.35);font-size:12px;color:var(--text1);justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <span id="ctrlInvRuleInheritText">No dedicated rule saved for this combination yet.</span>
            <button type="button" id="ctrlApplySuggestedPrefixBtn" class="btn btn-xs btn-outline-primary" style="display:none;font-size:11px;font-weight:700;padding:3px 10px;">✨ Use Suggested Prefix</button>
          </div>
        </div>

        <!-- QUICK PRESET BUTTONS -->
        <div style="margin-bottom:18px;">
          <div style="font-size:12px;font-weight:600;color:var(--text2);margin-bottom:8px;">⚡ Quick Format Presets (1-Click Setup):</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-outline-primary ctrlPresetBtn" data-preset="number_only" style="border-radius:6px;font-size:12px;padding:5px 12px;background:rgba(99,102,241,0.12);font-weight:700;border-color:#6366f1;">
              🔢 Pure Number Only (e.g. 1, 2, 3...)
            </button>
            <button type="button" class="btn btn-sm btn-outline-primary ctrlPresetBtn" data-preset="gst" style="border-radius:6px;font-size:12px;padding:5px 12px;">
              🏢 Standard Indian GST (PREFIX/26-27/0001)
            </button>
            <button type="button" class="btn btn-sm btn-outline-primary ctrlPresetBtn" data-preset="hyphen" style="border-radius:6px;font-size:12px;padding:5px 12px;">
              ⚡ Prefix & Hyphen (PREFIX-26-27-0001)
            </button>
            <button type="button" class="btn btn-sm btn-outline-primary ctrlPresetBtn" data-preset="monthly" style="border-radius:6px;font-size:12px;padding:5px 12px;">
              📊 Monthly ITR Series (PREFIX/26-27/11/0001)
            </button>
            <button type="button" class="btn btn-sm btn-outline-primary ctrlPresetBtn" data-preset="date" style="border-radius:6px;font-size:12px;padding:5px 12px;">
              📅 Date-Stamped (PREFIX301126-001)
            </button>
            <button type="button" class="btn btn-sm btn-outline-primary ctrlPresetBtn" data-preset="simple" style="border-radius:6px;font-size:12px;padding:5px 12px;">
              🔢 Simple Sequential (INV-0001)
            </button>
          </div>
        </div>

        <!-- FORM CONTROLS GRID -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:16px;margin-bottom:20px;">
          <!-- Field 1: From Date -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              📅 Effective "From Date" <span style="color:#ef4444;">*</span>
            </label>
            <input type="date" id="ctrlInvFromDate" class="form-control" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Format & sequence takes effect for invoices on or after this date.</span>
          </div>

          <!-- Field 2: From Invoice Number (Start Sequence) -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              🔢 Starting "From Invoice Number" <span style="color:#ef4444;">*</span>
            </label>
            <input type="number" id="ctrlInvStartNumber" class="form-control" min="1" step="1" value="1" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;font-weight:600;">
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Next invoice counter starts from this integer (e.g. 1, 101, 1001).</span>
          </div>

          <!-- Field 3: Prefix -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              🏷️ Invoice Prefix
            </label>
            <input type="text" id="ctrlInvPrefix" class="form-control" placeholder="e.g. GE, INV, ME, GEETHA" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;font-weight:600;">
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Business code, branch initials, or acronym.</span>
          </div>

          <!-- Field 4: Delimiter / Separator -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              ➗ Separator / Delimiter
            </label>
            <select id="ctrlInvSeparator" class="form-control" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
              <option value="/">Slash ( / ) — Recommended for GST</option>
              <option value="-">Hyphen ( - )</option>
              <option value="_">Underscore ( _ )</option>
              <option value="NONE">None / Direct Concatenation</option>
            </select>
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Character separating prefix, year, and sequence.</span>
          </div>

          <!-- Field 5: Year / Financial Year -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              📆 Financial / Calendar Year
            </label>
            <select id="ctrlInvYearFormat" class="form-control" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
              <option value="FY_SHORT">Indian Financial Year (e.g. 26-27) — GST Standard</option>
              <option value="FY_LONG">Indian FY Full (e.g. 2026-2027)</option>
              <option value="CAL_YEAR_YYYY">Calendar Year Full (e.g. 2026)</option>
              <option value="CAL_YEAR_YY">Calendar Year 2-Digit (e.g. 26)</option>
              <option value="NONE">None / Omit Year</option>
            </select>
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Indian FY auto-calculates April 1 – March 31.</span>
          </div>

          <!-- Field 6: Month Format -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              🗓️ Month Token (Optional)
            </label>
            <select id="ctrlInvMonthFormat" class="form-control" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
              <option value="NONE">None / Omit Month</option>
              <option value="MM">Numeric Month (01 – 12, e.g. 11)</option>
              <option value="MON">Short Month Name (e.g. NOV)</option>
            </select>
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Enables monthly partitioned ITR filing sequences.</span>
          </div>

          <!-- Field 7: Date Format -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              📅 Date (Day) Token (Optional)
            </label>
            <select id="ctrlInvDateFormat" class="form-control" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
              <option value="NONE">None / Omit Date</option>
              <option value="DDMMYY">DDMMYY (e.g. 301126)</option>
              <option value="DDMMYYYY">DDMMYYYY (e.g. 30112026)</option>
            </select>
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Legacy date-stamped invoice format.</span>
          </div>

          <!-- Field 8: Sequence Digits Padding -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              🔢 Number Padding (Zero Fill)
            </label>
            <select id="ctrlInvPaddingDigits" class="form-control" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
              <option value="4">4 Digits (e.g. 0001) — Recommended</option>
              <option value="3">3 Digits (e.g. 001)</option>
              <option value="5">5 Digits (e.g. 00001)</option>
              <option value="6">6 Digits (e.g. 000001)</option>
              <option value="0">No Padding (e.g. 1, 101, 1001)</option>
            </select>
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Maintains uniform width in ledgers and printouts.</span>
          </div>

          <!-- Field 9: Suffix -->
          <div>
            <label style="font-size:12px;font-weight:600;color:var(--text1);display:block;margin-bottom:4px;">
              🔖 Optional Suffix
            </label>
            <input type="text" id="ctrlInvSuffix" class="form-control" placeholder="e.g. /RJY, -A, or blank" style="background:var(--bg-card);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
            <span style="font-size:11px;color:var(--text3);display:block;margin-top:3px;">Appended at the end of the invoice number.</span>
          </div>
        </div>

        <!-- ADVANCED CUSTOM PATTERN OVERRIDE -->
        <div style="background:var(--bg-card, rgba(255,255,255,0.02));border:1px dashed var(--border-color, rgba(148,163,184,0.2));border-radius:10px;padding:14px;margin-bottom:20px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
            <label style="font-size:12px;font-weight:600;color:var(--text1);margin:0;">
              🛠️ Advanced Custom Template Pattern (Overrides standard dropdowns if populated):
            </label>
            <button type="button" id="ctrlClearTemplateBtn" class="btn btn-sm btn-ghost" style="font-size:11px;color:var(--text3);padding:2px 8px;">Clear Template (Use Dropdowns)</button>
          </div>
          <input type="text" id="ctrlInvCustomTemplate" class="form-control" placeholder="e.g. {PREFIX}/{FY}/{PAD} or {PREFIX}{DATE}-{PAD}" style="font-family:'Fira Code',Courier,monospace;font-weight:600;font-size:13px;background:var(--bg-primary);border:1px solid var(--border-color);color:var(--text1);border-radius:8px;padding:8px 12px;width:100%;">
          
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px;">
            <span style="font-size:11px;color:var(--text3);">Click token to insert:</span>
            <span class="badge badge-purple token-chip" data-token="{PREFIX}" style="cursor:pointer;" title="Insert {PREFIX}">{PREFIX}</span>
            <span class="badge badge-blue token-chip" data-token="{FY}" style="cursor:pointer;" title="Insert {FY} e.g. 26-27">{FY}</span>
            <span class="badge badge-blue token-chip" data-token="{FY_LONG}" style="cursor:pointer;" title="Insert {FY_LONG} e.g. 2026-2027">{FY_LONG}</span>
            <span class="badge badge-gray token-chip" data-token="{YEAR}" style="cursor:pointer;" title="Insert {YEAR} e.g. 2026">{YEAR}</span>
            <span class="badge badge-gray token-chip" data-token="{YY}" style="cursor:pointer;" title="Insert {YY} e.g. 26">{YY}</span>
            <span class="badge badge-orange token-chip" data-token="{MONTH}" style="cursor:pointer;" title="Insert {MONTH} e.g. 11">{MONTH}</span>
            <span class="badge badge-orange token-chip" data-token="{MON}" style="cursor:pointer;" title="Insert {MON} e.g. NOV">{MON}</span>
            <span class="badge badge-teal token-chip" data-token="{DATE}" style="cursor:pointer;" title="Insert {DATE} e.g. 301126">{DATE}</span>
            <span class="badge badge-green token-chip" data-token="{PAD}" style="cursor:pointer;" title="Insert {PAD} e.g. 0001">{PAD}</span>
            <span class="badge badge-green token-chip" data-token="{SEQ}" style="cursor:pointer;" title="Insert {SEQ} e.g. 1">{SEQ}</span>
            <span class="badge badge-gray token-chip" data-token="{SUFFIX}" style="cursor:pointer;" title="Insert {SUFFIX}">{SUFFIX}</span>
          </div>
        </div>

        <!-- LIVE DYNAMIC PREVIEW BANNER -->
        <div style="background:linear-gradient(135deg,rgba(99,102,241,0.08),rgba(168,85,247,0.06));border:1.5px solid rgba(99,102,241,0.3);border-radius:12px;padding:18px 20px;margin-bottom:20px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <div style="font-size:12px;font-weight:700;color:var(--primary-light);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">
                👁️ Live Next Generated Invoice Preview:
              </div>
              <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
                <div id="ctrlInvPreviewText" style="font-family:'Fira Code',Courier,monospace;font-size:24px;font-weight:800;color:#6366f1;background:var(--bg-primary);padding:8px 18px;border-radius:8px;border:1px solid rgba(99,102,241,0.4);display:inline-block;letter-spacing:1px;box-shadow:0 2px 8px rgba(99,102,241,0.15);">
                  Loading preview...
                </div>
                <div id="ctrlInvGstBadge" class="badge badge-green" style="font-size:12px;padding:6px 12px;font-weight:600;">
                  ✅ Indian GST Rule 46 Compliant
                </div>
              </div>
            </div>

            <div style="text-align:right;">
              <div id="ctrlInvLengthBadge" style="font-size:12px;font-weight:600;color:var(--text2);margin-bottom:4px;">
                Length: <strong id="ctrlInvLenNum">--</strong> / 16 chars
              </div>
              <div style="font-size:11px;color:var(--text3);">
                Indian GST Law: Max 16 alphanumeric &amp; special chars (-, /)
              </div>
            </div>
          </div>

          <div id="ctrlInvSeqStatus" style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(99,102,241,0.15);font-size:12px;color:var(--text2);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <span>ℹ️ Sequence will start from <strong>#1</strong> on <strong>2026-04-01</strong>.</span>
            <span>Active Invoices: <strong>0</strong></span>
          </div>
        </div>

        <!-- ACTION BUTTONS -->
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
          <button type="button" id="ctrlSaveInvFormatBtn" class="btn btn-primary" style="font-weight:700;padding:10px 22px;border-radius:8px;display:flex;align-items:center;gap:8px;">
            <span>💾 Save Invoice Number Format</span>
          </button>
          <button type="button" id="ctrlResetSeqBtn" class="btn btn-warning" style="font-weight:700;padding:10px 18px;border-radius:8px;display:flex;align-items:center;gap:8px;background:linear-gradient(135deg,#d97706,#f59e0b);color:#fff;border:none;">
            <span>🎯 Reset Next Invoice to Start Number</span>
          </button>
          <button type="button" id="ctrlResequenceBtn" class="btn btn-secondary" style="font-weight:600;padding:10px 18px;border-radius:8px;display:flex;align-items:center;gap:8px;">
            <span>🔁 Resequence Existing Invoices from Date</span>
          </button>
          <button type="button" id="ctrlRefreshInvBtn" class="btn btn-outline-secondary" style="font-size:13px;padding:9px 15px;border-radius:8px;">
            🔄 Refresh Preview
          </button>
        </div>
        <div style="margin-top:4px;">
          <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text2);cursor:pointer;user-select:none;">
            <input type="checkbox" id="ctrlAutoResequenceOnSave" checked style="width:16px;height:16px;cursor:pointer;accent-color:#6366f1;">
            <span>✅ Automatically re-align existing invoices from effective date to match this format &amp; start number on save</span>
          </label>
        </div>
        </div><!-- END #ctrlSeriesEditorContainer -->

        <!-- RECENT INVOICES & TEST INVOICE MANAGEMENT -->
        <div id="ctrlRecentInvoicesCard" style="background:var(--bg-card, rgba(255,255,255,0.02));border:1px solid var(--border-color, rgba(148,163,184,0.2));border-radius:10px;padding:16px;margin-bottom:20px;display:none;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
            <div style="font-size:13px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              <span>📑 Recent Invoices in this GST Family (Last 10 Records):</span>
            </div>
            <span style="font-size:11.5px;color:var(--text3);">Delete test invoices here to instantly restore starting sequence</span>
          </div>
          <div class="table-container" style="overflow-x:auto;">
            <table class="data-table" style="font-size:12px;width:100%;">
              <thead>
                <tr>
                  <th>Invoice Number</th>
                  <th>Party / Billing Series</th>
                  <th>Date</th>
                  <th>Grand Total</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="ctrlRecentInvoicesTbody">
                <tr><td colspan="5" style="text-align:center;padding:10px;color:var(--text3);">Loading recent invoices...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- SECTION 2: CAPITAL AMOUNT MODIFICATION POLICY -->
      <div class="card" style="background:var(--bg-primary);margin-bottom:24px;border-radius:12px;padding:22px;">
        <div style="font-weight:700;color:var(--primary-light);font-size:15px;margin-bottom:6px;">🔒 Capital Amount Modification Policy</div>
        <p style="font-size:13px;color:var(--text3);margin-bottom:14px;">
          When disabled, Accountants and Storeadmins cannot edit or overwrite the company capital entry. Only Superadmin can modify.
        </p>
        <div id="companyCapitalToggles">
          <div class="spinner"></div> Loading company toggles...
        </div>
      </div>

      <!-- SECTION 3: COMPANY TERMS / NOTES FOR ALL PAYMENT TYPES -->
      <div class="card" style="background:var(--bg-primary);margin-bottom:24px;border-radius:12px;padding:22px;">
        <div id="ctrlPaymentTermsContainer">
          <div class="spinner"></div> Loading payment terms editor...
        </div>
      </div>

      <!-- SECTION 4: INVOICE & DC MODIFICATION ALERT EMAIL CONFIG -->
      <div class="card" style="background:var(--bg-primary);margin-bottom:24px;border-radius:12px;padding:22px;border:1px solid rgba(245,158,11,0.3);">
        <div style="font-weight:700;color:var(--primary-light);font-size:15px;margin-bottom:6px;">🔔 Invoice &amp; Delivery Challan Modification Email Alerts</div>
        <p style="font-size:12.5px;color:var(--text3);margin-bottom:14px;">
          When any user edits Tax Invoice or Delivery Challan details, an audit entry is stored in <strong>System-Wide Action &amp; Audit Logs</strong> and an alert email is sent to active Superadmin accounts (or the fallback alert email below when Superadmin users do not have an email configured).
        </p>
        <div id="ctrlModAlertActiveSaBox" style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:10px 12px;font-size:12px;color:var(--text2);margin-bottom:14px;">
          Loading active Superadmin email recipients...
        </div>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;">
          <div style="flex:1;min-width:260px;">
            <label style="font-size:12px;font-weight:700;color:var(--text1);display:block;margin-bottom:4px;">📧 Fallback / Modification Alert Email Address</label>
            <input type="email" id="ctrlModAlertEmailInp" class="form-control" value="inspenox@gmail.com" placeholder="inspenox@gmail.com" style="width:100%;padding:8px 12px;border-radius:8px;">
          </div>
          <div style="padding-bottom:6px;">
            <label style="display:inline-flex;align-items:center;gap:7px;font-size:12.5px;color:var(--text2);cursor:pointer;">
              <input type="checkbox" id="ctrlModAlertAlwaysCcChk" style="width:16px;height:16px;accent-color:#f59e0b;">
              <span>Always CC this email even if Superadmin accounts have emails</span>
            </label>
          </div>
          <div>
            <button type="button" id="ctrlSaveModAlertBtn" class="btn btn-warning" style="font-weight:700;padding:8px 18px;border-radius:8px;">💾 Save Alert Email</button>
          </div>
        </div>
      </div>
    </div>
  `;

  // Render Payment Terms Editor for all payment modes per company
  const ctrlTermsEl = document.getElementById("ctrlPaymentTermsContainer");
  if (ctrlTermsEl && typeof window.mountPaymentTermsEditor === "function") {
    window.mountPaymentTermsEditor(ctrlTermsEl, defaultCompId, true);
  }

  // Render Capital Toggles
  const capContainer = document.getElementById("companyCapitalToggles");
  if (capContainer) {
    capContainer.innerHTML = (currentCompanies || []).map(c => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid rgba(148,163,184,0.1);">
        <div>
          <div style="font-weight:600;color:var(--text1);font-size:14px;">${esc(c.name)}</div>
          <div style="font-size:12px;color:var(--text3);">${esc(c.city || 'Location')} | GST: ${esc(c.gstin || 'N/A')}</div>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" class="ctrlCapitalToggle" data-id="${c.id}" ${c.capital_editable ? 'checked' : ''}>
          <span class="toggle-slider"></span>
        </label>
      </div>
    `).join("");

    capContainer.querySelectorAll(".ctrlCapitalToggle").forEach(chk => {
      chk.addEventListener("change", async () => {
        const cId = chk.dataset.id;
        const editable = chk.checked;
        const res = await fetch(`${API_BASE}/super?action=capital-toggle`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ company_id: cId, capital_editable: editable })
        });
        const d = await res.json();
        if (d.success) showToast(d.message, "success");
        else { showToast(d.error, "error"); chk.checked = !editable; }
      });
    });
  }

  // Load & Wire Modification Alert Email Config
  (async function loadModAlertCfg() {
    try {
      const r = await fetch(`${API_BASE}/super?action=get-modification-alert-config`, { headers: authHeaders() });
      const cfg = await r.json();
      if (!cfg || !cfg.success) return;
      const emInp = document.getElementById("ctrlModAlertEmailInp");
      const ccChk = document.getElementById("ctrlModAlertAlwaysCcChk");
      const saBox = document.getElementById("ctrlModAlertActiveSaBox");
      if (emInp && cfg.alert_email) emInp.value = cfg.alert_email;
      if (ccChk) ccChk.checked = cfg.always_cc_alert_email === true;
      if (saBox) {
        const saList = (cfg.active_superadmins || []).map(sa =>
          sa.email
            ? `<span class="badge badge-success" style="font-size:11px;margin-right:4px;">${esc(sa.username)}: ${esc(sa.email)}</span>`
            : `<span class="badge badge-warning" style="font-size:11px;margin-right:4px;">${esc(sa.username)}: (no email)</span>`
        ).join("");
        saBox.innerHTML = `
          <div><strong>Detected Superadmin Accounts:</strong> ${saList || '<span style="color:var(--text3);">None</span>'}</div>
          <div style="margin-top:4px;font-size:11.5px;color:var(--text3);">Current effective recipients: <strong>${esc((cfg.recipients || []).join(", ") || cfg.alert_email)}</strong></div>
        `;
      }
    } catch (_) {}
  })();

  document.getElementById("ctrlSaveModAlertBtn")?.addEventListener("click", async function () {
    const btn = this;
    const alertEmail = (document.getElementById("ctrlModAlertEmailInp")?.value || "").trim();
    const alwaysCc = document.getElementById("ctrlModAlertAlwaysCcChk")?.checked === true;
    if (!alertEmail || !alertEmail.includes("@")) {
      showToast("Please enter a valid notification email address.", "error");
      return;
    }
    setButtonLoading(btn, true, "Saving...");
    try {
      const res = await fetch(`${API_BASE}/super?action=save-modification-alert-config`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ alert_email: alertEmail, always_cc_alert_email: alwaysCc })
      });
      const d = await res.json();
      if (d.success) {
        showToast(d.message || "Modification alert email saved!", "success");
        const saBox = document.getElementById("ctrlModAlertActiveSaBox");
        if (saBox && d.recipients) {
          const saList = (d.active_superadmins || []).map(sa =>
            sa.email
              ? `<span class="badge badge-success" style="font-size:11px;margin-right:4px;">${esc(sa.username)}: ${esc(sa.email)}</span>`
              : `<span class="badge badge-warning" style="font-size:11px;margin-right:4px;">${esc(sa.username)}: (no email)</span>`
          ).join("");
          saBox.innerHTML = `
            <div><strong>Detected Superadmin Accounts:</strong> ${saList || '<span style="color:var(--text3);">None</span>'}</div>
            <div style="margin-top:4px;font-size:11.5px;color:var(--text3);">Current effective recipients: <strong>${esc((d.recipients || []).join(", ") || d.alert_email)}</strong></div>
          `;
        }
      } else {
        showToast(d.error || "Failed to save alert email", "error");
      }
    } catch (err) {
      showToast("Error: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // ═══════════════════════════════════════════════════════
  // CLIENT-SIDE INVOICE FORMAT LOGIC & LIVE PREVIEW ENGINE
  // ═══════════════════════════════════════════════════════

  function computeIndianFinancialYearClient(dateStr) {
    let d = new Date();
    if (dateStr) {
      if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
        const parts = dateStr.split('-');
        d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      } else {
        const p = new Date(dateStr);
        if (!isNaN(p.getTime())) d = p;
      }
    }
    const month = d.getMonth(); // 0=Jan, 3=Apr, 11=Dec
    const fullYear = d.getFullYear();
    const startYear = month >= 3 ? fullYear : fullYear - 1;
    const yy = String(startYear).slice(-2);
    const nextYY = String(startYear + 1).slice(-2);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const monNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

    return {
      fy_short: `${yy}-${nextYY}`,
      fy_long: `${startYear}-${startYear + 1}`,
      year_yyyy: String(fullYear),
      year_yy: String(fullYear).slice(-2),
      mm,
      mon: monNames[d.getMonth()],
      dd,
      ddmmyy: `${dd}${mm}${String(fullYear).slice(-2)}`,
      ddmmyyyy: `${dd}${mm}${fullYear}`
    };
  }

  function updateLiveInvoicePreview() {
    const fromDateVal = document.getElementById("ctrlInvFromDate")?.value || new Date().toISOString().split('T')[0];
    const startNumVal = parseInt(document.getElementById("ctrlInvStartNumber")?.value, 10) || 1;
    const prefixVal = (document.getElementById("ctrlInvPrefix")?.value || '').trim();
    const sepVal = document.getElementById("ctrlInvSeparator")?.value || '/';
    const yearFmt = document.getElementById("ctrlInvYearFormat")?.value || 'FY_SHORT';
    const monthFmt = document.getElementById("ctrlInvMonthFormat")?.value || 'NONE';
    const dateFmt = document.getElementById("ctrlInvDateFormat")?.value || 'NONE';
    const padInputVal = document.getElementById("ctrlInvPaddingDigits")?.value;
    const padDigits = (padInputVal !== undefined && padInputVal !== null && padInputVal !== "") ? parseInt(padInputVal, 10) : 0;
    const suffixVal = (document.getElementById("ctrlInvSuffix")?.value || '').trim();
    const customTpl = (document.getElementById("ctrlInvCustomTemplate")?.value || '').trim();

    const fyInfo = computeIndianFinancialYearClient(fromDateVal);
    const padStr = padDigits > 0 ? String(startNumVal).padStart(padDigits, '0') : String(startNumVal);

    let res = "";

    if (customTpl) {
      res = customTpl
        .replace(/{PREFIX}/gi, prefixVal)
        .replace(/{FY}/gi, fyInfo.fy_short)
        .replace(/{FY_LONG}/gi, fyInfo.fy_long)
        .replace(/{YEAR}/gi, fyInfo.year_yyyy)
        .replace(/{YY}/gi, fyInfo.year_yy)
        .replace(/{MONTH}/gi, fyInfo.mm)
        .replace(/{MON}/gi, fyInfo.mon)
        .replace(/{DATE}/gi, fyInfo.ddmmyy)
        .replace(/{DDMMYYYY}/gi, fyInfo.ddmmyyyy)
        .replace(/{PAD}/gi, padStr)
        .replace(/{SEQ}/gi, String(startNumVal))
        .replace(/{SUFFIX}/gi, suffixVal);
    } else {
      const parts = [];
      const sep = sepVal === 'NONE' ? '' : sepVal;

      if (prefixVal) parts.push(prefixVal);

      if (yearFmt === 'FY_SHORT') parts.push(fyInfo.fy_short);
      else if (yearFmt === 'FY_LONG') parts.push(fyInfo.fy_long);
      else if (yearFmt === 'CAL_YEAR_YYYY') parts.push(fyInfo.year_yyyy);
      else if (yearFmt === 'CAL_YEAR_YY') parts.push(fyInfo.year_yy);

      if (monthFmt === 'MM') parts.push(fyInfo.mm);
      else if (monthFmt === 'MON') parts.push(fyInfo.mon);

      if (dateFmt === 'DDMMYY') parts.push(fyInfo.ddmmyy);
      else if (dateFmt === 'DDMMYYYY') parts.push(fyInfo.ddmmyyyy);

      parts.push(padStr);

      res = parts.join(sep);
      if (sep) {
        const escSep = sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        res = res.replace(new RegExp(`${escSep}{2,}`, 'g'), sep);
      }
      if (suffixVal) {
        if (suffixVal.startsWith(sep) || !sep) res += suffixVal;
        else res += sep + suffixVal;
      }
    }

    const prevBox = document.getElementById("ctrlInvPreviewText");
    const lenNum = document.getElementById("ctrlInvLenNum");
    const gstBadge = document.getElementById("ctrlInvGstBadge");

    if (prevBox) prevBox.textContent = res || "INV-0001";
    if (lenNum) lenNum.textContent = String(res.length);

    if (gstBadge) {
      if (res.length <= 16) {
        gstBadge.className = "badge badge-green";
        gstBadge.innerHTML = `✅ Indian GST Compliant (${res.length}/16 chars)`;
      } else {
        gstBadge.className = "badge badge-danger";
        gstBadge.innerHTML = `⚠️ Exceeds 16 Chars (${res.length}/16) — Shorten for GSTR-1`;
      }
    }
  }

  function formatPartyBadgeHtml(pType) {
    const p = String(pType || 'all').toLowerCase();
    if (p === 'counter') return `<span class="badge badge-warning">⚡ Counter Quick Bill</span>`;
    if (p === 'customer') return `<span class="badge badge-blue">👤 Walk-in / Reg. Customer</span>`;
    if (p === 'dealer') return `<span class="badge badge-purple">🏢 Registered Dealer</span>`;
    if (p === 'supplier') return `<span class="badge badge-teal">🏭 Registered Supplier</span>`;
    return `<span class="badge badge-gray">🌐 All Parties (Default)</span>`;
  }

  function formatBillingBadgeHtml(bType) {
    const b = String(bType || 'all');
    if (b === 'all') return `<span class="badge badge-gray">All Billing Types</span>`;
    return `<span class="badge badge-info">${esc(b)}</span>`;
  }

  function computeSuggestedPrefix(pType, bType) {
    if (bType === 'Department Subsidy Scheme') return 'SUB';
    if (bType === 'Sub Dealer') return 'SD';
    if (bType === 'Dealer Sale') return 'DLR';
    if (bType === 'Custom Invoice') return 'MSC';
    if (pType === 'counter') return 'CNT';
    if (pType === 'dealer') return 'DLR';
    if (pType === 'supplier') return 'SUP';
    if (pType === 'customer') return 'CUST';
    return 'INV';
  }

  let activeEditSeriesKey = null;
  let cachedMatrixRules = [];

  // Load and apply company invoice settings (per Party Type & Billing Type)
  async function loadCompanyInvoiceFormat(cId, partyTypeArg = null, billingTypeArg = null, enterEditMode = false) {
    if (!cId) return;
    const editorBox = document.getElementById("ctrlSeriesEditorContainer");
    const editPill = document.getElementById("ctrlEditingSeriesPill");
    const pSel = document.getElementById("ctrlInvPartyType");
    const bSel = document.getElementById("ctrlInvBillingType");
    const pType = enterEditMode
      ? (partyTypeArg !== null ? partyTypeArg : (pSel?.value || 'all'))
      : 'all';
    const bType = enterEditMode
      ? (billingTypeArg !== null ? billingTypeArg : (bSel?.value || 'all'))
      : 'all';

    if (enterEditMode) {
      if (pSel) pSel.value = pType;
      if (bSel) bSel.value = bType;
    } else {
      activeEditSeriesKey = null;
      if (editorBox) editorBox.style.display = "none";
    }

    try {
      const matched = (currentCompanies || []).find(c => c.id == cId);
      const gstinBadge = document.getElementById("ctrlInvGstinBadge");
      const cityBadge = document.getElementById("ctrlInvCityBadge");
      if (gstinBadge) gstinBadge.textContent = matched?.gstin ? `GST: ${matched.gstin}` : 'GST: N/A';
      if (cityBadge) cityBadge.textContent = `Location: ${matched?.city || 'Main Branch'}`;

      const res = await fetch(`${API_BASE}/super?action=get-company-invoice-format&company_id=${cId}&party_type=${encodeURIComponent(pType)}&billing_type=${encodeURIComponent(bType)}`, {
        headers: authHeaders()
      });
      const d = await res.json();
      if (!d.success) {
        showToast(d.error || "Failed to load invoice format", "error");
        return;
      }

      const s = d.settings || {};
      const fam = d.family_info || {};
      const allRules = d.all_rules || [];
      cachedMatrixRules = allRules;

      if (enterEditMode) {
        activeEditSeriesKey = s.series_key || `${pType}::${bType}`;
        if (editorBox) editorBox.style.display = "block";
        if (editPill) {
          editPill.textContent = activeEditSeriesKey === 'all::all'
            ? '🌐 All Parties × All Billing (Default)'
            : `${pType.toUpperCase()} × ${bType}`;
        }
      } else {
        activeEditSeriesKey = null;
        if (editorBox) editorBox.style.display = "none";
      }

      const multiBranchBox = document.getElementById("ctrlMultiBranchInfo");

      if (multiBranchBox) {
        if (fam.is_multi_branch && fam.family_branches && fam.family_branches.length > 1) {
          multiBranchBox.style.display = "block";
          multiBranchBox.innerHTML = `
            <div style="background:rgba(99,102,241,0.08);border:1.5px solid rgba(99,102,241,0.3);border-radius:10px;padding:14px 16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <div style="font-size:13.5px;font-weight:700;color:var(--primary-light);display:flex;align-items:center;gap:6px;">
                  <span>🏢 Unified Multi-Branch GST Family (${fam.family_branches.length} Locations):</span>
                </div>
                <span class="badge badge-purple" style="font-size:11px;font-weight:700;">Unified Continuous GST Sequence</span>
              </div>
              <div style="font-size:12.5px;color:var(--text1);font-weight:600;margin:6px 0 4px 0;">
                ${fam.family_branches.map(b => `<span class="badge ${b.id == cId ? 'badge-blue' : 'badge-gray'}" style="margin-right:6px;font-size:11.5px;">${esc(b.name)} (${esc(b.city || 'Branch')})</span>`).join("")}
              </div>
              <p style="font-size:12px;color:var(--text3);margin:6px 0 10px 0;line-height:1.5;">
                Under Indian GST regulations, all entities registered under GSTIN <strong>${esc(fam.shared_gstin || matched?.gstin || 'N/A')}</strong> share configured invoice rules across branches for GSTR-1 &amp; ITR reporting.
                ${fam.is_inherited ? `<br><strong style="color:#10b981;">🔗 Currently inheriting rules from Parent Entity (${esc(fam.root_name)}).</strong>` : ''}
              </p>
              <label style="display:flex;align-items:center;gap:9px;font-size:12.5px;font-weight:600;color:var(--text1);cursor:pointer;user-select:none;background:var(--bg-primary);padding:8px 12px;border-radius:6px;border:1px solid rgba(99,102,241,0.25);">
                <input type="checkbox" id="ctrlApplyToAllBranches" checked style="width:16px;height:16px;cursor:pointer;accent-color:#6366f1;">
                <span>✅ Apply this format rule &amp; sequence to all ${fam.family_branches.length} branches sharing this GSTIN (Recommended)</span>
              </label>
            </div>
          `;
        } else {
          multiBranchBox.style.display = "none";
          multiBranchBox.innerHTML = "";
        }
      }

      // Render Configured Series Matrix Overview Table
      const matrixTbody = document.getElementById("ctrlSeriesMatrixTbody");
      const seriesCountBadge = document.getElementById("ctrlSeriesCountBadge");
      if (seriesCountBadge) {
        seriesCountBadge.textContent = `${allRules.length} Active Series Rule${allRules.length === 1 ? '' : 's'}`;
      }
      if (matrixTbody) {
        if (allRules.length > 0) {
          matrixTbody.innerHTML = allRules.map(r => {
            const isSelected = Boolean(activeEditSeriesKey) && (r.series_key === activeEditSeriesKey);
            const cleanSeriesLabel = (r.series_name && !(!r.is_default && r.series_name === 'Company Default Series'))
              ? r.series_name
              : '';
            return `
              <tr style="${isSelected ? 'background:rgba(99,102,241,0.08);outline:1.5px solid rgba(99,102,241,0.45);' : ''}">
                <td>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    ${formatPartyBadgeHtml(r.party_type)}
                    <span style="color:var(--text3);font-weight:700;">×</span>
                    ${formatBillingBadgeHtml(r.billing_type)}
                    ${cleanSeriesLabel ? `<span style="font-size:11px;color:var(--text2);font-weight:600;">(${esc(cleanSeriesLabel)})</span>` : ''}
                  </div>
                </td>
                <td>
                  <span class="badge badge-purple" style="font-weight:800;font-family:'Fira Code',Courier,monospace;font-size:12px;">${esc(r.preview_invoice_no)}</span>
                  <div style="font-size:10.5px;color:var(--text3);margin-top:2px;">Next Seq: #${r.next_seq}</div>
                </td>
                <td>
                  <div style="font-size:12px;font-weight:600;">Start: #${r.invoice_start_number || 1}</div>
                  <div style="font-size:11px;color:var(--text3);">From: ${esc(r.invoice_from_date || 'N/A')}</div>
                </td>
                <td style="font-weight:700;color:var(--text1);">${r.active_count || 0}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline-primary'} ctrlSelectSeriesBtn" data-party="${esc(r.party_type)}" data-billing="${esc(r.billing_type)}" style="padding:3px 9px;font-size:11px;">
                      ${isSelected ? '✅ Editing' : '✏️ Configure'}
                    </button>
                    ${!r.is_default ? `
                      <button type="button" class="btn btn-sm btn-outline-danger ctrlDeleteSeriesBtn" data-party="${esc(r.party_type)}" data-billing="${esc(r.billing_type)}" style="padding:3px 9px;font-size:11px;" title="Delete custom series rule">
                        🗑️ Delete
                      </button>
                    ` : ''}
                  </div>
                </td>
              </tr>
            `;
          }).join("");

          matrixTbody.querySelectorAll(".ctrlSelectSeriesBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              await loadCompanyInvoiceFormat(cId, btn.dataset.party, btn.dataset.billing, true);
              document.getElementById("ctrlSeriesEditorContainer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            });
          });

          matrixTbody.querySelectorAll(".ctrlDeleteSeriesBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              const p = btn.dataset.party;
              const b = btn.dataset.billing;
              if (!confirm(`Delete dedicated invoice series rule for [${p.toUpperCase()} × ${b}]?\n\nExisting invoices remain untouched, and future invoices for this combination will fall back to the Party/Company Default rule.`)) return;

              const applyFam = document.getElementById("ctrlApplyToAllBranches")
                ? document.getElementById("ctrlApplyToAllBranches").checked
                : true;
              setButtonLoading(btn, true, "Deleting...");
              try {
                const delRes = await fetch(`${API_BASE}/super?action=delete-company-invoice-series`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({
                    company_id: parseInt(cId, 10),
                    party_type: p,
                    billing_type: b,
                    apply_to_family: applyFam
                  })
                });
                const delData = await delRes.json();
                if (delData.success) {
                  showToast(delData.message || "Series rule deleted!", "success");
                  loadCompanyInvoiceFormat(cId, 'all', 'all', false);
                } else {
                  showToast(delData.error || "Failed to delete rule", "error");
                  setButtonLoading(btn, false);
                }
              } catch (err) {
                showToast("Delete error: " + err.message, "error");
                setButtonLoading(btn, false);
              }
            });
          });
        }
      }

      // Rule Scope Status & Inheritance Notice
      const scopeStatus = document.getElementById("ctrlInvRuleScopeStatus");
      const inheritNotice = document.getElementById("ctrlInvRuleInheritNotice");
      const inheritText = document.getElementById("ctrlInvRuleInheritText");
      const suggestBtn = document.getElementById("ctrlApplySuggestedPrefixBtn");
      const sNameInp = document.getElementById("ctrlInvSeriesName");

      if (scopeStatus) {
        if (s.series_key === 'all::all') {
          scopeStatus.className = "badge badge-purple";
          scopeStatus.textContent = "🏢 Company Default Fallback Series";
        } else if (s.exact_rule_exists) {
          scopeStatus.className = "badge badge-green";
          scopeStatus.textContent = `✅ Independent Active Rule (${s.series_key})`;
        } else {
          scopeStatus.className = "badge badge-warning";
          scopeStatus.textContent = "🆕 New Rule (Inheriting Fallback Until Saved)";
        }
      }

      const suggestedPfx = computeSuggestedPrefix(pType, bType);
      if (inheritNotice && inheritText) {
        if (!s.exact_rule_exists && s.series_key !== 'all::all') {
          inheritNotice.style.display = "flex";
          inheritText.innerHTML = `ℹ️ No custom rule saved yet for <strong>${esc(pType)} × ${esc(bType)}</strong> (currently inheriting format from <em>${esc(s.resolved_from_label || 'Company Default')}</em>). Set a unique Prefix below &amp; click <strong>Save Invoice Number Format</strong> to give it an independent counter.`;
          if (suggestBtn) {
            suggestBtn.style.display = "inline-block";
            suggestBtn.textContent = `✨ Use Suggested Prefix "${suggestedPfx}" & Separate Sequence`;
            suggestBtn.dataset.prefix = suggestedPfx;
          }
        } else {
          inheritNotice.style.display = "none";
        }
      }

      const fDate = document.getElementById("ctrlInvFromDate");
      const sNum = document.getElementById("ctrlInvStartNumber");
      const pFix = document.getElementById("ctrlInvPrefix");
      const sep = document.getElementById("ctrlInvSeparator");
      const yFmt = document.getElementById("ctrlInvYearFormat");
      const mFmt = document.getElementById("ctrlInvMonthFormat");
      const dFmt = document.getElementById("ctrlInvDateFormat");
      const pad = document.getElementById("ctrlInvPaddingDigits");
      const sFix = document.getElementById("ctrlInvSuffix");
      const tpl = document.getElementById("ctrlInvCustomTemplate");
      const seqStatus = document.getElementById("ctrlInvSeqStatus");

      if (sNameInp) sNameInp.value = s.series_name || '';
      if (fDate) fDate.value = s.invoice_from_date || new Date().toISOString().split('T')[0];
      if (sNum) sNum.value = s.invoice_start_number !== undefined && s.invoice_start_number !== null ? s.invoice_start_number : 1;
      if (pFix) pFix.value = (s.invoice_prefix !== undefined && s.invoice_prefix !== null) ? s.invoice_prefix : '';
      if (sep) sep.value = s.invoice_separator !== undefined && s.invoice_separator !== null ? s.invoice_separator : '/';
      if (yFmt) yFmt.value = s.invoice_year_format || 'NONE';
      if (mFmt) mFmt.value = s.invoice_month_format || 'NONE';
      if (dFmt) dFmt.value = s.invoice_date_format || 'NONE';
      if (pad) pad.value = s.invoice_padding_digits !== null && s.invoice_padding_digits !== undefined ? String(s.invoice_padding_digits) : '0';
      if (sFix) sFix.value = s.invoice_suffix || '';
      if (tpl) tpl.value = s.invoice_custom_template || '';

      if (seqStatus) {
        const seriesLabel = s.series_key === 'all::all' ? 'Company Default Series' : `${pType.toUpperCase()} × ${bType}`;
        seqStatus.innerHTML = `
          <span>ℹ️ Next sequence for <strong>${esc(seriesLabel)}</strong> will be <strong>#${d.next_seq || s.invoice_start_number || 1}</strong> (Preview: <strong>${esc(d.preview_invoice_no || '')}</strong>) on/after <strong>${s.invoice_from_date || 'configured date'}</strong>.</span>
          <span>Invoices in this Series: <strong>${d.active_invoices_count || 0}</strong></span>
        `;
      }

      // Render recent invoices in this GST family with series tags
      const recentCard = document.getElementById("ctrlRecentInvoicesCard");
      const recentTbody = document.getElementById("ctrlRecentInvoicesTbody");
      if (recentCard && recentTbody) {
        const recList = d.recent_invoices || [];
        if (recList.length > 0) {
          recentCard.style.display = "block";
          recentTbody.innerHTML = recList.map(inv => `
            <tr>
              <td>
                <span class="badge badge-purple" style="font-weight:700;font-family:'Fira Code',Courier,monospace;">${esc(inv.invoice_number)}</span>
              </td>
              <td>
                <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                  ${formatPartyBadgeHtml(inv.party_type || 'customer')}
                  ${formatBillingBadgeHtml(inv.billing_type || 'Direct Sale')}
                </div>
              </td>
              <td>${formatDate(inv.invoice_date || inv.created_at)}</td>
              <td style="font-weight:700;color:var(--text1);">${formatCurrency(inv.grand_total)}</td>
              <td>
                <button type="button" class="btn btn-sm btn-outline-warning ctrlEditRecentInvBtn" data-id="${inv.id}" data-saleid="${inv.sale_id || ''}" style="padding:3px 8px;font-size:11px;margin-right:4px;" title="Edit invoice details (Superadmin)">
                  ✏️ Edit
                </button>
                <button type="button" class="btn btn-sm btn-outline-danger ctrlDelRecentInvBtn" data-id="${inv.id}" data-num="${esc(inv.invoice_number)}" style="padding:3px 8px;font-size:11px;" title="Delete test invoice & restore sequence">
                  🗑️ Delete
                </button>
              </td>
            </tr>
          `).join("");

          if (window.applySuperadminTableAuditColumn) {
            window.applySuperadminTableAuditColumn(recentTbody, recList);
          }

          recentTbody.querySelectorAll(".ctrlEditRecentInvBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              if (window.openEditInvoiceModal) {
                window.openEditInvoiceModal(btn.dataset.id, btn.dataset.saleid, () => loadCompanyInvoiceFormat(cId, pType, bType, Boolean(activeEditSeriesKey)));
              } else {
                showToast("Invoice editor is loading or open in Invoices tab", "info");
              }
            });
          });

          recentTbody.querySelectorAll(".ctrlDelRecentInvBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              const invId = btn.dataset.id;
              const invNum = btn.dataset.num;
              if (!confirm(`Are you sure you want to delete Invoice ${invNum}?\n\nThis will remove the test invoice and re-align that series sequence automatically.`)) return;

              setButtonLoading(btn, true, "Deleting...");
              try {
                const r = await fetch(`${API_BASE}/super?action=delete-company-invoice&id=${invId}`, {
                  method: "POST",
                  headers: authHeaders()
                });
                const resData = await r.json();
                if (resData.success) {
                  showToast(resData.message || "Invoice deleted!", "success");
                  loadCompanyInvoiceFormat(cId, pType, bType, Boolean(activeEditSeriesKey));
                } else {
                  showToast(resData.error || "Failed to delete invoice", "error");
                  setButtonLoading(btn, false);
                }
              } catch (delErr) {
                showToast("Delete Error: " + delErr.message, "error");
                setButtonLoading(btn, false);
              }
            });
          });
        } else {
          recentCard.style.display = "none";
          recentTbody.innerHTML = "";
        }
      }

      updateLiveInvoicePreview();
    } catch (err) {
      console.error("loadCompanyInvoiceFormat error:", err);
    }
  }

  // Expose helper so Sales POS can deep-link Superadmin to configure a specific series rule
  window.openSuperPanelSeriesRule = (companyId, partyType = 'all', billingType = 'all') => {
    window._pendingSuperSeriesTarget = { companyId, partyType, billingType };
    if (window.switchTab) {
      window.switchTab('sa_controls');
    }
  };

  // Suggested prefix button handler
  const applySuggestedBtn = document.getElementById("ctrlApplySuggestedPrefixBtn");
  if (applySuggestedBtn) {
    applySuggestedBtn.addEventListener("click", () => {
      const pfx = applySuggestedBtn.dataset.prefix || computeSuggestedPrefix(
        document.getElementById("ctrlInvPartyType")?.value,
        document.getElementById("ctrlInvBillingType")?.value
      );
      const pFix = document.getElementById("ctrlInvPrefix");
      const sep = document.getElementById("ctrlInvSeparator");
      const pad = document.getElementById("ctrlInvPaddingDigits");
      const sNum = document.getElementById("ctrlInvStartNumber");
      const fDate = document.getElementById("ctrlInvFromDate");
      if (pFix) pFix.value = pfx;
      if (sep && sep.value === 'NONE') sep.value = '/';
      if (pad && pad.value === '0') pad.value = '3';
      if (sNum) sNum.value = '1';
      if (fDate) fDate.value = new Date().toISOString().split('T')[0];
      updateLiveInvoicePreview();
      showToast(`Prepared new independent series with prefix "${pfx}" starting at #1! Click Save to activate.`, "info");
    });
  }

  // Add New Party / Billing Rule & Close Editor buttons
  document.getElementById("ctrlNewSeriesRuleBtn")?.addEventListener("click", async () => {
    const cId = document.getElementById("ctrlInvCompanySelect")?.value;
    if (!cId) return;
    const candidates = [
      { p: 'counter', b: 'all' },
      { p: 'customer', b: 'Direct Sale' },
      { p: 'dealer', b: 'Dealer Sale' },
      { p: 'customer', b: 'Department Subsidy Scheme' },
      { p: 'supplier', b: 'Direct Sale' },
      { p: 'all', b: 'Custom Invoice' }
    ];
    const existingKeys = new Set((cachedMatrixRules || []).map(r => r.series_key));
    const pick = candidates.find(c => !existingKeys.has(`${c.p}::${c.b}`)) || { p: 'customer', b: 'Direct Sale' };
    await loadCompanyInvoiceFormat(cId, pick.p, pick.b, true);
    document.getElementById("ctrlSeriesEditorContainer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  document.getElementById("ctrlCloseSeriesEditorBtn")?.addEventListener("click", () => {
    const cId = document.getElementById("ctrlInvCompanySelect")?.value;
    loadCompanyInvoiceFormat(cId, 'all', 'all', false);
  });

  // Hook up Party Type & Billing Type rule selectors
  document.getElementById("ctrlInvPartyType")?.addEventListener("change", () => {
    const cId = document.getElementById("ctrlInvCompanySelect")?.value;
    const pT = document.getElementById("ctrlInvPartyType")?.value || 'all';
    const bT = document.getElementById("ctrlInvBillingType")?.value || 'all';
    loadCompanyInvoiceFormat(cId, pT, bT, true);
  });
  document.getElementById("ctrlInvBillingType")?.addEventListener("change", () => {
    const cId = document.getElementById("ctrlInvCompanySelect")?.value;
    const pT = document.getElementById("ctrlInvPartyType")?.value || 'all';
    const bT = document.getElementById("ctrlInvBillingType")?.value || 'all';
    loadCompanyInvoiceFormat(cId, pT, bT, true);
  });

  // Hook up change events for live preview updates
  [
    "ctrlInvFromDate", "ctrlInvStartNumber", "ctrlInvPrefix",
    "ctrlInvSeparator", "ctrlInvYearFormat", "ctrlInvMonthFormat",
    "ctrlInvDateFormat", "ctrlInvPaddingDigits", "ctrlInvSuffix",
    "ctrlInvCustomTemplate"
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", updateLiveInvoicePreview);
      el.addEventListener("change", updateLiveInvoicePreview);
    }
  });

  // Company select handler
  const compSelect = document.getElementById("ctrlInvCompanySelect");
  if (compSelect) {
    compSelect.addEventListener("change", () => {
      loadCompanyInvoiceFormat(compSelect.value, 'all', 'all', false);
    });
    // Initial load (respect deep link if triggered from Sales POS; otherwise start in clean non-edit overview)
    const pendingTarget = window._pendingSuperSeriesTarget;
    if (pendingTarget) {
      window._pendingSuperSeriesTarget = null;
      if (pendingTarget.companyId) compSelect.value = pendingTarget.companyId;
      loadCompanyInvoiceFormat(compSelect.value || defaultCompId, pendingTarget.partyType || 'counter', pendingTarget.billingType || 'Direct Sale', true);
    } else {
      loadCompanyInvoiceFormat(compSelect.value || defaultCompId, 'all', 'all', false);
    }
  }

  // Token chips click to insert into template
  document.querySelectorAll(".token-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      const token = chip.dataset.token;
      const tplInput = document.getElementById("ctrlInvCustomTemplate");
      if (tplInput && token) {
        const cur = tplInput.value;
        const start = tplInput.selectionStart || cur.length;
        const end = tplInput.selectionEnd || cur.length;
        tplInput.value = cur.slice(0, start) + token + cur.slice(end);
        tplInput.focus();
        tplInput.setSelectionRange(start + token.length, start + token.length);
        updateLiveInvoicePreview();
      }
    });
  });

  // Clear template button
  const clearTplBtn = document.getElementById("ctrlClearTemplateBtn");
  if (clearTplBtn) {
    clearTplBtn.addEventListener("click", () => {
      const tplInput = document.getElementById("ctrlInvCustomTemplate");
      if (tplInput) {
        tplInput.value = "";
        updateLiveInvoicePreview();
      }
    });
  }

  // Quick Presets buttons
  document.querySelectorAll(".ctrlPresetBtn").forEach(btn => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const pFix = document.getElementById("ctrlInvPrefix");
      const sep = document.getElementById("ctrlInvSeparator");
      const yFmt = document.getElementById("ctrlInvYearFormat");
      const mFmt = document.getElementById("ctrlInvMonthFormat");
      const dFmt = document.getElementById("ctrlInvDateFormat");
      const pad = document.getElementById("ctrlInvPaddingDigits");
      const sFix = document.getElementById("ctrlInvSuffix");
      const tpl = document.getElementById("ctrlInvCustomTemplate");

      const pType = document.getElementById("ctrlInvPartyType")?.value || 'all';
      const bType = document.getElementById("ctrlInvBillingType")?.value || 'all';
      const smartDefaultPrefix = (pType === 'all' && bType === 'all') ? 'GE' : computeSuggestedPrefix(pType, bType);

      if (tpl) tpl.value = "";
      if (sFix) sFix.value = "";

      if (preset === "number_only") {
        if (pFix) pFix.value = "";
        if (sep) sep.value = "NONE";
        if (yFmt) yFmt.value = "NONE";
        if (mFmt) mFmt.value = "NONE";
        if (dFmt) dFmt.value = "NONE";
        if (pad) pad.value = "0";
      } else if (preset === "gst") {
        if (pFix && !pFix.value) pFix.value = smartDefaultPrefix;
        if (sep) sep.value = "/";
        if (yFmt) yFmt.value = "FY_SHORT";
        if (mFmt) mFmt.value = "NONE";
        if (dFmt) dFmt.value = "NONE";
        if (pad) pad.value = "4";
      } else if (preset === "hyphen") {
        if (pFix && !pFix.value && (pType !== 'all' || bType !== 'all')) pFix.value = smartDefaultPrefix;
        if (sep) sep.value = "-";
        if (yFmt) yFmt.value = "FY_SHORT";
        if (mFmt) mFmt.value = "NONE";
        if (dFmt) dFmt.value = "NONE";
        if (pad) pad.value = "4";
      } else if (preset === "monthly") {
        if (pFix && !pFix.value && (pType !== 'all' || bType !== 'all')) pFix.value = smartDefaultPrefix;
        if (sep) sep.value = "/";
        if (yFmt) yFmt.value = "FY_SHORT";
        if (mFmt) mFmt.value = "MM";
        if (dFmt) dFmt.value = "NONE";
        if (pad) pad.value = "4";
      } else if (preset === "date") {
        if (pFix && !pFix.value && (pType !== 'all' || bType !== 'all')) pFix.value = smartDefaultPrefix;
        if (sep) sep.value = "-";
        if (yFmt) yFmt.value = "NONE";
        if (mFmt) mFmt.value = "NONE";
        if (dFmt) dFmt.value = "DDMMYY";
        if (pad) pad.value = "3";
      } else if (preset === "simple") {
        if (pFix && !pFix.value) pFix.value = smartDefaultPrefix === 'GE' ? 'INV' : smartDefaultPrefix;
        if (sep) sep.value = "-";
        if (yFmt) yFmt.value = "NONE";
        if (mFmt) mFmt.value = "NONE";
        if (dFmt) dFmt.value = "NONE";
        if (pad) pad.value = "4";
      }

      updateLiveInvoicePreview();
      showToast(`Applied preset: ${btn.textContent.trim().split(" ")[0]}`, "info");
    });
  });

  // Save Format configuration button
  const saveBtn = document.getElementById("ctrlSaveInvFormatBtn");
  if (saveBtn) {
    saveBtn.addEventListener("click", async () => {
      const cId = document.getElementById("ctrlInvCompanySelect")?.value;
      if (!cId) {
        showToast("Please select a company first", "error");
        return;
      }

      const pType = document.getElementById("ctrlInvPartyType")?.value || 'all';
      const bType = document.getElementById("ctrlInvBillingType")?.value || 'all';

      const applyFamily = document.getElementById("ctrlApplyToAllBranches")
        ? document.getElementById("ctrlApplyToAllBranches").checked
        : true;

      const autoReseq = document.getElementById("ctrlAutoResequenceOnSave")
        ? document.getElementById("ctrlAutoResequenceOnSave").checked
        : true;

      const payload = {
        company_id: parseInt(cId, 10),
        party_type: pType,
        billing_type: bType,
        series_name: (document.getElementById("ctrlInvSeriesName")?.value || '').trim() || null,
        apply_to_family: applyFamily,
        resequence_now: autoReseq,
        invoice_format_enabled: true,
        invoice_from_date: document.getElementById("ctrlInvFromDate")?.value || '2026-04-01',
        invoice_start_number: parseInt(document.getElementById("ctrlInvStartNumber")?.value, 10) || 1,
        invoice_prefix: (document.getElementById("ctrlInvPrefix")?.value || '').trim(),
        invoice_separator: document.getElementById("ctrlInvSeparator")?.value || '/',
        invoice_year_format: document.getElementById("ctrlInvYearFormat")?.value || 'FY_SHORT',
        invoice_month_format: document.getElementById("ctrlInvMonthFormat")?.value || 'NONE',
        invoice_date_format: document.getElementById("ctrlInvDateFormat")?.value || 'NONE',
        invoice_padding_digits: (() => {
          const pVal = document.getElementById("ctrlInvPaddingDigits")?.value;
          return (pVal !== undefined && pVal !== null && pVal !== "") ? parseInt(pVal, 10) : 0;
        })(),
        invoice_suffix: (document.getElementById("ctrlInvSuffix")?.value || '').trim() || null,
        invoice_custom_template: (document.getElementById("ctrlInvCustomTemplate")?.value || '').trim() || null
      };

      setButtonLoading(saveBtn, true);
      try {
        const res = await fetch(`${API_BASE}/super?action=save-company-invoice-format`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const d = await res.json();
        if (d.success) {
          showToast(d.message || "Invoice format saved successfully!", "success");
          loadCompanyInvoiceFormat(cId, 'all', 'all', false);
        } else {
          showToast(d.error || "Failed to save invoice format", "error");
        }
      } catch (err) {
        showToast("Save Error: " + err.message, "error");
      } finally {
        setButtonLoading(saveBtn, false);
      }
    });
  }

  // Reset sequence to starting number button
  const resetSeqBtn = document.getElementById("ctrlResetSeqBtn");
  if (resetSeqBtn) {
    resetSeqBtn.addEventListener("click", async () => {
      const cId = document.getElementById("ctrlInvCompanySelect")?.value;
      const pType = document.getElementById("ctrlInvPartyType")?.value || 'all';
      const bType = document.getElementById("ctrlInvBillingType")?.value || 'all';
      const matched = (currentCompanies || []).find(c => c.id == cId);
      const fromDate = document.getElementById("ctrlInvFromDate")?.value || new Date().toISOString().split('T')[0];
      const startNum = document.getElementById("ctrlInvStartNumber")?.value || '1';
      const prevText = document.getElementById("ctrlInvPreviewText")?.textContent || '';

      const confirmMsg = `🎯 Reset Invoice Sequence to #${startNum} for [${pType.toUpperCase()} × ${bType}] (${matched?.name || 'Company'})?\n\n` +
        `This will set this series counter to start from #${startNum} effective ${fromDate}.\n` +
        `Existing invoices in this series from ${fromDate} will be aligned to start at #${startNum} in format '${prevText}'. Other series remain untouched.\n\n` +
        `Do you want to proceed?`;

      if (!confirm(confirmMsg)) return;

      setButtonLoading(resetSeqBtn, true, "Resetting...");
      try {
        const res = await fetch(`${API_BASE}/super?action=reset-company-invoice-sequence`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            company_id: parseInt(cId, 10),
            party_type: pType,
            billing_type: bType,
            start_number: parseInt(startNum, 10),
            from_date: fromDate
          })
        });
        const d = await res.json();
        if (d.success) {
          showToast(d.message || `Sequence successfully reset to #${startNum}!`, "success");
          loadCompanyInvoiceFormat(cId, 'all', 'all', false);
        } else {
          showToast(d.error || "Reset failed", "error");
        }
      } catch (err) {
        showToast("Reset Error: " + err.message, "error");
      } finally {
        setButtonLoading(resetSeqBtn, false);
      }
    });
  }

  // Resequence existing invoices button
  const reseqBtn = document.getElementById("ctrlResequenceBtn");
  if (reseqBtn) {
    reseqBtn.addEventListener("click", async () => {
      const cId = document.getElementById("ctrlInvCompanySelect")?.value;
      const pType = document.getElementById("ctrlInvPartyType")?.value || 'all';
      const bType = document.getElementById("ctrlInvBillingType")?.value || 'all';
      const matched = (currentCompanies || []).find(c => c.id == cId);
      const fromDate = document.getElementById("ctrlInvFromDate")?.value || '2026-04-01';
      const startNum = document.getElementById("ctrlInvStartNumber")?.value || '1';
      const prevText = document.getElementById("ctrlInvPreviewText")?.textContent || '';

      const confirmMsg = `⚠️ Resequence Existing Invoices for [${pType.toUpperCase()} × ${bType}] (${matched?.name || 'Company'})?\n\n` +
        `This will resequence invoices in THIS series on or after ${fromDate} sequentially starting from #${startNum} in format '${prevText}'.\n\n` +
        `This ensures continuous, gap-free sequence numbering for monthly ITR / GSTR-1 submission without touching other series.\n\n` +
        `Do you want to proceed?`;

      if (!confirm(confirmMsg)) return;

      setButtonLoading(reseqBtn, true);
      try {
        const res = await fetch(`${API_BASE}/super?action=resequence-company-invoices`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            company_id: parseInt(cId, 10),
            party_type: pType,
            billing_type: bType,
            from_date: fromDate
          })
        });
        const d = await res.json();
        if (d.success) {
          showToast(d.message || `Resequenced ${d.updated_count || 0} invoices successfully!`, "success");
          loadCompanyInvoiceFormat(cId, 'all', 'all', false);
        } else {
          showToast(d.error || "Resequence failed", "error");
        }
      } catch (err) {
        showToast("Resequence Error: " + err.message, "error");
      } finally {
        setButtonLoading(reseqBtn, false);
      }
    });
  }

  // Refresh Preview button
  const refreshBtn = document.getElementById("ctrlRefreshInvBtn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      const cId = document.getElementById("ctrlInvCompanySelect")?.value;
      const pType = document.getElementById("ctrlInvPartyType")?.value || 'all';
      const bType = document.getElementById("ctrlInvBillingType")?.value || 'all';
      loadCompanyInvoiceFormat(cId, pType, bType, Boolean(activeEditSeriesKey));
      showToast("Invoice preview refreshed", "info");
    });
  }
}

// ═══════════════════════════════════════════════════
// 3. WORK MANAGEMENT (ACTIVITY & ONLINE STATUS MONITOR)
// ═══════════════════════════════════════════════════

async function renderWorkManagementUI(container) {
  const compId = selectedCompanyId || "all";
  container.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 style="font-size:18px;font-weight:600;color:var(--text1);">📡 Work Management & Employee Activity Status</h2>
          <p style="font-size:13px;color:var(--text3);margin-top:2px;">Real-time tracking of employee login activity, online session status, and daily attendance.</p>
        </div>
        <button class="btn btn-secondary" id="refreshWorkBtn">🔄 Refresh Status</button>
      </div>

      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Employee Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Company</th>
              <th>Attendance Status</th>
              <th>Check-in Time</th>
              <th>Last Activity</th>
              <th>Online Status</th>
            </tr>
          </thead>
          <tbody id="workTableBody">
            <tr><td colspan="8" style="text-align:center;padding:20px;"><div class="spinner"></div> Fetching activity logs...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px;">
        <div id="workInfo"></div>
        <div id="workPagination" class="pagination"></div>
      </div>
    </div>
  `;

  let workStatusLoader = null;

  async function fetchStatus() {
    if (!workStatusLoader) {
      workStatusLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "workTableBody",
        paginationContainer: "workPagination",
        infoContainer: "workInfo",
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3);">No activity logs found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/super?action=work-management-status&company_id=${compId}&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load status");
          const rows = data.users || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length
          };
        },
        renderRow: (u) => {
          const attBadge = u.attendance_status === 'exempt'
            ? 'badge-purple'
            : u.attendance_status === 'present'
            ? 'badge-success'
            : u.attendance_status === 'late'
            ? 'badge-warning'
            : 'badge-danger';

          const attLabel = u.attendance_status === 'exempt'
            ? '⚡ Exempt / Super Admin'
            : (u.attendance_status ? u.attendance_status.replace(/_/g, ' ').toUpperCase() : 'Not Checked-in');

          const unexpBtn = (u.role !== 'superadmin' && u.employee_id && u.attendance_status !== 'leave')
            ? `<button class="btn btn-xs btn-outline markUnexpLeaveSuperBtn" data-empid="${u.employee_id}" data-empname="${esc(u.employee_name || u.username)}" data-compid="${u.company_id || ''}" style="font-size:11px;padding:2px 6px;margin-left:6px;" title="Record Unexpected Leave">🚨 Put Leave</button>`
            : '';

          return `
            <tr>
              <td style="font-weight:600;color:var(--text1);">${esc(u.employee_name || u.username)}</td>
              <td>${esc(u.username)}</td>
              <td><span class="badge badge-purple">${esc(u.role.replace(/_/g, ' '))}</span></td>
              <td>${esc(u.company_name || 'Global')}</td>
              <td><span class="badge ${attBadge}">${esc(attLabel)}</span>${unexpBtn}</td>
              <td>${esc(u.login_time || '—')}</td>
              <td>${formatDateTime(u.last_login_at)}</td>
              <td>
                <span class="badge ${u.is_online ? 'badge-success' : 'badge-danger'}" style="display:inline-flex;align-items:center;gap:4px;">
                  <span style="width:8px;height:8px;border-radius:50%;background:${u.is_online ? '#10b981' : '#ef4444'};display:inline-block;"></span>
                  ${esc(u.status_label)}
                </span>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tbody = document.getElementById("workTableBody");
          if (!tbody) return;
          tbody.querySelectorAll(".markUnexpLeaveSuperBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              const empId = btn.dataset.empid;
              const empName = btn.dataset.empname || "Employee";
              const cId = btn.dataset.compid;
              if (!confirm(`Mark Unexpected Leave for ${empName} today?`)) return;
              if (btn.disabled) return;
              const origHtml = btn.innerHTML;
              btn.disabled = true;
              btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;

              try {
                const res = await fetch(`${API_BASE}/attendance?action=unexpected-leave`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({
                    company_id: cId,
                    employee_id: empId,
                    remarks: "Unexpected Leave marked by Admin"
                  })
                });
                const d = await res.json();
                if (d.success) {
                  showToast(d.message || `Unexpected Leave recorded for ${empName}!`, "success");
                  fetchStatus();
                } else {
                  showToast(d.error || "Failed to mark unexpected leave", "error");
                  btn.disabled = false;
                  btn.innerHTML = origHtml;
                }
              } catch (err) {
                showToast("Error: " + err.message, "error");
                btn.disabled = false;
                btn.innerHTML = origHtml;
              }
            });
          });
        }
      });
    }
    return await workStatusLoader.reload(1);
  }

  on("refreshWorkBtn", "click", async (e) => {
    const btn = e.target.closest("button") || document.getElementById("refreshWorkBtn");
    if (btn && btn.disabled) return;
    const origHtml = btn ? btn.innerHTML : "🔄 Refresh Status";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Refreshing...`;
    }
    try {
      await fetchStatus();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });
  fetchStatus();
}

// ═══════════════════════════════════════════════════
// 4. WORK SCHEDULE (TASK ASSIGNMENT & TRACKING)
// ═══════════════════════════════════════════════════

async function renderWorkScheduleUI(container) {
  const compId = selectedCompanyId || "all";
  container.innerHTML = `
    <!-- WORK TASK ASSIGNMENT SECTION -->
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 style="font-size:18px;font-weight:600;color:var(--text1);">📌 Assign & Track Employee Work Tasks</h2>
          <p style="font-size:13px;color:var(--text3);margin-top:2px;">Assign specific tasks, operational goals, and deadlines to employees across any company location.</p>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <input type="date" id="scheduleDateFilter" class="form-input" style="width:auto;" title="Filter by Date">
          <select id="scheduleStatusFilter" class="form-select" style="width:auto;">
            <option value="all">🌐 All Statuses</option>
            <option value="pending">⏳ Pending</option>
            <option value="in_progress">🚀 In Progress</option>
            <option value="completed">✅ Completed</option>
          </select>
          <button class="btn btn-secondary" id="refreshScheduleBtn">🔄 Refresh Tasks</button>
          <button class="btn btn-primary" id="openTaskModalBtn">+ Assign New Task</button>
        </div>
      </div>

      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Employee Name</th>
              <th>Company</th>
              <th>Task Title & Description</th>
              <th>Priority</th>
              <th>Due Date</th>
              <th>Assigned By</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="tasksTableBody">
            <tr><td colspan="9" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading assigned tasks...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px;">
        <div id="tasksInfo"></div>
        <div id="tasksPagination" class="pagination"></div>
      </div>
    </div>

    <!-- ASSIGN TASK MODAL -->
    <div class="modal-overlay" id="taskModal" style="display:none;">
      <div class="modal-box" style="max-width:550px;">
        <div class="modal-header">
          <h3>Assign Work Task to Employee</h3>
          <button class="modal-close" id="taskModalClose">&times;</button>
        </div>
        <form id="assignTaskForm">
          <div class="form-group">
            <label class="form-label">Assignee Company / Location *</label>
            <select id="taskCompId" class="form-select" required>
              <option value="all">🌐 All Companies / Global</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Assignee Employee / User *</label>
            <select id="taskEmpId" class="form-select" required>
              <option value="">-- Select Employee --</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Task Title *</label>
            <input type="text" id="taskTitle" class="form-input" placeholder="e.g. Conduct monthly inventory audit for Rotavators" required>
          </div>
          <div class="form-group">
            <label class="form-label">Task Description</label>
            <textarea id="taskDesc" class="form-input" style="min-height:80px;" placeholder="Detailed instructions or expectations..."></textarea>
          </div>
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group">
              <label class="form-label">Priority</label>
              <select id="taskPriority" class="form-select">
                <option value="low">🟢 Low</option>
                <option value="medium" selected>🟡 Medium</option>
                <option value="high">🟠 High</option>
                <option value="urgent">🔴 Urgent</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Target Due Date</label>
              <input type="date" id="taskDueDate" class="form-input" value="${today()}">
            </div>
          </div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-secondary" id="taskModalCancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Assign Task</button>
          </div>
        </form>
      </div>
    </div>
  `;

  let tasksTableLoader = null;

  async function fetchTasks() {
    if (!tasksTableLoader) {
      tasksTableLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "tasksTableBody",
        paginationContainer: "tasksPagination",
        infoContainer: "tasksInfo",
        emptyHtml: `<tr><td colspan="9" style="text-align:center;color:var(--text3);padding:20px;">No work tasks found. Click "+ Assign New Task" to create one.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const dateVal = document.getElementById("scheduleDateFilter") ? document.getElementById("scheduleDateFilter").value : "";
          const statusVal = document.getElementById("scheduleStatusFilter") ? document.getElementById("scheduleStatusFilter").value : "all";
          const qs = new URLSearchParams({ action: "tasks-list", company_id: compId, page, limit });
          if (dateVal) qs.set("date", dateVal);
          if (statusVal && statusVal !== 'all') qs.set("status", statusVal);

          const res = await fetch(`${API_BASE}/super?${qs.toString()}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to fetch tasks");
          const rows = data.tasks || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length
          };
        },
        renderRow: (t) => {
          const priorityBadge = t.priority === 'urgent' ? 'badge-error' : t.priority === 'high' ? 'badge-warning' : t.priority === 'medium' ? 'badge-info' : 'badge-neutral';
          const statusBadge = t.status === 'completed' ? 'badge-success' : t.status === 'in_progress' ? 'badge-warning' : 'badge-info';
          return `
            <tr>
              <td>#${t.id}</td>
              <td style="font-weight:600;color:var(--text1);">${esc(t.employee_name || 'Unassigned')}</td>
              <td>${esc(t.company_name || '—')}</td>
              <td>
                <div style="font-weight:600;color:var(--text1);">${esc(t.title)}</div>
                ${t.description ? `<div style="font-size:12px;color:var(--text3);margin-top:2px;">${esc(t.description)}</div>` : ''}
              </td>
              <td><span class="badge ${priorityBadge}">${esc(t.priority.toUpperCase())}</span></td>
              <td>${formatDate(t.due_date)}</td>
              <td>${esc(t.assigned_by_name || 'Admin')}</td>
              <td><span class="badge ${statusBadge}">${esc(t.status.replace(/_/g, ' ').toUpperCase())}</span></td>
              <td>
                <select class="form-select taskStatusSelect" data-id="${t.id}" style="padding:4px 8px;font-size:12px;">
                  <option value="pending" ${t.status === 'pending' ? 'selected' : ''}>Pending</option>
                  <option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                  <option value="completed" ${t.status === 'completed' ? 'selected' : ''}>Completed</option>
                </select>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tbody = document.getElementById("tasksTableBody");
          if (!tbody) return;
          tbody.querySelectorAll(".taskStatusSelect").forEach(sel => {
            sel.addEventListener("change", async () => {
              const taskId = sel.dataset.id;
              const status = sel.value;
              const res = await fetch(`${API_BASE}/super?action=task-update-status`, {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ task_id: taskId, status })
              });
              const d = await res.json();
              if (d.success) { showToast(d.message, "success"); fetchTasks(); }
              else showToast(d.error, "error");
            });
          });
        }
      });
    }
    return await tasksTableLoader.reload(1);
  }

  async function populateEmployeeSelect(targetCompanyId) {
    const sel = document.getElementById("taskEmpId");
    if (!sel) return;
    sel.innerHTML = `<option value="">Loading user accounts & employees...</option>`;
    try {
      const selectedCompany = targetCompanyId || "all";
      const res = await fetch(`${API_BASE}/super?action=assignees-list&company_id=${selectedCompany}`, { headers: authHeaders() });
      const data = await res.json();
      if (!data.success || !Array.isArray(data.assignees)) {
        sel.innerHTML = `<option value="">-- No Users Found --</option>`;
        return;
      }

      if (data.assignees.length === 0) {
        sel.innerHTML = `<option value="">-- No Users/Employees in Selected Company --</option>`;
      } else {
        sel.innerHTML = `<option value="">-- Select Assignee Employee / User --</option>` +
          data.assignees.map(a => {
            const roleLabel = a.role ? a.role.replace(/_/g, ' ') : 'employee';
            return `<option value="${a.user_id}" data-userid="${a.user_id}" data-empid="${a.employee_id || ''}">${esc(a.name)} (${esc(roleLabel)}) — ${esc(a.company_name)}</option>`;
          }).join("");
      }
    } catch (err) {
      sel.innerHTML = `<option value="">-- Failed to Load Assignees --</option>`;
    }
  }

  on("openTaskModalBtn", "click", () => {
    const taskCompSelect = document.getElementById("taskCompId");
    if (taskCompSelect) {
      taskCompSelect.innerHTML = `<option value="all">🌐 All Companies / Global</option>` +
        currentCompanies.map(c => `<option value="${c.id}" ${c.id == compId ? 'selected' : ''}>${esc(c.name)}</option>`).join("");
      populateEmployeeSelect(taskCompSelect.value);
    }
    document.getElementById("assignTaskForm").reset();
    document.getElementById("taskModal").style.display = "flex";
  });

  const taskCompSelectEl = document.getElementById("taskCompId");
  if (taskCompSelectEl) {
    taskCompSelectEl.addEventListener("change", (e) => {
      populateEmployeeSelect(e.target.value);
    });
  }

  on("taskModalClose", "click", () => { document.getElementById("taskModal").style.display = "none"; });
  on("taskModalCancel", "click", () => { document.getElementById("taskModal").style.display = "none"; });

  on("assignTaskForm", "submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "Assign Task";

    const taskCompVal = document.getElementById("taskCompId").value;
    const empSelect = document.getElementById("taskEmpId");
    const selectedOpt = empSelect.options[empSelect.selectedIndex];

    if (!selectedOpt || !selectedOpt.value) {
      showToast("Please select an assignee user or employee", "error");
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Assigning...`;
    }

    const userId = selectedOpt.getAttribute("data-userid");
    const empId = selectedOpt.getAttribute("data-empid");

    const payload = {
      company_id: taskCompVal === "all" ? null : parseInt(taskCompVal),
      user_id: userId ? parseInt(userId) : null,
      employee_id: empId ? parseInt(empId) : null,
      title: document.getElementById("taskTitle").value.trim(),
      description: document.getElementById("taskDesc").value.trim(),
      priority: document.getElementById("taskPriority").value,
      due_date: document.getElementById("taskDueDate").value,
    };

    try {
      const res = await fetch(`${API_BASE}/super?action=task-create`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message, "success");
        document.getElementById("taskModal").style.display = "none";
        fetchTasks();
      } else showToast(data.error || "Failed to assign task", "error");
    } catch (err) {
      showToast("Error: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });

  on("refreshScheduleBtn", "click", async (e) => {
    const btn = e.target.closest("button") || document.getElementById("refreshScheduleBtn");
    if (btn && btn.disabled) return;
    const origHtml = btn ? btn.innerHTML : "🔄 Refresh Tasks";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Refreshing...`;
    }
    try {
      await fetchTasks();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });

  const schedDateEl = document.getElementById("scheduleDateFilter");
  if (schedDateEl) schedDateEl.addEventListener("change", fetchTasks);

  const schedStatusEl = document.getElementById("scheduleStatusFilter");
  if (schedStatusEl) schedStatusEl.addEventListener("change", fetchTasks);

  fetchTasks();
}

// ═══════════════════════════════════════════════════════════════════════════
// RESTRICTED INSPENOX SUPERADMIN PAGES:
//   1. Security & Login Logs (sa_login_logs)
//   2. Server & API Monitor (sa_server_monitor)
// Protected by Inspenox Email + One-Time Gmail OTP (info@inspenox.in / inspenox@gmail.com)
// ═══════════════════════════════════════════════════════════════════════════

function getSecurityOtpToken() {
  const tok = sessionStorage.getItem(SEC_OTP_STORAGE_KEY) || "";
  if (tok === "__httponly__") return "";
  return tok;
}

function setSecurityOtpToken(tok) {
  if (tok && tok !== "__httponly__") sessionStorage.setItem(SEC_OTP_STORAGE_KEY, tok);
  else if (tok === "__httponly__") sessionStorage.setItem(SEC_OTP_STORAGE_KEY, "__httponly__");
  else sessionStorage.removeItem(SEC_OTP_STORAGE_KEY);
}

function securityAuthHeaders(extra = {}) {
  const tok = getSecurityOtpToken();
  return {
    ...authHeaders(),
    ...(tok ? { "X-Security-Token": tok } : {}),
    ...extra
  };
}

function formatMonitorBytes(bytesNum) {
  const b = Math.max(0, Number(bytesNum) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatSecDateTime(ts) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true
    });
  } catch (_) {
    return String(ts);
  }
}

async function fetchSecApi(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: securityAuthHeaders(options.headers || {})
  });
  const data = await res.json();
  if (res.status === 403 && data?.security_otp_required) {
    setSecurityOtpToken("");
    const err = new Error(data.error || "Security OTP session expired");
    err.security_otp_required = true;
    throw err;
  }
  return { res, data };
}

async function withInspenoxSecurityGate(container, { pageTitle, pageDesc, onUnlocked }) {
  container.innerHTML = `<div class="card" style="padding:36px;text-align:center;"><div class="spinner" style="margin:0 auto 12px;"></div><div style="color:var(--text2);font-size:13px;">Verifying Inspenox Security Clearance...</div></div>`;

  try {
    const res = await fetch(`${API_BASE}/super?action=security-access-status`, {
      headers: securityAuthHeaders()
    });
    const status = await res.json();

    if (!res.ok || !status.success || !status.eligible) {
      container.innerHTML = `
        <div class="card" style="max-width:560px;margin:28px auto;padding:34px;text-align:center;border:1.5px solid rgba(239,68,68,0.35);">
          <div style="font-size:44px;margin-bottom:10px;">⛔</div>
          <h3 style="margin:0 0 8px;color:var(--danger);font-size:18px;">Restricted Superadmin Access</h3>
          <p style="font-size:13.5px;color:var(--text2);line-height:1.6;">
            ${esc(status.reason || "These pages are restricted exclusively to Inspenox Superadmins (info@inspenox.in / inspenox@gmail.com).")}
          </p>
        </div>
      `;
      return;
    }

    if (status.verified) {
      await onUnlocked(status);
      return;
    }

    const allowedEmails = Array.isArray(status.allowed_emails) && status.allowed_emails.length
      ? status.allowed_emails
      : ["inspenox@gmail.com", "info@inspenox.in"];
    const defaultEmail = status.default_email || allowedEmails[0];

    container.innerHTML = `
      <div class="card" style="max-width:540px;margin:26px auto;padding:28px;border:1.5px solid rgba(99,102,241,0.35);border-radius:14px;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          <div style="width:46px;height:46px;border-radius:12px;background:linear-gradient(135deg,#4f46e5,#7c3aed);display:flex;align-items:center;justify-content:center;font-size:22px;color:#fff;">🔐</div>
          <div>
            <h3 style="margin:0;font-size:17px;font-weight:700;color:var(--text1);">Inspenox OTP Verification Required</h3>
            <div style="font-size:12px;color:var(--text3);margin-top:2px;">Unlocking: <strong>${esc(pageTitle)}</strong></div>
          </div>
        </div>
        <p style="font-size:12.5px;color:var(--text2);line-height:1.55;margin:0 0 16px;">
          ${esc(pageDesc)}
        </p>

        ${(!status.gmail_configured && !status.any_mailer_configured) ? `
          <div style="background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.4);color:#d97706;border-radius:8px;padding:10px 12px;font-size:12px;margin-bottom:14px;">
            ⚠️ <strong>Outgoing Mailer not configured yet:</strong> Set <code>INSPENOX_GMAIL_APP_PASSWORD</code> (or <code>INFO_INSPENOX_SMTP_PASSWORD</code>) in Vercel Environment Variables, or add an SMTP profile for <code>info@inspenox.in</code> / your company email in <strong>Marketing → Email Settings</strong>.
          </div>
        ` : (status.info_inspenox_configured || (status.company_smtp_count || 0) > 0) ? `
          <div style="background:rgba(37,99,235,0.08);border:1px solid rgba(37,99,235,0.25);color:#1d4ed8;border-radius:8px;padding:8px 12px;font-size:11.5px;margin-bottom:14px;">
            🛡️ <strong>Automatic Mailer Failover Ready:</strong> Primary <code>inspenox@gmail.com</code> (falls back automatically to ${status.info_inspenox_configured ? '<code>info@inspenox.in</code>' : ''}${status.info_inspenox_configured && (status.company_smtp_count || 0) > 0 ? ' / ' : ''}${(status.company_smtp_count || 0) > 0 ? 'Configured Company SMTP' : ''} if Gmail daily limit <code>550-5.4.5</code> is hit).
          </div>
        ` : ""}

        <div class="form-group" style="margin-bottom:14px;">
          <label class="form-label" style="font-weight:600;font-size:12.5px;">Authorized OTP Recipient Email</label>
          <select id="secOtpEmailSelect" class="form-select" style="font-weight:600;">
            ${allowedEmails.map(em => `<option value="${esc(em)}" ${em === defaultEmail ? "selected" : ""}>${esc(em)}</option>`).join("")}
          </select>
        </div>

        <div style="display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap;">
          <button type="button" id="secSendOtpBtn" class="btn btn-primary" style="font-weight:700;">📧 Send OTP Code</button>
          <span id="secOtpSendStatus" style="font-size:12px;color:var(--text3);"></span>
        </div>

        <div id="secOtpVerifyBox" style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:10px;padding:14px;">
          <label for="secOtpCodeInp" class="form-label" style="font-weight:600;font-size:12.5px;display:block;margin-bottom:6px;">Enter 6-Digit Security OTP</label>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <input type="text" id="secOtpCodeInp" class="form-input" maxlength="8" inputmode="numeric" placeholder="e.g. 482910" style="flex:1;min-width:160px;font-family:monospace;font-size:18px;font-weight:700;letter-spacing:4px;text-align:center;">
            <button type="button" id="secVerifyOtpBtn" class="btn btn-success" style="font-weight:700;">🔓 Verify &amp; Unlock</button>
          </div>
          <div id="secOtpErrBox" style="color:var(--danger);font-size:12px;margin-top:8px;min-height:16px;line-height:1.45;"></div>
        </div>
      </div>
    `;

    const sendBtn = document.getElementById("secSendOtpBtn");
    const statusLbl = document.getElementById("secOtpSendStatus");
    const errBox = document.getElementById("secOtpErrBox");
    const codeInp = document.getElementById("secOtpCodeInp");
    const verifyBtn = document.getElementById("secVerifyOtpBtn");

    sendBtn?.addEventListener("click", async () => {
      const targetEmail = document.getElementById("secOtpEmailSelect")?.value || defaultEmail;
      errBox.textContent = "";
      setButtonLoading(sendBtn, true, "Sending OTP...");
      try {
        const resOtp = await fetch(`${API_BASE}/super?action=security-otp-send`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ target_email: targetEmail })
        });
        const d = await resOtp.json();
        if (!resOtp.ok || !d.success) {
          errBox.textContent = d.error || "Failed to send OTP.";
          showToast(d.error || "Failed to send OTP", "error");
        } else {
          statusLbl.textContent = d.failover_used
            ? `Sent to ${d.sent_to} via fallback ${d.sent_from} (valid 10m)`
            : `Sent to ${d.sent_to} (valid 10m)`;
          statusLbl.style.color = "var(--success)";
          showToast(d.message || `OTP sent to ${d.sent_to}`, "success");
          codeInp?.focus();
        }
      } catch (err) {
        errBox.textContent = err.message;
      } finally {
        setButtonLoading(sendBtn, false, "📧 Resend OTP");
      }
    });

    const submitOtp = async () => {
      const code = (codeInp?.value || "").trim();
      if (!code) {
        errBox.textContent = "Please enter the OTP sent to Inspenox email.";
        return;
      }
      errBox.textContent = "";
      setButtonLoading(verifyBtn, true, "Verifying...");
      try {
        const resVer = await fetch(`${API_BASE}/super?action=security-otp-verify`, {
          method: "POST",
          credentials: "same-origin",
          headers: { ...authHeaders(), "X-Erp-Session-Mode": "httponly" },
          body: JSON.stringify({ otp_code: code })
        });
        const d = await resVer.json();
        if (!resVer.ok || !d.success || (!d.security_token && !d.cookie_auth)) {
          errBox.textContent = d.error || "Invalid or expired OTP.";
          showToast(d.error || "OTP verification failed", "error");
          return;
        }
        setSecurityOtpToken(d.cookie_auth ? "__httponly__" : d.security_token);
        showToast("Security pages unlocked!", "success");
        await withInspenoxSecurityGate(container, { pageTitle, pageDesc, onUnlocked });
      } catch (err) {
        errBox.textContent = err.message;
      } finally {
        setButtonLoading(verifyBtn, false, "🔓 Verify & Unlock");
      }
    };

    verifyBtn?.addEventListener("click", submitOtp);
    codeInp?.addEventListener("keyup", (e) => { if (e.key === "Enter") submitOtp(); });
  } catch (err) {
    container.innerHTML = `<div class="card" style="padding:28px;color:var(--danger);">Security check failed: ${esc(err.message)}</div>`;
  }
}

function renderSecuritySessionBanner(verifiedEmail, expiresAt, lockCallback) {
  const minsLeft = expiresAt ? Math.max(1, Math.round((expiresAt - Date.now()) / 60000)) : 30;
  return `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
      <span class="badge badge-success" style="font-size:11.5px;padding:4px 10px;">
        🔓 Inspenox Verified (${esc(verifiedEmail || "OTP")}) • ~${minsLeft}m left
      </span>
      <button type="button" class="btn btn-sm btn-secondary lockSecPagesBtn" style="font-weight:600;">🔒 Lock Security Pages</button>
    </div>
  `;
}

// ═══════════════════════════════════════════════════════════════════════════
// PAGE 1: SECURITY & LOGIN LOGS (IP TRACKING, 5-ATTEMPT LOCKOUT, UNBLOCK)
// ═══════════════════════════════════════════════════════════════════════════
async function renderSecurityLoginLogsPage(container) {
  await withInspenoxSecurityGate(container, {
    pageTitle: "Security, Login Logs & IP Lock Control",
    pageDesc: "View login IP addresses, failed-attempt lockouts, and unblock IPs/accounts.",
    onUnlocked: async (status) => {
      container.innerHTML = `
        <div class="card" style="margin-bottom:18px;padding:20px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
            <div>
              <h2 style="margin:0;font-size:18px;font-weight:700;color:var(--text1);">🔐 Security, Login Logs &amp; IP Protection</h2>
              <div style="font-size:12px;color:var(--text3);margin-top:2px;">Track login &amp; failed-attempt IP addresses, configure automatic lockout, and unblock restricted IPs.</div>
            </div>
            ${renderSecuritySessionBanner(status.verified_email, status.expires_at)}
          </div>

          <!-- KPI CARDS -->
          <div class="stats-grid" id="secLoginStatsGrid" style="margin-bottom:18px;">
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="secKpiLogins24">—</div><div class="stat-label">Logins (24h)</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="secKpiFailed24" style="color:var(--warning);">—</div><div class="stat-label">Wrong Attempts (24h)</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="secKpiBlockedActive" style="color:var(--danger);">—</div><div class="stat-label">Currently Blocked IPs</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="secKpiUniqueIps">—</div><div class="stat-label">Unique IPs (24h)</div></div></div>
          </div>

          <!-- POLICY SETTINGS BAR -->
          <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:10px;padding:16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
              <div style="font-weight:700;font-size:14px;color:var(--text1);">🛡️ Failed-Login Lockout Flexibility</div>
              <span class="badge badge-info" id="secPolicyStatusBadge">Loading policy...</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;align-items:end;">
              <div>
                <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;padding:8px 10px;background:var(--bg-primary);border:1px solid var(--border);border-radius:8px;">
                  <input type="checkbox" id="secProtEnabledChk" checked style="width:16px;height:16px;accent-color:#4f46e5;">
                  <span>Prevent login on wrong attempts</span>
                </label>
              </div>
              <div>
                <label class="form-label" style="font-size:11.5px;font-weight:700;">Max Wrong Attempts</label>
                <input type="number" id="secMaxAttemptsInp" class="form-input" min="2" max="50" value="5">
              </div>
              <div>
                <label class="form-label" style="font-size:11.5px;font-weight:700;">Lockout Scope</label>
                <select id="secLockScopeSel" class="form-select">
                  <option value="ip_only">Per IP Address (All Users)</option>
                  <option value="ip_and_user">Per IP + Username</option>
                </select>
              </div>
              <div>
                <label class="form-label" style="font-size:11.5px;font-weight:700;">Auto-Unlock After</label>
                <select id="secAutoUnlockSel" class="form-select">
                  <option value="0">Stay Blocked Until Manual Unblock</option>
                  <option value="15">15 Minutes</option>
                  <option value="30">30 Minutes</option>
                  <option value="60">1 Hour</option>
                  <option value="1440">24 Hours</option>
                </select>
              </div>
              <div style="display:flex;gap:8px;">
                <button type="button" id="secSavePolicyBtn" class="btn btn-primary" style="font-weight:700;width:100%;">💾 Save Policy</button>
              </div>
            </div>
          </div>
        </div>

        <!-- BLOCKED IPs & ACCOUNTS -->
        <div class="card" style="margin-bottom:18px;padding:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div>
              <h3 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);">🚫 Blocked IPs &amp; Failed-Attempt Trackers</h3>
              <div style="font-size:12px;color:var(--text3);">Unblock locked IPs/accounts immediately or manually block suspicious IPs.</div>
            </div>
            <div class="sec-filter-bar">
              <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;white-space:nowrap;">
                <input type="checkbox" id="secOnlyBlockedChk" checked> Only Currently Blocked
              </label>
              <input type="text" id="secBlockedSearchInp" class="form-input" placeholder="🔍 Search IP / Username...">
              <input type="text" id="secManualBlockIpInp" class="form-input" placeholder="IP to block (e.g. 1.2.3.4)">
              <button type="button" id="secManualBlockBtn" class="btn btn-sm btn-danger" style="font-weight:600;white-space:nowrap;">🚫 Block IP</button>
            </div>
          </div>
          <div class="table-container">
            <table class="data-table sec-logs-table">
              <thead>
                <tr>
                  <th>IP Address</th>
                  <th>Scope / Account</th>
                  <th>Wrong Attempts</th>
                  <th>Status</th>
                  <th>Reason</th>
                  <th>Last Attempt / Blocked At</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="secBlockedTableBody">
                <tr><td colspan="7" style="text-align:center;padding:18px;"><div class="spinner"></div> Loading blocked IPs...</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px 0;flex-wrap:wrap;gap:8px;">
            <div id="secBlockedInfo"></div>
            <div id="secBlockedPagination" class="pagination"></div>
          </div>
        </div>

        <!-- FULL LOGIN AUDIT LOGS -->
        <div class="card" style="padding:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <h3 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);">📜 Complete Login &amp; Security Audit Logs</h3>
            <div class="sec-filter-bar">
              <select id="secLogsEventSel" class="form-select">
                <option value="all">All Events</option>
                <option value="login_success">✅ Login Success</option>
                <option value="login_failed">❌ Login Failed</option>
                <option value="login_blocked">🚫 Login Blocked</option>
                <option value="ip_blocked">🛑 IP Locked / Banned</option>
                <option value="unblocked">🔓 IP Unblocked</option>
                <option value="otp_sent">📧 Security OTP Sent</option>
                <option value="otp_verified">🔐 Security OTP Verified</option>
                <option value="otp_failed">⚠️ Wrong Security OTP</option>
                <option value="logout">🚪 Logout</option>
              </select>
              <input type="date" id="secLogsFromDate" class="form-input sec-date-input" title="From Date">
              <input type="date" id="secLogsToDate" class="form-input sec-date-input" title="To Date">
              <input type="text" id="secLogsSearchInp" class="form-input" placeholder="🔍 IP, username, browser...">
              <button type="button" id="secLogsExportCsvBtn" class="btn btn-sm btn-secondary" style="font-weight:600;white-space:nowrap;">📥 Export CSV</button>
            </div>
          </div>
          <div class="table-container">
            <table class="data-table sec-logs-table">
              <thead>
                <tr>
                  <th>Time (IST)</th>
                  <th>Event</th>
                  <th>Username Attempted</th>
                  <th>Role / Company</th>
                  <th>IP Address</th>
                  <th>Device / Browser</th>
                  <th>Details / Reason</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="secLogsTableBody">
                <tr><td colspan="8" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading login audit logs...</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px 0;flex-wrap:wrap;gap:8px;">
            <div id="secLogsInfo"></div>
            <div id="secLogsPagination" class="pagination"></div>
          </div>
        </div>
      `;

      container.querySelector(".lockSecPagesBtn")?.addEventListener("click", () => {
        setSecurityOtpToken("");
        showToast("Security pages locked cleanly.", "info");
        renderSecurityLoginLogsPage(container);
      });

      const handleOtpExpired = (err) => {
        if (err && err.security_otp_required) {
          renderSecurityLoginLogsPage(container);
          return true;
        }
        return false;
      };

      async function loadSummaryAndPolicy() {
        try {
          const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-logs-summary`);
          if (!res.ok || !data.success) return;
          const s = data.summary || {};
          const p = data.policy || {};
          document.getElementById("secKpiLogins24").textContent = s.success_24h ?? 0;
          document.getElementById("secKpiFailed24").textContent = s.failed_24h ?? 0;
          document.getElementById("secKpiBlockedActive").textContent = s.active_blocked_count ?? 0;
          document.getElementById("secKpiUniqueIps").textContent = s.unique_ips_24h ?? 0;

          document.getElementById("secProtEnabledChk").checked = p.login_protection_enabled !== false;
          document.getElementById("secMaxAttemptsInp").value = p.max_wrong_attempts || 5;
          document.getElementById("secLockScopeSel").value = p.lockout_scope || "ip_only";
          document.getElementById("secAutoUnlockSel").value = String(p.auto_unlock_minutes || 0);
          const badge = document.getElementById("secPolicyStatusBadge");
          if (badge) {
            badge.className = `badge ${p.login_protection_enabled ? "badge-success" : "badge-warning"}`;
            badge.textContent = p.login_protection_enabled
              ? `ACTIVE (${p.max_wrong_attempts} wrong attempts • ${p.lockout_scope === "ip_only" ? "IP" : "IP+User"})`
              : "AUTO-LOCK DISABLED";
          }
        } catch (err) {
          handleOtpExpired(err);
        }
      }

      const blockedPager = window.createServerPagedTable({
        tbody: "secBlockedTableBody",
        paginationContainer: "secBlockedPagination",
        infoContainer: "secBlockedInfo",
        pageSize: 10,
        emptyHtml: `<tr><td colspan="7" style="text-align:center;padding:18px;color:var(--text3);">No blocked IPs or active wrong-attempt records found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const q = (document.getElementById("secBlockedSearchInp")?.value || "").trim();
          const onlyBlk = document.getElementById("secOnlyBlockedChk")?.checked ? "1" : "0";
          const { res, data } = await fetchSecApi(
            `${API_BASE}/super?action=security-blocked-list&page=${page}&limit=${limit}&only_blocked=${onlyBlk}&search=${encodeURIComponent(q)}`,
            { signal }
          );
          if (!res.ok || !data.success) throw new Error(data.error || "Failed to fetch blocked list");
          return { items: data.blocks || [], total: data.pagination?.total ?? (data.blocks || []).length };
        },
        renderRow: (b) => {
          const isBlk = Boolean(b.is_blocked);
          return `
            <tr>
              <td data-label="IP Address" style="font-family:monospace;font-weight:700;">${esc(b.ip_address)}</td>
              <td data-label="Scope / Account">${b.username_key === "__any__" ? `<span class="badge badge-outline">Entire IP</span>` : `<span class="badge badge-info">${esc(b.username_key)}</span>`}${b.last_username ? `<div style="font-size:11px;color:var(--text3);margin-top:2px;">Last: ${esc(b.last_username)}</div>` : ""}</td>
              <td data-label="Wrong Attempts"><span class="badge ${b.failed_attempts >= 5 ? "badge-danger" : "badge-warning"}">${b.failed_attempts || 0}</span></td>
              <td data-label="Status">${isBlk ? `<span class="badge badge-danger">🚫 BLOCKED</span>` : `<span class="badge badge-outline">Tracked (${b.failed_attempts})</span>`}</td>
              <td data-label="Reason" class="sec-wrap-cell" style="font-size:12px;">${esc(b.block_reason || "—")}</td>
              <td data-label="Last Attempt" style="font-size:11.5px;">
                <div>${formatSecDateTime(b.last_attempt_at || b.blocked_at)}</div>
                ${b.blocked_until ? `<div style="color:var(--warning);font-size:11px;">Until: ${formatSecDateTime(b.blocked_until)}</div>` : (isBlk ? `<div style="color:var(--danger);font-size:11px;">Manual Unblock Required</div>` : "")}
              </td>
              <td data-label="Actions" class="sec-action-cell">
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                  ${isBlk || b.failed_attempts > 0 ? `<button class="btn btn-sm btn-success secUnblockRowBtn" data-id="${b.id}" data-ip="${esc(b.ip_address)}">🔓 Unblock / Reset</button>` : ""}
                  ${!isBlk ? `<button class="btn btn-sm btn-danger secBlockIpRowBtn" data-ip="${esc(b.ip_address)}">🚫 Block IP</button>` : ""}
                </div>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tb = document.getElementById("secBlockedTableBody");
          if (!tb) return;
          tb.querySelectorAll(".secUnblockRowBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              setButtonLoading(btn, true, "Unblocking...");
              try {
                const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-ip-unblock`, {
                  method: "POST",
                  body: JSON.stringify({ id: btn.dataset.id, ip_address: btn.dataset.ip })
                });
                if (!res.ok || !data.success) throw new Error(data.error || "Unblock failed");
                showToast(data.message || "Unblocked!", "success");
                await Promise.all([loadSummaryAndPolicy(), blockedPager.reload(blockedPager.getCurrentPage()), logsPager.reload(logsPager.getCurrentPage())]);
              } catch (err) {
                if (!handleOtpExpired(err)) showToast(err.message, "error");
              }
            });
          });
          tb.querySelectorAll(".secBlockIpRowBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              setButtonLoading(btn, true, "Blocking...");
              try {
                const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-ip-block`, {
                  method: "POST",
                  body: JSON.stringify({ ip_address: btn.dataset.ip, reason: "Blocked manually from Security Logs" })
                });
                if (!res.ok || !data.success) throw new Error(data.error || "Block failed");
                showToast(data.message || "IP Blocked", "success");
                await Promise.all([loadSummaryAndPolicy(), blockedPager.reload(1), logsPager.reload(1)]);
              } catch (err) {
                if (!handleOtpExpired(err)) showToast(err.message, "error");
              }
            });
          });
        }
      });

      const logsPager = window.createServerPagedTable({
        tbody: "secLogsTableBody",
        paginationContainer: "secLogsPagination",
        infoContainer: "secLogsInfo",
        pageSize: 10,
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3);">No login or security events found matching filters.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const q = (document.getElementById("secLogsSearchInp")?.value || "").trim();
          const ev = document.getElementById("secLogsEventSel")?.value || "all";
          const fd = document.getElementById("secLogsFromDate")?.value || "";
          const td = document.getElementById("secLogsToDate")?.value || "";
          const params = new URLSearchParams({ action: "security-logs-list", page: String(page), limit: String(limit), event_type: ev });
          if (q) params.set("search", q);
          if (fd) params.set("from_date", fd);
          if (td) params.set("to_date", td);
          const { res, data } = await fetchSecApi(`${API_BASE}/super?${params.toString()}`, { signal });
          if (!res.ok || !data.success) throw new Error(data.error || "Failed to load login logs");
          return { items: data.logs || [], total: data.pagination?.total ?? (data.logs || []).length };
        },
        renderRow: (l) => {
          const evMap = {
            login_success: `<span class="badge badge-success">✅ Login OK</span>`,
            login_failed: `<span class="badge badge-warning">❌ Failed</span>`,
            login_blocked: `<span class="badge badge-danger">🚫 Blocked Login</span>`,
            ip_blocked: `<span class="badge badge-danger">🛑 IP Banned</span>`,
            unblocked: `<span class="badge badge-info">🔓 Unblocked</span>`,
            otp_sent: `<span class="badge badge-purple">📧 OTP Sent</span>`,
            otp_verified: `<span class="badge badge-success">🔐 OTP OK</span>`,
            otp_failed: `<span class="badge badge-danger">⚠️ Bad OTP</span>`,
            policy_updated: `<span class="badge badge-info">🛡️ Policy Saved</span>`,
            logout: `<span class="badge badge-outline">🚪 Logout</span>`
          };
          const evBadge = evMap[l.event_type] || `<span class="badge badge-outline">${esc(l.event_type)}</span>`;
          const canBlock = l.ip_address && l.ip_address !== "unknown";
          return `
            <tr>
              <td data-label="Time (IST)" class="sec-time-cell">${formatSecDateTime(l.created_at)}</td>
              <td data-label="Event">${evBadge}</td>
              <td data-label="Username" style="font-weight:600;">${esc(l.username_attempted || "—")}</td>
              <td data-label="Role / Company" style="font-size:12px;">${esc(l.role || "—")}${l.company_name ? `<div style="font-size:11px;color:var(--text3);">${esc(l.company_name)}</div>` : ""}</td>
              <td data-label="IP Address" style="font-family:monospace;font-weight:700;">
                ${esc(l.ip_address || "unknown")}
                ${l.ip_currently_blocked ? `<span class="badge badge-danger" style="font-size:10px;margin-left:4px;">LOCKED</span>` : ""}
              </td>
              <td data-label="Device / Browser" class="sec-wrap-cell" style="font-size:11.5px;" title="${esc(l.user_agent || "")}">${esc(l.device_summary || "—")}</td>
              <td data-label="Details / Reason" class="sec-wrap-cell" style="font-size:12px;">${esc(l.failure_reason || "—")}</td>
              <td data-label="Action" class="sec-action-cell">
                ${canBlock ? (
                  l.ip_currently_blocked
                    ? `<button class="btn btn-sm btn-success secLogUnblockBtn" data-ip="${esc(l.ip_address)}">🔓 Unblock IP</button>`
                    : `<button class="btn btn-sm btn-outline-danger secLogBlockBtn" data-ip="${esc(l.ip_address)}">🚫 Block IP</button>`
                ) : "—"}
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tb = document.getElementById("secLogsTableBody");
          if (!tb) return;
          tb.querySelectorAll(".secLogUnblockBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              setButtonLoading(btn, true, "Unblocking...");
              try {
                const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-ip-unblock`, {
                  method: "POST",
                  body: JSON.stringify({ ip_address: btn.dataset.ip })
                });
                if (!res.ok || !data.success) throw new Error(data.error || "Unblock failed");
                showToast(data.message || "IP Unblocked!", "success");
                await Promise.all([loadSummaryAndPolicy(), blockedPager.reload(1), logsPager.reload(logsPager.getCurrentPage())]);
              } catch (err) {
                if (!handleOtpExpired(err)) showToast(err.message, "error");
              }
            });
          });
          tb.querySelectorAll(".secLogBlockBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              if (!confirm(`Block all logins from IP ${btn.dataset.ip}?`)) return;
              setButtonLoading(btn, true, "Blocking...");
              try {
                const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-ip-block`, {
                  method: "POST",
                  body: JSON.stringify({ ip_address: btn.dataset.ip, reason: "Blocked manually from Login Audit Log" })
                });
                if (!res.ok || !data.success) throw new Error(data.error || "Block failed");
                showToast(data.message || "IP Blocked!", "success");
                await Promise.all([loadSummaryAndPolicy(), blockedPager.reload(1), logsPager.reload(logsPager.getCurrentPage())]);
              } catch (err) {
                if (!handleOtpExpired(err)) showToast(err.message, "error");
              }
            });
          });
        }
      });

      document.getElementById("secSavePolicyBtn")?.addEventListener("click", async function () {
        const btn = this;
        setButtonLoading(btn, true, "Saving...");
        try {
          const payload = {
            login_protection_enabled: document.getElementById("secProtEnabledChk")?.checked ?? true,
            max_wrong_attempts: parseInt(document.getElementById("secMaxAttemptsInp")?.value || "5", 10),
            lockout_scope: document.getElementById("secLockScopeSel")?.value || "ip_only",
            auto_unlock_minutes: parseInt(document.getElementById("secAutoUnlockSel")?.value || "0", 10)
          };
          const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-policy-save`, {
            method: "POST",
            body: JSON.stringify(payload)
          });
          if (!res.ok || !data.success) throw new Error(data.error || "Save failed");
          showToast(data.message || "Policy saved", "success");
          await Promise.all([loadSummaryAndPolicy(), logsPager.reload(1)]);
        } catch (err) {
          if (!handleOtpExpired(err)) showToast(err.message, "error");
        } finally {
          setButtonLoading(btn, false, "💾 Save Policy");
        }
      });

      document.getElementById("secManualBlockBtn")?.addEventListener("click", async function () {
        const btn = this;
        const ip = (document.getElementById("secManualBlockIpInp")?.value || "").trim();
        if (!ip) return showToast("Enter an IP address to block", "warning");
        setButtonLoading(btn, true, "Blocking...");
        try {
          const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-ip-block`, {
            method: "POST",
            body: JSON.stringify({ ip_address: ip, reason: "Manually blocked by Superadmin" })
          });
          if (!res.ok || !data.success) throw new Error(data.error || "Block failed");
          document.getElementById("secManualBlockIpInp").value = "";
          showToast(data.message, "success");
          await Promise.all([loadSummaryAndPolicy(), blockedPager.reload(1), logsPager.reload(1)]);
        } catch (err) {
          if (!handleOtpExpired(err)) showToast(err.message, "error");
        } finally {
          setButtonLoading(btn, false, "🚫 Block IP");
        }
      });

      let blkSearchT = null;
      document.getElementById("secBlockedSearchInp")?.addEventListener("input", () => {
        clearTimeout(blkSearchT);
        blkSearchT = setTimeout(() => blockedPager.reload(1), 300);
      });
      document.getElementById("secOnlyBlockedChk")?.addEventListener("change", () => blockedPager.reload(1));

      let logsSearchT = null;
      document.getElementById("secLogsSearchInp")?.addEventListener("input", () => {
        clearTimeout(logsSearchT);
        logsSearchT = setTimeout(() => logsPager.reload(1), 300);
      });
      document.getElementById("secLogsEventSel")?.addEventListener("change", () => logsPager.reload(1));
      document.getElementById("secLogsFromDate")?.addEventListener("change", () => logsPager.reload(1));
      document.getElementById("secLogsToDate")?.addEventListener("change", () => logsPager.reload(1));

      document.getElementById("secLogsExportCsvBtn")?.addEventListener("click", async function () {
        const btn = this;
        setButtonLoading(btn, true, "Exporting...");
        try {
          const q = (document.getElementById("secLogsSearchInp")?.value || "").trim();
          const ev = document.getElementById("secLogsEventSel")?.value || "all";
          const fd = document.getElementById("secLogsFromDate")?.value || "";
          const td = document.getElementById("secLogsToDate")?.value || "";
          const params = new URLSearchParams({ action: "security-logs-list", limit: "all", event_type: ev });
          if (q) params.set("search", q);
          if (fd) params.set("from_date", fd);
          if (td) params.set("to_date", td);
          const { res, data } = await fetchSecApi(`${API_BASE}/super?${params.toString()}`);
          if (!res.ok || !data.success) throw new Error(data.error || "Export failed");
          const rows = (data.logs || []).map(l => ({
            "Timestamp (IST)": formatSecDateTime(l.created_at),
            "Event": sanitizeCsvCell(l.event_type || ""),
            "Username Attempted": sanitizeCsvCell(l.username_attempted || ""),
            "Role": sanitizeCsvCell(l.role || ""),
            "Company": sanitizeCsvCell(l.company_name || ""),
            "IP Address": sanitizeCsvCell(l.ip_address || ""),
            "Device": sanitizeCsvCell(l.device_summary || ""),
            "Details": sanitizeCsvCell(l.failure_reason || "")
          }));
          if (window.XLSX && rows.length > 0) {
            const ws = XLSX.utils.json_to_sheet(rows);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Login Security Logs");
            XLSX.writeFile(wb, `Inspenox_Login_Logs_${new Date().toISOString().slice(0, 10)}.xlsx`);
          } else {
            showToast(rows.length === 0 ? "No log rows to export" : "XLSX exporter not loaded", "warning");
          }
        } catch (err) {
          if (!handleOtpExpired(err)) showToast(err.message, "error");
        } finally {
          setButtonLoading(btn, false, "📥 Export CSV");
        }
      });

      await Promise.allSettled([loadSummaryAndPolicy(), blockedPager.reload(1), logsPager.reload(1)]);
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// PAGE 2: SERVER REQUEST MONITOR & SYSTEM OPTIMIZATION METRICS
// ═══════════════════════════════════════════════════════════════════════════
async function renderServerMonitorPage(container) {
  let autoTimer = null;
  await withInspenoxSecurityGate(container, {
    pageTitle: "Server Request, Bandwidth & Security Monitor",
    pageDesc: "Monitor live API requests, response sizes, Neon DB query counts, slow endpoints, and security traffic.",
    onUnlocked: async (status) => {
      container.innerHTML = `
        <div class="card" style="margin-bottom:18px;padding:20px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
            <div>
              <h2 style="margin:0;font-size:18px;font-weight:700;color:var(--text1);">📡 Server Request, Optimization &amp; Security Monitor</h2>
              <div style="font-size:12px;color:var(--text3);margin-top:2px;">Inspect endpoint latency, payload network transfer, SQL query density, DB table sizes, and anomalous IP traffic.</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <select id="srvMonWindowSel" class="form-select" style="width:130px;font-size:12.5px;padding:6px 10px;font-weight:600;">
                <option value="1h">Last 1 Hour</option>
                <option value="24h" selected>Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
              <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;">
                <input type="checkbox" id="srvMonAutoRefreshChk"> Auto 30s
              </label>
              <button type="button" id="srvMonRefreshBtn" class="btn btn-sm btn-primary" style="font-weight:600;">🔄 Refresh</button>
              <button type="button" id="srvMonPruneBtn" class="btn btn-sm btn-warning" style="font-weight:600;" title="Delete request metrics older than 7 days to save Postgres storage">🧹 Prune &gt;7d</button>
              ${renderSecuritySessionBanner(status.verified_email, status.expires_at)}
            </div>
          </div>

          <div class="stats-grid" id="srvMonKpiGrid" style="margin-bottom:14px;">
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="srvKpiTotalReq">—</div><div class="stat-label" id="srvKpiReqSub">Total Requests</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="srvKpiLatency">—</div><div class="stat-label" id="srvKpiLatencySub">Avg / P95 Latency</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="srvKpiBytes" style="color:var(--primary);">—</div><div class="stat-label" id="srvKpiBytesSub">API Egress Transferred</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="srvKpiQueries">—</div><div class="stat-label" id="srvKpiQueriesSub">DB Queries / Avg DB ms</div></div></div>
            <div class="stat-card"><div class="stat-info"><div class="stat-value" id="srvKpiSecAlerts" style="color:var(--danger);">—</div><div class="stat-label" id="srvKpiSecSub">401/403/429 &amp; Errors</div></div></div>
          </div>

          <div id="srvRuntimeBar" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--text2);background:var(--bg-secondary);padding:10px 14px;border-radius:8px;border:1px solid var(--border);">
            Loading runtime telemetry...
          </div>
        </div>

        <!-- ENDPOINT OPTIMIZATION LEADERBOARD -->
        <div class="card" style="margin-bottom:18px;padding:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div>
              <h3 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);">⚡ Endpoint Optimization Leaderboard</h3>
              <div style="font-size:12px;color:var(--text3);">Pinpoint the heaviest network-transfer endpoints, slowest handlers, and N+1 SQL hotspots.</div>
            </div>
            <div class="sec-filter-bar">
              <select id="srvEpSortSel" class="form-select">
                <option value="total_bytes">Sort: Highest Network Egress</option>
                <option value="avg_ms">Sort: Slowest Avg Latency</option>
                <option value="avg_queries">Sort: Most DB Queries / Req</option>
                <option value="hits">Sort: Highest Hit Count</option>
                <option value="errors">Sort: Most 4xx/5xx Errors</option>
              </select>
              <input type="text" id="srvEpSearchInp" class="form-input" placeholder="🔍 Filter endpoint/action...">
            </div>
          </div>
          <div class="table-container">
            <table class="data-table sec-logs-table">
              <thead>
                <tr>
                  <th>Endpoint / Action</th>
                  <th>Hits</th>
                  <th>Avg Latency</th>
                  <th>Max Latency</th>
                  <th>Avg Queries / DB ms</th>
                  <th>Total Egress</th>
                  <th>Avg Payload</th>
                  <th>Errors (4xx/5xx)</th>
                </tr>
              </thead>
              <tbody id="srvEpTableBody">
                <tr><td colspan="8" style="text-align:center;padding:18px;"><div class="spinner"></div> Aggregating endpoints...</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px 0;flex-wrap:wrap;gap:8px;">
            <div id="srvEpInfo"></div>
            <div id="srvEpPagination" class="pagination"></div>
          </div>
        </div>

        <!-- DB TABLES & SUSPICIOUS IP SUMMARY -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:18px;margin-bottom:18px;">
          <div class="card" style="padding:18px;">
            <h3 style="margin:0 0 4px;font-size:15px;font-weight:700;color:var(--text1);">🗄️ Postgres Storage &amp; Index Health (Top 15 Tables)</h3>
            <div style="font-size:12px;color:var(--text3);margin-bottom:10px;">Review table size, live row count, and sequential vs index scans to optimize Neon compute &amp; storage.</div>
            <div class="table-container" style="max-height:360px;overflow-y:auto;">
              <table class="data-table sec-logs-table">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Live Rows</th>
                    <th>Disk Size</th>
                    <th>Seq Scans</th>
                    <th>Index Scans</th>
                  </tr>
                </thead>
                <tbody id="srvDbTablesBody">
                  <tr><td colspan="5" style="text-align:center;padding:16px;"><div class="spinner"></div></td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card" style="padding:18px;">
            <h3 style="margin:0 0 4px;font-size:15px;font-weight:700;color:var(--text1);">🛡️ Top Active &amp; Flagged IPs</h3>
            <div style="font-size:12px;color:var(--text3);margin-bottom:10px;">Monitor IPs hitting 401/403/429 rejections or heavy request traffic and block/unblock directly.</div>
            <div class="table-container" style="max-height:360px;overflow-y:auto;">
              <table class="data-table sec-logs-table">
                <thead>
                  <tr>
                    <th>IP Address</th>
                    <th>Requests</th>
                    <th>401/403/429</th>
                    <th>Egress</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody id="srvTopIpsBody">
                  <tr><td colspan="5" style="text-align:center;padding:16px;"><div class="spinner"></div></td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- LIVE REQUEST STREAM -->
        <div class="card" style="padding:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <h3 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);">📋 Server Request Stream</h3>
            <div class="sec-filter-bar">
              <select id="srvReqFilterSel" class="form-select">
                <option value="all">All Requests</option>
                <option value="slow">🐢 Slow Requests (&ge; 500ms)</option>
                <option value="heavy">📦 Heavy Payloads (&ge; 50KB)</option>
                <option value="security">🛡️ Security Rejects (401/403/429)</option>
                <option value="errors">❌ All Errors (4xx / 5xx)</option>
              </select>
              <input type="text" id="srvReqSearchInp" class="form-input" placeholder="🔍 Endpoint, action, IP, user, error...">
              <button type="button" id="srvReqExportBtn" class="btn btn-sm btn-secondary" style="font-weight:600;white-space:nowrap;">📥 Export CSV</button>
            </div>
          </div>
          <div class="table-container">
            <table class="data-table sec-logs-table">
              <thead>
                <tr>
                  <th>Time (IST)</th>
                  <th>Method &amp; Endpoint</th>
                  <th>Status</th>
                  <th>Latency / DB ms</th>
                  <th>SQL Queries</th>
                  <th>Payload Size</th>
                  <th>IP &amp; User</th>
                  <th>Error Note</th>
                </tr>
              </thead>
              <tbody id="srvReqTableBody">
                <tr><td colspan="8" style="text-align:center;padding:18px;"><div class="spinner"></div> Loading server request logs...</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px 0;flex-wrap:wrap;gap:8px;">
            <div id="srvReqInfo"></div>
            <div id="srvReqPagination" class="pagination"></div>
          </div>
        </div>
      `;

      const cleanupTimer = () => { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } };

      container.querySelector(".lockSecPagesBtn")?.addEventListener("click", () => {
        cleanupTimer();
        setSecurityOtpToken("");
        showToast("Security pages locked cleanly.", "info");
        renderServerMonitorPage(container);
      });

      const handleOtpExpired = (err) => {
        if (err && err.security_otp_required) {
          cleanupTimer();
          renderServerMonitorPage(container);
          return true;
        }
        return false;
      };

      const getWindow = () => document.getElementById("srvMonWindowSel")?.value || "24h";

      async function loadServerSummary() {
        try {
          const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-server-summary&window=${encodeURIComponent(getWindow())}`);
          if (!res.ok || !data.success) return;
          const k = data.kpis || {};
          const rt = data.runtime || {};

          document.getElementById("srvKpiTotalReq").textContent = (k.total_requests || 0).toLocaleString();
          document.getElementById("srvKpiReqSub").textContent = `Total Requests (${k.success_count || 0} OK)`;
          document.getElementById("srvKpiLatency").textContent = `${k.avg_duration_ms || 0} ms`;
          document.getElementById("srvKpiLatencySub").textContent = `P95: ${k.p95_duration_ms || 0} ms • Max: ${k.max_duration_ms || 0} ms`;
          document.getElementById("srvKpiBytes").textContent = formatMonitorBytes(k.total_response_bytes || 0);
          document.getElementById("srvKpiBytesSub").textContent = `Avg Payload: ${formatMonitorBytes(k.avg_response_bytes || 0)}/req`;
          document.getElementById("srvKpiQueries").textContent = `${k.avg_queries_per_req || 0} q/req`;
          document.getElementById("srvKpiQueriesSub").textContent = `Total SQL: ${Number(k.total_queries || 0).toLocaleString()} • DB: ${k.avg_db_ms || 0} ms`;
          document.getElementById("srvKpiSecAlerts").textContent = (k.security_reject_count || 0) + (k.server_5xx_count || 0);
          document.getElementById("srvKpiSecSub").textContent = `4xx: ${k.client_4xx_count || 0} • 5xx: ${k.server_5xx_count || 0} • Bad Logins: ${k.failed_logins_window || 0}`;

          document.getElementById("srvRuntimeBar").innerHTML = `
            <span>🟢 <strong>Node:</strong> ${esc(rt.node_version || "—")}</span>
            <span>📍 <strong>Region:</strong> ${esc(rt.region || "local")}</span>
            <span>🧠 <strong>Memory:</strong> ${rt.heap_used_mb || 0} MB Heap / ${rt.rss_mb || 0} MB RSS</span>
            <span>⏱️ <strong>Process Uptime:</strong> ${Math.floor((rt.uptime_seconds || 0) / 60)}m ${(rt.uptime_seconds || 0) % 60}s</span>
          `;

          const dbBody = document.getElementById("srvDbTablesBody");
          const tbls = data.db_tables || [];
          dbBody.innerHTML = tbls.length === 0
            ? `<tr><td colspan="5" style="text-align:center;padding:14px;color:var(--text3);">No table statistics available.</td></tr>`
            : tbls.map(t => `
              <tr>
                <td data-label="Table" class="sec-wrap-cell" style="font-family:monospace;font-weight:600;">${esc(t.table_name)}</td>
                <td data-label="Live Rows">${Number(t.live_rows || 0).toLocaleString()}</td>
                <td data-label="Disk Size" style="font-weight:600;">${formatMonitorBytes(t.total_bytes || 0)}</td>
                <td data-label="Seq Scans" style="${Number(t.seq_scan) > 5000 && Number(t.seq_scan) > Number(t.idx_scan || 0) * 5 ? "color:var(--warning);font-weight:700;" : ""}">${Number(t.seq_scan || 0).toLocaleString()}</td>
                <td data-label="Index Scans">${Number(t.idx_scan || 0).toLocaleString()}</td>
              </tr>
            `).join("");

          const ipsBody = document.getElementById("srvTopIpsBody");
          const topIps = data.top_ips || [];
          ipsBody.innerHTML = topIps.length === 0
            ? `<tr><td colspan="5" style="text-align:center;padding:14px;color:var(--text3);">No IP traffic recorded in this window yet.</td></tr>`
            : topIps.map(ip => `
              <tr>
                <td data-label="IP Address" style="font-family:monospace;font-weight:700;">
                  ${esc(ip.ip_address)}
                  ${ip.is_blocked ? `<span class="badge badge-danger" style="font-size:10px;margin-left:4px;">BLOCKED</span>` : ""}
                </td>
                <td data-label="Requests">${ip.request_count || 0}</td>
                <td data-label="401/403/429"><span class="badge ${(ip.security_hits || 0) > 0 ? "badge-danger" : "badge-outline"}">${ip.security_hits || 0}</span></td>
                <td data-label="Egress">${formatMonitorBytes(ip.total_bytes || 0)}</td>
                <td data-label="Action" class="sec-action-cell">
                  ${ip.is_blocked
                    ? `<button class="btn btn-sm btn-success srvUnblockIpBtn" data-ip="${esc(ip.ip_address)}">🔓 Unblock</button>`
                    : `<button class="btn btn-sm btn-outline-danger srvBlockIpBtn" data-ip="${esc(ip.ip_address)}">🚫 Block</button>`
                  }
                </td>
              </tr>
            `).join("");

          ipsBody.querySelectorAll(".srvBlockIpBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              if (!confirm(`Block IP ${btn.dataset.ip} from logging in?`)) return;
              setButtonLoading(btn, true, "...");
              try {
                const { res: br, data: bd } = await fetchSecApi(`${API_BASE}/super?action=security-ip-block`, {
                  method: "POST",
                  body: JSON.stringify({ ip_address: btn.dataset.ip, reason: "Flagged in Server Monitor" })
                });
                if (!br.ok || !bd.success) throw new Error(bd.error || "Block failed");
                showToast(bd.message, "success");
                loadServerSummary();
              } catch (err) {
                if (!handleOtpExpired(err)) showToast(err.message, "error");
              }
            });
          });
          ipsBody.querySelectorAll(".srvUnblockIpBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              setButtonLoading(btn, true, "...");
              try {
                const { res: ur, data: ud } = await fetchSecApi(`${API_BASE}/super?action=security-ip-unblock`, {
                  method: "POST",
                  body: JSON.stringify({ ip_address: btn.dataset.ip })
                });
                if (!ur.ok || !ud.success) throw new Error(ud.error || "Unblock failed");
                showToast(ud.message, "success");
                loadServerSummary();
              } catch (err) {
                if (!handleOtpExpired(err)) showToast(err.message, "error");
              }
            });
          });
        } catch (err) {
          handleOtpExpired(err);
        }
      }

      const epPager = window.createServerPagedTable({
        tbody: "srvEpTableBody",
        paginationContainer: "srvEpPagination",
        infoContainer: "srvEpInfo",
        pageSize: 10,
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:18px;color:var(--text3);">No endpoint metrics captured in this window yet.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const q = (document.getElementById("srvEpSearchInp")?.value || "").trim();
          const sortBy = document.getElementById("srvEpSortSel")?.value || "total_bytes";
          const params = new URLSearchParams({ action: "security-endpoint-stats", window: getWindow(), page: String(page), limit: String(limit), sort_by: sortBy });
          if (q) params.set("search", q);
          const { res, data } = await fetchSecApi(`${API_BASE}/super?${params.toString()}`, { signal });
          if (!res.ok || !data.success) throw new Error(data.error || "Failed to load endpoint stats");
          return { items: data.endpoints || [], total: data.pagination?.total ?? (data.endpoints || []).length };
        },
        renderRow: (e) => `
          <tr>
            <td data-label="Endpoint / Action" class="sec-wrap-cell">
              <div style="font-family:monospace;font-weight:700;font-size:12.5px;">${esc(e.endpoint)}</div>
              ${e.action ? `<div style="font-size:11px;color:var(--primary);">action=${esc(e.action)}</div>` : ""}
            </td>
            <td data-label="Hits" style="font-weight:700;">${Number(e.hits || 0).toLocaleString()}</td>
            <td data-label="Avg Latency" style="${(e.avg_ms || 0) >= 500 ? "color:var(--warning);font-weight:700;" : ""}">${e.avg_ms || 0} ms</td>
            <td data-label="Max Latency">${e.max_ms || 0} ms</td>
            <td data-label="Avg Queries / DB"><strong>${e.avg_queries || 0}</strong> q (${e.avg_db_ms || 0} ms)</td>
            <td data-label="Total Egress" style="font-weight:700;color:var(--primary);">${formatMonitorBytes(e.total_bytes || 0)}</td>
            <td data-label="Avg Payload">${formatMonitorBytes(e.avg_bytes || 0)}</td>
            <td data-label="Errors">${(e.error_count || 0) > 0 ? `<span class="badge badge-danger">${e.error_count}</span>` : `<span class="badge badge-success">0</span>`}</td>
          </tr>
        `
      });

      const reqPager = window.createServerPagedTable({
        tbody: "srvReqTableBody",
        paginationContainer: "srvReqPagination",
        infoContainer: "srvReqInfo",
        pageSize: 10,
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:18px;color:var(--text3);">No requests found matching filters.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const q = (document.getElementById("srvReqSearchInp")?.value || "").trim();
          const f = document.getElementById("srvReqFilterSel")?.value || "all";
          const params = new URLSearchParams({ action: "security-request-logs", window: getWindow(), page: String(page), limit: String(limit), filter: f });
          if (q) params.set("search", q);
          const { res, data } = await fetchSecApi(`${API_BASE}/super?${params.toString()}`, { signal });
          if (!res.ok || !data.success) throw new Error(data.error || "Failed to load request stream");
          return { items: data.requests || [], total: data.pagination?.total ?? (data.requests || []).length };
        },
        renderRow: (r) => {
          const st = Number(r.status_code || 200);
          const stClass = st >= 500 ? "badge-danger" : (st >= 400 ? "badge-warning" : "badge-success");
          return `
            <tr>
              <td data-label="Time (IST)" class="sec-time-cell">${formatSecDateTime(r.created_at)}</td>
              <td data-label="Endpoint" class="sec-wrap-cell">
                <span class="badge badge-outline" style="font-size:10.5px;">${esc(r.method || "GET")}</span>
                <span style="font-family:monospace;font-weight:600;margin-left:4px;">${esc(r.endpoint)}</span>
                ${r.action ? `<div style="font-size:11px;color:var(--primary);">action=${esc(r.action)}</div>` : ""}
              </td>
              <td data-label="Status"><span class="badge ${stClass}">${st}</span></td>
              <td data-label="Latency / DB">${r.duration_ms || 0} ms <span style="color:var(--text3);font-size:11px;">(${r.db_ms || 0}db)</span></td>
              <td data-label="SQL Queries">${r.query_count || 0}</td>
              <td data-label="Payload" style="${(r.response_bytes || 0) >= 51200 ? "color:var(--warning);font-weight:700;" : ""}">${formatMonitorBytes(r.response_bytes || 0)}</td>
              <td data-label="IP & User" class="sec-wrap-cell" style="font-size:11.5px;">
                <div style="font-family:monospace;font-weight:600;">${esc(r.ip_address || "unknown")}</div>
                <div style="color:var(--text3);">${esc(r.username || "guest")}${r.user_role ? ` (${esc(r.user_role)})` : ""}</div>
              </td>
              <td data-label="Error Note" class="sec-wrap-cell" style="font-size:11.5px;color:var(--danger);">${esc(r.error_message || "—")}</td>
            </tr>
          `;
        }
      });

      const reloadAllMonitor = () => Promise.allSettled([loadServerSummary(), epPager.reload(1), reqPager.reload(1)]);

      document.getElementById("srvMonWindowSel")?.addEventListener("change", reloadAllMonitor);
      document.getElementById("srvMonRefreshBtn")?.addEventListener("click", reloadAllMonitor);

      document.getElementById("srvMonAutoRefreshChk")?.addEventListener("change", (e) => {
        cleanupTimer();
        if (e.target.checked) {
          let refreshInFlight = false;
          autoTimer = setInterval(async () => {
            if (!document.getElementById("srvMonAutoRefreshChk")) { cleanupTimer(); return; }
            if (document.hidden || refreshInFlight) return;
            refreshInFlight = true;
            try {
              await Promise.allSettled([
                loadServerSummary(),
                epPager.reload(epPager.getCurrentPage()),
                reqPager.reload(reqPager.getCurrentPage())
              ]);
            } finally {
              refreshInFlight = false;
            }
          }, 30000);
        }
      });

      document.getElementById("srvMonPruneBtn")?.addEventListener("click", async function () {
        if (!confirm("Delete server request metrics older than 7 days to reclaim Postgres storage?")) return;
        const btn = this;
        setButtonLoading(btn, true, "Pruning...");
        try {
          const { res, data } = await fetchSecApi(`${API_BASE}/super?action=security-metrics-prune`, {
            method: "POST",
            body: JSON.stringify({ keep_days: 7 })
          });
          if (!res.ok || !data.success) throw new Error(data.error || "Prune failed");
          showToast(data.message, "success");
          reloadAllMonitor();
        } catch (err) {
          if (!handleOtpExpired(err)) showToast(err.message, "error");
        } finally {
          setButtonLoading(btn, false, "🧹 Prune >7d");
        }
      });

      let epT = null;
      document.getElementById("srvEpSearchInp")?.addEventListener("input", () => { clearTimeout(epT); epT = setTimeout(() => epPager.reload(1), 300); });
      document.getElementById("srvEpSortSel")?.addEventListener("change", () => epPager.reload(1));

      let reqT = null;
      document.getElementById("srvReqSearchInp")?.addEventListener("input", () => { clearTimeout(reqT); reqT = setTimeout(() => reqPager.reload(1), 300); });
      document.getElementById("srvReqFilterSel")?.addEventListener("change", () => reqPager.reload(1));

      document.getElementById("srvReqExportBtn")?.addEventListener("click", async function () {
        const btn = this;
        setButtonLoading(btn, true, "Exporting...");
        try {
          const q = (document.getElementById("srvReqSearchInp")?.value || "").trim();
          const f = document.getElementById("srvReqFilterSel")?.value || "all";
          const params = new URLSearchParams({ action: "security-request-logs", window: getWindow(), limit: "all", filter: f });
          if (q) params.set("search", q);
          const { res, data } = await fetchSecApi(`${API_BASE}/super?${params.toString()}`);
          if (!res.ok || !data.success) throw new Error(data.error || "Export failed");
          const rows = (data.requests || []).map(r => ({
            "Timestamp (IST)": formatSecDateTime(r.created_at),
            "Method": sanitizeCsvCell(r.method || ""),
            "Endpoint": sanitizeCsvCell(r.endpoint || ""),
            "Action": sanitizeCsvCell(r.action || ""),
            "Status": r.status_code || 200,
            "Duration (ms)": r.duration_ms || 0,
            "DB Time (ms)": r.db_ms || 0,
            "SQL Queries": r.query_count || 0,
            "Payload Bytes": r.response_bytes || 0,
            "IP Address": sanitizeCsvCell(r.ip_address || ""),
            "Username": sanitizeCsvCell(r.username || ""),
            "Error": sanitizeCsvCell(r.error_message || "")
          }));
          if (window.XLSX && rows.length > 0) {
            const ws = XLSX.utils.json_to_sheet(rows);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Server Request Metrics");
            XLSX.writeFile(wb, `Inspenox_Server_Metrics_${getWindow()}_${new Date().toISOString().slice(0, 10)}.xlsx`);
          } else {
            showToast(rows.length === 0 ? "No metrics rows to export" : "XLSX exporter not loaded", "warning");
          }
        } catch (err) {
          if (!handleOtpExpired(err)) showToast(err.message, "error");
        } finally {
          setButtonLoading(btn, false, "📥 Export CSV");
        }
      });

      await reloadAllMonitor();
    }
  });
}

// ═══════════════════════════════════════════════════════════════════
// ACTION & AUDIT LOGS (SUPERADMIN CREDIBILITY TRAIL)
// ═══════════════════════════════════════════════════════════════════
async function renderAuditLogsPage(container) {
  if (!window.isCurrentUserSuperadmin || !window.isCurrentUserSuperadmin()) {
    container.innerHTML = `
      <div class="card" style="padding:36px;text-align:center;">
        <h3>Access Restricted</h3>
        <p style="color:var(--text3);">Only Superadmin users can inspect system-wide Action &amp; Audit Logs.</p>
      </div>`;
    return;
  }

  const todayStr = today();
  const d30 = new Date();
  d30.setDate(d30.getDate() - 30);
  const fromStr = d30.toISOString().slice(0, 10);

  container.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
        <div>
          <h2 style="font-size:18px;font-weight:700;color:var(--text1);margin:0;">📜 System-Wide Action &amp; Audit Logs</h2>
          <div style="font-size:12px;color:var(--text3);margin-top:4px;">Complete Superadmin audit trail showing actor identity, timestamps (IST), module actions, and affected record IDs.</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="saAuditRefreshBtn">🔄 Refresh</button>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);margin-bottom:16px;">
        <div style="min-width:150px;">
          <label class="form-label" style="font-size:11px;margin-bottom:3px;">Module</label>
          <select id="saAuditModuleSel" class="form-select" style="padding:6px 10px;font-size:12.5px;">
            <option value="all">All Modules</option>
            <option value="sales">Sales &amp; Billing</option>
            <option value="inventory">Inventory &amp; Purchases</option>
            <option value="employees">Employees / Dealers / Customers</option>
            <option value="attendance">Attendance &amp; Leave</option>
            <option value="payroll">Payroll &amp; Advances</option>
            <option value="services">Service Jobs</option>
            <option value="accountant">Accountant &amp; Banking</option>
            <option value="marketing">Marketing &amp; Comms</option>
            <option value="super">Superadmin &amp; Users</option>
            <option value="auth">Authentication / Settings</option>
          </select>
        </div>
        <div>
          <label class="form-label" style="font-size:11px;margin-bottom:3px;">From Date</label>
          <input type="date" id="saAuditFromDate" class="form-input" value="${fromStr}" style="padding:6px 10px;font-size:12.5px;">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;margin-bottom:3px;">To Date</label>
          <input type="date" id="saAuditToDate" class="form-input" value="${todayStr}" style="padding:6px 10px;font-size:12.5px;">
        </div>
        <div style="flex:1;min-width:220px;">
          <label class="form-label" style="font-size:11px;margin-bottom:3px;">Search Actor / Action / Entity / IP</label>
          <input type="text" id="saAuditSearchInp" class="form-input" placeholder="Search username, table, action, IP..." style="padding:6px 10px;font-size:12.5px;">
        </div>
      </div>

      <div class="table-container" style="overflow-x:auto;">
        <table class="data-table audit-logs-table">
          <thead>
            <tr>
              <th>Modified Date &amp; Actor</th>
              <th>Module &amp; Entity</th>
              <th>Action &amp; Record IDs</th>
              <th>Summary &amp; IP</th>
              <th style="text-align:center;">Inspect</th>
            </tr>
          </thead>
          <tbody id="saAuditLogsTableBody">
            <tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text3);">Loading audit trail...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px 0;flex-wrap:wrap;gap:8px;">
        <div id="saAuditLogsInfo"></div>
        <div id="saAuditLogsPagination" class="pagination"></div>
      </div>
    </div>
  `;

  function openAuditPayloadModal(logItem) {
    let prettyNewJson = logItem.new_value_json || "{}";
    let parsedNew = null;
    try {
      parsedNew = JSON.parse(logItem.new_value_json || "{}");
      prettyNewJson = JSON.stringify(parsedNew, null, 2);
    } catch (_) {}

    let prettyOldJson = "";
    if (logItem.old_value_json) {
      try {
        prettyOldJson = JSON.stringify(JSON.parse(logItem.old_value_json), null, 2);
      } catch (_) {
        prettyOldJson = String(logItem.old_value_json);
      }
    }

    const diffList = parsedNew && Array.isArray(parsedNew.changes) ? parsedNew.changes : [];
    const emailMeta = parsedNew && parsedNew.email_alert ? parsedNew.email_alert : null;

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.65);z-index:10050;display:flex;align-items:center;justify-content:center;padding:20px;";
    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:740px;width:100%;max-height:88vh;overflow-y:auto;padding:20px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:12px;">
          <h3 style="margin:0;font-size:15.5px;color:var(--text1);">📜 Audit Entry #${esc(logItem.id)} — ${esc(logItem.action)}</h3>
          <button type="button" class="btn btn-xs btn-outline closeSaAuditModal">&times;</button>
        </div>
        ${window.renderSuperadminAuditStrip ? window.renderSuperadminAuditStrip(logItem, "Executed Action") : ""}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);margin-bottom:12px;">
          <div><strong>Module:</strong> ${esc(logItem.module || "—")}</div>
          <div><strong>Entity:</strong> ${esc(logItem.entity || "—")}</div>
          <div><strong>Company:</strong> ${esc(logItem.company_name || "Global / Super")}</div>
          <div><strong>IP Address:</strong> <span style="font-family:monospace;">${esc(logItem.ip_address || "—")}</span></div>
        </div>
        ${emailMeta ? `
          <div style="padding:8px 12px;border-radius:8px;margin-bottom:12px;font-size:12px;border:1px solid ${emailMeta.sent ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'};background:${emailMeta.sent ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.08)'};">
            <strong>📧 Email Alert:</strong>
            ${emailMeta.sent
              ? `Sent to <strong>${esc((emailMeta.recipients || []).join(", "))}</strong> (${esc(emailMeta.mailer || "smtp")})`
              : (emailMeta.skipped ? `Skipped (${esc(emailMeta.reason || "No changes")})` : `Failed (${esc(emailMeta.error || "Unknown error")})`)}
          </div>
        ` : ""}
        ${diffList.length > 0 ? `
          <div style="margin-bottom:14px;">
            <label class="form-label" style="font-size:11.5px;font-weight:700;">Modified Fields (Before &rarr; After)</label>
            <div class="table-container" style="border:1px solid var(--border);border-radius:8px;overflow:auto;">
              <table class="data-table" style="font-size:11.5px;width:100%;">
                <thead><tr><th>Field</th><th>Previous Value</th><th>Updated Value</th></tr></thead>
                <tbody>
                  ${diffList.map(c => `
                    <tr>
                      <td style="font-weight:700;">${esc(c.label || c.field)}</td>
                      <td style="color:var(--danger);">${esc(c.oldValue)}</td>
                      <td style="color:var(--success);font-weight:600;">${esc(c.newValue)}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        ` : ""}
        ${prettyOldJson ? `
          <div style="margin-bottom:12px;">
            <label class="form-label" style="font-size:11.5px;font-weight:700;">Previous Snapshot (old_value_json)</label>
            <pre style="background:#0f172a;color:#fca5a5;padding:10px;border-radius:8px;font-size:11px;overflow:auto;max-height:180px;margin:4px 0 0;">${esc(prettyOldJson)}</pre>
          </div>
        ` : ""}
        <label class="form-label" style="font-size:11.5px;font-weight:700;">Sanitized Action &amp; New Payload</label>
        <pre style="background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;font-size:11.5px;overflow:auto;max-height:300px;margin:4px 0 0;">${esc(prettyNewJson)}</pre>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector(".closeSaAuditModal")?.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (ev) => { if (ev.target === overlay) overlay.remove(); });
  }

  const auditPager = window.createServerPagedTable({
    tbody: "saAuditLogsTableBody",
    paginationContainer: "saAuditLogsPagination",
    infoContainer: "saAuditLogsInfo",
    pageSize: 10,
    emptyHtml: `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text3);">No audit entries found for the selected filters.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const compId = selectedCompanyId || "all";
      const modVal = document.getElementById("saAuditModuleSel")?.value || "all";
      const fDate = document.getElementById("saAuditFromDate")?.value || "";
      const tDate = document.getElementById("saAuditToDate")?.value || "";
      const q = (document.getElementById("saAuditSearchInp")?.value || "").trim();
      const params = new URLSearchParams({
        action: "audit-logs-list",
        page: String(page),
        limit: String(limit),
        module: modVal,
        company_id: compId
      });
      if (fDate) params.set("from_date", fDate);
      if (tDate) params.set("to_date", tDate);
      if (q) params.set("search", q);

      const res = await fetch(`${API_BASE}/super?${params.toString()}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to load audit logs");
      return {
        items: data.logs || [],
        total: data.pagination?.total ?? (data.logs || []).length
      };
    },
    renderRow: (r) => {
      let idListStr = r.record_id ? `#${r.record_id}` : "—";
      try {
        const parsedIds = JSON.parse(r.record_ids_json || "[]");
        if (Array.isArray(parsedIds) && parsedIds.length > 0) {
          idListStr = parsedIds.slice(0, 6).map(x => `#${x}`).join(", ") + (parsedIds.length > 6 ? ` (+${parsedIds.length - 6})` : "");
        }
      } catch (_) {}
      const istDtStr = window.formatIstAuditDateTime
        ? window.formatIstAuditDateTime(r.created_at || r.modified_at)
        : (r.created_at || "—");
      return `
        <tr>
          <td data-label="Date &amp; Actor">
            <div class="audit-actor-meta">
              <div style="font-weight:700;color:var(--primary);font-size:12.5px;">${esc(r.modified_by_name || r.username || "system")}</div>
              <div style="font-size:11px;color:var(--text2);white-space:nowrap;">${esc(istDtStr)}</div>
              ${r.company_name ? `<div style="font-size:10.5px;color:var(--text3);">${esc(r.company_name)}</div>` : ""}
            </div>
          </td>
          <td data-label="Module &amp; Entity">
            <div class="audit-mod-meta">
              <span class="badge badge-outline" style="font-size:10.5px;">${esc((r.module || "core").toUpperCase())}</span>
              <span style="font-family:monospace;font-size:11.5px;font-weight:600;color:var(--text1);word-break:break-word;">${esc(r.entity || "—")}</span>
            </div>
          </td>
          <td data-label="Action &amp; IDs">
            <div class="audit-action-meta">
              <span class="badge badge-info" style="font-size:11px;word-break:break-word;">${esc(r.action || "UPDATE")}</span>
              <span style="font-family:monospace;font-size:11px;color:var(--text3);">${esc(idListStr)}</span>
            </div>
          </td>
          <td data-label="Summary &amp; IP" class="audit-summary-cell">
            <div class="audit-summary-text">${esc(r.reason || "—")}</div>
            <div><span class="audit-ip-pill">🌐 IP: ${esc(r.ip_address || "—")}</span></div>
          </td>
          <td data-label="Inspect" class="audit-inspect-cell">
            <button type="button" class="btn btn-xs btn-outline saInspectAuditBtn" data-id="${r.id}">🔍 Details</button>
          </td>
        </tr>
      `;
    },
    onRender: (items) => {
      document.querySelectorAll("#saAuditLogsTableBody .saInspectAuditBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (items || []).find(x => String(x.id) === String(btn.dataset.id));
          if (item) openAuditPayloadModal(item);
        });
      });
    }
  });

  document.getElementById("saAuditRefreshBtn")?.addEventListener("click", () => auditPager.reload(1));
  document.getElementById("saAuditModuleSel")?.addEventListener("change", () => auditPager.reload(1));
  document.getElementById("saAuditFromDate")?.addEventListener("change", () => auditPager.reload(1));
  document.getElementById("saAuditToDate")?.addEventListener("change", () => auditPager.reload(1));
  let searchTimer = null;
  document.getElementById("saAuditSearchInp")?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => auditPager.reload(1), 300);
  });

  await auditPager.reload(1);
}

if (window.registerModuleRoute) {
  window.registerModuleRoute(
    [
      "dashboard", "superpanel", "companies", "work_management", "work_schedule",
      "sa_dashboard", "sa_superpanel", "sa_companies", "sa_menu_mapping", "sa_users", "sa_controls",
      "sa_work_mgmt", "sa_work_schedule", "sa_inventory_stock",
      "sa_login_logs", "login_logs", "security_logs",
      "sa_server_monitor", "server_monitor", "api_monitor",
      "sa_audit_logs", "audit_logs",
      "companiesTab", "menuMappingTab", "usersTab", "controlsTab"
    ],
    window.renderSuperPanelModule
  );
}
