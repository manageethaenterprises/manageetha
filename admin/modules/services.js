// ═══════════════════════════════════════════════════
// BUSINESS ERP — services.js
// Complete Service Jobs Management, Warranty Lookup, Payments, Parts Cart & Mechanics
// ═══════════════════════════════════════════════════

window.renderServicesModule = async function (tabKey, container) {
  const serviceTabs = [
    { key: 'svc_today_tasks', label: 'Today Tasks', icon: '📋', aliases: ['svc_tasks'] },
    { key: 'svc_get_details', label: 'Get Details & Warranty Check', icon: '🔍', aliases: ['service', 'get_details'] },
    { key: 'svc_warranty', label: 'Warranty Services', icon: '🛡️', aliases: ['warranty'] },
    { key: 'svc_paid', label: 'Paid Services', icon: '💰', aliases: ['paid'] },
    { key: 'svc_mechanics', label: 'Technicians & Staff', icon: '🔧', aliases: ['mechanics', 'staff', 'technicians'] },
    { key: 'svc_payments', label: 'Payments & Spare Parts', icon: '💸', aliases: ['payments'] },
    { key: 'svc_receipts', label: 'Service Receipts', icon: '🧾', aliases: ['receipts'] },
    { key: 'svc_replacement', label: 'Warranty Replacement', icon: '🔄', aliases: ['replacement'] }
  ];

  
  const subBar = window.renderModuleSubTabsBar(serviceTabs, tabKey);
  if (!subBar.activeKey) {
    container.innerHTML = subBar.html;
    return;
  }

  const effectiveKey = subBar.activeKey;

  container.innerHTML = `
    <div class="card" style="padding:0;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.05);border-radius:12px;border:1px solid var(--border);">
      ${subBar.html}
      <div class="sub-content-area" id="srvSubContent" style="padding:20px;">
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

  const subArea = document.getElementById("srvSubContent");
  if (effectiveKey === 'svc_today_tasks') {
    if (window.renderTodayTasksModule) await window.renderTodayTasksModule('svc_today_tasks', subArea);
    else loadJobsSubTab(effectiveKey);
  }
  else if (effectiveKey === 'svc_get_details') loadGetDetailsSubTab();
  else if (effectiveKey === 'svc_mechanics') loadMechanicsSubTab();
  else if (effectiveKey === 'svc_payments') loadPaymentsSubTab();
  else if (effectiveKey === 'svc_receipts') loadServiceReceiptsSubTab();
  else if (effectiveKey === 'svc_replacement') loadWarrantyReplacementSubTab();
  else loadJobsSubTab(effectiveKey);
};

if (window.registerModuleRoute) {
  window.registerModuleRoute(
    [
      'service', 'service_jobs', 'mechanics', 'svc_tasks', 'get_details',
      'warranty', 'paid', 'staff', 'payments', 'replacement',
      'svc_today_tasks', 'svc_get_details', 'svc_warranty',
      'svc_paid', 'svc_mechanics', 'svc_payments', 'svc_receipts', 'svc_replacement'
    ],
    window.renderServicesModule
  );
}

// ── SubTab 1: Get Details & Warranty Eligibility Check via Barcode / DC / Invoice / Serial No ──
function loadGetDetailsSubTab() {
  const subContent = document.getElementById("srvSubContent");

  subContent.innerHTML = `
    <div style="max-width:900px;margin:0 auto;">
      <div style="text-align:center;margin-bottom:24px;">
        <h2 style="font-size:20px;font-weight:700;color:var(--text1);margin-bottom:6px;">🔍 Equipment Service & Warranty Eligibility Lookup</h2>
        <p style="font-size:13px;color:var(--text3);margin:0;">Scan Machine Serial Barcode or enter Invoice / Delivery Challana Number (DC) to check 1-Year Warranty eligibility</p>
      </div>

      <div style="background:var(--bg-secondary);padding:20px;border-radius:12px;border:2px solid var(--primary);margin-bottom:24px;box-shadow:0 4px 12px rgba(0,0,0,0.04);">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <div style="position:relative;flex:1;min-width:260px;">
            <input type="text" id="svcLookupInp" class="form-input" placeholder="Scan Barcode / Enter Invoice No, DC No, or Machine Serial No..." style="font-weight:700;font-size:14px;padding-left:38px;height:44px;border-color:var(--primary);" autocomplete="off">
            <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:18px;">📷</span>
          </div>
          <button type="button" class="btn btn-primary" id="svcLookupBtn" style="height:44px;padding:0 24px;font-weight:700;font-size:14px;background:linear-gradient(135deg,var(--primary),#2563eb);">⚡ Search & Check Warranty</button>
        </div>
      </div>

      <div id="warrantyResultArea" style="display:none;"></div>
    </div>
  `;

  const lookupInp = document.getElementById("svcLookupInp");
  const lookupBtn = document.getElementById("svcLookupBtn");

  const runLookup = async () => {
    const q = lookupInp.value.trim();
    if (!q) return showToast("Please scan or enter an Invoice No, DC No, or Machine Serial No", "error");

    setButtonLoading(lookupBtn, true, "Checking...");
    const resArea = document.getElementById("warrantyResultArea");
    resArea.style.display = "block";
    resArea.innerHTML = `<div style="text-align:center;padding:30px;"><div class="spinner"></div><p style="margin-top:10px;color:var(--text2);font-weight:600;">Searching sales records & calculating warranty eligibility...</p></div>`;

    try {
      const res = await fetch(`${API_BASE}/services?action=lookup-warranty&query=${encodeURIComponent(q)}`, { headers: authHeaders() });
      const data = await res.json();

      if (!data.success) {
        resArea.innerHTML = `<div class="card" style="background:#fef2f2;border:1px solid #fca5a5;color:#dc2626;padding:16px;">❌ ${esc(data.error || "Lookup failed")}</div>`;
        return;
      }

      const d = data.details || {};
      const isEligible = data.warranty_eligible;
      const days = d.days_elapsed;

      resArea.innerHTML = `
        <div class="card" style="background:${isEligible ? '#f0fdf4' : '#fffbe6'};border:2px solid ${isEligible ? '#bbf7d0' : '#fef3c7'};padding:20px;border-radius:12px;">
          <!-- WARRANTY BADGE BANNER -->
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid ${isEligible ? '#dcfce7' : '#fef08a'};">
            <div>
              <span class="badge ${isEligible ? 'badge-success' : 'badge-warning'}" style="font-size:14px;padding:6px 12px;font-weight:700;">
                ${isEligible ? '🟢 ELIGIBLE FOR FREE WARRANTY SERVICE' : '🔴 WARRANTY EXPIRED / CHARGED SERVICE'}
              </span>
              <div style="font-size:13px;color:${isEligible ? '#166534' : '#b45309'};margin-top:6px;font-weight:600;">
                ${esc(data.warranty_message)}
              </div>
            </div>
            ${days !== null && days !== undefined ? `
              <div style="text-align:right;">
                <div style="font-size:20px;font-weight:800;color:${isEligible ? '#15803d' : '#d97706'};">${days} Days</div>
                <div style="font-size:11px;color:var(--text3);">Since Purchase Date (1 Year = 365 Days)</div>
              </div>
            ` : ''}
          </div>

          <!-- DETAILS GRID -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px;">
            <div style="background:var(--bg-primary);padding:12px;border-radius:8px;border:1px solid var(--border);">
              <div style="font-size:11px;color:var(--text3);text-transform:uppercase;font-weight:700;margin-bottom:4px;">👤 Customer Details</div>
              <div style="font-size:14px;font-weight:700;color:var(--text1);">${esc(d.customer_name || 'Walk-in / Unknown Customer')}</div>
              ${d.customer_phone ? `<div style="font-size:12px;color:var(--text2);margin-top:2px;">📞 ${esc(d.customer_phone)}</div>` : ''}
              ${d.village ? `<div style="font-size:12px;color:var(--text3);margin-top:2px;">📍 ${esc(d.village)}, ${esc(d.mandal || '')}</div>` : ''}
            </div>

            <div style="background:var(--bg-primary);padding:12px;border-radius:8px;border:1px solid var(--border);">
              <div style="font-size:11px;color:var(--text3);text-transform:uppercase;font-weight:700;margin-bottom:4px;">📦 Machine & Purchase Info</div>
              <div style="font-size:14px;font-weight:700;color:var(--text1);">${esc(d.product_name || 'Equipment')}</div>
              <div style="font-size:12px;color:var(--primary);font-weight:700;margin-top:2px;">⚙️ Chassis/Serial: ${esc(d.serial_number || q)}</div>
              ${d.purchase_date ? `<div style="font-size:12px;color:var(--text2);margin-top:2px;">📅 Purchase Date: ${esc(d.purchase_date)} (${d.challan_number ? `DC: #${d.challan_number}` : ''})</div>` : ''}
            </div>
          </div>

          <!-- BOOKING ACTION BUTTON -->
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn btn-primary" id="bookDirectJobBtn" style="font-weight:700;padding:10px 20px;background:linear-gradient(135deg,#16a34a,#15803d);">
              ${isEligible ? '🛡️ Book Free Warranty Service Job' : '💰 Book Paid Repair / Service Job'}
            </button>
          </div>
        </div>
      `;

      document.getElementById("bookDirectJobBtn")?.addEventListener("click", () => {
        openBookJobModal({
          service_type: isEligible ? 'warranty' : 'paid',
          warranty_eligible: isEligible,
          customer_id: d.customer_id,
          customer_name: d.customer_name,
          customer_phone: d.customer_phone,
          product_id: d.product_id,
          sale_id: d.sale_id,
          serial_number: d.serial_number || q,
          barcode_ref: q
        });
      });

    } catch (err) {
      resArea.innerHTML = `<div class="card" style="background:#fef2f2;border:1px solid #fca5a5;color:#dc2626;padding:16px;">Error: ${esc(err.message)}</div>`;
    } finally {
      setButtonLoading(lookupBtn, false);
    }
  };

  if (lookupInp) {
    lookupInp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runLookup();
      }
    });
    setTimeout(() => lookupInp.focus(), 200);
  }

  if (lookupBtn) lookupBtn.addEventListener("click", runLookup);
}

// ── SubTab 2: Service Jobs Register (Warranty & Paid Services Table) ──
async function loadJobsSubTab(activeTabKey = "svc_get_details") {
  const subContent = document.getElementById("srvSubContent");
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');
  const compId = isSuperAdmin ? (selectedCompanyId || 'all') : (userObj?.company_id || selectedCompanyId || 'all');

  let tabTitle = "Service Jobs Register (Warranty & Paid Repairs)";
  let filterType = "all";
  if (activeTabKey === "svc_warranty") {
    tabTitle = "🛡️ Free Warranty Repairs Register (1-Year Coverage)";
    filterType = "warranty";
  } else if (activeTabKey === "svc_paid") {
    tabTitle = "💰 Paid Repair & General Maintenance Services";
    filterType = "paid";
  } else if (activeTabKey === "svc_replacement") {
    tabTitle = "🔄 Warranty Replacement & Claim Claims";
    filterType = "replacement";
  } else if (activeTabKey === "svc_receipts") {
    tabTitle = "🧾 Service Invoices & Receipts";
  }

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">${tabTitle}</h3>
      <button class="btn btn-primary" id="addJobBtn" style="font-weight:700;">+ Book New Service Job</button>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Job No</th>
            <th>Customer & Phone</th>
            <th>Equipment / Serial No</th>
            <th>Service Type</th>
            <th>Complaint</th>
            <th>Mechanic</th>
            <th>Service Charge</th>
            <th>Spare Parts Cost</th>
            <th>Total Cost</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="jobsTableBody">
          <tr><td colspan="11" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading service jobs...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="jobsInfo"></div>
      <div id="jobsPagination" class="pagination"></div>
    </div>
  `;

  on("addJobBtn", "click", () => openBookJobModal());

  let jobsTableLoader = null;

  async function fetchJobs() {
    if (!jobsTableLoader) {
      jobsTableLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "jobsTableBody",
        paginationContainer: "jobsPagination",
        infoContainer: "jobsInfo",
        emptyHtml: `<tr><td colspan="11" style="text-align:center;padding:24px;color:var(--text3);">No service jobs found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/services?action=job-list&company_id=${compId}&type=${filterType}&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load service jobs");
          const rows = data.jobs || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length
          };
        },
        renderRow: (j) => {
          const isWarranty = j.service_type === 'warranty' || j.warranty_eligible;
          const statusColors = {
            'open': 'badge-warning',
            'in_progress': 'badge-info',
            'repaired': 'badge-purple',
            'delivered': 'badge-success',
            'cancelled': 'badge-danger'
          };
          return `
            <tr>
              <td><span class="badge badge-purple" style="font-family:monospace;font-weight:700;">${esc(j.job_number)}</span></td>
              <td>
                <div style="font-weight:600;color:var(--text1);">${esc(j.customer_name_ref || j.customer_name || 'Walk-in Customer')}</div>
              </td>
              <td>
                <div style="font-size:12px;font-weight:600;">${esc(j.product_name || 'Machine')}</div>
                ${j.serial_number ? `<div style="font-size:11px;color:var(--primary);font-family:monospace;font-weight:700;">⚙️ ${esc(j.serial_number)}</div>` : ''}
              </td>
              <td>
                <span class="badge ${isWarranty ? 'badge-success' : 'badge-warning'}">
                  ${isWarranty ? '🛡️ WARRANTY' : '💰 PAID'}
                </span>
              </td>
              <td><div style="max-width:180px;font-size:12px;">${esc(j.complaint)}</div></td>
              <td>${esc(j.mechanic_name || 'Unassigned')}</td>
              <td>${formatCurrency(j.labor_charge || 0)}</td>
              <td>${formatCurrency(j.total_parts_cost || 0)}</td>
              <td style="font-weight:700;color:var(--success);">${formatCurrency(j.grand_total || 0)}</td>
              <td>
                <span class="badge ${statusColors[j.status] || 'badge-secondary'}" style="text-transform:uppercase;">
                  ${esc((j.status || 'open').replace('_', ' '))}
                </span>
              </td>
              <td>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  <button class="btn btn-sm btn-outline-primary viewCartBtn" data-id="${j.id}" title="Manage Parts Cart & GST Breakdown">🛒 Cart & GST</button>
                  <button class="btn btn-sm btn-outline-info updateStatusBtn" data-id="${j.id}" title="Update Job Status">Status</button>
                  <button class="btn btn-sm btn-outline printJobSheetBtn" data-id="${j.id}" title="Print Job Sheet for Mechanic">📄 Sheet</button>
                  <button class="btn btn-sm btn-outline printInvoiceBtn" data-id="${j.id}" title="Print Invoice / Receipt">🧾 Invoice</button>
                  ${isSuperAdmin ? `<button class="btn btn-sm btn-outline-danger deleteJobBtn" data-id="${j.id}" title="Delete Job">🗑️ Delete</button>` : ''}
                </div>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tbody = document.getElementById("jobsTableBody");
          if (!tbody) return;

          tbody.querySelectorAll(".viewCartBtn").forEach(btn => {
            btn.addEventListener("click", () => openPartsCartModal(btn.dataset.id, fetchJobs));
          });

          tbody.querySelectorAll(".updateStatusBtn").forEach(btn => {
            btn.addEventListener("click", () => openUpdateStatusModal(btn.dataset.id, fetchJobs));
          });

          tbody.querySelectorAll(".printJobSheetBtn").forEach(btn => {
            btn.addEventListener("click", () => printJobSheet(btn.dataset.id));
          });

          tbody.querySelectorAll(".printInvoiceBtn").forEach(btn => {
            btn.addEventListener("click", () => printJobInvoice(btn.dataset.id));
          });

          tbody.querySelectorAll(".deleteJobBtn").forEach(btn => {
            btn.addEventListener("click", () => confirmDeleteJob(btn.dataset.id, fetchJobs));
          });
        }
      });
    }
    return await jobsTableLoader.reload(1);
  }

  fetchJobs();
}

// ── SubTab 3: Payments & Spare Parts Page (with GST Reconciliation & Parts Cart) ──
async function loadPaymentsSubTab() {
  const subContent = document.getElementById("srvSubContent");
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');
  const compId = isSuperAdmin ? (selectedCompanyId || 'all') : (userObj?.company_id || selectedCompanyId || 'all');

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">💸 Payments, Spare Parts Cart & GST Reconciliation</h3>
        <p style="font-size:12px;color:var(--text3);margin:2px 0 0 0;">Add/remove spare parts dynamically, reconcile GST per part & overall, collect payments and print invoices</p>
      </div>
      <button class="btn btn-primary" id="addJobBtnPayments" style="font-weight:700;">+ Book New Service Job</button>
    </div>

    <!-- OVERALL GST RECONCILIATION SUMMARY BAR -->
    <div id="overallGstBar" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(140px, 1fr));gap:12px;margin-bottom:20px;">
      <div style="background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);">
        <div style="font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;">📦 Parts Base Total</div>
        <div id="totPartsBase" style="font-size:16px;font-weight:800;color:var(--text1);margin-top:2px;">₹0.00</div>
      </div>
      <div style="background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);">
        <div style="font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;">📊 Total Parts GST</div>
        <div id="totPartsGst" style="font-size:16px;font-weight:800;color:var(--primary);margin-top:2px;">₹0.00</div>
      </div>
      <div style="background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);">
        <div style="font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;">🔧 Service Charges</div>
        <div id="totLabor" style="font-size:16px;font-weight:800;color:var(--text1);margin-top:2px;">₹0.00</div>
      </div>
      <div style="background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);">
        <div style="font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;">💳 Revenue Total</div>
        <div id="totGrand" style="font-size:16px;font-weight:800;color:var(--success);margin-top:2px;">₹0.00</div>
      </div>
      <div style="background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);">
        <div style="font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;">🟢 Payments Collected</div>
        <div id="totPaid" style="font-size:16px;font-weight:800;color:var(--success);margin-top:2px;">₹0.00</div>
      </div>
      <div style="background:var(--bg-secondary);padding:12px;border-radius:10px;border:1px solid var(--border);">
        <div style="font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;">🔴 Pending Balance</div>
        <div id="totPending" style="font-size:16px;font-weight:800;color:var(--danger);margin-top:2px;">₹0.00</div>
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Job No</th>
            <th>Equipment / Serial No</th>
            <th>Service Type</th>
            <th>Mechanic</th>
            <th>Spare Parts Cost</th>
            <th>Parts GST</th>
            <th>Service Charge</th>
            <th>Total Cost</th>
            <th>Paid</th>
            <th>Pending</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="paymentsTableBody">
          <tr><td colspan="12" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading service jobs and GST reconciliation...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="paymentsInfo"></div>
      <div id="paymentsPagination" class="pagination"></div>
    </div>
  `;

  on("addJobBtnPayments", "click", () => openBookJobModal());

  let paymentsJobsLoader = null;

  async function fetchPaymentsJobs() {
    if (!paymentsJobsLoader) {
      paymentsJobsLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "paymentsTableBody",
        paginationContainer: "paymentsPagination",
        infoContainer: "paymentsInfo",
        emptyHtml: `<tr><td colspan="12" style="text-align:center;padding:24px;color:var(--text3);">No service job payments found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/services?action=job-list&company_id=${compId}&type=all&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load payments");
          const rows = data.jobs || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length,
            summary: data.summary || null
          };
        },
        onDataLoaded: (meta) => {
          const s = meta?.summary || {};
          if (document.getElementById("totPartsBase")) document.getElementById("totPartsBase").innerText = `₹${parseFloat(s.sum_parts_base || 0).toFixed(2)}`;
          if (document.getElementById("totPartsGst")) document.getElementById("totPartsGst").innerText = `₹${parseFloat(s.sum_parts_gst || 0).toFixed(2)}`;
          if (document.getElementById("totLabor")) document.getElementById("totLabor").innerText = `₹${parseFloat(s.sum_labor || 0).toFixed(2)}`;
          if (document.getElementById("totGrand")) document.getElementById("totGrand").innerText = `₹${parseFloat(s.sum_grand || 0).toFixed(2)}`;
          if (document.getElementById("totPaid")) document.getElementById("totPaid").innerText = `₹${parseFloat(s.sum_paid || 0).toFixed(2)}`;
          if (document.getElementById("totPending")) document.getElementById("totPending").innerText = `₹${parseFloat(s.sum_pending || 0).toFixed(2)}`;
        },
        renderRow: (j) => {
          const isWarranty = j.service_type === 'warranty' || j.warranty_eligible;
          const paidAmt = parseFloat(j.paid_amount || 0);
          const grandTot = parseFloat(j.grand_total || 0);
          const pendAmt = Math.max(0, grandTot - paidAmt);
          
          let payBadge = `<span class="badge badge-danger">UNPAID</span>`;
          if (pendAmt <= 0.01 && grandTot > 0) payBadge = `<span class="badge badge-success">PAID</span>`;
          else if (paidAmt > 0) payBadge = `<span class="badge badge-warning">PARTIAL</span>`;

          return `
            <tr>
              <td>
                <span class="badge badge-purple" style="font-family:monospace;font-weight:700;">${esc(j.job_number)}</span>
                <div style="font-size:11px;color:var(--text3);">${esc(j.customer_name_ref || j.customer_name || 'Walk-in')}</div>
              </td>
              <td>
                <div style="font-size:12px;font-weight:600;">${esc(j.product_name || 'Equipment')}</div>
                ${j.serial_number ? `<div style="font-size:11px;color:var(--primary);font-family:monospace;font-weight:700;">⚙️ ${esc(j.serial_number)}</div>` : ''}
              </td>
              <td>
                <span class="badge ${isWarranty ? 'badge-success' : 'badge-warning'}">
                  ${isWarranty ? '🛡️ WARRANTY' : '💰 PAID'}
                </span>
              </td>
              <td>${esc(j.mechanic_name || 'Unassigned')}</td>
              <td>${formatCurrency(j.total_parts_cost || 0)}</td>
              <td style="color:var(--primary);font-weight:600;">${formatCurrency(j.gst_amount || 0)}</td>
              <td>${formatCurrency(j.labor_charge || 0)}</td>
              <td style="font-weight:700;color:var(--text1);">${formatCurrency(grandTot)}</td>
              <td style="font-weight:700;color:var(--success);">${formatCurrency(paidAmt)}</td>
              <td style="font-weight:700;color:${pendAmt > 0 ? 'var(--danger)' : 'var(--text3)'};">${formatCurrency(pendAmt)}</td>
              <td>${payBadge}</td>
              <td>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  <button class="btn btn-sm btn-primary openCartModalBtn" data-id="${j.id}" title="View Cart, Add/Remove Parts & Per-Part GST">🛒 Cart & GST</button>
                  <button class="btn btn-sm btn-success makePaymentBtn" data-id="${j.id}" title="Make Service Payment">💳 Pay</button>
                  <button class="btn btn-sm btn-outline printJobSheetBtn" data-id="${j.id}" title="Print Mechanic Job Sheet">📄 Sheet</button>
                  <button class="btn btn-sm btn-outline printInvoiceBtn" data-id="${j.id}" title="Print Tax Invoice">🧾 Invoice</button>
                  ${isSuperAdmin ? `<button class="btn btn-sm btn-outline-danger deleteJobBtn" data-id="${j.id}" title="Delete Job">🗑️ Delete</button>` : ''}
                </div>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tbody = document.getElementById("paymentsTableBody");
          if (!tbody) return;

          tbody.querySelectorAll(".openCartModalBtn").forEach(btn => {
            btn.addEventListener("click", () => openPartsCartModal(btn.dataset.id, fetchPaymentsJobs));
          });

          tbody.querySelectorAll(".makePaymentBtn").forEach(btn => {
            btn.addEventListener("click", () => openMakePaymentModal(btn.dataset.id, fetchPaymentsJobs));
          });

          tbody.querySelectorAll(".printJobSheetBtn").forEach(btn => {
            btn.addEventListener("click", () => printJobSheet(btn.dataset.id));
          });

          tbody.querySelectorAll(".printInvoiceBtn").forEach(btn => {
            btn.addEventListener("click", () => printJobInvoice(btn.dataset.id));
          });

          tbody.querySelectorAll(".deleteJobBtn").forEach(btn => {
            btn.addEventListener("click", () => confirmDeleteJob(btn.dataset.id, fetchPaymentsJobs));
          });
        }
      });
    }
    return await paymentsJobsLoader.reload(1);
  }

  fetchPaymentsJobs();
}

// ── Modal: Parts Cart & Per-Part GST Reconciliation ──
async function openPartsCartModal(jobId, onSuccess) {
  try {
    const res = await fetch(`${API_BASE}/services?action=job-details&id=${jobId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success || !data.job) return showToast("Failed to fetch job details", "error");

    const j = data.job;
    const parts = data.parts || [];

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    let totalBaseParts = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalPartsGst = 0;
    let totalPartsGrand = 0;

    parts.forEach(p => {
      const base = p.quantity * parseFloat(p.unit_price || 0);
      const cgst = parseFloat(p.cgst || 0);
      const sgst = parseFloat(p.sgst || 0);
      const igst = parseFloat(p.igst || 0);
      const gstSum = cgst + sgst + igst;
      const tot = parseFloat(p.total || base + gstSum);

      totalBaseParts += base;
      totalCgst += cgst;
      totalSgst += sgst;
      totalPartsGst += gstSum;
      totalPartsGrand += tot;
    });

    const lCharge = parseFloat(j.labor_charge || 0);
    const grandTot = parseFloat(j.grand_total || (lCharge + totalPartsGrand));

    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:880px;width:100%;padding:24px;border:1px solid var(--border);max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
          <div>
            <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">🛒 Service Spare Parts Cart & Per-Part GST Reconciliation</h3>
            <div style="font-size:12px;color:var(--text3);margin-top:2px;">Job <strong style="font-family:monospace;color:var(--primary);">#${esc(j.job_number)}</strong> (${esc(j.customer_name_ref || j.customer_name || 'Walk-in')})</div>
          </div>
          <button class="btn btn-sm btn-outline closeCartModal">&times;</button>
        </div>
        ${window.renderSuperadminAuditStrip ? window.renderSuperadminAuditStrip(j, "Service Job Audit") : ''}

        <!-- RECONCILIATION SUMMARY BANNER -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:10px;margin-bottom:16px;">
          <div style="background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">Parts Base</div>
            <div style="font-size:14px;font-weight:800;color:var(--text1);">₹${totalBaseParts.toFixed(2)}</div>
          </div>
          <div style="background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">CGST Total</div>
            <div style="font-size:14px;font-weight:800;color:var(--primary);">₹${totalCgst.toFixed(2)}</div>
          </div>
          <div style="background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">SGST Total</div>
            <div style="font-size:14px;font-weight:800;color:var(--primary);">₹${totalSgst.toFixed(2)}</div>
          </div>
          <div style="background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">Service Charge</div>
            <div style="font-size:14px;font-weight:800;color:var(--text1);">₹${lCharge.toFixed(2)}</div>
          </div>
          <div style="background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">Grand Total</div>
            <div style="font-size:14px;font-weight:800;color:var(--success);">₹${grandTot.toFixed(2)}</div>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h4 style="font-size:14px;font-weight:700;margin:0;color:var(--text1);">📦 Installed Parts Cart (${parts.length} items)</h4>
          <button class="btn btn-sm btn-primary" id="addPartToCartBtn" style="font-weight:700;">➕ Add Spare Part to Cart</button>
        </div>

        <!-- PER-PART GST RECONCILIATION TABLE -->
        <div class="table-container" style="margin-bottom:16px;">
          <table class="data-table" style="font-size:12px;">
            <thead>
              <tr>
                <th>#</th>
                <th>Spare Part Name</th>
                <th>HSN</th>
                <th style="text-align:center;">Qty</th>
                <th style="text-align:right;">Unit Price</th>
                <th style="text-align:right;">Base Total</th>
                <th style="text-align:right;">GST Rate</th>
                <th style="text-align:right;">CGST</th>
                <th style="text-align:right;">SGST</th>
                <th style="text-align:right;">Total Amount</th>
                <th style="text-align:center;">Action</th>
              </tr>
            </thead>
            <tbody>
              ${parts.length === 0 ? `
                <tr><td colspan="11" style="text-align:center;padding:20px;color:var(--text3);">🛒 No spare parts added to this service cart yet. Click <strong>+ Add Spare Part to Cart</strong> to add items.</td></tr>
              ` : parts.map((p, idx) => {
                const base = p.quantity * parseFloat(p.unit_price || 0);
                const cgst = parseFloat(p.cgst || 0);
                const sgst = parseFloat(p.sgst || 0);
                const tot = parseFloat(p.total || base + cgst + sgst);
                return `
                  <tr>
                    <td>${idx + 1}</td>
                    <td style="font-weight:600;color:var(--text1);">${esc(p.part_name)}</td>
                    <td>${esc(p.hsn || '—')}</td>
                    <td style="text-align:center;font-weight:700;">${p.quantity}</td>
                    <td style="text-align:right;">₹${parseFloat(p.unit_price || 0).toFixed(2)}</td>
                    <td style="text-align:right;">₹${base.toFixed(2)}</td>
                    <td style="text-align:right;">${p.gst_rate || 0}%</td>
                    <td style="text-align:right;">₹${cgst.toFixed(2)}</td>
                    <td style="text-align:right;">₹${sgst.toFixed(2)}</td>
                    <td style="text-align:right;font-weight:700;color:var(--success);">₹${tot.toFixed(2)}</td>
                    <td style="text-align:center;">
                      <button class="btn btn-sm btn-outline-danger removeCartItemBtn" data-id="${p.id}" title="Remove Part from Cart">🗑️ Remove</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="btn btn-secondary closeCartModal">Close</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeCartModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#addPartToCartBtn").addEventListener("click", () => {
      openAddPartModal(jobId, () => {
        overlay.remove();
        openPartsCartModal(jobId, onSuccess);
        if (onSuccess) onSuccess();
      });
    });

    overlay.querySelectorAll(".removeCartItemBtn").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("Are you sure you want to remove this spare part from the service cart?")) return;
        try {
          const rRes = await fetch(`${API_BASE}/services?action=spare-part-delete&id=${btn.dataset.id}`, {
            method: "POST",
            headers: authHeaders()
          });
          const rData = await rRes.json();
          if (rData.success) {
            showToast(rData.message, "success");
            overlay.remove();
            openPartsCartModal(jobId, onSuccess);
            if (onSuccess) onSuccess();
          } else showToast(rData.error, "error");
        } catch (e) {
          showToast("Remove part error: " + e.message, "error");
        }
      });
    });

  } catch (err) {
    showToast("Error opening cart: " + err.message, "error");
  }
}

// ── SubTab 4: Service Receipts Log ──
async function loadServiceReceiptsSubTab() {
  const subContent = document.getElementById("srvSubContent");
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');
  const compId = isSuperAdmin ? (selectedCompanyId || 'all') : (userObj?.company_id || selectedCompanyId || 'all');

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
      <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">🧾 Service Receipts & Payment Logs</h3>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Receipt No</th>
            <th>Date & Time</th>
            <th>Job No</th>
            <th>Customer</th>
            <th>Payment Mode</th>
            <th>Amount Paid</th>
            <th>Notes / Cashier</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="receiptsTableBody">
          <tr><td colspan="8" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading service receipts...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="receiptsInfo"></div>
      <div id="receiptsPagination" class="pagination"></div>
    </div>
  `;

  let receiptsLoader = null;

  async function fetchReceipts() {
    if (!receiptsLoader) {
      receiptsLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "receiptsTableBody",
        paginationContainer: "receiptsPagination",
        infoContainer: "receiptsInfo",
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);">No service payment receipts found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/services?action=service-payments-list&company_id=${compId}&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load service receipts");
          const rows = data.payments || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length
          };
        },
        renderRow: (r) => `
          <tr>
            <td><span class="badge badge-purple" style="font-family:monospace;font-weight:700;">${esc(r.receipt_number || 'RCP-SVC')}</span></td>
            <td style="font-size:12px;">${r.created_at ? new Date(r.created_at).toLocaleString('en-IN') : '—'}</td>
            <td><span class="badge badge-info">${esc(r.job_number || 'JOB')}</span></td>
            <td>
              <div style="font-weight:600;color:var(--text1);">${esc(r.customer_name || 'Walk-in')}</div>
              ${r.customer_phone ? `<div style="font-size:11px;color:var(--text3);">${esc(r.customer_phone)}</div>` : ''}
            </td>
            <td><span class="badge badge-secondary" style="text-transform:uppercase;">${esc(r.payment_mode || 'cash')}</span></td>
            <td style="font-weight:700;color:var(--success);">${formatCurrency(r.amount || 0)}</td>
            <td style="font-size:12px;">${esc(r.notes || '—')}</td>
            <td>
              <div style="display:flex;gap:4px;">
                <button class="btn btn-sm btn-outline printReceiptSingleBtn" data-jobid="${r.job_id}" title="Print Receipt">🧾 Print</button>
                ${isSuperAdmin ? `<button class="btn btn-sm btn-outline-danger deletePaymentBtn" data-id="${r.id}" title="Delete Payment Receipt">🗑️ Delete</button>` : ''}
              </div>
            </td>
          </tr>
        `,
        onRender: () => {
          const tbody = document.getElementById("receiptsTableBody");
          if (!tbody) return;

          tbody.querySelectorAll(".printReceiptSingleBtn").forEach(btn => {
            btn.addEventListener("click", () => printJobInvoice(btn.dataset.jobid));
          });

          tbody.querySelectorAll(".deletePaymentBtn").forEach(btn => {
            btn.addEventListener("click", () => confirmDeleteServicePayment(btn.dataset.id, fetchReceipts));
          });
        }
      });
    }
    return await receiptsLoader.reload(1);
  }

  fetchReceipts();
}

// ── Quick Modal: Book Service Job ──
async function openBookJobModal(prefillData = {}) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');
  const userCompanyId = userObj?.company_id;

  let companiesList = [];
  if (isSuperAdmin) {
    companiesList = (typeof currentCompanies !== 'undefined' && currentCompanies) ? currentCompanies : [];
  }

  let mechanicsList = [];
  try {
    const compId = isSuperAdmin ? (selectedCompanyId || 'all') : (userCompanyId || 'all');
    const mRes = await fetch(`${API_BASE}/services?action=mechanics-list&company_id=${compId}`, { headers: authHeaders() });
    const mData = await mRes.json();
    if (mData.success) mechanicsList = mData.mechanics || [];
  } catch (e) {}

  const isWarrantyPrefill = prefillData.service_type === 'warranty' || prefillData.warranty_eligible === true;

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:560px;width:100%;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">🔧 Book New Service Job</h3>
        <button class="btn btn-sm btn-outline closeJobModal">&times;</button>
      </div>

      <form id="jobBookingForm">
        ${isSuperAdmin ? `
        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label" style="font-weight:700;color:var(--primary);">🏢 Select Company *</label>
          <select id="jbCompanyId" class="form-select" required style="border-color:var(--primary);font-weight:600;">
            <option value="">-- Select Company --</option>
            ${companiesList.map(c => `<option value="${c.id}" ${(selectedCompanyId && selectedCompanyId !== 'all' && parseInt(selectedCompanyId) === c.id) ? 'selected' : ''}>${esc(c.name)}${c.gstin ? ' (' + c.gstin + ')' : ''}</option>`).join('')}
          </select>
        </div>
        ` : ''}

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">Service Type *</label>
            <select id="jbType" class="form-select" required>
              <option value="warranty" ${isWarrantyPrefill ? 'selected' : ''}>Free Warranty Repair 🛡️</option>
              <option value="paid" ${!isWarrantyPrefill ? 'selected' : ''}>Paid Service / Repair 💳</option>
              <option value="replacement">Warranty Replacement 🔄</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Chassis / Machine Serial No *</label>
            <input type="text" id="jbSerial" class="form-input" value="${esc(prefillData.serial_number || '')}" placeholder="e.g. Machine Serial #8812" style="font-weight:700;font-family:monospace;" required>
          </div>
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">Customer Name</label>
            <input type="text" id="jbCustName" class="form-input" value="${esc(prefillData.customer_name || '')}" placeholder="Customer Name">
          </div>
          <div class="form-group">
            <label class="form-label">Customer Phone</label>
            <input type="text" id="jbCustPhone" class="form-input" value="${esc(prefillData.customer_phone || '')}" placeholder="+91 Phone Number">
          </div>
        </div>

        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label">Complaint / Problem Description *</label>
          <textarea id="jbComplaint" class="form-input" rows="2" required placeholder="Describe symptoms (e.g. Engine noise, oil leak, blade replacement)..."></textarea>
        </div>

        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label">Assign Mechanic / Technician</label>
          <select id="jbMechId" class="form-select">
            <option value="">-- Unassigned --</option>
            ${mechanicsList.map(m => `<option value="${m.id}">${esc(m.name)} (${esc(m.specialization || 'General')})</option>`).join("")}
          </select>
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
          <div class="form-group">
            <label class="form-label">Service / Labor Charge (₹)</label>
            <input type="number" step="0.01" id="jbLabor" class="form-input" value="${isWarrantyPrefill ? '0' : '300.00'}" placeholder="0.00">
          </div>
          <div class="form-group">
            <label class="form-label">Initial Spare Parts Cost (₹)</label>
            <input type="number" step="0.01" id="jbParts" class="form-input" value="0.00" placeholder="0.00">
          </div>
        </div>

        <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary closeJobModal">Cancel</button>
          <button type="submit" id="jbSubmitBtn" class="btn btn-primary" style="font-weight:700;">🔧 Confirm & Book Job</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeJobModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#jobBookingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = overlay.querySelector("#jbSubmitBtn");
    setButtonLoading(btn, true, "Booking...");

    let resolvedCompanyId;
    if (isSuperAdmin) {
      const compSel = overlay.querySelector("#jbCompanyId");
      resolvedCompanyId = compSel ? parseInt(compSel.value) : null;
      if (!resolvedCompanyId) {
        showToast("Please select a company", "error");
        setButtonLoading(btn, false);
        return;
      }
    } else {
      resolvedCompanyId = userCompanyId;
    }

    const payload = {
      company_id: resolvedCompanyId,
      service_type: overlay.querySelector("#jbType").value,
      warranty_eligible: overlay.querySelector("#jbType").value === 'warranty',
      serial_number: overlay.querySelector("#jbSerial").value.trim(),
      customer_id: prefillData.customer_id || null,
      customer_name: overlay.querySelector("#jbCustName").value.trim(),
      customer_phone: overlay.querySelector("#jbCustPhone").value.trim(),
      product_id: prefillData.product_id || null,
      sale_id: prefillData.sale_id || null,
      complaint: overlay.querySelector("#jbComplaint").value.trim(),
      mechanic_id: overlay.querySelector("#jbMechId").value || null,
      labor_charge: overlay.querySelector("#jbLabor").value,
      parts_cost: overlay.querySelector("#jbParts").value,
      barcode_ref: prefillData.barcode_ref || overlay.querySelector("#jbSerial").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/services?action=job-create`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success && data.job) {
        showToast(data.message, "success");
        overlay.remove();
        
        // Print Mechanic Job Sheet immediately after creation!
        printJobSheet(data.job.id);
        
        if (window.switchTab) window.switchTab("svc_payments");
      } else showToast(data.error || "Failed to create job", "error");
    } catch (err) {
      showToast("Error booking job: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });
}

// ── Modal: Add Spare Part (with GST & Inventory deduct) ──
async function openAddPartModal(jobId, onSuccess) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');

  let productsList = [];
  try {
    const compId = isSuperAdmin ? (selectedCompanyId || 'all') : (userObj?.company_id || 'all');
    const pRes = await fetch(`${API_BASE}/inventory?action=products&company_id=${compId}`, { headers: authHeaders() });
    const pData = await pRes.json();
    if (pData.success) productsList = pData.products || [];
  } catch (e) {}

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:520px;width:100%;padding:24px;border:1px solid var(--border);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">➕ Add Spare Part (with GST)</h3>
        <button class="btn btn-sm btn-outline closePartModal">&times;</button>
      </div>

      <form id="addPartForm">
        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label">Select Inventory Product / Spare Part</label>
          <select id="spProdSelect" class="form-select">
            <option value="">-- Custom Non-Inventory Spare Part --</option>
            ${productsList.map(p => `<option value="${p.id}" data-price="${p.selling_rate || 0}" data-hsn="${p.hsn_code || ''}" data-gst="${p.gst_rate || 18}">${esc(p.name)} (Stock: ${p.current_stock || 0}) - ₹${parseFloat(p.selling_rate || 0).toFixed(2)}</option>`).join("")}
          </select>
        </div>

        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label">Spare Part Name *</label>
          <input type="text" id="spName" class="form-input" required placeholder="e.g. Oil Seal / Rotary Blade / Spark Plug">
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">Quantity *</label>
            <input type="number" min="1" id="spQty" class="form-input" value="1" required>
          </div>
          <div class="form-group">
            <label class="form-label">Unit Price (₹) *</label>
            <input type="number" step="0.01" id="spPrice" class="form-input" value="0.00" required>
          </div>
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">GST Rate (%) *</label>
            <select id="spGstRate" class="form-select" required>
              <option value="0">0% (GST Exempt)</option>
              <option value="5">5% GST</option>
              <option value="12">12% GST</option>
              <option value="18" selected>18% GST</option>
              <option value="28">28% GST</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">HSN / SAC Code</label>
            <input type="text" id="spHsn" class="form-input" placeholder="e.g. 8432">
          </div>
        </div>

        <div id="spGstPreview" style="background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border);margin-bottom:12px;font-size:12px;display:flex;justify-content:space-between;align-items:center;">
          <div>Base: <strong id="spBaseTxt">₹0.00</strong> | GST: <strong id="spGstTxt">₹0.00</strong></div>
          <div>Total: <strong id="spTotalTxt" style="color:var(--success);font-size:14px;">₹0.00</strong></div>
        </div>

        <div class="form-group" style="background:var(--bg-secondary);padding:8px 12px;border-radius:6px;border:1px solid var(--border);margin-bottom:12px;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--text1);cursor:pointer;margin:0;">
            <input type="checkbox" id="spDeductStock" checked style="accent-color:var(--primary);">
            Auto-deduct quantity from Inventory Stock
          </label>
        </div>

        <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary closePartModal">Cancel</button>
          <button type="submit" id="spSubmitBtn" class="btn btn-primary" style="font-weight:700;">➕ Add Spare Part</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closePartModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  const prodSel = overlay.querySelector("#spProdSelect");
  const qtyInp = overlay.querySelector("#spQty");
  const priceInp = overlay.querySelector("#spPrice");
  const gstSel = overlay.querySelector("#spGstRate");

  const calcPreview = () => {
    const q = parseFloat(qtyInp.value || 0);
    const p = parseFloat(priceInp.value || 0);
    const g = parseFloat(gstSel.value || 0);
    const base = q * p;
    const gstAmt = (base * g) / 100;
    const tot = base + gstAmt;

    overlay.querySelector("#spBaseTxt").innerText = `₹${base.toFixed(2)}`;
    overlay.querySelector("#spGstTxt").innerText = `₹${gstAmt.toFixed(2)}`;
    overlay.querySelector("#spTotalTxt").innerText = `₹${tot.toFixed(2)}`;
  };

  [qtyInp, priceInp, gstSel].forEach(inp => inp?.addEventListener("input", calcPreview));

  if (prodSel) {
    prodSel.addEventListener("change", () => {
      const opt = prodSel.options[prodSel.selectedIndex];
      if (prodSel.value) {
        overlay.querySelector("#spName").value = opt.text.split(" (Stock:")[0];
        overlay.querySelector("#spPrice").value = opt.dataset.price || "0.00";
        if (opt.dataset.hsn) overlay.querySelector("#spHsn").value = opt.dataset.hsn;
        if (opt.dataset.gst) overlay.querySelector("#spGstRate").value = opt.dataset.gst;
        calcPreview();
      }
    });
  }

  overlay.querySelector("#addPartForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = overlay.querySelector("#spSubmitBtn");
    setButtonLoading(btn, true, "Adding...");

    const payload = {
      job_id: jobId,
      product_id: overlay.querySelector("#spProdSelect").value || null,
      part_name: overlay.querySelector("#spName").value.trim(),
      quantity: overlay.querySelector("#spQty").value,
      unit_price: overlay.querySelector("#spPrice").value,
      gst_rate: overlay.querySelector("#spGstRate").value,
      hsn: overlay.querySelector("#spHsn").value.trim(),
      from_inventory: overlay.querySelector("#spDeductStock").checked
    };

    try {
      const res = await fetch(`${API_BASE}/services?action=add-spare-part`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message, "success");
        overlay.remove();
        if (onSuccess) onSuccess();
      } else showToast(data.error, "error");
    } catch (err) {
      showToast("Error adding spare part: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });
}

// ── Modal: Make Service Payment (like DC Payments) ──
async function openMakePaymentModal(jobId, onSuccess) {
  try {
    const res = await fetch(`${API_BASE}/services?action=job-details&id=${jobId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success || !data.job) return showToast("Failed to fetch job details", "error");

    const j = data.job;
    const grandTot = parseFloat(j.grand_total || 0);
    const paidAmt = parseFloat(j.paid_amount || 0);
    const pendAmt = Math.max(0, grandTot - paidAmt);

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:500px;width:100%;padding:24px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">💳 Collect Service Payment</h3>
          <button class="btn btn-sm btn-outline closePayModal">&times;</button>
        </div>

        <div style="background:var(--bg-secondary);padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:13px;">
          <div>Job Sheet: <strong style="font-family:monospace;color:var(--primary);">${esc(j.job_number)}</strong> (${esc(j.customer_name_ref || j.customer_name || 'Walk-in')})</div>
          <div style="display:flex;justify-content:space-between;margin-top:6px;font-weight:700;">
            <span>Total Bill: ₹${grandTot.toFixed(2)}</span>
            <span>Paid: ₹${paidAmt.toFixed(2)}</span>
            <span style="color:var(--danger);">Balance: ₹${pendAmt.toFixed(2)}</span>
          </div>
        </div>

        <form id="servicePaymentForm">
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
            <div class="form-group">
              <label class="form-label">Payment Date *</label>
              <input type="date" id="payDate" class="form-input" value="${new Date().toISOString().slice(0, 10)}" required>
            </div>
            <div class="form-group">
              <label class="form-label">Payment Amount (₹) *</label>
              <input type="number" step="0.01" id="payAmt" class="form-input" value="${pendAmt.toFixed(2)}" max="${pendAmt.toFixed(2)}" style="font-weight:700;color:var(--success);font-size:16px;" required>
            </div>
          </div>

          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
            <div class="form-group">
              <label class="form-label">Payment Mode *</label>
              <select id="payMode" class="form-select" required>
                <option value="cash" selected>💵 Cash</option>
                <option value="upi">📱 PhonePe / GPay / UPI</option>
                <option value="bank_transfer">🏦 Net Banking / RTGS / NEFT</option>
                <option value="cheque">📄 Cheque / Demand Draft</option>
                <option value="card">💳 Debit / Credit Card</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Ref / Cheque No / UPI ID</label>
              <input type="text" id="payRef" class="form-input" placeholder="Txn Ref No / Cheque No">
            </div>
          </div>

          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Cashier / Payment Notes</label>
            <input type="text" id="payNotes" class="form-input" placeholder="e.g. Service charge & parts payment received in full">
          </div>

          <div style="margin-top:20px;display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary closePayModal">Cancel</button>
            <button type="submit" id="paySubmitBtn" class="btn btn-success" style="font-weight:700;padding:10px 20px;">💳 Record Payment & Print Receipt</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closePayModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#servicePaymentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = overlay.querySelector("#paySubmitBtn");
      setButtonLoading(btn, true, "Processing...");

      const payload = {
        job_id: jobId,
        payment_date: overlay.querySelector("#payDate").value,
        amount: overlay.querySelector("#payAmt").value,
        payment_mode: overlay.querySelector("#payMode").value,
        transaction_ref: overlay.querySelector("#payRef").value.trim(),
        notes: overlay.querySelector("#payNotes").value.trim()
      };

      try {
        const pRes = await fetch(`${API_BASE}/services?action=add-service-payment`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const pData = await pRes.json();
        if (pData.success) {
          showToast(pData.message, "success");
          overlay.remove();
          printJobInvoice(jobId);
          if (onSuccess) onSuccess();
        } else showToast(pData.error, "error");
      } catch (err) {
        showToast("Payment error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });

  } catch (err) {
    showToast("Error opening payment modal: " + err.message, "error");
  }
}

// ── Modal: Update Job Status ──
async function openUpdateStatusModal(jobId, onSuccess) {
  try {
    const res = await fetch(`${API_BASE}/services?action=job-details&id=${jobId}`, { headers: authHeaders() });
    const data = await res.json();
    const j = data.job || {};

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:480px;width:100%;padding:24px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">⚙️ Update Repair Status</h3>
          <button class="btn btn-sm btn-outline closeStatusModal">&times;</button>
        </div>

        <form id="updateStatusForm">
          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Service Status *</label>
            <select id="stStatus" class="form-select" required>
              <option value="open" ${j.status === 'open' ? 'selected' : ''}>Open / Received ⏳</option>
              <option value="in_progress" ${j.status === 'in_progress' ? 'selected' : ''}>In Progress 🔧</option>
              <option value="repaired" ${j.status === 'repaired' ? 'selected' : ''}>Repaired & Tested ✅</option>
              <option value="delivered" ${j.status === 'delivered' ? 'selected' : ''}>Delivered to Customer 🚚</option>
              <option value="cancelled" ${j.status === 'cancelled' ? 'selected' : ''}>Cancelled ❌</option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Service / Labor Charge (₹)</label>
            <input type="number" step="0.01" id="stLabor" class="form-input" value="${parseFloat(j.labor_charge || 0).toFixed(2)}">
          </div>

          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Technician Diagnosis / Cause</label>
            <input type="text" id="stDiagnosis" class="form-input" value="${esc(j.diagnosis || '')}" placeholder="e.g. Damaged spark plug replaced">
          </div>

          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Technician Remarks & Notes</label>
            <textarea id="stRemarks" class="form-input" rows="2" placeholder="Notes for customer receipt...">${esc(j.technician_remarks || '')}</textarea>
          </div>

          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary closeStatusModal">Cancel</button>
            <button type="submit" id="stSubmitBtn" class="btn btn-primary" style="font-weight:700;">Save Status Update</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeStatusModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#updateStatusForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = overlay.querySelector("#stSubmitBtn");
      setButtonLoading(btn, true, "Saving...");

      const payload = {
        id: jobId,
        status: overlay.querySelector("#stStatus").value,
        labor_charge: overlay.querySelector("#stLabor").value,
        diagnosis: overlay.querySelector("#stDiagnosis").value.trim(),
        technician_remarks: overlay.querySelector("#stRemarks").value.trim()
      };

      try {
        const uRes = await fetch(`${API_BASE}/services?action=job-update-status`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const uData = await uRes.json();
        if (uData.success) {
          showToast(uData.message, "success");
          overlay.remove();
          if (onSuccess) onSuccess();
        } else showToast(uData.error, "error");
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });

  } catch (err) {
    showToast("Fetch job status error: " + err.message, "error");
  }
}

// ── Printable: Mechanic Job Sheet (Full A4 Page height, no grand total row) ──
async function printJobSheet(jobId) {
  try {
    const res = await fetch(`${API_BASE}/services?action=job-details&id=${jobId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success || !data.job) return showToast("Failed to fetch job details", "error");

    const j = data.job;
    const parts = data.parts || [];
    const isWarranty = j.service_type === 'warranty' || j.warranty_eligible;

    const printWin = window.open('', '_blank', 'width=850,height=950');
    if (!printWin) return showToast("Please allow popups to print job sheet", "warning");

    const formattedDate = new Date(j.created_at).toLocaleDateString('en-IN');

    // Fill table to 18 total rows so it stretches full A4 height
    const totalRowsNeeded = 18;
    const blankRowsCount = Math.max(0, totalRowsNeeded - parts.length);
    let blankRowsHtml = '';
    for (let i = 0; i < blankRowsCount; i++) {
      blankRowsHtml += `<tr><td style="height:26px;">&nbsp;</td><td></td><td></td><td></td><td></td></tr>`;
    }

    printWin.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Mechanic Job Sheet - #${j.job_number}</title>
        <style>
          @page { size: A4; margin: 15mm; }
          body { font-family: 'Segoe UI', Tahoma, sans-serif; padding: 10px; color: #0f172a; background: #fff; line-height: 1.4; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; }
          .header h1 { margin: 0; font-size: 22px; color: #0f172a; font-weight: 800; letter-spacing: 0.5px; }
          .header p { margin: 2px 0; font-size: 11px; color: #64748b; font-weight: 600; letter-spacing: 1px; }
          .badge-banner { text-align: center; margin-top: 6px; }
          .badge { display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; }
          .badge-warranty { background: #dcfce7; color: #15803d; border: 1.5px solid #86efac; }
          .badge-paid { background: #fef3c7; color: #b45309; border: 1.5px solid #fde047; }
          .meta-row { display: flex; justify-content: space-between; font-size: 12px; font-weight: bold; margin-bottom: 12px; background: #f8fafc; padding: 8px 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
          .section-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
          .box { background: #f8fafc; padding: 10px; border-radius: 6px; border: 1px solid #cbd5e1; font-size: 12px; }
          .box-title { font-weight: 800; font-size: 10px; text-transform: uppercase; color: #475569; margin-bottom: 4px; letter-spacing: 0.5px; }
          table.job-table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
          table.job-table th { background: #f1f5f9; padding: 8px; text-align: left; border: 1px solid #cbd5e1; font-weight: 700; color: #334155; }
          table.job-table td { padding: 6px 8px; border: 1px solid #cbd5e1; }
          .sig-row { display: flex; justify-content: space-between; margin-top: 30px; font-size: 11px; font-weight: bold; page-break-inside: avoid; }
          .sig-box { text-align: center; width: 220px; border-top: 1px dashed #64748b; padding-top: 6px; }
        </style>
      </head>
      <body>
        <div class="header">
          ${window.renderPrintCompanyBlock({ company_id: j.company_id, company_name: j.company_name || 'MANASWINI ENTERPRISES' }, `
            <h1>${esc(j.company_name || 'MANASWINI ENTERPRISES')}</h1>
            <p>AUTHORIZED SERVICE &amp; REPAIR CENTER</p>
          `, { centered: true, size: 48 })}
          <div class="badge-banner">
            <span class="${isWarranty ? 'badge badge-warranty' : 'badge badge-paid'}">
              ${isWarranty ? '🛡️ FREE WARRANTY REPAIR VOUCHER' : '💰 PAID SERVICE REPAIR VOUCHER'}
            </span>
          </div>
        </div>

        <div class="meta-row">
          <div>JOB SHEET NO: <span style="font-family:monospace;font-size:14px;color:#0284c7;">#${esc(j.job_number)}</span></div>
          <div>DATE: ${formattedDate}</div>
        </div>

        <div class="section-grid">
          <div class="box">
            <div class="box-title">👤 CUSTOMER DETAILS</div>
            <div><strong>Name:</strong> ${esc(j.customer_name_ref || j.customer_name || 'Walk-in Customer')}</div>
            <div><strong>Phone:</strong> ${esc(j.customer_phone_ref || j.customer_phone || '—')}</div>
          </div>
          <div class="box">
            <div class="box-title">⚙️ EQUIPMENT & TECHNICIAN INFO</div>
            <div><strong>Equipment:</strong> ${esc(j.product_name || 'Machine')}</div>
            <div><strong>Chassis / Serial No:</strong> <span style="font-family:monospace;font-weight:700;">${esc(j.serial_number || '—')}</span></div>
            <div><strong>Assigned Mechanic:</strong> ${esc(j.mechanic_name || 'Unassigned')}</div>
          </div>
        </div>

        <div class="box" style="margin-bottom:12px;">
          <div class="box-title">📋 REPORTED COMPLAINT & ISSUES</div>
          <div style="font-size:13px;font-weight:600;">${esc(j.complaint)}</div>
        </div>

        <table class="job-table">
          <thead>
            <tr>
              <th>Description / Spare Part Name</th>
              <th style="text-align:center;width:60px;">Qty</th>
              <th style="text-align:right;width:110px;">Unit Price</th>
              <th style="text-align:right;width:80px;">GST %</th>
              <th style="text-align:right;width:120px;">Total Amount</th>
            </tr>
          </thead>
          <tbody>
            ${parts.map(p => `
              <tr>
                <td>${esc(p.part_name)}</td>
                <td style="text-align:center;">${p.quantity}</td>
                <td style="text-align:right;">₹${parseFloat(p.unit_price || 0).toFixed(2)}</td>
                <td style="text-align:right;">${p.gst_rate || 0}%</td>
                <td style="text-align:right;">₹${parseFloat(p.total || 0).toFixed(2)}</td>
              </tr>
            `).join('')}
            ${blankRowsHtml}
          </tbody>
        </table>

        <div class="sig-row">
          <div class="sig-box">Customer Signature</div>
          <div class="sig-box">Technician / Authorized Signature</div>
        </div>

        <script>window.onload = function() { window.print(); };</script>
      </body>
      </html>
    `);
    printWin.document.close();
  } catch (err) {
    showToast("Print job sheet error: " + err.message, "error");
  }
}

// ── Printable: Tax Invoice / Final Receipt ──
async function printJobInvoice(jobId) {
  try {
    const res = await fetch(`${API_BASE}/services?action=job-details&id=${jobId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success || !data.job) return showToast("Failed to fetch job details", "error");

    const j = data.job;
    const parts = data.parts || [];
    const payments = data.payments || [];

    const printWin = window.open('', '_blank', 'width=850,height=900');
    if (!printWin) return showToast("Please allow popups to print invoice", "warning");

    const isWarranty = j.service_type === 'warranty' || j.warranty_eligible;
    const grandTot = parseFloat(j.grand_total || 0);
    const paidAmt = parseFloat(j.paid_amount || 0);
    const pendAmt = Math.max(0, grandTot - paidAmt);

    printWin.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Service Invoice - #${j.job_number}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, sans-serif; padding: 30px; color: #1e293b; background: #fff; line-height: 1.5; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 15px; margin-bottom: 20px; }
          .header h1 { margin: 0; font-size: 22px; color: #0f172a; font-weight: 800; }
          .header p { margin: 2px 0; font-size: 12px; color: #64748b; }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 4px; font-size: 12px; font-weight: bold; text-transform: uppercase; }
          .badge-warranty { background: #dcfce7; color: #15803d; border: 1px solid #86efac; }
          .badge-paid { background: #fef3c7; color: #b45309; border: 1px solid #fde047; }
          .meta-grid { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 15px; background: #f8fafc; padding: 10px; border-radius: 6px; border: 1px solid #e2e8f0; }
          .section-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px; }
          .box { background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; font-size: 12px; }
          .box-title { font-weight: bold; font-size: 11px; text-transform: uppercase; color: #64748b; margin-bottom: 6px; }
          table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 12px; }
          th { background: #f1f5f9; padding: 8px; text-align: left; border: 1px solid #cbd5e1; }
          td { padding: 8px; border: 1px solid #e2e8f0; }
          .tot-row td { font-weight: bold; background: #f8fafc; }
          .footer { text-align: center; margin-top: 40px; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 15px; }
        </style>
      </head>
      <body>
        <div class="header">
          ${window.renderPrintCompanyBlock({ company_id: j.company_id, company_name: j.company_name || 'MANASWINI ENTERPRISES' }, `
            <h1>${esc(j.company_name || 'MANASWINI ENTERPRISES')}</h1>
            <p>AUTHORIZED SERVICE &amp; REPAIR CENTER TAX INVOICE</p>
          `, { centered: true, size: 50 })}
          <div style="margin-top:10px;">
            <span class="${isWarranty ? 'badge badge-warranty' : 'badge badge-paid'}">
              ${isWarranty ? '🛡️ FREE WARRANTY REPAIR' : '💰 PAID SERVICE INVOICE'}
            </span>
          </div>
        </div>

        <div class="meta-grid">
          <div><strong>SERVICE INVOICE NO:</strong> <span style="font-family:monospace;font-size:14px;color:#0284c7;">#${esc(j.job_number)}</span></div>
          <div><strong>DATE:</strong> ${new Date(j.created_at).toLocaleDateString('en-IN')}</div>
          <div><strong>PAYMENT STATUS:</strong> <span style="text-transform:uppercase;font-weight:bold;color:${pendAmt <= 0.01 ? '#15803d' : '#b45309'};">${esc(j.payment_status || 'unpaid')}</span></div>
        </div>

        <div class="section-grid">
          <div class="box">
            <div class="box-title">👤 Customer Details</div>
            <div><strong>Name:</strong> ${esc(j.customer_name_ref || j.customer_name || 'Walk-in Customer')}</div>
            <div><strong>Phone:</strong> ${esc(j.customer_phone_ref || j.customer_phone || '—')}</div>
          </div>
          <div class="box">
            <div class="box-title">⚙️ Equipment & Technician Info</div>
            <div><strong>Equipment:</strong> ${esc(j.product_name || 'Machine')}</div>
            <div><strong>Chassis / Serial No:</strong> <span style="font-family:monospace;">${esc(j.serial_number || '—')}</span></div>
            <div><strong>Assigned Mechanic:</strong> ${esc(j.mechanic_name || 'Unassigned')}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Description / Spare Part Name</th>
              <th>HSN</th>
              <th style="text-align:center;">Qty</th>
              <th style="text-align:right;">Unit Price</th>
              <th style="text-align:right;">GST Rate</th>
              <th style="text-align:right;">GST Amt</th>
              <th style="text-align:right;">Total Amount</th>
            </tr>
          </thead>
          <tbody>
            ${parts.map(p => {
              const base = p.quantity * parseFloat(p.unit_price || 0);
              const gst = parseFloat(p.cgst || 0) + parseFloat(p.sgst || 0) + parseFloat(p.igst || 0);
              return `
                <tr>
                  <td>${esc(p.part_name)}</td>
                  <td>${esc(p.hsn || '—')}</td>
                  <td style="text-align:center;">${p.quantity}</td>
                  <td style="text-align:right;">₹${parseFloat(p.unit_price || 0).toFixed(2)}</td>
                  <td style="text-align:right;">${p.gst_rate || 0}%</td>
                  <td style="text-align:right;">₹${gst.toFixed(2)}</td>
                  <td style="text-align:right;">₹${parseFloat(p.total || base + gst).toFixed(2)}</td>
                </tr>
              `;
            }).join('')}
            <tr>
              <td colspan="6" style="text-align:right;font-weight:600;">Spare Parts Subtotal:</td>
              <td style="text-align:right;font-weight:600;">₹${parseFloat(j.total_parts_cost || 0).toFixed(2)}</td>
            </tr>
            <tr>
              <td colspan="6" style="text-align:right;font-weight:600;">Total GST Amount:</td>
              <td style="text-align:right;font-weight:600;">₹${parseFloat(j.gst_amount || 0).toFixed(2)}</td>
            </tr>
            <tr>
              <td colspan="6" style="text-align:right;font-weight:600;">Labor / Service Charges:</td>
              <td style="text-align:right;font-weight:600;">₹${parseFloat(j.labor_charge || 0).toFixed(2)}</td>
            </tr>
            <tr class="tot-row">
              <td colspan="6" style="text-align:right;">GRAND TOTAL:</td>
              <td style="text-align:right;color:#0f172a;font-size:14px;">₹${grandTot.toFixed(2)}</td>
            </tr>
            <tr>
              <td colspan="6" style="text-align:right;color:#15803d;font-weight:bold;">Total Amount Paid:</td>
              <td style="text-align:right;color:#15803d;font-weight:bold;">₹${paidAmt.toFixed(2)}</td>
            </tr>
            <tr class="tot-row">
              <td colspan="6" style="text-align:right;color:${pendAmt > 0 ? '#dc2626' : '#15803d'};">REMAINING BALANCE DUE:</td>
              <td style="text-align:right;color:${pendAmt > 0 ? '#dc2626' : '#15803d'};font-size:14px;">₹${pendAmt.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        ${payments.length > 0 ? `
          <div style="margin-top:20px;">
            <div style="font-weight:bold;font-size:11px;text-transform:uppercase;color:#64748b;margin-bottom:6px;">💳 Payment History & Receipts</div>
            <table>
              <thead>
                <tr>
                  <th>Receipt No</th>
                  <th>Date</th>
                  <th>Payment Mode</th>
                  <th>Ref No</th>
                  <th style="text-align:right;">Amount Paid</th>
                </tr>
              </thead>
              <tbody>
                ${payments.map(py => `
                  <tr>
                    <td>${esc(py.receipt_number || 'RCP')}</td>
                    <td>${py.created_at ? new Date(py.created_at).toLocaleDateString('en-IN') : '—'}</td>
                    <td style="text-transform:uppercase;">${esc(py.payment_mode || 'cash')}</td>
                    <td>${esc(py.transaction_ref || '—')}</td>
                    <td style="text-align:right;font-weight:bold;color:#15803d;">₹${parseFloat(py.amount || 0).toFixed(2)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}

        <div class="footer">
          <p>Thank you for choosing ${esc(j.company_name || 'MANASWINI ENTERPRISES')} Service Center!</p>
        </div>

        <script>window.onload = function() { window.print(); };</script>
      </body>
      </html>
    `);
    printWin.document.close();
  } catch (err) {
    showToast("Print invoice error: " + err.message, "error");
  }
}

// ── Superadmin Delete Helper Functions ──
async function confirmDeleteJob(jobId, refreshFn) {
  if (!confirm("⚠️ Are you sure you want to delete this Service Job? All associated parts and payment receipts will be permanently removed. This action CANNOT be undone.")) return;
  try {
    const res = await fetch(`${API_BASE}/services?action=job-delete&id=${jobId}`, {
      method: "POST",
      headers: authHeaders()
    });
    const data = await res.json();
    if (data.success) {
      showToast(data.message, "success");
      if (refreshFn) refreshFn();
    } else showToast(data.error, "error");
  } catch (err) {
    showToast("Delete error: " + err.message, "error");
  }
}

async function confirmDeleteServicePayment(payId, refreshFn) {
  if (!confirm("⚠️ Are you sure you want to delete this Service Payment Receipt? This action CANNOT be undone.")) return;
  try {
    const res = await fetch(`${API_BASE}/services?action=delete-service-payment&id=${payId}`, {
      method: "POST",
      headers: authHeaders()
    });
    const data = await res.json();
    if (data.success) {
      showToast(data.message, "success");
      if (refreshFn) refreshFn();
    } else showToast(data.error, "error");
  } catch (err) {
    showToast("Delete error: " + err.message, "error");
  }
}

async function confirmDeleteMechanic(mechId, refreshFn) {
  if (!confirm("⚠️ Are you sure you want to delete this Mechanic?")) return;
  try {
    const res = await fetch(`${API_BASE}/services?action=mechanic-delete&id=${mechId}`, {
      method: "POST",
      headers: authHeaders()
    });
    const data = await res.json();
    if (data.success) {
      showToast(data.message, "success");
      if (refreshFn) refreshFn();
    } else showToast(data.error, "error");
  } catch (err) {
    showToast("Delete error: " + err.message, "error");
  }
}

// ── SubTab: Mechanics Master ──
async function loadMechanicsSubTab() {
  const subContent = document.getElementById("srvSubContent");
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');
  const compId = isSuperAdmin ? (selectedCompanyId || 'all') : (userObj?.company_id || 'all');

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
      <h3 style="font-size:16px;font-weight:700;color:var(--text1);">Technicians & Staff</h3>
      <button class="btn btn-primary" id="addMechBtn" style="font-weight:700;">+ Add Technician</button>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Technician Name</th>
            <th>Phone Number</th>
            <th>Role</th>
            <th>Specialization</th>
            <th>Status</th>
            ${isSuperAdmin ? `<th>Actions</th>` : ''}
          </tr>
        </thead>
        <tbody id="mechTableBody">
          <tr><td colspan="${isSuperAdmin ? 6 : 5}" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading technicians & staff...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="mechInfo"></div>
      <div id="mechPagination" class="pagination"></div>
    </div>
  `;

  let mechLoader = null;

  async function fetchMechanics() {
    if (!mechLoader) {
      mechLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "mechTableBody",
        paginationContainer: "mechPagination",
        infoContainer: "mechInfo",
        emptyHtml: `<tr><td colspan="${isSuperAdmin ? 6 : 5}" style="text-align:center;padding:24px;color:var(--text3);">No technicians or staff found.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const res = await fetch(`${API_BASE}/services?action=mechanics-list&company_id=${compId}&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load technicians & staff");
          const rows = data.mechanics || [];
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length
          };
        },
        renderRow: (m) => `
          <tr>
            <td style="font-weight:600;color:var(--text1);">${esc(m.name)}</td>
            <td>${esc(m.phone || '—')}</td>
            <td>${esc(m.role || 'Technician')}</td>
            <td>${esc(m.specialization || 'General Repair')}</td>
            <td><span class="badge badge-success">Active</span></td>
            ${isSuperAdmin ? `
              <td>
                <button class="btn btn-sm btn-outline-danger deleteMechBtn" data-id="${m.id}" title="Delete Technician">🗑️ Delete</button>
              </td>
            ` : ''}
          </tr>
        `,
        onRender: () => {
          const tbody = document.getElementById("mechTableBody");
          if (!tbody) return;

          tbody.querySelectorAll(".deleteMechBtn").forEach(btn => {
            btn.addEventListener("click", () => confirmDeleteMechanic(btn.dataset.id, fetchMechanics));
          });
        }
      });
    }
    return await mechLoader.reload(1);
  }

  on("addMechBtn", "click", () => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    const mechCompaniesList = isSuperAdmin ? ((typeof currentCompanies !== 'undefined' && currentCompanies) ? currentCompanies : []) : [];

    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:460px;width:100%;padding:24px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">👨‍🔧 Add New Technician</h3>
          <button class="btn btn-sm btn-outline closeMModal">&times;</button>
        </div>

        <form id="newMechForm">
          ${isSuperAdmin ? `
          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label" style="font-weight:700;color:var(--primary);">🏢 Select Company *</label>
            <select id="nmCompanyId" class="form-select" required style="border-color:var(--primary);font-weight:600;">
              <option value="">-- Select Company --</option>
              ${mechCompaniesList.map(c => `<option value="${c.id}" ${(selectedCompanyId && selectedCompanyId !== 'all' && parseInt(selectedCompanyId) === c.id) ? 'selected' : ''}>${esc(c.name)}${c.gstin ? ' (' + c.gstin + ')' : ''}</option>`).join('')}
            </select>
          </div>
          ` : ''}

          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Technician Full Name *</label>
            <input type="text" id="nmName" class="form-input" required placeholder="e.g. Raju Technician">
          </div>
          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Phone Number</label>
            <input type="text" id="nmPhone" class="form-input" placeholder="+91 9876543210">
          </div>
          <div class="form-group" style="margin-bottom:10px;">
            <label class="form-label">Specialization</label>
            <input type="text" id="nmSpec" class="form-input" placeholder="e.g. Rotavarter Engines, Wiring, Hydraulic">
          </div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary closeMModal">Cancel</button>
            <button type="submit" id="nmSubmitBtn" class="btn btn-primary" style="font-weight:700;">Save Technician</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeMModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#newMechForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = overlay.querySelector("#nmSubmitBtn");
      setButtonLoading(btn, true, "Saving...");

      let mechCompanyId;
      if (isSuperAdmin) {
        const compSel = overlay.querySelector("#nmCompanyId");
        mechCompanyId = compSel ? parseInt(compSel.value) : null;
        if (!mechCompanyId) {
          showToast("Please select a company", "error");
          setButtonLoading(btn, false);
          return;
        }
      } else {
        mechCompanyId = userObj?.company_id;
      }

      const payload = {
        company_id: mechCompanyId,
        name: overlay.querySelector("#nmName").value.trim(),
        phone: overlay.querySelector("#nmPhone").value.trim(),
        specialization: overlay.querySelector("#nmSpec").value.trim(),
      };

      try {
        const res = await fetch(`${API_BASE}/services?action=mechanic-create`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, "success");
          overlay.remove();
          fetchMechanics();
        } else showToast(data.error, "error");
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  });

  fetchMechanics();
}

// ── Helper: Launch Sales POS directly for Warranty Replacement Billing ──
window.startWarrantyBillingFromClaim = function(wr) {
  if (!wr || !wr.id) return;
  const prefill = {
    id: wr.id,
    replacement_number: wr.replacement_number,
    company_id: wr.company_id || null,
    orig_sale_id: wr.orig_sale_id || null,
    orig_invoice_number: wr.orig_invoice_number || '',
    orig_challan_number: wr.orig_challan_number || '',
    orig_sale_date: wr.orig_sale_date || null,
    customer_id: wr.customer_id || null,
    customer_name: wr.customer_name || '',
    customer_phone: wr.customer_phone || '',
    customer_address: wr.customer_address || '',
    customer_gstin: wr.customer_gstin || '',
    replaced_product_id: wr.replaced_product_id || null,
    replaced_product_name: wr.replaced_product_name || 'Invoiced Product',
    replaced_sku: wr.replaced_sku || '',
    replaced_brand: wr.replaced_brand || '',
    replaced_model: wr.replaced_model || '',
    replaced_serial_number: wr.replaced_serial_number || '',
    replaced_quantity: parseInt(wr.replaced_quantity || 1, 10) || 1,
    replaced_unit_rate: parseFloat(wr.replaced_unit_rate || 0) || 0,
    fault_reason: wr.fault_reason || '',
    stock_disposition: wr.stock_disposition || 'pending_service'
  };
  window.erpWarrantyBillingPrefill = prefill;
  try {
    sessionStorage.setItem('erp_warranty_replacement_prefill', JSON.stringify(prefill));
  } catch (_) {}
  if (typeof window.switchTab === 'function') {
    window.switchTab('sales_pos');
  } else {
    window.location.hash = 'sales_pos';
  }
};

// ── Helper: Dual-Copy Printable Warranty Replacement Receipt ──
window.printWarrantyReplacementReceipt = function(rep) {
  if (!rep) return showToast("Warranty replacement record missing for receipt print", "error");
  const compName = rep.company_name || 'MANASWINI ENTERPRISES';
  const compLogo = rep.company_logo || '';
  const compGstin = rep.company_gstin || '';
  const compAddr = [rep.company_address, rep.company_city, rep.company_state, rep.company_pincode].filter(Boolean).join(', ');
  const compPhone = rep.company_phone || '';
  const createdStr = rep.created_at ? new Date(rep.created_at).toLocaleString('en-IN') : new Date().toLocaleString('en-IN');
  const origDateStr = rep.orig_sale_date ? String(rep.orig_sale_date).slice(0, 10) : '—';
  const billedDateStr = rep.replacement_billed_at ? new Date(rep.replacement_billed_at).toLocaleDateString('en-IN') : '—';

  const dispMap = {
    pending_service: 'Quarantined — Pending Mechanic Service (NOT in Inventory Stock)',
    serviced_restocked: 'Serviced by Mechanic — Full Condition Verified (Restocked)',
    supplier_physical_pending: 'Direct Supplier Claim — Physical Replacement Pending (NOT in Stock)',
    supplier_physical_received: 'Direct Supplier Physical Replacement Received (Restocked)',
    supplier_credit_pending: 'Direct Supplier Claim — Credit Note Pending (NOT in Stock)',
    supplier_credit_settled: 'Direct Supplier Credit Note Settled (0 Stock Added)'
  };
  const dispLabel = dispMap[rep.stock_disposition] || String(rep.stock_disposition || 'pending_service').replace(/_/g, ' ');
  const isBilled = Boolean(rep.new_sale_id || rep.new_invoice_number);

  const renderCopy = (copyTitle, copySub, isCompanyCopy) => `
    <div style="page-break-inside:avoid;padding:12px 14px;border:1.5px solid #1e293b;border-radius:6px;background:#fff;margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:10px;gap:12px;">
        <div style="display:flex;align-items:center;gap:10px;max-width:62%;">
          ${compLogo ? `<img src="${esc(compLogo)}" style="width:54px;height:54px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;padding:2px;" />` : ''}
          <div>
            <div style="font-size:16px;font-weight:800;color:#0f172a;letter-spacing:0.3px;">${esc(compName)}</div>
            ${compGstin ? `<div style="font-size:10px;font-weight:700;color:#334155;">GSTIN: ${esc(compGstin)}</div>` : ''}
            ${compAddr ? `<div style="font-size:10px;color:#475569;margin-top:2px;">${esc(compAddr)}</div>` : ''}
            ${compPhone ? `<div style="font-size:10px;color:#475569;">Ph: ${esc(compPhone)}</div>` : ''}
          </div>
        </div>
        <div style="text-align:right;background:#f8fafc;border:1px solid #cbd5e1;padding:8px 10px;border-radius:6px;min-width:210px;">
          <div style="font-size:12px;font-weight:800;color:#4f46e5;text-transform:uppercase;letter-spacing:0.5px;">WARRANTY REPLACEMENT RECEIPT</div>
          <div style="font-size:10px;font-weight:800;color:#0f172a;background:#e0e7ff;display:inline-block;padding:2px 7px;border-radius:4px;margin:3px 0;">${esc(copyTitle)}</div>
          <div style="font-size:11px;margin-top:3px;"><strong>Claim No:</strong> <span style="font-family:monospace;font-weight:800;">${esc(rep.replacement_number || ('WRP-' + rep.id))}</span></div>
          <div style="font-size:10px;color:#475569;"><strong>Date:</strong> ${esc(createdStr)}</div>
          <div style="font-size:10px;color:#475569;"><strong>Orig Inv #:</strong> ${esc(rep.orig_invoice_number || '—')} (${esc(origDateStr)})</div>
        </div>
      </div>

      <div style="font-size:10px;font-weight:700;color:#475569;text-align:right;margin-top:-6px;margin-bottom:8px;">${esc(copySub)}</div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
        <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;background:#f8fafc;">
          <div style="font-size:10px;font-weight:800;color:#334155;text-transform:uppercase;margin-bottom:3px;">Customer / Party Details</div>
          <div style="font-size:12px;font-weight:700;color:#0f172a;">${esc(rep.customer_name || 'Walk-in Customer')}</div>
          ${rep.customer_phone ? `<div style="font-size:10.5px;color:#334155;">Phone: ${esc(rep.customer_phone)}</div>` : ''}
          ${rep.customer_address ? `<div style="font-size:10.5px;color:#334155;">Address: ${esc(rep.customer_address)}</div>` : ''}
          ${rep.customer_gstin ? `<div style="font-size:10.5px;color:#334155;">GSTIN: ${esc(rep.customer_gstin)}</div>` : ''}
        </div>
        <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;background:#f8fafc;">
          <div style="font-size:10px;font-weight:800;color:#334155;text-transform:uppercase;margin-bottom:3px;">Replacement Issue & Stock Control</div>
          <div style="font-size:11px;color:#0f172a;"><strong>Billing Status:</strong> ${isBilled ? `BILLED — New Inv/DC #${esc(rep.new_invoice_number || rep.new_challan_number || rep.new_sale_id)} (${esc(billedDateStr)})` : 'PENDING NEW INVOICE / BILLING'}</div>
          ${rep.new_product_name ? `<div style="font-size:10.5px;color:#15803d;font-weight:700;margin-top:2px;">New Item Issued: ${esc(rep.new_product_name)}${rep.new_serial_number ? ` (S/N: ${esc(rep.new_serial_number)})` : ''}</div>` : ''}
          <div style="font-size:10px;color:#b45309;font-weight:700;margin-top:3px;">Stock Quarantine Status: ${esc(dispLabel)}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:10px;">
        <thead>
          <tr style="background:#1e293b;color:#fff;">
            <th style="padding:6px 8px;text-align:left;border:1px solid #334155;">#</th>
            <th style="padding:6px 8px;text-align:left;border:1px solid #334155;">Replaced Defective Product</th>
            <th style="padding:6px 8px;text-align:left;border:1px solid #334155;">SKU / Brand / Model</th>
            <th style="padding:6px 8px;text-align:left;border:1px solid #334155;">Serial / Chassis No</th>
            <th style="padding:6px 8px;text-align:center;border:1px solid #334155;">Qty</th>
            <th style="padding:6px 8px;text-align:left;border:1px solid #334155;">Fault / Claim Details</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;">1</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;font-weight:700;">${esc(rep.replaced_product_name || 'Invoiced Item')}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;">${esc([rep.replaced_sku, rep.replaced_brand, rep.replaced_model].filter(Boolean).join(' / ') || '—')}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;font-family:monospace;font-weight:800;color:#4f46e5;">${esc(rep.replaced_serial_number || '—')}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;font-weight:700;">${parseInt(rep.replaced_quantity || 1, 10)}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;">
              <div>${esc(rep.fault_reason || 'Warranty Replacement')}</div>
              ${rep.supplier_display_name ? `<div style="font-size:9.5px;color:#475569;margin-top:2px;">Supplier: ${esc(rep.supplier_display_name)}${rep.supplier_claim_ref ? ` (Ref: ${esc(rep.supplier_claim_ref)})` : ''}</div>` : ''}
              ${rep.mechanic_name ? `<div style="font-size:9.5px;color:#475569;margin-top:2px;">Mechanic: ${esc(rep.mechanic_name)}${rep.service_job_number ? ` (Job #${esc(rep.service_job_number)})` : ''}</div>` : ''}
            </td>
          </tr>
        </tbody>
      </table>

      <div style="font-size:9.5px;color:#334155;background:#f8fafc;padding:6px 8px;border:1px dashed #94a3b8;border-radius:4px;margin-bottom:16px;">
        <strong>Terms & Verification Note:</strong> Replaced unit returned under Warranty Replacement Claim #${esc(rep.replacement_number)}. Returned item stays quarantined and is NOT added to sellable inventory until certified in full working condition by an authorized mechanic or replaced physically by the supplier. Mode/Terms of Payment on linked invoice reflects: Warranty Replacement (${esc(rep.replaced_product_name || 'Item')}${rep.replaced_serial_number ? `, S/N: ${esc(rep.replaced_serial_number)}` : ''}).
      </div>

      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:22px;padding-top:6px;">
        <div style="width:44%;">
          <div style="border-top:1px solid #334155;padding-top:4px;font-size:10px;font-weight:700;color:#0f172a;">
            ${isCompanyCopy ? 'Customer Signature (Required for Company Copy)' : 'Customer Acknowledgement'}
          </div>
          <div style="font-size:9px;color:#64748b;">Name: ${esc(rep.customer_name || '___________________')}</div>
        </div>
        <div style="width:44%;text-align:right;">
          <div style="border-top:1px solid #334155;padding-top:4px;font-size:10px;font-weight:700;color:#0f172a;">
            For ${esc(compName)} (Authorized Signatory)
          </div>
          <div style="font-size:9px;color:#64748b;">Verified By / Stamp</div>
        </div>
      </div>
    </div>
  `;

  const w = window.open('', '_blank', 'width=900,height=780');
  if (!w) return showToast("Pop-up blocked! Please allow pop-ups to print receipt.", "error");
  w.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Warranty Replacement Receipt - ${esc(rep.replacement_number || rep.id)}</title>
      <style>
        body { font-family: Arial, Helvetica, sans-serif; margin: 14px; color: #0f172a; background: #fff; }
        .page-break { page-break-before: always; break-before: page; }
        @media print {
          body { margin: 8mm; }
          .no-print { display: none !important; }
        }
      </style>
    </head>
    <body>
      ${renderCopy('CUSTOMER COPY', 'Retain for warranty replacement & service tracking reference', false)}
      <div class="page-break"></div>
      ${renderCopy('COMPANY COPY (CUSTOMER SIGNATURE REQUIRED)', 'Office & Inventory Quarantine Audit Copy', true)}
      <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
    </body>
    </html>
  `);
  w.document.close();
};

// ── SubTab: Warranty Replacement Center (Invoiced Lookup, Billing Launch, Stock Quarantine & Dual-Mode Supplier Claims) ──
async function loadWarrantyReplacementSubTab() {
  const subContent = document.getElementById("srvSubContent");
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const isSuperAdmin = userObj && (userObj.role === 'superadmin' || userObj.username === 'superadmin');
  const compId = isSuperAdmin ? (typeof selectedCompanyId !== 'undefined' ? (selectedCompanyId || 'all') : 'all') : (userObj?.company_id || (typeof selectedCompanyId !== 'undefined' ? selectedCompanyId : 'all') || 'all');

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
      <div>
        <h3 style="font-size:17px;font-weight:800;color:var(--text1);margin:0;">🔄 Warranty Replacement & Stock Quarantine Desk</h3>
        <p style="font-size:12px;color:var(--text3);margin:4px 0 0;">
          Select already invoiced items to initiate replacement, launch direct replacement billing, quarantine defective units out of stock until mechanic verification, or dispatch direct supplier claims (Physical Replacement / Credit Note).
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-outline" id="wrRefreshBtn" style="font-weight:700;">↻ Refresh All</button>
      </div>
    </div>

    <div style="background:linear-gradient(135deg, rgba(245,158,11,0.10), rgba(79,70,229,0.08));border:1px solid rgba(245,158,11,0.35);border-radius:10px;padding:10px 14px;margin-bottom:16px;font-size:12px;color:var(--text1);display:flex;align-items:center;gap:10px;">
      <span style="font-size:18px;">🛡️</span>
      <div>
        <strong>Inventory Quarantine Guard Active:</strong> Defective items returned for Warranty Replacement are <strong>NEVER added back to inventory stock</strong> on claim creation. Stock increases ONLY after a <strong>Mechanic services &amp; verifies full working condition</strong>, OR when a <strong>Supplier Physical Replacement</strong> unit physically arrives (Credit Note claims add 0 physical stock).
      </div>
    </div>

    <!-- KPI CARDS -->
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(175px, 1fr));gap:12px;margin-bottom:18px;">
      <div class="stat-card" style="padding:12px;border-left:4px solid #4f46e5;">
        <div class="stat-label">Total Replacement Claims</div>
        <div class="stat-value" id="wrStatTotal" style="font-size:20px;">0</div>
      </div>
      <div class="stat-card" style="padding:12px;border-left:4px solid #0ea5e9;">
        <div class="stat-label">Pending Replacement Invoice</div>
        <div class="stat-value" id="wrStatPendingBill" style="font-size:20px;color:#0284c7;">0</div>
      </div>
      <div class="stat-card" style="padding:12px;border-left:4px solid #f59e0b;">
        <div class="stat-label">Quarantined (Mechanic Queue)</div>
        <div class="stat-value" id="wrStatPendingSvc" style="font-size:20px;color:#d97706;">0</div>
      </div>
      <div class="stat-card" style="padding:12px;border-left:4px solid #8b5cf6;">
        <div class="stat-label">Supplier Claims Pending</div>
        <div class="stat-value" id="wrStatSupplier" style="font-size:20px;color:#7c3aed;">0</div>
      </div>
      <div class="stat-card" style="padding:12px;border-left:4px solid #16a34a;">
        <div class="stat-label">Verified &amp; Restocked</div>
        <div class="stat-value" id="wrStatRestocked" style="font-size:20px;color:#15803d;">0</div>
      </div>
    </div>

    <!-- STEP 1: SELECT ALREADY INVOICED ITEM -->
    <div class="card" style="padding:16px;margin-bottom:18px;border:1px solid var(--border);border-radius:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
        <div>
          <h4 style="font-size:14.5px;font-weight:800;color:var(--text1);margin:0;">1️⃣ Select Already Invoiced Item to Initiate Warranty Replacement</h4>
          <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">Search by Invoice #, Challan #, Customer Name/Phone, Product Name, SKU, Brand/Model, or Serial Number.</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex:1;max-width:460px;">
          <input type="text" id="wrInvSearchInp" class="form-input" placeholder="Search Invoice #, Serial #, SKU, Product or Customer..." style="flex:1;" />
          <button class="btn btn-primary" id="wrInvSearchBtn" style="white-space:nowrap;">🔍 Search</button>
        </div>
      </div>

      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Invoice # &amp; Date</th>
              <th>Customer</th>
              <th>Product / SKU / Brand</th>
              <th>Serial / Chassis No</th>
              <th>Qty</th>
              <th>Default Supplier</th>
              <th>Warranty &amp; Claim Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="wrInvoicedItemsTbody">
            <tr><td colspan="8" style="text-align:center;padding:18px;"><div class="spinner"></div> Loading invoiced items...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px 2px;flex-wrap:wrap;gap:8px;">
        <div id="wrInvoicedInfo"></div>
        <div id="wrInvoicedPagination" class="pagination"></div>
      </div>
    </div>

    <!-- STEP 2: WARRANTY REPLACEMENT REGISTER & QUARANTINE LEDGER -->
    <div class="card" style="padding:16px;border:1px solid var(--border);border-radius:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
        <div>
          <h4 style="font-size:14.5px;font-weight:800;color:var(--text1);margin:0;">2️⃣ Warranty Replacements, Replacement Invoices &amp; Defective Stock Quarantine Register</h4>
          <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">Issue replacement bill in Sales, route defective unit to Mechanic (verify condition before stock) or Supplier (Physical / Credit Note), and print 2-copy receipts.</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="text" id="wrRegSearchInp" class="form-input" placeholder="Search Claim #, Inv #, Serial #, Customer..." style="width:240px;" />
          <button class="btn btn-sm btn-primary" id="wrRegSearchBtn">Filter</button>
        </div>
      </div>

      <div id="wrFilterPills" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        <button class="btn btn-sm btn-primary wr-filter-btn" data-filter="all">All Claims</button>
        <button class="btn btn-sm btn-outline wr-filter-btn" data-filter="pending_billing">⏳ Pending Billing</button>
        <button class="btn btn-sm btn-outline wr-filter-btn" data-filter="pending_service">🔧 Mechanic Queue</button>
        <button class="btn btn-sm btn-outline wr-filter-btn" data-filter="supplier_claims">🏭 Supplier Claims</button>
        <button class="btn btn-sm btn-outline wr-filter-btn" data-filter="restocked">✅ Restocked</button>
        <button class="btn btn-sm btn-outline wr-filter-btn" data-filter="billed">🧾 Billed</button>
      </div>

      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Claim # &amp; Date</th>
              <th>Customer &amp; Orig Invoice</th>
              <th>Replaced Item &amp; Serial</th>
              <th>New Replacement Invoice</th>
              <th>Defective Unit / Stock Quarantine Status</th>
              <th>Actions &amp; Receipt</th>
            </tr>
          </thead>
          <tbody id="wrRegisterTbody">
            <tr><td colspan="6" style="text-align:center;padding:18px;"><div class="spinner"></div> Loading warranty replacements...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px 2px;flex-wrap:wrap;gap:8px;">
        <div id="wrRegisterInfo"></div>
        <div id="wrRegisterPagination" class="pagination"></div>
      </div>
    </div>
  `;

  let cachedMechanics = null;
  let cachedSuppliers = null;
  let activeFilter = 'all';

  async function ensureMechanicsAndSuppliers(targetCompId) {
    const cFilter = (targetCompId && targetCompId !== 'all') ? targetCompId : compId;
    const reqs = [];
    if (!cachedMechanics) {
      reqs.push(
        fetch(`${API_BASE}/services?action=mechanics-list&company_id=${cFilter}&limit=all`, { headers: authHeaders() })
          .then(r => r.json())
          .then(d => { cachedMechanics = d.mechanics || []; })
          .catch(() => { cachedMechanics = []; })
      );
    }
    if (!cachedSuppliers) {
      reqs.push(
        fetch(`${API_BASE}/inventory?action=suppliers-list&company_id=${cFilter}&limit=all`, { headers: authHeaders() })
          .then(r => r.json())
          .then(d => { cachedSuppliers = d.suppliers || []; })
          .catch(() => { cachedSuppliers = []; })
      );
    }
    if (reqs.length > 0) await Promise.all(reqs);
    return { mechanics: cachedMechanics || [], suppliers: cachedSuppliers || [] };
  }

  let invoicedLoader = null;
  let registerLoader = null;
  let invoicedRowsMap = new Map();
  let registerRowsMap = new Map();

  async function loadInvoicedItemsTable() {
    const q = (document.getElementById("wrInvSearchInp")?.value || "").trim();
    if (!invoicedLoader) {
      invoicedLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "wrInvoicedItemsTbody",
        paginationContainer: "wrInvoicedPagination",
        infoContainer: "wrInvoicedInfo",
        emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3);">No matching invoiced items found. Ensure Tax Invoice is raised for the order first.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const curQ = encodeURIComponent((document.getElementById("wrInvSearchInp")?.value || "").trim());
          const url = `${API_BASE}/services?action=search-invoiced-items&company_id=${compId}&q=${curQ}&page=${page}&limit=${limit}`;
          const res = await fetch(url, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load invoiced items");
          const items = data.items || [];
          items.forEach(it => invoicedRowsMap.set(String(it.id), it));
          return {
            items,
            total: data.pagination?.total ?? items.length
          };
        },
        renderRow: (it) => {
          const saleDate = it.sale_date ? new Date(it.sale_date) : null;
          const months = parseInt(it.warranty_months || 12, 10);
          const daysDiff = saleDate ? Math.max(0, Math.floor((Date.now() - saleDate.getTime()) / 86400000)) : null;
          const maxDays = months > 0 ? Math.round(months * 30.45) : 0;
          const inWarranty = months > 0 && daysDiff !== null && daysDiff <= maxDays;
          const replacedSum = parseInt(it.replaced_qty_sum || 0, 10);
          const soldQty = Math.max(1, parseInt(it.quantity || 1, 10));
          const fullyReplaced = replacedSum >= soldQty;

          return `
            <tr>
              <td>
                <div style="font-family:monospace;font-weight:800;color:var(--primary);">#${esc(it.invoice_number || 'INV')}</div>
                <div style="font-size:11px;color:var(--text3);">${it.sale_date ? esc(String(it.sale_date).slice(0, 10)) : '—'}${it.challan_number ? ` • DC #${esc(it.challan_number)}` : ''}</div>
                ${compId === 'all' && it.company_name ? `<div style="font-size:10px;color:var(--text3);">${esc(it.company_name)}</div>` : ''}
              </td>
              <td>
                <div style="font-weight:700;color:var(--text1);">${esc(it.customer_name || 'Counter Customer')}</div>
                ${it.cell_phone ? `<div style="font-size:11px;color:var(--text3);">📞 ${esc(it.cell_phone)}</div>` : ''}
              </td>
              <td>
                <div style="font-weight:700;color:var(--text1);">${esc(it.product_name || 'Product')}</div>
                <div style="font-size:11px;color:var(--text3);">
                  ${it.sku ? `<span style="font-family:monospace;color:var(--primary);font-weight:700;">${esc(it.sku)}</span>` : ''}
                  ${[it.brand, it.model].filter(Boolean).length ? ` • ${esc([it.brand, it.model].filter(Boolean).join(' / '))}` : ''}
                </div>
              </td>
              <td>
                ${it.serial_number ? `<span class="badge badge-purple" style="font-family:monospace;font-weight:700;">${esc(it.serial_number)}</span>` : '<span style="font-size:11px;color:var(--text3);">No S/N recorded</span>'}
              </td>
              <td style="text-align:center;font-weight:700;">
                ${soldQty}
                ${replacedSum > 0 ? `<div style="font-size:10px;color:#d97706;">(${replacedSum} replaced)</div>` : ''}
              </td>
              <td style="font-size:12px;">${esc(it.default_supplier_name || '—')}</td>
              <td>
                ${months === 0
                  ? `<span class="badge badge-secondary">No Warranty</span>`
                  : `<span class="badge ${inWarranty ? 'badge-success' : 'badge-warning'}">${inWarranty ? `🛡️ IN WARRANTY (${daysDiff}d / ${months}m)` : `⚠️ ${daysDiff}d / ${months}m`}</span>`}
                ${it.replacement_number ? `<div style="font-size:11px;margin-top:3px;font-weight:700;color:#4f46e5;">Claim: ${esc(it.replacement_number)}${it.new_invoice_number ? ` → New Inv #${esc(it.new_invoice_number)}` : ''}</div>` : ''}
              </td>
              <td>
                <button class="btn btn-sm ${fullyReplaced ? 'btn-outline' : 'btn-primary'} wrInitiateBtn" data-item-id="${it.id}" ${fullyReplaced ? 'title="All invoiced qty already claimed"' : ''}>
                  🔄 ${fullyReplaced ? 'Claimed' : 'Initiate Replacement'}
                </button>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tbody = document.getElementById("wrInvoicedItemsTbody");
          if (!tbody) return;
          tbody.querySelectorAll(".wrInitiateBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const row = invoicedRowsMap.get(String(btn.dataset.itemId));
              if (row) openInitiateWarrantyReplacementModal(row);
            });
          });
        }
      });
    }
    invoicedLoader.searchQuery = q;
    return await invoicedLoader.reload(1);
  }

  async function loadRegisterTable() {
    if (!registerLoader) {
      registerLoader = window.createServerPagedTable({
        pageSize: 10,
        tbody: "wrRegisterTbody",
        paginationContainer: "wrRegisterPagination",
        infoContainer: "wrRegisterInfo",
        emptyHtml: `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text3);">No warranty replacements recorded yet. Select an invoiced item above to initiate one.</td></tr>`,
        fetchPage: async (page, limit, signal) => {
          const curQ = encodeURIComponent((document.getElementById("wrRegSearchInp")?.value || "").trim());
          const url = `${API_BASE}/services?action=warranty-replacement-list&company_id=${compId}&filter=${encodeURIComponent(activeFilter)}&q=${curQ}&search=${curQ}&page=${page}&limit=${limit}`;
          const res = await fetch(url, { headers: authHeaders(), signal });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "Failed to load warranty replacements");
          const rows = data.replacements || [];
          rows.forEach(r => registerRowsMap.set(String(r.id), r));
          return {
            items: rows,
            total: data.pagination?.total ?? rows.length,
            summary: data.summary || null
          };
        },
        onDataLoaded: (meta) => {
          const s = meta?.summary || {};
          if (document.getElementById("wrStatTotal")) document.getElementById("wrStatTotal").innerText = s.total_claims ?? 0;
          if (document.getElementById("wrStatPendingBill")) document.getElementById("wrStatPendingBill").innerText = s.pending_billing ?? 0;
          if (document.getElementById("wrStatPendingSvc")) document.getElementById("wrStatPendingSvc").innerText = s.quarantined_pending_service ?? 0;
          if (document.getElementById("wrStatSupplier")) document.getElementById("wrStatSupplier").innerText = s.supplier_claims_pending ?? 0;
          if (document.getElementById("wrStatRestocked")) document.getElementById("wrStatRestocked").innerText = s.restocked_count ?? 0;
        },
        renderRow: (r) => {
          const isBilled = Boolean(r.new_sale_id || r.new_invoice_number);
          const dStatus = r.stock_disposition || 'pending_service';
          let dispBadge = `<span class="badge badge-warning">🔒 Quarantined — Pending Mechanic Service (0 Stock)</span>`;
          if (dStatus === 'serviced_restocked') {
            dispBadge = `<span class="badge badge-success">✅ Mechanic Serviced — Full Condition (+${r.restocked_qty || r.replaced_quantity || 1} Stock)</span>`;
          } else if (dStatus === 'supplier_physical_pending') {
            dispBadge = `<span class="badge badge-purple">🏭 Supplier Physical Replacement Pending (0 Stock)</span>`;
          } else if (dStatus === 'supplier_physical_received') {
            dispBadge = `<span class="badge badge-success">📦 Supplier Replacement Received (+${r.restocked_qty || r.replaced_quantity || 1} Stock)</span>`;
          } else if (dStatus === 'supplier_credit_pending') {
            dispBadge = `<span class="badge badge-info">💳 Supplier Credit Note Pending (0 Stock)</span>`;
          } else if (dStatus === 'supplier_credit_settled') {
            dispBadge = `<span class="badge badge-secondary">💰 Supplier Credit Settled ₹${parseFloat(r.supplier_credit_amount || 0).toFixed(2)} (0 Stock)</span>`;
          }

          return `
            <tr>
              <td>
                <span class="badge badge-purple" style="font-family:monospace;font-weight:800;">${esc(r.replacement_number)}</span>
                <div style="font-size:11px;color:var(--text3);margin-top:3px;">${r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '—'}</div>
                ${compId === 'all' && r.company_name ? `<div style="font-size:10px;color:var(--text3);">${esc(r.company_name)}</div>` : ''}
                ${isSuperAdmin && r.modified_by_username ? `<div style="font-size:10px;color:var(--text3);">By: @${esc(r.modified_by_username)}</div>` : ''}
              </td>
              <td>
                <div style="font-weight:700;color:var(--text1);">${esc(r.customer_name || 'Walk-in')}</div>
                ${r.customer_phone ? `<div style="font-size:11px;color:var(--text3);">📞 ${esc(r.customer_phone)}</div>` : ''}
                <div style="font-size:11px;color:var(--primary);font-weight:700;margin-top:2px;">Orig Inv #${esc(r.orig_invoice_number || '—')}</div>
              </td>
              <td>
                <div style="font-weight:700;">${parseInt(r.replaced_quantity || 1, 10)}x ${esc(r.replaced_product_name || 'Item')}</div>
                ${r.replaced_serial_number ? `<div style="font-size:11px;font-family:monospace;font-weight:800;color:#4f46e5;">⚙️ S/N: ${esc(r.replaced_serial_number)}</div>` : ''}
                ${r.fault_reason ? `<div style="font-size:11px;color:var(--text3);margin-top:2px;">Fault: ${esc(r.fault_reason)}</div>` : ''}
              </td>
              <td>
                ${isBilled ? `
                  <span class="badge badge-success">✅ Replacement Billed</span>
                  <div style="font-family:monospace;font-weight:800;font-size:12px;color:#15803d;margin-top:3px;">
                    ${r.new_invoice_number ? `Inv #${esc(r.new_invoice_number)}` : `DC #${esc(r.new_challan_number || r.new_sale_id)}`}
                  </div>
                  ${r.new_product_name ? `<div style="font-size:11px;color:var(--text2);">${esc(r.new_product_name)}${r.new_serial_number ? ` (${esc(r.new_serial_number)})` : ''}</div>` : ''}
                ` : `
                  <span class="badge badge-warning">⏳ Not Yet Billed</span>
                  <div style="margin-top:5px;">
                    <button class="btn btn-sm btn-primary wrGoToBillBtn" data-id="${r.id}" style="font-weight:700;">🧾 Select New Product &amp; Bill</button>
                  </div>
                `}
              </td>
              <td>
                ${dispBadge}
                ${r.mechanic_name ? `<div style="font-size:11px;color:var(--text2);margin-top:3px;">👨‍🔧 Mechanic: ${esc(r.mechanic_name)}${r.service_job_number ? ` (${esc(r.service_job_number)})` : ''}</div>` : ''}
                ${r.supplier_display_name ? `<div style="font-size:11px;color:var(--text2);margin-top:3px;">🏭 Supplier: ${esc(r.supplier_display_name)}${r.supplier_claim_ref ? ` (Ref: ${esc(r.supplier_claim_ref)})` : ''}</div>` : ''}
                ${r.mechanic_service_notes ? `<div style="font-size:10.5px;color:var(--text3);margin-top:2px;">Note: ${esc(r.mechanic_service_notes)}</div>` : ''}
              </td>
              <td>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  ${!isBilled ? `<button class="btn btn-sm btn-primary wrGoToBillBtn" data-id="${r.id}" title="Open Sales Billing with this Replacement Linked">💳 Bill</button>` : ''}
                  ${dStatus === 'pending_service' ? `
                    <button class="btn btn-sm btn-success wrVerifyServiceBtn" data-id="${r.id}" title="Mechanic Serviced & Full Condition Verified → Add to Stock">🔧 Verify &amp; Restock</button>
                    <button class="btn btn-sm btn-outline wrRouteSupplierBtn" data-id="${r.id}" title="Initiate Direct Supplier Replacement (Physical or Credit Note)">🏭 Route to Supplier</button>
                  ` : ''}
                  ${dStatus === 'supplier_physical_pending' ? `
                    <button class="btn btn-sm btn-success wrSupReceivedBtn" data-id="${r.id}" title="Mark Supplier Replacement Physical Unit Received (+Stock)">📦 Unit Received (+Stock)</button>
                  ` : ''}
                  ${dStatus === 'supplier_credit_pending' ? `
                    <button class="btn btn-sm btn-success wrSupCreditBtn" data-id="${r.id}" title="Settle Supplier Credit Note (0 Physical Stock Added)">💰 Settle Credit</button>
                  ` : ''}
                  <button class="btn btn-sm btn-outline wrPrintReceiptBtn" data-id="${r.id}" title="Print Dual-Copy Warranty Replacement Receipt">🖨️ Receipt</button>
                </div>
              </td>
            </tr>
          `;
        },
        onRender: () => {
          const tbody = document.getElementById("wrRegisterTbody");
          if (!tbody) return;
          tbody.querySelectorAll(".wrGoToBillBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const r = registerRowsMap.get(String(btn.dataset.id));
              if (r) window.startWarrantyBillingFromClaim(r);
            });
          });
          tbody.querySelectorAll(".wrVerifyServiceBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const r = registerRowsMap.get(String(btn.dataset.id));
              if (r) openVerifyMechanicRestockModal(r);
            });
          });
          tbody.querySelectorAll(".wrRouteSupplierBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const r = registerRowsMap.get(String(btn.dataset.id));
              if (r) openRouteSupplierModal(r);
            });
          });
          tbody.querySelectorAll(".wrSupReceivedBtn").forEach(btn => {
            btn.addEventListener("click", () => handleSupplierPhysicalReceived(btn.dataset.id));
          });
          tbody.querySelectorAll(".wrSupCreditBtn").forEach(btn => {
            btn.addEventListener("click", () => {
              const r = registerRowsMap.get(String(btn.dataset.id));
              if (r) openSettleSupplierCreditModal(r);
            });
          });
          tbody.querySelectorAll(".wrPrintReceiptBtn").forEach(btn => {
            btn.addEventListener("click", async () => {
              try {
                const res = await fetch(`${API_BASE}/services?action=warranty-replacement-get&id=${btn.dataset.id}`, { headers: authHeaders() });
                const data = await res.json();
                if (!data.success || !data.replacement) return showToast(data.error || "Could not load receipt details", "error");
                window.printWarrantyReplacementReceipt(data.replacement);
              } catch (err) {
                showToast("Receipt fetch error: " + err.message, "error");
              }
            });
          });
        }
      });
    }
    return await registerLoader.reload(1);
  }

  async function openInitiateWarrantyReplacementModal(item) {
    const { mechanics, suppliers } = await ensureMechanicsAndSuppliers(item.company_id);
    const soldQty = Math.max(1, parseInt(item.quantity || 1, 10));
    const alreadyReplaced = parseInt(item.replaced_qty_sum || 0, 10);
    const remainingQty = Math.max(1, soldQty - alreadyReplaced);

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.62);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;";
    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:14px;max-width:680px;width:100%;padding:22px;border:1px solid var(--border);max-height:92vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:16px;font-weight:800;color:var(--text1);">🔄 Initiate Warranty Replacement</h3>
            <div style="font-size:12px;color:var(--text3);margin-top:2px;">Invoice <strong>#${esc(item.invoice_number)}</strong> • Customer: <strong>${esc(item.customer_name || 'Counter Customer')}</strong></div>
          </div>
          <button class="btn btn-sm btn-outline closeWrModal">&times;</button>
        </div>

        <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:14px;">
          <div style="font-size:13.5px;font-weight:800;color:var(--text1);">${esc(item.product_name)}</div>
          <div style="font-size:12px;color:var(--text3);margin-top:3px;">
            ${item.sku ? `SKU: <strong style="color:var(--primary);">${esc(item.sku)}</strong> • ` : ''}
            Sold Qty: <strong>${soldQty}</strong>${alreadyReplaced > 0 ? ` (Already claimed: ${alreadyReplaced})` : ''}
            ${item.default_supplier_name ? ` • Supplier: <strong>${esc(item.default_supplier_name)}</strong>` : ''}
          </div>
        </div>

        <div style="display:grid;grid-template-columns:120px 1fr;gap:12px;margin-bottom:12px;">
          <div>
            <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Replace Qty *</label>
            <input type="number" id="wrQtyInp" class="form-input" value="1" min="1" max="${remainingQty}" />
          </div>
          <div>
            <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Replaced Item Serial / Chassis No *</label>
            <input type="text" id="wrSerialInp" class="form-input" value="${esc(item.serial_number || '')}" placeholder="Enter/verify serial number of defective item..." />
          </div>
        </div>

        <div style="margin-bottom:14px;">
          <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Fault / Defect Reported by Customer</label>
          <textarea id="wrFaultInp" class="form-input" rows="2" placeholder="Describe defect or warranty issue..."></textarea>
        </div>

        <div style="margin-bottom:14px;">
          <label style="font-size:12px;font-weight:800;display:block;margin-bottom:6px;color:var(--text1);">Defective Unit Disposition (Quarantined — NOT Added to Sellable Stock Yet) *</label>
          <div style="display:grid;gap:8px;">
            <label style="display:flex;align-items:flex-start;gap:8px;padding:10px;border:1px solid var(--border);border-radius:8px;cursor:pointer;background:var(--bg-secondary);">
              <input type="radio" name="wrDispRadio" value="pending_service" checked style="margin-top:3px;" />
              <div>
                <div style="font-size:12.5px;font-weight:700;color:var(--text1);">🔧 Keep in Service Quarantine (Mechanic Inspection First)</div>
                <div style="font-size:11px;color:var(--text3);">Product stays OUT of inventory stock until our mechanic repairs it &amp; confirms full working condition.</div>
              </div>
            </label>
            <label style="display:flex;align-items:flex-start;gap:8px;padding:10px;border:1px solid var(--border);border-radius:8px;cursor:pointer;background:var(--bg-secondary);">
              <input type="radio" name="wrDispRadio" value="supplier_physical_pending" style="margin-top:3px;" />
              <div>
                <div style="font-size:12.5px;font-weight:700;color:var(--text1);">🏭 Direct Supplier Replacement — Way 1: Physical Unit Replacement</div>
                <div style="font-size:11px;color:var(--text3);">Send defective unit directly to supplier for a brand-new replacement unit (+stock only when replacement arrives).</div>
              </div>
            </label>
            <label style="display:flex;align-items:flex-start;gap:8px;padding:10px;border:1px solid var(--border);border-radius:8px;cursor:pointer;background:var(--bg-secondary);">
              <input type="radio" name="wrDispRadio" value="supplier_credit_pending" style="margin-top:3px;" />
              <div>
                <div style="font-size:12.5px;font-weight:700;color:var(--text1);">💳 Direct Supplier Replacement — Way 2: Supplier Credit Note</div>
                <div style="font-size:11px;color:var(--text3);">Claim supplier credit against payables (0 physical units added back to sellable inventory stock).</div>
              </div>
            </label>
          </div>
        </div>

        <div id="wrMechBox" style="padding:10px 12px;border:1px dashed var(--border);border-radius:8px;margin-bottom:14px;">
          <div style="display:grid;grid-template-columns:1fr;gap:8px;">
            <div>
              <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Assign Mechanic (Optional)</label>
              <select id="wrMechSel" class="form-select">
                <option value="">-- Assign Mechanic Later --</option>
                ${mechanics.map(m => `<option value="${m.id}">${esc(m.name)}${m.specialization ? ` (${esc(m.specialization)})` : ''}</option>`).join('')}
              </select>
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
              <input type="checkbox" id="wrAutoJobChk" checked /> Auto-create Service Job ticket in Warranty/Replacement Queue
            </label>
          </div>
        </div>

        <div id="wrSupBox" style="display:none;padding:10px 12px;border:1px dashed #8b5cf6;border-radius:8px;margin-bottom:14px;">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div>
              <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Supplier *</label>
              <select id="wrSupSel" class="form-select">
                <option value="">-- Select Supplier --</option>
                ${suppliers.map(s => {
                  const sLabel = s.trade_name || s.legal_name || ('Supplier #' + s.id);
                  const sel = (item.default_supplier_id && parseInt(item.default_supplier_id, 10) === parseInt(s.id, 10)) ? 'selected' : '';
                  return `<option value="${s.id}" ${sel}>${esc(sLabel)}</option>`;
                }).join('')}
              </select>
            </div>
            <div>
              <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Supplier Claim / RMA Ref</label>
              <input type="text" id="wrSupRefInp" class="form-input" placeholder="e.g. RMA-2026-88" />
            </div>
          </div>
          <div id="wrSupCreditAmtWrap" style="display:none;margin-top:10px;">
            <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Expected Credit Note Value (₹)</label>
            <input type="number" id="wrSupCreditInp" class="form-input" step="0.01" min="0" value="${parseFloat(item.rate || 0).toFixed(2)}" />
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);">
          <button class="btn btn-outline closeWrModal">Cancel</button>
          <button class="btn btn-secondary" id="wrSubmitSavePrintBtn">💾 Initiate &amp; Print Receipt</button>
          <button class="btn btn-primary" id="wrSubmitGoBillBtn" style="font-weight:800;">🧾 Initiate &amp; Go to Billing (Select New Product)</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeWrModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    const updateDispVisibility = () => {
      const val = overlay.querySelector('input[name="wrDispRadio"]:checked')?.value || 'pending_service';
      const mechBox = overlay.querySelector("#wrMechBox");
      const supBox = overlay.querySelector("#wrSupBox");
      const creditWrap = overlay.querySelector("#wrSupCreditAmtWrap");
      if (val === 'pending_service') {
        mechBox.style.display = 'block';
        supBox.style.display = 'none';
      } else {
        mechBox.style.display = 'none';
        supBox.style.display = 'block';
        creditWrap.style.display = (val === 'supplier_credit_pending') ? 'block' : 'none';
      }
    };
    overlay.querySelectorAll('input[name="wrDispRadio"]').forEach(r => r.addEventListener("change", updateDispVisibility));

    async function submitCreate(goToBilling) {
      const activeBtn = goToBilling ? overlay.querySelector("#wrSubmitGoBillBtn") : overlay.querySelector("#wrSubmitSavePrintBtn");
      const stock_disposition = overlay.querySelector('input[name="wrDispRadio"]:checked')?.value || 'pending_service';
      const payload = {
        orig_sale_id: item.sale_id,
        orig_sale_item_id: item.id,
        replaced_product_id: item.product_id,
        replaced_product_name: item.product_name,
        replaced_serial_number: overlay.querySelector("#wrSerialInp").value.trim(),
        replaced_quantity: Math.max(1, parseInt(overlay.querySelector("#wrQtyInp").value || 1, 10)),
        fault_reason: overlay.querySelector("#wrFaultInp").value.trim(),
        stock_disposition,
        mechanic_id: overlay.querySelector("#wrMechSel").value || null,
        auto_create_service_job: Boolean(overlay.querySelector("#wrAutoJobChk")?.checked),
        supplier_id: overlay.querySelector("#wrSupSel").value || null,
        supplier_claim_ref: overlay.querySelector("#wrSupRefInp").value.trim(),
        supplier_credit_amount: parseFloat(overlay.querySelector("#wrSupCreditInp")?.value || 0) || 0
      };

      setButtonLoading(activeBtn, true, "Saving...");
      try {
        const res = await fetch(`${API_BASE}/services?action=warranty-replacement-create`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!data.success) {
          showToast(data.error || "Failed to initiate warranty replacement", "error");
          return;
        }
        showToast(data.message || "Warranty replacement initiated!", "success");
        overlay.remove();
        await Promise.all([loadInvoicedItemsTable(), loadRegisterTable()]);
        if (goToBilling && data.replacement) {
          window.startWarrantyBillingFromClaim(data.replacement);
        } else if (data.replacement) {
          const detRes = await fetch(`${API_BASE}/services?action=warranty-replacement-get&id=${data.replacement.id}`, { headers: authHeaders() });
          const detData = await detRes.json();
          if (detData.success && detData.replacement) {
            window.printWarrantyReplacementReceipt(detData.replacement);
          }
        }
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        setButtonLoading(activeBtn, false);
      }
    }

    overlay.querySelector("#wrSubmitSavePrintBtn").addEventListener("click", () => submitCreate(false));
    overlay.querySelector("#wrSubmitGoBillBtn").addEventListener("click", () => submitCreate(true));
  }

  async function openVerifyMechanicRestockModal(r) {
    const { mechanics } = await ensureMechanicsAndSuppliers(r.company_id);
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.62);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;";
    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:520px;width:100%;padding:20px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:8px;margin-bottom:12px;">
          <h3 style="margin:0;font-size:15.5px;font-weight:800;">🔧 Verify Mechanic Service &amp; Restore to Stock</h3>
          <button class="btn btn-sm btn-outline closeVModal">&times;</button>
        </div>
        <div style="font-size:12.5px;margin-bottom:12px;background:var(--bg-secondary);padding:10px;border-radius:8px;">
          <div>Claim: <strong style="font-family:monospace;">${esc(r.replacement_number)}</strong></div>
          <div>Product: <strong>${parseInt(r.replaced_quantity || 1, 10)}x ${esc(r.replaced_product_name)}</strong>${r.replaced_serial_number ? ` (S/N: ${esc(r.replaced_serial_number)})` : ''}</div>
        </div>
        <div style="margin-bottom:12px;">
          <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Serviced By Mechanic *</label>
          <select id="vrMechSel" class="form-select">
            <option value="">-- Select Mechanic --</option>
            ${mechanics.map(m => `<option value="${m.id}" ${parseInt(r.mechanic_id || 0, 10) === parseInt(m.id, 10) ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
        </div>
        <div style="margin-bottom:12px;">
          <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Repair / Condition Test Notes *</label>
          <textarea id="vrNotesInp" class="form-input" rows="2" placeholder="Specify parts fixed/tested and full condition verification..."></textarea>
        </div>
        <label style="display:flex;align-items:flex-start;gap:8px;background:rgba(22,163,74,0.1);border:1px solid rgba(22,163,74,0.35);padding:10px;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;margin-bottom:14px;">
          <input type="checkbox" id="vrConfirmChk" style="margin-top:2px;" />
          <span>I confirm the mechanic has serviced this replaced unit and verified it is in FULL WORKING CONDITION ready to add back (+${parseInt(r.replaced_quantity || 1, 10)}) to sellable inventory stock.</span>
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="btn btn-outline closeVModal">Cancel</button>
          <button class="btn btn-success" id="vrSubmitBtn" style="font-weight:800;">✅ Confirm Full Condition &amp; Add Stock</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeVModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#vrSubmitBtn").addEventListener("click", async () => {
      const btn = overlay.querySelector("#vrSubmitBtn");
      const checked = Boolean(overlay.querySelector("#vrConfirmChk").checked);
      if (!checked) return showToast("Check the confirmation box verifying full working condition first!", "warning");
      setButtonLoading(btn, true, "Restocking...");
      try {
        const res = await fetch(`${API_BASE}/services?action=warranty-replacement-resolve-stock`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            id: r.id,
            resolution: "mechanic_serviced_restock",
            condition_verified: true,
            mechanic_id: overlay.querySelector("#vrMechSel").value || null,
            mechanic_service_notes: overlay.querySelector("#vrNotesInp").value.trim()
          })
        });
        const data = await res.json();
        if (!data.success) return showToast(data.error || "Failed to verify/restock", "error");
        showToast(data.message, "success");
        overlay.remove();
        await loadRegisterTable();
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  async function openRouteSupplierModal(r) {
    const { suppliers } = await ensureMechanicsAndSuppliers(r.company_id);
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.62);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;";
    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:520px;width:100%;padding:20px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:8px;margin-bottom:12px;">
          <h3 style="margin:0;font-size:15.5px;font-weight:800;">🏭 Direct Replacement to Supplier (2 Ways)</h3>
          <button class="btn btn-sm btn-outline closeRsModal">&times;</button>
        </div>
        <div style="margin-bottom:12px;font-size:12px;background:var(--bg-secondary);padding:10px;border-radius:8px;">
          Claim <strong style="font-family:monospace;">${esc(r.replacement_number)}</strong> • <strong>${parseInt(r.replaced_quantity || 1, 10)}x ${esc(r.replaced_product_name)}</strong>
        </div>
        <div style="display:grid;gap:8px;margin-bottom:12px;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;cursor:pointer;">
            <input type="radio" name="rsMode" value="supplier_physical" checked /> Way 1: Physical Unit Replacement (+Stock added only when supplier delivers replacement unit)
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;cursor:pointer;">
            <input type="radio" name="rsMode" value="supplier_credit" /> Way 2: Supplier Credit Note (Credit ledger only — 0 Stock added)
          </label>
        </div>
        <div style="margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Select Supplier *</label>
          <select id="rsSupSel" class="form-select">
            <option value="">-- Select Supplier --</option>
            ${suppliers.map(s => {
              const sLabel = s.trade_name || s.legal_name || ('Supplier #' + s.id);
              const sel = (r.supplier_id && parseInt(r.supplier_id, 10) === parseInt(s.id, 10)) ? 'selected' : '';
              return `<option value="${s.id}" ${sel}>${esc(sLabel)}</option>`;
            }).join('')}
          </select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
          <div>
            <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Supplier RMA / Claim Ref</label>
            <input type="text" id="rsRefInp" class="form-input" value="${esc(r.supplier_claim_ref || '')}" />
          </div>
          <div id="rsCreditWrap" style="display:none;">
            <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Credit Amount (₹)</label>
            <input type="number" id="rsCreditInp" class="form-input" step="0.01" min="0" value="${parseFloat(r.replaced_unit_rate || 0).toFixed(2)}" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="btn btn-outline closeRsModal">Cancel</button>
          <button class="btn btn-primary" id="rsSubmitBtn" style="font-weight:700;">🏭 Confirm Supplier Dispatch</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeRsModal").forEach(b => b.addEventListener("click", () => overlay.remove()));
    overlay.querySelectorAll('input[name="rsMode"]').forEach(rd => {
      rd.addEventListener("change", () => {
        const m = overlay.querySelector('input[name="rsMode"]:checked')?.value;
        overlay.querySelector("#rsCreditWrap").style.display = (m === 'supplier_credit') ? 'block' : 'none';
      });
    });

    overlay.querySelector("#rsSubmitBtn").addEventListener("click", async () => {
      const btn = overlay.querySelector("#rsSubmitBtn");
      const mode = overlay.querySelector('input[name="rsMode"]:checked')?.value || 'supplier_physical';
      const supplier_id = overlay.querySelector("#rsSupSel").value;
      if (!supplier_id) return showToast("Please select a Supplier", "warning");
      setButtonLoading(btn, true, "Saving...");
      try {
        const res = await fetch(`${API_BASE}/services?action=warranty-replacement-update-disposition`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            id: r.id,
            mode,
            supplier_id,
            supplier_claim_ref: overlay.querySelector("#rsRefInp").value.trim(),
            supplier_credit_amount: parseFloat(overlay.querySelector("#rsCreditInp")?.value || 0) || 0
          })
        });
        const data = await res.json();
        if (!data.success) return showToast(data.error || "Failed to route to supplier", "error");
        showToast(data.message, "success");
        overlay.remove();
        await loadRegisterTable();
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  async function handleSupplierPhysicalReceived(wrId) {
    if (!confirm("Confirm Supplier's replacement physical unit has arrived in sellable condition and add quantity back to inventory stock?")) return;
    try {
      const res = await fetch(`${API_BASE}/services?action=warranty-replacement-resolve-stock`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ id: wrId, resolution: "supplier_physical_received" })
      });
      const data = await res.json();
      if (!data.success) return showToast(data.error || "Update failed", "error");
      showToast(data.message, "success");
      await loadRegisterTable();
    } catch (err) {
      showToast("Error: " + err.message, "error");
    }
  }

  async function openSettleSupplierCreditModal(r) {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.62);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;";
    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:460px;width:100%;padding:20px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:8px;margin-bottom:12px;">
          <h3 style="margin:0;font-size:15.5px;font-weight:800;">💰 Settle Supplier Credit Note</h3>
          <button class="btn btn-sm btn-outline closeScModal">&times;</button>
        </div>
        <div style="font-size:12px;margin-bottom:12px;color:var(--text3);">
          Claim <strong>${esc(r.replacement_number)}</strong> • Supplier: <strong>${esc(r.supplier_display_name || 'Supplier')}</strong>. Settling a credit note posts supplier credit ledger entry and keeps physical stock at <strong>0 added</strong>.
        </div>
        <div style="margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Credit Note / Ref No</label>
          <input type="text" id="scRefInp" class="form-input" value="${esc(r.supplier_claim_ref || '')}" />
        </div>
        <div style="margin-bottom:14px;">
          <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">Settled Credit Amount (₹) *</label>
          <input type="number" id="scAmtInp" class="form-input" step="0.01" min="0" value="${parseFloat(r.supplier_credit_amount || r.replaced_unit_rate || 0).toFixed(2)}" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="btn btn-outline closeScModal">Cancel</button>
          <button class="btn btn-success" id="scSubmitBtn" style="font-weight:700;">💰 Settle Credit Note (0 Stock)</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeScModal").forEach(b => b.addEventListener("click", () => overlay.remove()));
    overlay.querySelector("#scSubmitBtn").addEventListener("click", async () => {
      const btn = overlay.querySelector("#scSubmitBtn");
      setButtonLoading(btn, true, "Settling...");
      try {
        const res = await fetch(`${API_BASE}/services?action=warranty-replacement-resolve-stock`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            id: r.id,
            resolution: "supplier_credit_settled",
            supplier_claim_ref: overlay.querySelector("#scRefInp").value.trim(),
            supplier_credit_amount: parseFloat(overlay.querySelector("#scAmtInp").value || 0) || 0
          })
        });
        const data = await res.json();
        if (!data.success) return showToast(data.error || "Settlement failed", "error");
        showToast(data.message, "success");
        overlay.remove();
        await loadRegisterTable();
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  let wrInvSearchTimer = null;
  let wrRegSearchTimer = null;

  on("wrInvSearchBtn", "click", () => {
    clearTimeout(wrInvSearchTimer);
    loadInvoicedItemsTable();
  });
  on("wrInvSearchInp", "input", () => {
    clearTimeout(wrInvSearchTimer);
    wrInvSearchTimer = setTimeout(() => loadInvoicedItemsTable(), 300);
  });
  on("wrInvSearchInp", "keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(wrInvSearchTimer);
      loadInvoicedItemsTable();
    }
  });
  on("wrRegSearchBtn", "click", () => {
    clearTimeout(wrRegSearchTimer);
    loadRegisterTable();
  });
  on("wrRegSearchInp", "input", () => {
    clearTimeout(wrRegSearchTimer);
    wrRegSearchTimer = setTimeout(() => loadRegisterTable(), 300);
  });
  on("wrRegSearchInp", "keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(wrRegSearchTimer);
      loadRegisterTable();
    }
  });
  on("wrRefreshBtn", "click", () => Promise.all([loadInvoicedItemsTable(), loadRegisterTable()]));

  document.querySelectorAll(".wr-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filter || 'all';
      document.querySelectorAll(".wr-filter-btn").forEach(b => {
        b.className = b === btn ? "btn btn-sm btn-primary wr-filter-btn" : "btn btn-sm btn-outline wr-filter-btn";
      });
      loadRegisterTable();
    });
  });

  await Promise.all([loadInvoicedItemsTable(), loadRegisterTable()]);
}
