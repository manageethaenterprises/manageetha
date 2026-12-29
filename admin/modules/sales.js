// ═══════════════════════════════════════════════════
// BUSINESS ERP — sales.js
// POS Billing, Sales History, Tax Invoices, Delivery Challans, Granular Payments
// ═══════════════════════════════════════════════════

window.renderSalesModule = async function (tabKey, container) {
  const salesTabs = [
    { key: 'sales_today_tasks', label: 'Today Tasks', icon: '📋', aliases: ['sales_tasks'] },
    { key: 'sales_dc_payments', label: 'Quotation, DC & Counter Bills', icon: '🚛', aliases: ['sales', 'pos', 'dc'] },
    { key: 'sales_invoices', label: 'Invoices', icon: '🧾', aliases: ['invoices'] },
    { key: 'sales_receipts', label: 'Payment Receipts', icon: '🧾', aliases: ['sales_history', 'receipts'] },
    { key: 'sales_returns', label: 'Returns', icon: '↩️', aliases: ['returns'] }
  ];


  const subBar = window.renderModuleSubTabsBar(salesTabs, tabKey);
  if (!subBar.activeKey) {
    container.innerHTML = subBar.html;
    return;
  }

  const effectiveKey = subBar.activeKey;

  container.innerHTML = `
    <div class="card" style="padding:0;overflow:hidden;">
      ${subBar.html}
      <div class="sub-content-area" id="salesSubContent">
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

  const subArea = document.getElementById("salesSubContent");
  if (effectiveKey === 'sales_today_tasks') {
    if (window.renderTodayTasksModule) await window.renderTodayTasksModule('sales_today_tasks', subArea);
    else loadSalesPOSSubTab();
  }
  else if (effectiveKey === 'sales_invoices') loadInvoicesSubTab();
  else if (effectiveKey === 'sales_receipts') loadPaymentReceiptsSubTab();
  else if (effectiveKey === 'sales_returns') loadReturnsSubTab();
  else loadSalesPOSSubTab();
};

if (window.registerModuleRoute) {
  window.registerModuleRoute(
    [
      'sales', 'pos', 'sales_history', 'invoices', 'dc', 'receipts', 'returns', 'sales_tasks',
      'sales_today_tasks', 'sales_dc_payments', 'sales_invoices',
      'sales_receipts', 'sales_returns'
    ],
    window.renderSalesModule
  );
}

// ── Helper: Number to Words (INR) ──
function numberToWordsINR(amount) {
  const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function inWords(num) {
    if ((num = num.toString()).length > 9) return 'Overflow';
    let n = ('000000000' + num).substr(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!n) return '';
    let str = '';
    str += (n[1] != 0) ? (a[Number(n[1])] || b[n[1][0]] + ' ' + a[n[1][1]]) + 'Crore ' : '';
    str += (n[2] != 0) ? (a[Number(n[2])] || b[n[2][0]] + ' ' + a[n[2][1]]) + 'Lakh ' : '';
    str += (n[3] != 0) ? (a[Number(n[3])] || b[n[3][0]] + ' ' + a[n[3][1]]) + 'Thousand ' : '';
    str += (n[4] != 0) ? (a[Number(n[4])] || b[n[4][0]] + ' ' + a[n[4][1]]) + 'Hundred ' : '';
    str += (n[5] != 0) ? ((str != '') ? 'and ' : '') + (a[Number(n[5])] || b[n[5][0]] + ' ' + a[n[5][1]]) : '';
    return str.trim();
  }

  const parts = parseFloat(amount || 0).toFixed(2).split('.');
  const rupees = parseInt(parts[0], 10);
  const paise = parseInt(parts[1], 10);

  let result = 'INR ';
  if (rupees === 0) result += 'Zero';
  else result += inWords(rupees);

  if (paise > 0) {
    result += ' and ' + inWords(paise) + ' Paise';
  }
  result += ' Only';
  return result;
}

// ── Helper: Loading state & double-click protection for buttons ──
if (typeof window.setButtonLoading !== "function") {
  window.setButtonLoading = function (btn, isLoading, loadingText = "Please wait...", originalHtml = null) {
    if (!btn) return;
    if (!document.getElementById("btnSpinStyle")) {
      const styleEl = document.createElement("style");
      styleEl.id = "btnSpinStyle";
      styleEl.textContent = `@keyframes btnSpin { to { transform: rotate(360deg); } }`;
      document.head.appendChild(styleEl);
    }

    if (isLoading) {
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = originalHtml || btn.innerHTML;
      }
      btn.disabled = true;
      btn.style.pointerEvents = "none";
      btn.style.opacity = "0.75";
      btn.innerHTML = `<span class="btn-spinner-inline" style="display:inline-block;width:13px;height:13px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:btnSpin 0.6s linear infinite;margin-right:6px;vertical-align:middle;"></span>${loadingText}`;
    } else {
      btn.disabled = false;
      btn.style.pointerEvents = "";
      btn.style.opacity = "";
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
      }
    }
  };
}
const setButtonLoading = window.setButtonLoading;

// ── Quick Modal: Add / Edit Customer ──
function openAddCustomerModal(onSuccess, customerObj = null) {
  const isEdit = !!customerObj;
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

  const curStatus = customerObj?.status || 'inquired';
  const curTerms = customerObj?.sales_terms || 'Immediate Cash';

  overlay.innerHTML = `
    <div class="modal-box" style="background:var(--bg-primary);border-radius:12px;max-width:560px;width:95%;padding:22px;border:1px solid var(--border);box-shadow:0 10px 30px rgba(0,0,0,0.25);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">
          ${isEdit ? '✏️ Edit Customer Profile' : '👤 Register New Customer'}
        </h3>
        <button class="btn btn-sm btn-outline closeCustModal">&times;</button>
      </div>

      <form id="quickCustForm">
        <div style="display:flex;flex-direction:column;gap:12px;">
          <div class="form-group">
            <label class="form-label" style="font-weight:600;">Customer Name *</label>
            <input type="text" id="qcName" class="form-input" required value="${esc(customerObj?.name || '')}" placeholder="e.g. B. Sattibabu">
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="form-group">
              <label class="form-label" style="font-weight:600;">Phone Number *</label>
              <input type="text" id="qcPhone" class="form-input" required value="${esc(customerObj?.phone || '')}" placeholder="6300633987">
            </div>
            <div class="form-group">
              <label class="form-label" style="font-weight:600;">Email Address</label>
              <input type="email" id="qcEmail" class="form-input" value="${esc(customerObj?.email || '')}" placeholder="customer@example.com">
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="form-group">
              <label class="form-label" style="font-weight:600;">Village / Address</label>
              <input type="text" id="qcAddress" class="form-input" value="${esc(customerObj?.address || '')}" placeholder="e.g. Mandapalli">
            </div>
            <div class="form-group">
              <label class="form-label" style="font-weight:600;">GSTIN (Optional)</label>
              <input type="text" id="qcGstin" class="form-input" value="${esc(customerObj?.gstin || '')}" placeholder="37AHMPN1933G1Z7">
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;background:var(--bg-card,#f8fafc);padding:12px;border-radius:8px;border:1px solid var(--border);">
            <div class="form-group">
              <label class="form-label" style="font-weight:600;color:var(--primary);">Sales Pipeline Status *</label>
              <select id="qcStatus" class="form-select">
                <option value="inquired" ${curStatus === 'inquired' ? 'selected' : ''}>🟡 Inquired / Lead</option>
                <option value="quotation_sent" ${curStatus === 'quotation_sent' ? 'selected' : ''}>🔵 Quotation Issued</option>
                <option value="negotiation" ${curStatus === 'negotiation' ? 'selected' : ''}>🟠 In Negotiation</option>
                <option value="converted" ${curStatus === 'converted' ? 'selected' : ''}>🟢 Active Buyer / Purchased</option>
                <option value="inactive" ${curStatus === 'inactive' ? 'selected' : ''}>⚪ Inactive / Closed</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" style="font-weight:600;color:var(--primary);">Sales / Credit Terms</label>
              <input type="text" id="qcSalesTerms" class="form-input" value="${esc(curTerms)}" placeholder="e.g. Credit 30 Days / Cash / Subsidy">
            </div>
          </div>
        </div>

        <div style="margin-top:20px;display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary closeCustModal">Cancel</button>
          <button type="submit" class="btn btn-primary" style="font-weight:700;">💾 ${isEdit ? 'Update Customer' : 'Save Customer'}</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeCustModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#quickCustForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = overlay.querySelector('button[type="submit"]');
    if (typeof setButtonLoading === 'function') setButtonLoading(submitBtn, true, isEdit ? "Updating..." : "Saving...");

    const compVal = (typeof selectedCompanyId !== 'undefined' && selectedCompanyId && selectedCompanyId !== "all" && !isNaN(parseInt(selectedCompanyId))) ? parseInt(selectedCompanyId) : 1;
    const payload = {
      id: customerObj?.id,
      company_id: customerObj?.company_id || compVal,
      name: overlay.querySelector("#qcName").value.trim(),
      phone: overlay.querySelector("#qcPhone").value.trim(),
      email: overlay.querySelector("#qcEmail").value.trim() || null,
      address: overlay.querySelector("#qcAddress").value.trim(),
      gstin: overlay.querySelector("#qcGstin").value.trim() || null,
      status: overlay.querySelector("#qcStatus").value || 'inquired',
      sales_terms: overlay.querySelector("#qcSalesTerms").value.trim() || 'Immediate Cash'
    };

    const action = isEdit ? "customer-update" : "customer-create";

    try {
      const res = await fetch(`${API_BASE}/employees?action=${action}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || (isEdit ? "Customer updated successfully!" : "Customer registered successfully!"), "success");
        overlay.remove();
        if (onSuccess) onSuccess(data.customer);
      } else {
        showToast(data.error || "Failed to save customer", "error");
        if (typeof setButtonLoading === 'function') setButtonLoading(submitBtn, false);
      }
    } catch (err) {
      showToast("Error saving customer: " + err.message, "error");
      if (typeof setButtonLoading === 'function') setButtonLoading(submitBtn, false);
    }
  });
}
window.openAddCustomerModal = openAddCustomerModal;

// ── Quick Modal: Add New Financer ──
function openAddFinancerModal(onSuccess) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:500px;width:100%;padding:24px;border:1px solid var(--border);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">🏢 Register New Financer</h3>
        <button class="btn btn-sm btn-outline closeFinModal">&times;</button>
      </div>

      <form id="quickFinForm">
        <div class="form-group">
          <label class="form-label">Financer / Bank Name *</label>
          <input type="text" id="qfName" class="form-input" required placeholder="e.g. Bajaj Finance / TVS Credit">
        </div>
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;">
          <div class="form-group">
            <label class="form-label">Financer Type</label>
            <select id="qfType" class="form-select">
              <option value="finance_company">Finance Company</option>
              <option value="bank">Nationalized / Private Bank</option>
              <option value="cooperative">Co-operative Bank</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Contact Phone</label>
            <input type="text" id="qfPhone" class="form-input" placeholder="9848123456">
          </div>
        </div>

        <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary closeFinModal">Cancel</button>
          <button type="submit" class="btn btn-primary">💾 Save Financer</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeFinModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#quickFinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = overlay.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, "Saving Financer...");

    const compVal = (selectedCompanyId && selectedCompanyId !== "all" && !isNaN(parseInt(selectedCompanyId))) ? parseInt(selectedCompanyId) : 1;
    const payload = {
      company_id: compVal,
      name: overlay.querySelector("#qfName").value.trim(),
      type: overlay.querySelector("#qfType").value,
      phone: overlay.querySelector("#qfPhone").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/employees?action=financer-create`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast("Financer registered successfully!", "success");
        overlay.remove();
        if (onSuccess) onSuccess(data.financer);
      } else {
        showToast(data.error || "Failed to create financer", "error");
        setButtonLoading(submitBtn, false);
      }
    } catch (err) {
      showToast("Error creating financer: " + err.message, "error");
      setButtonLoading(submitBtn, false);
    }
  });
}
window.openAddFinancerModal = openAddFinancerModal;

// ── Quick Modal: Add Custom Cart Item (Non-Inventory Item) ──
function openAddCustomCartItemModal(onSuccess) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:500px;width:100%;padding:24px;border:1px solid var(--border);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">✨ Add Custom / Non-Inventory Item</h3>
        <button class="btn btn-sm btn-outline closeCustomItemModal">&times;</button>
      </div>

      <form id="customCartItemForm">
        <div class="form-grid" style="grid-template-columns:1.4fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Item Name / Description *</label>
            <input type="text" id="ciName" class="form-input" required placeholder="e.g. Custom Labour / Special Machine Part">
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Model Name / Spec (Optional)</label>
            <input type="text" id="ciModel" class="form-input" placeholder="e.g. 5 Feet / Deluxe">
          </div>
        </div>
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">HSN / SAC Code</label>
            <input type="text" id="ciHsn" class="form-input" placeholder="e.g. 998711" value="998711">
          </div>
          <div class="form-group">
            <label class="form-label">Quantity *</label>
            <input type="number" id="ciQty" class="form-input" value="1" min="1" required>
          </div>
        </div>
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
          <div class="form-group">
            <label class="form-label">Rate per Unit (₹) *</label>
            <input type="number" step="0.01" id="ciRate" class="form-input" placeholder="0.00" required>
          </div>
          <div class="form-group">
            <label class="form-label">GST Rate (%) *</label>
            <select id="ciGst" class="form-select">
              <option value="18" selected>18% Standard</option>
              <option value="12">12% Reduced</option>
              <option value="5">5% Essential</option>
              <option value="28">28% Premium</option>
              <option value="0">0% Exempt</option>
            </select>
          </div>
        </div>

        <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary closeCustomItemModal">Cancel</button>
          <button type="submit" class="btn btn-primary">➕ Add to Billing Cart</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeCustomItemModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#customCartItemForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = overlay.querySelector("#ciName").value.trim();
    const model = overlay.querySelector("#ciModel")?.value.trim() || "";
    const hsn = overlay.querySelector("#ciHsn").value.trim() || '998711';
    const qty = parseInt(overlay.querySelector("#ciQty").value || 1, 10);
    const rate = parseFloat(overlay.querySelector("#ciRate").value || 0);
    const gstRate = parseFloat(overlay.querySelector("#ciGst").value || 18);

    if (!name || rate <= 0) {
      return showToast("Please enter valid item description and rate", "error");
    }

    const customItem = {
      product_id: null,
      name: name,
      model: model,
      hsn_code: hsn,
      selling_rate: rate,
      mrp: Math.round(rate * (1 + gstRate / 100) * 100) / 100,
      price_mode: 'selling_price',
      discount_percent: 0,
      rate: rate,
      purchase_rate: rate,
      purchase_rate_incl_tax: rate * (1 + gstRate / 100),
      transport_expenses: 0,
      gst_rate: gstRate,
      quantity: qty,
      serial_number: ""
    };

    overlay.remove();
    if (onSuccess) onSuccess(customItem);
  });
}
window.openAddCustomCartItemModal = openAddCustomCartItemModal;

// ── Quick Modal: Add Unrecognized Scanned Barcode Product ──
function openAddUnrecognizedBarcodeModal(scannedCode, onSuccess) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:520px;width:100%;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <div>
          <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">📷 Scanned Barcode / SKU Not Found</h3>
          <span style="font-size:12px;color:var(--primary);font-weight:600;">Barcode/SKU: <code style="background:var(--bg-secondary);padding:2px 6px;border-radius:4px;font-size:12px;">${esc(scannedCode)}</code></span>
        </div>
        <button class="btn btn-sm btn-outline closeBarcodeModal">&times;</button>
      </div>

      <form id="unrecognizedBarcodeForm">
        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label">Scanned Barcode / SKU *</label>
          <input type="text" id="bcCode" class="form-input" value="${esc(scannedCode)}" required style="font-weight:700;font-family:monospace;">
        </div>

        <div class="form-grid" style="grid-template-columns:1.4fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Product Name / Description *</label>
            <input type="text" id="bcName" class="form-input" required placeholder="e.g. Scanned Product Name">
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Model Name / Number</label>
            <input type="text" id="bcModel" class="form-input" placeholder="e.g. Model / Spec">
          </div>
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">Selling Rate (₹ ex. GST) *</label>
            <input type="number" step="0.01" id="bcRate" class="form-input" placeholder="0.00" required style="font-weight:700;color:var(--primary);">
          </div>
          <div class="form-group">
            <label class="form-label">GST Rate (%) *</label>
            <select id="bcGst" class="form-select">
              <option value="18" selected>18% Standard</option>
              <option value="12">12% Reduced</option>
              <option value="5">5% Essential</option>
              <option value="28">28% Premium</option>
              <option value="0">0% Exempt</option>
            </select>
          </div>
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="form-group">
            <label class="form-label">Purchase / Cost Price (₹)</label>
            <input type="number" step="0.01" id="bcPurRate" class="form-input" placeholder="0.00">
          </div>
          <div class="form-group">
            <label class="form-label">HSN / SAC Code</label>
            <input type="text" id="bcHsn" class="form-input" placeholder="e.g. 8432">
          </div>
        </div>

        <div class="form-group" style="background:var(--bg-secondary);padding:8px 12px;border-radius:6px;border:1px solid var(--border);margin-bottom:12px;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--text1);cursor:pointer;margin:0;">
            <input type="checkbox" id="bcSaveToInventory" checked style="accent-color:var(--primary);width:16px;height:16px;">
            Save this product to Inventory DB for future barcode scans
          </label>
        </div>

        <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary closeBarcodeModal">Cancel</button>
          <button type="submit" id="bcSubmitBtn" class="btn btn-primary" style="font-weight:700;">🛒 Add to Billing Cart</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  setTimeout(() => overlay.querySelector("#bcName")?.focus(), 100);

  overlay.querySelectorAll(".closeBarcodeModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#unrecognizedBarcodeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = overlay.querySelector("#bcCode").value.trim();
    const name = overlay.querySelector("#bcName").value.trim();
    const model = overlay.querySelector("#bcModel")?.value.trim() || null;
    const rate = parseFloat(overlay.querySelector("#bcRate").value || 0);
    const gstRate = parseFloat(overlay.querySelector("#bcGst").value || 18);
    const purRate = parseFloat(overlay.querySelector("#bcPurRate").value || 0);
    const hsn = overlay.querySelector("#bcHsn").value.trim() || '';
    const saveDb = overlay.querySelector("#bcSaveToInventory").checked;

    if (!name || rate <= 0) {
      return showToast("Please enter product name and a valid selling rate", "error");
    }

    let createdProdId = null;

    if (saveDb) {
      const btn = overlay.querySelector("#bcSubmitBtn");
      if (typeof setButtonLoading === "function") setButtonLoading(btn, true, "Saving product...");
      try {
        const compId = typeof selectedCompanyId !== "undefined" ? selectedCompanyId : "1";
        const userObj = (typeof getUser === "function" ? getUser() : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
        const activeCompId = (compId !== "all" && compId) ? parseInt(compId) : (userObj.company_id || 1);

        const res = await fetch(`${API_BASE}/inventory?action=add-product`, {
          method: "POST",
          headers: { ...authHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            company_id: activeCompId,
            name: name,
            model: model,
            sku: code,
            barcode: code,
            hsn_sac: hsn,
            selling_rate: rate,
            purchase_rate: purRate,
            gst_rate: gstRate,
            current_stock: 100,
            min_stock: 5,
            is_active: true
          })
        });
        const data = await res.json();
        if (data.success && data.product) {
          createdProdId = data.product.id;
          if (typeof productsList !== 'undefined' && Array.isArray(productsList)) {
            productsList.unshift(data.product);
            if (typeof populateProductSelect === 'function') populateProductSelect();
          }
          showToast(`Saved new product "${name}" to Inventory DB`, "success");
        }
      } catch (err) {
        console.warn("Failed to save scanned item to DB:", err);
      } finally {
        if (typeof setButtonLoading === "function") setButtonLoading(btn, false);
      }
    }

    const newItem = {
      product_id: createdProdId,
      name: name,
      model: model || "",
      hsn_code: hsn || code,
      selling_rate: rate,
      mrp: Math.round(rate * (1 + gstRate / 100) * 100) / 100,
      price_mode: 'selling_price',
      discount_percent: 0,
      rate: rate,
      purchase_rate: purRate > 0 ? purRate : rate,
      purchase_rate_incl_tax: (purRate > 0 ? purRate : rate) * (1 + gstRate / 100),
      transport_expenses: 0,
      gst_rate: gstRate,
      quantity: 1,
      serial_number: ""
    };

    overlay.remove();
    if (onSuccess) onSuccess(newItem);
  });
}
window.openAddUnrecognizedBarcodeModal = openAddUnrecognizedBarcodeModal;

// ── Helper: Print QUOTATION / PROFORMA INVOICE (No DB write, No payment taken) ──
function printQuotationVoucher(cart = [], partyDetails = {}, customTotals = null, existingWin = null) {
  let printWin = existingWin;
  if (!printWin || printWin.closed) {
    printWin = window.open('', '_blank', 'width=950,height=1050');
  }
  if (!printWin) return showToast("Please allow popups to generate quotation", "warning");

  let rawHyp = partyDetails.hypothecation || partyDetails.hypothication || '';
  if (!rawHyp) {
    if (partyDetails.payment_mode === 'finance') {
      rawHyp = partyDetails.financer_name || '';
    } else if (partyDetails.payment_mode === 'bank') {
      rawHyp = partyDetails.receiving_bank || '';
    }
  }
  const cleanHypText = rawHyp ? rawHyp.replace(/^hypoth[a-z]+:\s*/i, '').trim().toUpperCase() : '';

  const fallbackCompId = partyDetails.company_id || (selectedCompanyId && selectedCompanyId !== "all" ? parseInt(selectedCompanyId, 10) : null);
  const compMeta = window.resolveCompanyPrintMeta ? window.resolveCompanyPrintMeta(fallbackCompId, partyDetails) : null;
  const compList = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
  const matchedComp = compMeta?.matchedComp || compList.find(c => c.id == (fallbackCompId || 1)) || compList[0] || {};

  const compName = compMeta?.compName || matchedComp.name || 'MANASWINI ENTERPRISES';
  const fullAddrStr = compMeta?.fullAddrStr || matchedComp.address || matchedComp.full_address || 'Main Road, Ramachandrapuram';
  const compPhone = compMeta?.compPhone || matchedComp.phone || matchedComp.contact_no || '9848123456';
  const compEmail = compMeta?.compEmail || matchedComp.email || matchedComp.contact_email || '—';
  const compGstin = compMeta?.compGstin || matchedComp.gstin || '37AAAAA0000A1Z5';
  const compState = compMeta?.compState || (matchedComp.state ? `${matchedComp.state}${matchedComp.state_code ? `, Code: ${matchedComp.state_code}` : ''}` : 'Andhra Pradesh, Code: 37');
  const compHsn = compMeta?.compHsn || matchedComp.hsn_code || '84328020';
  const websiteUrl = compMeta?.websiteUrl || matchedComp.website || 'https://manageetha.in';

  const bankName = compMeta?.bankName || matchedComp.bank_name || 'STATE BANK OF INDIA';
  const bankAcName = compMeta?.bankAcName || matchedComp.account_name || matchedComp.account_holder_name || compName;
  const bankAcNo = compMeta?.bankAcNo || matchedComp.bank_account || matchedComp.account_number || matchedComp.ac_no || '42262088984';
  const bankIfsc = compMeta?.bankIfsc || matchedComp.bank_ifsc || matchedComp.ifsc_code || matchedComp.ifsc || 'SBIN000907';
  const bankBranch = compMeta?.bankBranch || matchedComp.bank_branch || matchedComp.branch_name || matchedComp.branch || 'RAMACHANDRAPURAM';
  const bankUpi = compMeta?.bankUpi || '';

  const supplyStateRaw = (partyDetails.supply_state || matchedComp.state || 'Andhra Pradesh').trim();
  const homeStateLower = String(compMeta?.state || matchedComp.state || 'Andhra Pradesh').trim().toLowerCase();
  const supplyStateLower = supplyStateRaw.toLowerCase();
  const isInterState = partyDetails.is_inter_state !== undefined
    ? Boolean(partyDetails.is_inter_state)
    : Boolean(supplyStateLower && homeStateLower && supplyStateLower !== 'same state' && !supplyStateLower.includes('intra') && homeStateLower !== 'same state' && !supplyStateLower.includes(homeStateLower));

  const quoteNo = `QTN-${Date.now().toString().slice(-6)}`;
  const quoteDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const activeCart = (customTotals && customTotals.adjustedCart) ? customTotals.adjustedCart : cart;
  const hasDiscount = activeCart.some(it => parseFloat(it.discount !== undefined ? it.discount : (it.discount_percent || 0)) > 0);

  let totalTaxable = 0;
  let totalGst = 0;
  const hsnMap = {};

  const itemRowsHtml = activeCart.map((it, idx) => {
    const qty = parseInt(it.quantity || 1, 10) || 1;
    const gstRate = parseFloat(it.gst_rate || 18);
    const rate = parseFloat(it.rate || 0);
    const lineTaxable = it.taxable_value !== undefined ? parseFloat(it.taxable_value) : (rate * qty);
    const lineGst = it.gst_amount !== undefined ? parseFloat(it.gst_amount) : ((lineTaxable * gstRate) / 100);
    const lineTotal = it.total !== undefined ? parseFloat(it.total) : (lineTaxable + lineGst);
    const rateExcl = qty > 0 ? (lineTaxable / qty) : rate;
    const rateIncl = qty > 0 ? (lineTotal / qty) : (rate * (1 + gstRate / 100));

    totalTaxable += lineTaxable;
    totalGst += lineGst;

    const prod = (typeof productsList !== 'undefined' && Array.isArray(productsList)) ? productsList.find(p => p.id == it.product_id) : null;
    const modelStr = it.model || it.model_name || (prod && prod.model) || '';
    const discPct = parseFloat(it.discount !== undefined ? it.discount : (it.discount_percent || 0));
    const hsnCode = it.hsn_code || it.hsn_sac || (prod && (prod.hsn_sac || prod.hsn_code)) || compHsn || '84328020';

    if (!hsnMap[hsnCode]) {
      hsnMap[hsnCode] = { code: hsnCode, gstRate, taxable: 0, cgstAmt: 0, sgstAmt: 0, igstAmt: 0, totalTax: 0 };
    }
    hsnMap[hsnCode].taxable += lineTaxable;
    if (isInterState) {
      hsnMap[hsnCode].igstAmt += lineGst;
    } else {
      hsnMap[hsnCode].cgstAmt += lineGst / 2;
      hsnMap[hsnCode].sgstAmt += lineGst / 2;
    }
    hsnMap[hsnCode].totalTax += lineGst;

    let pricingBadge = "";
    if (discPct > 0) {
      pricingBadge += ` <span style="font-size:9.5px;background:#dcfce7;color:#166534;padding:1px 5px;border-radius:3px;font-weight:700;">${discPct}% OFF</span>`;
    }

    const rawSn = it.serial_number ? String(it.serial_number).trim() : '';
    const hasSn = rawSn && rawSn !== '—' && rawSn.toUpperCase() !== 'NA' && rawSn.toUpperCase() !== 'N/A';

    return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td>
          <div style="font-weight:bold;font-size:11.5px;">
            ${esc(it.name)}${modelStr ? ` <span style="font-weight:700;color:#1e40af;">[Model: ${esc(modelStr)}]</span>` : ''}${pricingBadge}
          </div>
          ${hasSn ? `<div style="font-size:9.5px;color:#0369a1;margin-top:1px;font-weight:bold;">⚙️ Chassis / Serial No: <span style="font-family:monospace;background:#f1f5f9;padding:0 3px;border-radius:2px;">${esc(rawSn)}</span></div>` : ''}
        </td>
        <td style="text-align:center;">${esc(hsnCode)}</td>
        <td style="text-align:center;font-weight:bold;">${qty} NOS</td>
        <td style="text-align:center;font-weight:bold;">${gstRate}%</td>
        <td style="text-align:right;">₹${rateExcl.toFixed(2)}</td>
        <td style="text-align:right;">₹${rateIncl.toFixed(2)}</td>
        ${hasDiscount ? `<td style="text-align:center;">${discPct > 0 ? (discPct + '%') : '—'}</td>` : ''}
        <td style="text-align:right;">₹${lineTaxable.toFixed(2)}</td>
        <td style="text-align:right;font-weight:bold;">₹${lineTotal.toFixed(2)}</td>
      </tr>
    `;
  }).join("");

  if (customTotals) {
    if (customTotals.taxableTotal !== undefined) totalTaxable = parseFloat(customTotals.taxableTotal) || 0;
    if (customTotals.gstTotal !== undefined) totalGst = parseFloat(customTotals.gstTotal) || 0;
  }
  const grandTotal = customTotals && customTotals.grandTotal !== undefined
    ? (parseFloat(customTotals.grandTotal) || 0)
    : (totalTaxable + totalGst);

  const discountAmt = parseFloat(partyDetails.discount_amount || customTotals?.discountAmount || 0);
  const discType = partyDetails.discount_type || customTotals?.discountType || 'flat';
  const discVal = parseFloat(partyDetails.discount_value || customTotals?.discountValue || 0);
  const roundOffDelta = parseFloat(customTotals?.roundOffDelta || 0);

  const totalQty = activeCart.reduce((a, b) => a + (parseInt(b.quantity, 10) || 1), 0);
  const grandWords = numberToWordsINR(grandTotal);
  const taxWords = numberToWordsINR(totalGst);

  const hsnRowsHtml = Object.values(hsnMap).map(h => {
    if (isInterState) {
      return `
        <tr>
          <td>${esc(h.code)}</td>
          <td style="text-align:right;">₹${h.taxable.toFixed(2)}</td>
          <td style="text-align:center;">${h.gstRate.toFixed(2)}%</td>
          <td style="text-align:right;">₹${h.igstAmt.toFixed(2)}</td>
          <td style="text-align:right;font-weight:bold;">₹${h.totalTax.toFixed(2)}</td>
        </tr>
      `;
    }
    return `
      <tr>
        <td>${esc(h.code)}</td>
        <td style="text-align:right;">₹${h.taxable.toFixed(2)}</td>
        <td style="text-align:center;">${(h.gstRate / 2).toFixed(2)}%</td>
        <td style="text-align:right;">₹${h.cgstAmt.toFixed(2)}</td>
        <td style="text-align:center;">${(h.gstRate / 2).toFixed(2)}%</td>
        <td style="text-align:right;">₹${h.sgstAmt.toFixed(2)}</td>
        <td style="text-align:right;font-weight:bold;">₹${h.totalTax.toFixed(2)}</td>
      </tr>
    `;
  }).join("");

  const payModeRaw = String(partyDetails.payment_mode || 'cash').toLowerCase();
  const payModeDisplay = payModeRaw === 'finance' ? 'Finance (Bajaj / TVS)'
    : payModeRaw === 'bank' ? 'Bank Transfer'
    : payModeRaw === 'upi' ? 'UPI'
    : payModeRaw === 'credit' ? 'Credit'
    : payModeRaw === 'split' ? 'Split / Multi-Mode'
    : 'Cash';

  const termsText = (partyDetails.terms_conditions || '').trim() ||
    `1. All goods supplied in good working condition.\n2. Payment terms as agreed upon under ${payModeRaw.toUpperCase()}.\n3. Quotation valid for 30 days from date of issue.\n4. Warranty as per manufacturer norms.`;

  const qrSvg = window.generateQRCodeSVG ? window.generateQRCodeSVG(websiteUrl, 64) : '';
  const totalCols = hasDiscount ? 10 : 9;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>QUOTATION / PROFORMA INVOICE #${quoteNo}</title>
      <style>
        @page { size: A4 portrait; margin: 7mm; }
        * { box-sizing: border-box; }
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 10px; color: #111; background: #fff; font-size: 11px; line-height: 1.3; }
        .quote-box { border: 1.5px solid #1e40af; max-width: 820px; margin: 0 auto; background: #fff; }
        .quote-top-bar { display: flex; justify-content: space-between; align-items: center; background: #eff6ff; border-bottom: 1.5px solid #1e40af; padding: 4px 10px; }
        .quote-title { font-size: 15px; font-weight: 800; color: #1e40af; text-transform: uppercase; letter-spacing: 0.8px; }
        .quote-header { border-bottom: 1.5px solid #1e40af; padding: 8px 12px; text-align: center; }
        .comp-title { font-size: 18px; font-weight: 900; color: #1e3a8a; margin: 0 0 2px 0; text-transform: uppercase; }
        .grid-2 { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1.5px solid #1e40af; }
        .grid-box { padding: 7px 10px; font-size: 10.5px; line-height: 1.4; }
        .grid-box:first-child { border-right: 1px solid #cbd5e1; }
        table.items-table { width: 100%; border-collapse: collapse; }
        table.items-table th { background: #eff6ff; color: #1e40af; font-weight: 700; border-bottom: 1px solid #1e40af; border-right: 1px solid #cbd5e1; padding: 5px 5px; font-size: 10px; text-transform: uppercase; }
        table.items-table th:last-child, table.items-table td:last-child { border-right: none; }
        table.items-table td { border-bottom: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: top; font-size: 10.5px; }
        table.hsn-table { width: 100%; border-collapse: collapse; border-top: 1px solid #1e40af; border-bottom: 1px solid #1e40af; font-size: 10px; }
        table.hsn-table th { background: #f8fafc; color: #1e3a8a; border: 1px solid #cbd5e1; padding: 3px 5px; font-weight: 700; }
        table.hsn-table td { border: 1px solid #cbd5e1; padding: 3px 5px; }
        .bottom-grid { display: grid; grid-template-columns: 1.2fr 1fr; border-bottom: 1.5px solid #1e40af; }
        .bottom-box { padding: 7px 9px; }
        .bottom-box:first-child { border-right: 1px solid #1e40af; }
        @media print {
          .no-print { display: none !important; }
          body { padding: 0; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:10px;text-align:right;">
        <button onclick="window.print()" style="background:#1e40af;color:#fff;border:none;padding:9px 18px;border-radius:6px;font-weight:bold;cursor:pointer;">🖨️ Print Quotation / Estimate</button>
      </div>

      <div class="quote-box">
        <div class="quote-top-bar">
          <span style="font-weight:700;font-size:10.5px;color:#1e40af;">OFFICIAL PRICE ESTIMATE</span>
          <div class="quote-title">QUOTATION / PROFORMA INVOICE</div>
          <span style="font-weight:700;font-size:10.5px;">Dated: ${quoteDate}</span>
        </div>

        <div class="quote-header">
          ${window.renderPrintCompanyBlock({ ...matchedComp, ...partyDetails }, `
            <div class="comp-title">${esc(compName)}</div>
            <div style="font-size:10.5px;color:#334155;">${esc(fullAddrStr)}</div>
            <div style="font-size:10.5px;color:#1e293b;margin-top:2px;">
              GSTIN/UIN: <b>${esc(compGstin)}</b> | State: <b>${esc(compState)}</b> | Ph: <b>${esc(compPhone)}</b>${compEmail && compEmail !== '—' ? ` | E-Mail: <b>${esc(compEmail)}</b>` : ''}
            </div>
          `, { centered: true, size: 54 })}
        </div>

        <div class="grid-2">
          <div class="grid-box">
            <div style="font-weight:700;color:#1e40af;margin-bottom:3px;text-decoration:underline;">QUOTATION ISSUED TO (BUYER / CONSIGNEE):</div>
            <div style="font-weight:bold;font-size:11.5px;">${esc(partyDetails.customer_name || 'Customer')}</div>
            ${partyDetails.father_name ? `<div>Father Name: <b>${esc(partyDetails.father_name)}</b></div>` : ''}
            ${(partyDetails.village || partyDetails.mandal) ? `<div>Address: ${esc(partyDetails.village || '')}${partyDetails.mandal ? `, ${esc(partyDetails.mandal)}` : ''}</div>` : ''}
            <div>Phone: <b>${esc(partyDetails.cell_phone || '—')}</b></div>
            ${partyDetails.customer_gstin ? `<div>GSTIN / UIN: <b style="color:#15803d;">${esc(partyDetails.customer_gstin)}</b></div>` : ''}
            <div>Place / State of Supply: <b>${esc(supplyStateRaw)}</b></div>
          </div>
          <div class="grid-box">
            <div style="font-weight:700;color:#1e40af;margin-bottom:3px;text-decoration:underline;">QUOTATION REFERENCE:</div>
            <div>Quotation #: <b style="color:#1e40af;font-size:12px;">${quoteNo}</b></div>
            <div>Issued Date: <b>${quoteDate}</b></div>
            <div>Validity: <b>30 Days from date of issue</b></div>
            <div>Supply Type: <b>${esc(partyDetails.supply_type || 'Direct Sale')}</b></div>
            <div>Payment Mode: <b>${esc(payModeDisplay)}</b></div>
            ${partyDetails.lead_generated_by ? `<div>Lead Generated By: <b>${esc(partyDetails.lead_generated_by)}</b></div>` : ''}
          </div>
        </div>

        ${cleanHypText ? `
          <div style="border-bottom:1.5px solid #1e40af;padding:5px 10px;font-weight:bold;font-size:11.5px;text-transform:uppercase;letter-spacing:0.4px;color:#000;background:#fffbeb;">
            HYPOTHECATION: ${esc(cleanHypText)}
          </div>
        ` : ''}

        <table class="items-table">
          <thead>
            <tr>
              <th style="width:30px;">S.No.</th>
              <th>Product / Description</th>
              <th style="width:68px;">HSN/SAC</th>
              <th style="width:52px;">Qty</th>
              <th style="width:45px;">GST %</th>
              <th style="width:74px;">Rate (Excl)</th>
              <th style="width:74px;">Rate (Incl Tax)</th>
              ${hasDiscount ? `<th style="width:45px;">Disc %</th>` : ''}
              <th style="width:82px;">Taxable Val</th>
              <th style="width:88px;">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHtml}
            ${discountAmt > 0 ? `
              <tr style="background:#fffbeb;font-weight:700;color:#b45309;">
                <td colspan="${totalCols - 1}" style="text-align:right;">🏷️ Overall Discount ${discType === 'percent' && discVal > 0 ? `(${discVal}%)` : ''}:</td>
                <td style="text-align:right;">-₹${discountAmt.toFixed(2)}</td>
              </tr>
            ` : ''}
            ${Math.abs(roundOffDelta) > 0.001 ? `
              <tr style="background:#f8fafc;font-weight:600;color:#475569;">
                <td colspan="${totalCols - 1}" style="text-align:right;">Round Off:</td>
                <td style="text-align:right;">${roundOffDelta >= 0 ? '+' : '-'}₹${Math.abs(roundOffDelta).toFixed(2)}</td>
              </tr>
            ` : ''}
            <tr style="font-weight:bold;background:#eff6ff;">
              <td colspan="3" style="text-align:right;">TOTAL:</td>
              <td style="text-align:center;">${totalQty} NOS</td>
              <td colspan="${hasDiscount ? 4 : 3}" style="text-align:right;">GST Total: ₹${totalGst.toFixed(2)}</td>
              <td style="text-align:right;">₹${totalTaxable.toFixed(2)}</td>
              <td style="text-align:right;color:#1e40af;font-size:12px;">₹${grandTotal.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <div style="padding:5px 10px;border-bottom:1px solid #cbd5e1;font-size:10.5px;background:#f8fafc;">
          <b>Amount Chargeable (in Words):</b> ${esc(grandWords)}
        </div>

        <table class="hsn-table">
          <thead>
            ${isInterState ? `
              <tr>
                <th rowspan="2">HSN/SAC</th>
                <th rowspan="2">Taxable Value</th>
                <th colspan="2">IGST</th>
                <th rowspan="2">Total Tax Amount</th>
              </tr>
              <tr>
                <th>Rate</th><th>Amount</th>
              </tr>
            ` : `
              <tr>
                <th rowspan="2">HSN/SAC</th>
                <th rowspan="2">Taxable Value</th>
                <th colspan="2">CGST</th>
                <th colspan="2">SGST / UTGST</th>
                <th rowspan="2">Total Tax Amount</th>
              </tr>
              <tr>
                <th>Rate</th><th>Amount</th>
                <th>Rate</th><th>Amount</th>
              </tr>
            `}
          </thead>
          <tbody>
            ${hsnRowsHtml}
            ${isInterState ? `
              <tr style="font-weight:bold;background:#f8fafc;">
                <td>Total</td>
                <td style="text-align:right;">₹${totalTaxable.toFixed(2)}</td>
                <td></td><td style="text-align:right;">₹${totalGst.toFixed(2)}</td>
                <td style="text-align:right;">₹${totalGst.toFixed(2)}</td>
              </tr>
            ` : `
              <tr style="font-weight:bold;background:#f8fafc;">
                <td>Total</td>
                <td style="text-align:right;">₹${totalTaxable.toFixed(2)}</td>
                <td></td><td style="text-align:right;">₹${(totalGst / 2).toFixed(2)}</td>
                <td></td><td style="text-align:right;">₹${(totalGst / 2).toFixed(2)}</td>
                <td style="text-align:right;">₹${totalGst.toFixed(2)}</td>
              </tr>
            `}
          </tbody>
        </table>

        <div style="padding:5px 10px;border-bottom:1px solid #cbd5e1;font-size:10px;background:#ffffff;">
          <b>Tax Amount (in Words):</b> ${esc(taxWords)}
        </div>

        <div style="background:#eff6ff;border-bottom:1.5px solid #1e40af;padding:6px 10px;font-size:10.5px;color:#1e40af;">
          📌 <strong>NOTE:</strong> This is an official price quotation / estimate for inquiry purposes. No advance payment or payment has been taken from the customer. This Quotation and Prices are valid for 30 days.
        </div>

        <!-- BANK DETAILS, OFFICIAL WEBSITE QR CODE & SIGNATURES (MATCHING INVOICE) -->
        <div class="bottom-grid">
          <div class="bottom-box">
            <div style="font-weight:bold;margin-bottom:3px;color:#15803d;font-size:10.5px;">Company's Bank Details : ${esc(bankName)}</div>
            <div style="font-size:10px;line-height:1.35;">
              <div>A/c Holder's Name : <b>${esc(bankAcName)}</b></div>
              <div>Bank Name : <b>${esc(bankName)}${bankAcNo ? ` (A/c ${esc(bankAcNo)})` : ''}</b></div>
              <div>A/c No. : <b>${esc(bankAcNo)}</b> | IFS Code : <b>${esc(bankIfsc)}</b></div>
              <div>Branch : <b>${esc(bankBranch)}</b>${bankUpi ? ` | UPI ID : <b>${esc(bankUpi)}</b>` : ''}</div>
            </div>

            <div style="margin-top:6px;font-weight:bold;text-decoration:underline;font-size:10px;">Terms &amp; Conditions:</div>
            <div style="white-space:pre-line;font-size:9px;color:#334155;margin-top:2px;line-height:1.3;">${esc(termsText)}</div>
          </div>

          <div class="bottom-box" style="display:flex;flex-direction:column;justify-content:space-between;">
            <div style="padding:5px 8px;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <div>
                ${qrSvg}
              </div>
              <div>
                <div style="font-weight:bold;font-size:10px;color:#15803d;margin-bottom:2px;">🌐 Official Company Website</div>
                <div style="font-size:9px;color:#475569;">Scan QR code with smartphone:</div>
                <div style="font-size:9.5px;font-weight:bold;color:#0284c7;margin-top:2px;word-break:break-all;">${esc(websiteUrl)}</div>
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:auto;padding-top:6px;">
              <div style="text-align:center;min-width:110px;">
                <div style="height:26px;"></div>
                <div style="border-top:1px solid #000;padding-top:3px;font-weight:bold;font-size:10px;">Customer Signature</div>
              </div>

              <div style="text-align:right;min-width:130px;">
                <div style="font-size:10px;margin-bottom:1px;">for <b>${esc(compName)}</b></div>
                <div style="height:24px;"></div>
                <div style="border-top:1px solid #000;padding-top:3px;font-weight:bold;font-size:10px;">Authorised Signatory</div>
              </div>
            </div>
          </div>
        </div>

        <div style="text-align:center;font-size:9.5px;padding:4px;font-style:italic;color:#334155;background:#f8fafc;">
          This is a Computer Generated Quotation / Proforma Invoice
        </div>
      </div>
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
}
window.printQuotationVoucher = printQuotationVoucher;

// ── Helper: Render Product Chassis / Serial Number Input Section (Shared for DC & Invoice) ──
function renderItemSerialsSectionHtml(saleItems, sourceName) {
  if (!saleItems || saleItems.length === 0) {
    return `<div style="font-size:12px;color:var(--text3);padding:10px 0;text-align:center;">No items recorded for this order.</div>`;
  }

  return saleItems.map(itm => {
    const itName = itm.description || itm.product_name || 'Product';
    const itModel = (itm.model || itm.model_name) ? ` [Model: ${itm.model || itm.model_name}]` : '';
    const itQty = parseInt(itm.quantity, 10) || 1;
    const itRate = parseFloat(itm.rate || itm.dc_rate || 0);
    const isMandatory = (itRate > 10000 || itm.serial_tracking === true);

    const rawSn = itm.serial_number ? String(itm.serial_number).trim() : '';
    const hasExisting = Boolean(rawSn && rawSn !== '—' && rawSn.toUpperCase() !== 'NA' && rawSn.toUpperCase() !== 'N/A');
    const existingSerials = rawSn ? rawSn.split(',').map(s => s.trim()) : [];

    let serialInputsBlock = "";
    if (itQty > 1 && itQty <= 10) {
      serialInputsBlock = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:8px;margin-top:6px;">
          ${Array.from({ length: itQty }).map((_, unitIdx) => {
            const unitVal = existingSerials[unitIdx] || '';
            return `
              <div>
                <label style="font-size:11px;font-weight:700;color:var(--text2);display:block;margin-bottom:2px;">
                  Unit ${unitIdx + 1} S/N ${isMandatory ? '<span style="color:var(--danger);">*</span>' : ''}
                </label>
                <input type="text" 
                       class="form-input ser-unit-input" 
                       data-itemid="${itm.id}" 
                       data-unit="${unitIdx + 1}"
                       data-itemname="${esc(itName)}"
                       data-mandatory="${isMandatory ? 'true' : 'false'}"
                       value="${esc(unitVal)}" 
                       placeholder="Unit ${unitIdx + 1} Serial / Chassis No" 
                       style="font-family:monospace;font-weight:700;text-transform:uppercase;font-size:12px;width:100%;${hasExisting ? 'background:var(--bg-primary);color:#0369a1;cursor:default;' : ''}" 
                       ${hasExisting ? 'readonly' : (isMandatory ? 'required' : '')}>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (itQty > 10) {
      serialInputsBlock = `
        <input type="text" 
               class="form-input ser-item-input" 
               data-itemid="${itm.id}" 
               data-itemname="${esc(itName)}"
               data-mandatory="${isMandatory ? 'true' : 'false'}"
               value="${esc(rawSn)}" 
               placeholder="Enter comma-separated Serial Numbers (e.g. SN-01, SN-02, ...)" 
               style="font-family:monospace;font-weight:700;text-transform:uppercase;font-size:12.5px;width:100%;margin-top:4px;${hasExisting ? 'background:var(--bg-primary);color:#0369a1;cursor:default;' : ''}" 
               ${hasExisting ? 'readonly' : (isMandatory ? 'required' : '')}>
      `;
    } else {
      serialInputsBlock = `
        <input type="text" 
               class="form-input ser-item-input" 
               data-itemid="${itm.id}" 
               data-itemname="${esc(itName)}"
               data-mandatory="${isMandatory ? 'true' : 'false'}"
               value="${esc(rawSn)}" 
               placeholder="Enter Chassis / Machine Serial No (e.g. MC-2026-9876)" 
               style="font-family:monospace;font-weight:700;text-transform:uppercase;font-size:12.5px;width:100%;margin-top:4px;${hasExisting ? 'background:var(--bg-primary);color:#0369a1;cursor:default;' : ''}" 
               ${hasExisting ? 'readonly' : (isMandatory ? 'required' : '')}>
      `;
    }

    let statusBadge = "";
    if (hasExisting) {
      statusBadge = `<span class="badge badge-success" style="font-weight:700;font-size:10.5px;">✅ Saved (${esc(sourceName)}) — Read Only</span>`;
    } else if (isMandatory) {
      statusBadge = `<span class="badge badge-danger" style="font-weight:700;font-size:10.5px;">* Mandatory Serial No</span>`;
    } else {
      statusBadge = `<span class="badge" style="background:var(--border);color:var(--text3);font-size:10.5px;">Optional</span>`;
    }

    return `
      <div style="background:var(--bg-secondary);padding:12px;border-radius:8px;border:1px solid ${hasExisting ? '#10b981' : (isMandatory ? 'var(--primary)' : 'var(--border)')};margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;margin-bottom:4px;">
          <div>
            <strong style="font-size:12.5px;color:var(--text1);">${esc(itName)}${esc(itModel)}</strong>
            <span style="font-size:11px;color:var(--text3);margin-left:6px;">(Qty: ${itQty} | Rate: ${formatCurrency(itRate)})</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            ${statusBadge}
            ${hasExisting ? `<button type="button" class="btn btn-sm btn-outline btn-unlock-serial" data-itemid="${itm.id}" style="padding:1px 6px;font-size:10.5px;line-height:1.2;" title="Click to unlock and edit serial numbers">✏️ Edit</button>` : ''}
          </div>
        </div>
        ${serialInputsBlock}
      </div>
    `;
  }).join('');
}

// ── Helper: Attach Unlock Edit Listeners ──
function attachUnlockSerialListeners(container) {
  container.querySelectorAll(".btn-unlock-serial").forEach(btn => {
    btn.addEventListener("click", () => {
      const itmId = btn.dataset.itemid;
      const inputs = container.querySelectorAll(`input[data-itemid="${itmId}"]`);
      inputs.forEach(inp => {
        inp.removeAttribute("readonly");
        inp.style.background = "var(--bg-primary)";
        inp.style.borderColor = "var(--primary)";
        inp.style.cursor = "text";
      });
      if (inputs[0]) inputs[0].focus();
      btn.style.display = "none";
    });
  });
}

// ── Helper: Validate and Collect Serial Numbers (Shared for DC & Invoice) ──
function validateAndCollectItemSerials(container, saleItems, actionName) {
  const itemSerials = [];
  for (const itm of saleItems) {
    const itName = itm.description || itm.product_name || 'Product';
    const itQty = parseInt(itm.quantity, 10) || 1;
    const itRate = parseFloat(itm.rate || itm.dc_rate || 0);
    const isMandatory = (itRate > 10000 || itm.serial_tracking === true);

    let finalSerialStr = "";
    if (itQty > 1 && itQty <= 10) {
      const unitInputs = container.querySelectorAll(`.ser-unit-input[data-itemid="${itm.id}"]`);
      const unitVals = [];
      for (let u = 0; u < unitInputs.length; u++) {
        const uInp = unitInputs[u];
        const uVal = uInp.value.trim();
        if (isMandatory && !uVal) {
          uInp.focus();
          uInp.style.borderColor = "var(--danger)";
          showToast(`Please enter Serial / Chassis Number for "${itName}" (Unit ${u + 1})! Serial number is mandatory to raise ${actionName}.`, "error");
          return null;
        }
        if (uVal) unitVals.push(uVal);
      }
      finalSerialStr = unitVals.join(", ");
    } else {
      const sInp = container.querySelector(`.ser-item-input[data-itemid="${itm.id}"]`);
      const sVal = sInp ? sInp.value.trim() : "";
      if (isMandatory && !sVal) {
        if (sInp) {
          sInp.focus();
          sInp.style.borderColor = "var(--danger)";
        }
        showToast(`Please enter Serial / Chassis Number for "${itName}"! Serial number is mandatory to raise ${actionName}.`, "error");
        return null;
      }
      finalSerialStr = sVal;
    }

    itemSerials.push({
      id: itm.id,
      serial_number: finalSerialStr
    });
  }
  return itemSerials;
}

// ── Shared Helper: Fetch Live Invoice Number Preview by Company, Party Type & Billing Type ──
async function fetchInvoiceNumberPreview({ companyId, partyType = 'customer', billingType = 'Direct Sale', date = '', isCustom = false, customType = '', seriesKey = '' }) {
  try {
    const params = new URLSearchParams({
      action: 'preview-next-invoice-number',
      company_id: String(companyId || 1),
      party_type: partyType || 'customer',
      billing_type: billingType || 'Direct Sale',
      date: date || new Date().toISOString().split('T')[0]
    });
    if (isCustom) params.set('is_custom', 'true');
    if (customType) params.set('custom_type', customType);
    if (seriesKey) params.set('series_key', seriesKey);

    const res = await fetch(`${API_BASE}/sales?${params.toString()}`, { headers: authHeaders() });
    return await res.json();
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// ── Helper Modal: Raise Tax Invoice ──
async function openRaiseInvoiceModal(sale, onSuccess) {
  let saleDetails = sale;
  let saleItems = [];
  try {
    const res = await fetch(`${API_BASE}/sales?action=get-details&id=${sale.id}`, { headers: authHeaders() });
    const data = await res.json();
    if (data.success) {
      if (data.sale) saleDetails = { ...sale, ...data.sale };
      if (data.items) saleItems = data.items;
    }
  } catch (e) {
    console.error("Failed to load details for invoice modal:", e);
  }

  const userObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = Boolean(userObj && (userObj.role === "superadmin" || userObj.username === "superadmin"));

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";

  const currPartyType = saleDetails.party_type || sale.party_type || 'customer';
  const currSupplyType = saleDetails.supply_type || sale.supply_type || 'Direct Sale';
  const supplyStr = (currSupplyType || '').toLowerCase();
  const isSubsidy = supplyStr.includes('sub') || supplyStr.includes('dept') || supplyStr.includes('scheme');
  const currGrand = parseFloat(saleDetails.grand_total || sale.grand_total || sale.total_amount || 0);

  const itemsSerialHtml = renderItemSerialsSectionHtml(saleItems, "Delivery Challan");

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:660px;width:100%;max-height:92vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">🧾 Raise Tax Invoice — ${sale.challan_number ? `DC #${sale.challan_number}` : `Order #${sale.id}`}</h3>
        <button class="btn btn-sm btn-outline closeRaiseModal">&times;</button>
      </div>

      <div style="background:var(--bg-secondary);padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;font-size:12px;">
        <div><strong>Customer:</strong> ${esc(saleDetails.customer_name || sale.customer_name || 'Counter Customer')} (${esc(saleDetails.cell_phone || sale.cell_phone || 'No phone')})</div>
        <div><strong>Order / DC Date:</strong> ${formatDate(saleDetails.sale_date || sale.sale_date)}</div>
        <div><strong>Grand Total:</strong> <strong style="color:var(--primary);">${formatCurrency(currGrand)}</strong>${parseFloat(saleDetails.discount_amount || 0) > 0 ? ` <span style="font-size:11px;color:var(--warning);font-weight:700;">(-${formatCurrency(saleDetails.discount_amount)} disc)</span>` : ''}</div>
        ${sale.challan_number ? `<div><strong>Delivery Challan #:</strong> <span class="badge badge-purple">${esc(sale.challan_number)}</span></div>` : ''}
      </div>

      <form id="raiseInvoiceForm">
        <!-- Billing Series & Party Customization -->
        <div style="background:linear-gradient(135deg,rgba(99,102,241,0.08),rgba(16,185,129,0.06));border:1.5px solid rgba(99,102,241,0.3);padding:12px 14px;border-radius:10px;margin-bottom:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <span style="font-size:12px;font-weight:700;color:var(--primary);">🧾 Invoice Series &amp; Next Number Preview:</span>
            <span id="raiseInvPreviewBadge" style="font-family:'Fira Code',Courier,monospace;font-size:14px;font-weight:800;color:#4f46e5;background:var(--bg-primary);padding:4px 12px;border-radius:6px;border:1px solid rgba(99,102,241,0.4);">Loading...</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:${isSuper ? '8px' : '0'};">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:700;">Party Type</label>
              <select id="raiseInvPartyType" class="form-select" style="font-size:12.5px;font-weight:600;">
                <option value="customer" ${currPartyType === 'customer' ? 'selected' : ''}>👤 Registered / Walk-in Customer</option>
                <option value="counter" ${currPartyType === 'counter' ? 'selected' : ''}>⚡ Counter Customer (Quick Bill)</option>
                <option value="dealer" ${currPartyType === 'dealer' ? 'selected' : ''}>🏢 Registered Dealer</option>
                <option value="supplier" ${currPartyType === 'supplier' ? 'selected' : ''}>🏭 Registered Supplier</option>
              </select>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:700;">Billing / Supply Type</label>
              <select id="raiseInvSupplyType" class="form-select" style="font-size:12.5px;font-weight:600;">
                <option value="Direct Sale" ${currSupplyType === 'Direct Sale' ? 'selected' : ''}>Direct Sale</option>
                <option value="Dealer Sale" ${currSupplyType === 'Dealer Sale' ? 'selected' : ''}>Dealer Sale</option>
                <option value="Sub Dealer" ${currSupplyType === 'Sub Dealer' ? 'selected' : ''}>Sub Dealer</option>
                <option value="Department Subsidy Scheme" ${currSupplyType === 'Department Subsidy Scheme' ? 'selected' : ''}>Department Subsidy Scheme</option>
              </select>
            </div>
          </div>
          ${isSuper ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:end;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11.5px;font-weight:700;">Active Invoice Series Rule</label>
                <select id="raiseInvSeriesSelect" class="form-select" style="font-size:12px;">
                  <option value="">⚡ Auto-Match by Party &amp; Billing Type</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11.5px;font-weight:700;">👑 Custom Invoice # Override (Optional)</label>
                <input type="text" id="raiseInvCustomNo" class="form-input" placeholder="Leave blank for auto-sequence" style="font-size:12px;font-family:monospace;">
              </div>
            </div>
            <div id="raiseInvRuleMetaText" style="font-size:11px;color:var(--text3);margin-top:6px;">Detecting matched series rule...</div>
          ` : ''}
        </div>

        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label" style="font-weight:700;">Invoice Date *</label>
          <input type="date" id="raiseInvDate" class="form-input" value="${new Date().toISOString().split('T')[0]}" required style="font-weight:600;">
        </div>

        ${isSubsidy ? `
          <div style="background:#eff6ff;border:1px solid #bfdbfe;padding:12px;border-radius:8px;margin-bottom:14px;">
            <div style="font-weight:700;color:#1e40af;font-size:12.5px;margin-bottom:4px;">
              🏛️ Department Subsidy / Subcity Scheme — Editable Invoice Grand Total
            </div>
            <div style="font-size:11px;color:#1e3a8a;margin-bottom:8px;">
              As per subsidy scheme regulations, you can override the Grand Total for this Tax Invoice:
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11px;color:#1e40af;font-weight:700;">Invoice Grand Total (₹) *</label>
              <input type="number" step="0.01" id="raiseEditGrandTotal" class="form-input" value="${currGrand.toFixed(2)}" required style="font-size:15px;font-weight:800;color:#1e40af;border-color:#3b82f6;">
            </div>
          </div>
        ` : ''}

        <!-- Product Chassis / Serial Numbers -->
        <div style="border-top:1px solid var(--border);padding-top:14px;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <label class="form-label" style="font-weight:700;font-size:13px;color:var(--text1);margin:0;">
              ⚙️ Product Chassis / Machine Serial Numbers
            </label>
            <span style="font-size:11px;color:var(--primary);font-weight:600;">Syncs across DC & Invoice</span>
          </div>
          <div style="font-size:11.5px;color:var(--text2);margin-bottom:12px;">
            Serial numbers are mandatory for machinery and high-value equipment. If already entered in Delivery Challan, they are shown as read-only.
          </div>

          <div id="rinvItemsSerialContainer">
            ${itemsSerialHtml}
          </div>
        </div>

        <!-- Company Terms / Invoice Notes -->
        <div style="border-top:1px solid var(--border);padding-top:14px;margin-bottom:14px;">
          <label class="form-label" style="font-weight:700;font-size:12.5px;color:var(--text1);margin-bottom:4px;display:block;">
            📝 Company Terms / Notes (Printed on Tax Invoice)
          </label>
          <textarea id="raiseInvTermsInput" class="form-input" rows="2" placeholder="Company terms &amp; conditions displayed on Tax Invoice..." style="font-size:12px;resize:vertical;">${esc(saleDetails.terms_conditions || sale.terms_conditions || '')}</textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;border-top:1px solid var(--border);padding-top:14px;">
          <button type="button" class="btn btn-secondary closeRaiseModal">Cancel</button>
          <button type="submit" class="btn btn-primary" id="btnSubmitRaiseInv" style="background:linear-gradient(135deg, #10b981, #059669);font-weight:700;">
            🧾 Generate Tax Invoice
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeRaiseModal").forEach(b => b.addEventListener("click", () => overlay.remove()));
  attachUnlockSerialListeners(overlay);

  let seriesDropdownPopulated = false;
  async function updateRaiseInvPreview() {
    const pT = overlay.querySelector("#raiseInvPartyType")?.value || 'customer';
    const bT = overlay.querySelector("#raiseInvSupplyType")?.value || 'Direct Sale';
    const dV = overlay.querySelector("#raiseInvDate")?.value || new Date().toISOString().split('T')[0];
    const sSel = overlay.querySelector("#raiseInvSeriesSelect");
    const forcedKey = isSuper ? (sSel?.value || '') : '';

    const dataPrev = await fetchInvoiceNumberPreview({
      companyId: saleDetails.company_id || sale.company_id || 1,
      partyType: pT,
      billingType: bT,
      date: dV,
      seriesKey: forcedKey
    });

    if (dataPrev && dataPrev.success) {
      const badge = overlay.querySelector("#raiseInvPreviewBadge");
      const metaTxt = overlay.querySelector("#raiseInvRuleMetaText");
      if (badge) badge.textContent = dataPrev.preview_invoice_no || '—';
      if (metaTxt && dataPrev.matched_rule) {
        metaTxt.innerHTML = `✅ Matched Rule: <strong>${esc(dataPrev.matched_rule.match_scope_label)}</strong> (${esc(dataPrev.matched_rule.series_key)}) &bull; Seq <strong>#${dataPrev.next_seq}</strong>`;
      }
      if (!seriesDropdownPopulated && sSel && Array.isArray(dataPrev.available_series)) {
        seriesDropdownPopulated = true;
        sSel.innerHTML = `<option value="">⚡ Auto-Match by Party &amp; Billing Type</option>` +
          dataPrev.available_series.map(r => `<option value="${esc(r.series_key)}">${esc(r.party_type.toUpperCase())} × ${esc(r.billing_type)}${r.invoice_prefix ? ` [${esc(r.invoice_prefix)}]` : ''}</option>`).join("");
      }
    }
  }

  ["#raiseInvPartyType", "#raiseInvSupplyType", "#raiseInvSeriesSelect", "#raiseInvDate"].forEach(sel => {
    overlay.querySelector(sel)?.addEventListener("change", updateRaiseInvPreview);
  });
  updateRaiseInvPreview();

  overlay.querySelector("#raiseInvoiceForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btnSub = overlay.querySelector("#btnSubmitRaiseInv");

    const itemSerials = validateAndCollectItemSerials(overlay, saleItems, "Tax Invoice");
    if (!itemSerials) return;

    setButtonLoading(btnSub, true, "Generating Tax Invoice...");

    const invDate = overlay.querySelector("#raiseInvDate").value;
    const editableGrandTotal = isSubsidy ? parseFloat(overlay.querySelector("#raiseEditGrandTotal")?.value || 0) : null;
    const chosenPartyType = overlay.querySelector("#raiseInvPartyType")?.value || currPartyType;
    const chosenBillingType = overlay.querySelector("#raiseInvSupplyType")?.value || currSupplyType;
    const chosenSeriesKey = isSuper ? (overlay.querySelector("#raiseInvSeriesSelect")?.value || null) : null;
    const customManualNo = isSuper ? (overlay.querySelector("#raiseInvCustomNo")?.value.trim() || null) : null;
    const raiseTermsVal = (overlay.querySelector("#raiseInvTermsInput")?.value || "").trim();

    const payload = {
      sale_id: sale.id,
      invoice_date: invDate,
      party_type: chosenPartyType,
      billing_type: chosenBillingType,
      series_key: chosenSeriesKey,
      custom_invoice_number: customManualNo,
      custom_grand_total: editableGrandTotal,
      terms_conditions: raiseTermsVal || undefined,
      item_serials: itemSerials
    };

    try {
      const res = await fetch(`${API_BASE}/sales?action=raise-invoice`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || `Tax Invoice #${data.invoice_number} generated successfully!`, "success");
        overlay.remove();

        // Print Tax Invoice
        const dDetailsRes = await fetch(`${API_BASE}/sales?action=get-details&id=${sale.id}`, { headers: authHeaders() });
        const dDetails = await dDetailsRes.json();
        if (dDetails.success) {
          printTaxInvoice(dDetails.sale, dDetails.items, dDetails.payments, dDetails.returns);
        }

        if (onSuccess) onSuccess();
      } else {
        showToast(data.error || "Failed to generate Tax Invoice", "error");
        setButtonLoading(btnSub, false);
      }
    } catch (err) {
      showToast("Raise Invoice Error: " + err.message, "error");
      setButtonLoading(btnSub, false);
    }
  });
}
window.openRaiseInvoiceModal = openRaiseInvoiceModal;

// ── Helper: Modal to Raise Delivery Challan on Demand ──
async function openRaiseDcModal(sale, onSuccess) {
  let saleItems = [];
  let saleObj = sale;
  const loggedUser = (typeof currentUser !== "undefined" && currentUser) ? currentUser : JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = loggedUser && (loggedUser.role === "superadmin" || loggedUser.username === "superadmin");

  try {
    const res = await fetch(`${API_BASE}/sales?action=get-details&id=${sale.id}`, { headers: authHeaders() });
    const data = await res.json();
    if (data.success) {
      if (data.sale) saleObj = { ...sale, ...data.sale };
      if (data.items) saleItems = data.items;
      if (data.payments && Array.isArray(data.payments)) {
        saleObj.payments = data.payments;
        const totalPaid = data.payments.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
        saleObj.paid_amount = totalPaid;
      }
    }
  } catch (err) {
    console.error("Failed to load sale details for DC modal:", err);
  }

  // Permission guard for non-superadmin employees:
  // If no Tax Invoice raised: allowed only if NO pending balance (fully paid)
  // If Tax Invoice raised: allowed if pending balance <= 10,000
  if (!isSuper) {
    const hasInvoice = Boolean((saleObj.invoice_number && String(saleObj.invoice_number).trim() !== '') || saleObj.has_invoice);
    const grand = parseFloat(saleObj.grand_total || 0);
    const paid = parseFloat(saleObj.paid_amount || 0);
    const pending = Math.max(0, grand - paid);

    if (!hasInvoice) {
      if (pending > 0.01) {
        showToast(`Access Restricted: Cannot issue Delivery Challan before raising Tax Invoice when there is a pending balance of ${formatCurrency(pending)}. Full payment is required to issue DC directly without invoice. (Only Superadmin can bypass).`, "error");
        return;
      }
    } else {
      if (pending > 10000) {
        showToast(`Access Restricted: Cannot issue Delivery Challan with an outstanding balance of ${formatCurrency(pending)}. Pending balance exceeds ₹10,000. (Only Superadmin can bypass).`, "error");
        return;
      }
    }
  }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";

  const todayStr = new Date().toISOString().split('T')[0];
  const itemsSerialHtml = renderItemSerialsSectionHtml(saleItems, "Tax Invoice");

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:620px;width:100%;max-height:90vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <h3 style="font-size:17px;font-weight:700;color:var(--primary);margin:0;">🚚 Raise Delivery Challan — Order #${saleObj.id}</h3>
        <button class="btn btn-sm btn-outline closeRaiseDcModal">&times;</button>
      </div>

      <div style="background:var(--bg-secondary);padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:12px;">
        <div><strong>Customer / Party:</strong> ${esc(saleObj.customer_name || 'Counter Customer')} (${esc(saleObj.cell_phone || 'No phone')})</div>
        <div><strong>Order Date:</strong> ${formatDate(saleObj.sale_date || saleObj.created_at)}</div>
        <div><strong>Grand Total:</strong> <strong style="color:var(--primary);">${formatCurrency(saleObj.grand_total)}</strong></div>
        ${saleObj.invoice_number ? `<div><strong>Tax Invoice #:</strong> <span class="badge badge-purple">${esc(saleObj.invoice_number)}</span> (Invoice already raised)</div>` : ''}
      </div>

      <form id="raiseDcForm">
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label" style="font-weight:700;">Delivery Challan Date *</label>
          <input type="date" id="rdcDate" class="form-input" required value="${todayStr}">
          <div style="font-size:11px;color:var(--text3);margin-top:2px;">Date shown on the official Delivery Challana dispatch document.</div>
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;">
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">Transporter Name</label>
            <input type="text" id="rdcTransporter" class="form-input" placeholder="Driver / Transport service" value="${esc(saleObj.transporter_name || '')}">
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">Vehicle Number</label>
            <input type="text" id="rdcVehicle" class="form-input" placeholder="AP 39 V 1234" value="${esc(saleObj.transporter_vehicle_no || '')}">
          </div>
        </div>

        <!-- Product Serial / Chassis Numbers -->
        <div style="border-top:1px solid var(--border);padding-top:16px;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <label class="form-label" style="font-weight:700;font-size:13px;color:var(--text1);margin:0;">
              ⚙️ Product Chassis / Machine Serial Numbers
            </label>
            <span style="font-size:11px;color:var(--primary);font-weight:600;">Syncs across DC & Invoice</span>
          </div>
          <div style="font-size:11.5px;color:var(--text2);margin-bottom:12px;">
            Serial numbers are mandatory for machinery and high-value equipment. If already entered while raising Tax Invoice, they are shown as read-only.
          </div>

          <div id="rdcItemsSerialContainer">
            ${itemsSerialHtml}
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;border-top:1px solid var(--border);padding-top:14px;">
          <button type="button" class="btn btn-secondary closeRaiseDcModal">Cancel</button>
          <button type="submit" class="btn btn-primary" id="btnConfirmRaiseDc" style="background:linear-gradient(135deg, #059669, #10b981);color:#fff;border:none;font-weight:700;padding:10px 18px;display:flex;align-items:center;gap:6px;">
            🚚 Generate & Print Delivery Challan
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);

  const closeModal = () => {
    overlay.remove();
  };

  overlay.querySelectorAll(".closeRaiseDcModal").forEach(b => b.addEventListener("click", closeModal));
  attachUnlockSerialListeners(overlay);

  overlay.querySelector("#raiseDcForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = overlay.querySelector("#btnConfirmRaiseDc");

    const itemSerials = validateAndCollectItemSerials(overlay, saleItems, "Delivery Challan");
    if (!itemSerials) return;

    setButtonLoading(btn, true, "Generating DC...");

    const dcDateVal = overlay.querySelector("#rdcDate").value;
    const transName = overlay.querySelector("#rdcTransporter").value.trim();
    const transVeh = overlay.querySelector("#rdcVehicle").value.trim();

    try {
      const res = await fetch(`${API_BASE}/sales?action=raise-dc`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          sale_id: saleObj.id,
          dc_date: dcDateVal,
          transporter_name: transName,
          transporter_vehicle_no: transVeh,
          item_serials: itemSerials
        })
      });

      const data = await res.json();
      if (data.success) {
        showToast(data.message || `Delivery Challan #${data.challan_number} raised successfully!`, "success");
        closeModal();

        // Open print window
        printDeliveryChallan(data.sale, data.items, data.payments);

        if (typeof onSuccess === "function") onSuccess();
      } else {
        showToast(data.error || "Failed to raise Delivery Challan", "error");
        setButtonLoading(btn, false);
      }
    } catch (err) {
      showToast("Error raising DC: " + err.message, "error");
      setButtonLoading(btn, false);
    }
  });
}
window.openRaiseDcModal = openRaiseDcModal;

// ── Helper Modal: Edit Tax Invoice (All Users; Generated Invoice # Locked for Non-Superadmin) ──
async function openEditInvoiceModal(invId, saleId, onSuccess) {
  const userObj = (typeof getUser === 'function' ? getUser() : null) || window.currentUser || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = Boolean(userObj && (userObj.role === "superadmin" || userObj.username === "superadmin"));

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";
  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:760px;width:100%;max-height:92vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="text-align:center;padding:30px;"><div class="spinner"></div> Loading Invoice #${invId}...</div>
    </div>
  `;
  document.body.appendChild(overlay);

  try {
    const res = await fetch(`${API_BASE}/sales?action=get-invoice-edit-details&id=${invId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success || !data.invoice) {
      overlay.remove();
      showToast(data.error || "Failed to load invoice details for editing", "error");
      return;
    }

    const inv = data.invoice;
    const items = data.items || [];
    const invDateYmd = inv.invoice_date ? new Date(inv.invoice_date).toISOString().split('T')[0] : '';
    const delivNoteDateYmd = inv.delivery_note_date ? new Date(inv.delivery_note_date).toISOString().split('T')[0] : '';
    const grandTotalVal = parseFloat(inv.grand_total || 0);
    const taxableVal = parseFloat(inv.taxable_total || 0);
    const taxVal = parseFloat(inv.tax_total || (grandTotalVal - taxableVal) || 0);

    overlay.querySelector(".modal-content").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">
            ✏️ Edit Tax Invoice #${esc(inv.invoice_number)}
          </h3>
          ${isSuper
            ? `<span class="badge badge-warning" style="font-size:11px;font-weight:800;background:#f59e0b;color:#000;">👑 Superadmin Full Edit</span>`
            : `<span class="badge badge-info" style="font-size:11px;font-weight:700;">🔒 Invoice # Locked • Logged</span>`}
        </div>
        <button class="btn btn-sm btn-outline closeEditModal">&times;</button>
      </div>

      ${isSuper ? `
        <div style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);padding:10px 14px;border-radius:8px;margin-bottom:14px;font-size:12px;color:var(--text1);line-height:1.5;">
          ⚠️ <strong>Superadmin Privileges:</strong> You can modify invoice numbers, dates for ITR/GSTR-1 alignment, customer info, dispatch/vehicle details, serials, and totals. Changes are logged in System Audit Logs and emailed automatically.
        </div>
      ` : `
        <div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.28);padding:10px 14px;border-radius:8px;margin-bottom:14px;font-size:12px;color:var(--text1);line-height:1.5;">
          🔒 <strong>Generated Invoice Number Protected:</strong> You can update dispatch/vehicle details, customer info, serials, dates, notes, and amounts. The generated <strong>Tax Invoice Number</strong> cannot be changed.  
        </div>
      `}
      ${window.renderSuperadminAuditStrip ? window.renderSuperadminAuditStrip(inv, "Invoice Audit") : ''}

      <form id="editInvoiceForm">
        <!-- Section 1: Core Invoice Number & Date -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;color:var(--text1);">
              🧾 Tax Invoice Number * ${!isSuper ? '<span style="font-size:10.5px;color:var(--warning);font-weight:700;">(Locked)</span>' : ''}
            </label>
            <input type="text" id="editInvNumber" class="form-input" value="${esc(inv.invoice_number)}" required ${!isSuper ? 'readonly disabled' : ''} style="font-weight:700;font-family:'Fira Code',Courier,monospace;color:var(--primary);${!isSuper ? 'background:var(--bg-secondary);cursor:not-allowed;opacity:0.85;' : ''}">
            <div style="font-size:11px;color:var(--text3);margin-top:3px;">${isSuper ? 'e.g. 101, INV/26-27/0001, or custom sequence.' : '🔒 Generated Invoice Number can only be changed by Superadmin.'}</div>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;color:var(--text1);">
              📅 Invoice Date *
            </label>
            <input type="date" id="editInvDate" class="form-input" value="${invDateYmd}" required style="font-weight:600;">
            <div style="font-size:11px;color:var(--text3);margin-top:3px;">Date recorded in monthly ITR &amp; GSTR-1.</div>
          </div>
        </div>

        <!-- Section 2: Customer & Tax Details -->
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
            👤 Customer &amp; Billing Details
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:12px;margin-bottom:10px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Customer Name</label>
              <input type="text" id="editInvCustName" class="form-input" value="${esc(inv.customer_name || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Contact Phone</label>
              <input type="text" id="editInvCustPhone" class="form-input" value="${esc(inv.customer_phone || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Customer GSTIN</label>
              <input type="text" id="editInvCustGstin" class="form-input" value="${esc(inv.customer_gstin || '')}" placeholder="37AAAAA0000A1Z5">
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Village / Town / Address</label>
              <input type="text" id="editInvCustVillage" class="form-input" value="${esc(inv.village || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Mandal / District</label>
              <input type="text" id="editInvCustMandal" class="form-input" value="${esc(inv.mandal || '')}">
            </div>
          </div>
        </div>

        <!-- Section 3: Transport & Dispatch (Synced with DC & E-Way Bill Compliance) -->
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
            🚚 Dispatch &amp; Vehicle Details <span style="font-weight:500;font-size:11px;color:var(--text3);">(Synced with Delivery Challan)</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(175px, 1fr));gap:12px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Motor Vehicle No</label>
              <input type="text" id="editInvVehicleNo" class="form-input" value="${esc(inv.motor_vehicle_no || inv.transporter_vehicle_no || '')}" placeholder="AP 05 XX 1234">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Dispatched Through / Transporter</label>
              <input type="text" id="editInvTransporter" class="form-input" value="${esc(inv.dispatched_through || inv.transporter_name || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Destination</label>
              <input type="text" id="editInvDestination" class="form-input" value="${esc(inv.destination || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Delivery Note / Ref</label>
              <input type="text" id="editInvDeliveryNote" class="form-input" value="${esc(inv.delivery_note || (inv.challan_number && String(inv.challan_number).toLowerCase() !== 'null' ? 'DC #' + inv.challan_number : ''))}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Delivery Note Date</label>
              <input type="date" id="editInvDeliveryNoteDate" class="form-input" value="${delivNoteDateYmd}">
            </div>
          </div>
        </div>

        <!-- Section 4: Line Items & Serial Numbers -->
        ${items.length > 0 ? `
          <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
            <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
              ⚙️ Line Items &amp; Machine Serial / Chassis Numbers
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${items.map(it => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--bg-primary);padding:8px 12px;border-radius:6px;border:1px solid var(--border);flex-wrap:wrap;">
                  <div style="flex:1;min-width:200px;">
                    <div style="font-weight:700;font-size:12.5px;color:var(--text1);">${esc(it.product_name || it.description || 'Product')}</div>
                    <div style="font-size:11px;color:var(--text3);">Qty: ${it.quantity} &bull; Rate: ₹${parseFloat(it.rate || 0).toFixed(2)} &bull; Total: ₹${parseFloat(it.total || 0).toFixed(2)}</div>
                  </div>
                  <div style="flex:1;min-width:220px;">
                    <label style="font-size:10.5px;font-weight:600;display:block;margin-bottom:2px;color:var(--text2);">Serial / Chassis Number:</label>
                    <input type="text" class="form-input editInvItemSerialInp" data-itemid="${it.id}" value="${esc(it.serial_number || '')}" placeholder="Chassis / Serial No" style="font-size:12px;padding:4px 8px;font-weight:600;">
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ''}

        <!-- Section 5: Financial Totals (Taxable, Tax, Grand Total) -->
        <div style="background:rgba(16,185,129,0.06);border:1px solid rgba(16,185,129,0.25);padding:14px;border-radius:8px;margin-bottom:16px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
            💰 Invoice Financial Amounts
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:12px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:700;color:var(--text1);">Taxable Total (₹)</label>
              <input type="number" step="0.01" id="editInvTaxableTotal" class="form-input" value="${taxableVal.toFixed(2)}" style="font-weight:700;">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:700;color:var(--text1);">Tax Total (₹)</label>
              <input type="number" step="0.01" id="editInvTaxTotal" class="form-input" value="${taxVal.toFixed(2)}" style="font-weight:700;">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:700;color:var(--success);">Grand Total (₹) *</label>
              <input type="number" step="0.01" id="editInvGrandTotal" class="form-input" value="${grandTotalVal.toFixed(2)}" required style="font-weight:800;font-size:15px;color:var(--success);">
            </div>
          </div>
        </div>

        <!-- Section 6: Company Terms & Notes -->
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;">
          <label class="form-label" style="font-size:12px;font-weight:700;color:var(--text1);display:block;margin-bottom:4px;">📝 Company Terms / Invoice Notes</label>
          <textarea id="editInvTerms" class="form-input" rows="2" placeholder="Company terms &amp; conditions printed on Tax Invoice..." style="font-size:12px;resize:vertical;">${esc(inv.terms_conditions || '')}</textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;border-top:1px solid var(--border);padding-top:14px;">
          <button type="button" class="btn btn-secondary closeEditModal">Cancel</button>
          <button type="submit" class="btn btn-primary" id="btnSubmitEditInv" style="background:linear-gradient(135deg, #f59e0b, #d97706);color:#000;font-weight:800;border:none;">
            ${isSuper ? '💾 Save Invoice Changes (Superadmin)' : '💾 Save Invoice Changes'}
          </button>
        </div>
      </form>
    `;

    overlay.querySelectorAll(".closeEditModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#editInvoiceForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const saveBtn = overlay.querySelector("#btnSubmitEditInv");
      const newInvNum = isSuper ? overlay.querySelector("#editInvNumber")?.value.trim() : String(inv.invoice_number || "").trim();
      const newInvDate = overlay.querySelector("#editInvDate")?.value;

      if (!newInvNum) {
        showToast("Invoice number cannot be empty", "error");
        return;
      }
      if (!newInvDate) {
        showToast("Invoice date is required", "error");
        return;
      }

      const itemUpdates = [];
      overlay.querySelectorAll(".editInvItemSerialInp").forEach(inp => {
        itemUpdates.push({
          id: inp.dataset.itemid,
          serial_number: inp.value.trim()
        });
      });

      const payload = {
        invoice_id: invId,
        invoice_date: newInvDate,
        customer_name: overlay.querySelector("#editInvCustName")?.value.trim(),
        customer_phone: overlay.querySelector("#editInvCustPhone")?.value.trim(),
        customer_gstin: overlay.querySelector("#editInvCustGstin")?.value.trim(),
        village: overlay.querySelector("#editInvCustVillage")?.value.trim(),
        mandal: overlay.querySelector("#editInvCustMandal")?.value.trim(),
        motor_vehicle_no: overlay.querySelector("#editInvVehicleNo")?.value.trim(),
        dispatched_through: overlay.querySelector("#editInvTransporter")?.value.trim(),
        destination: overlay.querySelector("#editInvDestination")?.value.trim(),
        delivery_note: overlay.querySelector("#editInvDeliveryNote")?.value.trim(),
        delivery_note_date: overlay.querySelector("#editInvDeliveryNoteDate")?.value || null,
        terms_conditions: overlay.querySelector("#editInvTerms")?.value.trim(),
        taxable_total: parseFloat(overlay.querySelector("#editInvTaxableTotal")?.value || 0),
        tax_total: parseFloat(overlay.querySelector("#editInvTaxTotal")?.value || 0),
        grand_total: parseFloat(overlay.querySelector("#editInvGrandTotal")?.value || 0),
        items: itemUpdates
      };
      if (isSuper) {
        payload.invoice_number = newInvNum;
      }

      setButtonLoading(saveBtn, true, "Saving Changes...");
      try {
        const uRes = await fetch(`${API_BASE}/sales?action=update-invoice`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const uData = await uRes.json();
        if (uData.success) {
          showToast(uData.message || `Tax Invoice #${newInvNum} updated successfully!`, "success");
          overlay.remove();
          if (typeof onSuccess === "function") onSuccess();
        } else {
          showToast(uData.error || "Failed to update invoice", "error");
          setButtonLoading(saveBtn, false);
        }
      } catch (err) {
        showToast("Update Error: " + err.message, "error");
        setButtonLoading(saveBtn, false);
      }
    });

  } catch (err) {
    overlay.remove();
    showToast("Failed to load invoice: " + err.message, "error");
  }
}
window.openEditInvoiceModal = openEditInvoiceModal;

// ── Helper Modal: Edit Delivery Challan (All Users; Generated DC # Locked for Non-Superadmin) ──
async function openEditDcModal(saleId, onSuccess) {
  const userObj = (typeof getUser === 'function' ? getUser() : null) || window.currentUser || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = Boolean(userObj && (userObj.role === "superadmin" || userObj.username === "superadmin"));

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";
  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:720px;width:100%;max-height:92vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="text-align:center;padding:30px;"><div class="spinner"></div> Loading Delivery Challan for Order #${saleId}...</div>
    </div>
  `;
  document.body.appendChild(overlay);

  try {
    const res = await fetch(`${API_BASE}/sales?action=get-details&id=${saleId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success || !data.sale) {
      overlay.remove();
      showToast(data.error || "Failed to load Delivery Challan details", "error");
      return;
    }

    const s = data.sale;
    const items = data.items || [];
    const dcDateYmd = s.sale_date ? new Date(s.sale_date).toISOString().split('T')[0] : '';
    const grandVal = parseFloat(s.dc_grand_total || s.grand_total || 0);

    overlay.querySelector(".modal-content").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">
            ✏️ Edit Delivery Challan #${esc(s.challan_number || s.id)}
          </h3>
          ${isSuper
            ? `<span class="badge badge-warning" style="font-size:11px;font-weight:800;background:#f59e0b;color:#000;">👑 Superadmin Full Edit</span>`
            : `<span class="badge badge-info" style="font-size:11px;font-weight:700;">🔒 DC # Locked • Logged</span>`}
        </div>
        <button class="btn btn-sm btn-outline closeEditModal">&times;</button>
      </div>

      ${isSuper ? `
        <div style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);padding:10px 14px;border-radius:8px;margin-bottom:14px;font-size:12px;color:var(--text1);line-height:1.5;">
          ⚠️ <strong>Superadmin Privileges:</strong> You can edit Delivery Challan numbers, dispatch dates, customer information, machinery serial / chassis numbers, vehicle details, and valuation. All changes are audited and emailed.
        </div>
      ` : `
        <div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.28);padding:10px 14px;border-radius:8px;margin-bottom:14px;font-size:12px;color:var(--text1);line-height:1.5;">
          🔒 <strong>Generated DC Number Protected:</strong> You can update dispatch dates, customer information, transporter/vehicle details, serials, and valuation. The generated <strong>Delivery Challan Number</strong> cannot be changed.  
        </div>
      `}
      ${window.renderSuperadminAuditStrip ? window.renderSuperadminAuditStrip(s, "Delivery Challan Audit") : ''}

      <form id="editDcForm">
        <!-- Section 1: DC Number & Date -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;color:var(--text1);">
              🚚 Delivery Challan Number * ${!isSuper ? '<span style="font-size:10.5px;color:var(--warning);font-weight:700;">(Locked)</span>' : ''}
            </label>
            <input type="text" id="editDcNumber" class="form-input" value="${esc(s.challan_number || '')}" required ${!isSuper ? 'readonly disabled' : ''} style="font-weight:700;font-family:'Fira Code',Courier,monospace;color:var(--primary);${!isSuper ? 'background:var(--bg-secondary);cursor:not-allowed;opacity:0.85;' : ''}">
            <div style="font-size:11px;color:var(--text3);margin-top:3px;">${isSuper ? 'Official DC identifier printed on dispatch bills.' : '🔒 Generated DC Number can only be changed by Superadmin.'}</div>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;color:var(--text1);">
              📅 Delivery Challan Date *
            </label>
            <input type="date" id="editDcDate" class="form-input" value="${dcDateYmd}" required style="font-weight:600;">
            <div style="font-size:11px;color:var(--text3);margin-top:3px;">Official date of dispatch.</div>
          </div>
        </div>

        <!-- Section 2: Customer Details -->
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
            👤 Consignee / Customer Details
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:10px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Customer Name</label>
              <input type="text" id="editDcCustName" class="form-input" value="${esc(s.customer_name || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Contact Phone</label>
              <input type="text" id="editDcCustPhone" class="form-input" value="${esc(s.cell_phone || '')}">
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Village / Town</label>
              <input type="text" id="editDcCustVillage" class="form-input" value="${esc(s.village || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Mandal / District</label>
              <input type="text" id="editDcCustMandal" class="form-input" value="${esc(s.mandal || '')}">
            </div>
          </div>
        </div>

        <!-- Section 3: Transporter & Vehicle -->
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
            🚛 Transporter &amp; Vehicle Details <span style="font-weight:500;font-size:11px;color:var(--text3);">(Synced with Tax Invoice)</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:12px;">
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Transporter Name</label>
              <input type="text" id="editDcTransporter" class="form-input" value="${esc(s.transporter_name || s.dispatched_through || '')}">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Vehicle Number</label>
              <input type="text" id="editDcVehicleNo" class="form-input" value="${esc(s.transporter_vehicle_no || s.motor_vehicle_no || '')}" placeholder="AP 05 XX 1234">
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;font-weight:600;">Supply Type</label>
              <input type="text" id="editDcSupplyType" class="form-input" value="${esc(s.supply_type || 'Direct Sale')}">
            </div>
          </div>
        </div>

        <!-- Section 4: Line Items & Machine Serial Numbers -->
        ${items.length > 0 ? `
          <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
            <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:10px;">
              ⚙️ Machine Serial / Chassis Numbers
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${items.map(it => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--bg-primary);padding:8px 12px;border-radius:6px;border:1px solid var(--border);flex-wrap:wrap;">
                  <div style="flex:1;min-width:200px;">
                    <div style="font-weight:700;font-size:12.5px;color:var(--text1);">${esc(it.product_name || it.name || 'Product')}</div>
                    <div style="font-size:11px;color:var(--text3);">Qty: ${it.quantity} &bull; Unit Rate: ₹${parseFloat(it.rate || 0).toFixed(2)}</div>
                  </div>
                  <div style="flex:1;min-width:220px;">
                    <label style="font-size:10.5px;font-weight:600;display:block;margin-bottom:2px;color:var(--text2);">Serial / Chassis No:</label>
                    <input type="text" class="form-input editDcItemSerialInp" data-itemid="${it.id}" value="${esc(it.serial_number || '')}" placeholder="e.g. ENG-9921 / CHAS-7721" style="font-size:12px;padding:4px 8px;font-weight:600;">
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ''}

        <!-- Section 5: Challan Value -->
        <div class="form-group" style="margin-bottom:16px;">
          <label class="form-label" style="font-weight:700;color:var(--text1);">
            💵 Delivery Challan Value / Grand Total (₹)
          </label>
          <input type="number" step="0.01" id="editDcGrandTotal" class="form-input" value="${grandVal.toFixed(2)}" style="font-weight:800;font-size:15px;color:var(--primary);">
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;border-top:1px solid var(--border);padding-top:14px;">
          <button type="button" class="btn btn-secondary closeEditModal">Cancel</button>
          <button type="submit" class="btn btn-primary" id="btnSubmitEditDc" style="background:linear-gradient(135deg, #f59e0b, #d97706);color:#000;font-weight:800;border:none;">
            ${isSuper ? '💾 Save DC Changes (Superadmin)' : '💾 Save DC Changes'}
          </button>
        </div>
      </form>
    `;

    overlay.querySelectorAll(".closeEditModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#editDcForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const saveBtn = overlay.querySelector("#btnSubmitEditDc");
      const newDcNum = isSuper ? overlay.querySelector("#editDcNumber")?.value.trim() : String(s.challan_number || "").trim();
      const newDcDate = overlay.querySelector("#editDcDate")?.value;

      if (!newDcNum) {
        showToast("Delivery Challan number cannot be empty", "error");
        return;
      }
      if (!newDcDate) {
        showToast("Delivery Challan date is required", "error");
        return;
      }

      const itemUpdates = [];
      overlay.querySelectorAll(".editDcItemSerialInp").forEach(inp => {
        itemUpdates.push({
          id: inp.dataset.itemid,
          serial_number: inp.value.trim()
        });
      });

      const payload = {
        sale_id: saleId,
        dc_date: newDcDate,
        customer_name: overlay.querySelector("#editDcCustName")?.value.trim(),
        customer_phone: overlay.querySelector("#editDcCustPhone")?.value.trim(),
        village: overlay.querySelector("#editDcCustVillage")?.value.trim(),
        mandal: overlay.querySelector("#editDcCustMandal")?.value.trim(),
        transporter_name: overlay.querySelector("#editDcTransporter")?.value.trim(),
        transporter_vehicle_no: overlay.querySelector("#editDcVehicleNo")?.value.trim(),
        supply_type: overlay.querySelector("#editDcSupplyType")?.value.trim(),
        dc_grand_total: parseFloat(overlay.querySelector("#editDcGrandTotal")?.value || 0),
        items: itemUpdates
      };
      if (isSuper) {
        payload.challan_number = newDcNum;
      }

      setButtonLoading(saveBtn, true, "Saving Changes...");
      try {
        const uRes = await fetch(`${API_BASE}/sales?action=update-dc`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const uData = await uRes.json();
        if (uData.success) {
          showToast(uData.message || `Delivery Challan #${newDcNum} updated successfully!`, "success");
          overlay.remove();
          if (typeof onSuccess === "function") onSuccess();
        } else {
          showToast(uData.error || "Failed to update Delivery Challan", "error");
          setButtonLoading(saveBtn, false);
        }
      } catch (err) {
        showToast("Update Error: " + err.message, "error");
        setButtonLoading(saveBtn, false);
      }
    });

  } catch (err) {
    overlay.remove();
    showToast("Failed to load DC: " + err.message, "error");
  }
}
window.openEditDcModal = openEditDcModal;


// ── Helper: Print Lead Incentive Disbursement Voucher (Original Copy & Lead Copy) ──
function printIncentiveVoucher(leadName, salesList, itemsList = []) {
  const printWin = window.open('', '_blank', 'width=950,height=1050');
  const firstSale = salesList[0] || {};
  const compName = firstSale.company_name || 'Manaswini Enterprises';
  const compAddr = firstSale.company_address || 'Main Road, Ramachandrapuram, AP';
  const compGstin = firstSale.company_gstin || '37AZEPN5306R1ZS';
  const compPhone = firstSale.company_phone || '9846123456';

  let totalIncentive = 0;
  let totalSaleVal = 0;

  const rowsHtml = salesList.map((s, idx) => {
    const incAmt = parseFloat(s.lead_incentive_amount || 0);
    const saleAmt = parseFloat(s.grand_total || 0);
    totalIncentive += incAmt;
    totalSaleVal += saleAmt;

    const saleItems = itemsList.filter(it => it.sale_id == s.id);
    const prodsStr = saleItems.length > 0
      ? saleItems.map(it => `${esc(it.product_name || it.name || 'Product')} (Qty: ${it.quantity})`).join(", ")
      : "Machinery / Goods";

    return `
      <tr>
        <td style="text-align:center;padding:6px;border:1px solid #ccc;">${idx + 1}</td>
        <td style="font-weight:700;padding:6px;border:1px solid #ccc;">#${esc(s.challan_number || s.id)}</td>
        <td style="padding:6px;border:1px solid #ccc;">${formatDate(s.sale_date)}</td>
        <td style="padding:6px;border:1px solid #ccc;">
          <div style="font-weight:600;">${esc(s.customer_name || 'Counter Customer')}</div>
          ${s.village ? `<div style="font-size:10px;color:#555;">${esc(s.village)}</div>` : ''}
        </td>
        <td style="padding:6px;border:1px solid #ccc;">${prodsStr}</td>
        <td style="text-align:right;font-weight:600;padding:6px;border:1px solid #ccc;">₹${saleAmt.toFixed(2)}</td>
        <td style="text-align:right;font-weight:700;color:#0b8043;padding:6px;border:1px solid #ccc;">₹${incAmt.toFixed(2)}</td>
      </tr>
    `;
  }).join("");

  const wordsIncentive = inWords(Math.round(totalIncentive));

  const renderSingleCopy = (copyTypeTitle) => `
    <div style="page-break-after: always; padding: 24px; font-family: 'Inter', Arial, sans-serif; color:#111;">
      <!-- Header -->
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1a237e;padding-bottom:12px;margin-bottom:16px;">
        <div>
          ${window.renderPrintCompanyBlock(firstSale.company_id || compName, `
            <h1 style="font-size:22px;font-weight:800;color:#1a237e;margin:0;">${esc(compName)}</h1>
            <p style="font-size:11px;color:#555;margin:2px 0 0 0;">${esc(compAddr)} | Ph: ${esc(compPhone)} | GSTIN: ${esc(compGstin)}</p>
          `, { size: 52 })}
        </div>
        <div style="text-align:right;">
          <div style="background:#1a237e;color:#fff;font-size:12px;font-weight:700;padding:4px 10px;border-radius:4px;display:inline-block;">
            ${copyTypeTitle}
          </div>
          <div style="font-size:10px;color:#666;margin-top:4px;">Date: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
        </div>
      </div>

      <!-- Sub Header Banner -->
      <div style="background:#f0f4fe;border:1px solid #c7d8fe;padding:10px 14px;border-radius:6px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <span style="font-size:11px;color:#444;text-transform:uppercase;letter-spacing:0.5px;">Lead Generator / Promoter:</span>
          <div style="font-size:16px;font-weight:800;color:#1a237e;margin-top:2px;">${esc(leadName)}</div>
        </div>
        <div style="text-align:right;">
          <span style="font-size:11px;color:#444;text-transform:uppercase;letter-spacing:0.5px;">Total Consolidated Incentive Released:</span>
          <div style="font-size:18px;font-weight:800;color:#0b8043;margin-top:2px;">₹${totalIncentive.toFixed(2)}</div>
        </div>
      </div>

      <!-- Items Table -->
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:11px;">
        <thead>
          <tr style="background:#1a237e;color:#fff;">
            <th style="padding:6px;border:1px solid #1a237e;text-align:center;">S.NO</th>
            <th style="padding:6px;border:1px solid #1a237e;text-align:left;">DC / INV NO</th>
            <th style="padding:6px;border:1px solid #1a237e;text-align:left;">DATE</th>
            <th style="padding:6px;border:1px solid #1a237e;text-align:left;">CUSTOMER NAME</th>
            <th style="padding:6px;border:1px solid #1a237e;text-align:left;">PRODUCTS SOLD</th>
            <th style="padding:6px;border:1px solid #1a237e;text-align:right;">SALE VALUE (₹)</th>
            <th style="padding:6px;border:1px solid #1a237e;text-align:right;">INCENTIVE (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr style="background:#f8f9fa;font-weight:700;">
            <td colspan="5" style="padding:8px;border:1px solid #ccc;text-align:right;">TOTAL CONSOLIDATED AMOUNT:</td>
            <td style="padding:8px;border:1px solid #ccc;text-align:right;">₹${totalSaleVal.toFixed(2)}</td>
            <td style="padding:8px;border:1px solid #ccc;text-align:right;color:#0b8043;font-size:12px;">₹${totalIncentive.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>

      <div style="background:#fafafa;border:1px solid #e0e0e0;padding:8px 12px;border-radius:4px;font-size:11px;margin-bottom:50px;">
        <b>Amount in Words:</b> ${wordsIncentive}
      </div>

      <!-- Signatures Block -->
      <div style="margin-top:60px;display:flex;justify-content:space-between;align-items:flex-end;">
        <div style="text-align:center;width:300px;border-top:1.5px dashed #333;padding-top:8px;">
          <div style="font-weight:700;font-size:11px;color:#111;">Signature of Lead Generator / Recipient</div>
          <div style="font-size:10px;color:#555;margin-top:2px;">(I acknowledge full settlement of above incentive)</div>
        </div>
        <div style="text-align:center;width:300px;border-top:1.5px dashed #333;padding-top:8px;">
          <div style="font-weight:700;font-size:11px;color:#111;">Authorized Signature / Store Admin</div>
          <div style="font-size:10px;color:#555;margin-top:2px;">(Official Seal & Signature)</div>
        </div>
      </div>
    </div>
  `;

  const htmlDoc = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Lead Incentive Voucher - ${esc(leadName)}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        body { margin: 0; padding: 0; font-family: 'Inter', Arial, sans-serif; background: #fff; }
      </style>
    </head>
    <body>
      ${renderSingleCopy('LEAD INCENTIVE DISBURSEMENT VOUCHER — ORIGINAL COPY')}
      ${renderSingleCopy('LEAD INCENTIVE DISBURSEMENT VOUCHER — LEAD GENERATOR COPY')}
      <script>
        window.onload = function() { window.print(); };
      </script>
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(htmlDoc);
  printWin.document.close();
}
window.printIncentiveVoucher = printIncentiveVoucher;

// ── Helper: Render Page 3 Return & Refund Attachment Voucher ──
function renderPage3ReturnAttachment(sale, returns = [], companyObj = {}) {
  if (!returns || returns.length === 0) return '';

  const compName = sale.company_name || companyObj.name || 'MANASWINI ENTERPRISES';
  const compAddr = sale.company_address || companyObj.address || 'Ramachandrapuram, AP';
  const compGstin = sale.company_gstin || companyObj.gstin || '37AZEPN5306R1ZS';
  const compPhone = sale.company_phone || companyObj.phone || '9846123456';

  const totalRefunded = returns.reduce((sum, r) => sum + parseFloat(r.refund_amount || 0), 0);

  return `
    <div style="padding: 20px; font-family: 'Segoe UI', Arial, sans-serif; color: #000; background: #fff; max-width: 900px; margin: 0 auto; page-break-before: always; break-before: page;">
      <!-- Header Stamp & Notice -->
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom: 2px solid #dc3545; padding-bottom: 8px; margin-bottom: 12px;">
        <div style="font-weight:bold; font-size:15px; color:#dc3545; letter-spacing:0.5px;">PAGE 3: SALES RETURN & REFUND ATTACHMENT VOUCHER</div>
        <div style="font-size:11px; background:#ffeef0; color:#dc3545; border:1px solid #dc3545; padding:3px 10px; border-radius:4px; font-weight:bold;">
          ↩️ OFFICIAL RETURN DOCUMENT
        </div>
      </div>

      <div style="text-align:center; margin-bottom:15px;">
        ${window.renderPrintCompanyBlock({ ...companyObj, company_id: sale.company_id || companyObj?.id, company_logo: sale.company_logo || companyObj?.logo_data, company_name: compName }, `
          <div style="font-size:18px; font-weight:bold; color:#0f172a; text-transform:uppercase;">${esc(compName)}</div>
          <div style="font-size:11px; color:#475569;">${esc(compAddr)} | GSTIN: ${esc(compGstin)} | Cell: ${esc(compPhone)}</div>
        `, { centered: true, size: 48 })}
      </div>

      <!-- Sale & Customer Info Box -->
      <table style="width:100%; border-collapse:collapse; margin-bottom:12px; font-size:11.5px; border:1px solid #cbd5e1;" cellpadding="6">
        <tr style="background:#f8fafc;">
          <td><strong>Invoice No:</strong> ${esc(sale.invoice_number || 'N/A')}</td>
          <td><strong>Challan / DC No:</strong> ${esc(sale.challan_number || sale.id)}</td>
          <td><strong>Original Sale Date:</strong> ${formatDate(sale.sale_date)}</td>
        </tr>
        <tr>
          <td><strong>Customer Name:</strong> ${esc(sale.customer_name || sale.cust_name || 'Counter Customer')}</td>
          <td><strong>Contact Phone:</strong> ${esc(sale.cell_phone || sale.cust_phone || '—')}</td>
          <td><strong>Village / Mandal:</strong> ${esc(sale.village || '—')}${sale.mandal ? `, ${esc(sale.mandal)}` : ''}</td>
        </tr>
      </table>

      <h4 style="margin: 10px 0 6px 0; font-size: 13px; color: #dc3545; font-weight: 700;">RETURNED PRODUCTS & REFUND BREAKDOWN DETAILS:</h4>

      <table style="width:100%; border-collapse:collapse; font-size:11px; margin-bottom:12px; border:1px solid #000;" cellpadding="6" border="1">
        <thead>
          <tr style="background:#f1f5f9; text-align:left;">
            <th style="width:25px; text-align:center;">#</th>
            <th>Return Voucher #</th>
            <th>Return Date</th>
            <th>Returned Item Name</th>
            <th>Serial / Machine No.</th>
            <th style="text-align:center;">Qty Ret.</th>
            <th style="text-align:right;">Rate (₹)</th>
            <th style="text-align:right;">Refund Total (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${returns.map((ret, idx) => `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td style="font-weight:bold; color:#dc3545;">${esc(ret.return_number)}</td>
              <td>${formatDate(ret.return_date || ret.created_at)}</td>
              <td>
                <div style="font-weight:bold;">${esc(ret.product_name)}</div>
                ${ret.brand ? `<div style="font-size:10px; color:#64748b;">${esc(ret.brand)} ${esc(ret.model || '')}</div>` : ''}
              </td>
              <td style="font-family:monospace; font-size:11px; font-weight:bold;">${esc(ret.serial_number || '—')}</td>
              <td style="text-align:center; font-weight:bold; color:#dc3545;">${ret.quantity_returned}</td>
              <td style="text-align:right;">${parseFloat(ret.rate || 0).toFixed(2)}</td>
              <td style="text-align:right; font-weight:bold; color:#dc3545;">₹${parseFloat(ret.refund_amount || 0).toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot>
          <tr style="background:#fff5f5; font-weight:bold;">
            <td colspan="7" style="text-align:right; color:#dc3545;">TOTAL REFUNDED AMOUNT:</td>
            <td style="text-align:right; color:#dc3545; font-size:12.5px;">
              ₹${totalRefunded.toFixed(2)}
            </td>
          </tr>
        </tfoot>
      </table>

      <!-- Refund Payment Settlement Details Box -->
      <div style="border:1px solid #cbd5e1; border-radius:6px; padding:10px; margin-bottom:14px; background:#f8fafc; font-size:11px;">
        <div style="font-weight:bold; color:#0f172a; margin-bottom:4px;">💳 Payment Refund Settlement Breakdown:</div>
        ${returns.map(ret => {
    const parts = [];
    if (parseFloat(ret.cash_amount || 0) > 0) parts.push(`💵 Cash: ₹${parseFloat(ret.cash_amount).toFixed(2)}`);
    if (parseFloat(ret.upi_amount || 0) > 0) parts.push(`📱 UPI: ₹${parseFloat(ret.upi_amount).toFixed(2)} ${ret.upi_ref ? `(Ref: ${esc(ret.upi_ref)})` : ''}`);
    if (parseFloat(ret.bank_amount || 0) > 0) parts.push(`🏦 Bank: ₹${parseFloat(ret.bank_amount).toFixed(2)} ${ret.receiving_bank ? `[${esc(ret.receiving_bank)}]` : ''} ${ret.bank_ref ? `(Ref: ${esc(ret.bank_ref)})` : ''}`);
    return `
            <div style="margin-top:4px; padding:4px 8px; background:#fff; border:1px solid #e2e8f0; border-radius:4px;">
              <strong>Voucher #${esc(ret.return_number)} (${formatDate(ret.return_date || ret.created_at)}):</strong> ${parts.join(' | ') || 'Direct Refund'}
              ${ret.reason ? `<div style="font-size:10.5px; color:#64748b; margin-top:2px;"><em>Reason / Notes: ${esc(ret.reason)}</em></div>` : ''}
            </div>
          `;
  }).join('')}
      </div>

      <!-- Declarations & Signatures -->
      <div style="margin-top:15px; font-size:10.5px; color:#475569; border-top:1px dashed #cbd5e1; padding-top:8px;">
        <div><strong>Declaration:</strong> Product returns physically verified, restocked into store inventory, and refund settled with customer as detailed above.</div>
      </div>

      <div style="display:flex; justify-content:space-between; margin-top:35px; padding-top:10px; text-align:center; font-size:11px; font-weight:bold;">
        <div style="border-top:1px solid #000; width:180px; padding-top:4px;">Customer Signature</div>
        <div style="border-top:1px solid #000; width:180px; padding-top:4px;">Store Incharge / Cashier</div>
        <div style="border-top:1px solid #000; width:200px; padding-top:4px;">For ${esc(compName)}<br><span style="font-size:10px; font-weight:normal;">(Authorized Signatory)</span></div>
      </div>
    </div>
  `;
}

// ── Helper: Extract Warranty Replacement Line & Records from Sale / Receipt ──
function extractWarrantyReplacementMeta(record) {
  if (!record) return { wrList: [], warrantySubLine: '' };
  let wrList = Array.isArray(record.warranty_replacements) ? record.warranty_replacements.filter(Boolean) : [];
  let metaObj = record.custom_meta_json || null;
  if (typeof metaObj === 'string') {
    try { metaObj = JSON.parse(metaObj); } catch (_) { metaObj = null; }
  }
  const metaWr = metaObj && metaObj.warranty_replacement ? metaObj.warranty_replacement : null;
  if (wrList.length === 0 && metaWr) wrList = [metaWr];

  let warrantySubLine = '';
  if (wrList.length > 0) {
    const w = wrList[0];
    const prod = w.replaced_product_name || w.orig_product_name || 'Replaced Item';
    const sn = w.replaced_serial_number || w.orig_serial_number || '';
    const origInv = w.orig_invoice_number || '';
    const repNo = w.replacement_number || w.replacement_no || '';
    warrantySubLine = `Warranty Replacement: Replaced ${prod}${sn ? ` (S/N: ${sn})` : ''}${origInv ? ` [Orig Inv #${origInv}]` : ''}${repNo ? ` (${repNo})` : ''}`;
  } else if (record.terms_conditions && /warranty replacement\s*:/i.test(String(record.terms_conditions))) {
    const m = String(record.terms_conditions).split(/\r?\n/).find(l => /warranty replacement\s*:/i.test(l));
    if (m) warrantySubLine = m.trim();
  } else if (String(record.payment_mode || '').toLowerCase() === 'warranty_replacement') {
    warrantySubLine = 'Warranty Replacement: Unit replaced under warranty coverage.';
  }
  return { wrList, warrantySubLine };
}

function formatSaleTermsWithWarranty(baseTerms, warrantySubLine, fallbackText) {
  let out = String(baseTerms || '').trim() || String(fallbackText || '').trim();
  if (warrantySubLine && !/warranty replacement\s*:\s*(replaced|unit replaced)/i.test(out)) {
    out = out ? `${out}\n${warrantySubLine}` : warrantySubLine;
  }
  return out;
}

// ── Helper: Render Page 3 Warranty Replacement Attachment Voucher ──
function renderPage3WarrantyReplacementAttachment(sale, wrList = [], companyObj = {}) {
  if (!wrList || wrList.length === 0) return '';
  const compName = sale.company_name || companyObj.name || 'MANASWINI ENTERPRISES';
  const compAddr = sale.company_address || companyObj.address || 'Ramachandrapuram, AP';
  const compGstin = sale.company_gstin || companyObj.gstin || '';
  const compPhone = sale.company_phone || companyObj.phone || '';
  const custName = sale.customer_name || sale.cust_name || 'Counter Customer';
  const custPhone = sale.cell_phone || sale.cust_phone || '—';

  const rowsHtml = wrList.map((w, idx) => `
    <tr>
      <td style="padding:6px;border:1px solid #cbd5e1;text-align:center;">${idx + 1}</td>
      <td style="padding:6px;border:1px solid #cbd5e1;font-family:monospace;font-weight:800;color:#4f46e5;">${esc(w.replacement_number || ('WRP-' + (w.id || (idx + 1))))}</td>
      <td style="padding:6px;border:1px solid #cbd5e1;font-weight:700;">${esc(w.replaced_product_name || 'Invoiced Product')}${w.replaced_sku ? `<div style="font-size:9.5px;color:#64748b;">SKU: ${esc(w.replaced_sku)}</div>` : ''}</td>
      <td style="padding:6px;border:1px solid #cbd5e1;font-family:monospace;font-weight:800;">${esc(w.replaced_serial_number || '—')}</td>
      <td style="padding:6px;border:1px solid #cbd5e1;">Inv #${esc(w.orig_invoice_number || '—')}</td>
      <td style="padding:6px;border:1px solid #cbd5e1;">${esc(w.fault_reason || 'Warranty Replacement')}</td>
    </tr>
  `).join('');

  return `
    <div class="page-break"></div>
    <div style="border:1.5px solid #4f46e5;border-radius:8px;padding:14px;background:#fff;font-family:Arial,Helvetica,sans-serif;page-break-inside:avoid;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:10px;">
        <div>
          <div style="font-size:15px;font-weight:800;color:#0f172a;">${esc(compName)}</div>
          <div style="font-size:10px;color:#475569;">${esc(compAddr)} ${compGstin ? `| GSTIN: ${esc(compGstin)}` : ''} ${compPhone ? `| Ph: ${esc(compPhone)}` : ''}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:12px;font-weight:800;color:#4f46e5;">WARRANTY REPLACEMENT ATTACHMENT</div>
          <div style="font-size:10px;color:#334155;">Linked Invoice/DC: <b>${esc(sale.invoice_number || ('DC #' + (sale.challan_number || sale.id)))}</b></div>
        </div>
      </div>
      <div style="font-size:11px;margin-bottom:8px;">
        <strong>Customer:</strong> ${esc(custName)} &nbsp;|&nbsp; <strong>Phone:</strong> ${esc(custPhone)}
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:10.5px;margin-bottom:10px;">
        <thead>
          <tr style="background:#1e293b;color:#fff;">
            <th style="padding:6px;border:1px solid #334155;">#</th>
            <th style="padding:6px;border:1px solid #334155;">Claim Ref</th>
            <th style="padding:6px;border:1px solid #334155;">Replaced Defective Item</th>
            <th style="padding:6px;border:1px solid #334155;">Replaced Serial No</th>
            <th style="padding:6px;border:1px solid #334155;">Original Invoice</th>
            <th style="padding:6px;border:1px solid #334155;">Reason</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div style="font-size:9.5px;color:#334155;background:#f8fafc;border:1px dashed #94a3b8;padding:6px 8px;border-radius:4px;">
        <strong>Quarantine Notice:</strong> The replaced defective item(s) listed above are quarantined out of sellable stock until verified in full working condition by an authorized mechanic or physically replaced by the supplier.
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:28px;font-size:10.5px;font-weight:700;">
        <div style="border-top:1px solid #000;width:190px;padding-top:4px;text-align:center;">Customer Signature</div>
        <div style="border-top:1px solid #000;width:200px;padding-top:4px;text-align:center;">For ${esc(compName)} (Authorized Signatory)</div>
      </div>
    </div>
  `;
}

// ── Helper: Standalone Pure JS 1D Barcode SVG Generator (Code 39 High Contrast Compact) ──
window.generateBarcodeSVG = function (text, height = 36, showText = true, textColor = '#dc2626') {
  if (!text) return '';
  const raw = String(text).toUpperCase().replace(/[^A-Z0-9\-\.\ \$\/\+\%]/g, '-');
  const str = '*' + raw + '*';
  const patterns = {
    '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000',
    '4': '000110001', '5': '100110000', '6': '001110000', '7': '000100101',
    '8': '100100100', '9': '001100100', 'A': '100001001', 'B': '001001001',
    'C': '101001000', 'D': '000011001', 'E': '100011000', 'F': '001011000',
    'G': '000001101', 'H': '100001100', 'I': '001001100', 'J': '000011100',
    'K': '100000011', 'L': '001000011', 'M': '101000010', 'N': '000010011',
    'O': '100010010', 'P': '001010010', 'Q': '000000111', 'R': '100000110',
    'S': '001000110', 'T': '000010110', 'U': '110000001', 'V': '011000001',
    'W': '111000000', 'X': '010010001', 'Y': '110010000', 'Z': '011010000',
    '-': '010000101', '.': '110000100', ' ': '011000100', '*': '010010100',
    '$': '010101000', '/': '010100010', '+': '010001010', '%': '000101010'
  };

  const narrow = 1.2;
  const wide = 2.8;
  const gap = 1.4;
  const quietZone = 10;

  let x = quietZone;
  let rectsHtml = '';

  for (let c = 0; c < str.length; c++) {
    const pat = patterns[str[c]] || patterns['-'];
    for (let i = 0; i < 9; i++) {
      const isBar = (i % 2 === 0);
      const isWide = (pat[i] === '1');
      const w = isWide ? wide : narrow;
      if (isBar) {
        rectsHtml += `<rect x="${x.toFixed(1)}" y="3" width="${w.toFixed(1)}" height="${height}" fill="#000000" />`;
      }
      x += w;
    }
    x += gap;
  }

  const svgWidth = Math.ceil(x + quietZone);
  const svgHeight = height + (showText ? 18 : 6);
  const bgHtml = `<rect width="${svgWidth}" height="${svgHeight}" fill="#ffffff" rx="3" />`;
  const textHtml = showText ? `<text x="${(svgWidth / 2).toFixed(1)}" y="${height + 14}" font-family="Consolas, 'Courier New', monospace" font-size="13" font-weight="900" letter-spacing="1.2" text-anchor="middle" fill="${textColor || '#dc2626'}">${esc(raw)}</text>` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" style="display:inline-block;vertical-align:middle;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:2px;max-width:260px;max-height:46px;box-shadow:0 1px 2px rgba(0,0,0,0.05);">${bgHtml}${rectsHtml}${textHtml}</svg>`;
};

// ── Helper: Standalone Local QR Code Generator (Genuine ISO/IEC 18004 Byte-Mode SVG, EC Level M) ──
window.generateQRCodeSVG = function (text, size = 80) {
  const inputStr = String(text || 'https://manageetha.in').trim() || 'https://manageetha.in';

  // Encode UTF-8 bytes
  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return bytes;
  }

  // GF(256) with primitive polynomial 0x11D
  const GF_EXP = new Array(512).fill(0);
  const GF_LOG = new Array(256).fill(0);
  let gfX = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = gfX;
    GF_LOG[gfX] = i;
    gfX <<= 1;
    if (gfX & 0x100) gfX ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }
  function rsGeneratorPoly(ecLen) {
    let gen = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(gen.length + 1).fill(0);
      const alphaI = GF_EXP[i];
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], alphaI);
      }
      gen = next;
    }
    return gen;
  }
  function rsRemainder(dataBytes, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Array(ecLen).fill(0);
    for (let i = 0; i < dataBytes.length; i++) {
      const factor = dataBytes[i] ^ rem[0];
      rem.shift();
      rem.push(0);
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // ISO/IEC 18004 Versions 1..10 Table 9 specs for Error Correction Level M (00)
  // [version, totalCW, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCenters, remBits]
  const QR_M_SPECS = [
    null,
    [1, 26, 10, 1, 16, 0, 0, [], 0],
    [2, 44, 16, 1, 28, 0, 0, [6, 18], 7],
    [3, 70, 26, 1, 44, 0, 0, [6, 22], 7],
    [4, 100, 18, 2, 32, 0, 0, [6, 26], 7],
    [5, 134, 24, 2, 43, 0, 0, [6, 30], 7],
    [6, 172, 16, 4, 27, 0, 0, [6, 34], 7],
    [7, 196, 18, 4, 31, 0, 0, [6, 22, 38], 0],
    [8, 242, 22, 2, 38, 2, 39, [6, 24, 42], 0],
    [9, 292, 22, 3, 36, 2, 37, [6, 26, 46], 0],
    [10, 346, 26, 4, 43, 1, 44, [6, 28, 50], 0]
  ];

  const payload = toUtf8Bytes(inputStr);
  let chosen = null;
  for (let v = 1; v <= 10; v++) {
    const spec = QR_M_SPECS[v];
    const totalDataCW = spec[3] * spec[4] + spec[5] * spec[6];
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + payload.length * 8;
    if (neededBits <= totalDataCW * 8) {
      chosen = spec;
      break;
    }
  }
  const truncatedBytes = chosen ? payload : payload.slice(0, 213);
  if (!chosen) chosen = QR_M_SPECS[10];

  const version = chosen[0];
  const ecPerBlock = chosen[2];
  const g1Blocks = chosen[3];
  const g1Data = chosen[4];
  const g2Blocks = chosen[5];
  const g2Data = chosen[6];
  const alignPos = chosen[7];
  const totalDataCW = g1Blocks * g1Data + g2Blocks * g2Data;
  const countBits = version <= 9 ? 8 : 16;

  // Build data bitstream: mode 0100 + count + payload bytes + terminator + byte align + pad 0xEC/0x11
  const bitBuf = [];
  function pushBits(val, len) {
    for (let i = len - 1; i >= 0; i--) {
      bitBuf.push((val >>> i) & 1);
    }
  }
  pushBits(0b0100, 4);
  pushBits(truncatedBytes.length, countBits);
  for (let i = 0; i < truncatedBytes.length; i++) {
    pushBits(truncatedBytes[i], 8);
  }
  const maxDataBits = totalDataCW * 8;
  const termLen = Math.min(4, maxDataBits - bitBuf.length);
  pushBits(0, termLen);
  while (bitBuf.length % 8 !== 0) bitBuf.push(0);
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bitBuf.length < maxDataBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const dataCodewords = [];
  for (let i = 0; i < bitBuf.length; i += 8) {
    let byteVal = 0;
    for (let b = 0; b < 8; b++) {
      byteVal = (byteVal << 1) | bitBuf[i + b];
    }
    dataCodewords.push(byteVal);
  }

  // Split into blocks & compute Reed-Solomon EC blocks
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1Blocks; i++) {
    const blk = dataCodewords.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i++) {
    const blk = dataCodewords.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecPerBlock));
  }

  // Interleave data codewords, then EC codewords
  const interleaved = [];
  const maxBlockData = Math.max(g1Data, g2Data);
  for (let col = 0; col < maxBlockData; col++) {
    for (let blk = 0; blk < dataBlocks.length; blk++) {
      if (col < dataBlocks[blk].length) interleaved.push(dataBlocks[blk][col]);
    }
  }
  for (let col = 0; col < ecPerBlock; col++) {
    for (let blk = 0; blk < ecBlocks.length; blk++) {
      interleaved.push(ecBlocks[blk][col]);
    }
  }

  const allBits = [];
  for (let i = 0; i < interleaved.length; i++) {
    for (let b = 7; b >= 0; b--) {
      allBits.push((interleaved[i] >>> b) & 1);
    }
  }
  for (let i = 0; i < chosen[8]; i++) allBits.push(0);

  // Build N x N module matrix
  const N = version * 4 + 17;
  const base = Array.from({ length: N }, () => Array(N).fill(0));
  const isFunc = Array.from({ length: N }, () => Array(N).fill(false));

  function setFunc(r, c, val) {
    if (r >= 0 && r < N && c >= 0 && c < N) {
      base[r][c] = val ? 1 : 0;
      isFunc[r][c] = true;
    }
  }

  function drawFinder(centerR, centerC) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const rr = centerR + dy;
        const cc = centerC + dx;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        const dist = Math.max(Math.abs(dy), Math.abs(dx));
        const dark = dist !== 2 && dist !== 4;
        setFunc(rr, cc, dark);
      }
    }
  }

  drawFinder(3, 3);
  drawFinder(3, N - 4);
  drawFinder(N - 4, 3);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  if (alignPos.length > 0) {
    for (let i = 0; i < alignPos.length; i++) {
      for (let j = 0; j < alignPos.length; j++) {
        const r = alignPos[i], c = alignPos[j];
        if ((i === 0 && j === 0) || (i === 0 && j === alignPos.length - 1) || (i === alignPos.length - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            setFunc(r + dy, c + dx, Math.max(Math.abs(dy), Math.abs(dx)) !== 1);
          }
        }
      }
    }
  }

  // Dark module & reserve format info strips
  setFunc(N - 8, 8, 1);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][N - 1 - i] = true;
  }
  for (let i = 0; i < 7; i++) {
    isFunc[N - 1 - i][8] = true;
  }

  // Version info (18-bit BCH(18,6) with G = 0x1F25) for versions >= 7
  if (version >= 7) {
    let remV = version << 12;
    for (let i = 5; i >= 0; i--) {
      if ((remV >>> (i + 12)) & 1) {
        remV ^= (0x1f25 << i);
      }
    }
    const verBits = (version << 12) | remV;
    for (let i = 0; i < 18; i++) {
      const bit = (verBits >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = N - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place zig-zag data/EC bits
  let bitIdx = 0;
  let dirUp = true;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < N; step++) {
      const r = dirUp ? (N - 1 - step) : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!isFunc[r][c]) {
          base[r][c] = bitIdx < allBits.length ? allBits[bitIdx] : 0;
          bitIdx++;
        }
      }
    }
    dirUp = !dirUp;
  }

  function applyMaskAndFormat(maskId) {
    const mat = base.map(row => row.slice());
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!isFunc[r][c]) {
          let inv = false;
          switch (maskId) {
            case 0: inv = ((r + c) % 2) === 0; break;
            case 1: inv = (r % 2) === 0; break;
            case 2: inv = (c % 3) === 0; break;
            case 3: inv = ((r + c) % 3) === 0; break;
            case 4: inv = ((Math.floor(r / 2) + Math.floor(c / 3)) % 2) === 0; break;
            case 5: inv = ((r * c) % 2 + (r * c) % 3) === 0; break;
            case 6: inv = ((((r * c) % 2) + ((r * c) % 3)) % 2) === 0; break;
            case 7: inv = ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0; break;
          }
          if (inv) mat[r][c] ^= 1;
        }
      }
    }

    // Format info: EC Level M (00) + 3-bit maskId -> BCH(15,5) G = 0x537, mask 0x5412
    const data5 = maskId & 7; // (0 << 3) | maskId
    let remF = data5 << 10;
    for (let i = 4; i >= 0; i--) {
      if ((remF >>> (i + 10)) & 1) {
        remF ^= (0x537 << i);
      }
    }
    const fmt = ((data5 << 10) | remF) ^ 0x5412;

    // Copy 1: top-left around finder (MSB 14 at (8,0) .. LSB 0 at (0,8))
    for (let i = 0; i <= 5; i++) mat[8][i] = (fmt >>> (14 - i)) & 1;
    mat[8][7] = (fmt >>> 8) & 1;
    mat[8][8] = (fmt >>> 7) & 1;
    mat[7][8] = (fmt >>> 6) & 1;
    for (let i = 0; i <= 5; i++) mat[5 - i][8] = (fmt >>> (5 - i)) & 1;

    // Copy 2: bottom-left vertical (MSB 14 at (N-1,8) .. bit 8 at (N-7,8)) & top-right horizontal (bit 7 at (8,N-8) .. LSB 0 at (8,N-1))
    for (let i = 0; i < 7; i++) mat[N - 1 - i][8] = (fmt >>> (14 - i)) & 1;
    for (let i = 0; i < 8; i++) mat[8][N - 8 + i] = (fmt >>> (7 - i)) & 1;

    return mat;
  }

  function penaltyScore(mat) {
    let score = 0;
    // Rule 1: 5+ consecutive same color in rows & cols
    for (let r = 0; r < N; r++) {
      let runC = 1, last = mat[r][0];
      for (let c = 1; c < N; c++) {
        if (mat[r][c] === last) { runC++; }
        else { if (runC >= 5) score += 3 + (runC - 5); runC = 1; last = mat[r][c]; }
      }
      if (runC >= 5) score += 3 + (runC - 5);
    }
    for (let c = 0; c < N; c++) {
      let runR = 1, last = mat[0][c];
      for (let r = 1; r < N; r++) {
        if (mat[r][c] === last) { runR++; }
        else { if (runR >= 5) score += 3 + (runR - 5); runR = 1; last = mat[r][c]; }
      }
      if (runR >= 5) score += 3 + (runR - 5);
    }
    // Rule 2: 2x2 same-color blocks
    for (let r = 0; r < N - 1; r++) {
      for (let c = 0; c < N - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
      }
    }
    // Rule 3: 1:1:3:1:1 finder-like ratio with 4 light quiet modules
    for (let r = 0; r < N; r++) {
      for (let c = 0; c <= N - 11; c++) {
        const p1 = mat[r][c] && !mat[r][c+1] && mat[r][c+2] && mat[r][c+3] && mat[r][c+4] && !mat[r][c+5] && mat[r][c+6] && !mat[r][c+7] && !mat[r][c+8] && !mat[r][c+9] && !mat[r][c+10];
        const p2 = !mat[r][c] && !mat[r][c+1] && !mat[r][c+2] && !mat[r][c+3] && mat[r][c+4] && !mat[r][c+5] && mat[r][c+6] && mat[r][c+7] && mat[r][c+8] && !mat[r][c+9] && mat[r][c+10];
        if (p1 || p2) score += 40;
      }
    }
    for (let c = 0; c < N; c++) {
      for (let r = 0; r <= N - 11; r++) {
        const p1 = mat[r][c] && !mat[r+1][c] && mat[r+2][c] && mat[r+3][c] && mat[r+4][c] && !mat[r+5][c] && mat[r+6][c] && !mat[r+7][c] && !mat[r+8][c] && !mat[r+9][c] && !mat[r+10][c];
        const p2 = !mat[r][c] && !mat[r+1][c] && !mat[r+2][c] && !mat[r+3][c] && mat[r+4][c] && !mat[r+5][c] && mat[r+6][c] && mat[r+7][c] && mat[r+8][c] && !mat[r+9][c] && mat[r+10][c];
        if (p1 || p2) score += 40;
      }
    }
    // Rule 4: dark module balance around 50%
    let dark = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (mat[r][c]) dark++;
    const pct = (dark * 100) / (N * N);
    const prev5 = Math.floor(pct / 5) * 5;
    const next5 = Math.ceil(pct / 5) * 5;
    score += (Math.min(Math.abs(prev5 - 50), Math.abs(next5 - 50)) / 5) * 10;
    return score;
  }

  let bestMatrix = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const cand = applyMaskAndFormat(m);
    const s = penaltyScore(cand);
    if (s < bestScore) {
      bestScore = s;
      bestMatrix = cand;
    }
  }

  const margin = 3;
  const viewSize = N + margin * 2;
  let dPath = '';
  for (let r = 0; r < N; r++) {
    let c = 0;
    while (c < N) {
      if (bestMatrix[r][c]) {
        const startC = c;
        while (c < N && bestMatrix[r][c]) c++;
        dPath += `M${startC + margin} ${r + margin}h${c - startC}v1h-${c - startC}z`;
      } else {
        c++;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" style="display:inline-block;vertical-align:middle;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><path d="${dPath}" fill="#000000"/></svg>`;
};

// ── Helper: Print Tax Invoice (Dual Copies: Original & Customer Copy) ──
function printTaxInvoice(sale, items, payments = [], returns = [], existingWin = null) {
  let printWin = existingWin;
  if (!printWin || printWin.closed) {
    printWin = window.open('', '_blank', 'width=950,height=1050');
  }
  if (!printWin) {
    if (typeof showToast === 'function') showToast("⚠️ Pop-up window was blocked by your browser! Please allow pop-ups for this website.", "warning");
    return;
  }
  const compMeta = window.resolveCompanyPrintMeta ? window.resolveCompanyPrintMeta(sale.company_id || null, sale) : null;
  const compIdToFind = sale.company_id || (selectedCompanyId && selectedCompanyId !== "all" ? parseInt(selectedCompanyId) : 1);
  const compList = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
  const matchedComp = compMeta?.matchedComp || compList.find(c => c.id == compIdToFind) || compList[0] || {};
  const returnsList = (returns && returns.length > 0) ? returns : (sale.returns || []);
  const wrMeta = extractWarrantyReplacementMeta(sale);
  const websiteUrl = compMeta?.websiteUrl || matchedComp.website || sale.company_website || sale.website || 'https://manageetha.in';

  const compName = compMeta?.compName || matchedComp.name || sale.company_name || 'Business ERP';
  const fullAddrStr = compMeta?.fullAddrStr || matchedComp.address || sale.company_address || '—';
  const compGstin = compMeta?.compGstin || matchedComp.gstin || sale.company_gstin || '—';
  const compState = compMeta?.compState || (matchedComp.state ? `${matchedComp.state}${matchedComp.state_code ? `, Code: ${matchedComp.state_code}` : ''}` : (sale.company_state || '—'));
  const compPhone = compMeta?.compPhone || matchedComp.phone || matchedComp.contact_no || sale.company_phone || sale.company_cell || '—';
  const compEmail = compMeta?.compEmail || matchedComp.email || matchedComp.contact_email || sale.company_email || '—';
  const compHsn = compMeta?.compHsn || matchedComp.hsn_code || sale.company_hsn || '';

  const bankName = compMeta?.bankName || matchedComp.bank_name || sale.bank_name || 'STATE BANK OF INDIA';
  const bankAcName = compMeta?.bankAcName || matchedComp.account_name || matchedComp.account_holder_name || compName;
  const bankAcNo = compMeta?.bankAcNo || matchedComp.bank_account || matchedComp.account_number || matchedComp.ac_no || sale.bank_account || '42262088984';
  const bankIfsc = compMeta?.bankIfsc || matchedComp.bank_ifsc || matchedComp.ifsc_code || matchedComp.ifsc || sale.bank_ifsc || 'SBIN000907';
  const bankBranch = compMeta?.bankBranch || matchedComp.bank_branch || matchedComp.branch_name || matchedComp.branch || sale.bank_branch || 'RAMACHANDRAPURAM';

  const custName = sale.customer_name || sale.cust_name || 'Counter Customer';
  const village = sale.village || sale.company_city || 'MANDAPALLI';
  const mandal = sale.mandal || '';
  const cell = sale.cell_phone || sale.cust_phone || '—';
  const custGstin = sale.customer_gstin || sale.cust_gstin || '';

  // Calculate scaling ratio for Tax Invoice if grand_total was overridden/adjusted
  const invGrand = parseFloat(sale.grand_total || 0);
  const itemsSum = items.reduce((acc, i) => acc + parseFloat(i.total || (parseFloat(i.rate || 0) * (parseInt(i.quantity) || 1) * (1 + (parseFloat(i.gst_rate || 18) / 100)))), 0);
  const taxRatio = (itemsSum > 0 && Math.abs(invGrand - itemsSum) > 0.5) ? (invGrand / itemsSum) : 1;

  // HSN Tax Breakdown Map
  const hsnMap = {};
  items.forEach(it => {
    const code = it.hsn_code || it.hsn_sac || compHsn || '84328020';
    if (!hsnMap[code]) {
      hsnMap[code] = { code, taxable: 0, cgstRate: (it.gst_rate || 18) / 2, cgstAmt: 0, sgstRate: (it.gst_rate || 18) / 2, sgstAmt: 0, totalTax: 0 };
    }
    const rawTaxable = parseFloat(it.taxable_value || (parseFloat(it.rate || 0) * (parseInt(it.quantity) || 1)));
    const lineTaxable = rawTaxable * taxRatio;
    const lineTax = (lineTaxable * (it.gst_rate || 18)) / 100;
    hsnMap[code].taxable += lineTaxable;
    hsnMap[code].cgstAmt += lineTax / 2;
    hsnMap[code].sgstAmt += lineTax / 2;
    hsnMap[code].totalTax += lineTax;
  });

  const hsnRowsHtml = Object.values(hsnMap).map(h => `
    <tr>
      <td>${esc(h.code)}</td>
      <td style="text-align:right;">${h.taxable.toFixed(2)}</td>
      <td style="text-align:center;">${h.cgstRate.toFixed(2)}%</td>
      <td style="text-align:right;">${h.cgstAmt.toFixed(2)}</td>
      <td style="text-align:center;">${h.sgstRate.toFixed(2)}%</td>
      <td style="text-align:right;">${h.sgstAmt.toFixed(2)}</td>
      <td style="text-align:right;">${h.totalTax.toFixed(2)}</td>
    </tr>
  `).join("");

  const totalTaxable = items.reduce((acc, i) => acc + (parseFloat(i.taxable_value || (parseFloat(i.rate || 0) * (parseInt(i.quantity) || 1))) * taxRatio), 0);
  const totalTax = items.reduce((acc, i) => acc + (((parseFloat(i.taxable_value || (parseFloat(i.rate || 0) * (parseInt(i.quantity) || 1))) * taxRatio) * (i.gst_rate || 18)) / 100), 0);

  const discountAmt = parseFloat(sale.discount_amount || 0);
  const discType = sale.discount_type || 'flat';
  const discVal = parseFloat(sale.discount_value || 0);
  const invGrandTotal = parseFloat(sale.grand_total || 0);
  const subtotalBeforeOverallDisc = Math.round((invGrandTotal + discountAmt) * 100) / 100;

  const hasDiscount = items.some(it => parseFloat(it.discount !== undefined ? it.discount : (it.discount_percent || 0)) > 0);
  const curUserObj = (typeof getUser === 'function' ? getUser() : null) || (typeof currentUser !== 'undefined' && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem('erp_user') || '{}');
  const loggedInUserName = curUserObj.name || curUserObj.full_name || curUserObj.username || 'manaswini';

  const itemRowsHtml = items.map((it, idx) => {
    const rawTaxable = parseFloat(it.taxable_value !== undefined ? it.taxable_value : (parseFloat(it.rate || 0) * (parseInt(it.quantity) || 1)));
    const lineTaxable = Math.round((rawTaxable * taxRatio) * 100) / 100;
    const gstRate = parseFloat(it.gst_rate || 18);
    const lineTax = (lineTaxable * gstRate) / 100;
    const qty = parseInt(it.quantity) || 1;
    const rateExclTax = lineTaxable / qty;
    const rateInclTax = (lineTaxable + lineTax) / qty;
    const rawSn = it.serial_number ? String(it.serial_number).trim() : '';
    const hasSn = rawSn && rawSn !== '—' && rawSn.toUpperCase() !== 'NA' && rawSn.toUpperCase() !== 'N/A';
    const prodNameStr = esc(it.description || it.product_name || 'Item');
    const modelStr = (it.model || it.model_name) ? ` / ${esc(it.model || it.model_name)}` : '';
    const unitStr = esc(it.unit || 'NOS');
    const discVal = parseFloat(it.discount !== undefined ? it.discount : (it.discount_percent || 0));
    const mrpBadge = '';

    const subRowColspan = hasDiscount ? 7 : 6;

    // Suppress chassis/serial number row if item doesn't have an assigned serial number
    const snBadge = hasSn ? `
      <div style="font-size:9.5px;color:#0369a1;margin-top:1px;font-weight:bold;">
        ⚙️ Chassis / Serial No: <span style="font-family:monospace;background:#f1f5f9;padding:0 3px;border-radius:2px;">${esc(rawSn)}</span>
      </div>
    ` : '';

    // For items under 10,000 (standard parts/small items), show unified 'Total Tax Amount' instead of split Sgst/Cgst rows
    const itemUnitVal = Math.max(parseFloat(it.rate || 0), rateExclTax, rateInclTax);
    const isLessThan10k = itemUnitVal < 10000;

    const taxSubRowHtml = isLessThan10k ? `
      <tr>
        <td></td>
        <td colspan="${subRowColspan}" style="text-align:right;font-style:italic;font-size:9.5px;padding:1px 5px;color:#334155;">Total Tax Amount</td>
        <td style="text-align:right;font-size:9.5px;padding:1px 5px;font-weight:600;">${lineTax.toFixed(2)}</td>
      </tr>
    ` : `
      <tr>
        <td></td>
        <td colspan="${subRowColspan}" style="text-align:right;font-style:italic;font-size:9.5px;padding:1px 5px;">Sgst<br>Cgst</td>
        <td style="text-align:right;font-size:9.5px;padding:1px 5px;">${(lineTax / 2).toFixed(2)}<br>${(lineTax / 2).toFixed(2)}</td>
      </tr>
    `;

    return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td>
          <div style="font-weight:bold;font-size:11px;">${prodNameStr}${modelStr}${mrpBadge}</div>
          ${snBadge}
        </td>
        <td style="text-align:center;">${esc(it.hsn_code || it.hsn_sac || compHsn || '84328020')}</td>
        <td style="text-align:center;"><b>${it.quantity}</b></td>
        <td style="text-align:center;font-weight:bold;">${gstRate}%</td>
        <td style="text-align:right;">${rateExclTax.toFixed(2)}</td>
        <td style="text-align:right;">${rateInclTax.toFixed(2)}</td>
        ${hasDiscount ? `<td style="text-align:center;">${discVal > 0 ? (discVal + '%') : '—'}</td>` : ''}
        <td style="text-align:right;font-weight:bold;">${lineTaxable.toFixed(2)}</td>
      </tr>
      ${taxSubRowHtml}
    `;
  }).join("");

  // Payment Breakdown Summary Table (Strict Single Source)
  const totalPaid = payments.length > 0
    ? payments.reduce((acc, p) => acc + parseFloat(p.amount || 0), 0)
    : parseFloat(sale.paid_amount || 0);

  const uniquePayments = payments.length > 0 ? payments : [
    { payment_date: sale.sale_date, payment_mode: sale.payment_mode, transaction_ref: sale.utr_number || sale.cheque_dd_no || 'POS Entry', amount: sale.paid_amount || sale.advance_amount || 0, cashier_name: sale.created_by_name || sale.cashier_name || loggedInUserName }
  ];

  const payRowsHtml = uniquePayments.map((p, idx) => {
    let dateStr = formatDate(p.payment_date || p.created_at || sale.sale_date);
    let timeStr = '';
    if (p.created_at) {
      const t = new Date(p.created_at);
      if (!isNaN(t.getTime())) {
        timeStr = t.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      }
    } else if (p.payment_time) {
      timeStr = p.payment_time;
    }
    const displayDateTime = timeStr ? `${dateStr} (${timeStr})` : dateStr;
    const receivedBy = p.received_by || p.cashier_name || p.created_by_name || p.user_name || sale.cashier_name || sale.created_by_name || loggedInUserName;
    return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td>${displayDateTime}</td>
        <td style="text-transform:uppercase;font-weight:bold;">${esc(p.payment_mode || 'Cash')} ${p.bank_sub_type ? `(${esc(p.bank_sub_type)})` : ''}</td>
        <td>${esc(p.transaction_ref || p.cheque_dd_no || p.utr_number || '—')}</td>
        <td style="text-align:right;font-weight:bold;color:#15803d;">${formatCurrency(p.amount)}</td>
        <td style="font-weight:600;">${esc(receivedBy)}</td>
      </tr>
    `;
  }).join("");

  const pendingAmt = Math.max(0, parseFloat(sale.grand_total) - totalPaid);
  const invRefStr = sale.invoice_number ? String(sale.invoice_number) : `INV-${sale.id}`;
  const isCancelled = Boolean(sale.is_cancelled || sale.cancelled || String(sale.status || '').toLowerCase() === 'cancelled');
  const cancelReason = String(sale.cancel_reason || '').trim();
  const isInventoryAdded = Boolean(sale.inventory_restored || isCancelled);
  const cancelledAtStr = sale.cancelled_at ? formatDate(sale.cancelled_at) : '';
  const cancelledByStr = String(sale.cancelled_by_name || '').trim();
  const hasLinkedDc = Boolean(sale.challan_number && String(sale.challan_number).trim() !== '' && String(sale.challan_number).toLowerCase() !== 'null');

  const isCompact = items.length > 5;
  const isDense = items.length > 9;
  const densityClass = isDense ? 'dense-invoice' : (isCompact ? 'compact-invoice' : '');

  function renderSingleInvoice(copyTitle, showIncentive = false) {
    const invDateDisplay = formatDate(sale.invoice_date || sale.sale_date);

    return `
      <div class="inv-box ${densityClass}">
        <div style="display:flex;justify-content:space-between;align-items:center;background:${isCancelled ? '#fef2f2' : '#f8fafc'};border-bottom:1px solid #000;padding:2px 8px;">
          <span style="font-weight:bold;font-size:10.5px;color:${isCancelled ? '#b91c1c' : '#15803d'};">${copyTitle}${isCancelled ? ' — ❌ CANCELLED' : ''}</span>
          <span style="font-size:9.5px;font-style:italic;${isCancelled ? 'color:#b91c1c;font-weight:bold;' : ''}">${isCancelled ? 'CANCELLED INVOICE • INVENTORY ADDED' : 'GST Invoice Copy'}</span>
        </div>

        <div style="text-align:center;border-bottom:1px solid #000;padding:3px 0;font-size:15px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;background:${isCancelled ? '#fee2e2' : '#ffffff'};color:${isCancelled ? '#991b1b' : '#000'};">
          TAX INVOICE${isCancelled ? ' (CANCELLED)' : ''}
        </div>

        ${isCancelled ? `
          <div style="border:2px solid #dc2626;background:#fef2f2;color:#991b1b;padding:5px 8px;margin:4px 6px;border-radius:4px;font-size:10px;line-height:1.35;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-weight:bold;font-size:10.5px;color:#b91c1c;">
              <span>❌ STATUS: INVOICE CANCELLED${hasLinkedDc ? ` &amp; DC #${esc(sale.challan_number)} CANCELLED` : ''}</span>
              ${isInventoryAdded ? `<span style="background:#dcfce7;color:#166534;border:1px solid #16a34a;padding:1px 6px;border-radius:3px;font-size:9.5px;">📦 INVENTORY HAS BEEN ADDED</span>` : ''}
            </div>
            <div style="margin-top:3px;color:#7f1d1d;">
              <b>Cancellation Reason / Description:</b> ${esc(cancelReason || 'Cancelled')}
              ${(cancelledByStr || cancelledAtStr) ? `<span style="color:#991b1b;font-size:9px;"> (${cancelledByStr ? `By: ${esc(cancelledByStr)}` : ''}${cancelledByStr && cancelledAtStr ? ' | ' : ''}${cancelledAtStr ? `Date: ${esc(cancelledAtStr)}` : ''})</span>` : ''}
            </div>
          </div>
        ` : ''}

        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #000;padding:3px 10px;background:#ffffff;">
          <div style="font-weight:bold;font-size:11px;color:#15803d;">
            Dated : <b>${invDateDisplay}</b>
          </div>

          <div style="text-align:right;">
            <div style="font-size:8px;font-weight:bold;color:#15803d;margin-bottom:1px;">📷 SCAN FOR SERVICE TICKET</div>
            ${window.generateBarcodeSVG(invRefStr, 28, true)}
          </div>
        </div>

        ${returnsList.length > 0 ? `
          <div style="border: 2px dashed #dc3545; background: #fff5f5; color: #dc3545; font-weight: bold; text-align: center; padding: 4px; margin: 3px 0; border-radius: 4px; font-size: 10px;">
            ⚠️ NOTICE: PRODUCT(S) RETURNED AGAINST THIS INVOICE. SEE ATTACHED PAGE 3 FOR SALES RETURN & REFUND VOUCHER DETAILS.
          </div>
        ` : ''}

        <table class="header-table">
          <tr>
            <td style="width:50%;">
              <div class="address-box">
                ${window.renderPrintCompanyBlock(sale, `
                  <div class="comp-title">${esc(compName)}</div>
                  <div>GSTIN/UIN: <b>${esc(compGstin)}</b></div>
                  <div>State Name : <b>${esc(compState)}</b></div>
                  <div>Contact no: <b>${esc(compPhone)}</b></div>
                  <div>E-Mail : <b>${esc(compEmail)}</b></div>
                  <div>Address: <b>${esc(fullAddrStr)}</b></div>
                `, { size: 54, alignItems: 'flex-start' })}
              </div>
            </td>
            <td style="width:50%;">
              <table style="width:100%;font-size:10px;border-collapse:collapse;" cellPadding="1">
                <tr><td>Invoice No.<br><b>${esc(invRefStr)}</b></td><td>Dated<br><b>${invDateDisplay}</b></td></tr>
                <tr><td>Delivery Note<br><b>${esc(sale.delivery_note || (sale.challan_number && String(sale.challan_number).toLowerCase() !== 'null' ? 'DC #' + sale.challan_number : '—'))}</b></td><td>Mode/Terms of Payment<br><b>${esc(String(sale.payment_mode || 'CASH').toUpperCase())}</b>${wrMeta.warrantySubLine ? `<div style="font-size:8.5px;font-weight:700;color:#4f46e5;margin-top:1px;">${esc(wrMeta.warrantySubLine)}</div>` : ''}</td></tr>
                <tr><td>Reference No. & Date<br><b>${esc(sale.utr_number || sale.cheque_dd_no || '—')}</b></td><td>Lead Generated By<br><b>${esc(sale.lead_generated_by || '—')}</b></td></tr>
                <tr><td>Transport Vehicle No.<br><b>${esc(sale.motor_vehicle_no || sale.transporter_vehicle_no || '—')}</b></td><td>Dispatched By/Through<br><b>${esc(sale.dispatched_through || sale.transporter_name || 'Direct')}</b></td></tr>
                <tr><td>Destination<br><b>${esc(sale.destination || [village, mandal].filter(v => v && v !== '—').join(', ') || '—')}</b></td><td>Delivery Note Date<br><b>${sale.delivery_note_date ? formatDate(sale.delivery_note_date) : (sale.challan_number ? formatDate(sale.sale_date) : '—')}</b></td></tr>
              </table>
            </td>
          </tr>
        </table>

        <div class="party-grid">
          <div class="party-box">
            <div class="party-title">Consignee (Ship to)</div>
            <div style="font-weight:bold;font-size:11px;">${esc(custName)}</div>
            ${sale.father_name && sale.father_name !== '—' ? `<div>Father: ${esc(sale.father_name)}</div>` : ''}
            <div>${esc(village)} ${mandal ? `, ${esc(mandal)}` : ''}</div>
            <div>CELL: <b>${esc(cell)}</b></div>
            ${custGstin ? `<div style="font-weight:bold;color:#15803d;margin-top:1px;">GSTIN / UIN: ${esc(custGstin)}</div>` : ''}
            <div>State Name: Andhra Pradesh, Code: 37</div>
          </div>
          <div class="party-box">
            <div class="party-title">Buyer (Bill to)</div>
            <div style="font-weight:bold;font-size:11px;">${esc(custName)}</div>
            ${sale.father_name && sale.father_name !== '—' ? `<div>Father: ${esc(sale.father_name)}</div>` : ''}
            <div>${esc(village)} ${mandal ? `, ${esc(mandal)}` : ''}</div>
            <div>CELL: <b>${esc(cell)}</b></div>
            ${custGstin ? `<div style="font-weight:bold;color:#15803d;margin-top:1px;">GSTIN / UIN: ${esc(custGstin)}</div>` : ''}
            <div>State Name: Andhra Pradesh, Code: 37</div>
          </div>
        </div>

        <table class="items-table">
          <thead>
            <tr>
              <th style="width:28px;">Sl No.</th>
              <th>Description of Goods</th>
              <th style="width:68px;">HSN/SAC</th>
              <th style="width:48px;">Quantity</th>
              <th style="width:42px;">GST %</th>
              <th style="width:62px;">Rate (Excl)</th>
              <th style="width:62px;">Rate (Incl Tax)</th>
              ${hasDiscount ? `<th style="width:42px;">Disc. %</th>` : ''}
              <th style="width:78px;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHtml}
            ${discountAmt > 0 ? `
              <tr style="background:#f8fafc;font-size:10px;font-weight:600;">
                <td colspan="3" style="text-align:right;">Subtotal (Before Discount):</td>
                <td style="text-align:center;">${items.reduce((a, i) => a + (parseInt(i.quantity) || 1), 0)} NOS</td>
                <td colspan="${hasDiscount ? 4 : 3}"></td>
                <td style="text-align:right;font-size:11px;">₹${subtotalBeforeOverallDisc.toFixed(2)}</td>
              </tr>
              <tr style="background:#fffbeb;font-size:10px;font-weight:700;color:#b45309;">
                <td colspan="${hasDiscount ? 8 : 7}" style="text-align:right;">
                  🏷️ Discount ${discType === 'percent' && discVal > 0 ? `(${discVal}%)` : ''}:
                </td>
                <td style="text-align:right;color:#b45309;font-size:11px;">-₹${discountAmt.toFixed(2)}</td>
              </tr>
            ` : ''}
            <tr class="total-row">
              <td colspan="3" style="text-align:right;">${discountAmt > 0 ? 'Net Invoice Total:' : 'Total:'}</td>
              <td style="text-align:center;">${items.reduce((a, i) => a + (parseInt(i.quantity) || 1), 0)} NOS</td>
              <td colspan="${hasDiscount ? 4 : 3}"></td>
              <td style="text-align:right;font-size:12px;font-weight:bold;color:#15803d;">₹${invGrandTotal.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <div style="padding:4px 6px;border-bottom:1px solid #000;font-size:10px;">
          Amount Chargeable (in words) : <b>${numberToWordsINR(sale.grand_total)}</b>
        </div>

        <!-- HSN TAX BREAKDOWN TABLE -->
        <table class="hsn-table">
          <thead>
            <tr>
              <th rowspan="2">HSN/SAC</th>
              <th rowspan="2">Taxable Value</th>
              <th colspan="2">CGST</th>
              <th colspan="2">SGST/UTGST</th>
              <th rowspan="2">Total Tax Amount</th>
            </tr>
            <tr>
              <th>Rate</th><th>Amount</th>
              <th>Rate</th><th>Amount</th>
            </tr>
          </thead>
          <tbody>
            ${hsnRowsHtml}
            <tr style="font-weight:bold;background:#f8f8f8;">
              <td>Total</td>
              <td style="text-align:right;">${totalTaxable.toFixed(2)}</td>
              <td></td><td style="text-align:right;">${(totalTax / 2).toFixed(2)}</td>
              <td></td><td style="text-align:right;">${(totalTax / 2).toFixed(2)}</td>
              <td style="text-align:right;">${totalTax.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <div style="padding:4px 6px;border-bottom:1.5px solid #000;font-size:10px;">
          Tax Amount (in words) : <b>${numberToWordsINR(totalTax)}</b>
        </div>

        <!-- CONSOLIDATED PAYMENT HISTORY TABLE -->
        <div style="padding:3px 6px;font-weight:bold;font-size:10.5px;background:#f0fdf4;color:#15803d;border-bottom:1px solid #000;">
          💳 CONSOLIDATED PAYMENT TRANSACTIONS
        </div>
        <table class="pay-table">
          <thead>
            <tr>
              <th style="width:32px;">S.No</th>
              <th style="width:105px;">Payment Date</th>
              <th style="width:105px;">Payment Mode</th>
              <th>Ref / UTR / Cheque #</th>
              <th style="width:95px;">Amount Paid</th>
              <th style="width:105px;">Received By</th>
            </tr>
          </thead>
          <tbody>
            ${payRowsHtml}
          </tbody>
        </table>

        <div style="padding:4px 6px;background:#fffbe6;border-bottom:1.5px solid #000;display:flex;justify-content:space-between;font-size:11px;font-weight:bold;">
          <div>Invoice Grand Total: ₹${invGrandTotal.toFixed(2)}${discountAmt > 0 ? ` <span style="font-size:10px;color:#b45309;font-weight:600;">(Discount: -₹${discountAmt.toFixed(2)})</span>` : ''}</div>
          <div style="color:#15803d;">Paid Amount: ₹${totalPaid.toFixed(2)}</div>
          <div style="color:${pendingAmt > 0 ? '#b91c1c' : '#15803d'};">
            ${pendingAmt > 0 ? `⚠️ Pending Balance: ₹${pendingAmt.toFixed(2)}` : `✅ FULLY PAID`}
          </div>
        </div>

        ${sale.lead_generated_by ? `
          <div style="padding:4px 6px;background:#fef2f2;border-bottom:1px solid #000;font-size:10px;color:#991b1b;">
            👤 <b>Lead Generated By:</b> ${esc(sale.lead_generated_by)}${showIncentive && sale.lead_incentive_amount ? ` | 💰 <b>Released Lead Incentive:</b> ₹${parseFloat(sale.lead_incentive_amount || 0).toFixed(2)}` : ''}
          </div>
        ` : ''}

        <!-- BANK DETAILS, WEBSITE BARCODE & SIGNATURE -->
        <div class="bottom-grid" style="display:grid;grid-template-columns:1.2fr 1fr;border-bottom:1.5px solid #000;">
          <!-- LEFT BOX: BANK DETAILS & TERMS -->
          <div class="bottom-box" style="padding:5px 7px;border-right:1px solid #000;">
            <div style="font-weight:bold;margin-bottom:2px;color:#15803d;font-size:10px;">Company's Bank Details : ${esc(bankName)}</div>
            <div style="font-size:9.5px;line-height:1.25;">
              <div>A/c Holder's Name : <b>${esc(bankAcName)}</b></div>
              <div>Bank Name : <b>${esc(bankName)}${bankAcNo ? ` (A/c ${esc(bankAcNo)})` : ''}</b></div>
              <div>A/c No. : <b>${esc(bankAcNo)}</b> | IFS Code : <b>${esc(bankIfsc)}</b></div>
              <div>Branch : <b>${esc(bankBranch)}</b></div>
            </div>

            <div style="margin-top:4px;font-weight:bold;text-decoration:underline;font-size:9.5px;">Terms & Conditions:</div>
            <div style="white-space:pre-line;font-size:8.5px;color:#333;margin-top:1px;line-height:1.2;">${esc(formatSaleTermsWithWarranty(sale.terms_conditions, wrMeta.warrantySubLine, '1. All goods supplied in good working condition.\n2. Payment terms as agreed upon.\n3. Warranty as per manufacturer norms.'))}</div>
            ${(isCancelled && showIncentive) ? `
              <div style="margin-top:5px;padding:4px 6px;background:#fffbeb;border:1.5px solid #d97706;border-radius:4px;font-size:8.5px;color:#78350f;line-height:1.3;">
                <div style="font-weight:bold;text-decoration:underline;color:#92400e;">Note / Terms (Company Copy — Return &amp; Store Verification):</div>
                <div>Item should be checked while returned with full condition. Physical stock should be present in the inventory at the store.</div>
              </div>
            ` : ''}
          </div>

          <!-- RIGHT BOX: QR CODE & SIGNATURES -->
          <div class="bottom-box" style="padding:5px 7px;display:flex;flex-direction:column;justify-content:space-between;">
            <!-- WEBSITE QR CODE -->
            <div style="padding:4px 7px;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;display:flex;align-items:center;gap:8px;margin-bottom:6px;">
              <div>
                ${window.generateQRCodeSVG(websiteUrl, isDense ? 54 : (isCompact ? 58 : 64))}
              </div>
              <div>
                <div style="font-weight:bold;font-size:9.5px;color:#15803d;margin-bottom:1px;">🌐 Official Company Website</div>
                <div style="font-size:8.5px;color:#475569;">Scan QR code with smartphone:</div>
                <div style="font-size:9px;font-weight:bold;color:#0284c7;margin-top:1px;">${esc(websiteUrl)}</div>
              </div>
            </div>

            <!-- DUAL SIGNATURES BLOCK -->
            <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:auto;padding-top:2px;">
              <div style="text-align:center;min-width:100px;">
                <div style="height:22px;"></div>
                <div style="border-top:1px solid #000;padding-top:2px;font-weight:bold;font-size:9.5px;">Customer Signature</div>
              </div>

              <div style="text-align:right;min-width:120px;">
                <div style="font-size:9.5px;margin-bottom:1px;">for <b>${esc(compName)}</b></div>
                <div style="height:20px;"></div>
                <div style="border-top:1px solid #000;padding-top:2px;font-weight:bold;font-size:9.5px;">Authorised Signatory</div>
              </div>
            </div>
          </div>
        </div>

        <div style="text-align:center;font-size:9px;padding:3px;font-style:italic;">
          This is a Computer Generated Invoice
        </div>
      </div>
    `;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Tax Invoice #${sale.invoice_number || sale.id}</title>
      <style>
        @page { size: A4 portrait; margin: 4mm 5mm; }
        * { box-sizing: border-box; }
        body { font-family: 'Times New Roman', Times, serif, sans-serif; font-size: 10.5px; color: #000; background: #fff; margin: 0; padding: 6px; line-height: 1.25; }
        .inv-box { border: 1.5px solid #000; padding: 0; max-width: 820px; margin: 0 auto 12px auto; background: #fff; page-break-inside: avoid; break-inside: avoid; }
        .inv-title { font-size: 15px; font-weight: bold; text-align: center; border-bottom: 1.5px solid #000; padding: 3px; text-transform: uppercase; }
        
        .header-table { width: 100%; border-collapse: collapse; border-bottom: 1.5px solid #000; }
        .header-table td { vertical-align: top; padding: 3px 5px; border-right: 1px solid #000; font-size: 10px; }
        .header-table td:last-child { border-right: none; }
        
        .address-box { font-size: 10px; line-height: 1.25; }
        .comp-title { font-size: 13px; font-weight: bold; margin-bottom: 2px; }
        
        .party-grid { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1.5px solid #000; }
        .party-box { padding: 3px 6px; border-right: 1px solid #000; font-size: 10px; line-height: 1.25; }
        .party-box:last-child { border-right: none; }
        .party-title { font-weight: bold; text-decoration: underline; margin-bottom: 2px; font-size: 10px; }

        table.items-table { width: 100%; border-collapse: collapse; border-bottom: 1.5px solid #000; }
        table.items-table th, table.items-table td { border-right: 1px solid #000; border-bottom: 1px solid #ddd; padding: 2px 4px; font-size: 10px; line-height: 1.15; }
        table.items-table th { border-bottom: 1.5px solid #000; background: #f8f8f8; font-weight: bold; text-align: center; font-size: 10px; }
        table.items-table td:last-child, table.items-table th:last-child { border-right: none; }

        .total-row { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; font-weight: bold; }

        .hsn-table { width: 100%; border-collapse: collapse; border-bottom: 1.5px solid #000; }
        .hsn-table th, .hsn-table td { border: 1px solid #000; padding: 2px 4px; font-size: 9px; line-height: 1.15; }
        .hsn-table th { background: #f8f8f8; text-align: center; }

        .pay-table { width: 100%; border-collapse: collapse; border-bottom: 1.5px solid #000; }
        .pay-table th, .pay-table td { border: 1px solid #000; padding: 2px 4px; font-size: 9.5px; line-height: 1.15; }
        .pay-table th { background: #f0fdf4; color: #15803d; text-align: center; font-weight: bold; }

        .bottom-grid { display: grid; grid-template-columns: 1.3fr 1fr; border-bottom: 1.5px solid #000; }
        .bottom-box { padding: 4px 6px; border-right: 1px solid #000; font-size: 9.5px; }
        .bottom-box:last-child { border-right: none; }

        .sign-area { height: 40px; display: flex; flex-direction: column; justify-content: space-between; text-align: right; }

        /* Density scaling for larger item lists to fit on a single page */
        .compact-invoice table.items-table th, .compact-invoice table.items-table td { padding: 1.5px 3px; font-size: 9.5px; }
        .compact-invoice .header-table td, .compact-invoice .party-box { padding: 2px 4px; font-size: 9.5px; line-height: 1.15; }
        .compact-invoice .hsn-table th, .compact-invoice .hsn-table td, .compact-invoice .pay-table th, .compact-invoice .pay-table td { padding: 1.5px 3px; font-size: 8.5px; }
        .compact-invoice .bottom-box { padding: 3px 5px; font-size: 9px; }

        .dense-invoice table.items-table th, .dense-invoice table.items-table td { padding: 1px 3px; font-size: 9px; }
        .dense-invoice .header-table td, .dense-invoice .party-box { padding: 1.5px 3px; font-size: 9px; line-height: 1.1; }
        .dense-invoice .hsn-table th, .dense-invoice .hsn-table td, .dense-invoice .pay-table th, .dense-invoice .pay-table td { padding: 1px 2px; font-size: 8px; }
        .dense-invoice .bottom-box { padding: 2px 4px; font-size: 8.5px; }

        @media print {
          @page { size: A4 portrait; margin: 4mm 5mm; }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print { display: none !important; }
          .page-break { page-break-after: always; break-after: page; }
          .inv-box {
            margin: 0 auto !important;
            border: 1.5px solid #000 !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            max-width: 100% !important;
          }
          .items-table, .hsn-table, .pay-table, .bottom-grid {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:12px;text-align:right;">
        <button onclick="window.print()" style="background:#15803d;color:#fff;border:none;padding:10px 20px;border-radius:4px;font-weight:bold;cursor:pointer;">🖨️ Print Both Copies (Original & Customer)</button>
      </div>

      <!-- PAGE 1: ORIGINAL COMPANY COPY -->
      ${renderSingleInvoice('ORIGINAL FOR RECIPIENT / COMPANY COPY', true)}

      <div class="page-break"></div>

      <!-- PAGE 2: CUSTOMER COPY -->
      ${renderSingleInvoice('CUSTOMER COPY', false)}

      ${returnsList.length > 0 ? renderPage3ReturnAttachment(sale, returnsList, matchedComp) : ''}
      ${wrMeta.wrList.length > 0 ? renderPage3WarrantyReplacementAttachment(sale, wrMeta.wrList, matchedComp) : ''}
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
}

// ── Helper: Print Custom Invoice ──
function printCustomInvoice(sale, items = [], existingWin = null) {
  let printWin = existingWin;
  if (!printWin || printWin.closed) {
    printWin = window.open('', '_blank', 'width=950,height=1050');
  }
  if (!printWin) {
    if (typeof showToast === 'function') showToast("⚠️ Pop-up window was blocked by your browser! Please allow pop-ups for this website.", "warning");
    return;
  }
  const compMeta = window.resolveCompanyPrintMeta ? window.resolveCompanyPrintMeta(sale.company_id || null, sale) : null;
  const compIdToFind = sale.company_id || (selectedCompanyId && selectedCompanyId !== "all" ? parseInt(selectedCompanyId) : 1);
  const compList = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
  const matchedComp = compMeta?.matchedComp || compList.find(c => c.id == compIdToFind) || compList[0] || {};
  const websiteUrl = compMeta?.websiteUrl || matchedComp.website || sale.company_website || sale.website || 'https://manageetha.in';

  const compName = sale.company_name || matchedComp.name || 'MANASWINI ENTERPRISES';
  const compAddr = sale.company_address || matchedComp.address || 'OPP. RTC BUS STAND , RAMACHANDRAPURAM -533 E.G.DIST AP';
  const compGstin = sale.company_gstin || matchedComp.gstin || '37AZEPN5306R1ZS';

  const invNo = sale.invoice_number || sale.challan_number || '26-27/01';
  const invDate = sale.invoice_date ? formatDate(sale.invoice_date) : (sale.sale_date ? formatDate(sale.sale_date) : '01.09.2026');

  const receiverName = sale.customer_name || 'BTL EPC LTD';
  const receiverAddr = sale.receiver_address || sale.customer_address || '26-01-34-11A,RAMACHANDRAPURAM';
  const receiverState = sale.receiver_state || 'AP';
  const receiverStateCode = sale.receiver_state_code || '37';
  const receiverGstin = sale.customer_gstin || sale.receiver_gstin || '37AADCS7466G1Z0';

  const consigneeName = sale.consignee_name || receiverName;
  const consigneeAddr = sale.consignee_address || receiverAddr;
  const consigneeState = sale.consignee_state || receiverState;
  const consigneeStateCode = sale.consignee_state_code || receiverStateCode;
  const consigneeGstin = sale.consignee_gstin || receiverGstin;

  let grandTotal = 0;
  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;

  const itemRowsHtml = items.map((it, idx) => {
    const qty = parseFloat(it.quantity || 1);
    const rate = parseFloat(it.rate || 0);
    const taxableVal = parseFloat(it.taxable_value || (rate * qty));
    let gstRate = parseFloat(it.gst_rate || 0);
    const isIgst = Boolean(it.is_igst || (consigneeState && consigneeState.toUpperCase() !== 'AP' && consigneeState.toUpperCase() !== 'ANDHRA PRADESH' && consigneeState.toUpperCase() !== '37'));

    let cgstRate = parseFloat(it.cgst_rate || 0);
    let sgstRate = parseFloat(it.sgst_rate || 0);
    let igstRate = parseFloat(it.igst_rate || 0);
    let cgstAmt = parseFloat(it.cgst || it.cgst_amount || 0);
    let sgstAmt = parseFloat(it.sgst || it.sgst_amount || 0);
    let igstAmt = parseFloat(it.igst || it.igst_amount || 0);

    // Auto-derive GST if gstRate is 0 or missing
    if (gstRate <= 0) {
      if (cgstRate > 0 || sgstRate > 0 || igstRate > 0) {
        gstRate = cgstRate + sgstRate + igstRate;
      } else if (cgstAmt > 0 || sgstAmt > 0 || igstAmt > 0) {
        const totalTaxAmt = cgstAmt + sgstAmt + igstAmt;
        if (taxableVal > 0) gstRate = Math.round((totalTaxAmt / taxableVal) * 100);
      } else if (sale && parseFloat(sale.grand_total || sale.total_amount || 0) > taxableVal && taxableVal > 0) {
        const diffTax = parseFloat(sale.grand_total || sale.total_amount) - taxableVal;
        gstRate = Math.round((diffTax / taxableVal) * 100);
      }
    }

    if (gstRate > 0) {
      if (isIgst) {
        igstRate = gstRate;
        igstAmt = igstAmt > 0 ? igstAmt : (taxableVal * igstRate) / 100;
      } else {
        cgstRate = gstRate / 2;
        cgstAmt = cgstAmt > 0 ? cgstAmt : (taxableVal * cgstRate) / 100;
        sgstRate = gstRate / 2;
        sgstAmt = sgstAmt > 0 ? sgstAmt : (taxableVal * sgstRate) / 100;
      }
    }
    const lineTotal = taxableVal + cgstAmt + sgstAmt + igstAmt;

    totalTaxable += taxableVal;
    totalCgst += cgstAmt;
    totalSgst += sgstAmt;
    totalIgst += igstAmt;
    grandTotal += lineTotal;

    return `
      <tr>
        <td style="text-align:center;border:1px solid #000;padding:5px;">${idx + 1}</td>
        <td style="border:1px solid #000;padding:5px;">${esc(it.product_name || it.description || '')}</td>
        <td style="text-align:center;border:1px solid #000;padding:5px;">${esc(it.hsn_code || it.hsn_sac || '')}</td>
        <td style="text-align:center;border:1px solid #000;padding:5px;">${qty > 0 && it.unit ? `${qty} ${esc(it.unit)}` : ''}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;">${rate > 0 ? rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;">${taxableVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;">${taxableVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="text-align:center;border:1px solid #000;padding:5px;">${cgstRate > 0 ? cgstRate + '%' : '-'}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;">${cgstAmt > 0 ? cgstAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
        <td style="text-align:center;border:1px solid #000;padding:5px;">${sgstRate > 0 ? sgstRate + '%' : '-'}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;">${sgstAmt > 0 ? sgstAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
        <td style="text-align:center;border:1px solid #000;padding:5px;">${igstRate > 0 ? igstRate + '%' : '-'}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;">${igstAmt > 0 ? igstAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
        <td style="text-align:right;border:1px solid #000;padding:5px;font-weight:bold;">${lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
      </tr>
    `;
  }).join('');

  const barcodeSvg = window.generateBarcodeSVG ? window.generateBarcodeSVG(invNo, 32, true) : '';
  const qrCodeSvg = window.generateQRCodeSVG ? window.generateQRCodeSVG(websiteUrl, 75) : '';
  const grandTotalWords = numberToWordsINR ? numberToWordsINR(Math.round(grandTotal)) : `${Math.round(grandTotal)} Rupees Only`;
  const isCustomCancelled = Boolean(sale.is_cancelled || sale.cancelled || String(sale.status || '').toLowerCase() === 'cancelled');
  const customCancelReason = String(sale.cancel_reason || '').trim();
  const isCustomInvAdded = Boolean(sale.inventory_restored || isCustomCancelled);
  const customCancelledAtStr = sale.cancelled_at ? formatDate(sale.cancelled_at) : '';
  const customCancelledByStr = String(sale.cancelled_by_name || '').trim();

  // Parse dealer breakdown if available
  let customMeta = {};
  if (sale.custom_meta_json) {
    try {
      customMeta = typeof sale.custom_meta_json === "string" ? JSON.parse(sale.custom_meta_json) : sale.custom_meta_json;
    } catch (e) { }
  }
  const dealerBreakdown = sale.dealer_breakdown || customMeta.dealer_breakdown || [];
  const isDealerCommission = (sale.custom_type === 'dealers_commission') || (dealerBreakdown && dealerBreakdown.length > 0);

  let page2Html = '';
  if (isDealerCommission) {
    const listToRender = (dealerBreakdown && dealerBreakdown.length > 0) ? dealerBreakdown : [
      { model: "Tiller", rate: 2000, units: 0, bonus: 0, total: 0 },
      { model: "8D6", rate: 1500, units: 14, bonus: 0, total: 21000 },
      { model: "6D3 5-12", rate: 1000, units: 3, bonus: 0, total: 3000 },
      { model: "7P3 Win", rate: 500, units: 52, bonus: 0, total: 26000 },
      { model: "Water Pumps", rate: 500, units: 18, bonus: 0, total: 9000 }
    ];

    const matrixRows = customMeta.dealer_matrix_rows || [];
    const matrixModels = customMeta.dealer_models || [];

    let matrixTableHtml = '';
    if (matrixRows.length > 0 && matrixModels.length > 0) {
      let mHeadCols = matrixModels.map(m => `<th style="border:1px solid #000; padding:4px; text-align:center;">${esc(m.name)}</th>`).join('');
      let mColTotals = {};
      matrixModels.forEach(m => mColTotals[m.id] = 0);
      let mGrandQty = 0;

      let mBodyRows = matrixRows.map((r, idx) => {
        let rQtySum = 0;
        let rCols = matrixModels.map(m => {
          const q = parseInt(r.qtys && r.qtys[m.id] !== undefined ? r.qtys[m.id] : 0, 10) || 0;
          mColTotals[m.id] += q;
          rQtySum += q;
          return `<td style="border:1px solid #000; padding:4px; text-align:center;">${q > 0 ? q : ''}</td>`;
        }).join('');
        mGrandQty += rQtySum;

        return `
          <tr>
            <td style="border:1px solid #000; padding:4px; text-align:center;">${idx + 1}</td>
            <td style="border:1px solid #000; padding:4px; font-weight:bold;">${esc(r.dealer_name || '')}</td>
            <td style="border:1px solid #000; padding:4px; text-align:center;">${esc(r.inv_no || '')}</td>
            <td style="border:1px solid #000; padding:4px; text-align:center;">${esc(r.inv_date || '')}</td>
            ${rCols}
            <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold;">${rQtySum}</td>
            <td style="border:1px solid #000; padding:4px; text-align:right;">${r.value ? parseFloat(r.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
            <td style="border:1px solid #000; padding:4px;">${esc(r.remarks || '')}</td>
          </tr>
        `;
      }).join('');

      let mTotCols = matrixModels.map(m => `<td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold;">${mColTotals[m.id] || 0}</td>`).join('');
      let mRateCols = matrixModels.map(m => `<td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold;">₹${m.rate}</td>`).join('');
      let mAmtCols = matrixModels.map(m => `<td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold;">₹${((mColTotals[m.id] || 0) * parseFloat(m.rate || 0)).toLocaleString('en-IN')}</td>`).join('');

      matrixTableHtml = `
        <div style="margin-bottom:16px;">
          <div style="font-weight:bold; font-size:11.5px; color:#1e40af; margin-bottom:4px; text-transform:uppercase;">
            📊 DEALER SALES INVOICES BREAKDOWN MATRIX
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:10px;">
            <thead>
              <tr style="background:#e2e8f0; font-weight:bold; text-align:center;">
                <th style="border:1px solid #000; padding:4px; width:35px;">SR.NO</th>
                <th style="border:1px solid #000; padding:4px; text-align:left;">DEALER NAME</th>
                <th style="border:1px solid #000; padding:4px;">INV.NO</th>
                <th style="border:1px solid #000; padding:4px;">INV.Date</th>
                ${mHeadCols}
                <th style="border:1px solid #000; padding:4px;">GRAND TOTAL</th>
                <th style="border:1px solid #000; padding:4px; text-align:right;">VALUE (₹)</th>
                <th style="border:1px solid #000; padding:4px;">REMARKS</th>
              </tr>
            </thead>
            <tbody>
              ${mBodyRows}
            </tbody>
            <tfoot>
              <tr style="background:#dbeafe; font-weight:bold;">
                <td colspan="4" style="border:1px solid #000; padding:4px; text-align:right;">TOTAL:</td>
                ${mTotCols}
                <td style="border:1px solid #000; padding:4px; text-align:center;">${mGrandQty}</td>
                <td colspan="2" style="border:1px solid #000;"></td>
              </tr>
              <tr style="background:#f0f9ff; font-weight:bold;">
                <td colspan="4" style="border:1px solid #000; padding:4px; text-align:right;">COMMISSION RATE:</td>
                ${mRateCols}
                <td colspan="3" style="border:1px solid #000;"></td>
              </tr>
              <tr style="background:#dcfce7; font-weight:bold;">
                <td colspan="4" style="border:1px solid #000; padding:4px; text-align:right;">COMMISSION AMT:</td>
                ${mAmtCols}
                <td colspan="3" style="border:1px solid #000;"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    }

    let dealerRowsHtml = '';
    let grandDealerTotal = 0;
    listToRender.forEach((dItem, idx) => {
      const r = parseFloat(dItem.rate || 0);
      const u = parseFloat(dItem.units || 0);
      const b = parseFloat(dItem.bonus || 0);
      const t = parseFloat(dItem.total || ((r * u) + b));
      grandDealerTotal += t;

      dealerRowsHtml += `
        <tr>
          <td style="text-align:center; border:1px solid #000; padding:6px;">${idx + 1}</td>
          <td style="border:1px solid #000; padding:6px; font-weight:bold;">${esc(dItem.model || 'Product Model')}</td>
          <td style="text-align:center; border:1px solid #000; padding:6px;">₹${r.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td style="text-align:center; border:1px solid #000; padding:6px; font-weight:bold;">${u}</td>
          <td style="text-align:center; border:1px solid #000; padding:6px;">₹${b.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td style="text-align:right; border:1px solid #000; padding:6px; font-weight:bold;">₹${t.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      `;
    });

    const grandDealerWords = numberToWordsINR ? numberToWordsINR(Math.round(grandDealerTotal)) : `${Math.round(grandDealerTotal)} Rupees Only`;

    page2Html = `
      <div class="page-break" style="margin-top:25px;"></div>
      <div style="border: 2px solid #000; padding: 2px; margin-top:20px;">
        <div style="background:#dbeafe; font-weight:bold; font-size:13.5px; text-align:center; border-bottom:2px solid #000; padding:6px; color:#1e40af; text-transform:uppercase;">
          ANNEXURE - DEALER SALES BREAKDOWN COMMISSION STATEMENT
        </div>

        <!-- Header Information -->
        <table style="border-bottom: 2px solid #000;">
          <tr>
            <td style="width:65%; vertical-align:top; border-right:2px solid #000; padding:6px;">
              ${window.renderPrintCompanyBlock(sale, `
                <div style="font-size:14px; font-weight:bold; text-transform:uppercase;">${esc(compName)}</div>
                <div style="font-size:10.5px; margin-top:3px;">${esc(compAddr)}</div>
                <div style="font-weight:bold; margin-top:4px;">GSTIN :- ${esc(compGstin)}</div>
              `, { size: 50, alignItems: 'flex-start' })}
            </td>
            <td style="width:35%; vertical-align:top; padding:0;">
              <table style="width:100%; border:none;">
                <tr style="border-bottom:1px solid #000;">
                  <td style="border:none; border-right:1px solid #000; font-weight:bold; width:50%; padding:4px 6px;">Serial No. of Invoice</td>
                  <td style="border:none; font-weight:bold; padding:4px 6px;">${esc(invNo)}</td>
                </tr>
                <tr style="border-bottom:1px solid #000;">
                  <td style="border:none; border-right:1px solid #000; font-weight:bold; padding:4px 6px;">Date of Invoice</td>
                  <td style="border:none; font-weight:bold; padding:4px 6px;">${esc(invDate)}</td>
                </tr>
                <tr>
                  <td style="border:none; border-right:1px solid #000; font-weight:bold; padding:4px 6px;">Receiver / Dealer</td>
                  <td style="border:none; font-weight:bold; padding:4px 6px;">${esc(receiverName)}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Matrix Breakdown Table if available -->
        ${matrixTableHtml}

        <!-- Model Summary Breakdown Table -->
        <div style="font-weight:bold; font-size:11.5px; color:#1e40af; margin:10px 0 4px 6px; text-transform:uppercase;">
          📋 PRODUCT MODEL COMMISSION SUMMARY
        </div>
        <table style="width:100%; border-collapse:collapse; border-bottom:2px solid #000;">
          <thead>
            <tr style="background:#e2e8f0; text-align:center; font-weight:bold;">
              <th style="width:6%; padding:6px; border:1px solid #000;">Sl. No.</th>
              <th style="width:34%; padding:6px; border:1px solid #000; text-align:left;">Product Model</th>
              <th style="width:18%; padding:6px; border:1px solid #000;">Commission Rate (₹)</th>
              <th style="width:12%; padding:6px; border:1px solid #000;">Units Sold</th>
              <th style="width:14%; padding:6px; border:1px solid #000;">Bonus (₹)</th>
              <th style="width:16%; padding:6px; border:1px solid #000; text-align:right;">Total Commission (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${dealerRowsHtml}
            <tr style="font-weight:bold; background:#eff6ff;">
              <td colspan="5" style="text-align:right; border:1px solid #000; padding:8px; font-size:12px;">Total Commission Taxable Value:</td>
              <td style="text-align:right; border:1px solid #000; padding:8px; font-size:13px; color:#1d4ed8;">₹${grandDealerTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
          </tbody>
        </table>

        <!-- Bill Value Words -->
        <table style="border-bottom: 2px solid #000;">
          <tr>
            <td style="width:45%; font-weight:bold; border-right:2px solid #000; padding:6px;">Total Commission Value (in Words)</td>
            <td style="font-weight:bold; font-size:11.5px; text-transform:capitalize; padding:6px;">${esc(grandDealerWords)}</td>
          </tr>
        </table>

        <!-- Signatures and QR Code -->
        <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:30px; padding:10px 15px;">
          <div style="text-align:left;">
            ${qrCodeSvg}
            <div style="font-size:9.5px; color:#555; margin-top:2px; font-weight:bold;">Visit us: ${esc(websiteUrl)}</div>
          </div>
          <div style="text-align:center;">
            <div style="font-weight:bold; font-size:12px; margin-bottom:45px;">For ${esc(compName)}</div>
            <div style="font-weight:bold; border-top:1px solid #000; padding-top:4px; width:220px; font-size:11px;">Authorised Signature</div>
          </div>
        </div>
      </div>
    `;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Custom Tax Invoice - ${esc(invNo)}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 10px; font-size: 11px; color: #000; background:#fff; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 0px; }
        th, td { border: 1px solid #000; padding: 4px 6px; font-size: 11px; }
        .no-border { border: none !important; }
        .page-break { page-break-before: always !important; break-before: page !important; }
        @media print {
          .no-print { display: none !important; }
          body { margin: 0; padding: 5px; }
          .page-break { page-break-before: always !important; break-before: page !important; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:12px;text-align:right;">
        <button onclick="window.print()" style="background:#4f46e5;color:#fff;border:none;padding:8px 18px;border-radius:4px;font-weight:bold;cursor:pointer;">🖨️ Print Custom Invoice</button>
      </div>

      <div style="border: 2px solid #000; padding: 2px;">
        ${isCustomCancelled ? `
          <div style="border:2px solid #dc2626;background:#fef2f2;color:#991b1b;padding:6px 10px;margin:4px;border-radius:4px;font-size:11px;line-height:1.35;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-weight:bold;font-size:12px;color:#b91c1c;">
              <span>❌ STATUS: INVOICE CANCELLED</span>
              ${isCustomInvAdded ? `<span style="background:#dcfce7;color:#166534;border:1px solid #16a34a;padding:2px 7px;border-radius:4px;font-size:10px;">📦 INVENTORY HAS BEEN ADDED</span>` : ''}
            </div>
            <div style="margin-top:3px;color:#7f1d1d;">
              <b>Cancellation Reason / Description:</b> ${esc(customCancelReason || 'Cancelled')}
              ${(customCancelledByStr || customCancelledAtStr) ? `<span style="font-size:10px;"> (${customCancelledByStr ? `By: ${esc(customCancelledByStr)}` : ''}${customCancelledByStr && customCancelledAtStr ? ' | ' : ''}${customCancelledAtStr ? `Date: ${esc(customCancelledAtStr)}` : ''})</span>` : ''}
            </div>
          </div>
        ` : ''}
        <!-- Header -->
        <table style="border-bottom: 2px solid #000;">
          <tr>
            <td style="width:65%; font-weight:bold; vertical-align:top; border-right:2px solid #000; padding:6px;">
              ${window.renderPrintCompanyBlock(sale, `
                <div style="font-size:14px; text-transform:uppercase;">${esc(compName)}</div>
                <div style="font-weight:normal; font-size:10.5px; margin-top:3px;">${esc(compAddr)}</div>
                <div style="font-weight:bold; margin-top:4px;">GSTIN :-${esc(compGstin)}</div>
              `, { size: 52, alignItems: 'flex-start' })}
            </td>
            <td style="width:35%; vertical-align:top; padding:0;">
              <table style="width:100%; border:none;">
                <tr style="border-bottom:1px solid #000;">
                  <td style="border:none; border-right:1px solid #000; font-weight:bold; width:50%; padding:4px 6px;">Serial No. of Invoice</td>
                  <td style="border:none; font-weight:bold; padding:4px 6px;">${esc(invNo)}</td>
                </tr>
                <tr>
                  <td style="border:none; border-right:1px solid #000; font-weight:bold; padding:4px 6px;">Date of Invoice</td>
                  <td style="border:none; font-weight:bold; padding:4px 6px;">${esc(invDate)}</td>
                </tr>
              </table>
              <div style="text-align:center; padding:4px 0 2px 0;">
                ${barcodeSvg}
              </div>
            </td>
          </tr>
        </table>

        <!-- Receiver & Consignee Grid -->
        <table style="border-bottom: 2px solid #000;">
          <tr>
            <td style="width:50%; vertical-align:top; border-right:2px solid #000; padding:0;">
              <div style="font-weight:bold; border-bottom:1px solid #000; padding:4px; background:#f8fafc;">Details of Receiver (Billed to)</div>
              <table style="width:100%; border:none;">
                <tr><td style="width:30%; border:none; font-weight:bold; padding:2px 6px;">Name</td><td style="border:none; padding:2px 6px;">${esc(receiverName)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">Address</td><td style="border:none; padding:2px 6px;">${esc(receiverAddr)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">State</td><td style="border:none; padding:2px 6px;">${esc(receiverState)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">State Code</td><td style="border:none; padding:2px 6px;">${esc(receiverStateCode)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">GSTIN/UIN</td><td style="border:none; font-weight:bold; padding:2px 6px;">${esc(receiverGstin)}</td></tr>
              </table>
            </td>
            <td style="width:50%; vertical-align:top; padding:0;">
              <div style="font-weight:bold; border-bottom:1px solid #000; padding:4px; background:#f8fafc;">Details of Consignee (Shipped to)</div>
              <table style="width:100%; border:none;">
                <tr><td style="width:30%; border:none; font-weight:bold; padding:2px 6px;">Name</td><td style="border:none; padding:2px 6px;">${esc(consigneeName)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">Address</td><td style="border:none; padding:2px 6px;">${esc(consigneeAddr)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">State</td><td style="border:none; padding:2px 6px;">${esc(consigneeState)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">State Code</td><td style="border:none; padding:2px 6px;">${esc(consigneeStateCode)}</td></tr>
                <tr><td style="border:none; font-weight:bold; padding:2px 6px;">GSTIN/UIN</td><td style="border:none; font-weight:bold; padding:2px 6px;">${esc(consigneeGstin)}</td></tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Line Items -->
        <table>
          <thead>
            <tr style="background:#e2e8f0; text-align:center;">
              <th rowspan="2" style="width:4%;">Sr. No.</th>
              <th rowspan="2" style="width:28%;">Description of Goods / Services</th>
              <th rowspan="2" style="width:8%;">HSN/SAC</th>
              <th rowspan="2" style="width:6%;">Qty. Unit</th>
              <th rowspan="2" style="width:8%;">Rate</th>
              <th rowspan="2" style="width:9%;">Total Value</th>
              <th rowspan="2" style="width:9%;">Taxable Value</th>
              <th colspan="2" style="width:10%;">CGST</th>
              <th colspan="2" style="width:10%;">SGST</th>
              <th colspan="2" style="width:10%;">IGST</th>
              <th rowspan="2" style="width:10%;">Total</th>
            </tr>
            <tr style="background:#e2e8f0; text-align:center;">
              <th style="width:4%;">Rate</th>
              <th style="width:6%;">Amt.</th>
              <th style="width:4%;">Rate</th>
              <th style="width:6%;">Amt.</th>
              <th style="width:4%;">Rate</th>
              <th style="width:6%;">Amt.</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHtml}
            ${items.length < 2 ? `<tr><td style="height:35px;border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td></tr>` : ''}
            <tr style="font-weight:bold;">
              <td colspan="5" style="text-align:right; border:1px solid #000; padding:6px;">Total</td>
              <td style="text-align:right; border:1px solid #000; padding:6px;">${totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
              <td style="text-align:right; border:1px solid #000; padding:6px;">${totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
              <td style="border:1px solid #000;"></td>
              <td style="text-align:right; border:1px solid #000; padding:6px;">${totalCgst > 0 ? totalCgst.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : '-'}</td>
              <td style="border:1px solid #000;"></td>
              <td style="text-align:right; border:1px solid #000; padding:6px;">${totalSgst > 0 ? totalSgst.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : '-'}</td>
              <td style="border:1px solid #000;"></td>
              <td style="text-align:right; border:1px solid #000; padding:6px;">${totalIgst > 0 ? totalIgst.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : '-'}</td>
              <td style="text-align:right; border:1px solid #000; padding:6px;">${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
            </tr>
          </tbody>
        </table>

        <!-- Bill Values -->
        <table style="border-top: 2px solid #000;">
          <tr>
            <td style="width:45%; font-weight:bold; border-right:2px solid #000;">Total Bill Value (in Figure)</td>
            <td style="text-align:right; font-weight:bold; font-size:12px;">${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td style="font-weight:bold; border-right:2px solid #000;">Total Bill Value (in Words)</td>
            <td style="font-weight:bold; font-size:11.5px; text-transform:capitalize;">${esc(grandTotalWords)}</td>
          </tr>
        </table>

        <!-- Company Terms / Notes -->
        <div style="border-top:1px solid #000; padding:6px 10px; font-size:10px; background:#f8fafc;">
          <div style="font-weight:bold; text-decoration:underline; margin-bottom:2px;">Terms &amp; Conditions:</div>
          <div style="white-space:pre-line; line-height:1.3;">${esc(sale.terms_conditions || '1. All goods supplied in good working condition.\n2. Subject to jurisdiction mentioned in invoice.\n3. Warranty as per manufacturer norms.')}</div>
          ${isCustomCancelled ? `
            <div style="margin-top:6px;padding:5px 8px;background:#fffbeb;border:1.5px solid #d97706;border-radius:4px;font-size:10px;color:#78350f;">
              <div style="font-weight:bold;text-decoration:underline;color:#92400e;">Note / Terms (Company Copy — Return &amp; Store Verification):</div>
              <div>Item should be checked while returned with full condition. Physical stock should be present in the inventory at the store.</div>
            </div>
          ` : ''}
        </div>

        <!-- Signatures and QR Code -->
        <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:25px; padding:10px 15px;">
          <div style="text-align:left;">
            ${qrCodeSvg}
            <div style="font-size:9.5px; color:#555; margin-top:2px; font-weight:bold;">Visit us: ${esc(websiteUrl)}</div>
          </div>
          <div style="text-align:center;">
            <div style="font-weight:bold; font-size:12px; margin-bottom:45px;">For ${esc(compName)}</div>
            <div style="font-weight:bold; border-top:1px solid #000; padding-top:4px; width:220px; font-size:11px;">Authorised Signature</div>
          </div>
        </div>
      </div>

      ${page2Html}
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
}

// ── Helper: Open Create Custom Invoice Modal ──
function openCustomInvoiceModal(onSuccess) {
  let modal = document.getElementById("customInvoiceModal");
  if (modal) modal.remove();

  const activeCompId = selectedCompanyId && selectedCompanyId !== "all" ? parseInt(selectedCompanyId) : 1;
  const compList = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
  const matchedComp = compList.find(c => c.id == activeCompId) || compList[0] || {};

  modal = document.createElement("div");
  modal.id = "customInvoiceModal";
  modal.className = "modal active";
  modal.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.7);z-index:99999;display:flex;align-items:center;justify-content:center;padding:12px;overflow-y:auto;backdrop-filter:blur(4px);animation:customModalFadeIn 0.2s ease-out;";
  modal.innerHTML = `
    <style>
      @keyframes customModalFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes customModalScaleIn {
        from { opacity: 0; transform: scale(0.97) translateY(-6px); }
        to { opacity: 1; transform: scale(1) translateY(0); }
      }
      .custom-inv-modal-content {
        animation: customModalScaleIn 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        width: 96vw !important;
        max-width: min(1600px, 97vw) !important;
        max-height: 94vh !important;
        padding: 24px 28px !important;
      }
      .custom-inv-grid-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        margin-bottom: 16px;
      }
      .custom-inv-date-comp-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        margin-bottom: 16px;
      }
      .cust-inv-summary-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 12px;
        margin-bottom: 12px;
      }
      .cust-table-scroll {
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
      }
      .cust-table-scroll::-webkit-scrollbar {
        height: 8px;
        width: 8px;
      }
      .cust-table-scroll::-webkit-scrollbar-track {
        background: #f1f5f9;
        border-radius: 4px;
      }
      .cust-table-scroll::-webkit-scrollbar-thumb {
        background: #cbd5e1;
        border-radius: 4px;
      }
      .cust-table-scroll::-webkit-scrollbar-thumb:hover {
        background: #94a3b8;
      }

      @media (max-width: 992px) {
        .custom-inv-modal-content {
          width: 98vw !important;
          padding: 18px 14px !important;
          max-height: 96vh !important;
        }
        .custom-inv-grid-2 {
          grid-template-columns: 1fr !important;
          gap: 12px !important;
        }
        .custom-inv-date-comp-grid {
          grid-template-columns: 1fr !important;
          gap: 12px !important;
        }
      }
      @media (max-width: 600px) {
        .custom-inv-modal-content {
          padding: 14px 10px !important;
        }
        .cust-inv-summary-grid {
          grid-template-columns: 1fr 1fr !important;
        }
      }
    </style>

    <div class="modal-content custom-inv-modal-content" style="background:var(--bg-primary, #ffffff);border-radius:12px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.35);border:1px solid var(--border);box-sizing:border-box;display:flex;flex-direction:column;overflow-y:auto;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border); padding-bottom:14px; margin-bottom:16px; flex-shrink:0;">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:20px; color:#4f46e5;">➕</span>
          <h3 style="font-size:19px; font-weight:800; color:var(--text1); margin:0; letter-spacing:0.2px;">Create Custom Invoice</h3>
        </div>
        <button class="close-modal" id="closeCustInvModal" style="background:#f1f5f9; border:1px solid #cbd5e1; font-size:18px; line-height:1; width:32px; height:32px; border-radius:50%; cursor:pointer; color:var(--text2); display:flex; align-items:center; justify-content:center; transition:all 0.15s ease;" title="Close">&times;</button>
      </div>

      <form id="custInvForm">
        <!-- 1st Dropdown: Invoice Type -->
        <div class="form-group" style="margin-bottom:16px; background:#f8fafc; padding:12px 14px; border-radius:8px; border:1px solid #cbd5e1;">
          <label style="font-weight:700; font-size:13px; color:#1e293b; display:block; margin-bottom:6px;">Select Invoice Type *</label>
          <select id="custInvType" class="form-input" style="font-weight:600; font-size:14px; padding:8px 12px; width:100%; box-sizing:border-box;">
            <option value="salary">Salary Reimbursement / Labour Charges</option>
            <option value="rent">Rent Invoice</option>
            <option value="dealers_commission">Dealers Processing Commission</option>
            <option value="expenditure">Expenditure Invoice</option>
            <option value="transport_misc">Transport Charges / Misc Invoice</option>
          </select>
        </div>

        <div class="custom-inv-grid-2">
          <!-- Billed To -->
          <div style="border:1px solid var(--border); padding:14px; border-radius:8px; background:var(--bg2);">
            <h4 style="font-size:13.5px; font-weight:700; margin-top:0; margin-bottom:12px; color:var(--primary); display:flex; align-items:center; gap:6px;">
              <span>🏢</span> Details of Receiver (Billed to)
            </h4>
            <div class="form-group" style="margin-bottom:8px;">
              <label style="font-size:11px; font-weight:600;">Receiver Name *</label>
              <input type="text" id="custRecName" class="form-input" value="BTL EPC LTD" required style="width:100%; box-sizing:border-box;">
            </div>
            <div class="form-group" style="margin-bottom:8px;">
              <label style="font-size:11px; font-weight:600;">Address *</label>
              <input type="text" id="custRecAddr" class="form-input" value="26-01-34-11A,RAMACHANDRAPURAM" required style="width:100%; box-sizing:border-box;">
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
              <div class="form-group" style="margin-bottom:8px;">
                <label style="font-size:11px; font-weight:600;">State</label>
                <input type="text" id="custRecState" class="form-input" value="AP" style="width:100%; box-sizing:border-box;">
              </div>
              <div class="form-group" style="margin-bottom:8px;">
                <label style="font-size:11px; font-weight:600;">State Code</label>
                <input type="text" id="custRecStateCode" class="form-input" value="37" style="width:100%; box-sizing:border-box;">
              </div>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label style="font-size:11px; font-weight:600;">GSTIN/UIN</label>
              <input type="text" id="custRecGstin" class="form-input" value="37AADCS7466G1Z0" style="width:100%; box-sizing:border-box;">
            </div>
          </div>

          <!-- Consignee (Shipped to) -->
          <div style="border:1px solid var(--border); padding:14px; border-radius:8px; background:var(--bg2);">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:6px;">
              <h4 style="font-size:13.5px; font-weight:700; margin:0; color:var(--primary); display:flex; align-items:center; gap:6px;">
                <span>🚚</span> Consignee (Shipped to)
              </h4>
              <label style="font-size:11.5px; cursor:pointer; color:var(--primary); font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                <input type="checkbox" id="custSameConsignee" checked> Same as Billed To
              </label>
            </div>
            <div class="form-group" style="margin-bottom:8px;">
              <label style="font-size:11px; font-weight:600;">Consignee Name</label>
              <input type="text" id="custConName" class="form-input" value="BTL EPC LTD" style="width:100%; box-sizing:border-box;">
            </div>
            <div class="form-group" style="margin-bottom:8px;">
              <label style="font-size:11px; font-weight:600;">Address</label>
              <input type="text" id="custConAddr" class="form-input" value="26-01-34-11A,RAMACHANDRAPURAM" style="width:100%; box-sizing:border-box;">
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
              <div class="form-group" style="margin-bottom:8px;">
                <label style="font-size:11px; font-weight:600;">State</label>
                <input type="text" id="custConState" class="form-input" value="AP" style="width:100%; box-sizing:border-box;">
              </div>
              <div class="form-group" style="margin-bottom:8px;">
                <label style="font-size:11px; font-weight:600;">State Code</label>
                <input type="text" id="custConStateCode" class="form-input" value="37" style="width:100%; box-sizing:border-box;">
              </div>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label style="font-size:11px; font-weight:600;">GSTIN/UIN</label>
              <input type="text" id="custConGstin" class="form-input" value="37AADCS7466G1Z0" style="width:100%; box-sizing:border-box;">
            </div>
          </div>
        </div>

        <div class="custom-inv-date-comp-grid">
          <div class="form-group" style="margin-bottom:0;">
            <label style="font-size:11.5px; font-weight:600; color:var(--text2);">Invoice Date *</label>
            <input type="date" id="custInvDate" class="form-input" value="${new Date().toISOString().split('T')[0]}" required style="width:100%; box-sizing:border-box; font-size:13px; padding:7px 10px;">
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label style="font-size:11.5px; font-weight:600; color:var(--text2);">Company</label>
            <input type="text" class="form-input" value="${esc(matchedComp.name || 'MANASWINI ENTERPRISES')}" readonly style="background:var(--bg1); width:100%; box-sizing:border-box; font-size:13px; padding:7px 10px; font-weight:600;">
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.25);border-radius:8px;padding:10px 14px;margin-bottom:16px;">
          <div>
            <span style="font-size:11.5px;font-weight:700;color:var(--primary);">🧾 Next Custom Invoice Preview:</span>
            <span id="custInvLiveNoPreview" style="font-family:'Fira Code',Courier,monospace;font-size:14px;font-weight:800;color:#4f46e5;margin-left:8px;">Loading...</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <label style="font-size:11px;font-weight:600;color:var(--text2);margin:0;">Custom No (Optional):</label>
            <input type="text" id="custInvCustomNoInput" class="form-input" placeholder="Leave blank for auto" style="width:170px;font-size:12px;padding:4px 8px;font-family:monospace;">
          </div>
        </div>

        <!-- Dealers Sales Commission Calculator (Shown only when type === dealers_commission) -->
        <div id="dealerCommissionSection" style="display:none; margin-bottom:16px; border:1.5px solid #3b82f6; background:#eff6ff; padding:16px; border-radius:10px; box-shadow:0 4px 6px -1px rgba(59,130,246,0.1);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:10px;">
            <div>
              <h4 style="font-size:14.5px; font-weight:700; color:#1d4ed8; margin:0; display:flex; align-items:center; gap:6px;">
                📊 Dealer Sales Breakdown Commission Matrix
              </h4>
              <p style="font-size:12px; color:#3b82f6; margin:3px 0 0 0;">
                Enter individual dealer sales invoices. Column totals and commission amounts will be calculated automatically in real time.
              </p>
            </div>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <button type="button" id="btnAddDealerMatrixRow" class="btn btn-sm" style="background:#2563eb; color:#fff; font-weight:600; font-size:11.5px; padding:6px 12px; border:none; border-radius:5px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; box-shadow:0 1px 2px rgba(0,0,0,0.1);">
                ➕ Add Dealer Invoice Row
              </button>
              <button type="button" id="btnAddDealerModelCol" class="btn btn-sm" style="background:#0284c7; color:#fff; font-weight:600; font-size:11.5px; padding:6px 12px; border:none; border-radius:5px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; box-shadow:0 1px 2px rgba(0,0,0,0.1);">
                ➕ Add Model Column
              </button>
              <button type="button" id="btnResetDealerSampleData" class="btn btn-sm" style="background:#475569; color:#fff; font-weight:600; font-size:11.5px; padding:6px 12px; border:none; border-radius:5px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; box-shadow:0 1px 2px rgba(0,0,0,0.1);">
                🔄 Pre-fill Sample Data
              </button>
            </div>
          </div>

          <!-- EXCEL MATRIX TABLE -->
          <div class="cust-table-scroll" style="background:#fff; border-radius:8px; border:1px solid #bfdbfe; margin-bottom:14px; box-shadow:0 1px 3px rgba(0,0,0,0.05);">
            <table id="dealerMatrixTable" style="width:100%; min-width:1080px; font-size:11.5px; border-collapse:collapse; text-align:left;">
              <thead id="dealerMatrixTHead">
                <!-- Rendered dynamically -->
              </thead>
              <tbody id="dealerMatrixTBody">
                <!-- Rendered dynamically -->
              </tbody>
              <tfoot id="dealerMatrixTFoot">
                <!-- Rendered dynamically -->
              </tfoot>
            </table>
          </div>

          <!-- SUMMARY TABLE -->
          <div style="background:#fff; border-radius:8px; border:1px solid #bfdbfe; padding:14px; box-shadow:0 1px 3px rgba(0,0,0,0.04);">
            <h5 style="font-size:13px; font-weight:700; color:#1e40af; margin:0 0 10px 0; display:flex; align-items:center; gap:6px;">
              <span>📋</span> Product Model Commission Summary
            </h5>
            <div class="cust-table-scroll">
              <table style="width:100%; min-width:650px; font-size:12px; border-collapse:collapse; border:1px solid #dbeafe;">
                <thead>
                  <tr style="background:#dbeafe; color:#1e40af; font-weight:bold;">
                    <th style="padding:7px 10px; text-align:left; border:1px solid #bfdbfe;">PRODUCT MODEL</th>
                    <th style="padding:7px 10px; text-align:center; border:1px solid #bfdbfe;">COMMISSION RATE (₹)</th>
                    <th style="padding:7px 10px; text-align:center; border:1px solid #bfdbfe;">UNITS SOLD</th>
                    <th style="padding:7px 10px; text-align:center; border:1px solid #bfdbfe;">BONUS (₹)</th>
                    <th style="padding:7px 10px; text-align:right; border:1px solid #bfdbfe;">TOTAL COMMISSION (₹)</th>
                  </tr>
                </thead>
                <tbody id="dealerSummaryTBody">
                  <!-- Rendered dynamically -->
                </tbody>
                <tfoot>
                  <tr style="background:#eff6ff; font-weight:bold;">
                    <td colspan="4" style="padding:9px 12px; text-align:right; border:1px solid #bfdbfe; font-size:13px; color:#1e3a8a;">Total Commission Taxable Value:</td>
                    <td style="padding:9px 12px; text-align:right; color:#1d4ed8; font-size:15px; font-weight:800; border:1px solid #bfdbfe;" id="dealerTotalCommissionAmt">₹0.00</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        <!-- Custom Line Items Table -->
        <div style="margin-bottom:16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
            <h4 style="font-size:13.5px; font-weight:700; margin:0; color:var(--text1);">Invoice Line Items</h4>
            <button type="button" id="btnAddCustItem" class="btn btn-sm btn-outline" style="font-size:12px; font-weight:600; padding:4px 10px;">➕ Add Line Item</button>
          </div>
          <div class="cust-table-scroll" style="border-radius:6px; border:1px solid var(--border);">
            <table style="width:100%; min-width:720px; font-size:12px; border-collapse:collapse;" class="data-table">
              <thead>
                <tr>
                  <th style="min-width:240px;">Description of Goods / Services</th>
                  <th style="width:110px; min-width:100px;">HSN/SAC</th>
                  <th style="width:140px; min-width:130px;">Taxable Value (₹)</th>
                  <th style="width:100px; min-width:90px;">GST Rate %</th>
                  <th style="width:130px; min-width:120px;">Total Value (₹)</th>
                  <th style="width:65px; text-align:center;">Action</th>
                </tr>
              </thead>
              <tbody id="custItemsTbody">
                <!-- Rendered via JS -->
              </tbody>
            </table>
          </div>
        </div>

        <!-- Tax & Grand Total Summary Box -->
        <div style="background:var(--bg2); border:1px solid var(--border); padding:16px; border-radius:10px; margin-bottom:18px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">
          <div class="cust-inv-summary-grid">
            <div style="background:var(--bg-primary); padding:10px 14px; border-radius:6px; border:1px solid var(--border);">
              <div style="font-size:11px; font-weight:600; color:var(--text3); text-transform:uppercase; letter-spacing:0.3px;">Subtotal (Taxable)</div>
              <div style="font-size:16px; font-weight:800; color:var(--text1); margin-top:2px;" id="custSummaryTaxable">₹0.00</div>
            </div>
            <div style="background:var(--bg-primary); padding:10px 14px; border-radius:6px; border:1px solid var(--border);">
              <div style="font-size:11px; font-weight:600; color:var(--text3); text-transform:uppercase; letter-spacing:0.3px;">CGST Amount</div>
              <div style="font-size:16px; font-weight:800; color:var(--text2); margin-top:2px;" id="custSummaryCgst">₹0.00</div>
            </div>
            <div style="background:var(--bg-primary); padding:10px 14px; border-radius:6px; border:1px solid var(--border);">
              <div style="font-size:11px; font-weight:600; color:var(--text3); text-transform:uppercase; letter-spacing:0.3px;">SGST Amount</div>
              <div style="font-size:16px; font-weight:800; color:var(--text2); margin-top:2px;" id="custSummarySgst">₹0.00</div>
            </div>
            <div style="background:linear-gradient(135deg,#eff6ff,#dbeafe); padding:10px 14px; border-radius:6px; border:1px solid #93c5fd;">
              <div style="font-size:11px; font-weight:700; color:#1e40af; text-transform:uppercase; letter-spacing:0.3px;">Grand Total</div>
              <div style="font-size:18px; font-weight:800; color:#1d4ed8; margin-top:2px;" id="custSummaryGrand">₹0.00</div>
            </div>
          </div>
          <div style="font-size:12px; font-weight:600; color:var(--text2); font-style:italic;" id="custSummaryWords">
            Words: Zero Rupees Only
          </div>
          <div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border);">
            <label style="font-size:11.5px;font-weight:700;color:var(--text1);display:block;margin-bottom:4px;">📝 Company Terms / Notes (Shown on Printed Custom Invoice)</label>
            <textarea id="custInvTermsInput" class="form-input" rows="2" placeholder="Enter or customize terms &amp; conditions for this invoice..." style="width:100%;box-sizing:border-box;font-size:12px;resize:vertical;"></textarea>
          </div>
        </div>

        <div style="display:flex; justify-content:flex-end; gap:12px; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn btn-outline" id="cancelCustInvModal" style="padding:8px 18px; font-weight:600;">Cancel</button>
          <button type="submit" class="btn btn-primary" id="btnSaveCustInv" style="background:linear-gradient(135deg,#4f46e5,#3b82f6); color:#fff; font-weight:700; padding:9px 24px; border-radius:6px; box-shadow:0 2px 4px rgba(79,70,229,0.25);">💾 Save & Print Custom Invoice</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const invTypeSel = document.getElementById("custInvType");
  const dealerSec = document.getElementById("dealerCommissionSection");
  const sameConsigneeCb = document.getElementById("custSameConsignee");
  const itemsTbody = document.getElementById("custItemsTbody");

  async function refreshCustomInvPreview() {
    const prevEl = document.getElementById("custInvLiveNoPreview");
    if (!prevEl) return;
    const res = await fetchInvoiceNumberPreview({
      companyId: activeCompId,
      partyType: 'all',
      billingType: 'Custom Invoice',
      date: document.getElementById("custInvDate")?.value || new Date().toISOString().split('T')[0],
      isCustom: true,
      customType: invTypeSel?.value || 'salary'
    });
    if (res && res.success) {
      prevEl.textContent = res.preview_invoice_no || 'Auto';
    }
  }
  refreshCustomInvPreview();
  if (typeof window.fetchCompanyPaymentTerms === "function") {
    window.fetchCompanyPaymentTerms(activeCompId).then(bundle => {
      const custTermsEl = document.getElementById("custInvTermsInput");
      if (custTermsEl && !custTermsEl.value.trim()) {
        custTermsEl.value = window.resolveModePaymentTermText(bundle, "all") || window.resolveModePaymentTermText(bundle, "bank") || "";
      }
    }).catch(() => {});
  }
  invTypeSel?.addEventListener("change", refreshCustomInvPreview);
  document.getElementById("custInvDate")?.addEventListener("change", refreshCustomInvPreview);

  sameConsigneeCb.addEventListener("change", () => {
    if (sameConsigneeCb.checked) {
      document.getElementById("custConName").value = document.getElementById("custRecName").value;
      document.getElementById("custConAddr").value = document.getElementById("custRecAddr").value;
      document.getElementById("custConState").value = document.getElementById("custRecState").value;
      document.getElementById("custConStateCode").value = document.getElementById("custRecStateCode").value;
      document.getElementById("custConGstin").value = document.getElementById("custRecGstin").value;
    }
  });

  document.getElementById("custRecName").addEventListener("input", () => { if (sameConsigneeCb.checked) document.getElementById("custConName").value = document.getElementById("custRecName").value; });
  document.getElementById("custRecAddr").addEventListener("input", () => { if (sameConsigneeCb.checked) document.getElementById("custConAddr").value = document.getElementById("custRecAddr").value; });
  document.getElementById("custRecState").addEventListener("input", () => { if (sameConsigneeCb.checked) document.getElementById("custConState").value = document.getElementById("custRecState").value; });
  document.getElementById("custRecStateCode").addEventListener("input", () => { if (sameConsigneeCb.checked) document.getElementById("custConStateCode").value = document.getElementById("custRecStateCode").value; });
  document.getElementById("custRecGstin").addEventListener("input", () => { if (sameConsigneeCb.checked) document.getElementById("custConGstin").value = document.getElementById("custRecGstin").value; });

  // ═══════════════ EXCEL MATRIX CALCULATOR LOGIC ═══════════════
  let dealerModels = [
    { id: "m1", name: "Tiller", rate: 2000, bonus: 0 },
    { id: "m2", name: "8D6", rate: 1500, bonus: 0 },
    { id: "m3", name: "6D3 5-12", rate: 1000, bonus: 0 },
    { id: "m4", name: "7P3 Win", rate: 500, bonus: 0 },
    { id: "m5", name: "Water Pumps", rate: 500, bonus: 0 }
  ];

  function getJuly2026SampleRows() {
    return [
      { sr: 1, dealer_name: "KOTHAMMATHALLI ENTERPRISES", inv_no: "AGRSIAP2627/0019", inv_date: "7/6/2026", qtys: { m4: 4 }, value: 96000, remarks: "" },
      { sr: 2, dealer_name: "CHANDRAKALA RYTHU", inv_no: "AGRSIAP2627/0020", inv_date: "07-072026", qtys: { m4: 26 }, value: 650000, remarks: "" },
      { sr: 3, dealer_name: "SRI KANKA MAHALAKSHMI AGROS", inv_no: "AGRSIAP2627/0021", inv_date: "7/8/2026", qtys: { m4: 10 }, value: 250000, remarks: "" },
      { sr: 4, dealer_name: "PASHA AGRO INDUSTRIES", inv_no: "AGRSIAP2627/0022", inv_date: "7/14/2026", qtys: { m5: 10 }, value: 100001, remarks: "" },
      { sr: 5, dealer_name: "SRI KANKAMAHALAKSHMI BMB AGROS", inv_no: "AGRSIAP2627/0023", inv_date: "7/17/2026", qtys: { m2: 1 }, value: 72500, remarks: "" },
      { sr: 6, dealer_name: "MANASWINI ENTERPRISES", inv_no: "AGRSIAP2627/0025", inv_date: "7/17/2026", qtys: { m4: 10 }, value: 250005, remarks: "" },
      { sr: 7, dealer_name: "MANASALAKSHMI ENTERPRISES", inv_no: "AGRSIAP2627/0026", inv_date: "7/20/2026", qtys: { m5: 1 }, value: 10001, remarks: "" },
      { sr: 8, dealer_name: "SRI KANKAMAHALAKSHMI BMB AGROS", inv_no: "AGRSIAP2627/0027", inv_date: "7/20/2026", qtys: { m2: 2 }, value: 145001, remarks: "" },
      { sr: 9, dealer_name: "MANASALAKSHMI ENTERPRISES", inv_no: "AGRSIAP2627/0028", inv_date: "7/24/2026", qtys: { m5: 5 }, value: 50000, remarks: "" },
      { sr: 10, dealer_name: "SV AGRO TRADERS", inv_no: "AGRSIAP2627/0029", inv_date: "7/24/2026", qtys: { m5: 2 }, value: 20000, remarks: "" },
      { sr: 11, dealer_name: "KOTHAMATHALLI ENTERPRISES", inv_no: "AGRSIAP2627/0030", inv_date: "7/27/2026", qtys: { m2: 5 }, value: 300000, remarks: "" },
      { sr: 12, dealer_name: "SRI SIVANI AUTOMOBILES", inv_no: "AGRSIAP2627/0031", inv_date: "7/27/2026", qtys: { m2: 5, m3: 3, m4: 2 }, value: 531000, remarks: "" },
      { sr: 13, dealer_name: "SV AGRO TRADERS", inv_no: "AGRSIAP2627/0032", inv_date: "7/28/2026", qtys: { m2: 1 }, value: 60000, remarks: "" }
    ];
  }

  let dealerMatrixRows = getJuly2026SampleRows();

  function renderDealerMatrix() {
    const thead = document.getElementById("dealerMatrixTHead");
    const tbody = document.getElementById("dealerMatrixTBody");
    const tfoot = document.getElementById("dealerMatrixTFoot");
    const summaryTbody = document.getElementById("dealerSummaryTBody");
    if (!thead || !tbody || !tfoot) return;

    // Header
    let headHtml = `
      <tr style="background:#dbeafe; color:#1e40af; font-weight:bold; font-size:11.5px;">
        <th style="padding:7px 4px; border:1px solid #bfdbfe; width:45px; text-align:center;">SR.NO</th>
        <th style="padding:7px 8px; border:1px solid #bfdbfe; min-width:220px;">DEALER NAME</th>
        <th style="padding:7px 6px; border:1px solid #bfdbfe; width:130px; min-width:120px;">INV.NO</th>
        <th style="padding:7px 6px; border:1px solid #bfdbfe; width:95px; min-width:90px; text-align:center;">INV.DATE</th>
    `;
    dealerModels.forEach((m) => {
      headHtml += `
        <th style="padding:4px 6px; border:1px solid #bfdbfe; text-align:center; min-width:95px; background:#eff6ff;">
          <div style="display:flex; flex-direction:column; gap:3px; align-items:center;">
            <input type="text" class="form-input matrixModelNameInp" data-mid="${m.id}" value="${esc(m.name)}" style="width:100%; font-size:11.5px; font-weight:bold; text-align:center; padding:3px 4px; box-sizing:border-box; border-radius:4px;" title="Edit Model Name">
            <div style="display:flex; align-items:center; gap:2px; font-size:10px; color:#1e40af;">
              <span style="font-weight:600;">Rate ₹</span>
              <input type="number" class="form-input matrixModelRateInp" data-mid="${m.id}" value="${m.rate}" style="width:60px; font-size:11px; text-align:center; padding:2px 3px; box-sizing:border-box; font-weight:600; border-radius:4px;" title="Edit Commission Rate (₹)">
              ${dealerModels.length > 1 ? `<button type="button" class="delMatrixColBtn" data-mid="${m.id}" style="background:none; border:none; color:#ef4444; font-weight:bold; cursor:pointer; font-size:13px; padding:0 2px;" title="Delete Column">&times;</button>` : ''}
            </div>
          </div>
        </th>
      `;
    });
    headHtml += `
        <th style="padding:7px 6px; border:1px solid #bfdbfe; width:85px; min-width:80px; text-align:center;">TOTAL QTY</th>
        <th style="padding:7px 8px; border:1px solid #bfdbfe; width:110px; min-width:100px; text-align:right;">VALUE (₹)</th>
        <th style="padding:7px 8px; border:1px solid #bfdbfe; min-width:120px;">REMARKS</th>
        <th style="padding:7px 4px; border:1px solid #bfdbfe; width:45px; text-align:center;">ACT</th>
      </tr>
    `;
    thead.innerHTML = headHtml;

    // Body
    let bodyHtml = "";
    let colTotals = {};
    dealerModels.forEach(m => colTotals[m.id] = 0);
    let grandUnitsAllRows = 0;

    dealerMatrixRows.forEach((r, rIdx) => {
      let rowQtySum = 0;
      let modelColsHtml = "";

      dealerModels.forEach(m => {
        const q = parseInt(r.qtys && r.qtys[m.id] !== undefined ? r.qtys[m.id] : 0, 10) || 0;
        colTotals[m.id] += q;
        rowQtySum += q;
        modelColsHtml += `
          <td style="padding:3px; border:1px solid #bfdbfe; text-align:center;">
            <input type="number" min="0" class="form-input matrixCellInp" data-ridx="${rIdx}" data-mid="${m.id}" value="${q || ''}" style="width:100%; text-align:center; font-size:12px; font-weight:600; padding:4px 3px; box-sizing:border-box; border-radius:4px;">
          </td>
        `;
      });

      grandUnitsAllRows += rowQtySum;

      bodyHtml += `
        <tr style="background:${rIdx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
          <td style="padding:4px; border:1px solid #bfdbfe; text-align:center; font-weight:600; color:#64748b; font-size:11px;">${rIdx + 1}</td>
          <td style="padding:3px; border:1px solid #bfdbfe;">
            <input type="text" class="form-input matrixDealerInp" data-ridx="${rIdx}" value="${esc(r.dealer_name || '')}" placeholder="Dealer Name" style="width:100%; font-size:11.5px; padding:4px 6px; box-sizing:border-box; border-radius:4px;">
          </td>
          <td style="padding:3px; border:1px solid #bfdbfe;">
            <input type="text" class="form-input matrixInvNoInp" data-ridx="${rIdx}" value="${esc(r.inv_no || '')}" placeholder="Inv No" style="width:100%; font-size:11.5px; padding:4px 6px; box-sizing:border-box; border-radius:4px;">
          </td>
          <td style="padding:3px; border:1px solid #bfdbfe;">
            <input type="text" class="form-input matrixInvDateInp" data-ridx="${rIdx}" value="${esc(r.inv_date || '')}" placeholder="Date" style="width:100%; text-align:center; font-size:11.5px; padding:4px 6px; box-sizing:border-box; border-radius:4px;">
          </td>
          ${modelColsHtml}
          <td style="padding:4px; border:1px solid #bfdbfe; text-align:center; font-weight:800; color:#1e40af; background:#f1f5f9; font-size:12px;">${rowQtySum}</td>
          <td style="padding:3px; border:1px solid #bfdbfe;">
            <input type="number" step="0.01" class="form-input matrixValueInp" data-ridx="${rIdx}" value="${r.value !== undefined ? r.value : ''}" placeholder="0.00" style="width:100%; text-align:right; font-size:11.5px; padding:4px 6px; box-sizing:border-box; border-radius:4px;">
          </td>
          <td style="padding:3px; border:1px solid #bfdbfe;">
            <input type="text" class="form-input matrixRemarksInp" data-ridx="${rIdx}" value="${esc(r.remarks || '')}" placeholder="Remarks" style="width:100%; font-size:11.5px; padding:4px 6px; box-sizing:border-box; border-radius:4px;">
          </td>
          <td style="padding:3px; border:1px solid #bfdbfe; text-align:center;">
            <button type="button" class="delMatrixRowBtn" data-ridx="${rIdx}" style="background:#fee2e2; border:1px solid #fca5a5; color:#ef4444; font-weight:bold; cursor:pointer; font-size:13px; width:24px; height:24px; border-radius:4px; display:inline-flex; align-items:center; justify-content:center;" title="Delete Row">&times;</button>
          </td>
        </tr>
      `;
    });
    tbody.innerHTML = bodyHtml;

    // Footer Rows
    let totRowCols = "";
    let rateRowCols = "";
    let amtRowCols = "";
    let grandCommissionAmt = 0;
    const summaryRowsArr = [];

    dealerModels.forEach(m => {
      const u = colTotals[m.id] || 0;
      const r = parseFloat(m.rate || 0);
      const b = parseFloat(m.bonus || 0);
      const comm = (u * r) + b;
      grandCommissionAmt += comm;

      totRowCols += `<td style="padding:6px; border:1px solid #bfdbfe; text-align:center; font-weight:800; font-size:12px; color:#1e40af;">${u}</td>`;
      rateRowCols += `<td style="padding:6px; border:1px solid #bfdbfe; text-align:center; font-weight:700; font-size:11.5px; color:#0369a1;">₹${r}</td>`;
      amtRowCols += `<td style="padding:6px; border:1px solid #bfdbfe; text-align:center; font-weight:800; font-size:12px; color:#15803d;">₹${comm.toFixed(0)}</td>`;

      summaryRowsArr.push({ model: m.name, rate: r, units: u, bonus: b, total: comm });
    });

    let footHtml = `
      <tr style="background:#dbeafe; font-weight:bold;">
        <td colspan="4" style="padding:6px 8px; text-align:right; border:1px solid #bfdbfe; color:#1e40af;">TOTAL UNITS SOLD:</td>
        ${totRowCols}
        <td style="padding:6px; text-align:center; border:1px solid #bfdbfe; color:#1e40af; font-size:12.5px;">${grandUnitsAllRows}</td>
        <td colspan="3" style="border:1px solid #bfdbfe;"></td>
      </tr>
      <tr style="background:#f0f9ff; font-weight:bold;">
        <td colspan="4" style="padding:6px 8px; text-align:right; border:1px solid #bfdbfe; color:#0369a1;">COMMISSION RATE (₹):</td>
        ${rateRowCols}
        <td colspan="4" style="border:1px solid #bfdbfe;"></td>
      </tr>
      <tr style="background:#dcfce7; font-weight:bold;">
        <td colspan="4" style="padding:6px 8px; text-align:right; border:1px solid #bfdbfe; color:#15803d; font-size:12.5px;">COMMISSION AMOUNT (₹):</td>
        ${amtRowCols}
        <td colspan="4" style="padding:6px 8px; text-align:right; border:1px solid #bfdbfe; font-size:13.5px; color:#15803d; font-weight:800;">₹${grandCommissionAmt.toFixed(2)}</td>
      </tr>
    `;
    tfoot.innerHTML = footHtml;

    // Summary Table
    if (summaryTbody) {
      summaryTbody.innerHTML = summaryRowsArr.map(s => `
        <tr>
          <td style="padding:6px 8px; border:1px solid #bfdbfe; font-weight:600; color:#1e293b;">${esc(s.model)}</td>
          <td style="padding:6px 8px; border:1px solid #bfdbfe; text-align:center;">₹${s.rate.toFixed(2)}</td>
          <td style="padding:6px 8px; border:1px solid #bfdbfe; text-align:center; font-weight:bold; color:#1d4ed8;">${s.units}</td>
          <td style="padding:6px 8px; border:1px solid #bfdbfe; text-align:center;">₹${s.bonus.toFixed(2)}</td>
          <td style="padding:6px 8px; border:1px solid #bfdbfe; text-align:right; font-weight:bold; color:#15803d;">₹${s.total.toFixed(2)}</td>
        </tr>
      `).join("");
    }

    const grandCommEl = document.getElementById("dealerTotalCommissionAmt");
    if (grandCommEl) grandCommEl.innerText = `₹${grandCommissionAmt.toFixed(2)}`;

    // Auto-update first item value in line items
    if (invTypeSel.value === "dealers_commission") {
      const firstValInp = itemsTbody.querySelector("tr .custItemVal");
      if (firstValInp) {
        firstValInp.value = grandCommissionAmt;
        recalcCustomTotals();
      }
    }

    // Attach Event Handlers
    tbody.querySelectorAll(".matrixDealerInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        if (dealerMatrixRows[ridx]) dealerMatrixRows[ridx].dealer_name = e.target.value;
      });
    });

    tbody.querySelectorAll(".matrixInvNoInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        if (dealerMatrixRows[ridx]) dealerMatrixRows[ridx].inv_no = e.target.value;
      });
    });

    tbody.querySelectorAll(".matrixInvDateInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        if (dealerMatrixRows[ridx]) dealerMatrixRows[ridx].inv_date = e.target.value;
      });
    });

    tbody.querySelectorAll(".matrixValueInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        if (dealerMatrixRows[ridx]) dealerMatrixRows[ridx].value = parseFloat(e.target.value || 0);
      });
    });

    tbody.querySelectorAll(".matrixRemarksInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        if (dealerMatrixRows[ridx]) dealerMatrixRows[ridx].remarks = e.target.value;
      });
    });

    tbody.querySelectorAll(".matrixCellInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        const mid = e.target.dataset.mid;
        if (dealerMatrixRows[ridx]) {
          if (!dealerMatrixRows[ridx].qtys) dealerMatrixRows[ridx].qtys = {};
          dealerMatrixRows[ridx].qtys[mid] = parseInt(e.target.value || 0, 10);
          renderDealerMatrix();
        }
      });
    });

    tbody.querySelectorAll(".delMatrixRowBtn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        const ridx = parseInt(e.target.dataset.ridx, 10);
        dealerMatrixRows.splice(ridx, 1);
        renderDealerMatrix();
      });
    });

    thead.querySelectorAll(".matrixModelNameInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const mid = e.target.dataset.mid;
        const m = dealerModels.find(x => x.id === mid);
        if (m) {
          m.name = e.target.value;
          renderDealerMatrix();
        }
      });
    });

    thead.querySelectorAll(".matrixModelRateInp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const mid = e.target.dataset.mid;
        const m = dealerModels.find(x => x.id === mid);
        if (m) {
          m.rate = parseFloat(e.target.value || 0);
          renderDealerMatrix();
        }
      });
    });

    thead.querySelectorAll(".delMatrixColBtn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        const mid = e.target.dataset.mid;
        dealerModels = dealerModels.filter(x => x.id !== mid);
        renderDealerMatrix();
      });
    });
  }

  document.getElementById("btnAddDealerMatrixRow").addEventListener("click", () => {
    dealerMatrixRows.push({
      sr: dealerMatrixRows.length + 1,
      dealer_name: "",
      inv_no: "",
      inv_date: new Date().toLocaleDateString('en-IN'),
      qtys: {},
      value: 0,
      remarks: ""
    });
    renderDealerMatrix();
  });

  document.getElementById("btnAddDealerModelCol").addEventListener("click", () => {
    const mName = prompt("Enter Product Model Name:", "New Model");
    if (!mName || !mName.trim()) return;
    const rateStr = prompt("Enter Commission Rate (₹):", "500");
    const mRate = parseFloat(rateStr || 0);
    const newMid = "m_" + Date.now();
    dealerModels.push({ id: newMid, name: mName.trim(), rate: mRate, bonus: 0 });
    renderDealerMatrix();
  });

  document.getElementById("btnResetDealerSampleData").addEventListener("click", () => {
    if (confirm("Reset breakdown matrix to July 2026 sample data?")) {
      dealerMatrixRows = getJuly2026SampleRows();
      renderDealerMatrix();
    }
  });

  function resetItemsForType(type) {
    itemsTbody.innerHTML = "";
    if (type === "salary") {
      dealerSec.style.display = "none";
      addItemRow("Reimbursment of labour charge-July-2026", "998511", 12000, 0);
    } else if (type === "rent") {
      dealerSec.style.display = "none";
      addItemRow("Godown Rent for July-2026", "997212", 20000, 18);
    } else if (type === "dealers_commission") {
      dealerSec.style.display = "block";
      addItemRow("Commission for July 2026", "996111", 59000, 18);
      renderDealerMatrix();
    } else if (type === "expenditure") {
      dealerSec.style.display = "none";
      addItemRow("Expenditure Charges", "998511", 10000, 0);
    } else if (type === "transport_misc") {
      dealerSec.style.display = "none";
      addItemRow("Transport charges (Rcpm To Kurnool) P.B.Enterprises,Inv no- AGRSIAP2526/00067", "996511", 9500, 5);
      addItemRow("Transport charges (Rcpm To ) P.B.Enterprises,Inv no- AGRSIAP2526/00066", "996511", 13000, 5);
    }
    recalcCustomTotals();
  }

  function addItemRow(desc = "", hsn = "", val = 0, gst = 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td style="padding:4px;"><input type="text" class="form-input custItemDesc" value="${esc(desc)}" required style="width:100%; box-sizing:border-box; padding:4px 6px; font-size:12px;"></td>
      <td style="padding:4px;"><input type="text" class="form-input custItemHsn" value="${esc(hsn)}" required style="width:100%; box-sizing:border-box; text-align:center; padding:4px 6px; font-size:12px;"></td>
      <td style="padding:4px;"><input type="number" step="0.01" class="form-input custItemVal" value="${val}" required style="width:100%; box-sizing:border-box; text-align:right; padding:4px 6px; font-size:12px;"></td>
      <td style="padding:4px;"><input type="number" step="0.01" class="form-input custItemGst" value="${gst}" required style="width:100%; box-sizing:border-box; text-align:center; padding:4px 6px; font-size:12px;"></td>
      <td style="text-align:right; font-weight:700; padding:4px 6px;" class="custItemTotalTd">₹0.00</td>
      <td style="text-align:center; padding:4px;"><button type="button" class="btn btn-sm btn-danger removeCustItemBtn" style="padding:2px 6px; font-size:12px; line-height:1;">&times;</button></td>
    `;
    itemsTbody.appendChild(tr);

    tr.querySelector(".custItemVal").addEventListener("input", recalcCustomTotals);
    tr.querySelector(".custItemGst").addEventListener("input", recalcCustomTotals);
    tr.querySelector(".removeCustItemBtn").addEventListener("click", () => {
      tr.remove();
      recalcCustomTotals();
    });
  }

  document.getElementById("btnAddCustItem").addEventListener("click", () => {
    addItemRow("", "", 0, 0);
    recalcCustomTotals();
    const lastRow = itemsTbody.lastElementChild;
    if (lastRow) {
      setTimeout(() => {
        lastRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 30);
    }
  });

  invTypeSel.addEventListener("change", (e) => {
    resetItemsForType(e.target.value);
  });

  function recalcCustomTotals() {
    let totTaxable = 0;
    let totCgst = 0;
    let totSgst = 0;
    let grandTot = 0;

    itemsTbody.querySelectorAll("tr").forEach(tr => {
      const val = parseFloat(tr.querySelector(".custItemVal")?.value || 0);
      const gst = parseFloat(tr.querySelector(".custItemGst")?.value || 0);
      const cgstAmt = (val * (gst / 2)) / 100;
      const sgstAmt = (val * (gst / 2)) / 100;
      const total = val + cgstAmt + sgstAmt;

      totTaxable += val;
      totCgst += cgstAmt;
      totSgst += sgstAmt;
      grandTot += total;

      const totalTd = tr.querySelector(".custItemTotalTd");
      if (totalTd) totalTd.innerText = `₹${total.toFixed(2)}`;
    });

    document.getElementById("custSummaryTaxable").innerText = `₹${totTaxable.toFixed(2)}`;
    document.getElementById("custSummaryCgst").innerText = `₹${totCgst.toFixed(2)}`;
    document.getElementById("custSummarySgst").innerText = `₹${totSgst.toFixed(2)}`;
    document.getElementById("custSummaryGrand").innerText = `₹${grandTot.toFixed(2)}`;
    document.getElementById("custSummaryWords").innerText = `Words: ${numberToWordsINR ? numberToWordsINR(Math.round(grandTot)) : Math.round(grandTot) + ' Rupees Only'}`;
  }

  resetItemsForType("salary");

  document.getElementById("closeCustInvModal").addEventListener("click", () => modal.remove());
  document.getElementById("cancelCustInvModal").addEventListener("click", () => modal.remove());

  document.getElementById("custInvForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const type = invTypeSel.value;
    const invDate = document.getElementById("custInvDate").value;

    const recName = document.getElementById("custRecName").value.trim();
    const recAddr = document.getElementById("custRecAddr").value.trim();
    const recState = document.getElementById("custRecState").value.trim();
    const recStateCode = document.getElementById("custRecStateCode").value.trim();
    const recGstin = document.getElementById("custRecGstin").value.trim();

    const conName = document.getElementById("custConName").value.trim();
    const conAddr = document.getElementById("custConAddr").value.trim();
    const conState = document.getElementById("custConState").value.trim();
    const conStateCode = document.getElementById("custConStateCode").value.trim();
    const conGstin = document.getElementById("custConGstin").value.trim();

    const items = [];
    let grandTotal = 0;

    itemsTbody.querySelectorAll("tr").forEach(tr => {
      const desc = tr.querySelector(".custItemDesc")?.value.trim() || "";
      const hsn = tr.querySelector(".custItemHsn")?.value.trim() || "";
      const val = parseFloat(tr.querySelector(".custItemVal")?.value || 0);
      const gst = parseFloat(tr.querySelector(".custItemGst")?.value || 0);
      const cgstAmt = (val * (gst / 2)) / 100;
      const sgstAmt = (val * (gst / 2)) / 100;
      const total = val + cgstAmt + sgstAmt;
      grandTotal += total;

      items.push({
        description: desc,
        product_name: desc,
        hsn_sac: hsn,
        hsn_code: hsn,
        taxable_value: val,
        gst_rate: gst,
        cgst_rate: gst / 2,
        sgst_rate: gst / 2,
        cgst_amount: cgstAmt,
        sgst_amount: sgstAmt,
        cgst: cgstAmt,
        sgst: sgstAmt,
        quantity: 1,
        unit: "NOS",
        rate: val,
        total_value: total,
        total: total
      });
    });

    if (items.length === 0) {
      showToast("Please add at least one line item", "warning");
      return;
    }

    const dealerBreakdown = [];
    if (type === "dealers_commission") {
      let colTotals = {};
      dealerModels.forEach(m => colTotals[m.id] = 0);
      dealerMatrixRows.forEach(r => {
        dealerModels.forEach(m => {
          const q = parseInt(r.qtys && r.qtys[m.id] !== undefined ? r.qtys[m.id] : 0, 10) || 0;
          colTotals[m.id] += q;
        });
      });

      dealerModels.forEach(m => {
        const u = colTotals[m.id] || 0;
        const r = parseFloat(m.rate || 0);
        const b = parseFloat(m.bonus || 0);
        const t = (u * r) + b;
        dealerBreakdown.push({ model: m.name, rate: r, units: u, bonus: b, total: t });
      });
    }

    const metaObj = {
      dealer_breakdown: dealerBreakdown,
      dealer_models: dealerModels,
      dealer_matrix_rows: dealerMatrixRows
    };

    const payload = {
      action: "create-custom-invoice",
      company_id: activeCompId,
      custom_type: type,
      invoice_number: document.getElementById("custInvCustomNoInput")?.value.trim() || null,
      sale_date: invDate,
      receiver_name: recName,
      receiver_address: recAddr,
      receiver_state: recState,
      receiver_state_code: recStateCode,
      receiver_gstin: recGstin,
      consignee_name: conName,
      consignee_address: conAddr,
      consignee_state: conState,
      consignee_state_code: conStateCode,
      consignee_gstin: conGstin,
      items: items,
      grand_total: grandTotal,
      terms_conditions: (document.getElementById("custInvTermsInput")?.value || "").trim() || null,
      custom_meta_json: JSON.stringify(metaObj)
    };

    const submitBtn = document.getElementById("btnSaveCustInv");
    setButtonLoading(submitBtn, true, "Saving Custom Invoice...");

    try {
      const res = await fetch(`${API_BASE}/sales`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify(payload)
      });
      const d = await res.json();
      if (d.success) {
        showToast(d.message || "Custom Invoice created successfully!", "success");
        modal.remove();

        const saleObj = d.sale || {
          id: d.sale_id,
          invoice_number: d.invoice_number,
          company_id: activeCompId,
          customer_name: recName,
          receiver_address: recAddr,
          receiver_state: recState,
          receiver_state_code: recStateCode,
          customer_gstin: recGstin,
          consignee_name: conName,
          consignee_address: conAddr,
          consignee_state: conState,
          consignee_state_code: conStateCode,
          consignee_gstin: conGstin,
          invoice_date: invDate,
          grand_total: grandTotal,
          terms_conditions: (document.getElementById("custInvTermsInput")?.value || "").trim() || "",
          custom_type: type,
          dealer_breakdown: dealerBreakdown,
          custom_meta_json: JSON.stringify(metaObj)
        };
        saleObj.custom_type = type;
        saleObj.dealer_breakdown = dealerBreakdown;
        saleObj.custom_meta_json = saleObj.custom_meta_json || JSON.stringify(metaObj);

        const itemsArr = (d.items && d.items.length > 0) ? d.items : items;
        printCustomInvoice(saleObj, itemsArr);

        if (typeof onSuccess === "function") onSuccess();
      } else {
        showToast(d.error || "Failed to create custom invoice", "error");
        setButtonLoading(submitBtn, false);
      }
    } catch (err) {
      showToast("Error: " + err.message, "error");
      setButtonLoading(submitBtn, false);
    }
  });
}

// ── Helper: Print Delivery Challan (Dual Copies: Original & Customer Copy) ──
function printDeliveryChallan(sale, items, payments = [], returns = [], existingWin = null) {
  let printWin = existingWin;
  if (!printWin || printWin.closed) {
    printWin = window.open('', '_blank', 'width=900,height=1000');
  }
  if (!printWin) {
    if (typeof showToast === 'function') showToast("⚠️ Pop-up window was blocked by your browser! Please allow pop-ups for this website.", "warning");
    return;
  }
  const compMeta = window.resolveCompanyPrintMeta ? window.resolveCompanyPrintMeta(sale.company_id || null, sale) : null;
  const compIdToFind = sale.company_id || (selectedCompanyId && selectedCompanyId !== "all" ? parseInt(selectedCompanyId) : 1);
  const compList = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
  const matchedComp = compMeta?.matchedComp || compList.find(c => c.id == compIdToFind) || compList[0] || {};
  const returnsList = (returns && returns.length > 0) ? returns : (sale.returns || []);
  const websiteUrl = compMeta?.websiteUrl || matchedComp.website || sale.company_website || sale.website || 'https://manageetha.in';

  const compName = compMeta?.compName || matchedComp.name || sale.company_name || 'Business ERP';
  const fullAddrStr = compMeta?.fullAddrStr || matchedComp.address || sale.company_address || '—';
  const compGstin = compMeta?.compGstin || matchedComp.gstin || sale.company_gstin || '—';
  const compPhone = compMeta?.compPhone || matchedComp.phone || matchedComp.contact_no || sale.company_phone || sale.company_cell || '—';
  const compEmail = compMeta?.compEmail || matchedComp.email || matchedComp.contact_email || sale.company_email || '—';
  const compHsn = compMeta?.compHsn || matchedComp.hsn_code || sale.company_hsn || '';

  const bankName = compMeta?.bankName || matchedComp.bank_name || sale.bank_name || 'STATE BANK OF INDIA';
  const bankAcNo = compMeta?.bankAcNo || matchedComp.bank_account || matchedComp.account_number || matchedComp.ac_no || sale.bank_account || '42262088984';
  const bankIfsc = compMeta?.bankIfsc || matchedComp.bank_ifsc || matchedComp.ifsc_code || matchedComp.ifsc || sale.bank_ifsc || 'SBIN000907';
  const bankBranch = compMeta?.bankBranch || matchedComp.bank_branch || matchedComp.branch_name || matchedComp.branch || sale.bank_branch || 'RAMACHANDRAPURAM';

  const supplyType = sale.supply_type || 'Direct Sale';
  const payMode = (sale.payment_mode || 'cash').toLowerCase();
  const dcWrMeta = extractWarrantyReplacementMeta(sale);
  const rawDcNo = sale.challan_number || sale.id;
  const dcRefStr = String(rawDcNo).toUpperCase().startsWith('DC') ? String(rawDcNo) : `DC-${rawDcNo}`;

  const targetDcTotal = parseFloat(sale.dc_grand_total || sale.grand_total || 0);
  const itemsDcSum = items.reduce((acc, i) => acc + parseFloat(i.dc_total || i.total || (parseFloat(i.rate || 0) * (parseInt(i.quantity || 1)))), 0);
  const dcGrandTotal = targetDcTotal > 0 ? targetDcTotal : itemsDcSum;
  const dcRatio = (itemsDcSum > 0 && targetDcTotal > 0 && Math.abs(targetDcTotal - itemsDcSum) > 0.5) ? (targetDcTotal / itemsDcSum) : 1;

  const discountAmt = parseFloat(sale.discount_amount || 0);
  const discType = sale.discount_type || 'flat';
  const discVal = parseFloat(sale.discount_value || 0);
  const subtotalBeforeOverallDisc = Math.round((dcGrandTotal + discountAmt) * 100) / 100;

  const itemRowsHtml = items.map((it, idx) => {
    const rawSn = it.serial_number ? String(it.serial_number).trim() : '';
    const hasSn = rawSn && rawSn !== '—' && rawSn.toUpperCase() !== 'NA' && rawSn.toUpperCase() !== 'N/A';
    const prodName = it.description || it.product_name || 'Item';
    const modelName = it.model || it.model_name || it.product_model || '';
    const fullProdTitle = modelName ? `${prodName} / ${modelName}` : prodName;
    const rawLineVal = parseFloat(it.dc_total || it.total || (parseFloat(it.rate || 0) * (parseInt(it.quantity || 1))));
    const lineDcVal = Math.round((rawLineVal * dcRatio) * 100) / 100;
    const discPct = parseFloat(it.discount !== undefined ? it.discount : (it.discount_percent || 0));
    let pricingTag = "";
    if (discPct > 0) pricingTag += ` <span style="font-size:10px;color:#15803d;font-weight:700;">[${discPct}% OFF]</span>`;

    const snBadge = hasSn ? `
      <div style="font-size:10px;color:#15803d;margin-top:2px;font-weight:bold;">
        ⚙️ Chassis / Serial No: <span style="background:#e0f2fe;color:#0369a1;padding:1px 5px;border-radius:3px;font-family:monospace;font-size:11px;">${esc(rawSn)}</span>
      </div>
    ` : '';

    return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td>
          <div style="font-weight:bold;font-size:12px;">${esc(fullProdTitle)}${pricingTag}</div>
          ${snBadge}
        </td>
        <td style="text-align:center;">${esc(it.hsn_code || it.hsn_sac || compHsn || '—')}</td>
        <td style="text-align:center;font-weight:bold;">${it.quantity}</td>
        <td style="text-align:center;">${it.gst_rate || 18}%</td>
        <td style="text-align:right;font-weight:bold;">${formatCurrency(lineDcVal)}</td>
      </tr>
    `;
  }).join("");

  const totalPaid = payments.length > 0
    ? payments.reduce((acc, p) => acc + parseFloat(p.amount || 0), 0)
    : parseFloat(sale.paid_amount || 0);

  const pendingDcBal = Math.max(0, dcGrandTotal - totalPaid);
  const isDcCancelled = Boolean(sale.is_cancelled || sale.cancelled || String(sale.status || '').toLowerCase() === 'cancelled');
  const dcCancelReason = String(sale.cancel_reason || '').trim();
  const isDcInvAdded = Boolean(sale.inventory_restored || isDcCancelled);
  const dcCancelledAtStr = sale.cancelled_at ? formatDate(sale.cancelled_at) : '';
  const dcCancelledByStr = String(sale.cancelled_by_name || '').trim();

  function renderSingleDC(copyTitle, showIncentive = false) {
    return `
      <div class="dc-container">
        <div style="display:flex;justify-content:space-between;align-items:center;background:${isDcCancelled ? '#fef2f2' : '#f0fdf4'};border-bottom:1px solid ${isDcCancelled ? '#dc2626' : '#15803d'};padding:2px 6px;margin-bottom:6px;">
          <span style="font-weight:bold;font-size:11px;color:${isDcCancelled ? '#b91c1c' : '#15803d'};">${copyTitle}${isDcCancelled ? ' — ❌ CANCELLED' : ''}</span>
          <span style="font-size:10px;font-style:italic;${isDcCancelled ? 'color:#b91c1c;font-weight:bold;' : ''}">${isDcCancelled ? 'CANCELLED DC • INVENTORY ADDED' : 'Delivery Document'}</span>
        </div>

        <div class="dc-header">
          <span class="gst-badge">GST No. : ${esc(compGstin)}</span>
          <span class="phone-badge">Cell : ${esc(compPhone)}</span>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;padding-top:12px;position:relative;">
            <div style="font-weight:bold;font-size:11.5px;color:#15803d;">
              Dated : <b>${formatDate(sale.sale_date)}</b>
            </div>
            <div class="dc-title" style="margin-bottom:0;position:absolute;left:50%;transform:translateX(-50%);font-size:18px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${isDcCancelled ? '#b91c1c' : '#15803d'};">DELIVERY CHALLAN${isDcCancelled ? ' (CANCELLED)' : ''}</div>
            <div style="text-align:right;">
              <div style="font-size:8.5px;font-weight:bold;color:#15803d;margin-bottom:2px;">📷 SCAN FOR SERVICE TICKET</div>
              ${window.generateBarcodeSVG(dcRefStr, 34, true)}
            </div>
          </div>
          ${isDcCancelled ? `
            <div style="border:2px solid #dc2626;background:#fef2f2;color:#991b1b;padding:6px 10px;margin:6px 0;border-radius:5px;font-size:11px;line-height:1.4;text-align:left;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-weight:bold;font-size:12px;color:#b91c1c;">
                <span>❌ STATUS: DELIVERY CHALLAN${sale.invoice_number ? ` &amp; INVOICE #${esc(sale.invoice_number)}` : ''} CANCELLED</span>
                ${isDcInvAdded ? `<span style="background:#dcfce7;color:#166534;border:1px solid #16a34a;padding:2px 7px;border-radius:4px;font-size:10.5px;">📦 INVENTORY HAS BEEN ADDED</span>` : ''}
              </div>
              <div style="margin-top:4px;color:#7f1d1d;">
                <b>Cancellation Reason / Description:</b> ${esc(dcCancelReason || 'Cancelled')}
                ${(dcCancelledByStr || dcCancelledAtStr) ? `<span style="font-size:10px;"> (${dcCancelledByStr ? `By: ${esc(dcCancelledByStr)}` : ''}${dcCancelledByStr && dcCancelledAtStr ? ' | ' : ''}${dcCancelledAtStr ? `Date: ${esc(dcCancelledAtStr)}` : ''})</span>` : ''}
              </div>
            </div>
          ` : ''}
          ${returnsList.length > 0 ? `
            <div style="border: 2px dashed #dc3545; background: #fff5f5; color: #dc3545; font-weight: bold; text-align: center; padding: 4px; margin: 4px 0; border-radius: 6px; font-size: 11px;">
              ⚠️ NOTICE: PRODUCT(S) RETURNED AGAINST THIS DELIVERY CHALLAN. SEE ATTACHED PAGE 3 FOR SALES RETURN & REFUND VOUCHER DETAILS.
            </div>
          ` : ''}
          ${window.renderPrintCompanyBlock({ ...matchedComp, ...sale }, `
            <div class="company-name">${esc(compName)}</div>
            <div class="comp-info">D.No. 26-1-34/11, H.O. : RAMACHANDRAPURAM</div>
            <div class="comp-info">B.O. : D.No. 4-671/3, DIWANCHERUVU, Y. Junction Rajahmundry</div>
          `, { centered: true, size: 52 })}
        </div>

        <div class="two-col-grid">
          <!-- LEFT BOX: BUYER / RECEIVED -->
          <div class="col-box">
            <div style="font-weight:bold;text-decoration:underline;margin-bottom:6px;color:#15803d;">Buyer / Received</div>
            <div class="info-row"><span class="info-label">Name :</span><span class="info-val">${esc(sale.customer_name || sale.cust_name || 'Counter Customer')}</span></div>
            <div class="info-row"><span class="info-label">Father Name :</span><span class="info-val">${esc(sale.father_name || '—')}</span></div>
            <div class="info-row"><span class="info-label">Village :</span><span class="info-val">${esc(sale.village || '—')}</span></div>
            <div class="info-row"><span class="info-label">Mandal :</span><span class="info-val">${esc(sale.mandal || '—')}</span></div>
            <div class="info-row"><span class="info-label">Cell :</span><span class="info-val">${esc(sale.cell_phone || sale.cust_phone || '—')}</span></div>
            <div class="info-row"><span class="info-label">Lead Generated By :</span><span class="info-val" style="font-weight:bold;color:#1e40af;">${esc(sale.lead_generated_by || '—')}</span></div>
            ${sale.customer_gstin ? `<div class="info-row"><span class="info-label">GSTIN / UIN :</span><span class="info-val" style="font-weight:bold;color:#15803d;">${esc(sale.customer_gstin)}</span></div>` : ''}
            ${supplyType === 'Department Subsidy Scheme' ? `
              <div class="info-row"><span class="info-label">Department :</span><span class="info-val">${esc(sale.scheme_department || 'Agriculture')}</span></div>
              <div class="info-row"><span class="info-label">Application No :</span><span class="info-val">${esc(sale.scheme_app_no || '—')}</span></div>
            ` : ''}
          </div>

          <!-- RIGHT BOX: CHALLAN & SUPPLY DETAILS -->
          <div class="col-box">
            <div class="info-row"><span class="info-label">Delivery Challan No. :</span><span class="info-val" style="color:#b91c1c;font-size:14px;font-weight:bold;">${esc(dcRefStr)}</span></div>
            <div class="info-row"><span class="info-label">Date :</span><span class="info-val">${formatDate(sale.sale_date)}</span></div>
            <div class="info-row"><span class="info-label">Invoice Date :</span><span class="info-val">${formatDate(sale.sale_date)}</span></div>
            <div class="info-row"><span class="info-label">Invoice No. :</span><span class="info-val">${esc(sale.invoice_number || `INV-${sale.id}`)}</span></div>

            <div style="margin-top:6px;border-top:1px solid #15803d;padding-top:4px;">
              <div style="font-weight:bold;font-size:11px;">TYPE OF SUPPLY :</div>
              <div class="supply-grid">
                <div><span class="chk-box">${supplyType === 'Direct Sale' ? '✓' : ''}</span>Direct Sale</div>
                <div><span class="chk-box">${supplyType === 'Sub Dealer' ? '✓' : ''}</span>Sub Dealer</div>
                <div><span class="chk-box">${supplyType === 'Dealer Sale' ? '✓' : ''}</span>Dealer Sale</div>
                <div><span class="chk-box">${supplyType === 'Department Subsidy Scheme' ? '✓' : ''}</span>Scheme</div>
              </div>

              <div style="font-weight:bold;font-size:11px;margin-top:4px;">PAYMENT TYPE :</div>
              <div class="supply-grid">
                <div><span class="chk-box">${payMode === 'bank' ? '✓' : ''}</span>Bank</div>
                <div><span class="chk-box">${payMode === 'cash' ? '✓' : ''}</span>Cash</div>
                <div><span class="chk-box">${payMode === 'finance' ? '✓' : ''}</span>Finance</div>
                <div><span class="chk-box">${payMode === 'credit' ? '✓' : ''}</span>Credit</div>
                <div><span class="chk-box">${(payMode === 'warranty_replacement' || Boolean(dcWrMeta.warrantySubLine)) ? '✓' : ''}</span>Warranty Rep.</div>
              </div>
              ${dcWrMeta.warrantySubLine ? `<div style="font-size:9.5px;font-weight:700;color:#4f46e5;margin-top:3px;background:#eef2ff;padding:3px 6px;border-radius:4px;border:1px solid #c7d2fe;">${esc(dcWrMeta.warrantySubLine)}</div>` : ''}

              <div class="info-row" style="margin-top:4px;"><span class="info-label">Transporter Name :</span><span class="info-val">${esc(sale.transporter_name || '—')}</span></div>
              <div class="info-row"><span class="info-label">Vehicle No :</span><span class="info-val">${esc(sale.transporter_vehicle_no || '—')}</span></div>
            </div>
          </div>
        </div>

        <!-- GOODS TABLE -->
        <table class="items-table">
          <thead>
            <tr>
              <th style="width:40px;">S.No.</th>
              <th>Description of Goods</th>
              <th style="width:90px;">HSN Code</th>
              <th style="width:50px;">Qty</th>
              <th style="width:80px;">GST Rate%</th>
              <th style="width:110px;">Amount Rs.</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHtml}
            ${discountAmt > 0 ? `
              <tr style="background:#f8fafc;font-size:11px;font-weight:600;">
                <td colspan="5" style="text-align:right;">Subtotal (Before Discount):</td>
                <td style="text-align:right;">${formatCurrency(subtotalBeforeOverallDisc)}</td>
              </tr>
              <tr style="background:#fffbeb;font-size:11px;font-weight:700;color:#b45309;">
                <td colspan="5" style="text-align:right;">
                  🏷️ Discount ${discType === 'percent' && discVal > 0 ? `(${discVal}%)` : ''}:
                </td>
                <td style="text-align:right;color:#b45309;">-${formatCurrency(discountAmt)}</td>
              </tr>
            ` : ''}
            <tr style="font-weight:bold;background:#f0fdf4;">
              <td colspan="3" style="text-align:right;">${discountAmt > 0 ? 'NET TOTAL AMOUNT:' : 'TOTAL AMOUNT:'}</td>
              <td style="text-align:center;">${items.reduce((acc, i) => acc + (parseInt(i.quantity) || 1), 0)}</td>
              <td></td>
              <td style="text-align:right;color:#15803d;">${formatCurrency(dcGrandTotal)}</td>
            </tr>
          </tbody>
        </table>

        <!-- PAYMENT STATUS BAR -->
        <div style="border:1px solid #15803d;padding:8px;background:#f0fdf4;margin-bottom:8px;display:flex;justify-content:space-between;font-weight:bold;font-size:12px;">
          <div>Grand Total: ${formatCurrency(dcGrandTotal)}${discountAmt > 0 ? ` <span style="font-size:11px;color:#b45309;font-weight:normal;">(Discount: -${formatCurrency(discountAmt)})</span>` : ''}</div>
          <div style="color:#15803d;">Paid Amount: ${formatCurrency(totalPaid)}</div>
          <div style="color:${pendingDcBal > 0 ? '#b91c1c' : '#15803d'};">
            ${pendingDcBal > 0 ? `⚠️ Remaining Balance: ${formatCurrency(pendingDcBal)}` : `✅ FULLY PAID`}
          </div>
        </div>

        ${payments && payments.length > 0 ? `
          <div style="border:1px solid #cbd5e1;padding:6px 8px;background:#ffffff;margin-bottom:8px;font-size:11px;">
            <div style="font-weight:bold;color:#15803d;margin-bottom:4px;font-size:11px;">💳 Payment Transactions Breakdown (${payments.length} Transaction${payments.length > 1 ? 's' : ''}):</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              ${payments.map(p => `
                <div style="background:#f8fafc;padding:3px 8px;border-radius:4px;border:1px solid #e2e8f0;">
                  <b style="text-transform:uppercase;">${esc(p.payment_mode || 'Cash')}</b>:
                  <span style="color:#15803d;font-weight:700;">${formatCurrency(p.amount)}</span>
                  ${p.transaction_ref ? `<span style="color:#64748b;font-size:10px;">(${esc(p.transaction_ref)})</span>` : ''}
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${sale.lead_generated_by ? `
          <div style="border:1px solid #991b1b;padding:6px 8px;background:#fef2f2;margin-bottom:8px;font-size:11px;color:#991b1b;">
            👤 <b>Lead Generated By:</b> ${esc(sale.lead_generated_by)}${showIncentive && sale.lead_incentive_amount ? ` | 💰 <b>Released Lead Incentive:</b> ₹${parseFloat(sale.lead_incentive_amount || 0).toFixed(2)}` : ''}
          </div>
        ` : ''}

        <div style="border:1px solid #cbd5e1;padding:6px 8px;background:#f8fafc;margin-bottom:8px;font-size:10px;color:#1e293b;">
          <div style="font-weight:bold;color:#15803d;text-decoration:underline;margin-bottom:2px;">Company Terms &amp; Notes:</div>
          <div style="white-space:pre-line;line-height:1.3;">${esc(formatSaleTermsWithWarranty(sale.terms_conditions, dcWrMeta.warrantySubLine, '1. All goods supplied in good working condition.\n2. Payment terms as agreed upon.\n3. Warranty as per manufacturer norms.'))}</div>
          ${(isDcCancelled && showIncentive) ? `
            <div style="border:1.5px solid #d97706;padding:6px 8px;background:#fffbeb;margin-top:6px;font-size:10.5px;color:#78350f;border-radius:4px;">
              <div style="font-weight:bold;color:#92400e;text-decoration:underline;margin-bottom:2px;">Note / Terms (Company Copy — Return &amp; Store Verification):</div>
              <div style="line-height:1.35;">Item should be checked while returned with full condition. Physical stock should be present in the inventory at the store.</div>
            </div>
          ` : ''}
        </div>

        <!-- FOOTER & BANK DETAILS -->
        <div class="footer-grid" style="display:block;padding:8px;border:1px solid #15803d;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">
            <div style="font-size:11px;line-height:1.4;">
              <div style="font-weight:bold;margin-bottom:2px;color:#15803d;">Bank Details : ${esc(bankName)}</div>
              <div>A/c No. : <b>${esc(bankAcNo)}</b> | IFSC Code : <b>${esc(bankIfsc)}</b></div>
              <div>Branch : <b>${esc(bankBranch)}</b>${compEmail && compEmail !== '—' ? ` | Mail ID : ${esc(compEmail)}` : ''}</div>
            </div>

            <div style="padding:5px 8px;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;display:flex;align-items:center;gap:8px;min-width:210px;">
              <div>
                ${window.generateQRCodeSVG(websiteUrl, 64)}
              </div>
              <div>
                <div style="font-weight:bold;font-size:10px;color:#15803d;margin-bottom:1px;">🌐 Official Company Website</div>
                <div style="font-size:9px;color:#475569;">Scan QR code with smartphone:</div>
                <div style="font-size:10px;font-weight:bold;color:#0284c7;margin-top:1px;">${esc(websiteUrl)}</div>
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:flex-end;padding-top:8px;border-top:1px solid #cbd5e1;">
            <div style="text-align:center;min-width:180px;">
              <div style="height:35px;"></div>
              <div style="border-top:1px solid #000;padding-top:4px;font-weight:bold;font-size:11px;">Received Signature</div>
            </div>

            <div style="text-align:right;min-width:180px;">
              <div style="font-size:11px;">For <b>${esc(compName)}</b></div>
              <div style="height:35px;"></div>
              <div style="border-top:1px solid #000;padding-top:4px;font-weight:bold;font-size:11px;">Authorised Signatory</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Delivery Challan #${sale.challan_number || sale.id}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        body { font-family: 'Arial', sans-serif; font-size: 12px; color: #000; background: #fff; margin: 0; padding: 10px; }
        .dc-container { border: 2px solid #15803d; border-radius: 4px; padding: 10px; max-width: 800px; margin: 0 auto 20px auto; background: #fff; page-break-inside: avoid; }
        .dc-header { text-align: center; position: relative; border-bottom: 2px solid #15803d; padding-bottom: 6px; margin-bottom: 8px; }
        .dc-title { font-size: 20px; font-weight: 900; letter-spacing: 1px; color: #15803d; text-align: center; text-transform: uppercase; margin-bottom: 4px; }
        .company-name { font-size: 22px; font-weight: 900; color: #15803d; margin: 2px 0; text-transform: uppercase; }
        .comp-info { font-size: 11px; font-weight: bold; color: #222; }
        .phone-badge { position: absolute; right: 0; top: 0; font-weight: bold; font-size: 12px; }
        .gst-badge { position: absolute; left: 0; top: 0; font-weight: bold; font-size: 12px; }
        
        .two-col-grid { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #15803d; margin-bottom: 8px; }
        .col-box { padding: 6px 10px; }
        .col-box:first-child { border-right: 1px solid #15803d; }

        .info-row { display: flex; margin-bottom: 4px; font-size: 12px; }
        .info-label { width: 140px; font-weight: bold; }
        .info-val { flex: 1; border-bottom: 1px dotted #666; font-weight: 600; min-height: 16px; }

        .supply-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin: 4px 0; font-size: 11px; }
        .chk-box { display: inline-block; width: 12px; height: 12px; border: 1px solid #000; text-align: center; line-height: 10px; font-weight: bold; margin-right: 4px; }

        table.items-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        table.items-table th, table.items-table td { border: 1px solid #15803d; padding: 6px 8px; font-size: 12px; }
        table.items-table th { background: #f0fdf4; color: #15803d; font-weight: bold; text-transform: uppercase; }

        .footer-grid { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #15803d; padding: 8px; font-size: 11px; }
        .sign-box { text-align: right; font-weight: bold; display: flex; flex-direction: column; justify-content: space-between; height: 70px; }

        @media print {
          @page { size: A4 portrait; margin: 5mm; }
          html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
          .dc-container { border: 2px solid #000; margin: 0 auto !important; page-break-inside: avoid !important; break-inside: avoid !important; }
          .no-print { display: none !important; }
          .page-break { page-break-after: always; break-after: page; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:12px;text-align:right;">
        <button onclick="window.print()" style="background:#15803d;color:#fff;border:none;padding:10px 20px;border-radius:4px;font-weight:bold;cursor:pointer;">🖨️ Print Both Copies (Original & Customer)</button>
      </div>

      <!-- PAGE 1: ORIGINAL COMPANY COPY -->
      ${renderSingleDC('ORIGINAL FOR RECIPIENT / COMPANY COPY', true)}

      <div class="page-break"></div>

      <!-- PAGE 2: CUSTOMER COPY -->
      ${renderSingleDC('CUSTOMER COPY', false)}

      ${returnsList.length > 0 ? renderPage3ReturnAttachment(sale, returnsList, matchedComp) : ''}
      ${dcWrMeta.wrList.length > 0 ? renderPage3WarrantyReplacementAttachment(sale, dcWrMeta.wrList, matchedComp) : ''}
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
}

// ── Printable Voucher Document: 2 Copies (Original with T&C + Receiver Signature proof, and Receiver Copy) ──
window.printIncentiveVoucher = function (leadName, salesList = [], itemsList = [], companyInfo = {}, monthStr = "") {
  const printWin = window.open("", "_blank", "width=900,height=1000");
  if (!printWin) return alert("Please allow popups to print incentive voucher.");

  const comp = companyInfo || {};
  const compName = comp.name || "MANASWINI ENTERPRISES";
  const compAddr = comp.address || "Main Road, Rajahmundry";
  const compCityState = `${comp.city || "Rajahmundry"}, ${comp.state || "Andhra Pradesh"}`;
  const compPhone = comp.phone || "9848123456";
  const compGstin = comp.gstin || "";

  // Group items by sale_id
  const itemsBySale = {};
  itemsList.forEach(item => {
    if (!itemsBySale[item.sale_id]) itemsBySale[item.sale_id] = [];
    itemsBySale[item.sale_id].push(item);
  });

  // Calculate totals
  let totalSalesAmt = 0;
  let totalIncentiveAmt = 0;
  salesList.forEach(s => {
    totalSalesAmt += parseFloat(s.grand_total || 0);
    totalIncentiveAmt += parseFloat(s.lead_incentive_amount || 0);
  });

  const voucherDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });

  function amountInWords(num) {
    const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    num = Math.round(num);
    if ((num = num.toString()).length > 9) return 'Overflow';
    let n = ('000000000' + num).substr(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!n) return '';
    let str = '';
    str += (n[1] != 0) ? (a[Number(n[1])] || b[n[1][0]] + ' ' + a[n[1][1]]) + 'Crore ' : '';
    str += (n[2] != 0) ? (a[Number(n[2])] || b[n[2][0]] + ' ' + a[n[2][1]]) + 'Lakh ' : '';
    str += (n[3] != 0) ? (a[Number(n[3])] || b[n[3][0]] + ' ' + a[n[3][1]]) + 'Thousand ' : '';
    str += (n[4] != 0) ? (a[Number(n[4])] || b[n[4][0]] + ' ' + a[n[4][1]]) + 'Hundred ' : '';
    str += (n[5] != 0) ? ((str != '') ? 'and ' : '') + (a[Number(n[5])] || b[n[5][0]] + ' ' + a[n[5][1]]) + 'Rupees Only' : 'Rupees Only';
    return str;
  }

  function renderSingleVoucher(copyTitle, isOriginal) {
    let salesRowsHtml = "";
    salesList.forEach((s, idx) => {
      const sItems = itemsBySale[s.id] || [];
      const prodDetailsStr = sItems.map(i => {
        const pName = i.product_name || i.description || "Product";
        const serialStr = i.serial_number ? ` [Serial/Machine #: ${i.serial_number}]` : '';
        return `${pName}${serialStr} (Qty: ${i.quantity || 1})`;
      }).join(", ") || "General Sales Item";

      salesRowsHtml += `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="font-weight:bold;">#${s.challan_number || s.id}</td>
          <td>${new Date(s.sale_date || s.created_at).toLocaleDateString('en-IN')}</td>
          <td>
            <strong>${s.customer_name || s.customer_name_ref || 'Counter Customer'}</strong>
            ${s.village ? `<br><small style="color:#555;">${s.village}${s.mandal ? ', ' + s.mandal : ''}</small>` : ''}
          </td>
          <td>${prodDetailsStr}</td>
          <td style="text-align:right;">₹${parseFloat(s.grand_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          <td style="text-align:right;font-weight:bold;">₹${parseFloat(s.lead_incentive_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
        </tr>
      `;
    });

    return `
      <div class="voucher-container">
        <!-- HEADER -->
        <div style="text-align:center;border-bottom:2px solid #333;padding-bottom:8px;margin-bottom:12px;">
          ${window.renderPrintCompanyBlock(comp, `
            <h2 style="margin:0;font-size:20px;text-transform:uppercase;color:#111;">${compName}</h2>
            <div style="font-size:12px;color:#444;">${compAddr}, ${compCityState} | Phone: ${compPhone}</div>
            ${compGstin ? `<div style="font-size:11px;color:#555;">GSTIN: ${compGstin}</div>` : ''}
          `, { centered: true, size: 50 })}
          <div style="margin-top:6px;">
            <span style="display:inline-block;padding:3px 12px;background:${isOriginal ? '#1e3a8a' : '#065f46'};color:#fff;font-weight:bold;font-size:11px;border-radius:12px;letter-spacing:0.5px;">
              ${copyTitle}
            </span>
          </div>
        </div>

        <h3 style="text-align:center;margin:6px 0 12px 0;font-size:15px;text-decoration:underline;">
          LEAD GENERATOR INCENTIVE DISBURSEMENT VOUCHER
        </h3>

        <!-- META DETAILS -->
        <table style="width:100%;margin-bottom:12px;font-size:12px;border:1px solid #ddd;border-collapse:collapse;" cellpadding="6">
          <tr style="background:#f8fafc;">
            <td><strong>Lead Generator Name:</strong> ${leadName}</td>
            <td><strong>Billing Period / Month:</strong> ${monthStr || 'Consolidated'}</td>
            <td><strong>Voucher Date:</strong> ${voucherDate}</td>
          </tr>
        </table>

        <!-- SALES & PRODUCTS BREAKDOWN TABLE -->
        <table class="voucher-table" style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:12px;" border="1" cellpadding="6">
          <thead>
            <tr style="background:#f1f5f9;text-align:left;">
              <th style="width:30px;text-align:center;">#</th>
              <th>DC / Inv #</th>
              <th>Date</th>
              <th>Customer & Location</th>
              <th>Product Details & Serial / Machine No.</th>
              <th style="text-align:right;">Sale Amount (₹)</th>
              <th style="text-align:right;">Incentive Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${salesRowsHtml}
          </tbody>
          <tfoot>
            <tr style="background:#f8fafc;font-weight:bold;">
              <td colspan="5" style="text-align:right;">Total (${salesList.length} Sales):</td>
              <td style="text-align:right;">₹${totalSalesAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              <td style="text-align:right;color:#047857;font-size:12px;">₹${totalIncentiveAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
            </tr>
          </tfoot>
        </table>

        <!-- AMOUNT IN WORDS -->
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:8px 12px;border-radius:4px;font-size:12px;margin-bottom:14px;">
          <strong>Total Incentive Amount Received:</strong> ₹${totalIncentiveAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })} 
          <span style="font-style:italic;color:#15803d;margin-left:6px;">(${amountInWords(totalIncentiveAmt)})</span>
        </div>

        ${isOriginal ? `
          <!-- TERMS & CONDITIONS (REQUIRED FOR ORIGINAL COPY) -->
          <div style="border:1px solid #cbd5e1;background:#f8fafc;padding:10px 12px;border-radius:4px;font-size:11px;margin-bottom:20px;">
            <div style="font-weight:bold;text-decoration:underline;margin-bottom:4px;color:#1e293b;">TERMS & CONDITIONS & PROOF OF DISBURSEMENT:</div>
            <ol style="margin:0;padding-left:16px;line-height:1.4;color:#334155;">
              <li>The lead generator incentive amount mentioned in this voucher is disbursed following complete verification of sales transactions and delivery.</li>
              <li>The receiver hereby acknowledges and confirms receipt of the total incentive amount specified above in cash / bank transfer as full and final payment.</li>
              <li>No further claims, disputes, or retroactive adjustments shall be entertained for the listed sales invoices once signed.</li>
            </ol>
          </div>

          <!-- SIGNATURES WITH RECEIVER PROOF OF RECEIPT -->
          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:30px;padding-top:10px;font-size:11px;">
            <div style="text-align:center;width:30%;">
              <div style="border-bottom:1px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong>Receiver / Lead Generator Signature</strong><br>
              <span style="font-size:10px;color:#555;">(Proof of Amount Received by ${leadName})</span>
            </div>

            <div style="text-align:center;width:30%;">
              <div style="border-bottom:1px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong>HR / Accounts Manager</strong><br>
              <span style="font-size:10px;color:#555;">(Verified & Processed)</span>
            </div>

            <div style="text-align:center;width:30%;">
              <div style="border-bottom:1px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong>Authorized Store Seal & Signature</strong><br>
              <span style="font-size:10px;color:#555;">(${compName})</span>
            </div>
          </div>
        ` : `
          <!-- RECEIVER COPY FOOTER -->
          <div style="border:1px dashed #cbd5e1;padding:8px 12px;border-radius:4px;font-size:11px;margin-bottom:20px;color:#475569;">
            <em>This document serves as the Receiver Copy for the lead generator's personal record of incentive payment.</em>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:30px;padding-top:10px;font-size:11px;">
            <div style="text-align:center;width:40%;">
              <div style="border-bottom:1px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong>HR / Accounts Manager Signature</strong>
            </div>

            <div style="text-align:center;width:40%;">
              <div style="border-bottom:1px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong>Authorized Store Seal & Signature</strong>
            </div>
          </div>
        `}
      </div>
    `;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Incentive Voucher - ${leadName}</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 15px; color: #111; background: #fff; }
        .voucher-container { page-break-after: always; padding: 10px; max-width: 800px; margin: 0 auto; }
        .voucher-container:last-child { page-break-after: avoid; }
        .voucher-table th, .voucher-table td { border: 1px solid #cbd5e1; padding: 5px 8px; }
        @media print {
          body { padding: 0; }
          .no-print { display: none !important; }
          .voucher-container { page-break-after: always; }
          .voucher-container:last-child { page-break-after: avoid; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:16px;text-align:right;">
        <button onclick="window.print()" style="background:#15803d;color:#fff;border:none;padding:10px 22px;border-radius:6px;font-weight:bold;font-size:14px;cursor:pointer;box-shadow:0 2px 4px rgba(0,0,0,0.1);">
          🖨️ Print Both Copies (Page 1: Original + Page 2: Receiver Copy)
        </button>
      </div>

      <!-- PAGE 1: ORIGINAL COPY (STORE FILE & PROOF WITH T&C) -->
      ${renderSingleVoucher('ORIGINAL COPY (STORE FILE & RECEIVER PROOF)', true)}

      <!-- PAGE 2: RECEIVER COPY (LEAD GENERATOR FILE) -->
      ${renderSingleVoucher('RECEIVER COPY (LEAD GENERATOR FILE)', false)}
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
};

// ── Global Modal: Record Part / Full Payment ──
async function openRecordPaymentModal(saleId, refreshCallback) {
  try {
    const res = await fetch(`${API_BASE}/sales?action=get-details&id=${saleId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success) return showToast("Failed to fetch sale details", "error");

    const sale = data.sale;
    const items = data.items || [];
    const payments = data.payments || [];

    const grandTotal = parseFloat(sale.grand_total || 0);
    const totalPaid = payments.reduce((acc, p) => acc + parseFloat(p.amount || 0), 0);
    const pendingBalance = Math.max(0, grandTotal - totalPaid);
    const priorDiscount = parseFloat(sale.discount_amount || 0);
    const baseTaxable = parseFloat(sale.taxable_amount || sale.total_amount || 0);
    const baseTax = parseFloat(sale.tax_amount || 0);

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:750px;width:100%;max-height:90vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
          <h3 style="font-size:18px;font-weight:700;color:var(--text1);margin:0;">💳 Record Payment — Sale #${sale.challan_number || sale.id}</h3>
          <button class="btn btn-sm btn-outline closePayModal">&times;</button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:16px;padding:12px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--border);text-align:center;">
          <div>
            <div style="font-size:12px;color:var(--text3);">Invoice Total</div>
            <div style="font-size:16px;font-weight:700;color:var(--text1);" id="modalInvoiceTotalDisplay">${formatCurrency(grandTotal)}</div>
            ${priorDiscount > 0 ? `<div style="font-size:10.5px;color:var(--text3);margin-top:2px;">(Prior Disc: ${formatCurrency(priorDiscount)})</div>` : ''}
          </div>
          <div>
            <div style="font-size:12px;color:var(--text3);">Already Paid</div>
            <div style="font-size:16px;font-weight:700;color:var(--success);">${formatCurrency(totalPaid)}</div>
          </div>
          <div>
            <div style="font-size:12px;color:var(--text3);">Pending Balance</div>
            <div style="font-size:16px;font-weight:700;color:${pendingBalance > 0 ? 'var(--danger)' : 'var(--success)'};" id="modalPendingBalDisplay">
              ${formatCurrency(pendingBalance)}
            </div>
          </div>
        </div>
        ${window.renderSuperadminAuditStrip ? window.renderSuperadminAuditStrip(sale, "Sale / Payment Audit") : ''}

        <!-- OVERALL / SETTLEMENT DISCOUNT (Matches POS Billing UI) -->
        <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:12px 14px;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
            <div>
              <label class="form-label" style="font-weight:700;color:var(--text1);font-size:11px;margin-bottom:4px;">🏷️ OVERALL DISCOUNT</label>
              <div style="display:flex;gap:4px;align-items:center;">
                <input type="number" step="0.01" id="modalDiscountAmtInput" class="form-input" value="0.00" placeholder="0.00" style="font-weight:700;width:125px;padding:4px 8px;font-size:14px;box-sizing:border-box;">
                <select id="modalDiscountType" class="form-select" style="width:60px;font-weight:700;padding:4px 6px;font-size:14px;box-sizing:border-box;">
                  <option value="flat">₹</option>
                  <option value="percent">%</option>
                </select>
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-weight:700;color:var(--text3);font-size:11px;margin-bottom:2px;text-transform:uppercase;">DISCOUNT APPLIED</div>
              <span id="modalDiscountAppliedText" style="font-size:15px;font-weight:800;color:var(--warning);">-₹0.00</span>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:12.5px;color:var(--text2);">
            <span>Taxable Amount:</span>
            <span id="modalTaxableText" style="font-weight:600;color:var(--text1);">${formatCurrency(baseTaxable)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:12.5px;color:var(--text2);">
            <span>GST Total:</span>
            <span id="modalGstText" style="font-weight:600;color:var(--text1);">${formatCurrency(baseTax)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:700;color:var(--success);border-top:1px solid var(--border);padding-top:6px;margin-top:6px;">
            <span>Grand Total:</span>
            <div style="display:flex;align-items:center;gap:4px;">
              <span style="font-weight:800;font-size:15px;color:var(--success);">₹</span>
              <span id="modalAdjGrandTotalText" style="font-weight:800;font-size:15px;color:var(--success);">${grandTotal.toFixed(2)}</span>
            </div>
          </div>
        </div>

        <form id="recordPayForm">
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group">
              <label class="form-label">Payment Settlement Type *</label>
              <select id="modalSettlementType" class="form-select" required>
                <option value="part">⏳ Part Payment (Partial Amount)</option>
                <option value="full">✅ Full Payment (Clear Remaining ${formatCurrency(pendingBalance)})</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Payment Mode *</label>
              <select id="modalPayMode" class="form-select" required>
                <option value="cash">💵 Cash</option>
                <option value="bank">🏦 Bank Transfer</option>
                <option value="upi">📱 UPI</option>
                <option value="finance">🏢 Finance (Bajaj / TVS)</option>
                <option value="credit">📑 Credit Settlement</option>
                <option value="split" style="font-weight:700;color:#7c3aed;">⚡ Split / Multi-Mode (Cash + UPI + Bank)</option>
              </select>
            </div>
          </div>

          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group">
              <label class="form-label">Payment Date *</label>
              <input type="date" id="modalPayDate" class="form-input" value="${new Date().toISOString().split('T')[0]}" required>
            </div>
            <div class="form-group">
              <label class="form-label">Amount Paid (₹) *</label>
              <input type="number" step="0.01" id="modalPayAmount" class="form-input" value="${pendingBalance.toFixed(2)}" max="${pendingBalance.toFixed(2)}" min="0.00" style="font-weight:700;font-size:15px;color:var(--primary-light);" required>
            </div>
          </div>

          <!-- CASH DENOMINATIONS BREAKDOWN (For Cash Mode) -->
          <div id="modalCashDenominationsContainer" style="margin:10px 0;padding:10px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:6px;display:block;">
            <div style="font-size:12px;font-weight:700;color:var(--text1);margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
              <span>💵 Cash Notes Denominations Breakdown:</span>
              <span style="font-size:11px;color:var(--primary);font-weight:700;" id="modalNotesCalcSumText">Total: ₹0</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px;">
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">2000 ×</span>
                <input type="number" id="modalNote2000" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">500 ×</span>
                <input type="number" id="modalNote500" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">200 ×</span>
                <input type="number" id="modalNote200" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">100 ×</span>
                <input type="number" id="modalNote100" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">50 ×</span>
                <input type="number" id="modalNote50" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">20 ×</span>
                <input type="number" id="modalNote20" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:60px;font-weight:600;font-size:11px;">10 ×</span>
                <input type="number" id="modalNote10" class="form-input modal-note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;">
              </div>
            </div>
          </div>

          <!-- DYNAMIC PAYMENT MODE SUB-FIELDS -->
          <div id="modalDynamicPaySubFields" style="margin-bottom:12px;padding:10px;background:var(--bg-secondary);border:1px dashed var(--border);border-radius:6px;display:none;">
          </div>

          <div class="form-group" style="margin-top:6px;">
            <label class="form-label">Receiving Bank / Cashier Notes</label>
            <input type="text" id="modalPayNotes" class="form-input" placeholder="e.g. SBI Main Branch / Part Payment">
          </div>

          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary closePayModal">Cancel</button>
            <button type="submit" class="btn btn-primary">💾 Accept & Save Payment</button>
          </div>
        </form>

        <hr style="margin:20px 0;border:none;border-top:1px solid var(--border);">

        <h4 style="font-size:14px;font-weight:600;color:var(--text1);margin-bottom:10px;">📜 Payment Transaction History</h4>
        <div class="table-container" style="max-height:200px;overflow-y:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Mode</th>
                <th>Reference #</th>
                <th>Amount</th>
                <th>Cashier</th>
              </tr>
            </thead>
            <tbody>
              ${payments.length === 0
        ? `<tr><td colspan="5" style="text-align:center;padding:12px;color:var(--text3);">No payments recorded yet.</td></tr>`
        : payments.map(p => `
                  <tr>
                    <td>${formatDate(p.payment_date)}</td>
                    <td><span class="badge badge-purple">${esc(p.payment_mode.toUpperCase())} ${p.bank_sub_type ? `(${p.bank_sub_type})` : ''}</span></td>
                    <td>${esc(p.transaction_ref || p.cheque_dd_no || '—')}</td>
                    <td style="font-weight:700;color:var(--success);">${formatCurrency(p.amount)}</td>
                    <td>${esc(p.cashier_name || 'System Admin')}</td>
                  </tr>
                `).join("")
      }
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const stlSel = overlay.querySelector("#modalSettlementType");
    const payAmtInput = overlay.querySelector("#modalPayAmount");
    const payModeSel = overlay.querySelector("#modalPayMode");

    const baseGrand = grandTotal;
    const basePending = pendingBalance;

    const discInput = overlay.querySelector("#modalDiscountAmtInput");
    const discTypeSel = overlay.querySelector("#modalDiscountType");
    const discAppliedText = overlay.querySelector("#modalDiscountAppliedText");
    const taxableText = overlay.querySelector("#modalTaxableText");
    const gstText = overlay.querySelector("#modalGstText");
    const adjGrandText = overlay.querySelector("#modalAdjGrandTotalText");
    const invTotalDisplay = overlay.querySelector("#modalInvoiceTotalDisplay");
    const pendingBalDisplay = overlay.querySelector("#modalPendingBalDisplay");

    let calculatedDiscount = 0;
    let currentEffectivePending = basePending;
    let currentEffectiveGrand = baseGrand;

    function recalculateModalDiscount() {
      const dType = discTypeSel.value;
      const dVal = parseFloat(discInput.value || 0);

      if (dVal <= 0 || isNaN(dVal)) {
        calculatedDiscount = 0;
      } else if (dType === "percent") {
        const pctBase = basePending > 0 ? basePending : baseGrand;
        calculatedDiscount = Math.round((pctBase * (dVal / 100)) * 100) / 100;
      } else {
        calculatedDiscount = Math.round(dVal * 100) / 100;
      }

      if (calculatedDiscount > basePending) {
        calculatedDiscount = basePending;
      }

      currentEffectiveGrand = Math.max(0, Math.round((baseGrand - calculatedDiscount) * 100) / 100);
      currentEffectivePending = Math.max(0, Math.round((basePending - calculatedDiscount) * 100) / 100);

      const ratio = baseGrand > 0 ? (currentEffectiveGrand / baseGrand) : 1;
      const adjTaxable = Math.round((baseTaxable * ratio) * 100) / 100;
      const adjTax = Math.round((baseTax * ratio) * 100) / 100;

      discAppliedText.textContent = calculatedDiscount > 0
        ? `-₹${calculatedDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : "-₹0.00";

      if (taxableText) taxableText.textContent = formatCurrency(adjTaxable);
      if (gstText) gstText.textContent = formatCurrency(adjTax);
      if (adjGrandText) adjGrandText.textContent = currentEffectiveGrand.toFixed(2);

      if (invTotalDisplay) {
        invTotalDisplay.innerHTML = calculatedDiscount > 0
          ? `${formatCurrency(currentEffectiveGrand)} <span style="font-size:11px;color:var(--text3);text-decoration:line-through;">${formatCurrency(baseGrand)}</span>`
          : formatCurrency(baseGrand);
      }

      if (pendingBalDisplay) {
        pendingBalDisplay.innerHTML = calculatedDiscount > 0
          ? `${formatCurrency(currentEffectivePending)} <div style="font-size:10.5px;color:var(--warning);font-weight:600;margin-top:1px;">(-${formatCurrency(calculatedDiscount)} disc)</div>`
          : formatCurrency(basePending);
        pendingBalDisplay.style.color = currentEffectivePending > 0 ? 'var(--danger)' : 'var(--success)';
      }

      const fullOpt = stlSel.querySelector('option[value="full"]');
      if (fullOpt) {
        fullOpt.textContent = `✅ Full Payment (Clear Remaining ${formatCurrency(currentEffectivePending)})`;
      }

      payAmtInput.max = currentEffectivePending.toFixed(2);
      if (stlSel.value === "full") {
        payAmtInput.value = currentEffectivePending.toFixed(2);
      } else {
        const curAmt = parseFloat(payAmtInput.value || 0);
        if (curAmt > currentEffectivePending) {
          payAmtInput.value = currentEffectivePending.toFixed(2);
        }
      }

      if (currentEffectivePending <= 0) {
        payAmtInput.min = "0.00";
        if (stlSel.value !== "full") stlSel.value = "full";
      } else {
        payAmtInput.min = "0.00";
      }
    }

    discInput.addEventListener("input", recalculateModalDiscount);
    discTypeSel.addEventListener("change", recalculateModalDiscount);

    stlSel.addEventListener("change", () => {
      if (stlSel.value === "full") {
        payAmtInput.value = currentEffectivePending.toFixed(2);
      } else {
        if (parseFloat(payAmtInput.value || 0) === parseFloat(currentEffectivePending.toFixed(2))) {
          payAmtInput.value = "0.00";
        }
        payAmtInput.focus();
        payAmtInput.select();
      }
    });

    payAmtInput.addEventListener("input", () => {
      const curVal = parseFloat(payAmtInput.value || 0);
      if (curVal < currentEffectivePending - 0.01) {
        if (stlSel.value !== "part") stlSel.value = "part";
      } else if (curVal >= currentEffectivePending) {
        if (stlSel.value !== "full") stlSel.value = "full";
      }
    });

    function calcModalDenominationsTotal() {
      const n2000 = (parseInt(overlay.querySelector("#modalNote2000")?.value) || 0) * 2000;
      const n500 = (parseInt(overlay.querySelector("#modalNote500")?.value) || 0) * 500;
      const n200 = (parseInt(overlay.querySelector("#modalNote200")?.value) || 0) * 200;
      const n100 = (parseInt(overlay.querySelector("#modalNote100")?.value) || 0) * 100;
      const n50 = (parseInt(overlay.querySelector("#modalNote50")?.value) || 0) * 50;
      const n20 = (parseInt(overlay.querySelector("#modalNote20")?.value) || 0) * 20;
      const n10 = (parseInt(overlay.querySelector("#modalNote10")?.value) || 0) * 10;

      const totalNotesAmt = n2000 + n500 + n200 + n100 + n50 + n20 + n10;
      const sumTxt = overlay.querySelector("#modalNotesCalcSumText");
      if (sumTxt) sumTxt.textContent = `Total: ₹${totalNotesAmt.toLocaleString('en-IN')}`;

      if (totalNotesAmt > 0) {
        if (payAmtInput) payAmtInput.value = totalNotesAmt.toFixed(2);
        if (stlSel) {
          if (totalNotesAmt < currentEffectivePending - 0.01) stlSel.value = "part";
          else stlSel.value = "full";
        }
      }
    }

    overlay.querySelectorAll(".modal-note-calc-inp").forEach(inp => {
      inp.addEventListener("input", calcModalDenominationsTotal);
      inp.addEventListener("change", calcModalDenominationsTotal);
    });

    function updateModalSubFields() {
      const mode = payModeSel.value;
      const cashContainer = overlay.querySelector("#modalCashDenominationsContainer");
      const subContainer = overlay.querySelector("#modalDynamicPaySubFields");

      if (cashContainer) {
        cashContainer.style.display = (mode === "cash") ? "block" : "none";
      }

      if (mode === "bank") {
        subContainer.style.display = "block";
        subContainer.innerHTML = `
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:8px;">
            <div class="form-group">
              <label class="form-label">Bank Sub-Type</label>
              <select id="modalBankSub" class="form-select">
                <option value="NEFT">NEFT</option>
                <option value="RTGS">RTGS</option>
                <option value="Cheque">Cheque</option>
                <option value="DD">Demand Draft (DD)</option>
                <option value="Other">Other Bank Transfer</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Transaction / Instrument Ref No.</label>
              <input type="text" id="modalRefNo" class="form-input" placeholder="Ref / Cheque #">
            </div>
          </div>
          <div class="form-grid" style="grid-template-columns:1.2fr 1fr;gap:8px;margin-top:6px;">
            <div class="form-group">
              <label class="form-label">Receiving Company Bank Account *</label>
              <select id="modalRecBankSelect" class="form-select"></select>
            </div>
            <div class="form-group">
              <label class="form-label">Cheque / DD Date</label>
              <input type="date" id="modalChequeDate" class="form-input">
            </div>
          </div>
        `;
        if (window.populateBankAccountDropdown) {
          window.populateBankAccountDropdown("modalRecBankSelect", sale.company_id);
        }
      } else if (mode === "upi") {
        subContainer.style.display = "block";
        subContainer.innerHTML = `
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:8px;">
            <div class="form-group">
              <label class="form-label">UTR Number *</label>
              <input type="text" id="modalUtrNo" class="form-input" placeholder="e.g. 321456987012" required>
            </div>
            <div class="form-group">
              <label class="form-label">Receiving Company Bank Account</label>
              <select id="modalUpiRecBankSelect" class="form-select"></select>
            </div>
          </div>
        `;
        if (window.populateBankAccountDropdown) {
          window.populateBankAccountDropdown("modalUpiRecBankSelect", sale.company_id);
        }
      } else if (mode === "finance") {
        subContainer.style.display = "block";
        subContainer.innerHTML = `
          <div class="form-group">
            <label class="form-label">Select Registered Financer</label>
            <select id="modalFinancerId" class="form-select">
              <option value="">-- Select Registered Financer --</option>
            </select>
          </div>
          <div class="form-group" style="margin-top:6px;">
            <label class="form-label">Financed Reference / Remarks</label>
            <input type="text" id="modalFinRefNo" class="form-input" placeholder="e.g. Bajaj Finance Approval ID">
          </div>
        `;
        fetch(`${API_BASE}/sales?action=financers-list&company_id=${sale.company_id}`, { headers: authHeaders() })
          .then(r => r.json())
          .then(data => {
            if (data.success && data.financers) {
              const finSel = overlay.querySelector("#modalFinancerId");
              if (finSel) {
                finSel.innerHTML = `<option value="">-- Select Registered Financer --</option>` +
                  data.financers.map(f => `<option value="${f.id}">${esc(f.name)} (${esc(f.type || 'Finance')})</option>`).join("");
              }
            }
          })
          .catch(() => { });
      } else if (mode === "credit") {
        subContainer.style.display = "block";
        subContainer.innerHTML = `
          <div class="form-group">
            <label class="form-label">Credit Settlement / Agreement Notes</label>
            <input type="text" id="modalCreditNotes" class="form-input" placeholder="e.g. Settlement agreement notes">
          </div>
        `;
      } else if (mode === "split") {
        subContainer.style.display = "block";
        const half1 = Math.round((pendingBalance / 2) * 100) / 100;
        const half2 = Math.round((pendingBalance - half1) * 100) / 100;
        subContainer.innerHTML = `
          <div style="font-weight:700;font-size:12px;color:#7c3aed;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;">
            <span>⚡ Multi-Mode Split Breakdown:</span>
            <button type="button" class="btn btn-xs btn-outline" id="modalAddSplitRowBtn" style="font-size:10px;color:#6d28d9;border-color:#c4b5fd;background:transparent;cursor:pointer;">+ Add Mode</button>
          </div>
          <div id="modalSplitRowsList" style="display:flex;flex-direction:column;gap:6px;">
            <div class="modal-split-row" style="display:flex;align-items:center;gap:6px;">
              <select class="form-select modal-split-mode" style="width:110px;font-size:11px;height:32px;">
                <option value="cash" selected>💵 Cash</option>
                <option value="upi">📱 UPI</option>
                <option value="bank">🏦 Bank</option>
                <option value="card">💳 Card</option>
                <option value="cheque">📝 Cheque</option>
              </select>
              <input type="number" step="0.01" class="form-input modal-split-amt" value="${half1.toFixed(2)}" placeholder="Amount" style="width:110px;height:32px;font-weight:700;font-size:12px;">
              <input type="text" class="form-input modal-split-ref" placeholder="Ref / Notes (Optional for Cash)" style="flex:1;height:32px;font-size:11px;">
            </div>
            <div class="modal-split-row" style="display:flex;align-items:center;gap:6px;">
              <select class="form-select modal-split-mode" style="width:110px;font-size:11px;height:32px;">
                <option value="cash">💵 Cash</option>
                <option value="upi" selected>📱 UPI</option>
                <option value="bank">🏦 Bank</option>
                <option value="card">💳 Card</option>
                <option value="cheque">📝 Cheque</option>
              </select>
              <input type="number" step="0.01" class="form-input modal-split-amt" value="${half2.toFixed(2)}" placeholder="Amount" style="width:110px;height:32px;font-weight:700;font-size:12px;">
              <input type="text" class="form-input modal-split-ref" placeholder="Ref / UTR #" style="flex:1;height:32px;font-size:11px;">
            </div>
          </div>
          <div style="margin-top:6px;font-size:11px;display:flex;justify-content:space-between;font-weight:700;color:var(--text2);padding:4px 8px;background:var(--bg-primary);border-radius:4px;">
            <span>Split Total: <span id="modalSplitSumText" style="color:var(--success);">₹${pendingBalance.toFixed(2)}</span></span>
            <span id="modalSplitRemText" style="color:#15803d;">✅ Matches Pending Balance</span>
          </div>
        `;

        const updateModalSplitSum = () => {
          let sum = 0;
          subContainer.querySelectorAll(".modal-split-amt").forEach(inp => { sum += parseFloat(inp.value) || 0; });
          sum = Math.round(sum * 100) / 100;
          const sumEl = subContainer.querySelector("#modalSplitSumText");
          const remEl = subContainer.querySelector("#modalSplitRemText");
          if (sumEl) sumEl.textContent = formatCurrency(sum);
          if (payAmtInput) payAmtInput.value = sum.toFixed(2);
          if (remEl) {
            const diff = Math.round((sum - pendingBalance) * 100) / 100;
            if (Math.abs(diff) <= 0.01) remEl.innerHTML = `<span style="color:#15803d;">✅ Matches Pending Balance</span>`;
            else if (diff < 0) remEl.innerHTML = `<span style="color:#b45309;">⏳ Remaining: ${formatCurrency(Math.abs(diff))}</span>`;
            else remEl.innerHTML = `<span style="color:#dc2626;">⚠️ Exceeds by ${formatCurrency(diff)}</span>`;
          }
        };

        subContainer.querySelectorAll(".modal-split-amt").forEach(inp => {
          inp.addEventListener("input", updateModalSplitSum);
        });

        subContainer.querySelector("#modalAddSplitRowBtn")?.addEventListener("click", () => {
          const rowsList = subContainer.querySelector("#modalSplitRowsList");
          if (!rowsList) return;
          const newRow = document.createElement("div");
          newRow.className = "modal-split-row";
          newRow.style.cssText = "display:flex;align-items:center;gap:6px;";
          newRow.innerHTML = `
            <select class="form-select modal-split-mode" style="width:110px;font-size:11px;height:32px;">
              <option value="cash">💵 Cash</option>
              <option value="upi">📱 UPI</option>
              <option value="bank" selected>🏦 Bank</option>
              <option value="card">💳 Card</option>
              <option value="cheque">📝 Cheque</option>
            </select>
            <input type="number" step="0.01" class="form-input modal-split-amt" value="0.00" placeholder="Amount" style="width:110px;height:32px;font-weight:700;font-size:12px;">
            <input type="text" class="form-input modal-split-ref" placeholder="Ref / Txn #" style="flex:1;height:32px;font-size:11px;">
            <button type="button" class="btn btn-xs btn-outline" style="color:#ef4444;border-color:#fca5a5;padding:2px 6px;">✕</button>
          `;
          newRow.querySelector(".modal-split-amt").addEventListener("input", updateModalSplitSum);
          newRow.querySelector("button").addEventListener("click", () => {
            newRow.remove();
            updateModalSplitSum();
          });
          rowsList.appendChild(newRow);
        });
      } else {
        subContainer.style.display = "none";
        subContainer.innerHTML = "";
      }
    }

    payModeSel.addEventListener("change", updateModalSubFields);
    updateModalSubFields();

    const closeModalBtns = overlay.querySelectorAll(".closePayModal");
    closeModalBtns.forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#recordPayForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const subBtn = overlay.querySelector('button[type="submit"]');

      const amt = parseFloat(payAmtInput.value || 0);
      if ((isNaN(amt) || amt <= 0) && calculatedDiscount <= 0) {
        return showToast("Please enter a valid payment amount or settlement discount", "error");
      }
      if (amt > currentEffectivePending + 0.01) {
        return showToast(`Payment amount cannot exceed remaining balance of ${formatCurrency(currentEffectivePending)}`, "error");
      }

      setButtonLoading(subBtn, true, "Recording Payment...");

      const pMode = payModeSel.value;
      let bankSub = null;
      let refNo = null;
      let chequeDate = null;
      let bankAccountId = null;
      let recBankText = null;
      let modalSplitPayments = null;

      if (pMode === "split") {
        modalSplitPayments = [];
        overlay.querySelectorAll(".modal-split-row").forEach(r => {
          const m = r.querySelector(".modal-split-mode")?.value || "cash";
          const a = parseFloat(r.querySelector(".modal-split-amt")?.value || 0);
          const ref = (r.querySelector(".modal-split-ref")?.value || "").trim();
          if (a > 0) {
            modalSplitPayments.push({
              payment_mode: m,
              amount: a,
              transaction_ref: ref || (m === "cash" ? "Cash" : (m === "upi" ? "UPI" : "")),
              notes: ref ? `${m.toUpperCase()} (${ref})` : `${m.toUpperCase()} Settlement`
            });
          }
        });

        if (modalSplitPayments.length === 0) {
          setButtonLoading(subBtn, false);
          return showToast("Please enter at least one valid payment amount in Split breakdown!", "error");
        }
      } else if (pMode === "bank") {
        bankSub = overlay.querySelector("#modalBankSub")?.value;
        refNo = overlay.querySelector("#modalRefNo")?.value.trim();
        chequeDate = overlay.querySelector("#modalChequeDate")?.value;
        const bSel = overlay.querySelector("#modalRecBankSelect");
        if (bSel && bSel.value) {
          bankAccountId = parseInt(bSel.value);
          recBankText = bSel.options[bSel.selectedIndex]?.text?.trim() || "";
        }
      } else if (pMode === "upi") {
        refNo = overlay.querySelector("#modalUtrNo")?.value.trim();
        if (!refNo) {
          setButtonLoading(subBtn, false);
          return showToast("UTR Number is mandatory for UPI payments", "error");
        }
        const upiBSel = overlay.querySelector("#modalUpiRecBankSelect");
        if (upiBSel && upiBSel.value) {
          bankAccountId = parseInt(upiBSel.value);
          recBankText = upiBSel.options[upiBSel.selectedIndex]?.text?.trim() || "";
        }
      } else if (pMode === "finance") {
        const finSel = overlay.querySelector("#modalFinancerId");
        if (finSel && finSel.value) {
          recBankText = finSel.options[finSel.selectedIndex]?.text?.trim() || "";
        }
        refNo = overlay.querySelector("#modalFinRefNo")?.value.trim();
      } else if (pMode === "credit") {
        refNo = overlay.querySelector("#modalCreditNotes")?.value.trim();
      }

      let modalDenoms = null;
      if (pMode === "cash" || (modalSplitPayments && modalSplitPayments.some(p => p.payment_mode === 'cash'))) {
        const d = {
          2000: parseInt(overlay.querySelector("#modalNote2000")?.value, 10) || 0,
          500: parseInt(overlay.querySelector("#modalNote500")?.value, 10) || 0,
          200: parseInt(overlay.querySelector("#modalNote200")?.value, 10) || 0,
          100: parseInt(overlay.querySelector("#modalNote100")?.value, 10) || 0,
          50: parseInt(overlay.querySelector("#modalNote50")?.value, 10) || 0,
          20: parseInt(overlay.querySelector("#modalNote20")?.value, 10) || 0,
          10: parseInt(overlay.querySelector("#modalNote10")?.value, 10) || 0
        };
        if (Object.values(d).some(v => v > 0)) {
          modalDenoms = d;
        }
      }
      if (modalSplitPayments && modalDenoms) {
        const cashRow = modalSplitPayments.find(p => p.payment_mode === 'cash');
        if (cashRow) cashRow.denominations = modalDenoms;
      }

      const payload = {
        sale_id: saleId,
        payment_date: overlay.querySelector("#modalPayDate").value,
        payment_mode: (modalSplitPayments && modalSplitPayments.length > 1)
          ? modalSplitPayments.map(p => p.payment_mode.toUpperCase()).filter((v, i, a) => a.indexOf(v) === i).join(' + ')
          : (modalSplitPayments && modalSplitPayments.length === 1 ? modalSplitPayments[0].payment_mode : pMode),
        bank_sub_type: bankSub,
        transaction_ref: (modalSplitPayments && modalSplitPayments.length > 0)
          ? modalSplitPayments.map(p => p.transaction_ref).filter(Boolean).join(', ')
          : refNo,
        cheque_dd_date: chequeDate,
        amount: amt,
        discount_amount: calculatedDiscount,
        discount_type: discTypeSel.value,
        discount_value: parseFloat(discInput.value || 0),
        receiving_bank: recBankText,
        bank_account_id: bankAccountId,
        notes: overlay.querySelector("#modalPayNotes")?.value.trim(),
        split_payments: modalSplitPayments,
        denominations: modalDenoms
      };

      try {
        const pRes = await fetch(`${API_BASE}/sales?action=add-payment`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const pData = await pRes.json();
        if (pData.success) {
          showToast(pData.message || "Payment accepted successfully!", "success");
          overlay.remove();
          if (refreshCallback) refreshCallback();
        } else {
          showToast(pData.error || "Failed to record payment", "error");
          setButtonLoading(subBtn, false);
        }
      } catch (err) {
        showToast("Network error saving payment: " + err.message, "error");
        setButtonLoading(subBtn, false);
      }
    });

  } catch (err) {
    showToast("Error opening payment modal: " + err.message, "error");
  }
}

// ── SubTab 1: POS Billing / New Sale / Delivery Challan ──
async function loadSalesPOSSubTab() {
  const subContent = document.getElementById("salesSubContent");
  let compId = selectedCompanyId || "all";
  const userObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = userObj && (userObj.role === "superadmin" || userObj.username === "superadmin");

  const activeCompId = compId !== "all" ? parseInt(compId) : (userObj.company_id || currentCompanies[0]?.id || 1);
  const targetCompObj = (window.currentCompanies || currentCompanies || []).find(c => c.id == activeCompId) || (currentCompanies[0] || {});
  let posHomeState = (targetCompObj.state || userObj.company_state || "Andhra Pradesh").trim();
  if (!posHomeState || posHomeState.toLowerCase() === "same state") {
    posHomeState = "Andhra Pradesh";
  }

  const todayDisplayStr = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });

  subContent.innerHTML = `
    <div id="posWarrantyBanner" style="display:none;background:linear-gradient(135deg, rgba(79,70,229,0.12), rgba(16,185,129,0.08));border:2px solid rgba(79,70,229,0.45);border-radius:12px;padding:12px 16px;margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <div style="font-size:13.5px;font-weight:800;color:#4f46e5;">🔄 Warranty Replacement Billing Mode Active — Claim <span id="posWrClaimBadge" style="font-family:monospace;">—</span></div>
          <div id="posWrClaimMeta" style="font-size:12px;color:var(--text1);margin-top:3px;">Select the new replacement product below to bill against this warranty claim.</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:5px;font-size:12px;font-weight:700;cursor:pointer;background:var(--bg-primary);padding:5px 10px;border-radius:8px;border:1px solid var(--border);">
            <input type="checkbox" id="posWrDirectInvChk" checked /> Generate Tax Invoice Immediately
          </label>
          <button type="button" id="posWrZeroBtn" class="btn btn-sm btn-success" style="font-weight:800;">🆓 Set Free Replacement (₹0.00)</button>
          <button type="button" id="posWrCancelBtn" class="btn btn-sm btn-outline-danger">✖️ Unlink Claim</button>
        </div>
      </div>
    </div>
    <form id="posCheckoutForm" class="pos-vyapar-sheet">
      <!-- 1. TOP PARTY & INVOICE HEADER (VYAPAR-STYLE SPLIT) -->
      <div class="pos-top-grid">
        <!-- TOP-LEFT: PARTY / CUSTOMER CARD -->
        <div class="pos-panel-card pos-card-party">
          <div class="pos-card-head is-party">
            <span class="pos-card-head-title">👤 Party &amp; Customer Details</span>
            <span class="pos-card-head-pill">Step 1</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;flex:1;min-width:240px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-weight:700;color:var(--primary);margin-bottom:3px;font-size:11px;">👤 Party / Recipient Type *</label>
                <select id="posPartyType" class="form-select" style="font-weight:600;font-size:12.5px;padding:6px 10px;">
                  <option value="customer" selected>👤 Registered / Walk-in Customer</option>
                  <option value="counter">⚡ Counter Customer (Quick Bill)</option>
                  <option value="dealer">🏢 Registered Dealer</option>
                  <option value="supplier">🏭 Registered Supplier</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-weight:700;color:var(--primary);margin-bottom:3px;font-size:11px;">🧾 Billing / Supply Type *</label>
                <select id="posSupplyType" class="form-select" style="font-weight:600;font-size:12.5px;padding:6px 10px;">
                  <option value="Direct Sale">🛒 Direct Sale</option>
                  <option value="Dealer Sale">🏢 Dealer Sale</option>
                  <option value="Sub Dealer">🤝 Sub Dealer</option>
                  <option value="Department Subsidy Scheme">🏛️ Department Subsidy Scheme</option>
                </select>
              </div>
            </div>
            <button type="button" id="posCounterMoreBtn" class="btn btn-xs btn-outline" style="display:none;font-size:11px;padding:4px 9px;font-weight:700;white-space:nowrap;" title="Optional GSTIN / Father / Lead / Transport fields">
              ➕ More Info
            </button>
          </div>

          <div id="posCustBlock" style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:4px;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <label class="form-label" style="margin:0;font-weight:700;color:var(--primary);font-size:11.5px;">Select Registered Customer</label>
                <span id="posCustOrderBadge"></span>
              </div>
              <button type="button" class="btn btn-xs btn-outline" id="quickAddCustBtn" style="font-size:11px;padding:3px 9px;">+ Add New Customer</button>
            </div>
            <select id="posCustId" class="form-select" style="padding:6px 10px;font-size:12.5px;"></select>
          </div>

          <div id="posdealerBlock" style="display:none;margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:4px;">
              <label class="form-label" style="margin:0;font-weight:700;color:var(--primary);font-size:11.5px;">🏢 Select Registered Dealer *</label>
              <span id="posDealerOrderBadge"></span>
            </div>
            <select id="posdealerId" class="form-select" style="padding:6px 10px;font-size:12.5px;"></select>
          </div>

          <div id="posSupplierBlock" style="display:none;margin-bottom:8px;">
            <label class="form-label" style="font-weight:700;color:var(--primary);font-size:11.5px;margin-bottom:3px;">🏭 Select Registered Supplier *</label>
            <select id="posSupplierId" class="form-select" style="padding:6px 10px;font-size:12.5px;"></select>
          </div>

          <!-- PRIMARY VYAPAR 3-FIELD CUSTOMER ROW -->
          <div class="pos-vyapar-fields-3">
            <div class="form-group" style="position:relative;margin:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:3px;">
                <label class="form-label" id="posNameLabel" style="margin:0;font-size:11.5px;">Customer Name *</label>
                <span id="posSavedCustTag" style="font-size:10px;font-weight:700;color:var(--text3);"></span>
              </div>
              <input type="text" id="posCustName" class="form-input" placeholder="Search or enter name..." required autocomplete="off" style="padding:7px 10px;font-size:13px;">
              <div id="posLiveCustDropdown" style="position:absolute;top:100%;left:0;right:0;background:var(--bg-primary);border:1px solid var(--border);border-radius:8px;max-height:220px;overflow-y:auto;z-index:900;box-shadow:0 4px 16px rgba(0,0,0,0.2);display:none;"></div>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" id="posPhoneLabel" style="margin-bottom:3px;font-size:11.5px;">Phone No. *</label>
              <input type="text" id="posCellPhone" class="form-input" placeholder="10-digit Phone *" required style="padding:7px 10px;font-size:13px;">
            </div>
            <div class="form-group" id="posBillingAddrGroup" style="margin:0;">
              <label class="form-label" id="posAddressLabel" style="margin-bottom:3px;font-size:11.5px;">Billing Address</label>
              <input type="text" id="posVillage" class="form-input" placeholder="Village / City / Area (Optional)" style="padding:7px 10px;font-size:13px;">
            </div>
          </div>

          <!-- SECONDARY / OPTIONAL DETAILS (SHOWN BY DEFAULT FOR NON-COUNTER, TOGGLED FOR COUNTER) -->
          <div id="posExtraCustFields" style="margin-top:8px;">
            <div class="pos-vyapar-fields-3">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;margin-bottom:3px;">Father Name</label>
                <input type="text" id="posFatherName" class="form-input" placeholder="e.g. Venkata Rao" style="padding:6px 10px;font-size:12.5px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;margin-bottom:3px;">Mandal / State</label>
                <input type="text" id="posMandal" class="form-input" placeholder="e.g. Ramachandrapuram" style="padding:6px 10px;font-size:12.5px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;margin-bottom:3px;">Party GSTIN / UIN</label>
                <input type="text" id="posCustGstin" class="form-input" placeholder="e.g. 37AAAAA0000A1Z5" style="font-family:monospace;text-transform:uppercase;padding:6px 10px;font-size:12.5px;">
              </div>
            </div>
          </div>

          <!-- VIP FREQUENT CUSTOMER LOYALTY PERKS BANNER (10+ Purchases in FY) -->
          <div id="posVipLoyaltyContainer" style="display:none;margin-top:10px;">
            <div style="background:linear-gradient(135deg, #fffbe3 0%, #fef3c7 100%);border:2px solid #f59e0b;padding:10px 12px;border-radius:10px;">
              <div style="font-weight:800;color:#92400e;font-size:12.5px;display:flex;align-items:center;justify-content:space-between;">
                <span>🌟 VIP LOYAL CUSTOMER DETECTED!</span>
                <span id="posVipCountBadge" style="background:#b45309;color:#fff;padding:2px 8px;border-radius:12px;font-size:11px;font-weight:700;">10+ Purchases in FY</span>
              </div>
              <div style="font-size:11.5px;color:#78350f;margin-top:3px;">
                This customer has made <strong id="posVipPurchasesText">10 purchases</strong> in this Financial Year! Eligible for VIP Perks & Extra Loyalty Discount.
              </div>
              <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
                <div class="form-group" style="margin:0;">
                  <label class="form-label" style="color:#78350f;font-weight:700;font-size:11px;">🎁 Select Free Gift / Perk</label>
                  <select id="posVipGiftSelect" class="form-select" style="font-size:12px;padding:5px;">
                    <option value="">-- No Gift Selected --</option>
                    <option value="🧰 Complimentary Maintenance Kit">🧰 Free Maintenance Kit</option>
                    <option value="🛢️ Free Engine Oil Bottle">🛢️ Free Engine Oil Bottle</option>
                    <option value="🪖 VIP Safety Helmet">🪖 VIP Safety Helmet / Accessory</option>
                    <option value="🎟️ ₹500 Loyalty Gift Voucher">🎟️ ₹500 Loyalty Gift Voucher</option>
                    <option value="🎁 Special Custom Gift">🎁 Special Custom Gift</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label" style="color:#78350f;font-weight:700;font-size:11px;">🏷️ Extra VIP Loyalty Discount (%)</label>
                  <input type="number" id="posVipExtraDiscInp" class="form-input" placeholder="e.g. 5" min="0" max="100" style="font-size:12px;padding:5px;">
                </div>
              </div>
            </div>
          </div>

          <div id="posLeadBlock" style="margin-top:8px;">
            <div class="form-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(150px, 1fr));gap:8px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-weight:700;font-size:11px;">👤 Lead Generated By</label>
                <input type="text" id="posLeadBy" class="form-input" placeholder="Sales Executive / Lead Name" style="width:100%;box-sizing:border-box;padding:6px 10px;font-size:12px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-weight:700;font-size:11px;">📞 Lead Phone Number</label>
                <input type="tel" id="posLeadPhone" class="form-input" placeholder="10-digit Phone" maxlength="15" style="width:100%;box-sizing:border-box;padding:6px 10px;font-size:12px;">
              </div>
            </div>

            <div class="form-group" id="leadIncGroup" style="display:none;background:#fef2f2;padding:8px;border-radius:6px;border:1px dashed #fca5a5;margin-top:6px;">
              <label class="form-label" style="color:#991b1b;font-weight:700;font-size:11.5px;">💰 Lead Generator Incentive Amount (₹)</label>
              <input type="number" step="0.01" id="posLeadIncentive" class="form-input" value="0.00" placeholder="0.00" style="padding:5px 8px;">
            </div>
          </div>
        </div>

        <!-- TOP-RIGHT: INVOICE NUMBER, DATE & SUPPLY STATE CARD -->
        <div class="pos-panel-card pos-card-invoice" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px;">
          <div class="pos-card-head is-invoice">
            <span class="pos-card-head-title">🧾 Invoice &amp; Tax Info</span>
            <span class="pos-card-head-pill">Step 2</span>
          </div>
          ${isSuper ? `
            <div class="form-group" style="background:var(--bg-secondary);padding:7px 10px;border-radius:6px;border:1px solid var(--border);margin:0;">
              <label class="form-label" style="color:var(--primary);font-weight:700;font-size:11px;margin-bottom:3px;">🏢 Target Company (Superadmin)</label>
              <select id="posCompanySelect" class="form-select" style="padding:5px 8px;font-size:12.5px;"></select>
            </div>
          ` : ''}

          <!-- ROLE-BASED INVOICE NUMBER PREVIEW -->
          <div id="posBillingSeriesBox" style="background:linear-gradient(135deg,rgba(99,102,241,0.08),rgba(16,185,129,0.06));border:1.5px solid rgba(99,102,241,0.3);border-radius:8px;padding:9px 12px;margin:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:11.5px;font-weight:700;color:var(--primary);">🧾 Next Invoice #:</span>
                <span id="posLiveInvPreviewText" style="font-family:'Fira Code',Courier,monospace;font-size:13.5px;font-weight:800;color:#4f46e5;background:var(--bg-primary);padding:2px 9px;border-radius:5px;border:1px solid rgba(99,102,241,0.4);">Loading...</span>
              </div>
              ${isSuper ? `
                <div style="display:flex;align-items:center;gap:6px;">
                  <span id="posLiveRuleBadge" class="badge badge-info" style="font-size:10.5px;font-weight:700;">Auto Series</span>
                  <button type="button" id="posOpenSeriesCfgBtn" class="btn btn-xs btn-outline-primary" style="font-size:10.5px;padding:2px 7px;font-weight:700;" title="Configure series rule for this Party & Billing Type in Super Panel">⚙️ Series</button>
                </div>
              ` : ''}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:end;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11px;margin-bottom:3px;">📅 Invoice Date</label>
              <div style="padding:6px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-secondary);font-size:12.5px;font-weight:700;color:var(--text1);white-space:nowrap;">${todayDisplayStr}</div>
            </div>
            <div class="form-group" id="posSupplyStateGroup" style="margin:0;">
              <label class="form-label" style="font-size:11px;margin-bottom:3px;">State of Supply *</label>
              <select id="posSupplyState" class="form-select" style="padding:6px 8px;font-size:12.5px;">
                ${typeof generateIndianStateOptionsHtml === 'function' ? generateIndianStateOptionsHtml(posHomeState, posHomeState) : `<option value="${esc(posHomeState)}" selected>${esc(posHomeState)} (Same State - Intra State)</option>`}
              </select>
            </div>
          </div>

          <div class="form-group" id="posWarrantyGroup" style="margin:0;">
            <label class="form-label" style="font-weight:700;color:var(--primary);font-size:11px;margin-bottom:3px;">🛡️ Warranty Term / Period *</label>
            <select id="posWarrantyTerm" class="form-select" style="font-weight:700;border-color:var(--primary);padding:6px 8px;font-size:12px;">
              <option value="1_year" selected>🛡️ 1 Year Warranty (12 Months - Standard)</option>
              <option value="1_month">1 Month Warranty (1 Month)</option>
              <option value="3_months">3 Months Warranty (3 Months)</option>
              <option value="6_months">6 Months Warranty (6 Months)</option>
              <option value="2_years">2 Years Warranty (24 Months)</option>
              <option value="3_years">3 Years Warranty (36 Months)</option>
              <option value="no_warranty">🚫 No Warranty (0 Months)</option>
            </select>
          </div>

          <!-- DYNAMIC SCHEME FIELDS -->
          <div id="schemeSubFields" style="display:none;padding:8px;background:var(--bg-secondary);border:1px dashed var(--border);border-radius:6px;">
            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:8px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;">Department Name</label>
                <input type="text" id="posSchemeDept" class="form-input" placeholder="e.g. Agriculture / Sericulture" style="padding:5px 8px;font-size:12px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;">Application Number</label>
                <input type="text" id="posSchemeAppNo" class="form-input" placeholder="e.g. APP-2026-8821" style="padding:5px 8px;font-size:12px;">
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. MIDDLE FULL-WIDTH ITEM ENTRY & LINE-ITEMS TABLE (VYAPAR-STYLE) -->
      <div class="pos-panel-card pos-card-items pos-cart-col">
        <div class="pos-card-head is-items">
          <span class="pos-card-head-title">📦 Scan, Search &amp; Line Items</span>
          <span class="pos-card-head-pill">Step 3</span>
        </div>
        <div class="pos-prod-bar">
          <div class="pos-scan-row">
            <div style="position:relative;flex:1;min-width:200px;">
              <input type="text" id="posBarcodeScannerInput" class="form-input" placeholder="Scan Barcode / SKU with Machine Scanner (Auto-Scan Ready)..." style="font-weight:700;font-size:13px;border:2px solid var(--primary);background:var(--bg-primary);padding-left:36px;color:var(--text1);width:100%;box-sizing:border-box;" autocomplete="off">
              <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:16px;">📷</span>
            </div>
            <button type="button" class="btn btn-primary" id="posBarcodeScanBtn" style="white-space:nowrap;font-weight:700;padding:8px 14px;background:linear-gradient(135deg,var(--primary),#3b82f6);color:#fff;border:none;">⚡ Scan / Add</button>
            <span id="posScannerStatusBadge" class="badge badge-success" style="font-size:11.5px;padding:7px 11px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,0.05);background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;" title="Hardware scanner is active anywhere on this screen without needing to click with mouse"><span style="width:8px;height:8px;border-radius:50%;background:#10b981;display:inline-block;box-shadow:0 0 8px #10b981;"></span> Auto-Scan Active</span>
          </div>

          <div class="pos-select-row">
            <!-- CUSTOM SEARCHABLE MULTI-SELECT DROPDOWN CONTAINER -->
            <div id="posProdDropdownWrapper" style="position:relative;flex:2;min-width:260px;box-sizing:border-box;">
              <div style="position:relative;display:flex;align-items:center;">
                <input type="text" id="posProdSearchInp" class="form-input" placeholder="🔍 Search SKU (sku-001, sku1, 1), Name, Brand, Model..." style="font-weight:600;font-size:13px;width:100%;padding-right:80px;box-sizing:border-box;border-radius:6px;" autocomplete="off">
                <div style="position:absolute;right:8px;top:50%;transform:translateY(-50%);display:flex;align-items:center;gap:4px;">
                  <span id="posMultiSelectedBadge" class="badge badge-primary" style="display:none;font-size:11px;padding:2px 7px;cursor:pointer;font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,0.1);" title="Click to view selected products">0 selected</span>
                  <button type="button" id="posProdDropdownToggleBtn" style="background:transparent;border:none;cursor:pointer;font-size:12px;color:var(--text3);padding:4px 6px;line-height:1;" title="Toggle product catalog list">▼</button>
                </div>
              </div>

              <!-- FLOATING MULTI-SELECT DROPDOWN MENU -->
              <div id="posProdDropdownMenu" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:900;background:var(--bg-primary);border:1px solid var(--border);border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,0.18);max-height:360px;overflow:hidden;flex-direction:column;">
                <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 12px;background:var(--bg-secondary);border-bottom:1px solid var(--border);font-size:12px;flex-wrap:wrap;gap:6px;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;color:var(--text1);margin:0;font-size:12px;">
                      <input type="checkbox" id="posSelectAllFilteredChk" style="cursor:pointer;accent-color:var(--primary);width:15px;height:15px;">
                      <span>Select All Filtered</span>
                    </label>
                    <button type="button" class="btn btn-sm btn-outline" id="posDeselectAllBtn" style="font-size:11px;padding:1px 6px;display:none;">Clear Selection</button>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;">
                    <span id="posDropdownItemCountText" style="color:var(--text3);font-size:11.5px;font-weight:600;">0 products</span>
                    <button type="button" id="posCloseDropdownBtn" style="background:transparent;border:none;cursor:pointer;font-size:16px;line-height:1;color:var(--text3);padding:0 4px;" title="Close list">&times;</button>
                  </div>
                </div>
                <div id="posProdListContainer" style="overflow-y:auto;max-height:260px;padding:4px 0;"></div>
                <div id="posDropdownFooter" style="display:none;padding:8px 12px;background:var(--bg-secondary);border-top:1px solid var(--border);justify-content:space-between;align-items:center;">
                  <span id="posFooterSelectedSummary" style="font-weight:700;font-size:12px;color:var(--primary);">0 products selected</span>
                  <button type="button" class="btn btn-primary btn-sm" id="posAddSelectedDropdownBtn" style="font-weight:700;padding:5px 14px;background:linear-gradient(135deg,var(--primary),#3b82f6);color:#fff;border:none;">
                    + Add Selected to Cart
                  </button>
                </div>
              </div>
            </div>

            <select id="posProdSelect" class="form-select" style="display:none;">
              <option value="">-- Select Product to Add --</option>
            </select>

            <div class="pos-btn-group" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;flex:0 0 auto;">
              <input type="number" id="posQty" class="form-input" value="1" min="1" placeholder="Qty" style="width:65px;text-align:center;font-weight:700;box-sizing:border-box;" title="Quantity per item">
              <button type="button" class="btn btn-primary" id="posAddBtn" style="white-space:nowrap;font-weight:700;padding:8px 14px;">+ Add Item</button>
              <button type="button" class="btn btn-outline" id="posAddCustomBtn" style="white-space:nowrap;font-weight:700;padding:8px 12px;background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;border:none;">+ Custom Item</button>
            </div>
          </div>
        </div>

        <div class="pos-cart-table-wrapper">
          <table class="data-table pos-cart-table">
            <thead>
              <tr style="background:var(--bg-secondary);">
                <th class="col-item-wrap" style="min-width:210px;max-width:300px;width:280px;"># &amp; Item / Serial No</th>
                <th style="width:115px;text-align:center;">Qty</th>
                <th style="width:125px;text-align:right;" title="Click/type to edit individual Rate Excl. Tax">Price/Unit (Excl) ✏️</th>
                <th style="width:130px;text-align:center;">Discount (% / ₹)</th>
                <th style="width:110px;text-align:right;">Tax (GST)</th>
                <th style="width:120px;text-align:right;" title="Click/type to edit individual Line Total">Amount ✏️</th>
                <th style="width:42px;text-align:center;">Act</th>
              </tr>
            </thead>
            <tbody id="cartTableBody">
              <tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text3);">Cart is empty. Scan or add products above to begin billing.</td></tr>
            </tbody>
            <tfoot id="cartTableFoot" style="display:none;"></tfoot>
          </table>
        </div>
        <div class="pos-cart-scroll-hint" style="font-size:11px;color:var(--text3);margin-top:4px;align-items:center;justify-content:flex-end;gap:4px;">
          <span>⇄ Swipe horizontally to see all cart columns</span>
        </div>
      </div>

      <!-- 3. BOTTOM PAYMENT & SUMMARY GRID (VYAPAR-STYLE) -->
      <div class="pos-bottom-grid">
        <!-- BOTTOM-LEFT: PAYMENT TYPE & SETTLEMENT -->
        <div class="pos-panel-card pos-card-payment">
          <div class="pos-card-head is-payment">
            <span class="pos-card-head-title">💳 Payment, Terms &amp; Dispatch</span>
            <span class="pos-card-head-pill">Step 4</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end;margin-bottom:10px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:700;margin-bottom:3px;">💳 Payment Type *</label>
              <select id="posPayMode" class="form-select" style="width:100%;box-sizing:border-box;font-weight:600;">
                <option value="cash">💵 Cash</option>
                <option value="bank">🏦 Bank Transfer</option>
                <option value="upi">📱 UPI</option>
                <option value="finance">🏢 Finance (Bajaj / TVS)</option>
                <option value="credit">📑 Credit (Advance + Company Credit)</option>
                <option value="split" style="font-weight:700;color:#7c3aed;">⚡ Split / Multi-Mode (Cash + UPI + Bank)</option>
                <option value="warranty_replacement" style="font-weight:700;color:#4f46e5;">🔄 Warranty Replacement</option>
              </select>
            </div>
            <button type="button" id="posToggleSplitBtn" class="btn btn-sm" style="height:38px;background:#ede9fe;color:#6d28d9;border:1.5px solid #a78bfa;font-weight:800;border-radius:8px;padding:0 12px;cursor:pointer;white-space:nowrap;" title="Split bill across multiple payment modes">
              + Split / Multi-Mode
            </button>
          </div>

          <!-- DYNAMIC PAYMENT MODE SUB-FIELDS -->
          <div id="dynamicPaySubFields" style="margin-bottom:10px;padding:10px;background:var(--bg-secondary);border:1px dashed var(--border);border-radius:6px;display:none;"></div>

          <div id="posSinglePayFields" class="pos-subbox pos-subbox-settlement">
            <div class="form-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(140px, 1fr));gap:8px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;font-weight:700;color:var(--text2);margin-bottom:3px;text-transform:uppercase;">Settlement Type *</label>
                <select id="posSettlementType" class="form-select" style="font-size:12px;font-weight:700;height:36px;padding:5px 8px;border:1.5px solid var(--primary);border-radius:8px;cursor:pointer;background:var(--bg-primary);color:var(--primary);width:100%;box-sizing:border-box;">
                  <option value="full" style="font-weight:700;color:#15803d;">✅ Full (100% Paid)</option>
                  <option value="part" style="font-weight:700;color:#b45309;">⏳ Part / Advance</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:11px;font-weight:700;color:var(--text2);margin-bottom:3px;text-transform:uppercase;">Received / Paid (₹) *</label>
                <input type="number" step="0.01" id="posPaidAmtInput" class="form-input" placeholder="0.00" style="font-size:14px;font-weight:800;height:36px;padding:5px 10px;border-radius:8px;color:var(--primary);background:var(--bg-primary);border:1.5px solid var(--border);width:100%;box-sizing:border-box;">
              </div>
            </div>
            <div style="font-size:11.5px;color:var(--text3);margin-top:8px;font-weight:600;padding:6px 10px;background:var(--bg-primary);border-radius:6px;border:1px solid var(--border);" id="posPaidAmtHelp">
              Enter initial amount customer paid now. Remaining balance will be tracked as pending outstanding.
            </div>
          </div>

          <!-- MULTI-MODE SPLIT PAYMENTS CONTAINER -->
          <div id="posSplitPaymentsSection" style="display:none;margin-top:8px;background:var(--bg-primary);border:1.5px solid #8b5cf6;border-radius:8px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;border-bottom:1px dashed var(--border);padding-bottom:6px;flex-wrap:wrap;gap:6px;">
              <div style="font-weight:800;font-size:12px;color:#7c3aed;display:flex;align-items:center;gap:6px;">
                <span>⚡ Split Payments Breakdown:</span>
                <span class="badge" style="background:#ede9fe;color:#6d28d9;font-size:10px;padding:2px 6px;">Cash + UPI + Bank + Card</span>
              </div>
              <button type="button" id="posAddSplitRowBtn" class="btn btn-xs btn-outline" style="font-size:11px;font-weight:700;color:#6d28d9;border-color:#c4b5fd;background:transparent;cursor:pointer;">
                + Add Payment Mode
              </button>
            </div>
            <div id="posSplitRowsList" style="display:flex;flex-direction:column;gap:8px;"></div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);">
              <span style="font-size:11px;font-weight:700;color:var(--text3);">⚡ Quick Fill Balance:</span>
              <button type="button" id="posFillRemainingCash" class="btn btn-xs" style="background:#dcfce7;color:#15803d;font-weight:700;font-size:10.5px;padding:3px 8px;border:1px solid #86efac;cursor:pointer;">💵 Rest to Cash</button>
              <button type="button" id="posFillRemainingUpi" class="btn btn-xs" style="background:#e0e7ff;color:#4338ca;font-weight:700;font-size:10.5px;padding:3px 8px;border:1px solid #a5b4fc;cursor:pointer;">📱 Rest to UPI</button>
              <button type="button" id="posFillRemainingBank" class="btn btn-xs" style="background:#fef3c7;color:#b45309;font-weight:700;font-size:10.5px;padding:3px 8px;border:1px solid #fde68a;cursor:pointer;">🏦 Rest to Bank</button>
              <button type="button" id="posFillRemainingCard" class="btn btn-xs" style="background:#fce7f3;color:#9d174d;font-weight:700;font-size:10.5px;padding:3px 8px;border:1px solid #fbcfe8;cursor:pointer;">💳 Rest to Card</button>
              <button type="button" id="posSplit5050Btn" class="btn btn-xs" style="background:#f1f5f9;color:#334155;font-weight:700;font-size:10.5px;padding:3px 8px;border:1px solid #cbd5e1;cursor:pointer;">⚖️ Split 50/50</button>
              <label style="font-size:11px;font-weight:700;color:#6d28d9;display:inline-flex;align-items:center;gap:4px;cursor:pointer;margin-left:auto;background:#ede9fe;padding:2px 8px;border-radius:4px;border:1px solid #c4b5fd;">
                <input type="checkbox" id="posSplitAutoBalanceToggle" style="cursor:pointer;accent-color:#7c3aed;">
                <span>⚡ Auto-balance</span>
              </label>
            </div>
            <div id="posSplitBalanceBar" style="margin-top:10px;padding:8px 10px;border-radius:6px;background:var(--bg-secondary);border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;flex-wrap:wrap;gap:6px;">
              <div>Total Paid: <span id="posSplitTotalPaidText" style="color:var(--success);font-weight:800;">₹0.00</span></div>
              <div id="posSplitRemainingStatus" style="font-weight:800;">Remaining: ₹0.00</div>
            </div>
          </div>

          <!-- COMPANY TERMS / NOTES FOR ALL PAYMENT TYPES (CASH, BANK, UPI, FINANCE, CREDIT, SPLIT) -->
          <div id="posTermsBox" class="pos-subbox pos-subbox-terms">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap;">
              <label for="posTermsConditions" class="form-label" style="font-size:11.5px;font-weight:700;color:var(--text1);margin:0;display:flex;align-items:center;gap:6px;">
                <span>📝 Company Terms / Notes</span>
                <span id="posTermsModeBadge" style="font-size:10px;font-weight:700;padding:1px 6px;border-radius:10px;background:rgba(99,102,241,0.12);color:var(--primary);">CASH</span>
              </label>
              <button type="button" id="posTermsResetBtn" class="btn btn-xs btn-secondary" style="font-size:10px;padding:2px 8px;cursor:pointer;" title="Reload default Company Terms configured for this payment mode">
                🔄 Load Company Default
              </button>
            </div>
            <textarea id="posTermsConditions" class="form-input" rows="2" placeholder="Company terms &amp; notes (auto-filled per payment type, printed on Invoice, DC, Quotation &amp; Receipt)..." style="width:100%;box-sizing:border-box;font-size:12px;line-height:1.35;resize:vertical;padding:6px 8px;"></textarea>
          </div>

          <!-- COLLAPSIBLE CASH DENOMINATIONS BREAKDOWN -->
          <details id="posDenomDetails" class="pos-denom-details">
            <summary class="pos-denom-summary">
              <span>💵 Cash Notes Denominations Breakdown (Optional)</span>
              <span style="font-size:11px;color:var(--primary);font-weight:700;" id="notesCalcSumText">Total: ₹0</span>
            </summary>
            <div id="cashDenominationsContainer" style="padding:10px;border-top:1px solid var(--border);">
              <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(120px, 1fr));gap:6px;font-size:12px;">
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">2000 ×</span><input type="number" id="note2000" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">500 ×</span><input type="number" id="note500" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">200 ×</span><input type="number" id="note200" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">100 ×</span><input type="number" id="note100" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">50 ×</span><input type="number" id="note50" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">20 ×</span><input type="number" id="note20" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
                <div style="display:flex;align-items:center;gap:4px;"><span style="width:52px;font-weight:600;font-size:11px;">10 ×</span><input type="number" id="note10" class="form-input note-calc-inp" min="0" placeholder="0" style="padding:2px 6px;height:28px;font-size:12px;"></div>
              </div>
            </div>
          </details>

          <!-- HYPOTHECATION & TRANSPORTER (HIDDEN IN COUNTER MODE UNLESS EXPANDED) -->
          <div id="posDispatchGroup" class="pos-subbox pos-subbox-dispatch">
          <div id="posHypoBlock">
            <div class="form-group" style="margin-bottom:8px;">
              <label class="form-label" style="font-weight:700;color:var(--primary);display:flex;justify-content:space-between;align-items:center;font-size:11.5px;">
                <span>🏦 Hypothecation / Financer / Bank Details</span>
                <span style="font-size:10.5px;font-weight:normal;color:var(--text3);">Appears on Quotation</span>
              </label>
              <input type="text" id="posHypothecation" class="form-input" placeholder="e.g. TVS CREDIT SERVICE LTD / SBI / FINANCER NAME" style="text-transform:uppercase;font-weight:700;font-size:12px;padding:6px 10px;">
            </div>
          </div>

          <div class="form-grid" id="posTransporterBlock" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11px;margin-bottom:3px;">Transporter Name</label>
              <input type="text" id="posTransName" class="form-input" placeholder="Driver / Transport" style="width:100%;box-sizing:border-box;padding:6px 10px;font-size:12px;">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:11px;margin-bottom:3px;">Vehicle Number</label>
              <input type="text" id="posVehicleNo" class="form-input" placeholder="AP 39 V 1234" style="width:100%;box-sizing:border-box;padding:6px 10px;font-size:12px;">
            </div>
          </div>
          </div>
        </div>

        <!-- BOTTOM-RIGHT: BILL TOTALS, ROUND-OFF & SAVE/INVOICE BUTTONS -->
        <div class="pos-panel-card pos-card-summary">
          <div class="pos-card-head is-summary">
            <span class="pos-card-head-title">🧮 Bill Summary &amp; Checkout</span>
            <span class="pos-card-head-pill">Step 5</span>
          </div>
          <div class="pos-subbox pos-subbox-discount" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:8px;margin-bottom:10px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;color:var(--text1);font-size:11px;margin-bottom:3px;">🏷️ Overall Discount</label>
              <div style="display:flex;gap:4px;">
                <input type="number" step="0.01" id="posDiscountAmtInput" class="form-input" value="0.00" placeholder="0.00" style="font-weight:700;padding:4px 6px;min-width:0;flex:1;box-sizing:border-box;">
                <select id="posDiscountType" class="form-select" style="width:55px;flex-shrink:0;font-weight:700;padding:4px;box-sizing:border-box;">
                  <option value="flat">₹</option>
                  <option value="percent">%</option>
                </select>
              </div>
            </div>
            <div class="form-group" style="margin:0;display:flex;flex-direction:column;justify-content:center;align-items:flex-end;">
              <label class="form-label" style="font-weight:700;color:var(--text3);margin-bottom:2px;font-size:11px;">Discount Applied</label>
              <span id="posDiscountAppliedText" style="font-size:13px;font-weight:800;color:var(--warning);">-₹0.00</span>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;margin-bottom:5px;font-size:13px;">
            <span>Taxable Amount:</span>
            <span id="posTaxableText" style="font-weight:600;">₹0.00</span>
          </div>
          <div id="posGstBreakdownArea">
            <div style="display:flex;justify-content:space-between;margin-bottom:5px;font-size:13px;">
              <span>GST Total:</span>
              <span id="posGstText">₹0.00</span>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin:8px 0 4px 0;padding-top:8px;border-top:1px dashed var(--border);font-size:12px;">
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;color:var(--text2);margin:0;">
              <input type="checkbox" id="posRoundOffChk" style="width:15px;height:15px;cursor:pointer;accent-color:var(--primary);">
              <span>Round Off</span>
            </label>
            <span id="posRoundOffDeltaText" style="font-weight:700;color:var(--text3);font-size:12px;">₹0.00</span>
          </div>

          <div class="pos-grand-total-row" style="display:flex;justify-content:space-between;align-items:center;font-size:16px;font-weight:700;color:var(--success);padding:10px 12px;margin-top:6px;border-radius:10px;flex-wrap:wrap;gap:8px;">
            <span>Grand Total:</span>
            <div style="display:flex;align-items:center;gap:4px;max-width:100%;">
              <span style="font-weight:800;font-size:16px;">₹</span>
              <input type="number" step="0.01" id="posGrandTotalInput" class="form-input" style="width:130px;max-width:calc(100% - 20px);font-size:16px;font-weight:800;color:var(--success);text-align:right;padding:4px 8px;border:2px solid var(--primary);box-sizing:border-box;background:var(--bg-primary);" placeholder="0.00">
            </div>
          </div>

          <div id="posBottomBalanceText" style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;padding:6px 10px;border-radius:6px;background:var(--bg-primary);border:1px solid var(--border);font-size:12px;font-weight:700;">
            <span>Received: ₹0.00</span>
            <span>Balance: ₹0.00</span>
          </div>

          <div id="posMinCostNotice" style="margin-top:8px;font-size:12px;font-weight:700;padding:8px 12px;border-radius:6px;display:none;"></div>

          <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
            <button type="submit" class="btn btn-primary" style="width:100%;padding:12px;font-size:14px;font-weight:700;background:linear-gradient(135deg,#059669,#10b981);border:none;" id="posSubmitBtn" disabled>
              ✅ Confirm Order &amp; Issue Payment Receipt
            </button>
            <button type="button" class="btn btn-secondary" style="width:100%;padding:9px;font-size:13px;font-weight:700;background:linear-gradient(135deg, #3b82f6, #1d4ed8);color:#fff;border:none;border-radius:6px;box-shadow:0 2px 4px rgba(59,130,246,0.3);" id="posQuotationBtn">
              Generate Quotation / Estimate
            </button>
          </div>
        </div>
      </div>
    </form>
  `;

  let cart = [];
  let productsList = [];
  let financersList = [];
  let customersList = [];
  let isSplitPayActive = false;
  let activeWarrantyClaim = null;
  try {
    const rawWr = window.erpWarrantyBillingPrefill || sessionStorage.getItem("erp_warranty_replacement_prefill");
    if (rawWr) {
      activeWarrantyClaim = (typeof rawWr === "string") ? JSON.parse(rawWr) : rawWr;
    }
  } catch (_) { activeWarrantyClaim = null; }

  function buildWarrantyTermLine(claim) {
    if (!claim) return "";
    const pName = claim.replaced_product_name || "Replaced Product";
    const sn = claim.replaced_serial_number ? ` (S/N: ${claim.replaced_serial_number})` : "";
    const orig = claim.orig_invoice_number ? ` against Inv #${claim.orig_invoice_number}` : "";
    const repNo = claim.replacement_number ? ` [Claim ${claim.replacement_number}]` : "";
    return `Warranty Replacement: Replaced ${pName}${sn}${orig}${repNo}`;
  }
  let splitRowsData = [
    { mode: 'cash', amount: 0, ref: '' },
    { mode: 'upi', amount: 0, ref: '' }
  ];

  const leadByInput = document.getElementById("posLeadBy");
  const leadPhoneInput = document.getElementById("posLeadPhone");
  const leadIncGrp = document.getElementById("leadIncGroup");
  const checkLeadIncDisplay = () => {
    const nameVal = leadByInput ? leadByInput.value.trim() : "";
    const phoneVal = leadPhoneInput ? leadPhoneInput.value.trim() : "";
    if ((nameVal.length > 0 || phoneVal.length > 0) && leadIncGrp) {
      leadIncGrp.style.display = "block";
    } else if (leadIncGrp) {
      leadIncGrp.style.display = "none";
    }
  };
  leadByInput?.addEventListener("input", checkLeadIncDisplay);
  leadPhoneInput?.addEventListener("input", checkLeadIncDisplay);

  let lastPosPreviewInvNo = '';

  async function refreshPosInvoicePreview() {
    const pSel = document.getElementById("posPartyType");
    const sSel = document.getElementById("posSupplyType");
    const cSel = document.getElementById("posCompanySelect");
    const prevTxt = document.getElementById("posLiveInvPreviewText");
    const ruleBadge = document.getElementById("posLiveRuleBadge");

    const targetComp = isSuper
      ? parseInt(cSel?.value || (selectedCompanyId !== "all" ? selectedCompanyId : (currentCompanies[0]?.id || 1)), 10)
      : activeCompId;

    const pType = pSel?.value || 'customer';
    const bType = sSel?.value || 'Direct Sale';
    const bDate = new Date().toISOString().split('T')[0];

    if (prevTxt) prevTxt.textContent = "Calculating...";

    const res = await fetchInvoiceNumberPreview({
      companyId: targetComp,
      partyType: pType,
      billingType: bType,
      date: bDate
    });

    if (res && res.success) {
      lastPosPreviewInvNo = res.preview_invoice_no || '';

      if (prevTxt) prevTxt.textContent = lastPosPreviewInvNo || 'Auto';
      if (ruleBadge && res.matched_rule) {
        const mr = res.matched_rule;
        const pLbl = mr.party_type === 'all' ? 'All Parties' : mr.party_type.toUpperCase();
        const bLbl = mr.billing_type === 'all' ? 'All Types' : mr.billing_type;
        ruleBadge.textContent = mr.series_key === 'all::all'
          ? `Default Series (#${res.next_seq})`
          : `${pLbl} × ${bLbl} (#${res.next_seq})`;
      }
      updateSubmitButtonTextOnly();
    } else if (prevTxt) {
      prevTxt.textContent = "Auto";
    }
  }

  function getPosSubmitButtonLabel(isLossOverride = false) {
    const pType = document.getElementById("posPartyType")?.value || 'customer';
    const previewSuffix = lastPosPreviewInvNo ? ` (${lastPosPreviewInvNo})` : '';

    if (isLossOverride) {
      if (pType === 'counter') return `⚠️ Generate Tax Invoice${previewSuffix} at a Loss (Superadmin Override)`;
      return `⚠️ Confirm Order at a Loss (Superadmin Override)`;
    }

    if (pType === 'counter') return `🧾 Complete Sale & Generate Tax Invoice${previewSuffix}`;
    return `✅ Confirm Order & Issue Payment Receipt`;
  }

  function updateSubmitButtonTextOnly() {
    const submitBtn = document.getElementById("posSubmitBtn");
    if (!submitBtn || submitBtn.disabled) return;
    const isLossStyled = submitBtn.style.background && submitBtn.style.background.includes("d97706");
    submitBtn.innerHTML = getPosSubmitButtonLabel(Boolean(isLossStyled));
  }

  const supplyTypeSelect = document.getElementById("posSupplyType");
  const schemeSubFields = document.getElementById("schemeSubFields");
  supplyTypeSelect?.addEventListener("change", () => {
    const sVal = (supplyTypeSelect.value || '').toLowerCase();
    if (schemeSubFields) {
      schemeSubFields.style.display = (sVal.includes("sub") || sVal.includes("dept") || sVal.includes("scheme")) ? "block" : "none";
    }
    refreshPosInvoicePreview();
  });

  document.getElementById("posOpenSeriesCfgBtn")?.addEventListener("click", () => {
    const compIdVal = document.getElementById("posCompanySelect")?.value || activeCompId;
    const pType = document.getElementById("posPartyType")?.value || 'customer';
    const bType = document.getElementById("posSupplyType")?.value || 'Direct Sale';
    if (window.openSuperPanelSeriesRule) {
      window.openSuperPanelSeriesRule(compIdVal, pType, bType);
    } else if (window.switchTab) {
      window.switchTab('sa_controls');
    }
  });

  const payModeSelect = document.getElementById("posPayMode");
  const paySubContainer = document.getElementById("dynamicPaySubFields");
  let posCompanyTermsBundle = null;

  function getActivePosCompanyId() {
    if (isSuper) {
      return parseInt(document.getElementById("posCompanySelect")?.value || (selectedCompanyId !== "all" ? selectedCompanyId : (currentCompanies[0]?.id || 1)), 10);
    }
    return parseInt(activeCompId || currentCompanies[0]?.id || 1, 10);
  }

  function syncPosTermsForPaymentMode(forceOverwrite = false) {
    const mode = isSplitPayActive ? "split" : (document.getElementById("posPayMode")?.value || "cash");
    const badgeEl = document.getElementById("posTermsModeBadge");
    if (badgeEl) badgeEl.textContent = String(mode).toUpperCase();
    const termsEl = document.getElementById("posTermsConditions");
    if (!termsEl) return;
    const wrLine = buildWarrantyTermLine(activeWarrantyClaim);

    if (!forceOverwrite && termsEl.dataset.userEdited === "true" && termsEl.value.trim() !== "") {
      if (wrLine && !/warranty replacement\s*:\s*replaced/i.test(termsEl.value)) {
        termsEl.value = `${termsEl.value.trim()}\n${wrLine}`;
      }
      return;
    }

    const configured = (typeof window.resolveModePaymentTermText === "function" && posCompanyTermsBundle)
      ? window.resolveModePaymentTermText(posCompanyTermsBundle, mode)
      : "";
    let baseText = configured || `1. All goods supplied in good working condition.\n2. Payment terms as agreed upon under ${String(mode).toUpperCase()}.\n3. Warranty as per manufacturer norms.`;
    if (wrLine && !/warranty replacement\s*:\s*replaced/i.test(baseText)) {
      baseText = `${baseText}\n${wrLine}`;
    }
    termsEl.value = baseText;
    if (forceOverwrite) termsEl.dataset.userEdited = "false";
  }

  async function refreshPosPaymentTerms(forceOverwrite = false) {
    if (typeof window.fetchCompanyPaymentTerms !== "function") return;
    posCompanyTermsBundle = await window.fetchCompanyPaymentTerms(getActivePosCompanyId());
    syncPosTermsForPaymentMode(forceOverwrite);
  }

  const posTermsInp = document.getElementById("posTermsConditions");
  if (posTermsInp) {
    posTermsInp.addEventListener("input", () => {
      posTermsInp.dataset.userEdited = posTermsInp.value.trim() ? "true" : "false";
    });
  }
  document.getElementById("posTermsResetBtn")?.addEventListener("click", () => {
    refreshPosPaymentTerms(true);
  });
  refreshPosPaymentTerms(true);
  if (typeof window.prefetchCompanyBankAccounts === "function") {
    window.prefetchCompanyBankAccounts(getActivePosCompanyId());
  }

  // Helper to fetch financers
  async function refreshFinancersList() {
    try {
      const finRes = await fetch(`${API_BASE}/sales?action=financers-list&company_id=${compId}`, { headers: authHeaders() });
      const finData = await finRes.json();
      if (finData.success) financersList = finData.financers || [];
    } catch (e) { }
  }
  await refreshFinancersList();

  function updateSavedCustTag(matchedCust) {
    const tagEl = document.getElementById("posSavedCustTag");
    const custBadgeEl = document.getElementById("posCustOrderBadge");
    const dealerBadgeEl = document.getElementById("posDealerOrderBadge");
    const pType = document.getElementById("posPartyType")?.value || "customer";

    if (pType === "dealer") {
      if (custBadgeEl) custBadgeEl.innerHTML = "";
      const vId = document.getElementById("posdealerId")?.value;
      const matchedVen = vId ? dealersList.find(v => String(v.id) === String(vId)) : null;
      if (matchedVen) {
        const dCnt = parseInt(matchedVen.total_orders || matchedVen.fy_orders_count || 0, 10) || 0;
        if (dealerBadgeEl) dealerBadgeEl.innerHTML = window.renderPartyOrdersBadge(dCnt, matchedVen.fy_orders_count, "Dealer");
        if (tagEl) {
          tagEl.innerHTML = window.renderPartyOrdersBadge(dCnt, matchedVen.fy_orders_count, "Dealer");
        }
      } else {
        if (dealerBadgeEl) dealerBadgeEl.innerHTML = "";
        if (tagEl) tagEl.innerHTML = "";
      }
      return;
    }

    if (dealerBadgeEl) dealerBadgeEl.innerHTML = "";
    if (!tagEl && !custBadgeEl) return;

    if (pType === "supplier") {
      if (custBadgeEl) custBadgeEl.innerHTML = "";
      if (tagEl) tagEl.textContent = "";
      return;
    }
    if (matchedCust && matchedCust.id) {
      const cnt = parseInt(matchedCust.total_purchases || matchedCust.fy_purchases_count || 0, 10) || 0;
      const badgeHtml = window.renderPartyOrdersBadge(cnt, matchedCust.fy_purchases_count, "Customer");
      if (custBadgeEl) custBadgeEl.innerHTML = badgeHtml;
      if (tagEl) {
        tagEl.innerHTML = `<span style="color:var(--success);font-weight:700;margin-right:4px;">✅ Existing</span>${badgeHtml}`;
      }
    } else {
      if (custBadgeEl) custBadgeEl.innerHTML = "";
      if (tagEl) {
        const hasName = (document.getElementById("posCustName")?.value || "").trim().length > 0;
        tagEl.style.color = "var(--text3)";
        tagEl.textContent = hasName ? "✨ Auto-saves to Customers" : "";
      }
    }
  }

  function fillDealerDetails(selectedVen) {
    if (!selectedVen) return;
    const venSel = document.getElementById("posdealerId");
    if (venSel) venSel.value = selectedVen.id || "";
    document.getElementById("posCustName").value = selectedVen.trade_name || selectedVen.legal_name || '';
    document.getElementById("posFatherName").value = '';
    document.getElementById("posCellPhone").value = selectedVen.phone || '';
    document.getElementById("posVillage").value = selectedVen.address || '';
    document.getElementById("posMandal").value = selectedVen.state || '';
    if (document.getElementById("posCustGstin")) {
      document.getElementById("posCustGstin").value = selectedVen.gstin || '';
    }
    updateSavedCustTag(null);
  }

  function fillCustomerDetails(c) {
    if (!c) return;
    document.getElementById("posCustId").value = c.id || '';
    document.getElementById("posCustName").value = c.name || '';
    document.getElementById("posFatherName").value = c.father_name || '';
    document.getElementById("posCellPhone").value = c.phone || '';
    document.getElementById("posVillage").value = c.village || c.address || '';
    document.getElementById("posMandal").value = c.mandal || '';
    if (document.getElementById("posCustGstin")) document.getElementById("posCustGstin").value = c.gstin || '';

    updateSavedCustTag(c);
    checkAndToggleVipBanner(c);
  }

  function checkAndToggleVipBanner(c) {
    const vipContainer = document.getElementById("posVipLoyaltyContainer");
    if (!vipContainer) return;
    const fyCount = parseInt(c?.fy_purchases_count || c?.total_purchases || 0);
    if (fyCount >= 10) {
      vipContainer.style.display = "block";
      document.getElementById("posVipCountBadge").textContent = `${fyCount} Purchases in FY`;
      document.getElementById("posVipPurchasesText").textContent = `${fyCount} purchases`;
    } else {
      vipContainer.style.display = "none";
    }
    updateCartUI();
  }

  function resetPartyFormFields() {
    if (document.getElementById("posCustId")) document.getElementById("posCustId").value = "";
    if (document.getElementById("posdealerId")) document.getElementById("posdealerId").value = "";
    if (document.getElementById("posSupplierId")) document.getElementById("posSupplierId").value = "";
    if (document.getElementById("posCustName")) document.getElementById("posCustName").value = "";
    if (document.getElementById("posFatherName")) document.getElementById("posFatherName").value = "";
    if (document.getElementById("posVillage")) document.getElementById("posVillage").value = "";
    if (document.getElementById("posMandal")) document.getElementById("posMandal").value = "";
    if (document.getElementById("posCellPhone")) document.getElementById("posCellPhone").value = "";
    if (document.getElementById("posCustGstin")) document.getElementById("posCustGstin").value = "";
    if (document.getElementById("posCustSearchInp")) document.getElementById("posCustSearchInp").value = "";
    if (document.getElementById("posLeadBy")) document.getElementById("posLeadBy").value = "";
    if (document.getElementById("posLeadPhone")) document.getElementById("posLeadPhone").value = "";
    if (document.getElementById("posLeadIncentive")) document.getElementById("posLeadIncentive").value = "0.00";
    if (document.getElementById("leadIncGroup")) document.getElementById("leadIncGroup").style.display = "none";
    if (document.getElementById("posTransName")) document.getElementById("posTransName").value = "";
    if (document.getElementById("posVehicleNo")) document.getElementById("posVehicleNo").value = "";
    updateSavedCustTag(null);
    checkAndToggleVipBanner(null);
  }

  // Helper to fetch customers
  async function refreshCustomersList(selectIdToPick = null) {
    try {
      const cRes = await fetch(`${API_BASE}/employees?action=customers-list&company_id=${compId}`, { headers: authHeaders() });
      const cData = await cRes.json();
      if (cData.success) {
        customersList = cData.customers || [];
        const custSel = document.getElementById("posCustId");
        if (custSel) {
          custSel.innerHTML = `<option value="">-- New / Walk-in Customer --</option>` +
            customersList.map(c => {
              const ordCnt = parseInt(c.total_purchases || c.fy_purchases_count || 0, 10) || 0;
              return `<option value="${c.id}">${esc(c.name)} ${c.father_name ? `(S/o ${esc(c.father_name)})` : ''} - ${esc(c.phone || 'No phone')}${esc(window.formatPartyOrdersOptionSuffix(ordCnt))}</option>`;
            }).join("");

          if (selectIdToPick) {
            custSel.value = selectIdToPick;
            const selectedCust = customersList.find(c => c.id == selectIdToPick);
            if (selectedCust) fillCustomerDetails(selectedCust);
          }
        }
      }
    } catch (e) { }
  }
  let dealersList = [];
  async function refreshdealersList() {
    try {
      const vRes = await fetch(`${API_BASE}/employees?action=dealers-list&company_id=${compId}`, { headers: authHeaders() });
      const vData = await vRes.json();
      if (vData.success) {
        dealersList = vData.dealers || [];
        const venSel = document.getElementById("posdealerId");
        if (venSel) {
          venSel.innerHTML = `<option value="">-- Select Registered Dealer --</option>` +
            dealersList.map(v => {
              const ordCnt = parseInt(v.total_orders || v.fy_orders_count || 0, 10) || 0;
              return `<option value="${v.id}">${esc(v.trade_name || v.legal_name)} ${v.gstin ? `(GSTIN: ${esc(v.gstin)})` : ''}${esc(window.formatPartyOrdersOptionSuffix(ordCnt))}</option>`;
            }).join("");
        }
      }
    } catch (e) { }
  }

  let suppliersList = [];
  async function refreshSuppliersList() {
    try {
      const sRes = await fetch(`${API_BASE}/inventory?action=suppliers-list&company_id=${compId}`, { headers: authHeaders() });
      const sData = await sRes.json();
      if (sData.success) {
        suppliersList = sData.suppliers || [];
        const supSel = document.getElementById("posSupplierId");
        if (supSel) {
          supSel.innerHTML = `<option value="">-- Select Registered Supplier --</option>` +
            suppliersList.map(s => `<option value="${s.id}">${esc(s.trade_name || s.legal_name)} ${s.gstin ? `(GSTIN: ${esc(s.gstin)})` : ''}</option>`).join("");
        }
      }
    } catch (e) { }
  }

  await refreshCustomersList();
  await refreshdealersList();
  await refreshSuppliersList();

  // Live Autocomplete on Customer Name field (for both Registered & Counter Quick Bill)
  const liveNameInp = document.getElementById("posCustName");
  const liveCustDropdown = document.getElementById("posLiveCustDropdown");

  if (liveNameInp && liveCustDropdown) {
    let liveCustSearchTimer = null;
    liveNameInp.addEventListener("input", () => {
      const q = liveNameInp.value.trim().toLowerCase();
      const pType = partyTypeSel ? partyTypeSel.value : 'customer';

      // Clear stale customer_id / dealer_id immediately if typing a different name manually
      if (pType === 'dealer') {
        const hiddenDealerSel = document.getElementById("posdealerId");
        if (hiddenDealerSel && hiddenDealerSel.value) {
          const curVen = dealersList.find(v => v.id == hiddenDealerSel.value);
          const curVenName = (curVen?.trade_name || curVen?.legal_name || '').trim().toLowerCase();
          if (!curVen || curVenName !== q) hiddenDealerSel.value = "";
        }
      } else {
        const hiddenCustSel = document.getElementById("posCustId");
        if (hiddenCustSel && hiddenCustSel.value) {
          const curObj = customersList.find(c => c.id == hiddenCustSel.value);
          if (!curObj || (curObj.name || '').trim().toLowerCase() !== q) {
            hiddenCustSel.value = "";
            checkAndToggleVipBanner(null);
          }
        }
      }
      updateSavedCustTag(null);

      clearTimeout(liveCustSearchTimer);
      if (!q || pType === 'supplier') {
        liveCustDropdown.style.display = "none";
        return;
      }

      liveCustSearchTimer = setTimeout(() => {
        const latestQ = liveNameInp.value.trim().toLowerCase();
        const latestType = partyTypeSel ? partyTypeSel.value : 'customer';
        if (!latestQ || latestType === 'supplier') {
          liveCustDropdown.style.display = "none";
          return;
        }

        if (latestType === 'dealer') {
          const dealerMatches = dealersList.filter(v => {
            const tName = (v.trade_name || '').toLowerCase();
            const lName = (v.legal_name || '').toLowerCase();
            const vPhone = (v.phone || '').toLowerCase();
            const vGst = (v.gstin || '').toLowerCase();
            return tName.includes(latestQ) || lName.includes(latestQ) || vPhone.includes(latestQ) || vGst.includes(latestQ);
          });
          if (dealerMatches.length === 0) {
            liveCustDropdown.innerHTML = `<div style="padding:10px;color:var(--text3);font-size:12px;">No matching registered dealer found. Select from dropdown or add in Dealers Master.</div>`;
          } else {
            liveCustDropdown.innerHTML = dealerMatches.slice(0, 15).map(v => {
              const ordCnt = parseInt(v.total_orders || v.fy_orders_count || 0, 10) || 0;
              return `
                <div class="live-dealer-item" data-id="${v.id}" style="padding:10px;border-bottom:1px solid var(--border);cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <div style="min-width:0;">
                    <div style="font-weight:700;color:var(--text1);">🏢 ${esc(v.trade_name || v.legal_name)}</div>
                    <div style="font-size:11px;color:var(--text3);">📞 ${esc(v.phone || 'No phone')} | GSTIN: ${esc(v.gstin || 'N/A')}</div>
                  </div>
                  ${window.renderPartyOrdersBadge(ordCnt, v.fy_orders_count, 'Dealer')}
                </div>
              `;
            }).join("");

            liveCustDropdown.querySelectorAll(".live-dealer-item").forEach(item => {
              item.addEventListener("click", () => {
                const venObj = dealersList.find(x => x.id == item.dataset.id);
                fillDealerDetails(venObj);
                liveCustDropdown.style.display = "none";
              });
            });
          }
          liveCustDropdown.style.display = "block";
          return;
        }

        const matches = customersList.filter(c => {
          const nameMatch = (c.name || '').toLowerCase().includes(latestQ);
          const phoneMatch = (c.phone || '').includes(latestQ);
          const fatherMatch = (c.father_name || '').toLowerCase().includes(latestQ);
          return nameMatch || phoneMatch || fatherMatch;
        });

        if (matches.length === 0) {
          liveCustDropdown.innerHTML = `<div style="padding:10px;color:var(--text3);font-size:12px;">No matching customer in DB. New customer will be auto-saved to Customer Register upon billing!</div>`;
        } else {
          liveCustDropdown.innerHTML = matches.slice(0, 15).map(c => {
            const ordCnt = parseInt(c.total_purchases || c.fy_purchases_count || 0, 10) || 0;
            return `
              <div class="live-cust-item" data-id="${c.id}" style="padding:10px;border-bottom:1px solid var(--border);cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div style="min-width:0;">
                  <div style="font-weight:700;color:var(--text1);">${esc(c.name)} ${c.father_name ? `<span style="font-weight:400;color:var(--text3);">(S/o ${esc(c.father_name)})</span>` : ''}</div>
                  <div style="font-size:11px;color:var(--text3);">📞 ${esc(c.phone || 'No phone')} | 🏡 ${esc(c.village || c.address || '—')}</div>
                </div>
                ${window.renderPartyOrdersBadge(ordCnt, c.fy_purchases_count, 'Customer')}
              </div>
            `;
          }).join("");

          liveCustDropdown.querySelectorAll(".live-cust-item").forEach(item => {
            item.addEventListener("click", () => {
              const custObj = customersList.find(x => x.id == item.dataset.id);
              fillCustomerDetails(custObj);
              liveCustDropdown.style.display = "none";
            });
          });
        }
        liveCustDropdown.style.display = "block";
      }, 300);
    });

    document.addEventListener("click", (evt) => {
      if (!liveNameInp.contains(evt.target) && !liveCustDropdown.contains(evt.target)) {
        liveCustDropdown.style.display = "none";
      }
    });
  }

  function tryAutoMatchCustomerFields() {
    const pType = partyTypeSel ? partyTypeSel.value : 'customer';
    if (pType === 'dealer' || pType === 'supplier') return;

    const nameVal = (document.getElementById("posCustName")?.value || "").trim().toLowerCase();
    const phoneVal = (document.getElementById("posCellPhone")?.value || "").trim();
    const fatherVal = (document.getElementById("posFatherName")?.value || "").trim().toLowerCase();

    if (!nameVal && !phoneVal && !fatherVal) {
      updateSavedCustTag(null);
      return;
    }

    const matched = customersList.find(c => {
      if (phoneVal && phoneVal.length >= 10 && c.phone && c.phone.trim() === phoneVal) return true;
      if (nameVal && fatherVal && (c.name || '').toLowerCase() === nameVal && (c.father_name || '').toLowerCase() === fatherVal) return true;
      if (nameVal && (!phoneVal || !c.phone || c.phone.trim() === phoneVal) && (c.name || '').toLowerCase() === nameVal) return true;
      return false;
    });

    if (matched) {
      document.getElementById("posCustId").value = matched.id;
      if (!document.getElementById("posCustName").value && matched.name) document.getElementById("posCustName").value = matched.name;
      if (!document.getElementById("posFatherName").value && matched.father_name) document.getElementById("posFatherName").value = matched.father_name;
      if (!document.getElementById("posVillage").value && (matched.village || matched.address)) document.getElementById("posVillage").value = matched.village || matched.address;
      if (!document.getElementById("posMandal").value && matched.mandal) document.getElementById("posMandal").value = matched.mandal;
      if (!document.getElementById("posCellPhone").value && matched.phone) document.getElementById("posCellPhone").value = matched.phone;
      if (document.getElementById("posCustGstin") && !document.getElementById("posCustGstin").value && matched.gstin) document.getElementById("posCustGstin").value = matched.gstin;
      updateSavedCustTag(matched);
      checkAndToggleVipBanner(matched);
    } else {
      updateSavedCustTag(null);
    }
  }

  ["posCustName", "posFatherName", "posCellPhone"].forEach(id => {
    document.getElementById(id)?.addEventListener("blur", tryAutoMatchCustomerFields);
  });

  document.getElementById("posCustId")?.addEventListener("change", () => {
    const selectedCust = customersList.find(c => c.id == document.getElementById("posCustId").value);
    if (selectedCust) fillCustomerDetails(selectedCust);
    else resetPartyFormFields();
  });

  document.getElementById("posDiscountAmtInput")?.addEventListener("input", () => updateCartUI());
  document.getElementById("posDiscountType")?.addEventListener("change", () => updateCartUI());
  document.getElementById("posVipExtraDiscInp")?.addEventListener("input", () => updateCartUI());

  const partyTypeSel = document.getElementById("posPartyType");
  const custBlock = document.getElementById("posCustBlock");
  const dealerBlock = document.getElementById("posdealerBlock");
  const supplierBlock = document.getElementById("posSupplierBlock");
  const extraFields = document.getElementById("posExtraCustFields");
  const nameLabel = document.getElementById("posNameLabel");
  const posCustNameInp = document.getElementById("posCustName");
  const posCellPhoneInp = document.getElementById("posCellPhone");
  const phoneLabel = document.getElementById("posPhoneLabel");
  const addressLabel = document.getElementById("posAddressLabel");
  const warrantyGroup = document.getElementById("posWarrantyGroup");
  const leadBlock = document.getElementById("posLeadBlock");
  const transBlock = document.getElementById("posTransporterBlock");
  const hypoBlock = document.getElementById("posHypoBlock");
  const dispatchGroup = document.getElementById("posDispatchGroup");
  const counterMoreBtn = document.getElementById("posCounterMoreBtn");
  let counterMoreExpanded = false;

  function applyPartyTypeUI(pType) {
    const modeCfg = {
      dealer: {
        showCust: false, showDealer: true, showSupplier: false, showExtras: true,
        showWarranty: true, showLead: true, showTrans: true, showHypo: true,
        nameLbl: "Dealer Name *", namePh: "Dealer Name *", phonePh: "9848123456",
        addrLbl: "Dealer Address"
      },
      supplier: {
        showCust: false, showDealer: false, showSupplier: true, showExtras: true,
        showWarranty: true, showLead: true, showTrans: true, showHypo: true,
        nameLbl: "Supplier Name *", namePh: "Supplier Name *", phonePh: "9848123456",
        addrLbl: "Supplier Address"
      },
      counter: {
        showCust: false, showDealer: false, showSupplier: false, showExtras: counterMoreExpanded,
        showWarranty: false, showLead: counterMoreExpanded, showTrans: counterMoreExpanded, showHypo: counterMoreExpanded,
        nameLbl: "Customer Name *", namePh: "Search saved or enter name *", phonePh: "10-digit Phone *",
        addrLbl: "Billing Address (Optional)"
      },
      customer: {
        showCust: true, showDealer: false, showSupplier: false, showExtras: true,
        showWarranty: true, showLead: true, showTrans: true, showHypo: true,
        nameLbl: "Customer Name *", namePh: "Search or type customer name...", phonePh: "9848123456",
        addrLbl: "Village / Address"
      }
    }[pType] || {};

    if (custBlock) custBlock.style.display = modeCfg.showCust ? "block" : "none";
    if (dealerBlock) dealerBlock.style.display = modeCfg.showDealer ? "block" : "none";
    if (supplierBlock) supplierBlock.style.display = modeCfg.showSupplier ? "block" : "none";
    if (extraFields) extraFields.style.display = modeCfg.showExtras ? "block" : "none";
    if (warrantyGroup) warrantyGroup.style.display = modeCfg.showWarranty ? "block" : "none";
    if (leadBlock) leadBlock.style.display = modeCfg.showLead ? "block" : "none";
    if (transBlock) transBlock.style.display = modeCfg.showTrans ? "grid" : "none";
    if (hypoBlock) hypoBlock.style.display = modeCfg.showHypo ? "block" : "none";
    if (dispatchGroup) dispatchGroup.style.display = (modeCfg.showTrans || modeCfg.showHypo) ? "block" : "none";

    if (counterMoreBtn) {
      counterMoreBtn.style.display = pType === "counter" ? "inline-flex" : "none";
      counterMoreBtn.textContent = counterMoreExpanded ? "➖ Less Info" : "➕ More Info";
    }

    if (nameLabel) nameLabel.textContent = modeCfg.nameLbl || "Customer Name *";
    if (posCustNameInp) {
      if (pType === "counter" && posCustNameInp.value.trim() === "Counter Customer") {
        posCustNameInp.value = "";
      }
      posCustNameInp.placeholder = modeCfg.namePh || "Enter Customer Name *";
      posCustNameInp.required = true;
    }
    if (phoneLabel) phoneLabel.textContent = "Phone No. *";
    if (posCellPhoneInp) {
      posCellPhoneInp.required = true;
      posCellPhoneInp.placeholder = modeCfg.phonePh || "10-digit Phone *";
    }
    if (addressLabel) addressLabel.textContent = modeCfg.addrLbl || "Billing Address";

    const supSelEl = document.getElementById("posSupplyType");
    if (supSelEl) {
      const prevSupVal = supSelEl.value || "Direct Sale";
      const allSupplyOpts = [
        { val: "Direct Sale", label: "🛒 Direct Sale" },
        { val: "Dealer Sale", label: "🏢 Dealer Sale" },
        { val: "Sub Dealer", label: "🤝 Sub Dealer" },
        { val: "Department Subsidy Scheme", label: "🏛️ Department Subsidy Scheme" }
      ];
      const allowedSupplyOpts = pType === "counter"
        ? allSupplyOpts.filter(o => o.val !== "Department Subsidy Scheme")
        : allSupplyOpts;
      supSelEl.innerHTML = allowedSupplyOpts.map(o => `<option value="${o.val}">${o.label}</option>`).join("");
      supSelEl.value = allowedSupplyOpts.some(o => o.val === prevSupVal) ? prevSupVal : "Direct Sale";
      if (schemeSubFields) {
        const sLow = (supSelEl.value || "").toLowerCase();
        schemeSubFields.style.display = (sLow.includes("sub") || sLow.includes("dept") || sLow.includes("scheme")) ? "block" : "none";
      }
    }

    updateSavedCustTag(
      document.getElementById("posCustId")?.value
        ? customersList.find(c => c.id == document.getElementById("posCustId").value)
        : null
    );
    updateCartUI();
  }

  counterMoreBtn?.addEventListener("click", () => {
    counterMoreExpanded = !counterMoreExpanded;
    applyPartyTypeUI(partyTypeSel?.value || "counter");
  });

  document.getElementById("posRoundOffChk")?.addEventListener("change", () => {
    const grandInp = document.getElementById("posGrandTotalInput");
    if (grandInp) {
      grandInp.dataset.userOverridden = "false";
    }
    updateCartUI();
  });

  if (partyTypeSel) {
    const savedPartyType = localStorage.getItem("pos_party_type") || "customer";
    partyTypeSel.value = savedPartyType;
    applyPartyTypeUI(savedPartyType);

    partyTypeSel.addEventListener("change", () => {
      const nextParty = partyTypeSel.value;
      counterMoreExpanded = false;
      localStorage.setItem("pos_party_type", nextParty);
      resetPartyFormFields();

      // Smart pairing for Billing / Supply Type
      const supSel = document.getElementById("posSupplyType");
      if (supSel) {
        if (nextParty === "dealer" && supSel.value === "Direct Sale") {
          supSel.value = "Dealer Sale";
        } else if ((nextParty === "customer" || nextParty === "counter") && supSel.value === "Dealer Sale") {
          supSel.value = "Direct Sale";
        }
        const sVal = (supSel.value || '').toLowerCase();
        if (schemeSubFields) {
          schemeSubFields.style.display = (sVal.includes("sub") || sVal.includes("dept") || sVal.includes("scheme")) ? "block" : "none";
        }
      }

      applyPartyTypeUI(nextParty);
      refreshPosInvoicePreview();
      updateCartUI();
    });
  }

  refreshPosInvoicePreview();

  const posdealerSel = document.getElementById("posdealerId");
  if (posdealerSel) {
    posdealerSel.addEventListener("change", () => {
      const vId = posdealerSel.value;
      const selectedVen = dealersList.find(v => v.id == vId);
      if (selectedVen) {
        fillDealerDetails(selectedVen);
      } else {
        resetPartyFormFields();
      }
    });
  }

  const posSupplierSel = document.getElementById("posSupplierId");
  if (posSupplierSel) {
    posSupplierSel.addEventListener("change", () => {
      const sId = posSupplierSel.value;
      const selectedSup = suppliersList.find(s => s.id == sId);
      if (selectedSup) {
        document.getElementById("posCustName").value = selectedSup.trade_name || selectedSup.legal_name || '';
        document.getElementById("posFatherName").value = '';
        document.getElementById("posCellPhone").value = selectedSup.phone || '';
        document.getElementById("posVillage").value = selectedSup.address || '';
        document.getElementById("posMandal").value = selectedSup.supply_state || selectedSup.state || '';
        if (document.getElementById("posCustGstin")) {
          document.getElementById("posCustGstin").value = selectedSup.gstin || '';
        }
      } else {
        resetPartyFormFields();
      }
    });
  }

  payModeSelect.addEventListener("change", () => {
    const mode = payModeSelect.value;
    syncPosTermsForPaymentMode(false);
    if (mode === "split") {
      activateSplitMode(true);
      return;
    } else if (isSplitPayActive) {
      activateSplitMode(false);
    }

    const cashDenomContainer = document.getElementById("cashDenominationsContainer");
    if (cashDenomContainer) {
      cashDenomContainer.style.display = (mode === "cash") ? "block" : "none";
    }

    if (mode === "bank") {
      paySubContainer.style.display = "block";
      paySubContainer.innerHTML = `
        <div class="form-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:8px;">
          <div class="form-group">
            <label class="form-label" style="font-size:11px;">Bank Sub-Type</label>
            <select id="posBankSub" class="form-select" style="width:100%;box-sizing:border-box;">
              <option value="NEFT">NEFT</option>
              <option value="RTGS">RTGS</option>
              <option value="Cheque">Cheque</option>
              <option value="DD">Demand Draft (DD)</option>
              <option value="Other">Other Transfer</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size:11px;">Transaction / Instrument No.</label>
            <input type="text" id="posTxnRef" class="form-input" placeholder="Ref / Cheque #" style="width:100%;box-sizing:border-box;">
          </div>
        </div>
        <div class="form-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:8px;margin-top:6px;">
          <div class="form-group">
            <label class="form-label" style="font-size:11px;">Receiving Company Bank Account *</label>
            <select id="posRecBankSelect" class="form-select" style="width:100%;box-sizing:border-box;text-overflow:ellipsis;overflow:hidden;"></select>
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size:11px;">Cheque / DD Date</label>
            <input type="date" id="posChequeDate" class="form-input" style="width:100%;box-sizing:border-box;">
          </div>
        </div>
      `;
      if (window.populateBankAccountDropdown) {
        window.populateBankAccountDropdown("posRecBankSelect", activeCompId);
      }
    } else if (mode === "upi") {
      paySubContainer.style.display = "block";
      paySubContainer.innerHTML = `
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:8px;">
          <div class="form-group">
            <label class="form-label">UTR Number *</label>
            <input type="text" id="posUtrNo" class="form-input" placeholder="e.g. 321456987012" required>
          </div>
          <div class="form-group">
            <label class="form-label">Receiving Company Bank Account</label>
            <select id="posUpiRecBankSelect" class="form-select"></select>
          </div>
        </div>
      `;
      if (window.populateBankAccountDropdown) {
        window.populateBankAccountDropdown("posUpiRecBankSelect", activeCompId);
      }
    } else if (mode === "credit") {
      paySubContainer.style.display = "block";
      paySubContainer.innerHTML = `
        <div style="font-size:12px;color:var(--primary);font-weight:600;padding:4px 2px;">
          📑 Company Credit selected — review or customize credit due terms in <strong>📝 Company Terms / Notes</strong> below.
        </div>
      `;
    } else if (mode === "finance") {
      paySubContainer.style.display = "block";
      paySubContainer.innerHTML = `
        <div class="form-grid" style="grid-template-columns:1.5fr auto;gap:8px;align-items:flex-end;">
          <div class="form-group">
            <label class="form-label">Select Registered Financer *</label>
            <select id="posFinancerId" class="form-select">
              <option value="">-- Select Registered Financer --</option>
              ${financersList.map(f => `<option value="${f.id}">${esc(f.name)} (${esc(f.type || 'Finance')})</option>`).join("")}
            </select>
          </div>
          <button type="button" class="btn btn-sm btn-outline" id="quickAddFinBtn" style="height:38px;">+ Add Financer</button>
        </div>
        <div class="form-group" style="margin-top:8px;">
          <label class="form-label">Financed Amount (₹)</label>
          <input type="number" step="0.01" id="posFinancedAmt" class="form-input" placeholder="0.00">
        </div>
      `;

      const finSel = document.getElementById("posFinancerId");
      const hypInp = document.getElementById("posHypothecation");
      const syncFinHyp = () => {
        const v = finSel?.value;
        const matched = financersList.find(f => f.id == v);
        if (matched && hypInp) {
          const loc = (matched.address || matched.city || '').trim();
          hypInp.value = `${matched.name}${loc ? ', ' + loc : ''}`.toUpperCase();
        } else if (finSel && finSel.selectedIndex > 0 && hypInp) {
          hypInp.value = finSel.options[finSel.selectedIndex].text.replace(/\s*\(.*?\)\s*$/, '').toUpperCase();
        }
      };
      finSel?.addEventListener("change", syncFinHyp);

      on("quickAddFinBtn", "click", () => {
        openAddFinancerModal(async (newFin) => {
          await refreshFinancersList();
          const finSel = document.getElementById("posFinancerId");
          if (finSel) {
            finSel.innerHTML = `<option value="">-- Select Registered Financer --</option>` +
              financersList.map(f => `<option value="${f.id}">${esc(f.name)} (${esc(f.type || 'Finance')})</option>`).join("");
            finSel.value = newFin.id;
            syncFinHyp();
          }
        });
      });
    } else {
      paySubContainer.style.display = "none";
      paySubContainer.innerHTML = "";
    }
  });

  // Populate Superadmin Company Selector if superadmin
  if (isSuper) {
    const compSel = document.getElementById("posCompanySelect");
    if (compSel) {
      let comps = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
      const renderCompOptions = (cList) => {
        const activeCompVal = (selectedCompanyId && selectedCompanyId !== "all") ? selectedCompanyId : cList[0]?.id;
        compSel.innerHTML = cList.map(c => `<option value="${c.id}" ${c.id == activeCompVal ? 'selected' : ''}>${esc(c.name)}</option>`).join("");
        if (activeCompVal) compSel.value = activeCompVal;
      };

      if (comps.length > 0) {
        renderCompOptions(comps);
        refreshPosInvoicePreview(true);
        refreshPosPaymentTerms(true);
      } else {
        fetch(`${API_BASE}/setup?action=companies`, { headers: authHeaders() })
          .then(r => r.json())
          .then(data => {
            if (data.success && data.companies) {
              window.currentCompanies = data.companies;
              renderCompOptions(data.companies);
              refreshPosInvoicePreview(true);
              refreshPosPaymentTerms(true);
            }
          })
          .catch(() => { });
      }

      compSel.addEventListener("change", () => {
        selectedCompanyId = compSel.value;
        localStorage.setItem("selectedCompanyId", selectedCompanyId);
        const topSel = document.getElementById("companySelect");
        if (topSel) topSel.value = selectedCompanyId;
        refreshPosInvoicePreview(true);
        loadSalesPOSSubTab();
      });
    }
  }

  const selectedProductIds = new Set();

  function matchProductSearch(p, rawQuery) {
    if (window.ErpProductSearch && typeof window.ErpProductSearch.match === "function") {
      return window.ErpProductSearch.match(p, rawQuery);
    }
    if (!rawQuery) return true;
    const q = String(rawQuery).toLowerCase().trim();
    if (!q) return true;
    return `${p.sku || ""} ${p.display_sku || ""} ${p.name || ""} ${p.brand || ""} ${p.model || ""}`.toLowerCase().includes(q);
  }

  window.populateProductSelect = function (q = "") {
    renderProductDropdown(q);
  };

  function updateDropdownCounters(filterQuery = "") {
    const countText = document.getElementById("posDropdownItemCountText");
    const footer = document.getElementById("posDropdownFooter");
    const footerSummary = document.getElementById("posFooterSelectedSummary");
    const multiBadge = document.getElementById("posMultiSelectedBadge");
    const selectAllChk = document.getElementById("posSelectAllFilteredChk");
    const deselectBtn = document.getElementById("posDeselectAllBtn");
    const prodSel = document.getElementById("posProdSelect");
    const posDropdownMenu = document.getElementById("posProdDropdownMenu");

    const selCount = selectedProductIds.size;
    if (multiBadge) {
      if (selCount > 0) {
        multiBadge.style.display = "inline-block";
        multiBadge.textContent = `${selCount} selected`;
      } else {
        multiBadge.style.display = "none";
      }
    }
    if (deselectBtn) {
      deselectBtn.style.display = selCount > 0 ? "inline-block" : "none";
    }
    if (footer && footerSummary) {
      if (selCount > 0) {
        footer.style.display = "flex";
        footerSummary.textContent = `✓ ${selCount} product${selCount === 1 ? '' : 's'} selected`;
      } else {
        footer.style.display = "none";
      }
    }

    const qVal = filterQuery !== undefined ? filterQuery : (document.getElementById("posProdSearchInp")?.value || "");
    const filtered = (productsList || []).filter(p => matchProductSearch(p, qVal));
    if (countText) {
      countText.textContent = `${filtered.length} product${filtered.length === 1 ? '' : 's'}`;
    }

    const selectableFiltered = filtered.filter(p => parseFloat(p.selling_rate || 0) > 0 && (parseInt(p.current_stock, 10) || 0) > 0);
    if (selectAllChk) {
      selectAllChk.checked = selectableFiltered.length > 0 && selectableFiltered.every(p => selectedProductIds.has(p.id));
    }
    if (prodSel && selectedProductIds.size === 1) {
      prodSel.value = Array.from(selectedProductIds)[0];
    }

    // Keep dropdown open while selecting more than one
    if (posDropdownMenu && (selCount > 0 || posDropdownMenu.style.display === "flex")) {
      posDropdownMenu.style.display = "flex";
    }
  }

  function renderProductDropdown(filterQuery = "") {
    const listContainer = document.getElementById("posProdListContainer");
    const prodSel = document.getElementById("posProdSelect");
    const posDropdownMenu = document.getElementById("posProdDropdownMenu");

    if (!listContainer) return;

    const filtered = (window.ErpProductSearch && typeof window.ErpProductSearch.filterAndSort === "function")
      ? window.ErpProductSearch.filterAndSort(productsList || [], filterQuery)
      : (productsList || []).filter(p => matchProductSearch(p, filterQuery));

    // Update hidden legacy prodSel for fallback compatibility
    if (prodSel) {
      prodSel.innerHTML = `<option value="">-- Select Product --</option>` +
        filtered.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
      if (selectedProductIds.size === 1) {
        prodSel.value = Array.from(selectedProductIds)[0];
      }
    }

    if (filtered.length === 0) {
      listContainer.innerHTML = `
        <div style="padding:20px;text-align:center;color:var(--text3);font-size:12.5px;">
          ❌ No matching products found for "${esc(filterQuery)}".<br>
          <span style="font-size:11px;color:var(--text2);margin-top:4px;display:inline-block;">Tip: Try searching by SKU (e.g. SKU-001, sku1), Model, Brand, or Barcode.</span>
        </div>`;
      updateDropdownCounters(filterQuery);
      return;
    }

    listContainer.innerHTML = filtered.map(p => {
      const isChecked = selectedProductIds.has(p.id);
      const rate = parseFloat(p.selling_rate || 0);
      const stock = parseInt(p.current_stock, 10) || 0;
      const isOutOfStock = stock <= 0;
      const isWrOverride = Boolean(activeWarrantyClaim || (document.getElementById("posPayMode")?.value === "warranty_replacement"));
      const isZeroPrice = !isWrOverride && rate <= 0;
      const isDisabled = isOutOfStock || isZeroPrice;
      const modelStr = p.model ? ` [${p.model}]` : '';

      return `
        <div class="pos-prod-dropdown-item ${isDisabled ? 'disabled' : ''}" data-id="${p.id}" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--border-light, #f1f5f9);cursor:${isDisabled ? 'not-allowed' : 'pointer'};background:${isChecked ? 'rgba(59,130,246,0.08)' : (isDisabled ? 'var(--bg-secondary)' : 'transparent')};transition:background 0.15s ease;">
          <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;">
            <input type="checkbox" class="pos-prod-chk" data-id="${p.id}" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} style="cursor:${isDisabled ? 'not-allowed' : 'pointer'};accent-color:var(--primary);width:16px;height:16px;flex-shrink:0;">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${p.sku ? `<span style="font-family:monospace;font-size:11px;font-weight:800;background:#ede9fe;color:#6b21a8;padding:1px 6px;border-radius:4px;border:1px solid #c4b5fd;">${esc(p.sku)}</span>` : ''}
                <span style="font-weight:700;font-size:13px;color:var(--text1);">${esc(p.name)}</span>
                ${modelStr ? `<span style="font-size:11.5px;color:var(--primary);font-weight:700;word-break:break-word;overflow-wrap:anywhere;">${esc(modelStr)}</span>` : ''}
              </div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px;display:flex;gap:12px;flex-wrap:wrap;">
                ${p.brand ? `<span>Brand: <strong>${esc(p.brand)}</strong></span>` : ''}
                ${p.hsn_sac || p.hsn_code ? `<span>HSN: ${esc(p.hsn_sac || p.hsn_code)}</span>` : ''}
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;margin-left:8px;">
            <div style="text-align:right;">
              <div style="font-weight:700;font-size:13px;color:var(--text1);">${formatCurrency(rate)}</div>
              <div style="font-size:10.5px;font-weight:700;color:${stock > 0 ? 'var(--success)' : 'var(--danger)'};">
                ${stock > 0 ? `Stock: ${stock}` : (isZeroPrice ? 'No Price' : 'Out of Stock')}
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-primary pos-quick-add-btn" data-id="${p.id}" ${isDisabled ? 'disabled' : ''} style="padding:3px 9px;font-size:11.5px;font-weight:700;white-space:nowrap;" title="Add 1 unit to cart immediately">
              + Add
            </button>
          </div>
        </div>
      `;
    }).join("");

    // Attach row click / checkbox toggle listeners (DO NOT WIPE DOM ON CLICK -> PRESERVES SCROLL & KEEPS DROPDOWN OPEN)
    listContainer.querySelectorAll(".pos-prod-dropdown-item").forEach(row => {
      const pId = parseInt(row.dataset.id, 10);
      const chk = row.querySelector(".pos-prod-chk");

      row.addEventListener("click", (e) => {
        e.stopPropagation();
        if (e.target.closest(".pos-quick-add-btn")) return;
        if (row.classList.contains("disabled")) return;

        if (e.target !== chk) {
          chk.checked = !chk.checked;
        }

        if (chk.checked) {
          selectedProductIds.add(pId);
          row.style.background = "rgba(59,130,246,0.08)";
        } else {
          selectedProductIds.delete(pId);
          row.style.background = "transparent";
        }

        // Keep dropdown open while selecting multiple items
        if (posDropdownMenu) posDropdownMenu.style.display = "flex";

        updateDropdownCounters(filterQuery);
      });
    });

    // Attach quick + Add listeners (keep dropdown open so user can keep adding!)
    listContainer.querySelectorAll(".pos-quick-add-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pId = parseInt(btn.dataset.id, 10);
        addProductsToCart([pId], parseInt(document.getElementById("posQty")?.value, 10) || 1, true);
      });
    });

    updateDropdownCounters(filterQuery);
  }

  function addProductsToCart(prodIdsList, qty = 1, keepOpen = false) {
    if (!prodIdsList || prodIdsList.length === 0) {
      showToast("Select at least one product to add to cart", "warning");
      return;
    }

    let addedCount = 0;
    const addedNames = [];

    prodIdsList.forEach(pId => {
      const prod = (productsList || []).find(p => p.id == pId);
      if (!prod) return;

      const rate = parseFloat(prod.selling_rate || 0);
      const isWrOverride = Boolean(activeWarrantyClaim || (document.getElementById("posPayMode")?.value === "warranty_replacement"));
      if (rate <= 0 && !isWrOverride) {
        showToast(`Skipped "${prod.name}": Selling price is not set (₹0.00).`, "warning");
        return;
      }

      const stock = parseInt(prod.current_stock, 10) || 0;
      const currentInCart = cart.filter(c => c.product_id == prod.id).reduce((sum, item) => sum + (parseInt(item.quantity, 10) || 0), 0);
      if (currentInCart + qty > stock) {
        showToast(`Stock limit reached for "${prod.name}". Available: ${stock} (${currentInCart} in cart).`, "error");
        return;
      }

      const purRateExcl = parseFloat(prod.purchase_rate || 0);
      const gstR = Math.round(parseFloat(prod.gst_rate || 18));
      const purRateIncl = (prod.purchase_rate_incl_tax && parseFloat(prod.purchase_rate_incl_tax) > 0)
        ? parseFloat(prod.purchase_rate_incl_tax)
        : (purRateExcl * (1 + gstR / 100));
      const transportExp = parseFloat(prod.transport_expenses || 0);
      const mrp = parseFloat(prod.mrp || 0) > 0 ? parseFloat(prod.mrp) : Math.round((rate * (1 + gstR / 100)) * 100) / 100;

      const existing = cart.find(c => c.product_id == prod.id && c.price_mode === 'selling_price' && (c.discount_percent || 0) === 0 && !c.custom_rate && !c.custom_total);
      if (existing) {
        existing.quantity += qty;
      } else {
        cart.push({
          product_id: prod.id,
          name: prod.name,
          model: prod.model || '',
          brand: prod.brand || '',
          sku: prod.sku || '',
          hsn_code: prod.hsn_sac || prod.hsn_code,
          selling_rate: rate,
          mrp: mrp,
          price_mode: 'selling_price',
          discount_percent: 0,
          rate: rate,
          purchase_rate: purRateExcl,
          purchase_rate_incl_tax: purRateIncl,
          transport_expenses: transportExp,
          gst_rate: gstR,
          quantity: qty,
          serial_number: ""
        });
      }

      addedCount++;
      addedNames.push(prod.name);
    });

    if (addedCount > 0) {
      if (!keepOpen) {
        selectedProductIds.clear();
        const searchInp = document.getElementById("posProdSearchInp");
        if (searchInp) searchInp.value = "";
        const dropdownMenu = document.getElementById("posProdDropdownMenu");
        if (dropdownMenu) dropdownMenu.style.display = "none";
        renderProductDropdown("");
      } else {
        prodIdsList.forEach(id => selectedProductIds.delete(id));
        updateDropdownCounters();
        const dropdownMenu = document.getElementById("posProdDropdownMenu");
        if (dropdownMenu) dropdownMenu.style.display = "flex";
      }

      updateCartUI();

      if (addedCount === 1) {
        showToast(`Added '${addedNames[0]}' to cart!`, "success");
      } else {
        showToast(`Added ${addedCount} products to cart successfully!`, "success");
      }
    }
  }

  // Fetch products & customers
  try {
    const pRes = await fetch(`${API_BASE}/inventory?action=products&company_id=${compId}`, { headers: authHeaders() });
    const pData = await pRes.json();
    if (pData.success) {
      productsList = pData.products || [];
      renderProductDropdown("");
    }
  } catch (e) { }

  const posSearchInp = document.getElementById("posProdSearchInp");
  const posDropdownMenu = document.getElementById("posProdDropdownMenu");
  const posToggleBtn = document.getElementById("posProdDropdownToggleBtn");
  const posCloseBtn = document.getElementById("posCloseDropdownBtn");
  const posSelectAllChk = document.getElementById("posSelectAllFilteredChk");
  const posDeselectBtn = document.getElementById("posDeselectAllBtn");
  const posAddSelectedBtn = document.getElementById("posAddSelectedDropdownBtn");
  const posMultiBadge = document.getElementById("posMultiSelectedBadge");

  // Prevent ANY click inside the floating dropdown menu from bubbling to document and closing the menu!
  posDropdownMenu?.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  // WHILE SEARCHING: keep open automatically & wait 300ms after last keystroke before filtering!
  let posProdSearchTimer = null;
  posSearchInp?.addEventListener("input", (e) => {
    if (posDropdownMenu) posDropdownMenu.style.display = "flex";
    clearTimeout(posProdSearchTimer);
    const val = e.target.value;
    posProdSearchTimer = setTimeout(() => renderProductDropdown(val), 300);
  });

  // IF NOT SEARCHING: keep collapsed until user clicks on search input or toggle button
  posSearchInp?.addEventListener("click", () => {
    if (posDropdownMenu && posDropdownMenu.style.display !== "flex") {
      posDropdownMenu.style.display = "flex";
      renderProductDropdown(posSearchInp.value);
    }
  });

  posToggleBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!posDropdownMenu) return;
    if (posDropdownMenu.style.display === "flex") {
      posDropdownMenu.style.display = "none";
    } else {
      posDropdownMenu.style.display = "flex";
      renderProductDropdown(posSearchInp?.value || "");
    }
  });

  posMultiBadge?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (posDropdownMenu) {
      posDropdownMenu.style.display = "flex";
      renderProductDropdown(posSearchInp?.value || "");
    }
  });

  posCloseBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (posDropdownMenu) posDropdownMenu.style.display = "none";
  });

  // Clicking outside collapses the dropdown
  document.addEventListener("click", (e) => {
    const wrapper = document.getElementById("posProdDropdownWrapper");
    if (!wrapper) return;
    const path = (e.composedPath && e.composedPath()) || [];
    const isInside = path.length > 0 ? path.includes(wrapper) : wrapper.contains(e.target);
    if (!isInside && posDropdownMenu) {
      posDropdownMenu.style.display = "none";
    }
  });

  // Escape key collapses dropdown; Enter adds matching product
  posSearchInp?.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && posDropdownMenu) {
      posDropdownMenu.style.display = "none";
    } else if (e.key === "Enter") {
      e.preventDefault();
      const qVal = posSearchInp.value.trim();
      const qtyVal = parseInt(document.getElementById("posQty")?.value, 10) || 1;
      if (selectedProductIds.size > 0) {
        addProductsToCart(Array.from(selectedProductIds), qtyVal);
      } else if (qVal) {
        const filtered = (productsList || []).filter(p => matchProductSearch(p, qVal) && parseFloat(p.selling_rate || 0) > 0 && (parseInt(p.current_stock, 10) || 0) > 0);
        if (filtered.length > 0) {
          addProductsToCart([filtered[0].id], qtyVal);
        }
      }
    }
  });

  posSelectAllChk?.addEventListener("change", (e) => {
    e.stopPropagation();
    const qVal = posSearchInp?.value || "";
    const filtered = (productsList || []).filter(p => matchProductSearch(p, qVal) && parseFloat(p.selling_rate || 0) > 0 && (parseInt(p.current_stock, 10) || 0) > 0);
    if (posSelectAllChk.checked) {
      filtered.forEach(p => selectedProductIds.add(p.id));
    } else {
      filtered.forEach(p => selectedProductIds.delete(p.id));
    }
    const listContainer = document.getElementById("posProdListContainer");
    if (listContainer) {
      listContainer.querySelectorAll(".pos-prod-dropdown-item").forEach(row => {
        const pId = parseInt(row.dataset.id, 10);
        const chk = row.querySelector(".pos-prod-chk");
        if (chk && !chk.disabled) {
          const isSel = selectedProductIds.has(pId);
          chk.checked = isSel;
          row.style.background = isSel ? "rgba(59,130,246,0.08)" : "transparent";
        }
      });
    }
    updateDropdownCounters(qVal);
    if (posDropdownMenu) posDropdownMenu.style.display = "flex";
  });

  posDeselectBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    selectedProductIds.clear();
    const listContainer = document.getElementById("posProdListContainer");
    if (listContainer) {
      listContainer.querySelectorAll(".pos-prod-dropdown-item").forEach(row => {
        const chk = row.querySelector(".pos-prod-chk");
        if (chk) chk.checked = false;
        if (!row.classList.contains("disabled")) row.style.background = "transparent";
      });
    }
    updateDropdownCounters(posSearchInp?.value || "");
    if (posDropdownMenu) posDropdownMenu.style.display = "flex";
  });

  posAddSelectedBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    addProductsToCart(Array.from(selectedProductIds), parseInt(document.getElementById("posQty")?.value, 10) || 1);
  });

  function updateCartUI() {
    const tbody = document.getElementById("cartTableBody");
    const tfoot = document.getElementById("cartTableFoot");
    const gstArea = document.getElementById("posGstBreakdownArea");
    const bottomBalEl = document.getElementById("posBottomBalanceText");
    const roundOffDeltaEl = document.getElementById("posRoundOffDeltaText");
    const selectedState = (document.getElementById("posSupplyState")?.value || "").trim().toLowerCase();
    const homeStateStr = (posHomeState || userObj.company_state || "Andhra Pradesh").trim().toLowerCase();
    const isSameState = (!selectedState || selectedState === homeStateStr || selectedState === "same state" || selectedState.includes("intra") || homeStateStr === "same state");

    if (!tbody) return;
    if (cart.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text3);">Cart is empty. Scan or add products above to begin billing.</td></tr>`;
      if (tfoot) {
        tfoot.style.display = "none";
        tfoot.innerHTML = "";
      }
      const btnSubmit = document.getElementById("posSubmitBtn");
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.innerHTML = getPosSubmitButtonLabel(false);
      }

      const taxableEl = document.getElementById("posTaxableText");
      if (taxableEl) taxableEl.textContent = formatCurrency(0);

      const discAppliedEl = document.getElementById("posDiscountAppliedText");
      if (discAppliedEl) discAppliedEl.textContent = "-₹0.00";

      if (roundOffDeltaEl) roundOffDeltaEl.textContent = "₹0.00";

      if (gstArea) {
        gstArea.innerHTML = `
          <div style="display:flex;justify-content:space-between;margin-bottom:5px;font-size:13px;">
            <span>GST Total:</span>
            <span>${formatCurrency(0)}</span>
          </div>`;
      }
      const grandTextEl = document.getElementById("posGrandText");
      if (grandTextEl) grandTextEl.textContent = formatCurrency(0);

      const grandInpEl = document.getElementById("posGrandTotalInput");
      if (grandInpEl) {
        grandInpEl.value = "";
        grandInpEl.dataset.userOverridden = "false";
      }

      // RESET PAYMENT SETTLEMENT & PAID AMOUNT ON EMPTY / CLEARED CART
      const paidInpEl = document.getElementById("posPaidAmtInput");
      if (paidInpEl) {
        paidInpEl.value = "0.00";
        paidInpEl.style.borderColor = "var(--border)";
      }

      const settlementSelEl = document.getElementById("posSettlementType");
      if (settlementSelEl) {
        settlementSelEl.value = "full";
        settlementSelEl.style.borderColor = "var(--primary)";
        settlementSelEl.style.color = "var(--primary)";
      }

      const paidHelpEl = document.getElementById("posPaidAmtHelp");
      if (paidHelpEl) {
        paidHelpEl.innerHTML = `Enter initial amount customer paid now. Remaining balance will be tracked as pending outstanding.`;
      }

      if (bottomBalEl) {
        bottomBalEl.innerHTML = `<span>Received: ${formatCurrency(0)}</span><span style="color:var(--text3);">Balance: ${formatCurrency(0)}</span>`;
      }

      const noticeEl = document.getElementById("posMinCostNotice");
      if (noticeEl) noticeEl.style.display = "none";

      // Reset cash notes breakdown calculations
      document.querySelectorAll(".note-calc-inp").forEach(inp => { inp.value = ""; });
      const notesSum = document.getElementById("notesCalcSumText");
      if (notesSum) notesSum.textContent = "Total: ₹0";

      if (isSplitPayActive) {
        updateSplitUI(0);
      }

      return;
    }

    let totalBaseTaxable = 0;
    let totalBaseTax = 0;
    let totalMinCost = 0;

    cart.forEach(item => {
      const gRate = Math.round(parseFloat(item.gst_rate || 18));
      const q = parseInt(item.quantity, 10) || 1;

      // Base Selling Price (Excl Tax)
      let sRate = parseFloat(item.selling_rate !== undefined ? item.selling_rate : (item.rate || 0));
      if (isNaN(sRate)) sRate = 0;
      item.selling_rate = sRate;
      item.price_mode = 'selling_price';

      // Cost floor per unit (Purchase Rate Incl Tax + Transport Expenses) to prevent loss
      const purRateExcl = parseFloat(item.purchase_rate || 0);
      const purRateIncl = (item.purchase_rate_incl_tax && parseFloat(item.purchase_rate_incl_tax) > 0)
        ? parseFloat(item.purchase_rate_incl_tax)
        : (purRateExcl * (1 + gRate / 100));
      const transportExp = parseFloat(item.transport_expenses || 0);
      const unitCostFloor = Math.round((purRateIncl + transportExp) * 100) / 100;
      item.unit_cost_floor = unitCostFloor;

      const unitFullInclTax = sRate * (1 + gRate / 100);

      // Safe max discount % (0% to 20%)
      let maxDiscount = 20;
      if (unitCostFloor > 0 && unitFullInclTax > 0) {
        if (unitFullInclTax <= unitCostFloor) {
          maxDiscount = 0;
        } else {
          maxDiscount = Math.floor(((unitFullInclTax - unitCostFloor) / unitFullInclTax) * 100);
          maxDiscount = Math.min(20, Math.max(0, maxDiscount));
        }
      }
      item.max_discount = maxDiscount;

      let discPct = parseInt(item.discount_percent || 0, 10);
      if (isNaN(discPct) || discPct < 0) discPct = 0;
      if (discPct > maxDiscount) discPct = maxDiscount;
      item.discount_percent = discPct;
      item.discount = discPct;

      let baseUnitRate, baseLineTaxable, baseLineTax, baseLineTotal;

      if (item.custom_total !== undefined && item.custom_total !== null && !isNaN(item.custom_total)) {
        baseLineTotal = Math.round(parseFloat(item.custom_total) * 100) / 100;
        baseLineTaxable = Math.round((baseLineTotal / (1 + gRate / 100)) * 100) / 100;
        baseLineTax = Math.round((baseLineTotal - baseLineTaxable) * 100) / 100;
        baseUnitRate = Math.round((baseLineTaxable / q) * 100) / 100;
      } else if (item.custom_rate !== undefined && item.custom_rate !== null && !isNaN(item.custom_rate)) {
        baseUnitRate = Math.round(parseFloat(item.custom_rate) * 100) / 100;
        baseLineTaxable = Math.round((baseUnitRate * q) * 100) / 100;
        baseLineTax = Math.round((baseLineTaxable * (gRate / 100)) * 100) / 100;
        baseLineTotal = Math.round((baseLineTaxable + baseLineTax) * 100) / 100;
      } else {
        baseUnitRate = Math.round((sRate * (1 - discPct / 100)) * 100) / 100;
        baseLineTaxable = Math.round((baseUnitRate * q) * 100) / 100;
        baseLineTax = Math.round((baseLineTaxable * (gRate / 100)) * 100) / 100;
        baseLineTotal = Math.round((baseLineTaxable + baseLineTax) * 100) / 100;
      }

      item.base_unit_rate = baseUnitRate;
      item.base_line_taxable = baseLineTaxable;
      item.base_line_tax = baseLineTax;
      item.base_line_total = baseLineTotal;

      totalBaseTaxable += baseLineTaxable;
      totalBaseTax += baseLineTax;
      totalMinCost += (unitCostFloor * q);
    });

    totalMinCost = Math.round(totalMinCost * 100) / 100;

    // Overall Cart Discount
    const discType = document.getElementById("posDiscountType")?.value || "flat";
    const discInpVal = parseFloat(document.getElementById("posDiscountAmtInput")?.value || 0);
    let vipDiscPercent = parseFloat(document.getElementById("posVipExtraDiscInp")?.value || 0);
    if (isNaN(vipDiscPercent)) vipDiscPercent = 0;

    let baseDiscVal = discType === "percent" ? (totalBaseTaxable * discInpVal / 100) : discInpVal;
    let vipDiscVal = (totalBaseTaxable * vipDiscPercent / 100);
    let totalDiscount = Math.min(totalBaseTaxable, baseDiscVal + vipDiscVal);

    const discountedTaxable = Math.max(0, totalBaseTaxable - totalDiscount);
    const discountedTax = (totalBaseTax * discountedTaxable) / (totalBaseTaxable || 1);
    const standardGrand = Math.round((discountedTaxable + discountedTax) * 100) / 100;

    const grandInp = document.getElementById("posGrandTotalInput");
    const roundOffChk = document.getElementById("posRoundOffChk");
    if (grandInp && !grandInp.dataset.listenerAttached) {
      grandInp.dataset.listenerAttached = "true";
      grandInp.addEventListener("input", () => {
        const valNum = parseFloat(grandInp.value);
        const allowZeroWr = Boolean(activeWarrantyClaim || (document.getElementById("posPayMode")?.value === "warranty_replacement"));
        grandInp.dataset.userOverridden = (grandInp.value.trim() !== "" && !isNaN(valNum) && (valNum > 0 || (valNum === 0 && allowZeroWr))) ? "true" : "false";
        if (roundOffChk) roundOffChk.checked = false;
        updateCartUI();
      });
    }

    let targetGrand = standardGrand;
    const allowZeroWrOverride = Boolean(activeWarrantyClaim || (document.getElementById("posPayMode")?.value === "warranty_replacement"));
    const isGrandOverridden = grandInp && grandInp.dataset.userOverridden === "true" && grandInp.value.trim() !== "" && !isNaN(parseFloat(grandInp.value)) && (parseFloat(grandInp.value) > 0 || (parseFloat(grandInp.value) === 0 && allowZeroWrOverride));
    if (isGrandOverridden) {
      targetGrand = parseFloat(grandInp.value);
    } else if (roundOffChk && roundOffChk.checked && standardGrand > 0) {
      targetGrand = Math.round(standardGrand);
      if (grandInp) {
        grandInp.value = targetGrand.toFixed(2);
        grandInp.dataset.userOverridden = "false";
      }
    } else if (grandInp) {
      grandInp.value = standardGrand > 0 ? standardGrand.toFixed(2) : "";
      grandInp.dataset.userOverridden = "false";
    }

    if (roundOffDeltaEl) {
      const rDiff = Math.round((targetGrand - standardGrand) * 100) / 100;
      if (Math.abs(rDiff) > 0.001) {
        roundOffDeltaEl.textContent = `${rDiff >= 0 ? '+' : '-'}${formatCurrency(Math.abs(rDiff))}`;
        roundOffDeltaEl.style.color = rDiff >= 0 ? "var(--success)" : "var(--warning)";
      } else {
        roundOffDeltaEl.textContent = "₹0.00";
        roundOffDeltaEl.style.color = "var(--text3)";
      }
    }

    // Scale cart items proportionally if targetGrand was adjusted
    let runningTotal = 0;
    let calculatedTaxable = 0;
    let calculatedGst = 0;

    cart.forEach((item, idx) => {
      const gRate = Math.round(parseFloat(item.gst_rate || 18));
      const q = parseInt(item.quantity, 10) || 1;
      let lineTotal, lineTaxable, lineTax, unitRateExcl;

      if (Math.abs(targetGrand - standardGrand) > 0.01 && standardGrand > 0) {
        if (idx === cart.length - 1) {
          lineTotal = Math.round((targetGrand - runningTotal) * 100) / 100;
        } else {
          lineTotal = Math.round((item.base_line_total * (targetGrand / standardGrand)) * 100) / 100;
          runningTotal += lineTotal;
        }
        lineTaxable = Math.round((lineTotal / (1 + gRate / 100)) * 100) / 100;
        lineTax = Math.round((lineTotal - lineTaxable) * 100) / 100;
        unitRateExcl = Math.round((lineTaxable / q) * 100) / 100;
      } else {
        unitRateExcl = item.base_unit_rate;
        lineTaxable = item.base_line_taxable;
        lineTax = item.base_line_tax;
        lineTotal = item.base_line_total;
      }

      calculatedTaxable += lineTaxable;
      calculatedGst += lineTax;

      item.rate = unitRateExcl;
      item.taxable_value = lineTaxable;
      item.gst_amount = lineTax;
      item.total = lineTotal;
      item.dc_rate = unitRateExcl;
      item.dc_taxable_value = lineTaxable;
      item.dc_total = lineTotal;
    });

    const finalGrand = targetGrand;
    const finalTaxable = Math.round(calculatedTaxable * 100) / 100;
    const finalGst = Math.round((finalGrand - finalTaxable) * 100) / 100;

    let totalCartQty = 0;
    let totalItemDiscAmt = 0;

    tbody.innerHTML = cart.map((item, idx) => {
      const gRate = Math.round(parseFloat(item.gst_rate || 18));
      const q = parseInt(item.quantity, 10) || 1;
      const sRate = item.selling_rate;
      const discPct = item.discount_percent || 0;
      const lineDiscAmt = (item.custom_rate === undefined && item.custom_total === undefined && discPct > 0)
        ? Math.max(0, Math.round(((sRate - (item.base_unit_rate || sRate)) * q) * 100) / 100)
        : 0;
      totalCartQty += q;
      totalItemDiscAmt += lineDiscAmt;

      let discOptionsHtml = `<option value="0" ${discPct === 0 ? 'selected' : ''}>0%</option>`;
      for (let d = 1; d <= item.max_discount; d++) {
        discOptionsHtml += `<option value="${d}" ${discPct === d ? 'selected' : ''}>${d}%</option>`;
      }

      return `
        <tr>
          <td class="col-item-wrap" style="max-width:300px;width:280px;">
            <div style="display:flex;align-items:flex-start;gap:7px;">
              <span style="font-size:11px;font-weight:700;color:var(--text3);padding-top:2px;flex-shrink:0;">${idx + 1}.</span>
              <div style="min-width:0;flex:1;">
                <div style="font-weight:600;color:var(--text1);margin-bottom:2px;word-break:break-word;overflow-wrap:anywhere;line-height:1.35;" title="${esc(item.name)}${item.model ? ' [' + esc(item.model) + ']' : ''}">
                  <span>${esc(item.name)}</span>
                  ${item.model ? `<span class="col-brand-model-wrap" style="font-size:11px;color:var(--primary);font-weight:700;margin-top:2px;max-width:265px;">[${esc(item.model)}]</span>` : ''}
                </div>
                <div style="font-size:10.5px;color:var(--text3);">HSN: ${esc(item.hsn_code || '—')}</div>
              </div>
            </div>
          </td>
          <td style="text-align:center;">
            <div style="display:inline-flex;align-items:center;gap:3px;background:var(--bg-secondary);padding:3px;border-radius:6px;border:1px solid var(--border);">
              <button type="button" class="btn btn-sm btn-outline-danger decreaseCartQty" data-idx="${idx}" style="padding:2px 8px;font-size:13px;font-weight:800;line-height:1;border-radius:4px;" title="Decrease quantity">-</button>
              <input type="number" min="1" class="form-input cart-qty-input" data-idx="${idx}" value="${item.quantity}" style="width:44px;text-align:center;padding:2px 4px;font-weight:700;font-size:13px;border:1px solid var(--border);border-radius:4px;">
              <button type="button" class="btn btn-sm btn-outline-success increaseCartQty" data-idx="${idx}" style="padding:2px 8px;font-size:13px;font-weight:800;line-height:1;border-radius:4px;" title="Increase quantity">+</button>
            </div>
          </td>
          <td style="text-align:right;">
            <div style="display:inline-flex;align-items:center;justify-content:flex-end;gap:2px;">
              <span style="font-size:11px;color:var(--text3);font-weight:700;">₹</span>
              <input type="number" step="0.01" min="0" class="form-input cart-item-rate-input" data-idx="${idx}" value="${parseFloat(item.rate || 0).toFixed(2)}" title="Edit individual Rate Excl. Tax (Press Enter or Tab to apply)" placeholder="0.00" style="width:84px;text-align:right;font-weight:700;font-size:12px;padding:3px 5px;height:28px;border-radius:4px;border:1px solid ${item.custom_rate !== undefined ? 'var(--primary, #3b82f6)' : 'var(--border)'};background:${item.custom_rate !== undefined ? '#eff6ff' : 'var(--bg-primary)'};">
            </div>
            ${(discPct > 0 || Math.abs(item.rate - sRate) > 0.01) ? `<div style="font-size:9.5px;color:var(--text3);text-decoration:line-through;margin-top:2px;">Orig: ${formatCurrency(sRate)}</div>` : ''}
          </td>
          <td style="text-align:center;">
            <div style="display:inline-flex;align-items:center;gap:4px;justify-content:center;">
              <select class="form-select cart-item-discount-sel" data-idx="${idx}" style="font-size:12px;font-weight:700;padding:3px 6px;width:68px;border-radius:5px;border:1px solid ${discPct > 0 ? '#10b981' : 'var(--border)'};color:${discPct > 0 ? '#047857' : 'inherit'};">
                ${discOptionsHtml}
              </select>
              ${lineDiscAmt > 0 ? `<span style="font-size:11px;font-weight:700;color:var(--warning);white-space:nowrap;">-${formatCurrency(lineDiscAmt)}</span>` : ''}
            </div>
            ${item.max_discount < 20 ? `<span style="font-size:9.5px;color:#d97706;font-weight:700;display:block;margin-top:2px;" title="Discounts higher than ${item.max_discount}% are blocked to protect purchase cost">Max ${item.max_discount}% safe</span>` : ''}
          </td>
          <td style="text-align:right;">
            <div style="font-weight:700;font-size:12px;color:var(--text1);">${formatCurrency(item.gst_amount || 0)}</div>
            <div style="font-size:10px;color:var(--text3);font-weight:600;">GST @ ${gRate}%</div>
          </td>
          <td style="text-align:right;">
            <div style="display:inline-flex;align-items:center;justify-content:flex-end;gap:2px;">
              <span style="font-size:11px;color:var(--success);font-weight:700;">₹</span>
              <input type="number" step="0.01" min="0" class="form-input cart-item-total-input" data-idx="${idx}" value="${parseFloat(item.total || 0).toFixed(2)}" title="Edit individual Line Total (similar to Grand Total - Press Enter or Tab to apply)" placeholder="0.00" style="width:90px;text-align:right;font-weight:700;font-size:12.5px;padding:3px 5px;height:28px;border-radius:4px;color:var(--success);border:1px solid ${item.custom_total !== undefined ? 'var(--success)' : 'var(--border)'};background:${item.custom_total !== undefined ? '#f0fdf4' : 'var(--bg-primary)'};">
            </div>
          </td>
          <td style="text-align:center;"><button type="button" class="btn btn-sm btn-danger removeCartItem" data-idx="${idx}" style="padding:2px 7px;font-size:14px;line-height:1;border-radius:4px;" title="Remove item">&times;</button></td>
        </tr>
      `;
    }).join("");

    if (tfoot) {
      tfoot.style.display = "table-footer-group";
      tfoot.innerHTML = `
        <tr>
          <td style="color:var(--text2);">Total (${cart.length} row${cart.length === 1 ? '' : 's'})</td>
          <td style="text-align:center;color:var(--primary);">${totalCartQty} Qty</td>
          <td style="text-align:right;color:var(--text3);">Taxable: ${formatCurrency(finalTaxable)}</td>
          <td style="text-align:center;color:var(--warning);">${totalItemDiscAmt > 0 ? '-' + formatCurrency(totalItemDiscAmt) : '₹0.00'}</td>
          <td style="text-align:right;color:var(--primary);">${formatCurrency(finalGst)}</td>
          <td style="text-align:right;color:var(--success);font-size:13.5px;">${formatCurrency(finalGrand)}</td>
          <td></td>
        </tr>
      `;
    }

    document.getElementById("posTaxableText").textContent = formatCurrency(finalTaxable);
    if (document.getElementById("posDiscountAppliedText")) {
      document.getElementById("posDiscountAppliedText").textContent = `-` + formatCurrency(totalDiscount);
    }

    // Check distinct GST rates in cart
    const distinctGstRates = [...new Set(cart.map(item => Math.round(parseFloat(item.gst_rate || 18))))];
    const isSingleGstRate = distinctGstRates.length === 1;
    const singleGstRate = isSingleGstRate ? distinctGstRates[0] : null;

    // Group GST amounts by rate slab for detailed breakdown
    const slabBreakdown = {};
    cart.forEach(item => {
      const gRate = Math.round(parseFloat(item.gst_rate || 18));
      const lineTaxable = parseFloat(item.taxable_value !== undefined ? item.taxable_value : (item.rate * item.quantity));
      const lineTax = parseFloat(item.gst_amount !== undefined ? item.gst_amount : ((lineTaxable * gRate) / 100));
      if (!slabBreakdown[gRate]) slabBreakdown[gRate] = { taxable: 0, gst: 0 };
      slabBreakdown[gRate].taxable += lineTaxable;
      slabBreakdown[gRate].gst += lineTax;
    });

    if (gstArea) {
      if (isSameState) {
        const halfGst = Math.round((finalGst / 2) * 100) / 100;
        const cgstLabel = singleGstRate !== null ? `CGST (State Tax ${singleGstRate / 2}%):` : `CGST (State Tax):`;
        const sgstLabel = singleGstRate !== null ? `SGST (Central Tax ${singleGstRate / 2}%):` : `SGST (Central Tax):`;
        const totalGstLabel = singleGstRate !== null ? `Total GST (${singleGstRate}%):` : `Total GST:`;

        let slabsHtml = "";
        if (!isSingleGstRate && Object.keys(slabBreakdown).length > 1) {
          const badgeItems = Object.keys(slabBreakdown).map(r => {
            const slabTax = slabBreakdown[r].gst;
            return `<span style="font-size:11px;background:var(--bg-primary);border:1px solid var(--border);padding:2px 6px;border-radius:4px;font-weight:600;color:var(--primary-light);">GST ${r}%: ${formatCurrency(slabTax)}</span>`;
          }).join(" ");
          slabsHtml = `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;margin-top:2px;">${badgeItems}</div>`;
        }

        gstArea.innerHTML = `
          ${slabsHtml}
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:12px;color:var(--text2);">
            <span>${cgstLabel}</span>
            <span style="font-weight:600;color:var(--primary-light);">${formatCurrency(halfGst)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:12px;color:var(--text2);">
            <span>${sgstLabel}</span>
            <span style="font-weight:600;color:var(--primary-light);">${formatCurrency(halfGst)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:13px;font-weight:700;">
            <span>${totalGstLabel}</span>
            <span>${formatCurrency(finalGst)}</span>
          </div>
        `;
      } else {
        const igstLabel = singleGstRate !== null ? `IGST (Integrated Tax ${singleGstRate}%):` : `IGST (Integrated Tax):`;
        const totalGstLabel = singleGstRate !== null ? `Total GST (${singleGstRate}%):` : `Total GST:`;

        let slabsHtml = "";
        if (!isSingleGstRate && Object.keys(slabBreakdown).length > 1) {
          const badgeItems = Object.keys(slabBreakdown).map(r => {
            const slabTax = slabBreakdown[r].gst;
            return `<span style="font-size:11px;background:var(--bg-primary);border:1px solid var(--border);padding:2px 6px;border-radius:4px;font-weight:600;color:var(--warning);">GST ${r}%: ${formatCurrency(slabTax)}</span>`;
          }).join(" ");
          slabsHtml = `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;margin-top:2px;">${badgeItems}</div>`;
        }

        gstArea.innerHTML = `
          ${slabsHtml}
          <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:13px;font-weight:700;color:var(--warning);">
            <span>${igstLabel}</span>
            <span>${formatCurrency(finalGst)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:13px;font-weight:700;">
            <span>${totalGstLabel}</span>
            <span>${formatCurrency(finalGst)}</span>
          </div>
        `;
      }
    }

    // Minimum Cost Validation & Submit Control
    const noticeEl = document.getElementById("posMinCostNotice");
    const submitBtn = document.getElementById("posSubmitBtn");
    const curPayModeVal = document.getElementById("posPayMode")?.value || "cash";
    const isWarrantyModeActive = Boolean(activeWarrantyClaim || curPayModeVal === "warranty_replacement");
    const isLoss = !isWarrantyModeActive && finalGrand > 0 && (finalGrand < (totalMinCost - 0.01));

    const currentUserObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
    const isSuperAdminUser = Boolean(currentUserObj && (currentUserObj.role === "superadmin" || currentUserObj.username === "superadmin"));

    const partyTypeVal = document.getElementById("posPartyType")?.value;
    const isCounterParty = partyTypeVal === "counter";

    if (isLoss) {
      if (isSuperAdminUser) {
        if (noticeEl) {
          noticeEl.style.display = "block";
          noticeEl.style.background = "#fffbe6";
          noticeEl.style.color = "#b45309";
          noticeEl.style.border = "1px solid #fef3c7";
          noticeEl.innerHTML = `👑 <strong>SUPERADMIN OVERRIDE AUTHORIZED:</strong> Billing Amount (${formatCurrency(finalGrand)}) is LESS than Minimum Cost Price (${formatCurrency(totalMinCost)}: Purchase Rate Incl. Tax + Transport Expenses). As Superadmin, you are authorized to override and sell at a loss (damaged / clearance stock).`;
        }
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.style.opacity = "1";
          submitBtn.style.cursor = "pointer";
          submitBtn.style.background = "linear-gradient(135deg, #d97706, #b45309)";
          submitBtn.style.color = "#ffffff";
          submitBtn.innerHTML = getPosSubmitButtonLabel(true);
        }
      } else {
        if (noticeEl) {
          noticeEl.style.display = "block";
          noticeEl.style.background = "#fef2f2";
          noticeEl.style.color = "#dc2626";
          noticeEl.style.border = "1px solid #fca5a5";
          noticeEl.innerHTML = `⚠️ <strong>LOSS ALERT:</strong> Selling Amount (${formatCurrency(finalGrand)}) is LESS than Minimum Cost Price (${formatCurrency(totalMinCost)}: Purchase Rate Incl. Tax + Transport Expenses). Sale is <strong>BLOCKED</strong> to prevent company loss! (Only Superadmin can override)`;
        }
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.style.opacity = "0.6";
          submitBtn.style.cursor = "not-allowed";
          submitBtn.style.background = "";
          submitBtn.style.color = "";
          submitBtn.innerHTML = `🚫 Billing Amount Below Minimum Cost (Sale Blocked)`;
        }
      }
    } else {
      if (noticeEl) {
        if (isWarrantyModeActive && cart.length > 0) {
          noticeEl.style.display = "block";
          noticeEl.style.background = "#eef2ff";
          noticeEl.style.color = "#3730a3";
          noticeEl.style.border = "1px solid #c7d2fe";
          noticeEl.innerHTML = `🔄 <strong>Warranty Replacement Mode:</strong> Bill at ₹0.00 (Free Swap) OR enter customer upgrade difference amount (${formatCurrency(finalGrand)}). Minimum cost lock waived for Warranty Replacement.`;
        } else if (grandInp && grandInp.dataset.userOverridden === "true" && Math.abs(finalGrand - standardGrand) > 0.01) {
          noticeEl.style.display = "block";
          noticeEl.style.background = "#f0fdf4";
          noticeEl.style.color = "#166534";
          noticeEl.style.border = "1px solid #bbf7d0";
          noticeEl.innerHTML = `✅ <strong>Custom Billing Total:</strong> ${formatCurrency(finalGrand)} (Meets/exceeds Min Cost ${formatCurrency(totalMinCost)}). GST & Taxable auto-adjusted!`;
        } else {
          noticeEl.style.display = "none";
        }
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
        submitBtn.style.cursor = "pointer";
        submitBtn.style.background = "";
        submitBtn.style.color = "";
        submitBtn.innerHTML = getPosSubmitButtonLabel(false);
      }
    }

    const settlementSel = document.getElementById("posSettlementType");
    const paidInput = document.getElementById("posPaidAmtInput");
    const helpTxt = document.getElementById("posPaidAmtHelp");

    if (isSplitPayActive) {
      updateSplitUI(finalGrand);
      if (bottomBalEl) {
        const splitPaid = Math.round((splitRowsData || []).reduce((s, r) => s + (parseFloat(r.amount || 0) || 0), 0) * 100) / 100;
        const splitBal = Math.max(0, Math.round((finalGrand - splitPaid) * 100) / 100);
        bottomBalEl.innerHTML = `<span>Received: <strong style="color:var(--success);">${formatCurrency(splitPaid)}</strong></span><span>Balance: <strong style="color:${splitBal > 0.01 ? 'var(--danger)' : 'var(--success)'};">${formatCurrency(splitBal)}</strong></span>`;
      }
    } else if (settlementSel && paidInput) {
      if (settlementSel.value === "full") {
        paidInput.value = finalGrand.toFixed(2);
        settlementSel.style.borderColor = "var(--primary)";
        settlementSel.style.color = "var(--primary)";
        if (helpTxt) helpTxt.innerHTML = `<span style="color:var(--success); font-weight:700;">✅ Full Payment: ${formatCurrency(finalGrand)} paid in full. Pending Balance: ₹0.00</span>`;
        if (bottomBalEl) {
          bottomBalEl.innerHTML = `<span>Received: <strong style="color:var(--success);">${formatCurrency(finalGrand)}</strong></span><span>Balance: <strong style="color:var(--success);">₹0.00 Paid ✓</strong></span>`;
        }
      } else {
        const userPaid = parseFloat(paidInput.value || 0);
        const pending = Math.max(0, finalGrand - userPaid);
        settlementSel.style.borderColor = "#f59e0b";
        settlementSel.style.color = "#d97706";
        if (helpTxt) {
          if (pending > 0.01) {
            helpTxt.innerHTML = `<span style="color:var(--warning); font-weight:700;">⏳ Part Payment: ${formatCurrency(userPaid)} paid now. <span style="color:var(--danger); font-weight:800;">Remaining Pending Balance: ${formatCurrency(pending)}</span></span>`;
          } else {
            helpTxt.innerHTML = `<span style="color:var(--success); font-weight:700;">✅ Fully Paid: ${formatCurrency(userPaid)}</span>`;
          }
        }
        if (bottomBalEl) {
          bottomBalEl.innerHTML = `<span>Received: <strong style="color:var(--primary);">${formatCurrency(userPaid)}</strong></span><span>Balance: <strong style="color:${pending > 0.01 ? 'var(--danger)' : 'var(--success)'};">${pending > 0.01 ? formatCurrency(pending) : '₹0.00 Paid ✓'}</strong></span>`;
        }
      }
    }

    document.querySelectorAll(".cart-item-serial-input").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const itemIdx = parseInt(e.target.dataset.idx);
        if (cart[itemIdx]) {
          cart[itemIdx].serial_number = e.target.value.trim();
        }
      });
    });

    document.querySelectorAll(".increaseCartQty").forEach(btn => {
      btn.addEventListener("click", () => {
        const itemIdx = parseInt(btn.dataset.idx, 10);
        const item = cart[itemIdx];
        if (!item) return;

        if (item.custom_total !== undefined) {
          item.custom_rate = item.base_unit_rate;
          delete item.custom_total;
        }

        if (item.product_id) {
          const prod = (productsList || []).find(p => p.id == item.product_id);
          if (prod) {
            const stock = parseInt(prod.current_stock, 10) || 0;
            const currentInCart = cart.filter(c => c.product_id == item.product_id).reduce((sum, it) => sum + (parseInt(it.quantity, 10) || 0), 0);
            if (currentInCart + 1 > stock) {
              return showToast(`Stock limit reached! Only ${stock} unit(s) available for "${item.name}".`, "error");
            }
          }
        }
        item.quantity += 1;
        updateCartUI();
      });
    });

    document.querySelectorAll(".decreaseCartQty").forEach(btn => {
      btn.addEventListener("click", () => {
        const itemIdx = parseInt(btn.dataset.idx, 10);
        const item = cart[itemIdx];
        if (!item) return;

        if (item.custom_total !== undefined) {
          item.custom_rate = item.base_unit_rate;
          delete item.custom_total;
        }

        if (item.quantity > 1) {
          item.quantity -= 1;
        } else {
          cart.splice(itemIdx, 1);
        }
        updateCartUI();
      });
    });

    document.querySelectorAll(".cart-qty-input").forEach(inp => {
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
        }
      });
      inp.addEventListener("change", (e) => {
        const itemIdx = parseInt(e.target.dataset.idx, 10);
        const item = cart[itemIdx];
        if (!item) return;

        if (item.custom_total !== undefined) {
          item.custom_rate = item.base_unit_rate;
          delete item.custom_total;
        }

        let newQty = parseInt(e.target.value, 10);
        if (isNaN(newQty) || newQty < 1) newQty = 1;

        if (item.product_id) {
          const prod = (productsList || []).find(p => p.id == item.product_id);
          if (prod) {
            const stock = parseInt(prod.current_stock, 10) || 0;
            const otherCartQty = cart.filter((c, i) => i !== itemIdx && c.product_id == item.product_id).reduce((s, it) => s + (parseInt(it.quantity, 10) || 0), 0);
            if (otherCartQty + newQty > stock) {
              e.target.value = item.quantity;
              return showToast(`Stock limit reached! Only ${stock} unit(s) available for "${item.name}".`, "error");
            }
          }
        }
        item.quantity = newQty;
        updateCartUI();
      });
    });

    document.querySelectorAll(".cart-item-discount-sel").forEach(sel => {
      sel.addEventListener("change", (e) => {
        const itemIdx = parseInt(e.target.dataset.idx, 10);
        const item = cart[itemIdx];
        if (!item) return;
        delete item.custom_rate;
        delete item.custom_total;
        item.discount_percent = parseInt(e.target.value, 10) || 0;
        updateCartUI();
      });
    });

    // EDITABLE INDIVIDUAL PRODUCT PRICE (RATE EXCL. TAX)
    document.querySelectorAll(".cart-item-rate-input").forEach(inp => {
      inp.addEventListener("focus", (e) => e.target.select());
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
        }
      });
      inp.addEventListener("change", (e) => {
        const itemIdx = parseInt(e.target.dataset.idx, 10);
        const item = cart[itemIdx];
        if (!item) return;
        const val = parseFloat(e.target.value);
        if (!isNaN(val) && val >= 0) {
          item.custom_rate = val;
          delete item.custom_total;
          item.discount_percent = 0;
          const grandInp = document.getElementById("posGrandTotalInput");
          if (grandInp) grandInp.dataset.userOverridden = "false";
          updateCartUI();
        } else {
          e.target.value = (item.rate || 0).toFixed(2);
        }
      });
    });

    // EDITABLE INDIVIDUAL PRODUCT TOTAL (INCL. TAX - SIMILAR TO GRAND TOTAL)
    document.querySelectorAll(".cart-item-total-input").forEach(inp => {
      inp.addEventListener("focus", (e) => e.target.select());
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
        }
      });
      inp.addEventListener("change", (e) => {
        const itemIdx = parseInt(e.target.dataset.idx, 10);
        const item = cart[itemIdx];
        if (!item) return;
        const val = parseFloat(e.target.value);
        if (!isNaN(val) && val >= 0) {
          item.custom_total = val;
          delete item.custom_rate;
          item.discount_percent = 0;
          const grandInp = document.getElementById("posGrandTotalInput");
          if (grandInp) grandInp.dataset.userOverridden = "false";
          updateCartUI();
        } else {
          e.target.value = (item.total || 0).toFixed(2);
        }
      });
    });

    document.querySelectorAll(".removeCartItem").forEach(btn => {
      btn.addEventListener("click", () => {
        cart.splice(parseInt(btn.dataset.idx), 1);
        updateCartUI();
      });
    });
  }

  function activateSplitMode(activate) {
    isSplitPayActive = !!activate;
    const splitSection = document.getElementById("posSplitPaymentsSection");
    const singleSection = document.getElementById("posSinglePayFields");
    const toggleBtn = document.getElementById("posToggleSplitBtn");
    const payModeSel = document.getElementById("posPayMode");
    const paySubContainer = document.getElementById("dynamicPaySubFields");

    const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);

    if (isSplitPayActive) {
      if (splitSection) splitSection.style.display = "block";
      if (singleSection) singleSection.style.display = "none";
      if (toggleBtn) {
        toggleBtn.innerHTML = "⚡ Split Active ✕";
        toggleBtn.style.background = "#7c3aed";
        toggleBtn.style.color = "#ffffff";
        toggleBtn.style.borderColor = "#6d28d9";
      }
      if (payModeSel && payModeSel.value !== "split") {
        payModeSel.value = "split";
      }
      if (paySubContainer) {
        paySubContainer.style.display = "none";
        paySubContainer.innerHTML = "";
      }
      syncPosTermsForPaymentMode(false);

      const autoBalChk = document.getElementById("posSplitAutoBalanceToggle");
      const isAutoBalEnabled = Boolean(autoBalChk && autoBalChk.checked);

      // Keep split row amounts manual (0) by default when Auto-balance is OFF
      const hasNonZero = (splitRowsData || []).some(r => r.amount > 0);
      if (!hasNonZero) {
        if (isAutoBalEnabled && grandVal > 0) {
          const currentPaid = parseFloat(document.getElementById("posPaidAmtInput")?.value || 0);
          if (currentPaid > 0 && currentPaid < grandVal - 0.01) {
            splitRowsData = [
              { mode: "cash", amount: currentPaid, ref: "" },
              { mode: "upi", amount: Math.max(0, Math.round((grandVal - currentPaid) * 100) / 100), ref: "" }
            ];
          } else {
            splitRowsData = [
              { mode: "cash", amount: Math.round(grandVal * 100) / 100, ref: "" },
              { mode: "upi", amount: 0, ref: "" }
            ];
          }
        } else {
          splitRowsData = [
            { mode: "cash", amount: 0, ref: "" },
            { mode: "upi", amount: 0, ref: "" }
          ];
        }
      }

      renderSplitRows();
      updateSplitUI(grandVal);
    } else {
      if (splitSection) splitSection.style.display = "none";
      if (singleSection) singleSection.style.display = "block";
      const autoBalChk = document.getElementById("posSplitAutoBalanceToggle");
      if (autoBalChk) autoBalChk.checked = false;
      if (toggleBtn) {
        toggleBtn.innerHTML = "⚡ Split / Multi-Mode";
        toggleBtn.style.background = "#ede9fe";
        toggleBtn.style.color = "#6d28d9";
        toggleBtn.style.borderColor = "#a78bfa";
      }
      if (payModeSel && payModeSel.value === "split") {
        payModeSel.value = "cash";
        const cashContainer = document.getElementById("cashDenominationsContainer");
        if (cashContainer) cashContainer.style.display = "block";
      }
      syncPosTermsForPaymentMode(false);
      updateCartUI();
    }
  }

  function renderSplitRows() {
    const listEl = document.getElementById("posSplitRowsList");
    if (!listEl) return;

    listEl.innerHTML = splitRowsData.map((r, idx) => `
      <div class="pos-split-row" data-idx="${idx}" style="display:flex;align-items:center;gap:6px;background:var(--bg-secondary);padding:6px 8px;border-radius:6px;border:1px solid var(--border);flex-wrap:wrap;">
        <select class="form-select split-mode-sel" data-idx="${idx}" style="width:125px;font-weight:700;font-size:12px;height:34px;padding:4px 6px;">
          <option value="cash" ${r.mode === 'cash' ? 'selected' : ''}>💵 Cash</option>
          <option value="upi" ${r.mode === 'upi' ? 'selected' : ''}>📱 UPI</option>
          <option value="bank" ${r.mode === 'bank' ? 'selected' : ''}>🏦 Bank</option>
          <option value="card" ${r.mode === 'card' ? 'selected' : ''}>💳 Card</option>
          <option value="cheque" ${r.mode === 'cheque' ? 'selected' : ''}>📝 Cheque</option>
        </select>

        <div style="position:relative;display:flex;align-items:center;width:138px;">
          <span style="position:absolute;left:8px;font-weight:700;color:var(--text3);font-size:12px;pointer-events:none;">₹</span>
          <input type="number" step="0.01" min="0" class="form-input split-amt-inp" data-idx="${idx}" data-mode="${r.mode}" value="${r.amount > 0 ? r.amount : ''}" placeholder="0.00" style="padding-left:20px;padding-right:44px;height:34px;font-weight:800;font-size:13px;color:var(--primary);width:100%;box-sizing:border-box;">
          <button type="button" class="btn btn-xs split-rest-btn" data-idx="${idx}" style="position:absolute;right:3px;height:24px;padding:1px 6px;font-size:10px;font-weight:800;background:#ede9fe;color:#6d28d9;border:1px solid #c4b5fd;border-radius:4px;cursor:pointer;" title="Fill remaining balance to this row">Rest</button>
        </div>

        <input type="text" class="form-input split-ref-inp" data-idx="${idx}" value="${esc(r.ref || '')}" placeholder="${r.mode === 'upi' ? 'UTR / Txn Ref #' : (r.mode === 'bank' ? 'NEFT / RTGS / Ref #' : (r.mode === 'cheque' ? 'Cheque / DD #' : 'Ref / Remarks (Optional)'))}" style="flex:1;min-width:120px;height:34px;font-size:11.5px;box-sizing:border-box;">

        ${splitRowsData.length > 1 ? `
          <button type="button" class="btn btn-xs btn-outline split-del-btn" data-idx="${idx}" style="color:#ef4444;border-color:#fca5a5;height:34px;padding:4px 8px;cursor:pointer;" title="Remove Mode">🗑️</button>
        ` : ''}
      </div>
    `).join("");

    listEl.querySelectorAll(".split-mode-sel").forEach(sel => {
      sel.addEventListener("change", (e) => {
        const i = parseInt(e.target.dataset.idx);
        if (splitRowsData[i]) {
          splitRowsData[i].mode = e.target.value;
          renderSplitRows();
          updateSplitUI();
        }
      });
    });

    listEl.querySelectorAll(".split-amt-inp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const i = parseInt(e.target.dataset.idx);
        if (!splitRowsData[i]) return;
        const val = parseFloat(e.target.value) || 0;
        splitRowsData[i].amount = val;

        const autoBalToggle = document.getElementById("posSplitAutoBalanceToggle");
        const isAutoBal = Boolean(autoBalToggle && autoBalToggle.checked);

        if (isAutoBal && splitRowsData.length === 2) {
          const otherIdx = (i === 0 ? 1 : 0);
          const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
          const rem = Math.max(0, Math.round((grandVal - val) * 100) / 100);
          splitRowsData[otherIdx].amount = rem;

          const otherInp = listEl.querySelector(`.split-amt-inp[data-idx="${otherIdx}"]`);
          if (otherInp) {
            otherInp.value = rem > 0 ? rem : '';
          }
        }

        updateSplitUI();
      });
    });

    listEl.querySelectorAll(".split-rest-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = parseInt(btn.dataset.idx);
        fillRestForRowIndex(i);
      });
    });

    listEl.querySelectorAll(".split-ref-inp").forEach(inp => {
      inp.addEventListener("input", (e) => {
        const i = parseInt(e.target.dataset.idx);
        if (splitRowsData[i]) {
          splitRowsData[i].ref = e.target.value;
        }
      });
    });

    listEl.querySelectorAll(".split-del-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = parseInt(btn.dataset.idx);
        if (splitRowsData[i]) {
          splitRowsData.splice(i, 1);
          const autoBalToggle = document.getElementById("posSplitAutoBalanceToggle");
          const isAutoBal = Boolean(autoBalToggle && autoBalToggle.checked);
          const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
          if (isAutoBal && splitRowsData.length === 1) {
            splitRowsData[0].amount = grandVal;
          }
          renderSplitRows();
          updateSplitUI(grandVal);
        }
      });
    });
  }

  function updateSplitUI(forcedGrand = null) {
    const grandInp = document.getElementById("posGrandTotalInput");
    const enteredGrand = (forcedGrand !== null)
      ? forcedGrand
      : ((grandInp && parseFloat(grandInp.value || 0) > 0) ? parseFloat(grandInp.value) : 0);

    const totalSplit = Math.round(splitRowsData.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0) * 100) / 100;
    const remaining = Math.max(0, Math.round((enteredGrand - totalSplit) * 100) / 100);
    const diff = Math.round((totalSplit - enteredGrand) * 100) / 100;

    const paidInp = document.getElementById("posPaidAmtInput");
    if (paidInp) paidInp.value = totalSplit.toFixed(2);

    const posSettlementSel = document.getElementById("posSettlementType");
    const totalTxt = document.getElementById("posSplitTotalPaidText");
    const remStatus = document.getElementById("posSplitRemainingStatus");
    const helpTxt = document.getElementById("posPaidAmtHelp");

    if (totalTxt) totalTxt.textContent = formatCurrency(totalSplit);

    if (remStatus) {
      if (Math.abs(diff) <= 0.01 && enteredGrand > 0) {
        remStatus.innerHTML = `<span style="color:#15803d;font-weight:800;">✅ FULLY SETTLED (100% Paid)</span>`;
        if (posSettlementSel) posSettlementSel.value = "full";
        if (helpTxt) helpTxt.innerHTML = `<span style="color:var(--success); font-weight:700;">✅ Split Payments: ${formatCurrency(totalSplit)} paid across ${splitRowsData.filter(r => r.amount > 0).length} mode(s). Pending Balance: ₹0.00</span>`;
      } else if (totalSplit < enteredGrand - 0.01) {
        remStatus.innerHTML = `<span style="color:#b45309;font-weight:800;">⏳ PART PAYMENT (Remaining: ${formatCurrency(remaining)})</span>`;
        if (posSettlementSel) posSettlementSel.value = "part";
        if (helpTxt) helpTxt.innerHTML = `<span style="color:var(--warning); font-weight:700;">⏳ Part Payment: ${formatCurrency(totalSplit)} paid now across ${splitRowsData.filter(r => r.amount > 0).length} mode(s). <span style="color:var(--danger); font-weight:800;">Remaining Pending: ${formatCurrency(remaining)}</span></span>`;
      } else if (totalSplit > enteredGrand + 0.01) {
        remStatus.innerHTML = `<span style="color:#dc2626;font-weight:800;">⚠️ Exceeds Grand Total by ${formatCurrency(diff)}</span>`;
        if (posSettlementSel) posSettlementSel.value = "full";
        if (helpTxt) helpTxt.innerHTML = `<span style="color:var(--danger); font-weight:700;">⚠️ Split payments (${formatCurrency(totalSplit)}) exceed Grand Total (${formatCurrency(enteredGrand)}) by ${formatCurrency(diff)}!</span>`;
      } else {
        remStatus.innerHTML = `<span style="color:var(--text3);">Remaining: ${formatCurrency(remaining)}</span>`;
      }
    }

    // Show cash denomination container if any row is Cash and split mode is active
    const hasCash = splitRowsData.some(r => r.mode === 'cash');
    const cashContainer = document.getElementById("cashDenominationsContainer");
    if (cashContainer) {
      cashContainer.style.display = hasCash ? "block" : "none";
    }
  }

  function fillRestForMode(targetMode) {
    const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
    let targetRow = splitRowsData.find(r => r.mode === targetMode);
    if (targetRow) {
      const otherTotal = splitRowsData
        .filter(r => r !== targetRow)
        .reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
      targetRow.amount = Math.max(0, Math.round((grandVal - otherTotal) * 100) / 100);
    } else {
      const otherTotal = splitRowsData.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
      const rem = Math.max(0, Math.round((grandVal - otherTotal) * 100) / 100);
      splitRowsData.push({ mode: targetMode, amount: rem, ref: '' });
    }
    renderSplitRows();
    updateSplitUI(grandVal);
  }

  function fillRestForRowIndex(targetIdx) {
    const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
    const targetRow = splitRowsData[targetIdx];
    if (!targetRow) return;
    const otherTotal = splitRowsData
      .filter((r, idx) => idx !== targetIdx)
      .reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    targetRow.amount = Math.max(0, Math.round((grandVal - otherTotal) * 100) / 100);
    renderSplitRows();
    updateSplitUI(grandVal);
  }

  document.getElementById("posFillRemainingCash")?.addEventListener("click", () => fillRestForMode('cash'));
  document.getElementById("posFillRemainingUpi")?.addEventListener("click", () => fillRestForMode('upi'));
  document.getElementById("posFillRemainingBank")?.addEventListener("click", () => fillRestForMode('bank'));
  document.getElementById("posFillRemainingCard")?.addEventListener("click", () => fillRestForMode('card'));

  document.getElementById("posSplit5050Btn")?.addEventListener("click", () => {
    const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
    if (splitRowsData.length < 2) {
      splitRowsData = [
        { mode: 'cash', amount: 0, ref: '' },
        { mode: 'upi', amount: 0, ref: '' }
      ];
    }
    const half = Math.round((grandVal / 2) * 100) / 100;
    splitRowsData[0].amount = half;
    splitRowsData[1].amount = Math.round((grandVal - half) * 100) / 100;
    for (let k = 2; k < splitRowsData.length; k++) {
      splitRowsData[k].amount = 0;
    }
    renderSplitRows();
    updateSplitUI(grandVal);
  });

  document.getElementById("posSplitAutoBalanceToggle")?.addEventListener("change", (e) => {
    if (e.target.checked && splitRowsData.length === 2) {
      const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
      const rem = Math.max(0, Math.round((grandVal - (parseFloat(splitRowsData[0].amount) || 0)) * 100) / 100);
      splitRowsData[1].amount = rem;
      renderSplitRows();
      updateSplitUI(grandVal);
    }
  });

  document.getElementById("posAddSplitRowBtn")?.addEventListener("click", () => {
    const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);
    const curTotal = splitRowsData.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    const rem = Math.max(0, Math.round((grandVal - curTotal) * 100) / 100);
    const usedModes = splitRowsData.map(r => r.mode);
    let nextMode = 'upi';
    if (!usedModes.includes('cash')) nextMode = 'cash';
    else if (!usedModes.includes('upi')) nextMode = 'upi';
    else if (!usedModes.includes('bank')) nextMode = 'bank';
    else if (!usedModes.includes('card')) nextMode = 'card';
    else nextMode = 'cheque';

    const isAutoBal = Boolean(document.getElementById("posSplitAutoBalanceToggle")?.checked);
    splitRowsData.push({ mode: nextMode, amount: isAutoBal ? rem : 0, ref: '' });
    renderSplitRows();
    updateSplitUI(grandVal);

    // Focus on new input
    const inputs = document.querySelectorAll(".split-amt-inp");
    if (inputs.length > 0) {
      const lastInp = inputs[inputs.length - 1];
      lastInp.focus();
      lastInp.select();
    }
  });

  document.getElementById("posToggleSplitBtn")?.addEventListener("click", () => {
    activateSplitMode(!isSplitPayActive);
  });

  function calcDenominationsTotal() {
    const n2000 = (parseInt(document.getElementById("note2000")?.value) || 0) * 2000;
    const n500 = (parseInt(document.getElementById("note500")?.value) || 0) * 500;
    const n200 = (parseInt(document.getElementById("note200")?.value) || 0) * 200;
    const n100 = (parseInt(document.getElementById("note100")?.value) || 0) * 100;
    const n50 = (parseInt(document.getElementById("note50")?.value) || 0) * 50;
    const n20 = (parseInt(document.getElementById("note20")?.value) || 0) * 20;
    const n10 = (parseInt(document.getElementById("note10")?.value) || 0) * 10;

    const totalNotesAmt = n2000 + n500 + n200 + n100 + n50 + n20 + n10;
    const sumTxt = document.getElementById("notesCalcSumText");
    if (sumTxt) sumTxt.textContent = `Total: ₹${totalNotesAmt.toLocaleString('en-IN')}`;

    if (totalNotesAmt > 0) {
      if (isSplitPayActive) {
        let cashRow = splitRowsData.find(r => r.mode === 'cash');
        if (!cashRow) {
          cashRow = { mode: 'cash', amount: totalNotesAmt, ref: '' };
          splitRowsData.unshift(cashRow);
        } else {
          cashRow.amount = totalNotesAmt;
        }

        const autoBalToggle = document.getElementById("posSplitAutoBalanceToggle");
        const isAutoBal = Boolean(autoBalToggle && autoBalToggle.checked);
        const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || 0);

        if (isAutoBal && splitRowsData.length === 2) {
          const otherRow = splitRowsData.find(r => r !== cashRow);
          if (otherRow) {
            otherRow.amount = Math.max(0, Math.round((grandVal - totalNotesAmt) * 100) / 100);
          }
        }

        renderSplitRows();
        updateSplitUI(grandVal);
      } else {
        const paidInp = document.getElementById("posPaidAmtInput");
        const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || document.getElementById("posGrandText")?.textContent || "0");

        if (paidInp) paidInp.value = totalNotesAmt.toFixed(2);

        const posSettlementSel = document.getElementById("posSettlementType");
        if (posSettlementSel) {
          if (totalNotesAmt < grandVal - 0.01) {
            posSettlementSel.value = "part";
          } else {
            posSettlementSel.value = "full";
          }
        }
        updateCartUI();
      }
    }
  }

  const posSettlementSel = document.getElementById("posSettlementType");
  const posPaidInp = document.getElementById("posPaidAmtInput");

  if (posSettlementSel && posPaidInp) {
    posSettlementSel.addEventListener("change", () => {
      if (posSettlementSel.value === "full") {
        updateCartUI();
      } else {
        const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || document.getElementById("posGrandText")?.textContent || "0");
        if (parseFloat(posPaidInp.value || 0) === parseFloat(grandVal.toFixed(2))) {
          posPaidInp.value = "0.00";
        }
        posPaidInp.focus();
        posPaidInp.select();
        updateCartUI();
      }
    });

    posPaidInp.addEventListener("input", () => {
      const grandVal = parseFloat(document.getElementById("posGrandTotalInput")?.value || document.getElementById("posGrandText")?.textContent || "0");
      const curPaid = parseFloat(posPaidInp.value || 0);

      if (curPaid < grandVal - 0.01) {
        if (posSettlementSel.value !== "part") posSettlementSel.value = "part";
      } else if (curPaid >= grandVal && grandVal > 0) {
        if (posSettlementSel.value !== "full") posSettlementSel.value = "full";
      }
      updateCartUI();
    });
  }

  document.querySelectorAll(".note-calc-inp").forEach(inp => {
    inp.addEventListener("input", calcDenominationsTotal);
    inp.addEventListener("change", calcDenominationsTotal);
  });

  const posSupplyStateSel = document.getElementById("posSupplyState");
  if (posSupplyStateSel) {
    posSupplyStateSel.addEventListener("change", () => updateCartUI());
  }

  // ── Web Audio API Crisp Scanner Beep ──
  function playPosScanBeep(isSuccess = true) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      if (isSuccess) {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.1);
      } else {
        osc.frequency.setValueAtTime(260, ctx.currentTime);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.16);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.16);
      }
    } catch (e) {
      // Audio autoplay restrictions or not supported, ignore silently
    }
  }

  // Barcode / Serial No Scanner Processing Function
  async function processBarcodeScan(scannedCode) {
    const code = String(scannedCode || '').trim();
    if (!code) return;

    const q = code.toLowerCase();

    // 1. Search productsList locally: Exact matches take top priority
    let matchedProd = (productsList || []).find(p => {
      const sku = String(p.sku || '').toLowerCase().trim();
      const dispSku = String(p.display_sku || '').toLowerCase().trim();
      const serialNo = String(p.serial_no || p.serial_number || '').toLowerCase().trim();
      const barcode = String(p.barcode || '').toLowerCase().trim();
      return (sku && sku === q) || (dispSku && dispSku === q) || (barcode && barcode === q) || (serialNo && serialNo === q);
    });

    // 1b. If no exact match on code/sku, match using smart relevance-ranked search helper
    if (!matchedProd) {
      if (window.ErpProductSearch && typeof window.ErpProductSearch.filterAndSort === "function") {
        matchedProd = window.ErpProductSearch.filterAndSort(productsList || [], q)[0] || null;
      } else {
        matchedProd = (productsList || []).find(p => matchProductSearch(p, q));
      }
    }

    // 2. If not found locally, attempt API lookup searching by sku / serial_no / barcode query
    if (!matchedProd) {
      try {
        const compIdVal = selectedCompanyId || "all";
        const userObjVal = (typeof getUser === "function" ? getUser() : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
        const activeCompIdVal = compIdVal !== "all" ? parseInt(compIdVal) : (userObjVal.company_id || 1);

        const r = await fetch(`${API_BASE}/inventory?action=products&company_id=${activeCompIdVal}&page=1&limit=10&search=${encodeURIComponent(code)}`, { headers: authHeaders() });
        const d = await r.json();
        if (d.success && Array.isArray(d.products) && d.products.length > 0) {
          matchedProd = d.products.find(p => matchProductSearch(p, q)) || d.products[0];

          if (matchedProd && !productsList.some(p => p.id === matchedProd.id)) {
            productsList.push(matchedProd);
            renderProductDropdown("");
          }
        }
      } catch (e) {
        console.warn("Barcode/Serial API search error:", e);
      }
    }

    // Determine the matched serial number string (if available or if scanned code is the serial number)
    const detectedSerialNo = (matchedProd && (matchedProd.serial_no || matchedProd.serial_number))
      ? (matchedProd.serial_no || matchedProd.serial_number)
      : (code.length >= 3 ? code : "");

    // 3. If matched product exists in inventory:
    if (matchedProd) {
      const stock = parseInt(matchedProd.current_stock, 10) || 0;
      const currentInCart = cart.filter(c => c.product_id == matchedProd.id).reduce((sum, item) => sum + (parseInt(item.quantity, 10) || 0), 0);

      if (stock > 0 && currentInCart + 1 > stock) {
        playPosScanBeep(false);
        showToast(`⚠️ Cannot add scanned "${matchedProd.name}". Available stock limit is ${stock} (${currentInCart} already in cart).`, "error");
        if (barcodeInp) {
          barcodeInp.value = "";
          barcodeInp.focus();
        }
        return;
      }

      const purRateExcl = parseFloat(matchedProd.purchase_rate || 0);
      const gstR = Math.round(parseFloat(matchedProd.gst_rate || 18));
      const purRateIncl = (matchedProd.purchase_rate_incl_tax && parseFloat(matchedProd.purchase_rate_incl_tax) > 0)
        ? parseFloat(matchedProd.purchase_rate_incl_tax)
        : (purRateExcl * (1 + gstR / 100));
      const transportExp = parseFloat(matchedProd.transport_expenses || 0);
      const sellPct = parseFloat(matchedProd.selling_percentage || 0);

      const calculatedSellingExcl = (purRateExcl > 0 && sellPct > 0)
        ? Math.round(((purRateExcl + transportExp) * (1 + sellPct / 100)) * 100) / 100
        : parseFloat(matchedProd.selling_rate || 0);
      const rate = calculatedSellingExcl > 0 ? calculatedSellingExcl : parseFloat(matchedProd.selling_rate || 0);
      const mrp = parseFloat(matchedProd.mrp || 0) > 0
        ? parseFloat(matchedProd.mrp)
        : Math.round((rate * (1 + gstR / 100)) * 100) / 100;

      const existing = cart.find(c => c.product_id == matchedProd.id && c.price_mode === 'selling_price' && (c.discount_percent || 0) === 0 && !c.custom_rate && !c.custom_total);
      if (existing) {
        existing.quantity += 1;
        playPosScanBeep(true);
        showToast(`⚡ Scanned "${matchedProd.name}" - Incremented quantity to ${existing.quantity}`, "success");
      } else {
        cart.push({
          product_id: matchedProd.id,
          name: matchedProd.name,
          model: matchedProd.model || '',
          brand: matchedProd.brand || '',
          sku: matchedProd.sku || '',
          hsn_code: matchedProd.hsn_sac || matchedProd.hsn_code,
          selling_rate: rate,
          mrp: mrp,
          price_mode: 'selling_price',
          discount_percent: 0,
          rate: rate,
          purchase_rate: purRateExcl,
          purchase_rate_incl_tax: purRateIncl,
          transport_expenses: transportExp,
          gst_rate: gstR,
          quantity: 1,
          serial_number: detectedSerialNo || ""
        });
        playPosScanBeep(true);
        showToast(`⚡ Scanned "${matchedProd.name}" - Added to cart`, "info");
      }
      updateCartUI();
    } else {
      // 4. Product NOT in inventory -> Ask for price, name, GST & add dynamically!
      playPosScanBeep(false);
      showToast(`📷 Unknown barcode "${code}". Please enter product details to add.`, "info");
      openAddUnrecognizedBarcodeModal(code, (newItem) => {
        cart.push(newItem);
        updateCartUI();
        playPosScanBeep(true);
        showToast(`Added scanned item "${newItem.name}" to cart`, "success");
        if (barcodeInp) {
          barcodeInp.value = "";
          barcodeInp.focus();
        }
      });
    }

    if (barcodeInp) {
      barcodeInp.value = "";
      barcodeInp.focus();
    }
  }

  const barcodeInp = document.getElementById("posBarcodeScannerInput");
  const barcodeBtn = document.getElementById("posBarcodeScanBtn");

  let isScanningProcessing = false;
  const triggerBarcodeProcess = async (overrideVal) => {
    if (!barcodeInp) return;
    const val = (typeof overrideVal === "string" ? overrideVal : barcodeInp.value).trim();
    if (val && !isScanningProcessing) {
      isScanningProcessing = true;
      try {
        barcodeInp.value = "";
        await processBarcodeScan(val);
      } finally {
        isScanningProcessing = false;
        if (barcodeInp) {
          barcodeInp.value = "";
          barcodeInp.focus();
        }
      }
    }
  };

  if (barcodeInp) {
    barcodeInp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        triggerBarcodeProcess();
      }
    });
    setTimeout(() => barcodeInp.focus(), 150);
  }

  if (barcodeBtn) {
    barcodeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      triggerBarcodeProcess();
    });
  }

  // ── High-Speed Always-Ready Global Barcode Scanner Listener ──
  // Listens globally on window so scanning works even if cursor is NOT in the input box!
  let globalScanBuffer = "";
  let globalScanTimes = [];
  let globalScanDebounce = null;

  const handleGlobalScannerKey = (e) => {
    const currentScannerInp = document.getElementById("posBarcodeScannerInput");
    if (!currentScannerInp) return; // Not on Billing/POS screen

    const now = Date.now();
    const activeEl = document.activeElement;
    const isInsideScannerInp = (activeEl === currentScannerInp);
    const isOtherInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.tagName === "SELECT") && !isInsideScannerInp;

    // Ignore navigation/modifier keys
    if (["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      return;
    }

    const prevTime = globalScanTimes.length > 0 ? globalScanTimes[globalScanTimes.length - 1] : 0;
    const interval = now - prevTime;

    // Reset buffer if delay > 90ms (indicates human typing pause or new sequence)
    if (interval > 90) {
      globalScanBuffer = "";
      globalScanTimes = [];
    }

    if (e.key === "Enter") {
      const inpVal = currentScannerInp.value.trim();
      const bufVal = globalScanBuffer.trim();

      // Case 1: Scanner input has value
      if (isInsideScannerInp && inpVal) {
        e.preventDefault();
        e.stopPropagation();
        triggerBarcodeProcess(inpVal);
        globalScanBuffer = "";
        globalScanTimes = [];
        return;
      }

      // Case 2: Machine scanner typed while outside or in another field (high speed burst)
      if (bufVal.length >= 2) {
        const avgInterval = globalScanTimes.length > 1 ? (globalScanTimes[globalScanTimes.length - 1] - globalScanTimes[0]) / (globalScanTimes.length - 1) : 100;
        if (avgInterval < 65 || !isOtherInput) {
          e.preventDefault();
          e.stopPropagation();
          // Remove accidentally appended barcode text from the other input
          if (isOtherInput && typeof activeEl.value === "string") {
            const currentVal = activeEl.value;
            if (currentVal.endsWith(bufVal)) {
              activeEl.value = currentVal.substring(0, currentVal.length - bufVal.length).trim();
            }
          }
          triggerBarcodeProcess(bufVal);
          globalScanBuffer = "";
          globalScanTimes = [];
          return;
        }
      }

      if (isInsideScannerInp) {
        e.preventDefault();
      }
      return;
    }

    // Capture single printable characters
    if (e.key.length === 1) {
      globalScanBuffer += e.key;
      globalScanTimes.push(now);

      // If user is NOT in any other input/textarea/select, ensure barcode input receives focus immediately
      if (!isOtherInput && !isInsideScannerInp) {
        currentScannerInp.focus();
        if (!currentScannerInp.value.includes(e.key)) {
          currentScannerInp.value += e.key;
        }
      }

      // Auto-debounce trigger for machine scanners that do NOT send an Enter key suffix
      clearTimeout(globalScanDebounce);
      globalScanDebounce = setTimeout(() => {
        if (globalScanBuffer.length >= 3) {
          const avgInterval = globalScanTimes.length > 1 ? (globalScanTimes[globalScanTimes.length - 1] - globalScanTimes[0]) / (globalScanTimes.length - 1) : 100;
          if (avgInterval < 55) {
            const scanned = globalScanBuffer.trim();
            if (isOtherInput && typeof activeEl.value === "string" && activeEl.value.endsWith(scanned)) {
              activeEl.value = activeEl.value.substring(0, activeEl.value.length - scanned.length).trim();
            }
            triggerBarcodeProcess(scanned);
            globalScanBuffer = "";
            globalScanTimes = [];
          }
        }
      }, 75);
    }
  };

  if (window._salesPosScannerListener) {
    window.removeEventListener("keydown", window._salesPosScannerListener, true);
  }
  window._salesPosScannerListener = handleGlobalScannerKey;
  window.addEventListener("keydown", window._salesPosScannerListener, true);

  // Background click automatically restores focus to barcode scanner input
  const handleBackgroundClickRefocus = (evt) => {
    const curInp = document.getElementById("posBarcodeScannerInput");
    if (!curInp) return;
    const target = evt.target;
    const isInteractive = target.closest("input, select, textarea, button, a, summary, details, label, .modal-box, .modal-overlay, tr[data-action]");
    if (!isInteractive) {
      curInp.focus();
    }
  };
  document.addEventListener("click", handleBackgroundClickRefocus);

  ["posProdSearchInp", "posQty"].forEach(id => {
    document.getElementById(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (id === "posQty") document.getElementById("posAddBtn")?.click();
      }
    });
  });

  on("posAddBtn", "click", () => {
    const qty = parseInt(document.getElementById("posQty")?.value, 10) || 1;
    if (selectedProductIds.size > 0) {
      addProductsToCart(Array.from(selectedProductIds), qty);
      return;
    }

    const searchInpVal = (document.getElementById("posProdSearchInp")?.value || "").trim();
    if (searchInpVal) {
      const filtered = (productsList || []).filter(p => matchProductSearch(p, searchInpVal) && parseFloat(p.selling_rate || 0) > 0 && (parseInt(p.current_stock, 10) || 0) > 0);
      if (filtered.length > 0) {
        addProductsToCart([filtered[0].id], qty);
        return;
      }
    }

    const pId = document.getElementById("posProdSelect")?.value;
    if (pId) {
      addProductsToCart([pId], qty);
      return;
    }

    const dropdownMenu = document.getElementById("posProdDropdownMenu");
    if (dropdownMenu) {
      dropdownMenu.style.display = "flex";
      renderProductDropdown(searchInpVal);
    }
    showToast("Please search or select product(s) from dropdown to add", "info");
  });

  on("posAddCustomBtn", "click", () => {
    openAddCustomCartItemModal(customItem => {
      cart.push(customItem);
      updateCartUI();
      showToast(`Added custom item "${customItem.name}" to cart`, "info");
    });
  });

  on("posQuotationBtn", "click", async () => {
    if (cart.length === 0) return showToast("Add items to cart to generate a quotation", "error");
    const custName = document.getElementById("posCustName")?.value.trim();
    if (!custName) return showToast("Enter customer name to generate quotation", "error");

    // Open print window synchronously before async cache ensure to avoid popup blockers
    const printWin = window.open('', '_blank', 'width=950,height=1050');
    const qCompId = getActivePosCompanyId();
    if (typeof window.prefetchCompanyBankAccounts === "function") {
      try { await window.prefetchCompanyBankAccounts(qCompId); } catch (_) {}
    }

    const payMode = document.getElementById("posPayMode")?.value || "cash";
    let hypVal = (document.getElementById("posHypothecation")?.value || "").trim();
    let explicitBankDetails = null;

    const bankSelForQuote = document.getElementById("posRecBankSelect") || document.getElementById("posUpiRecBankSelect");
    if (bankSelForQuote && bankSelForQuote.value) {
      const opt = bankSelForQuote.options[bankSelForQuote.selectedIndex];
      if (opt && (opt.dataset.accNo || opt.dataset.bankName)) {
        explicitBankDetails = {
          bank_name: opt.dataset.bankName || '',
          account_name: opt.dataset.accHolder || '',
          account_number: opt.dataset.accNo || '',
          ifsc_code: opt.dataset.ifsc || '',
          branch_name: opt.dataset.branch || '',
          upi_vpa: opt.dataset.upi || ''
        };
      }
    }

    if (!hypVal) {
      if (payMode === "finance") {
        const finSel = document.getElementById("posFinancerId");
        if (finSel && finSel.value) {
          const matchedFin = financersList.find(f => f.id == finSel.value);
          if (matchedFin) {
            const loc = (matchedFin.address || matchedFin.city || '').trim();
            hypVal = `${matchedFin.name}${loc ? ', ' + loc : ''}`.toUpperCase();
          } else if (finSel.selectedIndex > 0) {
            hypVal = finSel.options[finSel.selectedIndex].text.replace(/\s*\(.*?\)\s*$/, '').toUpperCase();
          }
        }
      } else if (payMode === "bank") {
        const recBankSel = document.getElementById("posRecBankSelect");
        if (recBankSel && recBankSel.value) {
          hypVal = recBankSel.options[recBankSel.selectedIndex]?.text?.trim() || "";
        }
      }
    }

    const supplyStateVal = document.getElementById("posSupplyState")?.value || posHomeState || "Andhra Pradesh";
    const homeStateLower = String(posHomeState || userObj.company_state || "Andhra Pradesh").trim().toLowerCase();
    const selStateLower = String(supplyStateVal).trim().toLowerCase();
    const isInterState = Boolean(selStateLower && selStateLower !== homeStateLower && selStateLower !== "same state" && !selStateLower.includes("intra") && homeStateLower !== "same state");

    const rawTerms = (document.getElementById("posTermsConditions")?.value || "").trim();
    const resolvedTerms = rawTerms || ((typeof window.resolveModePaymentTermText === "function" && posCompanyTermsBundle)
      ? window.resolveModePaymentTermText(posCompanyTermsBundle, payMode)
      : "");

    const discType = document.getElementById("posDiscountType")?.value || "flat";
    const discInpVal = parseFloat(document.getElementById("posDiscountAmtInput")?.value || 0) || 0;
    const discAppliedText = document.getElementById("posDiscountAppliedText")?.textContent || "";
    const discountAmount = parseFloat(discAppliedText.replace(/[^0-9.]/g, "") || 0) || 0;

    const roundDeltaText = document.getElementById("posRoundOffDeltaText")?.textContent || "0";
    const roundSign = roundDeltaText.trim().startsWith("-") ? -1 : 1;
    const roundOffDelta = roundSign * (parseFloat(roundDeltaText.replace(/[^0-9.]/g, "") || 0) || 0);

    const taxableSum = cart.reduce((acc, it) => acc + parseFloat(it.taxable_value !== undefined ? it.taxable_value : ((parseFloat(it.rate || 0)) * (parseInt(it.quantity, 10) || 1))), 0);
    const gstSum = cart.reduce((acc, it) => acc + parseFloat(it.gst_amount !== undefined ? it.gst_amount : (((parseFloat(it.rate || 0)) * (parseInt(it.quantity, 10) || 1)) * (parseFloat(it.gst_rate || 18) / 100))), 0);

    const grandInp = document.getElementById("posGrandTotalInput");
    const grandVal = parseFloat(grandInp?.value || 0);
    const finalGrand = grandVal > 0 ? grandVal : Math.round((taxableSum + gstSum) * 100) / 100;
    const finalTaxable = Math.round(taxableSum * 100) / 100;
    const finalGst = Math.round((finalGrand - finalTaxable) * 100) / 100;

    const partyDetails = {
      company_id: qCompId,
      customer_name: custName,
      father_name: document.getElementById("posFatherName")?.value.trim(),
      village: document.getElementById("posVillage")?.value.trim(),
      mandal: document.getElementById("posMandal")?.value.trim(),
      cell_phone: document.getElementById("posCellPhone")?.value.trim(),
      customer_gstin: document.getElementById("posCustGstin")?.value.trim(),
      supply_type: document.getElementById("posSupplyType")?.value,
      supply_state: supplyStateVal,
      is_inter_state: isInterState,
      payment_mode: payMode,
      hypothecation: hypVal,
      lead_generated_by: document.getElementById("posLeadBy")?.value.trim(),
      discount_amount: discountAmount,
      discount_type: discType,
      discount_value: discInpVal,
      bank_details: explicitBankDetails,
      terms_conditions: resolvedTerms
    };

    const customTotals = {
      grandTotal: finalGrand,
      taxableTotal: finalTaxable,
      gstTotal: finalGst,
      discountAmount: discountAmount,
      discountType: discType,
      discountValue: discInpVal,
      roundOffDelta: roundOffDelta,
      adjustedCart: cart
    };

    printQuotationVoucher(cart, partyDetails, customTotals, printWin);
  });

  on("posCheckoutForm", "submit", async (e) => {
    e.preventDefault();
    if (cart.length === 0) return;

    const payMode = document.getElementById("posPayMode").value;
    let bankSub = null, utrNo = null, advanceAmt = 0, recBank = null, chequeDate = null, finAmt = 0, finId = null, bankAccountId = null;
    let split_payments = null;

    if (isSplitPayActive || payMode === "split") {
      split_payments = [];
      (splitRowsData || []).forEach(r => {
        const amt = parseFloat(r.amount || 0);
        if (amt > 0) {
          split_payments.push({
            payment_mode: r.mode || 'cash',
            amount: amt,
            transaction_ref: (r.ref || '').trim() || (r.mode === 'cash' ? 'Cash at Counter' : (r.mode === 'upi' ? 'UPI QR' : '')),
            notes: (r.ref || '').trim() ? `${(r.mode || 'cash').toUpperCase()} (${(r.ref || '').trim()})` : `POS ${(r.mode || 'cash').toUpperCase()}`
          });
        }
      });

      if (split_payments.length === 0) {
        return showToast("Please enter at least one valid payment amount in Split Payments breakdown!", "error");
      }
    } else if (payMode === "bank") {
      bankSub = document.getElementById("posBankSub")?.value;
      utrNo = document.getElementById("posTxnRef")?.value.trim();
      const bankSel = document.getElementById("posRecBankSelect");
      if (bankSel && bankSel.value) {
        bankAccountId = parseInt(bankSel.value);
        recBank = bankSel.options[bankSel.selectedIndex]?.text?.trim() || "";
      } else {
        recBank = document.getElementById("posRecBank")?.value.trim() || null;
      }
      chequeDate = document.getElementById("posChequeDate")?.value;
    } else if (payMode === "upi") {
      utrNo = document.getElementById("posUtrNo")?.value.trim();
      if (!utrNo) return showToast("UTR Number is mandatory for UPI payments", "error");
      const upiBankSel = document.getElementById("posUpiRecBankSelect");
      if (upiBankSel && upiBankSel.value) {
        bankAccountId = parseInt(upiBankSel.value);
        recBank = upiBankSel.options[upiBankSel.selectedIndex]?.text?.trim() || "";
      } else {
        recBank = document.getElementById("posUpiRec")?.value.trim() || null;
      }
    } else if (payMode === "finance") {
      finId = document.getElementById("posFinancerId")?.value || null;
      finAmt = parseFloat(document.getElementById("posFinancedAmt")?.value || 0);
    }

    const settlementType = document.getElementById("posSettlementType")?.value || "full";
    let paidAmtVal = parseFloat(document.getElementById("posPaidAmtInput").value || 0);
    if (isNaN(paidAmtVal)) paidAmtVal = 0;

    const targetCompId = isSuper
      ? parseInt(document.getElementById("posCompanySelect")?.value || (selectedCompanyId !== "all" ? selectedCompanyId : (currentCompanies[0]?.id || 1)))
      : parseInt(currentCompanies[0]?.id || 1);

    // Calculate applied discount amount
    const discType = document.getElementById("posDiscountType")?.value || "flat";
    const discInpVal = parseFloat(document.getElementById("posDiscountAmtInput")?.value || 0);
    let vipDiscPercent = parseFloat(document.getElementById("posVipExtraDiscInp")?.value || 0);
    if (isNaN(vipDiscPercent)) vipDiscPercent = 0;

    let cartTaxableSum = 0;
    let cartGstSum = 0;
    let totalMinCost = 0;
    cart.forEach(i => {
      const lTaxable = parseFloat(i.taxable_value !== undefined ? i.taxable_value : (parseFloat(i.rate) * parseInt(i.quantity)));
      const lGst = parseFloat(i.gst_amount !== undefined ? i.gst_amount : ((lTaxable * Math.round(parseFloat(i.gst_rate || 18))) / 100));
      cartTaxableSum += lTaxable;
      cartGstSum += lGst;

      const purRateExcl = parseFloat(i.purchase_rate || 0);
      const gstR = parseFloat(i.gst_rate || 18);
      const purRateIncl = (i.purchase_rate_incl_tax && parseFloat(i.purchase_rate_incl_tax) > 0)
        ? parseFloat(i.purchase_rate_incl_tax)
        : (purRateExcl * (1 + gstR / 100));
      const transportExp = parseFloat(i.transport_expenses || 0);
      totalMinCost += (purRateIncl + transportExp) * (parseInt(i.quantity, 10) || 1);
    });
    totalMinCost = Math.round(totalMinCost * 100) / 100;

    let baseDiscVal = discType === "percent" ? (cartTaxableSum * discInpVal / 100) : discInpVal;
    let vipDiscVal = (cartTaxableSum * vipDiscPercent / 100);
    let calcDiscount = Math.min(cartTaxableSum, baseDiscVal + vipDiscVal);

    const netTaxableVal = Math.max(0, cartTaxableSum - calcDiscount);
    const netGstVal = (cartGstSum * netTaxableVal) / (cartTaxableSum || 1);
    const calculatedGrand = Math.round((netTaxableVal + netGstVal) * 100) / 100;

    const grandInp = document.getElementById("posGrandTotalInput");
    const isWrCheckout = Boolean(activeWarrantyClaim || payMode === "warranty_replacement");
    const enteredGrand = (grandInp && grandInp.dataset.userOverridden === "true" && grandInp.value.trim() !== "" && !isNaN(parseFloat(grandInp.value)) && (parseFloat(grandInp.value) > 0 || (parseFloat(grandInp.value) === 0 && isWrCheckout)))
      ? parseFloat(grandInp.value)
      : calculatedGrand;

    // Minimum Cost Protection Validation: Allow Superadmin override for damaged/slow-running stock loss sales (bypassed for Warranty Replacements)
    const currentUserObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
    const isSuperAdminUser = Boolean(currentUserObj && (currentUserObj.role === "superadmin" || currentUserObj.username === "superadmin"));

    if (!isWrCheckout && enteredGrand < totalMinCost - 0.01) {
      if (!isSuperAdminUser) {
        return showToast(`🚫 Cannot complete sale! Entered billing amount (${formatCurrency(enteredGrand)}) is less than minimum cost price (${formatCurrency(totalMinCost)} = Purchase Rate Incl Tax + Transport Expenses). Sale blocked to prevent company loss! Only Superadmin is authorized to override.`, "error");
      } else {
        showToast(`👑 Superadmin Override Authorized: Completing sale at a loss of ${formatCurrency(totalMinCost - enteredGrand)}`, "warning");
      }
    }

    const finalGrand = enteredGrand;
    const finalCartItems = cart;
    const finalTaxable = Math.round(cart.reduce((s, it) => s + (parseFloat(it.taxable_value) || 0), 0) * 100) / 100;
    const finalGst = Math.round((finalGrand - finalTaxable) * 100) / 100;
    const finalDiscount = calcDiscount;

    if (split_payments && split_payments.length > 0) {
      const splitSum = Math.round(split_payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
      if (splitSum > enteredGrand + 0.01) {
        return showToast(`Total split payments (${formatCurrency(splitSum)}) cannot exceed Grand Total of ${formatCurrency(enteredGrand)}!`, "error");
      }
      paidAmtVal = splitSum;
    } else if (settlementType === "full") {
      paidAmtVal = enteredGrand;
    } else {
      if (paidAmtVal > enteredGrand + 0.01) {
        return showToast(`Initial Paid Amount (${formatCurrency(paidAmtVal)}) cannot exceed Grand Total of ${formatCurrency(enteredGrand)}!`, "error");
      }
      if (paidAmtVal < 0) {
        return showToast("Initial Paid Amount cannot be negative!", "error");
      }
    }

    const party_type = document.getElementById("posPartyType")?.value || "customer";
    const isCounterParty = (party_type === "counter");
    const wrDirectInvChk = document.getElementById("posWrDirectInvChk");
    const shouldGenerateTaxInvoice = isCounterParty || Boolean(activeWarrantyClaim && (!wrDirectInvChk || wrDirectInvChk.checked));
    const shouldGenerateDc = false;
    const saleDateVal = new Date().toISOString().split("T")[0];

    const customer_gstin = (document.getElementById("posCustGstin")?.value || "").trim().toUpperCase();
    const dealer_id = party_type === "dealer" ? (document.getElementById("posdealerId")?.value || null) : null;
    const supplier_id = party_type === "supplier" ? (document.getElementById("posSupplierId")?.value || null) : null;

    const custNameVal = (document.getElementById("posCustName")?.value || "").trim();
    if (!custNameVal) {
      document.getElementById("posCustName")?.focus();
      return showToast("Please enter Customer Name (Mandatory)", "error");
    }

    const cellPhoneVal = (document.getElementById("posCellPhone")?.value || "").trim();
    if (!cellPhoneVal) {
      document.getElementById("posCellPhone")?.focus();
      return showToast("Please enter Cell / Contact Phone (Mandatory)", "error");
    }

    const leadNameStr = (document.getElementById("posLeadBy")?.value || "").trim();
    const leadPhoneStr = (document.getElementById("posLeadPhone")?.value || "").trim();
    let combinedLeadStr = leadNameStr;
    if (leadNameStr && leadPhoneStr) {
      combinedLeadStr = `${leadNameStr} (${leadPhoneStr})`;
    } else if (!leadNameStr && leadPhoneStr) {
      combinedLeadStr = leadPhoneStr;
    }

    const posDenoms = {
      2000: parseInt(document.getElementById("note2000")?.value, 10) || 0,
      500: parseInt(document.getElementById("note500")?.value, 10) || 0,
      200: parseInt(document.getElementById("note200")?.value, 10) || 0,
      100: parseInt(document.getElementById("note100")?.value, 10) || 0,
      50: parseInt(document.getElementById("note50")?.value, 10) || 0,
      20: parseInt(document.getElementById("note20")?.value, 10) || 0,
      10: parseInt(document.getElementById("note10")?.value, 10) || 0
    };
    const hasPosDenom = Object.values(posDenoms).some(v => v > 0);
    const validPosDenoms = hasPosDenom ? posDenoms : null;

    if (split_payments && validPosDenoms) {
      const cashRow = split_payments.find(p => p.payment_mode === 'cash');
      if (cashRow) cashRow.denominations = validPosDenoms;
    }

    const payload = {
      company_id: targetCompId,
      party_type: party_type,
      sale_date: saleDateVal,
      generate_tax_invoice: shouldGenerateTaxInvoice,
      generate_dc: shouldGenerateDc,
      customer_gstin: customer_gstin,
      dealer_id: dealer_id,
      supplier_id: supplier_id,
      customer_id: (party_type === "customer" || party_type === "counter") ? (document.getElementById("posCustId")?.value || null) : null,
      customer_name: custNameVal,
      father_name: (document.getElementById("posFatherName")?.value || "").trim(),
      village: (document.getElementById("posVillage")?.value || "").trim(),
      mandal: (document.getElementById("posMandal")?.value || "").trim(),
      cell_phone: cellPhoneVal,
      lead_generated_by: combinedLeadStr || null,
      lead_incentive_amount: parseFloat(document.getElementById("posLeadIncentive")?.value || 0),
      supply_type: document.getElementById("posSupplyType").value,
      supply_state: document.getElementById("posSupplyState")?.value || "Andhra Pradesh",
      scheme_department: document.getElementById("posSchemeDept")?.value.trim() || null,
      scheme_app_no: document.getElementById("posSchemeAppNo")?.value.trim() || null,
      payment_mode: (split_payments && split_payments.length > 1)
        ? split_payments.map(p => p.payment_mode.toUpperCase()).filter((v, i, a) => a.indexOf(v) === i).join(' + ')
        : (split_payments && split_payments.length === 1 ? split_payments[0].payment_mode : payMode),
      paid_amount: paidAmtVal,
      split_payments: split_payments,
      bank_sub_type: bankSub,
      utr_number: (split_payments && split_payments.length > 0)
        ? split_payments.map(p => p.transaction_ref).filter(Boolean).join(', ')
        : utrNo,
      cheque_dd_date: chequeDate,
      receiving_bank: recBank,
      bank_account_id: bankAccountId,
      advance_amount: paidAmtVal,
      financer_id: finId,
      finance_amount: finAmt,
      discount_amount: finalDiscount,
      discount_type: discType,
      discount_value: discInpVal,
      terms_conditions: (document.getElementById("posTermsConditions")?.value || "").trim() || null,
      warranty_replacement_id: activeWarrantyClaim ? activeWarrantyClaim.id : null,
      warranty_replacement_info: activeWarrantyClaim ? activeWarrantyClaim : null,
      vip_perk_notes: document.getElementById("posVipGiftSelect")?.value || null,
      warranty_term: isCounterParty ? "no_warranty" : (document.getElementById("posWarrantyTerm")?.value || "1_year"),
      transporter_name: (document.getElementById("posTransName")?.value || "").trim() || null,
      transporter_vehicle_no: (document.getElementById("posVehicleNo")?.value || "").trim() || null,
      denominations: validPosDenoms,
      grand_total: finalGrand,
      custom_grand_total: finalGrand,
      taxable_amount: finalTaxable,
      tax_amount: finalGst,
      items: finalCartItems
    };

    const posSubmitBtn = document.getElementById("posSubmitBtn");
    const loadingText = shouldGenerateTaxInvoice && shouldGenerateDc
      ? "Generating Invoice & DC..."
      : (shouldGenerateTaxInvoice ? "Generating Tax Invoice..." : (shouldGenerateDc ? "Issuing Delivery Challan..." : "Confirming Order..."));
    setButtonLoading(posSubmitBtn, true, loadingText);

    try {
      const res = await fetch(`${API_BASE}/sales?action=create`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        const isDirectInv = Boolean(data.is_direct_invoice || (data.sale && data.sale.invoice_number));
        const hasDcIssued = Boolean(data.challan_number || (data.sale && data.sale.challan_number));
        const invNum = data.invoice_number || (data.sale && data.sale.invoice_number);
        const dcNum = data.challan_number || (data.sale && data.sale.challan_number);

        if (isDirectInv && hasDcIssued) {
          showToast(`Tax Invoice #${invNum || data.sale.id} & Delivery Challan #${dcNum} generated successfully!`, "success");
        } else if (isDirectInv) {
          showToast(`Tax Invoice #${invNum || data.sale.id} generated directly!`, "success");
        } else if (hasDcIssued) {
          showToast(`Order #${data.sale.id} confirmed & Delivery Challan #${dcNum} issued!`, "success");
        } else {
          showToast(`Order #${data.sale.id} confirmed successfully! Payment Receipt issued.`, "success");
        }

        // Fetch full sale details for accurate printing
        const rDetails = await fetch(`${API_BASE}/sales?action=get-details&id=${data.sale.id}`, { headers: authHeaders() });
        const dDetails = await rDetails.json();
        const detailSale = dDetails.success ? dDetails.sale : data.sale;
        const detailItems = dDetails.success ? dDetails.items : cart;
        const detailPayments = dDetails.success ? dDetails.payments : (data.payments || []);
        const detailReturns = dDetails.success ? dDetails.returns : [];

        if (isDirectInv) {
          printTaxInvoice(detailSale, detailItems, detailPayments, detailReturns);
          if (hasDcIssued) {
            printDeliveryChallan(detailSale, detailItems, detailPayments, detailReturns);
          }
        } else if (hasDcIssued) {
          printDeliveryChallan(detailSale, detailItems, detailPayments, detailReturns);
        } else {
          // Confirm Order: Issue and print Payment Receipt instead of DC!
          // Delivery Challan can be raised on demand from Invoices section.
          const initialP = (dDetails.success && dDetails.payments && dDetails.payments.length > 0)
            ? dDetails.payments[0]
            : (data.initial_receipt || null);

          if (initialP && parseFloat(initialP.amount || 0) > 0) {
            const printPayload = {
              ...(dDetails.success ? dDetails.sale : data.sale),
              ...initialP,
              sale_id: data.sale.id,
              amount: parseFloat(initialP.amount || 0),
              receipt_number: initialP.receipt_number || `RCP-${String(data.sale.id).padStart(3, '0')}`,
              customer_name: (dDetails.success ? dDetails.sale : data.sale).customer_name,
              cell_phone: (dDetails.success ? dDetails.sale : data.sale).cell_phone,
              company_name: (dDetails.success ? dDetails.sale : data.sale).company_name,
              sale_grand_total: (dDetails.success ? dDetails.sale : data.sale).grand_total,
              sale_paid_amount: (dDetails.success ? dDetails.sale : data.sale).paid_amount,
              sale_pending_amount: (dDetails.success ? dDetails.sale : data.sale).pending_amount
            };
            printPaymentReceipt(printPayload);
          } else if ((detailSale?.warranty_replacements?.length > 0 || data.warranty_replacement) && typeof window.printWarrantyReplacementReceipt === "function") {
            const wrForPrint = (detailSale?.warranty_replacements && detailSale.warranty_replacements[0]) || data.warranty_replacement;
            window.printWarrantyReplacementReceipt(wrForPrint);
          } else {
            showToast(`Order #${data.sale.id} confirmed with Zero Advance! Go to Invoices tab when you wish to raise DC or Tax Invoice.`, "info");
          }
        }

        cart = [];
        activateSplitMode(false);
        splitRowsData = [];
        activeWarrantyClaim = null;
        window.erpWarrantyBillingPrefill = null;
        try { sessionStorage.removeItem("erp_warranty_replacement_prefill"); } catch (_) {}
        const wrBannerReset = document.getElementById("posWarrantyBanner");
        if (wrBannerReset) wrBannerReset.style.display = "none";
        counterMoreExpanded = false;
        document.getElementById("posCheckoutForm").reset();
        const termsResetEl = document.getElementById("posTermsConditions");
        if (termsResetEl) {
          termsResetEl.dataset.userEdited = "false";
          syncPosTermsForPaymentMode(true);
        }
        const rOffReset = document.getElementById("posRoundOffChk");
        if (rOffReset) rOffReset.checked = false;
        const denomReset = document.getElementById("posDenomDetails");
        if (denomReset) denomReset.open = false;

        // Restore persisted Party Type & live series preview after form reset
        const restoredParty = localStorage.getItem("pos_party_type") || "customer";
        const pSelReset = document.getElementById("posPartyType");
        if (pSelReset) pSelReset.value = restoredParty;
        resetPartyFormFields();
        applyPartyTypeUI(restoredParty);

        ['note2000', 'note500', 'note200', 'note100', 'note50', 'note20', 'note10'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.value = '';
        });
        const notesSumTxt = document.getElementById("notesCalcSumText");
        if (notesSumTxt) notesSumTxt.textContent = "Total: ₹0";
        paySubContainer.style.display = "none";
        schemeSubFields.style.display = "none";
        leadIncGrp.style.display = "none";
        updateCartUI();
        refreshPosInvoicePreview();
        refreshCustomersList();
        refreshdealersList();
      } else {
        const errMsg = data.details ? (data.error + ": " + data.details) : (data.error || "Failed to process sale");
        showToast(errMsg, "error");
      }
    } catch (err) {
      showToast("Sale error: " + err.message, "error");
    } finally {
      setButtonLoading(posSubmitBtn, false);
    }
  });

  if (activeWarrantyClaim) {
    const wrBanner = document.getElementById("posWarrantyBanner");
    const wrClaimBadge = document.getElementById("posWrClaimBadge");
    const wrClaimMeta = document.getElementById("posWrClaimMeta");
    if (wrBanner) wrBanner.style.display = "block";
    if (wrClaimBadge) wrClaimBadge.textContent = `#${activeWarrantyClaim.replacement_number || activeWarrantyClaim.id}`;
    if (wrClaimMeta) {
      wrClaimMeta.innerHTML = `Replacing <strong>${parseInt(activeWarrantyClaim.replaced_quantity || 1, 10)}x ${esc(activeWarrantyClaim.replaced_product_name || 'Item')}</strong>${activeWarrantyClaim.replaced_serial_number ? ` (<code style="color:#4f46e5;font-weight:800;">S/N: ${esc(activeWarrantyClaim.replaced_serial_number)}</code>)` : ''} against Inv <strong>#${esc(activeWarrantyClaim.orig_invoice_number || '—')}</strong> • Stock quarantined (NOT added back yet). Select new replacement product below.`;
    }

    if (isSuper && activeWarrantyClaim.company_id) {
      const compSelEl = document.getElementById("posCompanySelect");
      if (compSelEl && compSelEl.querySelector(`option[value="${activeWarrantyClaim.company_id}"]`)) {
        compSelEl.value = String(activeWarrantyClaim.company_id);
        await refreshCustomersList();
      }
    }

    if (partyTypeSel) {
      partyTypeSel.value = "customer";
      applyPartyTypeUI("customer");
    }
    if (document.getElementById("posCustId")) document.getElementById("posCustId").value = activeWarrantyClaim.customer_id || "";
    if (document.getElementById("posCustName")) document.getElementById("posCustName").value = activeWarrantyClaim.customer_name || "";
    if (document.getElementById("posCellPhone")) document.getElementById("posCellPhone").value = activeWarrantyClaim.customer_phone || "";
    if (document.getElementById("posVillage")) document.getElementById("posVillage").value = activeWarrantyClaim.customer_address || "";
    if (document.getElementById("posCustGstin")) document.getElementById("posCustGstin").value = activeWarrantyClaim.customer_gstin || "";

    if (payModeSelect) {
      payModeSelect.value = "warranty_replacement";
      payModeSelect.dispatchEvent(new Event("change"));
    }
    await refreshPosPaymentTerms(true);
    await refreshPosInvoicePreview();

    document.getElementById("posWrZeroBtn")?.addEventListener("click", () => {
      const gInp = document.getElementById("posGrandTotalInput");
      if (gInp) {
        gInp.value = "0.00";
        gInp.dataset.userOverridden = "true";
        updateCartUI();
        showToast("Grand Total set to ₹0.00 (Free Warranty Replacement).", "success");
      }
    });

    document.getElementById("posWrCancelBtn")?.addEventListener("click", () => {
      activeWarrantyClaim = null;
      window.erpWarrantyBillingPrefill = null;
      try { sessionStorage.removeItem("erp_warranty_replacement_prefill"); } catch (_) {}
      if (wrBanner) wrBanner.style.display = "none";
      if (payModeSelect) {
        payModeSelect.value = "cash";
        payModeSelect.dispatchEvent(new Event("change"));
      }
      syncPosTermsForPaymentMode(true);
      updateCartUI();
      showToast("Warranty Replacement claim link removed.", "info");
    });

    setTimeout(() => {
      const prodSearchEl = document.getElementById("posProdSearchInp");
      if (prodSearchEl) {
        prodSearchEl.focus();
        prodSearchEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 250);
  }
}

// ── Shared Item/SKU Search & Display Helpers for Sales History & Invoices ──
function matchSaleItemsQuery(itemsSummary, rawQuery) {
  if (!rawQuery) return true;
  const q = String(rawQuery).toLowerCase().trim();
  if (!q) return true;
  const items = Array.isArray(itemsSummary) ? itemsSummary : [];
  if (items.length === 0) return false;

  const cleanQ = q.replace(/[^a-z0-9]/g, '');
  const skuTokenMatch = q.match(/^(?:sku[-\s_]*)?0*(\d{1,6})$/i);
  const qSkuNum = skuTokenMatch ? parseInt(skuTokenMatch[1], 10) : null;
  const words = q.split(/\s+/).filter(w => w.length > 0);

  return items.some(it => {
    const name = String(it.product_name || '').toLowerCase();
    const desc = String(it.description || '').toLowerCase();
    const sku = String(it.sku || it.display_sku || (it.product_id ? `sku-${it.product_id}` : '')).toLowerCase();
    const dispSku = String(it.display_sku || '').toLowerCase();
    const barcode = String(it.barcode || '').toLowerCase();
    const brand = String(it.brand || '').toLowerCase();
    const model = String(it.model || '').toLowerCase();
    const serial = String(it.serial_number || '').toLowerCase();
    const hsn = String(it.hsn_code || '').toLowerCase();

    if (
      name.includes(q) || desc.includes(q) || sku.includes(q) || dispSku.includes(q) ||
      barcode.includes(q) || brand.includes(q) || model.includes(q) ||
      serial.includes(q) || hsn.includes(q)
    ) {
      return true;
    }

    if (cleanQ && cleanQ.length >= 2) {
      const cleanSku = sku.replace(/[^a-z0-9]/g, '');
      const cleanBarcode = barcode.replace(/[^a-z0-9]/g, '');
      if (cleanSku && cleanSku.includes(cleanQ)) return true;
      if (cleanBarcode && cleanBarcode.includes(cleanQ)) return true;
    }

    if (qSkuNum !== null && !isNaN(qSkuNum)) {
      const itemNumMatch = sku.match(/(?:sku)?[-_\s]*0*(\d+)/i);
      if (itemNumMatch && parseInt(itemNumMatch[1], 10) === qSkuNum) return true;
      if (it.product_id && parseInt(it.product_id, 10) === qSkuNum && q.startsWith('sku')) return true;
    }

    if (words.length > 1) {
      const combined = `${sku} ${dispSku} ${name} ${desc} ${brand} ${model} ${barcode} ${serial}`;
      if (words.every(w => combined.includes(w))) return true;
    }

    return false;
  });
}

function renderItemsSummaryChipsHtml(itemsSummary, activeQuery = "") {
  const items = Array.isArray(itemsSummary) ? itemsSummary : [];
  if (items.length === 0) {
    return `<span style="color:var(--text3);font-size:11.5px;">General / Custom Item</span>`;
  }
  const q = String(activeQuery || "").trim();
  return items.map(it => {
    const skuLabel = it.display_sku || it.sku || (it.product_id ? `SKU-${it.product_id}` : '');
    const prodLabel = it.product_name || it.description || 'Product';
    const qty = parseInt(it.quantity || 1, 10) || 1;
    const isHit = q ? matchSaleItemsQuery([it], q) : false;
    const boxStyle = isHit
      ? "background:rgba(99,102,241,0.12);border:1px solid rgba(99,102,241,0.45);border-radius:6px;padding:3px 6px;margin-bottom:4px;"
      : "font-size:11.5px;margin-bottom:3px;";
    return `
      <div style="${boxStyle}line-height:1.3;max-width:260px;white-space:normal;word-break:break-word;overflow-wrap:anywhere;">
        ${skuLabel ? `<span class="badge badge-purple" style="font-size:10px;padding:1px 5px;margin-right:4px;font-family:monospace;">${esc(skuLabel)}</span>` : ''}
        <strong style="color:var(--text1);font-size:11.5px;">${esc(prodLabel)}</strong>
        <span style="font-size:10.5px;color:var(--text3);font-weight:600;"> ×${qty}</span>
        ${(it.brand || it.model) ? `<div class="col-brand-model-wrap" style="font-size:10px;color:var(--text3);margin-top:2px;max-width:250px;" title="${esc([it.brand, it.model].filter(Boolean).join(' • '))}">${esc([it.brand, it.model].filter(Boolean).join(' • '))}</div>` : ''}
        ${it.serial_number ? `<span class="badge badge-outline" style="font-size:9.5px;padding:0 5px;margin-top:2px;">⚙️ ${esc(it.serial_number)}</span>` : ''}
      </div>
    `;
  }).join("");
}

// ── SubTab 2: Sales History ──
async function loadHistorySubTab() {
  const subContent = document.getElementById("salesSubContent");
  const compId = selectedCompanyId || "all";

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
      <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">Sales & Delivery Challan History</h3>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">
        <select id="salesHistoryCancelStatusFilter" class="form-select" style="width:auto;min-width:160px;height:36px;box-sizing:border-box;flex-shrink:0;padding:6px 10px;font-size:12.5px;font-weight:600;border-radius:6px;" title="Filter by cancelled status">
          <option value="all">📋 All Sales &amp; DCs</option>
          <option value="active">✅ Active Only</option>
          <option value="cancelled">❌ Cancelled Only</option>
        </select>
        <input type="text" id="salesHistorySearchInp" class="form-input" placeholder="🔍 Search Challan #, Customer, SKU, Phone..." style="width:280px;max-width:100%;height:36px;box-sizing:border-box;padding:6px 12px;font-size:12.5px;border-radius:6px;">
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Challan No</th>
            <th>Company</th>
            <th>Date</th>
            <th>Customer & Village</th>
            <th>Products & Chassis/Serial No</th>
            <th>Supply Type</th>
            <th>Grand Total</th>
            <th>Paid Amount</th>
            <th>Pending Balance</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="salesHistoryTableBody">
          <tr><td colspan="11" style="text-align:center;padding:20px;"><div class="spinner"></div> Fetching sales history...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="salesHistoryInfo"></div>
      <div id="salesHistoryPagination" class="pagination"></div>
    </div>
  `;

  try {
    const userObj = window.currentUser || (typeof getUserRole === 'function' ? { role: getUserRole() } : null);
    const isSuper = Boolean(userObj && (userObj.role === "superadmin" || userObj.username === "superadmin"));
    let salesHistorySearchTimer = null;

    const salesHistoryPager = window.createServerPagedTable({
      tbody: "salesHistoryTableBody",
      paginationContainer: "salesHistoryPagination",
      infoContainer: "salesHistoryInfo",
      pageSize: 10,
      emptyHtml: `<tr><td colspan="11" style="text-align:center;padding:20px;color:var(--text3);">No sales or Delivery Challans found.</td></tr>`,
      fetchPage: async (page, limit, signal) => {
        const q = (document.getElementById("salesHistorySearchInp")?.value || "").trim();
        const cancelStatus = document.getElementById("salesHistoryCancelStatusFilter")?.value || "all";
        const res = await fetch(`${API_BASE}/sales?action=list&company_id=${compId}&page=${page}&limit=${limit}&search=${encodeURIComponent(q)}&cancel_status=${encodeURIComponent(cancelStatus)}`, { headers: authHeaders(), signal });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || "Failed to fetch sales history");
        return {
          items: data.sales || [],
          total: data.pagination?.total ?? (data.sales || []).length,
          meta: data
        };
      },
      renderRow: (s) => {
        const paid = parseFloat(s.paid_amount || 0);
        const grand = parseFloat(s.grand_total || 0);
        const pending = Math.max(0, grand - paid);
        const isPaid = pending <= 0.01;
        const maxVal = Math.max(parseFloat(s.max_item_rate || 0), parseFloat(s.grand_total || 0), parseFloat(s.taxable_amount || 0));
        const hasHighValueItem = maxVal > 10000 || (s.items_summary || []).some(it => Math.max(parseFloat(it.rate || 0), parseFloat(it.total || 0)) > 10000);
        const showDcBtn = !s.is_custom && hasHighValueItem;
        const activeQuery = (document.getElementById("salesHistorySearchInp")?.value || "").trim();
        const isCancelled = Boolean(s.is_cancelled || s.cancelled || String(s.status || '').toLowerCase() === 'cancelled');
        const cancelReason = String(s.cancel_reason || '').trim();
        const isInvAdded = Boolean(s.inventory_restored || isCancelled);

        return `
          <tr ${isCancelled ? 'style="background:rgba(220,38,38,0.045);"' : ''}>
            <td>
              <span class="badge badge-purple">#${esc(s.challan_number || s.id)}</span>
              ${isCancelled ? `<div style="margin-top:4px;"><span class="badge badge-danger" style="background:#dc2626;color:#fff;font-size:10px;font-weight:800;">❌ DC Cancelled</span></div>` : ''}
            </td>
            <td><span class="badge badge-outline" style="font-weight:600;">${esc(s.company_name || 'Main')}</span></td>
            <td>${formatDate(s.sale_date)}</td>
            <td>
              <div style="font-weight:600;color:var(--text1);">${esc(s.customer_name || s.customer_name_ref || 'Counter Customer')}</div>
              ${s.village ? `<div style="font-size:12px;color:var(--text3);">${esc(s.village)}, ${esc(s.mandal || '')}</div>` : ''}
            </td>
            <td>
              ${renderItemsSummaryChipsHtml(s.items_summary, activeQuery)}
            </td>
            <td><span class="badge badge-info">${esc(s.supply_type || 'Direct Sale')}</span></td>
            <td style="font-weight:700;color:var(--text1);">
              ${formatCurrency(grand)}
              ${parseFloat(s.discount_amount || 0) > 0 ? `<div style="font-size:10.5px;color:var(--warning);font-weight:600;">(-${formatCurrency(s.discount_amount)} disc)</div>` : ''}
            </td>
            <td style="font-weight:700;color:var(--success);">${formatCurrency(paid)}</td>
            <td style="font-weight:700;color:${pending > 0 ? 'var(--danger)' : 'var(--success)'};">
              ${formatCurrency(pending)}
            </td>
            <td>
              ${isCancelled ? `
                <div style="display:flex;flex-direction:column;gap:4px;">
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    <span class="badge badge-danger" style="background:#dc2626;color:#fff;font-weight:800;">❌ Cancelled</span>
                    ${isInvAdded ? `<span class="badge badge-success" style="background:#0d9488;color:#fff;font-weight:700;">📦 Inventory Added</span>` : ''}
                  </div>
                  ${cancelReason ? `<div style="font-size:11px;color:#b91c1c;font-weight:600;max-width:200px;white-space:normal;word-break:break-word;">Reason: ${esc(cancelReason)}</div>` : ''}
                </div>
              ` : `
                <span class="badge ${isPaid ? 'badge-success' : (paid > 0 ? 'badge-warning' : 'badge-danger')}">
                  ${isPaid ? 'Fully Paid ✅' : (paid > 0 ? 'Part Paid ⏳' : 'Unpaid ⚠️')}
                </span>
                ${s.return_count > 0 ? `<span class="badge badge-danger" style="margin-left:4px;background:#dc3545;color:#fff;" title="Total refunded: ₹${parseFloat(s.total_refunded || 0).toFixed(2)}">↩️ Returned (${s.return_count})</span>` : ''}
              `}
            </td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${showDcBtn ? `<button class="btn btn-sm btn-primary printDcBtn" data-id="${s.id}">🚚 Print DC</button>` : ''}
                <button class="btn btn-sm btn-info printInvBtn" data-id="${s.id}">🧾 Tax Invoice</button>
                ${(!isCancelled && pending > 0) ? `<button class="btn btn-sm btn-success recordPayBtn" data-id="${s.id}">💳 Record Payment</button>` : ''}
                ${(!isCancelled && (showDcBtn || isSuper)) ? `<button class="btn btn-sm btn-warning editDcHistoryBtn" data-id="${s.id}" style="background:linear-gradient(135deg, #f59e0b, #d97706);color:#000;font-weight:700;border:none;" title="${isSuper ? 'Edit Delivery Challan' : 'Edit Delivery Challan (DC # locked)'}">✏️ Edit DC</button>` : ''}
              </div>
            </td>
          </tr>
        `;
      },
      onRender: () => {
        const tbody = document.getElementById("salesHistoryTableBody");
        if (!tbody) return;
        tbody.querySelectorAll(".editDcHistoryBtn").forEach(btn => {
          btn.addEventListener("click", () => {
            openEditDcModal(btn.dataset.id, () => salesHistoryPager.reload(salesHistoryPager.getCurrentPage()));
          });
        });
        tbody.querySelectorAll(".printDcBtn").forEach(btn => {
          btn.addEventListener("click", async () => {
            const sId = btn.dataset.id;
            const printWin = window.open('', '_blank', 'width=900,height=1000');
            if (printWin) {
              try { printWin.document.write("<html><body style='font-family:sans-serif;text-align:center;padding:50px;color:#15803d;'><h2>⏳ Loading Delivery Challan...</h2></body></html>"); } catch (e) { }
            }
            setButtonLoading(btn, true, "Loading...");
            try {
              const r = await fetch(`${API_BASE}/sales?action=get-details&id=${sId}`, { headers: authHeaders() });
              const d = await r.json();
              if (d.success) {
                printDeliveryChallan(d.sale, d.items, d.payments, d.returns, printWin);
              } else {
                if (printWin) printWin.close();
                showToast("Failed to fetch DC details", "error");
              }
            } catch (e) {
              if (printWin) printWin.close();
              showToast("Failed to fetch DC details", "error");
            } finally {
              setButtonLoading(btn, false);
            }
          });
        });

        tbody.querySelectorAll(".printInvBtn").forEach(btn => {
          btn.addEventListener("click", async () => {
            const sId = btn.dataset.id;
            const printWin = window.open('', '_blank', 'width=950,height=1050');
            if (printWin) {
              try { printWin.document.write("<html><body style='font-family:sans-serif;text-align:center;padding:50px;color:#4f46e5;'><h2>⏳ Loading Tax Invoice...</h2></body></html>"); } catch (e) { }
            }
            setButtonLoading(btn, true, "Loading...");
            try {
              const r = await fetch(`${API_BASE}/sales?action=get-details&id=${sId}`, { headers: authHeaders() });
              const d = await r.json();
              if (d.success) {
                printTaxInvoice(d.sale, d.items, d.payments, d.returns, printWin);
              } else {
                if (printWin) printWin.close();
                showToast("Failed to fetch Invoice details", "error");
              }
            } catch (e) {
              if (printWin) printWin.close();
              showToast("Failed to fetch Invoice details", "error");
            } finally {
              setButtonLoading(btn, false);
            }
          });
        });

        tbody.querySelectorAll(".recordPayBtn").forEach(btn => {
          btn.addEventListener("click", () => {
            openRecordPaymentModal(btn.dataset.id, () => salesHistoryPager.reload(salesHistoryPager.getCurrentPage()));
          });
        });
      }
    });

    document.getElementById("salesHistorySearchInp")?.addEventListener("input", () => {
      clearTimeout(salesHistorySearchTimer);
      salesHistorySearchTimer = setTimeout(() => salesHistoryPager.reload(1), 300);
    });
    document.getElementById("salesHistoryCancelStatusFilter")?.addEventListener("change", () => {
      salesHistoryPager.reload(1);
    });

    await salesHistoryPager.reload(1);

  } catch (err) {
    showToast("Fetch sales error: " + err.message, "error");
  }
}

function toLocalYmd(dateStr) {
  if (!dateStr) return "";
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ── Helper Modal: Second Confirmation Before Permanent Invoice Cancellation ──
function confirmCancelInvoiceIrreversible(invObj, reason, hasDc) {
  return new Promise((resolve) => {
    const invNo = invObj?.invoice_number || invObj?.id || "";
    const dcNo = hasDc && invObj?.challan_number ? invObj.challan_number : null;
    const confirmOverlay = document.createElement("div");
    confirmOverlay.className = "modal-overlay";
    confirmOverlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.72);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

    confirmOverlay.innerHTML = `
      <div class="modal-box" role="alertdialog" aria-modal="true" aria-labelledby="cancelInvFinalConfirmTitle" style="max-width:500px;width:100%;background:var(--bg-primary,#ffffff);border-radius:12px;padding:22px 24px;border:2px solid rgba(220,38,38,0.45);box-shadow:0 24px 48px -12px rgba(0,0,0,0.45);">
        <div style="display:flex;align-items:flex-start;gap:12px;margin-bottom:14px;">
          <div style="width:42px;height:42px;border-radius:50%;background:rgba(220,38,38,0.14);color:#dc2626;display:flex;align-items:center;justify-content:center;font-size:21px;flex-shrink:0;">⚠️</div>
          <div style="flex:1;">
            <h3 id="cancelInvFinalConfirmTitle" style="font-size:16px;font-weight:800;color:#dc2626;margin:0;">Final Confirmation: Cancel Invoice #${esc(invNo)}?</h3>
            <div style="font-size:12px;color:var(--text3);margin-top:2px;">Please review carefully before clicking OK.</div>
          </div>
          <button type="button" class="btn btn-sm btn-outline cancelInvFinalCloseBtn" style="padding:2px 8px;">&times;</button>
        </div>

        <div style="background:rgba(220,38,38,0.06);border:1px solid rgba(220,38,38,0.3);border-radius:8px;padding:12px 14px;margin-bottom:14px;font-size:13px;color:var(--text1);line-height:1.55;">
          <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;">
            <li><strong>Cannot be undone or reverted:</strong> Cancelling Invoice <strong>#${esc(invNo)}</strong>${dcNo ? ` and DC <strong>#${esc(dcNo)}</strong>` : ''} is permanent and cannot be reverted back to active.</li>
            <li><strong>New invoice number required to bill again:</strong> If you want to bill again, a fresh invoice must be created and it will be issued with a <strong>new invoice number</strong>.</li>
            <li><strong>Invoice number stays marked Cancelled:</strong> Invoice <strong>#${esc(invNo)}</strong> will be permanently marked as <strong>Cancelled</strong> and cannot be reused. If this invoice number should not be marked as cancelled, click <strong>Cancel</strong>; otherwise click <strong>OK</strong>.</li>
          </ul>
        </div>

        <div style="background:var(--bg-secondary,#f8fafc);border:1px solid var(--border,#e2e8f0);border-radius:6px;padding:8px 10px;font-size:12px;color:var(--text2);margin-bottom:16px;word-break:break-word;">
          <strong>Cancellation Reason:</strong> ${esc(reason)}
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary cancelInvFinalCloseBtn" id="btnCancelInvSecondAbort" style="padding:8px 16px;font-weight:600;">Cancel</button>
          <button type="button" class="btn btn-danger" id="btnCancelInvSecondOk" style="background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff;border:none;padding:8px 22px;font-weight:800;">OK</button>
        </div>
      </div>
    `;

    document.body.appendChild(confirmOverlay);

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      confirmOverlay.remove();
      resolve(result);
    };

    const onKeyDown = (ev) => {
      if (ev.key === "Escape") finish(false);
    };
    document.addEventListener("keydown", onKeyDown);

    confirmOverlay.querySelectorAll(".cancelInvFinalCloseBtn").forEach(btn => {
      btn.addEventListener("click", () => finish(false));
    });
    confirmOverlay.querySelector("#btnCancelInvSecondOk")?.addEventListener("click", () => finish(true));
    confirmOverlay.querySelector("#btnCancelInvSecondAbort")?.focus();
  });
}

// ── Helper Modal: Cancel Invoice & Restore SKU Inventory ──
async function openCancelInvoiceModal(invObj, onSuccess) {
  if (!invObj || !invObj.id) return;

  const hasDc = Boolean(invObj.challan_number && String(invObj.challan_number).trim() !== "" && String(invObj.challan_number).toLowerCase() !== "null");
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.68);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";
  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:740px;width:100%;max-height:92vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.35);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <div>
          <h3 style="font-size:17px;font-weight:800;color:var(--danger);margin:0;">❌ Cancel Invoice #${esc(invObj.invoice_number || invObj.id)}</h3>
          <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">Marks Invoice${hasDc ? ` &amp; DC #${esc(invObj.challan_number)}` : ''} as Cancelled and adds physical stock back against each SKU</div>
        </div>
        <button type="button" class="btn btn-sm btn-outline closeCancelInvModal">&times;</button>
      </div>

      <div style="background:var(--bg-secondary);padding:12px 14px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;font-size:12.5px;display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;">
        <div><strong>Invoice No:</strong> <span class="badge badge-purple">${esc(invObj.invoice_number || 'N/A')}</span></div>
        ${hasDc ? `<div><strong>Delivery Challan:</strong> <span class="badge badge-info">DC #${esc(invObj.challan_number)}</span></div>` : ''}
        <div><strong>Customer:</strong> ${esc(invObj.customer_name || 'Counter Customer')}</div>
        <div><strong>Invoice Date:</strong> ${formatDate(invObj.invoice_date)}</div>
        <div><strong>Company:</strong> ${esc(invObj.company_name || 'Main')}</div>
        <div><strong>Grand Total:</strong> <strong style="color:var(--primary);">${formatCurrency(invObj.grand_total)}</strong></div>
      </div>

      <div id="cancelInvPreviewContainer" style="margin-bottom:14px;">
        <div style="font-size:12px;color:var(--text3);padding:10px;text-align:center;"><div class="spinner"></div> Loading SKU inventory adjustment preview...</div>
      </div>

      <form id="cancelInvoiceForm">
        <div class="form-group" style="margin-bottom:14px;">
          <label for="cancelInvReasonInp" class="form-label" style="font-weight:700;color:var(--danger);display:block;margin-bottom:6px;">
            📝 Reason / Description for Cancelling Invoice *
          </label>
          <textarea id="cancelInvReasonInp" class="form-input" rows="3" required maxlength="2000" placeholder="Describe why this invoice is being cancelled (e.g., Customer cancelled order, Wrong billing details, Unit returned to store in full working condition)..." style="width:100%;box-sizing:border-box;padding:10px 12px;font-size:13px;resize:vertical;border:1.5px solid rgba(220,38,38,0.45);"></textarea>
          <div style="font-size:11px;color:var(--text3);margin-top:4px;">This cancellation description will be saved permanently and printed on both the Tax Invoice and Delivery Challan.</div>
        </div>

        <div style="background:rgba(245,158,11,0.08);border:1.5px solid rgba(217,119,6,0.4);padding:10px 12px;border-radius:8px;margin-bottom:16px;font-size:11.5px;color:var(--text1);line-height:1.45;">
          <div style="font-weight:800;color:#b45309;margin-bottom:3px;">📋 Note / Terms (Printed on Company Copy):</div>
          <div>"Item should be checked while returned with full condition. Physical stock should be present in the inventory at the store."</div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;border-top:1px solid var(--border);padding-top:14px;">
          <button type="button" class="btn btn-secondary closeCancelInvModal">Keep Invoice Active</button>
          <button type="submit" class="btn btn-danger" id="btnConfirmCancelInvoice" style="background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff;font-weight:800;border:none;padding:9px 18px;">
            ❌ Confirm Cancel Invoice &amp; Add Inventory
          </button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);

  const closeModal = () => overlay.remove();
  overlay.querySelectorAll(".closeCancelInvModal").forEach(b => b.addEventListener("click", closeModal));

  // Fetch exact sale items & returns to preview SKU-by-SKU stock restoration accurately
  const previewEl = overlay.querySelector("#cancelInvPreviewContainer");
  let previewHtml = "";
  try {
    let rawItems = [];
    let priorReturns = [];
    if (invObj.sale_id) {
      const detRes = await fetch(`${API_BASE}/sales?action=get-details&id=${invObj.sale_id}`, { headers: authHeaders() });
      const detData = await detRes.json();
      if (detData.success) {
        rawItems = detData.items || [];
        priorReturns = detData.returns || [];
      }
    }
    if (rawItems.length === 0 && Array.isArray(invObj.items_summary)) {
      rawItems = invObj.items_summary;
    }

    const retByProd = new Map();
    priorReturns.forEach(r => {
      const pid = parseInt(r.product_id, 10);
      if (pid) retByProd.set(pid, (retByProd.get(pid) || 0) + (parseInt(r.quantity_returned, 10) || 0));
    });

    const skuMap = new Map();
    const customItems = [];
    rawItems.forEach(it => {
      const pid = parseInt(it.product_id, 10);
      const qty = Math.max(0, parseInt(it.quantity, 10) || 0);
      if (!pid || qty <= 0) {
        customItems.push({ name: it.product_name || it.description || "Custom Item", qty });
        return;
      }
      if (!skuMap.has(pid)) {
        skuMap.set(pid, {
          product_id: pid,
          sku: (it.sku && String(it.sku).trim()) ? String(it.sku).trim() : (it.display_sku || `SKU-${pid}`),
          name: it.product_name || it.description || `Product #${pid}`,
          sold_qty: 0,
          serials: []
        });
      }
      const entry = skuMap.get(pid);
      entry.sold_qty += qty;
      const sn = it.serial_number ? String(it.serial_number).trim() : "";
      if (sn && !entry.serials.includes(sn)) entry.serials.push(sn);
    });

    const skuEntries = Array.from(skuMap.values());
    if (skuEntries.length > 0) {
      previewHtml = `
        <div style="font-size:12px;font-weight:700;color:var(--text1);margin-bottom:6px;">📦 Inventory Adjustment Preview (Against Each SKU):</div>
        <div style="border:1px solid var(--border);border-radius:8px;overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%;">
          <table class="data-table compact-modal-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product &amp; Serial</th>
                <th style="text-align:center;">Billed Qty</th>
                <th style="text-align:center;">Prev. Returned</th>
                <th style="text-align:center;">Stock To Add</th>
              </tr>
            </thead>
            <tbody>
              ${skuEntries.map(s => {
                const retQ = retByProd.get(s.product_id) || 0;
                const netAdd = Math.max(0, s.sold_qty - retQ);
                return `
                  <tr>
                    <td style="white-space:nowrap;"><span class="badge badge-purple" style="font-family:monospace;">${esc(s.sku)}</span></td>
                    <td style="min-width:160px;">
                      <div style="font-weight:700;">${esc(s.name)}</div>
                      ${s.serials.length > 0 ? `<div style="font-size:10.5px;color:var(--text3);">S/N: ${esc(s.serials.join(", "))}</div>` : ''}
                    </td>
                    <td style="text-align:center;white-space:nowrap;">${s.sold_qty}</td>
                    <td style="text-align:center;white-space:nowrap;color:${retQ > 0 ? 'var(--warning)' : 'var(--text3)'};">${retQ}</td>
                    <td style="text-align:center;white-space:nowrap;font-weight:800;color:var(--success);">+${netAdd} NOS</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      previewHtml = `<div style="font-size:11.5px;color:var(--text2);background:var(--bg-secondary);padding:8px 12px;border-radius:6px;border:1px solid var(--border);">ℹ️ This is a custom / non-inventory invoice (no tracked SKU stock to restore). Invoice &amp; status will be marked Cancelled.</div>`;
    }
    if (customItems.length > 0 && skuEntries.length > 0) {
      previewHtml += `<div style="font-size:11px;color:var(--text3);margin-top:6px;">+ ${customItems.length} custom non-inventory line item(s) without tracked stock.</div>`;
    }
  } catch (_) {
    previewHtml = `<div style="font-size:11.5px;color:var(--text2);padding:8px;border:1px solid var(--border);border-radius:6px;">Inventory stock for all linked SKUs will be restored automatically on confirmation.</div>`;
  }
  if (previewEl) previewEl.innerHTML = previewHtml;

  const reasonInp = overlay.querySelector("#cancelInvReasonInp");
  if (reasonInp) reasonInp.focus();

  overlay.querySelector("#cancelInvoiceForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const reason = (reasonInp?.value || "").trim();
    if (!reason) {
      showToast("Please enter a description / reason for cancelling this invoice.", "error");
      reasonInp?.focus();
      return;
    }

    const confirmedIrreversible = await confirmCancelInvoiceIrreversible(invObj, reason, hasDc);
    if (!confirmedIrreversible) {
      return;
    }

    const submitBtn = overlay.querySelector("#btnConfirmCancelInvoice");
    setButtonLoading(submitBtn, true, "Cancelling & Adjusting Stock...");

    try {
      const res = await fetch(`${API_BASE}/sales?action=cancel-invoice`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          invoice_id: invObj.id,
          cancel_reason: reason
        })
      });
      const data = await res.json();
      if (!data.success) {
        showToast(data.error || "Failed to cancel invoice", "error");
        setButtonLoading(submitBtn, false);
        return;
      }

      showToast(data.message || "Invoice cancelled & inventory adjusted!", "success");
      if (typeof onSuccess === "function") onSuccess();

      const restoredRows = Array.isArray(data.restored_items) ? data.restored_items : [];
      const cancelledDcNo = data.challan_number || (hasDc ? invObj.challan_number : null);
      const modalContent = overlay.querySelector(".modal-content");
      if (modalContent) {
        modalContent.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
            <h3 style="font-size:17px;font-weight:800;color:var(--success);margin:0;">
              ✅ Invoice #${esc(data.invoice_number || invObj.invoice_number)} Cancelled &amp; Inventory Added
            </h3>
            <button type="button" class="btn btn-sm btn-outline closeAfterCancelBtn">&times;</button>
          </div>

          <div style="background:rgba(220,38,38,0.06);border:1.5px solid rgba(220,38,38,0.35);padding:12px 14px;border-radius:8px;margin-bottom:14px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">
              <span class="badge badge-danger" style="background:#dc2626;color:#fff;font-weight:800;">❌ INVOICE CANCELLED</span>
              ${cancelledDcNo ? `<span class="badge badge-danger" style="background:#b91c1c;color:#fff;font-weight:800;">❌ DC #${esc(cancelledDcNo)} CANCELLED</span>` : ''}
              <span class="badge badge-success" style="background:#0d9488;color:#fff;font-weight:800;">📦 INVENTORY ADDED</span>
            </div>
            <div style="font-size:12.5px;color:var(--text1);"><strong>Cancellation Reason:</strong> ${esc(data.cancel_reason || reason)}</div>
          </div>

          ${restoredRows.length > 0 ? `
            <div style="font-size:12.5px;font-weight:700;color:var(--text1);margin-bottom:6px;">📦 Adjusted Inventory by SKU:</div>
            <div style="border:1px solid var(--border);border-radius:8px;overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%;margin-bottom:16px;">
              <table class="data-table compact-modal-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product</th>
                    <th style="text-align:center;">Added Back</th>
                    <th style="text-align:center;">New Store Stock</th>
                  </tr>
                </thead>
                <tbody>
                  ${restoredRows.map(r => `
                    <tr>
                      <td style="white-space:nowrap;"><span class="badge badge-purple" style="font-family:monospace;">${esc(r.sku)}</span></td>
                      <td style="font-weight:600;min-width:160px;">${esc(r.name)}</td>
                      <td style="text-align:center;white-space:nowrap;font-weight:800;color:var(--success);">+${r.restored_qty} NOS</td>
                      <td style="text-align:center;white-space:nowrap;font-weight:700;">${r.new_stock} NOS</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          ` : ''}

          <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:14px;">
            ${invObj.sale_id ? `
              <button type="button" class="btn btn-info" id="btnPrintCancelledInvNow">🧾 Print Cancelled Tax Invoice</button>
              ${cancelledDcNo ? `<button type="button" class="btn btn-primary" id="btnPrintCancelledDcNow">🚚 Print Cancelled DC</button>` : ''}
            ` : ''}
            <button type="button" class="btn btn-secondary closeAfterCancelBtn">Done</button>
          </div>
        `;

        modalContent.querySelectorAll(".closeAfterCancelBtn").forEach(b => b.addEventListener("click", closeModal));
        modalContent.querySelector("#btnPrintCancelledInvNow")?.addEventListener("click", async () => {
          const printWin = window.open("", "_blank", "width=950,height=1050");
          try {
            const r = await fetch(`${API_BASE}/sales?action=get-details&id=${invObj.sale_id}`, { headers: authHeaders() });
            const d = await r.json();
            if (d.success) {
              if (d.sale && d.sale.is_custom) printCustomInvoice(d.sale, d.items, printWin);
              else printTaxInvoice(d.sale, d.items, d.payments, d.returns, printWin);
            } else {
              if (printWin) printWin.close();
              showToast("Failed to load cancelled invoice for printing", "error");
            }
          } catch (err) {
            if (printWin) printWin.close();
            showToast("Print error: " + err.message, "error");
          }
        });
        modalContent.querySelector("#btnPrintCancelledDcNow")?.addEventListener("click", async () => {
          const printWin = window.open("", "_blank", "width=900,height=1000");
          try {
            const r = await fetch(`${API_BASE}/sales?action=get-details&id=${invObj.sale_id}`, { headers: authHeaders() });
            const d = await r.json();
            if (d.success) {
              printDeliveryChallan(d.sale, d.items, d.payments, d.returns, printWin);
            } else {
              if (printWin) printWin.close();
              showToast("Failed to load cancelled DC for printing", "error");
            }
          } catch (err) {
            if (printWin) printWin.close();
            showToast("Print error: " + err.message, "error");
          }
        });
      } else {
        closeModal();
      }
    } catch (err) {
      showToast("Cancel invoice error: " + err.message, "error");
      setButtonLoading(submitBtn, false);
    }
  });
}

// ── SubTab 3: Tax Invoices ──
async function loadInvoicesSubTab() {
  const subContent = document.getElementById("salesSubContent");
  const compId = selectedCompanyId || "all";
  if (typeof window.prefetchCompanyBankAccounts === "function") {
    window.prefetchCompanyBankAccounts("all");
  }
  const userObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = userObj && (userObj.role === "superadmin" || userObj.username === "superadmin");

  subContent.innerHTML = `
    <!-- PRODUCT, SKU, DATE RANGE & DELIVERY STATUS FILTER BAR -->
    <div class="card" style="background:linear-gradient(135deg, rgba(99,102,241,0.06), rgba(16,185,129,0.04));border:1.5px solid rgba(99,102,241,0.28);padding:14px 16px;margin-bottom:18px;border-radius:10px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;">
        <div style="flex:1.4;min-width:240px;">
          <label for="invProductSkuFilterInp" style="display:block;font-size:12px;font-weight:800;color:var(--text1);margin-bottom:4px;">
            📦 Find Buyers by Product / SKU
          </label>
          <input type="text" id="invProductSkuFilterInp" list="invProductSkuDatalist" class="form-input" placeholder="🔍 Enter SKU (e.g. SKU-001), Product Name, Brand, Model, Serial #..." style="width:100%;height:36px;box-sizing:border-box;padding:6px 12px;font-size:12.5px;font-weight:600;border:1.5px solid rgba(99,102,241,0.4);border-radius:8px;">
          <datalist id="invProductSkuDatalist"></datalist>
        </div>

        <div style="display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap;">
          <div>
            <label for="invFromDateFilter" style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;">📅 From Date</label>
            <input type="date" id="invFromDateFilter" class="form-input" style="width:auto;min-width:138px;height:36px;box-sizing:border-box;padding:6px 10px;font-size:12.5px;border-radius:8px;">
          </div>
          <div>
            <label for="invToDateFilter" style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;">📅 To Date</label>
            <input type="date" id="invToDateFilter" class="form-input" style="width:auto;min-width:138px;height:36px;box-sizing:border-box;padding:6px 10px;font-size:12.5px;border-radius:8px;">
          </div>
          <div>
            <label for="invDeliveryStatusFilter" style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;">🚚 Delivery Status (by DC)</label>
            <select id="invDeliveryStatusFilter" class="form-select" style="width:auto;min-width:185px;height:36px;box-sizing:border-box;padding:6px 10px;font-size:12.5px;font-weight:600;border-radius:8px;">
              <option value="all">📋 All Deliveries (All)</option>
              <option value="pending">⏳ Pending Deliveries (No DC)</option>
              <option value="delivered">🚚 Delivered (DC Raised)</option>
            </select>
          </div>
          <button type="button" id="invClearProdSkuBtn" class="btn btn-sm btn-secondary" style="display:none;padding:6px 12px;font-weight:700;white-space:nowrap;height:36px;box-sizing:border-box;">✕ Clear Filters</button>
        </div>
      </div>
      <div id="invBuyerMatchSummary" style="display:none;margin-top:10px;padding-top:10px;border-top:1px dashed rgba(99,102,241,0.25);font-size:12px;"></div>
    </div>

    ${isSuper ? `
      <div id="invModAlertConfigBar" class="card" style="background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.35);padding:10px 14px;margin-bottom:18px;border-radius:10px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div style="font-size:12px;color:var(--text1);">
          🔔 <strong>Invoice / DC Edit Alert Email:</strong>
          <span id="invModAlertStatusText" style="color:var(--text2);">Loading notification settings...</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <input type="email" id="invModAlertEmailInp" class="form-input" value="info@manageetha.in" placeholder="info@manageetha.in" style="padding:5px 10px;font-size:12px;min-width:220px;">
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--text2);cursor:pointer;">
            <input type="checkbox" id="invModAlertAlwaysCcChk" style="width:14px;height:14px;"> Always CC
          </label>
          <button type="button" id="btnSaveInvModAlertEmail" class="btn btn-sm btn-warning" style="font-weight:700;padding:5px 12px;font-size:11.5px;">💾 Save Alert Email</button>
        </div>
      </div>
    ` : ''}

    <!-- SECTION 1: PENDING DELIVERY CHALLANS & ORDERS (WAITING FOR DC OR TAX INVOICE) -->
    <div class="card mb-24" style="background:var(--bg-secondary);border:1px solid var(--border);padding:16px;margin-bottom:24px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:12px;">
        <h4 style="font-size:15px;font-weight:700;color:var(--primary);margin:0;">🚛 Orders &amp; Sales (Raise Delivery Challan / Tax Invoice on Demand)</h4>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <input type="text" id="pendingDcSearchInp" class="form-input" placeholder="🔍 Search Order / DC #, Customer, Phone, SKU, Product..." style="padding:5px 10px;font-size:12px;border-radius:6px;width:300px;max-width:100%;">
          <span class="badge badge-warning" style="font-size:12px;">Raise DC &amp; Tax Invoice on Demand</span>
        </div>
      </div>
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order / DC No</th>
              <th>Company</th>
              <th>Order Date</th>
              <th>Customer &amp; Phone</th>
              <th>Products &amp; SKU</th>
              <th>Supply Type</th>
              <th>Grand Total</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="pendingDcsTableBody">
            <tr><td colspan="8" style="text-align:center;padding:16px;"><div class="spinner"></div> Loading orders &amp; pending Delivery Challans...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px 0;flex-wrap:wrap;gap:8px;">
        <div id="pendingDcsInfo"></div>
        <div id="pendingDcsPagination" class="pagination"></div>
      </div>
    </div>

    <!-- SECTION 2: RAISED TAX INVOICES & CUSTOM INVOICES -->
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
      <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">🧾 Raised Tax Invoices &amp; Custom Invoices</h3>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">
        <button class="btn btn-primary" id="btnCreateCustomInvoice" style="background:linear-gradient(135deg,#4f46e5,#3b82f6);color:#fff;font-weight:600;height:36px;box-sizing:border-box;padding:0 14px;border-radius:6px;box-shadow:0 2px 4px rgba(79,70,229,0.25);transition:all 0.15s ease;display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap;flex-shrink:0;">➕ Create Custom Invoice</button>
        <select id="invCancelStatusFilter" class="form-select" style="width:auto;min-width:160px;height:36px;box-sizing:border-box;flex-shrink:0;padding:6px 10px;font-size:12.5px;font-weight:600;border-radius:6px;" title="Filter by invoice cancellation status">
          <option value="all">📋 All Invoices</option>
          <option value="active">✅ Active Invoices</option>
          <option value="cancelled">❌ Cancelled Invoices</option>
        </select>
        <input type="text" id="invSearchInp" class="form-input" placeholder="🔍 Search Invoice #, Customer, Phone, SKU..." style="width:265px;max-width:100%;height:36px;box-sizing:border-box;padding:6px 12px;font-size:12.5px;border-radius:6px;">
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Invoice No</th>
            <th>Company</th>
            <th>Date</th>
            <th>Customer &amp; Phone</th>
            <th>Products &amp; SKU</th>
            <th>Grand Total</th>
            <th>Paid Amount</th>
            <th>Pending Balance</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="invTableBody">
          <tr><td colspan="10" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading invoices...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="invoicesInfo"></div>
      <div id="invoicesPagination" class="pagination"></div>
    </div>
  `;

  const seenDatalistOpts = new Map();
  let dlFetchController = null;
  let dlFetchTimer = null;
  let dlFetchedInitial = false;

  function renderSkuDatalistDom() {
    const dl = document.getElementById("invProductSkuDatalist");
    if (!dl) return;
    dl.innerHTML = Array.from(seenDatalistOpts.values()).slice(0, 250).join("");
  }

  function appendProductSkuDatalistRows(rows) {
    let added = false;
    (rows || []).forEach(row => {
      (row.items_summary || []).forEach(it => {
        const sku = (it.display_sku || it.sku || '').trim();
        const name = (it.product_name || it.description || '').trim();
        if (sku && !seenDatalistOpts.has(`s:${sku.toLowerCase()}`) && seenDatalistOpts.size < 250) {
          seenDatalistOpts.set(`s:${sku.toLowerCase()}`, `<option value="${esc(sku)}">${esc(name ? `${sku} — ${name}` : sku)}</option>`);
          added = true;
        }
        if (name && !seenDatalistOpts.has(`n:${name.toLowerCase()}`) && seenDatalistOpts.size < 250) {
          seenDatalistOpts.set(`n:${name.toLowerCase()}`, `<option value="${esc(name)}">${esc(sku ? `${name} (${sku})` : name)}</option>`);
          added = true;
        }
      });
    });
    if (added) renderSkuDatalistDom();
  }

  async function lazySuggestSkuProducts(queryText = "") {
    if (dlFetchController) {
      try { dlFetchController.abort(); } catch (_) {}
    }
    dlFetchController = new AbortController();
    try {
      const url = `${API_BASE}/inventory?action=products&company_id=${compId}&page=1&limit=25&search=${encodeURIComponent(queryText.trim())}`;
      const r = await fetch(url, { headers: authHeaders(), signal: dlFetchController.signal });
      const d = await r.json();
      if (d.success && Array.isArray(d.products)) {
        let added = false;
        d.products.forEach(p => {
          const sku = (p.sku || (p.id ? `SKU-${p.id}` : '')).trim();
          const name = (p.name || '').trim();
          if (sku && !seenDatalistOpts.has(`s:${sku.toLowerCase()}`) && seenDatalistOpts.size < 250) {
            seenDatalistOpts.set(`s:${sku.toLowerCase()}`, `<option value="${esc(sku)}">${esc(name ? `${sku} — ${name}` : sku)}</option>`);
            added = true;
          }
          if (name && !seenDatalistOpts.has(`n:${name.toLowerCase()}`) && seenDatalistOpts.size < 250) {
            seenDatalistOpts.set(`n:${name.toLowerCase()}`, `<option value="${esc(name)}">${esc(sku ? `${name} (${sku})` : name)}</option>`);
            added = true;
          }
        });
        if (added) renderSkuDatalistDom();
      }
    } catch (_) {}
  }

  function getActiveGlobalFilters() {
    return {
      skuQ: (document.getElementById("invProductSkuFilterInp")?.value || "").trim(),
      fromDate: document.getElementById("invFromDateFilter")?.value || "",
      toDate: document.getElementById("invToDateFilter")?.value || "",
      deliveryStatus: document.getElementById("invDeliveryStatusFilter")?.value || "all"
    };
  }

  function hasRowRaisedDc(row) {
    return Boolean(row && row.challan_number && String(row.challan_number).trim() !== "" && String(row.challan_number).toLowerCase() !== "null");
  }

  let buyerSummaryController = null;
  async function updateGlobalProductBuyerSummary() {
    const clearBtn = document.getElementById("invClearProdSkuBtn");
    const summaryEl = document.getElementById("invBuyerMatchSummary");
    const filters = getActiveGlobalFilters();
    const q = filters.skuQ;
    const anyFilterActive = Boolean(q || filters.fromDate || filters.toDate || filters.deliveryStatus !== "all");
    if (clearBtn) clearBtn.style.display = anyFilterActive ? "inline-flex" : "none";
    if (!summaryEl) return;

    if (buyerSummaryController) {
      try { buyerSummaryController.abort(); } catch (_) {}
      buyerSummaryController = null;
    }

    if (!anyFilterActive) {
      summaryEl.style.display = "none";
      summaryEl.innerHTML = "";
      return;
    }

    buyerSummaryController = new AbortController();
    const params = new URLSearchParams({
      action: "buyer-summary",
      company_id: String(compId),
      delivery_status: filters.deliveryStatus || "all"
    });
    if (q) params.set("sku_q", q);
    if (filters.fromDate) params.set("from_date", filters.fromDate);
    if (filters.toDate) params.set("to_date", filters.toDate);

    try {
      const res = await fetch(`${API_BASE}/sales?${params.toString()}`, {
        headers: authHeaders(),
        signal: buyerSummaryController.signal
      });
      const d = await res.json();
      if (!d.success) return;

      const buyers = d.buyers || [];
      const invCount = d.invoice_count || 0;
      const openCount = d.pending_order_count || 0;
      const deliveredCount = d.delivered_count || 0;
      const pendingDeliveryCount = d.pending_delivery_count || 0;
      const totalUnits = d.total_units || 0;
      const customerCount = d.customer_count ?? buyers.length;

      summaryEl.style.display = "block";
      if (invCount === 0 && openCount === 0) {
        summaryEl.innerHTML = `<span style="color:var(--danger);font-weight:700;">No orders or invoices found matching the selected filters.</span>`;
        return;
      }

      const buyerChips = q ? buyers.slice(0, 12).map(b => `
        <span style="display:inline-flex;align-items:center;gap:5px;background:var(--bg-secondary);border:1px solid rgba(99,102,241,0.3);border-radius:20px;padding:3px 10px;font-size:11.5px;">
          <strong>${esc(b.name)}</strong>
          ${b.phone ? `<span style="color:var(--text3);">(${esc(b.phone)})</span>` : ''}
          <span class="badge badge-purple" style="font-size:10px;padding:0 5px;">${b.qty} qty</span>
          <span style="font-size:10.5px;color:var(--primary);font-family:monospace;">${esc((b.docs || []).slice(0, 2).join(', '))}${(b.docs || []).length > 2 ? ` +${b.docs.length - 2}` : ''}</span>
        </span>
      `).join("") : "";

      summaryEl.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;${q ? 'margin-bottom:6px;' : ''}">
          <span class="badge badge-success" style="font-size:11.5px;">👥 ${customerCount} Customer${customerCount !== 1 ? 's' : ''}</span>
          <span class="badge badge-info" style="font-size:11.5px;">🧾 ${invCount} Invoice${invCount !== 1 ? 's' : ''}</span>
          <span class="badge badge-warning" style="font-size:11.5px;">🚛 ${openCount} Open Order${openCount !== 1 ? 's' : ''}</span>
          <span class="badge badge-purple" style="font-size:11.5px;">🚚 Delivered (DC): ${deliveredCount}</span>
          <span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;font-size:11.5px;font-weight:700;">⏳ Pending Delivery (No DC): ${pendingDeliveryCount}</span>
          ${q ? `<span style="font-weight:700;color:var(--text2);">Total Units Sold: ${totalUnits}</span>` : ''}
        </div>
        ${q ? `
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${buyerChips}
            ${customerCount > 12 ? `<span style="font-size:11px;color:var(--text3);align-self:center;">+${customerCount - 12} more buyers listed below...</span>` : ''}
          </div>
        ` : ''}
      `;
    } catch (e) {
      if (e && e.name !== "AbortError") {
        console.warn("Buyer summary error:", e);
      }
    }
  }

  let pendingPageMap = new Map();
  let invPageMap = new Map();
  let pendingDcSearchTimer = null;
  let invSearchTimer = null;
  let globalFilterTimer = null;

  const pendingDcsPager = window.createServerPagedTable({
    tbody: "pendingDcsTableBody",
    paginationContainer: "pendingDcsPagination",
    infoContainer: "pendingDcsInfo",
    pageSize: 10,
    emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:16px;color:var(--text3);">No matching pending orders / Delivery Challans found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const filters = getActiveGlobalFilters();
      const q = (document.getElementById("pendingDcSearchInp")?.value || "").trim();
      const params = new URLSearchParams({
        action: "pending-dcs",
        company_id: String(compId),
        page: String(page),
        limit: String(limit),
        delivery_status: filters.deliveryStatus || "all"
      });
      if (q) params.set("search", q);
      if (filters.skuQ) params.set("sku_q", filters.skuQ);
      if (filters.fromDate) params.set("from_date", filters.fromDate);
      if (filters.toDate) params.set("to_date", filters.toDate);

      const res = await fetch(`${API_BASE}/sales?${params.toString()}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch pending orders");
      const rows = data.pending_dcs || data.sales || [];
      return {
        items: rows,
        total: data.pagination?.total ?? rows.length,
        meta: data
      };
    },
    onDataLoaded: (meta, items) => {
      appendProductSkuDatalistRows(items);
    },
    renderRow: (s) => {
      const filters = getActiveGlobalFilters();
      const q = (document.getElementById("pendingDcSearchInp")?.value || "").toLowerCase().trim();
      const activeHighlightQ = filters.skuQ.toLowerCase() || q;
      const hasDc = hasRowRaisedDc(s);
      const pGrand = parseFloat(s.grand_total || 0);
      const pPaid = parseFloat(s.paid_amount || 0);
      const pPending = Math.max(0, pGrand - pPaid);
      const isFullyPaid = pPending <= 0.01;
      const canRaiseDirectDc = isFullyPaid || isSuper;
      const dcBadge = hasDc
        ? `<span class="badge badge-purple" style="font-weight:700;">DC #${esc(s.challan_number)}</span><div style="margin-top:4px;"><span class="badge badge-success" style="font-size:10px;font-weight:700;">🚚 Delivered</span></div>`
        : `<span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;font-weight:700;">Order #${esc(s.id)} (DC Pending)</span>`;

      return `
        <tr>
          <td>${dcBadge}</td>
          <td><span class="badge badge-outline">${esc(s.company_name || 'Main')}</span></td>
          <td>${formatDate(s.sale_date)}</td>
          <td>
            <div style="font-weight:600;color:var(--text1);">${esc(s.customer_name || 'Counter Customer')}</div>
            <div style="font-size:11px;color:var(--text3);">${esc(s.cell_phone || '')}</div>
          </td>
          <td>${renderItemsSummaryChipsHtml(s.items_summary, activeHighlightQ)}</td>
          <td><span class="badge badge-info">${esc(s.supply_type || 'Direct Sale')}</span></td>
          <td style="font-weight:700;color:var(--primary);">
            ${formatCurrency(s.grand_total)}
            ${parseFloat(s.discount_amount || 0) > 0 ? `<div style="font-size:10.5px;color:var(--warning);font-weight:600;">(-${formatCurrency(s.discount_amount)} disc)</div>` : ''}
          </td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${hasDc ? `
                <button class="btn btn-sm btn-primary printPendingDcBtn" data-saleid="${s.id}">
                  🚚 Print DC
                </button>
              ` : (canRaiseDirectDc ? `
                <button class="btn btn-sm btn-success raiseDcBtn" data-saleid="${s.id}" style="background:linear-gradient(135deg,#059669,#10b981);color:#fff;border:none;font-weight:700;" title="${(!isFullyPaid && isSuper) ? `Superadmin Override: Pending Balance of ${formatCurrency(pPending)}` : 'Generate Delivery Challan (Fully Paid)'}">
                  🚚 Raise DC${(!isFullyPaid && isSuper) ? ' (Superadmin)' : ''}
                </button>
              ` : `
                <button class="btn btn-sm btn-outline-secondary" disabled title="Tax Invoice must be raised first before issuing Delivery Challan when there is a pending balance of ${formatCurrency(pPending)} (Only Superadmin can bypass)" style="cursor:not-allowed;opacity:0.65;font-weight:600;font-size:11.5px;">
                  🔒 DC Locked (Invoice Required)
                </button>
              `)}
              <button class="btn btn-sm btn-info raiseTaxInvBtn" data-saleid="${s.id}" style="background:linear-gradient(135deg,#4f46e5,#3b82f6);color:#fff;border:none;font-weight:700;">
                🧾 Raise Tax Invoice
              </button>
              ${hasDc ? `<button class="btn btn-sm btn-warning editPendingDcBtn" data-saleid="${s.id}" style="background:linear-gradient(135deg, #f59e0b, #d97706);color:#000;font-weight:700;border:none;" title="${isSuper ? 'Edit Delivery Challan' : 'Edit Delivery Challan (DC # locked)'}">✏️ Edit DC</button>` : ''}
              ${isSuper ? `<button class="btn btn-sm btn-danger deleteSaleDcBtn" data-saleid="${s.id}" data-dcno="${esc(s.challan_number || ('Order #' + s.id))}">🗑️ Delete</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    },
    onRender: (items) => {
      pendingPageMap = new Map((items || []).map(x => [String(x.id), x]));
      const pendingTbody = document.getElementById("pendingDcsTableBody");
      if (!pendingTbody) return;

      const refreshBoth = () => {
        pendingDcsPager.reload(pendingDcsPager.getCurrentPage());
        invPager.reload(invPager.getCurrentPage());
        updateGlobalProductBuyerSummary();
      };

      pendingTbody.querySelectorAll(".editPendingDcBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          openEditDcModal(btn.dataset.saleid, refreshBoth);
        });
      });

      pendingTbody.querySelectorAll(".raiseDcBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const saleObj = pendingPageMap.get(String(btn.dataset.saleid));
          if (saleObj) openRaiseDcModal(saleObj, refreshBoth);
        });
      });

      pendingTbody.querySelectorAll(".printPendingDcBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const sId = btn.dataset.saleid;
          if (!sId) return;
          const printWin = window.open('', '_blank', 'width=900,height=1000');
          if (printWin) {
            try { printWin.document.write("<html><body style='font-family:sans-serif;text-align:center;padding:50px;color:#15803d;'><h2>⏳ Loading Delivery Challan...</h2></body></html>"); } catch (e) { }
          }
          setButtonLoading(btn, true, "Loading...");
          try {
            const r = await fetch(`${API_BASE}/sales?action=get-details&id=${sId}`, { headers: authHeaders() });
            const d = await r.json();
            if (d.success) {
              printDeliveryChallan(d.sale, d.items, d.payments, d.returns, printWin);
            } else {
              if (printWin) printWin.close();
              showToast("Failed to fetch DC details", "error");
            }
          } catch (e) {
            if (printWin) printWin.close();
            showToast("Failed to fetch DC details", "error");
          } finally {
            setButtonLoading(btn, false);
          }
        });
      });

      pendingTbody.querySelectorAll(".raiseTaxInvBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const saleObj = pendingPageMap.get(String(btn.dataset.saleid));
          if (saleObj) openRaiseInvoiceModal(saleObj, refreshBoth);
        });
      });

      pendingTbody.querySelectorAll(".deleteSaleDcBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const sId = btn.dataset.saleid;
          const dcNo = btn.dataset.dcno;
          if (!sId) return;
          const confirmed = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete ${dcNo}?`,
                subtitle: "Superadmin permanent deletion — review impact carefully.",
                itemLabel: `${dcNo} (Sale ID #${sId})`,
                warnings: [
                  { lead: "Cannot be undone or reverted:", text: "Permanently deletes this order / Delivery Challan along with all linked line items, payment receipts, return records, and any linked invoice." },
                  { lead: "Inventory stock adjustment:", text: "Any product quantities deducted by this order (not already returned or cancelled) will be added back to inventory." },
                  { lead: "Audit alert:", text: "This deletion is logged and a critical notification is dispatched to Superadmin, Storeadmin & Accounts." }
                ],
                confirmText: "🗑️ OK, Delete Permanently"
              })
            : confirm(`Are you sure you want to delete ${dcNo}?\nThis action cannot be undone.`);
          if (!confirmed) return;

          setButtonLoading(btn, true, "Deleting...");
          try {
            const res = await fetch(`${API_BASE}/sales?action=delete-dc&id=${sId}`, {
              method: "POST",
              headers: authHeaders()
            });
            const data = await res.json();
            if (data.success) {
              showToast(data.message || "Record deleted successfully!", "success");
              refreshBoth();
            } else {
              showToast(data.error || "Failed to delete record", "error");
              setButtonLoading(btn, false);
            }
          } catch (err) {
            showToast("Delete error: " + err.message, "error");
            setButtonLoading(btn, false);
          }
        });
      });
    }
  });

  const invPager = window.createServerPagedTable({
    tbody: "invTableBody",
    paginationContainer: "invoicesPagination",
    infoContainer: "invoicesInfo",
    pageSize: 10,
    emptyHtml: `<tr><td colspan="10" style="text-align:center;padding:20px;color:var(--text3);">No invoices found matching filters.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const filters = getActiveGlobalFilters();
      const q = (document.getElementById("invSearchInp")?.value || "").trim();
      const invoiceStatus = document.getElementById("invCancelStatusFilter")?.value || "all";
      const params = new URLSearchParams({
        action: "invoices-list",
        company_id: String(compId),
        page: String(page),
        limit: String(limit),
        delivery_status: filters.deliveryStatus || "all",
        invoice_status: invoiceStatus
      });
      if (q) params.set("search", q);
      if (filters.skuQ) params.set("sku_q", filters.skuQ);
      if (filters.fromDate) params.set("from_date", filters.fromDate);
      if (filters.toDate) params.set("to_date", filters.toDate);

      const res = await fetch(`${API_BASE}/sales?${params.toString()}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch invoices");
      const rows = data.invoices || [];
      return {
        items: rows,
        total: data.pagination?.total ?? rows.length,
        meta: data
      };
    },
    onDataLoaded: (meta, items) => {
      appendProductSkuDatalistRows(items);
    },
    renderRow: (i) => {
      const filters = getActiveGlobalFilters();
      const query = (document.getElementById("invSearchInp")?.value || "").toLowerCase().trim();
      const activeHighlightQ = filters.skuQ.toLowerCase() || query;
      const paid = parseFloat(i.paid_amount || 0);
      const grand = parseFloat(i.grand_total || 0);
      const pending = Math.max(0, grand - paid);
      const isPaid = pending <= 0.01;
      const isEligibleForDc = pending <= 10000;
      const isCounterSale = i.party_type === 'counter' || (i.customer_name && String(i.customer_name).trim().toLowerCase() === 'counter customer');
      const hasDc = hasRowRaisedDc(i);
      const isCancelled = Boolean(i.is_cancelled || i.cancelled || String(i.status || '').toLowerCase() === 'cancelled');
      const cancelReason = String(i.cancel_reason || '').trim();
      const isInvAdded = Boolean(i.inventory_restored || isCancelled);
      const showPrintDcBtn = !i.is_custom && !isCounterSale && hasDc;
      const showRaiseDcBtn = !isCancelled && !i.is_custom && !isCounterSale && !hasDc && i.sale_id;
      const hasInvoiceNo = i.invoice_number && String(i.invoice_number).trim() !== '';

      const custPhone = i.customer_phone || i.cell_phone || '';
      const pTypeKey = String(i.party_type || (isCounterSale ? 'counter' : 'customer')).toLowerCase();
      const pTypeLabel = pTypeKey === 'counter' ? '⚡ Counter' : (pTypeKey === 'dealer' ? '🏢 Dealer' : (pTypeKey === 'supplier' ? '🏭 Supplier' : '👤 Customer'));
      const bTypeLabel = i.billing_type || i.supply_type || 'Direct Sale';
      const dcDeliveryBadge = hasDc
        ? (isCancelled
            ? `<span class="badge badge-danger" style="font-size:10px;padding:1px 6px;font-weight:700;background:#dc2626;color:#fff;" title="Delivery Challan #${esc(i.challan_number)} cancelled">🚚 DC #${esc(i.challan_number)} • ❌ Cancelled</span>`
            : `<span class="badge badge-success" style="font-size:10px;padding:1px 6px;font-weight:700;" title="Delivery Challan #${esc(i.challan_number)} raised — Delivered">🚚 DC #${esc(i.challan_number)} • Delivered</span>`)
        : `<span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;font-weight:700;font-size:10px;padding:1px 7px;" title="Delivery Challan not raised yet">DC Pending</span>`;

      return `
        <tr ${isCancelled ? 'style="background:rgba(220,38,38,0.045);"' : ''}>
          <td>
            <span class="badge badge-purple" ${isCancelled ? 'style="text-decoration:line-through;opacity:0.85;"' : ''}>${esc(i.invoice_number || 'N/A')}</span>
            ${isCancelled ? `<span class="badge badge-danger" style="margin-left:4px;font-size:10px;background:#dc2626;color:#fff;font-weight:800;">❌ CANCELLED</span>` : ''}
            ${i.is_custom ? `<span class="badge badge-info" style="margin-left:4px;font-size:10px;text-transform:uppercase;">${esc(i.custom_type || 'Custom')}</span>` : ''}
            ${i.is_manual_number ? `<span class="badge badge-warning" style="margin-left:4px;font-size:9.5px;" title="Manual Invoice # Override">Manual</span>` : ''}
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">
              ${!i.is_custom ? dcDeliveryBadge : (hasDc ? dcDeliveryBadge : '')}
              ${(isCancelled && isInvAdded) ? `<span class="badge badge-success" style="font-size:10px;padding:1px 6px;background:#0d9488;color:#fff;font-weight:700;">📦 Inventory Added</span>` : ''}
              <span class="badge badge-outline" style="font-size:10px;padding:1px 6px;">${pTypeLabel}</span>
              <span class="badge badge-outline" style="font-size:10px;padding:1px 6px;color:var(--primary);border-color:rgba(99,102,241,0.35);" title="Series: ${esc(i.series_key || 'all::all')}">${esc(bTypeLabel)}</span>
            </div>
          </td>
          <td><span class="badge badge-outline" style="font-weight:600;">${esc(i.company_name || 'Main')}</span></td>
          <td>${formatDate(i.invoice_date)}</td>
          <td>
            <div style="font-weight:600;color:var(--text1);">${esc(i.customer_name || 'Counter Customer')}</div>
            ${custPhone ? `<div style="font-size:11px;color:var(--text3);">📞 ${esc(custPhone)}</div>` : ''}
          </td>
          <td>${renderItemsSummaryChipsHtml(i.items_summary, activeHighlightQ)}</td>
          <td style="font-weight:700;color:var(--text1);">
            ${formatCurrency(grand)}
            ${parseFloat(i.discount_amount || 0) > 0 ? `<div style="font-size:10.5px;color:var(--warning);font-weight:600;">(-${formatCurrency(i.discount_amount)} disc)</div>` : ''}
          </td>
          <td style="font-weight:700;color:var(--success);">${formatCurrency(paid)}</td>
          <td style="font-weight:700;color:${pending > 0 ? 'var(--danger)' : 'var(--success)'};">
            ${formatCurrency(pending)}
          </td>
          <td>
            ${isCancelled ? `
              <div style="display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                  <span class="badge badge-danger" style="background:#dc2626;color:#fff;font-weight:800;">❌ Cancelled</span>
                  ${isInvAdded ? `<span class="badge badge-success" style="background:#0d9488;color:#fff;font-weight:700;">📦 Inventory Added</span>` : ''}
                </div>
                ${cancelReason ? `<div style="font-size:11px;color:#b91c1c;font-weight:600;max-width:220px;white-space:normal;word-break:break-word;line-height:1.3;">Reason: ${esc(cancelReason)}</div>` : ''}
                ${(i.cancelled_by_name || i.cancelled_at) ? `<div style="font-size:10px;color:var(--text3);">${i.cancelled_by_name ? `By ${esc(i.cancelled_by_name)}` : ''}${i.cancelled_by_name && i.cancelled_at ? ' • ' : ''}${i.cancelled_at ? formatDate(i.cancelled_at) : ''}</div>` : ''}
                <div style="font-size:10px;color:var(--text3);">Bill: ${isPaid ? 'Paid' : (paid > 0 ? 'Part Paid' : 'Unpaid')}</div>
              </div>
            ` : `
              <span class="badge ${isPaid ? 'badge-success' : (paid > 0 ? 'badge-warning' : 'badge-danger')}">
                ${isPaid ? 'Fully Paid ✅' : (paid > 0 ? 'Part Paid ⏳' : 'Unpaid ⚠️')}
              </span>
              ${i.return_count > 0 ? `<span class="badge badge-danger" style="margin-left:4px;background:#dc3545;color:#fff;" title="Total refunded: ₹${parseFloat(i.total_refunded || 0).toFixed(2)}">↩️ Returned (${i.return_count})</span>` : ''}
            `}
          </td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              ${hasInvoiceNo ? `<button class="btn btn-sm btn-info printInvFromInvBtn" data-saleid="${i.sale_id}">🧾 Print Tax Invoice</button>` : ''}
              ${showPrintDcBtn ? `<button class="btn btn-sm btn-primary printDcFromInvBtn" data-saleid="${i.sale_id}">🚚 Print DC</button>` : ''}
              ${showRaiseDcBtn ? (
                (isEligibleForDc || isSuper) ? `
                  <button class="btn btn-sm btn-success raiseDcFromInvBtn" data-sale='${JSON.stringify({ id: i.sale_id, customer_name: i.customer_name, cell_phone: custPhone, grand_total: grand, paid_amount: paid, company_id: i.company_id, sale_date: i.invoice_date, invoice_number: i.invoice_number }).replace(/'/g, "&apos;")}' style="background:linear-gradient(135deg,#059669,#10b981);color:#fff;border:none;font-weight:700;" title="${(!isEligibleForDc && isSuper) ? `Superadmin Override: Pending Balance of ${formatCurrency(pending)} (> ₹10,000)` : 'Generate Delivery Challan'}">
                    🚚 Raise DC${(!isEligibleForDc && isSuper) ? ' (Superadmin)' : ''}
                  </button>
                ` : `
                  <button class="btn btn-sm btn-outline-danger" disabled title="Cannot issue Delivery Challan: Outstanding balance of ${formatCurrency(pending)} exceeds ₹10,000 threshold. (Only Superadmin can bypass)" style="cursor:not-allowed;opacity:0.75;font-weight:600;font-size:11.5px;">
                    🔒 DC Locked (Bal: ${formatCurrency(pending)})
                  </button>
                `
              ) : ''}
              ${(!isCancelled && pending > 0) ? `<button class="btn btn-sm btn-success recordPayInvBtn" data-saleid="${i.sale_id}">💳 Record Payment</button>` : ''}
              ${!isCancelled ? `<button class="btn btn-sm btn-warning editInvBtn" data-invid="${i.id}" data-saleid="${i.sale_id || ''}" style="background:linear-gradient(135deg, #f59e0b, #d97706);color:#000;font-weight:700;border:none;" title="${isSuper ? 'Edit Tax Invoice' : 'Edit Tax Invoice (Invoice # locked)'}">✏️ Edit Invoice</button>` : ''}
              ${(!isCancelled && hasDc) ? `<button class="btn btn-sm btn-outline-warning editDcFromInvBtn" data-saleid="${i.sale_id}" style="font-weight:700;" title="${isSuper ? 'Edit Delivery Challan' : 'Edit Delivery Challan (DC # locked)'}">✏️ Edit DC</button>` : ''}
              ${!isCancelled
                ? `<button class="btn btn-sm btn-danger cancelInvBtn" data-invid="${i.id}" style="background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff;border:none;font-weight:700;" title="Cancel this invoice &amp; add stock back against each SKU">❌ Cancel Invoice</button>`
                : `<span class="badge badge-outline" style="color:#b91c1c;border-color:rgba(220,38,38,0.35);font-size:11px;font-weight:700;padding:4px 8px;">❌ Cancelled • Stock Added</span>`}
              ${isSuper ? `<button class="btn btn-sm btn-danger deleteInvBtn" data-invid="${i.id}" data-invno="${esc(i.invoice_number)}">🗑️ Delete</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    },
    onRender: (items) => {
      invPageMap = new Map((items || []).map(x => [String(x.id), x]));
      const tbody = document.getElementById("invTableBody");
      if (!tbody) return;

      const refreshInvoicesAndSummary = () => {
        invPager.reload(invPager.getCurrentPage());
        pendingDcsPager.reload(pendingDcsPager.getCurrentPage());
        updateGlobalProductBuyerSummary();
      };

      tbody.querySelectorAll(".cancelInvBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const invObj = invPageMap.get(String(btn.dataset.invid));
          if (invObj) openCancelInvoiceModal(invObj, refreshInvoicesAndSummary);
        });
      });

      tbody.querySelectorAll(".editInvBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          openEditInvoiceModal(btn.dataset.invid, btn.dataset.saleid, refreshInvoicesAndSummary);
        });
      });

      tbody.querySelectorAll(".editDcFromInvBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          openEditDcModal(btn.dataset.saleid, refreshInvoicesAndSummary);
        });
      });

      tbody.querySelectorAll(".raiseDcFromInvBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const saleObj = JSON.parse(btn.dataset.sale);
          openRaiseDcModal(saleObj, refreshInvoicesAndSummary);
        });
      });

      tbody.querySelectorAll(".printInvFromInvBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const sId = btn.dataset.saleid;
          if (!sId) return;
          const printWin = window.open('', '_blank', 'width=950,height=1050');
          if (printWin) {
            try { printWin.document.write("<html><body style='font-family:sans-serif;text-align:center;padding:50px;color:#4f46e5;'><h2>⏳ Loading Tax Invoice...</h2></body></html>"); } catch (e) { }
          }
          setButtonLoading(btn, true, "Loading...");
          try {
            const r = await fetch(`${API_BASE}/sales?action=get-details&id=${sId}`, { headers: authHeaders() });
            const d = await r.json();
            if (d.success) {
              if (d.sale && d.sale.is_custom) {
                printCustomInvoice(d.sale, d.items, printWin);
              } else {
                printTaxInvoice(d.sale, d.items, d.payments, d.returns, printWin);
              }
            } else {
              if (printWin) printWin.close();
              showToast("Failed to fetch Invoice details", "error");
            }
          } catch (e) {
            if (printWin) printWin.close();
            showToast("Failed to fetch Invoice details", "error");
          } finally {
            setButtonLoading(btn, false);
          }
        });
      });

      tbody.querySelectorAll(".printDcFromInvBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const sId = btn.dataset.saleid;
          if (!sId) return;
          const printWin = window.open('', '_blank', 'width=900,height=1000');
          if (printWin) {
            try { printWin.document.write("<html><body style='font-family:sans-serif;text-align:center;padding:50px;color:#15803d;'><h2>⏳ Loading Delivery Challan...</h2></body></html>"); } catch (e) { }
          }
          setButtonLoading(btn, true, "Loading...");
          try {
            const r = await fetch(`${API_BASE}/sales?action=get-details&id=${sId}`, { headers: authHeaders() });
            const d = await r.json();
            if (d.success) {
              printDeliveryChallan(d.sale, d.items, d.payments, d.returns, printWin);
            } else {
              if (printWin) printWin.close();
              showToast("Failed to fetch DC details", "error");
            }
          } catch (e) {
            if (printWin) printWin.close();
            showToast("Failed to fetch DC details", "error");
          } finally {
            setButtonLoading(btn, false);
          }
        });
      });

      tbody.querySelectorAll(".recordPayInvBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          openRecordPaymentModal(btn.dataset.saleid, refreshInvoicesAndSummary);
        });
      });

      tbody.querySelectorAll(".deleteInvBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const invId = btn.dataset.invid;
          const invNo = btn.dataset.invno;
          if (!invId) return;
          const confirmed = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Invoice #${invNo}?`,
                subtitle: "Superadmin permanent deletion — this affects invoice numbering & accounting.",
                itemLabel: `Invoice #${invNo} (ID #${invId})`,
                warnings: [
                  { lead: "Cannot be undone or reverted:", text: "Permanently removes this Invoice along with its linked sale items, payment receipts, returns, and underlying sale record." },
                  { lead: "Automatic series re-sequencing:", text: "All subsequent active invoice numbers in this branch series will be automatically shifted and re-sequenced to stay gapless." },
                  { lead: "Inventory & alternative:", text: "Unrestored SKU quantities will be restored to store stock. To keep the invoice number and GST audit trail intact without shifting later invoices, click Cancel and use \"Cancel Invoice\" instead." }
                ],
                confirmText: "🗑️ OK, Delete & Re-sequence"
              })
            : confirm(`Are you sure you want to delete Invoice ${invNo}?\nRemaining invoices will be automatically re-sequenced based on previous invoices.`);
          if (!confirmed) return;

          setButtonLoading(btn, true, "Deleting...");
          try {
            const res = await fetch(`${API_BASE}/sales?action=delete-invoice&id=${invId}`, {
              method: "POST",
              headers: authHeaders()
            });
            const data = await res.json();
            if (data.success) {
              showToast(data.message || "Invoice deleted and re-sequenced successfully!", "success");
              refreshInvoicesAndSummary();
            } else {
              showToast(data.error || "Failed to delete invoice", "error");
              setButtonLoading(btn, false);
            }
          } catch (err) {
            showToast("Delete invoice error: " + err.message, "error");
            setButtonLoading(btn, false);
          }
        });
      });
    }
  });

  const triggerAllInvoiceFilters = () => {
    pendingDcsPager.reload(1);
    invPager.reload(1);
    updateGlobalProductBuyerSummary();
  };

  const skuInpEl = document.getElementById("invProductSkuFilterInp");
  skuInpEl?.addEventListener("focus", () => {
    if (!dlFetchedInitial) {
      dlFetchedInitial = true;
      lazySuggestSkuProducts(skuInpEl.value || "");
    }
  });
  skuInpEl?.addEventListener("input", () => {
    clearTimeout(globalFilterTimer);
    globalFilterTimer = setTimeout(triggerAllInvoiceFilters, 300);
    clearTimeout(dlFetchTimer);
    dlFetchTimer = setTimeout(() => lazySuggestSkuProducts(skuInpEl.value || ""), 300);
  });
  document.getElementById("invFromDateFilter")?.addEventListener("change", triggerAllInvoiceFilters);
  document.getElementById("invToDateFilter")?.addEventListener("change", triggerAllInvoiceFilters);
  document.getElementById("invDeliveryStatusFilter")?.addEventListener("change", triggerAllInvoiceFilters);
  document.getElementById("invClearProdSkuBtn")?.addEventListener("click", () => {
    const skuInp = document.getElementById("invProductSkuFilterInp");
    const fInp = document.getElementById("invFromDateFilter");
    const tInp = document.getElementById("invToDateFilter");
    const dSel = document.getElementById("invDeliveryStatusFilter");
    if (skuInp) skuInp.value = "";
    if (fInp) fInp.value = "";
    if (tInp) tInp.value = "";
    if (dSel) dSel.value = "all";
    triggerAllInvoiceFilters();
  });

  document.getElementById("pendingDcSearchInp")?.addEventListener("input", () => {
    clearTimeout(pendingDcSearchTimer);
    pendingDcSearchTimer = setTimeout(() => pendingDcsPager.reload(1), 300);
  });
  document.getElementById("invSearchInp")?.addEventListener("input", () => {
    clearTimeout(invSearchTimer);
    invSearchTimer = setTimeout(() => invPager.reload(1), 300);
  });
  document.getElementById("invCancelStatusFilter")?.addEventListener("change", () => {
    invPager.reload(1);
  });

  document.getElementById("btnCreateCustomInvoice")?.addEventListener("click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Loading...");
    setTimeout(() => {
      try {
        openCustomInvoiceModal(() => {
          invPager.reload(1);
          updateGlobalProductBuyerSummary();
        });
      } catch (err) {
        console.error("Custom invoice modal error:", err);
        showToast("Failed to open modal: " + err.message, "error");
      } finally {
        setTimeout(() => setButtonLoading(btn, false), 350);
      }
    }, 50);
  });

  if (isSuper) {
    fetch(`${API_BASE}/super?action=get-modification-alert-config`, { headers: authHeaders() })
      .then(r => r.json())
      .then(cfg => {
        if (!cfg || !cfg.success) return;
        const emailInp = document.getElementById("invModAlertEmailInp");
        const ccChk = document.getElementById("invModAlertAlwaysCcChk");
        const statusEl = document.getElementById("invModAlertStatusText");
        if (emailInp && cfg.alert_email) emailInp.value = cfg.alert_email;
        if (ccChk) ccChk.checked = cfg.always_cc_alert_email === true;
        if (statusEl) {
          statusEl.textContent = cfg.superadmin_emails && cfg.superadmin_emails.length > 0
            ? `Active Superadmins: ${cfg.superadmin_emails.join(", ")} (Fallback: ${cfg.alert_email})`
            : `No Superadmin email set — alerts go to ${cfg.alert_email}`;
        }
      })
      .catch(() => {});

    document.getElementById("btnSaveInvModAlertEmail")?.addEventListener("click", async function () {
      const btn = this;
      const alertEmail = (document.getElementById("invModAlertEmailInp")?.value || "").trim();
      const alwaysCc = document.getElementById("invModAlertAlwaysCcChk")?.checked === true;
      if (!alertEmail || !alertEmail.includes("@")) {
        showToast("Please enter a valid alert email address.", "error");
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
          showToast(d.message || "Modification alert email updated!", "success");
          const statusEl = document.getElementById("invModAlertStatusText");
          if (statusEl) {
            statusEl.textContent = d.superadmin_emails && d.superadmin_emails.length > 0
              ? `Active Superadmins: ${d.superadmin_emails.join(", ")} (Fallback: ${d.alert_email})`
              : `No Superadmin email set — alerts go to ${d.alert_email}`;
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
  }

  try {
    await Promise.allSettled([
      pendingDcsPager.reload(1),
      invPager.reload(1)
    ]);
  } catch (err) {
    showToast("Fetch invoices error: " + err.message, "error");
  }
}

// ── SubTab 4: Payment Receipts ──
async function loadPaymentReceiptsSubTab() {
  const subContent = document.getElementById("salesSubContent");
  const compId = selectedCompanyId || "all";
  const userObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = userObj && (userObj.role === "superadmin" || userObj.username === "superadmin");

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
      <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">Recorded Payment Receipts</h3>
      <input type="text" id="receiptsSearchInp" class="form-input" placeholder="🔍 Search Receipt #, Invoice/DC #, Customer, Mode..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:300px;max-width:100%;">
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Receipt No</th>
            <th>Invoice / DC #</th>
            <th>Company</th>
            <th>Date</th>
            <th>Customer</th>
            <th>Payment Mode</th>
            <th>Amount Paid</th>
            <th>Notes / Ref</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="receiptsTableBody">
          <tr><td colspan="9" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading payment receipts...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="receiptsInfo"></div>
      <div id="receiptsPagination" class="pagination"></div>
    </div>
  `;

  try {
    let receiptsSearchTimer = null;

    const receiptsPager = window.createServerPagedTable({
      tbody: "receiptsTableBody",
      paginationContainer: "receiptsPagination",
      infoContainer: "receiptsInfo",
      pageSize: 10,
      emptyHtml: `<tr><td colspan="9" style="text-align:center;padding:20px;color:var(--text3);">No payment receipts found.</td></tr>`,
      fetchPage: async (page, limit, signal) => {
        const q = (document.getElementById("receiptsSearchInp")?.value || "").trim();
        const res = await fetch(`${API_BASE}/sales?action=receipts-list&company_id=${compId}&page=${page}&limit=${limit}&search=${encodeURIComponent(q)}`, { headers: authHeaders(), signal });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || "Failed to fetch payment receipts");
        return {
          items: data.receipts || [],
          total: data.pagination?.total ?? (data.receipts || []).length,
          meta: data
        };
      },
      renderRow: (r) => {
        const amt = parseFloat(r.amount || 0);

        return `
          <tr>
            <td><span class="badge badge-purple" style="font-weight:700;">${esc(r.receipt_number || ('RCP-' + String(r.id).padStart(3, '0')))}</span></td>
            <td><span class="badge badge-info">${esc(r.invoice_number || ('DC #' + (r.challan_number || r.sale_id)))}</span></td>
            <td><span class="badge badge-outline" style="font-weight:600;">${esc(r.company_name || 'Main')}</span></td>
            <td>${formatDate(r.payment_date || r.created_at)}</td>
            <td style="font-weight:600;color:var(--text1);">${esc(r.customer_name || 'Counter Customer')}</td>
            <td>
              <span class="badge badge-success" style="text-transform:uppercase;">${esc(r.payment_mode || 'cash')}</span>
              ${r.return_count > 0 ? `<span class="badge badge-danger" style="margin-left:4px;background:#dc3545;color:#fff;" title="Total refunded: ₹${parseFloat(r.total_refunded || 0).toFixed(2)}">↩️ Returned (${r.return_count})</span>` : ''}
            </td>
            <td style="font-weight:700;color:var(--success);">${formatCurrency(amt)}</td>
            <td style="font-size:12px;color:var(--text2);">${esc(r.notes || r.transaction_ref || 'Payment Received')}</td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm btn-info printReceiptBtn" data-item='${JSON.stringify(r).replace(/'/g, "&apos;")}'>🖨️ Print Receipt</button>
                ${isSuper ? `<button class="btn btn-sm btn-danger deleteRcptBtn" data-rcptid="${r.id}" data-rcptno="${esc(r.receipt_number || ('RCP-' + String(r.id).padStart(3, '0')))}" data-amt="${amt.toFixed(2)}">🗑️ Delete</button>` : ''}
              </div>
            </td>
          </tr>
        `;
      },
      onRender: () => {
        const tbody = document.getElementById("receiptsTableBody");
        if (!tbody) return;

        tbody.querySelectorAll(".printReceiptBtn").forEach(btn => {
          btn.addEventListener("click", async () => {
            const item = JSON.parse(btn.dataset.item);
            let returnsArr = [];
            if (item.sale_id) {
              try {
                const detailsRes = await fetch(`${API_BASE}/sales?action=get-details&id=${item.sale_id}`, { headers: authHeaders() });
                const detailsData = await detailsRes.json();
                if (detailsData.success && detailsData.returns) {
                  returnsArr = detailsData.returns;
                }
              } catch (e) { }
            }
            printPaymentReceipt(item, returnsArr);
          });
        });

        tbody.querySelectorAll(".deleteRcptBtn").forEach(btn => {
          btn.addEventListener("click", async () => {
            const rcptId = btn.dataset.rcptid;
            const rcptNo = btn.dataset.rcptno;
            const amt = btn.dataset.amt;
            if (!rcptId) return;
            const confirmed = typeof window.openErpDeleteConfirmModal === "function"
              ? await window.openErpDeleteConfirmModal({
                  title: `Delete Payment Receipt #${rcptNo}?`,
                  subtitle: "Superadmin permanent deletion — customer balances & receipt numbers will change.",
                  itemLabel: `Receipt #${rcptNo} • Amount: ₹${amt}`,
                  warnings: [
                    { lead: "Cannot be undone or reverted:", text: `Permanently deletes Payment Receipt #${rcptNo} (₹${amt}) from transaction history.` },
                    { lead: "Balance & status recalculation:", text: "Linked sale paid amount, pending customer balance, and payment status (Paid / Partially Paid / Unpaid) will be recalculated immediately." },
                    { lead: "Receipt re-sequencing:", text: "Remaining payment receipt numbers for this company will be automatically re-sequenced and a critical alert will be sent." }
                  ],
                  confirmText: "🗑️ OK, Delete Receipt"
                })
              : confirm(`Are you sure you want to delete Payment Receipt ${rcptNo} (Amount: ₹${amt})?\nRemaining payment receipts will be automatically re-sequenced and customer pending balance recalculated.`);
            if (!confirmed) return;

            try {
              const res = await fetch(`${API_BASE}/sales?action=delete-payment&id=${rcptId}`, {
                method: "POST",
                headers: authHeaders()
              });
              const data = await res.json();
              if (data.success) {
                showToast(data.message || "Payment receipt deleted successfully!", "success");
                receiptsPager.reload(receiptsPager.getCurrentPage());
              } else {
                showToast(data.error || "Failed to delete payment receipt", "error");
              }
            } catch (err) {
              showToast("Delete receipt error: " + err.message, "error");
            }
          });
        });
      }
    });

    document.getElementById("receiptsSearchInp")?.addEventListener("input", () => {
      clearTimeout(receiptsSearchTimer);
      receiptsSearchTimer = setTimeout(() => receiptsPager.reload(1), 300);
    });

    await receiptsPager.reload(1);

  } catch (err) {
    showToast("Fetch payment receipts error: " + err.message, "error");
  }
}

// ── Print Function: Payment Receipt ──
function printPaymentReceipt(r, returns = []) {
  const printWin = window.open('', '_blank');
  if (!printWin) return showToast("Please allow popups to print payment receipt", "warning");

  const compMeta = window.resolveCompanyPrintMeta ? window.resolveCompanyPrintMeta(r.company_id || null, r) : null;
  const compIdToFind = r.company_id || (selectedCompanyId && selectedCompanyId !== "all" ? parseInt(selectedCompanyId) : 1);
  const compList = (window.currentCompanies && window.currentCompanies.length > 0) ? window.currentCompanies : (typeof currentCompanies !== 'undefined' ? currentCompanies : []);
  const matchedComp = compMeta?.matchedComp || compList.find(c => c.id == compIdToFind) || compList[0] || {};
  const returnsList = (returns && returns.length > 0) ? returns : (r.returns || []);
  const websiteUrl = compMeta?.websiteUrl || matchedComp.website || r.company_website || r.website || 'https://manageetha.in';

  const amt = parseFloat(r.amount || 0);
  const rcptNo = r.receipt_number || `RCP-${String(r.id).padStart(3, '0')}`;
  const serialNo = r.serial_number || r.chassis_no || null;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Payment Receipt - ${rcptNo}</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 20px; color: #000; background: #fff; }
        .receipt-card { border: 2px solid #000; border-radius: 8px; padding: 20px; max-width: 650px; margin: 0 auto; }
        .header { text-align: center; border-bottom: 2px double #000; padding-bottom: 10px; margin-bottom: 15px; }
        .title { display: inline-block; background: #000; color: #fff; font-weight: bold; padding: 4px 14px; border-radius: 4px; font-size: 14px; margin-top: 6px; }
        table { width: 100%; font-size: 13px; border-collapse: collapse; margin-bottom: 15px; }
        td { padding: 6px; vertical-align: top; }
        .amount-box { background: #f0fdf4; border: 1px solid #16a34a; padding: 12px; border-radius: 6px; font-size: 14px; font-weight: bold; color: #15803d; margin-bottom: 20px; }
        @media print { .no-print { display: none !important; } .page-break { page-break-after: always; } }
      </style>
    </head>
    <body>
      <div class="no-print" style="text-align:right;margin-bottom:15px;">
        <button onclick="window.print()" style="background:#16a34a;color:#fff;border:none;padding:10px 20px;border-radius:6px;font-weight:bold;cursor:pointer;">🖨️ Print Receipt</button>
      </div>

      ${returnsList.length > 0 ? `
        <div style="max-width:650px;margin:0 auto 12px auto;border: 2px dashed #dc3545; background: #fff5f5; color: #dc3545; font-weight: bold; text-align: center; padding: 8px; border-radius: 6px; font-size: 12px;">
          ⚠️ NOTICE: PRODUCT(S) RETURNED AGAINST THIS SALE. SEE ATTACHED PAGE 3 FOR SALES RETURN & REFUND VOUCHER DETAILS.
        </div>
      ` : ''}

      <div class="receipt-card">
        <div class="header" style="display:flex;justify-content:space-between;align-items:flex-start;">
          <div style="flex:1;text-align:center;">
            ${window.renderPrintCompanyBlock({ ...matchedComp, ...r }, `
              <h2 style="margin:0;font-size:22px;text-transform:uppercase;">${esc(r.company_name || matchedComp.name || 'MANASWINI AGENCIES')}</h2>
              <div style="font-size:12px;color:#444;">Official Payment Receipt</div>
            `, { centered: true, size: 48 })}
            <div class="title">OFFICIAL PAYMENT RECEIPT</div>
          </div>
          <div style="text-align:right;margin-left:10px;">
            <div style="font-size:8.5px;font-weight:bold;color:#16a34a;margin-bottom:2px;">📷 SCAN FOR SERVICE TICKET</div>
            ${window.generateBarcodeSVG(rcptNo, 34, true)}
          </div>
        </div>
        <table>
          <tr>
            <td><strong>Receipt No:</strong> <span style="color:#b91c1c;">${esc(rcptNo)}</span></td>
            <td><strong>Date:</strong> ${formatDate(r.payment_date || r.created_at)}</td>
          </tr>
          <tr>
            <td><strong>Invoice / DC #:</strong> ${esc(r.invoice_number || ('DC #' + (r.challan_number || r.sale_id)))}</td>
            <td>
              <strong>Payment Mode:</strong> ${(r.payment_mode || 'cash').toUpperCase()}
              ${(() => {
                const rWr = extractWarrantyReplacementMeta(r);
                return rWr.warrantySubLine ? `<div style="font-size:10px;font-weight:700;color:#4f46e5;margin-top:2px;">${esc(rWr.warrantySubLine)}</div>` : '';
              })()}
            </td>
          </tr>
          <tr>
            <td><strong>Received From:</strong> ${esc(r.customer_name || 'Counter Customer')}</td>
            <td><strong>Phone:</strong> ${esc(r.cell_phone || 'N/A')}</td>
          </tr>
        </table>
        <div class="amount-box">
          Amount Received: ₹${amt.toFixed(2)} (${numberToWordsINR(amt)})
          ${r.notes ? `<div style="font-size:12px;color:#333;font-weight:normal;margin-top:4px;">Notes: ${esc(r.notes)}</div>` : ''}
        </div>
        ${(r.terms_conditions || extractWarrantyReplacementMeta(r).warrantySubLine) ? `
          <div style="margin-bottom:14px;padding:8px 10px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;font-size:11px;color:#1e293b;">
            <div style="font-weight:bold;text-decoration:underline;margin-bottom:2px;color:#0f172a;">Company Terms &amp; Notes:</div>
            <div style="white-space:pre-line;line-height:1.35;">${esc(formatSaleTermsWithWarranty(r.terms_conditions, extractWarrantyReplacementMeta(r).warrantySubLine, ''))}</div>
          </div>
        ` : ''}

        <div style="margin-top:16px;padding:8px 12px;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;display:flex;align-items:center;gap:12px;">
          <div>
            ${window.generateQRCodeSVG(websiteUrl, 75)}
          </div>
          <div>
            <div style="font-weight:bold;font-size:11px;color:#15803d;margin-bottom:2px;">🌐 Official Company Website</div>
            <div style="font-size:10px;color:#475569;">Scan QR code with smartphone:</div>
            <div style="font-size:11px;font-weight:bold;color:#0284c7;margin-top:1px;">${esc(websiteUrl)}</div>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;margin-top:25px;font-size:12px;">
          <div>Recorded By: <strong>${esc(r.cashier_name || 'Cashier')}</strong></div>
          <div style="text-align:center;">
            <div style="border-bottom:1px solid #000;width:180px;height:30px;"></div>
            <div style="margin-top:4px;">Authorized Signature</div>
          </div>
        </div>
      </div>

      ${returnsList.length > 0 ? renderPage3ReturnAttachment({
    invoice_number: r.invoice_number,
    challan_number: r.challan_number || r.sale_id,
    sale_date: r.payment_date || r.created_at,
    customer_name: r.customer_name,
    cell_phone: r.cell_phone,
    company_name: r.company_name || matchedComp.name
  }, returnsList, matchedComp) : ''}
      ${(() => {
        const rcptWr = extractWarrantyReplacementMeta(r);
        return rcptWr.wrList.length > 0 ? renderPage3WarrantyReplacementAttachment({
          id: r.sale_id,
          invoice_number: r.invoice_number,
          challan_number: r.challan_number || r.sale_id,
          customer_name: r.customer_name,
          cell_phone: r.cell_phone,
          company_name: r.company_name || matchedComp.name,
          company_address: r.company_address || matchedComp.address,
          company_gstin: r.company_gstin || matchedComp.gstin,
          company_phone: r.company_phone || matchedComp.phone
        }, rcptWr.wrList, matchedComp) : '';
      })()}
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
}

// ═══════════════════════════════════════════════════════════
// SubTab 5: Product Sales Returns & Refunds
// ═══════════════════════════════════════════════════════════
async function loadReturnsSubTab() {
  const subContent = document.getElementById("salesSubContent");
  const compId = selectedCompanyId || "all";
  const userObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = Boolean(userObj && (userObj.role === "superadmin" || userObj.username === "superadmin"));

  const getDaysSinceSale = (saleDateStr) => {
    if (!saleDateStr) return 0;
    const parts = String(saleDateStr).split('T')[0].split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      const sDate = new Date(y, m, d);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.max(0, Math.floor((today.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)));
    }
    const sDate = new Date(saleDateStr);
    if (isNaN(sDate.getTime())) return 0;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const d1 = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate());
    return Math.max(0, Math.floor((today.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)));
  };

  subContent.innerHTML = `
    <div style="margin-bottom:14px;">
      <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin-bottom:4px;">↩️ Sales Returns & Refund Management</h3>
      <p style="font-size:12px;color:var(--text3);margin:0;">View all sold items to initiate returns. Returned products automatically increment inventory stock.</p>
    </div>

    <!-- RETURN POLICY NOTICE BANNER -->
    <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg-secondary);border:1px solid var(--border);border-left:4px solid ${isSuper ? 'var(--warning, #f59e0b)' : 'var(--primary, #3b82f6)'};padding:10px 14px;border-radius:6px;margin-bottom:18px;font-size:12px;flex-wrap:wrap;gap:8px;">
      <div>
        <strong style="color:var(--text1);">📋 10-Day Return Eligibility Policy:</strong>
        <span style="color:var(--text2);"> Products are eligible for customer return within <strong>10 days</strong> from the date of purchase. For purchases older than 10 days, return is disabled and can only be authorized by <strong>Superadmin</strong>.</span>
      </div>
      <div>
        <span class="badge ${isSuper ? 'badge-warning' : 'badge-info'}" style="font-weight:700;font-size:11.5px;">
          ${isSuper ? '👑 Superadmin (Full Return Authority & Override)' : '👤 Staff Role (10-Day Policy Active)'}
        </span>
      </div>
    </div>

    <!-- SEARCH & ALL SOLD ITEMS CARD -->
    <div class="card mb-24" style="background:var(--bg-secondary);border:1px solid var(--border);padding:16px;">
      <h4 style="font-size:14px;font-weight:600;color:var(--primary);margin-bottom:12px;">🔍 Step 1: All Sold Products / Search Sold Items</h4>
      <div class="toolbar" style="display:flex;gap:10px;flex-wrap:wrap;">
        <input type="text" id="returnSearchInp" class="form-input search-input" style="flex:1;min-width:250px;" placeholder="Search by Invoice #, DC #, Customer Name, Phone, or Serial No...">
        <button class="btn btn-primary" id="btnSearchSoldItems">🔍 Search Sold Items</button>
      </div>

      <div class="table-container mt-16" id="searchResultsWrapper" style="display:block;">
        <h5 style="font-size:13px;font-weight:600;color:var(--text1);margin-bottom:8px;">Sold Items List:</h5>
        <table class="data-table">
          <thead>
            <tr>
              <th>Challan / Invoice #</th>
              <th>Company</th>
              <th>Sale Date</th>
              <th>Customer Name & Phone</th>
              <th>Product & Serial No</th>
              <th>Qty Sold</th>
              <th>Rate</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="soldItemsTableBody">
            <tr><td colspan="8" style="text-align:center;padding:16px;"><div class="spinner"></div> Loading all sold items...</td></tr>
          </tbody>
        </table>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
          <div id="soldItemsInfo"></div>
          <div id="soldItemsPagination" class="pagination"></div>
        </div>
      </div>
    </div>

    <!-- RECENT RETURNS HISTORY CARD -->
    <div class="card" style="background:var(--bg-primary);border:1px solid var(--border);padding:16px;">
      <h4 style="font-size:14px;font-weight:600;color:var(--text1);margin-bottom:12px;">📋 Step 2: Recent Product Returns History</h4>
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Return #</th>
              <th>Company</th>
              <th>Return Date</th>
              <th>Customer Details</th>
              <th>Returned Product & Serial</th>
              <th>Qty Ret.</th>
              <th>Refund Amount Breakdown</th>
              <th>Reason</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="returnsHistoryTableBody">
            <tr><td colspan="9" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading returns history...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
        <div id="returnsHistoryInfo"></div>
        <div id="returnsHistoryPagination" class="pagination"></div>
      </div>
    </div>
  `;

  const searchInp = document.getElementById("returnSearchInp");
  const btnSearch = document.getElementById("btnSearchSoldItems");
  let soldSearchTimer = null;

  const returnsHistoryPager = window.createServerPagedTable({
    tbody: "returnsHistoryTableBody",
    paginationContainer: "returnsHistoryPagination",
    infoContainer: "returnsHistoryInfo",
    pageSize: 10,
    emptyHtml: `<tr><td colspan="9" style="text-align:center;padding:20px;color:var(--text3);">No product returns recorded yet.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const rRes = await fetch(`${API_BASE}/sales?action=list-returns&company_id=${compId}&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
      const rData = await rRes.json();
      if (!rData.success) throw new Error(rData.error || "Failed to fetch returns history");
      return {
        items: rData.returns || [],
        total: rData.pagination?.total ?? (rData.returns || []).length,
        meta: rData
      };
    },
    renderRow: (r) => {
      const cash = parseFloat(r.cash_amount || 0);
      const upi = parseFloat(r.upi_amount || 0);
      const bank = parseFloat(r.bank_amount || 0);
      const refundTotal = parseFloat(r.refund_amount || 0);

      const breakdownParts = [];
      if (cash > 0) breakdownParts.push(`💵 Cash: ₹${cash.toFixed(2)}`);
      if (upi > 0) breakdownParts.push(`📱 UPI: ₹${upi.toFixed(2)} ${r.upi_ref ? `(Ref: ${esc(r.upi_ref)})` : ''}`);
      if (bank > 0) breakdownParts.push(`🏦 Bank: ₹${bank.toFixed(2)} ${r.bank_ref ? `(Ref: ${esc(r.bank_ref)})` : ''}`);

      return `
        <tr>
          <td><span class="badge badge-danger" style="font-weight:700;">${esc(r.return_number)}</span></td>
          <td><span class="badge badge-outline">${esc(r.company_name || 'Main')}</span></td>
          <td>${formatDate(r.return_date || r.created_at)}</td>
          <td>
            <div style="font-weight:600;">${esc(r.customer_name || 'Customer')}</div>
            <div style="font-size:11px;color:var(--text3);">${esc(r.customer_phone || '')}</div>
          </td>
          <td>
            <div style="font-weight:600;color:var(--text1);">${esc(r.product_name)}</div>
            ${r.serial_number ? `<div style="font-size:11px;color:var(--text3);">S/N: ${esc(r.serial_number)}</div>` : ''}
          </td>
          <td style="font-weight:700;color:var(--danger);">${r.quantity_returned}</td>
          <td>
            <div style="font-weight:700;color:var(--text1);">${formatCurrency(refundTotal)}</div>
            <div style="font-size:11px;color:var(--text3);">${breakdownParts.join('<br>') || 'Direct Refund'}</div>
          </td>
          <td style="font-size:12px;max-width:180px;">${esc(r.reason || 'N/A')}</td>
          <td>
            <button class="btn btn-sm btn-primary printReturnReceiptBtn" data-id="${r.id}">
              🖨️ Print Receipts (2 Copies)
            </button>
          </td>
        </tr>
      `;
    },
    onRender: () => {
      const tb = document.getElementById("returnsHistoryTableBody");
      if (!tb) return;
      tb.querySelectorAll(".printReturnReceiptBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const retId = btn.dataset.id;
          setButtonLoading(btn, true, "Loading...");
          try {
            const res = await fetch(`${API_BASE}/sales?action=get-return-details&id=${retId}`, { headers: authHeaders() });
            const data = await res.json();
            if (data.success) {
              printSalesReturnReceipt(data.return_data, data.sale_data, data.product_data, data.company_data);
            } else {
              showToast("Failed to fetch return details for printing", "error");
            }
          } catch (e) {
            showToast("Print error: " + e.message, "error");
          } finally {
            setButtonLoading(btn, false);
          }
        });
      });
    }
  });

  const soldItemsPager = window.createServerPagedTable({
    tbody: "soldItemsTableBody",
    paginationContainer: "soldItemsPagination",
    infoContainer: "soldItemsInfo",
    pageSize: 10,
    emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:16px;color:var(--text3);">No sold items found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const q = (searchInp?.value || "").trim();
      const res = await fetch(`${API_BASE}/sales?action=search-sold-items&q=${encodeURIComponent(q)}&company_id=${compId}&page=${page}&limit=${limit}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch sold items");
      return {
        items: data.items || [],
        total: data.pagination?.total ?? (data.items || []).length,
        meta: data
      };
    },
    renderRow: (item) => {
      const daysSinceSale = getDaysSinceSale(item.sale_date);
      const isEligible = daysSinceSale <= 10;
      const isAlreadyReturned = (item.is_returned || (item.returned_qty && item.returned_qty >= item.quantity));

      let actionHtml = '';
      if (isAlreadyReturned) {
        actionHtml = `
          <button class="btn btn-sm btn-secondary opacity-75" disabled title="This product item has already been returned" style="cursor:not-allowed;">
            ↩️ Returned ${item.return_number ? `(#${esc(item.return_number)})` : ''}
          </button>
        `;
      } else if (isEligible) {
        actionHtml = `
          <button class="btn btn-sm btn-danger initReturnBtn" data-item='${JSON.stringify(item).replace(/'/g, "&apos;")}' title="Purchased ${daysSinceSale} days ago (${10 - daysSinceSale} days remaining in return window)">
            ↩️ Initiate Return
          </button>
        `;
      } else if (isSuper) {
        actionHtml = `
          <button class="btn btn-sm btn-warning initReturnBtn" data-item='${JSON.stringify(item).replace(/'/g, "&apos;")}' style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;border:none;font-weight:700;" title="Purchased ${daysSinceSale} days ago (>10 days limit). Superadmin authorized override.">
            👑 Override Return (${daysSinceSale}d)
          </button>
        `;
      } else {
        actionHtml = `
          <span class="badge" style="background:#fee2e2;color:#991b1b;border:1px solid #fecaca;padding:5px 8px;font-size:11px;font-weight:700;display:inline-block;" title="Return period expired (${daysSinceSale} days since purchase. Eligible only within 10 days). Only Superadmin can authorize returns after 10 days.">
            🚫 Return Expired (${daysSinceSale}d ago)
          </span>
        `;
      }

      return `
        <tr>
          <td><span class="badge badge-purple">#${esc(item.invoice_number || item.challan_number || item.sale_id)}</span></td>
          <td><span class="badge badge-outline">${esc(item.company_name || 'Main')}</span></td>
          <td>
            <div style="font-weight:600;">${formatDate(item.sale_date)}</div>
            <div style="font-size:10.5px;color:${isEligible ? 'var(--success)' : 'var(--danger)'};font-weight:700;margin-top:2px;">
              ${daysSinceSale === 0 ? 'Today (Eligible)' : (isEligible ? `${daysSinceSale}d ago (Eligible)` : `${daysSinceSale}d ago (Expired)`)}
            </div>
          </td>
          <td>
            <div style="font-weight:600;">${esc(item.customer_name || 'Counter Customer')}</div>
            <div style="font-size:11px;color:var(--text3);">${esc(item.cell_phone || '')}</div>
          </td>
          <td>
            <div style="font-weight:600;color:var(--primary);">${esc(item.product_name || 'Product')}</div>
            ${item.serial_number ? `<div style="font-size:11px;color:var(--text3);">S/N: ${esc(item.serial_number)}</div>` : ''}
          </td>
          <td style="font-weight:700;">${item.quantity}</td>
          <td>${formatCurrency(item.rate)}</td>
          <td>${actionHtml}</td>
        </tr>
      `;
    },
    onRender: () => {
      const tb = document.getElementById("soldItemsTableBody");
      if (!tb) return;
      tb.querySelectorAll(".initReturnBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const itemData = JSON.parse(btn.dataset.item);
          const daysSince = getDaysSinceSale(itemData.sale_date);
          if (daysSince > 10 && !isSuper) {
            return showToast(`🚫 Cannot process return: Product was purchased ${daysSince} days ago (Policy: 10 days). Only Superadmin can authorize returns beyond 10 days.`, "error");
          }
          openReturnProductModal(itemData, () => {
            soldItemsPager.reload(soldItemsPager.getCurrentPage());
            returnsHistoryPager.reload(1);
          });
        });
      });
    }
  });

  btnSearch?.addEventListener("click", () => {
    clearTimeout(soldSearchTimer);
    soldItemsPager.reload(1);
  });
  searchInp?.addEventListener("input", () => {
    clearTimeout(soldSearchTimer);
    soldSearchTimer = setTimeout(() => soldItemsPager.reload(1), 300);
  });
  searchInp?.addEventListener("keyup", (e) => { if (e.key === "Enter") { clearTimeout(soldSearchTimer); soldItemsPager.reload(1); } });

  try {
    await Promise.allSettled([
      soldItemsPager.reload(1),
      returnsHistoryPager.reload(1)
    ]);
  } catch (err) {
    showToast("Fetch returns history error: " + err.message, "error");
  }
}

// ── Modal: Process Product Return ──
function openReturnProductModal(item, refreshCallback) {
  const userObj = (typeof getUser === "function" ? getUser() : null) || (typeof currentUser !== "undefined" && currentUser ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = Boolean(userObj && (userObj.role === "superadmin" || userObj.username === "superadmin"));

  // Check 10-day return policy
  let daysSinceSale = 0;
  if (item.sale_date) {
    const parts = String(item.sale_date).split('T')[0].split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      const sDate = new Date(y, m, d);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      daysSinceSale = Math.max(0, Math.floor((today.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)));
    }
  }

  if (daysSinceSale > 10 && !isSuper) {
    showToast(`🚫 Return Window Expired: This product was purchased ${daysSinceSale} days ago (Policy: 10 days). Only Superadmin can authorize returns past 10 days.`, "error");
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

  const targetSaleId = item.sale_id || item.saleId || (item.challan_number ? parseInt(item.challan_number) : null);
  const targetProductId = (item.product_id && !isNaN(parseInt(item.product_id))) ? parseInt(item.product_id) : (item.prod_id ? parseInt(item.prod_id) : null);
  const itemTotal = parseFloat(item.total || (item.rate * item.quantity));

  overlay.innerHTML = `
    <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:680px;width:100%;max-height:92vh;overflow-y:auto;padding:24px;border:1px solid var(--border);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <h3 style="font-size:18px;font-weight:700;color:var(--danger);margin:0;">↩️ Process Sales Return & Restock</h3>
        <button class="btn btn-sm btn-outline closeReturnModal">&times;</button>
      </div>

      ${daysSinceSale > 10 ? `
        <div style="background:#fffbe6;border:1px solid #fef3c7;padding:12px;border-radius:8px;margin-bottom:16px;display:flex;align-items:center;gap:12px;">
          <span style="font-size:24px;">👑</span>
          <div>
            <div style="font-weight:700;color:#b45309;font-size:13px;">Superadmin Authorization Override</div>
            <div style="font-size:12px;color:#92400e;margin-top:2px;">
              This item was purchased on <strong>${formatDate(item.sale_date)}</strong> (<strong>${daysSinceSale} days ago</strong>, exceeding the 10-day customer return policy). As Superadmin, you have full authorization to override and process this return.
            </div>
          </div>
        </div>
      ` : ''}

      <!-- Item Snapshot Banner -->
      <div style="background:var(--bg-secondary);padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:13px;">
        <div style="font-weight:700;color:var(--primary);font-size:15px;">${esc(item.product_name || item.name || 'Product')}${(item.model || item.product_model) ? ` [${esc(item.model || item.product_model)}]` : ''}</div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:6px;color:var(--text2);">
          <div>Challan #: <strong>#${esc(item.challan_number || targetSaleId)}</strong></div>
          <div>Customer: <strong>${esc(item.customer_name || 'Counter Customer')}</strong></div>
          <div>Qty Sold: <strong>${item.quantity}</strong></div>
          <div>Rate: <strong>₹${parseFloat(item.rate || 0).toFixed(2)}</strong></div>
        </div>
      </div>

      <form id="processReturnForm">
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group">
            <label class="form-label">Quantity to Return * (Max ${item.quantity})</label>
            <input type="number" id="modalRetQty" class="form-input" value="${item.quantity}" min="1" max="${item.quantity}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Returned Serial / Machine No.</label>
            <input type="text" id="modalRetSerial" class="form-input" value="${esc(item.serial_number || '')}" placeholder="e.g. MAC12345678">
          </div>
        </div>

        <div class="form-group" style="margin-bottom:16px;">
          <label class="form-label">Total Refund Amount (₹) *</label>
          <input type="number" step="0.01" id="modalRetTotalRefund" class="form-input" value="${itemTotal.toFixed(2)}" min="0" required style="font-size:16px;font-weight:700;color:var(--danger);">
        </div>

        <!-- Refund Payment Modes Breakdown -->
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;">
          <label class="form-label" style="font-weight:700;color:var(--primary);margin-bottom:10px;">💳 Refund Amount Payment Breakdown Details</label>
          
          <div class="form-grid" style="grid-template-columns:1fr 1fr 1fr;gap:10px;">
            <div class="form-group">
              <label class="form-label" style="font-size:11px;">💵 Cash Amount (₹)</label>
              <input type="number" step="0.01" id="modalRetCash" class="form-input" value="${itemTotal.toFixed(2)}" min="0">
            </div>
            <div class="form-group">
              <label class="form-label" style="font-size:11px;">📱 UPI Amount (₹)</label>
              <input type="number" step="0.01" id="modalRetUpi" class="form-input" value="0" min="0">
            </div>
            <div class="form-group">
              <label class="form-label" style="font-size:11px;">🏦 Bank Amount (₹)</label>
              <input type="number" step="0.01" id="modalRetBank" class="form-input" value="0" min="0">
            </div>
          </div>

          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-top:8px;">
            <div class="form-group">
              <label class="form-label" style="font-size:11px;">UPI UTR / Reference No.</label>
              <input type="text" id="modalRetUpiRef" class="form-input" placeholder="e.g. UTR987654321">
            </div>
            <div class="form-group">
              <label class="form-label" style="font-size:11px;">Bank Name / Transfer Ref</label>
              <input type="text" id="modalRetBankRef" class="form-input" placeholder="e.g. SBI / IMPS123456">
            </div>
          </div>
          <div class="form-group" style="margin-top:8px;">
            <label class="form-label" style="font-size:11px;">Company Bank Account (For Refund Transfer)</label>
            <select id="modalRetBankSelect" class="form-select"></select>
          </div>
        </div>

        <div class="form-group" style="margin-bottom:20px;">
          <label class="form-label">Reason / Condition Notes for Return</label>
          <textarea id="modalRetReason" class="form-input" rows="3" placeholder="e.g. Customer returned damaged seal / Model exchange / Defective component..." style="width:100%;min-height:75px;font-family:inherit;padding:10px 14px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-primary);color:var(--text1);font-size:13px;resize:vertical;box-sizing:border-box;"></textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-outline closeReturnModal">Cancel</button>
          <button type="submit" class="btn ${daysSinceSale > 10 ? 'btn-warning' : 'btn-danger'}" id="btnSubmitReturn" ${daysSinceSale > 10 ? 'style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;border:none;font-weight:700;"' : ''}>
            ${daysSinceSale > 10 ? '👑 Confirm Return & Restock (Superadmin Override)' : '↩️ Confirm Return & Restock Product'}
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);

  if (window.populateBankAccountDropdown && overlay.querySelector("#modalRetBankSelect")) {
    window.populateBankAccountDropdown(overlay.querySelector("#modalRetBankSelect"), item.company_id);
  }

  const closeModal = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelectorAll(".closeReturnModal").forEach(b => b.addEventListener("click", closeModal));

  const retQtyInp = overlay.querySelector("#modalRetQty");
  const totalRefInp = overlay.querySelector("#modalRetTotalRefund");
  const cashInp = overlay.querySelector("#modalRetCash");

  // Auto calculate total refund when qty changes
  retQtyInp.addEventListener("input", () => {
    const q = parseInt(retQtyInp.value || 1);
    const newTot = q * parseFloat(item.rate || 0);
    totalRefInp.value = newTot.toFixed(2);
    cashInp.value = newTot.toFixed(2);
  });

  // Handle Form Submit
  const form = overlay.querySelector("#processReturnForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btnSub = overlay.querySelector("#btnSubmitReturn");
    setButtonLoading(btnSub, true, "Processing Return & Updating Stock...");

    const payload = {
      sale_id: targetSaleId,
      product_id: targetProductId,
      product_name: item.product_name || item.name || item.description || '',
      serial_number: overlay.querySelector("#modalRetSerial").value.trim(),
      quantity_returned: parseInt(retQtyInp.value || 1),
      bank_account_id: overlay.querySelector("#modalRetBankSelect")?.value || null,
      rate: parseFloat(item.rate || 0),
      refund_amount: parseFloat(totalRefInp.value || 0),
      cash_amount: parseFloat(overlay.querySelector("#modalRetCash").value || 0),
      upi_amount: parseFloat(overlay.querySelector("#modalRetUpi").value || 0),
      bank_amount: parseFloat(overlay.querySelector("#modalRetBank").value || 0),
      upi_ref: overlay.querySelector("#modalRetUpiRef").value.trim(),
      bank_ref: overlay.querySelector("#modalRetBankRef").value.trim(),
      reason: overlay.querySelector("#modalRetReason").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/sales?action=process-return`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Sales return processed successfully! Stock updated.", "success");
        closeModal();
        if (refreshCallback) refreshCallback();
        // Automatically open dual receipt print window
        printSalesReturnReceipt(data.return_data, data.sale_data, data.product_data, data.company_data);
      } else {
        showToast(data.error || "Failed to process return", "error");
        setButtonLoading(btnSub, false);
      }
    } catch (err) {
      showToast("Return error: " + err.message, "error");
      setButtonLoading(btnSub, false);
    }
  });
}

// ── Print Function: Dual Copy Sales Return Receipts (Customer + Company with Signature) ──
function printSalesReturnReceipt(returnData, saleData, productData, companyData) {
  const printWin = window.open('', '_blank');
  if (!printWin) return showToast("Please allow popups to print return receipt", "warning");

  const company = companyData || {};
  const sale = saleData || {};
  const ret = returnData || {};
  const prod = productData || {};

  const retNo = ret.return_number || `RET-${ret.id}`;
  const retDate = formatDate(ret.return_date || ret.created_at);
  const origDcNo = sale.challan_number || sale.id;

  const cash = parseFloat(ret.cash_amount || 0);
  const upi = parseFloat(ret.upi_amount || 0);
  const bank = parseFloat(ret.bank_amount || 0);
  const refundTotal = parseFloat(ret.refund_amount || 0);

  function renderSingleReceiptCopy(copyTitle, isCompanyCopy) {
    return `
      <div class="receipt-copy" style="padding:15px;border:2px solid #000;border-radius:8px;margin-bottom:20px;background:#fff;max-width:800px;margin-left:auto;margin-right:auto;">
        
        <!-- Header Banner -->
        <div style="text-align:center;border-bottom:2px double #000;padding-bottom:8px;margin-bottom:12px;">
          ${window.renderPrintCompanyBlock(company, `
            <h2 style="margin:0;font-size:20px;text-transform:uppercase;color:#000;">${esc(company.name || 'MANASWINI AGENCIES')}</h2>
            <div style="font-size:12px;color:#333;">${esc(company.address || '')}, ${esc(company.city || '')}, ${esc(company.state || '')} — Phone: ${esc(company.phone || '9848123456')}</div>
            ${company.gstin ? `<div style="font-size:12px;font-weight:bold;">GSTIN: ${esc(company.gstin)}</div>` : ''}
          `, { centered: true, size: 50 })}
          <div style="display:inline-block;background:#000;color:#fff;font-weight:bold;padding:4px 14px;border-radius:4px;font-size:13px;margin-top:6px;letter-spacing:0.5px;">
            ${copyTitle}
          </div>
        </div>

        <!-- Meta Details Grid -->
        <table style="width:100%;font-size:12px;border-collapse:collapse;margin-bottom:12px;">
          <tr>
            <td style="width:50%;vertical-align:top;padding:4px;">
              <strong>Return No:</strong> <span style="font-size:14px;color:#b91c1c;font-weight:bold;">${esc(retNo)}</span><br>
              <strong>Return Date:</strong> ${retDate}<br>
              <strong>Original DC / Invoice #:</strong> #${esc(origDcNo)}<br>
              <strong>Original Sale Date:</strong> ${formatDate(sale.sale_date || sale.created_at)}
            </td>
            <td style="width:50%;vertical-align:top;padding:4px;border-left:1px dashed #ccc;">
              <strong>Customer Name:</strong> ${esc(ret.customer_name || sale.customer_name || 'Counter Customer')}<br>
              <strong>Phone:</strong> ${esc(ret.customer_phone || sale.cell_phone || 'N/A')}<br>
              <strong>Village / Location:</strong> ${esc(sale.village || 'N/A')}, ${esc(sale.mandal || '')}
            </td>
          </tr>
        </table>

        <!-- Returned Product Table -->
        <table style="width:100%;font-size:12px;border-collapse:collapse;margin-bottom:12px;border:1px solid #000;">
          <thead>
            <tr style="background:#f1f5f9;border-bottom:1px solid #000;">
              <th style="padding:6px;text-align:left;border-right:1px solid #000;">Returned Product Description</th>
              <th style="padding:6px;text-align:center;border-right:1px solid #000;">Serial / Machine #</th>
              <th style="padding:6px;text-align:center;border-right:1px solid #000;">Qty Ret.</th>
              <th style="padding:6px;text-align:right;border-right:1px solid #000;">Rate (₹)</th>
              <th style="padding:6px;text-align:right;">Refund Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="padding:8px;border-right:1px solid #000;font-weight:bold;">${esc(ret.product_name || prod.name || 'Product')}</td>
              <td style="padding:8px;border-right:1px solid #000;text-align:center;">${esc(ret.serial_number || 'N/A')}</td>
              <td style="padding:8px;border-right:1px solid #000;text-align:center;font-weight:bold;color:#b91c1c;">${ret.quantity_returned}</td>
              <td style="padding:8px;border-right:1px solid #000;text-align:right;">${parseFloat(ret.rate || 0).toFixed(2)}</td>
              <td style="padding:8px;text-align:right;font-weight:bold;font-size:13px;color:#b91c1c;">${refundTotal.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <!-- Refund Payment Details Breakdown -->
        <div style="font-size:12px;border:1px solid #000;padding:8px;border-radius:4px;margin-bottom:12px;background:#fef2f2;">
          <strong style="color:#991b1b;display:block;margin-bottom:4px;">💳 Refund Amount Payment Breakdown:</strong>
          <table style="width:100%;font-size:12px;">
            <tr>
              <td><strong>Cash Refund:</strong> ₹${cash.toFixed(2)}</td>
              <td><strong>UPI Refund:</strong> ₹${upi.toFixed(2)} ${ret.upi_ref ? `(UTR: ${esc(ret.upi_ref)})` : ''}</td>
              <td><strong>Bank Transfer:</strong> ₹${bank.toFixed(2)} ${ret.bank_ref ? `(Ref: ${esc(ret.bank_ref)})` : ''}</td>
            </tr>
          </table>
          <div style="font-weight:bold;font-size:13px;margin-top:4px;color:#000;">Total Refunded: ₹${refundTotal.toFixed(2)} (${numberToWordsINR(refundTotal)})</div>
        </div>

        ${ret.reason ? `<div style="font-size:11px;margin-bottom:16px;"><strong>Return Reason / Condition Notes:</strong> ${esc(ret.reason)}</div>` : ''}

        <!-- Signatures Section -->
        ${isCompanyCopy ? `
          <!-- COMPANY COPY: REQUIRES CUSTOMER SIGNATURE AS PROOF OF RETURN -->
          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:35px;padding-top:10px;">
            <div style="text-align:center;width:45%;">
              <div style="border-bottom:1.5px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong style="font-size:12px;">Customer Signature & Date</strong>
              <div style="font-size:10px;color:#555;">(Proof of Product Return & Refund Receipt)</div>
            </div>
            <div style="text-align:center;width:45%;">
              <div style="border-bottom:1.5px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong style="font-size:12px;">Authorized Store Seal & Signature</strong>
              <div style="font-size:10px;color:#555;">(${esc(company.name || 'Store Manager')})</div>
            </div>
          </div>
        ` : `
          <!-- CUSTOMER COPY: STORE SEAL & SIGNATURE -->
          <div style="display:flex;justify-content:flex-end;align-items:flex-end;margin-top:35px;padding-top:10px;">
            <div style="text-align:center;width:45%;">
              <div style="border-bottom:1.5px solid #000;margin-bottom:4px;height:35px;"></div>
              <strong style="font-size:12px;">Authorized Store Seal & Signature</strong>
              <div style="font-size:10px;color:#555;">(${esc(company.name || 'Store Manager')})</div>
            </div>
          </div>
        `}
      </div>
    `;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Sales Return Receipt - ${retNo}</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 15px; color: #000; background: #fff; }
        @media print {
          body { padding: 0; }
          .no-print { display: none !important; }
          .page-break { page-break-after: always; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:16px;text-align:right;">
        <button onclick="window.print()" style="background:#dc2626;color:#fff;border:none;padding:10px 22px;border-radius:6px;font-weight:bold;font-size:14px;cursor:pointer;box-shadow:0 2px 4px rgba(0,0,0,0.2);">
          🖨️ Print Both Copies (Page 1: Customer Copy + Page 2: Company Copy)
        </button>
      </div>

      <!-- PAGE 1: CUSTOMER COPY -->
      ${renderSingleReceiptCopy('CUSTOMER COPY — SALES RETURN RECEIPT', false)}

      <div class="page-break"></div>

      <!-- PAGE 2: COMPANY COPY (WITH CUSTOMER SIGNATURE FOR PROOF OF RETURN) -->
      ${renderSingleReceiptCopy('COMPANY COPY — SALES RETURN RECEIPT (REQUIRED CUSTOMER SIGNATURE)', true)}
    </body>
    </html>
  `;

  try { printWin.document.open(); } catch (e) { }
  printWin.document.write(html);
  printWin.document.close();
}
