function safeInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = parseInt(val, 10);
  return isNaN(n) ? null : n;
}
window.safeInt = safeInt;

// ═══════════════════════════════════════════════════
// BUSINESS ERP — inventory.js
// Universal Suppliers, Product Catalog, Low Stock Reorder POs, Purchase Orders, Stock Receipts
// ═══════════════════════════════════════════════════

window.renderInventoryModule = async function (tabKey, container) {
  const invTabs = [
    { key: 'inv_today_tasks', label: 'Today Tasks', icon: '📋', aliases: ['inv_tasks'] },
    { key: 'inv_suppliers', label: 'Suppliers', icon: '🚚', aliases: ['suppliers'] },
    { key: 'inv_inventory', label: 'Inventory', icon: '📦', aliases: ['inventory', 'products'] },
    { key: 'inv_branch_transfer', label: 'Transport bw branches', icon: '🚚', aliases: ['branch_transfer', 'transfers'] },
    { key: 'inv_purchase_order', label: 'Purchase Order / Reorder', icon: '📝', aliases: ['reorder', 'po'] },
    { key: 'inv_stock_receipt', label: 'Purchase / Stock Receipt', icon: '📥', aliases: ['stock', 'stock_receipt'] },
    { key: 'inv_payables', label: 'Supplier Payables & Interest', icon: '💳', aliases: ['payables'] },
    { key: 'inv_hsn', label: 'HSN Master / GST Rates', icon: '🏷️', aliases: ['hsn_master', 'hsn'] },
    { key: 'inv_reports', label: 'Reports', icon: '📊', aliases: ['reports', 'inv_reports'] }
  ];

  
  const subBar = window.renderModuleSubTabsBar(invTabs, tabKey);
  if (!subBar.activeKey) {
    container.innerHTML = subBar.html;
    return;
  }

  const effectiveKey = subBar.activeKey;

  container.innerHTML = `
    <div class="card" style="padding:0;overflow:hidden;">
      ${subBar.html}
      <div class="sub-content-area" id="invSubContent">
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

  const subArea = document.getElementById("invSubContent");
  if (effectiveKey === 'inv_today_tasks') {
    if (window.renderTodayTasksModule) await window.renderTodayTasksModule('inv_today_tasks', subArea);
    else loadProductsSubTab();
  }
  else if (effectiveKey === 'inv_suppliers') loadSuppliersSubTab();
  else if (effectiveKey === 'inv_branch_transfer') loadBranchTransferSubTab();
  else if (effectiveKey === 'inv_stock_receipt') loadStockReceiptSubTab();
  else if (effectiveKey === 'inv_purchase_order') loadReorderSubTab();
  else if (effectiveKey === 'inv_payables') loadPayablesSubTab();
  else if (effectiveKey === 'inv_hsn') loadHsnMasterSubTab();
  else if (effectiveKey === 'inv_reports') loadInventoryReportsSubTab();
  else loadProductsSubTab();
};

if (window.registerModuleRoute) {
  window.registerModuleRoute(
    [
      'inventory', 'products', 'reorder', 'po', 'stock', 'stock_receipt', 'suppliers', 'inv_tasks',
      'inv_today_tasks', 'inv_suppliers', 'inv_inventory', 'inv_branch_transfer', 'branch_transfer', 'transfers',
      'inv_stock_receipt', 'inv_purchase_order', 'inv_payables', 'payables', 'inv_hsn', 'hsn_master', 'hsn', 'inv_reports'
    ],
    window.renderInventoryModule
  );
}

// ── Global Helper: Get Active Company ID Scoped by Role ──
function getActiveCompId() {
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const userRole = (userObj?.role || '').toLowerCase();
  const isSuperAdmin = (userRole === 'superadmin');

  if (!isSuperAdmin) {
    return userObj?.company_id ? parseInt(userObj.company_id) : 1;
  }
  if (selectedCompanyId && selectedCompanyId !== 'all') {
    return parseInt(selectedCompanyId);
  }
  return 'all';
}

// ── Global Helper: Custom Confirmation Modal ──
function showConfirmModal({ title = "Confirm Action", message, icon = "⚠️", confirmText = "Confirm", confirmClass = "btn-danger", onConfirm }) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(3px);";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:440px;width:100%;background:var(--bg-primary, #ffffff);border-radius:12px;padding:24px;border:1px solid var(--border, #e2e8f0);box-shadow:0 20px 25px -5px rgba(0,0,0,0.3), 0 10px 10px -5px rgba(0,0,0,0.1);">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;">
        <div style="width:42px;height:42px;border-radius:50%;background:rgba(239, 68, 68, 0.12);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0;">
          ${icon}
        </div>
        <h3 style="font-size:16px;font-weight:700;color:var(--text1, #0f172a);margin:0;">${esc(title)}</h3>
      </div>
      <p style="font-size:13.5px;color:var(--text2, #475569);margin:0 0 20px 0;line-height:1.5;">
        ${esc(message)}
      </p>
      <div style="display:flex;justify-content:flex-end;gap:10px;">
        <button type="button" class="btn btn-secondary cancelConfirmBtn" style="padding:8px 16px;font-size:13px;">Cancel</button>
        <button type="button" class="btn ${confirmClass} okConfirmBtn" style="padding:8px 18px;font-size:13px;font-weight:600;">${esc(confirmText)}</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.querySelector(".cancelConfirmBtn").addEventListener("click", close);

  overlay.querySelector(".okConfirmBtn").addEventListener("click", async () => {
    const okBtn = overlay.querySelector(".okConfirmBtn");
    if (okBtn && okBtn.disabled) return;
    const origHtml = okBtn ? okBtn.innerHTML : "OK";
    if (okBtn) {
      okBtn.disabled = true;
      okBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Processing...`;
    }
    try {
      if (onConfirm) await onConfirm();
      close();
    } catch (err) {
      if (okBtn) {
        okBtn.disabled = false;
        okBtn.innerHTML = origHtml;
      }
    }
  });
}

// ── Global Helper: Companies Dropdown Options ──
async function getCompaniesOptionsHtml(selectedId = null) {
  let list = window.currentCompanies || [];
  if (!list || list.length <= 1) {
    try {
      const res = await fetch(`${API_BASE}/super?action=companies-list`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.companies && data.companies.length > 0) {
        list = data.companies;
        window.currentCompanies = list;
      }
    } catch (e) {}
  }
  if (!list || list.length === 0) return `<option value="1">Default Company</option>`;
  const activeId = (selectedId !== null && selectedId !== undefined) ? selectedId : (selectedCompanyId !== 'all' ? selectedCompanyId : list[0]?.id);
  return list.map(c => `<option value="${c.id}" ${activeId !== '' && c.id == activeId ? 'selected' : ''}>${esc(c.name)}</option>`).join("");
}

async function getCompaniesList() {
  let list = window.currentCompanies || [];
  if (!list || list.length <= 1) {
    try {
      const res = await fetch(`${API_BASE}/super?action=companies-list`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.companies && data.companies.length > 0) {
        list = data.companies;
        window.currentCompanies = list;
      }
    } catch (e) {}
  }
  if (!list || list.length === 0) {
    list = [{ id: 1, name: "Main Company Branch" }];
  }
  return list;
}

// ── Global Helper: Add/Edit Supplier Modal ──
// ── Global Helper: Add/Edit Supplier Modal ──
async function openSupplierModal(supplierObj = null, onSuccessCallback = null, defaultCompId = null) {
  const isEdit = !!(supplierObj && supplierObj.id);
  const isForkCopy = !!(supplierObj && !supplierObj.id && supplierObj.source_parent_supplier_id);
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSuper = (userObj?.role || '').toLowerCase() === 'superadmin';
  const isExplicitUniversal = isEdit && !supplierObj?.company_id && !defaultCompId;
  const effectiveCompId = isExplicitUniversal ? '' : (supplierObj?.company_id || defaultCompId || (isSuper ? (selectedCompanyId !== 'all' ? selectedCompanyId : '') : (userObj?.company_id || 1)));

  const compOptionsHtml = await getCompaniesOptionsHtml(effectiveCompId);
  const homeState = (typeof currentUser !== 'undefined' && currentUser?.company_state) ? currentUser.company_state : "Andhra Pradesh";
  const supState = supplierObj?.supply_state || homeState;
  const shareChecked = supplierObj ? (supplierObj.share_across_branches !== false) : true;
  const inhouseChecked = Boolean(supplierObj?.is_inhouse);

  let initialContacts = [];
  if (supplierObj?.contacts_json) {
    try {
      initialContacts = typeof supplierObj.contacts_json === 'string' ? JSON.parse(supplierObj.contacts_json) : supplierObj.contacts_json;
    } catch(e){}
  }
  if (!Array.isArray(initialContacts) || initialContacts.length === 0) {
    if (supplierObj?.contact_person || supplierObj?.email || supplierObj?.phone) {
      initialContacts = [{
        name: supplierObj.contact_person || '',
        designation: supplierObj.designation || 'Primary Contact',
        email: supplierObj.email || '',
        phone: supplierObj.phone || ''
      }];
    } else {
      initialContacts = [{ name: '', designation: '', email: '', phone: '' }];
    }
  }

  const opBalDateVal = supplierObj?.opening_balance_date ? (typeof supplierObj.opening_balance_date === 'string' ? supplierObj.opening_balance_date.split('T')[0] : supplierObj.opening_balance_date) : '';

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:820px;width:95%;background:var(--bg-primary);border-radius:14px;border:1px solid var(--border);box-shadow:0 20px 40px rgba(0,0,0,0.25);overflow:hidden;display:flex;flex-direction:column;max-height:90vh;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding:16px 22px;background:var(--bg-secondary,#f1f5f9);">
        <div>
          <h3 style="font-size:16.5px;font-weight:700;color:var(--text1);margin:0;display:flex;align-items:center;gap:8px;">
            ${isEdit ? '✏️ Edit Supplier' : (isForkCopy ? '📋 Separate Branch Supplier Copy' : '🚚 Add New Supplier')}
          </h3>
          <div style="font-size:12px;color:var(--text3);margin-top:2px;">
            ${isForkCopy
              ? 'Save an independent branch-only supplier profile & ledger separate from the Parent/shared record.'
              : 'Register supplier profile, branch sharing / in-house settings, banking & opening balance ledger entry.'}
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-outline closeSupModal" style="border-radius:50%;width:30px;height:30px;padding:0;display:flex;align-items:center;justify-content:center;font-size:16px;">&times;</button>
      </div>

      <form id="supplierForm" style="display:flex;flex-direction:column;flex:1;overflow:hidden;margin:0;">
        <input type="hidden" id="supSourceParentId" value="${esc(supplierObj?.source_parent_supplier_id || '')}">
        <div class="modal-body" style="padding:20px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:18px;">
          
          <!-- 🏢 CARD 1: GENERAL & LEGAL DETAILS -->
          <div style="background:var(--bg-card,#f8fafc);border:1px solid var(--border);border-radius:10px;padding:16px 18px;">
            <h4 style="font-size:13.5px;font-weight:700;color:var(--primary);margin:0 0 14px 0;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border);padding-bottom:8px;">
              🏢 General & Legal Details
            </h4>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;">
              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Target Company Branch</label>
                <select id="supCompanyId" class="form-select">
                  ${isSuper ? `<option value="" ${effectiveCompId === '' ? 'selected' : ''}>-- All Companies (Universal Supplier) --</option>` : ''}
                  ${compOptionsHtml}
                </select>
                <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:8px;padding:8px 10px;border-radius:6px;background:var(--bg-primary,#fff);border:1px solid var(--border);">
                  <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--text1);cursor:pointer;margin:0;">
                    <input type="checkbox" id="supShareAcrossBranches" ${shareChecked ? 'checked' : ''} style="accent-color:var(--primary);width:15px;height:15px;cursor:pointer;">
                    <span>🔗 Share Across Same Company Branches (Parent &amp; Branches)</span>
                  </label>
                  <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#6d28d9;cursor:pointer;margin:0;">
                    <input type="checkbox" id="supIsInhouse" ${inhouseChecked ? 'checked' : ''} style="accent-color:#7c3aed;width:15px;height:15px;cursor:pointer;">
                    <span>🏭 In-House / Parent Group Supplier</span>
                  </label>
                  <div style="width:100%;font-size:11px;color:var(--text3);">
                    Keep checked to share this supplier across all branches of the same company (helps in-house sharing &amp; stock transfers). Uncheck to maintain separately for the selected branch only.
                  </div>
                </div>
              </div>

              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Supplier Legal Name *</label>
                <input type="text" id="supLegalName" class="form-input" required value="${esc(supplierObj?.legal_name || '')}" placeholder="e.g. Sonalika Motors Pvt Ltd">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Trade Name</label>
                <input type="text" id="supTradeName" class="form-input" value="${esc(supplierObj?.trade_name || '')}" placeholder="e.g. Sonalika Agros">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">GSTIN / UIN</label>
                <input type="text" id="supGstin" class="form-input" value="${esc(supplierObj?.gstin || '')}" placeholder="e.g. 37AHMPH1933C1Z7">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Supply State (Supplier Location) *</label>
                <select id="supSupplyState" class="form-select">
                  ${typeof generateIndianStateOptionsHtml === 'function' ? generateIndianStateOptionsHtml(supState, supState) : `<option value="${esc(supState)}" selected>${esc(supState)}</option>`}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Credit Terms Description</label>
                <input type="text" id="supCredit" class="form-input" value="${esc(supplierObj?.credit_terms || 'Immediate')}" placeholder="e.g. 30 Days Net / Credit Line">
              </div>

              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Office / Billing Address</label>
                <textarea id="supAddress" class="form-input" rows="2" placeholder="Plot 45, Industrial Estate, Rajahmundry, AP">${esc(supplierObj?.address || '')}</textarea>
              </div>
            </div>
          </div>

          <!-- 🏦 CARD 2: BANK ACCOUNT & FINANCIAL CREDIT TERMS -->
          <div style="background:var(--bg-card,#f8fafc);border:1px solid var(--border);border-radius:10px;padding:16px 18px;">
            <h4 style="font-size:13.5px;font-weight:700;color:var(--primary);margin:0 0 14px 0;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border);padding-bottom:8px;">
              🏦 Supplier Bank Account & Financial Credit Terms
            </h4>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;">
              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Bank Name</label>
                <input type="text" id="supBankName" class="form-input" value="${esc(supplierObj?.bank_name || '')}" placeholder="e.g. State Bank of India">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Account Number</label>
                <input type="text" id="supBankAccountNo" class="form-input" value="${esc(supplierObj?.bank_account_no || '')}" placeholder="e.g. 38492019482">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">IFSC Code</label>
                <input type="text" id="supBankIfsc" class="form-input" value="${esc(supplierObj?.bank_ifsc || '')}" placeholder="e.g. SBIN0001234">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Branch Name / City</label>
                <input type="text" id="supBankBranch" class="form-input" value="${esc(supplierObj?.bank_branch || '')}" placeholder="e.g. Main Branch, Rajahmundry">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Credit Limit Allowed (₹)</label>
                <input type="number" step="any" id="supCreditLimit" class="form-input" value="${supplierObj?.credit_limit !== undefined ? supplierObj.credit_limit : 0}" placeholder="0.00">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Credit Period (Days)</label>
                <input type="number" id="supCreditPeriodDays" class="form-input" value="${supplierObj?.credit_period_days !== undefined ? supplierObj.credit_period_days : 0}" placeholder="e.g. 30">
              </div>

              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Credit Interest Rate (% p.a.)</label>
                <input type="number" step="any" id="supCreditInterestRate" class="form-input" value="${supplierObj?.credit_interest_rate !== undefined ? supplierObj.credit_interest_rate : 0}" placeholder="0.00">
              </div>
            </div>
          </div>

          <!-- ⚖️ CARD 3: OPENING BALANCE ENTRY & DOCUMENT UPLOAD -->
          <div style="background:var(--bg-card,#f8fafc);border:1px solid var(--border);border-radius:10px;padding:16px 18px;">
            <h4 style="font-size:13.5px;font-weight:700;color:var(--primary);margin:0 0 14px 0;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border);padding-bottom:8px;">
              ⚖️ Opening Balance Entry & Document Upload
            </h4>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;">
              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Opening Balance Amount (₹)</label>
                <input type="number" step="any" id="supOpeningBalance" class="form-input" value="${supplierObj?.opening_balance !== undefined ? supplierObj.opening_balance : 0}" placeholder="0.00">
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Balance Type</label>
                <select id="supOpeningBalanceType" class="form-select">
                  <option value="payable" ${(!supplierObj?.opening_balance_type || supplierObj?.opening_balance_type === 'payable') ? 'selected' : ''}>To Pay / Payable (Company owes Supplier)</option>
                  <option value="advance" ${supplierObj?.opening_balance_type === 'advance' ? 'selected' : ''}>Advance Paid (Supplier owes Company)</option>
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:600;font-size:12px;">Opening Balance Date</label>
                <input type="date" id="supOpeningBalanceDate" class="form-input" value="${esc(opBalDateVal)}">
              </div>

              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Opening Balance Notes / Ledger Reference</label>
                <textarea id="supOpeningBalanceNotes" class="form-input" rows="2" placeholder="e.g. Closing ledger balance verified per statement dated March 31st">${esc(supplierObj?.opening_balance_notes || '')}</textarea>
              </div>

              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Attach Opening Balance Document / Statement (PDF / Image &lt; 10 MB)</label>
                <input type="file" id="supOpeningBalanceDocFile" class="form-input" accept="application/pdf,image/png,image/jpeg,image/webp">
                <input type="hidden" id="supOpeningBalanceDocBase64" value="" data-dirty="0">
                <div id="supOpeningBalanceDocPreview"></div>
              </div>
            </div>
          </div>

          <!-- 👤 CARD 4: CONTACT PERSONS & EMAIL DIRECTORY -->
          <div style="background:var(--bg-card,#f8fafc);border:1px solid var(--border);border-radius:10px;padding:16px 18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--border);padding-bottom:8px;">
              <h4 style="font-size:13.5px;font-weight:700;color:var(--text1);margin:0;display:flex;align-items:center;gap:8px;">
                👤 Contact Persons & Multiple Email Directory
              </h4>
              <button type="button" class="btn btn-xs btn-outline" id="addContactRowBtn">+ Add Contact Person</button>
            </div>

            <div id="supContactsList" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>

        </div>

        <div style="padding:14px 22px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:12px;background:var(--bg-secondary,#f8fafc);">
          <button type="button" class="btn btn-secondary closeSupModal">Cancel</button>
          <button type="submit" class="btn btn-primary" style="padding:8px 22px;font-weight:700;">💾 ${isEdit ? 'Update Supplier' : 'Save Supplier'}</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeSupModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  // Setup Document Attachment Preview & File Reader
  const docFileInput = overlay.querySelector("#supOpeningBalanceDocFile");
  const docBase64Input = overlay.querySelector("#supOpeningBalanceDocBase64");
  const docPreviewContainer = overlay.querySelector("#supOpeningBalanceDocPreview");

  if ((supplierObj?.has_opening_doc || supplierObj?.opening_balance_doc) && docPreviewContainer) {
    docPreviewContainer.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
        <span class="badge badge-purple">📄 Opening Balance Attachment Available</span>
        <button type="button" class="btn btn-xs btn-outline" id="viewExistingDocBtn">👁️ View Attachment</button>
        <button type="button" class="btn btn-xs btn-danger" id="clearExistingDocBtn">🗑️ Clear Attachment</button>
      </div>
    `;
    docPreviewContainer.querySelector("#viewExistingDocBtn")?.addEventListener("click", () => {
      if (supplierObj.id) {
        window.openSecureErpDocument(`${API_BASE}/inventory?action=view-doc&type=supplier&id=${supplierObj.id}`, `Supplier_Doc_${supplierObj.id}`);
      } else if (supplierObj.opening_balance_doc && window.isSafePreviewDataUrl(supplierObj.opening_balance_doc)) {
        const w = window.open();
        w.document.write(`<iframe src="${esc(supplierObj.opening_balance_doc)}" style="width:100%;height:100%;border:none;"></iframe>`);
      }
    });
    docPreviewContainer.querySelector("#clearExistingDocBtn")?.addEventListener("click", () => {
      docBase64Input.value = "";
      docBase64Input.dataset.dirty = "1";
      if (docFileInput) docFileInput.value = "";
      docPreviewContainer.innerHTML = "";
    });
  }

  if (docFileInput) {
    docFileInput.addEventListener("change", async function(e) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const prepared = await window.prepareSafeUploadDocument(file, {
          mode: "doc_or_image",
          maxDim: 1600,
          quality: 0.84
        });
        docBase64Input.value = prepared.dataUrl;
        docBase64Input.dataset.dirty = "1";
        if (docPreviewContainer) {
          docPreviewContainer.innerHTML = `
            <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
              <span class="badge badge-success">📄 ${esc(file.name)} (${(prepared.bytes / 1024).toFixed(1)} KB optimized)</span>
              <button type="button" class="btn btn-xs btn-outline" id="viewNewDocBtn">👁️ View</button>
              <button type="button" class="btn btn-xs btn-danger" id="clearNewDocBtn">🗑️ Clear</button>
            </div>
          `;
          docPreviewContainer.querySelector("#viewNewDocBtn")?.addEventListener("click", () => {
            if (!window.isSafePreviewDataUrl(prepared.dataUrl)) return showToast("Unsafe preview blocked", "error");
            const w = window.open();
            w.document.write(`<iframe src="${esc(prepared.dataUrl)}" style="width:100%;height:100%;border:none;"></iframe>`);
          });
          docPreviewContainer.querySelector("#clearNewDocBtn")?.addEventListener("click", () => {
            docBase64Input.value = "";
            docBase64Input.dataset.dirty = "1";
            docFileInput.value = "";
            docPreviewContainer.innerHTML = "";
          });
        }
      } catch (err) {
        docFileInput.value = "";
        showToast(err.message || "Blocked unsafe document upload", "error");
      }
    });
  }

  const contactsListContainer = overlay.querySelector("#supContactsList");

  function renderContactRow(c = { name: '', designation: '', email: '', phone: '' }) {
    const rowDiv = document.createElement("div");
    rowDiv.style.cssText = "display:grid;grid-template-columns:1fr 1fr 1.2fr 1fr 30px;gap:8px;align-items:center;background:var(--bg-card,#f8fafc);padding:8px 10px;border-radius:6px;border:1px solid var(--border);";
    rowDiv.innerHTML = `
      <input type="text" class="form-input c-name" placeholder="Name" value="${esc(c.name || '')}" style="padding:4px 8px;font-size:12px;">
      <input type="text" class="form-input c-desig" placeholder="Designation" value="${esc(c.designation || '')}" style="padding:4px 8px;font-size:12px;">
      <input type="email" class="form-input c-email" placeholder="Email Address" value="${esc(c.email || '')}" style="padding:4px 8px;font-size:12px;">
      <input type="text" class="form-input c-phone" placeholder="Phone Number" value="${esc(c.phone || '')}" style="padding:4px 8px;font-size:12px;">
      <button type="button" class="btn btn-xs btn-danger removeContactRowBtn" style="padding:2px 6px;">&times;</button>
    `;
    rowDiv.querySelector(".removeContactRowBtn").addEventListener("click", () => {
      if (contactsListContainer.children.length <= 1) return alert("At least 1 contact person row is required.");
      rowDiv.remove();
    });
    contactsListContainer.appendChild(rowDiv);
  }

  initialContacts.forEach(c => renderContactRow(c));

  overlay.querySelector("#addContactRowBtn").addEventListener("click", () => {
    renderContactRow();
    const lastRow = contactsListContainer.lastElementChild;
    if (lastRow) {
      setTimeout(() => {
        lastRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 30);
    }
  });

  overlay.querySelector("#supplierForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "Save Supplier";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
    }

    const contactRows = [];
    contactsListContainer.querySelectorAll("div").forEach(div => {
      const name = div.querySelector(".c-name")?.value.trim() || "";
      const desig = div.querySelector(".c-desig")?.value.trim() || "";
      const email = div.querySelector(".c-email")?.value.trim() || "";
      const phone = div.querySelector(".c-phone")?.value.trim() || "";
      if (name || email || phone || desig) {
        contactRows.push({ name, designation: desig, email, phone });
      }
    });

    const primaryContact = contactRows[0] || {};

    const supCompVal = overlay.querySelector("#supCompanyId").value;
    const payload = {
      id: supplierObj?.id,
      company_id: supCompVal !== "" ? supCompVal : (isSuper ? null : (userObj?.company_id || 1)),
      share_across_branches: overlay.querySelector("#supShareAcrossBranches")?.checked !== false,
      is_inhouse: Boolean(overlay.querySelector("#supIsInhouse")?.checked),
      source_parent_supplier_id: safeInt(overlay.querySelector("#supSourceParentId")?.value) || null,
      legal_name: overlay.querySelector("#supLegalName").value.trim(),
      trade_name: overlay.querySelector("#supTradeName").value.trim() || null,
      gstin: overlay.querySelector("#supGstin").value.trim() || null,
      supply_state: overlay.querySelector("#supSupplyState").value || "Andhra Pradesh",
      address: overlay.querySelector("#supAddress").value.trim() || null,
      contact_person: primaryContact.name || null,
      designation: primaryContact.designation || null,
      email: primaryContact.email || null,
      phone: primaryContact.phone || null,
      credit_terms: overlay.querySelector("#supCredit").value.trim() || "Immediate",
      contacts_json: contactRows,

      // Bank & Finance details
      bank_name: overlay.querySelector("#supBankName")?.value.trim() || null,
      bank_account_no: overlay.querySelector("#supBankAccountNo")?.value.trim() || null,
      bank_ifsc: overlay.querySelector("#supBankIfsc")?.value.trim() || null,
      bank_branch: overlay.querySelector("#supBankBranch")?.value.trim() || null,
      credit_limit: parseFloat(overlay.querySelector("#supCreditLimit")?.value) || 0,
      credit_period_days: parseInt(overlay.querySelector("#supCreditPeriodDays")?.value, 10) || 0,
      credit_interest_rate: parseFloat(overlay.querySelector("#supCreditInterestRate")?.value) || 0,

      // Opening balance details
      opening_balance: parseFloat(overlay.querySelector("#supOpeningBalance")?.value) || 0,
      opening_balance_type: overlay.querySelector("#supOpeningBalanceType")?.value || 'payable',
      opening_balance_date: overlay.querySelector("#supOpeningBalanceDate")?.value || null,
      opening_balance_notes: overlay.querySelector("#supOpeningBalanceNotes")?.value.trim() || null,
      opening_balance_doc: docBase64Input?.dataset.dirty === "1" ? (docBase64Input.value || null) : (isEdit ? undefined : (docBase64Input?.value || null))
    };

    const actionName = isEdit ? "supplier-update" : "supplier-create";

    try {
      const res = await fetch(`${API_BASE}/inventory?action=${actionName}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Supplier saved successfully!", "success");
        overlay.remove();
        if (onSuccessCallback) onSuccessCallback(data.supplier);
      } else showToast(data.error || "Failed to save supplier", "error");
    } catch (err) {
      showToast("Error saving supplier: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });
}

function openSupplierViewModal(supplierObj) {
  if (!supplierObj) return;

  let contacts = [];
  if (supplierObj.contacts_json) {
    try { contacts = typeof supplierObj.contacts_json === 'string' ? JSON.parse(supplierObj.contacts_json) : supplierObj.contacts_json; } catch(e){}
  }
  if (!Array.isArray(contacts) || contacts.length === 0) {
    contacts = [{
      name: supplierObj.contact_person || 'N/A',
      designation: supplierObj.designation || 'Primary Contact',
      email: supplierObj.email || 'N/A',
      phone: supplierObj.phone || 'N/A'
    }];
  }

  const contactsRowsHtml = contacts.map((c, idx) => `
    <tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td style="font-weight:700;color:var(--text1);">${esc(c.name || '—')}</td>
      <td>${esc(c.designation || '—')}</td>
      <td style="color:var(--primary);font-weight:600;"><a href="mailto:${esc(c.email)}" style="color:inherit;">${esc(c.email || '—')}</a></td>
      <td style="font-weight:600;"><a href="tel:${esc(c.phone)}" style="color:inherit;">${esc(c.phone || '—')}</a></td>
    </tr>
  `).join("");

  const opBalDateStr = supplierObj.opening_balance_date ? (typeof supplierObj.opening_balance_date === 'string' ? supplierObj.opening_balance_date.split('T')[0] : supplierObj.opening_balance_date) : '—';
  const opBalTypeBadge = supplierObj.opening_balance_type === 'advance' ? '<span class="badge badge-success">Advance Paid</span>' : '<span class="badge badge-warning">Payable / Due</span>';

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(2px);";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:780px;width:95%;background:var(--bg-primary);border-radius:12px;padding:24px;border:1px solid var(--border);max-height:92vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">🏢 Supplier Profile — ${esc(supplierObj.legal_name)}</h3>
        <button class="btn btn-sm btn-outline closeSupViewModal">&times;</button>
      </div>

      <!-- BASIC DETAILS -->
      <h4 style="font-size:13.5px;font-weight:700;color:var(--primary);margin:0 0 8px 0;">🏢 General & Location Info</h4>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;background:var(--bg-card,#f8fafc);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:13px;line-height:1.6;">
        <div><strong>Legal Name:</strong> ${esc(supplierObj.legal_name)}</div>
        <div><strong>Trade Name:</strong> ${esc(supplierObj.trade_name || '—')}</div>
        <div><strong>Company Branch:</strong> ${esc(supplierObj.company_name || 'Universal (All Companies)')}</div>
        <div><strong>GSTIN / UIN:</strong> <span class="badge badge-purple">${esc(supplierObj.gstin || 'N/A')}</span></div>
        <div><strong>Supply State (Location):</strong> <span class="badge badge-outline" style="font-weight:700;">${esc(supplierObj.supply_state || 'Andhra Pradesh')}</span></div>
        <div><strong>Credit Terms:</strong> ${esc(supplierObj.credit_terms || 'Immediate')}</div>
        <div style="grid-column:span 2;"><strong>Office Address:</strong> ${esc(supplierObj.address || '—')}</div>
      </div>

      <!-- BANK ACCOUNT & FINANCE DETAILS -->
      <h4 style="font-size:13.5px;font-weight:700;color:var(--primary);margin:0 0 8px 0;">🏦 Supplier Bank Account & Financial Credit Details</h4>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;background:var(--bg-card,#f8fafc);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:13px;line-height:1.6;">
        <div><strong>Bank Name:</strong> ${esc(supplierObj.bank_name || '—')}</div>
        <div><strong>Account Number:</strong> <span style="font-family:monospace;font-weight:700;">${esc(supplierObj.bank_account_no || '—')}</span></div>
        <div><strong>IFSC Code:</strong> <span class="badge badge-neutral" style="font-family:monospace;font-weight:700;">${esc(supplierObj.bank_ifsc || '—')}</span></div>
        <div><strong>Branch Name:</strong> ${esc(supplierObj.bank_branch || '—')}</div>
        <div><strong>Credit Limit Allowed:</strong> <span style="font-weight:700;color:var(--success);">${formatCurrency(supplierObj.credit_limit || 0)}</span></div>
        <div><strong>Credit Period:</strong> <span style="font-weight:700;">${supplierObj.credit_period_days || 0} Days</span></div>
        <div style="grid-column:span 2;"><strong>Credit Interest Rate:</strong> <span style="font-weight:700;">${supplierObj.credit_interest_rate || 0}% p.a.</span></div>
      </div>

      <!-- OPENING BALANCE DETAILS -->
      <h4 style="font-size:13.5px;font-weight:700;color:var(--primary);margin:0 0 8px 0;">⚖️ Opening Balance Entry & Document</h4>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;background:var(--bg-card,#f8fafc);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:13px;line-height:1.6;">
        <div><strong>Opening Balance Amount:</strong> <span style="font-weight:700;font-size:14px;">${formatCurrency(supplierObj.opening_balance || 0)}</span> ${opBalTypeBadge}</div>
        <div><strong>Balance Date:</strong> ${opBalDateStr}</div>
        <div style="grid-column:span 2;"><strong>Notes / Reference:</strong> ${esc(supplierObj.opening_balance_notes || '—')}</div>
        <div style="grid-column:span 2;">
          <strong>Opening Balance Document:</strong>
          ${(supplierObj.has_opening_doc || supplierObj.opening_balance_doc) ? `
            <button type="button" class="btn btn-xs btn-outline" id="viewSupOpeningDocBtn" style="margin-left:8px;">📄 View Attached Document</button>
          ` : '<span style="color:var(--text3);margin-left:8px;">No document attached</span>'}
        </div>
      </div>

      <h4 style="font-size:14px;font-weight:700;color:var(--text1);margin-bottom:8px;">👥 Contact Persons & Email Directory</h4>
      <div class="table-container" style="max-height:220px;overflow-y:auto;margin-bottom:20px;">
        <table class="data-table" style="width:100%;font-size:12px;">
          <thead>
            <tr>
              <th style="width:30px;text-align:center;">#</th>
              <th>Contact Name</th>
              <th>Designation</th>
              <th>Email Address</th>
              <th>Phone Number</th>
            </tr>
          </thead>
          <tbody>
            ${contactsRowsHtml}
          </tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;">
        <button type="button" class="btn btn-primary" id="printSupProfileBtn">🖨️ Print Supplier Profile</button>
        <button type="button" class="btn btn-secondary closeSupViewModal">Close</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeSupViewModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  if (supplierObj.has_opening_doc || supplierObj.opening_balance_doc) {
    overlay.querySelector("#viewSupOpeningDocBtn")?.addEventListener("click", () => {
      if (supplierObj.id) {
        window.openSecureErpDocument(`${API_BASE}/inventory?action=view-doc&type=supplier&id=${supplierObj.id}`, `Supplier_Doc_${supplierObj.id}`);
      } else if (supplierObj.opening_balance_doc && window.isSafePreviewDataUrl(supplierObj.opening_balance_doc)) {
        const w = window.open();
        w.document.write(`<iframe src="${esc(supplierObj.opening_balance_doc)}" style="width:100%;height:100%;border:none;"></iframe>`);
      }
    });
  }

  overlay.querySelector("#printSupProfileBtn").addEventListener("click", () => {
    printSupplierProfile(supplierObj);
  });
}

function printSupplierProfile(s) {
  const printWin = window.open("", "_blank", "width=850,height=950");
  if (!printWin) return alert("Please allow popups to print Supplier Profile.");

  let contacts = [];
  if (s.contacts_json) {
    try { contacts = typeof s.contacts_json === 'string' ? JSON.parse(s.contacts_json) : s.contacts_json; } catch(e){}
  }
  if (!Array.isArray(contacts) || contacts.length === 0) {
    contacts = [{
      name: s.contact_person || 'N/A',
      designation: s.designation || 'Primary Contact',
      email: s.email || 'N/A',
      phone: s.phone || 'N/A'
    }];
  }

  const contactsRowsHtml = contacts.map((c, idx) => `
    <tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td style="font-weight:bold;">${esc(c.name || '—')}</td>
      <td>${esc(c.designation || '—')}</td>
      <td>${esc(c.email || '—')}</td>
      <td>${esc(c.phone || '—')}</td>
    </tr>
  `).join("");

  const opBalDateStr = s.opening_balance_date ? (typeof s.opening_balance_date === 'string' ? s.opening_balance_date.split('T')[0] : s.opening_balance_date) : '—';
  const opBalTypeStr = s.opening_balance_type === 'advance' ? 'Advance Paid' : 'Payable / Due';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Supplier Profile - ${esc(s.legal_name)}</title>
      <style>
        @page { size: A4 portrait; margin: 15mm; }
        body { font-family: 'Arial', sans-serif; font-size: 13px; color: #000; padding: 20px; }
        .card { border: 2px solid #334155; border-radius: 8px; padding: 20px; }
        .header { border-bottom: 2px solid #334155; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; }
        .title { font-size: 20px; font-weight: 900; color: #1e293b; text-transform: uppercase; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px; font-size: 13px; }
        .sec-title { font-size: 14px; font-weight: bold; margin-top: 14px; margin-bottom: 6px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1px solid #cbd5e1; padding: 8px 10px; font-size: 12px; }
        th { background: #f1f5f9; text-align: left; }
        @media print { .no-print { display: none !important; } }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:16px;text-align:right;">
        <button onclick="window.print()" style="background:#2563eb;color:#fff;border:none;padding:10px 22px;border-radius:6px;font-weight:bold;cursor:pointer;">🖨️ Print Profile</button>
      </div>
      <div class="card">
        <div style="margin-bottom:10px;padding-bottom:8px;border-bottom:1px dashed #cbd5e1;">
          ${window.renderPrintCompanyBlock({ company_id: s.company_id, company_name: s.company_name }, `
            <div style="font-size:15px;font-weight:800;color:#0f172a;text-transform:uppercase;">${esc(s.company_name || 'Company Profile')}</div>
            <div style="font-size:11px;color:#64748b;">Supplier Profile &amp; Opening Ledger Summary</div>
          `, { size: 40 })}
        </div>
        <div class="header">
          <div>
            <div class="title">${esc(s.legal_name)}</div>
            <div style="font-size:13px;color:#475569;">${esc(s.trade_name || '')}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-weight:bold;">GSTIN: ${esc(s.gstin || 'N/A')}</div>
            <div>Company Branch: ${esc(s.company_name || 'Universal')}</div>
          </div>
        </div>

        <div class="sec-title">🏢 General & Location Info</div>
        <div class="grid">
          <div><b>Supply State (Location):</b> ${esc(s.supply_state || 'Andhra Pradesh')}</div>
          <div><b>Credit Terms:</b> ${esc(s.credit_terms || 'Immediate')}</div>
          <div style="grid-column:span 2;"><b>Office / Billing Address:</b> ${esc(s.address || '—')}</div>
        </div>

        <div class="sec-title">🏦 Bank Account & Financial Details</div>
        <div class="grid">
          <div><b>Bank Name:</b> ${esc(s.bank_name || '—')}</div>
          <div><b>Account Number:</b> ${esc(s.bank_account_no || '—')}</div>
          <div><b>IFSC Code:</b> ${esc(s.bank_ifsc || '—')}</div>
          <div><b>Branch Name:</b> ${esc(s.bank_branch || '—')}</div>
          <div><b>Credit Limit Allowed:</b> ${formatCurrency(s.credit_limit || 0)}</div>
          <div><b>Credit Period / Interest:</b> ${s.credit_period_days || 0} Days (${s.credit_interest_rate || 0}% p.a.)</div>
        </div>

        <div class="sec-title">⚖️ Opening Balance Entry</div>
        <div class="grid">
          <div><b>Opening Balance Amount:</b> ${formatCurrency(s.opening_balance || 0)} (${opBalTypeStr})</div>
          <div><b>Balance Date:</b> ${opBalDateStr}</div>
          <div style="grid-column:span 2;"><b>Notes:</b> ${esc(s.opening_balance_notes || '—')}</div>
        </div>

        <div class="sec-title">👥 Contact Persons & Email Directory</div>
        <table>
          <thead>
            <tr>
              <th style="width:30px;">#</th>
              <th>Contact Name</th>
              <th>Designation</th>
              <th>Email Address</th>
              <th>Phone Number</th>
            </tr>
          </thead>
          <tbody>
            ${contactsRowsHtml}
          </tbody>
        </table>
      </div>
    </body>
    </html>
  `;

  printWin.document.write(html);
  printWin.document.close();
}

// ── SubTab 1: Products Master ──
async function loadProductsSubTab() {
  const subContent = document.getElementById("invSubContent");
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSuper = (userObj?.role || '').toLowerCase() === 'superadmin' || userObj?.username === 'superadmin';
  const initialCompId = getActiveCompId();
  const effectiveCompId = (initialCompId && initialCompId !== 'all') ? initialCompId : (isSuper ? 'all' : (userObj?.company_id || 1));
  const compOptionsHtml = await getCompaniesOptionsHtml(effectiveCompId);

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">Product Catalog Master</h3>
        <div style="font-size:12px;color:var(--text3);margin-top:2px;">Manage products, pricing, minimum reorder thresholds, and assigned suppliers.</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <select id="prodCompanyFilter" class="form-select" style="max-width:185px;font-size:12.5px;padding:6px 10px;" title="Filter products by company branch">
          ${isSuper ? '<option value="all">🏢 All Companies</option>' : ''}
          ${compOptionsHtml}
        </select>
        <input type="text" id="prodSearchInp" class="form-input" placeholder="🔍 Search SKU (sku-001, sku001, 001, 1), product name, brand, model, HSN..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:270px;">
        <button class="btn btn-secondary" id="exportProdBtn" title="Export inventory data based on current search & company filter" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">
          📊 Export Excel / CSV
        </button>
        <button class="btn btn-secondary" id="dlTemplateHeaderBtn">📄 Download Template</button>
        <button class="btn btn-secondary" id="importExcelBtn">📥 Import Excel / CSV</button>
        <button class="btn btn-secondary" id="printBarcodeLabelsBtn" title="Print Barcode Stickers (Thermal & A4 Sheets)" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">🏷️ Barcode Labels</button>
        <button class="btn btn-outline" id="syncProdSuppliersBranchesBtn" title="Sync shared assigned suppliers across all matching products in other branches of the same company" style="display:inline-flex;align-items:center;gap:5px;font-weight:600;">🔄 Sync Suppliers to Branches</button>
        <button class="btn btn-secondary" id="deletedProdBtn" title="View & recover deleted inventory products with their original SKU codes" style="display:inline-flex;align-items:center;gap:5px;font-weight:600;">🗑️ Deleted Items</button>
        ${isSuper ? `<button class="btn btn-secondary" id="dedupeProdBtn" title="Preview & merge duplicate active products sharing Company, Product Name, Brand & Model" style="display:inline-flex;align-items:center;gap:5px;font-weight:600;color:#b45309;border-color:#fde68a;background:#fffbeb;">🧹 Clean Duplicates</button>` : ''}
        <button class="btn btn-primary" id="addProdBtn">+ Add New Product</button>
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th data-sort-key="sku">SKU</th>
            <th data-sort-key="name" class="col-prod-name">Product Name</th>
            <th data-sort-key="brand" class="col-brand-model">Brand / Model</th>
            <th data-sort-key="serial_no">Serial No.</th>
            <th data-sort-key="supplier_name">Assigned Supplier</th>
            <th data-sort-key="hsn_sac">HSN/SAC</th>
            <th data-sort-key="gst_rate">GST %</th>
            <th data-sort-key="purchase_rate">Pur Rate (Excl / Incl)</th>
            <th data-sort-key="transport_expenses">Transport Exp</th>
            <th data-sort-key="selling_percentage">Selling %</th>
            <th data-sort-key="selling_rate">Selling Price (Excl)</th>
            <th data-sort-key="mrp">MRP (Incl Tax)</th>
            <th data-sort-key="current_stock">In Stock</th>
            <th data-sort-key="weight">Weight</th>
            <th data-sort-key="rack_no">Rack No.</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="prodTableBody">
          <tr><td colspan="16" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading product catalog...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="prodInfo"></div>
      <div id="prodPagination" class="pagination"></div>
    </div>

    <!-- PRODUCT MODAL -->
    <div class="modal-overlay" id="prodModal" style="display:none;">
      <div class="modal-box" style="max-width:700px;">
        <div class="modal-header">
          <h3 id="prodModalTitle">📦 Add Product to Inventory</h3>
          <button class="modal-close" id="prodModalClose">&times;</button>
        </div>
        <form id="prodForm">
          <input type="hidden" id="pEditingId" value="">
          <div class="modal-body">
            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px;">
              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label">Product Name *</label>
                <input type="text" id="pName" class="form-input" required placeholder="Power Tiller 13HP">
              </div>

              <div class="form-group" style="grid-column: span 2;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:8px;">
                  <div>
                    <label class="form-label" style="margin:0;font-weight:700;color:var(--text1);font-size:13px;">🏢 Suppliers & Sourcing (Multi-Supplier Support)</label>
                    <div style="font-size:11.5px;color:var(--text3);margin-top:1px;">Designate Primary vendor (⭐) and add alternate suppliers with specific part numbers & rates.</div>
                  </div>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-xs btn-outline" id="quickAddSupInProdBtn">+ Quick New Supplier</button>
                    <button type="button" class="btn btn-xs btn-primary" id="pAddSupplierRowBtn" style="font-weight:600;">+ Add Supplier Row</button>
                  </div>
                </div>

                <select id="pSupplierId" style="display:none;"></select>

                <div style="border:1px solid var(--border);border-radius:8px;overflow-x:auto;background:var(--bg2, #fafafa);box-shadow:inset 0 1px 3px rgba(0,0,0,0.02);">
                  <table style="width:100%;border-collapse:collapse;font-size:12.5px;" id="pSuppliersTable">
                    <thead style="background:var(--bg1);border-bottom:1px solid var(--border);font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.5px;">
                      <tr>
                        <th style="padding:6px 8px;text-align:center;width:65px;" title="Designate as primary/preferred supplier">Primary ⭐</th>
                        <th style="padding:6px 10px;text-align:left;">Supplier / Vendor *</th>
                        <th style="padding:6px 8px;text-align:left;width:145px;">Vendor Part No.</th>
                        <th style="padding:6px 8px;text-align:left;width:130px;">Pur Rate (₹)</th>
                        <th style="padding:6px 8px;text-align:center;width:45px;">Del</th>
                      </tr>
                    </thead>
                    <tbody id="pSuppliersTableBody">
                      <!-- Dynamic rows -->
                    </tbody>
                  </table>
                </div>
                <div style="margin-top:8px;padding:7px 10px;border-radius:6px;background:var(--bg-secondary,#f8fafc);border:1px dashed var(--border);">
                  <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--primary);cursor:pointer;margin:0;">
                    <input type="checkbox" id="pSyncSuppliersBranches" checked style="accent-color:var(--primary);width:15px;height:15px;cursor:pointer;">
                    <span>🔄 Sync shared suppliers assigned here across matching products in other branches of this company</span>
                  </label>
                  <div style="font-size:11px;color:var(--text3);margin-top:2px;">
                    Uncheck to maintain suppliers separately for this branch&apos;s product without syncing from/to Parent or sibling branches.
                  </div>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">SKU Code (Auto-generated if empty)</label>
                <input type="text" id="pSku" class="form-input" placeholder="Auto (e.g. SKU-001)">
              </div>
              <div class="form-group">
                <label class="form-label">Brand</label>
                <input type="text" id="pBrand" class="form-input" placeholder="Shrachi">
              </div>
              <div class="form-group">
                <label class="form-label">Model</label>
                <input type="text" id="pModel" class="form-input" placeholder="Virat 13hp">
              </div>
              <div class="form-group">
                <label class="form-label">Product Serial No.</label>
                <input type="text" id="pSerialNo" class="form-input" placeholder="e.g. SN-8894102">
              </div>
              <div class="form-group">
                <label class="form-label">HSN / SAC Code</label>
                <input type="text" id="pHsn" class="form-input" placeholder="84328020">
              </div>
              <div class="form-group">
                <label class="form-label">GST Rate (%) *</label>
                <input type="number" step="0.01" id="pGst" class="form-input" value="18" required>
              </div>
              <div class="form-group">
                <label class="form-label">Purchase Rate (Excl. Tax ₹) *</label>
                <input type="number" step="0.01" id="pPurRate" class="form-input" required placeholder="100000">
              </div>
              <div class="form-group">
                <label class="form-label">Purchase Rate (Incl. Tax ₹)</label>
                <input type="number" step="0.01" id="pPurRateIncl" class="form-input" placeholder="118000">
              </div>
              <div class="form-group">
                <label class="form-label">Transport Expenses (₹)</label>
                <input type="number" step="0.01" id="pTransportExp" class="form-input" value="0" placeholder="2000">
              </div>
              <div class="form-group">
                <label class="form-label">Selling Percentage (%)</label>
                <input type="number" step="0.01" id="pSellingPct" class="form-input" value="0" placeholder="0">
              </div>
              <div class="form-group">
                <label class="form-label">Selling Price Excl. Tax (₹)</label>
                <input type="number" step="0.01" id="pSellRate" class="form-input" placeholder="200000">
              </div>
              <div class="form-group">
                <label class="form-label">MRP Incl. Tax (₹)</label>
                <input type="number" step="0.01" id="pMrp" class="form-input" placeholder="236000">
              </div>
              <div class="form-group">
                <label class="form-label">Current Stock Qty</label>
                <input type="number" id="pStock" class="form-input" value="10">
              </div>
              <div class="form-group">
                <label class="form-label">Min Reorder Stock</label>
                <input type="number" id="pMinStock" class="form-input" value="5">
              </div>
              <div class="form-group">
                <label class="form-label">Product Weight (kg)</label>
                <input type="number" step="0.001" id="pWeight" class="form-input" placeholder="e.g. 1.5">
              </div>
              <div class="form-group">
                <label class="form-label">Rack / Shelf Location</label>
                <input type="text" id="pRack" class="form-input" placeholder="Shed A-1">
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="prodModalCancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="prodModalSubmitBtn">💾 Save Product</button>
          </div>
        </form>
      </div>
    </div>
  `;

  let currentProductsList = [];

  function autoCalcFormRates() {
    const prExcl = parseFloat(document.getElementById("pPurRate")?.value || 0);
    const gst = parseSpreadsheetGstRate(document.getElementById("pGst")?.value, 0);
    let prIncl = parseFloat(document.getElementById("pPurRateIncl")?.value || 0);
    const transport = parseFloat(document.getElementById("pTransportExp")?.value || 0);
    const sellPct = parseFloat(document.getElementById("pSellingPct")?.value || 0);

    const activeId = document.activeElement ? document.activeElement.id : "";

    if (activeId === "pPurRate" || activeId === "pGst" || activeId === "" || activeId === "pPurRateIncl") {
      if (activeId !== "pPurRateIncl" || !prIncl) {
        prIncl = Math.round(prExcl * (1 + gst / 100) * 100) / 100;
        const el = document.getElementById("pPurRateIncl");
        if (el) el.value = prIncl || '';
      }
    }

    let finalSellingExcl = parseFloat(document.getElementById("pSellRate")?.value || 0);

    if (activeId === "pPurRate" || activeId === "pGst" || activeId === "pPurRateIncl" || activeId === "pTransportExp" || activeId === "pSellingPct" || activeId === "") {
      const baseCostExcl = prExcl + transport;
      if (sellPct > 0) {
        finalSellingExcl = Math.round((baseCostExcl * (1 + sellPct / 100)) * 100) / 100;
      } else {
        finalSellingExcl = Math.round(baseCostExcl * 100) / 100;
      }
      if (document.getElementById("pSellRate")) document.getElementById("pSellRate").value = finalSellingExcl || '';
    }

    // MRP (Incl Tax) is automatically calculated on Selling Price (Excl) with relevant GST % of that product if user has not manually entered/overridden MRP
    const mrpEl = document.getElementById("pMrp");
    if (activeId === "pMrp") {
      if (mrpEl) {
        mrpEl.dataset.userOverridden = mrpEl.value.trim() !== "" ? "true" : "false";
        const enteredMrp = parseSpreadsheetNumber(mrpEl.value, 0);
        const sellRateEl = document.getElementById("pSellRate");
        if (enteredMrp > 0 && sellRateEl && (!finalSellingExcl || finalSellingExcl <= 0)) {
          sellRateEl.value = Math.round((enteredMrp / (1 + gst / 100)) * 100) / 100;
        }
      }
    }

    const isMrpEnteredByUser = mrpEl && mrpEl.dataset.userOverridden === "true" && mrpEl.value.trim() !== "";
    const currentSellingExcl = parseFloat(document.getElementById("pSellRate")?.value || 0);

    if (!isMrpEnteredByUser && currentSellingExcl > 0) {
      const finalMrpIncl = Math.round((currentSellingExcl * (1 + gst / 100)) * 100) / 100;
      if (mrpEl) {
        mrpEl.value = finalMrpIncl || '';
      }
    }
  }

  ["pPurRate", "pGst", "pPurRateIncl", "pTransportExp", "pSellingPct", "pSellRate", "pMrp"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", autoCalcFormRates);
  });

  let cachedModalSuppliers = [];

  function getSupplierOptionsHtml(selectedId = null) {
    return `<option value="">-- Select Approved Supplier --</option>` +
      cachedModalSuppliers.map(s =>
        `<option value="${s.id}" ${selectedId == s.id ? 'selected' : ''}>${esc(s.legal_name)}${s.trade_name ? ` (${esc(s.trade_name)})` : ''}</option>`
      ).join('');
  }

  function appendSupplierRow(item = {}, isChecked = false, autoScroll = false) {
    const tbody = document.getElementById("pSuppliersTableBody");
    if (!tbody) return;

    const tr = document.createElement("tr");
    tr.className = "p-sup-row";
    tr.style.borderBottom = "1px solid var(--border)";

    const isPrimary = isChecked || Boolean(item.is_primary);
    const supId = item.supplier_id || '';
    const partNo = esc(item.supplier_part_no || item.part_no || '');
    const purRate = (item.purchase_rate !== undefined && item.purchase_rate !== null && item.purchase_rate !== '') ? item.purchase_rate : '';

    tr.innerHTML = `
      <td style="padding:6px 8px;text-align:center;vertical-align:middle;">
        <input type="radio" name="pPrimarySupplierRadio" class="p-sup-primary-radio" ${isPrimary ? 'checked' : ''} title="Mark as Primary Supplier" style="transform:scale(1.2);cursor:pointer;">
      </td>
      <td style="padding:5px 8px;vertical-align:middle;">
        <select class="form-select p-sup-select" style="font-size:12.5px;padding:5px 8px;" required>
          ${getSupplierOptionsHtml(supId)}
        </select>
      </td>
      <td style="padding:5px 8px;vertical-align:middle;">
        <input type="text" class="form-input p-sup-partno" value="${partNo}" placeholder="Part / Code" style="font-size:12px;padding:5px 8px;">
      </td>
      <td style="padding:5px 8px;vertical-align:middle;">
        <input type="number" step="0.01" class="form-input p-sup-rate" value="${purRate}" placeholder="0.00" style="font-size:12px;padding:5px 8px;">
      </td>
      <td style="padding:5px 8px;text-align:center;vertical-align:middle;">
        <button type="button" class="btn btn-xs btn-outline p-sup-del-btn" title="Remove" style="color:var(--danger);border-color:var(--danger);padding:2px 6px;font-size:11px;">🗑️</button>
      </td>
    `;

    tbody.appendChild(tr);

    if (autoScroll) {
      setTimeout(() => {
        tr.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 30);
    }

    const radio = tr.querySelector(".p-sup-primary-radio");
    const sel = tr.querySelector(".p-sup-select");
    const delBtn = tr.querySelector(".p-sup-del-btn");
    const rateInp = tr.querySelector(".p-sup-rate");

    radio.addEventListener("change", () => {
      if (radio.checked) {
        const chosenId = sel.value;
        const hiddenSel = document.getElementById("pSupplierId");
        if (hiddenSel) hiddenSel.value = chosenId;
        const curRate = parseFloat(rateInp.value || 0);
        const modalPurRate = document.getElementById("pPurRate");
        if (curRate > 0 && modalPurRate && (!modalPurRate.value || parseFloat(modalPurRate.value) === 0)) {
          modalPurRate.value = curRate;
          autoCalcFormRates();
        }
      }
    });

    sel.addEventListener("change", () => {
      if (radio.checked) {
        const hiddenSel = document.getElementById("pSupplierId");
        if (hiddenSel) hiddenSel.value = sel.value;
      }
    });

    delBtn.addEventListener("click", () => {
      const allRows = tbody.querySelectorAll(".p-sup-row");
      if (allRows.length <= 1) {
        sel.value = "";
        tr.querySelector(".p-sup-partno").value = "";
        rateInp.value = "";
        radio.checked = true;
        const hiddenSel = document.getElementById("pSupplierId");
        if (hiddenSel) hiddenSel.value = "";
        return;
      }
      const wasChecked = radio.checked;
      tr.remove();
      if (wasChecked) {
        const firstRemainingRadio = tbody.querySelector(".p-sup-primary-radio");
        if (firstRemainingRadio) {
          firstRemainingRadio.checked = true;
          firstRemainingRadio.dispatchEvent(new Event("change"));
        }
      }
    });
  }

  function renderModalSupplierRows(initialData = null) {
    const tbody = document.getElementById("pSuppliersTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    let list = [];
    if (Array.isArray(initialData) && initialData.length > 0) {
      list = initialData;
    } else if (initialData && typeof initialData === 'object' && initialData.supplier_id) {
      list = [initialData];
    } else if (typeof initialData === 'number' || typeof initialData === 'string') {
      const supId = safeInt(initialData);
      if (supId) {
        list = [{ supplier_id: supId, is_primary: true }];
      }
    }

    if (list.length === 0) {
      appendSupplierRow({}, true);
    } else {
      let hasPrimary = list.some(s => Boolean(s.is_primary));
      list.forEach((item, idx) => {
        const isCheck = hasPrimary ? Boolean(item.is_primary) : (idx === 0);
        appendSupplierRow(item, isCheck);
      });
    }

    const checkedRadio = tbody.querySelector(".p-sup-primary-radio:checked");
    if (checkedRadio) {
      const row = checkedRadio.closest("tr");
      const chosenSupId = row?.querySelector(".p-sup-select")?.value;
      const hiddenSel = document.getElementById("pSupplierId");
      if (hiddenSel) hiddenSel.value = chosenSupId || "";
    }
  }

  // Populate supplier select in modal
  async function populateSuppliersDropdown(initialData = null, overrideCompId = null) {
    try {
      const curCompId = overrideCompId || getActiveCompId();
      const compParam = (curCompId && curCompId !== 'all') ? `&company_id=${curCompId}` : (curCompId === 'all' ? `&company_id=all` : '');
      const res = await fetch(`${API_BASE}/inventory?action=suppliers-list${compParam}`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.suppliers) {
        cachedModalSuppliers = data.suppliers;
        const sel = document.getElementById("pSupplierId");
        if (sel) {
          sel.innerHTML = `<option value="">-- Select Supplier (Optional) --</option>` +
            data.suppliers.map(s => `<option value="${s.id}">${esc(s.legal_name)} ${s.trade_name ? `(${esc(s.trade_name)})` : ''}</option>`).join("");
        }
      }
      renderModalSupplierRows(initialData);
    } catch (e) {
      console.error("populateSuppliersDropdown error:", e);
    }
  }

  function openProductSuppliersPopover(p) {
    const existing = document.getElementById("prodSuppliersModalOverlay");
    if (existing) existing.remove();

    const sups = Array.isArray(p.suppliers) ? p.suppliers : [];
    const overlay = document.createElement("div");
    overlay.id = "prodSuppliersModalOverlay";
    overlay.style.position = "fixed";
    overlay.style.top = "0";
    overlay.style.left = "0";
    overlay.style.width = "100%";
    overlay.style.height = "100%";
    overlay.style.background = "rgba(15,23,42,0.6)";
    overlay.style.backdropFilter = "blur(4px)";
    overlay.style.display = "flex";
    overlay.style.alignItems = "center";
    overlay.style.justifyContent = "center";
    overlay.style.zIndex = "99999";

    overlay.innerHTML = `
      <div style="background:var(--bg1, #ffffff);border:1px solid var(--border);border-radius:12px;width:95%;max-width:700px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.25);overflow:hidden;">
        <div style="padding:14px 18px;background:var(--bg2, #f8fafc);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
          <div>
            <h3 style="margin:0;font-size:16px;font-weight:700;color:var(--text1);display:flex;align-items:center;gap:8px;">
              <span>🏢 Sourcing & Suppliers Directory</span>
              <span class="badge badge-purple" style="font-size:11px;">${esc(p.display_sku || p.sku || 'SKU-' + p.id)}</span>
            </h3>
            <div style="font-size:12.5px;color:var(--text2);margin-top:2px;">
              <strong>${esc(p.name)}</strong> ${p.model ? `(Model: ${esc(p.model)})` : ''}
            </div>
          </div>
          <button type="button" class="closeSupModalBtn" style="background:none;border:none;font-size:22px;color:var(--text3);cursor:pointer;line-height:1;">&times;</button>
        </div>

        <div style="padding:16px;max-height:65vh;overflow-y:auto;">
          <div style="font-size:12px;color:var(--text3);margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
            <span>Procured from <strong>${sups.length} supplier(s)</strong>. Primary supplier is marked with ⭐.</span>
            <span style="font-weight:600;color:var(--text2);">Current Stock: ${p.current_stock || 0} ${esc(p.unit_of_measure || 'NOS')}</span>
          </div>

          <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;">
            <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
              <thead style="background:var(--bg2, #f1f5f9);border-bottom:1px solid var(--border);font-size:11px;color:var(--text2);text-transform:uppercase;">
                <tr>
                  <th style="padding:8px 10px;text-align:center;width:75px;">Role</th>
                  <th style="padding:8px 10px;text-align:left;">Supplier Name</th>
                  <th style="padding:8px 10px;text-align:left;">Vendor Part No.</th>
                  <th style="padding:8px 10px;text-align:right;">Pur Rate (Excl)</th>
                  <th style="padding:8px 10px;text-align:right;">Pur Rate (Incl)</th>
                  <th style="padding:8px 10px;text-align:center;">Last Purchased</th>
                </tr>
              </thead>
              <tbody>
                ${sups.length === 0 ? `
                  <tr><td colspan="6" style="text-align:center;padding:16px;color:var(--text3);">No suppliers linked yet.</td></tr>
                ` : sups.map(s => `
                  <tr style="border-bottom:1px solid var(--border);background:${s.is_primary ? 'rgba(99,102,241,0.05)' : 'transparent'};">
                    <td style="padding:8px 10px;text-align:center;vertical-align:middle;">
                      ${s.is_primary 
                        ? `<span class="badge badge-success" style="font-size:10.5px;font-weight:700;">⭐ Primary</span>` 
                        : `<span class="badge badge-neutral" style="font-size:10.5px;color:var(--text3);">Alternate</span>`
                      }
                    </td>
                    <td style="padding:8px 10px;vertical-align:middle;">
                      <div style="font-weight:600;color:var(--text1);">${esc(s.supplier_name)}</div>
                      ${s.trade_name ? `<div style="font-size:11px;color:var(--text3);">${esc(s.trade_name)}</div>` : ''}
                    </td>
                    <td style="padding:8px 10px;vertical-align:middle;font-family:monospace;font-weight:600;color:var(--text2);">
                      ${esc(s.supplier_part_no || '—')}
                    </td>
                    <td style="padding:8px 10px;text-align:right;vertical-align:middle;font-weight:700;color:var(--text1);">
                      ${s.purchase_rate > 0 ? formatCurrency(s.purchase_rate) : '—'}
                    </td>
                    <td style="padding:8px 10px;text-align:right;vertical-align:middle;color:var(--text3);font-size:11.5px;">
                      ${s.purchase_rate_incl_tax > 0 ? formatCurrency(s.purchase_rate_incl_tax) : '—'}
                    </td>
                    <td style="padding:8px 10px;text-align:center;vertical-align:middle;font-size:11.5px;color:var(--text2);">
                      ${s.last_purchase_date ? formatDate(s.last_purchase_date) : '<span style="color:var(--text3);">Never</span>'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div style="padding:12px 18px;background:var(--bg2, #f8fafc);border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-sm btn-outline closeSupModalBtn">Close</button>
          <button type="button" class="btn btn-sm btn-primary editFromSupModalBtn" style="font-weight:600;">✏️ Edit Product Sourcing</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    overlay.querySelectorAll(".closeSupModalBtn").forEach(b => b.addEventListener("click", () => overlay.remove()));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });

    const editBtn = overlay.querySelector(".editFromSupModalBtn");
    if (editBtn) {
      editBtn.addEventListener("click", () => {
        overlay.remove();
        const editTriggerBtn = document.querySelector(`.editProdBtn[data-id="${p.id}"]`);
        if (editTriggerBtn) {
          editTriggerBtn.click();
        }
      });
    }
  }

  let sortKey = 'sku';
  let sortDir = 'asc';
  let hasExplicitSortClick = false;
  let prodSearchTimer = null;

  const prodLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "prodTableBody",
    paginationContainer: "prodPagination",
    infoContainer: "prodInfo",
    emptyHtml: `<tr><td colspan="16" style="text-align:center;padding:20px;color:var(--text3);">No products found matching current filters.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const searchTerm = (document.getElementById("prodSearchInp")?.value || "").trim();
      const selComp = document.getElementById("prodCompanyFilter")?.value || getActiveCompId();
      const compParam = (selComp && selComp !== 'all') ? `&company_id=${selComp}` : (selComp === 'all' ? `&company_id=all` : '');
      const effectiveSortKey = (searchTerm && !hasExplicitSortClick) ? 'relevance' : sortKey;
      const url = `${API_BASE}/inventory?action=products${compParam}&page=${page}&limit=${limit}&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(effectiveSortKey)}&sort_dir=${encodeURIComponent(sortDir)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch products");
      return {
        items: data.products || [],
        total: data.pagination ? data.pagination.total : (data.products || []).length
      };
    },
    renderRow: (p) => {
      const selComp = document.getElementById("prodCompanyFilter")?.value || "all";
      const userRole = (window.currentUser?.role || '').toLowerCase();
      const isSuper = userRole === 'superadmin' || window.currentUser?.username === 'superadmin';
      const isAllSuper = isSuper && (selComp === 'all');
      const displaySku = isAllSuper ? (p.all_companies_sku || p.sku || ('SKU-' + p.id)) : (p.sku || ('SKU-' + p.id));
      p.display_sku = displaySku;

      return `
        <tr>
          <td><span class="badge badge-purple">${esc(displaySku)}</span></td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(p.name)}</td>
          <td class="col-brand-model" title="${esc((p.brand || '—') + ' / ' + (p.model || '—'))}">
            <div style="font-weight:700;color:var(--text1);font-size:12px;">${esc(p.brand || '—')}</div>
            ${p.model ? `<div class="col-brand-model-wrap" style="font-size:11.5px;color:var(--text3);margin-top:2px;">${esc(p.model)}</div>` : '<span style="font-size:11px;color:var(--text3);">—</span>'}
          </td>
          <td><span class="badge badge-neutral" style="font-family:monospace;font-weight:600;">${esc(p.serial_no || '—')}</span></td>
          <td>
            ${(() => {
              const sups = Array.isArray(p.suppliers) ? p.suppliers : [];
              const primarySup = sups.find(s => s.is_primary) || sups[0];
              const primaryName = primarySup ? (primarySup.supplier_name || primarySup.trade_name) : p.supplier_name;

              if (sups.length > 1) {
                return `
                  <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                    <span class="badge badge-outline" style="font-weight:700;color:var(--text1);" title="Primary Supplier">⭐ ${esc(primaryName || 'Primary')}</span>
                    <button type="button" class="viewProdSuppliersBtn" data-id="${p.id}" style="font-size:10.5px;padding:2px 6px;border-radius:12px;font-weight:700;border:none;cursor:pointer;background:#6366f1;color:#fff;line-height:1.3;box-shadow:0 1px 2px rgba(99,102,241,0.3);" title="View all ${sups.length} approved suppliers">
                      +${sups.length - 1} more
                    </button>
                  </div>
                `;
              } else if (primaryName) {
                return `<span class="badge badge-outline" style="font-weight:600;">${esc(primaryName)}</span>`;
              } else {
                return `<span class="badge badge-neutral" style="color:var(--text3);">Unassigned</span>`;
              }
            })()}
          </td>
          <td>${esc(p.hsn_sac || '—')}</td>
          <td>${p.gst_rate}%</td>
          <td>
            <div>${formatCurrency(p.purchase_rate)}</div>
            ${p.purchase_rate_incl_tax ? `<div style="font-size:11px;color:var(--text3);">Incl: ${formatCurrency(p.purchase_rate_incl_tax)}</div>` : ''}
          </td>
          <td>${formatCurrency(p.transport_expenses || 0)}</td>
          <td><span class="badge badge-outline">${p.selling_percentage || 0}%</span></td>
          <td style="font-weight:600;color:var(--text1);">${formatCurrency(p.selling_rate)}</td>
          <td style="font-weight:600;color:var(--success);">${formatCurrency(p.mrp || p.selling_rate)}</td>
          <td>
            <span class="badge ${p.current_stock <= p.min_stock ? 'badge-danger' : 'badge-success'}">
              ${p.current_stock} ${esc(p.unit_of_measure || 'NOS')}
            </span>
          </td>
          <td>${p.weight ? `${parseFloat(p.weight)} kg` : '—'}</td>
          <td>${esc(p.rack_no || '—')}</td>
          <td class="prod-actions-cell" style="white-space:nowrap;min-width:215px;width:1%;">
            <div class="prod-actions-group" style="display:inline-flex;gap:6px;align-items:center;white-space:nowrap;">
              <button type="button" class="btn btn-sm btn-barcode printProdBarcodeBtn" data-id="${p.id}" title="Reprint Replacement Barcode Sticker" style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-weight:600;font-size:11.5px;padding:4px 9px;border-radius:6px;border:1px solid #818cf8;color:#4f46e5;background:rgba(99,102,241,0.08);cursor:pointer;transition:all 0.15s ease;">
                <span>🏷️</span><span class="btn-text">Reprint</span>
              </button>
              <button type="button" class="btn btn-sm btn-outline editProdBtn" data-id="${p.id}" title="Edit Product Details">✏️ Edit</button>
              <button type="button" class="btn btn-sm btn-danger deleteProdBtn" data-id="${p.id}" title="Deactivate Product">🗑️ Delete</button>
            </div>
          </td>
        </tr>
      `;
    },
    onRender: (pageItems) => {
      const tb = document.getElementById("prodTableBody");
      if (!tb) return;

      tb.querySelectorAll(".printProdBarcodeBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const p = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (p) openBarcodePrintModal([p]);
        });
      });

      tb.querySelectorAll(".viewProdSuppliersBtn").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const p = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (p) openProductSuppliersPopover(p);
        });
      });

      tb.querySelectorAll(".editProdBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const p = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (!p) return;
          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Loading...`;
          try {
            const editIdEl = document.getElementById("pEditingId");
            editIdEl.value = p.id;
            editIdEl.dataset.compId = p.company_id || '';
            document.getElementById("pName").value = p.name || '';
            document.getElementById("pSku").value = p.sku || '';
            document.getElementById("pBrand").value = p.brand || '';
            document.getElementById("pModel").value = p.model || '';
            if (document.getElementById("pSerialNo")) document.getElementById("pSerialNo").value = p.serial_no || '';
            document.getElementById("pHsn").value = p.hsn_sac || '';
            document.getElementById("pGst").value = p.gst_rate || '18';
            document.getElementById("pPurRate").value = p.purchase_rate || '';
            document.getElementById("pPurRateIncl").value = p.purchase_rate_incl_tax || '';
            document.getElementById("pTransportExp").value = p.transport_expenses || '0';
            document.getElementById("pSellingPct").value = p.selling_percentage !== undefined ? p.selling_percentage : '0';
            document.getElementById("pSellRate").value = p.selling_rate || '';
            const mrpEl = document.getElementById("pMrp");
            if (mrpEl) {
              mrpEl.value = p.mrp || '';
              mrpEl.dataset.userOverridden = "false";
            }
            document.getElementById("pStock").value = p.current_stock || '0';
            document.getElementById("pMinStock").value = p.min_stock || '5';
            document.getElementById("pWeight").value = p.weight !== undefined ? p.weight : '';
            document.getElementById("pRack").value = p.rack_no || '';
            const syncBranchesChk = document.getElementById("pSyncSuppliersBranches");
            if (syncBranchesChk) syncBranchesChk.checked = (p.sync_suppliers_across_branches !== false);
            document.getElementById("prodModalTitle").textContent = "✏️ Edit Product Details";
            document.getElementById("prodModalSubmitBtn").textContent = "💾 Update Product";

            await populateSuppliersDropdown(p.suppliers && p.suppliers.length > 0 ? p.suppliers : p.supplier_id, p.company_id);
            autoCalcFormRates();
            document.getElementById("prodModal").style.display = "flex";
          } finally {
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        });
      });

      tb.querySelectorAll(".deleteProdBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const p = (pageItems || []).find(x => x.id == btn.dataset.id);
          const pName = p?.name || 'Item';
          const pSku = p?.sku || '';
          const confirmed = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Product '${pName}'?`,
                subtitle: "Product will be deactivated and moved to the Deleted Products Archive.",
                itemLabel: `${pName}${pSku ? ` (${pSku})` : ''}`,
                warnings: [
                  { lead: "Catalog deactivation:", text: "Product is marked inactive and removed from active sales & purchase selection (can be restored from Deleted Products Archive if needed)." },
                  { lead: "SKU & barcode preservation:", text: "This product's SKU and all other products' SKU codes will NOT be shifted, keeping printed barcodes intact." },
                  { lead: "Historical records kept:", text: "Past invoices, purchase bills, and stock movement logs referencing this item remain intact." }
                ],
                confirmText: "🗑️ OK, Delete Product"
              })
            : confirm(`Are you sure you want to delete product '${pName}' (${pSku})?\nExisting SKU codes on all other products will NOT be shifted so printed barcodes stay intact.`);
          if (!confirmed) return;
          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;
          try {
            const r = await fetch(`${API_BASE}/inventory?action=product-delete&id=${btn.dataset.id}`, {
              method: "POST",
              headers: authHeaders()
            });
            const d = await r.json();
            if (d.success) {
              showToast(d.message || "Product deleted cleanly (SKU codes preserved)", "success");
              fetchProducts(false);
            } else {
              showToast(d.error || "Failed to delete product", "error");
              btn.disabled = false;
              btn.innerHTML = origHtml;
            }
          } catch (err) {
            showToast("Delete product error: " + err.message, "error");
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        });
      });
    }
  });

  async function fetchProducts(resetPage = true) {
    try {
      await prodLoader.reload(resetPage ? 1 : prodLoader.getCurrentPage());
    } catch (err) {
      showToast("Fetch products error: " + err.message, "error");
    }
  }

  on("prodSearchInp", "input", () => {
    hasExplicitSortClick = false;
    clearTimeout(prodSearchTimer);
    prodSearchTimer = setTimeout(() => fetchProducts(true), 300);
  });

  on("prodCompanyFilter", "change", () => {
    fetchProducts(true);
  });

  document.querySelectorAll("#invSubContent table thead th[data-sort-key]").forEach(th => {
    th.style.cursor = "pointer";
    th.addEventListener("click", () => {
      const key = th.dataset.sortKey;
      hasExplicitSortClick = true;
      if (sortKey === key) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortKey = key;
        sortDir = 'asc';
      }
      fetchProducts(true);
    });
  });

  
  on("realignSkuBtn", "click", async () => {
    const btn = document.getElementById("realignSkuBtn");
    const selComp = document.getElementById("prodCompanyFilter")?.value || getActiveCompId();
    const compParam = (selComp && selComp !== 'all') ? `&company_id=${selComp}` : '';
    setButtonLoading(btn, true, "Checking SKUs...");
    try {
      const res = await fetch(`${API_BASE}/inventory?action=repair-duplicate-skus${compParam}`, {
        method: "POST",
        headers: authHeaders()
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Duplicate SKUs checked successfully!", "success");
        await fetchProducts(false);
      } else {
        showToast(data.error || "Failed to repair SKUs", "error");
      }
    } catch (e) {
      showToast("Error: " + e.message, "error");
    } finally {
      setButtonLoading(btn, false, "🔧 Repair Duplicate SKUs");
    }
  });

  on("exportProdBtn", "click", async (e) => {
    const btn = e?.currentTarget || document.getElementById("exportProdBtn");
    if (!btn || btn.disabled) return;
    setButtonLoading(btn, true, "Exporting Excel / CSV...");

    try {
      const searchTerm = (document.getElementById("prodSearchInp")?.value || "").trim();
      const selCompId = document.getElementById("prodCompanyFilter")?.value || getActiveCompId() || "all";
      const compParam = (selCompId && selCompId !== 'all') ? `&company_id=${selCompId}` : `&company_id=all`;
      const effectiveSortKey = (searchTerm && !hasExplicitSortClick) ? 'relevance' : sortKey;
      const res = await fetch(`${API_BASE}/inventory?action=products${compParam}&limit=all&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(effectiveSortKey)}&sort_dir=${encodeURIComponent(sortDir)}`, { headers: authHeaders() });
      const data = await res.json();
      const filteredProductsList = data.products || [];
      if (!filteredProductsList.length) {
        return showToast("No products found matching the current filters to export.", "warning");
      }

    const compObj = (window.currentCompanies || []).find(c => String(c.id) === String(selCompId));
    const compNameClean = (compObj?.name || (selCompId === 'all' ? 'All_Companies' : 'Company_' + selCompId)).replace(/[^a-zA-Z0-9]/g, '_');
    const dateStr = new Date().toISOString().split('T')[0];

    const exportRows = filteredProductsList.map((p, idx) => {
      const purExcl = parseFloat(p.purchase_rate || 0);
      const gst = parseFloat(p.gst_rate || 0);
      const purIncl = parseFloat(p.purchase_rate_incl_tax || (purExcl * (1 + gst / 100)));
      const sellPrice = parseFloat(p.selling_rate || 0);
      const mrp = parseFloat(p.mrp || 0);
      const stock = parseFloat(p.current_stock || 0);
      const minStock = parseFloat(p.min_stock || 0);

      let status = "In Stock";
      if (stock <= 0) status = "Out of Stock";
      else if (stock <= minStock) status = "Low Stock";

      return {
        "S.No": idx + 1,
        "Company Branch": p.company_name || compObj?.name || "Main",
        "SKU Code": (selCompId === 'all' && (window.currentUser?.role === 'superadmin' || window.currentUser?.username === 'superadmin')) ? (p.all_companies_sku || p.sku || ('SKU-' + (idx + 1))) : (p.sku || ('SKU-' + p.id)),
        "Product Name": p.name || "",
        "Brand": p.brand || "",
        "Model": p.model || "",
        "Serial No": p.serial_no || "",
        "Assigned Supplier": p.supplier_name || "Unassigned",
        "HSN/SAC Code": p.hsn_sac || "",
        "GST Rate (%)": gst,
        "Purchase Rate Excl Tax (₹)": purExcl,
        "Purchase Rate Incl Tax (₹)": Math.round(purIncl * 100) / 100,
        "Packaging Charges (₹)": parseFloat(p.packaging_charges || 0),
        "Transport Expenses (₹)": parseFloat(p.transport_expenses || 0),
        "Selling Percentage (%)": parseFloat(p.selling_percentage || 0),
        "Selling Price Excl Tax (₹)": sellPrice,
        "MRP Incl Tax (₹)": mrp,
        "Current Stock Qty": stock,
        "Unit of Measure": p.unit_of_measure || "NOS",
        "Min Reorder Level": minStock,
        "Stock Status": status,
        "Weight (kg)": p.weight ? parseFloat(p.weight) : "",
        "Rack Location": p.rack_no || ""
      };
    });

    if (typeof window.XLSX !== "undefined") {
      const ws = window.XLSX.utils.json_to_sheet(exportRows);
      const colWidths = Object.keys(exportRows[0]).map(k => ({
        wch: Math.max(k.length, ...exportRows.map(r => String(r[k] || '').length)) + 2
      }));
      ws['!cols'] = colWidths;
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, "Inventory Catalog");
      window.XLSX.writeFile(wb, `Inventory_Catalog_${compNameClean}_${dateStr}.xlsx`);
      showToast(`Exported ${exportRows.length} inventory products to Excel (.xlsx)!`, "success");
    } else {
      const headers = Object.keys(exportRows[0]);
      let csvContent = "\uFEFF" + headers.map(h => `"${sanitizeCsvCell(h).replace(/"/g, '""')}"`).join(",") + "\n";
      exportRows.forEach(row => {
        csvContent += headers.map(h => `"${sanitizeCsvCell(row[h] !== undefined && row[h] !== null ? row[h] : '').replace(/"/g, '""')}"`).join(",") + "\n";
      });
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `Inventory_Catalog_${compNameClean}_${dateStr}.csv`;
      link.click();
      showToast(`Exported ${exportRows.length} inventory products to CSV!`, "success");
    }
    } finally {
      if (btn) {
        setTimeout(() => setButtonLoading(btn, false), 350);
      }
    }
  });

  on("dlTemplateHeaderBtn", "click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Preparing Template...");
    try {
      window.downloadProductImportTemplate();
    } catch (err) {
      showToast("Download error: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 400);
    }
  });

  on("printBarcodeLabelsBtn", "click", async function () {
    const btn = this;
    setButtonLoading(btn, true, "Loading labels...");
    try {
      const searchTerm = (document.getElementById("prodSearchInp")?.value || "").trim();
      const selCompId = document.getElementById("prodCompanyFilter")?.value || getActiveCompId() || "all";
      const compParam = (selCompId && selCompId !== 'all') ? `&company_id=${selCompId}` : `&company_id=all`;
      const res = await fetch(`${API_BASE}/inventory?action=products${compParam}&limit=all&search=${encodeURIComponent(searchTerm)}`, { headers: authHeaders() });
      const data = await res.json();
      const prods = data.products || [];
      if (prods.length > 0) {
        openBarcodePrintModal(prods);
      } else {
        showToast("No products found to print barcode labels", "info");
      }
    } catch (err) {
      showToast("Error loading products for barcode labels: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });

  on("importExcelBtn", "click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Loading Importer...");
    try {
      openProductImportModal(() => fetchProducts());
    } catch (err) {
      showToast("Import error: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 350);
    }
  });

  on("syncProdSuppliersBranchesBtn", "click", async function () {
    const btn = this;
    if (btn.disabled) return;
    const selComp = document.getElementById("prodCompanyFilter")?.value || getActiveCompId();
    const targetCId = (selComp && selComp !== 'all') ? selComp : (userObj?.company_id || 1);
    setButtonLoading(btn, true, "Syncing...");
    try {
      const res = await fetch(`${API_BASE}/inventory?action=product-sync-suppliers&company_id=${targetCId}`, {
        method: "POST",
        headers: authHeaders()
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Product suppliers synced across branches!", "success");
        await fetchProducts();
      } else {
        showToast(data.error || "Sync failed", "error");
      }
    } catch (err) {
      showToast("Sync error: " + err.message, "error");
    } finally {
      setButtonLoading(btn, false, "🔄 Sync Suppliers to Branches");
    }
  });

  on("deletedProdBtn", "click", () => {
    const selComp = document.getElementById("prodCompanyFilter")?.value || getActiveCompId();
    openDeletedProductsModal(selComp, () => fetchProducts(false));
  });

  on("dedupeProdBtn", "click", () => {
    const selComp = document.getElementById("prodCompanyFilter")?.value || getActiveCompId();
    openDeduplicateProductsModal(selComp, () => fetchProducts(false));
  });

  on("addProdBtn", "click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Opening...");
    setTimeout(() => {
      try {
        document.getElementById("prodForm").reset();
        const mrpEl = document.getElementById("pMrp");
        if (mrpEl) mrpEl.dataset.userOverridden = "false";
        const editIdEl = document.getElementById("pEditingId");
        editIdEl.value = "";
        editIdEl.dataset.compId = "";
        const syncBranchesChk = document.getElementById("pSyncSuppliersBranches");
        if (syncBranchesChk) syncBranchesChk.checked = true;
        document.getElementById("prodModalTitle").textContent = "📦 Add Product to Inventory";
        document.getElementById("prodModalSubmitBtn").textContent = "💾 Save Product";
        const selFilterComp = document.getElementById("prodCompanyFilter")?.value;
        populateSuppliersDropdown(null, (selFilterComp && selFilterComp !== 'all') ? selFilterComp : null);
        autoCalcFormRates();
        document.getElementById("prodModal").style.display = "flex";
      } catch (err) {
        console.error("Add product error:", err);
      } finally {
        setTimeout(() => setButtonLoading(btn, false), 350);
      }
    }, 40);
  });

  on("pAddSupplierRowBtn", "click", () => {
    appendSupplierRow({}, false, true);
  });

  on("quickAddSupInProdBtn", "click", () => {
    const editProdCompId = safeInt(document.getElementById("pEditingId")?.dataset.compId);
    const filterCompId = safeInt(document.getElementById("prodCompanyFilter")?.value);
    const modalCompId = editProdCompId || filterCompId || (initialCompId !== 'all' ? initialCompId : null);
    openSupplierModal(null, async (newSup) => {
      try {
        const cParam = modalCompId ? `&company_id=${modalCompId}` : `&company_id=all`;
        const res = await fetch(`${API_BASE}/inventory?action=suppliers-list${cParam}`, { headers: authHeaders() });
        const data = await res.json();
        if (data.success && data.suppliers) {
          cachedModalSuppliers = data.suppliers;
          document.querySelectorAll("#pSuppliersTableBody .p-sup-select").forEach(s => {
            const curVal = s.value;
            s.innerHTML = getSupplierOptionsHtml(curVal);
          });
        }
      } catch (e) {}
      if (newSup) {
        appendSupplierRow({ supplier_id: newSup.id, is_primary: false });
      }
    }, modalCompId);
  });

  on("prodModalClose", "click", () => { document.getElementById("prodModal").style.display = "none"; });
  on("prodModalCancel", "click", () => { document.getElementById("prodModal").style.display = "none"; });

  on("prodForm", "submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "💾 Save Product";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
    }

    const editingId = document.getElementById("pEditingId").value;
    const chosenCompId = document.getElementById("pCompanyId")?.value;
    const editProdCompId = editingId ? safeInt(document.getElementById("pEditingId")?.dataset.compId) : null;
    const filterCompId = safeInt(document.getElementById("prodCompanyFilter")?.value);
    const targetCompId = safeInt(chosenCompId) || editProdCompId || filterCompId || (!selectedCompanyId || selectedCompanyId === "all" ? (typeof currentCompanies !== 'undefined' && currentCompanies[0]?.id ? currentCompanies[0].id : 1) : selectedCompanyId);

    const suppliersPayload = [];
    const seenSupIds = new Set();
    const supRows = document.querySelectorAll("#pSuppliersTableBody .p-sup-row");
    let primarySupId = null;

    supRows.forEach(r => {
      const sSel = r.querySelector(".p-sup-select");
      const sid = sSel ? safeInt(sSel.value) : null;
      if (!sid || seenSupIds.has(sid)) return;
      seenSupIds.add(sid);

      const isPrimary = Boolean(r.querySelector(".p-sup-primary-radio")?.checked);
      const partNo = r.querySelector(".p-sup-partno")?.value.trim() || null;
      const purRate = parseFloat(r.querySelector(".p-sup-rate")?.value || 0) || 0;

      if (isPrimary) primarySupId = sid;

      const gst = parseFloat(document.getElementById("pGst").value || 18) || 18;
      suppliersPayload.push({
        supplier_id: sid,
        is_primary: isPrimary,
        supplier_part_no: partNo,
        purchase_rate: purRate,
        purchase_rate_incl_tax: purRate > 0 ? Math.round(purRate * (1 + gst / 100) * 100) / 100 : 0
      });
    });

    if (suppliersPayload.length > 0 && !primarySupId) {
      suppliersPayload[0].is_primary = true;
      primarySupId = suppliersPayload[0].supplier_id;
    }

    const payload = {
      id: editingId || undefined,
      company_id: targetCompId,
      name: document.getElementById("pName").value.trim(),
      supplier_id: primarySupId || document.getElementById("pSupplierId")?.value || null,
      suppliers: suppliersPayload,
      sku: document.getElementById("pSku").value.trim(),
      brand: document.getElementById("pBrand").value.trim(),
      model: document.getElementById("pModel").value.trim(),
      serial_no: document.getElementById("pSerialNo") ? document.getElementById("pSerialNo").value.trim() : "",
      hsn_sac: document.getElementById("pHsn").value.trim(),
      gst_rate: document.getElementById("pGst").value,
      purchase_rate: document.getElementById("pPurRate").value,
      purchase_rate_incl_tax: document.getElementById("pPurRateIncl").value,
      transport_expenses: document.getElementById("pTransportExp").value,
      selling_percentage: document.getElementById("pSellingPct").value,
      selling_rate: document.getElementById("pSellRate").value,
      mrp: document.getElementById("pMrp").value,
      current_stock: document.getElementById("pStock").value,
      min_stock: document.getElementById("pMinStock").value,
      weight: document.getElementById("pWeight") ? document.getElementById("pWeight").value : 0,
      rack_no: document.getElementById("pRack").value.trim(),
      sync_suppliers_across_branches: document.getElementById("pSyncSuppliersBranches")?.checked !== false,
    };

    const action = editingId ? "product-update" : "product-create";

    async function sendProductSaveRequest(allowNewHsn = false) {
      if (allowNewHsn) payload.allow_new_hsn_rate = true;
      try {
        const res = await fetch(`${API_BASE}/inventory?action=${action}`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || "Product saved successfully", "success");
          document.getElementById("prodModal").style.display = "none";
          fetchProducts();
        } else if (data.hsn_rate_confirmation_required) {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = origHtml;
          }
          showConfirmModal({
            title: "🏷️ HSN Multi-Rate Confirmation",
            message: `HSN Code <strong>${esc(data.hsn_code)}</strong> is currently registered in HSN Master with <strong>${esc(data.existing_rates_str)}</strong> GST.<br><br>Do you want to add <strong>${data.new_rate}%</strong> as an additional valid rate for this HSN code in HSN Master while keeping ${esc(data.existing_rates_str)}?`,
            confirmText: `✅ Add ${data.new_rate}% & Save Product`,
            cancelText: "Cancel",
            onConfirm: async () => {
              if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
              }
              await sendProductSaveRequest(true);
            }
          });
        } else showToast(data.error || "Failed to save product", "error");
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = origHtml;
        }
      }
    }

    await sendProductSaveRequest(false);
  });

  fetchProducts();
}

// ── Spreadsheet Numeric, GST Rate (18 / 18% / 0.18), & Reverse-MRP Pricing Helpers ──
function roundInvCurrency(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function parseSpreadsheetNumber(val, defaultVal = 0) {
  if (val === undefined || val === null) return defaultVal;
  if (typeof val === "number") return Number.isFinite(val) ? val : defaultVal;
  const rawStr = String(val).trim();
  if (rawStr === "") return defaultVal;
  const cleaned = rawStr.replace(/[₹$€£,\s]/g, "").replace(/%$/, "").trim();
  if (cleaned === "") return defaultVal;
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : defaultVal;
}

function parseSpreadsheetGstRate(rawVal, defaultRate = 18) {
  if (rawVal === undefined || rawVal === null) return defaultRate;
  const rawStr = String(rawVal).trim();
  if (rawStr === "") return defaultRate;
  const hasPercent = rawStr.includes("%");
  const cleaned = rawStr.replace(/,/g, "");
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return defaultRate;
  let num = parseFloat(match[0]);
  if (!Number.isFinite(num) || num < 0) return defaultRate;
  if (!hasPercent && num > 0 && num < 1) {
    num = num * 100;
  }
  return roundInvCurrency(num);
}

function getSpreadsheetRowValue(rowObj, keys) {
  if (!rowObj || typeof rowObj !== "object") return "";
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(rowObj, k)) {
      const val = rowObj[k];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return val;
      }
    }
  }
  return "";
}

function computeImportProductPricing(rowObj) {
  const gstRaw = getSpreadsheetRowValue(rowObj, [
    "gstrate", "gstpercentage", "gstpct", "gst", "taxrate", "tax"
  ]);
  const gstRate = parseSpreadsheetGstRate(gstRaw, 18);

  let purRateExcl = parseSpreadsheetNumber(
    getSpreadsheetRowValue(rowObj, [
      "purchaserateexcltax", "purchaserateexcl", "purchaserate", "purchase_rate", "purrate", "cost"
    ]),
    0
  );
  let purRateIncl = parseSpreadsheetNumber(
    getSpreadsheetRowValue(rowObj, [
      "purchaserateincltax", "purchaserateincl", "purchaseincl", "purrateincl"
    ]),
    0
  );
  if (purRateExcl <= 0 && purRateIncl > 0) {
    purRateExcl = roundInvCurrency(purRateIncl / (1 + gstRate / 100));
  } else if (purRateIncl <= 0 && purRateExcl > 0) {
    purRateIncl = roundInvCurrency(purRateExcl * (1 + gstRate / 100));
  }

  const transportExp = parseSpreadsheetNumber(
    getSpreadsheetRowValue(rowObj, ["transportexpenses", "transport_expenses", "transport", "freight"]),
    0
  );
  const sellPct = parseSpreadsheetNumber(
    getSpreadsheetRowValue(rowObj, ["sellingpercentage", "selling_percentage", "sellingpct", "margin"]),
    0
  );

  let sellRateExcl = parseSpreadsheetNumber(
    getSpreadsheetRowValue(rowObj, [
      "sellingpriceexcltax", "sellingpricemrpexcltax", "sellingpriceexcl",
      "sellingprice", "sellingrate", "saleprice"
    ]),
    0
  );
  let mrpIncl = parseSpreadsheetNumber(
    getSpreadsheetRowValue(rowObj, [
      "mrpincltax", "mrpincl", "mrp", "mrprs", "mrpincludingtax",
      "sellingpriceincltax", "sellingpriceincl", "salepriceincltax"
    ]),
    0
  );

  let derivedFromMrp = false;
  if (mrpIncl > 0) {
    sellRateExcl = roundInvCurrency(mrpIncl / (1 + gstRate / 100));
    mrpIncl = roundInvCurrency(mrpIncl);
    derivedFromMrp = true;
  } else if (sellRateExcl > 0) {
    sellRateExcl = roundInvCurrency(sellRateExcl);
    mrpIncl = roundInvCurrency(sellRateExcl * (1 + gstRate / 100));
  } else if (purRateExcl > 0) {
    const baseCostExcl = purRateExcl + transportExp;
    sellRateExcl = sellPct > 0
      ? roundInvCurrency(baseCostExcl * (1 + sellPct / 100))
      : roundInvCurrency(baseCostExcl);
    mrpIncl = roundInvCurrency(sellRateExcl * (1 + gstRate / 100));
  }

  return {
    gst_rate: gstRate,
    purchase_rate: roundInvCurrency(purRateExcl),
    purchase_rate_incl_tax: roundInvCurrency(purRateIncl),
    transport_expenses: roundInvCurrency(transportExp),
    selling_percentage: roundInvCurrency(sellPct),
    selling_rate: roundInvCurrency(sellRateExcl),
    mrp: roundInvCurrency(mrpIncl),
    derived_from_mrp: derivedFromMrp
  };
}

function parseCsvLineRaw(str, closeStrayDoubleQuote = false) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '"') {
      if (inQuotes && str[i + 1] === '"') {
        const nextAfterPair = str[i + 2];
        if (closeStrayDoubleQuote && cur.length > 0 && (nextAfterPair === ',' || nextAfterPair === undefined)) {
          cur += '"';
          inQuotes = false;
          i++;
          continue;
        }
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return { cols: result, inQuotes };
}

function parseCsvLineSmart(str, expectedColCount = 0) {
  const strict = parseCsvLineRaw(str, false);
  if (strict.inQuotes) {
    const recovered = parseCsvLineRaw(str, true);
    if (!recovered.inQuotes || recovered.cols.length > strict.cols.length) {
      if (!expectedColCount || recovered.cols.length >= Math.min(expectedColCount, strict.cols.length + 1)) {
        return recovered;
      }
    }
  }
  return strict;
}

function parseCsvTextToRows(rawText) {
  const cleanedText = String(rawText || "").replace(/^\uFEFF/, "");
  const lines = cleanedText.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("CSV file contains no data rows.");
  }

  const headers = parseCsvLineSmart(lines[0]).cols.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    let parsed = parseCsvLineSmart(lines[i], headers.length);
    let continuations = 0;
    while (parsed.inQuotes && parsed.cols.length < headers.length && (i + 1) < lines.length && continuations < 5) {
      lines[i + 1] = lines[i] + "\n" + lines[i + 1];
      i++;
      continuations++;
      parsed = parseCsvLineSmart(lines[i], headers.length);
    }
    const cols = parsed.cols;
    if (cols.length === 0 || !cols.some(c => c.trim().length > 0)) continue;
    const rowObj = {};
    headers.forEach((h, idx) => { rowObj[h] = cols[idx] !== undefined ? cols[idx] : ""; });
    rows.push({ rowObj, rawCols: cols });
  }

  return { headers, rows };
}

function getOptimalUploadChunkSize(totalItems) {
  const n = parseInt(totalItems, 10) || 0;
  if (n <= 10) return Math.max(1, n);
  if (n <= 100) return 10;
  return 25;
}

function dedupeHsnPairsForValidation(items) {
  const map = new Map();
  for (const item of (items || [])) {
    const hsn = (item.hsn_sac || item.hsnsac || item.hsn || item.hsn_code || "").toString().trim();
    if (!hsn) continue;
    const gst = parseSpreadsheetGstRate(item.gst_rate, 0);
    const key = `${hsn.toLowerCase()}__${gst}`;
    if (!map.has(key)) {
      map.set(key, {
        hsn_sac: hsn,
        gst_rate: gst,
        name: item.name || item.product_name || hsn,
        hsn_description: item.hsn_description || null,
        count: 1
      });
    } else {
      map.get(key).count++;
    }
  }
  return Array.from(map.values());
}

function buildUploadProgressPanelHtml(panelId) {
  return `
    <div id="${panelId}" style="display:none;margin-top:14px;padding:14px 16px;border-radius:10px;border:1px solid #bfdbfe;background:linear-gradient(135deg, rgba(59,130,246,0.06), rgba(16,185,129,0.05));">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;">
        <div id="${panelId}Status" style="font-size:13px;font-weight:700;color:var(--text1);">Preparing upload...</div>
        <div id="${panelId}Pct" style="font-size:16px;font-weight:800;color:#2563eb;white-space:nowrap;">0%</div>
      </div>
      <div style="width:100%;height:11px;background:rgba(148,163,184,0.25);border-radius:999px;overflow:hidden;">
        <div id="${panelId}Bar" style="width:0%;height:100%;background:linear-gradient(90deg, #3b82f6, #10b981);border-radius:999px;transition:width 0.25s ease;"></div>
      </div>
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-top:10px;font-size:12px;">
        <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
          <span id="${panelId}Uploaded" style="font-weight:700;color:#16a34a;">✅ Uploaded: 0 / 0</span>
          <span id="${panelId}Remaining" style="font-weight:700;color:#ea580c;">⏳ Remaining: 0</span>
          <span id="${panelId}Breakdown" style="font-weight:600;color:var(--text2);"></span>
        </div>
        <div id="${panelId}Detail" style="font-size:11.5px;color:var(--text3);font-weight:600;"></div>
      </div>
    </div>
  `;
}

function updateUploadProgressPanel(rootEl, panelId, state = {}) {
  const panel = rootEl ? rootEl.querySelector(`#${panelId}`) : null;
  if (!panel) return null;
  if (state.visible === false) {
    panel.style.display = "none";
    return null;
  }
  panel.style.display = "block";

  const total = Math.max(0, parseInt(state.total || 0, 10));
  const uploaded = Math.min(total, Math.max(0, parseInt(state.uploaded || 0, 10)));
  const remaining = Math.max(0, total - uploaded);
  const pct = total > 0 ? Math.min(100, Math.round((uploaded / total) * 100)) : 0;

  const statusEl = panel.querySelector(`#${panelId}Status`);
  const pctEl = panel.querySelector(`#${panelId}Pct`);
  const barEl = panel.querySelector(`#${panelId}Bar`);
  const upEl = panel.querySelector(`#${panelId}Uploaded`);
  const remEl = panel.querySelector(`#${panelId}Remaining`);
  const brkEl = panel.querySelector(`#${panelId}Breakdown`);
  const detEl = panel.querySelector(`#${panelId}Detail`);

  if (statusEl && state.statusText) statusEl.textContent = state.statusText;
  if (pctEl) {
    pctEl.textContent = `${pct}%`;
    pctEl.style.color = state.isError ? "#dc2626" : (pct >= 100 ? "#16a34a" : "#2563eb");
  }
  if (barEl) {
    barEl.style.width = `${pct}%`;
    barEl.style.background = state.isError
      ? "linear-gradient(90deg, #ef4444, #dc2626)"
      : "linear-gradient(90deg, #3b82f6, #10b981)";
  }
  if (upEl) upEl.textContent = `✅ Uploaded: ${uploaded.toLocaleString('en-IN')} / ${total.toLocaleString('en-IN')}`;
  if (remEl) remEl.textContent = `⏳ Remaining: ${remaining.toLocaleString('en-IN')}`;
  if (brkEl) {
    if (state.breakdownText !== undefined) {
      brkEl.textContent = state.breakdownText;
    } else if (state.updated !== undefined || state.created !== undefined) {
      brkEl.textContent = `🔄 Updated: ${(state.updated || 0).toLocaleString('en-IN')} • ✨ New: ${(state.created || 0).toLocaleString('en-IN')}`;
    } else {
      brkEl.textContent = "";
    }
  }
  if (detEl) detEl.textContent = state.detailText || "";

  return { total, uploaded, remaining, pct };
}

// ── Universal Spreadsheet (Excel .xlsx/.xls & CSV) Parser Helper ──
async function parseSpreadsheetFile(file) {
  if (typeof window.validateSafeUploadFile === "function") {
    await window.validateSafeUploadFile(file, { mode: "spreadsheet_or_doc" });
  }
  const fileNameLower = (file.name || "").toLowerCase();
  const isExcel = fileNameLower.endsWith(".xlsx") || fileNameLower.endsWith(".xls");

  if (isExcel) {
    if (typeof window.XLSX === "undefined") {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
        script.onload = resolve;
        script.onerror = () => reject(new Error("Unable to load Excel parsing library (SheetJS). Please verify your internet connection."));
        document.head.appendChild(script);
      });
    }

    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const workbook = window.XLSX.read(data, { type: "array", cellDates: true });
    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error("Excel file contains no readable sheets.");
    }

    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rawMatrix = window.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: "" });

    // Filter out rows that are entirely empty
    const matrix = rawMatrix.filter(row => Array.isArray(row) && row.some(c => String(c !== undefined && c !== null ? c : "").trim().length > 0));
    if (matrix.length < 2) {
      throw new Error("Excel sheet contains no data rows.");
    }

    // Scan first 10 rows to detect the actual header row
    let headerRowIdx = 0;
    for (let r = 0; r < Math.min(10, matrix.length); r++) {
      const rowCombined = matrix[r].map(c => String(c || "").toLowerCase().replace(/[^a-z0-9]/g, "")).join(" ");
      if (
        rowCombined.includes("product") || rowCombined.includes("item") || rowCombined.includes("name") ||
        rowCombined.includes("sku") || rowCombined.includes("model") || rowCombined.includes("brand") ||
        rowCombined.includes("supplier") || rowCombined.includes("invoice") || rowCombined.includes("bill") ||
        rowCombined.includes("rate") || rowCombined.includes("stock")
      ) {
        headerRowIdx = r;
        break;
      }
    }

    const headerRow = matrix[headerRowIdx];
    const headers = headerRow.map(h => String(h || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
    const rows = [];

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const cols = matrix[r];
      if (!cols || cols.length === 0 || !cols.some(c => String(c !== undefined && c !== null ? c : "").trim().length > 0)) continue;
      const rowObj = {};
      headers.forEach((h, idx) => {
        const val = cols[idx];
        rowObj[h] = (val !== undefined && val !== null) ? String(val).trim() : "";
      });
      rows.push({ rowObj, rawCols: cols.map(c => (c !== undefined && c !== null) ? String(c).trim() : "") });
    }

    return { headers, rows };
  } else {
    // CSV / Plain text
    const text = await file.text();
    return parseCsvTextToRows(text);
  }
}

function showHsnRateMismatchModal(mismatches, onConfirmAdd, onCancel) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.72);z-index:100050;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px);";

  const rowsHtml = (mismatches || []).map(m => `
    <tr style="border-bottom:1px solid var(--border,#e2e8f0);background:var(--bg-primary,#fff);">
      <td style="padding:10px 14px;font-family:monospace;font-weight:700;color:var(--text1,#0f172a);">
        <span class="badge badge-purple" style="font-size:13px;padding:3px 8px;">${esc(m.hsn_code)}</span>
      </td>
      <td style="padding:10px 14px;text-align:center;">
        <span class="badge badge-warning" style="font-size:12px;font-weight:700;padding:3px 8px;">${esc(m.existing_rates_str || (m.existing_rates ? m.existing_rates.map(r=>r+'%').join(', ') : '—'))}</span>
      </td>
      <td style="padding:10px 14px;text-align:center;">
        <span class="badge badge-success" style="font-size:13px;font-weight:700;padding:3px 8px;">${m.new_rate}%</span>
      </td>
      <td style="padding:10px 14px;font-size:12px;color:var(--text2,#334155);max-width:280px;">
        <strong>${m.count || 1} product(s):</strong> ${esc((m.sample_products || []).slice(0, 3).join(', '))}${(m.count || 0) > 3 ? '...' : ''}
      </td>
    </tr>
  `).join("");

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:680px;width:100%;background:var(--bg-primary,#fff);border-radius:12px;padding:24px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.35);border:1px solid var(--border,#cbd5e1);max-height:90vh;overflow-y:auto;">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;border-bottom:1px solid var(--border,#e2e8f0);padding-bottom:12px;">
        <div style="width:42px;height:42px;border-radius:10px;background:#fef3c7;color:#d97706;display:flex;align-items:center;justify-content:center;font-size:22px;">🏷️</div>
        <div>
          <h3 style="font-size:17px;font-weight:800;color:var(--text1,#0f172a);margin:0 0 2px 0;">
            HSN Multi-Rate Flexibility Notice
          </h3>
          <p style="font-size:12.5px;color:var(--text2,#64748b);margin:0;">
            Existing HSN code(s) detected with an additional GST percentage
          </p>
        </div>
      </div>

      <div style="background:#f8fafc;padding:12px 16px;border-radius:8px;border:1px solid #e2e8f0;margin-bottom:14px;font-size:13px;color:#334155;line-height:1.5;">
        Under GST regulations, a single HSN code can support multiple GST rates depending on the product category (such as complete agricultural machinery at <strong>5% / 12%</strong> vs. spare parts, springs, and accessories at <strong>18%</strong>).
      </div>

      <div style="border:1px solid var(--border,#e2e8f0);border-radius:8px;overflow:hidden;margin-bottom:16px;">
        <table class="data-table" style="width:100%;font-size:12.5px;margin:0;">
          <thead>
            <tr style="background:var(--bg-secondary,#f1f5f9);">
              <th style="padding:10px 14px;text-align:left;">HSN Code</th>
              <th style="padding:10px 14px;text-align:center;">HSN Master Rate</th>
              <th style="padding:10px 14px;text-align:center;">New Upload Rate</th>
              <th style="padding:10px 14px;text-align:left;">Affected Products</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>

      <div style="background:#eff6ff;padding:12px 16px;border-radius:8px;border:1px solid #bfdbfe;margin-bottom:20px;font-size:13px;color:#1e40af;">
        <strong>Question:</strong> Do you want to add the new percentage as an additional valid rate for this HSN code in <strong>HSN Master</strong> while preserving the existing percentage?
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary" id="cancelHsnConfirmBtn" style="padding:8px 16px;">
          Cancel
        </button>
        <button type="button" class="btn btn-primary" id="acceptHsnAddBtn" style="background:#16a34a;border-color:#16a34a;color:#fff;font-weight:700;padding:8px 20px;">
          ✅ Yes, Keep Existing & Add New Rate to HSN Master
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const cleanup = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };

  overlay.querySelector("#cancelHsnConfirmBtn").addEventListener("click", () => {
    cleanup();
    if (onCancel) onCancel();
  });

  overlay.querySelector("#acceptHsnAddBtn").addEventListener("click", () => {
    cleanup();
    if (onConfirmAdd) onConfirmAdd();
  });
}

function openProductImportModal(onSuccessCallback) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:950px;width:95%;background:var(--bg-primary);border-radius:12px;padding:22px;border:1px solid var(--border);box-shadow:0 20px 40px rgba(0,0,0,0.3);max-height:92vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:14px;">
        <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">📥 Import Products via CSV / Excel</h3>
        <button class="btn btn-sm btn-outline closeImpModal" style="padding:2px 8px;">&times;</button>
      </div>

      <div style="background:var(--bg-card, #f8fafc);padding:12px 16px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;font-size:12.5px;color:var(--text2);line-height:1.4;">
        Upload a product catalog spreadsheet file (<strong>.xlsx</strong>, <strong>.xls</strong>, or <strong>.csv</strong>). Products are mapped by <strong>Product Name</strong> and <strong>Model</strong> to update existing stock or create new items automatically.<br>
        <span style="font-size:11.5px;color:var(--text2);display:inline-block;margin-top:3px;">
          💡 <strong>Multi-Supplier Sourcing:</strong> You can link multiple vendors by separating supplier names with semicolons (e.g. <code>Redland Spares; Sonalika OEM</code>) or by including multiple rows with the same product name & model.<br>
          🧮 <strong>Auto MRP → Selling Price (Excl Tax):</strong> If your sheet includes <strong>MRP Incl Tax</strong>, the system automatically reduces the GST (supports <code>18</code> or <code>18%</code>) to update <strong>Selling Price Excl Tax</strong> — even if the Selling Price Excl Tax column is empty or omitted.
        </span>
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-xs btn-outline" id="dlModalTemplateBtn">📄 Download Sample CSV Template</button>
          <button type="button" class="btn btn-xs btn-primary" id="dlModalXlsxTemplateBtn" style="background:#16a34a;border-color:#16a34a;color:#fff;">📊 Download Sample Excel (.xlsx) Template</button>
        </div>
      </div>

      <!-- FILE DROPZONE -->
      <div class="form-group" style="margin-bottom:16px;">
        <label class="form-label" style="font-weight:700;font-size:13px;color:var(--primary);margin-bottom:8px;display:block;">📁 Select / Drag Excel or CSV File *</label>
        <div id="csvDropzone" style="border:2.5px dashed #3b82f6;background:#eff6ff;border-radius:12px;padding:22px 16px;text-align:center;cursor:pointer;position:relative;transition:all 0.2s ease-in-out;">
          <input type="file" id="csvFileInput" accept=".xlsx,.xls,.csv,.txt" style="position:absolute;top:0;left:0;width:100%;height:100%;opacity:0;cursor:pointer;z-index:2;">
          <div style="font-size:36px;margin-bottom:4px;">📂</div>
          <div style="font-size:14px;font-weight:700;color:#1e40af;margin-bottom:2px;" id="csvFileTitle">Click Here to Browse or Drag & Drop Excel / CSV File</div>
          <div style="font-size:12px;color:#3b82f6;font-weight:600;" id="csvFileName">Supported file formats: .xlsx, .xls, .csv, .txt</div>
        </div>
      </div>

      <!-- PARSED PREVIEW AREA -->
      <div id="invPreviewArea" style="display:none;margin-top:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="font-size:14px;font-weight:700;color:var(--text1);margin:0;">📊 Parsed Products Preview</h4>
          <span style="font-size:12px;color:var(--text3);" id="invPreviewCountBadge"></span>
        </div>

        <div style="overflow-x:auto;-webkit-overflow-scrolling:touch;width:100%;max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;">
          <table class="data-table" style="font-size:11.5px;width:100%;min-width:900px;margin:0;">
            <thead>
              <tr style="background:var(--bg-secondary);position:sticky;top:0;z-index:3;">
                <th>SKU</th>
                <th class="col-prod-name">Product Name</th>
                <th class="col-brand-model">Brand / Model</th>
                <th>Assigned Supplier</th>
                <th>HSN/SAC</th>
                <th>GST %</th>
                <th>Pur Rate (Excl/Incl)</th>
                <th>Transport Exp</th>
                <th>Selling %</th>
                <th>Selling Price (Excl)</th>
                <th>MRP (Incl Tax)</th>
                <th>Initial Stock</th>
                <th>Rack No.</th>
              </tr>
            </thead>
            <tbody id="invPreviewTbody">
            </tbody>
          </table>
        </div>

        ${buildUploadProgressPanelHtml("invUploadProgress")}

        <div style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;background:var(--bg-card);padding:12px 16px;border-radius:8px;border:1px solid var(--border);flex-wrap:wrap;gap:10px;">
          <div style="font-size:13px;font-weight:600;color:var(--text2);" id="invSummaryStats"></div>
          <div style="display:flex;gap:10px;">
            <button type="button" class="btn btn-secondary closeImpModal">Cancel</button>
            <button type="button" id="confirmInvImportBtn" class="btn btn-primary" style="padding:8px 22px;font-weight:700;">🚀 Confirm & Import Products Now</button>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  let isInvUploading = false;
  overlay.querySelectorAll(".closeImpModal").forEach(b => b.addEventListener("click", () => {
    if (isInvUploading) return;
    overlay.remove();
  }));

  const dlBtn = overlay.querySelector("#dlModalTemplateBtn");
  if (dlBtn) {
    dlBtn.addEventListener("click", () => window.downloadProductImportTemplate(false));
  }
  const dlXlsxBtn = overlay.querySelector("#dlModalXlsxTemplateBtn");
  if (dlXlsxBtn) {
    dlXlsxBtn.addEventListener("click", () => window.downloadProductImportTemplate(true));
  }

  const dropzone = overlay.querySelector("#csvDropzone");
  const fileInp = overlay.querySelector("#csvFileInput");
  const fileTitle = overlay.querySelector("#csvFileTitle");
  const fileName = overlay.querySelector("#csvFileName");
  let parsedProducts = [];
  let mrpDerivedRows = new Set();
  let invCompletedIdx = 0;
  let invCreatedCount = 0;
  let invUpdatedCount = 0;
  let invCreatedNames = [];
  let invWarnings = [];

  fileInp.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    invCompletedIdx = 0;
    invCreatedCount = 0;
    invUpdatedCount = 0;
    invCreatedNames = [];
    invWarnings = [];
    updateUploadProgressPanel(overlay, "invUploadProgress", { visible: false });
    const impBtn = overlay.querySelector("#confirmInvImportBtn");
    if (impBtn) {
      impBtn.disabled = false;
      impBtn.textContent = "🚀 Confirm & Import Products Now";
    }

    if (fileTitle) fileTitle.textContent = `✅ Selected: ${file.name}`;
    if (fileName) fileName.textContent = `Size: ${(file.size / 1024).toFixed(1)} KB | Ready to import`;
    if (dropzone) {
      dropzone.style.borderColor = "#22c55e";
      dropzone.style.background = "#f0fdf4";
    }

    try {
      const { headers, rows } = await parseSpreadsheetFile(file);
      parsedProducts = [];
      mrpDerivedRows = new Set();

      for (const { rowObj, rawCols } of rows) {
        const prodName = rowObj["productname"] || rowObj["name"] || rowObj["product_name"] || rowObj["item"] || rowObj["itemname"] || rowObj["itemdescription"] || rowObj["description"] || rawCols[1] || rawCols[0];
        if (!prodName || !prodName.trim()) continue;

        const brand = rowObj["brand"] || rowObj["brandname"] || null;
        const model = rowObj["model"] || rowObj["modelname"] || rowObj["spec"] || rowObj["specification"] || null;
        const rawSupName = rowObj["assignedsupplier"] || rowObj["suppliername"] || rowObj["supplier"] || rowObj["dealer"] || rowObj["vendor"] || rowObj["assigned_supplier"] || rowObj["legalname"] || rowObj["legal_name"] || null;
        const supName = (rawSupName && !/^(unassigned|supplier\s*name|n\/a|none|-)$/i.test(String(rawSupName).trim())) ? String(rawSupName).trim() : null;
        const pricing = computeImportProductPricing(rowObj);
        const rawMinStock = getSpreadsheetRowValue(rowObj, ["minstock", "minreorderstock", "minreorderlevel"]);
        const parsedMinStock = (rawMinStock !== undefined && rawMinStock !== null && String(rawMinStock).trim() !== "") ? parseInt(rawMinStock, 10) : NaN;
        const hasPkgCol = rowObj["packagingcharges"] !== undefined || rowObj["packaging"] !== undefined;
        const unitVal = (rowObj["unitofmeasure"] || rowObj["unit"] || rowObj["uom"] || "").trim() || null;

        const rowIndex = parsedProducts.length;
        if (pricing.derived_from_mrp) {
          mrpDerivedRows.add(rowIndex);
        }

        parsedProducts.push({
          company: rowObj["company"] || rowObj["companyname"] || rowObj["companybranch"] || null,
          sku: (rowObj["sku"] || rowObj["skucode"] || rowObj["code"] || rowObj["itemcode"] || "").trim() || null,
          name: prodName.trim(),
          brand: brand ? brand.trim() : null,
          model: model ? model.trim() : null,
          serial_no: (rowObj["productserialno"] || rowObj["serialno"] || rowObj["serial"] || rowObj["serialnumber"] || "").trim() || null,
          supplier_name: supName,
          hsn_sac: (rowObj["hsnsac"] || rowObj["hsnsaccode"] || rowObj["hsn"] || rowObj["hsncode"] || rowObj["sac"] || "").trim() || null,
          unit_of_measure: unitVal,
          gst_rate: pricing.gst_rate,
          weight: parseSpreadsheetNumber(rowObj["weight"] || rowObj["weightkg"], 0) || 0,
          purchase_rate: pricing.purchase_rate,
          purchase_rate_incl_tax: pricing.purchase_rate_incl_tax,
          packaging_charges: hasPkgCol ? (parseSpreadsheetNumber(rowObj["packagingcharges"] || rowObj["packaging"], 0) || 0) : undefined,
          transport_expenses: pricing.transport_expenses,
          selling_percentage: pricing.selling_percentage,
          selling_rate: pricing.selling_rate,
          mrp: pricing.mrp,
          current_stock: parseInt(getSpreadsheetRowValue(rowObj, ["initialstock", "currentstock", "currentstockqty", "stock", "quantity", "qty"]) || 0, 10) || 0,
          min_stock: !isNaN(parsedMinStock) ? parsedMinStock : 5,
          rack_no: (rowObj["rackno"] || rowObj["rack"] || rowObj["racklocation"] || rowObj["location"] || rowObj["bin"] || "").trim() || null
        });
      }

      if (parsedProducts.length === 0) {
        showToast("No valid product rows parsed from spreadsheet file.", "warning");
        return;
      }
      renderParsedPreview(parsedProducts);
    } catch (err) {
      showToast("Error parsing file: " + err.message, "error");
    }
  });

  function renderParsedPreview(products) {
    const previewArea = overlay.querySelector("#invPreviewArea");
    const tbody = overlay.querySelector("#invPreviewTbody");
    const statsDiv = overlay.querySelector("#invSummaryStats");
    const countBadge = overlay.querySelector("#invPreviewCountBadge");

    let totalStock = 0;
    let totalValue = 0;

    tbody.innerHTML = products.map((p, idx) => {
      totalStock += p.current_stock;
      totalValue += (p.current_stock * (p.purchase_rate_incl_tax || p.purchase_rate));

      return `
        <tr>
          <td><span class="badge badge-purple">${esc(p.sku || 'SKU-' + (idx + 1))}</span></td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(p.name)}</td>
          <td class="col-brand-model" title="${esc((p.brand || '—') + ' / ' + (p.model || '—'))}">
            <div style="font-weight:700;color:var(--text1);font-size:12px;">${esc(p.brand || '—')}</div>
            ${p.model ? `<div class="col-brand-model-wrap" style="font-size:11.5px;color:var(--text3);margin-top:2px;">${esc(p.model)}</div>` : '<span style="font-size:11px;color:var(--text3);">—</span>'}
          </td>
          <td>
            <span class="badge ${p.supplier_name ? 'badge-outline' : 'badge-warning'}" style="font-weight:600;">
              ${esc(p.supplier_name || '⚠️ Auto-Detect / Unassigned')}
            </span>
          </td>
          <td>${esc(p.hsn_sac || '—')}</td>
          <td>${p.gst_rate}%</td>
          <td>
            <div>${formatCurrency(p.purchase_rate)}</div>
            ${p.purchase_rate_incl_tax ? `<div style="font-size:11px;color:var(--text3);">Incl: ${formatCurrency(p.purchase_rate_incl_tax)}</div>` : ''}
          </td>
          <td>${formatCurrency(p.transport_expenses || 0)}</td>
          <td><span class="badge badge-outline">${p.selling_percentage || 0}%</span></td>
          <td style="font-weight:600;color:var(--text1);">
            <div>${formatCurrency(p.selling_rate)}</div>
            ${mrpDerivedRows.has(idx) ? `<div style="font-size:10px;color:#0ea5e9;font-weight:600;">↓ From MRP (-${p.gst_rate}% GST)</div>` : ''}
          </td>
          <td style="font-weight:600;color:var(--success);">${formatCurrency(p.mrp)}</td>
          <td><span class="badge badge-success">${p.current_stock} NOS</span></td>
          <td>${esc(p.rack_no || '—')}</td>
        </tr>
      `;
    }).join("");

    if (countBadge) countBadge.textContent = `${products.length} Products Parsed`;
    if (statsDiv) {
      statsDiv.innerHTML = `📦 <strong>Total Products:</strong> ${products.length} | 📊 <strong>Total Initial Stock:</strong> ${totalStock} units | 💰 <strong>Est. Purchase Value:</strong> ${formatCurrency(totalValue)}`;
    }

    if (previewArea) previewArea.style.display = "block";
  }

  overlay.querySelector("#confirmInvImportBtn").addEventListener("click", async () => {
    if (parsedProducts.length === 0) return alert("No valid product rows parsed to import.");
    if (isInvUploading) return;

    const btn = overlay.querySelector("#confirmInvImportBtn");
    const cancelBtns = overlay.querySelectorAll(".closeImpModal");
    const totalItems = parsedProducts.length;
    const chunkSize = getOptimalUploadChunkSize(totalItems);

    const setInvUploadingUi = (uploading, customBtnText = null) => {
      isInvUploading = uploading;
      btn.disabled = uploading;
      cancelBtns.forEach(cBtn => { cBtn.disabled = uploading; });
      if (customBtnText) btn.textContent = customBtnText;
    };

    async function sendImportRequest(allowNewHsnRates = false) {
      try {
        const targetCompId = (!selectedCompanyId || selectedCompanyId === "all")
          ? (typeof currentCompanies !== 'undefined' && currentCompanies[0]?.id ? currentCompanies[0].id : 1)
          : selectedCompanyId;

        setInvUploadingUi(true, `⏳ Uploading 0% (0/${totalItems})...`);
        updateUploadProgressPanel(overlay, "invUploadProgress", {
          visible: true,
          total: totalItems,
          uploaded: invCompletedIdx,
          created: invCreatedCount,
          updated: invUpdatedCount,
          statusText: invCompletedIdx === 0 ? "🔍 Validating HSN & GST rates..." : "🚀 Resuming remaining items...",
          detailText: `Batch size: ${chunkSize} items`
        });

        // Preflight HSN check once across distinct (hsn, gst_rate) pairs before uploading chunks
        if (invCompletedIdx === 0 && !allowNewHsnRates) {
          const hsnPairs = dedupeHsnPairsForValidation(parsedProducts);
          if (hsnPairs.length > 0) {
            const preRes = await fetch(`${API_BASE}/inventory?action=bulk-create`, {
              method: "POST",
              headers: authHeaders(),
              body: JSON.stringify({
                company_id: targetCompId,
                products: hsnPairs,
                allow_new_hsn_rates: false,
                validate_hsn_only: true
              })
            });
            const preData = await preRes.json();
            if (!preRes.ok) {
              throw new Error(preData.error || preData.details || "HSN pre-validation failed");
            }
            if (preData.hsn_rate_confirmation_required && preData.mismatches) {
              setInvUploadingUi(false, "🚀 Confirm & Import Products Now");
              updateUploadProgressPanel(overlay, "invUploadProgress", { visible: false });
              showHsnRateMismatchModal(preData.mismatches, async () => {
                await sendImportRequest(true);
              });
              return;
            }
          }
        }

        const totalBatches = Math.ceil(totalItems / chunkSize);

        while (invCompletedIdx < totalItems) {
          const chunkStart = invCompletedIdx;
          const chunkEnd = Math.min(totalItems, chunkStart + chunkSize);
          const chunk = parsedProducts.slice(chunkStart, chunkEnd);
          const isLastChunk = chunkEnd >= totalItems;
          const batchNo = Math.floor(chunkStart / chunkSize) + 1;

          const currentPct = Math.round((invCompletedIdx / totalItems) * 100);
          setInvUploadingUi(true, `⏳ Uploading ${currentPct}% (${invCompletedIdx}/${totalItems})...`);
          updateUploadProgressPanel(overlay, "invUploadProgress", {
            visible: true,
            total: totalItems,
            uploaded: invCompletedIdx,
            created: invCreatedCount,
            updated: invUpdatedCount,
            statusText: `⏳ Uploading items to Inventory... (${chunkStart + 1}–${chunkEnd} of ${totalItems})`,
            detailText: `Batch ${batchNo} of ${totalBatches}`
          });

          const res = await fetch(`${API_BASE}/inventory?action=bulk-create`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({
              company_id: targetCompId,
              products: chunk,
              allow_new_hsn_rates: allowNewHsnRates,
              skip_hsn_precheck: true,
              skip_sku_repair: !isLastChunk
            })
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            const errMsg = (data.details && (data.error === "Server error" || !data.error))
              ? data.details
              : (data.error || data.details || `Failed at batch ${batchNo}`);
            throw new Error(errMsg);
          }

          invCompletedIdx = chunkEnd;
          invCreatedCount += Number(data.createdCount || 0);
          invUpdatedCount += Number(data.updatedCount || 0);
          if (Array.isArray(data.created_names)) {
            invCreatedNames.push(...data.created_names);
          }
          if (Array.isArray(data.warnings)) {
            invWarnings.push(...data.warnings);
          }

          const updatedState = updateUploadProgressPanel(overlay, "invUploadProgress", {
            visible: true,
            total: totalItems,
            uploaded: invCompletedIdx,
            created: invCreatedCount,
            updated: invUpdatedCount,
            statusText: isLastChunk ? "✅ All products uploaded & matched!" : "⏳ Uploading items to Inventory...",
            detailText: isLastChunk ? "Completed" : `Batch ${batchNo} of ${totalBatches} complete`
          });
          if (updatedState) {
            setInvUploadingUi(true, isLastChunk ? "✅ Upload Complete (100%)" : `⏳ Uploading ${updatedState.pct}% (${invCompletedIdx}/${totalItems})...`);
          }
        }

        let finalMsg = `Bulk inventory import completed! ${invCreatedCount} new product(s) created, ${invUpdatedCount} existing product(s) updated.`;
        if (invCreatedNames.length > 0) {
          const previewCreated = invCreatedNames.slice(0, 5).join(", ");
          finalMsg += ` New item(s): ${previewCreated}${invCreatedNames.length > 5 ? ` (+${invCreatedNames.length - 5} more)` : ""}.`;
        }
        if (invWarnings.length > 0) {
          finalMsg += ` (${invWarnings.length} GST rate mismatch warning(s) flagged).`;
        }

        showToast(finalMsg, "success");
        setTimeout(() => {
          isInvUploading = false;
          overlay.remove();
          if (onSuccessCallback) onSuccessCallback();
        }, 450);
      } catch (err) {
        const errState = updateUploadProgressPanel(overlay, "invUploadProgress", {
          visible: true,
          total: totalItems,
          uploaded: invCompletedIdx,
          created: invCreatedCount,
          updated: invUpdatedCount,
          isError: true,
          statusText: `❌ Upload paused: ${err.message}`,
          detailText: `${totalItems - invCompletedIdx} remaining — click button to retry`
        });
        showToast("Error importing products: " + err.message, "error");
        setInvUploadingUi(false, invCompletedIdx > 0 ? `🔁 Retry Remaining (${totalItems - invCompletedIdx} left)` : "🚀 Confirm & Import Products Now");
        if (errState && invCompletedIdx > 0 && onSuccessCallback) {
          onSuccessCallback();
        }
      }
    }

    await sendImportRequest(false);
  });
}

// ═══════════════════════════════════════════════════
// DOWNLOAD IMPORT CSV / EXCEL TEMPLATE HELPER
// ═══════════════════════════════════════════════════

function getCompanyNamesForTemplate() {
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const userRole = (userObj?.role || '').toLowerCase();
  const isSuperAdmin = (userRole === 'superadmin');
  const compList = window.currentCompanies || (typeof currentCompanies !== 'undefined' ? currentCompanies : []) || [];
  const activeCompId = (typeof getActiveCompId === 'function') ? getActiveCompId() : 'all';

  if (isSuperAdmin && activeCompId === 'all') {
    if (compList.length > 0) {
      return compList.map(c => c.name || `Company ${c.id}`);
    }
    return ["Manaswini Enterprises", "Universal Motors"];
  }

  if (activeCompId !== 'all') {
    const found = compList.find(c => c.id == activeCompId);
    if (found?.name) return [found.name];
  }

  if (userObj?.company_name) return [userObj.company_name];
  if (compList.length > 0) return [compList[0].name];
  return ["Manaswini Enterprises"];
}

window.downloadProductImportTemplate = function(asExcel = false) {
  const headers = [
    "Company", "Product Name", "Brand", "Model", "Product Serial No", "Supplier Name", 
    "HSN/SAC", "GST Rate", "Weight (kg)", "Purchase Rate Excl Tax", "Purchase Rate Incl Tax", 
    "Transport Expenses", "Selling Percentage", "Selling Price Excl Tax", 
    "MRP Incl Tax", "Initial Stock", "Min Stock", "Rack No"
  ];
  
  const compNames = getCompanyNamesForTemplate();
  const baseSamples = [
    ["Power Tiller 13HP", "Shrachi", "Virat 13hp", "SN-10928374", "Sonalika Motors; Redland Spares", "84328020", "5", "145.5", "100000", "118000", "2000", "100", "", "", "10", "5", "Shed A-1"],
    ["Rotavator Blade 42T", "Shaktiman", "SRV-42", "SN-44918239", "Universal Spares", "84328020", "5", "1.2", "4500", "5310", "190", "50", "", "", "50", "15", "Rack B-3"]
  ];

  const sampleRows = [];
  compNames.forEach((compName, idx) => {
    const baseRow = baseSamples[idx % baseSamples.length];
    sampleRows.push([compName, ...baseRow]);
  });

  if (asExcel && typeof window.XLSX !== "undefined") {
    const ws = window.XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Product Catalog Template");
    window.XLSX.writeFile(wb, "products_import_template.xlsx");
    if (typeof showToast === "function") showToast("Excel template (.xlsx) downloaded successfully!", "success");
    return;
  }

  let csvContent = headers.map(h => `"${h.replace(/"/g, '""')}"`).join(",") + "\n";
  sampleRows.forEach(row => {
    csvContent += row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",") + "\n";
  });

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "products_import_template.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (typeof showToast === "function") showToast("Import template downloaded successfully!", "success");
};

// ── SubTab 2: Suppliers Master ──
async function loadSuppliersSubTab() {
  const subContent = document.getElementById("invSubContent");
  const compOptionsHtml = await getCompaniesOptionsHtml();
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSuper = (userObj?.role || '').toLowerCase() === 'superadmin';

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">🚚 Dealers & Suppliers Master</h3>
        <div style="font-size:12px;color:var(--text3);margin-top:2px;">Share company-group &amp; in-house suppliers across branches from the parent company, or maintain separate branch-specific suppliers.</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <select id="supCompanyFilter" class="form-select" style="max-width:200px;font-size:12.5px;padding:6px 10px;">
          ${isSuper ? '<option value="all">-- All Companies --</option>' : ''}
          ${compOptionsHtml}
        </select>
        <input type="text" id="supSearchInp" class="form-input" placeholder="🔍 Search legal name, GSTIN, location, contact, email..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:280px;">
        <button class="btn btn-outline" id="addSupLedgerHeaderBtn" style="font-weight:600;"><i class="fas fa-book-open me-1"></i>+ Ledger Entry</button>
        <button class="btn btn-primary" id="addSupMainBtn">+ Register New Supplier</button>
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th data-sort-key="company_name">Company Branch</th>
            <th data-sort-key="legal_name">Legal / Trade Name</th>
            <th data-sort-key="gstin">GSTIN</th>
            <th data-sort-key="supply_state">Location State</th>
            <th data-sort-key="contact_person">Contact & Emails</th>
            <th data-sort-key="bank_name">Bank & Credit Info</th>
            <th data-sort-key="opening_balance">Opening Balance</th>
            <th data-sort-key="address">Office Address</th>
            <th style="min-width:140px;text-align:center;">Actions</th>
          </tr>
        </thead>
        <tbody id="supTableBody">
          <tr><td colspan="9" style="text-align:center;padding:20px;"><div class="spinner"></div> Fetching suppliers...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="supInfo"></div>
      <div id="supPagination" class="pagination"></div>
    </div>
  `;

  let sortKey = 'legal_name';
  let sortDir = 'asc';
  let supSearchTimer = null;

  const supLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "supTableBody",
    paginationContainer: "supPagination",
    infoContainer: "supInfo",
    emptyHtml: `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3);">No suppliers found matching current filters.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const searchTerm = (document.getElementById("supSearchInp")?.value || "").trim();
      const curCompId = document.getElementById("supCompanyFilter")?.value || getActiveCompId();
      const compParam = (curCompId && curCompId !== 'all') ? `&company_id=${curCompId}` : (curCompId === 'all' ? `&company_id=all` : '');
      const url = `${API_BASE}/inventory?action=suppliers-list${compParam}&page=${page}&limit=${limit}&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(sortKey)}&sort_dir=${encodeURIComponent(sortDir)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch suppliers");
      return {
        items: data.suppliers || [],
        total: data.pagination ? data.pagination.total : (data.suppliers || []).length
      };
    },
    renderRow: (item) => {
      let contactsHtml = '—';
      let contacts = [];
      if (item.contacts_json) {
        try { contacts = typeof item.contacts_json === 'string' ? JSON.parse(item.contacts_json) : item.contacts_json; } catch(e){}
      }
      if (Array.isArray(contacts) && contacts.length > 0) {
        const primary = contacts[0] || {};
        const extraCount = contacts.length > 1 ? ` <span class="badge badge-purple" style="font-size:10px;padding:1px 4px;">+${contacts.length - 1} more</span>` : '';
        contactsHtml = `
          <div style="font-weight:700;color:var(--text1);">${esc(primary.name || item.contact_person || '—')}${extraCount}</div>
          <div style="font-size:11px;color:var(--text3);">${esc(primary.designation || item.designation || 'Primary')}</div>
          ${primary.email ? `<div style="font-size:11px;color:var(--primary);"><a href="mailto:${esc(primary.email)}" style="color:inherit;">✉️ ${esc(primary.email)}</a></div>` : ''}
        `;
      } else if (item.contact_person || item.email) {
        contactsHtml = `
          <div style="font-weight:700;color:var(--text1);">${esc(item.contact_person || '—')}</div>
          <div style="font-size:11px;color:var(--text3);">${esc(item.designation || 'Primary Contact')}</div>
          ${item.email ? `<div style="font-size:11px;color:var(--primary);"><a href="mailto:${esc(item.email)}" style="color:inherit;">✉️ ${esc(item.email)}</a></div>` : ''}
        `;
      }

      const bankCreditHtml = (item.bank_account_no || item.bank_name || item.credit_limit) ? `
        <div style="font-weight:600;font-size:12px;color:var(--text1);">${esc(item.bank_name || 'Bank Acc')}</div>
        ${item.bank_account_no ? `<div style="font-size:11px;font-family:monospace;color:var(--text2);">${esc(item.bank_account_no)}</div>` : ''}
        ${item.credit_limit ? `<div style="font-size:11px;color:var(--success);font-weight:600;">Limit: ${formatCurrency(item.credit_limit)}</div>` : ''}
      ` : '<span style="color:var(--text3);">—</span>';

      const opBalBadge = (item.opening_balance && parseFloat(item.opening_balance) !== 0) ? `
        <div style="font-weight:700;color:var(--text1);">${formatCurrency(item.opening_balance)}</div>
        <div style="font-size:11px;margin-top:2px;">
          <span class="badge ${item.opening_balance_type === 'advance' ? 'badge-success' : 'badge-warning'}">
            ${item.opening_balance_type === 'advance' ? 'Advance Paid' : 'Payable'}
          </span>
          ${(item.has_opening_doc || item.opening_balance_doc) ? ' <span title="Document attached" style="cursor:pointer;">📄</span>' : ''}
        </div>
      ` : '<span style="color:var(--text3);">₹0.00</span>';

      const isSharedSup = item.share_across_branches !== false;
      const isInhouseSup = Boolean(item.is_inhouse);
      const scopeBadgeHtml = isSharedSup
        ? `<span class="badge" style="background:#e0f2fe;color:#0369a1;border:1px solid #bae6fd;font-size:9.5px;padding:1px 6px;">🔗 Shared Branches</span>`
        : `<span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;font-size:9.5px;padding:1px 6px;">📍 Branch Only</span>`;
      const inhouseBadgeHtml = isInhouseSup
        ? `<span class="badge" style="background:#ede9fe;color:#6d28d9;border:1px solid #ddd6fe;font-size:9.5px;padding:1px 6px;">🏭 In-House</span>`
        : '';

      return `
        <tr>
          <td>
            <span class="badge badge-outline" style="font-weight:600;">${esc(item.company_name || 'Universal (All)')}</span>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">
              ${scopeBadgeHtml}
              ${inhouseBadgeHtml}
            </div>
          </td>
          <td>
            <div style="font-weight:700;color:var(--text1);">${esc(item.legal_name)}</div>
            ${item.trade_name ? `<div style="font-size:11px;color:var(--text3);">Trade: ${esc(item.trade_name)}</div>` : ''}
          </td>
          <td><span class="badge badge-purple">${esc(item.gstin || 'N/A')}</span></td>
          <td><span class="badge badge-outline" style="font-weight:600;background:var(--bg-card);">${esc(item.supply_state || 'Andhra Pradesh')}</span></td>
          <td>${contactsHtml}</td>
          <td>${bankCreditHtml}</td>
          <td>${opBalBadge}</td>
          <td style="font-size:12px;max-width:180px;white-space:normal;line-height:1.3;">${esc(item.address || '—')}</td>
          <td style="text-align:center;">
            <div style="display:inline-flex;gap:4px;justify-content:center;flex-wrap:wrap;">
              <button class="btn btn-xs viewSupLedgerBtn" data-id="${item.id}" title="View Supplier Ledger Statement" style="background:rgba(126,34,206,0.1);color:#7e22ce;border:1px solid rgba(126,34,206,0.3);font-weight:600;"><i class="fas fa-book-open me-1"></i>📜 Ledger</button>
              <button class="btn btn-xs btn-outline addSupLedgerBtn" data-id="${item.id}" title="Add Ledger Entry (Payment, Bill, Discount, Note)" style="font-weight:600;"><i class="fas fa-plus"></i> Entry</button>
              <button class="btn btn-xs btn-info viewSupBtn" data-id="${item.id}" title="View Details & Print Profile">👁️ View</button>
              <button class="btn btn-xs btn-outline editSupBtn" data-id="${item.id}">✏️ Edit</button>
              <button class="btn btn-xs btn-outline forkSupBtn" data-id="${item.id}" title="Clone as a Separate Branch-Only Supplier (independent balance & ledger)">📋 Branch Copy</button>
              <button class="btn btn-xs btn-danger deleteSupBtn" data-id="${item.id}">🗑️ Delete</button>
            </div>
          </td>
        </tr>
      `;
    },
    onRender: (pageItems) => {
      const tbody = document.getElementById("supTableBody");
      if (!tbody) return;

      tbody.querySelectorAll(".viewSupLedgerBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          openEntityLedgerModal('supplier', btn.dataset.id);
        });
      });

      tbody.querySelectorAll(".addSupLedgerBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          openEntityLedgerEntryModal('supplier', btn.dataset.id, () => fetchSuppliers(false));
        });
      });

      tbody.querySelectorAll(".viewSupBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const sup = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (sup) openSupplierViewModal(sup);
        });
      });

      tbody.querySelectorAll(".editSupBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const sup = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (sup) openSupplierModal(sup, () => fetchSuppliers(false));
        });
      });

      tbody.querySelectorAll(".forkSupBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const sup = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (!sup) return;
          const filterVal = document.getElementById("supCompanyFilter")?.value;
          const targetBranch = (filterVal && filterVal !== 'all') ? parseInt(filterVal, 10) : (getActiveCompId() !== 'all' ? getActiveCompId() : (userObj?.company_id || 1));
          const forkCopy = {
            ...sup,
            id: null,
            company_id: targetBranch,
            share_across_branches: false,
            source_parent_supplier_id: sup.id,
            opening_balance: 0,
            opening_balance_notes: '',
            opening_balance_doc: ''
          };
          openSupplierModal(forkCopy, () => fetchSuppliers(false), targetBranch);
        });
      });

      tbody.querySelectorAll(".deleteSupBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const sup = (pageItems || []).find(x => x.id == btn.dataset.id);
          const supName = sup?.legal_name || 'dealer';
          const confirmed = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Supplier '${supName}'?`,
                subtitle: "Supplier will be deactivated from active procurement.",
                itemLabel: `${supName}${sup?.supplier_code ? ` (${sup.supplier_code})` : ''}`,
                warnings: [
                  { lead: "Removed from active dropdowns:", text: "Marks this supplier inactive so it can no longer be selected on new purchases or Purchase Orders." },
                  { lead: "Existing history preserved:", text: "Previously recorded purchase bills, ledgers, and product mappings remain intact." }
                ],
                confirmText: "🗑️ OK, Delete Supplier"
              })
            : confirm(`Are you sure you want to delete supplier '${supName}'?`);
          if (!confirmed) return;
          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;
          try {
            const r = await fetch(`${API_BASE}/inventory?action=supplier-delete&id=${btn.dataset.id}`, {
              method: "POST",
              headers: authHeaders()
            });
            const d = await r.json();
            if (d.success) {
              showToast(d.message || "Supplier deleted", "success");
              fetchSuppliers(false);
            } else {
              showToast(d.error || "Failed to delete supplier", "error");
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

  async function fetchSuppliers(resetPage = true) {
    try {
      await supLoader.reload(resetPage ? 1 : supLoader.getCurrentPage());
    } catch (err) {
      showToast("Fetch suppliers error: " + err.message, "error");
    }
  }

  window.attachTableSorting(document.querySelector("#invSubContent table"), (key, dir) => {
    sortKey = key;
    sortDir = dir;
    fetchSuppliers(true);
  });

  on("supSearchInp", "input", () => {
    clearTimeout(supSearchTimer);
    supSearchTimer = setTimeout(() => fetchSuppliers(true), 300);
  });
  on("supCompanyFilter", "change", () => fetchSuppliers(true));
  on("addSupLedgerHeaderBtn", "click", () => openEntityLedgerEntryModal("supplier", null, () => fetchSuppliers(false)));
  on("addSupMainBtn", "click", async function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Opening...");
    try {
      await openSupplierModal(null, () => fetchSuppliers(true));
    } catch (err) {
      console.error("Supplier modal error:", err);
      showToast("Error opening supplier modal: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 350);
    }
  });

  fetchSuppliers(true);
}

// ── SubTab: Inter-Branch Stock Transfers ──
async function loadBranchTransferSubTab() {
  const subContent = document.getElementById("invSubContent");
  const companiesList = await getCompaniesList();
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const userRole = (userObj?.role || '').toLowerCase();
  const isSuperAdmin = (userRole === 'superadmin');
  const userCompanyId = userObj?.company_id ? parseInt(userObj.company_id) : (companiesList[0]?.id || 1);
  const defaultBranchVal = isSuperAdmin ? (selectedCompanyId && selectedCompanyId !== 'all' ? selectedCompanyId : 'all') : 'all';

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">🚚 Inter-Branch Stock Transfers (Transport bw Branches)</h3>
        <p style="font-size:12px;color:var(--text3);margin-top:2px;">Move inventory between company branches. Track transport charges, vehicle details, driver info, and receipt documentation.</p>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <input type="text" id="transferSearchInp" class="form-input" placeholder="🔍 Search Transfer Code, branch, product, vehicle, driver..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:280px;">
        <button class="btn btn-primary" id="openDispatchModalBtn">🚚 + Dispatch Stock to Branch</button>
      </div>
    </div>

    <div style="display:flex;gap:12px;align-items:center;margin-bottom:16px;flex-wrap:wrap;">
      <label style="font-size:13px;font-weight:600;color:var(--text2);">Filter Status:</label>
      <select id="transferStatusFilter" class="form-select" style="max-width:180px;">
        <option value="all">All Statuses</option>
        <option value="in_transit">🚚 In Transit</option>
        <option value="received">✅ Received</option>
        <option value="cancelled">❌ Cancelled</option>
      </select>

      ${companiesList.length > 1 ? `
        <label style="font-size:13px;font-weight:600;color:var(--text2);margin-left:8px;">Branch:</label>
        <select id="transferBranchFilter" class="form-select" style="max-width:240px;">
          <option value="all" ${defaultBranchVal === 'all' ? 'selected' : ''}>🏢 All Branches</option>
          ${companiesList.map(c => `<option value="${c.id}" ${c.id == defaultBranchVal ? 'selected' : ''}>${esc(c.name)}</option>`).join("")}
        </select>
      ` : ''}
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th data-sort-key="transfer_code">Transfer Code</th>
            <th data-sort-key="from_company_name">From Branch</th>
            <th data-sort-key="to_company_name">To Branch</th>
            <th data-sort-key="product_name">Product & Model</th>
            <th data-sort-key="quantity">Qty</th>
            <th data-sort-key="vehicle_no">Transport & Vehicle Info</th>
            <th>Receipt Details</th>
            <th data-sort-key="status">Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="transferTableBody">
          <tr><td colspan="9" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading inter-branch transfers...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="transferInfo"></div>
      <div id="transferPagination" class="pagination"></div>
    </div>
  `;

  let sortKey = 'dispatched_at';
  let sortDir = 'desc';
  let transferSearchTimer = null;

  const transferLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "transferTableBody",
    paginationContainer: "transferPagination",
    infoContainer: "transferInfo",
    emptyHtml: `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3);">No branch transfers found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const statusFilter = document.getElementById("transferStatusFilter")?.value || "all";
      const branchFilter = document.getElementById("transferBranchFilter")?.value || (isSuperAdmin && selectedCompanyId !== 'all' ? selectedCompanyId : 'all');
      const branchParam = (branchFilter && branchFilter !== 'all') ? `&company_id=${branchFilter}` : (isSuperAdmin ? '&company_id=all' : '');
      const searchTerm = (document.getElementById("transferSearchInp")?.value || "").trim();
      const url = `${API_BASE}/inventory?action=inter-branch-list${branchParam}&status=${statusFilter}&page=${page}&limit=${limit}&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(sortKey)}&sort_dir=${encodeURIComponent(sortDir)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch branch transfers");
      return {
        items: data.transfers || [],
        total: data.pagination ? data.pagination.total : (data.transfers || []).length
      };
    },
    renderRow: (t) => {
      let statusBadge = `<span class="badge badge-warning">🚚 In Transit</span>`;
      if (t.status === 'received') statusBadge = `<span class="badge badge-success">✅ Received</span>`;
      if (t.status === 'cancelled') statusBadge = `<span class="badge badge-danger">❌ Cancelled</span>`;

      const trfCode = t.transfer_code || t.transfer_number || `TRF-${String(t.id).padStart(4, '0')}`;

      const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
      const userRole = (userObj?.role || '').toLowerCase();
      const isSuperAdminCur = (userRole === 'superadmin');

      let activeCompId = null;
      if (isSuperAdminCur) {
        if (selectedCompanyId && selectedCompanyId !== 'all') {
          activeCompId = parseInt(selectedCompanyId);
        }
      } else {
        if (userObj?.company_id) {
          activeCompId = parseInt(userObj.company_id);
        } else if (selectedCompanyId && selectedCompanyId !== 'all') {
          activeCompId = parseInt(selectedCompanyId);
        }
      }

      const fromCompId = parseInt(t.from_company_id);
      const toCompId = parseInt(t.to_company_id);

      const isSourceBranch = (activeCompId !== null && fromCompId === activeCompId);
      const isDestBranch = (activeCompId !== null && toCompId === activeCompId);

      const isDestFamily = isDestBranch || (activeCompId !== null && companiesList.some(c => c.id === toCompId));
      const isSourceFamily = isSourceBranch || (activeCompId !== null && companiesList.some(c => c.id === fromCompId));
      const isAdminRole = (userRole === 'admin' || userRole === 'storeadmin' || userRole === 'branch_manager' || userRole === 'manager');

      let canReceive = false;
      if (t.status === 'in_transit') {
        if (isDestBranch || isSuperAdminCur || (isAdminRole && isDestFamily)) {
          canReceive = true;
        }
      }

      let canCancel = false;
      if (t.status === 'in_transit') {
        if (isSourceBranch || isSuperAdminCur || (isAdminRole && isSourceFamily)) {
          canCancel = true;
        }
      }

      const canDelete = isSuperAdminCur || (isAdminRole && (isSourceFamily || isDestFamily));

      return `
        <tr>
          <td><span class="badge badge-purple" style="font-size:12px;font-weight:700;">${esc(trfCode)}</span></td>
          <td style="font-weight:600;color:var(--text1);">${esc(t.from_company_name || 'Branch #' + t.from_company_id)}</td>
          <td style="font-weight:600;color:var(--primary);">${esc(t.to_company_name || 'Branch #' + t.to_company_id)}</td>
          <td>
            <div style="font-weight:600;color:var(--text1);">${esc(t.product_name)}</div>
            <div style="font-size:11px;color:var(--text3);">${t.brand ? esc(t.brand) : ''} ${t.model ? `(${esc(t.model)})` : ''}</div>
          </td>
          <td><span class="badge badge-purple" style="font-size:13px;font-weight:700;">${t.quantity} NOS</span></td>
          <td>
            <div style="font-size:12px;"><strong>Veh:</strong> ${esc(t.vehicle_no || t.vehicle_details || 'N/A')}</div>
            <div style="font-size:11px;color:var(--text3);">Driver: ${esc(t.driver_name || t.driver_info || 'N/A')} ${t.driver_phone ? `(${esc(t.driver_phone)})` : ''}</div>
            <div style="font-size:11px;color:var(--success);">Charges: ${formatCurrency(t.transport_charges || 0)}</div>
            <div style="font-size:10px;color:var(--text3);">${t.dispatched_at ? new Date(t.dispatched_at).toLocaleString() : (t.created_at ? new Date(t.created_at).toLocaleString() : '')}</div>
          </td>
          <td>
            ${t.status === 'received' ? `
              <div style="font-size:12px;"><strong>Rec. Veh:</strong> ${esc(t.receiving_vehicle_no || t.receiving_vehicle_details || 'Same')}</div>
              <div style="font-size:10px;color:var(--text3);">${t.received_at ? new Date(t.received_at).toLocaleString() : ''}</div>
              ${(t.has_receipt_image || t.receipt_image) ? `<button class="btn btn-sm btn-outline viewReceiptBtn" data-id="${t.id}" style="font-size:10px;padding:2px 6px;margin-top:2px;">📎 View Receipt</button>` : ''}
            ` : '<span style="color:var(--text3);font-size:12px;">— Pending —</span>'}
          </td>
          <td>${statusBadge}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-sm btn-primary printChallanBtn" data-id="${t.id}" title="Print Transport Delivery Challan">🖨️ Print Challan</button>
              ${canReceive ? `<button class="btn btn-sm btn-success receiveStockBtn" data-id="${t.id}">📥 Receive</button>` : ''}
              ${canCancel ? `<button class="btn btn-sm btn-warning cancelTransferBtn" data-id="${t.id}">❌ Cancel</button>` : ''}
              ${canDelete ? `<button class="btn btn-sm btn-danger deleteTransferBtn" data-id="${t.id}">🗑️ Delete</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    },
    onRender: (pageItems) => {
      const tbody = document.getElementById("transferTableBody");
      if (!tbody) return;

      tbody.querySelectorAll(".printChallanBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (item) printTransferChallan(item);
        });
      });

      tbody.querySelectorAll(".receiveStockBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (item) openReceiveTransferModal(item, () => fetchTransfers(false));
        });
      });

      tbody.querySelectorAll(".cancelTransferBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(x => x.id == btn.dataset.id);
          const trfCode = item?.transfer_code || item?.transfer_number || `TRF-${btn.dataset.id}`;

          showConfirmModal({
            title: "Cancel Branch Transfer",
            message: `Are you sure you want to cancel transfer '${trfCode}'? Stock will be automatically restored back to the source branch.`,
            icon: "❌",
            confirmText: "Yes, Cancel Transfer",
            confirmClass: "btn-warning",
            onConfirm: async () => {
              try {
                const res = await fetch(`${API_BASE}/inventory?action=inter-branch-cancel&id=${item.id}&transfer_id=${item.id}`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({ id: item.id, transfer_id: item.id })
                });
                const d = await res.json();
                if (d.success) {
                  showToast(d.message || "Transfer cancelled successfully", "success");
                  fetchTransfers(false);
                } else showToast(d.error || "Cancel failed", "error");
              } catch (e) {
                showToast("Cancel error: " + e.message, "error");
              }
            }
          });
        });
      });

      tbody.querySelectorAll(".deleteTransferBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(x => x.id == btn.dataset.id);
          const trfCode = item?.transfer_code || item?.transfer_number || `TRF-${btn.dataset.id}`;

          showConfirmModal({
            title: "Delete Transfer Record",
            message: `Are you sure you want to permanently DELETE transfer record '${trfCode}'? This action cannot be undone.`,
            icon: "🗑️",
            confirmText: "Yes, Delete Record",
            confirmClass: "btn-danger",
            onConfirm: async () => {
              try {
                const res = await fetch(`${API_BASE}/inventory?action=inter-branch-delete&id=${item.id}&transfer_id=${item.id}`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({ id: item.id, transfer_id: item.id })
                });
                const d = await res.json();
                if (d.success) {
                  showToast(d.message || "Transfer record deleted successfully", "success");
                  fetchTransfers(false);
                } else showToast(d.error || "Delete failed", "error");
              } catch (e) {
                showToast("Delete error: " + e.message, "error");
              }
            }
          });
        });
      });

      tbody.querySelectorAll(".viewReceiptBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (item && item.receipt_image && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(item.receipt_image))) {
            const w = window.open("");
            w.document.write(`<title>Receipt - ${esc(item.transfer_code || item.transfer_number)}</title><div style="text-align:center;padding:20px;"><img src="${esc(item.receipt_image)}" style="max-width:100%;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.15);" /></div>`);
          } else {
            window.openSecureErpDocument(`${API_BASE}/inventory?action=view-doc&type=transfer&id=${btn.dataset.id}`, `Transfer_Receipt_${btn.dataset.id}`);
          }
        });
      });
    }
  });

  async function fetchTransfers(resetPage = true) {
    try {
      await transferLoader.reload(resetPage ? 1 : transferLoader.getCurrentPage());
    } catch (err) {
      showToast("Fetch branch transfers error: " + err.message, "error");
    }
  }

  window.attachTableSorting(document.querySelector("#invSubContent table"), (key, dir) => {
    sortKey = key;
    sortDir = dir;
    fetchTransfers(true);
  });

  on("transferStatusFilter", "change", () => fetchTransfers(true));
  on("transferBranchFilter", "change", () => fetchTransfers(true));
  on("transferSearchInp", "input", () => {
    clearTimeout(transferSearchTimer);
    transferSearchTimer = setTimeout(() => fetchTransfers(true), 300);
  });
  on("openDispatchModalBtn", "click", async function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Loading Transfer...");
    try {
      await openDispatchTransferModal(() => fetchTransfers(true));
    } catch (err) {
      showToast("Dispatch modal error: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 400);
    }
  });

  fetchTransfers(true);
}

function printTransferChallan(t) {
  const printWin = window.open("", "_blank", "width=920,height=1000");
  if (!printWin) return alert("Please allow popups to print Transport Delivery Challan.");

  const transferCode = t.transfer_code || t.transfer_number || `TRF-${String(t.id).padStart(4, '0')}`;
  
  const matchedFromComp = (window.currentCompanies || []).find(c => c.id == t.from_company_id) || {};
  const matchedToComp = (window.currentCompanies || []).find(c => c.id == t.to_company_id) || {};

  const compName = t.from_company_name || matchedFromComp.name || 'MANASWINI ENTERPRISES';
  const compGstin = (t.from_company_gstin && t.from_company_gstin !== 'null') ? t.from_company_gstin : (matchedFromComp.gstin || '37AZEPN5306R1ZS');
  const compPhone = (t.from_company_phone && t.from_company_phone !== 'null') ? t.from_company_phone : (matchedFromComp.phone || '9846123456');
  const compAddress = (t.from_company_address && t.from_company_address !== 'null') ? t.from_company_address : (matchedFromComp.address || 'D.No. 26-1-34/11, H.O. : RAMACHANDRAPURAM, B.O. : DIWANCHERUVU, Rajahmundry');
  const compHsn = matchedFromComp.hsn_code || t.from_company_hsn || '';

  const toName = t.to_company_name || matchedToComp.name || `Branch #${t.to_company_id}`;
  const toGstin = (t.to_company_gstin && t.to_company_gstin !== 'null') ? t.to_company_gstin : (matchedToComp.gstin || '—');
  const toPhone = (t.to_company_phone && t.to_company_phone !== 'null') ? t.to_company_phone : (matchedToComp.phone || '—');
  const toAddress = (t.to_company_address && t.to_company_address !== 'null') ? t.to_company_address : (matchedToComp.address || '—');

  const vehicleNo = t.vehicle_no || t.vehicle_details || "N/A";
  const driverInfo = t.driver_name || t.driver_info || "N/A";
  const transportCharges = parseFloat(t.transport_charges || 0).toLocaleString('en-IN', {minimumFractionDigits: 2});
  const dispatchDate = (t.dispatched_at || t.created_at || t.dispatch_date_time) ? new Date(t.dispatched_at || t.created_at || t.dispatch_date_time).toLocaleString() : new Date().toLocaleString();

  function getCleanHsn(it) {
    const raw = it?.hsn_sac || it?.hsn_code || t.hsn_code || compHsn || t.hsn_sac;
    if (!raw || raw === 'null' || raw === 'undefined' || raw === '—' || raw === 'NULL') return compHsn || '—';
    return String(raw).trim();
  }

  const items = Array.isArray(t.items) && t.items.length > 0 ? t.items : [{
    product_name: t.product_name,
    brand: t.brand,
    model: t.model,
    hsn_code: getCleanHsn(t),
    quantity: t.quantity || 1,
    gst_rate: t.gst_rate || 18,
    unit_price: t.unit_price || t.rate || 0,
    total: t.total_amount || t.amount || ((t.unit_price || 0) * (t.quantity || 1))
  }];

  const totalQty = items.reduce((acc, i) => acc + (parseInt(i.quantity) || 1), 0);
  const totalVal = items.reduce((acc, i) => acc + (parseFloat(i.total) || 0), 0);

  const itemRowsHtml = items.map((it, idx) => `
    <tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td>
        <div style="font-weight:bold;font-size:13px;">${esc(it.product_name || it.description || 'Stock Item')}</div>
        ${(it.brand || it.model) ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Brand/Model: ${esc(it.brand || '—')} ${it.model ? `(${esc(it.model)})` : ''}</div>` : ''}
        ${it.serial_number ? `<div style="font-size:11px;color:#15803d;margin-top:2px;font-weight:bold;">⚙️ Chassis / Serial No: <span style="background:#e0f2fe;color:#0369a1;padding:1px 6px;border-radius:3px;font-family:monospace;font-size:12px;">${esc(it.serial_number)}</span></div>` : ''}
      </td>
      <td style="text-align:center;font-weight:bold;">${esc(getCleanHsn(it))}</td>
      <td style="text-align:center;font-weight:bold;">${it.quantity}</td>
      <td style="text-align:center;">${it.gst_rate || 18}%</td>
      <td style="text-align:right;font-weight:bold;">${formatCurrency(it.total || 0)}</td>
    </tr>
  `).join("");

  function renderSingleDC(copyTitle, isConsigneeCopy = false) {
    const headerCompName = isConsigneeCopy ? toName : compName;
    const headerGstin = isConsigneeCopy ? (toGstin !== '—' ? toGstin : compGstin) : compGstin;
    const headerPhone = isConsigneeCopy ? (toPhone !== '—' ? toPhone : compPhone) : compPhone;
    const headerAddress = isConsigneeCopy ? (toAddress !== '—' ? toAddress : compAddress) : compAddress;

    return `
      <div class="dc-container">
        <div style="display:flex;justify-content:space-between;align-items:center;background:${isConsigneeCopy ? '#eff6ff' : '#f0fdf4'};border-bottom:1px solid ${isConsigneeCopy ? '#2563eb' : '#15803d'};padding:2px 6px;margin-bottom:6px;">
          <span style="font-weight:bold;font-size:11px;color:${isConsigneeCopy ? '#1d4ed8' : '#15803d'};">${copyTitle}</span>
          <span style="font-size:10px;font-style:italic;">Inter-Branch Transport Document</span>
        </div>

        <div class="dc-header">
          <span class="gst-badge">GST No. : ${esc(headerGstin)}</span>
          <span class="phone-badge">Cell : ${esc(headerPhone)}</span>
          <div class="dc-title" style="color:${isConsigneeCopy ? '#1d4ed8' : '#15803d'};">TRANSFER DC FOR INTERBRANCH</div>
          ${window.renderPrintCompanyBlock(isConsigneeCopy ? matchedToComp : matchedFromComp, `
            <div class="company-name" style="color:${isConsigneeCopy ? '#1d4ed8' : '#15803d'};">${esc(headerCompName)}</div>
            <div class="comp-info">${esc(headerAddress)}</div>
          `, { centered: true, size: 50 })}
          ${isConsigneeCopy ? `<div style="font-size:11px;font-weight:bold;color:#1e40af;margin-top:3px;">DESTINATION BRANCH / CONSIGNEE COPY</div>` : ''}
        </div>

        <div class="two-col-grid">
          <!-- LEFT BOX: DESTINATION BRANCH (CONSIGNEE) DETAILS -->
          <div class="col-box">
            <div style="font-weight:bold;text-decoration:underline;margin-bottom:6px;color:${isConsigneeCopy ? '#1d4ed8' : '#15803d'};">
              ${isConsigneeCopy ? 'Consignee / Destination Branch Details' : 'Destination Branch (Receiver)'}
            </div>
            <div class="info-row"><span class="info-label">Branch Name :</span><span class="info-val" style="font-weight:bold;color:#0f172a;">${esc(toName)}</span></div>
            <div class="info-row"><span class="info-label">GSTIN / UIN :</span><span class="info-val" style="font-weight:bold;color:#15803d;">${esc(toGstin)}</span></div>
            <div class="info-row"><span class="info-label">Address :</span><span class="info-val">${esc(toAddress)}</span></div>
            <div class="info-row"><span class="info-label">Contact Cell :</span><span class="info-val">${esc(toPhone)}</span></div>
            ${isConsigneeCopy ? `<div class="info-row"><span class="info-label">Dispatched From :</span><span class="info-val" style="font-weight:bold;color:#0f172a;">${esc(compName)}</span></div>` : ''}
            <div class="info-row"><span class="info-label">Dispatch Purpose :</span><span class="info-val" style="font-weight:bold;color:#0369a1;">Inter-Branch Stock Movement</span></div>
          </div>

          <!-- RIGHT BOX: TRANSFER CHALLAN & DISPATCH DETAILS -->
          <div class="col-box">
            <div class="info-row"><span class="info-label">Transfer DC No. :</span><span class="info-val" style="color:#b91c1c;font-size:14px;font-weight:bold;">${esc(transferCode)}</span></div>
            <div class="info-row"><span class="info-label">Dispatch Date :</span><span class="info-val">${dispatchDate}</span></div>
            <div class="info-row"><span class="info-label">Transfer Status :</span><span class="info-val" style="font-weight:bold;text-transform:uppercase;color:#15803d;">${esc(t.status || 'Dispatched')}</span></div>

            <div style="margin-top:6px;border-top:1px solid #15803d;padding-top:4px;">
              <div style="font-weight:bold;font-size:11px;">TYPE OF SUPPLY :</div>
              <div class="supply-grid">
                <div><span class="chk-box">✓</span>Inter-Branch Transfer</div>
                <div><span class="chk-box"></span>Direct Sale</div>
                <div><span class="chk-box"></span>Sub Dealer</div>
                <div><span class="chk-box"></span>Dealer Sale</div>
              </div>

              <div style="font-weight:bold;font-size:11px;margin-top:4px;">MOVEMENT TYPE :</div>
              <div class="supply-grid">
                <div><span class="chk-box">✓</span>Internal Transfer</div>
                <div><span class="chk-box"></span>Stock Return</div>
              </div>

              <div class="info-row" style="margin-top:4px;"><span class="info-label">Transporter Name :</span><span class="info-val">${esc(driverInfo)}</span></div>
              <div class="info-row"><span class="info-label">Vehicle No :</span><span class="info-val" style="font-weight:bold;">${esc(vehicleNo)}</span></div>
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
            <tr style="font-weight:bold;background:#f0fdf4;">
              <td colspan="3" style="text-align:right;">TOTAL TRANSFER AMOUNT:</td>
              <td style="text-align:center;">${totalQty}</td>
              <td></td>
              <td style="text-align:right;">${formatCurrency(totalVal)}</td>
            </tr>
          </tbody>
        </table>

        <!-- TRANSPORT / MOVEMENT STATUS BAR -->
        <div style="border:1px solid #15803d;padding:8px;background:#f0fdf4;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;font-weight:bold;font-size:12px;">
          <div>Total Transfer Value: ${formatCurrency(totalVal)}</div>
          <div style="color:#0369a1;">Transport Charges: ₹${transportCharges}</div>
          <div style="color:#15803d;">
            ✅ INTER-BRANCH STOCK MOVEMENT
          </div>
        </div>

        <!-- FOOTER & SIGNATURE DETAILS -->
        <div class="footer-grid">
          <div>
            <div style="font-weight:bold;margin-bottom:4px;">${isConsigneeCopy ? 'Destination Branch' : 'Source Branch'} : ${esc(headerCompName)}</div>
            <div>Dispatch Notes: <b>${esc(t.dispatch_notes || 'Stock transferred for inter-branch inventory movement.')}</b></div>
            <div style="margin-top:6px;">Mail ID : contact@manaswini.com</div>
            <div style="margin-top:16px;font-weight:bold;">Receiver Signature (Destination Branch)</div>
          </div>

          <div class="sign-box">
            <div>For <b>${esc(headerCompName)}</b></div>
            <div style="margin-top:35px;">Authorised Signatory</div>
          </div>
        </div>
      </div>
    `;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Transfer Delivery Challan - ${esc(transferCode)}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        body { font-family: 'Arial', sans-serif; font-size: 12px; color: #000; background: #fff; margin: 0; padding: 10px; }
        .dc-container { border: 2px solid #15803d; border-radius: 4px; padding: 10px; max-width: 800px; margin: 0 auto 20px auto; background: #fff; page-break-inside: avoid; }
        .dc-header { text-align: center; position: relative; border-bottom: 2px solid #15803d; padding-bottom: 6px; margin-bottom: 8px; }
        .dc-title { font-size: 18px; font-weight: 900; letter-spacing: 1px; color: #15803d; text-align: center; text-transform: uppercase; margin-bottom: 4px; }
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
          body { padding: 0; }
          .dc-container { border: 2px solid #000; }
          .no-print { display: none !important; }
          .page-break { page-break-after: always; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:12px;text-align:right;">
        <button onclick="window.print()" style="background:#15803d;color:#fff;border:none;padding:10px 20px;border-radius:4px;font-weight:bold;cursor:pointer;">🖨️ Print Transfer Delivery Challan (Both Copies)</button>
      </div>

      <!-- PAGE 1: ORIGINAL SOURCE BRANCH COPY -->
      ${renderSingleDC('ORIGINAL FOR SOURCE BRANCH (CONSIGNOR)', false)}

      <div class="page-break"></div>

      <!-- PAGE 2: DESTINATION BRANCH COPY -->
      ${renderSingleDC('DUPLICATE FOR DESTINATION BRANCH (CONSIGNEE)', true)}
    </body>
    </html>
  `;

  printWin.document.write(html);
  printWin.document.close();
}

// Helper to check if two company objects belong to the same company family/group or share GSTIN
function isSameCompanyBranch(c1, c2) {
  if (!c1 || !c2) return false;
  if (c1.id == c2.id) return false;

  const isSuper = (window.currentUser?.role || '').toLowerCase() === 'superadmin';
  // If non-superadmin, all companies in companiesList are already filtered to the user's company family
  if (!isSuper) return true;

  const root1 = c1.parent_company_id ? parseInt(c1.parent_company_id) : parseInt(c1.id);
  const root2 = c2.parent_company_id ? parseInt(c2.parent_company_id) : parseInt(c2.id);

  if (root1 === root2) return true;

  if (c1.parent_company_id && parseInt(c1.parent_company_id) === parseInt(c2.id)) return true;
  if (c2.parent_company_id && parseInt(c2.parent_company_id) === parseInt(c1.id)) return true;

  const g1 = (c1.gstin || '').trim().toLowerCase();
  const g2 = (c2.gstin || '').trim().toLowerCase();
  if (g1 && g2 && g1 === g2) return true;

  return false;
}

async function openDispatchTransferModal(onSuccessCallback) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

  const companiesList = await getCompaniesList();
  const userCompId = window.currentUser?.company_id ? parseInt(window.currentUser.company_id) : companiesList[0]?.id;
  const currentCompId = (selectedCompanyId && selectedCompanyId !== 'all') ? parseInt(selectedCompanyId) : userCompId;

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:720px;width:95%;background:var(--bg-primary);border-radius:12px;padding:24px 28px;border:1px solid var(--border);box-shadow:0 20px 40px rgba(0,0,0,0.3);max-height:92vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px;">
        <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">🚚 Dispatch Stock to Another Branch</h3>
        <button class="btn btn-sm btn-outline closeDispModal" style="padding:4px 10px;font-size:16px;line-height:1;">&times;</button>
      </div>

      <div id="dtSameCompanyWarning" style="display:none;margin-bottom:12px;padding:10px 14px;background:var(--warning-bg, #fffbe6);border:1px solid var(--warning-border, #ffe58f);border-radius:6px;font-size:12.5px;color:var(--warning-text, #873800);line-height:1.4;">
      </div>

      <form id="dispatchTransferForm">
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:12px 16px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">From Source Branch *</label>
            <select id="dtFromComp" class="form-select" style="padding:7px 10px;font-size:13.5px;" required>
              ${companiesList.map(c => `<option value="${c.id}" ${c.id == currentCompId ? 'selected' : ''}>${esc(c.name)}</option>`).join("")}
            </select>
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">To Destination Branch *</label>
            <select id="dtToComp" class="form-select" style="padding:7px 10px;font-size:13.5px;" required>
            </select>
          </div>

          <div class="form-group" style="grid-column: span 2;margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Select Product from Source Stock *</label>
            <select id="dtProdSelect" class="form-select" style="padding:7px 10px;font-size:13.5px;" required>
              <option value="">-- Loading products... --</option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Transfer Quantity *</label>
            <input type="number" min="1" id="dtQty" class="form-input" style="padding:7px 10px;font-size:13.5px;" required placeholder="e.g. 5">
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Transport Expenses (₹)</label>
            <input type="number" step="0.01" id="dtCharges" class="form-input" style="padding:7px 10px;font-size:13.5px;" value="0" placeholder="e.g. 500">
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Dispatch Vehicle No. *</label>
            <input type="text" id="dtVehicleNo" class="form-input" style="padding:7px 10px;font-size:13.5px;" required placeholder="e.g. KA-01-AB-1234">
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Driver Name</label>
            <input type="text" id="dtDriverName" class="form-input" style="padding:7px 10px;font-size:13.5px;" placeholder="e.g. Ramesh Kumar">
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Driver Phone No.</label>
            <input type="text" id="dtDriverPhone" class="form-input" style="padding:7px 10px;font-size:13.5px;" placeholder="e.g. 9876543210">
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12.5px;margin-bottom:4px;font-weight:600;">Waybill / Transport Notes</label>
            <input type="text" id="dtNotes" class="form-input" style="padding:7px 10px;font-size:13.5px;" placeholder="Optional transport notes...">
          </div>
        </div>

        <div style="margin-top:20px;display:flex;justify-content:flex-end;gap:12px;">
          <button type="button" class="btn btn-secondary closeDispModal" style="padding:8px 18px;font-size:13.5px;">Cancel</button>
          <button type="submit" id="dispatchSubmitBtn" class="btn btn-primary" style="padding:8px 20px;font-size:13.5px;font-weight:600;">🚚 Dispatch & Deduct Stock</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeDispModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  const fromSel = overlay.querySelector("#dtFromComp");
  const toSel = overlay.querySelector("#dtToComp");
  const prodSel = overlay.querySelector("#dtProdSelect");
  const submitBtn = overlay.querySelector("#dispatchSubmitBtn");
  const warningDiv = overlay.querySelector("#dtSameCompanyWarning");

  function syncDestinationDropdown() {
    const fromId = parseInt(fromSel.value);
    const fromComp = companiesList.find(c => c.id == fromId);

    const validDestinations = companiesList.filter(c => isSameCompanyBranch(fromComp, c));

    if (validDestinations.length === 0) {
      toSel.innerHTML = `<option value="">-- No other branch in this company --</option>`;
      toSel.disabled = true;
      if (submitBtn) submitBtn.disabled = true;
      if (warningDiv) {
        warningDiv.style.display = "block";
        warningDiv.innerHTML = `⚠️ <strong>Note:</strong> Stock transfer is only permitted between branches of the same company (same parent group or GSTIN/HSN). <em>${esc(fromComp?.name || 'Selected company')}</em> has no other registered branches.`;
      }
    } else {
      toSel.disabled = false;
      if (submitBtn) submitBtn.disabled = false;
      if (warningDiv) warningDiv.style.display = "none";
      toSel.innerHTML = validDestinations.map(c => `<option value="${c.id}">${esc(c.name)} ${c.city ? `(${esc(c.city)})` : ''}</option>`).join("");
    }
  }

  async function loadSourceProducts() {
    const fromId = fromSel.value;
    prodSel.innerHTML = `<option value="">-- Loading products... --</option>`;
    try {
      const res = await fetch(`${API_BASE}/inventory?action=products&company_id=${fromId}`, { headers: authHeaders() });
      const data = await res.json();
      if (data.success && data.products) {
        if (data.products.length === 0) {
          prodSel.innerHTML = `<option value="">-- No products found in this branch --</option>`;
        } else {
          prodSel.innerHTML = `<option value="">-- Select Product --</option>` +
            data.products.map(p => `<option value="${p.id}">[Stock: ${p.current_stock}] ${esc(p.name)} ${p.brand ? `(${esc(p.brand)})` : ''} - ${esc(p.model || 'No model')}</option>`).join("");
        }
      }
    } catch (e) {
      prodSel.innerHTML = `<option value="">Error loading products</option>`;
    }
  }

  syncDestinationDropdown();
  loadSourceProducts();

  fromSel.addEventListener("change", () => {
    syncDestinationDropdown();
    loadSourceProducts();
  });

  overlay.querySelector("#dispatchTransferForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    setButtonLoading(submitBtn, true, "Dispatching...");

    const fromComp = fromSel.value;
    const toComp = toSel.value;
    if (fromComp == toComp) {
      setButtonLoading(submitBtn, false);
      return alert("Source branch and destination branch must be different!");
    }

    const prodId = prodSel.value;
    if (!prodId) {
      setButtonLoading(submitBtn, false);
      return alert("Please select a product to transfer.");
    }

    const payload = {
      from_company_id: fromComp,
      to_company_id: toComp,
      product_id: prodId,
      quantity: overlay.querySelector("#dtQty").value,
      transport_charges: overlay.querySelector("#dtCharges").value,
      vehicle_no: overlay.querySelector("#dtVehicleNo").value.trim(),
      driver_name: overlay.querySelector("#dtDriverName").value.trim(),
      driver_phone: overlay.querySelector("#dtDriverPhone").value.trim(),
      notes: overlay.querySelector("#dtNotes").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=inter-branch-dispatch`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const d = await res.json();
      if (d.success) {
        showToast(d.message || "Stock dispatched successfully!", "success");
        overlay.remove();
        if (onSuccessCallback) onSuccessCallback();
      } else {
        showToast(d.error || "Dispatch failed", "error");
      }
    } catch (err) {
      showToast("Dispatch error: " + err.message, "error");
    } finally {
      setButtonLoading(submitBtn, false);
    }
  });
}

function openReceiveTransferModal(transferObj, onSuccessCallback) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:550px;width:100%;background:var(--bg-primary);border-radius:12px;padding:24px;border:1px solid var(--border);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">📥 Receive Stock at Destination Branch</h3>
        <button class="btn btn-sm btn-outline closeRecModal">&times;</button>
      </div>

      <div style="background:var(--bg-card, #f8fafc);padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px;font-size:13px;">
        <div><strong>Transfer Code:</strong> <span class="badge badge-purple">${esc(transferObj.transfer_code)}</span></div>
        <div style="margin-top:4px;"><strong>From:</strong> ${esc(transferObj.from_company_name || 'Branch')} ➔ <strong>To:</strong> ${esc(transferObj.to_company_name || 'Branch')}</div>
        <div style="margin-top:4px;"><strong>Item:</strong> ${esc(transferObj.product_name)} | <strong>Qty:</strong> ${transferObj.quantity}</div>
        <div style="margin-top:4px;color:var(--text3);font-size:11px;">Dispatched Vehicle: ${esc(transferObj.vehicle_no || 'N/A')}</div>
      </div>

      <form id="receiveTransferForm">
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Receiving Vehicle No. / Transport Info</label>
          <input type="text" id="rtRecVehicleNo" class="form-input" value="${esc(transferObj.vehicle_no || '')}" placeholder="e.g. KA-01-AB-1234">
        </div>

        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Attach Receipt Photo / Document (Optional)</label>
          <input type="file" id="rtReceiptFile" class="form-input" accept="image/*,.pdf">
          <input type="hidden" id="rtReceiptBase64" value="">
        </div>

        <div class="form-group" style="margin-bottom:16px;">
          <label class="form-label">Receiving Notes / Quality Check</label>
          <textarea id="rtRecNotes" class="form-input" rows="2" placeholder="e.g. Received all items in good condition"></textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary closeRecModal">Cancel</button>
          <button type="submit" class="btn btn-success">📥 Confirm Receipt & Add Stock</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeRecModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  const fileInp = overlay.querySelector("#rtReceiptFile");
  fileInp.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const prepared = await window.prepareSafeUploadDocument(file, {
        mode: "doc_or_image",
        maxDim: 1600,
        quality: 0.84
      });
      overlay.querySelector("#rtReceiptBase64").value = prepared.dataUrl;
    } catch (err) {
      e.target.value = "";
      showToast(err.message || "Blocked unsafe receipt file", "error");
    }
  });

  overlay.querySelector("#receiveTransferForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "📥 Confirm Receipt & Add Stock";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Receiving...`;
    }

    const payload = {
      id: transferObj.id,
      transfer_id: transferObj.id,
      receiving_vehicle_no: overlay.querySelector("#rtRecVehicleNo").value.trim(),
      receiving_vehicle_details: overlay.querySelector("#rtRecVehicleNo").value.trim(),
      receipt_image: overlay.querySelector("#rtReceiptBase64").value || null,
      receipt_attachment_url: overlay.querySelector("#rtReceiptBase64").value || null,
      receiving_notes: overlay.querySelector("#rtRecNotes").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=inter-branch-receive&id=${transferObj.id}&transfer_id=${transferObj.id}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const d = await res.json();
      if (d.success) {
        showToast(d.message || "Stock received and catalog updated!", "success");
        overlay.remove();
        if (onSuccessCallback) onSuccessCallback();
      } else {
        showToast(d.error || "Receive failed", "error");
      }
    } catch (err) {
      showToast("Receive error: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });
}

// ── SubTab 3: Low Stock Alerts & Combined Reorder PO Creation ──
async function loadReorderSubTab() {
  const subContent = document.getElementById("invSubContent");
  const compId = getActiveCompId();
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const userRole = (userObj?.role || '').toLowerCase();
  const isSuper = userRole === 'superadmin' || userObj?.username === 'superadmin';
  const isStoreAdmin = userRole === 'storeadmin';
  const canDelete = isSuper || isStoreAdmin;

  subContent.innerHTML = `
    <!-- TOP SECTION: LOW STOCK ALERTS -->
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">⚠️ Low Stock Alerts & Interactive Reorder Check</h3>
        <p style="font-size:13px;color:var(--text3);margin-top:2px;">Products below minimum threshold requiring fresh stock order. Auto-groups products by supplier into single POs.</p>
      </div>
      <div style="display:flex;gap:10px;align-items:center;">
        <input type="text" id="lowStockSearchInp" class="form-input" placeholder="🔍 Search low stock products..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:240px;">
        <button class="btn btn-primary" id="openReorderPOWizardBtn">⚡ Generate Reorder Purchase Orders</button>
      </div>
    </div>

    <div class="table-container" style="margin-bottom:12px;">
      <table class="data-table">
        <thead>
          <tr>
            <th class="col-prod-name">Product Name</th>
            <th class="col-brand-model">Brand / Model</th>
            <th>Current Stock</th>
            <th>Min Level</th>
            <th>Assigned Supplier</th>
            <th>Rack Location</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody id="reorderTableBody">
          <tr><td colspan="7" style="text-align:center;padding:20px;"><div class="spinner"></div> Checking inventory...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px 20px 4px;flex-wrap:wrap;gap:8px;">
      <div id="reorderInfo"></div>
      <div id="reorderPagination" class="pagination"></div>
    </div>

    <hr style="margin:28px 0;border:none;border-top:1px dashed var(--border);">

    <!-- BOTTOM SECTION: GENERATED PURCHASE ORDERS MASTER REGISTER -->
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;display:flex;align-items:center;gap:8px;">
          📜 Generated Purchase Orders (PO) Register & History
        </h3>
        <div style="font-size:12px;color:var(--text3);margin-top:2px;">View, inspect items, edit status/amounts, print vouchers, or delete purchase orders.</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;">
        <input type="text" id="poSearchInp" class="form-input" placeholder="🔍 Search PO #, supplier, company..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:240px;">
        <button class="btn btn-sm btn-outline" id="refreshPoListBtn">🔄 Refresh PO List</button>
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>PO Number</th>
            <th>Order Date</th>
            <th>Purchasing Entity</th>
            <th>Supplier</th>
            <th>Items Count</th>
            <th>Total Amount</th>
            <th>Status</th>
            <th style="min-width:210px;text-align:center;">Actions</th>
          </tr>
        </thead>
        <tbody id="poTableBody">
          <tr><td colspan="8" style="text-align:center;padding:20px;"><div class="spinner"></div> Fetching purchase orders...</td></tr>
        </tbody>
      </table>
    </div>
  `;

  let lowStockProductsList = [];
  let reorderSearchTimer = null;
  let poSearchTimer = null;

  const reorderLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "reorderTableBody",
    paginationContainer: "reorderPagination",
    infoContainer: "reorderInfo",
    emptyHtml: `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text3);">No low stock items needing reorder.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const q = (document.getElementById("lowStockSearchInp")?.value || "").trim();
      const res = await fetch(`${API_BASE}/inventory?action=reorder-check&company_id=${compId}&page=${page}&limit=${limit}&search=${encodeURIComponent(q)}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch low stock items");
      return {
        items: data.low_stock || [],
        total: data.pagination ? data.pagination.total : (data.low_stock || []).length
      };
    },
    renderRow: (p) => {
      const hasActivePO = !!p.active_po;
      const poBadge = hasActivePO ? `
        <span class="badge badge-info" style="font-size:11.5px;padding:5px 10px;font-weight:600;" title="PO ${esc(p.active_po.po_number)} generated on ${formatDate(p.active_po.order_date)}">
          ⏳ PO Generated (${esc(p.active_po.po_number)})
        </span>
      ` : `
        <button class="btn btn-sm btn-primary autoCreateSinglePOBtn" data-prodid="${p.id}">
          ⚡ Reorder PO
        </button>
      `;

      return `
        <tr>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(p.name)}</td>
          <td class="col-brand-model" title="${esc((p.brand || '—') + ' / ' + (p.model || '—'))}">
            <div style="font-weight:700;color:var(--text1);font-size:12px;">${esc(p.brand || '—')}</div>
            ${p.model ? `<div class="col-brand-model-wrap" style="font-size:11.5px;color:var(--text3);margin-top:2px;">${esc(p.model)}</div>` : ''}
          </td>
          <td><span class="badge badge-danger" style="font-size:13px;">${p.current_stock}</span></td>
          <td>${p.min_stock}</td>
          <td>
            <span class="badge ${p.supplier_name ? 'badge-outline' : 'badge-warning'}" style="font-weight:600;">
              ${esc(p.supplier_name || '⚠️ Unassigned Supplier')}
            </span>
          </td>
          <td>${esc(p.rack_no || '—')}</td>
          <td>${poBadge}</td>
        </tr>
      `;
    },
    onRender: (pageItems) => {
      const curTbody = document.getElementById("reorderTableBody");
      if (!curTbody) return;

      curTbody.querySelectorAll(".autoCreateSinglePOBtn").forEach(btn => {
        btn.addEventListener("click", function () {
          const btnEl = this;
          if (btnEl.disabled) return;
          setButtonLoading(btnEl, true, "Preparing PO...");
          setTimeout(() => {
            try {
              const single = (pageItems || []).filter(x => x.id == btnEl.dataset.prodid);
              openReorderPOGeneratorModal(single);
            } catch (err) {
              showToast("Reorder error: " + err.message, "error");
            } finally {
              setTimeout(() => setButtonLoading(btnEl, false), 400);
            }
          }, 40);
        });
      });
    }
  });

  const poLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "poTableBody",
    paginationContainer: "poPagination",
    infoContainer: "poInfo",
    emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);">No purchase orders found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const q = (document.getElementById("poSearchInp")?.value || "").trim();
      const res = await fetch(`${API_BASE}/inventory?action=po-list&company_id=${compId}&page=${page}&limit=${limit}&search=${encodeURIComponent(q)}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch purchase orders");
      return {
        items: data.purchase_orders || [],
        total: data.pagination ? data.pagination.total : (data.purchase_orders || []).length
      };
    },
    renderRow: (po) => `
      <tr>
        <td><span class="badge badge-purple" style="font-size:12px;font-weight:700;">${esc(po.po_number)}</span></td>
        <td>${formatDate(po.order_date)}</td>
        <td style="font-weight:600;">${esc(po.company_name || 'All Companies')}</td>
        <td style="font-weight:700;color:var(--text1);">${esc(po.supplier_name || 'Unassigned Supplier')}</td>
        <td style="font-weight:600;">${po.item_count || 1} Items</td>
        <td style="font-weight:700;color:var(--success);">${formatCurrency(po.total_amount)}</td>
        <td><span class="badge badge-warning">${esc(po.status ? po.status.toUpperCase() : 'CREATED')}</span></td>
        <td>
          <div style="display:flex;gap:6px;justify-content:center;">
            <button class="btn btn-sm btn-info viewPoBtn" data-id="${po.id}">👁️ View</button>
            <button class="btn btn-sm btn-outline editPoBtn" data-id="${po.id}">✏️ Edit</button>
            <button class="btn btn-sm btn-primary printPoBtn" data-id="${po.id}">🖨️ Print</button>
            ${canDelete ? `<button class="btn btn-sm btn-danger deletePoBtn" data-id="${po.id}">🗑️ Delete</button>` : ''}
          </div>
        </td>
      </tr>
    `,
    onRender: (pageItems) => {
      const curTbody = document.getElementById("poTableBody");
      if (!curTbody) return;

      curTbody.querySelectorAll(".viewPoBtn").forEach(btn => {
        btn.addEventListener("click", () => openPODetailsModal(btn.dataset.id));
      });

      curTbody.querySelectorAll(".printPoBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          try {
            const res = await fetch(`${API_BASE}/inventory?action=po-details&id=${btn.dataset.id}`, { headers: authHeaders() });
            const data = await res.json();
            if (data.success) printPurchaseOrder(data.po, data.items);
            else showToast("Failed to fetch PO details for printing", "error");
          } catch (e) { showToast("Print error: " + e.message, "error"); }
        });
      });

      curTbody.querySelectorAll(".editPoBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const po = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (po) openEditPOModal(po, () => { fetchPOList(false); fetchReorderItems(false); });
        });
      });

      curTbody.querySelectorAll(".deletePoBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const po = (pageItems || []).find(x => x.id == btn.dataset.id);
          const poNo = po?.po_number || btn.dataset.id;
          const confirmed = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Purchase Order #${poNo}?`,
                subtitle: "Confirm permanent Purchase Order removal.",
                itemLabel: `Purchase Order #${poNo}`,
                warnings: [
                  { lead: "Cannot be undone:", text: "Permanently deletes this Purchase Order from the database." },
                  { lead: "Re-order enabled:", text: "All items in this PO will become eligible for re-ordering again." }
                ],
                confirmText: "🗑️ OK, Delete PO"
              })
            : confirm(`Are you sure you want to delete Purchase Order #${poNo}?\nDeleting this PO will enable re-ordering for its items.`);
          if (!confirmed) return;
          try {
            const r = await fetch(`${API_BASE}/inventory?action=po-delete&id=${btn.dataset.id}`, {
              method: "POST",
              headers: authHeaders()
            });
            const d = await r.json();
            if (d.success) {
              showToast(d.message || "PO deleted successfully! Items can now be reordered.", "success");
              fetchPOList(false);
              fetchReorderItems(false);
            } else showToast(d.error || "Failed to delete PO", "error");
          } catch (err) {
            showToast("Delete PO error: " + err.message, "error");
          }
        });
      });
    }
  });

  async function fetchReorderItems(resetPage = true) {
    try {
      await reorderLoader.reload(resetPage ? 1 : reorderLoader.getCurrentPage());
    } catch (err) {
      showToast("Reorder check error: " + err.message, "error");
    }
  }

  async function fetchPOList(resetPage = true) {
    try {
      await poLoader.reload(resetPage ? 1 : poLoader.getCurrentPage());
    } catch (err) {
      showToast("PO fetch error: " + err.message, "error");
    }
  }

  document.getElementById("lowStockSearchInp")?.addEventListener("input", () => {
    clearTimeout(reorderSearchTimer);
    reorderSearchTimer = setTimeout(() => fetchReorderItems(true), 300);
  });
  document.getElementById("poSearchInp")?.addEventListener("input", () => {
    clearTimeout(poSearchTimer);
    poSearchTimer = setTimeout(() => fetchPOList(true), 300);
  });

  on("openReorderPOWizardBtn", "click", async function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Analyzing Low Stock...");
    try {
      const res = await fetch(`${API_BASE}/inventory?action=reorder-check&company_id=${compId}&limit=all`, { headers: authHeaders() });
      const data = await res.json();
      const allLowStock = data.low_stock || [];
      const itemsNeedingPo = allLowStock.filter(p => !p.active_po);
      if (itemsNeedingPo.length === 0) {
        if (allLowStock.length > 0) {
          return showToast("All low stock items already have active Purchase Orders generated!", "info");
        }
        return showToast("No low stock products to reorder", "info");
      }
      openReorderPOGeneratorModal(itemsNeedingPo);
    } catch (err) {
      showToast("Reorder wizard error: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 450);
    }
  });

  on("refreshPoListBtn", "click", () => {
    fetchPOList(false);
    fetchReorderItems(false);
  });

  fetchPOList(true);
  fetchReorderItems(true);

  // Modal to select supplier, enter order quantities, and combine products into single PO per supplier
  async function openReorderPOGeneratorModal(productsToOrder) {
    try {
      let overlay = null;
      const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
      const userRole = (userObj?.role || '').toLowerCase();
      const isSuperAdminModal = (userRole === 'superadmin' || userObj?.username === 'superadmin');

      const compId = getActiveCompId();
      const compIdToUse = compId !== "all" ? parseInt(compId) : (currentCompanies[0]?.id || 1);
      const userCompObj = (window.currentCompanies || currentCompanies || []).find(c => c.id == compIdToUse) || (currentCompanies[0] || { name: 'Main Company' });
      const userCompName = userCompObj.name || 'Main Company';

      function getCompanyHomeState() {
        const selCompId = overlay?.querySelector("#poGenCompanyId")?.value || compIdToUse;
        const comp = (window.currentCompanies || currentCompanies || []).find(c => c.id == selCompId) || (currentCompanies[0] || {});
        return (comp.state || "").trim() || "Same State";
      }

      const initialHomeState = getCompanyHomeState();
      const compParam = (compIdToUse && compIdToUse !== 'all') ? `&company_id=${compIdToUse}` : '';
      const sRes = await fetch(`${API_BASE}/inventory?action=suppliers-list${compParam}`, { headers: authHeaders() });
      const sData = await sRes.json();
      const suppliersList = sData.suppliers || [];
      const compOptionsHtml = await getCompaniesOptionsHtml(compId !== 'all' ? compId : null);

      overlay = document.createElement("div");
      overlay.className = "modal-overlay";
      overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

      const rowsHtml = productsToOrder.map((p, idx) => {
        const defaultQty = Math.max(1, (p.min_stock * 2) - p.current_stock);
        const optionsHtml = `<option value="">-- Mandatory: Select Supplier * --</option>` +
          suppliersList.map(s => `<option value="${s.id}" ${p.supplier_id == s.id ? 'selected' : ''}>${esc(s.legal_name)}</option>`).join("");

        return `
          <tr data-prodid="${p.id}">
            <td style="text-align:center;">
              <input type="checkbox" class="poIncludeCheck" checked style="width:16px;height:16px;">
            </td>
            <td style="font-weight:700;color:var(--text1);">${esc(p.name)} (${esc(p.brand || '')})</td>
            <td>Stock: <span style="color:var(--danger);font-weight:bold;">${p.current_stock}</span> / Min: ${p.min_stock}</td>
            <td>
              <input type="number" min="1" class="form-input poOrderQty" value="${defaultQty}" style="width:90px;padding:4px 8px;font-weight:700;">
            </td>
            <td>
              <input type="number" step="0.01" class="form-input poUnitRate" value="${parseFloat(p.purchase_rate || 0).toFixed(2)}" style="width:100px;padding:4px 8px;">
            </td>
            <td>
              <select class="form-select poSupplierSel" style="min-width:200px;padding:4px 8px;font-weight:600;">
                ${optionsHtml}
              </select>
            </td>
          </tr>
        `;
      }).join("");

      overlay.innerHTML = `
        <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:900px;width:100%;padding:24px;border:1px solid var(--border);max-height:90vh;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
            <div>
              <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">📄 Generate Purchase Orders for Low Stock Items</h3>
              <div style="font-size:12px;color:var(--text3);margin-top:2px;">Select supplier for each item. Products for the same supplier will be automatically combined into a single PO!</div>
            </div>
            <button class="btn btn-sm btn-outline closeGenPOModal">&times;</button>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;background:var(--bg-secondary);padding:12px;border-radius:8px;">
            <div>
              <label class="form-label" style="font-weight:700;color:var(--text1);margin-bottom:4px;display:block;">Purchasing Entity / Company *</label>
              ${isSuperAdminModal ? `
                <select id="poGenCompanyId" class="form-select" style="font-weight:700;padding:8px;">
                  ${compOptionsHtml}
                </select>
              ` : `
                <div style="font-weight:700;padding:8px 12px;background:var(--bg-primary);border:1px solid var(--border);border-radius:6px;color:var(--text1);font-size:13.5px;display:flex;align-items:center;gap:6px;">
                  🏢 ${esc(userCompName)}
                  <input type="hidden" id="poGenCompanyId" value="${compIdToUse}">
                </div>
              `}
            </div>
            <div>
              <label class="form-label" style="font-weight:700;color:var(--text1);margin-bottom:4px;display:block;">Supply State (Supplier Location) *</label>
              <select id="poGenSupplyState" class="form-select" style="font-weight:700;padding:8px;">
                ${typeof generateIndianStateOptionsHtml === 'function' ? generateIndianStateOptionsHtml(initialHomeState, initialHomeState) : `<option value="${esc(initialHomeState)}" selected>${esc(initialHomeState)} (Same State - Intra State)</option>`}
              </select>
            </div>
          </div>

          <div style="margin-bottom:12px;max-height:450px;overflow-y:auto;" class="table-container">
            <table class="data-table" style="width:100%;">
              <thead>
                <tr>
                  <th style="width:40px;text-align:center;">Include</th>
                  <th>Product & Brand</th>
                  <th>Stock Info</th>
                  <th>Order Qty *</th>
                  <th>Unit Rate (₹)</th>
                  <th>Assigned Supplier *</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          <div id="poGenSummaryBox" style="padding:12px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;font-size:13px;">
            <!-- Computed dynamically -->
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;border-top:1px solid var(--border);padding-top:14px;">
            <button type="button" class="btn btn-secondary closeGenPOModal">Cancel</button>
            <button type="button" class="btn btn-primary" id="confirmGeneratePOsBtn">
              🚀 Generate Purchase Order(s) Grouped by Supplier
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);

      function updatePoGenSummary() {
        const rows = overlay.querySelectorAll("tbody tr");
        const selState = (overlay.querySelector("#poGenSupplyState")?.value || "").trim().toLowerCase();
        const activeHomeState = getCompanyHomeState();
        const compStateStr = activeHomeState.trim().toLowerCase();
        const isSameState = (!selState || selState === compStateStr || selState === "same state" || selState.includes("intra"));

        let totalTaxable = 0;
        let totalGst = 0;

        rows.forEach(tr => {
          const isChecked = tr.querySelector(".poIncludeCheck")?.checked;
          if (!isChecked) return;
          const pId = tr.dataset.prodid;
          const qty = parseFloat(tr.querySelector(".poOrderQty")?.value || 0);
          const rate = parseFloat(tr.querySelector(".poUnitRate")?.value || 0);

          const prod = productsToOrder.find(p => p.id == pId) || {};
          const gstRate = parseFloat(prod.gst_rate || 18);

          const lineTaxable = qty * rate;
          const lineTax = (lineTaxable * gstRate) / 100;
          totalTaxable += lineTaxable;
          totalGst += lineTax;
        });

        const grandTotalPO = totalTaxable + totalGst;
        const box = overlay.querySelector("#poGenSummaryBox");
        if (box) {
          if (isSameState) {
            const halfGst = totalGst / 2;
            box.innerHTML = `
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <div>
                  <strong>Taxable Total:</strong> ${formatCurrency(totalTaxable)} &nbsp;|&nbsp;
                  <strong>CGST:</strong> <span style="color:var(--primary-light);font-weight:bold;">${formatCurrency(halfGst)}</span> &nbsp;|&nbsp;
                  <strong>SGST:</strong> <span style="color:var(--primary-light);font-weight:bold;">${formatCurrency(halfGst)}</span>
                </div>
                <div style="font-size:15px;font-weight:800;color:var(--success);">
                  Grand Total PO Amount (Inc. GST): ${formatCurrency(grandTotalPO)}
                </div>
              </div>
            `;
          } else {
            box.innerHTML = `
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <div>
                  <strong>Taxable Total:</strong> ${formatCurrency(totalTaxable)} &nbsp;|&nbsp;
                  <strong>IGST (Other State):</strong> <span style="color:var(--warning);font-weight:bold;">${formatCurrency(totalGst)}</span>
                </div>
                <div style="font-size:15px;font-weight:800;color:var(--success);">
                  Grand Total PO Amount (Inc. GST): ${formatCurrency(grandTotalPO)}
                </div>
              </div>
            `;
          }
        }
      }

      updatePoGenSummary();

      overlay.querySelector("#poGenCompanyId")?.addEventListener("change", () => {
        const curHomeState = getCompanyHomeState();
        const stateSelect = overlay.querySelector("#poGenSupplyState");
        if (stateSelect && typeof generateIndianStateOptionsHtml === 'function') {
          const selVal = stateSelect.value;
          stateSelect.innerHTML = generateIndianStateOptionsHtml(selVal, curHomeState);
        }
        updatePoGenSummary();
      });

      overlay.querySelectorAll(".poIncludeCheck, .poOrderQty, .poUnitRate, .poSupplierSel").forEach(el => {
        el.addEventListener("input", updatePoGenSummary);
        el.addEventListener("change", updatePoGenSummary);
      });
      overlay.querySelector("#poGenSupplyState")?.addEventListener("change", updatePoGenSummary);

      overlay.querySelectorAll(".closeGenPOModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

      overlay.querySelector("#confirmGeneratePOsBtn").addEventListener("click", async () => {
        const btn = overlay.querySelector("#confirmGeneratePOsBtn");
        if (btn && btn.disabled) return;
        const origHtml = btn ? btn.innerHTML : "🚀 Generate Purchase Order(s) Grouped by Supplier";

        const rows = overlay.querySelectorAll("tbody tr");
        const groupedOrdersMap = {};
        let validationError = null;
        const supplyStateVal = overlay.querySelector("#poGenSupplyState")?.value || getCompanyHomeState();

        rows.forEach(tr => {
          const isChecked = tr.querySelector(".poIncludeCheck").checked;
          if (!isChecked) return;

          const pId = tr.dataset.prodid;
          const qty = parseInt(tr.querySelector(".poOrderQty").value || 0);
          const rate = parseFloat(tr.querySelector(".poUnitRate").value || 0);
          const supId = tr.querySelector(".poSupplierSel").value;
          const prodName = tr.querySelector("td:nth-child(2)").textContent.trim();

          if (!supId) {
            validationError = `Mandatory Supplier is required for product '${prodName}'! Please assign a supplier before creating PO.`;
            return;
          }

          if (qty <= 0) {
            validationError = `Valid Order Quantity required for '${prodName}'!`;
            return;
          }

          if (!groupedOrdersMap[supId]) groupedOrdersMap[supId] = { supplier_id: supId, supply_state: supplyStateVal, items: [] };
          groupedOrdersMap[supId].items.push({ product_id: pId, quantity: qty, rate: rate });
        });

        if (validationError) return alert(validationError);

        const ordersList = Object.values(groupedOrdersMap);
        if (ordersList.length === 0) return alert("Please select at least one product to generate PO!");

        if (btn) {
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Generating POs...`;
        }

        try {
          const targetCompId = overlay.querySelector("#poGenCompanyId").value;
          const res = await fetch(`${API_BASE}/inventory?action=auto-create-po`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({ company_id: targetCompId, orders: ordersList })
          });
          const data = await res.json();
          if (data.success) {
            showToast(data.message || "Purchase Orders created!", "success");
            overlay.remove();
            fetchReorderItems();
            fetchPOList();
          } else {
            showToast(data.error || "Failed to create PO", "error");
          }
        } catch (err) {
          showToast("Error creating PO: " + err.message, "error");
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        }
      });

    } catch (err) {
      showToast("Error opening PO wizard: " + err.message, "error");
    }
  }

  fetchReorderItems();
  fetchPOList();
}

// ── SubTab 4: Purchase Orders Master ──
async function loadInventoryPurchaseOrderSubTab() {
  const subContent = document.getElementById("invSubContent");
  const compId = getActiveCompId();

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">Purchase Orders (PO) Master</h3>
        <div style="font-size:12px;color:var(--text3);margin-top:2px;">View, inspect items, delete, or print purchase orders.</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;">
        <input type="text" id="poSearchInp" class="form-input" placeholder="🔍 Search PO number, supplier, entity, status..." style="padding:6px 12px;font-size:12.5px;border-radius:6px;width:280px;">
      </div>
    </div>

    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th data-sort-key="po_number">PO Number</th>
            <th data-sort-key="order_date">Order Date</th>
            <th data-sort-key="company_name">Purchasing Entity</th>
            <th data-sort-key="supplier_name">Supplier</th>
            <th data-sort-key="item_count">Items Count</th>
            <th data-sort-key="total_amount">Total Amount</th>
            <th data-sort-key="status">Status</th>
            <th style="min-width:140px;text-align:center;">Actions</th>
          </tr>
        </thead>
        <tbody id="poTableBody">
          <tr><td colspan="8" style="text-align:center;padding:20px;"><div class="spinner"></div> Fetching purchase orders...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="poInfo"></div>
      <div id="poPagination" class="pagination"></div>
    </div>
  `;

  let sortKey = 'order_date';
  let sortDir = 'desc';
  let poSearchTimer = null;

  const poLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "poTableBody",
    paginationContainer: "poPagination",
    infoContainer: "poInfo",
    emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);">No purchase orders found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const searchTerm = (document.getElementById("poSearchInp")?.value || "").trim();
      const url = `${API_BASE}/inventory?action=po-list&company_id=${compId}&page=${page}&limit=${limit}&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(sortKey)}&sort_dir=${encodeURIComponent(sortDir)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch purchase orders");
      return {
        items: data.purchase_orders || [],
        total: data.pagination ? data.pagination.total : (data.purchase_orders || []).length
      };
    },
    renderRow: (po) => `
      <tr>
        <td><span class="badge badge-purple">${esc(po.po_number)}</span></td>
        <td>${formatDate(po.order_date)}</td>
        <td style="font-weight:600;">${esc(po.company_name || 'All Companies')}</td>
        <td style="font-weight:700;color:var(--text1);">${esc(po.supplier_name || 'Unassigned Supplier')}</td>
        <td style="font-weight:600;">${po.item_count || 1} Items</td>
        <td style="font-weight:700;color:var(--success);">${formatCurrency(po.total_amount)}</td>
        <td><span class="badge badge-warning">${esc(po.status ? po.status.toUpperCase() : 'CREATED')}</span></td>
        <td style="text-align:center;">
          <div style="display:inline-flex;gap:4px;justify-content:center;">
            <button class="btn btn-xs btn-info viewPoBtn" data-id="${po.id}">👁️ View</button>
            <button class="btn btn-xs btn-outline editPoBtn" data-id="${po.id}">✏️ Edit</button>
            <button class="btn btn-xs btn-primary printPoBtn" data-id="${po.id}">🖨️ Print</button>
            <button class="btn btn-xs btn-danger deletePoBtn" data-id="${po.id}">🗑️ Delete</button>
          </div>
        </td>
      </tr>
    `,
    onRender: (pageItems) => {
      const tbody = document.getElementById("poTableBody");
      if (!tbody) return;

      tbody.querySelectorAll(".viewPoBtn").forEach(btn => {
        btn.addEventListener("click", () => openPODetailsModal(btn.dataset.id));
      });

      tbody.querySelectorAll(".printPoBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          try {
            const res = await fetch(`${API_BASE}/inventory?action=po-details&id=${btn.dataset.id}`, { headers: authHeaders() });
            const data = await res.json();
            if (data.success) printPurchaseOrder(data.po, data.items);
            else showToast("Failed to fetch PO details for printing", "error");
          } catch (e) { showToast("Print error: " + e.message, "error"); }
        });
      });

      tbody.querySelectorAll(".editPoBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const po = (pageItems || []).find(x => x.id == btn.dataset.id);
          if (po) openEditPOModal(po, () => fetchPOList(false));
        });
      });

      tbody.querySelectorAll(".deletePoBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const po = (pageItems || []).find(x => x.id == btn.dataset.id);
          const poNo = po?.po_number || btn.dataset.id;
          const confirmed = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Purchase Order #${poNo}?`,
                subtitle: "Confirm permanent Purchase Order removal.",
                itemLabel: `Purchase Order #${poNo}`,
                warnings: [
                  { lead: "Cannot be undone:", text: "Permanently deletes this Purchase Order record from the database." },
                  { lead: "Re-order enabled:", text: "Linked items will be unlocked for creating a new Purchase Order." }
                ],
                confirmText: "🗑️ OK, Delete PO"
              })
            : confirm(`Are you sure you want to delete Purchase Order #${poNo}?`);
          if (!confirmed) return;
          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;
          try {
            const r = await fetch(`${API_BASE}/inventory?action=po-delete&id=${btn.dataset.id}`, {
              method: "POST",
              headers: authHeaders()
            });
            const d = await r.json();
            if (d.success) {
              showToast(d.message || "PO deleted successfully!", "success");
              fetchPOList(false);
            } else {
              showToast(d.error || "Failed to delete PO", "error");
              btn.disabled = false;
              btn.innerHTML = origHtml;
            }
          } catch (err) {
            showToast("Delete PO error: " + err.message, "error");
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        });
      });
    }
  });

  async function fetchPOList(resetPage = true) {
    try {
      await poLoader.reload(resetPage ? 1 : poLoader.getCurrentPage());
    } catch (err) {
      showToast("PO fetch error: " + err.message, "error");
    }
  }

  window.attachTableSorting(document.querySelector("#invSubContent table"), (key, dir) => {
    sortKey = key;
    sortDir = dir;
    fetchPOList(true);
  });

  on("poSearchInp", "input", () => {
    clearTimeout(poSearchTimer);
    poSearchTimer = setTimeout(() => fetchPOList(true), 300);
  });

  fetchPOList(true);
}

// ── Shared Purchase Order Modals & Utilities ──
async function openEditPOModal(po, onSuccess) {
  try {
    const poCompId = po.company_id || getActiveCompId();
    const compParam = (poCompId && poCompId !== 'all') ? `&company_id=${poCompId}` : '';
    const sRes = await fetch(`${API_BASE}/inventory?action=suppliers-list${compParam}`, { headers: authHeaders() });
    const sData = await sRes.json();
    const suppliersList = sData.suppliers || [];
    const compOptionsHtml = await getCompaniesOptionsHtml(po.company_id);

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    const optionsHtml = `<option value="">-- Select Supplier --</option>` +
      suppliersList.map(s => `<option value="${s.id}" ${po.supplier_id == s.id ? 'selected' : ''}>${esc(s.legal_name)}</option>`).join("");

    const expDateVal = po.expected_date ? po.expected_date.split('T')[0] : '';

    overlay.innerHTML = `
      <div class="modal-box" style="max-width:500px;width:100%;background:var(--bg-primary);border-radius:12px;padding:24px;border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">✏️ Edit Purchase Order #${esc(po.po_number)}</h3>
          <button class="btn btn-sm btn-outline closeEditPoModal">&times;</button>
        </div>

        <form id="editPoForm">
          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Purchasing Entity / Company *</label>
            <select id="editPoCompanyId" class="form-select">${compOptionsHtml}</select>
          </div>

          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Assigned Supplier *</label>
            <select id="editPoSupplierId" class="form-select">${optionsHtml}</select>
          </div>

          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">PO Status</label>
            <select id="editPoStatus" class="form-select">
              <option value="created" ${po.status === 'created' ? 'selected' : ''}>CREATED</option>
              <option value="sent" ${po.status === 'sent' ? 'selected' : ''}>SENT TO SUPPLIER</option>
              <option value="partially_received" ${po.status === 'partially_received' ? 'selected' : ''}>PARTIALLY RECEIVED</option>
              <option value="received" ${po.status === 'received' ? 'selected' : ''}>RECEIVED / COMPLETED</option>
              <option value="cancelled" ${po.status === 'cancelled' ? 'selected' : ''}>CANCELLED</option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Total PO Amount (₹)</label>
            <input type="number" step="0.01" id="editPoTotalAmount" class="form-input" value="${po.total_amount || 0}">
          </div>

          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">Expected Delivery Date</label>
            <input type="date" id="editPoExpDate" class="form-input" value="${expDateVal}">
          </div>

          <div class="form-group" style="margin-bottom:16px;">
            <label class="form-label">Remarks / Notes</label>
            <input type="text" id="editPoNotes" class="form-input" value="${esc(po.notes || '')}">
          </div>

          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-secondary closeEditPoModal">Cancel</button>
            <button type="submit" class="btn btn-primary">💾 Update Purchase Order</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closeEditPoModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#editPoForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector("button[type='submit']");
      if (submitBtn && submitBtn.disabled) return;
      const origHtml = submitBtn ? submitBtn.innerHTML : "💾 Update Purchase Order";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Updating...`;
      }

      const payload = {
        id: po.id,
        company_id: overlay.querySelector("#editPoCompanyId").value,
        supplier_id: overlay.querySelector("#editPoSupplierId").value || null,
        status: overlay.querySelector("#editPoStatus").value,
        total_amount: overlay.querySelector("#editPoTotalAmount").value,
        expected_date: overlay.querySelector("#editPoExpDate").value || null,
        notes: overlay.querySelector("#editPoNotes").value.trim()
      };

      try {
        const res = await fetch(`${API_BASE}/inventory?action=po-update`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || "PO updated!", "success");
          overlay.remove();
          if (onSuccess) onSuccess();
        } else showToast(data.error || "Failed to update PO", "error");
      } catch (err) {
        showToast("Error updating PO: " + err.message, "error");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = origHtml;
        }
      }
    });

  } catch (err) {
    showToast("Error opening edit PO modal: " + err.message, "error");
  }
}

async function openPODetailsModal(poId) {
  try {
    const res = await fetch(`${API_BASE}/inventory?action=po-details&id=${poId}`, { headers: authHeaders() });
    const data = await res.json();
    if (!data.success) return showToast("Failed to fetch PO details", "error");

    const po = data.po;
    const items = data.items || [];

    let totalTaxable = 0;
    let totalGst = 0;

    (items || []).forEach(i => {
      const qty = parseInt(i.quantity || 1, 10);
      const rateExcl = parseFloat(i.rate || 0);
      totalTaxable += (qty * rateExcl);
    });

    const poTotal = parseFloat(po.total_amount || 0);
    const impliedGstTotal = poTotal > totalTaxable ? (poTotal - totalTaxable) : 0;
    const impliedGstRate = totalTaxable > 0 ? ((impliedGstTotal / totalTaxable) * 100) : 0;

    const itemsRowsHtml = items.map((i, idx) => {
      const qty = parseInt(i.quantity || 1, 10);
      const rateExcl = parseFloat(i.rate || 0);
      const taxable = qty * rateExcl;

      let gstRate = parseFloat(i.gst_rate || 0);
      if (gstRate <= 0 && impliedGstRate > 0) {
        gstRate = Math.round(impliedGstRate * 100) / 100;
      }
      const gstAmt = (taxable * gstRate) / 100;
      const totalIncl = taxable + gstAmt;

      totalGst += gstAmt;

      return `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="font-weight:700;color:var(--text1);">${esc(i.product_name || 'Product')}</td>
          <td class="col-brand-model" title="${esc((i.brand || '—') + ' / ' + (i.model || '—'))}">
            <div style="font-weight:700;color:var(--text1);font-size:12px;">${esc(i.brand || '—')}</div>
            ${i.model ? `<div class="col-brand-model-wrap" style="font-size:11.5px;color:var(--text3);margin-top:2px;">${esc(i.model)}</div>` : ''}
          </td>
          <td style="font-weight:700;text-align:center;">${qty} NOS</td>
          <td style="text-align:right;">${formatCurrency(rateExcl)}</td>
          <td style="text-align:center;font-weight:600;">${gstRate}%</td>
          <td style="text-align:right;">${formatCurrency(gstAmt)}</td>
          <td style="font-weight:700;color:var(--success);text-align:right;">${formatCurrency(totalIncl)}</td>
        </tr>
      `;
    }).join("");

    const grandTotal = poTotal > 0 ? poTotal : (totalTaxable + totalGst);

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";

    overlay.innerHTML = `
      <div class="modal-content" style="background:var(--bg-primary);border-radius:12px;max-width:850px;width:100%;padding:24px;border:1px solid var(--border);max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">📄 Purchase Order Details — ${esc(po.po_number)}</h3>
          <button class="btn btn-sm btn-outline closePoDetailModal">&times;</button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;background:var(--bg-secondary);padding:12px;border-radius:8px;margin-bottom:16px;font-size:13px;">
          <div><strong>Supplier:</strong> ${esc(po.supplier_name || 'Unassigned')}</div>
          <div><strong>Order Date:</strong> ${formatDate(po.order_date)}</div>
          <div><strong>Phone:</strong> ${esc(po.supplier_phone || '—')}</div>
          <div><strong>Total Amount:</strong> <span style="color:var(--success);font-weight:bold;">${formatCurrency(grandTotal)}</span></div>
        </div>
        ${window.renderSuperadminAuditStrip ? window.renderSuperadminAuditStrip(po, "PO Audit Record") : ''}

        <div class="table-container" style="max-height:300px;overflow-y:auto;margin-bottom:16px;">
          <table class="data-table" style="width:100%;">
            <thead>
              <tr>
                <th style="width:30px;text-align:center;">#</th>
                <th class="col-prod-name">Product Name</th>
                <th class="col-brand-model">Brand / Model</th>
                <th style="text-align:center;">Order Qty</th>
                <th style="text-align:right;">Rate Excl Tax (₹)</th>
                <th style="text-align:center;">GST %</th>
                <th style="text-align:right;">GST Amt (₹)</th>
                <th style="text-align:right;">Total Incl Tax (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRowsHtml}
            </tbody>
          </table>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:16px;">
          <div style="flex:1;">
            <button type="button" class="btn btn-primary" id="printFromPoDetailBtn">🖨️ Print Purchase Order</button>
          </div>
          <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:12px 16px;width:300px;font-size:13px;line-height:1.6;">
            <div style="display:flex;justify-content:space-between;color:var(--text2);">
              <span>Subtotal (Excl Tax):</span>
              <span style="font-weight:600;color:var(--text1);">${formatCurrency(totalTaxable)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;color:var(--text2);margin-top:4px;">
              <span>GST Total:</span>
              <span style="font-weight:700;color:var(--primary, #4338ca);">${formatCurrency(totalGst)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;color:var(--success);margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);">
              <span>Total PO Value:</span>
              <span>${formatCurrency(grandTotal)}</span>
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="btn btn-secondary closePoDetailModal">Close</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelectorAll(".closePoDetailModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

    overlay.querySelector("#printFromPoDetailBtn").addEventListener("click", () => {
      printPurchaseOrder(po, items);
    });

  } catch (err) {
    showToast("Error displaying PO details: " + err.message, "error");
  }
}

function printPurchaseOrder(po, items) {
  const printWin = window.open("", "_blank", "width=900,height=1000");
  if (!printWin) return alert("Please allow popups to print Purchase Order.");

  const compName = po.company_name || (typeof currentCompanies !== 'undefined' && currentCompanies[0]?.name ? currentCompanies[0].name : "BUSINESS ERP ENTERPRISES");
  const compAddr = po.company_address || "Main Road, Commercial Complex";
  const compPhone = po.company_phone || "+91 9848012345";
  const compEmail = po.company_email || "purchases@company.com";
  const compGstin = po.company_gstin || "37AAAAA0000A1Z5";

  let totalTaxable = 0;
  let totalGst = 0;

  (items || []).forEach(i => {
    const qty = parseInt(i.quantity || 1, 10);
    const rateExcl = parseFloat(i.rate || 0);
    totalTaxable += (qty * rateExcl);
  });

  const poTotal = parseFloat(po.total_amount || 0);
  const impliedGstTotal = poTotal > totalTaxable ? (poTotal - totalTaxable) : 0;
  const impliedGstRate = totalTaxable > 0 ? ((impliedGstTotal / totalTaxable) * 100) : 0;

  const itemRowsHtml = (items || []).map((i, idx) => {
    const qty = parseInt(i.quantity || 1, 10);
    const rateExcl = parseFloat(i.rate || 0);
    const taxable = qty * rateExcl;

    let gstRate = parseFloat(i.gst_rate || 0);
    if (gstRate <= 0 && impliedGstRate > 0) {
      gstRate = Math.round(impliedGstRate * 100) / 100;
    }
    const gstAmt = (taxable * gstRate) / 100;
    const totalIncl = taxable + gstAmt;

    totalGst += gstAmt;

    return `
      <tr>
        <td style="text-align:center;padding:8px;border:1px solid #cbd5e1;">${idx + 1}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;font-weight:bold;">${esc(i.product_name || 'Product')}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${esc(i.sku || '—')}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${esc(i.brand || '—')} / ${esc(i.model || '—')}</td>
        <td style="text-align:center;padding:8px;border:1px solid #cbd5e1;font-weight:bold;">${qty} NOS</td>
        <td style="text-align:right;padding:8px;border:1px solid #cbd5e1;">₹${rateExcl.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
        <td style="text-align:center;padding:8px;border:1px solid #cbd5e1;font-weight:600;">${gstRate}%</td>
        <td style="text-align:right;padding:8px;border:1px solid #cbd5e1;">₹${gstAmt.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
        <td style="text-align:right;padding:8px;border:1px solid #cbd5e1;font-weight:bold;">₹${totalIncl.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
      </tr>
    `;
  }).join("");

  const grandTotal = poTotal > 0 ? poTotal : (totalTaxable + totalGst);

  const htmlDoc = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Purchase Order - ${esc(po.po_number)}</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 24px; color: #0f172a; font-size: 13px; line-height: 1.4; }
        .header-box { border-bottom: 2px solid #1e293b; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; }
        .company-title { font-size: 22px; font-weight: 800; color: #0f172a; text-transform: uppercase; margin: 0 0 4px 0; }
        .po-title-badge { font-size: 24px; font-weight: 800; color: #4338ca; text-transform: uppercase; text-align: right; margin: 0; }
        .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
        .info-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; }
        .info-card h4 { margin: 0 0 6px 0; font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 700; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; margin-bottom: 16px; }
        th { background: #f1f5f9; padding: 8px; font-size: 11px; text-transform: uppercase; border: 1px solid #cbd5e1; font-weight: 700; color: #334155; }
        .summary-card { width: 340px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; font-size: 13px; line-height: 1.6; margin-left: auto; margin-top: 12px; margin-bottom: 16px; }
        .signatures { display: flex; justify-content: space-between; margin-top: 60px; padding-top: 20px; border-top: 1px dashed #cbd5e1; }
        .sig-box { text-align: center; width: 220px; }
        .sig-line { border-top: 1px solid #334155; margin-top: 40px; padding-top: 4px; font-weight: bold; font-size: 12px; }
        @media print {
          .no-print { display: none !important; }
          body { padding: 0; }
          @page { size: A4 portrait; margin: 12mm; }
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom:16px;text-align:right;">
        <button onclick="window.print()" style="background:#4338ca;color:#fff;border:none;padding:10px 24px;border-radius:6px;font-weight:bold;font-size:14px;cursor:pointer;box-shadow:0 2px 4px rgba(0,0,0,0.1);">
          🖨️ Print Purchase Order
        </button>
      </div>

      <div class="header-box">
        <div>
          ${window.renderPrintCompanyBlock({ company_id: po.company_id, company_name: compName }, `
            <h1 class="company-title">${esc(compName)}</h1>
            <div>${esc(compAddr)}</div>
            <div>Phone: ${esc(compPhone)} | Email: ${esc(compEmail)}</div>
            <div><strong>GSTIN:</strong> ${esc(compGstin)}</div>
          `, { size: 54, alignItems: 'flex-start' })}
        </div>
        <div style="text-align:right;">
          <h2 class="po-title-badge">PURCHASE ORDER</h2>
          <div style="font-weight:bold;font-size:14px;color:#334155;">PO #: ${esc(po.po_number)}</div>
          <div>Date: ${formatDate(po.order_date)}</div>
          <div>Status: <strong>${esc((po.status || 'CREATED').toUpperCase())}</strong></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="info-card">
          <h4>dealer / SUPPLIER DETAILS</h4>
          <div style="font-size:14px;font-weight:bold;color:#0f172a;">${esc(po.supplier_name || 'Supplier')}</div>
          ${po.supplier_trade_name ? `<div>Trade Name: ${esc(po.supplier_trade_name)}</div>` : ''}
          <div>GSTIN: <strong>${esc(po.supplier_gstin || 'N/A')}</strong></div>
          <div>Phone: ${esc(po.supplier_phone || '—')}</div>
          <div>Address: ${esc(po.supplier_address || '—')}</div>
          <div>Contact Person: ${esc(po.supplier_contact || '—')}</div>
        </div>
        <div class="info-card">
          <h4>DELIVERY & ORDER CONTEXT</h4>
          <div>Purchasing Entity: <strong>${esc(compName)}</strong></div>
          <div>Expected Delivery Date: <strong>${po.expected_date ? formatDate(po.expected_date) : 'ASAP'}</strong></div>
          <div>Payment / Credit Terms: Immediate / Standard</div>
          <div>Notes / Remarks: ${esc(po.notes || 'Official Purchase Order')}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:30px;">#</th>
            <th style="text-align:left;">Item Name</th>
            <th style="text-align:left;">SKU</th>
            <th style="text-align:left;">Brand / Model</th>
            <th style="text-align:center;">Order Qty</th>
            <th style="text-align:right;">Unit Rate Excl Tax (₹)</th>
            <th style="text-align:center;">GST %</th>
            <th style="text-align:right;">GST Amt (₹)</th>
            <th style="text-align:right;">Total Incl Tax (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${itemRowsHtml}
        </tbody>
      </table>

      <div class="summary-card">
        <div style="display:flex;justify-content:space-between;color:#475569;margin-bottom:6px;">
          <span>Subtotal (Taxable Amount):</span>
          <span style="font-weight:600;color:#0f172a;">₹${totalTaxable.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
        </div>
        <div style="display:flex;justify-content:space-between;color:#475569;margin-bottom:6px;">
          <span>GST Total:</span>
          <span style="font-weight:700;color:#4338ca;">₹${totalGst.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:800;color:#15803d;padding-top:10px;border-top:2px solid #cbd5e1;margin-top:6px;">
          <span>Total Purchase Order Value:</span>
          <span>₹${grandTotal.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
        </div>
      </div>

      <div style="margin-top:20px;font-size:11px;color:#64748b;">
        <strong>Terms & Conditions:</strong><br>
        1. Goods must be delivered as per agreed specifications and lead times.<br>
        2. Original Tax Invoice and delivery challan must accompany the consignment.<br>
        3. Subject to quality inspection and approval upon physical receipt.
      </div>

      <div class="signatures">
        <div class="sig-box">
          <div class="sig-line">Supplier Acceptance Signature</div>
        </div>
        <div class="sig-box">
          <div class="sig-line">For ${esc(compName)}<br>(Authorized Signatory)</div>
        </div>
      </div>
    </body>
    </html>
  `;

  printWin.document.write(htmlDoc);
  printWin.document.close();
}

// ── SubTab 5: Stock Receipt & Purchase Entry ──
async function loadStockReceiptSubTab() {
  const subContent = document.getElementById("invSubContent");
  const compId = getActiveCompId();

  const compIdToUse = compId !== "all" ? parseInt(compId) : (currentCompanies[0]?.id || 1);
  const activeComp = (window.currentCompanies || currentCompanies || []).find(c => c.id == compIdToUse) || (currentCompanies[0] || {});
  const homeState = (activeComp.state || "").trim() || "Same State";

  subContent.innerHTML = `
    <!-- TOP TOOLBAR: MULTI-PURCHASE & BULK EXCEL IMPORT -->
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;background:var(--bg-card, #f8fafc);padding:14px 18px;border-radius:10px;border:1px solid var(--border);">
      <div>
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">📥 Stock Receipts & Purchase Entry Master</h3>
        <div style="font-size:12px;color:var(--text3);margin-top:2px;">Record single or multi-item purchase entries, attach supplier invoices, and import bulk purchase Excel/CSVs.</div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-secondary btn-sm" id="dlPurchaseTemplateBtn">📄 Download Template CSV</button>
        <button class="btn btn-secondary btn-sm" id="importPurchaseExcelBtn">📥 Import Excel / CSV</button>
        <button class="btn btn-primary btn-sm" id="openMultiPurchaseBtn">📝 + Multi-Product Purchase Entry</button>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:350px minmax(0, 1fr);gap:20px;align-items:start;">
      <!-- LEFT: STOCK RECEIPT FORM -->
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="font-size:15px;font-weight:600;color:var(--text1);margin:0;">⚡ Fast Single-Item Entry</h3>
        </div>

        <div class="card" style="background:var(--bg-primary);border:1px solid var(--border);">
          <form id="stockReceiptForm">
            <div class="form-group">
              <label class="form-label">Select Product (Search SKU / Name / Brand / Model) *</label>
              <select id="srProdId" class="form-select" style="display:none;"></select>
              <button type="button" id="srProdPickerBtn" class="form-input" style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;text-align:left;cursor:pointer;background:var(--bg-primary);min-height:38px;">
                <span style="color:var(--text3);font-size:12.5px;">🔍 Search SKU, Product Name, Model, Brand...</span>
                <span style="font-size:11px;color:var(--text3);flex-shrink:0;">▼</span>
              </button>
            </div>

            <div class="form-group">
              <label class="form-label">Model Name / Number</label>
              <input type="text" id="srModel" class="form-input" placeholder="e.g. 5 Feet / Regular / Turbo">
            </div>

            <div class="form-group">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <label class="form-label" style="margin:0;">Select Supplier / dealer *</label>
                <button type="button" class="btn btn-sm btn-outline" id="quickAddSupInReceiptBtn">+ Quick Add Supplier</button>
              </div>
              <select id="srSupplierId" class="form-select" required></select>
            </div>

            <div class="form-group">
              <label class="form-label">Supply State (Supplier Location) *</label>
              <select id="srSupplyState" class="form-select">
                ${typeof generateIndianStateOptionsHtml === 'function' ? generateIndianStateOptionsHtml(homeState, homeState) : `<option value="${esc(homeState)}" selected>${esc(homeState)} (Same State - Intra State)</option>`}
              </select>
            </div>

            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
              <div class="form-group">
                <label class="form-label">Quantity Received (+) *</label>
                <input type="number" id="srQty" class="form-input" required placeholder="50" min="1">
              </div>

              <div class="form-group">
                <label class="form-label">Purchase Rate / Unit (₹)</label>
                <input type="number" step="0.01" id="srPurRate" class="form-input" placeholder="e.g. 450">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Supplier Discount (Optional)</label>
              <div style="display:flex;gap:6px;align-items:center;">
                <input type="number" step="0.01" min="0" id="srDiscVal" class="form-input" placeholder="0.00" style="flex:1;">
                <select id="srDiscMode" class="form-select" style="width:66px;font-weight:700;">
                  <option value="flat">₹</option>
                  <option value="percent">%</option>
                </select>
              </div>
            </div>

            <div id="srGstPreviewBox" style="font-size:12px;padding:8px 10px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:6px;margin:6px 0;display:none;"></div>

            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
              <div class="form-group">
                <label class="form-label">Supplier Bill / Inv #</label>
                <input type="text" id="srBillNo" class="form-input" placeholder="INV-2026-9921">
              </div>

              <div class="form-group">
                <label class="form-label">Supplier Billed Amount (₹)</label>
                <input type="number" step="0.01" id="srBilledAmt" class="form-input" placeholder="Total bill amount">
              </div>
            </div>

            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
              <div class="form-group">
                <label class="form-label">Paid Amount (₹)</label>
                <input type="number" step="0.01" id="srPaidAmt" class="form-input" placeholder="0.00">
              </div>

              <div class="form-group">
                <label class="form-label">Interest Rate (%)</label>
                <input type="number" step="0.01" id="srInterestRate" class="form-input" placeholder="0.00">
              </div>
            </div>

            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
              <div class="form-group">
                <label class="form-label">Interest Frequency</label>
                <select id="srInterestFreq" class="form-select">
                  <option value="monthly">Monthly</option>
                  <option value="daily">Daily</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>

              <div class="form-group">
                <label class="form-label">Payment Due Date</label>
                <input type="date" id="srDueDate" class="form-input">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Attach Supplier Bill / Invoice File</label>
              <input type="file" id="srBillFile" class="form-input" accept="image/*,.pdf">
              <div id="srBillDocPreview" style="font-size:11px;color:var(--text3);margin-top:2px;"></div>
            </div>

            <div class="form-group">
              <label class="form-label">Stock Receipt Notes / Remarks</label>
              <input type="text" id="srNotes" class="form-input" placeholder="Fresh delivery lorry challan #1029">
            </div>

            <button type="submit" class="btn btn-primary" style="width:100%;margin-top:12px;">
              💾 Record Purchase & Increment Stock
            </button>
          </form>
        </div>
      </div>

      <!-- RIGHT: RECENT STOCK RECEIPTS & PURCHASES LOG -->
      <div style="min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:10px;">
          <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">📜 Stock Receipts & Purchase Entry Log</h3>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input type="text" id="receiptSearchInp" class="form-input" placeholder="🔍 Search Date, Bill No, Supplier, Product..." style="padding:4px 10px;font-size:12px;border-radius:6px;width:240px;">
            <button class="btn btn-secondary btn-sm" id="exportReceiptsBtn" title="Export purchase receipts & sub-items based on current search & company filter" style="display:inline-flex;align-items:center;gap:5px;font-weight:600;padding:4px 10px;font-size:12px;">
              📊 Export Excel / CSV
            </button>
          </div>
        </div>
        <div class="table-container" style="max-height:550px;overflow:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:36px;text-align:center;"></th>
                <th data-sort-key="purchase_date">Date</th>
                <th data-sort-key="purchase_invoice_no">Bill</th>
                <th data-sort-key="supplier_name">Supplier</th>
                <th>Items Summary</th>
                <th data-sort-key="grand_total">Billed Amount</th>
                <th>Bill Doc</th>
                <th style="min-width:130px;text-align:center;">Actions</th>
              </tr>
            </thead>
            <tbody id="receiptsLogTableBody">
              <tr><td colspan="8" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading purchase log...</td></tr>
            </tbody>
          </table>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px;flex-wrap:wrap;gap:8px;">
          <div id="receiptInfo"></div>
          <div id="receiptPagination" class="pagination"></div>
        </div>
      </div>
    </div>
  `;

  let currentReceiptsList = [];
  let loadedSuppliersList = [];
  let uploadedBillDocBase64 = null;
  let sortKey = 'purchase_date';
  let sortDir = 'desc';

  const billFileInp = document.getElementById("srBillFile");
  if (billFileInp) {
    billFileInp.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const prepared = await window.prepareSafeUploadDocument(file, {
          mode: "doc_or_image",
          maxDim: 1600,
          quality: 0.84
        });
        uploadedBillDocBase64 = prepared.dataUrl;
        document.getElementById("srBillDocPreview").textContent = `Attached: ${file.name} (${Math.round(prepared.bytes/1024)} KB optimized)`;
      } catch (err) {
        e.target.value = "";
        showToast(err.message || "Blocked unsafe supplier bill file", "error");
      }
    });
  }

  let loadedProductsList = [];

  function updateSrProdPickerDisplay(p) {
    const btn = document.getElementById("srProdPickerBtn");
    if (!btn) return;
    btn.innerHTML = renderSelectedPurchaseProductTriggerHtml(p, "🔍 Search SKU, Product Name, Model, Brand...");
  }

  function updateSrGstCalculation() {
    const pId = document.getElementById("srProdId")?.value;
    const qty = parseFloat(document.getElementById("srQty")?.value || 0);
    const rate = parseFloat(document.getElementById("srPurRate")?.value || 0);
    const discVal = parseFloat(document.getElementById("srDiscVal")?.value || 0) || 0;
    const discMode = document.getElementById("srDiscMode")?.value || "flat";
    const selectedState = (document.getElementById("srSupplyState")?.value || "").trim().toLowerCase();
    const activeCompState = (homeState).trim().toLowerCase();
    const box = document.getElementById("srGstPreviewBox");

    if (!box) return;

    if (!pId || qty <= 0 || rate <= 0) {
      box.style.display = "none";
      return;
    }

    const prod = loadedProductsList.find(p => p.id == pId) || {};
    const gstRate = parseFloat(prod.gst_rate || 18);
    const lineBase = qty * rate;
    const discAmt = computePurchaseRowDiscountRupees(qty, rate, discMode, discVal);
    const taxable = Math.max(0, Math.round((lineBase - discAmt) * 100) / 100);
    const totalGst = Math.round((taxable * gstRate) / 100 * 100) / 100;
    const isSameState = (!selectedState || selectedState === activeCompState || selectedState === "same state" || selectedState.includes("intra"));

    const discHtml = discAmt > 0
      ? `<div>Supplier Discount${discMode === 'percent' ? ` (${discVal}%)` : ''}: <b style="color:var(--warning);">-₹${discAmt.toFixed(2)}</b></div>`
      : '';

    if (isSameState) {
      const halfGst = totalGst / 2;
      const halfRate = gstRate / 2;
      box.innerHTML = `
        <div style="font-weight:700;color:var(--text1);margin-bottom:2px;">GST Breakdown (Same State - Intra State):</div>
        ${discHtml}
        <div>Taxable Value: <b>₹${taxable.toFixed(2)}</b></div>
        <div>CGST (${halfRate}%): <b style="color:var(--primary-light);">₹${halfGst.toFixed(2)}</b> &nbsp;|&nbsp; SGST (${halfRate}%): <b style="color:var(--primary-light);">₹${halfGst.toFixed(2)}</b></div>
        <div style="font-weight:700;color:var(--success);margin-top:2px;">Total Billed: ₹${(taxable + totalGst).toFixed(2)}</div>
      `;
    } else {
      box.innerHTML = `
        <div style="font-weight:700;color:var(--text1);margin-bottom:2px;">GST Breakdown (Other State - Inter State):</div>
        ${discHtml}
        <div>Taxable Value: <b>₹${taxable.toFixed(2)}</b></div>
        <div>IGST (${gstRate}%): <b style="color:var(--warning);">₹${totalGst.toFixed(2)}</b></div>
        <div style="font-weight:700;color:var(--success);margin-top:2px;">Total Billed: ₹${(taxable + totalGst).toFixed(2)}</div>
      `;
    }
    box.style.display = "block";

    const billedInp = document.getElementById("srBilledAmt");
    if (billedInp && (!billedInp.value || billedInp.dataset.autoupdated === "true")) {
      billedInp.value = (taxable + totalGst).toFixed(2);
      billedInp.dataset.autoupdated = "true";
    }
  }

  // Populate Products & Suppliers dropdowns
  async function loadDropdowns() {
    try {
      const pRes = await fetch(`${API_BASE}/inventory?action=products&company_id=${compId}`, { headers: authHeaders() });
      const pData = await pRes.json();
      const srProdId = document.getElementById("srProdId");
      if (srProdId && pData.success && pData.products) {
        loadedProductsList = pData.products;
        const prevVal = srProdId.value;
        srProdId.innerHTML = `<option value="">-- Select Product * --</option>` +
          pData.products.map(p => {
            const skuStr = (p.display_sku || p.sku) ? `[${p.display_sku || p.sku}] ` : '';
            const modelStr = p.model ? ` [${p.model}]` : '';
            const brandStr = p.brand ? ` (${p.brand})` : '';
            return `<option value="${p.id}" data-model="${esc(p.model || '')}">${esc(skuStr)}${esc(p.name)}${esc(modelStr)}${esc(brandStr)} - Stock: ${p.current_stock}</option>`;
          }).join("");
        if (prevVal) srProdId.value = prevVal;
        updateSrProdPickerDisplay(loadedProductsList.find(p => String(p.id) === String(srProdId.value)) || null);
        updateSrGstCalculation();
      }

      const compParam = (compId && compId !== 'all') ? `&company_id=${compId}` : (compId === 'all' ? `&company_id=all` : '');
      const sRes = await fetch(`${API_BASE}/inventory?action=suppliers-list${compParam}`, { headers: authHeaders() });
      const sData = await sRes.json();
      const srSupplierId = document.getElementById("srSupplierId");
      if (srSupplierId && sData.success && sData.suppliers) {
        loadedSuppliersList = sData.suppliers;
        srSupplierId.innerHTML = `<option value="">-- Select Supplier / dealer * --</option>` +
          sData.suppliers.map(s => `<option value="${s.id}">${esc(s.legal_name)} ${s.trade_name ? `(${esc(s.trade_name)})` : ''}</option>`).join("");
      }
    } catch (e) {}
  }

  on("srProdPickerBtn", "click", () => {
    const pickerBtn = document.getElementById("srProdPickerBtn");
    if (!pickerBtn) return;
    openPurchaseProductFloatingPicker({
      anchorEl: pickerBtn,
      products: loadedProductsList,
      selectedProductId: document.getElementById("srProdId")?.value || null,
      allowMultiAdd: false,
      onSelectSingle: (prod) => {
        const srProdId = document.getElementById("srProdId");
        if (srProdId && prod) {
          srProdId.value = prod.id;
          updateSrProdPickerDisplay(prod);
          const srPurInp = document.getElementById("srPurRate");
          if (srPurInp && (!srPurInp.value || parseFloat(srPurInp.value) === 0) && parseFloat(prod.purchase_rate || 0) > 0) {
            srPurInp.value = parseFloat(prod.purchase_rate);
          }
          srProdId.dispatchEvent(new Event("change"));
        }
      }
    });
  });

  on("srProdId", "change", () => {
    const pId = document.getElementById("srProdId")?.value;
    const prod = (loadedProductsList || []).find(p => p.id == pId);
    const mInp = document.getElementById("srModel");
    if (mInp) {
      mInp.value = (prod && prod.model) ? prod.model : "";
    }
    updateSrProdPickerDisplay(prod || null);
  });

  on("srSupplierId", "change", () => {
    const sId = document.getElementById("srSupplierId")?.value;
    if (sId && loadedSuppliersList) {
      const found = loadedSuppliersList.find(s => s.id == sId);
      if (found && found.supply_state) {
        const stSel = document.getElementById("srSupplyState");
        if (stSel) {
          stSel.value = found.supply_state;
          updateSrGstCalculation();
        }
      }
    }
  });

  ["srProdId", "srQty", "srPurRate", "srDiscVal", "srDiscMode", "srSupplyState"].forEach(id => {
    on(id, "input", updateSrGstCalculation);
    on(id, "change", updateSrGstCalculation);
  });
  on("srBilledAmt", "input", () => {
    const billedInp = document.getElementById("srBilledAmt");
    if (billedInp) billedInp.dataset.autoupdated = "false";
  });

  const expandedBillIds = new Set();
  let receiptSearchTimer = null;

  const receiptsLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "receiptsLogTableBody",
    paginationContainer: "receiptPagination",
    infoContainer: "receiptInfo",
    emptyHtml: `<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3);">No purchase entries found matching current filters.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const searchTerm = (document.getElementById("receiptSearchInp")?.value || "").trim();
      const url = `${API_BASE}/inventory?action=stock-receipts-list&company_id=${compId}&page=${page}&limit=${limit}&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(sortKey)}&sort_dir=${encodeURIComponent(sortDir)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to fetch receipt log");
      return {
        items: data.receipts || [],
        total: data.pagination ? data.pagination.total : (data.receipts || []).length
      };
    },
    renderRow: (r) => {
      const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
      const userRole = (userObj?.role || localStorage.getItem('role') || '').toLowerCase().replace(/[^a-z]/g, '');
      const isSuper = userRole === 'superadmin' || userRole === 'super_admin' || userObj?.username === 'superadmin';
      const isStoreAdmin = userRole === 'storeadmin' || userRole === 'store_admin';
      const canEdit = isSuper || isStoreAdmin;

      let docBtn = '—';
      try {
        const docs = typeof r.attachments_json === 'string' ? JSON.parse(r.attachments_json || "[]") : (r.attachments_json || []);
        if (r.has_bill_doc || (Array.isArray(docs) && docs.length > 0 && docs[0])) {
          docBtn = `<button type="button" class="btn btn-xs btn-outline" onclick="window.openSecureErpDocument('${API_BASE}/inventory?action=view-doc&type=purchase&id=${r.id}', 'Purchase_Bill_${r.id}')" style="text-decoration:none;">📎 View Bill</button>`;
        }
      } catch (e) {}

      const items = Array.isArray(r.items) ? r.items : [];
      const itemsCount = r.items_count !== undefined ? r.items_count : items.length;
      const totalQty = r.total_qty !== undefined ? r.total_qty : items.reduce((s, it) => s + (parseFloat(it.quantity) || 0), 0);
      const isExpanded = expandedBillIds.has(r.id);

      let subTotQty = 0;
      let subTotBase = 0;
        let subTotPkg = 0;
        let subTotTrp = 0;
        let subTotGst = 0;
        let subTotGrand = 0;

        const subItemsRowsHtml = items.length === 0 ? `
          <tr>
            <td colspan="10" style="text-align:center;padding:12px;color:var(--text3);font-style:italic;">No sub-items found for this bill.</td>
          </tr>
        ` : items.map((it, idx) => {
          const qty = parseFloat(it.quantity) || 1;
          const rate = parseFloat(it.rate) || 0;
          const disc = parseFloat(it.discount || 0);
          const pkg = parseFloat(it.packaging_charges) || 0;
          const trp = parseFloat(it.transport_expenses) || 0;
          const taxable = Math.max(0, (qty * rate) - disc + pkg + trp);
          const savedTot = parseFloat(it.total) || 0;

          let itemGst = parseFloat(it.gst_rate);
          if (taxable > 0 && savedTot > 0) {
            const ratio = savedTot / taxable;
            if (ratio > 0.99) {
              const deduced = Math.round((ratio - 1) * 100 * 100) / 100;
              if (Math.abs(deduced - 5) < 0.25) itemGst = 5;
              else if (Math.abs(deduced - 12) < 0.25) itemGst = 12;
              else if (Math.abs(deduced - 18) < 0.25) itemGst = 18;
              else if (Math.abs(deduced - 28) < 0.25) itemGst = 28;
              else if (Math.abs(deduced) < 0.25) itemGst = 0;
              else if (!itemGst || itemGst <= 0) itemGst = deduced;
            }
          }
          if (!itemGst || isNaN(itemGst)) itemGst = 18;
          it.gst_rate = itemGst;

          const gstVal = Math.round((taxable * (itemGst / 100)) * 100) / 100;
          const lineTot = Math.round((taxable + gstVal) * 100) / 100;
          const rowTot = (it.total && Math.abs(parseFloat(it.total) - lineTot) < 2) ? parseFloat(it.total) : lineTot;
          it.total = rowTot;

          subTotQty += qty;
          subTotBase += (qty * rate);
          subTotPkg += pkg;
          subTotTrp += trp;
          subTotGst += gstVal;
          subTotGrand += rowTot;

          return `
            <tr style="border-bottom:1px solid var(--border);">
              <td style="text-align:center;color:var(--text3);font-size:11px;font-weight:600;padding:6px 4px;">${idx + 1}</td>
              <td style="padding:6px 8px;">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  ${it.sku ? `<span style="font-family:monospace;font-size:10px;font-weight:800;background:#ede9fe;color:#6b21a8;padding:1px 5px;border-radius:4px;border:1px solid #c4b5fd;">${esc(it.sku)}</span>` : ''}
                  <span style="font-weight:600;color:var(--text1);font-size:12px;">${esc(it.product_name || 'Product')}</span>
                </div>
                ${it.model ? `<div style="font-size:11px;color:var(--text3);">Model: <span style="font-weight:600;color:var(--text2);">${esc(it.model)}</span></div>` : ''}
              </td>
              <td style="padding:6px 8px;font-family:monospace;font-size:11px;color:var(--text2);">${esc(it.serial_no || '—')}</td>
              <td style="text-align:center;padding:6px 8px;font-weight:700;color:var(--success);font-size:12px;">+${it.quantity}</td>
              <td style="text-align:right;padding:6px 8px;font-size:12px;">
                ₹${parseFloat(it.rate || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}
                ${disc > 0 ? `<div style="font-size:10px;color:var(--danger);" title="Discount deducted">(-₹${disc.toFixed(2)}${it.discount_type === 'percent' && parseFloat(it.discount_value || 0) > 0 ? ` · ${parseFloat(it.discount_value)}%` : ''})</div>` : ''}
              </td>
              <td style="text-align:center;padding:6px 8px;font-size:12px;">${itemGst}%</td>
              <td style="text-align:right;padding:6px 8px;font-size:12px;color:var(--text2);">${parseFloat(it.packaging_charges || 0) > 0 ? '₹' + parseFloat(it.packaging_charges).toLocaleString('en-IN', {minimumFractionDigits:2}) : '—'}</td>
              <td style="text-align:right;padding:6px 8px;font-size:12px;color:var(--text2);">${parseFloat(it.transport_expenses || 0) > 0 ? '₹' + parseFloat(it.transport_expenses).toLocaleString('en-IN', {minimumFractionDigits:2}) : '—'}</td>
              <td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--text1);font-size:12px;">₹${parseFloat(it.total || lineTot).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
              <td style="text-align:center;padding:6px 4px;">
                ${canEdit ? `
                  <button type="button" class="btn btn-xs btn-danger deleteSubItemBtn" 
                    data-item-id="${it.id}" 
                    data-item-name="${esc(it.product_name || 'Sub-item')}" 
                    data-item-qty="${it.quantity}" 
                    data-bill-id="${r.id}"
                    data-bill-no="${esc(r.purchase_invoice_no || 'N/A')}"
                    style="padding:2px 6px;font-size:11px;" 
                    title="Delete only this sub-item and deduct its stock">
                    🗑️
                  </button>
                ` : '—'}
              </td>
            </tr>
          `;
        }).join("");

        const supObj = (loadedSuppliersList || []).find(s => s.id == r.supplier_id) || {};
        const isIgstSub = r.tax_type ? (r.tax_type === 'inter') : determineGstTaxType({
          supply_state: r.supplier_state || supObj.state || supObj.supply_state,
          state: r.supplier_state || supObj.state || supObj.supply_state,
          gstin: r.supplier_gstin || supObj.gstin
        }, r.company_id).isIgst;

        const subGstCellHtml = isIgstSub ? `
          <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
            <span class="badge" style="background:#2563eb;color:#fff;font-size:9.5px;padding:2px 6px;border-radius:4px;font-weight:700;">⚡ IGST</span>
            <span style="font-weight:800;color:#1d4ed8;font-size:11.5px;">₹${subTotGst.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
            <span style="font-size:9px;color:var(--text3);">(Inter-State)</span>
          </div>
        ` : `
          <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
            <span class="badge" style="background:#16a34a;color:#fff;font-size:9.5px;padding:2px 6px;border-radius:4px;font-weight:700;">🌿 CGST+SGST</span>
            <span style="font-weight:800;color:#15803d;font-size:11.5px;">₹${subTotGst.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
            <span style="font-size:9px;color:var(--text3);font-weight:600;white-space:nowrap;">(CGST: ₹${(subTotGst/2).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} | SGST: ₹${(subTotGst/2).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})})</span>
          </div>
        `;

        const billBilledTotal = parseFloat(r.grand_total || r.total_amount || 0);
        const ovDiscAmt = parseFloat(r.overall_discount_amount || 0) || 0;
        const ovDiscTaxAdj = parseFloat(r.overall_discount_tax_adj || 0) || 0;
        const ovDiscVal = parseFloat(r.overall_discount_value || 0) || 0;
        const ovDiscType = r.overall_discount_type || 'flat';
        const ovDiscScope = r.overall_discount_scope || 'before_gst';
        const netAfterOvSubtotal = Math.max(0, Math.round((subTotGrand - ovDiscAmt - ovDiscTaxAdj) * 100) / 100);
        const billRoundOff = parseFloat(r.round_off !== undefined && r.round_off !== null ? r.round_off : (billBilledTotal - netAfterOvSubtotal)) || 0;
        const finalBilledAmt = billBilledTotal > 0 ? billBilledTotal : Math.round((netAfterOvSubtotal + billRoundOff) * 100) / 100;

        const subItemsFootHtml = items.length > 0 ? `
          <tfoot style="background:var(--bg-secondary,#f8fafc);border-top:2px solid var(--border);font-size:11.5px;font-weight:700;">
            <tr>
              <td colspan="3" style="text-align:right;padding:8px 10px;font-weight:800;color:var(--text1);letter-spacing:0.5px;">${(Math.abs(billRoundOff) > 0.001 || ovDiscAmt > 0) ? 'SUBTOTAL:' : 'TOTALS:'}</td>
              <td style="text-align:center;padding:8px 6px;font-weight:800;color:var(--text1);font-size:12px;">+${subTotQty} NOS</td>
              <td style="text-align:right;padding:8px 8px;font-weight:800;color:var(--text1);">₹${subTotBase.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
              <td style="text-align:center;padding:6px 4px;">${subGstCellHtml}</td>
              <td style="text-align:right;padding:8px 8px;font-weight:600;color:var(--text2);">${subTotPkg > 0 ? '₹' + subTotPkg.toLocaleString('en-IN', {minimumFractionDigits:2}) : '—'}</td>
              <td style="text-align:right;padding:8px 8px;font-weight:600;color:var(--text2);">${subTotTrp > 0 ? '₹' + subTotTrp.toLocaleString('en-IN', {minimumFractionDigits:2}) : '—'}</td>
              <td style="text-align:right;padding:8px 8px;font-weight:700;color:var(--text1);font-size:12px;">₹${subTotGrand.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
              <td></td>
            </tr>
            ${ovDiscAmt > 0 ? `
            <tr style="background:rgba(245,158,11,0.06);font-size:11.5px;">
              <td colspan="8" style="text-align:right;padding:6px 12px;font-weight:600;color:#b45309;">
                🏷️ Supplier Overall Discount${ovDiscType === 'percent' && ovDiscVal > 0 ? ` (${ovDiscVal}%)` : ''} [${ovDiscScope === 'before_gst' ? 'Before GST' : 'After GST'}]${ovDiscTaxAdj > 0 ? ` · Incl. GST adj ₹${ovDiscTaxAdj.toFixed(2)}` : ''}:
              </td>
              <td style="text-align:right;padding:6px 8px;font-weight:700;color:#b45309;font-size:12px;">
                -₹${(ovDiscAmt + ovDiscTaxAdj).toFixed(2)}
              </td>
              <td></td>
            </tr>
            ` : ''}
            ${(Math.abs(billRoundOff) > 0.001 || ovDiscAmt > 0) ? `
            ${Math.abs(billRoundOff) > 0.001 ? `
            <tr style="background:rgba(37,99,235,0.03);font-size:11.5px;">
              <td colspan="8" style="text-align:right;padding:6px 12px;font-weight:600;color:var(--text2);">
                Supplier Round-off:
              </td>
              <td style="text-align:right;padding:6px 8px;font-weight:700;color:var(--primary);font-size:12px;">
                ${billRoundOff >= 0 ? '+' : ''}₹${billRoundOff.toFixed(2)}
              </td>
              <td></td>
            </tr>
            ` : ''}
            <tr style="background:var(--bg-primary);border-top:1px solid var(--border);font-size:12px;">
              <td colspan="8" style="text-align:right;padding:8px 12px;font-weight:800;color:var(--text1);letter-spacing:0.3px;">
                TOTAL INVOICE AMOUNT:
              </td>
              <td style="text-align:right;padding:8px 8px;font-weight:800;color:var(--primary);font-size:13.5px;">
                ₹${finalBilledAmt.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}
              </td>
              <td></td>
            </tr>
            ` : ''}
          </tfoot>
        ` : '';

        return `
          <tr class="bill-main-row" data-bill-id="${r.id}" style="cursor:pointer;transition:background 0.15s ease;">
            <td style="text-align:center;vertical-align:middle;padding:8px 4px;">
              <button type="button" class="btn btn-xs toggleBillAccordionBtn" data-bill-id="${r.id}" style="border:none;background:transparent;font-size:13px;cursor:pointer;padding:2px 6px;color:var(--text2);" title="Expand/Collapse Sub-items">
                <i class="fas fa-chevron-${isExpanded ? 'down' : 'right'} chevron-icon-${r.id}" style="transition:transform 0.2s ease;"></i>
              </button>
            </td>
            <td style="vertical-align:middle;font-size:12px;">${formatDate(r.purchase_date || r.created_at)}</td>
            <td style="vertical-align:middle;">
              <span class="badge badge-purple" style="font-size:11.5px;font-weight:700;">${esc(r.purchase_invoice_no || 'N/A')}</span>
            </td>
            <td style="font-weight:600;color:var(--text1);vertical-align:middle;font-size:12.5px;">${esc(r.supplier_name || 'Direct')}</td>
            <td style="vertical-align:middle;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="badge badge-info" style="font-size:11px;padding:2px 6px;font-weight:600;">
                  📦 ${itemsCount} ${itemsCount === 1 ? 'Product' : 'Products'}
                </span>
                <span class="badge badge-success" style="font-size:11px;padding:2px 6px;font-weight:700;">
                  +${totalQty} NOS
                </span>
              </div>
              <div style="font-size:10.5px;color:var(--primary);margin-top:2px;font-weight:500;">
                ${isExpanded ? '▲ Click to collapse' : '▼ Click to view sub-items'}
              </div>
            </td>
            <td style="font-weight:700;color:var(--text1);vertical-align:middle;font-size:13px;">${formatCurrency(r.grand_total || r.total_amount)}</td>
            <td style="vertical-align:middle;">${docBtn}</td>
            <td style="white-space:nowrap;min-width:130px;text-align:center;vertical-align:middle;" onclick="event.stopPropagation();">
              <div style="display:inline-flex;gap:4px;justify-content:center;">
                ${canEdit ? `
                  <button type="button" class="btn btn-xs btn-outline editReceiptBtn" data-id="${r.id}" style="padding:4px 8px;font-size:12px;" title="Edit Purchase Bill & Sub-items (Superadmin & Storeadmin)">
                    ✏️ Edit
                  </button>
                ` : ''}
                ${isSuper ? `
                  <button type="button" class="btn btn-xs btn-danger deleteReceiptBtn" data-id="${r.id}" style="padding:4px 8px;font-size:12px;" title="Delete entire purchase bill (Superadmin only)">
                    🗑️ Delete
                  </button>
                ` : ''}
              </div>
            </td>
          </tr>
          <tr id="subItemsRow_${r.id}" class="bill-accordion-row" style="display:${isExpanded ? 'table-row' : 'none'};background:var(--bg-secondary,#f8fafc);">
            <td colspan="8" style="padding:10px 14px 14px 14px;border-top:1px dashed var(--border);border-bottom:2px solid var(--border);">
              <div style="background:var(--bg-primary,#ffffff);border:1px solid var(--border);border-radius:8px;padding:12px;box-shadow:inset 0 1px 3px rgba(0,0,0,0.02);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--border);">
                  <div style="font-weight:700;font-size:12.5px;color:var(--text1);display:flex;align-items:center;gap:6px;">
                    <span>📋 Sub-items Breakdown for Bill<strong>${esc(r.purchase_invoice_no || 'N/A')}</strong></span>
                    <span style="font-size:11.5px;font-weight:normal;color:var(--text3);">(${items.length} items recorded)</span>
                  </div>
                  ${canEdit ? `
                    <button type="button" class="btn btn-xs btn-outline editReceiptBtn" data-id="${r.id}" style="font-size:11.5px;padding:2px 8px;">
                      ✏️ Edit Full Bill in Modal
                    </button>
                  ` : ''}
                </div>
                <div style="overflow-x:auto;">
                  <table class="data-table" style="width:100%;font-size:12px;margin:0;border:1px solid var(--border);">
                    <thead>
                      <tr style="background:var(--bg-secondary,#f1f5f9);color:var(--text2);font-size:11px;">
                        <th style="width:36px;text-align:center;">S.No.</th>
                        <th>Product Name & Model</th>
                        <th>Serial No.</th>
                        <th style="text-align:center;">Qty</th>
                        <th style="text-align:right;">Pur Rate (Excl ₹)</th>
                        <th style="text-align:center;">GST %</th>
                        <th style="text-align:right;">Packaging (₹)</th>
                        <th style="text-align:right;">Transport (₹)</th>
                        <th style="text-align:right;">Line Total (₹)</th>
                        <th style="width:55px;text-align:center;">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${subItemsRowsHtml}
                    </tbody>
                    ${subItemsFootHtml}
                  </table>
                </div>
              </div>
            </td>
          </tr>
        `;
      },
    onRender: (pageItems) => {
      const tbody = document.getElementById("receiptsLogTableBody");
      if (!tbody) return;
      const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
      const userRole = (userObj?.role || localStorage.getItem('role') || '').toLowerCase().replace(/[^a-z]/g, '');
      const isSuper = userRole === 'superadmin' || userRole === 'super_admin' || userObj?.username === 'superadmin';
      const isStoreAdmin = userRole === 'storeadmin' || userRole === 'store_admin';
      const canEdit = isSuper || isStoreAdmin;

      // Toggle Accordion Rows
      tbody.querySelectorAll(".toggleBillAccordionBtn, .bill-main-row").forEach(el => {
        el.onclick = (e) => {
          if (e.target.closest("button") && !e.target.closest(".toggleBillAccordionBtn")) return;
          if (e.target.closest("a")) return;

          const row = el.closest(".bill-main-row") || el;
          const billId = parseInt(row.dataset.billId);
          if (!billId) return;

          const subRow = document.getElementById(`subItemsRow_${billId}`);
          const chevron = tbody.querySelector(`.chevron-icon-${billId}`);
          if (subRow) {
            if (subRow.style.display === "none") {
              subRow.style.display = "table-row";
              expandedBillIds.add(billId);
              if (chevron) {
                chevron.classList.remove("fa-chevron-right");
                chevron.classList.add("fa-chevron-down");
              }
            } else {
              subRow.style.display = "none";
              expandedBillIds.delete(billId);
              if (chevron) {
                chevron.classList.remove("fa-chevron-down");
                chevron.classList.add("fa-chevron-right");
              }
            }
          }
        };
      });

      // Delete ONLY Sub-item
      tbody.querySelectorAll(".deleteSubItemBtn").forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          if (!canEdit) {
            showToast("Access restricted: Only Superadmin and Storeadmin can delete sub-items.", "error");
            return;
          }

          const itemId = btn.dataset.itemId;
          const itemName = btn.dataset.itemName;
          const itemQty = btn.dataset.itemQty;
          const billId = btn.dataset.billId;
          const billNo = btn.dataset.billNo;

          if (!isSuper) {
            const r = (pageItems || []).find(x => x.id == billId);
            const totalItemsCount = (r?.items?.length) || 1;
            if (totalItemsCount <= 1) {
              showToast("Cannot delete the only item in this bill. Entire invoice deletion is restricted to Superadmin only. You can edit this item instead.", "warning");
              return;
            }
          }

          const confirmedSub = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Sub-Item from Bill ${billNo}?`,
                subtitle: "Deleting this line item immediately adjusts store stock & bill totals.",
                itemLabel: `${itemName} (${itemQty} NOS) • Purchase Bill ${billNo}`,
                warnings: [
                  { lead: "Inventory stock deduction:", text: `${itemQty} NOS will be immediately deducted from this product's current stock.` },
                  { lead: "Bill recalculation:", text: "Only this sub-item will be removed and the purchase bill total will be recalculated (if it is the last item, the entire purchase entry and linked EXP-PUR expense record will be removed)." },
                  { lead: "Cannot be undone:", text: "Once confirmed, this line item deletion cannot be reverted." }
                ],
                confirmText: "🗑️ OK, Delete Item"
              })
            : confirm(`Are you sure you want to delete sub-item "${itemName}" (${itemQty} NOS) from Bill ${billNo}?\n\n⚠️ Only this sub-item will be removed, ${itemQty} NOS will be deducted from product stock, and the invoice total will be recalculated.\n\nThe rest of the bill will remain intact.`);
          if (!confirmedSub) {
            return;
          }

          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i>`;

          try {
            const res = await fetch(`${API_BASE}/inventory?action=stock-receipt-item-delete&item_id=${itemId}&purchase_id=${billId}`, {
              method: "POST",
              headers: authHeaders()
            });
            const d = await res.json();
            if (d.success) {
              showToast(d.message || "Sub-item deleted and bill updated successfully!", "success");
              fetchReceiptsLog(false);
              if (typeof loadDropdowns === "function") loadDropdowns();
            } else {
              showToast(d.error || "Failed to delete sub-item", "error");
              btn.disabled = false;
              btn.innerHTML = origHtml;
            }
          } catch (err) {
            showToast("Delete sub-item error: " + err.message, "error");
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        };
      });

      // Edit Receipt (Full modal in edit mode)
      tbody.querySelectorAll(".editReceiptBtn").forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          if (!canEdit) {
            showToast("Access restricted: Only Superadmin and Storeadmin can edit purchase entries.", "error");
            return;
          }
          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Loading...`;
          try {
            const r = (pageItems || []).find(x => x.id == btn.dataset.id);
            if (r) {
              await openMultiPurchaseEntryModal(() => fetchReceiptsLog(false), r);
            }
          } catch (err) {
            showToast("Failed to open edit modal: " + err.message, "error");
          } finally {
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        };
      });

      // Delete Entire Receipt (Strictly Superadmin only)
      tbody.querySelectorAll(".deleteReceiptBtn").forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          if (!isSuper) {
            showToast("Access restricted: Only Superadmin can delete an entire purchase invoice/bill.", "error");
            return;
          }
          const r = (pageItems || []).find(x => x.id == btn.dataset.id);
          const billNo = r?.purchase_invoice_no || 'N/A';
          const itemsCount = r?.items_count || (r?.items?.length || 1);
          const confirmedBill = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: `Delete Entire Purchase Bill ${billNo}?`,
                subtitle: "Superadmin permanent deletion — affects multi-SKU stock & expenses.",
                itemLabel: `Purchase Bill ${billNo} (${itemsCount} line item${itemsCount == 1 ? '' : 's'})`,
                warnings: [
                  { lead: "Cannot be undone (Superadmin only):", text: `Permanently deletes the entire Purchase Bill ${billNo} and all ${itemsCount} sub-item(s).` },
                  { lead: "Stock reversal:", text: "All purchased item quantities from this bill will be deducted back from current product inventory stock." },
                  { lead: "Expense cleanup:", text: "Auto-recorded purchase expense entry (EXP-PUR) linked to this bill is removed so Profit & Loss stays accurate." }
                ],
                confirmText: "🗑️ OK, Delete Entire Bill"
              })
            : confirm(`Are you sure you want to delete the ENTIRE purchase entry Bill ${billNo}?\n\n⚠️ This will delete ALL ${itemsCount} sub-items in this bill and adjust product stocks accordingly.`);
          if (!confirmedBill) {
            return;
          }
          if (btn.disabled) return;
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Deleting...`;
          try {
            const res = await fetch(`${API_BASE}/inventory?action=stock-receipt-delete&id=${btn.dataset.id}`, {
              method: "POST",
              headers: authHeaders()
            });
            const d = await res.json();
            if (d.success) {
              showToast(d.message || "Entire purchase entry deleted", "success");
              expandedBillIds.delete(parseInt(btn.dataset.id));
              await fetchReceiptsLog(false);
              if (typeof loadDropdowns === "function") loadDropdowns();
            } else {
              showToast(d.error || "Failed to delete entry", "error");
              btn.disabled = false;
              btn.innerHTML = origHtml;
            }
          } catch (err) {
            showToast("Delete entry error: " + err.message, "error");
            btn.disabled = false;
            btn.innerHTML = origHtml;
          }
        };
      });
    }
  });

  async function fetchReceiptsLog(resetPage = true) {
    try {
      await receiptsLoader.reload(resetPage ? 1 : receiptsLoader.getCurrentPage());
    } catch (err) {
      showToast("Fetch receipt log error: " + err.message, "error");
    }
  }

  const tableHeader = document.querySelector("#receiptsLogTableBody")?.closest("table");
  if (tableHeader) {
    window.attachTableSorting(tableHeader, (key, dir) => {
      sortKey = key;
      sortDir = dir;
      fetchReceiptsLog(true);
    });
  }

  on("receiptSearchInp", "input", () => {
    clearTimeout(receiptSearchTimer);
    receiptSearchTimer = setTimeout(() => fetchReceiptsLog(true), 300);
  });

  on("exportReceiptsBtn", "click", async (e) => {
    const btn = e?.currentTarget || document.getElementById("exportReceiptsBtn");
    if (!btn || btn.disabled) return;
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Exporting...`;

    try {
      const searchTerm = (document.getElementById("receiptSearchInp")?.value || "").trim();
      const res = await fetch(`${API_BASE}/inventory?action=stock-receipts-list&company_id=${compId}&limit=all&search=${encodeURIComponent(searchTerm)}&sort_key=${encodeURIComponent(sortKey)}&sort_dir=${encodeURIComponent(sortDir)}`, { headers: authHeaders() });
      const data = await res.json();
      const filtered = data.receipts || [];

      if (!filtered || filtered.length === 0) {
        return showToast("No purchase entries found matching the current filters to export.", "warning");
      }

      const curCompId = getActiveCompId();
      const compObj = (window.currentCompanies || []).find(c => String(c.id) === String(curCompId));
      const compNameClean = (compObj?.name || (curCompId === 'all' ? 'All_Companies' : 'Company_' + curCompId)).replace(/[^a-zA-Z0-9]/g, '_');
      const dateStr = new Date().toISOString().split('T')[0];

      const exportRows = [];
      filtered.forEach((r, bIdx) => {
        const items = Array.isArray(r.items) && r.items.length > 0 ? r.items : [{
          product_name: "Purchase Entry",
          model: "",
          serial_no: "",
          quantity: r.total_quantity || 1,
          purchase_rate: r.total_amount || 0,
          gst_rate: 0,
          packaging_charges: 0,
          transport_expenses: 0,
          total: r.grand_total || r.total_amount || 0
        }];

        items.forEach((it, iIdx) => {
          exportRows.push({
            "Bill #": r.purchase_invoice_no || `PUR-${r.id}`,
            "Invoice Date": r.purchase_date || "",
            "Supplier": r.supplier_name || "Direct",
            "Item #": iIdx + 1,
            "SKU": it.sku || "",
            "Product Name": it.product_name || "",
            "Model / Spec": it.model || "",
            "Serial No": it.serial_no || "",
            "Quantity (NOS)": parseFloat(it.quantity || 0),
            "Pur Rate Excl (₹)": parseFloat(it.rate || it.purchase_rate || 0),
            "Item Discount (₹)": parseFloat(it.discount || 0),
            "GST (%)": parseFloat(it.gst_rate || 0),
            "Packaging (₹)": parseFloat(it.packaging_charges || 0),
            "Transport (₹)": parseFloat(it.transport_expenses || 0),
            "Item Line Total (₹)": parseFloat(it.total || 0),
            "Bill Overall Discount (₹)": parseFloat(r.overall_discount_amount || 0),
            "Bill Grand Total (₹)": parseFloat(r.grand_total || r.total_amount || 0),
            "Company": r.company_name || compObj?.name || "Main Branch"
          });
        });
      });

      if (typeof window.XLSX !== "undefined") {
        const ws = window.XLSX.utils.json_to_sheet(exportRows);
        const colWidths = Object.keys(exportRows[0]).map(k => ({
          wch: Math.max(k.length, ...exportRows.map(row => String(row[k] || '').length)) + 2
        }));
        ws['!cols'] = colWidths;
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, "Stock Receipts");
        window.XLSX.writeFile(wb, `Stock_Receipts_${compNameClean}_${dateStr}.xlsx`);
        showToast(`Exported ${exportRows.length} purchase receipt items to Excel (.xlsx)!`, "success");
      } else {
        const headers = Object.keys(exportRows[0]);
        let csvContent = "\uFEFF" + headers.map(h => `"${sanitizeCsvCell(h).replace(/"/g, '""')}"`).join(",") + "\n";
        exportRows.forEach(row => {
          csvContent += headers.map(h => `"${sanitizeCsvCell(row[h] !== undefined && row[h] !== null ? row[h] : '').replace(/"/g, '""')}"`).join(",") + "\n";
        });
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Stock_Receipts_${compNameClean}_${dateStr}.csv`;
        link.click();
        showToast(`Exported ${exportRows.length} purchase receipt items to CSV!`, "success");
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });

  function openEditReceiptModal(r, onSuccess) {
    openMultiPurchaseEntryModal(onSuccess, r);
  }

  on("quickAddSupInReceiptBtn", "click", () => {
    openSupplierModal(null, (newSup) => {
      loadDropdowns().then(() => {
        const sel = document.getElementById("srSupplierId");
        if (sel && newSup) sel.value = newSup.id;
      });
    });
  });

  on("stockReceiptForm", "submit", async (e) => {
    e.preventDefault();
    const srProdVal = document.getElementById("srProdId")?.value;
    if (!srProdVal) {
      showToast("Please search and select a product.", "warning");
      document.getElementById("srProdPickerBtn")?.focus();
      return;
    }
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "📥 Save Purchase Entry";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving Entry...`;
    }

    const srQty = parseFloat(document.getElementById("srQty").value || 1) || 1;
    const srPurRate = parseFloat(document.getElementById("srPurRate").value || 0) || 0;
    const srDiscVal = parseFloat(document.getElementById("srDiscVal")?.value || 0) || 0;
    const srDiscMode = document.getElementById("srDiscMode")?.value || "flat";
    const srDiscRupees = computePurchaseRowDiscountRupees(srQty, srPurRate, srDiscMode, srDiscVal);

    const payload = {
      product_id: srProdVal,
      model: document.getElementById("srModel") ? document.getElementById("srModel").value.trim() : null,
      supplier_id: document.getElementById("srSupplierId").value || null,
      supply_state: document.getElementById("srSupplyState")?.value || "Andhra Pradesh",
      quantity: document.getElementById("srQty").value,
      purchase_rate: document.getElementById("srPurRate").value || null,
      discount: srDiscRupees,
      discount_type: srDiscMode,
      discount_value: srDiscVal,
      bill_no: document.getElementById("srBillNo").value.trim(),
      billed_amount: document.getElementById("srBilledAmt").value || null,
      paid_amount: document.getElementById("srPaidAmt")?.value || null,
      interest_rate: document.getElementById("srInterestRate")?.value || 0,
      interest_frequency: document.getElementById("srInterestFreq")?.value || "monthly",
      due_date: document.getElementById("srDueDate")?.value || null,
      bill_doc: uploadedBillDocBase64,
      notes: document.getElementById("srNotes").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=stock-receipt`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message, "success");
        document.getElementById("stockReceiptForm").reset();
        updateSrProdPickerDisplay(null);
        uploadedBillDocBase64 = null;
        document.getElementById("srBillDocPreview").textContent = "";
        loadDropdowns();
        fetchReceiptsLog();
      } else showToast(data.error, "error");
    } catch (err) {
      showToast("Error: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });

  on("dlPurchaseTemplateBtn", "click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Generating...");
    try {
      downloadPurchaseEntryTemplateCSV();
    } catch (err) {
      showToast("Download error: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 400);
    }
  });

  on("importPurchaseExcelBtn", "click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Loading Importer...");
    try {
      openPurchaseImportModal(() => fetchReceiptsLog());
    } catch (err) {
      showToast("Import error: " + err.message, "error");
    } finally {
      setTimeout(() => setButtonLoading(btn, false), 350);
    }
  });

  on("openMultiPurchaseBtn", "click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Opening Entry...");
    setTimeout(() => {
      try {
        openMultiPurchaseEntryModal(() => fetchReceiptsLog());
      } catch (err) {
        showToast("Multi-purchase error: " + err.message, "error");
      } finally {
        setTimeout(() => setButtonLoading(btn, false), 400);
      }
    }, 40);
  });

  loadDropdowns();
  fetchReceiptsLog();
}

// ═══════════════════════════════════════════════════
// INLINE QUICK ADD NEW PRODUCT MODAL
// ═══════════════════════════════════════════════════
function openQuickAddProductModal(onProductCreated, defaultSupplierId = null) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(2px);";

  const compId = getActiveCompId();
  const targetCompId = (compId && compId !== 'all') ? compId : 1;

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:550px;width:100%;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;">
      <div class="modal-header">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">✨ Add New Product to Inventory</h3>
        <button class="modal-close closeQpModal">&times;</button>
      </div>

      <form id="quickAddProductForm" style="display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden;">
        <div class="modal-body">
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px 14px;">
            <div class="form-group" style="grid-column: span 2;margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Product Name *</label>
              <input type="text" id="qpName" class="form-input" required placeholder="e.g. Engine Oil 15W40 5L" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="grid-column: span 2;margin-bottom:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
                <label class="form-label" style="font-size:12px;font-weight:600;margin:0;">Assigned Supplier / Dealer</label>
                <button type="button" class="btn btn-xs btn-outline" id="qpQuickSupBtn" style="padding:1px 6px;font-size:11px;">+ New Supplier</button>
              </div>
              <select id="qpSupplierId" class="form-select" style="padding:6px 10px;font-size:13px;">
                <option value="">-- Select Supplier (Optional) --</option>
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Brand</label>
              <input type="text" id="qpBrand" class="form-input" placeholder="e.g. Castrol" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Model / Spec</label>
              <input type="text" id="qpModel" class="form-input" placeholder="e.g. CRB Turbo" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">HSN / SAC Code</label>
              <input type="text" id="qpHsn" class="form-input" placeholder="e.g. 84328020" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">GST Rate (%) *</label>
              <input type="number" step="0.01" id="qpGst" class="form-input" value="18" required style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Purchase Rate (Excl. Tax ₹) *</label>
              <input type="number" step="0.01" id="qpPurRate" class="form-input" required placeholder="e.g. 1250" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Selling Percentage (%)</label>
              <input type="number" step="0.01" id="qpSellingPct" class="form-input" value="0" placeholder="0" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">MRP (Incl Tax)</label>
              <input type="number" step="0.01" id="qpSelling" class="form-input" placeholder="e.g. 2950" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Weight (kg)</label>
              <input type="number" step="0.001" id="qpWeight" class="form-input" placeholder="e.g. 12.5" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Unit of Measure</label>
              <select id="qpUnit" class="form-select" style="padding:6px 10px;font-size:13px;">
                <option value="NOS">NOS (Numbers)</option>
                <option value="KG">KG (Kilograms)</option>
                <option value="SET">SET</option>
                <option value="LTR">LTR (Liters)</option>
                <option value="MTR">MTR (Meters)</option>
                <option value="BOX">BOX</option>
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Min Stock Threshold</label>
              <input type="number" id="qpMinStock" class="form-input" value="5" style="padding:6px 10px;font-size:13px;">
            </div>

            <div class="form-group" style="grid-column: span 2;margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:3px;">Rack No.</label>
              <input type="text" id="qpRackNo" class="form-input" maxlength="50" placeholder="e.g. Rack A-1 / Shed A-1" style="padding:6px 10px;font-size:13px;">
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-secondary closeQpModal" style="padding:7px 16px;font-size:13px;">Cancel</button>
          <button type="submit" class="btn btn-primary" style="padding:7px 18px;font-size:13px;font-weight:600;">✨ Add Product to Inventory</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeQpModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  async function loadQpSuppliers() {
    try {
      let sups = (typeof cachedModalSuppliers !== 'undefined' && cachedModalSuppliers && cachedModalSuppliers.length > 0) ? cachedModalSuppliers : [];
      if (sups.length === 0) {
        const curCompId = getActiveCompId();
        const compParam = (curCompId && curCompId !== 'all') ? `&company_id=${curCompId}` : (curCompId === 'all' ? `&company_id=all` : '');
        const res = await fetch(`${API_BASE}/inventory?action=suppliers-list${compParam}`, { headers: authHeaders() });
        const data = await res.json();
        if (data.success && data.suppliers) {
          sups = data.suppliers;
          cachedModalSuppliers = sups;
        }
      }
      const sel = overlay.querySelector("#qpSupplierId");
      if (sel) {
        sel.innerHTML = `<option value="">-- Select Supplier (Optional) --</option>` +
          sups.map(s => `<option value="${s.id}" ${defaultSupplierId == s.id ? 'selected' : ''}>${esc(s.legal_name)}${s.trade_name ? ` (${esc(s.trade_name)})` : ''}</option>`).join("");
      }
    } catch (err) {
      console.error("loadQpSuppliers error:", err);
    }
  }
  loadQpSuppliers();

  const quickSupBtn = overlay.querySelector("#qpQuickSupBtn");
  if (quickSupBtn) {
    quickSupBtn.addEventListener("click", () => {
      openSupplierModal(null, (newSup) => {
        if (newSup) {
          if (typeof cachedModalSuppliers !== 'undefined') cachedModalSuppliers.push(newSup);
          const sel = overlay.querySelector("#qpSupplierId");
          if (sel) {
            const opt = document.createElement("option");
            opt.value = newSup.id;
            opt.textContent = `${newSup.legal_name}${newSup.trade_name ? ` (${newSup.trade_name})` : ''}`;
            opt.selected = true;
            sel.appendChild(opt);
          }
        }
      }, compId !== 'all' ? compId : null);
    });
  }

  const qpPurRate = overlay.querySelector("#qpPurRate");
  const qpGst = overlay.querySelector("#qpGst");
  const qpSellingPct = overlay.querySelector("#qpSellingPct");
  const qpSelling = overlay.querySelector("#qpSelling");

  function autoCalcQpRates(source = "") {
    const prExcl = parseFloat(qpPurRate?.value || 0);
    const gst = parseFloat(qpGst?.value || 0);

    if (source === "selling") {
      const sellIncl = parseFloat(qpSelling?.value || 0);
      if (prExcl > 0 && sellIncl > 0) {
        const sellExcl = sellIncl / (1 + gst / 100);
        const marginPct = ((sellExcl - prExcl) / prExcl) * 100;
        if (qpSellingPct) {
          qpSellingPct.value = Math.max(0, Math.round(marginPct * 100) / 100);
        }
      }
      return;
    }

    const sellPct = parseFloat(qpSellingPct?.value || 0);
    if (prExcl > 0) {
      const sellExcl = sellPct > 0 ? (prExcl * (1 + sellPct / 100)) : prExcl;
      const sellIncl = Math.round(sellExcl * (1 + gst / 100) * 100) / 100;
      if (qpSelling) {
        qpSelling.value = sellIncl || '';
      }
    }
  }

  if (qpPurRate) qpPurRate.addEventListener("input", () => autoCalcQpRates("purRate"));
  if (qpGst) qpGst.addEventListener("input", () => autoCalcQpRates("gst"));
  if (qpSellingPct) qpSellingPct.addEventListener("input", () => autoCalcQpRates("pct"));
  if (qpSelling) qpSelling.addEventListener("input", () => autoCalcQpRates("selling"));

  overlay.querySelector("#quickAddProductForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "Add Product to Inventory";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Creating Product...`;
    }

    const chosenSupId = safeInt(overlay.querySelector("#qpSupplierId")?.value);
    const purRate = parseFloat(overlay.querySelector("#qpPurRate").value || 0);
    const gstRateVal = parseFloat(overlay.querySelector("#qpGst").value || 18);
    const purRateIncl = Math.round(purRate * (1 + gstRateVal / 100) * 100) / 100;
    const sellingPct = parseFloat(overlay.querySelector("#qpSellingPct")?.value || 0);
    const sellingPriceVal = parseFloat(overlay.querySelector("#qpSelling").value || 0);
    const sellingExcl = sellingPriceVal > 0 
      ? Math.round((sellingPriceVal / (1 + gstRateVal / 100)) * 100) / 100 
      : (purRate > 0 ? (sellingPct > 0 ? Math.round(purRate * (1 + sellingPct / 100) * 100) / 100 : purRate) : 0);
    const finalMrp = sellingPriceVal > 0 
      ? sellingPriceVal 
      : Math.round(sellingExcl * (1 + gstRateVal / 100) * 100) / 100;

    const payload = {
      company_id: targetCompId,
      name: overlay.querySelector("#qpName").value.trim(),
      supplier_id: chosenSupId || null,
      suppliers: chosenSupId ? [{
        supplier_id: chosenSupId,
        is_primary: true,
        purchase_rate: purRate,
        purchase_rate_incl_tax: purRateIncl
      }] : [],
      brand: overlay.querySelector("#qpBrand").value.trim() || null,
      model: overlay.querySelector("#qpModel").value.trim() || null,
      hsn_sac: overlay.querySelector("#qpHsn").value.trim() || null,
      unit_of_measure: overlay.querySelector("#qpUnit").value,
      gst_rate: gstRateVal,
      rack_no: (overlay.querySelector("#qpRackNo")?.value || "").trim() || null,
      weight: parseFloat(overlay.querySelector("#qpWeight").value || 0),
      purchase_rate: purRate,
      purchase_rate_incl_tax: purRateIncl,
      selling_percentage: sellingPct,
      selling_rate: sellingExcl,
      mrp: finalMrp,
      initial_stock: 0,
      current_stock: 0,
      min_stock: parseInt(overlay.querySelector("#qpMinStock").value || 5, 10)
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=product-create`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success && data.product) {
        showToast(data.message || "Product created successfully!", "success");
        overlay.remove();
        if (onProductCreated) onProductCreated(data.product);
      } else {
        showToast(data.error || "Failed to create product", "error");
      }
    } catch (err) {
      showToast("Error creating product: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });
}

async function getSuppliersList(cId) {
  try {
    const activeCId = (typeof getActiveCompId === 'function') ? getActiveCompId() : 1;
    const compId = (cId !== undefined && cId !== null) ? cId : activeCId;
    const compParam = (compId && compId !== 'all') ? `&company_id=${compId}` : (compId === 'all' ? `&company_id=all` : '');
    let list = [];
    const res = await fetch(`${API_BASE}/inventory?action=suppliers-list${compParam}`, { headers: authHeaders() });
    const d = await res.json();
    if (d.success && Array.isArray(d.suppliers) && d.suppliers.length > 0) {
      list = d.suppliers;
    } else {
      const vRes = await fetch(`${API_BASE}/employees?action=dealers-list${compParam}`, { headers: authHeaders() });
      const vData = await vRes.json();
      if (vData.success && Array.isArray(vData.dealers)) {
        list = vData.dealers;
      }
    }
    return list;
  } catch (e) {
    console.warn("getSuppliersList error:", e.message);
    return [];
  }
}

// ═══════════════════════════════════════════════════
// GST TAX TYPE HELPER (IGST vs CGST + SGST)
// ═══════════════════════════════════════════════════
function determineGstTaxType(supplierObj, compId = 1) {
  const compList = window.currentCompanies || (typeof currentCompanies !== 'undefined' ? currentCompanies : []) || [];
  const comp = compList.find(c => String(c.id) === String(compId)) || (compList[0] || {});
  const compState = (comp.state || (window.currentUser?.company_state) || "Andhra Pradesh").trim();
  const compGstin = (comp.gstin || (window.currentUser?.company_gstin) || "").trim().toUpperCase();

  if (!supplierObj) {
    return { isIgst: false, reason: "Intra-State default (Same State)", state: compState };
  }

  const supState = (supplierObj.supply_state || supplierObj.state || "").trim();
  const supGstin = (supplierObj.gstin || "").trim().toUpperCase();

  // 1. Compare 2-digit GSTIN state codes if available
  if (compGstin.length >= 2 && supGstin.length >= 2) {
    const compCode = compGstin.substring(0, 2);
    const supCode = supGstin.substring(0, 2);
    if (/^\d{2}$/.test(compCode) && /^\d{2}$/.test(supCode)) {
      if (compCode !== supCode) {
        return { isIgst: true, reason: `Inter-State: Supplier State Code ${supCode} ≠ Company State Code ${compCode}`, state: supState || `State ${supCode}` };
      } else {
        return { isIgst: false, reason: `Intra-State: Matching State Code (${compCode})`, state: supState || compState };
      }
    }
  }

  // 2. Compare State names
  if (supState) {
    const sLower = supState.toLowerCase();
    const cLower = compState.toLowerCase();
    if (sLower === cLower || sLower === "same state" || sLower.includes("intra") || (cLower.includes("andhra") && sLower.includes("andhra"))) {
      return { isIgst: false, reason: `Intra-State: Same State (${supState})`, state: supState };
    }
    return { isIgst: true, reason: `Inter-State: Supplier (${supState}) differs from Company (${compState})`, state: supState };
  }

  return { isIgst: false, reason: "Intra-State default", state: compState };
}

// ═══════════════════════════════════════════════════
// SHARED PURCHASE SEARCH, SKU PICKER & DISCOUNT HELPERS
// ═══════════════════════════════════════════════════
function matchPurchaseProductSearch(p, rawQuery) {
  if (window.ErpProductSearch && typeof window.ErpProductSearch.match === "function") {
    return window.ErpProductSearch.match(p, rawQuery);
  }
  if (!rawQuery) return true;
  const q = String(rawQuery).toLowerCase().trim();
  if (!q) return true;
  const combined = `${p.display_sku || ""} ${p.sku || ""} ${p.name || ""} ${p.brand || ""} ${p.model || ""} ${p.hsn_sac || ""} ${p.barcode || ""}`.toLowerCase();
  return combined.includes(q);
}

function roundPurchaseMoney(n) {
  return Math.round(((parseFloat(n) || 0) + Number.EPSILON) * 100) / 100;
}

function computePurchaseRowDiscountRupees(qty, rate, discMode = 'flat', discVal = 0) {
  const q = Math.max(0, parseFloat(qty) || 0);
  const r = Math.max(0, parseFloat(rate) || 0);
  const v = Math.max(0, parseFloat(discVal) || 0);
  if ((discMode || 'flat') === 'percent') {
    const pct = Math.min(100, v);
    return Math.max(0, roundPurchaseMoney((q * r * pct) / 100));
  }
  return Math.max(0, roundPurchaseMoney(v));
}

function calculatePurchaseOrderTotals(rowsData = [], overallDiscCfg = {}, roundOffVal = 0, isIntra = true) {
  const scope = (overallDiscCfg.scope || 'before_gst') === 'after_gst' ? 'after_gst' : 'before_gst';
  const ovMode = (overallDiscCfg.mode || 'flat') === 'percent' ? 'percent' : 'flat';
  const ovVal = Math.max(0, parseFloat(overallDiscCfg.value) || 0);

  let totalQty = 0;
  let totalBase = 0;
  let totalItemDiscount = 0;
  let totalPackaging = 0;
  let totalTransport = 0;
  let rawTaxableSum = 0;
  let rawGstSum = 0;
  let rawCgstSum = 0;
  let rawSgstSum = 0;
  let rawItemsTotal = 0;

  const rowResults = rowsData.map(row => {
    const q = parseFloat(row.qty || 0) || 0;
    const r = parseFloat(row.rate || 0) || 0;
    const discMode = (row.discMode || 'flat') === 'percent' ? 'percent' : 'flat';
    const discVal = Math.max(0, parseFloat(row.discVal) || 0);
    const discRupees = computePurchaseRowDiscountRupees(q, r, discMode, discVal);
    const g = parseFloat(row.gstRate !== undefined && row.gstRate !== null ? row.gstRate : 18) || 0;
    const pkg = parseFloat(row.pkg || 0) || 0;
    const trp = parseFloat(row.trp || 0) || 0;
    const lineBase = q * r;
    const taxable = Math.max(0, roundPurchaseMoney(lineBase - discRupees + pkg + trp));

    let cgst = 0, sgst = 0, igst = 0, rowGst = 0;
    if (isIntra) {
      cgst = roundPurchaseMoney(taxable * (g / 200));
      sgst = roundPurchaseMoney(taxable * (g / 200));
      rowGst = roundPurchaseMoney(cgst + sgst);
      rawCgstSum = roundPurchaseMoney(rawCgstSum + cgst);
      rawSgstSum = roundPurchaseMoney(rawSgstSum + sgst);
    } else {
      igst = roundPurchaseMoney(taxable * (g / 100));
      rowGst = igst;
    }

    const lineTot = roundPurchaseMoney(taxable + rowGst);

    totalQty += q;
    totalBase = roundPurchaseMoney(totalBase + lineBase);
    totalItemDiscount = roundPurchaseMoney(totalItemDiscount + discRupees);
    totalPackaging = roundPurchaseMoney(totalPackaging + pkg);
    totalTransport = roundPurchaseMoney(totalTransport + trp);
    rawTaxableSum = roundPurchaseMoney(rawTaxableSum + taxable);
    rawGstSum = roundPurchaseMoney(rawGstSum + rowGst);
    rawItemsTotal = roundPurchaseMoney(rawItemsTotal + lineTot);

    return {
      q, r, lineBase, discMode, discVal, discRupees, g, pkg, trp,
      taxable, cgst, sgst, igst, rowGst, lineTot
    };
  });

  const ovPctBase = scope === 'before_gst' ? rawTaxableSum : rawItemsTotal;
  const rawOvAmt = ovMode === 'percent'
    ? roundPurchaseMoney((ovPctBase * Math.min(100, ovVal)) / 100)
    : roundPurchaseMoney(ovVal);
  const overallDiscountAmount = Math.min(ovPctBase, Math.max(0, rawOvAmt));

  let overallDiscountTaxAdj = 0;
  let netSubtotal = rawItemsTotal;
  let totalGstAmount = rawGstSum;
  let totalCgst = rawCgstSum;
  let totalSgst = rawSgstSum;

  if (scope === 'before_gst' && overallDiscountAmount > 0 && rawTaxableSum > 0) {
    let allocRunning = 0;
    let lastPosIdx = -1;
    rowResults.forEach((it, idx) => {
      if (it.taxable > 0) lastPosIdx = idx;
    });

    let netTaxableSum = 0;
    let netGstSum = 0;
    let netCgstSum = 0;
    let netSgstSum = 0;

    rowResults.forEach((it, idx) => {
      let alloc = 0;
      if (it.taxable > 0) {
        if (idx === lastPosIdx) {
          alloc = roundPurchaseMoney(overallDiscountAmount - allocRunning);
        } else {
          alloc = roundPurchaseMoney(overallDiscountAmount * (it.taxable / rawTaxableSum));
          allocRunning = roundPurchaseMoney(allocRunning + alloc);
        }
      }
      const effTax = Math.max(0, roundPurchaseMoney(it.taxable - alloc));
      netTaxableSum = roundPurchaseMoney(netTaxableSum + effTax);
      if (isIntra) {
        const effCgst = roundPurchaseMoney(effTax * (it.g / 200));
        const effSgst = roundPurchaseMoney(effTax * (it.g / 200));
        netCgstSum = roundPurchaseMoney(netCgstSum + effCgst);
        netSgstSum = roundPurchaseMoney(netSgstSum + effSgst);
        netGstSum = roundPurchaseMoney(netGstSum + roundPurchaseMoney(effCgst + effSgst));
      } else {
        netGstSum = roundPurchaseMoney(netGstSum + roundPurchaseMoney(effTax * (it.g / 100)));
      }
    });

    overallDiscountTaxAdj = roundPurchaseMoney(rawGstSum - netGstSum);
    netSubtotal = Math.max(0, roundPurchaseMoney(netTaxableSum + netGstSum));
    totalGstAmount = netGstSum;
    totalCgst = netCgstSum;
    totalSgst = netSgstSum;
  } else if (scope === 'after_gst' && overallDiscountAmount > 0) {
    netSubtotal = Math.max(0, roundPurchaseMoney(rawItemsTotal - overallDiscountAmount));
  }

  const rOff = parseFloat(roundOffVal || 0) || 0;
  const finalGrand = roundPurchaseMoney(netSubtotal + rOff);

  return {
    rowResults,
    totalQty,
    totalBase,
    totalItemDiscount,
    totalPackaging,
    totalTransport,
    rawTaxableSum,
    rawGstSum,
    rawItemsTotal,
    overallDiscountType: ovMode,
    overallDiscountValue: ovMode === 'percent' ? Math.min(100, ovVal) : ovVal,
    overallDiscountAmount,
    overallDiscountTaxAdj,
    overallDiscountScope: scope,
    netSubtotal,
    totalGstAmount,
    totalCgst,
    totalSgst,
    finalGrand
  };
}

function renderSelectedPurchaseProductTriggerHtml(p, emptyPlaceholder = "🔍 Search SKU / Product Name, Model, Brand...") {
  if (!p) {
    return `
      <span style="color:var(--text3);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(emptyPlaceholder)}</span>
      <span style="font-size:11px;color:var(--text3);flex-shrink:0;">▼</span>
    `;
  }
  const sku = p.display_sku || p.sku || '';
  const stock = parseInt(p.current_stock, 10) || 0;
  return `
    <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;flex:1;">
      ${sku ? `<span style="font-family:monospace;font-size:10.5px;font-weight:800;background:#ede9fe;color:#6b21a8;padding:1px 5px;border-radius:4px;border:1px solid #c4b5fd;flex-shrink:0;">${esc(sku)}</span>` : ''}
      <span style="font-weight:700;font-size:12px;color:var(--text1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:190px;" title="${esc(p.name)}${p.model ? ' [' + esc(p.model) + ']' : ''}">${esc(p.name)}</span>
      <span style="font-size:10.5px;font-weight:700;color:${stock > 0 ? '#16a34a' : '#dc2626'};background:${stock > 0 ? '#dcfce7' : '#fee2e2'};padding:0 5px;border-radius:4px;flex-shrink:0;">Stock: ${stock}</span>
    </div>
    <span style="font-size:11px;color:var(--text3);flex-shrink:0;">▼</span>
  `;
}

let activePurchasePickerCleanup = null;
function closeActivePurchaseProductFloatingPicker() {
  if (typeof activePurchasePickerCleanup === "function") {
    activePurchasePickerCleanup();
    activePurchasePickerCleanup = null;
  }
  const existing = document.getElementById("mpFloatingProductPickerMenu");
  if (existing) existing.remove();
}

function openPurchaseProductFloatingPicker({
  anchorEl,
  products = [],
  selectedProductId = null,
  allowMultiAdd = true,
  multiAddLabel = "+ Add Selected to List",
  onSelectSingle = null,
  onMultiAdd = null
}) {
  if (!anchorEl) return;

  const prevAnchor = anchorEl.dataset.pickerOpen === "true";
  closeActivePurchaseProductFloatingPicker();
  if (prevAnchor) {
    delete anchorEl.dataset.pickerOpen;
    return;
  }
  anchorEl.dataset.pickerOpen = "true";

  const selectedIds = new Set();
  const menu = document.createElement("div");
  menu.id = "mpFloatingProductPickerMenu";
  menu.style.cssText = "position:fixed;z-index:100060;background:var(--bg-primary,#ffffff);border:1.5px solid var(--primary,#6366f1);border-radius:10px;box-shadow:0 16px 40px rgba(15,23,42,0.25);display:flex;flex-direction:column;overflow:hidden;max-height:410px;";

  menu.innerHTML = `
    <div style="padding:8px 10px;background:var(--bg-secondary,#f8fafc);border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
      <div style="display:flex;align-items:center;gap:6px;">
        <input type="text" id="mpPickerSearchInp" class="form-input" placeholder="🔍 Search SKU (sku-001, sku1, 1), Name, Brand, Model, HSN..." style="flex:1;padding:6px 10px;font-size:12.5px;font-weight:600;border-radius:6px;" autocomplete="off">
        <button type="button" id="mpPickerCloseBtn" style="background:transparent;border:none;font-size:18px;line-height:1;color:var(--text3);cursor:pointer;padding:2px 6px;" title="Close">&times;</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--text3);flex-wrap:wrap;gap:6px;">
        <span>${allowMultiAdd ? 'Click a row to select it, or tick checkboxes to multi-add' : 'Click a product row to select it'}</span>
        <span id="mpPickerCountText" style="font-weight:700;color:var(--text2);">${products.length} products</span>
      </div>
    </div>
    <div id="mpPickerItemsList" style="overflow-y:auto;max-height:265px;background:var(--bg-primary,#ffffff);"></div>
    ${allowMultiAdd ? `
      <div id="mpPickerFooter" style="display:none;padding:8px 10px;background:var(--bg-secondary,#f8fafc);border-top:1px solid var(--border);justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span id="mpPickerSelectedCount" style="font-weight:800;font-size:12px;color:var(--primary);">0 selected</span>
          <button type="button" id="mpPickerClearSelBtn" class="btn btn-xs btn-outline" style="padding:1px 6px;font-size:11px;">Clear</button>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <label for="mpPickerDefaultQty" style="font-size:11px;font-weight:700;color:var(--text2);margin:0;">Qty:</label>
          <input type="number" id="mpPickerDefaultQty" class="form-input" min="1" value="1" style="width:56px;padding:3px 6px;font-size:12px;font-weight:700;text-align:center;">
          <button type="button" id="mpPickerMultiAddBtn" class="btn btn-primary btn-sm" style="padding:4px 12px;font-size:12px;font-weight:700;">${esc(multiAddLabel)}</button>
        </div>
      </div>
    ` : ''}
  `;

  document.body.appendChild(menu);

  function positionMenu() {
    if (!document.body.contains(anchorEl) || !document.body.contains(menu)) {
      closeActivePurchaseProductFloatingPicker();
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 500), Math.min(640, window.innerWidth - 20));
    let left = rect.left;
    if (left + width > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - width - 10);
    }
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    menu.style.width = `${width}px`;
    menu.style.left = `${left}px`;
    if (spaceBelow < 280 && spaceAbove > spaceBelow) {
      menu.style.top = "auto";
      menu.style.bottom = `${window.innerHeight - rect.top + 4}px`;
    } else {
      menu.style.bottom = "auto";
      menu.style.top = `${rect.bottom + 4}px`;
    }
  }

  positionMenu();

  const searchInp = menu.querySelector("#mpPickerSearchInp");
  const listEl = menu.querySelector("#mpPickerItemsList");
  const countEl = menu.querySelector("#mpPickerCountText");
  const footerEl = menu.querySelector("#mpPickerFooter");
  const selCountEl = menu.querySelector("#mpPickerSelectedCount");
  const multiAddBtn = menu.querySelector("#mpPickerMultiAddBtn");

  function syncMultiFooter() {
    if (!allowMultiAdd || !footerEl || !selCountEl) return;
    const cnt = selectedIds.size;
    if (cnt > 0) {
      footerEl.style.display = "flex";
      selCountEl.textContent = `✓ ${cnt} product${cnt === 1 ? '' : 's'} selected`;
      if (multiAddBtn) multiAddBtn.textContent = `+ Add ${cnt} Selected`;
    } else {
      footerEl.style.display = "none";
    }
  }

  let currentFiltered = [];

  function renderList(q = "") {
    currentFiltered = (window.ErpProductSearch && typeof window.ErpProductSearch.filterAndSort === "function")
      ? window.ErpProductSearch.filterAndSort(products || [], q)
      : (products || []).filter(p => matchPurchaseProductSearch(p, q));
    if (countEl) countEl.textContent = `${currentFiltered.length} product${currentFiltered.length === 1 ? '' : 's'}`;

    if (currentFiltered.length === 0) {
      listEl.innerHTML = `
        <div style="padding:18px;text-align:center;color:var(--text3);font-size:12px;">
          ❌ No matching products found for "${esc(q)}".<br>
          <span style="font-size:11px;color:var(--text2);margin-top:4px;display:inline-block;">Tip: Search by SKU (e.g. SKU-001, sku1, 1), Product Name, Brand, Model, or HSN.</span>
        </div>
      `;
      return;
    }

    listEl.innerHTML = currentFiltered.map(p => {
      const sku = p.display_sku || p.sku || '';
      const hsn = p.hsn_sac || p.hsn_code || '';
      const purRate = parseFloat(p.purchase_rate || 0);
      const stock = parseInt(p.current_stock, 10) || 0;
      const isSelectedRow = String(p.id) === String(selectedProductId || '');
      const isChecked = selectedIds.has(String(p.id));
      const modelStr = p.model ? ` [${p.model}]` : '';

      return `
        <div class="mp-prod-dd-item" data-id="${p.id}" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--border-light,#f1f5f9);cursor:pointer;background:${(isChecked || isSelectedRow) ? 'rgba(99,102,241,0.08)' : 'transparent'};transition:background 0.12s ease;">
          <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;">
            ${allowMultiAdd ? `<input type="checkbox" class="mp-dd-chk" data-id="${p.id}" ${isChecked ? 'checked' : ''} style="cursor:pointer;accent-color:var(--primary);width:16px;height:16px;flex-shrink:0;">` : ''}
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${sku ? `<span style="font-family:monospace;font-size:11px;font-weight:800;background:#ede9fe;color:#6b21a8;padding:1px 6px;border-radius:4px;border:1px solid #c4b5fd;">${esc(sku)}</span>` : ''}
                <span style="font-weight:700;font-size:13px;color:var(--text1);">${esc(p.name)}</span>
                ${modelStr ? `<span style="font-size:11.5px;color:var(--primary);font-weight:700;">${esc(modelStr)}</span>` : ''}
              </div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px;display:flex;gap:12px;flex-wrap:wrap;">
                ${p.brand ? `<span>Brand: <strong>${esc(p.brand)}</strong></span>` : ''}
                ${hsn ? `<span>HSN: ${esc(hsn)}</span>` : ''}
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;margin-left:8px;">
            <div style="text-align:right;">
              <div style="font-weight:700;font-size:13px;color:var(--text1);">${purRate > 0 ? formatCurrency(purRate) : '₹0.00'}</div>
              <div style="font-size:10.5px;font-weight:700;color:${stock > 0 ? 'var(--success, #16a34a)' : '#dc2626'};">
                Stock: ${stock}
              </div>
            </div>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".mp-prod-dd-item").forEach(rowEl => {
      const pIdStr = String(rowEl.dataset.id);
      const chk = rowEl.querySelector(".mp-dd-chk");
      const prodObj = (products || []).find(x => String(x.id) === pIdStr);

      if (chk) {
        chk.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (chk.checked) {
            selectedIds.add(pIdStr);
            rowEl.style.background = "rgba(99,102,241,0.08)";
          } else {
            selectedIds.delete(pIdStr);
            rowEl.style.background = "transparent";
          }
          syncMultiFooter();
        });
      }

      rowEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (ev.target.classList.contains("mp-dd-chk")) return;
        if (prodObj && typeof onSelectSingle === "function") {
          onSelectSingle(prodObj);
          closeActivePurchaseProductFloatingPicker();
        }
      });
    });

    syncMultiFooter();
  }

  renderList("");

  let mpPickerSearchTimer = null;
  searchInp?.addEventListener("input", () => {
    clearTimeout(mpPickerSearchTimer);
    mpPickerSearchTimer = setTimeout(() => renderList(searchInp.value), 300);
  });

  searchInp?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      clearTimeout(mpPickerSearchTimer);
      renderList(searchInp.value);
      if (currentFiltered.length === 1 && typeof onSelectSingle === "function") {
        onSelectSingle(currentFiltered[0]);
        closeActivePurchaseProductFloatingPicker();
      }
    } else if (ev.key === "Escape") {
      clearTimeout(mpPickerSearchTimer);
      closeActivePurchaseProductFloatingPicker();
    }
  });

  menu.querySelector("#mpPickerCloseBtn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    closeActivePurchaseProductFloatingPicker();
  });

  menu.querySelector("#mpPickerClearSelBtn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    selectedIds.clear();
    renderList(searchInp?.value || "");
  });

  multiAddBtn?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const chosen = Array.from(selectedIds)
      .map(idStr => (products || []).find(p => String(p.id) === String(idStr)))
      .filter(Boolean);
    const qty = Math.max(1, parseInt(menu.querySelector("#mpPickerDefaultQty")?.value, 10) || 1);
    if (chosen.length > 0 && typeof onMultiAdd === "function") {
      onMultiAdd(chosen, qty);
      closeActivePurchaseProductFloatingPicker();
    }
  });

  const handleOutsideClick = (ev) => {
    if (!menu.contains(ev.target) && !anchorEl.contains(ev.target)) {
      closeActivePurchaseProductFloatingPicker();
    }
  };
  const handleKeyDown = (ev) => {
    if (ev.key === "Escape") closeActivePurchaseProductFloatingPicker();
  };
  const handleViewportChange = () => positionMenu();

  setTimeout(() => {
    document.addEventListener("click", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    searchInp?.focus();
  }, 0);

  activePurchasePickerCleanup = () => {
    delete anchorEl.dataset.pickerOpen;
    document.removeEventListener("click", handleOutsideClick);
    document.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("resize", handleViewportChange);
    window.removeEventListener("scroll", handleViewportChange, true);
  };
}

// ═══════════════════════════════════════════════════
// MULTI-PRODUCT PURCHASE ENTRY MODAL
// ═══════════════════════════════════════════════════
async function openMultiPurchaseEntryModal(onSuccessCallback, editPurchase = null) {
  const isEdit = !!(editPurchase && editPurchase.id);
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const compId = isEdit ? (editPurchase.company_id || getActiveCompId()) : getActiveCompId();
  const targetCompId = (compId && compId !== 'all') ? compId : 1;
  const suppliers = await getSuppliersList(targetCompId);
  let loadedProducts = [];

  try {
    const res = await fetch(`${API_BASE}/inventory?action=products&company_id=${targetCompId}`, { headers: authHeaders() });
    const d = await res.json();
    if (d.success) loadedProducts = d.products || [];
  } catch (e) {}

  let initialRoundOff = 0;
  let initialTaxType = (isEdit && editPurchase.tax_type) ? editPurchase.tax_type : null;
  let initialGrandTotal = 0;
  const initialOvDiscType = (isEdit && editPurchase.overall_discount_type) ? editPurchase.overall_discount_type : 'flat';
  const initialOvDiscVal = (isEdit && editPurchase.overall_discount_value !== undefined && editPurchase.overall_discount_value !== null)
    ? (parseFloat(editPurchase.overall_discount_value) || 0)
    : ((isEdit && parseFloat(editPurchase.overall_discount_amount || 0) > 0) ? parseFloat(editPurchase.overall_discount_amount) : 0);
  const initialOvDiscScope = (isEdit && editPurchase.overall_discount_scope) ? editPurchase.overall_discount_scope : 'before_gst';

  if (isEdit) {
    if (editPurchase.round_off !== undefined && editPurchase.round_off !== null && parseFloat(editPurchase.round_off) !== 0) {
      initialRoundOff = parseFloat(editPurchase.round_off) || 0;
    } else if (editPurchase.grand_total || editPurchase.total_amount) {
      const targetBilled = parseFloat(editPurchase.grand_total || editPurchase.total_amount || 0);
      initialGrandTotal = targetBilled;
      let calculatedItemsSubtotal = 0;
      (editPurchase.items || []).forEach(it => {
        const q = parseFloat(it.quantity) || 1;
        const r = parseFloat(it.rate) || 0;
        const disc = parseFloat(it.discount || 0);
        const pkg = parseFloat(it.packaging_charges) || 0;
        const trp = parseFloat(it.transport_expenses) || 0;
        const g = parseFloat(it.gst_rate !== undefined && it.gst_rate !== null ? it.gst_rate : 18) || 0;
        const taxable = Math.max(0, (q * r) - disc + pkg + trp);
        const lineTot = Math.round((taxable * (1 + g / 100)) * 100) / 100;
        const rowTot = (it.total && Math.abs(parseFloat(it.total) - lineTot) <= 0.05) ? parseFloat(it.total) : lineTot;
        calculatedItemsSubtotal += rowTot;
      });
      const ovAmtEdit = parseFloat(editPurchase.overall_discount_amount || 0) || 0;
      const ovTaxAdjEdit = parseFloat(editPurchase.overall_discount_tax_adj || 0) || 0;
      calculatedItemsSubtotal = Math.round((calculatedItemsSubtotal - ovAmtEdit - ovTaxAdjEdit) * 100) / 100;
      const diff = targetBilled - calculatedItemsSubtotal;
      // Universal rounding difference (typically within +/- ₹5)
      if (Math.abs(diff) > 0.005 && Math.abs(diff) < 5) {
        initialRoundOff = Math.round(diff * 100) / 100;
      }
    }
  }

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:1460px;width:97vw;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;">
      <div class="modal-header">
        <div>
          <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">
            ${isEdit ? `✏️ Edit Purchase Entry & Stock Receipt (Bill #${esc(editPurchase.purchase_invoice_no || editPurchase.bill_number || '')})` : `📝 Multi-Product Purchase Entry & Stock Receipt`}
          </h3>
          ${isEdit ? `<div style="font-size:12px;color:var(--warning);margin-top:3px;font-weight:500;">⚠️ In edit mode: Updating will adjust inventory stock levels and recalculate bill totals.</div>` : ''}
        </div>
        <button class="modal-close closeMpModal">&times;</button>
      </div>

      <form id="multiPurchaseForm" style="display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden;">
        <div class="modal-body" style="padding:18px 20px;overflow-y:auto;flex:1;">
          <div class="form-grid" style="grid-template-columns:1.4fr 1.15fr 1.1fr 1fr 1.2fr;gap:12px 14px;margin-bottom:12px;background:var(--bg-primary);padding:14px 18px;border-radius:10px;border:1px solid var(--border);">
            <div class="form-group" style="margin-bottom:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <label class="form-label" style="font-size:12px;font-weight:600;margin:0;">Select Primary Supplier *</label>
                <button type="button" class="btn btn-xs btn-outline" id="mpQuickSupBtn" style="padding:1px 6px;font-size:11px;">+ New</button>
              </div>
              <select id="mpSupplierId" class="form-select" style="padding:6px 10px;font-size:13px;" required>
                <option value="">-- Select Supplier --</option>
                ${suppliers.map(s => `<option value="${s.id}" ${(isEdit && editPurchase.supplier_id == s.id) ? 'selected' : ''}>${esc(s.legal_name)} ${s.trade_name ? `(${esc(s.trade_name)})` : ''}</option>`).join("")}
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <label class="form-label" style="font-size:12px;font-weight:600;margin:0;" title="Select Intra-State (CGST+SGST) or Inter-State (IGST) matching your invoice">Tax Treatment *</label>
                <span id="mpTaxBadge" class="badge" style="font-size:10px;padding:1px 6px;font-weight:700;">Auto</span>
              </div>
              <select id="mpTaxTypeSel" class="form-select" style="padding:6px 10px;font-size:12.5px;font-weight:600;">
                <option value="intra" ${(initialTaxType === 'intra') ? 'selected' : ''}>🌿 Intra-State (CGST + SGST)</option>
                <option value="inter" ${(initialTaxType === 'inter') ? 'selected' : ''}>⚡ Inter-State (IGST)</option>
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:4px;">Supplier Invoice / Bill No.</label>
              <input type="text" id="mpBillNo" class="form-input" placeholder="e.g. AGRSIAP2627/0044" style="padding:6px 10px;font-size:13px;" value="${isEdit ? esc(editPurchase.purchase_invoice_no || editPurchase.bill_number || '') : ''}">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:4px;">Invoice Date</label>
              <input type="date" id="mpDate" class="form-input" style="padding:6px 10px;font-size:13px;" value="${isEdit ? (editPurchase.purchase_date || new Date().toISOString().split('T')[0]) : new Date().toISOString().split('T')[0]}">
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:12px;font-weight:600;margin-bottom:4px;">Attach Supplier Invoice PDF/Image</label>
              <input type="file" id="mpFileInp" class="form-input" style="padding:4px 8px;font-size:12px;" accept="image/*,.pdf">
              <input type="hidden" id="mpFileBase64" value="">
              ${isEdit && (editPurchase.has_bill_doc || editPurchase.attachments_json) ? `<div style="font-size:11px;color:var(--text2);margin-top:2px;">📎 Existing document attached. Choose file only to replace it.</div>` : ''}
            </div>
          </div>

          <!-- PAYMENT & INTEREST SETTINGS -->
          <div class="form-grid" style="grid-template-columns:1fr 1fr 1fr 1fr;gap:12px 16px;margin-bottom:14px;background:var(--bg-card, #f8fafc);padding:12px 18px;border-radius:8px;border:1px solid var(--border);">
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:600;margin-bottom:3px;">Paid Amount (₹)</label>
              <input type="number" step="0.01" id="mpPaidAmt" class="form-input" placeholder="Leave blank if fully paid" style="padding:5px 8px;font-size:12.5px;" value="${isEdit && editPurchase.paid_amount !== null && editPurchase.paid_amount !== undefined ? editPurchase.paid_amount : ''}">
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:600;margin-bottom:3px;">Interest Rate (%)</label>
              <input type="number" step="0.01" id="mpInterestRate" class="form-input" placeholder="e.g. 1.5" style="padding:5px 8px;font-size:12.5px;" value="${isEdit && editPurchase.interest_rate !== null && editPurchase.interest_rate !== undefined ? editPurchase.interest_rate : ''}">
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:600;margin-bottom:3px;">Interest Frequency</label>
              <select id="mpInterestFreq" class="form-select" style="padding:5px 8px;font-size:12.5px;">
                <option value="monthly" ${isEdit && editPurchase.interest_frequency === 'monthly' ? 'selected' : ''}>Monthly</option>
                <option value="daily" ${isEdit && editPurchase.interest_frequency === 'daily' ? 'selected' : ''}>Daily</option>
                <option value="yearly" ${isEdit && editPurchase.interest_frequency === 'yearly' ? 'selected' : ''}>Yearly</option>
              </select>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:11.5px;font-weight:600;margin-bottom:3px;">Payment Due Date</label>
              <input type="date" id="mpDueDate" class="form-input" style="padding:5px 8px;font-size:12.5px;" value="${isEdit && editPurchase.due_date ? editPurchase.due_date : ''}">
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
            <h4 style="font-size:14px;font-weight:700;color:var(--text1);margin:0;">📦 Purchase Items List</h4>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <button type="button" class="btn btn-xs btn-primary" id="mpHeaderMultiSearchBtn" style="font-size:12px;">🔍 Quick Search &amp; Multi-Select Products</button>
              <button type="button" class="btn btn-xs btn-outline" id="mpAddQuickProdHeaderBtn" style="font-size:12px;">✨ + Create New Product in Catalog</button>
            </div>
          </div>

          <style>
            .mp-entry-table th, .mp-entry-table td {
              padding: 6px 7px !important;
              vertical-align: middle !important;
            }
            .mp-entry-table tfoot td {
              border-top: 2px solid var(--border) !important;
              background: var(--bg-secondary,#f1f5f9) !important;
              vertical-align: middle !important;
            }
            .mp-entry-table input[type=number]::-webkit-inner-spin-button,
            .mp-entry-table input[type=number]::-webkit-outer-spin-button {
              -webkit-appearance: none !important;
              margin: 0 !important;
            }
            .mp-entry-table input[type=number] {
              -moz-appearance: textfield !important;
              appearance: textfield !important;
            }
            .mp-entry-table .form-input {
              box-sizing: border-box !important;
              border-radius: 6px !important;
              transition: width 0.12s ease;
            }
          </style>

          <div class="table-container" id="mpTableContainer" style="max-height:400px;overflow-y:auto;overflow-x:auto;border:1px solid var(--border);border-radius:8px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,0.05);scroll-behavior:smooth;scroll-padding-bottom:60px;">
            <table class="data-table mp-entry-table" style="font-size:12.5px;width:100%;min-width:1360px;border-collapse:collapse;">
              <thead>
                <tr style="background:var(--bg-secondary);">
                  <th style="width:36px;min-width:36px;text-align:center;">S.No</th>
                  <th style="min-width:290px;">Product (SKU / Name / Stock) &amp; Model</th>
                  <th style="min-width:115px;">Serial No.</th>
                  <th style="min-width:70px;text-align:center;">Qty</th>
                  <th style="min-width:115px;text-align:right;" title="Purchase Unit Rate Excl. GST (₹)">Pur Rate (₹)</th>
                  <th style="min-width:130px;text-align:right;" title="Item Discount in ₹ or % deducted from taxable base">Discount (₹ / %)</th>
                  <th style="min-width:75px;text-align:center;">GST %</th>
                  <th style="min-width:90px;text-align:right;" title="Packaging Charges (₹)">Packaging (₹)</th>
                  <th style="min-width:90px;text-align:right;" title="Transport Expenses (₹)">Transport (₹)</th>
                  <th style="min-width:120px;text-align:right;">Line Total (₹)</th>
                  <th style="width:42px;min-width:42px;text-align:center;">Action</th>
                </tr>
              </thead>
              <tbody id="mpItemsTableBody">
              </tbody>
              <tfoot id="mpItemsTableFoot" style="position:sticky;bottom:0;background:var(--bg-secondary,#f8fafc);border-top:2px solid var(--border);box-shadow:0 -2px 6px rgba(0,0,0,0.06);font-size:12px;z-index:2;">
                <tr style="background:var(--bg-secondary,#f8fafc);">
                  <td colspan="3" style="text-align:right;padding:9px 12px;font-weight:800;color:var(--text1);letter-spacing:0.5px;">TOTALS:</td>
                  <td id="mpFootTotalQty" style="text-align:center;padding:9px 6px;font-weight:800;color:var(--text1);font-size:13px;white-space:nowrap;">0</td>
                  <td id="mpFootTotalRate" style="text-align:right;padding:9px 8px;font-weight:800;color:var(--text1);font-size:12px;white-space:nowrap;">₹0.00</td>
                  <td id="mpFootTotalDisc" style="text-align:right;padding:9px 8px;font-weight:700;color:var(--warning);font-size:12px;white-space:nowrap;">₹0.00</td>
                  <td id="mpFootTotalGst" style="text-align:center;padding:7px 6px;">—</td>
                  <td id="mpFootTotalPkg" style="text-align:right;padding:9px 8px;font-weight:700;color:var(--text2);font-size:12px;white-space:nowrap;">₹0.00</td>
                  <td id="mpFootTotalTrp" style="text-align:right;padding:9px 8px;font-weight:700;color:var(--text2);font-size:12px;white-space:nowrap;">₹0.00</td>
                  <td id="mpFootGrandTotal" style="text-align:right;padding:9px 8px;font-weight:800;color:var(--primary);font-size:14px;white-space:nowrap;">₹0.00</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <button type="button" class="btn btn-secondary btn-sm" id="mpAddRowBtn">+ Add Item Row</button>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <!-- Overall Supplier Discount Box -->
              <div style="display:inline-flex;align-items:center;gap:6px;background:var(--bg-primary);border:1px solid var(--border);padding:5px 10px;border-radius:6px;flex-wrap:wrap;" title="Apply extra overall bill/trade/cash discount given by supplier">
                <label for="mpOverallDiscVal" style="font-size:12px;font-weight:700;color:var(--text2);margin:0;white-space:nowrap;">
                  🏷️ Supplier Discount:
                </label>
                <input type="number" step="0.01" min="0" id="mpOverallDiscVal" class="form-input" placeholder="0.00" style="width:76px;padding:3px 6px;font-size:13px;font-weight:700;text-align:right;" value="${initialOvDiscVal > 0 ? initialOvDiscVal : ''}">
                <select id="mpOverallDiscMode" class="form-select" style="width:52px;padding:3px 4px;font-size:12px;font-weight:700;">
                  <option value="flat" ${initialOvDiscType !== 'percent' ? 'selected' : ''}>₹</option>
                  <option value="percent" ${initialOvDiscType === 'percent' ? 'selected' : ''}>%</option>
                </select>
                <select id="mpOverallDiscScope" class="form-select" style="width:auto;padding:3px 6px;font-size:11.5px;font-weight:600;" title="Choose whether overall supplier discount applies before GST or after GST">
                  <option value="before_gst" ${initialOvDiscScope !== 'after_gst' ? 'selected' : ''}>Before GST</option>
                  <option value="after_gst" ${initialOvDiscScope === 'after_gst' ? 'selected' : ''}>After GST</option>
                </select>
                <span id="mpOverallDiscAppliedText" style="font-size:11.5px;font-weight:700;color:var(--warning);white-space:nowrap;">-₹0.00</span>
              </div>

              <!-- Round-off input -->
              <div style="display:inline-flex;align-items:center;gap:6px;background:var(--bg-primary);border:1px solid var(--border);padding:5px 10px;border-radius:6px;">
                <label for="mpRoundOffInp" style="font-size:12px;font-weight:600;color:var(--text2);margin:0;white-space:nowrap;" title="Supplier Rounding Difference">
                  Round-off (₹):
                </label>
                <input type="number" step="0.01" id="mpRoundOffInp" class="form-input" placeholder="0.00" style="width:74px;padding:3px 6px;font-size:13px;font-weight:700;text-align:right;" value="${initialRoundOff !== 0 ? initialRoundOff.toFixed(2) : '0.00'}">
                <button type="button" id="mpAutoRoundBtn" class="btn btn-xs btn-outline" title="Auto-calculate round-off to nearest whole rupee" style="padding:2px 7px;font-size:11px;font-weight:600;">
                  ⚡ Auto
                </button>
              </div>

              <!-- Grand Total Box with Direct Edit Two-Way Sync -->
              <div style="font-size:13px;font-weight:700;color:var(--text1);background:var(--bg-secondary);padding:6px 14px;border-radius:8px;border:1px solid var(--border);display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                <span>Subtotal: <span id="mpItemsSubtotalText" style="color:var(--text2);font-weight:600;font-size:13px;">₹0.00</span></span>
                <span style="color:var(--border);">|</span>
                <div style="display:inline-flex;align-items:center;gap:6px;">
                  <span style="font-size:13px;font-weight:700;color:var(--text1);white-space:nowrap;">Grand Total Billed:</span>
                  <input type="number" step="0.01" id="mpGrandTotalInp" class="form-input" placeholder="0.00" style="width:128px;padding:3px 8px;font-size:14px;font-weight:800;color:var(--primary);text-align:right;border:1.5px solid var(--primary);border-radius:6px;background:var(--bg-primary);" title="Enter physical invoice Grand Total to auto-calculate exact round-off difference">
                </div>
                <span id="mpGstTypeIndicator" style="font-size:11.5px;"></span>
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-secondary closeMpModal" style="padding:8px 18px;">Cancel</button>
          <button type="submit" class="btn btn-primary" style="padding:8px 22px;font-weight:600;">
            ${isEdit ? `💾 Update Purchase Entry & Adjust Stock` : `📥 Save Purchase Entry & Increment Stock`}
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  const closeMpOverlay = () => {
    closeActivePurchaseProductFloatingPicker();
    overlay.remove();
  };
  overlay.querySelectorAll(".closeMpModal").forEach(b => b.addEventListener("click", closeMpOverlay));

  const supSel = overlay.querySelector("#mpSupplierId");
  const taxSel = overlay.querySelector("#mpTaxTypeSel");
  const roundOffInp = overlay.querySelector("#mpRoundOffInp");
  const grandTotalInp = overlay.querySelector("#mpGrandTotalInp");
  const ovDiscValInp = overlay.querySelector("#mpOverallDiscVal");
  const ovDiscModeSel = overlay.querySelector("#mpOverallDiscMode");
  const ovDiscScopeSel = overlay.querySelector("#mpOverallDiscScope");

  function syncTaxTypeFromSupplier(force = false) {
    const selSupId = supSel?.value;
    const selectedSupplier = suppliers.find(s => String(s.id) === String(selSupId));
    const taxInfo = determineGstTaxType(selectedSupplier, targetCompId);
    const badge = overlay.querySelector("#mpTaxBadge");

    if (taxSel && (!taxSel.dataset.manualOverride || force)) {
      taxSel.value = taxInfo.isIgst ? 'inter' : 'intra';
      if (badge) {
        badge.textContent = taxInfo.isIgst ? '⚡ IGST' : '🌿 Intra';
        badge.style.background = taxInfo.isIgst ? '#dbeafe' : '#dcfce7';
        badge.style.color = taxInfo.isIgst ? '#1e40af' : '#166534';
      }
    }
  }

  // Initial tax badge setup
  if (supSel && supSel.value) {
    if (!initialTaxType) {
      syncTaxTypeFromSupplier(true);
    } else {
      const badge = overlay.querySelector("#mpTaxBadge");
      if (badge) {
        badge.textContent = initialTaxType === 'inter' ? '⚡ IGST' : '🌿 Intra';
        badge.style.background = initialTaxType === 'inter' ? '#dbeafe' : '#dcfce7';
        badge.style.color = initialTaxType === 'inter' ? '#1e40af' : '#166534';
      }
    }
  }

  supSel?.addEventListener("change", () => {
    syncTaxTypeFromSupplier(false);
    calcGrandTotal();
  });

  taxSel?.addEventListener("change", () => {
    taxSel.dataset.manualOverride = "true";
    const badge = overlay.querySelector("#mpTaxBadge");
    if (badge) {
      badge.textContent = 'Manual';
      badge.style.background = '#fef3c7';
      badge.style.color = '#92400e';
    }
    calcGrandTotal();
  });

  roundOffInp?.addEventListener("input", () => {
    calcGrandTotal(false);
  });

  ovDiscValInp?.addEventListener("input", () => calcGrandTotal(false));
  ovDiscModeSel?.addEventListener("change", () => calcGrandTotal(false));
  ovDiscScopeSel?.addEventListener("change", () => calcGrandTotal(false));
  overlay.querySelector("#mpPaidAmt")?.addEventListener("input", (e) => {
    e.target.dataset.autoupdated = "false";
  });

  grandTotalInp?.addEventListener("input", () => {
    const subtotalText = overlay.querySelector("#mpItemsSubtotalText")?.textContent || "0";
    const currentSubtotal = parseFloat(subtotalText.replace(/[^\d.-]/g, '') || 0);
    const enteredGrand = parseFloat(grandTotalInp.value || 0);
    if (!isNaN(enteredGrand) && currentSubtotal > 0) {
      const diff = Math.round((enteredGrand - currentSubtotal) * 100) / 100;
      if (roundOffInp) roundOffInp.value = diff.toFixed(2);
      calcGrandTotal(true); // Don't overwrite the grand total input while the user is typing into it
    }
  });

  overlay.querySelector("#mpAutoRoundBtn")?.addEventListener("click", () => {
    calcGrandTotal(false);
    const subtotalText = overlay.querySelector("#mpItemsSubtotalText")?.textContent || "0";
    const currentSubtotal = parseFloat(subtotalText.replace(/[^\d.-]/g, '') || 0);
    const nearestWhole = Math.round(currentSubtotal);
    const diff = Math.round((nearestWhole - currentSubtotal) * 100) / 100;
    if (roundOffInp) {
      roundOffInp.value = diff.toFixed(2);
      calcGrandTotal(false);
    }
  });

  overlay.querySelector("#mpQuickSupBtn").addEventListener("click", () => {
    openSupplierModal(null, (newSup) => {
      if (newSup) {
        suppliers.push(newSup);
        const sel = overlay.querySelector("#mpSupplierId");
        sel.innerHTML = `<option value="">-- Select Supplier --</option>` +
          suppliers.map(s => `<option value="${s.id}">${esc(s.legal_name)} ${s.trade_name ? `(${esc(s.trade_name)})` : ''}</option>`).join("");
        sel.value = newSup.id;
        syncTaxTypeFromSupplier(true);
        calcGrandTotal();
      }
    }, targetCompId);
  });

  const fileInp = overlay.querySelector("#mpFileInp");
  fileInp.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const prepared = await window.prepareSafeUploadDocument(file, {
        mode: "doc_or_image",
        maxDim: 1600,
        quality: 0.84
      });
      overlay.querySelector("#mpFileBase64").value = prepared.dataUrl;
    } catch (err) {
      e.target.value = "";
      showToast(err.message || "Blocked unsafe invoice attachment", "error");
    }
  });

  const tbody = overlay.querySelector("#mpItemsTableBody");
  let itemRowIndex = 0;

  function renderProductOptionsHtml(selectedProdId = null) {
    let opts = `<option value="">-- Select Product --</option>`;
    let found = false;
    loadedProducts.forEach(p => {
      const skuStr = (p.display_sku || p.sku) ? `[${p.display_sku || p.sku}] ` : '';
      const modelStr = p.model ? ` [${p.model}]` : '';
      const brandStr = p.brand ? ` (${p.brand})` : '';
      if (p.id == selectedProdId) found = true;
      opts += `<option value="${p.id}" data-rate="${p.purchase_rate || 0}" data-gst="${p.gst_rate || 18}" data-pkg="${p.packaging_charges || 0}" data-transport="${p.transport_expenses || 0}" data-model="${esc(p.model || '')}" data-serial="${esc(p.serial_no || '')}" ${p.id == selectedProdId ? 'selected' : ''}>${esc(skuStr)}${esc(p.name)}${esc(modelStr)}${esc(brandStr)} - Stock: ${p.current_stock || 0}</option>`;
    });
    if (selectedProdId && !found && isEdit && Array.isArray(editPurchase.items)) {
      const editIt = editPurchase.items.find(x => x.product_id == selectedProdId);
      if (editIt) {
        opts += `<option value="${editIt.product_id}" selected>${esc(editIt.product_name || 'Product #' + editIt.product_id)}</option>`;
      }
    }
    return opts;
  }

  function adjustInputToValue(inp) {
    if (!inp) return;
    const val = (inp.value !== undefined && inp.value !== null) ? String(inp.value) : "";
    const ph = inp.placeholder || "";
    const len = Math.max(val.length, ph.length, 1);

    if (inp.classList.contains("mpQty")) {
      inp.style.width = `max(62px, ${Math.max(len + 2, 4)}ch)`;
    } else if (inp.classList.contains("mpGst")) {
      inp.style.width = `max(66px, ${Math.max(len + 2, 5)}ch)`;
    } else if (inp.classList.contains("mpRate")) {
      inp.style.width = `max(108px, ${Math.max(len + 3, 10)}ch)`;
    } else if (inp.classList.contains("mpDiscountVal")) {
      inp.style.width = `max(66px, ${Math.max(len + 2, 6)}ch)`;
    } else if (inp.classList.contains("mpPackaging") || inp.classList.contains("mpTransport")) {
      inp.style.width = `max(82px, ${Math.max(len + 2, 7)}ch)`;
    } else if (inp.classList.contains("mpSerialNo")) {
      inp.style.width = `max(115px, ${Math.max(len + 3, 11)}ch)`;
    }
  }

  function resolveEditProductStub(prodId) {
    const found = loadedProducts.find(p => String(p.id) === String(prodId));
    if (found) return found;
    if (isEdit && Array.isArray(editPurchase.items)) {
      const it = editPurchase.items.find(x => String(x.product_id) === String(prodId));
      if (it) {
        return {
          id: it.product_id,
          sku: it.sku || '',
          name: it.product_name || ('Product #' + it.product_id),
          model: it.model || '',
          current_stock: 0
        };
      }
    }
    return null;
  }

  function applyProductToRow(tr, prodObj) {
    if (!tr || !prodObj) return;
    const prodSel = tr.querySelector(".mpProdSel");
    const pickerBtn = tr.querySelector(".mpProdPickerBtn");
    const rateInp = tr.querySelector(".mpRate");
    const gstInp = tr.querySelector(".mpGst");
    const packagingInp = tr.querySelector(".mpPackaging");
    const transportInp = tr.querySelector(".mpTransport");
    const modelInp = tr.querySelector(".mpModelInp");

    if (prodSel) prodSel.value = prodObj.id;
    if (pickerBtn) pickerBtn.innerHTML = renderSelectedPurchaseProductTriggerHtml(prodObj);
    if (rateInp && (!rateInp.value || parseFloat(rateInp.value) === 0) && parseFloat(prodObj.purchase_rate || 0) > 0) {
      rateInp.value = prodObj.purchase_rate;
    }
    if (gstInp && prodObj.gst_rate !== undefined && prodObj.gst_rate !== null) {
      gstInp.value = prodObj.gst_rate;
    }
    if (packagingInp && prodObj.packaging_charges && (!packagingInp.value || parseFloat(packagingInp.value) === 0)) {
      packagingInp.value = prodObj.packaging_charges;
    }
    if (transportInp && prodObj.transport_expenses && (!transportInp.value || parseFloat(transportInp.value) === 0)) {
      transportInp.value = prodObj.transport_expenses;
    }
    if (modelInp && prodObj.model) {
      modelInp.value = prodObj.model;
    }
    prodSel?.dispatchEvent(new Event("change"));
  }

  function handleMultiAddProductsToTable(chosenProds = [], defaultQty = 1, targetTr = null) {
    if (!Array.isArray(chosenProds) || chosenProds.length === 0) return;
    let remaining = [...chosenProds];
    if (targetTr) {
      const curSel = targetTr.querySelector(".mpProdSel");
      if (!curSel || !curSel.value) {
        const firstP = remaining.shift();
        const tQtyInp = targetTr.querySelector(".mpQty");
        if (tQtyInp && defaultQty > 1) tQtyInp.value = defaultQty;
        applyProductToRow(targetTr, firstP);
      }
    }
    // Check if there is a single blank placeholder row in the table when triggered from header button
    if (!targetTr && tbody.children.length === 1) {
      const onlyTr = tbody.children[0];
      const onlySel = onlyTr?.querySelector(".mpProdSel");
      if (onlySel && !onlySel.value && remaining.length > 0) {
        const firstP = remaining.shift();
        const oQtyInp = onlyTr.querySelector(".mpQty");
        if (oQtyInp && defaultQty > 1) oQtyInp.value = defaultQty;
        applyProductToRow(onlyTr, firstP);
      }
    }
    remaining.forEach((p, idx) => {
      addRow(
        p.id,
        defaultQty,
        parseFloat(p.purchase_rate || 0) > 0 ? p.purchase_rate : '',
        p.gst_rate !== undefined && p.gst_rate !== null ? p.gst_rate : 18,
        '',
        p.model || '',
        p.packaging_charges || 0,
        p.transport_expenses || 0,
        0,
        idx === remaining.length - 1,
        'flat',
        0
      );
    });
  }

  function addRow(initialProdId = null, initialQty = 1, initialRate = '', initialGst = 18, initialSerial = '', initialModel = '', initialPkg = 0, initialTransport = 0, initialDiscount = 0, autoScroll = false, initialDiscMode = 'flat', initialDiscVal = null) {
    itemRowIndex++;
    const tr = document.createElement("tr");
    tr.id = `mpRow_${itemRowIndex}`;
    const initProd = initialProdId ? resolveEditProductStub(initialProdId) : null;
    const effectiveModel = initialModel || (initProd && initProd.model) || '';
    const effectivePkg = initialPkg !== undefined && initialPkg !== null ? initialPkg : ((initProd && initProd.packaging_charges) || 0);
    const effectiveTransport = initialTransport !== undefined && initialTransport !== null ? initialTransport : ((initProd && initProd.transport_expenses) || 0);
    const effDiscMode = (initialDiscMode || 'flat') === 'percent' ? 'percent' : 'flat';
    const effDiscInputVal = (initialDiscVal !== undefined && initialDiscVal !== null && (parseFloat(initialDiscVal) > 0 || effDiscMode === 'percent'))
      ? (parseFloat(initialDiscVal) || 0)
      : (parseFloat(initialDiscount || 0) || 0);

    tr.innerHTML = `
      <td style="text-align:center;font-weight:600;color:var(--text3);vertical-align:middle;">${tbody.children.length + 1}</td>
      <td style="vertical-align:middle;">
        <div style="display:flex;flex-direction:column;gap:4px;">
          <div style="display:flex;gap:5px;align-items:center;">
            <select class="form-select mpProdSel" style="display:none;">
              ${renderProductOptionsHtml(initialProdId)}
            </select>
            <button type="button" class="form-input mpProdPickerBtn" style="flex:1;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 8px;min-height:31px;cursor:pointer;background:var(--bg-primary);text-align:left;" title="Click to search by SKU, Name, Brand, Model, HSN">
              ${renderSelectedPurchaseProductTriggerHtml(initProd)}
            </button>
            <button type="button" class="btn btn-xs btn-outline mpInlineAddProdBtn" title="Create New Product" style="padding:2px 6px;flex-shrink:0;">+ New</button>
          </div>
          <input type="text" class="form-input mpModelInp" value="${esc(effectiveModel)}" placeholder="Model Name / Spec" style="padding:3px 6px;font-size:11.5px;background:var(--bg-secondary);border:1px solid var(--border);" title="Model Name / Spec">
        </div>
      </td>
      <td style="vertical-align:middle;"><input type="text" class="form-input mpSerialNo" value="${esc(initialSerial)}" placeholder="Serial No" style="padding:4px 8px;font-size:12px;min-width:115px;box-sizing:border-box;"></td>
      <td style="text-align:center;vertical-align:middle;"><input type="number" min="1" class="form-input mpQty" value="${initialQty}" required style="padding:4px 6px;font-size:12px;text-align:center;min-width:62px;box-sizing:border-box;"></td>
      <td style="text-align:right;vertical-align:middle;"><input type="number" step="0.01" class="form-input mpRate" value="${initialRate}" required placeholder="0.00" style="padding:4px 8px;font-size:12px;text-align:right;min-width:108px;box-sizing:border-box;" title="Purchase Unit Rate Excl. GST (₹)"></td>
      <td style="text-align:right;vertical-align:middle;">
        <div style="display:flex;align-items:center;gap:3px;justify-content:flex-end;">
          <input type="number" step="0.01" min="0" class="form-input mpDiscountVal" value="${effDiscInputVal !== 0 ? effDiscInputVal : ''}" placeholder="0.00" style="padding:4px 5px;font-size:12px;text-align:right;min-width:66px;box-sizing:border-box;" title="Item Discount value deducted before GST">
          <select class="form-select mpDiscountMode" style="width:46px;padding:3px 2px;font-size:11.5px;font-weight:700;flex-shrink:0;" title="Discount Type: ₹ (Rupees) or % (Percentage)">
            <option value="flat" ${effDiscMode === 'flat' ? 'selected' : ''}>₹</option>
            <option value="percent" ${effDiscMode === 'percent' ? 'selected' : ''}>%</option>
          </select>
        </div>
        <div class="mpDiscountSub" style="font-size:10px;color:var(--warning);font-weight:700;text-align:right;margin-top:2px;min-height:12px;"></div>
      </td>
      <td style="text-align:center;vertical-align:middle;"><input type="number" step="0.01" class="form-input mpGst" value="${initialGst}" required style="padding:4px 6px;font-size:12px;text-align:center;min-width:66px;box-sizing:border-box;"></td>
      <td style="text-align:right;vertical-align:middle;"><input type="number" step="0.01" class="form-input mpPackaging" value="${effectivePkg}" placeholder="0.00" style="padding:4px 6px;font-size:12px;text-align:right;min-width:82px;box-sizing:border-box;" title="Packaging Charges (₹)"></td>
      <td style="text-align:right;vertical-align:middle;"><input type="number" step="0.01" class="form-input mpTransport" value="${effectiveTransport}" placeholder="0.00" style="padding:4px 6px;font-size:12px;text-align:right;min-width:82px;box-sizing:border-box;" title="Transport Expenses (₹)"></td>
      <td class="mpLineTotal" style="font-weight:700;color:var(--text1);vertical-align:middle;text-align:right;white-space:nowrap;">₹0.00</td>
      <td style="text-align:center;vertical-align:middle;"><button type="button" class="btn btn-xs btn-danger mpDelRowBtn" title="Remove row" style="padding:2px 6px;">&times;</button></td>
    `;

    tbody.appendChild(tr);

    if (autoScroll) {
      requestAnimationFrame(() => {
        setTimeout(() => {
          const tableContainer = overlay.querySelector("#mpTableContainer") || tbody.closest('.table-container') || tbody.parentElement;
          if (tableContainer) {
            tableContainer.scrollTo({
              top: tableContainer.scrollHeight + 500,
              behavior: 'smooth'
            });
          }
          const modalBody = overlay.querySelector('.modal-body') || tbody.closest('.modal-body');
          if (modalBody) {
            const addBtn = overlay.querySelector('#mpAddRowBtn');
            const target = addBtn || tableContainer;
            if (target) {
              const targetRect = target.getBoundingClientRect();
              const mbRect = modalBody.getBoundingClientRect();
              if (targetRect.bottom > mbRect.bottom) {
                modalBody.scrollBy({
                  top: (targetRect.bottom - mbRect.bottom) + 30,
                  behavior: 'smooth'
                });
              }
            }
          }
          tr.style.transition = 'background-color 0.8s ease';
          tr.style.backgroundColor = 'rgba(59, 130, 246, 0.15)';
          setTimeout(() => {
            tr.style.backgroundColor = '';
          }, 1200);

          const pickerBtn = tr.querySelector('.mpProdPickerBtn');
          if (pickerBtn && !initialProdId) {
            try {
              pickerBtn.focus({ preventScroll: true });
            } catch (_) {
              pickerBtn.focus();
            }
          }
        }, 30);
      });
    }

    const prodSel = tr.querySelector(".mpProdSel");
    const pickerBtn = tr.querySelector(".mpProdPickerBtn");
    const serialInp = tr.querySelector(".mpSerialNo");
    const qtyInp = tr.querySelector(".mpQty");
    const rateInp = tr.querySelector(".mpRate");
    const discValInp = tr.querySelector(".mpDiscountVal");
    const discModeSel = tr.querySelector(".mpDiscountMode");
    const discSubEl = tr.querySelector(".mpDiscountSub");
    const gstInp = tr.querySelector(".mpGst");
    const packagingInp = tr.querySelector(".mpPackaging");
    const transportInp = tr.querySelector(".mpTransport");
    const totalTd = tr.querySelector(".mpLineTotal");

    const dynInputs = [serialInp, qtyInp, rateInp, discValInp, gstInp, packagingInp, transportInp];
    dynInputs.forEach(inp => {
      adjustInputToValue(inp);
      inp.addEventListener("input", () => {
        adjustInputToValue(inp);
        calcRowTotal();
      });
    });
    discModeSel?.addEventListener("change", () => calcRowTotal());

    function calcRowTotal() {
      const q = parseFloat(qtyInp.value || 0);
      const r = parseFloat(rateInp.value || 0);
      const discMode = discModeSel?.value || 'flat';
      const discVal = parseFloat(discValInp?.value || 0) || 0;
      const disc = computePurchaseRowDiscountRupees(q, r, discMode, discVal);
      if (discSubEl) {
        const lineBase = q * r;
        if (disc > 0) {
          if (discMode === 'percent') {
            discSubEl.textContent = `= -₹${disc.toFixed(2)}`;
          } else if (lineBase > 0) {
            discSubEl.textContent = `= ${((disc / lineBase) * 100).toFixed(1)}% off`;
          } else {
            discSubEl.textContent = `= -₹${disc.toFixed(2)}`;
          }
        } else {
          discSubEl.textContent = "";
        }
      }

      const g = parseFloat(gstInp.value || 0);
      const pkg = parseFloat(packagingInp.value || 0);
      const t = parseFloat(transportInp.value || 0);
      const taxable = Math.max(0, (q * r) - disc + pkg + t);

      const isIntra = (overlay.querySelector("#mpTaxTypeSel")?.value || 'intra') === 'intra';
      let rowGst = 0;
      if (isIntra) {
        const cgst = Math.round((taxable * (g / 200)) * 100) / 100;
        const sgst = Math.round((taxable * (g / 200)) * 100) / 100;
        rowGst = Math.round((cgst + sgst) * 100) / 100;
      } else {
        rowGst = Math.round((taxable * (g / 100)) * 100) / 100;
      }

      const tot = Math.round((taxable + rowGst) * 100) / 100;
      totalTd.textContent = `₹${tot.toFixed(2)}`;
      calcGrandTotal();
    }

    pickerBtn?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openPurchaseProductFloatingPicker({
        anchorEl: pickerBtn,
        products: loadedProducts,
        selectedProductId: prodSel?.value || null,
        allowMultiAdd: true,
        onSelectSingle: (prod) => applyProductToRow(tr, prod),
        onMultiAdd: (chosen, qty) => handleMultiAddProductsToTable(chosen, qty, tr)
      });
    });

    prodSel.addEventListener("change", () => {
      const opt = prodSel.options[prodSel.selectedIndex];
      const foundP = opt && opt.value ? resolveEditProductStub(opt.value) : null;
      if (pickerBtn) pickerBtn.innerHTML = renderSelectedPurchaseProductTriggerHtml(foundP);
      if (opt && opt.value) {
        if (!rateInp.value || rateInp.value == 0) rateInp.value = opt.dataset.rate || 0;
        gstInp.value = opt.dataset.gst || 18;
        if (opt.dataset.pkg && (!packagingInp.value || packagingInp.value == 0)) {
          packagingInp.value = opt.dataset.pkg;
        }
        if (opt.dataset.transport && (!transportInp.value || transportInp.value == 0)) {
          transportInp.value = opt.dataset.transport;
        }
        const modelInp = tr.querySelector(".mpModelInp");
        if (modelInp) {
          modelInp.value = (foundP && foundP.model) ? foundP.model : (opt.dataset.model || "");
        }
      }
      dynInputs.forEach(adjustInputToValue);
      calcRowTotal();
    });

    tr.querySelector(".mpInlineAddProdBtn").addEventListener("click", () => {
      const curSupId = overlay.querySelector("#mpSupplierId")?.value || null;
      openQuickAddProductModal((newP) => {
        loadedProducts.push(newP);
        tbody.querySelectorAll(".mpProdSel").forEach(sel => {
          const val = sel.value;
          sel.innerHTML = renderProductOptionsHtml(val);
        });
        applyProductToRow(tr, newP);
      }, curSupId);
    });

    tr.querySelector(".mpDelRowBtn").addEventListener("click", () => {
      if (tbody.children.length <= 1) return alert("At least 1 item row required.");
      tr.remove();
      Array.from(tbody.children).forEach((row, idx) => {
        if (row.children[0]) row.children[0].textContent = idx + 1;
      });
      calcGrandTotal();
    });

    calcRowTotal();
  }

  function calcGrandTotal(skipGrandInputSync = false) {
    const isIntra = (overlay.querySelector("#mpTaxTypeSel")?.value || 'intra') === 'intra';
    const trList = Array.from(tbody.querySelectorAll("tr"));
    const rowsData = trList.map(tr => ({
      qty: tr.querySelector(".mpQty")?.value || 0,
      rate: tr.querySelector(".mpRate")?.value || 0,
      discMode: tr.querySelector(".mpDiscountMode")?.value || 'flat',
      discVal: tr.querySelector(".mpDiscountVal")?.value || 0,
      gstRate: tr.querySelector(".mpGst")?.value || 0,
      pkg: tr.querySelector(".mpPackaging")?.value || 0,
      trp: tr.querySelector(".mpTransport")?.value || 0
    }));

    const ovCfg = {
      mode: ovDiscModeSel?.value || 'flat',
      value: ovDiscValInp?.value || 0,
      scope: ovDiscScopeSel?.value || 'before_gst'
    };
    const roundOffVal = parseFloat(roundOffInp?.value || 0) || 0;
    const summary = calculatePurchaseOrderTotals(rowsData, ovCfg, roundOffVal, isIntra);

    trList.forEach((tr, idx) => {
      const resRow = summary.rowResults[idx];
      if (!resRow) return;
      const totalTd = tr.querySelector(".mpLineTotal");
      if (totalTd) totalTd.textContent = `₹${resRow.lineTot.toFixed(2)}`;
      const discSubEl = tr.querySelector(".mpDiscountSub");
      if (discSubEl) {
        if (resRow.discRupees > 0) {
          if (resRow.discMode === 'percent') {
            discSubEl.textContent = `= -₹${resRow.discRupees.toFixed(2)}`;
          } else if (resRow.lineBase > 0) {
            discSubEl.textContent = `= ${((resRow.discRupees / resRow.lineBase) * 100).toFixed(1)}% off`;
          } else {
            discSubEl.textContent = `= -₹${resRow.discRupees.toFixed(2)}`;
          }
        } else {
          discSubEl.textContent = "";
        }
      }
    });

    // Update Footer Totals
    const footQty = overlay.querySelector("#mpFootTotalQty");
    const footRate = overlay.querySelector("#mpFootTotalRate");
    const footDisc = overlay.querySelector("#mpFootTotalDisc");
    const footPkg = overlay.querySelector("#mpFootTotalPkg");
    const footTrp = overlay.querySelector("#mpFootTotalTrp");
    const footGst = overlay.querySelector("#mpFootTotalGst");
    const footGrand = overlay.querySelector("#mpFootGrandTotal");

    if (footQty) footQty.innerHTML = `<span>${summary.totalQty}</span> <span style="font-size:10px;font-weight:normal;color:var(--text3);">NOS</span>`;
    if (footRate) footRate.textContent = `₹${summary.totalBase.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
    if (footDisc) footDisc.textContent = summary.totalItemDiscount > 0 ? `-₹${summary.totalItemDiscount.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}` : `₹0.00`;
    if (footPkg) footPkg.textContent = summary.totalPackaging > 0 ? `₹${summary.totalPackaging.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}` : `₹0.00`;
    if (footTrp) footTrp.textContent = summary.totalTransport > 0 ? `₹${summary.totalTransport.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}` : `₹0.00`;
    if (footGrand) footGrand.textContent = `₹${summary.rawItemsTotal.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;

    const ovAppliedEl = overlay.querySelector("#mpOverallDiscAppliedText");
    if (ovAppliedEl) {
      if (summary.overallDiscountAmount > 0) {
        ovAppliedEl.textContent = summary.overallDiscountTaxAdj > 0
          ? `-₹${summary.overallDiscountAmount.toFixed(2)} (Tax -₹${summary.overallDiscountTaxAdj.toFixed(2)})`
          : `-₹${summary.overallDiscountAmount.toFixed(2)}`;
      } else {
        ovAppliedEl.textContent = `-₹0.00`;
      }
    }

    if (footGst) {
      if (!isIntra) {
        footGst.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
            <span class="badge" style="background:#2563eb;color:#fff;font-weight:700;font-size:10px;padding:2px 7px;border-radius:4px;letter-spacing:0.3px;">
              ⚡ IGST
            </span>
            <span style="font-weight:800;font-size:12.5px;color:#1d4ed8;">₹${summary.totalGstAmount.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
            <span style="font-size:9.5px;color:var(--text3);font-weight:500;">(Inter-State)</span>
          </div>
        `;
      } else {
        footGst.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
            <span class="badge" style="background:#16a34a;color:#fff;font-weight:700;font-size:10px;padding:2px 7px;border-radius:4px;letter-spacing:0.3px;">
              🌿 CGST + SGST
            </span>
            <span style="font-weight:800;font-size:12.5px;color:#15803d;">₹${summary.totalGstAmount.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
            <span style="font-size:9.5px;color:var(--text3);font-weight:600;white-space:nowrap;">
              CGST: ₹${summary.totalCgst.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} | SGST: ₹${summary.totalSgst.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}
            </span>
          </div>
        `;
      }
    }

    const subtotalTextEl = overlay.querySelector("#mpItemsSubtotalText");
    if (subtotalTextEl) subtotalTextEl.textContent = `₹${summary.netSubtotal.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;

    if (grandTotalInp && !skipGrandInputSync) {
      grandTotalInp.value = summary.finalGrand.toFixed(2);
    }

    const paidInp = overlay.querySelector("#mpPaidAmt");
    if (paidInp && (!paidInp.value || paidInp.dataset.autoupdated === "true")) {
      paidInp.value = summary.finalGrand.toFixed(2);
      paidInp.dataset.autoupdated = "true";
    }

    const taxInd = overlay.querySelector("#mpGstTypeIndicator");
    if (taxInd) {
      if (!isIntra) {
        taxInd.innerHTML = `<span class="badge" style="background:#dbeafe;color:#1e40af;border:1px solid #93c5fd;padding:3px 8px;border-radius:4px;font-weight:700;">⚡ IGST: ₹${summary.totalGstAmount.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>`;
      } else {
        taxInd.innerHTML = `<span class="badge" style="background:#dcfce7;color:#166534;border:1px solid #86efac;padding:3px 8px;border-radius:4px;font-weight:700;">🌿 CGST: ₹${summary.totalCgst.toFixed(2)} + SGST: ₹${summary.totalSgst.toFixed(2)} = ₹${summary.totalGstAmount.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</span>`;
      }
    }
  }

  // Populate initial rows: if in edit mode, populate existing purchase items
  if (isEdit && Array.isArray(editPurchase.items) && editPurchase.items.length > 0) {
    editPurchase.items.forEach(it => {
      let itemGst = parseFloat(it.gst_rate);
      const itQty = parseFloat(it.quantity) || 1;
      let itRate = parseFloat(it.rate) || 0;
      const itDisc = parseFloat(it.discount || 0);
      const itDiscMode = it.discount_type || 'flat';
      const itDiscVal = (itDiscMode === 'percent')
        ? (parseFloat(it.discount_value || 0) || 0)
        : ((parseFloat(it.discount_value || 0) > 0) ? parseFloat(it.discount_value) : itDisc);
      const itPkg = parseFloat(it.packaging_charges) || 0;
      const itTrp = parseFloat(it.transport_expenses) || 0;
      const itTaxable = Math.max(0, (itQty * itRate) - itDisc + itPkg + itTrp);
      const itSavedTot = parseFloat(it.total) || 0;

      // Ensure that if it.gst_rate was saved as 18 by mistake, but total matches 5%, we restore 5%
      if (itTaxable > 0 && itSavedTot > 0) {
        const ratio = itSavedTot / itTaxable;
        if (Math.abs(ratio - 1.05) < 0.005) itemGst = 5;
        else if (Math.abs(ratio - 1.12) < 0.005) itemGst = 12;
        else if (Math.abs(ratio - 1.18) < 0.005) itemGst = 18;
        else if (Math.abs(ratio - 1.28) < 0.005) itemGst = 28;
        else if (Math.abs(ratio - 1.00) < 0.005) itemGst = 0;
      }
      if (isNaN(itemGst)) itemGst = 18;

      addRow(
        it.product_id,
        itQty,
        itRate,
        itemGst,
        it.serial_no || '',
        it.model || '',
        itPkg,
        itTrp,
        itDisc,
        false,
        itDiscMode,
        itDiscVal
      );
    });
  } else {
    // Add default single empty row
    addRow();
  }

  overlay.querySelector("#mpHeaderMultiSearchBtn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const headerSearchBtn = overlay.querySelector("#mpHeaderMultiSearchBtn");
    openPurchaseProductFloatingPicker({
      anchorEl: headerSearchBtn,
      products: loadedProducts,
      allowMultiAdd: true,
      onSelectSingle: (prod) => handleMultiAddProductsToTable([prod], 1, null),
      onMultiAdd: (chosen, qty) => handleMultiAddProductsToTable(chosen, qty, null)
    });
  });

  overlay.querySelector("#mpAddRowBtn").addEventListener("click", () => {
    addRow(null, 1, '', 18, '', '', 0, 0, 0, true, 'flat', 0);
  });
  overlay.querySelector("#mpAddQuickProdHeaderBtn").addEventListener("click", () => {
    const curSupId = overlay.querySelector("#mpSupplierId")?.value || null;
    openQuickAddProductModal((newP) => {
      loadedProducts.push(newP);
      tbody.querySelectorAll(".mpProdSel").forEach(sel => {
        const val = sel.value;
        sel.innerHTML = renderProductOptionsHtml(val);
      });
      addRow(newP.id, 1, newP.purchase_rate || 0, newP.gst_rate || 18, '', newP.model || '', newP.packaging_charges || 0, newP.transport_expenses || 0, 0, true, 'flat', 0);
    }, curSupId);
  });

  overlay.querySelector("#multiPurchaseForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : (isEdit ? "💾 Update Purchase Entry & Adjust Stock" : "📦 Record All Purchase Items & Update Inventory");

    const supId = overlay.querySelector("#mpSupplierId").value;
    if (!supId) return alert("Please select a primary supplier.");

    const items = [];
    tbody.querySelectorAll("tr").forEach(tr => {
      const prodId = tr.querySelector(".mpProdSel").value;
      if (prodId) {
        const q = tr.querySelector(".mpQty").value;
        const r = tr.querySelector(".mpRate").value;
        const dMode = tr.querySelector(".mpDiscountMode")?.value || 'flat';
        const dVal = tr.querySelector(".mpDiscountVal")?.value || 0;
        const discRupees = computePurchaseRowDiscountRupees(q, r, dMode, dVal);
        const totalTd = tr.querySelector(".mpLineTotal");
        const lineTotalNum = totalTd ? parseFloat(totalTd.textContent.replace(/[^\d.-]/g, '')) || 0 : 0;
        items.push({
          product_id: prodId,
          model: tr.querySelector(".mpModelInp") ? tr.querySelector(".mpModelInp").value.trim() : null,
          serial_no: tr.querySelector(".mpSerialNo") ? tr.querySelector(".mpSerialNo").value.trim() : null,
          quantity: q,
          rate: r,
          discount: discRupees,
          discount_type: dMode,
          discount_value: parseFloat(dVal) || 0,
          gst_rate: tr.querySelector(".mpGst").value,
          packaging_charges: tr.querySelector(".mpPackaging") ? tr.querySelector(".mpPackaging").value : 0,
          transport_expenses: tr.querySelector(".mpTransport").value,
          total: lineTotalNum
        });
      }
    });

    if (items.length === 0) return alert("Please select at least 1 product.");

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> ${isEdit ? 'Updating Entries...' : 'Saving Entries...'}`;
    }

    const payload = {
      purchase_id: isEdit ? editPurchase.id : undefined,
      company_id: targetCompId,
      supplier_id: supId,
      tax_type: overlay.querySelector("#mpTaxTypeSel")?.value || "intra",
      bill_no: overlay.querySelector("#mpBillNo").value.trim(),
      purchase_date: overlay.querySelector("#mpDate").value,
      subtotal: parseFloat(overlay.querySelector("#mpItemsSubtotalText")?.textContent.replace(/[^\d.-]/g, '') || 0),
      overall_discount_type: ovDiscModeSel?.value || 'flat',
      overall_discount_value: parseFloat(ovDiscValInp?.value || 0) || 0,
      overall_discount_scope: ovDiscScopeSel?.value || 'before_gst',
      round_off: parseFloat(overlay.querySelector("#mpRoundOffInp")?.value || 0) || 0,
      grand_total: parseFloat(overlay.querySelector("#mpGrandTotalInp")?.value || 0) || 0,
      paid_amount: overlay.querySelector("#mpPaidAmt")?.value !== "" ? overlay.querySelector("#mpPaidAmt")?.value : null,
      interest_rate: overlay.querySelector("#mpInterestRate")?.value || 0,
      interest_frequency: overlay.querySelector("#mpInterestFreq")?.value || "monthly",
      due_date: overlay.querySelector("#mpDueDate")?.value || null,
      bill_doc: overlay.querySelector("#mpFileBase64").value || null,
      items
    };

    const targetUrl = isEdit ? `${API_BASE}/inventory?action=multi-purchase-update` : `${API_BASE}/inventory?action=multi-purchase-entry`;

    try {
      const res = await fetch(targetUrl, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const d = await res.json();
      if (d.success) {
        showToast(d.message || (isEdit ? "Purchase entry updated successfully!" : "Multi-product purchase entry recorded!"), "success");
        closeMpOverlay();
        if (onSuccessCallback) onSuccessCallback();
      } else {
        showToast(d.error || (isEdit ? "Purchase update failed" : "Purchase entry failed"), "error");
      }
    } catch (err) {
      showToast("Purchase error: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });
}

// ═══════════════════════════════════════════════════
// DOWNLOAD PURCHASE ENTRY CSV TEMPLATE
// ═══════════════════════════════════════════════════
window.downloadPurchaseEntryTemplateCSV = function(asExcel = false) {
  const headers = [
    "Company", "Supplier Name", "Invoice No", "Invoice Date", "Product Name", "Brand", "Model", "Product Serial No",
    "HSN Code", "Weight (kg)", "Unit", "GST Rate (%)", "Purchase Rate Excl", "Quantity", "Transport Exp", "Selling Price",
    "Paid Amount", "Interest Rate (%)", "Interest Frequency (daily/monthly/yearly)", "Due Date"
  ];

  const compNames = getCompanyNamesForTemplate();
  const basePurchaseSamples = [
    ["Universal Spares", "INV-2026-001", "2026-09-23", "Engine Oil 15W40 5L", "Castrol", "CRB Turbo", "SN-9918231", "84328020", "5.0", "NOS", "5", "1250", "10", "500", " ", "5000", "1.5", "monthly", "2026-10-23"],
    ["Sonalika Motors", "INV-2026-002", "2026-09-23", "Power Tiller 13HP", "Shrachi", "Virat 13hp", "SN-10928374", "84328020", "145.5", "NOS", "5", "100000", "2", "2000", " ", "50000", "12", "yearly", "2027-03-23"]
  ];

  const sampleRows = [];
  compNames.forEach((compName, idx) => {
    const baseRow = basePurchaseSamples[idx % basePurchaseSamples.length];
    sampleRows.push([compName, ...baseRow]);
  });

  if (asExcel && typeof window.XLSX !== "undefined") {
    const ws = window.XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Purchase Entry Template");
    window.XLSX.writeFile(wb, "Purchase_Entry_Template.xlsx");
    showToast("Purchase Entry Excel Template (.xlsx) downloaded!", "success");
    return;
  }

  let csvContent = "data:text/csv;charset=utf-8," + headers.join(",") + "\n";
  sampleRows.forEach(row => {
    csvContent += row.map(val => `"${val}"`).join(",") + "\n";
  });

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", "Purchase_Entry_Template.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast("Purchase Entry CSV Template downloaded!", "success");
};

// ═══════════════════════════════════════════════════
// BULK PURCHASE IMPORT VIA CSV/EXCEL MODAL
// ═══════════════════════════════════════════════════
function openPurchaseImportModal(onSuccessCallback) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px);";

  const compId = getActiveCompId();
  const targetCompId = (compId && compId !== 'all') ? compId : 1;

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:850px;width:95%;background:var(--bg-primary);border-radius:12px;padding:22px;border:1px solid var(--border);box-shadow:0 20px 40px rgba(0,0,0,0.3);max-height:92vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:14px;">
        <h3 style="font-size:17px;font-weight:700;color:var(--text1);margin:0;">📥 Import Purchase Entries via CSV / Excel</h3>
        <button class="btn btn-sm btn-outline closePiModal" style="padding:2px 8px;">&times;</button>
      </div>

      <div style="background:var(--bg-card, #f8fafc);padding:12px 16px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;font-size:12.5px;color:var(--text2);line-height:1.4;">
        Upload a purchase entry spreadsheet file (<strong>.xlsx</strong>, <strong>.xls</strong>, or <strong>.csv</strong>). Rows will be grouped by <strong>Company</strong>, <strong>Supplier Name</strong> and <strong>Invoice No</strong>.<br>
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-xs btn-outline" id="piDlTemplateInModalBtn">📄 Download Sample CSV Template</button>
          <button type="button" class="btn btn-xs btn-primary" id="piDlXlsxTemplateInModalBtn" style="background:#16a34a;border-color:#16a34a;color:#fff;">📊 Download Sample Excel (.xlsx) Template</button>
        </div>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label" style="font-size:12.5px;font-weight:600;">Select Purchase Entry Excel / CSV File *</label>
        <input type="file" id="piCsvFile" class="form-input" accept=".xlsx,.xls,.csv,.txt" style="padding:6px 10px;font-size:13px;">
      </div>

      <div id="piPreviewArea" style="display:none;">
        <h4 style="font-size:14px;font-weight:700;color:var(--text1);margin-bottom:8px;">📊 Spreadsheet Parsed Preview & Invoice Documents</h4>
        <div id="piGroupsContainer" style="display:flex;flex-direction:column;gap:14px;max-height:360px;overflow-y:auto;padding-right:4px;">
        </div>

        ${buildUploadProgressPanelHtml("piUploadProgress")}

        <div style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;background:var(--bg-card);padding:10px 14px;border-radius:8px;border:1px solid var(--border);flex-wrap:wrap;gap:10px;">
          <div style="font-size:13px;font-weight:600;color:var(--text2);" id="piSummaryStats"></div>
          <button type="button" id="confirmPiImportBtn" class="btn btn-primary" style="padding:8px 20px;font-weight:600;">📥 Confirm & Process Bulk Purchase Entries</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  let isPiUploading = false;
  overlay.querySelectorAll(".closePiModal").forEach(b => b.addEventListener("click", () => {
    if (isPiUploading) return;
    overlay.remove();
  }));

  overlay.querySelector("#piDlTemplateInModalBtn").addEventListener("click", () => downloadPurchaseEntryTemplateCSV(false));
  const dlXlsxBtn = overlay.querySelector("#piDlXlsxTemplateInModalBtn");
  if (dlXlsxBtn) {
    dlXlsxBtn.addEventListener("click", () => downloadPurchaseEntryTemplateCSV(true));
  }

  const fileInp = overlay.querySelector("#piCsvFile");
  let parsedGroups = [];
  let piCompletedGroupIdx = 0;
  let piUploadedItems = 0;
  let piTotalPurchases = 0;
  let piTotalProductsCreated = 0;

  fileInp.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    piCompletedGroupIdx = 0;
    piUploadedItems = 0;
    piTotalPurchases = 0;
    piTotalProductsCreated = 0;
    updateUploadProgressPanel(overlay, "piUploadProgress", { visible: false });

    try {
      const { headers, rows } = await parseSpreadsheetFile(file);
      const groupsMap = {};

      for (const { rowObj, rawCols } of rows) {
        const compName = rowObj["company"] || rowObj["companyname"] || null;
        const supName = rowObj["suppliername"] || rowObj["supplier"] || rowObj["dealer"] || rowObj["assignedsupplier"] || "Direct Supplier";
        const invNo = rowObj["invoiceno"] || rowObj["billno"] || rowObj["invoice"] || "INV-BULK";
        const key = `${compName || 'Default'}::${supName}::${invNo}`;

        if (!groupsMap[key]) {
          groupsMap[key] = {
            company_name: compName,
            supplier_name: supName,
            bill_no: invNo,
            invoice_date: rowObj["invoicedate"] || rowObj["date"] || new Date().toISOString().split('T')[0],
            paid_amount: (rowObj["paidamount"] || rowObj["paid"]) !== undefined && (rowObj["paidamount"] || rowObj["paid"]) !== '' ? parseFloat(rowObj["paidamount"] || rowObj["paid"]) : undefined,
            interest_rate: parseFloat(rowObj["interestrate"] || rowObj["interest"] || 0) || 0,
            interest_frequency: rowObj["interestfrequency"] || rowObj["frequency"] || 'monthly',
            due_date: rowObj["duedate"] || rowObj["due"] || null,
            invoice_doc: null,
            items: []
          };
        }

        const pName = rowObj["productname"] || rowObj["name"] || rowObj["product_name"] || rowObj["item"] || rowObj["itemname"] || rowObj["itemdescription"] || rowObj["description"] || rawCols[3] || rawCols[0];
        if (!pName || !pName.trim()) continue;

        groupsMap[key].items.push({
          product_name: pName.trim(),
          brand: rowObj["brand"] || rowObj["brandname"] || null,
          model: rowObj["model"] || rowObj["modelname"] || null,
          serial_no: rowObj["productserialno"] || rowObj["serialno"] || rowObj["serial"] || null,
          hsn_sac: rowObj["hsncode"] || rowObj["hsn"] || rowObj["hsnsac"] || null,
          weight: parseSpreadsheetNumber(rowObj["weight"] || rowObj["weightkg"], 0) || 0,
          unit_of_measure: rowObj["unit"] || "NOS",
          gst_rate: parseSpreadsheetGstRate(getSpreadsheetRowValue(rowObj, ["gstrate", "gstpercentage", "gstpct", "gst", "taxrate", "tax"]), 18),
          purchase_rate: parseSpreadsheetNumber(rowObj["purchaserateexcl"] || rowObj["purchaserate"] || rowObj["rate"], 0) || 0,
          quantity: parseInt(rowObj["quantity"] || rowObj["qty"] || 1, 10) || 1,
          packaging_charges: parseSpreadsheetNumber(rowObj["packagingcharges"] || rowObj["packaging"], 0) || 0,
          transport_expenses: parseSpreadsheetNumber(rowObj["transportexp"] || rowObj["transport"], 0) || 0,
          selling_price: parseSpreadsheetNumber(rowObj["sellingprice"] || rowObj["mrp"], 0) || 0
        });
      }

      parsedGroups = Object.values(groupsMap);
      if (parsedGroups.length === 0) {
        showToast("No valid rows parsed from spreadsheet file.", "warning");
        return;
      }

      renderParsedPreview(parsedGroups);
    } catch (err) {
      showToast("Error parsing file: " + err.message, "error");
    }
  });

  function renderParsedPreview(groups) {
    const previewArea = overlay.querySelector("#piPreviewArea");
    const container = overlay.querySelector("#piGroupsContainer");
    const statsDiv = overlay.querySelector("#piSummaryStats");

    let totalItems = 0;
    let totalGrand = 0;

    container.innerHTML = groups.map((g, gIdx) => {
      let gTotal = 0;
      const rowsHtml = g.items.map(item => {
        const pkg = item.packaging_charges || 0;
        const trans = item.transport_expenses || 0;
        const taxable = (item.quantity * item.purchase_rate) + pkg + trans;
        const lineTot = taxable * (1 + item.gst_rate / 100);
        gTotal += lineTot;
        totalItems++;
        return `
          <tr>
            <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(item.product_name)}</td>
            <td class="col-brand-model" title="${esc((item.brand || '—') + ' / ' + (item.model || '—'))}">
              <div style="font-weight:700;color:var(--text1);font-size:12px;">${esc(item.brand || '—')}</div>
              ${item.model ? `<div class="col-brand-model-wrap" style="font-size:11.5px;color:var(--text3);margin-top:2px;">${esc(item.model)}</div>` : ''}
            </td>
            <td>${esc(item.hsn_sac || '—')}</td>
            <td style="white-space:nowrap;"><span class="badge badge-purple">${item.quantity} ${esc(item.unit_of_measure)}</span></td>
            <td style="white-space:nowrap;">₹${item.purchase_rate.toFixed(2)}</td>
            <td>${item.gst_rate}%</td>
            <td style="font-weight:700;color:var(--text1);white-space:nowrap;">₹${lineTot.toFixed(2)}</td>
          </tr>
        `;
      }).join("");

      totalGrand += gTotal;

      return `
        <div style="background:var(--bg-primary);border:1px solid var(--border);border-radius:8px;padding:12px 16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
            <div>
              <span class="badge badge-primary" style="font-size:12px;font-weight:700;">🚚 ${esc(g.supplier_name)}</span>
              <span style="font-size:12px;color:var(--text2);margin-left:8px;">Invoice: <strong>${esc(g.bill_no)}</strong> | Date: ${g.invoice_date}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <label style="font-size:11.5px;font-weight:600;color:var(--text2);white-space:nowrap;">📎 Invoice Doc:</label>
              <input type="file" class="piGroupDocInp" data-gidx="${gIdx}" accept="image/*,.pdf" style="font-size:11px;max-width:200px;">
            </div>
          </div>

          <div style="overflow-x:auto;-webkit-overflow-scrolling:touch;width:100%;margin-bottom:10px;border-radius:6px;border:1px solid var(--border);">
            <table class="data-table" style="font-size:11.5px;width:100%;min-width:600px;margin:0;">
              <thead>
                <tr style="background:var(--bg-secondary);">
                  <th class="col-prod-name">Product Name</th>
                  <th class="col-brand-model">Brand / Model</th>
                  <th>HSN</th>
                  <th>Qty</th>
                  <th>Pur Rate (Excl)</th>
                  <th>GST %</th>
                  <th>Line Total</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(170px, 1fr));gap:10px;padding:10px 12px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--border);">
            <div>
              <label style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.4px;">PAID AMOUNT (₹)</label>
              <input type="number" class="form-input piPaidAmtInp" data-gidx="${gIdx}" value="${g.paid_amount !== undefined && g.paid_amount !== null && !isNaN(g.paid_amount) ? g.paid_amount : '0.00'}" step="0.01" min="0" placeholder="0.00" style="padding:6px 10px;font-size:12.5px;width:100%;box-sizing:border-radius:6px;background:var(--bg-primary);">
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.4px;">INTEREST RATE (%)</label>
              <input type="number" class="form-input piIntRateInp" data-gidx="${gIdx}" value="${g.interest_rate !== undefined && g.interest_rate !== null && !isNaN(g.interest_rate) ? g.interest_rate : '0.00'}" step="0.01" min="0" placeholder="0.00" style="padding:6px 10px;font-size:12.5px;width:100%;box-sizing:border-radius:6px;background:var(--bg-primary);">
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.4px;">INTEREST FREQUENCY</label>
              <select class="form-input piIntFreqInp" data-gidx="${gIdx}" style="padding:6px 10px;font-size:12.5px;width:100%;box-sizing:border-radius:6px;background:var(--bg-primary);">
                <option value="monthly" ${(g.interest_frequency || 'monthly').toLowerCase() === 'monthly' ? 'selected' : ''}>Monthly</option>
                <option value="daily" ${(g.interest_frequency || '').toLowerCase() === 'daily' ? 'selected' : ''}>Daily</option>
                <option value="yearly" ${(g.interest_frequency || '').toLowerCase() === 'yearly' ? 'selected' : ''}>Yearly</option>
              </select>
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:700;color:var(--text2);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.4px;">PAYMENT DUE DATE</label>
              <input type="date" class="form-input piDueDateInp" data-gidx="${gIdx}" value="${g.due_date || ''}" style="padding:6px 10px;font-size:12.5px;width:100%;box-sizing:border-radius:6px;background:var(--bg-primary);">
            </div>
          </div>

          <div style="text-align:right;font-size:12.5px;font-weight:700;color:var(--success);margin-top:8px;">
            Subtotal Invoice Total: ₹${gTotal.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}
          </div>
        </div>
      `;
    }).join("");

    const uniqueSuppliersCount = new Set(groups.map(g => (g.supplier_name || '').toString().trim().toLowerCase())).size;
    statsDiv.innerHTML = `Suppliers: <strong>${uniqueSuppliersCount}</strong> (${groups.length} Invoices) | Total Items: <strong>${totalItems}</strong> | Grand Billed: <strong style="color:var(--primary);">₹${totalGrand.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</strong>`;
    previewArea.style.display = "block";

    container.querySelectorAll(".piGroupDocInp").forEach(inp => {
      inp.addEventListener("change", async (evt) => {
        const gIdx = evt.target.dataset.gidx;
        const file = evt.target.files[0];
        if (!file) return;
        try {
          const prepared = await window.prepareSafeUploadDocument(file, {
            mode: "doc_or_image",
            maxDim: 1600,
            quality: 0.84
          });
          parsedGroups[gIdx].invoice_doc = prepared.dataUrl;
        } catch (err) {
          evt.target.value = "";
          showToast(err.message || "Blocked unsafe invoice file", "error");
        }
      });
    });

    const syncGroupFields = () => {
      overlay.querySelectorAll(".piPaidAmtInp").forEach(inp => {
        const gIdx = parseInt(inp.dataset.gidx, 10);
        if (parsedGroups[gIdx]) parsedGroups[gIdx].paid_amount = parseFloat(inp.value) || 0;
      });
      overlay.querySelectorAll(".piIntRateInp").forEach(inp => {
        const gIdx = parseInt(inp.dataset.gidx, 10);
        if (parsedGroups[gIdx]) parsedGroups[gIdx].interest_rate = parseFloat(inp.value) || 0;
      });
      overlay.querySelectorAll(".piIntFreqInp").forEach(inp => {
        const gIdx = parseInt(inp.dataset.gidx, 10);
        if (parsedGroups[gIdx]) parsedGroups[gIdx].interest_frequency = inp.value;
      });
      overlay.querySelectorAll(".piDueDateInp").forEach(inp => {
        const gIdx = parseInt(inp.dataset.gidx, 10);
        if (parsedGroups[gIdx]) parsedGroups[gIdx].due_date = inp.value || null;
      });
    };

    container.querySelectorAll(".piPaidAmtInp, .piIntRateInp, .piIntFreqInp, .piDueDateInp").forEach(inp => {
      inp.addEventListener("change", syncGroupFields);
      inp.addEventListener("input", syncGroupFields);
    });
  }

  overlay.querySelector("#confirmPiImportBtn").addEventListener("click", async () => {
    if (!parsedGroups || parsedGroups.length === 0) return alert("No parsed groups to import.");
    if (isPiUploading) return;

    const btn = overlay.querySelector("#confirmPiImportBtn");
    const origHtml = btn ? btn.innerHTML : "Confirm & Process Bulk Purchase Entries";

    // Final sync using overlay querySelectorAll (scope-safe!)
    overlay.querySelectorAll(".piPaidAmtInp").forEach(inp => {
      const gIdx = parseInt(inp.dataset.gidx, 10);
      if (parsedGroups[gIdx]) parsedGroups[gIdx].paid_amount = parseFloat(inp.value) || 0;
    });
    overlay.querySelectorAll(".piIntRateInp").forEach(inp => {
      const gIdx = parseInt(inp.dataset.gidx, 10);
      if (parsedGroups[gIdx]) parsedGroups[gIdx].interest_rate = parseFloat(inp.value) || 0;
    });
    overlay.querySelectorAll(".piIntFreqInp").forEach(inp => {
      const gIdx = parseInt(inp.dataset.gidx, 10);
      if (parsedGroups[gIdx]) parsedGroups[gIdx].interest_frequency = inp.value;
    });
    overlay.querySelectorAll(".piDueDateInp").forEach(inp => {
      const gIdx = parseInt(inp.dataset.gidx, 10);
      if (parsedGroups[gIdx]) parsedGroups[gIdx].due_date = inp.value || null;
    });

    const totalItems = parsedGroups.reduce((s, g) => s + (Array.isArray(g.items) ? g.items.length : 0), 0);
    const setPiUi = (uploading, html) => {
      isPiUploading = uploading;
      if (btn) {
        btn.disabled = uploading;
        if (html) btn.innerHTML = html;
      }
      overlay.querySelectorAll(".closePiModal").forEach(cBtn => { cBtn.disabled = uploading; });
    };

    async function sendPurchaseImportRequest(allowNewHsnRates = false) {
      try {
        setPiUi(true, `<i class="fas fa-spinner fa-spin me-1"></i> Uploading 0%...`);
        updateUploadProgressPanel(overlay, "piUploadProgress", {
          visible: true,
          total: totalItems,
          uploaded: piUploadedItems,
          breakdownText: `Invoices: ${piCompletedGroupIdx} / ${parsedGroups.length}`,
          statusText: piCompletedGroupIdx === 0 ? "🔍 Validating purchase HSN rates..." : "🚀 Resuming remaining invoices..."
        });

        if (piCompletedGroupIdx === 0 && !allowNewHsnRates) {
          const preRes = await fetch(`${API_BASE}/inventory?action=bulk-purchase-import`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({
              company_id: targetCompId,
              supplier_groups: parsedGroups.map(g => ({
                items: (g.items || []).map(it => ({ hsn_sac: it.hsn_sac, gst_rate: it.gst_rate, product_name: it.product_name }))
              })),
              allow_new_hsn_rates: false,
              validate_hsn_only: true
            })
          });
          const preData = await preRes.json();
          if (!preRes.ok) throw new Error(preData.error || preData.details || "HSN pre-validation failed");
          if (preData.hsn_rate_confirmation_required && preData.mismatches) {
            setPiUi(false, origHtml);
            updateUploadProgressPanel(overlay, "piUploadProgress", { visible: false });
            showHsnRateMismatchModal(preData.mismatches, async () => {
              await sendPurchaseImportRequest(true);
            });
            return;
          }
        }

        while (piCompletedGroupIdx < parsedGroups.length) {
          const grp = parsedGroups[piCompletedGroupIdx];
          const grpItems = Array.isArray(grp.items) ? grp.items.length : 0;
          const pctNow = totalItems > 0 ? Math.round((piUploadedItems / totalItems) * 100) : 0;
          setPiUi(true, `<i class="fas fa-spinner fa-spin me-1"></i> Uploading ${pctNow}% (${piUploadedItems}/${totalItems})...`);
          updateUploadProgressPanel(overlay, "piUploadProgress", {
            visible: true,
            total: totalItems,
            uploaded: piUploadedItems,
            breakdownText: `Invoices: ${piCompletedGroupIdx} / ${parsedGroups.length}`,
            statusText: `⏳ Recording ${grp.supplier_name || 'Supplier'} (${grp.bill_no || 'Invoice'})...`,
            detailText: `Invoice ${piCompletedGroupIdx + 1} of ${parsedGroups.length}`
          });

          const res = await fetch(`${API_BASE}/inventory?action=bulk-purchase-import`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({
              company_id: targetCompId,
              supplier_groups: [grp],
              allow_new_hsn_rates: allowNewHsnRates,
              skip_hsn_precheck: true
            })
          });
          const d = await res.json();
          if (!res.ok || !d.success) {
            const errMsg = (d.details && (d.error === "Server error" || !d.error)) ? d.details : (d.error || d.details || "Bulk import failed");
            throw new Error(errMsg);
          }

          piCompletedGroupIdx++;
          piUploadedItems += grpItems;
          piTotalPurchases += Number(d.stats?.totalPurchasesCreated ?? 1);
          piTotalProductsCreated += Number(d.stats?.totalProductsCreated || 0);

          const isDone = piCompletedGroupIdx >= parsedGroups.length;
          updateUploadProgressPanel(overlay, "piUploadProgress", {
            visible: true,
            total: totalItems,
            uploaded: piUploadedItems,
            breakdownText: `Invoices: ${piCompletedGroupIdx} / ${parsedGroups.length}`,
            statusText: isDone ? "✅ All purchase entries recorded!" : "⏳ Recording remaining purchase invoices...",
            detailText: isDone ? "Completed" : `Invoice ${piCompletedGroupIdx} of ${parsedGroups.length} done`
          });
        }

        showToast(`Bulk purchase import completed! ${piTotalPurchases} invoice(s), ${piUploadedItems} item(s) processed.`, "success");
        setTimeout(() => {
          isPiUploading = false;
          overlay.remove();
          if (onSuccessCallback) onSuccessCallback();
        }, 450);
      } catch (err) {
        updateUploadProgressPanel(overlay, "piUploadProgress", {
          visible: true,
          total: totalItems,
          uploaded: piUploadedItems,
          breakdownText: `Invoices: ${piCompletedGroupIdx} / ${parsedGroups.length}`,
          isError: true,
          statusText: `❌ Stopped at invoice ${piCompletedGroupIdx + 1}: ${err.message}`,
          detailText: `${Math.max(0, totalItems - piUploadedItems)} item(s) remaining`
        });
        showToast("Import error: " + err.message, "error");
        setPiUi(false, piCompletedGroupIdx > 0 ? `🔁 Retry Remaining (${parsedGroups.length - piCompletedGroupIdx} left)` : origHtml);
      }
    }

    await sendPurchaseImportRequest(false);
  });
}


// ═══════════════ SUBTAB 6: INVENTORY & STOCK ANALYTICS REPORTS ═══════════════
async function loadInventoryReportsSubTab() {
  const subContent = document.getElementById("invSubContent");
  if (!subContent) return;
  const compId = getActiveCompId();

  let activeReportType = "current-stock";
  let activeReportData = [];
  let activeReportSummary = {};

  const reportOptions = [
    { key: "current-stock", name: "📦 Current Stock", desc: "Real-time stock levels, rack locations & low stock alerts" },
    { key: "stock-valuation", name: "💰 Stock Valuation", desc: "Total asset value at purchase cost vs selling price & potential gross margins" },
    { key: "low-stock", name: "⚠️ Low-Stock / Reorder", desc: "Products below minimum threshold requiring fresh stock orders" },
    { key: "product-movement", name: "🔄 Product Movement", desc: "Inward stock receipts vs outward sales movement audit log" },
    { key: "purchase-register", name: "📜 Purchase Register", desc: "Comprehensive log of all supplier bills, purchase invoices & attachments" },
    { key: "supplier-purchase", name: "🏭 Supplier-Wise Purchase", desc: "Aggregated purchase volume, total spend & invoice breakdown by supplier" },
    { key: "product-purchase", name: "🏷️ Product-Wise Purchase", desc: "Total quantities & total expenditure breakdown by product" },
    { key: "serial-history", name: "🔢 Serial-Number History", desc: "Traceability audit trail of serialized equipment & batch numbers" },
    { key: "stock-adjustments", name: "⚖️ Stock Adjustments", desc: "Manual stock corrections, damages, returns & audit adjustments" },
    { key: "dead-slow-stock", name: "🐢 Dead / Slow-Moving", desc: "Items with zero or low movement in last 30/60/90 days tying up capital" }
  ];

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
      <div>
        <h3 style="font-size:18px;font-weight:700;color:var(--text1);margin:0;">📊 Inventory Analytics & Executive Reports</h3>
        <p style="font-size:13px;color:var(--text3);margin-top:2px;">Generate real-time reports for stock levels, valuations, movements, purchases & slow-moving inventory.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" class="btn btn-outline btn-sm" id="printInvReportBtn" data-no-auto-loading="true">🖨️ Print Report</button>
        <button type="button" class="btn btn-primary btn-sm" id="exportInvReportCsvBtn" data-no-auto-loading="true">📥 Export CSV</button>
      </div>
    </div>

    <!-- REPORT TYPE SELECTOR PILLS GRID -->
    <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(200px, 1fr));gap:8px;margin-bottom:20px;">
      ${reportOptions.map(r => `
        <button class="btn inv-report-pill ${r.key === activeReportType ? 'btn-primary' : 'btn-outline'}" data-repkey="${r.key}" style="justify-content:flex-start;text-align:left;padding:8px 12px;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${r.name}
        </button>
      `).join('')}
    </div>

    <!-- CONTROLS & SEARCH BAR -->
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;gap:12px;flex-wrap:wrap;background:var(--bg-secondary);padding:12px 16px;border-radius:8px;border:1px solid var(--border);">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <label style="font-size:13px;font-weight:600;color:var(--text1);">Filter Report:</label>
        <input type="text" id="invReportSearchInput" class="form-input" placeholder="🔍 Search SKU, Product, Supplier..." style="width:240px;height:34px;font-size:13px;">
        <div id="extraReportFilters" style="display:flex;gap:8px;align-items:center;"></div>
      </div>
      <div id="invReportBadgeCount" style="font-size:13px;font-weight:600;color:var(--text2);">
        Loading data...
      </div>
    </div>

    <!-- SUMMARY KPI CARDS CONTAINER -->
    <div id="invReportKpiContainer" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:16px;margin-bottom:20px;">
      <!-- KPI cards rendered dynamically -->
    </div>

    <!-- REPORT TABLE CONTAINER -->
    <div id="invReportPrintArea">
      <div style="display:none;" id="invReportPrintHeader">
        <h2 style="font-size:18px;margin-bottom:4px;" id="invReportPrintTitle">Inventory Report</h2>
        <p style="font-size:12px;color:#666;margin-bottom:16px;" id="invReportPrintSub">Generated on ${new Date().toLocaleDateString('en-IN')}</p>
      </div>
      <div class="table-container">
        <table class="data-table" id="invReportTable">
          <thead id="invReportTHead">
            <!-- Headers rendered dynamically -->
          </thead>
          <tbody id="invReportTBody">
            <tr><td colspan="10" style="text-align:center;padding:30px;"><div class="spinner"></div> Fetching report data...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
        <div id="invReportInfo"></div>
        <div id="invReportPagination" class="pagination"></div>
      </div>
    </div>
  `;

  // Bind report pill switcher events
  subContent.querySelectorAll(".inv-report-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      subContent.querySelectorAll(".inv-report-pill").forEach(b => {
        b.classList.remove("btn-primary");
        b.classList.add("btn-outline");
      });
      btn.classList.remove("btn-outline");
      btn.classList.add("btn-primary");
      activeReportType = btn.dataset.repkey;
      fetchReportData();
    });
  });

  let reportSearchTimer = null;
  const searchInp = document.getElementById("invReportSearchInput");
  if (searchInp) {
    searchInp.addEventListener("input", () => {
      clearTimeout(reportSearchTimer);
      reportSearchTimer = setTimeout(() => reportLoader.reload(1), 300);
    });
  }

  function resolveReportCompanyLabel() {
    if (compId !== 'all' && Array.isArray(window.currentCompanies)) {
      const found = window.currentCompanies.find(c => String(c.id) === String(compId));
      if (found?.name) return found.name;
    }
    if (compId === 'all') return "All Companies (Consolidated)";
    return window.currentUser?.company_name || "Inventory Report";
  }

  async function fetchFullInventoryReport() {
    const daysVal = document.getElementById("slowStockDaysSel")?.value || 30;
    const q = (searchInp?.value || "").trim();
    const url = `${API_BASE}/inventory?action=inventory-reports&type=${encodeURIComponent(activeReportType)}&company_id=${encodeURIComponent(compId)}&days=${encodeURIComponent(daysVal)}&limit=all&search=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: authHeaders() });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || !data || !data.success) {
      throw new Error(data?.error || `Failed to load report (HTTP ${res.status})`);
    }
    return {
      rows: Array.isArray(data.data) ? data.data : [],
      summary: data.summary || {}
    };
  }

  function extractReportTabularData(rows) {
    const fmtNum = (v) => Number(v || 0).toFixed(2);
    const fmtDt = (v) => (v ? formatDate(v) : "—");
    const schemaByType = {
      "current-stock": [
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Product Name", get: r => r.name || "" },
        { label: "Brand", get: r => r.brand || "—" },
        { label: "Model", get: r => r.model || "—" },
        { label: "Assigned Supplier", get: r => r.supplier_name || "Unassigned" },
        { label: "In Stock", get: r => r.current_stock ?? 0 },
        { label: "Unit", get: r => r.unit || "NOS" },
        { label: "Min Level", get: r => r.min_stock ?? 0 },
        { label: "Rack Location", get: r => r.rack_no || "—" },
        { label: "Status", get: r => (Number(r.current_stock || 0) <= 0 ? "Out of Stock" : (Number(r.current_stock || 0) <= Number(r.min_stock || 0) ? "Low Stock" : "In Stock")) }
      ],
      "stock-valuation": [
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Product Name", get: r => r.name || "" },
        { label: "In Stock", get: r => r.current_stock ?? 0 },
        { label: "Purchase Rate (₹)", get: r => fmtNum(r.purchase_rate) },
        { label: "Selling Price (₹)", get: r => fmtNum(r.selling_price) },
        { label: "Cost Valuation (₹)", get: r => fmtNum(r.cost_valuation) },
        { label: "Retail Valuation (₹)", get: r => fmtNum(r.retail_valuation) },
        { label: "Potential Margin (₹)", get: r => fmtNum(r.potential_margin) },
        { label: "Margin %", get: r => `${r.margin_percentage ?? 0}%` }
      ],
      "low-stock": [
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Product Name", get: r => r.name || "" },
        { label: "Brand / Model", get: r => [r.brand, r.model].filter(Boolean).join(" / ") || "—" },
        { label: "Current Stock", get: r => r.current_stock ?? 0 },
        { label: "Min Threshold", get: r => r.min_stock ?? 0 },
        { label: "Deficit Qty", get: r => Math.max(0, Number(r.min_stock || 0) - Number(r.current_stock || 0)) },
        { label: "Assigned Supplier", get: r => r.supplier_name || "Unassigned" },
        { label: "Est. Reorder Cost (₹)", get: r => fmtNum(Math.max(0, Number(r.min_stock || 0) - Number(r.current_stock || 0)) * parseFloat(r.purchase_rate || 0)) }
      ],
      "product-movement": [
        { label: "Date & Time", get: r => fmtDt(r.created_at) },
        { label: "Product Name", get: r => r.product_name || "Product" },
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Type", get: r => String(r.transaction_type || "movement").toUpperCase() },
        { label: "Quantity", get: r => ((r.transaction_type === "receipt" || r.transaction_type === "in") ? `+${Math.abs(r.quantity || 0)}` : `-${Math.abs(r.quantity || 0)}`) },
        { label: "Notes / Reference", get: r => r.notes || "—" },
        { label: "Performed By", get: r => r.user_name || "System" }
      ],
      "purchase-register": [
        { label: "Date", get: r => fmtDt(r.purchase_date || r.created_at) },
        { label: "Bill / Invoice #", get: r => r.purchase_invoice_no || "N/A" },
        { label: "Supplier", get: r => r.supplier_name || "Direct" },
        { label: "Company", get: r => r.company_name || "Default" },
        { label: "Items Count", get: r => r.items_count ?? 1 },
        { label: "Grand Total (₹)", get: r => fmtNum(r.grand_total || r.total_amount) },
        { label: "Bill Attachment", get: r => (r.has_bill_doc ? "Attached" : "—") }
      ],
      "supplier-purchase": [
        { label: "Supplier Legal Name", get: r => r.legal_name || "" },
        { label: "Trade Name", get: r => r.trade_name || "—" },
        { label: "GSTIN", get: r => r.gstin || "Unregistered" },
        { label: "Phone", get: r => r.phone || "—" },
        { label: "Total Purchase Bills", get: r => r.total_bills ?? 0 },
        { label: "Total Spend (₹)", get: r => fmtNum(r.total_spend) },
        { label: "Avg Bill Value (₹)", get: r => fmtNum(r.avg_bill_value) }
      ],
      "product-purchase": [
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Product Name", get: r => r.product_name || "" },
        { label: "Brand", get: r => r.brand || "—" },
        { label: "Times Purchased", get: r => r.total_purchases_count ?? 0 },
        { label: "Total Qty Bought", get: r => r.total_qty_purchased ?? 0 },
        { label: "Avg Purchase Rate (₹)", get: r => fmtNum(r.avg_rate) },
        { label: "Total Expenditure (₹)", get: r => fmtNum(r.total_spend) }
      ],
      "serial-history": [
        { label: "Date", get: r => fmtDt(r.created_at) },
        { label: "Product Name", get: r => r.product_name || "" },
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Type", get: r => String(r.transaction_type || "log").toUpperCase() },
        { label: "Quantity", get: r => r.quantity ?? 0 },
        { label: "Serial / Batch Data", get: r => r.serial_numbers_json || r.notes || "—" },
        { label: "Handled By", get: r => r.user_name || "System" }
      ],
      "stock-adjustments": [
        { label: "Date", get: r => fmtDt(r.created_at) },
        { label: "Product Name", get: r => r.product_name || "" },
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Adjustment Type", get: r => String(r.transaction_type || "adjustment").toUpperCase() },
        { label: "Adjusted Qty", get: r => r.quantity ?? 0 },
        { label: "Notes / Reason", get: r => r.notes || "—" },
        { label: "Adjusted By", get: r => r.user_name || "Admin" }
      ],
      "dead-slow-stock": [
        { label: "SKU", get: r => r.sku || "—" },
        { label: "Product Name", get: r => r.name || "" },
        { label: "Brand", get: r => r.brand || "—" },
        { label: "Supplier", get: r => r.supplier_name || "Unassigned" },
        { label: "Current Stock", get: r => r.current_stock ?? 0 },
        { label: "Purchase Rate (₹)", get: r => fmtNum(r.purchase_rate) },
        { label: "Tied-Up Capital (₹)", get: r => fmtNum(r.tied_capital) },
        { label: "Last Movement", get: r => (r.last_movement_date ? fmtDt(r.last_movement_date) : "No Recent Movement") }
      ]
    };

    function classifyPrintReportCol(label) {
      const k = String(label || "").trim().toLowerCase();
      if (k === "sku" || k === "bill / invoice #" || k === "gstin") return "col-sku";
      if (k === "date" || k === "date & time" || k === "last movement") return "col-date";
      if (k === "unit") return "col-unit";
      if (k === "rack location") return "col-rack";
      if (k === "status" || k === "bill attachment" || k === "type" || k === "adjustment type") return "col-status";
      if (k === "phone" || k === "performed by" || k === "handled by" || k === "adjusted by") return "col-contact";
      if (k === "brand") return "col-brand";
      if (k === "model" || k === "brand / model") return "col-model";
      if (k === "assigned supplier" || k === "supplier" || k === "trade name" || k === "company") return "col-supplier";
      if (
        k.includes("(₹)") ||
        k.endsWith("%") ||
        [
          "in stock",
          "min level",
          "current stock",
          "min threshold",
          "deficit qty",
          "items count",
          "total purchase bills",
          "times purchased",
          "total qty bought",
          "adjusted qty",
          "quantity"
        ].includes(k)
      ) {
        return "col-num";
      }
      return "col-wide";
    }

    const cols = schemaByType[activeReportType];
    if (Array.isArray(cols) && cols.length > 0) {
      return {
        headers: cols.map(c => c.label),
        columns: cols.map(c => ({ label: c.label, cls: classifyPrintReportCol(c.label) })),
        dataRows: (rows || []).map(r => cols.map(c => {
          const val = c.get(r);
          return val !== undefined && val !== null ? val : "";
        }))
      };
    }

    const keys = rows && rows.length > 0
      ? Object.keys(rows[0]).filter(k => typeof rows[0][k] !== "object" || rows[0][k] === null)
      : [];
    return {
      headers: keys,
      columns: keys.map(k => ({ label: k, cls: classifyPrintReportCol(k) })),
      dataRows: (rows || []).map(r => keys.map(k => (r[k] !== undefined && r[k] !== null ? r[k] : "")))
    };
  }

  const printBtn = document.getElementById("printInvReportBtn");
  if (printBtn) {
    printBtn.addEventListener("click", async function () {
      const btn = this;
      if (btn.disabled) return;
      setButtonLoading(btn, true, "Preparing Report...");
      let printWin = null;
      try {
        const repObj = reportOptions.find(o => o.key === activeReportType);
        const compLabel = resolveReportCompanyLabel();
        const headerTitle = document.getElementById("invReportPrintTitle");
        const headerSub = document.getElementById("invReportPrintSub");
        const filterSummary = `Generated on: ${new Date().toLocaleString('en-IN')} | Search Filter: "${searchInp?.value || 'None'}"`;
        if (headerTitle) headerTitle.textContent = `${repObj?.name || 'Inventory Report'} — ${compLabel}`;
        if (headerSub) headerSub.textContent = filterSummary;

        // Open print window synchronously during user gesture so popup blockers do not block it
        printWin = window.open('', '_blank', 'height=760,width=1200');
        if (!printWin) {
          showToast("Please allow popups for this site to print the report.", "warning");
          return;
        }
        printWin.document.open();
        printWin.document.write('<html><body style="font-family:sans-serif;padding:24px;color:#334155;">⏳ Preparing full printable report, please wait...</body></html>');
        printWin.document.close();

        const { rows } = await fetchFullInventoryReport();
        if (!rows || rows.length === 0) {
          try { printWin.close(); } catch (_) {}
          showToast("No records found matching the current filters to print.", "warning");
          return;
        }

        const { headers, columns, dataRows } = extractReportTabularData(rows);
        const colDefs = Array.isArray(columns) && columns.length === headers.length
          ? columns
          : headers.map(h => ({ label: h, cls: "col-wide" }));

        function formatPrintCellHtml(rawVal, colDef) {
          const text = String(rawVal ?? "");
          const safe = esc(text);
          if (colDef && colDef.cls === "col-status") {
            const lower = text.trim().toLowerCase();
            if (lower === "out of stock") return `<span class="rep-pill rep-pill-danger">${safe}</span>`;
            if (lower === "low stock") return `<span class="rep-pill rep-pill-warn">${safe}</span>`;
            if (lower === "in stock" || lower === "attached" || lower === "in" || lower === "receipt") {
              return `<span class="rep-pill rep-pill-ok">${safe}</span>`;
            }
          }
          return safe;
        }

        const pageOrientation = headers.length >= 8 ? "A4 landscape" : "A4 portrait";
        const tableHtml = `
          <div class="rep-table-wrap">
            <table>
              <thead>
                <tr>${colDefs.map(c => `<th class="${esc(c.cls)}">${esc(c.label)}</th>`).join("")}</tr>
              </thead>
              <tbody>
                ${dataRows.map(vals => `<tr>${vals.map((v, idx) => {
                  const colDef = colDefs[idx] || { cls: "col-wide" };
                  return `<td class="${esc(colDef.cls)}">${formatPrintCellHtml(v, colDef)}</td>`;
                }).join("")}</tr>`).join("")}
              </tbody>
            </table>
          </div>
        `;
        const invCompBanner = typeof window.renderPrintCompanyBlock === "function"
          ? window.renderPrintCompanyBlock(
              compId !== 'all' ? compId : compLabel,
              `<div style="font-size:18px;font-weight:800;text-transform:uppercase;">${esc(compLabel)}</div><div style="font-size:13px;font-weight:600;color:#1e293b;margin-top:2px;">${esc(repObj?.name || 'Inventory Report')}</div><div style="font-size:11.5px;color:#475569;margin-top:2px;">${esc(filterSummary)} &bull; Total Records: ${rows.length}</div>`,
              { size: 46 }
            )
          : `<div style="font-size:18px;font-weight:800;">${esc(compLabel)} — ${esc(repObj?.name || 'Inventory Report')}</div><div style="font-size:11.5px;color:#475569;">${esc(filterSummary)}</div>`;

        printWin.document.open();
        printWin.document.write(`
          <html>
          <head>
            <title>${esc(repObj?.name || 'Inventory Report')} - ${esc(compLabel)}</title>
            <style>
              @page { size: ${pageOrientation}; margin: 10mm; }
              * { box-sizing: border-box; }
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
                padding: 18px 20px;
                color: #0f172a;
                margin: 0;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
              .rep-header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
              .rep-table-wrap { width: 100%; overflow-x: auto; }
              table { width: 100%; border-collapse: collapse; margin-top: 6px; table-layout: auto; }
              thead { display: table-header-group; }
              tr { page-break-inside: avoid; break-inside: avoid; }
              th, td {
                border: 1px solid #cbd5e1;
                padding: 6px 8px;
                font-size: 11px;
                line-height: 1.35;
                text-align: left;
                vertical-align: middle;
                word-break: normal;
                overflow-wrap: normal;
              }
              th {
                background: #f1f5f9;
                font-weight: 700;
                color: #0f172a;
                font-size: 10.5px;
                white-space: normal;
                word-break: normal;
                overflow-wrap: normal;
              }
              tr:nth-child(even) td { background: #f8fafc; }

              th.col-sku, td.col-sku { width: 1%; white-space: nowrap; }
              td.col-sku { font-weight: 700; color: #312e81; }
              th.col-date, td.col-date { width: 1%; white-space: nowrap; }
              th.col-unit, td.col-unit { width: 1%; white-space: nowrap; text-align: center; }
              th.col-rack, td.col-rack { width: 1%; text-align: center; }
              td.col-rack { white-space: nowrap; }
              th.col-status, td.col-status { width: 1%; white-space: nowrap; text-align: center; }
              th.col-num, td.col-num { width: 1%; text-align: right; }
              td.col-num { white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 600; color: #0f172a; }
              th.col-contact, td.col-contact { width: 1%; white-space: nowrap; }
              th.col-brand, td.col-brand { min-width: 82px; white-space: normal; word-break: normal; overflow-wrap: normal; }
              th.col-model, td.col-model { min-width: 96px; white-space: normal; word-break: normal; overflow-wrap: break-word; }
              th.col-supplier, td.col-supplier { min-width: 125px; max-width: 195px; white-space: normal; word-break: normal; overflow-wrap: break-word; }
              th.col-wide, td.col-wide { min-width: 175px; white-space: normal; word-break: normal; overflow-wrap: break-word; }
              td.col-wide { font-weight: 600; color: #0f172a; }

              .rep-pill {
                display: inline-block;
                padding: 2px 7px;
                border-radius: 999px;
                font-size: 10px;
                font-weight: 700;
                white-space: nowrap;
              }
              .rep-pill-ok { color: #15803d; background: #f0fdf4; border: 1px solid #bbf7d0; }
              .rep-pill-warn { color: #b45309; background: #fffbeb; border: 1px solid #fde68a; }
              .rep-pill-danger { color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; }

              @media print {
                body { padding: 4px; }
                .rep-table-wrap { overflow: visible; }
                th, td { padding: 5px 6px; font-size: 10.5px; }
                th { font-size: 10px; }
              }
            </style>
          </head>
          <body>
            <div class="rep-header">${invCompBanner}</div>
            ${tableHtml}
          </body>
          </html>
        `);
        printWin.document.close();
        printWin.focus();
        setTimeout(() => {
          try { printWin.print(); } catch (_) {}
        }, 350);
      } catch (err) {
        if (printWin) {
          try { printWin.close(); } catch (_) {}
        }
        console.error("Print error:", err);
        showToast("Print error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  const exportBtn = document.getElementById("exportInvReportCsvBtn");
  if (exportBtn) {
    exportBtn.addEventListener("click", async function () {
      const btn = this;
      if (btn.disabled) return;
      setButtonLoading(btn, true, "Exporting CSV...");
      try {
        await exportReportToCsv();
      } catch (err) {
        console.error("Export error:", err);
        showToast("Export error: " + err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  const reportLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "invReportTBody",
    paginationContainer: "invReportPagination",
    infoContainer: "invReportInfo",
    emptyHtml: `<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--text3);">No records found matching current report criteria.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const daysVal = document.getElementById("slowStockDaysSel")?.value || 30;
      const q = (searchInp?.value || "").trim();
      const url = `${API_BASE}/inventory?action=inventory-reports&type=${activeReportType}&company_id=${compId}&days=${daysVal}&page=${page}&limit=${limit}&search=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to load report");
      return {
        items: data.data || [],
        total: data.pagination ? data.pagination.total : (data.data || []).length,
        summary: data.summary || {},
        total_unfiltered: data.total_unfiltered
      };
    },
    onDataLoaded: (meta, items, page, total) => {
      activeReportSummary = meta.summary || {};
      const badgeCount = document.getElementById("invReportBadgeCount");
      const unfilt = meta.total_unfiltered !== undefined ? meta.total_unfiltered : total;
      if (badgeCount) badgeCount.textContent = `Showing ${total} matching records${unfilt !== total ? ` (of ${unfilt})` : ""}`;
      renderKpiCards(activeReportSummary, total);
    },
    renderRow: () => "",
    onRender: (pageItems) => {
      renderTableRows(pageItems || []);
    }
  });

  function setupReportExtraFilters() {
    const extraFilterDiv = document.getElementById("extraReportFilters");
    if (!extraFilterDiv) return;
    if (activeReportType === "dead-slow-stock") {
      extraFilterDiv.innerHTML = `
        <label style="font-size:12px;font-weight:600;">Inactive Days:</label>
        <select id="slowStockDaysSel" class="form-input" style="height:32px;font-size:12px;padding:2px 8px;">
          <option value="30">30+ Days</option>
          <option value="60">60+ Days</option>
          <option value="90">90+ Days</option>
          <option value="180">180+ Days</option>
        </select>
      `;
      document.getElementById("slowStockDaysSel")?.addEventListener("change", () => fetchReportData());
    } else {
      extraFilterDiv.innerHTML = ``;
    }
  }

  async function fetchReportData() {
    setupReportExtraFilters();
    const thead = document.getElementById("invReportTHead");
    if (thead) thead.innerHTML = "";
    try {
      await reportLoader.reload(1);
    } catch (err) {
      const tbody = document.getElementById("invReportTBody");
      if (tbody) tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:20px;color:var(--danger);">Error: ${err.message}</td></tr>`;
    }
  }

  function renderKpiCards(summary, totalRecords = 0) {
    const kpiDiv = document.getElementById("invReportKpiContainer");
    if (!kpiDiv) return;
    const s = summary || {};

    if (activeReportType === "current-stock") {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Active SKUs</div>
          <div style="font-size:22px;font-weight:700;color:var(--text1);margin-top:4px;">${s.total_skus ?? totalRecords}</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Physical Quantity</div>
          <div style="font-size:22px;font-weight:700;color:var(--primary);margin-top:4px;">${s.total_stock_qty || 0} <span style="font-size:13px;">NOS</span></div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Stock Cost Value</div>
          <div style="font-size:22px;font-weight:700;color:var(--success);margin-top:4px;">${formatCurrency(s.total_stock_value || 0)}</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Low Stock Alerts</div>
          <div style="font-size:22px;font-weight:700;color:var(--warning);margin-top:4px;">${s.low_stock_count || 0} SKUs</div>
        </div>
      `;
    } else if (activeReportType === "stock-valuation") {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Cost Valuation (Purchase)</div>
          <div style="font-size:22px;font-weight:700;color:var(--text1);margin-top:4px;">${formatCurrency(s.total_cost_valuation || 0)}</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Retail Valuation (Selling)</div>
          <div style="font-size:22px;font-weight:700;color:var(--success);margin-top:4px;">${formatCurrency(s.total_retail_valuation || 0)}</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Potential Gross Margin</div>
          <div style="font-size:22px;font-weight:700;color:var(--primary);margin-top:4px;">${formatCurrency(s.total_potential_margin || 0)}</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Overall Margin %</div>
          <div style="font-size:22px;font-weight:700;color:var(--purple);margin-top:4px;">${s.overall_margin_percentage || 0}%</div>
        </div>
      `;
    } else if (activeReportType === "low-stock") {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Items Needing Reorder</div>
          <div style="font-size:22px;font-weight:700;color:var(--danger);margin-top:4px;">${s.total_low_items ?? totalRecords} SKUs</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Deficit Units</div>
          <div style="font-size:22px;font-weight:700;color:var(--warning);margin-top:4px;">${s.total_deficit_units || 0} NOS</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Est. Reorder Budget Needed</div>
          <div style="font-size:22px;font-weight:700;color:var(--primary);margin-top:4px;">${formatCurrency(s.estimated_reorder_cost || 0)}</div>
        </div>
      `;
    } else if (activeReportType === "purchase-register") {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Purchase Invoices</div>
          <div style="font-size:22px;font-weight:700;color:var(--text1);margin-top:4px;">${s.total_bills ?? totalRecords} Bills</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Purchase Expenditure</div>
          <div style="font-size:22px;font-weight:700;color:var(--success);margin-top:4px;">${formatCurrency(s.total_billed_amount || 0)}</div>
        </div>
      `;
    } else if (activeReportType === "supplier-purchase") {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Active Suppliers</div>
          <div style="font-size:22px;font-weight:700;color:var(--text1);margin-top:4px;">${s.total_suppliers ?? totalRecords} dealers</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Billed Orders</div>
          <div style="font-size:22px;font-weight:700;color:var(--primary);margin-top:4px;">${s.total_bills || 0} POs</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total dealer Expenditure</div>
          <div style="font-size:22px;font-weight:700;color:var(--success);margin-top:4px;">${formatCurrency(s.total_spend || 0)}</div>
        </div>
      `;
    } else if (activeReportType === "dead-slow-stock") {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Slow / Dead SKUs</div>
          <div style="font-size:22px;font-weight:700;color:var(--danger);margin-top:4px;">${s.total_dead_skus ?? totalRecords} SKUs</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Slow Inventory Quantity</div>
          <div style="font-size:22px;font-weight:700;color:var(--warning);margin-top:4px;">${s.total_slow_units || 0} NOS</div>
        </div>
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Tied-Up Capital</div>
          <div style="font-size:22px;font-weight:700;color:var(--danger);margin-top:4px;">${formatCurrency(s.total_tied_capital || 0)}</div>
        </div>
      `;
    } else {
      kpiDiv.innerHTML = `
        <div class="kpi-card" style="background:var(--bg-secondary);padding:16px;border-radius:10px;border:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text3);font-weight:600;">Total Records</div>
          <div style="font-size:22px;font-weight:700;color:var(--text1);margin-top:4px;">${totalRecords} Entries</div>
        </div>
      `;
    }
  }

  function renderTableRows(records) {
    const thead = document.getElementById("invReportTHead");
    const tbody = document.getElementById("invReportTBody");
    if (!thead || !tbody) return;

    if (records.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--text3);">No records found matching current report criteria.</td></tr>`;
      return;
    }

    if (activeReportType === "current-stock") {
      thead.innerHTML = `
        <tr>
          <th>SKU</th>
          <th class="col-prod-name">Product Name</th>
          <th class="col-brand-model">Brand / Model</th>
          <th>Assigned Supplier</th>
          <th>In Stock</th>
          <th>Min Level</th>
          <th>Rack Location</th>
          <th>Status</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => {
        let statusBadge = '<span class="badge badge-success">In Stock</span>';
        if (r.current_stock <= 0) statusBadge = '<span class="badge badge-danger">Out of Stock</span>';
        else if (r.current_stock <= r.min_stock) statusBadge = '<span class="badge badge-warning">Low Stock</span>';

        return `
          <tr>
            <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
            <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.name)}</td>
            <td class="col-brand-model" title="${esc((r.brand || '—') + ' / ' + (r.model || '—'))}">
              <div style="font-weight:700;color:var(--text1);font-size:12px;">${esc(r.brand || '—')}</div>
              ${r.model ? `<div class="col-brand-model-wrap" style="font-size:11.5px;color:var(--text3);margin-top:2px;">${esc(r.model)}</div>` : ''}
            </td>
            <td>${esc(r.supplier_name || 'Unassigned')}</td>
            <td style="font-weight:700;color:var(--text1);">${r.current_stock || 0} ${esc(r.unit || 'NOS')}</td>
            <td>${r.min_stock || 0}</td>
            <td>${esc(r.rack_no || '—')}</td>
            <td>${statusBadge}</td>
          </tr>
        `;
      }).join('');
    } else if (activeReportType === "stock-valuation") {
      thead.innerHTML = `
        <tr>
          <th>SKU</th>
          <th class="col-prod-name">Product Name</th>
          <th>In Stock</th>
          <th>Purchase Rate (₹)</th>
          <th>Selling Price (₹)</th>
          <th>Cost Valuation (₹)</th>
          <th>Retail Valuation (₹)</th>
          <th>Potential Margin (₹)</th>
          <th>Margin %</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => `
        <tr>
          <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.name)}</td>
          <td>${r.current_stock || 0}</td>
          <td>${formatCurrency(r.purchase_rate)}</td>
          <td>${formatCurrency(r.selling_price)}</td>
          <td style="font-weight:600;">${formatCurrency(r.cost_valuation)}</td>
          <td style="font-weight:600;color:var(--success);">${formatCurrency(r.retail_valuation)}</td>
          <td style="font-weight:700;color:var(--primary);">${formatCurrency(r.potential_margin)}</td>
          <td><span class="badge badge-outline" style="font-weight:700;">${r.margin_percentage}%</span></td>
        </tr>
      `).join('');
    } else if (activeReportType === "low-stock") {
      thead.innerHTML = `
        <tr>
          <th>SKU</th>
          <th class="col-prod-name">Product Name</th>
          <th class="col-brand-model">Brand / Model</th>
          <th>Current Stock</th>
          <th>Min Threshold</th>
          <th>Deficit Qty</th>
          <th>Assigned Supplier</th>
          <th>Est. Reorder Cost</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => {
        const def = Math.max(0, (r.min_stock || 0) - (r.current_stock || 0));
        const estCost = def * parseFloat(r.purchase_rate || 0);
        return `
          <tr>
            <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
            <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.name)}</td>
            <td class="col-brand-model">${esc(r.brand || '—')}</td>
            <td><span class="badge badge-danger">${r.current_stock || 0}</span></td>
            <td>${r.min_stock || 0}</td>
            <td style="font-weight:700;color:var(--warning);">+${def} NOS</td>
            <td>${esc(r.supplier_name || 'Unassigned')}</td>
            <td style="font-weight:700;color:var(--text1);">${formatCurrency(estCost)}</td>
          </tr>
        `;
      }).join('');
    } else if (activeReportType === "product-movement") {
      thead.innerHTML = `
        <tr>
          <th>Date & Time</th>
          <th class="col-prod-name">Product Name</th>
          <th>SKU</th>
          <th>Type</th>
          <th>Quantity</th>
          <th>Notes / Reference</th>
          <th>Performed By</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => {
        const isInc = r.transaction_type === 'receipt' || r.transaction_type === 'in';
        return `
          <tr>
            <td>${formatDate(r.created_at)}</td>
            <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.product_name || 'Product')}</td>
            <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
            <td><span class="badge ${isInc ? 'badge-success' : 'badge-warning'}">${(r.transaction_type || 'movement').toUpperCase()}</span></td>
            <td style="font-weight:700;color:${isInc ? 'var(--success)' : 'var(--danger)'};">${isInc ? '+' : '-'}${Math.abs(r.quantity || 0)}</td>
            <td>${esc(r.notes || '—')}</td>
            <td>${esc(r.user_name || 'System')}</td>
          </tr>
        `;
      }).join('');
    } else if (activeReportType === "purchase-register") {
      thead.innerHTML = `
        <tr>
          <th>Date</th>
          <th>Bill / Invoice #</th>
          <th>Supplier</th>
          <th>Company</th>
          <th>Items Count</th>
          <th>Grand Total Amount</th>
          <th>Bill Attachment</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => {
        let docBtn = '—';
        try {
          const docs = typeof r.attachments_json === 'string' ? JSON.parse(r.attachments_json || "[]") : (r.attachments_json || []);
          if (r.has_bill_doc || (Array.isArray(docs) && docs.length > 0 && docs[0])) {
            docBtn = `<button type="button" class="btn btn-xs btn-outline" onclick="window.openSecureErpDocument('${API_BASE}/inventory?action=view-doc&type=purchase&id=${r.id}', 'Purchase_Bill_${r.id}')">📎 View Bill</button>`;
          }
        } catch (e) {}

        return `
          <tr>
            <td>${formatDate(r.purchase_date || r.created_at)}</td>
            <td><span class="badge badge-purple">${esc(r.purchase_invoice_no || 'N/A')}</span></td>
            <td style="font-weight:600;color:var(--text1);">${esc(r.supplier_name || 'Direct')}</td>
            <td>${esc(r.company_name || 'Default')}</td>
            <td>${r.items_count || 1} Products</td>
            <td style="font-weight:700;color:var(--success);">${formatCurrency(r.grand_total || r.total_amount)}</td>
            <td>${docBtn}</td>
          </tr>
        `;
      }).join('');
    } else if (activeReportType === "supplier-purchase") {
      thead.innerHTML = `
        <tr>
          <th>Supplier Legal Name</th>
          <th>Trade Name</th>
          <th>GSTIN</th>
          <th>Phone</th>
          <th>Total Purchase Bills</th>
          <th>Total Spend (₹)</th>
          <th>Avg Bill Value (₹)</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => `
        <tr>
          <td style="font-weight:600;color:var(--text1);">${esc(r.legal_name)}</td>
          <td>${esc(r.trade_name || '—')}</td>
          <td>${esc(r.gstin || 'Unregistered')}</td>
          <td>${esc(r.phone || '—')}</td>
          <td><span class="badge badge-outline">${r.total_bills || 0} Bills</span></td>
          <td style="font-weight:700;color:var(--success);">${formatCurrency(r.total_spend)}</td>
          <td>${formatCurrency(r.avg_bill_value)}</td>
        </tr>
      `).join('');
    } else if (activeReportType === "product-purchase") {
      thead.innerHTML = `
        <tr>
          <th>SKU</th>
          <th class="col-prod-name">Product Name</th>
          <th>Brand</th>
          <th>Times Purchased</th>
          <th>Total Qty Bought</th>
          <th>Avg Purchase Rate</th>
          <th>Total Expenditure</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => `
        <tr>
          <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.product_name)}</td>
          <td>${esc(r.brand || '—')}</td>
          <td>${r.total_purchases_count || 0}</td>
          <td style="font-weight:600;">${r.total_qty_purchased || 0} NOS</td>
          <td>${formatCurrency(r.avg_rate)}</td>
          <td style="font-weight:700;color:var(--success);">${formatCurrency(r.total_spend)}</td>
        </tr>
      `).join('');
    } else if (activeReportType === "serial-history") {
      thead.innerHTML = `
        <tr>
          <th>Date</th>
          <th class="col-prod-name">Product Name</th>
          <th>SKU</th>
          <th>Type</th>
          <th>Quantity</th>
          <th>Serial / Batch Data</th>
          <th>Handled By</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => `
        <tr>
          <td>${formatDate(r.created_at)}</td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.product_name)}</td>
          <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
          <td><span class="badge badge-outline">${(r.transaction_type || 'log').toUpperCase()}</span></td>
          <td>${r.quantity || 0}</td>
          <td><code style="font-size:12px;background:var(--bg-primary);padding:2px 6px;border-radius:4px;">${esc(r.serial_numbers_json || r.notes || '—')}</code></td>
          <td>${esc(r.user_name || 'System')}</td>
        </tr>
      `).join('');
    } else if (activeReportType === "stock-adjustments") {
      thead.innerHTML = `
        <tr>
          <th>Date</th>
          <th class="col-prod-name">Product Name</th>
          <th>SKU</th>
          <th>Adjustment Type</th>
          <th>Adjusted Qty</th>
          <th>Notes / Reason</th>
          <th>Adjusted By</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => `
        <tr>
          <td>${formatDate(r.created_at)}</td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.product_name)}</td>
          <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
          <td><span class="badge badge-warning">${(r.transaction_type || 'adjustment').toUpperCase()}</span></td>
          <td style="font-weight:700;color:var(--danger);">${r.quantity || 0}</td>
          <td>${esc(r.notes || '—')}</td>
          <td>${esc(r.user_name || 'Admin')}</td>
        </tr>
      `).join('');
    } else if (activeReportType === "dead-slow-stock") {
      thead.innerHTML = `
        <tr>
          <th>SKU</th>
          <th class="col-prod-name">Product Name</th>
          <th class="col-brand-model">Brand / Model</th>
          <th>Supplier</th>
          <th>Current Stock</th>
          <th>Purchase Rate (₹)</th>
          <th>Tied-Up Capital (₹)</th>
          <th>Last Movement</th>
        </tr>
      `;
      tbody.innerHTML = records.map(r => `
        <tr>
          <td><span class="badge badge-purple">${esc(r.sku || '—')}</span></td>
          <td class="col-prod-name" style="font-weight:600;color:var(--text1);">${esc(r.name)}</td>
          <td class="col-brand-model">${esc(r.brand || '—')}</td>
          <td>${esc(r.supplier_name || 'Unassigned')}</td>
          <td style="font-weight:700;color:var(--warning);">${r.current_stock || 0} NOS</td>
          <td>${formatCurrency(r.purchase_rate)}</td>
          <td style="font-weight:700;color:var(--danger);">${formatCurrency(r.tied_capital)}</td>
          <td>${r.last_movement_date ? formatDate(r.last_movement_date) : '⚠️ No Recent Movement'}</td>
        </tr>
      `).join('');
    }
  }

  async function exportReportToCsv() {
    const { rows } = await fetchFullInventoryReport();
    if (!rows || rows.length === 0) {
      showToast("No data to export", "warning");
      return;
    }

    const { headers, dataRows } = extractReportTabularData(rows);
    const escCsv = (val) => `"${sanitizeCsvCell(val !== undefined && val !== null ? val : "").replace(/"/g, '""')}"`;
    const csvLines = [
      headers.map(escCsv).join(","),
      ...dataRows.map(vals => vals.map(escCsv).join(","))
    ];
    const csv = "\uFEFF" + csvLines.join("\n");

    const compSlug = resolveReportCompanyLabel().replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `inventory_report_${activeReportType}_${compSlug || "all"}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    showToast(`CSV Export downloaded (${rows.length} rows)!`, "success");
  }

  fetchReportData();
}

// ═══════════════════════════════════════════════════
// SUB-TAB: HSN Master & GST Rates Management
// ═══════════════════════════════════════════════════
async function loadHsnMasterSubTab() {
  const subContent = document.getElementById("invSubContent");
  if (!subContent) return;

  subContent.innerHTML = `
    <div>
      <!-- Header Bar -->
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 style="font-size:20px;font-weight:700;color:var(--text1,#0f172a);margin:0 0 4px 0;display:flex;align-items:center;gap:8px;">
            🏷️ HSN / SAC Codes & GST Rates Master
          </h2>
          <p style="font-size:13px;color:var(--text2,#64748b);margin:0;">
            Superadmin Management screen for standardized HSN/SAC codes and default GST percentage rates.
          </p>
        </div>
        <button class="btn btn-primary" id="addHsnBtn" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;padding:8px 16px;">
          <span>➕</span> Add New HSN Code
        </button>
      </div>

      <!-- Summary Stats Cards -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:16px;margin-bottom:20px;">
        <div class="card" style="padding:16px;background:var(--bg-card,#fff);border-radius:10px;border:1px solid var(--border,#e2e8f0);">
          <div style="font-size:12px;font-weight:600;color:var(--text3,#94a3b8);text-transform:uppercase;">Total Registered HSN</div>
          <div style="font-size:24px;font-weight:800;color:var(--text1,#0f172a);margin-top:4px;" id="statTotalHsn">0</div>
        </div>
        <div class="card" style="padding:16px;background:var(--bg-card,#fff);border-radius:10px;border:1px solid var(--border,#e2e8f0);">
          <div style="font-size:12px;font-weight:600;color:var(--text3,#94a3b8);text-transform:uppercase;">Active HSN Codes</div>
          <div style="font-size:24px;font-weight:800;color:#10b981;margin-top:4px;" id="statActiveHsn">0</div>
        </div>
        <div class="card" style="padding:16px;background:var(--bg-card,#fff);border-radius:10px;border:1px solid var(--border,#e2e8f0);">
          <div style="font-size:12px;font-weight:600;color:var(--text3,#94a3b8);text-transform:uppercase;">18% GST Bracket</div>
          <div style="font-size:24px;font-weight:800;color:#6366f1;margin-top:4px;" id="stat18Gst">0</div>
        </div>
        <div class="card" style="padding:16px;background:var(--bg-card,#fff);border-radius:10px;border:1px solid var(--border,#e2e8f0);">
          <div style="font-size:12px;font-weight:600;color:var(--text3,#94a3b8);text-transform:uppercase;">12% GST Bracket</div>
          <div style="font-size:24px;font-weight:800;color:#3b82f6;margin-top:4px;" id="stat12Gst">0</div>
        </div>
      </div>

      <!-- Controls & Filter -->
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;gap:12px;flex-wrap:wrap;">
        <div style="position:relative;min-width:280px;max-width:400px;flex:1;">
          <input type="text" id="hsnSearchInput" class="form-input" placeholder="🔍 Search HSN Code or Description..." style="padding-left:34px;width:100%;">
          <span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:14px;color:var(--text3);">🔍</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <select id="hsnRateFilter" class="form-select" style="min-width:140px;">
            <option value="all">All GST Rates</option>
            <option value="0">0% GST</option>
            <option value="5">5% GST</option>
            <option value="12">12% GST</option>
            <option value="18">18% GST</option>
            <option value="28">28% GST</option>
          </select>
        </div>
      </div>

      <!-- HSN Table -->
      <div class="table-container" style="background:var(--bg-card,#fff);border-radius:10px;border:1px solid var(--border,#e2e8f0);overflow:hidden;">
        <table class="data-table" style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background:var(--bg-subtle,#f8fafc);border-bottom:1px solid var(--border,#e2e8f0);">
              <th style="padding:12px 16px;text-align:left;font-size:13px;font-weight:600;color:var(--text2);">HSN / SAC Code</th>
              <th style="padding:12px 16px;text-align:left;font-size:13px;font-weight:600;color:var(--text2);">Description / Category</th>
              <th style="padding:12px 16px;text-align:center;font-size:13px;font-weight:600;color:var(--text2);">GST Rate (%)</th>
              <th style="padding:12px 16px;text-align:center;font-size:13px;font-weight:600;color:var(--text2);">Status</th>
              <th style="padding:12px 16px;text-align:center;font-size:13px;font-weight:600;color:var(--text2);">Last Updated</th>
              <th style="padding:12px 16px;text-align:right;font-size:13px;font-weight:600;color:var(--text2);">Actions</th>
            </tr>
          </thead>
          <tbody id="hsnTableBody">
            <tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text3);">Loading HSN codes...</td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
        <div id="hsnInfo"></div>
        <div id="hsnPagination" class="pagination"></div>
      </div>
    </div>
  `;

  let hsnSearchTimer = null;

  const hsnLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "hsnTableBody",
    paginationContainer: "hsnPagination",
    infoContainer: "hsnInfo",
    emptyHtml: `<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text3);">No HSN codes found matching filters.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const query = (document.getElementById("hsnSearchInput")?.value || "").trim();
      const rateFilter = document.getElementById("hsnRateFilter")?.value || "all";
      const res = await fetch(`${API_BASE}/inventory?action=hsn-list&page=${page}&limit=${limit}&search=${encodeURIComponent(query)}&rate=${encodeURIComponent(rateFilter)}`, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to load HSN codes");
      return {
        items: data.hsn_codes || [],
        total: data.pagination ? data.pagination.total : (data.hsn_codes || []).length,
        summary: data.summary || {}
      };
    },
    onDataLoaded: (meta) => {
      const s = meta.summary || {};
      if (s.distinct_codes !== undefined) {
        document.getElementById("statTotalHsn").innerHTML = `${s.distinct_codes} <span style="font-size:13px;font-weight:600;color:var(--text3);">(${s.total_rates || 0} rates)</span>`;
        document.getElementById("statActiveHsn").textContent = s.active_count || 0;
        document.getElementById("stat18Gst").textContent = s.gst_18_count || 0;
        document.getElementById("stat12Gst").textContent = s.gst_12_count || 0;
      }
    },
    renderRow: (h) => {
      const updatedStr = h.updated_at ? new Date(h.updated_at).toLocaleDateString() : '—';
      const rateCount = parseInt(h.code_rate_count || 1, 10);
      const multiRateBadge = rateCount > 1 ? `<span class="badge badge-info" style="font-size:10.5px;padding:2px 6px;margin-left:6px;" title="Supported rates: ${esc(h.supported_rates || '')}">Multi-Rate (${rateCount})</span>` : '';
      return `
        <tr style="border-bottom:1px solid var(--border,#e2e8f0);">
          <td style="padding:12px 16px;font-weight:700;font-family:monospace;color:var(--text1,#0f172a);white-space:nowrap;">
            <span class="badge badge-purple" style="font-size:13px;padding:4px 8px;">${esc(h.code)}</span>
            ${multiRateBadge}
          </td>
          <td style="padding:12px 16px;color:var(--text2,#334155);max-width:300px;">
            ${esc(h.description || 'Standard Goods/Services HSN Code')}
          </td>
          <td style="padding:12px 16px;text-align:center;">
            <span class="badge badge-success" style="font-size:13px;font-weight:700;">${parseFloat(h.gst_rate || 0)}%</span>
          </td>
          <td style="padding:12px 16px;text-align:center;">
            <span class="badge ${h.is_active ? 'badge-success' : 'badge-danger'}">
              ${h.is_active ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td style="padding:12px 16px;text-align:center;font-size:12px;color:var(--text3);">
            ${updatedStr}
          </td>
          <td style="padding:12px 16px;text-align:right;">
            <button class="btn btn-sm btn-secondary editHsnBtn" data-id="${h.id}" style="margin-right:6px;">✏️ Edit</button>
            <button class="btn btn-sm btn-danger deleteHsnBtn" data-id="${h.id}">🗑️ Delete</button>
          </td>
        </tr>
      `;
    },
    onRender: (pageItems) => {
      const curTbody = document.getElementById("hsnTableBody");
      if (!curTbody) return;

      curTbody.querySelectorAll(".editHsnBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(h => h.id == btn.dataset.id);
          if (item) showHsnModal(item);
        });
      });

      curTbody.querySelectorAll(".deleteHsnBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = (pageItems || []).find(h => h.id == btn.dataset.id);
          if (item) {
            const displayRate = parseFloat(item.gst_rate || 0);
            showConfirmModal({
              title: "Delete HSN Code",
              message: `Are you sure you want to delete HSN Code "${item.code}" (${displayRate}%)?`,
              confirmText: "Delete HSN",
              onConfirm: async () => {
                try {
                  const res = await fetch(`${API_BASE}/inventory?action=delete-hsn&id=${item.id}`, {
                    method: "POST",
                    headers: authHeaders(),
                    body: JSON.stringify({ id: item.id })
                  });
                  const data = await res.json();
                  if (data.success) {
                    showToast(data.message || "HSN Code deleted!", "success");
                    await fetchHsnList(false);
                  } else throw new Error(data.error || "Failed to delete HSN Code");
                } catch (err) {
                  showToast(err.message, "error");
                }
              }
            });
          }
        });
      });
    }
  });

  async function fetchHsnList(resetPage = true) {
    try {
      await hsnLoader.reload(resetPage ? 1 : hsnLoader.getCurrentPage());
    } catch (err) {
      showToast("Error: " + err.message, "error");
    }
  }

  document.getElementById("addHsnBtn")?.addEventListener("click", function () {
    const btn = this;
    if (btn.disabled) return;
    setButtonLoading(btn, true, "Loading...");
    setTimeout(() => {
      try {
        showHsnModal(null);
      } catch (err) {
        showToast("HSN modal error: " + err.message, "error");
      } finally {
        setTimeout(() => setButtonLoading(btn, false), 350);
      }
    }, 40);
  });
  document.getElementById("hsnSearchInput").addEventListener("input", () => {
    clearTimeout(hsnSearchTimer);
    hsnSearchTimer = setTimeout(() => fetchHsnList(true), 300);
  });
  document.getElementById("hsnRateFilter").addEventListener("change", () => fetchHsnList(true));

  await fetchHsnList(true);

  function showHsnModal(hsnObj) {
    const isEdit = !!hsnObj;
    const rawRate = hsnObj ? parseFloat(hsnObj.gst_rate || 0) : 18;
    const currentRate = (rawRate > 0 && rawRate < 1) ? Math.round(rawRate * 100) : rawRate;
    const standardRates = [0, 5, 12, 18, 28];
    const isCustomRate = !standardRates.includes(currentRate);

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(3px);";

    overlay.innerHTML = `
      <div class="modal-box" style="max-width:480px;width:100%;background:var(--bg-card,#fff);border-radius:12px;padding:24px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;">
          <h3 style="font-size:18px;font-weight:700;color:var(--text1,#0f172a);margin:0;">
            ${isEdit ? '✏️ Edit HSN / SAC Code' : '➕ Add New HSN / SAC Code'}
          </h3>
          <button class="modal-close" id="hsnModalClose" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text3);">&times;</button>
        </div>
        <form id="hsnForm">
          <input type="hidden" id="hsnId" value="${hsnObj?.id || ''}">
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label" style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">HSN / SAC Code *</label>
            <input type="text" id="hsnCodeInput" class="form-input" style="width:100%;font-weight:700;" placeholder="e.g. 84328020" value="${esc(hsnObj?.code || '')}" required>
          </div>
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label" style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">GST Rate (%) *</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <select id="hsnGstRateInput" class="form-select" style="flex:1;font-weight:700;">
                <option value="0" ${currentRate === 0 ? 'selected' : ''}>0% (Exempt)</option>
                <option value="5" ${currentRate === 5 ? 'selected' : ''}>5% GST</option>
                <option value="12" ${currentRate === 12 ? 'selected' : ''}>12% GST</option>
                <option value="18" ${currentRate === 18 ? 'selected' : ''}>18% GST (Standard)</option>
                <option value="28" ${currentRate === 28 ? 'selected' : ''}>28% GST (Luxury / High)</option>
                ${isCustomRate ? `<option value="${currentRate}" selected>${currentRate}% (Current)</option>` : ''}
                <option value="custom">Other / Custom Rate...</option>
              </select>
              <input type="number" step="0.01" min="0" max="100" id="hsnCustomGstRate" class="form-input" style="width:95px;font-weight:700;display:${isCustomRate ? 'block' : 'none'};" placeholder="GST %" value="${currentRate}">
            </div>
            <div style="font-size:11.5px;color:var(--text3,#64748b);margin-top:4px;">💡 An HSN code can support multiple rates (e.g. 5% machinery vs. 18% parts). Adding a new rate preserves existing rates for this HSN code.</div>
          </div>
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label" style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">Description / Category Details</label>
            <textarea id="hsnDescInput" class="form-input" style="width:100%;height:70px;resize:vertical;" placeholder="e.g. Agricultural Machinery & Implements Parts">${esc(hsnObj?.description || '')}</textarea>
          </div>
          <div class="form-group" style="margin-bottom:20px;display:flex;align-items:center;gap:8px;">
            <input type="checkbox" id="hsnActiveInput" ${!hsnObj || hsnObj.is_active ? 'checked' : ''} style="width:16px;height:16px;">
            <label for="hsnActiveInput" style="font-size:13px;font-weight:600;color:var(--text1);cursor:pointer;">Active HSN Code for Products</label>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-secondary" id="hsnModalCancel">Cancel</button>
            <button type="submit" class="btn btn-primary" style="font-weight:600;">Save HSN Code</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);

    const closeModal = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.querySelector("#hsnModalClose").addEventListener("click", closeModal);
    overlay.querySelector("#hsnModalCancel").addEventListener("click", closeModal);

    const sel = overlay.querySelector("#hsnGstRateInput");
    const customInp = overlay.querySelector("#hsnCustomGstRate");
    sel.addEventListener("change", () => {
      if (sel.value === "custom") {
        customInp.style.display = "block";
        customInp.focus();
      } else {
        customInp.style.display = "none";
        customInp.value = sel.value;
      }
    });

    overlay.querySelector("#hsnForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector("button[type='submit']");
      if (submitBtn && submitBtn.disabled) return;
      const origHtml = submitBtn ? submitBtn.innerHTML : "Save HSN Code";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
      }

      let gstVal = 0;
      if (sel.value === "custom" || customInp.style.display !== "none") {
        gstVal = parseFloat(customInp.value) || 0;
      } else {
        gstVal = parseFloat(sel.value) || 0;
      }
      if (gstVal > 0 && gstVal < 1) {
        gstVal = Math.round(gstVal * 100);
      }

      const payload = {
        id: document.getElementById("hsnId").value || null,
        code: document.getElementById("hsnCodeInput").value.trim(),
        gst_rate: gstVal,
        description: document.getElementById("hsnDescInput").value.trim(),
        is_active: document.getElementById("hsnActiveInput").checked
      };

      try {
        const res = await fetch(`${API_BASE}/inventory?action=save-hsn`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || "HSN Code saved!", "success");
          closeModal();
          await fetchHsnList();
        } else {
          showToast(data.error || "Failed to save HSN Code", "error");
        }
      } catch (err) {
        showToast("Error: " + err.message, "error");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = origHtml;
        }
      }
    });
  }
}

// ═══════════════════════════════════════════════════
// SUBTAB: SUPPLIER PAYABLES & INTEREST TRACKER
// ═══════════════════════════════════════════════════
async function loadPayablesSubTab() {
  const subContent = document.getElementById("invSubContent");
  const compId = getActiveCompId();

  subContent.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
      <div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text1);margin:0;">💳 Supplier Payables & Interest Tracker</h3>
        <div style="font-size:12px;color:var(--text3);margin-top:2px;">Track outstanding supplier balances, auto-calculate interest (daily/monthly/yearly), and record payments.</div>
      </div>
      <button class="btn btn-secondary btn-sm" id="refreshPayablesBtn">🔄 Refresh Data</button>
    </div>

    <!-- STATS CARDS -->
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:14px;margin-bottom:20px;">
      <div class="card" style="padding:14px 18px;border-left:4px solid #ef4444;">
        <div style="font-size:12px;color:var(--text3);font-weight:600;text-transform:uppercase;">Total Net Pending</div>
        <div style="font-size:22px;font-weight:800;color:#ef4444;margin-top:4px;" id="statNetPayable">₹0.00</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">Principal + Accrued Interest</div>
      </div>
      <div class="card" style="padding:14px 18px;border-left:4px solid #f59e0b;">
        <div style="font-size:12px;color:var(--text3);font-weight:600;text-transform:uppercase;">Accrued Interest</div>
        <div style="font-size:22px;font-weight:800;color:#f59e0b;margin-top:4px;" id="statInterestAccrued">₹0.00</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">Based on Rate & Frequency</div>
      </div>
      <div class="card" style="padding:14px 18px;border-left:4px solid #3b82f6;">
        <div style="font-size:12px;color:var(--text3);font-weight:600;text-transform:uppercase;">Total Pending Principal</div>
        <div style="font-size:22px;font-weight:800;color:#3b82f6;margin-top:4px;" id="statPendingPrincipal">₹0.00</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">Unpaid Billed Principal</div>
      </div>
      <div class="card" style="padding:14px 18px;border-left:4px solid #10b981;">
        <div style="font-size:12px;color:var(--text3);font-weight:600;text-transform:uppercase;">Total Paid to Suppliers</div>
        <div style="font-size:22px;font-weight:800;color:#10b981;margin-top:4px;" id="statTotalPaid">₹0.00</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">Settled Purchases</div>
      </div>
    </div>

    <!-- FILTERS & STATUS TABS -->
    <div style="display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap;align-items:center;justify-content:space-between;background:var(--bg-card);padding:12px 16px;border-radius:8px;border:1px solid var(--border);">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;" id="payablesPillsContainer">
        <button type="button" class="btn btn-sm payablesFilterPill active" data-status="all" style="font-weight:700;padding:5px 14px;border-radius:20px;background:var(--primary,#3b82f6);color:#fff;border:none;">
          📋 All Invoices (<span id="pillCountAll">0</span>)
        </button>
        <button type="button" class="btn btn-sm btn-outline payablesFilterPill" data-status="unpaid" style="font-weight:700;padding:5px 14px;border-radius:20px;color:#ef4444;border-color:#fca5a5;background:transparent;">
          ⏳ Pending / Unpaid (<span id="pillCountUnpaid">0</span>)
        </button>
        <button type="button" class="btn btn-sm btn-outline payablesFilterPill" data-status="paid" style="font-weight:700;padding:5px 14px;border-radius:20px;color:#10b981;border-color:#86efac;background:transparent;">
          ✅ Fully Paid (<span id="pillCountPaid">0</span>)
        </button>
      </div>

      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <input type="text" id="payablesSearchInput" class="form-input" placeholder="🔍 Search Supplier, Bill No..." style="max-width:240px;font-size:12.5px;padding:6px 12px;border-radius:6px;">
        <select id="payablesStatusFilter" class="form-select" style="max-width:170px;font-size:12.5px;padding:6px 10px;display:none;">
          <option value="all" selected>All Statuses</option>
          <option value="unpaid">Pending / Unpaid / Partial</option>
          <option value="paid">Fully Paid</option>
        </select>
      </div>
    </div>

    <!-- TABLE -->
    <div class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th>Date / Bill</th>
            <th>Supplier Name</th>
            <th>Grand Total</th>
            <th>Paid</th>
            <th>Pending Principal</th>
            <th>Interest Config</th>
            <th>Days Elapsed</th>
            <th>Accrued Interest</th>
            <th>Net Payable</th>
            <th>Status</th>
            <th style="text-align:center;">Actions</th>
          </tr>
        </thead>
        <tbody id="payablesTableBody">
          <tr><td colspan="11" style="text-align:center;padding:20px;"><div class="spinner"></div> Fetching supplier payables...</td></tr>
        </tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px;flex-wrap:wrap;gap:8px;">
      <div id="payablesInfo"></div>
      <div id="payablesPagination" class="pagination"></div>
    </div>
  `;

  let currentStatusFilter = 'all';
  let payablesSearchTimer = null;

  const payablesLoader = window.createServerPagedTable({
    pageSize: 10,
    tbody: "payablesTableBody",
    paginationContainer: "payablesPagination",
    infoContainer: "payablesInfo",
    emptyHtml: `<tr><td colspan="11" style="text-align:center;padding:20px;color:var(--text3);">No matching supplier payables found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const activeComp = getActiveCompId();
      const targetCompId = (activeComp && activeComp !== 'all') ? activeComp : 'all';
      const search = (document.getElementById("payablesSearchInput")?.value || "").trim();
      const url = `${API_BASE}/inventory?action=payables-list&company_id=${targetCompId}&page=${page}&limit=${limit}&status=${encodeURIComponent(currentStatusFilter)}&search=${encodeURIComponent(search)}`;
      const res = await fetch(url, { headers: authHeaders(), signal });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to load payables");
      return {
        items: data.payables || [],
        total: data.pagination ? data.pagination.total : (data.payables || []).length,
        summary: data.summary || {}
      };
    },
    onDataLoaded: (meta) => {
      const s = meta.summary || {};
      if (s.all_count !== undefined) {
        const elAll = document.getElementById("pillCountAll");
        const elUnpaid = document.getElementById("pillCountUnpaid");
        const elPaid = document.getElementById("pillCountPaid");
        if (elAll) elAll.textContent = s.all_count || 0;
        if (elUnpaid) elUnpaid.textContent = s.unpaid_count || 0;
        if (elPaid) elPaid.textContent = s.paid_count || 0;

        if (document.getElementById("statNetPayable")) document.getElementById("statNetPayable").textContent = `₹${parseFloat(s.total_net_payable || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
        if (document.getElementById("statInterestAccrued")) document.getElementById("statInterestAccrued").textContent = `₹${parseFloat(s.total_accrued_interest || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
        if (document.getElementById("statPendingPrincipal")) document.getElementById("statPendingPrincipal").textContent = `₹${parseFloat(s.total_pending_principal || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
        if (document.getElementById("statTotalPaid")) document.getElementById("statTotalPaid").textContent = `₹${parseFloat(s.total_paid || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
      }
    },
    renderRow: (p) => {
      const pDate = p.purchase_date ? new Date(p.purchase_date).toLocaleDateString('en-IN') : '—';
      const statusBadge = p.payment_status === 'paid' ? '<span class="badge badge-success">Paid</span>' :
                          (p.payment_status === 'partial' ? '<span class="badge badge-warning">Partial</span>' :
                          '<span class="badge badge-danger">Unpaid</span>');

      const freqLabel = p.interest_frequency ? p.interest_frequency.charAt(0).toUpperCase() + p.interest_frequency.slice(1) : 'Monthly';
      const intRateDisplay = parseFloat(p.interest_rate || 0) > 0 ? `${p.interest_rate}% / ${freqLabel}` : '<span style="color:var(--text3);">0%</span>';
      const daysElapsed = p.days_elapsed !== undefined ? p.days_elapsed : 0;
      const accruedInt = parseFloat(p.accrued_interest || 0);
      const netPay = parseFloat(p.net_payable || 0);
      const pending = parseFloat(p.pending_amount || 0);

      return `
        <tr>
          <td>
            <div style="font-weight:700;color:var(--text1);">${esc(p.purchase_invoice_no || 'Bill' + p.id)}</div>
            <div style="font-size:11px;color:var(--text3);">${pDate}</div>
          </td>
          <td>
            <div style="font-weight:700;color:var(--primary);font-size:13px;">${esc(p.supplier_legal_name || p.supplier_name || 'Direct Supplier')}</div>
            ${p.supplier_trade_name ? `<div style="font-size:11px;color:var(--text2);font-weight:500;">${esc(p.supplier_trade_name)}</div>` : ''}
            ${p.company_name ? `<span class="badge badge-outline" style="font-size:10px;margin-top:2px;">${esc(p.company_name)}</span>` : ''}
            ${p.supplier_phone ? `<div style="font-size:11px;color:var(--text3);">📞 ${esc(p.supplier_phone)}</div>` : ''}
          </td>
          <td style="font-weight:600;">₹${parseFloat(p.grand_total || p.total_amount || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="color:var(--success);font-weight:600;">₹${parseFloat(p.paid_amount || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="color:#ef4444;font-weight:700;">₹${pending.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td><span class="badge badge-outline" style="font-size:11px;">${intRateDisplay}</span></td>
          <td><span class="badge badge-purple" style="font-size:11px;">${daysElapsed} days</span></td>
          <td style="color:#f59e0b;font-weight:700;">₹${accruedInt.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="color:var(--primary);font-weight:800;font-size:13.5px;">₹${netPay.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td>${statusBadge}</td>
          <td style="text-align:center;">
            <div style="display:flex;gap:6px;justify-content:center;flex-wrap:nowrap;">
              ${pending > 0 ? `<button class="btn btn-xs btn-success paySupplierBtn" data-id="${p.id}" style="white-space:nowrap;padding:3px 8px;font-weight:600;">💳 Pay</button>` : ''}
              <button class="btn btn-xs btn-outline editInterestBtn" data-id="${p.id}" style="white-space:nowrap;padding:3px 8px;font-weight:600;" title="Set Interest Rate & Frequency">⚙️ Interest</button>
            </div>
          </td>
        </tr>
      `;
    },
    onRender: (pageItems) => {
      const tb = document.getElementById("payablesTableBody");
      if (!tb) return;

      tb.querySelectorAll(".paySupplierBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.id;
          const purchase = (pageItems || []).find(x => x.id == id);
          if (purchase) openRecordPaymentModal(purchase, () => fetchPayables(false));
        });
      });

      tb.querySelectorAll(".editInterestBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.id;
          const purchase = (pageItems || []).find(x => x.id == id);
          if (purchase) openInterestConfigModal(purchase, () => fetchPayables(false));
        });
      });
    }
  });

  async function fetchPayables(resetPage = true) {
    try {
      await payablesLoader.reload(resetPage ? 1 : payablesLoader.getCurrentPage());
    } catch (err) {
      showToast("Error loading payables: " + err.message, "error");
    }
  }

  // Hook up status filter pills
  document.querySelectorAll(".payablesFilterPill").forEach(pill => {
    pill.addEventListener("click", () => {
      currentStatusFilter = pill.dataset.status;
      document.querySelectorAll(".payablesFilterPill").forEach(p => {
        if (p === pill) {
          p.classList.add("active");
          p.style.background = p.dataset.status === 'unpaid' ? '#ef4444' : (p.dataset.status === 'paid' ? '#10b981' : 'var(--primary,#3b82f6)');
          p.style.color = '#fff';
          p.style.borderColor = 'transparent';
        } else {
          p.classList.remove("active");
          p.style.background = 'transparent';
          p.style.color = p.dataset.status === 'unpaid' ? '#ef4444' : (p.dataset.status === 'paid' ? '#10b981' : 'var(--text1,#0f172a)');
          p.style.borderColor = p.dataset.status === 'unpaid' ? '#fca5a5' : (p.dataset.status === 'paid' ? '#86efac' : 'var(--border,#cbd5e1)');
        }
      });
      fetchPayables(true);
    });
  });

  document.getElementById("refreshPayablesBtn")?.addEventListener("click", () => fetchPayables(false));
  document.getElementById("payablesSearchInput")?.addEventListener("input", () => {
    clearTimeout(payablesSearchTimer);
    payablesSearchTimer = setTimeout(() => fetchPayables(true), 300);
  });
  document.getElementById("payablesStatusFilter")?.addEventListener("change", (e) => {
    currentStatusFilter = e.target.value;
    fetchPayables(true);
  });

  // Re-fetch when global company filter changes
  window.addEventListener("companyChanged", () => {
    fetchPayables(true);
  });

  await fetchPayables(true);
}

// ── Modal: Record Payment to Supplier ──
function openRecordPaymentModal(purchase, onSuccess) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(3px);";

  const pending = parseFloat(purchase.pending_amount || 0);
  const interest = parseFloat(purchase.accrued_interest || 0);
  const netPay = parseFloat(purchase.net_payable || 0);

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:480px;width:100%;background:var(--bg-primary);border-radius:12px;padding:22px;border:1px solid var(--border);box-shadow:0 20px 30px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:14px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">💳 Record Supplier Payment</h3>
        <button class="modal-close closePayModal">&times;</button>
      </div>

      <div style="background:var(--bg-card,#f8fafc);padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;font-size:12.5px;">
        <div>Supplier: <strong>${esc(purchase.supplier_legal_name || 'Direct Supplier')}</strong></div>
        <div>Bill No: <strong>${esc(purchase.purchase_invoice_no || 'Bill' + purchase.id)}</strong></div>
        <div style="display:flex;justify-content:space-between;margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);">
          <span>Pending Principal: <strong>₹${pending.toFixed(2)}</strong></span>
          <span>Accrued Interest: <strong style="color:#f59e0b;">₹${interest.toFixed(2)}</strong></span>
        </div>
        <div style="margin-top:4px;font-size:13.5px;font-weight:800;color:var(--primary);text-align:right;">
          Total Payable: ₹${netPay.toFixed(2)}
        </div>
      </div>

      <form id="recordPaymentForm">
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label" style="font-size:12px;font-weight:600;">Payment Amount (₹) *</label>
          <input type="number" step="0.01" id="payAmtInput" class="form-input" value="${pending.toFixed(2)}" max="${netPay.toFixed(2)}" required style="font-size:14px;font-weight:700;">
        </div>

        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12px;font-weight:600;">Payment Mode</label>
            <select id="payModeInput" class="form-select">
              <option value="bank">Bank Transfer / NEFT / RTGS</option>
              <option value="upi">UPI / GPay / PhonePe</option>
              <option value="cash">Cash</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" style="font-size:12px;font-weight:600;">Payment Date</label>
            <input type="date" id="payDateInput" class="form-input" value="${new Date().toISOString().split('T')[0]}">
          </div>
        </div>

        <div class="form-group" style="margin-bottom:16px;">
          <label class="form-label" style="font-size:12px;font-weight:600;">Payment Notes / Reference No.</label>
          <input type="text" id="payNotesInput" class="form-input" placeholder="e.g. UTR Ref #9982319023">
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary closePayModal">Cancel</button>
          <button type="submit" class="btn btn-success" style="font-weight:700;">✅ Confirm Payment</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closePayModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#recordPaymentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "✅ Confirm Payment";

    const amount = parseFloat(overlay.querySelector("#payAmtInput").value || 0);
    if (amount <= 0) return alert("Payment amount must be greater than 0.");

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Recording Payment...`;
    }

    const payload = {
      purchase_id: purchase.id,
      amount,
      payment_mode: overlay.querySelector("#payModeInput").value,
      payment_date: overlay.querySelector("#payDateInput").value,
      notes: overlay.querySelector("#payNotesInput").value.trim()
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=record-purchase-payment`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Payment recorded successfully!", "success");
        overlay.remove();
        if (onSuccess) onSuccess();
      } else {
        showToast(data.error || "Failed to record payment", "error");
      }
    } catch (err) {
      showToast("Error recording payment: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });
}

// ── Modal: Configure Purchase Interest Rate & Frequency ──
function openInterestConfigModal(purchase, onSuccess) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(3px);";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:440px;width:100%;background:var(--bg-primary);border-radius:12px;padding:22px;border:1px solid var(--border);box-shadow:0 20px 30px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:14px;">
        <h3 style="font-size:16px;font-weight:700;color:var(--text1);margin:0;">⚙️ Configure Interest Settings</h3>
        <button class="modal-close closeIntModal">&times;</button>
      </div>

      <div style="background:var(--bg-card,#f8fafc);padding:10px 12px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;font-size:12px;color:var(--text2);">
        Bill: <strong>${esc(purchase.purchase_invoice_no || 'Bill' + purchase.id)}</strong> | Supplier: <strong>${esc(purchase.supplier_legal_name || 'Direct Supplier')}</strong>
      </div>

      <form id="interestConfigForm">
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label" style="font-size:12px;font-weight:600;">Interest Rate (%) *</label>
          <input type="number" step="0.01" id="cfgIntRate" class="form-input" value="${purchase.interest_rate || 0}" required placeholder="e.g. 1.5">
        </div>

        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label" style="font-size:12px;font-weight:600;">Interest Frequency *</label>
          <select id="cfgIntFreq" class="form-select" required>
            <option value="monthly" ${(purchase.interest_frequency || 'monthly') === 'monthly' ? 'selected' : ''}>Monthly (Per Month %)</option>
            <option value="daily" ${(purchase.interest_frequency) === 'daily' ? 'selected' : ''}>Daily (Per Day %)</option>
            <option value="yearly" ${(purchase.interest_frequency) === 'yearly' ? 'selected' : ''}>Yearly (Per Annum %)</option>
          </select>
        </div>

        <div class="form-group" style="margin-bottom:16px;">
          <label class="form-label" style="font-size:12px;font-weight:600;">Payment Due Date</label>
          <input type="date" id="cfgDueDate" class="form-input" value="${purchase.due_date ? new Date(purchase.due_date).toISOString().split('T')[0] : ''}">
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary closeIntModal">Cancel</button>
          <button type="submit" class="btn btn-primary" style="font-weight:600;">💾 Save Interest Config</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll(".closeIntModal").forEach(b => b.addEventListener("click", () => overlay.remove()));

  overlay.querySelector("#interestConfigForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn && submitBtn.disabled) return;
    const origHtml = submitBtn ? submitBtn.innerHTML : "💾 Save Interest Config";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Saving...`;
    }

    const payload = {
      purchase_id: purchase.id,
      interest_rate: parseFloat(overlay.querySelector("#cfgIntRate").value || 0),
      interest_frequency: overlay.querySelector("#cfgIntFreq").value,
      due_date: overlay.querySelector("#cfgDueDate").value || null
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=update-purchase-interest`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Interest configuration updated!", "success");
        overlay.remove();
        if (onSuccess) onSuccess();
      } else {
        showToast(data.error || "Failed to update interest", "error");
      }
    } catch (err) {
      showToast("Error updating interest: " + err.message, "error");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  });
}



// ── Pure JS Barcode Generator (Code 39 SVG) ──
window.generateBarcodeSVG = function (text, height = 36, showText = true, textColor = '#dc2626') {
  if (!text) return '';
  const raw = String(text).toUpperCase().replace(/[^A-Z0-9\-\.\ \$\+\%]/g, '-');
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
  const narrow = 1.35, wide = 3.1, gap = 1.45, quietZone = 6;
  let x = quietZone;
  let rectsHtml = '';
  for (let c = 0; c < str.length; c++) {
    const pat = patterns[str[c]] || patterns['-'];
    for (let i = 0; i < 9; i++) {
      const isBar = (i % 2 === 0);
      const w = (pat[i] === '1') ? wide : narrow;
      if (isBar) rectsHtml += `<rect x="${x.toFixed(1)}" y="2" width="${w.toFixed(1)}" height="${height}" fill="#000000" />`;
      x += w;
    }
    x += gap;
  }
  const svgWidth = Math.ceil(x + quietZone);
  const svgHeight = height + (showText ? 18 : 4);
  const bgHtml = `<rect width="${svgWidth}" height="${svgHeight}" fill="#ffffff" />`;
  const textHtml = showText ? `<text x="${(svgWidth / 2).toFixed(1)}" y="${height + 14}" font-family="Consolas, monospace" font-size="13" font-weight="900" letter-spacing="1.2" text-anchor="middle" fill="${textColor || '#dc2626'}">${raw}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" style="display:block;margin:0 auto;background:#fff;">${bgHtml}${rectsHtml}${textHtml}</svg>`;
};

// ── Modal & Print Handler for Barcode Labels ──
function openBarcodePrintModal(products) {
  const prods = Array.isArray(products) ? products : [products];
  if (!prods.length) return showToast("No products selected", "warning");

  const existingOverlay = document.getElementById("barcodePrintModalOverlay");
  if (existingOverlay) existingOverlay.remove();

  // List of all products available for selection
  const availableProducts = (typeof allProductsList !== 'undefined' && Array.isArray(allProductsList) && allProductsList.length > 0)
    ? allProductsList
    : prods;

  const isSingle = prods.length === 1;
  const pSingle = isSingle ? prods[0] : null;

  // Calculate in-stock count helper
  const getProductStock = (p) => {
    if (!p) return 0;
    const s = p.current_stock != null ? p.current_stock : (p.stock != null ? p.stock : (p.stock_quantity != null ? p.stock_quantity : 0));
    return isNaN(parseInt(s, 10)) ? 0 : parseInt(s, 10);
  };

  // Helper to get formatted Rack Number text
  const getRackText = (p) => {
    if (!p) return '';
    const r = (p.rack_no != null ? String(p.rack_no) : '').trim();
    if (!r) return '';
    if (/^rack/i.test(r)) return r.toUpperCase();
    return 'RACK: ' + r.toUpperCase();
  };

  // State map: { [prodId]: { selected: boolean, count: number, stock: number } }
  const productStates = {};
  availableProducts.forEach(p => {
    const stk = getProductStock(p);
    let isSelected = false;
    let initialCount = stk > 0 ? (stk > 40 ? 40 : stk) : 1;

    if (pSingle) {
      isSelected = String(p.id) === String(pSingle.id);
      if (isSelected && stk > 0) initialCount = stk;
    } else {
      // Bulk view: All unselected by default on opening as requested
      isSelected = false;
    }

    productStates[p.id] = {
      selected: isSelected,
      count: initialCount,
      stock: stk
    };
  });

  let activePreviewProduct = pSingle || availableProducts.find(p => productStates[p.id] && productStates[p.id].selected) || availableProducts[0];
  let currentSearchQuery = "";
  let currentFilterTab = "all"; // 'all', 'selected', 'instock', 'highstock', 'outstock'

  const overlay = document.createElement("div");
  overlay.id = "barcodePrintModalOverlay";
  overlay.className = "modal-overlay";
  overlay.style.display = "flex";
  overlay.style.zIndex = "99999";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:1150px;width:96vw;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;border-radius:12px;box-shadow:0 20px 45px rgba(0,0,0,0.25);">
      <!-- Header -->
      <div class="modal-header" style="background:var(--bg-secondary);padding:14px 20px;border-bottom:1px solid var(--border-color);display:flex;justify-content:space-between;align-items:center;">
        <div>
          <h3 style="margin:0;font-size:17px;font-weight:700;display:flex;align-items:center;gap:8px;">
            <span>🏷️</span>
            <span>Print Barcode Sticker Labels</span>
            <span class="badge badge-info" style="font-size:11px;padding:3px 8px;font-weight:600;">Multi-Product Sheet Saver</span>
          </h3>
          <div style="font-size:12px;color:var(--text3);margin-top:2px;">
            Select multiple products with custom quantities to pack A4 sheets tightly and eliminate wasted sticker space.
          </div>
        </div>
        <button class="modal-close" id="closeBarcodePrintModal" style="font-size:22px;border:none;background:transparent;cursor:pointer;color:var(--text3);">&times;</button>
      </div>

      <!-- Modal Body -->
      <div class="modal-body" style="padding:16px 20px;overflow-y:auto;display:flex;flex-direction:column;gap:14px;flex:1;">
        
        <!-- Top Row: Settings & Live Preview -->
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:16px;align-items:stretch;">
          
          <!-- Left: Printer Format, Content Toggles & Sheet Utilization -->
          <div style="display:flex;flex-direction:column;gap:12px;">
            
            <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:10px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-weight:600;font-size:12.5px;margin-bottom:4px;">Printer / Format Type</label>
                <select id="bcFormatSelect" class="form-select" style="font-weight:600;font-size:12.5px;padding:7px 10px;">
                  <option value="a4_40" selected>📄 A4 Sticker Sheet (40 Labels - 4x10 Grid)</option>
                  <option value="a4_24">📄 A4 Sticker Sheet (24 Labels - 3x8 Grid)</option>
                  <option value="a4_sheet">📄 A4 Sheet (Standard 3x8 Grid / Normal Printer)</option>
                  <option value="thermal">🖨️ Thermal Roll (50mm x 25mm / 2x1 inch)</option>
                  <option value="thermal_large">🖨️ Large Thermal Roll (50mm x 38mm / 2x1.5 inch)</option>
                </select>
              </div>

              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-weight:600;font-size:12.5px;margin-bottom:4px;" title="Offset for partially used sticker sheets">
                  Skip Used Labels on 1st Page
                </label>
                <input type="number" id="bcSkipLabelsInput" class="form-input" min="0" max="39" value="0" style="font-weight:700;font-size:12.5px;padding:7px 10px;" placeholder="0 (start at top-left)">
              </div>
            </div>

            <!-- Content Toggles -->
            <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;padding:8px 12px;background:var(--bg-secondary);border-radius:6px;border:1px solid var(--border-color);align-items:center;">
              <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;">
                <input type="checkbox" id="bcShowComp" checked> Company
              </label>
              <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;">
                <input type="checkbox" id="bcShowModel" checked> 🏷️ Model
              </label>
              <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;">
                <input type="checkbox" id="bcShowPrice" checked> MRP / Price
              </label>
              <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;">
                <input type="checkbox" id="bcShowHsn" checked> HSN
              </label>
              <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;color:#dc2626;">
                <input type="checkbox" id="bcShowRack" checked> 📍 Rack (Vertical Red)
              </label>
            </div>

            <!-- Space-Saver & Packing Status Card -->
            <div id="bcPackingCard" style="background:#f0fdf4;border:1.5px solid #86efac;border-radius:8px;padding:10px 14px;display:flex;flex-direction:column;gap:6px;">
              <!-- Dynamic packing metrics injected here -->
            </div>

          </div>

          <!-- Right: Live Sticker Preview Box -->
          <div style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:8px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span style="font-size:12px;font-weight:700;color:var(--text1);">Live Sticker Preview</span>
              <span id="bcPreviewProdTag" style="font-size:11px;color:var(--text3);max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
            </div>
            <div id="bcLivePreview" style="background:#fff;color:#000;border:2px dashed #94a3b8;border-radius:6px;padding:10px;text-align:center;max-width:320px;margin:0 auto;width:100%;box-shadow:0 2px 6px rgba(0,0,0,0.06);">
            </div>
            <div style="font-size:10.5px;color:var(--text3);text-align:center;margin-top:6px;">
              Click the <strong style="color:var(--text1);">👁️</strong> icon on any product row below to preview its sticker here.
            </div>
          </div>

        </div>

        <!-- Section B: Products Multi-Selection List -->
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:4px;">
          
          <!-- Section Header & Quick Batch Buttons -->
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <h4 style="margin:0;font-size:14px;font-weight:700;color:var(--text1);">📦 Products Selection List</h4>
              <span id="bcSelectedSummaryBadge" class="badge badge-primary" style="font-size:11px;padding:3px 10px;font-weight:700;">
                0 Selected
              </span>
            </div>

            <!-- Batch Action Buttons -->
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" id="bcSelectInStockBtn" style="font-size:11.5px;font-weight:600;padding:4px 10px;">
                ⚡ Select In-Stock (1-40)
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="bcSelectVisibleBtn" style="font-size:11.5px;font-weight:600;padding:4px 10px;">
                ✅ Select Filtered
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="bcDeselectAllBtn" style="font-size:11.5px;font-weight:600;padding:4px 10px;">
                ❌ Deselect All
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="bcSetStockQtyBtn" style="font-size:11.5px;font-weight:600;padding:4px 10px;color:#059669;border-color:#10b981;" title="Reset copies to each item's in-stock count">
                🔄 Qty = In-Stock
              </button>
            </div>
          </div>

          <!-- Search & Filter Chips Bar -->
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;background:var(--bg-secondary);padding:8px 12px;border-radius:8px;border:1px solid var(--border-color);">
            <div style="flex:1;min-width:240px;position:relative;">
              <input type="text" id="bcProductSearchInput" class="form-input" placeholder="🔍 Search by product name, SKU, model, rack..." style="font-size:12px;padding:6px 12px;width:100%;">
            </div>
            
            <div style="display:flex;gap:6px;flex-wrap:wrap;" id="bcFilterChipsContainer">
              <button type="button" class="btn btn-sm bc-filter-chip active" data-tab="all" style="font-size:11px;padding:3px 8px;border-radius:12px;">All (${availableProducts.length})</button>
              <button type="button" class="btn btn-sm bc-filter-chip" data-tab="selected" style="font-size:11px;padding:3px 8px;border-radius:12px;">Selected (<span id="chipCountSelected">0</span>)</button>
              <button type="button" class="btn btn-sm bc-filter-chip" data-tab="instock" style="font-size:11px;padding:3px 8px;border-radius:12px;">In-Stock 1-40</button>
              <button type="button" class="btn btn-sm bc-filter-chip" data-tab="highstock" style="font-size:11px;padding:3px 8px;border-radius:12px;">Stock &gt; 40</button>
              <button type="button" class="btn btn-sm bc-filter-chip" data-tab="outstock" style="font-size:11px;padding:3px 8px;border-radius:12px;">Out of Stock</button>
            </div>
          </div>

          <!-- Products Table / List -->
          <div style="border:1px solid var(--border-color);border-radius:8px;overflow:hidden;background:var(--bg-primary,#fff);max-height:360px;display:flex;flex-direction:column;">
            <div style="overflow-y:auto;flex:1;">
              <table class="table" style="width:100%;margin:0;font-size:12.5px;border-collapse:collapse;">
                <thead style="position:sticky;top:0;background:var(--bg-secondary);z-index:2;border-bottom:1.5px solid var(--border-color);box-shadow:0 1px 3px rgba(0,0,0,0.05);">
                  <tr>
                    <th style="width:46px;text-align:center;padding:8px 6px;">
                      <input type="checkbox" id="bcMasterCheckbox" style="cursor:pointer;width:16px;height:16px;accent-color:#2563eb;" title="Toggle visible products">
                    </th>
                    <th style="padding:8px 10px;text-align:left;">Product Details (Name, SKU, Model, Rack)</th>
                    <th style="width:140px;text-align:center;padding:8px 10px;">In Stock</th>
                    <th style="width:170px;text-align:center;padding:8px 10px;">Labels to Print</th>
                    <th style="width:70px;text-align:center;padding:8px 6px;">Preview</th>
                  </tr>
                </thead>
                <tbody id="bcProductTableBody">
                  <!-- Product Rows injected dynamically -->
                </tbody>
              </table>
            </div>
          </div>

        </div>

      </div>

      <!-- Footer -->
      <div class="modal-footer" style="display:flex;justify-content:space-between;align-items:center;padding:12px 20px;background:var(--bg-secondary);border-top:1px solid var(--border-color);flex-wrap:wrap;gap:10px;">
        <div id="bcFooterSummary" style="font-size:12.5px;color:var(--text2);">
          <!-- Footer live summary injected here -->
        </div>

        <div style="display:flex;gap:10px;">
          <button type="button" class="btn btn-secondary" id="cancelBarcodePrint">Cancel</button>
          <button type="button" class="btn btn-primary" id="doPrintBarcodeBtn" style="font-weight:700;display:inline-flex;align-items:center;gap:6px;padding:8px 20px;">
            <span>🖨️</span>
            <span id="doPrintBarcodeBtnText">Open Print Preview</span>
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  // ── Calculation & Metrics Engine ──
  const getPackingMetrics = (formatVal, skipCountVal = 0) => {
    const selectedItems = availableProducts
      .filter(p => productStates[p.id] && productStates[p.id].selected && productStates[p.id].count > 0)
      .map(p => ({ product: p, count: productStates[p.id].count }));

    const totalLabels = selectedItems.reduce((sum, item) => sum + item.count, 0);
    const skipCount = Math.max(0, parseInt(skipCountVal, 10) || 0);

    let perPage = 24;
    let isRoll = false;
    let formatLabel = "A4 24-Grid (3x8)";
    if (formatVal === 'a4_40') {
      perPage = 40;
      formatLabel = "A4 40-Grid (4x10)";
    } else if (formatVal === 'a4_24' || formatVal === 'a4_sheet') {
      perPage = 24;
      formatLabel = "A4 24-Grid (3x8)";
    } else if (formatVal === 'thermal') {
      perPage = 1;
      isRoll = true;
      formatLabel = "Thermal Roll (50x25mm)";
    } else if (formatVal === 'thermal_large') {
      perPage = 1;
      isRoll = true;
      formatLabel = "Thermal Roll (50x38mm)";
    }

    if (isRoll) {
      return {
        selectedItems,
        totalLabels,
        totalPages: totalLabels,
        blankSlotsOnLastPage: 0,
        perPage: 1,
        isRoll: true,
        percentFull: 100,
        skipCount: 0,
        formatLabel
      };
    }

    const totalSlots = skipCount + totalLabels;
    const totalPages = totalSlots > 0 ? Math.ceil(totalSlots / perPage) : 0;
    const fullCapacity = totalPages * perPage;
    const blankSlotsOnLastPage = totalPages > 0 ? (fullCapacity - totalSlots) : 0;
    const usedOnLastPage = totalPages > 0 ? (perPage - blankSlotsOnLastPage) : 0;
    const percentFull = totalPages > 0 ? Math.round((usedOnLastPage / perPage) * 100) : 0;

    return {
      selectedItems,
      totalLabels,
      totalPages,
      blankSlotsOnLastPage,
      perPage,
      isRoll: false,
      percentFull,
      skipCount,
      formatLabel
    };
  };

  // ── Render Packing Card & Footer ──
  const updatePackingCard = () => {
    const format = document.getElementById("bcFormatSelect")?.value || 'a4_40';
    const skipVal = parseInt(document.getElementById("bcSkipLabelsInput")?.value, 10) || 0;
    const metrics = getPackingMetrics(format, skipVal);

    const packingCard = document.getElementById("bcPackingCard");
    const footerSummary = document.getElementById("bcFooterSummary");
    const printBtnText = document.getElementById("doPrintBarcodeBtnText");
    const printBtn = document.getElementById("doPrintBarcodeBtn");
    const selBadge = document.getElementById("bcSelectedSummaryBadge");
    const chipCount = document.getElementById("chipCountSelected");

    if (chipCount) chipCount.textContent = metrics.selectedItems.length;
    if (selBadge) selBadge.textContent = metrics.selectedItems.length + ' Products (' + metrics.totalLabels + ' Labels)';

    if (printBtnText) printBtnText.textContent = 'Open Print Preview (' + metrics.totalLabels + ' Labels)';
    if (printBtn) {
      printBtn.disabled = (metrics.totalLabels === 0);
      printBtn.style.opacity = (metrics.totalLabels === 0) ? '0.5' : '1';
    }

    if (footerSummary) {
      footerSummary.innerHTML = 'Selected: <strong style="color:var(--text1);">' + metrics.selectedItems.length + ' products</strong> &bull; Total: <strong style="color:#2563eb;">' + metrics.totalLabels + ' stickers</strong>' + (!metrics.isRoll ? (' &bull; Est. <strong style="color:var(--text1);">' + metrics.totalPages + ' ' + (metrics.totalPages === 1 ? 'sheet' : 'sheets') + '</strong> (' + metrics.formatLabel + ')') : '');
    }

    if (packingCard) {
      if (metrics.isRoll) {
        packingCard.style.background = "#eff6ff";
        packingCard.style.borderColor = "#93c5fd";
        packingCard.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-weight:700;font-size:12.5px;color:#1e40af;">🖨️ Continuous Roll Mode</span>
            <span class="badge badge-primary" style="font-size:11px;padding:2px 8px;">${metrics.totalLabels} Labels Total</span>
          </div>
          <div style="font-size:11.5px;color:#1e3a8a;">
            Stickers will print continuously one after another on the roll with zero blank space.
          </div>
        `;
      } else {
        if (metrics.totalLabels === 0) {
          packingCard.style.background = "#f8fafc";
          packingCard.style.borderColor = "#cbd5e1";
          packingCard.innerHTML = `
            <div style="font-size:12px;color:var(--text3);text-align:center;">
              Select at least one product with quantity &gt; 0 to calculate sheet utilization.
            </div>
          `;
        } else if (metrics.blankSlotsOnLastPage === 0) {
          packingCard.style.background = "#f0fdf4";
          packingCard.style.borderColor = "#86efac";
          packingCard.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-weight:700;font-size:12.5px;color:#166534;">🎉 100% Sheet Utilization (Zero Blank Waste!)</span>
              <span class="badge badge-success" style="font-size:11px;padding:2px 8px;">${metrics.totalPages} Full Sheet${metrics.totalPages > 1 ? 's' : ''}</span>
            </div>
            <div style="font-size:11.5px;color:#14532d;">
              Exact fit! All ${metrics.totalLabels} sticker slots are filled with <strong>0 blank spaces</strong> remaining on the page.
            </div>
          `;
        } else {
          packingCard.style.background = "#fffbeb";
          packingCard.style.borderColor = "#fcd34d";
          packingCard.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-weight:700;font-size:12.5px;color:#92400e;">📐 Sheet Space Saver: ${metrics.blankSlotsOnLastPage} Blank Stickers Left</span>
              <span style="font-size:11px;font-weight:700;background:#fde68a;color:#78350f;padding:2px 8px;border-radius:4px;">
                Page ${metrics.totalPages}: ${metrics.percentFull}% Full
              </span>
            </div>
            <div style="font-size:11.5px;color:#78350f;line-height:1.35;">
              Currently uses <strong>${metrics.totalPages} ${metrics.totalPages === 1 ? 'page' : 'pages'}</strong>.
              The last sheet has <strong>${metrics.blankSlotsOnLastPage} blank sticker${metrics.blankSlotsOnLastPage > 1 ? 's' : ''}</strong> available.
              <br><strong style="color:#b45309;">💡 Sheet-Saving Tip:</strong> Check ${metrics.blankSlotsOnLastPage} more label${metrics.blankSlotsOnLastPage > 1 ? 's' : ''} from the list below to use the full sheet completely!
            </div>
          `;
        }
      }
    }
  };

  // ── Render Live Sticker Preview ──
  const updatePreview = (targetProd) => {
    const previewEl = document.getElementById("bcLivePreview");
    const tagEl = document.getElementById("bcPreviewProdTag");
    if (!previewEl) return;

    const sample = targetProd || activePreviewProduct || availableProducts[0] || prods[0];
    if (!sample) return;
    activePreviewProduct = sample;

    if (tagEl) {
      tagEl.textContent = sample.name || '';
      tagEl.title = sample.name || '';
    }

    const showComp = document.getElementById("bcShowComp")?.checked ?? true;
    const showModel = document.getElementById("bcShowModel")?.checked ?? true;
    const showPrice = document.getElementById("bcShowPrice")?.checked ?? true;
    const showHsn = document.getElementById("bcShowHsn")?.checked ?? true;
    const showRack = document.getElementById("bcShowRack")?.checked ?? true;

    const compName = sample.company_name || 'MANASWINI ENTERPRISES';
    const skuCode = sample.sku || sample.display_sku || ('SKU-' + sample.id);
    const priceVal = sample.mrp ? '₹' + parseFloat(sample.mrp).toLocaleString('en-IN') : (sample.selling_rate ? '₹' + parseFloat(sample.selling_rate).toLocaleString('en-IN') : '');
    const svgCode = (typeof window.generateBarcodeSVG === 'function')
      ? window.generateBarcodeSVG(skuCode, 32, true, '#dc2626')
      : `<div style="font-family:monospace;font-weight:bold;font-size:12px;letter-spacing:2px;padding:2px 0;">*${esc(skuCode)}*</div>`;
    const rackVal = (sample.rack_no && sample.rack_no.trim()) ? getRackText(sample) : 'RACK: A-01';
    const modelText = sample.model ? String(sample.model).trim() : '';

    previewEl.innerHTML = `
      <div style="display:flex;flex-direction:row;align-items:stretch;width:100%;min-height:92px;">
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:#1e293b;line-height:1.2;">
            ${showComp ? esc(compName) : ''}
          </div>
          <div style="font-size:12px;font-weight:700;color:#0f172a;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
            ${esc(sample.name)}
          </div>
          ${(showModel && modelText) ? `
            <div style="font-size:10px;font-weight:600;color:#475569;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
              ${esc(modelText)}
            </div>
          ` : ''}
          <div style="margin:3px 0;width:100%;display:flex;justify-content:center;">
            ${svgCode}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;font-weight:700;color:#0f172a;margin-top:2px;padding:0 2px;width:100%;">
            <span>${showHsn && sample.hsn_sac ? 'HSN: ' + esc(sample.hsn_sac) : ''}</span>
            <span style="font-size:11px;color:#0f172a;font-weight:700;">${showPrice && priceVal ? 'MRP: ' + priceVal : ''}</span>
          </div>
        </div>
        ${showRack ? `
          <div style="border-left:1.5px dashed #ef4444;margin-left:8px;padding-left:6px;display:flex;align-items:center;justify-content:center;background:#fff5f5;border-radius:0 4px 4px 0;">
            <span style="writing-mode:vertical-rl;text-orientation:mixed;transform:rotate(180deg);font-size:11px;font-weight:900;letter-spacing:0.8px;text-transform:uppercase;color:#dc2626;white-space:nowrap;">
              ${esc(rackVal)}
            </span>
          </div>
        ` : ''}
      </div>
    `;

    // Subtle pulse animation on preview container for instant visual feedback
    previewEl.style.transition = 'transform 0.15s ease, border-color 0.15s ease';
    previewEl.style.transform = 'scale(1.02)';
    previewEl.style.borderColor = '#2563eb';
    setTimeout(() => {
      if (previewEl) {
        previewEl.style.transform = 'scale(1)';
        previewEl.style.borderColor = '#94a3b8';
      }
    }, 200);
  };

  // ── Render Products Table Rows with Live Filters ──
  const renderProductTable = () => {
    const tbody = document.getElementById("bcProductTableBody");
    if (!tbody) return;

    const q = (currentSearchQuery || '').toLowerCase().trim();
    const baseVisible = availableProducts.filter(p => {
      const state = productStates[p.id];
      const stk = state.stock;

      // Filter Tab logic
      if (currentFilterTab === 'selected' && !state.selected) return false;
      if (currentFilterTab === 'instock' && (stk <= 0 || stk > 40)) return false;
      if (currentFilterTab === 'highstock' && stk <= 40) return false;
      if (currentFilterTab === 'outstock' && stk > 0) return false;

      // Search Query logic
      if (q) {
        if (window.ErpProductSearch && typeof window.ErpProductSearch.match === "function") {
          return window.ErpProductSearch.match(p, q);
        }
        const nameMatch = (p.name || '').toLowerCase().includes(q);
        const skuMatch = (p.sku || p.display_sku || ('SKU-' + p.id)).toLowerCase().includes(q);
        const modelMatch = (p.model || '').toLowerCase().includes(q);
        const rackMatch = (p.rack_no || '').toLowerCase().includes(q);
        if (!nameMatch && !skuMatch && !modelMatch && !rackMatch) return false;
      }

      return true;
    });
    const visibleProducts = (q && window.ErpProductSearch && typeof window.ErpProductSearch.filterAndSort === "function")
      ? window.ErpProductSearch.filterAndSort(baseVisible, q)
      : baseVisible;

    if (visibleProducts.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align:center;padding:28px 14px;color:var(--text3);font-size:13px;">
            No products match the search and filter criteria.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = visibleProducts.map(p => {
      const state = productStates[p.id];
      const stk = state.stock;
      const sku = p.sku || p.display_sku || ('SKU-' + p.id);
      const isChecked = Boolean(state.selected);

      let stockBadgeHtml = '';
      if (stk <= 0) {
        stockBadgeHtml = '<span class="badge" style="background:#fee2e2;color:#991b1b;font-size:11px;padding:3px 8px;font-weight:600;">Out of Stock (0)</span>';
      } else if (stk > 40) {
        stockBadgeHtml = '<span class="badge" style="background:#fef3c7;color:#92400e;font-size:11px;padding:3px 8px;font-weight:700;" title="Stock > 40: High quantity item">' + stk + ' ' + esc(p.unit_of_measure || 'NOS') + ' ⚠️</span>';
      } else {
        stockBadgeHtml = '<span class="badge" style="background:#dcfce7;color:#166534;font-size:11px;padding:3px 8px;font-weight:700;">' + stk + ' ' + esc(p.unit_of_measure || 'NOS') + '</span>';
      }

      const isPreviewActive = activePreviewProduct && String(activePreviewProduct.id) === String(p.id);
      const previewBtnStyle = isPreviewActive
        ? 'padding:3px 8px;font-size:12px;background:#e0e7ff;border-color:#6366f1;color:#4338ca;font-weight:700;'
        : 'padding:3px 8px;font-size:12px;';

      const rowBg = isChecked ? 'background:rgba(37,99,235,0.06);border-left:3px solid #2563eb;' : 'border-left:3px solid transparent;';

      return `
        <tr class="bc-prod-row" data-id="${p.id}" style="cursor:pointer;transition:background 0.12s ease;${rowBg}">
          <td style="width:46px;text-align:center;padding:8px 6px;">
            <input type="checkbox" class="bc-prod-chk" data-id="${p.id}" ${isChecked ? 'checked' : ''} style="cursor:pointer;width:16px;height:16px;accent-color:#2563eb;">
          </td>
          <td style="padding:8px 10px;">
            <div style="font-weight:700;font-size:13px;color:var(--text1);line-height:1.3;">
              ${esc(p.name)}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:3px;font-size:11px;">
              <span style="color:#dc2626;font-weight:800;font-family:Consolas,monospace;letter-spacing:0.5px;">${esc(sku)}</span>
              ${p.model ? `<span style="background:var(--bg-secondary);padding:1px 6px;border-radius:4px;font-weight:600;color:var(--text2);border:1px solid var(--border-color);">🏷️ ${esc(p.model)}</span>` : ''}
              ${p.rack_no ? `<span style="color:#dc2626;font-weight:800;background:#fff5f5;padding:1px 6px;border-radius:4px;border:1px dashed #ef4444;">📍 ${esc(getRackText(p))}</span>` : ''}
            </div>
          </td>
          <td style="width:140px;text-align:center;padding:8px 10px;">
            ${stockBadgeHtml}
          </td>
          <td style="width:170px;text-align:center;padding:8px 10px;">
            <div style="display:inline-flex;align-items:center;gap:3px;">
              <button type="button" class="btn btn-sm btn-outline bc-qty-minus" data-id="${p.id}" style="padding:2px 7px;font-weight:bold;font-size:12px;">−</button>
              <input type="number" class="form-input bc-qty-inp" data-id="${p.id}" min="1" max="10000" value="${state.count}" style="width:55px;text-align:center;font-weight:700;font-size:12px;padding:3px 4px;margin:0;">
              <button type="button" class="btn btn-sm btn-outline bc-qty-plus" data-id="${p.id}" style="padding:2px 7px;font-weight:bold;font-size:12px;">+</button>
              <button type="button" class="btn btn-sm btn-outline bc-qty-max" data-id="${p.id}" title="Set copies to current in-stock count" style="padding:2px 5px;font-size:10px;font-weight:700;color:#059669;border-color:#10b981;">Max</button>
            </div>
          </td>
          <td style="width:70px;text-align:center;padding:8px 6px;">
            <button type="button" class="btn btn-sm btn-outline bc-preview-btn" data-id="${p.id}" title="Preview this sticker" style="${previewBtnStyle}">
              👁️
            </button>
          </td>
        </tr>
      `;
    }).join('');

    // Attach direct click listeners to preview buttons for instant responsiveness
    tbody.querySelectorAll(".bc-preview-btn").forEach(btn => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const pId = btn.getAttribute("data-id");
        const prod = availableProducts.find(x => String(x.id) === String(pId));
        if (prod) {
          activePreviewProduct = prod;
          updatePreview(prod);
          tbody.querySelectorAll(".bc-preview-btn").forEach(b => {
            b.style.background = "";
            b.style.borderColor = "";
            b.style.color = "";
            b.style.fontWeight = "";
          });
          btn.style.background = "#e0e7ff";
          btn.style.borderColor = "#6366f1";
          btn.style.color = "#4338ca";
          btn.style.fontWeight = "700";
        }
      });
    });

    // Update master checkbox state
    const masterChk = document.getElementById("bcMasterCheckbox");
    if (masterChk) {
      const allVisibleChecked = visibleProducts.length > 0 && visibleProducts.every(p => productStates[p.id].selected);
      const someVisibleChecked = visibleProducts.some(p => productStates[p.id].selected);
      masterChk.checked = allVisibleChecked;
      masterChk.indeterminate = (!allVisibleChecked && someVisibleChecked);
    }
  };

  // ── Event Handlers ──

  // Format and Skip input changes
  overlay.querySelector("#bcFormatSelect")?.addEventListener("change", () => {
    updatePackingCard();
    updatePreview();
  });
  overlay.querySelector("#bcSkipLabelsInput")?.addEventListener("input", updatePackingCard);

  // Content toggles
  overlay.querySelectorAll("#bcShowComp, #bcShowModel, #bcShowPrice, #bcShowHsn, #bcShowRack").forEach(chk => {
    chk.addEventListener("change", () => updatePreview());
  });

  // Search input
  let bcSearchTimer = null;
  overlay.querySelector("#bcProductSearchInput")?.addEventListener("input", (e) => {
    clearTimeout(bcSearchTimer);
    const val = e.target.value;
    bcSearchTimer = setTimeout(() => {
      currentSearchQuery = val;
      renderProductTable();
    }, 300);
  });

  // Filter Chips click
  overlay.querySelector("#bcFilterChipsContainer")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".bc-filter-chip");
    if (!chip) return;
    overlay.querySelectorAll(".bc-filter-chip").forEach(c => {
      c.classList.remove("active", "btn-primary");
      c.classList.add("btn-outline");
    });
    chip.classList.add("active", "btn-primary");
    chip.classList.remove("btn-outline");
    currentFilterTab = chip.getAttribute("data-tab") || 'all';
    renderProductTable();
  });

  // Batch action buttons
  overlay.querySelector("#bcSelectInStockBtn")?.addEventListener("click", () => {
    availableProducts.forEach(p => {
      const stk = productStates[p.id].stock;
      if (stk > 0 && stk <= 40) {
        productStates[p.id].selected = true;
        productStates[p.id].count = stk;
      } else {
        productStates[p.id].selected = false;
      }
    });
    renderProductTable();
    updatePackingCard();
  });

  overlay.querySelector("#bcSelectVisibleBtn")?.addEventListener("click", () => {
    const q = (currentSearchQuery || '').toLowerCase().trim();
    availableProducts.forEach(p => {
      const state = productStates[p.id];
      const stk = state.stock;

      let match = true;
      if (currentFilterTab === 'selected' && !state.selected) match = false;
      if (currentFilterTab === 'instock' && (stk <= 0 || stk > 40)) match = false;
      if (currentFilterTab === 'highstock' && stk <= 40) match = false;
      if (currentFilterTab === 'outstock' && stk > 0) match = false;

      if (q && match) {
        const nameMatch = (p.name || '').toLowerCase().includes(q);
        const skuMatch = (p.sku || p.display_sku || ('SKU-' + p.id)).toLowerCase().includes(q);
        const modelMatch = (p.model || '').toLowerCase().includes(q);
        const rackMatch = (p.rack_no || '').toLowerCase().includes(q);
        if (!nameMatch && !skuMatch && !modelMatch && !rackMatch) match = false;
      }

      if (match) {
        state.selected = true;
        if (state.count <= 0) state.count = stk > 0 ? (stk > 40 ? 40 : stk) : 1;
      }
    });
    renderProductTable();
    updatePackingCard();
  });

  overlay.querySelector("#bcDeselectAllBtn")?.addEventListener("click", () => {
    availableProducts.forEach(p => {
      productStates[p.id].selected = false;
    });
    renderProductTable();
    updatePackingCard();
  });

  overlay.querySelector("#bcSetStockQtyBtn")?.addEventListener("click", () => {
    availableProducts.forEach(p => {
      const stk = productStates[p.id].stock;
      if (productStates[p.id].selected && stk > 0) {
        productStates[p.id].count = stk;
      }
    });
    renderProductTable();
    updatePackingCard();
    showToast("Updated quantities to in-stock counts for selected items", "info");
  });

  // Master Checkbox
  overlay.querySelector("#bcMasterCheckbox")?.addEventListener("change", (e) => {
    const isChecked = e.target.checked;
    const q = (currentSearchQuery || '').toLowerCase().trim();
    availableProducts.forEach(p => {
      const state = productStates[p.id];
      const stk = state.stock;

      let match = true;
      if (currentFilterTab === 'selected' && !state.selected) match = false;
      if (currentFilterTab === 'instock' && (stk <= 0 || stk > 40)) match = false;
      if (currentFilterTab === 'highstock' && stk <= 40) match = false;
      if (currentFilterTab === 'outstock' && stk > 0) match = false;

      if (q && match) {
        const nameMatch = (p.name || '').toLowerCase().includes(q);
        const skuMatch = (p.sku || p.display_sku || ('SKU-' + p.id)).toLowerCase().includes(q);
        const modelMatch = (p.model || '').toLowerCase().includes(q);
        const rackMatch = (p.rack_no || '').toLowerCase().includes(q);
        if (!nameMatch && !skuMatch && !modelMatch && !rackMatch) match = false;
      }

      if (match) {
        state.selected = isChecked;
        if (isChecked && state.count <= 0) {
          state.count = stk > 0 ? (stk > 40 ? 40 : stk) : 1;
        }
      }
    });
    renderProductTable();
    updatePackingCard();
  });

  // Table Body Delegation: Row Click, Checkbox, Stepper buttons, Preview
  overlay.querySelector("#bcProductTableBody")?.addEventListener("click", (e) => {
    const row = e.target.closest(".bc-prod-row");
    if (!row) return;
    const prodId = row.getAttribute("data-id");
    const state = productStates[prodId];
    if (!state) return;

    // Preview button clicked
    const previewBtn = e.target.closest(".bc-preview-btn");
    if (previewBtn) {
      e.stopPropagation();
      e.preventDefault();
      const pId = previewBtn.getAttribute("data-id") || prodId;
      const prod = availableProducts.find(x => String(x.id) === String(pId));
      if (prod) {
        activePreviewProduct = prod;
        updatePreview(prod);
        overlay.querySelectorAll(".bc-preview-btn").forEach(b => {
          b.style.background = "";
          b.style.borderColor = "";
          b.style.color = "";
          b.style.fontWeight = "";
        });
        previewBtn.style.background = "#e0e7ff";
        previewBtn.style.borderColor = "#6366f1";
        previewBtn.style.color = "#4338ca";
        previewBtn.style.fontWeight = "700";
      }
      return;
    }

    // Plus button clicked
    if (e.target.closest(".bc-qty-plus")) {
      e.stopPropagation();
      e.preventDefault();
      state.count = Math.min(10000, (parseInt(state.count, 10) || 0) + 1);
      state.selected = true;
      renderProductTable();
      updatePackingCard();
      return;
    }

    // Minus button clicked
    if (e.target.closest(".bc-qty-minus")) {
      e.stopPropagation();
      e.preventDefault();
      state.count = Math.max(1, (parseInt(state.count, 10) || 1) - 1);
      renderProductTable();
      updatePackingCard();
      return;
    }

    // Max button clicked
    if (e.target.closest(".bc-qty-max")) {
      e.stopPropagation();
      e.preventDefault();
      state.count = state.stock > 0 ? state.stock : 1;
      state.selected = true;
      renderProductTable();
      updatePackingCard();
      return;
    }

    // Direct clicks on quantity inputs -> do not toggle row selection
    if (e.target.closest(".bc-qty-inp") || e.target.closest("input[type='number']")) {
      e.stopPropagation();
      return;
    }

    // Checkbox directly clicked
    if (e.target.classList.contains("bc-prod-chk")) {
      state.selected = e.target.checked;
      if (state.selected && state.count <= 0) {
        state.count = state.stock > 0 ? (state.stock > 40 ? 40 : state.stock) : 1;
      }
      const prod = availableProducts.find(x => String(x.id) === String(prodId));
      if (prod && state.selected) updatePreview(prod);
      renderProductTable();
      updatePackingCard();
      return;
    }

    // Guard: ignore clicks on any remaining interactive controls
    if (e.target.closest("button, input, select, label")) {
      return;
    }

    // Row body clicked (outside inputs) -> toggle selection
    state.selected = !state.selected;
    if (state.selected && state.count <= 0) {
      state.count = state.stock > 0 ? (state.stock > 40 ? 40 : state.stock) : 1;
    }
    const prod = availableProducts.find(x => String(x.id) === String(prodId));
    if (prod && state.selected) updatePreview(prod);
    renderProductTable();
    updatePackingCard();
  });

  // Table Body Delegation for direct input typing in quantity input
  overlay.querySelector("#bcProductTableBody")?.addEventListener("change", (e) => {
    if (e.target.classList.contains("bc-qty-inp")) {
      const prodId = e.target.getAttribute("data-id");
      const state = productStates[prodId];
      if (state) {
        const val = parseInt(e.target.value, 10);
        state.count = isNaN(val) || val <= 0 ? 1 : Math.min(10000, val);
        state.selected = true;
        renderProductTable();
        updatePackingCard();
      }
    }
  });

  // Modal Close & Cancel
  overlay.querySelector("#closeBarcodePrintModal")?.addEventListener("click", () => overlay.remove());
  overlay.querySelector("#cancelBarcodePrint")?.addEventListener("click", () => overlay.remove());

  // Print Action Button
  overlay.querySelector("#doPrintBarcodeBtn")?.addEventListener("click", () => {
    const format = document.getElementById("bcFormatSelect")?.value || 'a4_40';
    const skipCount = parseInt(document.getElementById("bcSkipLabelsInput")?.value, 10) || 0;
    const showComp = document.getElementById("bcShowComp")?.checked ?? true;
    const showModel = document.getElementById("bcShowModel")?.checked ?? true;
    const showPrice = document.getElementById("bcShowPrice")?.checked ?? true;
    const showHsn = document.getElementById("bcShowHsn")?.checked ?? true;
    const showRack = document.getElementById("bcShowRack")?.checked ?? true;

    const itemsToPrint = availableProducts
      .filter(p => productStates[p.id] && productStates[p.id].selected && productStates[p.id].count > 0)
      .map(p => ({ product: p, count: productStates[p.id].count }));

    if (!itemsToPrint.length) {
      return showToast("Please select at least one product with quantity > 0 to print.", "warning");
    }

    printBarcodeStickersWindow({
      items: itemsToPrint,
      format,
      showComp,
      showModel,
      showPrice,
      showHsn,
      showRack,
      skipLabels: skipCount
    });
  });

  // Initial Renders
  renderProductTable();
  updatePackingCard();
  updatePreview(activePreviewProduct);
}


function printBarcodeStickersWindow({ prods, items, format, qty, showComp, showModel = true, showPrice, showHsn, showRack = true, excludedHighStock = [], skipLabels = 0 }) {
  const printWin = window.open("", "_blank", "width=940,height=960");
  if (!printWin) return alert("Please allow popups to print barcode stickers.");

  const initialFormat = format || 'a4_sheet';
  const qtyPerProd = parseInt(qty, 10) || 1;

  // Build normalized print list: array of { product: p, count: N }
  let printItems = [];
  if (Array.isArray(items) && items.length > 0) {
    printItems = items;
  } else if (Array.isArray(prods) && prods.length > 0) {
    printItems = prods.map(p => ({ product: p, count: qtyPerProd }));
  }

  const totalCount = printItems.reduce((sum, item) => sum + (parseInt(item.count, 10) || 0), 0);
  const esc = (s) => (s == null ? '' : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const getRackText = (p) => {
    if (!p) return '';
    const r = (p.rack_no != null ? String(p.rack_no) : '').trim();
    if (!r) return '';
    if (/^rack/i.test(r)) return r.toUpperCase();
    return 'RACK: ' + r.toUpperCase();
  };

  function getPageCss(fmt) {
    if (fmt === 'thermal') {
      return '@page { size: 50mm 25mm; margin: 0mm; }';
    } else if (fmt === 'thermal_large') {
      return '@page { size: 50mm 38mm; margin: 0mm; }';
    } else if (fmt === 'a4_40') {
      return '@page { size: A4 portrait; margin: 6mm 4mm; }';
    } else {
      return '@page { size: A4 portrait; margin: 8mm 6mm; }';
    }
  }

  let stickersHtml = '';
  const skipCount = Math.max(0, parseInt(skipLabels, 10) || 0);
  if (skipCount > 0 && !initialFormat.startsWith('thermal')) {
    for (let s = 0; s < skipCount; s++) {
      stickersHtml += '<div class="barcode-sticker empty-skip-slot" style="visibility:hidden !important;border:none !important;background:transparent !important;box-shadow:none !important;" aria-hidden="true"></div>';
    }
  }

  printItems.forEach(({ product: p, count: itemCount }) => {
    const count = parseInt(itemCount, 10) || 1;
    const compName = p.company_name || 'MANASWINI ENTERPRISES';
    const skuCode = p.sku || p.display_sku || ('SKU-' + p.id);
    const priceVal = p.mrp ? '₹' + parseFloat(p.mrp).toLocaleString('en-IN') : (p.selling_rate ? '₹' + parseFloat(p.selling_rate).toLocaleString('en-IN') : '');
    const svgCode = window.generateBarcodeSVG ? window.generateBarcodeSVG(skuCode, 32, true, '#dc2626') :  `<div style="font-family:monospace;font-weight:bold;font-size:12px;letter-spacing:2px;padding:2px 0;">*${esc(skuCode)}*</div>`;
    const modelText = p.model ? String(p.model).trim() : '';
    const rackLabel = (p.rack_no && p.rack_no.trim()) ? getRackText(p) : 'RACK: —';
    const hasRack = Boolean(showRack && (p.rack_no || showRack));

    const singleSticker = `
      <div class="barcode-sticker ${hasRack ? 'has-rack' : ''}">
        <div class="sticker-body">
          ${showComp ? `<div class="comp-title">${esc(compName)}</div>` : ''}
          <div class="prod-name" title="${esc(p.name || '')}">${esc(p.name || '')}</div>
          ${(showModel && modelText) ? `<div class="prod-sub" title="${esc(modelText)}">${esc(modelText)}</div>` : ''}
          <div class="barcode-svg-container">${svgCode}</div>
          <div class="sticker-footer">
            <span class="hsn-tag">${showHsn && p.hsn_sac ? 'HSN: ' + esc(p.hsn_sac) : ''}</span>
            <span class="price-tag">${showPrice && priceVal ? 'MRP: ' + priceVal : ''}</span>
          </div>
        </div>
        ${hasRack ? `
          <div class="sticker-rack-col">
            <span class="rack-vertical-text">${esc(rackLabel)}</span>
          </div>
        ` : ''}
      </div>
    `;

    for (let i = 0; i < count; i++) {
      stickersHtml += singleSticker;
    }
  });

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Barcode Stickers (${totalCount} Labels) - Manageetha ERP</title>
  <style id="pageStyle">
    ${getPageCss(initialFormat)}
  </style>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
      min-height: 100vh;
    }

    /* Screen Preview Toolbar */
    @media screen {
      .print-actions {
        position: sticky;
        top: 0;
        z-index: 1000;
        background: #ffffff;
        padding: 12px 20px;
        border-bottom: 2px solid #e2e8f0;
        box-shadow: 0 4px 12px rgba(0,0,0,0.08);
      }
      .actions-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        flex-wrap: wrap;
      }
      .format-selector-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
      .format-select {
        padding: 7px 12px;
        font-size: 13px;
        font-weight: 600;
        border: 1.5px solid #2563eb;
        border-radius: 6px;
        background: #f8fafc;
        color: #1e293b;
        cursor: pointer;
        outline: none;
      }
      .guide-notice {
        margin-top: 8px;
        padding: 6px 12px;
        background: #eff6ff;
        border-left: 3px solid #3b82f6;
        border-radius: 4px;
        font-size: 11.5px;
        color: #1e40af;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .print-btn {
        background: #2563eb;
        color: #ffffff;
        border: none;
        padding: 9px 22px;
        font-weight: 700;
        font-size: 14px;
        border-radius: 6px;
        cursor: pointer;
        box-shadow: 0 2px 6px rgba(37,99,235,0.35);
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: background 0.15s ease;
      }
      .print-btn:hover {
        background: #1d4ed8;
      }
      .preview-area {
        padding: 24px;
        display: flex;
        justify-content: center;
      }
      /* Screen Layout for A4 sheet modes */
      body.mode-a4_sheet .stickers-container,
      body.mode-a4_24 .stickers-container {
        display: grid;
        grid-template-columns: repeat(3, 64mm);
        gap: 3mm 2.5mm;
        background: #ffffff;
        padding: 10mm 8mm;
        box-shadow: 0 4px 16px rgba(0,0,0,0.12);
        border-radius: 4px;
        width: max-content;
      }
      body.mode-a4_40 .stickers-container {
        display: grid;
        grid-template-columns: repeat(4, 48mm);
        gap: 2mm 2mm;
        background: #ffffff;
        padding: 8mm 6mm;
        box-shadow: 0 4px 16px rgba(0,0,0,0.12);
        border-radius: 4px;
        width: max-content;
      }
      /* Screen Layout for Thermal modes */
      body.mode-thermal .stickers-container,
      body.mode-thermal_large .stickers-container {
        display: flex;
        flex-direction: column;
        gap: 8px;
        align-items: center;
      }
      body.mode-thermal .barcode-sticker,
      body.mode-thermal_large .barcode-sticker {
        box-shadow: 0 2px 6px rgba(0,0,0,0.08);
      }
    }

    /* Sticker Core Styles (Applies to both screen and print) */
    .barcode-sticker {
      background: #ffffff;
      border: 1px dashed #cbd5e1;
      border-radius: 3px;
      padding: 1.5mm 1.5mm 1.5mm 2mm;
      display: flex;
      flex-direction: row;
      align-items: stretch;
      box-sizing: border-box;
      overflow: hidden;
      line-height: 1.15;
      position: relative;
    }

    .sticker-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      text-align: center;
      overflow: hidden;
    }

    .sticker-rack-col {
      display: flex;
      align-items: center;
      justify-content: center;
      margin-left: 1.5mm;
      padding-left: 1mm;
      border-left: 1px dashed #ef4444;
      flex-shrink: 0;
      box-sizing: border-box;
      background: #fff5f5;
      border-radius: 0 2px 2px 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .rack-vertical-text {
      writing-mode: vertical-rl;
      text-orientation: mixed;
      transform: rotate(180deg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace, sans-serif;
      font-size: 8px;
      font-weight: 900;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      color: #dc2626 !important;
      white-space: nowrap;
      line-height: 1;
      display: inline-block;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    body.hide-borders .barcode-sticker {
      border-color: transparent !important;
    }
    body.hide-borders .sticker-rack-col {
      border-left-color: transparent !important;
      background: transparent !important;
    }
    body.hide-rack .sticker-rack-col {
      display: none !important;
    }
    body.hide-model .prod-sub {
      display: none !important;
    }

    /* Exact dimensions per mode */
    body.mode-a4_sheet .barcode-sticker,
    body.mode-a4_24 .barcode-sticker {
      width: 64mm;
      height: 33mm;
      max-width: 64mm;
      max-height: 33mm;
    }
    body.mode-a4_sheet .sticker-rack-col,
    body.mode-a4_24 .sticker-rack-col {
      width: 5.5mm;
      max-width: 6mm;
    }

    body.mode-a4_40 .barcode-sticker {
      width: 48mm;
      height: 25.5mm;
      max-width: 48mm;
      max-height: 25.5mm;
      padding: 1mm 1mm;
    }
    body.mode-a4_40 .sticker-rack-col {
      width: 4.8mm;
      max-width: 5.2mm;
      margin-left: 1mm;
      padding-left: 0.8mm;
    }
    body.mode-a4_40 .rack-vertical-text {
      font-size: 7.5px;
      font-weight: 900;
      color: #dc2626 !important;
    }
    body.mode-a4_40 .barcode-svg-container svg {
      width: 100% !important;
      max-width: 100% !important;
      height: 13.5mm !important;
      max-height: 14mm !important;
    }

    body.mode-thermal .barcode-sticker {
      width: 50mm;
      height: 25mm;
      max-width: 50mm;
      max-height: 25mm;
      padding: 1.2mm 1.5mm;
    }
    body.mode-thermal .sticker-rack-col {
      width: 4.8mm;
      max-width: 5.2mm;
      margin-left: 1mm;
      padding-left: 0.8mm;
    }
    body.mode-thermal .rack-vertical-text {
      font-size: 7px;
      font-weight: 900;
      color: #dc2626 !important;
    }

    body.mode-thermal_large .barcode-sticker {
      width: 50mm;
      height: 38mm;
      max-width: 50mm;
      max-height: 38mm;
      padding: 2mm 2.5mm;
    }
    body.mode-thermal_large .sticker-rack-col {
      width: 5.5mm;
      max-width: 6mm;
    }

    /* Internal typography & elements */
    .comp-title {
      font-size: 7.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
      margin-bottom: 1.5px;
      line-height: 1;
    }
    .prod-name {
      font-size: 9px;
      font-weight: 800;
      color: #000000;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
      margin-bottom: 1px;
      line-height: 1.15;
    }
    .prod-sub {
      font-size: 7.5px;
      font-weight: 600;
      color: #475569;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
      margin-bottom: 1px;
      line-height: 1;
    }
    .barcode-svg-container {
      margin: 1px 0;
      display: flex;
      justify-content: center;
      align-items: center;
      width: 100%;
    }
    .barcode-svg-container svg {
      max-width: 96%;
      height: auto;
      max-height: 14mm;
      display: block;
    }
    .sticker-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      width: 100%;
      font-size: 7px;
      font-weight: 700;
      color: #0f172a;
      margin-top: 1px;
      padding: 0 1px;
      line-height: 1;
    }
    .price-tag {
      font-size: 8px;
      font-weight: 800;
      color: #000000;
    }
    .hsn-tag {
      font-size: 7px;
      color: #334155;
    }

    /* Print Styles */
    @media print {
      body {
        background: #ffffff !important;
        margin: 0 !important;
        padding: 0 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .rack-vertical-text {
        color: #dc2626 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body.mode-a4_sheet .rack-vertical-text,
      body.mode-a4_24 .rack-vertical-text,
      body.mode-thermal_large .rack-vertical-text {
        font-size: 8px !important;
        font-weight: 900 !important;
      }
      body.mode-a4_40 .rack-vertical-text {
        font-size: 7.5px !important;
        font-weight: 900 !important;
      }
      body.mode-thermal .rack-vertical-text {
        font-size: 7px !important;
        font-weight: 900 !important;
      }
      body.mode-a4_40 .barcode-svg-container svg {
        width: 100% !important;
        max-width: 100% !important;
        height: 13.5mm !important;
        max-height: 14mm !important;
      }
      .print-actions {
        display: none !important;
      }
      .preview-area {
        padding: 0 !important;
        margin: 0 !important;
        display: block !important;
      }

      /* A4 3x8 Sheet Grid (24 labels per page) */
      body.mode-a4_sheet .stickers-container,
      body.mode-a4_24 .stickers-container {
        display: grid !important;
        grid-template-columns: repeat(3, 63mm) !important;
        gap: 3mm 2mm !important;
        margin: 0 auto !important;
        padding: 0 !important;
        width: 100% !important;
        background: none !important;
        box-shadow: none !important;
      }
      body.mode-a4_sheet .barcode-sticker,
      body.mode-a4_24 .barcode-sticker {
        width: 63mm !important;
        height: 33mm !important;
        max-width: 63mm !important;
        max-height: 33mm !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        page-break-after: auto !important;
        break-after: auto !important;
        margin: 0 !important;
      }

      /* A4 4x10 Sheet Grid (40 labels per page) */
      body.mode-a4_40 .stickers-container {
        display: grid !important;
        grid-template-columns: repeat(4, 47mm) !important;
        gap: 2mm 1.5mm !important;
        margin: 0 auto !important;
        padding: 0 !important;
        width: 100% !important;
        background: none !important;
        box-shadow: none !important;
      }
      body.mode-a4_40 .barcode-sticker {
        width: 47mm !important;
        height: 25.5mm !important;
        max-width: 47mm !important;
        max-height: 25.5mm !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        page-break-after: auto !important;
        break-after: auto !important;
        margin: 0 !important;
      }

      /* Thermal Roll 50x25mm (1 label per tear) */
      body.mode-thermal .stickers-container {
        display: block !important;
        width: 50mm !important;
        margin: 0 !important;
        padding: 0 !important;
        background: none !important;
        box-shadow: none !important;
      }
      body.mode-thermal .barcode-sticker {
        width: 50mm !important;
        height: 25mm !important;
        max-width: 50mm !important;
        max-height: 25mm !important;
        margin: 0 !important;
        padding: 1.2mm 1.5mm !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        page-break-after: always !important;
        break-after: page !important;
        border: none !important;
      }
      body.mode-thermal .barcode-sticker:last-child {
        page-break-after: avoid !important;
        break-after: avoid !important;
      }

      /* Large Thermal Roll 50x38mm (1 label per tear) */
      body.mode-thermal_large .stickers-container {
        display: block !important;
        width: 50mm !important;
        margin: 0 !important;
        padding: 0 !important;
        background: none !important;
        box-shadow: none !important;
      }
      body.mode-thermal_large .barcode-sticker {
        width: 50mm !important;
        height: 38mm !important;
        max-width: 50mm !important;
        max-height: 38mm !important;
        margin: 0 !important;
        padding: 2mm 2.5mm !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        page-break-after: always !important;
        break-after: page !important;
        border: none !important;
      }
      body.mode-thermal_large .barcode-sticker:last-child {
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
    }
  </style>
</head>
<body class="mode-${initialFormat}">
  <div class="print-actions">
    <div class="actions-row">
      <div>
        <h3 style="margin:0;font-size:16px;display:flex;align-items:center;gap:6px;">🏷️ Barcode Stickers Preview</h3>
        <div style="font-size:12px;color:#64748b;margin-top:2px;">
          Total Labels: <strong id="lblTotalCount" style="color:#0f172a;">${totalCount}</strong> |
          <span id="lblPagesEstimate" style="color:#2563eb;font-weight:600;"></span>
        </div>
      </div>

      <div class="format-selector-wrap">
        <label style="font-size:13px;font-weight:600;color:#334155;">Format Layout:</label>
        <select id="switchFormatSelect" class="format-select" onchange="switchFormat(this.value)">
          <option value="a4_sheet" ${initialFormat === 'a4_sheet' ? 'selected' : ''}>📄 A4 Sheet Grid (3x8 - 24 per page / Normal Printer & PDF)</option>
          <option value="a4_24" ${initialFormat === 'a4_24' ? 'selected' : ''}>📄 A4 Sheet Grid (3x8 - 24 per page)</option>
          <option value="a4_40" ${initialFormat === 'a4_40' ? 'selected' : ''}>📄 A4 Sheet Compact (4x10 - 40 per page)</option>
          <option value="thermal" ${initialFormat === 'thermal' ? 'selected' : ''}>🖨️ Thermal Roll (50mm x 25mm / 2x1 inch - 1 label per tear)</option>
          <option value="thermal_large" ${initialFormat === 'thermal_large' ? 'selected' : ''}>🖨️ Large Thermal Roll (50mm x 38mm / 2x1.5 inch)</option>
        </select>

        <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;margin-left:8px;">
          <input type="checkbox" id="chkCutBorders" checked onchange="toggleBorders(this.checked)"> Cut Guides
        </label>

        <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;margin-left:8px;font-weight:600;">
          <input type="checkbox" id="chkShowModel" ${showModel ? 'checked' : ''} onchange="toggleModel(this.checked)"> Model
        </label>

        <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;margin-left:8px;font-weight:600;color:#2563eb;">
          <input type="checkbox" id="chkShowRack" ${showRack ? 'checked' : ''} onchange="toggleRack(this.checked)"> Rack No
        </label>

        <button class="print-btn" onclick="window.print()">
          <span>🖨️</span> Print Labels Now
        </button>
      </div>
    </div>

    <div class="guide-notice">
      <span>💡 <strong>Printing Advice:</strong> For standard A4 paper or "Save as PDF", use <strong>A4 Sheet Grid</strong>. In print dialog, set Margins to <strong>Default/None</strong>. For barcode roll printers (TVS, TSC, Zebra), choose <strong>Thermal Roll</strong>.</span>
      <span id="quickFormatBadge" style="font-weight:700;text-transform:uppercase;font-size:11px;background:#dbeafe;padding:2px 8px;border-radius:4px;"></span>
    </div>

    ${excludedHighStock && excludedHighStock.length > 0 ? `
      <div style="margin-top:6px;padding:6px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:11.5px;color:#92400e;display:flex;justify-content:space-between;align-items:center;">
        <span>⚠️ <strong>Note:</strong> ${excludedHighStock.length} products with stock &gt; 40 were excluded from bulk printing. Select them individually in the modal to print their labels separately.</span>
      </div>
    ` : ''}
  </div>

  <div class="preview-area">
    <div id="stickersContainer" class="stickers-container">
      ${stickersHtml}
    </div>
  </div>

  <script>
    const totalCount = ${totalCount};

    function getPageCss(fmt) {
      if (fmt === 'thermal') {
        return '@page { size: 50mm 25mm; margin: 0mm; }';
      } else if (fmt === 'thermal_large') {
        return '@page { size: 50mm 38mm; margin: 0mm; }';
      } else if (fmt === 'a4_40') {
        return '@page { size: A4 portrait; margin: 6mm 4mm; }';
      } else {
        return '@page { size: A4 portrait; margin: 8mm 6mm; }';
      }
    }

    function updatePageEstimate(fmt) {
      const badge = document.getElementById('quickFormatBadge');
      const est = document.getElementById('lblPagesEstimate');
      if (fmt.startsWith('thermal')) {
        const sz = fmt === 'thermal_large' ? '50x38mm' : '50x25mm';
        badge.textContent = 'Thermal Roll (' + sz + ')';
        est.textContent = totalCount + ' individual roll labels';
      } else if (fmt === 'a4_40') {
        const pages = Math.ceil(totalCount / 40);
        badge.textContent = 'A4 40-Grid (4x10)';
        est.textContent = 'Est. ' + pages + ' A4 page' + (pages > 1 ? 's' : '') + ' (40 per page)';
      } else {
        const pages = Math.ceil(totalCount / 24);
        badge.textContent = 'A4 24-Grid (3x8)';
        est.textContent = 'Est. ' + pages + ' A4 page' + (pages > 1 ? 's' : '') + ' (24 per page)';
      }
    }

    function switchFormat(newFormat) {
      document.body.className = 'mode-' + newFormat;
      if (!document.getElementById('chkCutBorders').checked) {
        document.body.classList.add('hide-borders');
      }
      if (!document.getElementById('chkShowRack').checked) {
        document.body.classList.add('hide-rack');
      }
      if (!document.getElementById('chkShowModel').checked) {
        document.body.classList.add('hide-model');
      }
      document.getElementById('pageStyle').textContent = getPageCss(newFormat);
      updatePageEstimate(newFormat);
    }

    function toggleBorders(show) {
      if (show) {
        document.body.classList.remove('hide-borders');
      } else {
        document.body.classList.add('hide-borders');
      }
    }

    function toggleRack(show) {
      if (show) {
        document.body.classList.remove('hide-rack');
      } else {
        document.body.classList.add('hide-rack');
      }
    }

    function toggleModel(show) {
      if (show) {
        document.body.classList.remove('hide-model');
      } else {
        document.body.classList.add('hide-model');
      }
    }

    updatePageEstimate('${initialFormat}');
  </script>
</body>
</html>`;

  printWin.document.write(html);
  printWin.document.close();
}
window.openBarcodePrintModal = openBarcodePrintModal;
// ══════════════════════════════════════════════════════════════════════════
// 📜 ENTITY LEDGER (SUPPLIERS & DEALERS) MANAGEMENT SYSTEM
// ══════════════════════════════════════════════════════════════════════════

// ── View Ledger Modal (Exact Sonalika Statement Format) ──
async function openEntityLedgerModal(entityType = 'supplier', entityId, fromDate = null, toDate = null) {
  const existingModal = document.getElementById("entityLedgerModalOverlay");
  if (existingModal) existingModal.remove();

  const overlay = document.createElement("div");
  overlay.id = "entityLedgerModalOverlay";
  overlay.className = "modal-overlay";
  overlay.style.display = "flex";
  overlay.style.zIndex = "99999";

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:1300px;width:96vw;max-height:95vh;display:flex;flex-direction:column;overflow:hidden;background:var(--bg-primary,#fff);border-radius:12px;box-shadow:0 20px 40px rgba(0,0,0,0.2);">
      <div class="modal-header" style="background:linear-gradient(135deg,#1e1b4b,#312e81);color:#fff;padding:14px 20px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <h3 style="margin:0;font-size:17px;font-weight:700;display:flex;align-items:center;gap:8px;">
            <span>📜</span>
            <span id="elModalTitle">Loading Ledger Statement...</span>
          </h3>
          <div id="elModalSubtitle" style="font-size:12px;color:#c7d2fe;margin-top:2px;">
            Fetching statement records and calculating running balance...
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <button type="button" class="btn btn-sm btn-outline" id="elAddEntryBtn" style="color:#fff;border-color:#818cf8;background:rgba(255,255,255,0.1);font-weight:600;">
            📝 + Add Entry
          </button>
          <button type="button" class="btn btn-sm btn-outline" id="elPrintStatementBtn" style="color:#fff;border-color:#818cf8;background:rgba(255,255,255,0.1);font-weight:600;">
            🖨️ Print Statement
          </button>
          <button type="button" class="btn btn-sm btn-outline" id="elEditOpeningBtn" style="color:#fff;border-color:#818cf8;background:rgba(255,255,255,0.1);font-weight:600;">
            ⚙️ Opening Balance
          </button>
          <button class="modal-close" id="closeEntityLedgerModal" style="color:#fff;font-size:24px;border:none;background:none;cursor:pointer;">&times;</button>
        </div>
      </div>

      <div class="modal-body" style="padding:16px;overflow-y:auto;flex:1;background:var(--bg-secondary,#f8fafc);">
        
        <!-- Header Information Cards (Matching Sonalika Statement Header) -->
        <div id="elStatementHeader" style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:14px 18px;margin-bottom:14px;box-shadow:0 1px 3px rgba(0,0,0,0.05);display:grid;grid-template-columns:1.2fr 1fr;gap:20px;">
          <div id="elPartyInfo" style="font-size:12px;line-height:1.4;">
            <div class="spinner"></div> Loading party information...
          </div>
          <div id="elCompanyInfo" style="font-size:12px;line-height:1.4;text-align:right;">
            <div class="spinner"></div> Loading company details...
          </div>
        </div>

        <!-- Filter & Balance Bar -->
        <div style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:10px 16px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:12.5px;color:var(--text1,#0f172a);">Filter Date:</span>
            <input type="date" id="elFromDate" class="form-input" style="padding:4px 8px;font-size:12px;width:130px;" value="${fromDate || ''}">
            <span style="color:var(--text3);">to</span>
            <input type="date" id="elToDate" class="form-input" style="padding:4px 8px;font-size:12px;width:130px;" value="${toDate || ''}">
            <button type="button" class="btn btn-xs btn-primary" id="elApplyFilterBtn" style="padding:5px 12px;font-weight:600;">Apply</button>
            <button type="button" class="btn btn-xs btn-secondary" id="elResetFilterBtn" style="padding:5px 10px;">Reset</button>
          </div>
          <div id="elOpeningBanner" style="font-family:monospace;font-size:13px;font-weight:700;color:#1e40af;background:#eff6ff;padding:4px 12px;border-radius:6px;border:1px solid #bfdbfe;">
            Opening Balance: Loading...
          </div>
        </div>

        <!-- Ledger Statement Table -->
        <div style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.05);">
          <table class="data-table" style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="background:#f1f5f9;color:#0f172a;font-weight:700;border-bottom:2px solid #cbd5e1;">
                <th style="padding:8px 12px;text-align:center;width:95px;">Post Date</th>
                <th style="padding:8px 12px;text-align:left;width:140px;">Document No</th>
                <th style="padding:8px 12px;text-align:left;">Text / Narration</th>
                <th style="padding:8px 12px;text-align:right;width:130px;">Debit (₹)</th>
                <th style="padding:8px 12px;text-align:right;width:130px;">Credit (₹)</th>
                <th style="padding:8px 12px;text-align:right;width:140px;">Balance (₹)</th>
                <th style="padding:8px 12px;text-align:center;width:75px;" class="no-print">Action</th>
              </tr>
            </thead>
            <tbody id="elTableBody">
              <tr><td colspan="7" style="text-align:center;padding:30px;"><div class="spinner"></div> Loading transactions...</td></tr>
            </tbody>
            <tfoot id="elTableFoot" style="background:#f8fafc;font-weight:700;border-top:2px solid #000;display:none;">
              <tr>
                <td colspan="3" style="padding:10px 12px;text-align:right;font-size:13px;">Totals:</td>
                <td style="padding:10px 12px;text-align:right;font-size:13px;color:#b91c1c;" id="elTotalDebit">₹0.00</td>
                <td style="padding:10px 12px;text-align:right;font-size:13px;color:#15803d;" id="elTotalCredit">₹0.00</td>
                <td colspan="2"></td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- Closing Balance Highlight Bar (Exact Sonalika Format) -->
        <div id="elClosingBanner" style="margin-top:14px;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;">
          <span style="color:#334155;">Closing Balance as on <span id="elClosingDate">—</span>:</span>
          <span id="elClosingAmount" style="background:#99f6e4;color:#0f766e;padding:4px 14px;border-radius:6px;font-family:monospace;font-size:14px;border:1px solid #5eead4;">
            ₹0.00
          </span>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector("#closeEntityLedgerModal").addEventListener("click", () => overlay.remove());

  let currentLedgerData = null;

  async function loadStatement() {
    const fDate = document.getElementById("elFromDate")?.value || '';
    const tDate = document.getElementById("elToDate")?.value || '';
    let queryParams = `&entity_type=${entityType}&entity_id=${entityId}`;
    if (fDate) queryParams += `&from_date=${fDate}`;
    if (tDate) queryParams += `&to_date=${tDate}`;

    try {
      const res = await fetch(`${API_BASE}/inventory?action=entity-ledger-list${queryParams}`, { headers: authHeaders() });
      const data = await res.json();
      if (!data.success) {
        document.getElementById("elTableBody").innerHTML = `<tr><td colspan="7" style="text-align:center;color:#ef4444;padding:20px;">${esc(data.error || 'Failed to fetch ledger')}</td></tr>`;
        return;
      }

      currentLedgerData = data;
      renderStatementUI(data);
    } catch(err) {
      document.getElementById("elTableBody").innerHTML = `<tr><td colspan="7" style="text-align:center;color:#ef4444;padding:20px;">Error: ${esc(err.message)}</td></tr>`;
    }
  }

  function renderStatementUI(data) {
    const { entity, company, entries, totals, opening_balance, opening_balance_type, opening_balance_date } = data;
    const isSupplier = (entityType === 'supplier');

    document.getElementById("elModalTitle").textContent = `${entity.legal_name || 'Party'} - Ledger Account Statement`;
    document.getElementById("elModalSubtitle").textContent = `${isSupplier ? 'Supplier Account' : 'Dealer Account'} | Code: ${entity.account_code || entity.supplier_code || entity.dealer_code || 'N/A'} | GSTIN: ${entity.gstin || 'Unregistered'}`;

    // Party Information Box (Left side of header, matching Sonalika)
    document.getElementById("elPartyInfo").innerHTML = `
      <div style="font-weight:800;font-size:13.5px;color:#0f172a;text-transform:uppercase;">${esc(entity.legal_name)}</div>
      ${entity.trade_name ? `<div style="font-size:11px;color:#475569;font-weight:600;">Trade: ${esc(entity.trade_name)}</div>` : ''}
      <div style="color:#334155;margin-top:3px;">${esc(entity.address || 'Address on record')}</div>
      ${entity.phone ? `<div style="color:#475569;">Tel / Mob: ${esc(entity.phone)}</div>` : ''}
      <div style="font-weight:700;color:#1e40af;margin-top:3px;">GSTIN - ${esc(entity.gstin || 'N/A')}</div>
    `;

    // Business Enterprise Box (Right side of header)
    document.getElementById("elCompanyInfo").innerHTML = `
      <div style="font-family:monospace;font-size:12px;color:#64748b;font-weight:700;">ACC #: ${esc(entity.account_code || ('ACC-' + entity.id))}</div>
      <div style="font-weight:800;font-size:13.5px;color:#0f172a;text-transform:uppercase;">${esc(company.name || 'MANASWINI ENTERPRISES')}</div>
      <div style="color:#334155;margin-top:3px;">${esc(company.address || '')}</div>
      <div style="font-weight:700;color:#1e40af;margin-top:3px;">GSTIN - ${esc(company.gstin || 'N/A')}</div>
    `;

    // Opening Balance Line
    const opFormatted = parseFloat(opening_balance).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2});
    document.getElementById("elOpeningBanner").innerHTML = `Opening as on ${opening_balance_date || '01.04.2025'} ${opening_balance_type || 'Credit'} ${opFormatted}${opening_balance_type === 'Credit' ? '-' : ''}`;

    // Table rows
    const tbody = document.getElementById("elTableBody");
    if (!entries || entries.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:30px;color:#64748b;">No transaction entries found for the selected period. Click "+ Add Entry" to record a voucher.</td></tr>`;
      document.getElementById("elTableFoot").style.display = "none";
    } else {
      tbody.innerHTML = entries.map(e => `
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:7px 12px;text-align:center;font-family:monospace;white-space:nowrap;">${formatDate(e.post_date)}</td>
          <td style="padding:7px 12px;font-family:monospace;font-weight:600;color:#1e293b;">${esc(e.document_no || '—')}</td>
          <td style="padding:7px 12px;color:#334155;">
            <div style="font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${e.entry_type === 'target_incentive' ? '<span class="badge" style="background:#fef3c7;color:#92400e;font-size:10px;padding:1px 5px;font-weight:700;">🎯 Target Incentive</span>' : ''}
              ${e.entry_type === 'bonus' ? '<span class="badge" style="background:#ecfdf5;color:#065f46;font-size:10px;padding:1px 5px;font-weight:700;">🎁 Bonus</span>' : ''}
              ${e.entry_type === 'quarterly_incentive' ? '<span class="badge" style="background:#fef9c3;color:#854d0e;font-size:10px;padding:1px 5px;font-weight:700;">🏆 Incentive</span>' : ''}
              ${e.entry_type === 'discount' ? '<span class="badge" style="background:#eff6ff;color:#1e40af;font-size:10px;padding:1px 5px;font-weight:700;">🏷️ Discount</span>' : ''}
              <span>${esc(e.narration || '')}</span>
            </div>
            ${e.payment_mode ? `<div style="font-size:10.5px;color:#64748b;margin-top:2px;">Mode: ${esc(e.payment_mode)} ${e.bank_name ? ' | ' + esc(e.bank_name) : ''}</div>` : ''}
          </td>
          <td style="padding:7px 12px;text-align:right;font-family:monospace;font-weight:600;color:${e.debit > 0 ? '#0f172a' : '#94a3b8'};">
            ${e.debit > 0 ? parseFloat(e.debit).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}) : ''}
          </td>
          <td style="padding:7px 12px;text-align:right;font-family:monospace;font-weight:600;color:${e.credit > 0 ? '#0f172a' : '#94a3b8'};">
            ${e.credit > 0 ? parseFloat(e.credit).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}) : ''}
          </td>
          <td style="padding:7px 12px;text-align:right;font-family:monospace;font-weight:700;color:#0f172a;">
            ${esc(e.balance_formatted || '')}
          </td>
          <td style="padding:7px 12px;text-align:center;" class="no-print">
            ${e.is_manual ? `
              <div style="display:inline-flex;gap:4px;">
                ${e.has_attachments ? `<button type="button" class="btn btn-xs btn-outline" onclick="window.openSecureErpDocument('${API_BASE}/inventory?action=view-doc&type=entity_ledger&id=${e.id}', 'Ledger_Voucher_${e.id}')" title="View Attachment" style="padding:1px 5px;">📎</button>` : ''}
                <button type="button" class="btn btn-xs btn-outline elEditRowBtn" data-id="${e.id}" title="Edit Entry" style="padding:1px 5px;">✏️</button>
                <button type="button" class="btn btn-xs btn-danger elDeleteRowBtn" data-id="${e.id}" title="Delete Entry" style="padding:1px 5px;">🗑️</button>
              </div>
            ` : `<span class="badge badge-outline" style="font-size:10px;padding:1px 4px;">Auto ERP</span>`}
          </td>
        </tr>
      `).join("");

      document.getElementById("elTableFoot").style.display = "";
      document.getElementById("elTotalDebit").textContent = totals.total_debit.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2});
      document.getElementById("elTotalCredit").textContent = totals.total_credit.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2});
      if (window.applySuperadminTableAuditColumn) {
        window.applySuperadminTableAuditColumn(tbody, entries, { noPrint: true });
      }

      // Bind row actions
      tbody.querySelectorAll(".elEditRowBtn").forEach(b => {
        b.addEventListener("click", () => {
          const entryObj = entries.find(x => x.id == b.dataset.id);
          if (entryObj) openEntityLedgerEntryModal(entityType, entityId, () => loadStatement(), entryObj);
        });
      });

      tbody.querySelectorAll(".elDeleteRowBtn").forEach(b => {
        b.addEventListener("click", async () => {
          const confirmedLedger = typeof window.openErpDeleteConfirmModal === "function"
            ? await window.openErpDeleteConfirmModal({
                title: "Delete Ledger Entry?",
                subtitle: "Permanent removal from supplier / dealer statement.",
                itemLabel: `Ledger Entry #${b.dataset.id}`,
                warnings: [
                  { lead: "Cannot be undone:", text: "Permanently deletes this manual entry from the entity ledger." },
                  { lead: "Balance recalculation:", text: "Running and closing balances for this party statement will be recalculated immediately." }
                ],
                confirmText: "🗑️ OK, Delete Entry"
              })
            : confirm("Are you sure you want to delete this ledger entry?");
          if (!confirmedLedger) return;
          try {
            const r = await fetch(`${API_BASE}/inventory?action=entity-ledger-delete&id=${b.dataset.id}`, { headers: authHeaders() });
            const d = await r.json();
            if (d.success) {
              showToast("Entry deleted", "info");
              loadStatement();
            } else {
              showToast(d.error || "Delete failed", "error");
            }
          } catch(e) { showToast("Error: " + e.message, "error"); }
        });
      });
    }

    // Closing Balance Highlight Box
    const curToDate = document.getElementById("elToDate")?.value || new Date().toISOString().split('T')[0];
    document.getElementById("elClosingDate").textContent = formatDate(curToDate);
    document.getElementById("elClosingAmount").textContent = `${totals.closing_balance_type} : ${totals.closing_balance_formatted}`;
  }

  overlay.querySelector("#elApplyFilterBtn").addEventListener("click", () => loadStatement());
  overlay.querySelector("#elResetFilterBtn").addEventListener("click", () => {
    document.getElementById("elFromDate").value = '';
    document.getElementById("elToDate").value = '';
    loadStatement();
  });

  overlay.querySelector("#elAddEntryBtn").addEventListener("click", () => {
    openEntityLedgerEntryModal(entityType, entityId, () => loadStatement());
  });

  overlay.querySelector("#elPrintStatementBtn").addEventListener("click", () => {
    if (currentLedgerData) printEntityLedgerStatement(currentLedgerData);
  });

  overlay.querySelector("#elEditOpeningBtn").addEventListener("click", () => {
    if (currentLedgerData) openEditOpeningBalanceModal(entityType, entityId, currentLedgerData.entity, () => loadStatement());
  });

  loadStatement();
}

// ── Wide Modal Popup: Record Ledger Entry & Voucher ──
async function openEntityLedgerEntryModal(entityType = 'supplier', entityId = null, onSuccessCallback = null, editEntry = null) {
  const isEdit = !!(editEntry && editEntry.id);
  const existingModal = document.getElementById("entityLedgerEntryModalOverlay");
  if (existingModal) existingModal.remove();

  const overlay = document.createElement("div");
  overlay.id = "entityLedgerEntryModalOverlay";
  overlay.className = "modal-overlay";
  overlay.style.display = "flex";
  overlay.style.zIndex = "100000";

  // Scoped company parameter: non-superadmin only sees user's company; superadmin sees activeCompId (or all if 'all')
  const userObj = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || JSON.parse(localStorage.getItem("erp_user") || "{}");
  const isSuper = (userObj?.role || '').toLowerCase() === 'superadmin' || userObj?.username === 'superadmin';
  const activeComp = (typeof getActiveCompId === 'function') ? getActiveCompId() : 'all';

  let compParam = 'all';
  if (!isSuper) {
    compParam = userObj?.company_id || activeComp || 1;
  } else if (activeComp && activeComp !== 'all') {
    compParam = activeComp;
  }

  // Fetch list of entities scoped to company
  let entitiesList = [];
  try {
    if (entityType === 'supplier') {
      const res = await fetch(`${API_BASE}/inventory?action=suppliers-list&company_id=${compParam}`, { headers: authHeaders() });
      const d = await res.json();
      if (d.success) entitiesList = d.suppliers || [];
    } else {
      const res = await fetch(`${API_BASE}/employees?action=dealers-list&company_id=${compParam}`, { headers: authHeaders() });
      const d = await res.json();
      if (d.success) entitiesList = d.dealers || [];
    }
  } catch(e){}

  let selectedEntity = entitiesList.find(x => x.id == entityId);
  if (!selectedEntity && entityId) {
    try {
      const singleRes = await fetch(entityType === 'supplier' ? `${API_BASE}/inventory?action=suppliers-list&company_id=all` : `${API_BASE}/employees?action=dealers-list&company_id=all`, { headers: authHeaders() });
      const singleData = await singleRes.json();
      const allEnts = (entityType === 'supplier' ? singleData.suppliers : singleData.dealers) || [];
      const found = allEnts.find(x => x.id == entityId);
      if (found) {
        entitiesList.unshift(found);
        selectedEntity = found;
      }
    } catch(e) {}
  }
  if (!selectedEntity) selectedEntity = entitiesList[0] || {};
  const isSupplier = (entityType === 'supplier');

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:1150px;width:95vw;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;border-radius:12px;background:var(--bg-primary,#fff);box-shadow:0 25px 50px -12px rgba(0,0,0,0.25);">
      <div class="modal-header" style="background:linear-gradient(135deg,#312e81,#4338ca);color:#fff;padding:14px 22px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <h3 style="margin:0;font-size:16.5px;font-weight:700;">
            ${isEdit ? '✏️ Edit Ledger Entry & Voucher' : `📝 New ${isSupplier ? 'Supplier' : 'Dealer'} Ledger Entry & Voucher`}
          </h3>
          <div style="font-size:12px;color:#c7d2fe;margin-top:2px;">
            Record bank transfers, purchase bills, discounts, credit/debit notes & reconcile balances.
          </div>
        </div>
        <button class="modal-close" id="closeLedgerEntryModal" style="color:#fff;font-size:24px;border:none;background:none;cursor:pointer;">&times;</button>
      </div>

      <form id="ledgerEntryForm" style="display:flex;flex-direction:column;flex:1;overflow:hidden;">
        <div class="modal-body" style="padding:20px;overflow-y:auto;flex:1;background:var(--bg-secondary,#f8fafc);">
          
          <!-- SECTION 1: Party & Posting Information -->
          <div style="background:#fff;padding:16px;border-radius:10px;border:1px solid #cbd5e1;margin-bottom:16px;box-shadow:0 1px 2px rgba(0,0,0,0.03);">
            <div style="font-size:12.5px;font-weight:700;color:#1e40af;text-transform:uppercase;margin-bottom:12px;letter-spacing:0.5px;">
              🏢 1. Party & Voucher Details
            </div>
            <div class="form-grid" style="grid-template-columns:1.5fr 1fr 1fr;gap:14px;">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">${isSupplier ? 'Select Supplier' : 'Select Dealer'} *</label>
                <select id="leEntityId" class="form-select" required>
                  ${entitiesList.map(e => {
                    const isSel = (e.id == (entityId || selectedEntity.id));
                    const compTag = (compParam === 'all' && e.company_name) ? ` [${esc(e.company_name)}]` : '';
                    return `<option value="${e.id}" ${isSel ? 'selected' : ''}>${esc(e.legal_name)} ${e.trade_name ? `(${esc(e.trade_name)})` : ''}${compTag}</option>`;
                  }).join("")}
                </select>
              </div>

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Posting Date *</label>
                <input type="date" id="lePostDate" class="form-input" required value="${isEdit ? editEntry.post_date : new Date().toISOString().split('T')[0]}">
              </div>

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Document / Voucher No. *</label>
                <input type="text" id="leDocNo" class="form-input" required placeholder="e.g. 1400407128 / 4800346958" value="${isEdit ? esc(editEntry.document_no || '') : ''}">
              </div>
            </div>
          </div>

          <!-- SECTION 2: Transaction Classification & Amounts -->
          <div style="background:#fff;padding:16px;border-radius:10px;border:1px solid #cbd5e1;margin-bottom:16px;box-shadow:0 1px 2px rgba(0,0,0,0.03);">
            <div style="font-size:12.5px;font-weight:700;color:#1e40af;text-transform:uppercase;margin-bottom:12px;letter-spacing:0.5px;">
              💰 2. Transaction Flow & Amounts
            </div>

            <div class="form-grid" style="grid-template-columns:1fr 1fr 1.2fr;gap:14px;margin-bottom:14px;">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Transaction Category *</label>
                <select id="leEntryType" class="form-select" required>
                  <option value="bank_payment" ${isEdit && editEntry.entry_type === 'bank_payment' ? 'selected' : ''}>💳 Bank Transfer / Payment Made</option>
                  <option value="purchase_invoice" ${isEdit && editEntry.entry_type === 'purchase_invoice' ? 'selected' : ''}>📥 Purchase Bill / Inward Invoice</option>
                  <option value="target_incentive" ${isEdit && editEntry.entry_type === 'target_incentive' ? 'selected' : ''}>🎯 Target Incentive / Performance Rebate</option>
                  <option value="bonus" ${isEdit && editEntry.entry_type === 'bonus' ? 'selected' : ''}>🎁 Bonus / Annual Reward</option>
                  <option value="quarterly_incentive" ${isEdit && editEntry.entry_type === 'quarterly_incentive' ? 'selected' : ''}>🏆 Quarterly / Monthly Incentive</option>
                  <option value="volume_rebate" ${isEdit && editEntry.entry_type === 'volume_rebate' ? 'selected' : ''}>📈 Volume / Turnover Rebate</option>
                  <option value="scheme_discount" ${isEdit && editEntry.entry_type === 'scheme_discount' ? 'selected' : ''}>⭐ Scheme Discount / Special Offer</option>
                  <option value="discount" ${isEdit && editEntry.entry_type === 'discount' ? 'selected' : ''}>🏷️ SPD Discount / Trade Rebate</option>
                  <option value="credit_note" ${isEdit && editEntry.entry_type === 'credit_note' ? 'selected' : ''}>📄 Credit Note</option>
                  <option value="debit_note" ${isEdit && editEntry.entry_type === 'debit_note' ? 'selected' : ''}>📄 Debit Note</option>
                  <option value="bank_receipt" ${isEdit && editEntry.entry_type === 'bank_receipt' ? 'selected' : ''}>🏦 Bank Receipt / Payment Received</option>
                  <option value="adjustment" ${isEdit && editEntry.entry_type === 'adjustment' ? 'selected' : ''}>⚖️ Adjustment / Reconcile Entry</option>
                </select>
              </div>

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Amount Flow *</label>
                <div style="display:flex;gap:16px;padding:6px 0;">
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
                    <input type="radio" name="leFlow" value="debit" ${(isEdit && editEntry.debit > 0) || (!isEdit && isSupplier) ? 'checked' : ''}> 
                    <span style="color:#b91c1c;">Debit (Dr)</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
                    <input type="radio" name="leFlow" value="credit" ${(isEdit && editEntry.credit > 0) || (!isEdit && !isSupplier) ? 'checked' : ''}> 
                    <span style="color:#15803d;">Credit (Cr)</span>
                  </label>
                </div>
                <div style="font-size:11px;color:#64748b;margin-top:2px;">
                  ${isSupplier ? 'Supplier: Debit = Payment/Discount. Credit = Invoice.' : 'Dealer: Debit = Sales Invoice. Credit = Payment/Receipt.'}
                </div>
              </div>

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:700;font-size:12px;color:#0f172a;">Amount (₹) *</label>
                <input type="number" step="0.01" id="leAmount" class="form-input" required placeholder="e.g. 147000.00" style="font-size:15px;font-weight:700;" value="${isEdit ? (editEntry.debit || editEntry.credit || '') : ''}">
              </div>
            </div>

            <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:14px;">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Payment Mode / Channel</label>
                <select id="lePaymentMode" class="form-select">
                  <option value="Axis Bank" ${isEdit && editEntry.payment_mode === 'Axis Bank' ? 'selected' : ''}>Axis Bank Transfer</option>
                  <option value="Kotak Bank" ${isEdit && editEntry.payment_mode === 'Kotak Bank' ? 'selected' : ''}>Kotak Bank Transfer</option>
                  <option value="HDFC Bank" ${isEdit && editEntry.payment_mode === 'HDFC Bank' ? 'selected' : ''}>HDFC Bank Transfer</option>
                  <option value="State Bank of India" ${isEdit && editEntry.payment_mode === 'State Bank of India' ? 'selected' : ''}>SBI Transfer</option>
                  <option value="IMPS" ${isEdit && editEntry.payment_mode === 'IMPS' ? 'selected' : ''}>IMPS / Fast Transfer</option>
                  <option value="NEFT/RTGS" ${isEdit && editEntry.payment_mode === 'NEFT/RTGS' ? 'selected' : ''}>NEFT / RTGS</option>
                  <option value="UPI" ${isEdit && editEntry.payment_mode === 'UPI' ? 'selected' : ''}>UPI / QR Transfer</option>
                  <option value="Cheque" ${isEdit && editEntry.payment_mode === 'Cheque' ? 'selected' : ''}>Cheque</option>
                  <option value="Cash" ${isEdit && editEntry.payment_mode === 'Cash' ? 'selected' : ''}>Cash</option>
                  <option value="Target Incentive Adjustment" ${isEdit && editEntry.payment_mode === 'Target Incentive Adjustment' ? 'selected' : ''}>🎯 Target Incentive Adjustment</option>
                  <option value="Bonus Adjustment" ${isEdit && editEntry.payment_mode === 'Bonus Adjustment' ? 'selected' : ''}>🎁 Bonus / Reward Adjustment</option>
                  <option value="Discount Adjustment" ${isEdit && editEntry.payment_mode === 'Discount Adjustment' ? 'selected' : ''}>🏷️ Discount Adjustment</option>
                  <option value="Credit Note Adjustment" ${isEdit && editEntry.payment_mode === 'Credit Note Adjustment' ? 'selected' : ''}>📄 Credit Note Adjustment</option>
                  <option value="Journal Adjustment" ${isEdit && editEntry.payment_mode === 'Journal Adjustment' ? 'selected' : ''}>⚖️ Journal Adjustment</option>
                </select>
              </div>

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="font-weight:600;font-size:12px;">Bank Name / Reference Tag</label>
                <input type="text" id="leBankName" class="form-input" placeholder="e.g. AXIS TRF / KOTAK AXIS" value="${isEdit ? esc(editEntry.bank_name || '') : ''}">
              </div>
            </div>
          </div>

          <!-- SECTION 3: Narration & Document Attachment -->
          <div style="background:#fff;padding:16px;border-radius:10px;border:1px solid #cbd5e1;box-shadow:0 1px 2px rgba(0,0,0,0.03);">
            <div style="font-size:12.5px;font-weight:700;color:#1e40af;text-transform:uppercase;margin-bottom:12px;letter-spacing:0.5px;">
              📝 3. Text, Narration & Attachment
            </div>

            <div class="form-group" style="margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <label class="form-label" style="font-weight:600;font-size:12px;margin:0;">Narration / Statement Text *</label>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-xs btn-outline leQuickTextBtn" data-text="/516115492525/GEETHA ENTERPRISES AXIS">+ Axis Trf</button>
                  <button type="button" class="btn btn-xs btn-outline leQuickTextBtn" data-text="IMPS/P2A/+ GEETHAEN AXIS">+ IMPS</button>
                  <button type="button" class="btn btn-xs btn-outline leQuickTextBtn" data-text="TARGET INCENTIVE ACHIEVED FOR" style="color:#b45309;border-color:#f59e0b;">+ Target Incentive</button>
                  <button type="button" class="btn btn-xs btn-outline leQuickTextBtn" data-text="ANNUAL / FESTIVE BONUS REWARD" style="color:#047857;border-color:#10b981;">+ Bonus</button>
                  <button type="button" class="btn btn-xs btn-outline leQuickTextBtn" data-text="SPD DISCOUNT FTM AUG TO NOV">+ Discount</button>
                  <button type="button" class="btn btn-xs btn-outline leQuickTextBtn" data-text="NAGAR AGRO ECMS HDFC">+ ECMS</button>
                </div>
              </div>
              <textarea id="leNarration" class="form-input" rows="2" required placeholder="e.g. /516115492525/GEETHA ENTERPRISES AXIS 10.06.25">${isEdit ? esc(editEntry.narration || '') : ''}</textarea>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-weight:600;font-size:12px;">Attach Document / Statement Proof (Optional)</label>
              <input type="file" id="leFileInp" class="form-input" accept="image/*,.pdf" style="padding:5px;">
              <input type="hidden" id="leFileBase64" value="">
            </div>
          </div>
        </div>

        <div class="modal-footer" style="padding:14px 20px;background:#fff;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;">
          <button type="button" class="btn btn-secondary" id="cancelLedgerEntryBtn">Cancel</button>
          <div style="display:flex;gap:10px;">
            <button type="submit" class="btn btn-primary" id="saveLedgerEntryBtn" style="font-weight:700;padding:8px 20px;">
              💾 ${isEdit ? 'Update Entry' : 'Save Ledger Entry'}
            </button>
          </div>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector("#closeLedgerEntryModal").addEventListener("click", () => overlay.remove());
  overlay.querySelector("#cancelLedgerEntryBtn").addEventListener("click", () => overlay.remove());

  // Quick text template buttons
  overlay.querySelectorAll(".leQuickTextBtn").forEach(b => {
    b.addEventListener("click", () => {
      const narEl = document.getElementById("leNarration");
      narEl.value = b.dataset.text + ' ' + (document.getElementById("lePostDate")?.value || '');
    });
  });

  // Auto-switch flow when category changes
  overlay.querySelector("#leEntryType").addEventListener("change", (e) => {
    const val = e.target.value;
    const debitRadio = overlay.querySelector("input[name='leFlow'][value='debit']");
    const creditRadio = overlay.querySelector("input[name='leFlow'][value='credit']");

    if (['bank_payment', 'debit_note', 'discount', 'bonus', 'target_incentive', 'quarterly_incentive', 'volume_rebate', 'scheme_discount'].includes(val)) {
      if (isSupplier) debitRadio.checked = true;
      else creditRadio.checked = true;

      const payModeEl = overlay.querySelector("#lePaymentMode");
      if (payModeEl) {
        if (val === 'target_incentive' || val === 'quarterly_incentive') {
          payModeEl.value = 'Target Incentive Adjustment';
        } else if (val === 'bonus') {
          payModeEl.value = 'Bonus Adjustment';
        } else if (val === 'discount' || val === 'volume_rebate' || val === 'scheme_discount') {
          payModeEl.value = 'Discount Adjustment';
        }
      }
    } else if (val === 'purchase_invoice' || val === 'credit_note') {
      if (isSupplier) creditRadio.checked = true;
      else debitRadio.checked = true;
    }
  });

  // File to base64
  const fileInp = overlay.querySelector("#leFileInp");
  fileInp.addEventListener("change", async () => {
    const file = fileInp.files[0];
    if (!file) return;
    try {
      const prepared = await window.prepareSafeUploadDocument(file, {
        mode: "doc_or_image",
        maxDim: 1600,
        quality: 0.84
      });
      document.getElementById("leFileBase64").value = prepared.dataUrl;
    } catch (err) {
      fileInp.value = "";
      showToast(err.message || "Blocked unsafe attachment", "error");
    }
  });

  // Submit Handler
  overlay.querySelector("#ledgerEntryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("saveLedgerEntryBtn");
    setButtonLoading(btn, true, "Saving...");

    const flowRadio = overlay.querySelector("input[name='leFlow']:checked");
    const flow = flowRadio ? flowRadio.value : (isSupplier ? 'debit' : 'credit');
    const amt = parseFloat(document.getElementById("leAmount").value || 0);
    const chosenEntityId = parseInt(document.getElementById("leEntityId").value, 10);
    const chosenEntity = entitiesList.find(x => x.id == chosenEntityId) || selectedEntity || {};

    const payload = {
      action: isEdit ? "entity-ledger-update" : "entity-ledger-create",
      id: isEdit ? editEntry.id : undefined,
      entity_type: entityType,
      entity_id: chosenEntityId,
      company_id: chosenEntity.company_id || (activeComp !== 'all' ? activeComp : (userObj?.company_id || 1)),
      post_date: document.getElementById("lePostDate").value,
      document_no: document.getElementById("leDocNo").value.trim(),
      entry_type: document.getElementById("leEntryType").value,
      debit: flow === 'debit' ? amt : 0,
      credit: flow === 'credit' ? amt : 0,
      payment_mode: document.getElementById("lePaymentMode").value,
      bank_name: document.getElementById("leBankName").value.trim(),
      narration: document.getElementById("leNarration").value.trim(),
      attachments_json: document.getElementById("leFileBase64").value || undefined
    };

    try {
      const res = await fetch(`${API_BASE}/inventory?action=${payload.action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || "Ledger entry saved!", "success");
        overlay.remove();
        if (typeof onSuccessCallback === "function") onSuccessCallback();
      } else {
        showToast(data.error || "Save failed", "error");
        setButtonLoading(btn, false);
      }
    } catch(err) {
      showToast("Error: " + err.message, "error");
      setButtonLoading(btn, false);
    }
  });
}

// ── Edit Opening Balance Modal ──
function openEditOpeningBalanceModal(entityType, entityId, entityObj, onSuccessCallback) {
  const existingModal = document.getElementById("editOpeningBalanceModalOverlay");
  if (existingModal) existingModal.remove();

  const overlay = document.createElement("div");
  overlay.id = "editOpeningBalanceModalOverlay";
  overlay.className = "modal-overlay";
  overlay.style.display = "flex";
  overlay.style.zIndex = "100001";

  const isSupplier = (entityType === 'supplier');

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:550px;width:92vw;">
      <div class="modal-header">
        <h3 style="margin:0;font-size:16px;">⚙️ Edit Opening Balance - ${esc(entityObj.legal_name)}</h3>
        <button class="modal-close" id="closeOpeningModal">&times;</button>
      </div>
      <form id="editOpeningForm">
        <div class="modal-body" style="padding:18px;">
          <div class="form-group">
            <label class="form-label" style="font-weight:600;">Account Code / Ref No.</label>
            <input type="text" id="obAccountCode" class="form-input" placeholder="e.g. 2100000126" value="${esc(entityObj.account_code || '')}">
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:600;">Opening Balance Date</label>
            <input type="date" id="obDate" class="form-input" required value="${entityObj.opening_balance_date || '2025-04-01'}">
          </div>
          <div class="form-grid" style="grid-template-columns:1.5fr 1fr;gap:12px;">
            <div class="form-group">
              <label class="form-label" style="font-weight:600;">Opening Balance Amount (₹)</label>
              <input type="number" step="0.01" id="obAmount" class="form-input" required placeholder="e.g. 195660.89" value="${parseFloat(entityObj.opening_balance || 0)}">
            </div>
            <div class="form-group">
              <label class="form-label" style="font-weight:600;">Balance Type</label>
              <select id="obType" class="form-select">
                <option value="Credit" ${(entityObj.opening_balance_type || 'Credit').toLowerCase() === 'credit' ? 'selected' : ''}>Credit (Cr / -)</option>
                <option value="Debit" ${(entityObj.opening_balance_type || '').toLowerCase() === 'debit' ? 'selected' : ''}>Debit (Dr)</option>
              </select>
            </div>
          </div>
          <div style="font-size:12px;color:var(--text3);line-height:1.4;margin-top:6px;">
            ${isSupplier ? 'Note: For suppliers, Credit balance means you owe them money. Debit balance means you have advance credit.' : 'Note: For dealers, Debit balance means dealer owes you money. Credit balance means advance deposit.'}
          </div>
        </div>
        <div class="modal-footer" style="padding:12px 18px;display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-secondary" id="cancelOpeningBtn">Cancel</button>
          <button type="submit" class="btn btn-primary" id="saveOpeningBtn">💾 Save Opening Balance</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector("#closeOpeningModal").addEventListener("click", () => overlay.remove());
  overlay.querySelector("#cancelOpeningBtn").addEventListener("click", () => overlay.remove());

  overlay.querySelector("#editOpeningForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("saveOpeningBtn");
    setButtonLoading(btn, true, "Saving...");

    try {
      const res = await fetch(`${API_BASE}/inventory?action=entity-ledger-update-opening`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          action: "entity-ledger-update-opening",
          entity_type: entityType,
          entity_id: entityId,
          opening_balance: parseFloat(document.getElementById("obAmount").value || 0),
          opening_balance_type: document.getElementById("obType").value,
          opening_balance_date: document.getElementById("obDate").value,
          account_code: document.getElementById("obAccountCode").value.trim()
        })
      });
      const d = await res.json();
      if (d.success) {
        showToast("Opening balance updated!", "success");
        overlay.remove();
        if (typeof onSuccessCallback === "function") onSuccessCallback();
      } else {
        showToast(d.error || "Save failed", "error");
        setButtonLoading(btn, false);
      }
    } catch(err) {
      showToast("Error: " + err.message, "error");
      setButtonLoading(btn, false);
    }
  });
}

// ── Print Statement (Identical Layout to Sonalika Industries PDF) ──
function printEntityLedgerStatement(data) {
  const { entity, company, entries, totals, opening_balance, opening_balance_type, opening_balance_date, entity_type } = data;
  const isSupplier = (entity_type === 'supplier');

  const printWin = window.open("", "_blank", "width=950,height=1000");
  if (!printWin) return alert("Please allow popups to print statement.");

  const opFormatted = parseFloat(opening_balance).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2});
  const opStr = `Opening ${formatDate(opening_balance_date || '2025-04-01')} ${opening_balance_type || 'Credit'} ${opFormatted}${opening_balance_type === 'Credit' ? '-' : ''}`;

  const rowsHtml = (entries || []).map(e => `
    <tr>
      <td style="padding:4px 6px;text-align:left;white-space:nowrap;">${formatDate(e.post_date)}</td>
      <td style="padding:4px 6px;text-align:left;white-space:nowrap;">${esc(e.document_no || '')}</td>
      <td style="padding:4px 6px;text-align:left;">${esc(e.narration || '')}</td>
      <td style="padding:4px 6px;text-align:right;white-space:nowrap;">${e.debit > 0 ? parseFloat(e.debit).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}) : ''}</td>
      <td style="padding:4px 6px;text-align:right;white-space:nowrap;">${e.credit > 0 ? parseFloat(e.credit).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}) : ''}</td>
      <td style="padding:4px 6px;text-align:right;white-space:nowrap;">${esc(e.balance_formatted || '')}</td>
    </tr>
  `).join("");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Statement - ${esc(entity.legal_name)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Courier New', Courier, monospace, Arial; font-size: 11px; margin: 15px; color: #000; background: #fff; line-height: 1.25; }
    .header-box { text-align: center; margin-bottom: 12px; }
    .header-box h2 { font-size: 13.5px; font-weight: bold; margin: 0 0 2px 0; text-transform: uppercase; }
    .header-box p { margin: 1px 0; font-size: 10.5px; }
    .acc-header { margin: 14px 0 10px 0; }
    .acc-code { font-weight: bold; font-size: 11.5px; }
    .acc-name { font-weight: bold; font-size: 12px; text-transform: uppercase; }
    .op-line { margin: 10px 0 6px 0; font-weight: bold; font-size: 11px; display: flex; justify-content: space-between; border-top: 1px solid #000; padding-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    th { border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 4px 6px; font-size: 10.5px; font-weight: bold; }
    td { padding: 3px 6px; font-size: 10.5px; }
    .tfoot-tr td { border-top: 1px solid #000; border-bottom: 1px solid #000; font-weight: bold; }
    .closing-box { margin-top: 14px; font-weight: bold; font-size: 11.5px; }
    .highlight { background: #99f6e4; padding: 2px 8px; border-radius: 3px; display: inline-block; font-weight: bold; }
    @media print {
      body { margin: 8mm; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:15px;text-align:right;">
    <button onclick="window.print()" style="background:#2563eb;color:#fff;border:none;padding:8px 18px;font-weight:bold;cursor:pointer;border-radius:4px;">🖨️ Print Statement</button>
  </div>

  <div class="header-box">
    <h2>${esc(entity.legal_name)} ${entity.trade_name ? '(' + esc(entity.trade_name) + ')' : ''}</h2>
    <p>${esc(entity.address || '')}</p>
    <p>Tel(O) - ${esc(entity.phone || '—')}</p>
    <p>GSTIN - ${esc(entity.gstin || '—')}</p>
  </div>

  <div class="acc-header">
    ${window.renderPrintCompanyBlock(company, `
      <div class="acc-code">${esc(entity.account_code || ('2100000' + entity.id))}</div>
      <div class="acc-name">${esc(company.name || 'GEETHA ENTERPRISES RAMACHANDRAPURAM')}</div>
      <div>${esc(company.address || '')}</div>
    `, { size: 42 })}
  </div>

  <div class="op-line">
    <span>${esc(opStr)}</span>
  </div>

  <table>
    <thead>
      <tr>
        <th style="text-align:left;width:12%;">Post Date</th>
        <th style="text-align:left;width:14%;">Document No</th>
        <th style="text-align:left;width:44%;">Text</th>
        <th style="text-align:right;width:10%;">Debit</th>
        <th style="text-align:right;width:10%;">Credit</th>
        <th style="text-align:right;width:10%;">Balance</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr class="tfoot-tr">
        <td colspan="3"></td>
        <td style="text-align:right;">${totals.total_debit.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
        <td style="text-align:right;">${totals.total_credit.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
        <td></td>
      </tr>
    </tfoot>
  </table>

  <div class="closing-box">
    Closing Balance as on ${formatDate(new Date().toISOString().split('T')[0])} ${totals.closing_balance_type} : 
    <span class="highlight">${totals.closing_balance_formatted}</span>
  </div>
</body>
</html>`;

  printWin.document.write(html);
  printWin.document.close();
}

window.openEntityLedgerModal = openEntityLedgerModal;
window.openEntityLedgerEntryModal = openEntityLedgerEntryModal;
window.printEntityLedgerStatement = printEntityLedgerStatement;

function openDeletedProductsModal(companyId = "all", onRecovered = null) {
  let overlay = document.getElementById("deletedProdModal");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "deletedProdModal";
    overlay.className = "modal-overlay";
    overlay.style.cssText = "display:none;z-index:1060;";
    document.body.appendChild(overlay);
  }

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:960px;width:96%;">
      <div class="modal-header">
        <h3>🗑️ Deleted Inventory Items &amp; SKU Recovery</h3>
        <button class="modal-close" id="deletedProdCloseBtn">&times;</button>
      </div>
      <div class="modal-body" style="max-height:76vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:10px;flex-wrap:wrap;">
          <div style="font-size:12px;color:var(--text2);">Recover deleted items with their original SKU codes so printed barcode stickers remain valid.</div>
          <input type="text" id="deletedProdSearchInp" class="form-input" placeholder="🔍 Search deleted SKU (sku-879, 879), name, serial, brand..." style="width:300px;font-size:12.5px;padding:6px 10px;">
        </div>
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>Original SKU</th>
                <th>Product Name</th>
                <th>Brand / Model</th>
                <th>Serial No.</th>
                <th>Branch</th>
                <th>Stock</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="deletedProdTableBody">
              <tr><td colspan="7" style="text-align:center;padding:20px;"><div class="spinner"></div> Loading deleted items...</td></tr>
            </tbody>
          </table>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 4px 0;flex-wrap:wrap;gap:8px;">
          <div id="deletedProdInfo"></div>
          <div id="deletedProdPagination" class="pagination"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="deletedProdDoneBtn">Close</button>
      </div>
    </div>
  `;
  overlay.style.display = "flex";

  const closeModal = () => { overlay.style.display = "none"; };
  overlay.querySelector("#deletedProdCloseBtn")?.addEventListener("click", closeModal);
  overlay.querySelector("#deletedProdDoneBtn")?.addEventListener("click", closeModal);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });

  const compParam = (companyId && companyId !== "all") ? `&company_id=${encodeURIComponent(companyId)}` : "&company_id=all";
  let searchTimer = null;

  const deletedPager = window.createServerPagedTable({
    tbody: "deletedProdTableBody",
    paginationContainer: "deletedProdPagination",
    infoContainer: "deletedProdInfo",
    pageSize: 10,
    emptyHtml: `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text3);">No deleted inventory items found.</td></tr>`,
    fetchPage: async (page, limit, signal) => {
      const q = (document.getElementById("deletedProdSearchInp")?.value || "").trim();
      const res = await fetch(`${API_BASE}/inventory?action=deleted-products-list${compParam}&page=${page}&limit=${limit}&search=${encodeURIComponent(q)}`, {
        headers: authHeaders(),
        signal
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to load deleted products");
      return {
        items: data.products || [],
        total: data.pagination?.total ?? (data.products || []).length,
        meta: data
      };
    },
    renderRow: (p) => `
      <tr>
        <td><span class="badge badge-purple">${esc(p.original_sku || p.sku || ("SKU-" + p.id))}</span></td>
        <td style="font-weight:600;color:var(--text1);">${esc(p.name || "")}</td>
        <td><span style="font-size:12px;color:var(--text2);">${esc(p.brand || "—")}${p.model ? ` / ${esc(p.model)}` : ""}</span></td>
        <td><span class="badge badge-neutral" style="font-family:monospace;">${esc(p.serial_no || "—")}</span></td>
        <td><span class="badge badge-outline">${esc(p.company_name || "Main")}</span></td>
        <td>${parseInt(p.current_stock || 0, 10)}</td>
        <td>
          <button type="button" class="btn btn-sm btn-success recoverProdBtn" data-id="${p.id}" data-name="${esc(p.name || "")}" data-sku="${esc(p.original_sku || p.sku || "")}" style="font-weight:600;">
            ♻️ Recover
          </button>
        </td>
      </tr>
    `,
    onRender: () => {
      const tb = document.getElementById("deletedProdTableBody");
      if (!tb) return;
      tb.querySelectorAll(".recoverProdBtn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const pId = btn.dataset.id;
          const pName = btn.dataset.name;
          const pSku = btn.dataset.sku;
          if (!pId || btn.disabled) return;
          setButtonLoading(btn, true, "Recovering...");
          try {
            const res = await fetch(`${API_BASE}/inventory?action=product-recover&id=${pId}`, {
              method: "POST",
              headers: authHeaders()
            });
            const data = await res.json();
            if (data.success) {
              showToast(data.message || `Recovered ${pName} (${pSku})`, "success");
              await deletedPager.reload(deletedPager.getCurrentPage());
              if (typeof onRecovered === "function") onRecovered();
            } else {
              showToast(data.error || "Failed to recover product", "error");
              setButtonLoading(btn, false, "♻️ Recover");
            }
          } catch (err) {
            showToast("Recover error: " + err.message, "error");
            setButtonLoading(btn, false, "♻️ Recover");
          }
        });
      });
    }
  });

  document.getElementById("deletedProdSearchInp")?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => deletedPager.reload(1), 300);
  });

  deletedPager.reload(1);
}
window.openDeletedProductsModal = openDeletedProductsModal;

function openDeduplicateProductsModal(companyId = "all", onCleaned = null) {
  document.querySelector(".dedupe-prods-modal-overlay")?.remove();

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay dedupe-prods-modal-overlay";
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;";

  overlay.innerHTML = `
    <div style="background:var(--card-bg,#fff);width:100%;max-width:1020px;max-height:90vh;border-radius:14px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.3);display:flex;flex-direction:column;overflow:hidden;">
      <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;background:#fffbeb;">
        <div>
          <h3 style="margin:0;font-size:17px;color:#92400e;">🧹 Clean Duplicate Inventory Products</h3>
          <div style="font-size:12px;color:#78350f;">Finds duplicate active rows sharing the exact Company + Product Name + Brand + Model, preserves the original SKU & history, and safely removes the extra copy.</div>
        </div>
        <button type="button" id="closeDedupeModalBtn" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text3);">&times;</button>
      </div>
      <div style="padding:12px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;background:var(--bg2);">
        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="btn btn-sm btn-primary" id="dedupeScopeTodayBtn">🕒 Today's Duplicates (<span id="dedupeTodayCount">0</span>)</button>
          <button type="button" class="btn btn-sm btn-secondary" id="dedupeScopeAllBtn">📦 All Duplicates (<span id="dedupeAllCount">0</span>)</button>
        </div>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--text1);cursor:pointer;">
          <input type="checkbox" id="dedupeCopyLatestPriceChk" checked style="width:15px;height:15px;cursor:pointer;">
          Copy newer MRP / Selling Price from duplicate to original item before removing
        </label>
      </div>
      <div id="dedupeModalBody" style="flex:1;overflow-y:auto;padding:16px 20px;">
        <div style="text-align:center;padding:32px;color:var(--text3);">⏳ Scanning inventory for duplicate products...</div>
      </div>
      <div style="padding:0 20px;">
        ${buildUploadProgressPanelHtml("dedupeProgressPanel")}
      </div>
      <div style="padding:12px 20px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;background:var(--bg2);">
        <span id="dedupeSelectionInfo" style="font-size:12.5px;font-weight:600;color:var(--text2);">Ready</span>
        <div style="display:flex;gap:10px;">
          <button type="button" class="btn btn-secondary" id="cancelDedupeBtn">Close</button>
          <button type="button" class="btn btn-primary" id="confirmDedupeBtn" disabled style="background:#dc2626;border-color:#dc2626;">🧹 Clean Selected Duplicates</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  let isCleaning = false;
  let allGroups = [];
  let activeScope = "today";

  const closeModal = () => {
    if (isCleaning) return;
    overlay.remove();
  };
  overlay.querySelector("#closeDedupeModalBtn").addEventListener("click", closeModal);
  overlay.querySelector("#cancelDedupeBtn").addEventListener("click", closeModal);

  function getScopedPairs() {
    const pairs = [];
    for (const g of allGroups) {
      for (const d of (g.duplicates || [])) {
        if (activeScope === "today" && !d.is_today_duplicate) continue;
        pairs.push({
          group: g,
          canonical: g.canonical,
          duplicate: d,
          canonical_id: g.canonical.id,
          duplicate_id: d.id
        });
      }
    }
    return pairs;
  }

  function renderGroupsTable() {
    const bodyEl = overlay.querySelector("#dedupeModalBody");
    const infoEl = overlay.querySelector("#dedupeSelectionInfo");
    const confirmBtn = overlay.querySelector("#confirmDedupeBtn");
    const scopedPairs = getScopedPairs();

    overlay.querySelector("#dedupeScopeTodayBtn").className = activeScope === "today" ? "btn btn-sm btn-primary" : "btn btn-sm btn-secondary";
    overlay.querySelector("#dedupeScopeAllBtn").className = activeScope === "all" ? "btn btn-sm btn-primary" : "btn btn-sm btn-secondary";

    if (scopedPairs.length === 0) {
      bodyEl.innerHTML = `<div style="text-align:center;padding:36px;color:var(--text3);">✅ No ${activeScope === "today" ? "today's upload " : ""}duplicate products found! Your catalog is clean.</div>`;
      infoEl.textContent = "0 duplicate rows selected";
      confirmBtn.disabled = true;
      return;
    }

    infoEl.textContent = `${scopedPairs.length.toLocaleString('en-IN')} duplicate item(s) will be merged & removed cleanly`;
    confirmBtn.disabled = false;
    confirmBtn.innerHTML = `🧹 Merge & Remove ${scopedPairs.length.toLocaleString('en-IN')} Duplicate(s)`;

    const previewSlice = scopedPairs.slice(0, 120);
    bodyEl.innerHTML = `
      ${scopedPairs.length > previewSlice.length ? `<div style="margin-bottom:10px;font-size:12px;color:#92400e;background:#fffbeb;padding:8px 12px;border-radius:6px;border:1px solid #fde68a;">Showing first ${previewSlice.length} of ${scopedPairs.length.toLocaleString('en-IN')} duplicate pairs. All ${scopedPairs.length.toLocaleString('en-IN')} pairs will be cleaned safely in batches.</div>` : ''}
      <div class="table-container" style="border:1px solid var(--border);border-radius:8px;overflow:hidden;">
        <table class="data-table" style="font-size:12px;">
          <thead>
            <tr>
              <th>Company / Product (Brand / Model)</th>
              <th>Keep (Original)</th>
              <th>Remove (Duplicate)</th>
              <th>Original MRP</th>
              <th>Duplicate MRP</th>
            </tr>
          </thead>
          <tbody>
            ${previewSlice.map(p => `
              <tr>
                <td>
                  <div style="font-weight:700;">${esc(p.group.name)}</div>
                  <div style="font-size:11px;color:var(--text3);">${esc(p.group.company_name)}${p.group.brand || p.group.model ? ` • ${esc(p.group.brand || '—')} / ${esc(p.group.model || '—')}` : ''}</div>
                </td>
                <td><span class="badge badge-green">${esc(p.canonical.sku || ('#' + p.canonical.id))}</span>${p.canonical.ref_count > 0 ? ` <span style="font-size:10px;color:#2563eb;">(${p.canonical.ref_count} refs)</span>` : ''}</td>
                <td><span class="badge badge-red">${esc(p.duplicate.sku || ('#' + p.duplicate.id))}</span></td>
                <td>₹${parseFloat(p.canonical.mrp || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="font-weight:600;color:#b45309;">₹${parseFloat(p.duplicate.mrp || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  overlay.querySelector("#dedupeScopeTodayBtn").addEventListener("click", () => {
    if (isCleaning) return;
    activeScope = "today";
    renderGroupsTable();
  });
  overlay.querySelector("#dedupeScopeAllBtn").addEventListener("click", () => {
    if (isCleaning) return;
    activeScope = "all";
    renderGroupsTable();
  });

  (async () => {
    try {
      const compParam = (companyId && companyId !== "all") ? `&company_id=${companyId}` : "&company_id=all";
      const res = await fetch(`${API_BASE}/inventory?action=deduplicate-products-preview${compParam}`, { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to scan duplicates");
      allGroups = data.groups || [];
      overlay.querySelector("#dedupeTodayCount").textContent = String(data.today_pairs_count || 0);
      overlay.querySelector("#dedupeAllCount").textContent = String(data.total_pairs_count || 0);
      activeScope = (data.today_pairs_count || 0) > 0 ? "today" : "all";
      renderGroupsTable();
    } catch (err) {
      overlay.querySelector("#dedupeModalBody").innerHTML = `<div style="text-align:center;padding:30px;color:#dc2626;">❌ Error scanning duplicates: ${esc(err.message)}</div>`;
    }
  })();

  overlay.querySelector("#confirmDedupeBtn").addEventListener("click", async () => {
    const pairs = getScopedPairs();
    if (pairs.length === 0 || isCleaning) return;
    const applyLatestPricing = Boolean(overlay.querySelector("#dedupeCopyLatestPriceChk")?.checked);
    isCleaning = true;

    const btn = overlay.querySelector("#confirmDedupeBtn");
    const cancelBtn = overlay.querySelector("#cancelDedupeBtn");
    if (cancelBtn) cancelBtn.disabled = true;
    btn.disabled = true;

    const CHUNK = 40;
    const totalBatches = Math.ceil(pairs.length / CHUNK);
    let processed = 0;
    let totalRemoved = 0;

    try {
      for (let b = 0; b < totalBatches; b++) {
        const slice = pairs.slice(b * CHUNK, (b + 1) * CHUNK);
        const pctNow = Math.round((processed / pairs.length) * 100);
        btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Cleaning ${pctNow}% (${processed}/${pairs.length})...`;
        updateUploadProgressPanel(overlay, "dedupeProgressPanel", {
          visible: true,
          total: pairs.length,
          uploaded: processed,
          breakdownText: `Removed: ${totalRemoved.toLocaleString('en-IN')}`,
          statusText: `🧹 Cleaning duplicates (${processed + 1}-${Math.min(pairs.length, processed + slice.length)} of ${pairs.length})...`,
          detailText: `Batch ${b + 1} of ${totalBatches}`
        });

        const res = await fetch(`${API_BASE}/inventory?action=deduplicate-products-apply`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            pairs: slice.map(p => ({ canonical_id: p.canonical_id, duplicate_id: p.duplicate_id })),
            apply_latest_pricing: applyLatestPricing
          })
        });
        const d = await res.json();
        if (!res.ok || !d.success) throw new Error(d.error || d.details || "Duplicate cleanup failed");
        processed += slice.length;
        totalRemoved += Number(d.removedCount || 0);
      }

      updateUploadProgressPanel(overlay, "dedupeProgressPanel", {
        visible: true,
        total: pairs.length,
        uploaded: pairs.length,
        breakdownText: `Removed: ${totalRemoved.toLocaleString('en-IN')}`,
        statusText: "✅ Duplicate cleanup complete!",
        detailText: "Completed"
      });
      showToast(`Cleaned ${totalRemoved.toLocaleString('en-IN')} duplicate product(s) cleanly!`, "success");
      setTimeout(() => {
        isCleaning = false;
        overlay.remove();
        if (typeof onCleaned === "function") onCleaned();
      }, 400);
    } catch (err) {
      isCleaning = false;
      if (cancelBtn) cancelBtn.disabled = false;
      btn.disabled = false;
      btn.innerHTML = "🧹 Retry Remaining Cleanup";
      updateUploadProgressPanel(overlay, "dedupeProgressPanel", {
        visible: true,
        total: pairs.length,
        uploaded: processed,
        isError: true,
        statusText: `❌ Error at ${processed}/${pairs.length}: ${err.message}`
      });
      showToast("Cleanup error: " + err.message, "error");
    }
  });
}
window.openDeduplicateProductsModal = openDeduplicateProductsModal;
