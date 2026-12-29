// ═══════════════════════════════════════════════════
// BUSINESS ERP — reports.js
// Auditor Financial Transactions Ledger & Sales Analytics
// ═══════════════════════════════════════════════════

window.renderReportsModule = async function (tabKey, container, opts = {}) {
  if (opts && opts.hideSubTabs) {
    const cleanKey = String(tabKey || '').trim().toLowerCase();
    container.innerHTML = `<div class="sub-content-area" id="rptSubContent"></div>`;
    if (cleanKey === 'rpt_sales_analytics' || cleanKey === 'sales_report' || cleanKey === 'salestab') {
      loadSalesReportSubTab();
    } else {
      loadGSTReportSubTab();
    }
    return;
  }

  const reportsTabs = [
    { key: 'rpt_auditor_gst', label: 'Auditor & Financial Transactions', icon: '📑', aliases: ['gstTab', 'gst_report', 'audit', 'transactions'] },
    { key: 'rpt_sales_analytics', label: 'Sales Analytics & Performance', icon: '📊', aliases: ['salesTab', 'sales_report'] }
  ];

  const subBar = window.renderModuleSubTabsBar(reportsTabs, tabKey);
  if (!subBar.activeKey) {
    container.innerHTML = subBar.html;
    return;
  }

  const effectiveKey = subBar.activeKey;

  container.innerHTML = `
    <div class="card" style="padding:0;overflow:hidden;border:none;background:transparent;box-shadow:none;">
      ${subBar.html}
      <div class="sub-content-area" id="rptSubContent">
        <!-- Loaded dynamically -->
      </div>
    </div>
  `;

  const buttons = container.querySelectorAll(".sub-tab");
  buttons.forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.tabkey;
      if (key && window.switchTab) {
        window.switchTab(key);
      }
    });
  });

  if (effectiveKey === 'rpt_sales_analytics') loadSalesReportSubTab();
  else loadGSTReportSubTab();
};

if (window.registerModuleRoute) {
  const reportRouteKeys = [
    'reports', 'gst_report', 'sales_report', 'audit', 'transactions',
    'rpt_auditor_gst', 'rpt_sales_analytics'
  ];
  const unclaimed = reportRouteKeys.filter(k => !window.moduleRoutes || typeof window.moduleRoutes[k] !== 'function');
  if (unclaimed.length > 0) {
    window.registerModuleRoute(unclaimed, window.renderReportsModule);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// SUBTAB 1: AUDITOR & FINANCIAL TRANSACTIONS LEDGER (ALL MODULES)
// Covers: Sales, Services, Expenses, Salaries Given, and Purchases
// ═════════════════════════════════════════════════════════════════════════════

async function loadGSTReportSubTab() {
  const subContent = document.getElementById("rptSubContent");
  if (!subContent) return;

  const compId = window.getEffectiveCompanyId ? window.getEffectiveCompanyId() : ((window.currentUser?.role === 'superadmin') ? (typeof selectedCompanyId !== 'undefined' ? selectedCompanyId : 'all') : (window.currentUser?.company_id || 'all'));
  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split("T")[0];
  const todayStr = now.toISOString().split("T")[0];

  subContent.innerHTML = `
    <div style="padding: 18px 16px;">
      <!-- TOP BANNER & ACTION HEADER -->
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px;margin-bottom:20px;">
        <div style="max-width:720px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h3 style="font-size:19px;font-weight:700;color:var(--text1);margin:0;letter-spacing:-0.3px;">
              📑 Auditor & Financial Transactions Ledger
            </h3>
            <span class="badge badge-purple" style="font-size:11px;font-weight:600;padding:3px 8px;">
              All Modules Audit Trail
            </span>
          </div>
          <p style="font-size:13px;color:var(--text3);margin-top:6px;line-height:1.5;">
            Unified financial audit trail tracking inward and outward transactions across <strong>Sales</strong>, <strong>Services</strong>, <strong>Expenses</strong>, <strong>Salaries Given</strong>, and <strong>Purchases</strong> with complete GST compliance.
          </p>
        </div>

        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm" id="auditorCashDenomBtn" style="display:inline-flex;align-items:center;gap:6px;font-weight:700;background:rgba(16,185,129,0.1);color:#047857;border:1.5px solid rgba(16,185,129,0.4);">
            <span>💵</span> Cash Denominations Register
          </button>
          <button class="btn btn-secondary btn-sm" id="auditorExportCsvBtn" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">
            <span>📥</span> Export CSV
          </button>
          <button class="btn btn-secondary btn-sm" id="auditorPrintBtn" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">
            <span>🖨️</span> Print Report
          </button>
        </div>
      </div>

      <!-- RESPONSIVE FILTER PANEL -->
      <div class="reports-filter-panel">
        <!-- Row 1: Quick Preset Buttons & Search Input -->
        <div class="reports-filter-row">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:0.5px;">Quick Filter:</span>
            <div class="reports-preset-group">
              <button type="button" class="reports-preset-btn date-preset-btn" data-preset="today">Today</button>
              <button type="button" class="reports-preset-btn date-preset-btn" data-preset="week">This Week</button>
              <button type="button" class="reports-preset-btn date-preset-btn active" data-preset="month">This Month</button>
              <button type="button" class="reports-preset-btn date-preset-btn" data-preset="fy">This FY</button>
            </div>
          </div>

          <div style="flex:1;max-width:340px;min-width:220px;">
            <input type="text" id="auditorSearchInput" class="form-input" placeholder="🔎 Search ref, party, GSTIN, mode..." style="width:100%;font-size:13px;height:38px;padding:6px 12px;">
          </div>
        </div>

        <!-- Row 2: Date Pickers, Module Selector, Flow Selector & Generate Button -->
        <div class="reports-filter-row" style="border-top:1px solid var(--border);padding-top:12px;">
          <div class="reports-inputs-group">
            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:12px;color:var(--text3);font-weight:600;margin:0;">From:</label>
              <input type="date" id="auditorStart" class="form-input" style="height:36px;font-size:12.5px;padding:4px 8px;">
            </div>

            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:12px;color:var(--text3);font-weight:600;margin:0;">To:</label>
              <input type="date" id="auditorEnd" class="form-input" style="height:36px;font-size:12.5px;padding:4px 8px;">
            </div>

            <select id="auditorModuleSelect" class="form-select" style="height:36px;font-size:12.5px;font-weight:600;min-width:160px;">
              <option value="all">🌐 All Modules</option>
              <option value="sales">🛒 Sales (Inward)</option>
              <option value="services">🔧 Services (Inward)</option>
              <option value="expenses">💸 Expenses (Outward)</option>
              <option value="salaries">👥 Salaries Given (Outward)</option>
              <option value="purchases">📦 Purchases (Stock)</option>
            </select>

            <select id="auditorFlowSelect" class="form-select" style="height:36px;font-size:12.5px;min-width:140px;">
              <option value="all">↕️ All Flows</option>
              <option value="inward">🟢 Inward Only (Receipts)</option>
              <option value="outward">🔴 Outward Only (Payouts)</option>
            </select>
          </div>

          <div>
            <button class="btn btn-primary" id="auditorFilterBtn" style="height:36px;padding:6px 18px;font-weight:600;display:inline-flex;align-items:center;gap:6px;">
              <span>🔍</span> Generate Report
            </button>
          </div>
        </div>
      </div>

      <!-- AUDITOR SUMMARY METRIC CARDS -->
      <div class="reports-kpi-grid" id="auditorSummaryCards">
        <!-- Rendered dynamically -->
        <div class="report-kpi-card blue">
          <div class="report-kpi-header"><span class="report-kpi-title">Loading...</span><span class="report-kpi-icon">⏳</span></div>
          <div class="report-kpi-value">...</div>
          <div class="report-kpi-sub">Fetching totals</div>
        </div>
      </div>

      <!-- INTERACTIVE MODULE FILTER CHIPS -->
      <div class="module-chips-container" id="modulePillsWrap">
        <!-- Rendered dynamically -->
      </div>

      <!-- TABLE COUNT HEADER -->
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:12.5px;color:var(--text3);">
        <span id="auditorRecordCount" style="font-weight:600;">Showing 0 transactions</span>
        <span style="font-size:11.5px;color:var(--text3);">💡 Click any column or use the search box to find vouchers quickly</span>
      </div>

      <!-- TRANSACTIONS TABLE CONTAINER -->
      <div class="reports-table-wrap">
        <div style="overflow-x:auto;max-width:100%;">
          <table class="data-table" id="auditorTable" style="margin:0;">
            <thead>
              <tr>
                <th style="min-width:100px;">Date</th>
                <th style="min-width:90px;">Module</th>
                <th style="min-width:110px;">Ref / Voucher</th>
                <th style="min-width:180px;">Party / Payee</th>
                <th style="min-width:130px;">Branch</th>
                <th style="min-width:125px;">Party GSTIN</th>
                <th style="min-width:115px;text-align:right;">Inward (₹)</th>
                <th style="min-width:115px;text-align:right;">Outward (₹)</th>
                <th style="min-width:110px;text-align:right;">Taxable (₹)</th>
                <th style="min-width:95px;text-align:right;">GST (₹)</th>
                <th style="min-width:95px;">Mode</th>
                <th style="min-width:90px;">Status</th>
              </tr>
            </thead>
            <tbody id="auditorTableBody">
              <tr>
                <td colspan="12" style="text-align:center;padding:36px;color:var(--text3);">
                  <div class="spinner" style="margin-bottom:8px;"></div>
                  Loading all financial transactions...
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- TABLE PAGINATION CONTROLS -->
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-top:16px;font-size:13px;color:var(--text3);">
        <div id="auditorInfo"></div>
        <div id="auditorPagination" class="pagination"></div>
      </div>
    </div>
  `;

  const startInp = document.getElementById("auditorStart");
  const endInp = document.getElementById("auditorEnd");
  if (startInp) startInp.value = firstDayOfMonth;
  if (endInp) endInp.value = todayStr;

  // Preset buttons handler
  const presetBtns = subContent.querySelectorAll(".date-preset-btn");
  presetBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      presetBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");

      const p = btn.dataset.preset;
      const curr = new Date();
      if (p === "today") {
        startInp.value = todayStr;
        endInp.value = todayStr;
      } else if (p === "week") {
        const d = new Date(curr);
        const day = d.getDay();
        const diff = d.getDate() - day + (day === 0 ? -6 : 1);
        const startOfWeek = new Date(d.setDate(diff));
        startInp.value = startOfWeek.toISOString().split("T")[0];
        endInp.value = todayStr;
      } else if (p === "month") {
        startInp.value = firstDayOfMonth;
        endInp.value = todayStr;
      } else if (p === "fy") {
        const yr = curr.getMonth() >= 3 ? curr.getFullYear() : curr.getFullYear() - 1;
        startInp.value = `${yr}-04-01`;
        endInp.value = `${yr + 1}-03-31`;
      }
      fetchTransactions();
    });
  });

  let auditorLoader = null;
  let auditorSearchTimer = null;
  let activeModuleChip = "all";
  let lastAuditorMeta = null;

  async function fetchTransactions() {
    if (!auditorLoader) {
      auditorLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "auditorTableBody",
        paginationContainer: "auditorPagination",
        infoContainer: "auditorInfo",
        emptyHtml: `<tr><td colspan="12" style="text-align:center;padding:34px;color:var(--text3);">No transactions found matching your criteria.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const sDate = startInp?.value || firstDayOfMonth;
          const eDate = endInp?.value || todayStr;
          const mod = document.getElementById("auditorModuleSelect")?.value || "all";
          const flow = document.getElementById("auditorFlowSelect")?.value || "all";
          const searchVal = (document.getElementById("auditorSearchInput")?.value || "").trim();

          const qs = new URLSearchParams({
            action: "auditor-transactions",
            company_id: compId,
            start_date: sDate,
            end_date: eDate,
            module: mod,
            flow,
            chip: activeModuleChip,
            page,
            limit
          });
          if (searchVal) qs.set("search", searchVal);

          const url = `${API_BASE}/reports?${qs.toString()}`;
          const res = await fetch(url, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || "Failed to load auditor transactions");

          const rows = data.rows || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length,
            totals: data.totals || {},
            moduleSummaries: data.moduleSummaries || {},
            all_count: data.all_count ?? rows.length
          };
        },
        onDataLoaded: (meta, items, page, total) => {
          lastAuditorMeta = meta;
          renderSummaryCards(meta?.totals || {});
          renderModulePills(meta?.moduleSummaries || {}, meta?.all_count || 0);
          const countEl = document.getElementById("auditorRecordCount");
          if (countEl) countEl.textContent = `Showing ${total} of ${meta?.all_count ?? total} transactions`;
        },
        renderRow: (r, idx) => {
          const inAmt = parseFloat(r.amount_in || 0);
          const outAmt = parseFloat(r.amount_out || 0);
          const taxable = parseFloat(r.taxable_amount || 0);
          const gstAmt = parseFloat(r.tax_amount || 0);
          const hasGstin = r.party_gstin && r.party_gstin.trim() !== "—" && r.party_gstin.trim() !== "" && r.party_gstin.toLowerCase() !== "unregistered";

          return `
            <tr>
              <td style="white-space:nowrap;font-size:12.5px;font-weight:500;">${formatDate(r.transaction_date)}</td>
              <td>${getModuleBadge(r.module)}</td>
              <td style="font-family:monospace;font-size:12px;font-weight:700;color:var(--text1);">${esc(r.ref_no)}</td>
              <td>
                <div style="font-weight:600;color:var(--text1);font-size:13px;">${esc(r.party_name || 'N/A')}</div>
                <div style="font-size:11px;color:var(--text3);margin-top:2px;">${esc(r.description || '')}</div>
              </td>
              <td style="font-size:12px;color:var(--text2);">${esc(r.company_name || '—')}</td>
              <td>
                ${hasGstin ? `<span class="badge badge-purple" style="font-family:monospace;font-size:11px;">${esc(r.party_gstin)}</span>` : '<span style="color:var(--text3);font-size:11px;">—</span>'}
              </td>
              <td style="text-align:right;font-weight:700;color:var(--success);font-size:13px;">
                ${inAmt > 0 ? formatCurrency(inAmt) : '—'}
              </td>
              <td style="text-align:right;font-weight:700;color:var(--danger);font-size:13px;">
                ${outAmt > 0 ? formatCurrency(outAmt) : '—'}
              </td>
              <td style="text-align:right;font-size:12px;color:var(--text2);">
                ${taxable > 0 ? formatCurrency(taxable) : '—'}
              </td>
              <td style="text-align:right;font-size:12px;font-weight:600;color:var(--primary);">
                ${gstAmt > 0 ? formatCurrency(gstAmt) : '₹0.00'}
              </td>
              <td style="font-size:12px;">
                <span class="badge" style="background:var(--bg-secondary);border:1px solid var(--border);">${esc(r.payment_mode || 'Cash')}</span>
                ${(() => {
                  let d = r.denominations;
                  if (typeof d === 'string') { try { d = JSON.parse(d); } catch(e) { d = null; } }
                  const hasNotes = d && Object.values(d).some(v => parseInt(v, 10) > 0);
                  const count = hasNotes ? Object.values(d).reduce((s, v) => s + (parseInt(v, 10) || 0), 0) : 0;
                  if (hasNotes) {
                    return `<br><button type="button" class="btn btn-xs view-denom-row-btn" data-row-idx="${idx % 10}" style="margin-top:3px;font-size:10px;padding:1px 6px;background:#f0fdf4;color:#166534;border:1px solid #86efac;border-radius:4px;font-weight:700;cursor:pointer;" title="View exact notes breakdown"><i class="fas fa-coins me-1"></i>Notes (${count})</button>`;
                  }
                  return '';
                })()}
              </td>
              <td>
                <span class="badge ${(r.is_cancelled || r.payment_status === 'cancelled') ? 'badge-danger' : (r.payment_status === 'paid' || r.payment_status === 'completed' || r.payment_status === 'approved' ? 'badge-success' : 'badge-warning')}">
                  ${esc(r.is_cancelled ? 'cancelled' : (r.payment_status || 'completed'))}
                </span>
                ${r.is_cancelled && r.cancel_reason ? `<div style="font-size:10px;color:var(--danger);margin-top:2px;">${esc(r.cancel_reason)}</div>` : ''}
              </td>
            </tr>
          `;
        },
        onRender: (pageItems) => {
          const tbody = document.getElementById("auditorTableBody");
          if (!tbody) return;
          tbody.querySelectorAll(".view-denom-row-btn").forEach(btn => {
            btn.onclick = () => {
              const localIdx = parseInt(btn.dataset.rowIdx, 10);
              const item = (pageItems || [])[localIdx];
              if (item && typeof window.openSingleTransactionDenomModal === "function") {
                window.openSingleTransactionDenomModal(item);
              }
            };
          });
        },
        onError: (err) => {
          const cards = document.getElementById("auditorSummaryCards");
          if (cards) cards.innerHTML = `<div class="report-kpi-card" style="grid-column:1/-1;border-left:4px solid var(--danger);color:var(--danger);font-size:13px;padding:16px;">Failed to load totals: ${esc(err?.message || "Network error")}</div>`;
        }
      });
    }
    return await auditorLoader.reload(1);
  }

  function renderSummaryCards(t) {
    const container = document.getElementById("auditorSummaryCards");
    if (!container) return;

    const inAmt = t.totalInward || 0;
    const outAmt = t.totalOutward || 0;
    const net = t.netFlow || (inAmt - outAmt);
    const tax = t.totalTax || 0;
    const taxable = t.totalTaxable || 0;

    container.innerHTML = `
      <div class="report-kpi-card green">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#10b981;">🟢 Inflow / Inward</span>
          <span class="report-kpi-icon" style="color:#10b981;">📥</span>
        </div>
        <div class="report-kpi-value" style="color:#10b981;">${formatCurrency(inAmt)}</div>
        <div class="report-kpi-sub">
          <span>Sales & Services Collections</span>
        </div>
      </div>

      <div class="report-kpi-card red">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#ef4444;">🔴 Outflow / Outward</span>
          <span class="report-kpi-icon" style="color:#ef4444;">📤</span>
        </div>
        <div class="report-kpi-value" style="color:#ef4444;">${formatCurrency(outAmt)}</div>
        <div class="report-kpi-sub">
          <span>Expenses, Salaries & Stock</span>
        </div>
      </div>

      <div class="report-kpi-card ${net >= 0 ? 'emerald' : 'amber'}">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:${net >= 0 ? '#10b981' : '#f59e0b'};">⚖️ Net Cash Flow</span>
          <span class="report-kpi-icon" style="color:${net >= 0 ? '#10b981' : '#f59e0b'};">💼</span>
        </div>
        <div class="report-kpi-value" style="color:${net >= 0 ? '#10b981' : '#f59e0b'};">${formatCurrency(net)}</div>
        <div class="report-kpi-sub">
          <span>Inward less Outward Net</span>
        </div>
      </div>

      <div class="report-kpi-card purple">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#a855f7;">📑 GST / Tax Collected</span>
          <span class="report-kpi-icon" style="color:#a855f7;">🏛️</span>
        </div>
        <div class="report-kpi-value" style="color:#a855f7;">${formatCurrency(tax)}</div>
        <div class="report-kpi-sub" style="font-size:11px;">
          <span>CGST: ${formatCurrency(t.totalCGST || 0)}</span> • <span>SGST: ${formatCurrency(t.totalSGST || 0)}</span>
        </div>
      </div>

      <div class="report-kpi-card blue">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#3b82f6;">📊 Taxable Base</span>
          <span class="report-kpi-icon" style="color:#3b82f6;">📈</span>
        </div>
        <div class="report-kpi-value" style="color:#3b82f6;">${formatCurrency(taxable)}</div>
        <div class="report-kpi-sub">
          <span>${t.totalTransactions || 0} Total Records Tracked</span>
        </div>
      </div>

      <div class="report-kpi-card green" id="auditorCashCollectedCard" style="background:linear-gradient(135deg, rgba(16,185,129,0.08), rgba(5,150,105,0.03));border:1.5px solid rgba(16,185,129,0.35);cursor:pointer;" title="Click to view Cash Denominations Register (Day-to-Day & Selected Range)">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#059669;font-weight:700;">💵 Cash Collected</span>
          <span class="report-kpi-icon" style="color:#059669;">🏦</span>
        </div>
        <div class="report-kpi-value" style="color:#059669;">${formatCurrency(t.totalCashCollected || 0)}</div>
        <div class="report-kpi-sub" style="display:flex;justify-content:space-between;align-items:center;">
          <span>Day-to-Day Register</span>
          <span style="font-weight:700;color:#2563eb;text-decoration:underline;">View Notes ➔</span>
        </div>
      </div>
    `;

    const cashCard = document.getElementById("auditorCashCollectedCard");
    if (cashCard) {
      cashCard.onclick = () => {
        if (typeof window.openCashDenominationsModal === "function") {
          window.openCashDenominationsModal(startInp.value, endInp.value, compSelect.value);
        }
      };
    }
  }

  function renderModulePills(ms, allCount = 0) {
    const wrap = document.getElementById("modulePillsWrap");
    if (!wrap) return;

    const chips = [
      { key: "all", label: "🌐 All", count: allCount },
      { key: "sales", label: "🛒 Sales", count: ms.sales?.count || 0, total: ms.sales?.total || 0 },
      { key: "services", label: "🔧 Services", count: ms.services?.count || 0, total: ms.services?.total || 0 },
      { key: "expenses", label: "💸 Expenses", count: ms.expenses?.count || 0, total: ms.expenses?.total || 0 },
      { key: "salaries", label: "👥 Salaries Given", count: ms.salaries?.count || 0, total: ms.salaries?.total || 0 },
      { key: "purchases", label: "📦 Purchases", count: ms.purchases?.count || 0, total: ms.purchases?.total || 0 }
    ];

    wrap.innerHTML = chips.map(c => {
      const isActive = activeModuleChip === c.key;
      return `
        <button type="button" class="module-chip ${isActive ? 'active' : ''}" data-mod="${c.key}">
          <span>${c.label}</span>
          <span class="module-chip-count">${c.count}</span>
          ${c.total ? `<span style="font-size:11px;opacity:0.9;">(${formatCurrency(c.total)})</span>` : ''}
        </button>
      `;
    }).join("");

    wrap.querySelectorAll(".module-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        activeModuleChip = btn.dataset.mod;
        wrap.querySelectorAll(".module-chip").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        fetchTransactions();
      });
    });
  }

  function getModuleBadge(mod) {
    switch (mod) {
      case "sales": return `<span class="badge" style="background:rgba(59,130,246,0.15);color:#3b82f6;border:1px solid rgba(59,130,246,0.3);">🛒 Sales</span>`;
      case "services": return `<span class="badge" style="background:rgba(6,182,212,0.15);color:#06b6d4;border:1px solid rgba(6,182,212,0.3);">🔧 Service</span>`;
      case "expenses": return `<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);">💸 Expense</span>`;
      case "salaries": return `<span class="badge" style="background:rgba(168,85,247,0.15);color:#a855f7;border:1px solid rgba(168,85,247,0.3);">👥 Salary</span>`;
      case "purchases": return `<span class="badge" style="background:rgba(99,102,241,0.15);color:#6366f1;border:1px solid rgba(99,102,241,0.3);">📦 Stock</span>`;
      default: return `<span class="badge">${esc(mod)}</span>`;
    }
  }

  async function fetchFullAuditorRowsForExport() {
    const sDate = startInp?.value || firstDayOfMonth;
    const eDate = endInp?.value || todayStr;
    const mod = document.getElementById("auditorModuleSelect")?.value || "all";
    const flow = document.getElementById("auditorFlowSelect")?.value || "all";
    const searchVal = (document.getElementById("auditorSearchInput")?.value || "").trim();
    const qs = new URLSearchParams({
      action: "auditor-transactions",
      company_id: compId,
      start_date: sDate,
      end_date: eDate,
      module: mod,
      flow,
      chip: activeModuleChip,
      limit: "all"
    });
    if (searchVal) qs.set("search", searchVal);
    const res = await fetch(`${API_BASE}/reports?${qs.toString()}`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Failed to fetch transactions");
    return data.rows || [];
  }

  // Filter Listeners
  on("auditorFilterBtn", "click", fetchTransactions);
  on("auditorCashDenomBtn", "click", () => {
    if (typeof window.openCashDenominationsModal === "function") {
      window.openCashDenominationsModal(startInp.value, endInp.value, compSelect.value);
    }
  });
  on("auditorModuleSelect", "change", () => {
    activeModuleChip = document.getElementById("auditorModuleSelect")?.value || "all";
    fetchTransactions();
  });
  on("auditorFlowSelect", "change", fetchTransactions);
  on("auditorSearchInput", "input", () => {
    clearTimeout(auditorSearchTimer);
    auditorSearchTimer = setTimeout(() => fetchTransactions(), 300);
  });

  // Export CSV (fetches all matching records on demand)
  on("auditorExportCsvBtn", "click", async function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Exporting CSV...");
    try {
      const exportRows = await fetchFullAuditorRowsForExport();
      if (!exportRows || exportRows.length === 0) {
        showToast("No transactions available to export.", "warning");
        return;
      }

      const headers = [
        "Date", "Module", "Flow", "Ref No", "Party Name", "Party GSTIN",
        "Company Name", "Company GSTIN", "Inward Amount", "Outward Amount",
        "Taxable Value", "CGST", "SGST", "IGST", "Total GST", "Payment Mode", "Status", "Description"
      ];

      let csvContent = headers.map(h => `"${h.replace(/"/g, '""')}"`).join(",") + "\n";

      exportRows.forEach(r => {
        const row = [
          r.transaction_date || "",
          r.module || "",
          r.flow_type || "",
          r.ref_no || "",
          r.party_name || "",
          r.party_gstin || "",
          r.company_name || "",
          r.company_gstin || "",
          r.amount_in || 0,
          r.amount_out || 0,
          r.taxable_amount || 0,
          r.cgst || 0,
          r.sgst || 0,
          r.igst || 0,
          r.tax_amount || 0,
          r.payment_mode || "",
          r.payment_status || "",
          r.description || ""
        ];
        csvContent += row.map(cell => `"${sanitizeCsvCell(cell).replace(/"/g, '""')}"`).join(",") + "\n";
      });

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `Auditor_Financial_Transactions_${startInp.value}_to_${endInp.value}.csv`;
      link.click();
      showToast("Auditor transactions exported to CSV!", "success");
    } catch (err) {
      showToast("Export error: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Dedicated Auditor Statement Print Handler
  async function printAuditorStatement() {
    const printRows = await fetchFullAuditorRowsForExport();
    if (!printRows || printRows.length === 0) {
      showToast("No transaction records available to print.", "warning");
      return;
    }

    const sDate = startInp?.value || "";
    const eDate = endInp?.value || "";
    const modSelect = document.getElementById("auditorModuleSelect");
    const modFilter = modSelect?.options[modSelect.selectedIndex]?.text || "All Modules";
    const flowSelect = document.getElementById("auditorFlowSelect");
    const flowFilter = flowSelect?.options[flowSelect.selectedIndex]?.text || "All Flows";

    let compName = "Consolidated Business Statement";
    let compGstin = "";
    if (compId !== "all" && window.currentCompanies) {
      const f = window.currentCompanies.find(c => String(c.id) === String(compId));
      if (f) {
        compName = f.name || compName;
        compGstin = f.gstin || "";
      }
    } else if (window.currentUser && window.currentUser.company_name) {
      compName = window.currentUser.company_name;
      compGstin = window.currentUser.company_gstin || "";
    }

    let totalIn = 0, totalOut = 0, totalTax = 0, totalTaxable = 0;
    let totalCgst = 0, totalSgst = 0, totalIgst = 0;

    printRows.forEach(r => {
      totalIn += parseFloat(r.amount_in || 0);
      totalOut += parseFloat(r.amount_out || 0);
      totalTax += parseFloat(r.tax_amount || 0);
      totalTaxable += parseFloat(r.taxable_amount || 0);
      totalCgst += parseFloat(r.cgst || 0);
      totalSgst += parseFloat(r.sgst || 0);
      totalIgst += parseFloat(r.igst || 0);
    });

    const net = totalIn - totalOut;

    const printWindow = window.open("", "_blank", "width=1100,height=900");
    if (!printWindow) {
      alert("Please allow popups to print the auditor report.");
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Auditor Statement — ${esc(compName)}</title>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; margin: 18px; color: #111; font-size: 11px; line-height: 1.4; }
          .no-print { margin-bottom: 16px; text-align: right; }
          .print-btn { background: #1e40af; color: #fff; border: none; padding: 8px 18px; border-radius: 4px; font-weight: bold; cursor: pointer; font-size: 13px; }
          .header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
          .company-name { font-size: 18px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
          .company-sub { font-size: 11px; color: #333; margin-top: 2px; }
          .report-title { font-size: 14px; font-weight: 700; text-transform: uppercase; margin-top: 6px; color: #1e3a8a; }
          .period-box { font-size: 11px; margin-top: 4px; font-weight: 600; color: #333; }
          
          .kpi-summary-table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
          .kpi-summary-table td { border: 1px solid #777; padding: 6px 10px; font-size: 11px; }
          .kpi-label { font-weight: 600; color: #333; background: #f3f4f6; }
          .kpi-val { font-weight: 700; text-align: right; font-size: 12px; }
          .inward-val { color: #15803d; }
          .outward-val { color: #b91c1c; }

          .data-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 10px; }
          .data-table th, .data-table td { border: 1px solid #bbb; padding: 5px 6px; text-align: left; }
          .data-table th { background: #e5e7eb; font-weight: 700; text-transform: uppercase; font-size: 9.5px; color: #111; }
          .data-table tr:nth-child(even) { background: #fafafa; }
          .data-table tr { page-break-inside: avoid; }
          .amount-col { text-align: right; font-weight: 600; }
          .in-amt { color: #15803d; font-weight: 700; }
          .out-amt { color: #b91c1c; font-weight: 700; }

          .sign-section { margin-top: 36px; display: flex; justify-content: space-between; page-break-inside: avoid; }
          .sign-box { border-top: 1px solid #111; width: 190px; text-align: center; padding-top: 6px; font-size: 11px; font-weight: 600; }

          @media print {
            .no-print { display: none !important; }
            body { margin: 8mm; font-size: 10px; }
            @page { size: landscape; margin: 8mm; }
          }
        </style>
      </head>
      <body>
        <div class="no-print">
          <button class="print-btn" onclick="window.print()">🖨️ Print Auditor Statement</button>
        </div>

        <div class="header">
          ${window.renderPrintCompanyBlock(compId !== "all" ? compId : compName, `
            <div class="company-name">${esc(compName)}</div>
            ${compGstin ? `<div class="company-sub"><strong>GSTIN:</strong> ${esc(compGstin)}</div>` : ''}
            <div class="report-title">AUDITOR &amp; FINANCIAL TRANSACTIONS STATEMENT</div>
            <div class="period-box">Period: <strong>${formatDate(sDate)}</strong> to <strong>${formatDate(eDate)}</strong> &nbsp;|&nbsp; Module: <strong>${esc(modFilter)}</strong> &nbsp;|&nbsp; Flow: <strong>${esc(flowFilter)}</strong></div>
            <div style="font-size:10px;color:#555;margin-top:2px;">Generated on: ${new Date().toLocaleString('en-IN')}</div>
          `, { centered: true, size: 52 })}
        </div>

        <table class="kpi-summary-table">
          <tr>
            <td class="kpi-label">Total Inflow / Inward (Sales & Services):</td>
            <td class="kpi-val inward-val">${formatCurrency(totalIn)}</td>
            <td class="kpi-label">Total Taxable Value:</td>
            <td class="kpi-val">${formatCurrency(totalTaxable)}</td>
          </tr>
          <tr>
            <td class="kpi-label">Total Outflow / Outward (Expenses, Salaries, Stock):</td>
            <td class="kpi-val outward-val">${formatCurrency(totalOut)}</td>
            <td class="kpi-label">Total GST Collected / Paid:</td>
            <td class="kpi-val">${formatCurrency(totalTax)} <span style="font-size:9.5px;color:#555;font-weight:normal;">(CGST: ${formatCurrency(totalCgst)}, SGST: ${formatCurrency(totalSgst)}, IGST: ${formatCurrency(totalIgst)})</span></td>
          </tr>
          <tr>
            <td class="kpi-label" style="font-size:11.5px;background:#e5e7eb;">Net Financial Balance (Inward - Outward):</td>
            <td class="kpi-val ${net >= 0 ? 'inward-val' : 'outward-val'}" style="font-size:12.5px;background:#e5e7eb;">${formatCurrency(net)}</td>
            <td class="kpi-label">Total Records:</td>
            <td class="kpi-val">${printRows.length} Transactions</td>
          </tr>
        </table>

        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Module</th>
              <th>Ref / Voucher</th>
              <th>Party / Payee</th>
              <th>Party GSTIN</th>
              <th>Branch</th>
              <th style="text-align:right;">Inward (₹)</th>
              <th style="text-align:right;">Outward (₹)</th>
              <th style="text-align:right;">Taxable (₹)</th>
              <th style="text-align:right;">GST (₹)</th>
              <th>Mode</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${printRows.map(r => {
              const inAmt = parseFloat(r.amount_in || 0);
              const outAmt = parseFloat(r.amount_out || 0);
              const taxableAmt = parseFloat(r.taxable_amount || 0);
              const gstAmt = parseFloat(r.tax_amount || 0);
              return `
                <tr>
                  <td>${formatDate(r.transaction_date)}</td>
                  <td style="font-weight:600;text-transform:uppercase;">${esc(r.module)}</td>
                  <td style="font-family:monospace;font-weight:600;">${esc(r.ref_no)}</td>
                  <td>
                    <strong>${esc(r.party_name || 'N/A')}</strong>
                    ${r.description ? `<br><small style="color:#555;">${esc(r.description)}</small>` : ''}
                  </td>
                  <td>${r.party_gstin && r.party_gstin !== '—' ? esc(r.party_gstin) : '—'}</td>
                  <td>${esc(r.company_name || '—')}</td>
                  <td class="amount-col in-amt">${inAmt > 0 ? formatCurrency(inAmt) : '—'}</td>
                  <td class="amount-col out-amt">${outAmt > 0 ? formatCurrency(outAmt) : '—'}</td>
                  <td class="amount-col">${taxableAmt > 0 ? formatCurrency(taxableAmt) : '—'}</td>
                  <td class="amount-col">${gstAmt > 0 ? formatCurrency(gstAmt) : '₹0.00'}</td>
                  <td>${esc(r.payment_mode || 'Cash')}</td>
                  <td>${esc(r.payment_status || 'completed')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>

        <div class="sign-section">
          <div class="sign-box">Prepared By (Accountant)</div>
          <div class="sign-box">Checked & Verified By</div>
          <div class="sign-box">Authorized Signatory / Auditor</div>
        </div>
      </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 400);
  }

  // Print Handler
  on("auditorPrintBtn", "click", async function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Preparing Report...");
    try {
      await printAuditorStatement();
    } catch (err) {
      showToast("Print error: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Initial load
  fetchTransactions();
}

// ═════════════════════════════════════════════════════════════════════════════
// SUBTAB 2: SALES ANALYTICS & ADVANCED PERFORMANCE DASHBOARD
// ═════════════════════════════════════════════════════════════════════════════

async function loadSalesReportSubTab() {
  const subContent = document.getElementById("rptSubContent");
  if (!subContent) return;

  const compId = window.getEffectiveCompanyId ? window.getEffectiveCompanyId() : ((window.currentUser?.role === 'superadmin') ? (typeof selectedCompanyId !== 'undefined' ? selectedCompanyId : 'all') : (window.currentUser?.company_id || 'all'));
  const now = new Date();
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split("T")[0];
  const todayStr = now.toISOString().split("T")[0];

  subContent.innerHTML = `
    <div style="padding: 18px 16px;">
      <!-- TOP BANNER & ACTION HEADER -->
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px;margin-bottom:20px;">
        <div style="max-width:720px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h3 style="font-size:19px;font-weight:700;color:var(--text1);margin:0;letter-spacing:-0.3px;">
              📊 Sales Analytics & Performance Dashboard
            </h3>
            <span class="badge badge-success" style="font-size:11px;font-weight:600;padding:3px 8px;">
              Real-Time BI
            </span>
          </div>
          <p style="font-size:13px;color:var(--text3);margin-top:6px;line-height:1.5;">
            Performance metrics across revenue, order volume, product velocity, company branch contribution, and retail vs dealer channels.
          </p>
        </div>

        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="exportSalesAnalyticsCsvBtn" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">
            <span>📥</span> Export Sales CSV
          </button>
          <button class="btn btn-secondary btn-sm" id="printSalesAnalyticsBtn" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">
            <span>🖨️</span> Print Sales Report
          </button>
        </div>
      </div>

      <!-- RESPONSIVE FILTER PANEL -->
      <div class="reports-filter-panel">
        <div class="reports-filter-row">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:0.5px;">Period:</span>
            <div class="reports-preset-group">
              <button type="button" class="reports-preset-btn sales-preset-btn" data-preset="today">Today</button>
              <button type="button" class="reports-preset-btn sales-preset-btn" data-preset="7d">Last 7 Days</button>
              <button type="button" class="reports-preset-btn sales-preset-btn active" data-preset="month">This Month</button>
              <button type="button" class="reports-preset-btn sales-preset-btn" data-preset="quarter">This Quarter</button>
              <button type="button" class="reports-preset-btn sales-preset-btn" data-preset="year">This Year</button>
            </div>
          </div>

          <div class="reports-inputs-group">
            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:12px;color:var(--text3);font-weight:600;margin:0;">From:</label>
              <input type="date" id="salesAnalyticsStart" class="form-input" style="height:36px;font-size:12.5px;padding:4px 8px;">
            </div>

            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:12px;color:var(--text3);font-weight:600;margin:0;">To:</label>
              <input type="date" id="salesAnalyticsEnd" class="form-input" style="height:36px;font-size:12.5px;padding:4px 8px;">
            </div>

            <button class="btn btn-primary" id="salesAnalyticsFilterBtn" style="height:36px;padding:6px 18px;font-weight:600;display:inline-flex;align-items:center;gap:6px;">
              <span>🔍</span> Generate Analytics
            </button>
          </div>
        </div>
      </div>

      <!-- 6 EXECUTIVE KPI CARDS GRID -->
      <div class="reports-kpi-grid" id="salesKpiCards">
        <div class="report-kpi-card blue">
          <div class="report-kpi-header"><span class="report-kpi-title">Loading...</span><span class="report-kpi-icon">⏳</span></div>
          <div class="report-kpi-value">...</div>
          <div class="report-kpi-sub">Fetching sales data</div>
        </div>
      </div>

      <!-- 2x2 ANALYTICS WIDGETS GRID -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(340px, 1fr));gap:18px;margin-bottom:24px;">
        <!-- Widget 1: Payment Mode Breakdown -->
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:18px;box-shadow:var(--shadow-sm);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <div style="font-size:14px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              💳 Revenue by Payment Mode
            </div>
            <span style="font-size:11px;color:var(--text3);">Cash, UPI, Bank, Finance</span>
          </div>
          <div id="paymentModeWidget" style="display:flex;flex-direction:column;gap:12px;">
            <div style="text-align:center;padding:24px;color:var(--text3);">Loading payment modes...</div>
          </div>
        </div>

        <!-- Widget 2: Channel Breakdown (Retail Customer vs Dealer) -->
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:18px;box-shadow:var(--shadow-sm);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <div style="font-size:14px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              👥 Customer vs Dealer Channels
            </div>
            <span style="font-size:11px;color:var(--text3);">B2C vs B2B Distribution</span>
          </div>
          <div id="channelWidget" style="display:flex;flex-direction:column;gap:14px;">
            <div style="text-align:center;padding:24px;color:var(--text3);">Loading channel distribution...</div>
          </div>
        </div>

        <!-- Widget 3: Top Selling Products -->
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:18px;box-shadow:var(--shadow-sm);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <div style="font-size:14px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              🏆 Top Selling Products & Models
            </div>
            <span style="font-size:11px;color:var(--text3);">By Revenue & Quantity</span>
          </div>
          <div id="topProductsWidget" style="display:flex;flex-direction:column;gap:10px;">
            <div style="text-align:center;padding:24px;color:var(--text3);">Loading top products...</div>
          </div>
        </div>

        <!-- Widget 4: Branch & Location Distribution -->
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:18px;box-shadow:var(--shadow-sm);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <div style="font-size:14px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              🏢 Branch & Location Contribution
            </div>
            <span style="font-size:11px;color:var(--text3);">Multi-Company Performance</span>
          </div>
          <div id="branchWidget" style="display:flex;flex-direction:column;gap:12px;">
            <div style="text-align:center;padding:24px;color:var(--text3);">Loading branch performance...</div>
          </div>
        </div>
      </div>

      <!-- DAILY SALES VELOCITY TIMELINE -->
      <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:24px;box-shadow:var(--shadow-sm);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div style="font-size:14px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
            📈 Daily Sales Trend & Velocity
          </div>
          <span style="font-size:11px;color:var(--text3);">Chronological sales progression</span>
        </div>
        <div id="dailyTrendWidget">
          <div style="text-align:center;padding:24px;color:var(--text3);">Loading sales timeline...</div>
        </div>
      </div>

      <!-- RECENT SALES ORDERS TABLE -->
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <h4 style="font-size:15px;font-weight:700;color:var(--text1);margin:0;">🛒 Sales Registry in Period</h4>
          <div style="font-size:12px;color:var(--text3);" id="salesRegistryCount">Showing recent sales</div>
        </div>

        <div class="reports-table-wrap">
          <div style="overflow-x:auto;max-width:100%;">
            <table class="data-table" style="margin:0;">
              <thead>
                <tr>
                  <th style="min-width:100px;">Date</th>
                  <th style="min-width:110px;">Invoice / Order</th>
                  <th style="min-width:180px;">Customer / Dealer</th>
                  <th style="min-width:95px;">Channel</th>
                  <th style="min-width:130px;">Branch</th>
                  <th style="min-width:95px;">Payment Mode</th>
                  <th style="min-width:95px;">Payment Status</th>
                  <th style="min-width:120px;text-align:right;">Grand Total (₹)</th>
                </tr>
              </thead>
              <tbody id="salesAnalyticsTableBody">
                <tr><td colspan="8" style="text-align:center;padding:26px;color:var(--text3);">Loading sales orders...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
          <div id="salesAnalyticsInfo"></div>
          <div id="salesAnalyticsPagination" class="pagination"></div>
        </div>
      </div>
    </div>
  `;

  const startInp = document.getElementById("salesAnalyticsStart");
  const endInp = document.getElementById("salesAnalyticsEnd");
  if (startInp) startInp.value = firstOfMonth;
  if (endInp) endInp.value = todayStr;

  // Preset buttons handler
  const presetBtns = subContent.querySelectorAll(".sales-preset-btn");
  presetBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      presetBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");

      const p = btn.dataset.preset;
      const curr = new Date();
      if (p === "today") {
        startInp.value = todayStr;
        endInp.value = todayStr;
      } else if (p === "7d") {
        const d7 = new Date(curr);
        d7.setDate(d7.getDate() - 7);
        startInp.value = d7.toISOString().split("T")[0];
        endInp.value = todayStr;
      } else if (p === "month") {
        startInp.value = firstOfMonth;
        endInp.value = todayStr;
      } else if (p === "quarter") {
        const qMonth = Math.floor(curr.getMonth() / 3) * 3;
        startInp.value = new Date(curr.getFullYear(), qMonth, 1).toISOString().split("T")[0];
        endInp.value = todayStr;
      } else if (p === "year") {
        startInp.value = `${curr.getFullYear()}-01-01`;
        endInp.value = todayStr;
      }
      fetchSalesAnalytics();
    });
  });

  let cachedAnalytics = null;
  let salesAnalyticsLoader = null;

  async function fetchSalesAnalytics() {
    if (!salesAnalyticsLoader) {
      salesAnalyticsLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "salesAnalyticsTableBody",
        paginationContainer: "salesAnalyticsPagination",
        infoContainer: "salesAnalyticsInfo",
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--text3);">No sales recorded in selected timeframe.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const sDate = startInp?.value || firstOfMonth;
          const eDate = endInp?.value || todayStr;
          const url = `${API_BASE}/reports?action=sales-analytics&company_id=${compId}&start_date=${sDate}&end_date=${eDate}&page=${page}&limit=${limit}`;
          const res = await fetch(url, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || "Failed to load sales analytics");
          const rows = data.recentSales || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length,
            analyticsData: data
          };
        },
        onDataLoaded: (meta, items, page, total) => {
          const data = meta?.analyticsData;
          if (!data) return;
          cachedAnalytics = data;
          if (page === 1) {
            renderKPIs(data.kpis || {});
            renderPaymentModes(data.paymentModes || [], data.kpis?.totalRevenue || 0);
            renderChannels(data.partyTypeBreakdown || {}, data.kpis?.totalRevenue || 0);
            renderTopProducts(data.topProducts || []);
            renderBranches(data.companyBreakdown || [], data.kpis?.totalRevenue || 0);
            renderDailyTimeline(data.dailyTrend || []);
          }
          const countEl = document.getElementById("salesRegistryCount");
          if (countEl) countEl.textContent = `Showing ${total} orders`;
        },
        renderRow: (s) => `
          <tr>
            <td style="font-size:12.5px;white-space:nowrap;font-weight:500;">${formatDate(s.sale_date)}</td>
            <td style="font-family:monospace;font-size:12px;font-weight:700;color:var(--text1);">SALE-${s.id}</td>
            <td style="font-weight:600;color:var(--text1);">${esc(s.customer_name || 'Counter Sale')}</td>
            <td>
              <span class="badge ${s.party_type === 'dealer' ? 'badge-purple' : 'badge-primary'}" style="font-size:11px;">
                ${s.party_type === 'dealer' ? '🏢 Dealer' : '👤 Retail'}
              </span>
            </td>
            <td style="font-size:12px;color:var(--text2);">${esc(s.company_name || '—')}</td>
            <td style="font-size:12px;"><span class="badge" style="background:var(--bg-secondary);">${esc(s.payment_mode || 'Cash')}</span></td>
            <td>
              <span class="badge ${s.payment_status === 'paid' || s.payment_status === 'completed' ? 'badge-success' : 'badge-warning'}">
                ${esc(s.payment_status || 'completed')}
              </span>
            </td>
            <td style="text-align:right;font-weight:700;color:var(--success);font-size:13px;">
              ${formatCurrency(s.grand_total || 0)}
            </td>
          </tr>
        `,
        onError: (err) => {
          const el = document.getElementById("salesKpiCards");
          if (el) el.innerHTML = `<div class="report-kpi-card" style="grid-column:1/-1;border-left:4px solid var(--danger);color:var(--danger);font-size:13px;padding:16px;">Failed to load analytics: ${esc(err?.message || "Network error")}</div>`;
        }
      });
    }
    return await salesAnalyticsLoader.reload(1);
  }

  function renderKPIs(k) {
    const el = document.getElementById("salesKpiCards");
    if (!el) return;

    el.innerHTML = `
      <div class="report-kpi-card blue">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#3b82f6;">💰 Total Revenue</span>
          <span class="report-kpi-icon" style="color:#3b82f6;">📈</span>
        </div>
        <div class="report-kpi-value" style="color:#3b82f6;">${formatCurrency(k.totalRevenue || 0)}</div>
        <div class="report-kpi-sub">
          <span>Taxable: ${formatCurrency(k.totalTaxable || 0)}</span>
        </div>
      </div>

      <div class="report-kpi-card green">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#10b981;">📦 Products Sold</span>
          <span class="report-kpi-icon" style="color:#10b981;">🏷️</span>
        </div>
        <div class="report-kpi-value" style="color:#10b981;">${k.totalUnitsSold || 0} Units</div>
        <div class="report-kpi-sub">
          <span>Across ${k.totalOrders || 0} Invoices</span>
        </div>
      </div>

      <div class="report-kpi-card purple">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#a855f7;">🧾 Total Orders</span>
          <span class="report-kpi-icon" style="color:#a855f7;">📋</span>
        </div>
        <div class="report-kpi-value" style="color:#a855f7;">${k.totalOrders || 0}</div>
        <div class="report-kpi-sub">
          <span>AOV: ${formatCurrency(k.avgOrderValue || 0)}</span>
        </div>
      </div>

      <div class="report-kpi-card emerald">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#14b8a6;">💳 Collected Cash/Bank</span>
          <span class="report-kpi-icon" style="color:#14b8a6;">✅</span>
        </div>
        <div class="report-kpi-value" style="color:#14b8a6;">${formatCurrency(k.totalPaid || 0)}</div>
        <div class="report-kpi-sub">
          <span>Immediate Realized</span>
        </div>
      </div>

      <div class="report-kpi-card amber">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#f59e0b;">⏳ Receivables / Pending</span>
          <span class="report-kpi-icon" style="color:#f59e0b;">🕒</span>
        </div>
        <div class="report-kpi-value" style="color:#f59e0b;">${formatCurrency(k.totalPending || 0)}</div>
        <div class="report-kpi-sub">
          <span>Uncollected Balance</span>
        </div>
      </div>

      <div class="report-kpi-card red">
        <div class="report-kpi-header">
          <span class="report-kpi-title" style="color:#ef4444;">🏛️ GST Collected</span>
          <span class="report-kpi-icon" style="color:#ef4444;">📑</span>
        </div>
        <div class="report-kpi-value" style="color:#ef4444;">${formatCurrency(k.totalTax || 0)}</div>
        <div class="report-kpi-sub">
          <span>CGST + SGST + IGST</span>
        </div>
      </div>
    `;
  }

  function renderPaymentModes(modes, totalRev) {
    const el = document.getElementById("paymentModeWidget");
    if (!el) return;

    if (!modes || modes.length === 0) {
      el.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text3);">No payment mode data in this period.</div>`;
      return;
    }

    const colors = ["#3b82f6", "#10b981", "#a855f7", "#f59e0b", "#ec4899", "#64748b"];

    el.innerHTML = modes.map((m, idx) => {
      const color = colors[idx % colors.length];
      const pct = m.percentage || 0;
      return `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:12.5px;">
            <span style="font-weight:600;color:var(--text1);">${esc(m.mode)} <span style="font-size:11px;color:var(--text3);">(${m.count} orders)</span></span>
            <span style="font-weight:700;color:${color};">${formatCurrency(m.total)} <small style="color:var(--text3);font-weight:normal;">(${pct}%)</small></span>
          </div>
          <div style="width:100%;height:8px;background:var(--bg-secondary);border-radius:6px;overflow:hidden;border:1px solid var(--border);">
            <div style="width:${Math.min(100, Math.max(2, pct))}%;height:100%;background:${color};border-radius:6px;transition:width 0.4s ease;"></div>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderChannels(pt, totalRev) {
    const el = document.getElementById("channelWidget");
    if (!el) return;

    const custRev = pt.customer?.revenue || 0;
    const custCount = pt.customer?.count || 0;
    const dealRev = pt.dealer?.revenue || 0;
    const dealCount = pt.dealer?.count || 0;

    const totalChannelRev = custRev + dealRev;
    const custPct = totalChannelRev > 0 ? ((custRev / totalChannelRev) * 100).toFixed(1) : 0;
    const dealPct = totalChannelRev > 0 ? ((dealRev / totalChannelRev) * 100).toFixed(1) : 0;

    el.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:8px;">
        <div style="padding:14px;background:var(--bg-secondary);border-radius:10px;border:1px solid var(--border);text-align:center;">
          <div style="font-size:11.5px;color:var(--primary);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">🛒 Retail (B2C)</div>
          <div style="font-size:18px;font-weight:800;color:var(--text1);margin-top:6px;">${formatCurrency(custRev)}</div>
          <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">${custCount} customers (${custPct}%)</div>
        </div>
        <div style="padding:14px;background:var(--bg-secondary);border-radius:10px;border:1px solid var(--border);text-align:center;">
          <div style="font-size:11.5px;color:#a855f7;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">🏢 Dealer (B2B)</div>
          <div style="font-size:18px;font-weight:800;color:var(--text1);margin-top:6px;">${formatCurrency(dealRev)}</div>
          <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">${dealCount} dealers (${dealPct}%)</div>
        </div>
      </div>

      <div>
        <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text3);margin-bottom:6px;">
          <span>Retail Share: <strong>${custPct}%</strong></span>
          <span>Dealer Share: <strong>${dealPct}%</strong></span>
        </div>
        <div style="width:100%;height:10px;background:var(--bg-secondary);border-radius:6px;overflow:hidden;display:flex;border:1px solid var(--border);">
          <div style="width:${custPct}%;height:100%;background:#3b82f6;"></div>
          <div style="width:${dealPct}%;height:100%;background:#a855f7;"></div>
        </div>
      </div>
    `;
  }

  function renderTopProducts(products) {
    const el = document.getElementById("topProductsWidget");
    if (!el) return;

    if (!products || products.length === 0) {
      el.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text3);">No itemized product sales recorded in this period.</div>`;
      return;
    }

    el.innerHTML = products.slice(0, 6).map((p, idx) => `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--border);">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:11px;font-weight:700;background:var(--primary);color:#fff;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;">${idx + 1}</span>
          <div>
            <div style="font-weight:600;font-size:13px;color:var(--text1);">${esc(p.name)}</div>
            <div style="font-size:11px;color:var(--text3);margin-top:2px;">${esc(p.category || 'General')} • ${esc(p.model || '')}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-weight:700;color:var(--success);font-size:13px;">${formatCurrency(p.revenue)}</div>
          <div style="font-size:11px;color:var(--text3);">${p.quantity} Units Sold</div>
        </div>
      </div>
    `).join("");
  }

  function renderBranches(branches, totalRev) {
    const el = document.getElementById("branchWidget");
    if (!el) return;

    if (!branches || branches.length === 0) {
      el.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text3);">No branch breakdown data available.</div>`;
      return;
    }

    el.innerHTML = branches.map(b => {
      const pct = b.percentage || 0;
      return `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:12.5px;">
            <span style="font-weight:600;color:var(--text1);">🏢 ${esc(b.company)}</span>
            <span style="font-weight:700;color:var(--primary);">${formatCurrency(b.total)} <small style="color:var(--text3);font-weight:normal;">(${b.count} orders)</small></span>
          </div>
          <div style="width:100%;height:8px;background:var(--bg-secondary);border-radius:6px;overflow:hidden;border:1px solid var(--border);">
            <div style="width:${Math.min(100, Math.max(2, pct))}%;height:100%;background:#06b6d4;border-radius:6px;"></div>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderDailyTimeline(trend) {
    const el = document.getElementById("dailyTrendWidget");
    if (!el) return;

    if (!trend || trend.length === 0) {
      el.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text3);">No daily trend data available for this range.</div>`;
      return;
    }

    const maxRev = Math.max(...trend.map(t => t.revenue || 0), 1);

    el.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(105px, 1fr));gap:10px;">
        ${trend.slice(-14).map(t => {
          const heightPct = Math.min(100, Math.max(12, ((t.revenue || 0) / maxRev) * 100));
          return `
            <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:10px;padding:10px 8px;text-align:center;display:flex;flex-direction:column;justify-content:space-between;min-height:100px;">
              <div style="font-size:11px;color:var(--text3);font-weight:600;">${formatDate(t.date).slice(0, 6)}</div>
              <div style="height:44px;display:flex;align-items:flex-end;justify-content:center;margin:6px 0;">
                <div style="width:22px;height:${heightPct}%;background:linear-gradient(180deg, #3b82f6 0%, #1d4ed8 100%);border-radius:4px;" title="${formatCurrency(t.revenue)} (${t.orders} orders)"></div>
              </div>
              <div style="font-size:11.5px;font-weight:700;color:var(--text1);">${formatCurrency(t.revenue)}</div>
              <div style="font-size:10px;color:var(--text3);">${t.orders} ord</div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function renderSalesTable(sales) {
    const tbody = document.getElementById("salesAnalyticsTableBody");
    const countEl = document.getElementById("salesRegistryCount");
    if (!tbody) return;

    if (countEl) countEl.textContent = `Showing latest ${sales.length} orders`;

    if (!sales || sales.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--text3);">No sales recorded in selected timeframe.</td></tr>`;
      return;
    }

    tbody.innerHTML = sales.map(s => `
      <tr>
        <td style="font-size:12.5px;white-space:nowrap;font-weight:500;">${formatDate(s.sale_date)}</td>
        <td style="font-family:monospace;font-size:12px;font-weight:700;color:var(--text1);">SALE-${s.id}</td>
        <td style="font-weight:600;color:var(--text1);">${esc(s.customer_name || 'Counter Sale')}</td>
        <td>
          <span class="badge ${s.party_type === 'dealer' ? 'badge-purple' : 'badge-primary'}" style="font-size:11px;">
            ${s.party_type === 'dealer' ? '🏢 Dealer' : '👤 Retail'}
          </span>
        </td>
        <td style="font-size:12px;color:var(--text2);">${esc(s.company_name || '—')}</td>
        <td style="font-size:12px;"><span class="badge" style="background:var(--bg-secondary);">${esc(s.payment_mode || 'Cash')}</span></td>
        <td>
          <span class="badge ${s.payment_status === 'paid' || s.payment_status === 'completed' ? 'badge-success' : 'badge-warning'}">
            ${esc(s.payment_status || 'completed')}
          </span>
        </td>
        <td style="text-align:right;font-weight:700;color:var(--success);font-size:13px;">
          ${formatCurrency(s.grand_total || 0)}
        </td>
      </tr>
    `).join("");
  }

  // Filter Listeners
  on("salesAnalyticsFilterBtn", "click", fetchSalesAnalytics);

  // Export Sales CSV (fetches all matching sales on demand)
  on("exportSalesAnalyticsCsvBtn", "click", async () => {
    try {
      const sDate = startInp?.value || firstOfMonth;
      const eDate = endInp?.value || todayStr;
      const res = await fetch(`${API_BASE}/reports?action=sales-analytics&company_id=${compId}&start_date=${sDate}&end_date=${eDate}&limit=all`, { headers: authHeaders() });
      const data = await res.json();
      const allSales = (data && data.success) ? (data.recentSales || []) : (cachedAnalytics?.recentSales || []);
      if (allSales.length === 0) {
        showToast("No sales data to export.", "warning");
        return;
      }

      const headers = ["ID", "Date", "Customer / Dealer", "Channel", "Branch", "Payment Mode", "Payment Status", "Taxable", "Tax", "Paid", "Pending", "Grand Total"];
      let csvContent = headers.map(h => `"${h.replace(/"/g, '""')}"`).join(",") + "\n";

      allSales.forEach(s => {
        const row = [
          s.id || "",
          s.sale_date || "",
          s.customer_name || "",
          s.party_type || "customer",
          s.company_name || "",
          s.payment_mode || "",
          s.payment_status || "",
          s.taxable_amount || 0,
          s.tax_amount || 0,
          s.paid_amount || 0,
          s.pending_amount || 0,
          s.grand_total || 0
        ];
        csvContent += row.map(c => `"${sanitizeCsvCell(c).replace(/"/g, '""')}"`).join(",") + "\n";
      });

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `Sales_Analytics_${sDate}_to_${eDate}.csv`;
      link.click();
      showToast("Sales analytics exported to CSV!", "success");
    } catch (err) {
      showToast("Export error: " + err.message, "error");
    }
  });

  // Dedicated Sales Analytics Statement Print Handler
  async function printSalesAnalyticsReport() {
    const sDate = startInp?.value || firstOfMonth;
    const eDate = endInp?.value || todayStr;
    const res = await fetch(`${API_BASE}/reports?action=sales-analytics&company_id=${compId}&start_date=${sDate}&end_date=${eDate}&limit=all`, { headers: authHeaders() });
    const fullData = await res.json();
    const src = (fullData && fullData.success) ? fullData : cachedAnalytics;
    if (!src || !src.kpis) {
      showToast("No sales analytics data to print.", "warning");
      return;
    }

    let compName = "Consolidated Sales Analytics";
    let compGstin = "";
    if (compId !== "all" && window.currentCompanies) {
      const f = window.currentCompanies.find(c => String(c.id) === String(compId));
      if (f) {
        compName = f.name || compName;
        compGstin = f.gstin || "";
      }
    } else if (window.currentUser && window.currentUser.company_name) {
      compName = window.currentUser.company_name;
      compGstin = window.currentUser.company_gstin || "";
    }

    const k = src.kpis || {};
    const modes = src.paymentModes || [];
    const topProds = src.topProducts || [];
    const channels = src.channels || [];
    const sales = src.recentSales || [];

    const printWindow = window.open("", "_blank", "width=1100,height=900");
    if (!printWindow) {
      alert("Please allow popups to print the sales report.");
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Sales Analytics Report — ${esc(compName)}</title>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; margin: 18px; color: #111; font-size: 11px; line-height: 1.4; }
          .no-print { margin-bottom: 16px; text-align: right; }
          .print-btn { background: #1e40af; color: #fff; border: none; padding: 8px 18px; border-radius: 4px; font-weight: bold; cursor: pointer; font-size: 13px; }
          .header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
          .company-name { font-size: 18px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
          .company-sub { font-size: 11px; color: #333; margin-top: 2px; }
          .report-title { font-size: 14px; font-weight: 700; text-transform: uppercase; margin-top: 6px; color: #1e3a8a; }
          .period-box { font-size: 11px; margin-top: 4px; font-weight: 600; color: #333; }
          
          .kpi-table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
          .kpi-table td { border: 1px solid #777; padding: 6px 10px; font-size: 11px; }
          .kpi-label { font-weight: 600; color: #333; background: #f3f4f6; }
          .kpi-val { font-weight: 700; text-align: right; font-size: 12px; color: #1e3a8a; }

          .section-title { font-size: 12px; font-weight: 700; text-transform: uppercase; margin: 14px 0 6px; border-bottom: 1px solid #777; padding-bottom: 3px; color: #111; }
          
          .two-col-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 14px; }

          .data-table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10px; }
          .data-table th, .data-table td { border: 1px solid #bbb; padding: 5px 6px; text-align: left; }
          .data-table th { background: #e5e7eb; font-weight: 700; text-transform: uppercase; font-size: 9.5px; color: #111; }
          .data-table tr:nth-child(even) { background: #fafafa; }
          .data-table tr { page-break-inside: avoid; }
          .amount-col { text-align: right; font-weight: 600; }

          .sign-section { margin-top: 36px; display: flex; justify-content: space-between; page-break-inside: avoid; }
          .sign-box { border-top: 1px solid #111; width: 190px; text-align: center; padding-top: 6px; font-size: 11px; font-weight: 600; }

          @media print {
            .no-print { display: none !important; }
            body { margin: 8mm; font-size: 10px; }
            @page { size: landscape; margin: 8mm; }
          }
        </style>
      </head>
      <body>
        <div class="no-print">
          <button class="print-btn" onclick="window.print()">🖨️ Print Sales Report</button>
        </div>

        <div class="header">
          ${window.renderPrintCompanyBlock(compId !== "all" ? compId : compName, `
            <div class="company-name">${esc(compName)}</div>
            ${compGstin ? `<div class="company-sub"><strong>GSTIN:</strong> ${esc(compGstin)}</div>` : ''}
            <div class="report-title">EXECUTIVE SALES ANALYTICS &amp; PERFORMANCE REPORT</div>
            <div class="period-box">Period: <strong>${formatDate(sDate)}</strong> to <strong>${formatDate(eDate)}</strong></div>
            <div style="font-size:10px;color:#555;margin-top:2px;">Generated on: ${new Date().toLocaleString('en-IN')}</div>
          `, { centered: true, size: 52 })}
        </div>

        <table class="kpi-table">
          <tr>
            <td class="kpi-label">Gross Sales Revenue:</td>
            <td class="kpi-val">${formatCurrency(k.totalRevenue || 0)}</td>
            <td class="kpi-label">Total Orders Completed:</td>
            <td class="kpi-val">${(k.totalOrders || 0).toLocaleString('en-IN')}</td>
          </tr>
          <tr>
            <td class="kpi-label">Average Order Value:</td>
            <td class="kpi-val">${formatCurrency(k.avgOrderValue || 0)}</td>
            <td class="kpi-label">Total Units / Products Sold:</td>
            <td class="kpi-val">${(k.totalUnitsSold || 0).toLocaleString('en-IN')} units</td>
          </tr>
          <tr>
            <td class="kpi-label">Total Amount Paid:</td>
            <td class="kpi-val" style="color:#15803d;">${formatCurrency(k.totalPaid || 0)}</td>
            <td class="kpi-label">Pending / Uncollected Balance:</td>
            <td class="kpi-val" style="color:#b91c1c;">${formatCurrency(k.totalPending || 0)}</td>
          </tr>
        </table>

        <div class="two-col-grid">
          <div>
            <div class="section-title">Revenue by Payment Mode</div>
            <table class="data-table">
              <thead>
                <tr>
                  <th>Mode</th>
                  <th style="text-align:right;">Orders</th>
                  <th style="text-align:right;">Total Revenue</th>
                </tr>
              </thead>
              <tbody>
                ${modes.map(m => `
                  <tr>
                    <td style="font-weight:600;">${esc(m.payment_mode || 'Cash')}</td>
                    <td style="text-align:right;">${m.count}</td>
                    <td class="amount-col">${formatCurrency(m.total)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div>
            <div class="section-title">Channel Performance (Retail vs Dealer)</div>
            <table class="data-table">
              <thead>
                <tr>
                  <th>Channel</th>
                  <th style="text-align:right;">Orders</th>
                  <th style="text-align:right;">Total Revenue</th>
                </tr>
              </thead>
              <tbody>
                ${channels.map(c => `
                  <tr>
                    <td style="font-weight:600;">${c.party_type === 'dealer' ? '🏢 Dealer' : '👤 Retail Customer'}</td>
                    <td style="text-align:right;">${c.count}</td>
                    <td class="amount-col">${formatCurrency(c.total)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="section-title">Top Selling Products</div>
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Product / Service Description</th>
              <th style="text-align:right;">Qty Sold</th>
              <th style="text-align:right;">Total Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${topProds.slice(0, 10).map((p, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td style="font-weight:600;">${esc(p.description || 'General Item')}</td>
                <td style="text-align:right;">${p.qty_sold}</td>
                <td class="amount-col">${formatCurrency(p.total_revenue)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="section-title" style="margin-top:16px;">Sales Register (${sales.length} Invoices)</div>
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Invoice #</th>
              <th>Customer / Dealer</th>
              <th>Channel</th>
              <th>Branch</th>
              <th>Mode</th>
              <th>Status</th>
              <th style="text-align:right;">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${sales.slice(0, 100).map(s => `
              <tr>
                <td>${formatDate(s.sale_date)}</td>
                <td style="font-family:monospace;font-weight:600;">SALE-${s.id}</td>
                <td><strong>${esc(s.customer_name || 'Counter Sale')}</strong></td>
                <td>${s.party_type === 'dealer' ? 'Dealer' : 'Retail'}</td>
                <td>${esc(s.company_name || '—')}</td>
                <td>${esc(s.payment_mode || 'Cash')}</td>
                <td>${esc(s.payment_status || 'completed')}</td>
                <td class="amount-col">${formatCurrency(s.grand_total || 0)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="sign-section">
          <div class="sign-box">Prepared By (Sales Manager)</div>
          <div class="sign-box">Finance & Audit Verified</div>
          <div class="sign-box">Authorized Signatory</div>
        </div>
      </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 400);
  }

  // Print Handler
  on("printSalesAnalyticsBtn", "click", printSalesAnalyticsReport);

  // Initial load
  fetchSalesAnalytics();
}


// ══════════════════════════════════════════════════════════════════════════
// 💵 CASH NOTES DENOMINATIONS & DAY-TO-DAY CASH REGISTER SYSTEM
// ══════════════════════════════════════════════════════════════════════════

window.openCashDenominationsModal = async function(initialStart = null, initialEnd = null, initialCompId = null) {
  const existing = document.getElementById("cashDenominationsModalOverlay");
  if (existing) existing.remove();

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const firstDayMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);

  let curStart = initialStart || firstDayMonth;
  let curEnd = initialEnd || todayStr;
  let curCompId = initialCompId || getActiveCompId() || "all";

  const overlay = document.createElement("div");
  overlay.id = "cashDenominationsModalOverlay";
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.6);backdrop-filter:blur(4px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;";

  const compList = (window.currentCompanies && window.currentCompanies.length > 0)
    ? window.currentCompanies
    : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);

  overlay.innerHTML = `
    <div class="modal-box" style="background:var(--bg-card, #ffffff);color:var(--text1, #0f172a);max-width:1050px;width:100%;max-height:92vh;border-radius:12px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.2),0 10px 10px -5px rgba(0,0,0,0.1);display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--border-color, #e2e8f0);">
      
      <!-- MODAL HEADER -->
      <div style="padding:16px 20px;border-bottom:1px solid var(--border-color, #e2e8f0);display:flex;justify-content:space-between;align-items:center;background:linear-gradient(135deg, #f0fdf4, #ffffff);">
        <div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:22px;">💵</span>
            <h3 style="margin:0;font-size:17px;font-weight:700;color:#065f46;">Cash Notes Denominations & Day-to-Day Cash Register</h3>
          </div>
          <div style="font-size:12px;color:#047857;margin-top:2px;">
            Physical currency notes tracking, cashier daybook, and consolidated date-range breakdown
          </div>
        </div>
        <button type="button" class="btn btn-xs btn-outline" id="closeCashDenomModalBtn" style="font-size:16px;width:32px;height:32px;padding:0;display:flex;align-items:center;justify-content:center;border-radius:6px;">&times;</button>
      </div>

      <!-- FILTER & ACTIONS TOOLBAR -->
      <div style="padding:12px 20px;background:var(--bg-secondary, #f8fafc);border-bottom:1px solid var(--border-color, #e2e8f0);display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;">
        
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-xs btn-outline cdn-preset-btn" data-preset="today" style="font-weight:600;">Today</button>
          <button type="button" class="btn btn-xs btn-outline cdn-preset-btn" data-preset="yesterday" style="font-weight:600;">Yesterday</button>
          <button type="button" class="btn btn-xs btn-outline cdn-preset-btn" data-preset="week" style="font-weight:600;">This Week</button>
          <button type="button" class="btn btn-xs btn-outline cdn-preset-btn" data-preset="month" style="font-weight:600;background:#dcfce7;color:#166534;border-color:#86efac;">This Month</button>
          <button type="button" class="btn btn-xs btn-outline cdn-preset-btn" data-preset="fy" style="font-weight:600;">This FY</button>
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:4px;">
            <label style="font-size:11.5px;font-weight:600;color:var(--text3);margin:0;">From:</label>
            <input type="date" id="cdnStartInp" value="${curStart}" class="form-input" style="height:32px;font-size:12px;padding:2px 8px;width:130px;">
          </div>
          <div style="display:flex;align-items:center;gap:4px;">
            <label style="font-size:11.5px;font-weight:600;color:var(--text3);margin:0;">To:</label>
            <input type="date" id="cdnEndInp" value="${curEnd}" class="form-input" style="height:32px;font-size:12px;padding:2px 8px;width:130px;">
          </div>

          <select id="cdnCompSelect" class="form-select" style="height:32px;font-size:12px;padding:2px 8px;max-width:180px;">
            <option value="all" ${curCompId === 'all' ? 'selected' : ''}>🌐 All Companies</option>
            ${compList.map(c => `<option value="${c.id}" ${String(c.id) === String(curCompId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>

          <button type="button" class="btn btn-sm btn-primary" id="cdnApplyFilterBtn" style="height:32px;padding:4px 14px;font-weight:700;display:inline-flex;align-items:center;gap:4px;">
            <span>🔍</span> Filter
          </button>
        </div>

        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="btn btn-sm btn-secondary" id="cdnExportCsvBtn" style="height:32px;padding:4px 12px;font-weight:600;display:inline-flex;align-items:center;gap:4px;">
            <span>📥</span> Export CSV
          </button>
          <button type="button" class="btn btn-sm btn-secondary" id="cdnPrintSlipBtn" style="height:32px;padding:4px 14px;font-weight:700;background:#059669;color:#ffffff;border:none;display:inline-flex;align-items:center;gap:4px;">
            <span>🖨️</span> Print Cash Register
          </button>
        </div>

      </div>

      <!-- MODAL BODY CONTAINER (Scrollable) -->
      <div id="cdnModalBody" style="padding:20px;overflow-y:auto;flex:1;">
        <div style="text-align:center;padding:40px;color:var(--text3);">
          <div class="spinner" style="margin-bottom:10px;"></div>
          Fetching cash notes denominations & day-to-day register...
        </div>
      </div>

    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector("#closeCashDenomModalBtn").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });

  let currentDenomData = null;

  async function loadData() {
    const sDate = document.getElementById("cdnStartInp").value;
    const eDate = document.getElementById("cdnEndInp").value;
    const cId = document.getElementById("cdnCompSelect").value;
    const bodyEl = document.getElementById("cdnModalBody");
    if (!bodyEl) return;

    bodyEl.innerHTML = `
      <div style="text-align:center;padding:40px;color:var(--text3);">
        <div class="spinner" style="margin-bottom:10px;"></div>
        Fetching cash notes denominations & day-to-day register...
      </div>
    `;

    try {
      const res = await fetch(`${API_BASE}/reports?action=cash-denominations&company_id=${cId}&start_date=${sDate}&end_date=${eDate}`, {
        headers: authHeaders()
      });
      const data = await res.json();
      if (!data.success) {
        bodyEl.innerHTML = `<div class="alert alert-danger" style="margin:20px;">${esc(data.error || "Failed to load denominations")}</div>`;
        return;
      }

      currentDenomData = data;
      renderDenominationsView(data, sDate, eDate);
    } catch (err) {
      bodyEl.innerHTML = `<div class="alert alert-danger" style="margin:20px;">Error loading denominations: ${esc(err.message)}</div>`;
    }
  }

  function renderDenominationsView(data, sDate, eDate) {
    const bodyEl = document.getElementById("cdnModalBody");
    if (!bodyEl) return;

    const t = data.totals || {};
    const notes = t.notes || {};
    const notesVal = t.notesValue || {};
    const daily = data.dailyRegister || [];
    const standardNotes = [2000, 500, 200, 100, 50, 20, 10];

    const totalCollected = parseFloat(t.totalCashCollected || 0);
    const calculatedNotes = parseFloat(t.calculatedNotesTotal || 0);
    const totalPcs = parseInt(t.totalNotesCount, 10) || 0;
    const totalTxns = parseInt(t.totalTransactions, 10) || 0;

    // Check discrepancy
    const hasDiscrepancy = Math.abs(totalCollected - calculatedNotes) > 0.01 && calculatedNotes > 0;

    bodyEl.innerHTML = `
      <!-- KPI CARDS ROW -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(210px, 1fr));gap:14px;margin-bottom:20px;">
        
        <div style="background:linear-gradient(135deg, rgba(16,185,129,0.12), rgba(5,150,105,0.04));border:1.5px solid rgba(16,185,129,0.3);border-radius:10px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:11px;font-weight:700;text-transform:uppercase;color:#047857;letter-spacing:0.5px;">Gross Cash Collected</span>
            <span style="font-size:18px;">💵</span>
          </div>
          <div style="font-size:22px;font-weight:800;color:#065f46;margin-top:4px;">${formatCurrency(totalCollected)}</div>
          <div style="font-size:11.5px;color:#047857;margin-top:4px;">Across ${totalTxns} Cash Receipts / Sales</div>
        </div>

        <div style="background:linear-gradient(135deg, rgba(59,130,246,0.12), rgba(37,99,235,0.04));border:1.5px solid rgba(59,130,246,0.3);border-radius:10px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:11px;font-weight:700;text-transform:uppercase;color:#1e40af;letter-spacing:0.5px;">Total Currency Notes</span>
            <span style="font-size:18px;">🔢</span>
          </div>
          <div style="font-size:22px;font-weight:800;color:#1d4ed8;margin-top:4px;">${totalPcs.toLocaleString('en-IN')} <span style="font-size:14px;font-weight:600;">Pieces</span></div>
          <div style="font-size:11.5px;color:#1e40af;margin-top:4px;">Calculated Value: ${formatCurrency(calculatedNotes)}</div>
        </div>

        <div style="background:linear-gradient(135deg, rgba(168,85,247,0.12), rgba(126,34,206,0.04));border:1.5px solid rgba(168,85,247,0.3);border-radius:10px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:11px;font-weight:700;text-transform:uppercase;color:#7e22ce;letter-spacing:0.5px;">Active Cash Days</span>
            <span style="font-size:18px;">📅</span>
          </div>
          <div style="font-size:22px;font-weight:800;color:#6b21a8;margin-top:4px;">${daily.length} <span style="font-size:14px;font-weight:600;">Days</span></div>
          <div style="font-size:11.5px;color:#7e22ce;margin-top:4px;">In selected period (${sDate} to ${eDate})</div>
        </div>

        <div style="background:linear-gradient(135deg, rgba(245,158,11,0.12), rgba(217,119,6,0.04));border:1.5px solid rgba(245,158,11,0.3);border-radius:10px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:11px;font-weight:700;text-transform:uppercase;color:#b45309;letter-spacing:0.5px;">Average Daily Cash</span>
            <span style="font-size:18px;">📊</span>
          </div>
          <div style="font-size:22px;font-weight:800;color:#92400e;margin-top:4px;">${formatCurrency(daily.length > 0 ? (totalCollected / daily.length) : 0)}</div>
          <div style="font-size:11.5px;color:#b45309;margin-top:4px;">Per active cash collection day</div>
        </div>

      </div>

      ${hasDiscrepancy ? `
        <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px 14px;margin-bottom:18px;display:flex;align-items:center;gap:10px;font-size:12.5px;color:#92400e;">
          <span>⚠️</span>
          <div>
            <strong>Notice:</strong> Detailed physical note counts recorded total <strong>${formatCurrency(calculatedNotes)}</strong>, while gross cash amount entered was <strong>${formatCurrency(totalCollected)}</strong>. 
            (Some earlier transactions may not have had individual note counts entered).
          </div>
        </div>
      ` : ''}

      <!-- SECTION 1: CONSOLIDATED CURRENCY NOTES BREAKDOWN (RANGE SUMMARY) -->
      <div style="background:var(--bg-card, #ffffff);border:1px solid var(--border-color, #e2e8f0);border-radius:10px;padding:16px;margin-bottom:24px;box-shadow:0 1px 3px rgba(0,0,0,0.05);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <h4 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              <span>🧮</span> Consolidated Currency Notes Breakdown
            </h4>
            <span style="font-size:12px;color:var(--text3);">Total count and subtotal value for each Indian Rupee note denomination</span>
          </div>
          <span class="badge badge-success" style="font-size:12px;padding:4px 10px;">
            Total: ${totalPcs.toLocaleString('en-IN')} Notes = ${formatCurrency(calculatedNotes || totalCollected)}
          </span>
        </div>

        <!-- 7 Denominations Grid -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:10px;">
          ${standardNotes.map(n => {
            const count = notes[n] || 0;
            const amt = notesVal[n] || (count * n);
            const pct = calculatedNotes > 0 ? Math.round((amt / calculatedNotes) * 100) : 0;
            const isNoteActive = count > 0;
            return `
              <div style="background:${isNoteActive ? 'linear-gradient(135deg, #f0fdf4, #ffffff)' : 'var(--bg-secondary, #f8fafc)'};border:1.5px solid ${isNoteActive ? '#86efac' : 'var(--border-color, #e2e8f0)'};border-radius:8px;padding:10px;text-align:center;transition:transform 0.15s ease;">
                <div style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:800;background:${isNoteActive ? '#166534' : '#64748b'};color:#ffffff;margin-bottom:6px;">
                  ₹${n} Note
                </div>
                <div style="font-size:18px;font-weight:800;color:${isNoteActive ? '#15803d' : 'var(--text3)'};">
                  ${count.toLocaleString('en-IN')} <span style="font-size:11px;font-weight:500;">pcs</span>
                </div>
                <div style="font-size:13px;font-weight:700;color:var(--text1);margin-top:2px;">
                  ${formatCurrency(amt)}
                </div>
                <div style="background:#e2e8f0;border-radius:10px;height:4px;width:100%;margin-top:6px;overflow:hidden;">
                  <div style="background:#16a34a;height:100%;width:${pct}%;"></div>
                </div>
                <div style="font-size:10px;color:var(--text3);margin-top:3px;">${pct}% of value</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- SECTION 2: DAY-TO-DAY CASH REGISTER -->
      <div style="background:var(--bg-card, #ffffff);border:1px solid var(--border-color, #e2e8f0);border-radius:10px;padding:16px;box-shadow:0 1px 3px rgba(0,0,0,0.05);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
          <div>
            <h4 style="margin:0;font-size:15px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:6px;">
              <span>📅</span> Day-to-Day Cash Collection & Denominations Register
            </h4>
            <span style="font-size:12px;color:var(--text3);">Daily cashier closing breakdown sorted chronologically</span>
          </div>
          <span style="font-size:12px;color:var(--text3);">${daily.length} active collection days found</span>
        </div>

        ${daily.length === 0 ? `
          <div style="text-align:center;padding:36px;color:var(--text3);">
            No cash collections recorded in this date range.
          </div>
        ` : `
          <div style="overflow-x:auto;">
            <table class="data-table" style="margin:0;font-size:12px;">
              <thead>
                <tr style="background:var(--bg-secondary);">
                  <th style="min-width:110px;">Date</th>
                  <th style="text-align:center;">Txns</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹2000</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹500</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹200</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹100</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹50</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹20</th>
                  <th style="text-align:center;background:rgba(16,185,129,0.05);">₹10</th>
                  <th style="text-align:center;">Total Notes</th>
                  <th style="text-align:right;font-weight:700;color:#047857;">Day Total (₹)</th>
                  <th style="text-align:center;width:90px;">Action</th>
                </tr>
              </thead>
              <tbody>
                ${daily.map((d, dIdx) => {
                  const dObj = new Date(d.date + 'T00:00:00');
                  const weekday = dObj.toLocaleDateString('en-IN', { weekday: 'short' });
                  const dateFormatted = dObj.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                  return `
                    <tr style="border-bottom:1px solid var(--border-color);">
                      <td>
                        <strong style="color:var(--text1);">${dateFormatted}</strong>
                        <div style="font-size:10.5px;color:var(--text3);">${weekday}</div>
                      </td>
                      <td style="text-align:center;">
                        <span class="badge badge-outline" style="font-weight:700;">${d.transactionsCount}</span>
                      </td>
                      <td style="text-align:center;font-weight:${d.notes[2000] > 0 ? '700' : 'normal'};color:${d.notes[2000] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[2000] || '—'}</td>
                      <td style="text-align:center;font-weight:${d.notes[500] > 0 ? '700' : 'normal'};color:${d.notes[500] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[500] || '—'}</td>
                      <td style="text-align:center;font-weight:${d.notes[2000] > 0 ? '700' : 'normal'};color:${d.notes[200] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[200] || '—'}</td>
                      <td style="text-align:center;font-weight:${d.notes[100] > 0 ? '700' : 'normal'};color:${d.notes[100] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[100] || '—'}</td>
                      <td style="text-align:center;font-weight:${d.notes[50] > 0 ? '700' : 'normal'};color:${d.notes[50] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[50] || '—'}</td>
                      <td style="text-align:center;font-weight:${d.notes[20] > 0 ? '700' : 'normal'};color:${d.notes[20] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[20] || '—'}</td>
                      <td style="text-align:center;font-weight:${d.notes[10] > 0 ? '700' : 'normal'};color:${d.notes[10] > 0 ? '#15803d' : 'var(--text3)'};">${d.notes[10] || '—'}</td>
                      <td style="text-align:center;font-weight:600;">${d.totalNotesCount.toLocaleString('en-IN')} pcs</td>
                      <td style="text-align:right;font-weight:800;color:#047857;font-size:13px;">
                        ${formatCurrency(d.totalCashCollected)}
                      </td>
                      <td style="text-align:center;">
                        <button type="button" class="btn btn-xs btn-outline toggle-day-details-btn" data-day-idx="${dIdx}" style="padding:2px 8px;font-size:11px;font-weight:600;">
                          👁️ Bills (${d.transactions.length})
                        </button>
                      </td>
                    </tr>
                    <!-- Expandable Day Vouchers Row -->
                    <tr id="dayDetailRow_${dIdx}" style="display:none;background:var(--bg-secondary);">
                      <td colspan="12" style="padding:10px 14px;">
                        <div style="font-size:11.5px;font-weight:700;color:var(--text2);margin-bottom:6px;">
                          🧾 Individual Cash Bills & Receipts for ${dateFormatted}:
                        </div>
                        <table style="width:100%;font-size:11.5px;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;border-collapse:collapse;">
                          <thead>
                            <tr style="background:#f1f5f9;border-bottom:1px solid #cbd5e1;text-align:left;">
                              <th style="padding:5px 8px;">Voucher / Receipt #</th>
                              <th style="padding:5px 8px;">Party / Customer</th>
                              <th style="padding:5px 8px;">Cashier</th>
                              <th style="padding:5px 8px;">Denominations Breakdown</th>
                              <th style="padding:5px 8px;text-align:right;">Cash Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${d.transactions.map(t => {
                              const noteParts = [];
                              standardNotes.forEach(val => {
                                if (t.denominations && t.denominations[val] > 0) {
                                  noteParts.push(`${val}×${t.denominations[val]}`);
                                }
                              });
                              const denomStr = noteParts.length > 0 ? noteParts.join(', ') : '<span style="color:var(--text3);">No note breakdown</span>';
                              return `
                                <tr style="border-bottom:1px solid #e2e8f0;">
                                  <td style="padding:5px 8px;font-weight:700;">${esc(t.receipt_number || t.ref_no)}</td>
                                  <td style="padding:5px 8px;">${esc(t.party_name)}</td>
                                  <td style="padding:5px 8px;color:var(--text3);">${esc(t.cashier_name || 'System')}</td>
                                  <td style="padding:5px 8px;font-family:monospace;font-size:11px;color:#15803d;">${denomStr}</td>
                                  <td style="padding:5px 8px;text-align:right;font-weight:700;">${formatCurrency(t.amount)}</td>
                                </tr>
                              `;
                            }).join('')}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    // Attach toggle accordion listeners
    bodyEl.querySelectorAll(".toggle-day-details-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const dIdx = btn.dataset.dayIdx;
        const row = document.getElementById("dayDetailRow_" + dIdx);
        if (!row) return;
        if (row.style.display === "none") {
          row.style.display = "table-row";
          btn.textContent = "✕ Close";
        } else {
          row.style.display = "none";
          const count = daily[dIdx]?.transactions?.length || 0;
          btn.textContent = "👁️ Bills (" + count + ")";
        }
      });
    });
  }

  // Presets handling
  overlay.querySelectorAll(".cdn-preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      overlay.querySelectorAll(".cdn-preset-btn").forEach(b => {
        b.style.background = "";
        b.style.color = "";
        b.style.borderColor = "";
      });
      btn.style.background = "#dcfce7";
      btn.style.color = "#166534";
      btn.style.borderColor = "#86efac";

      const preset = btn.dataset.preset;
      const n = new Date();
      let s = todayStr, e = todayStr;

      if (preset === "today") {
        s = todayStr; e = todayStr;
      } else if (preset === "yesterday") {
        const y = new Date(n);
        y.setDate(y.getDate() - 1);
        s = y.toISOString().slice(0, 10);
        e = s;
      } else if (preset === "week") {
        const day = n.getDay();
        const diff = n.getDate() - day + (day === 0 ? -6 : 1);
        const mon = new Date(n.setDate(diff));
        s = mon.toISOString().slice(0, 10);
        e = todayStr;
      } else if (preset === "month") {
        s = firstDayMonth;
        e = todayStr;
      } else if (preset === "fy") {
        const curM = n.getMonth();
        const curY = n.getFullYear();
        const fyStart = (curM >= 3) ? curY : (curY - 1);
        s = `${fyStart}-04-01`;
        e = todayStr;
      }

      document.getElementById("cdnStartInp").value = s;
      document.getElementById("cdnEndInp").value = e;
      loadData();
    });
  });

  overlay.querySelector("#cdnApplyFilterBtn").addEventListener("click", loadData);

  // Export CSV
  overlay.querySelector("#cdnExportCsvBtn").addEventListener("click", () => {
    if (!currentDenomData || !currentDenomData.dailyRegister || currentDenomData.dailyRegister.length === 0) {
      return showToast("No denomination data available to export", "warning");
    }

    const headers = ["Date", "Transactions Count", "Rs 2000", "Rs 500", "Rs 200", "Rs 100", "Rs 50", "Rs 20", "Rs 10", "Total Notes (Pcs)", "Total Cash Collected (Rs)"];
    let csv = headers.map(h => `"${h}"`).join(",") + "\n";

    currentDenomData.dailyRegister.forEach(d => {
      const row = [
        d.date,
        d.transactionsCount,
        d.notes[2000] || 0,
        d.notes[500] || 0,
        d.notes[200] || 0,
        d.notes[100] || 0,
        d.notes[50] || 0,
        d.notes[20] || 0,
        d.notes[10] || 0,
        d.totalNotesCount || 0,
        d.totalCashCollected || 0
      ];
      csv += row.map(v => `"${sanitizeCsvCell(v).replace(/"/g, '""')}"`).join(",") + "\n";
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Cash_Denominations_Register_${document.getElementById("cdnStartInp").value}_to_${document.getElementById("cdnEndInp").value}.csv`;
    link.click();
    showToast("Cash denominations exported to CSV!", "success");
  });

  // Print Cash Register (Bank Deposit Slip / Daybook)
  overlay.querySelector("#cdnPrintSlipBtn").addEventListener("click", () => {
    if (!currentDenomData) return showToast("No data to print", "warning");
    const sDate = document.getElementById("cdnStartInp").value;
    const eDate = document.getElementById("cdnEndInp").value;
    const cSel = document.getElementById("cdnCompSelect");
    const cName = cSel.options[cSel.selectedIndex]?.text || "All Companies";
    window.printCashDenominationsReport(currentDenomData, sDate, eDate, cName);
  });

  // Load initially
  loadData();
};

// ── Single Transaction Denominations Popup ──
window.openSingleTransactionDenomModal = function(tx) {
  const existing = document.getElementById("singleTxDenomModalOverlay");
  if (existing) existing.remove();

  let denom = tx.denominations;
  if (typeof denom === 'string') {
    try { denom = JSON.parse(denom); } catch(e) { denom = {}; }
  }
  denom = denom || {};

  const standardNotes = [2000, 500, 200, 100, 50, 20, 10];
  let totalPcs = 0;
  let totalVal = 0;

  const rows = standardNotes.map(n => {
    const c = parseInt(denom[n] || denom[String(n)], 10) || 0;
    const v = c * n;
    totalPcs += c;
    totalVal += v;
    return { note: n, count: c, val: v };
  });

  const overlay = document.createElement("div");
  overlay.id = "singleTxDenomModalOverlay";
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.6);backdrop-filter:blur(3px);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;";

  overlay.innerHTML = `
    <div class="modal-box" style="background:#ffffff;color:#0f172a;max-width:440px;width:100%;border-radius:10px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.25);overflow:hidden;border:1px solid #cbd5e1;">
      <div style="padding:14px 18px;border-bottom:1px solid #e2e8f0;background:linear-gradient(135deg, #f0fdf4, #ffffff);display:flex;justify-content:space-between;align-items:center;">
        <div style="font-weight:700;font-size:15px;color:#065f46;display:flex;align-items:center;gap:6px;">
          <span>💵</span> Cash Notes Breakdown
        </div>
        <button type="button" class="btn btn-xs btn-outline" id="closeSingleDenomBtn" style="font-size:16px;width:28px;height:28px;padding:0;">&times;</button>
      </div>

      <div style="padding:16px;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;margin-bottom:14px;font-size:12px;line-height:1.6;">
          <div style="display:flex;justify-content:space-between;">
            <span style="color:#64748b;">Ref / Voucher:</span>
            <strong>${esc(tx.ref_no || tx.receipt_number || 'TX-' + tx.raw_id)}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;">
            <span style="color:#64748b;">Date:</span>
            <span>${esc(tx.transaction_date || tx.payment_date || '')}</span>
          </div>
          <div style="display:flex;justify-content:space-between;">
            <span style="color:#64748b;">Party Name:</span>
            <strong style="color:#0f172a;">${esc(tx.party_name || 'Counter Customer')}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;border-top:1px dashed #cbd5e1;padding-top:4px;margin-top:4px;">
            <span style="color:#047857;font-weight:600;">Recorded Amount:</span>
            <strong style="color:#047857;font-size:13px;">${formatCurrency(tx.amount_in || tx.amount || 0)}</strong>
          </div>
        </div>

        <table style="width:100%;font-size:12px;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;">
          <thead>
            <tr style="background:#f1f5f9;border-bottom:1px solid #cbd5e1;text-align:left;">
              <th style="padding:6px 10px;">Denomination</th>
              <th style="padding:6px 10px;text-align:center;">Count (Pcs)</th>
              <th style="padding:6px 10px;text-align:right;">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr style="border-bottom:1px solid #f1f5f9;background:${r.count > 0 ? '#f0fdf4' : '#ffffff'};">
                <td style="padding:6px 10px;font-weight:600;">₹${r.note}</td>
                <td style="padding:6px 10px;text-align:center;font-weight:${r.count > 0 ? '700' : 'normal'};color:${r.count > 0 ? '#15803d' : '#94a3b8'};">
                  ${r.count > 0 ? r.count : '—'}
                </td>
                <td style="padding:6px 10px;text-align:right;font-weight:${r.count > 0 ? '700' : 'normal'};color:${r.count > 0 ? '#0f172a' : '#94a3b8'};">
                  ${r.count > 0 ? formatCurrency(r.val) : '—'}
                </td>
              </tr>
            `).join('')}
            <tr style="background:#ecfdf5;border-top:2px solid #86efac;font-weight:800;">
              <td style="padding:8px 10px;color:#065f46;">TOTAL</td>
              <td style="padding:8px 10px;text-align:center;color:#065f46;">${totalPcs} pcs</td>
              <td style="padding:8px 10px;text-align:right;color:#065f46;">${formatCurrency(totalVal)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style="padding:10px 18px;border-top:1px solid #e2e8f0;background:#f8fafc;display:flex;justify-content:flex-end;">
        <button type="button" class="btn btn-sm btn-secondary" id="closeSingleDenomBottomBtn">Close</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector("#closeSingleDenomBtn").onclick = () => overlay.remove();
  overlay.querySelector("#closeSingleDenomBottomBtn").onclick = () => overlay.remove();
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
};

// ── Print Cash Register & Bank Deposit Slip ──
window.printCashDenominationsReport = function(data, sDate, eDate, compName = "All Companies") {
  const printWin = window.open("", "_blank", "width=900,height=960");
  if (!printWin) return alert("Please allow popups to print cash register.");

  const t = data.totals || {};
  const notes = t.notes || {};
  const notesVal = t.notesValue || {};
  const daily = data.dailyRegister || [];
  const standardNotes = [2000, 500, 200, 100, 50, 20, 10];

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Cash Register & Denominations (${sDate} to ${eDate})</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; padding: 24px; color: #000000; background: #fff; font-size: 12px; }
    .header-box { text-align: center; border-bottom: 2px solid #000; padding-bottom: 12px; margin-bottom: 16px; }
    .comp-name { font-size: 18px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
    .doc-title { font-size: 14px; font-weight: 700; margin-top: 4px; text-transform: uppercase; color: #1e3a8a; }
    .doc-period { font-size: 12px; color: #475569; margin-top: 3px; }
    .kpi-row { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 18px; border: 1px solid #cbd5e1; padding: 10px; border-radius: 6px; }
    .kpi-item { text-align: center; flex: 1; }
    .kpi-title { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi-val { font-size: 16px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 11.5px; }
    th, td { border: 1px solid #94a3b8; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .bold { font-weight: 700; }
    .sign-section { display: flex; justify-content: space-between; margin-top: 40px; padding-top: 20px; }
    .sign-box { border-top: 1px dashed #000; width: 200px; text-align: center; padding-top: 6px; font-size: 11px; font-weight: 600; }
    @media print {
      body { padding: 10mm; }
      @page { size: A4 portrait; margin: 10mm; }
    }
  </style>
</head>
<body>
  <div class="header-box">
    ${window.renderPrintCompanyBlock(compName, `
      <div class="comp-name">${esc(compName)}</div>
      <div class="doc-title">DAILY CASH REGISTER &amp; CURRENCY DENOMINATIONS STATEMENT</div>
      <div class="doc-period">Audit Period: ${sDate} to ${eDate} | Generated on ${new Date().toLocaleString('en-IN')}</div>
    `, { centered: true, size: 50 })}
  </div>

  <div class="kpi-row">
    <div class="kpi-item">
      <div class="kpi-title">Gross Cash Collected</div>
      <div class="kpi-val">₹${parseFloat(t.totalCashCollected || 0).toLocaleString('en-IN', {minimumFractionDigits:2})}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-title">Total Currency Notes</div>
      <div class="kpi-val">${parseInt(t.totalNotesCount || 0, 10).toLocaleString('en-IN')} Pcs</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-title">Calculated Notes Value</div>
      <div class="kpi-val">₹${parseFloat(t.calculatedNotesTotal || 0).toLocaleString('en-IN', {minimumFractionDigits:2})}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-title">Collection Days</div>
      <div class="kpi-val">${daily.length} Days (${t.totalTransactions || 0} Bills)</div>
    </div>
  </div>

  <h4 style="margin-bottom:8px;font-size:12px;text-transform:uppercase;">1. Consolidated Currency Notes Breakdown (Bank Deposit Format)</h4>
  <table>
    <thead>
      <tr>
        <th style="width:25%;">Denomination</th>
        <th style="width:25%;" class="text-center">Count / Pieces</th>
        <th style="width:25%;" class="text-right">Subtotal Value (₹)</th>
        <th style="width:25%;" class="text-right">% of Total</th>
      </tr>
    </thead>
    <tbody>
      ${standardNotes.map(n => {
        const c = notes[n] || 0;
        const v = notesVal[n] || (c * n);
        const p = t.calculatedNotesTotal > 0 ? ((v / t.calculatedNotesTotal) * 100).toFixed(1) : '0.0';
        return `
          <tr>
            <td class="bold">₹${n} Note</td>
            <td class="text-center">${c > 0 ? c.toLocaleString('en-IN') : '—'}</td>
            <td class="text-right bold">${v > 0 ? '₹' + v.toLocaleString('en-IN', {minimumFractionDigits:2}) : '—'}</td>
            <td class="text-right">${p}%</td>
          </tr>
        `;
      }).join('')}
      <tr style="background:#f8fafc;font-weight:800;">
        <td>TOTALS</td>
        <td class="text-center">${parseInt(t.totalNotesCount || 0, 10).toLocaleString('en-IN')} pcs</td>
        <td class="text-right">₹${parseFloat(t.calculatedNotesTotal || t.totalCashCollected || 0).toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
        <td class="text-right">100.0%</td>
      </tr>
    </tbody>
  </table>

  <h4 style="margin-bottom:8px;font-size:12px;text-transform:uppercase;">2. Day-to-Day Cash Register & Cashier Closings</h4>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th class="text-center">Txns</th>
        <th class="text-center">2000</th>
        <th class="text-center">500</th>
        <th class="text-center">200</th>
        <th class="text-center">100</th>
        <th class="text-center">50</th>
        <th class="text-center">20</th>
        <th class="text-center">10</th>
        <th class="text-center">Total Notes</th>
        <th class="text-right">Day Cash Total (₹)</th>
      </tr>
    </thead>
    <tbody>
      ${daily.map(d => `
        <tr>
          <td class="bold">${d.date}</td>
          <td class="text-center">${d.transactionsCount}</td>
          <td class="text-center">${d.notes[2000] || '—'}</td>
          <td class="text-center">${d.notes[500] || '—'}</td>
          <td class="text-center">${d.notes[200] || '—'}</td>
          <td class="text-center">${d.notes[100] || '—'}</td>
          <td class="text-center">${d.notes[50] || '—'}</td>
          <td class="text-center">${d.notes[20] || '—'}</td>
          <td class="text-center">${d.notes[10] || '—'}</td>
          <td class="text-center">${d.totalNotesCount} pcs</td>
          <td class="text-right bold">₹${parseFloat(d.totalCashCollected).toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>

  <div class="sign-section">
    <div class="sign-box">Cashier / Collected By</div>
    <div class="sign-box">Accounts Auditor</div>
    <div class="sign-box">Authorized Store Manager</div>
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 300);
    };
  </script>
</body>
</html>`;

  printWin.document.write(html);
  printWin.document.close();
};
