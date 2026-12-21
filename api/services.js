const { getSQL } = require("../shared/db");
const { getNextFamilyServiceJobNumber, getNextFamilyServiceReceiptNumber, getNextFamilyWarrantyReplacementNumber } = require("../shared/companyFamily");
const { parsePaginationParams, buildPaginationMeta, normalizeSearchQuery } = require("../shared/pagination");
const { verifySessionToken } = require("../shared/authSession");
const { isSuperadminUser, hasAnyRole, canAccessCompany, safeErrorPayload } = require("../shared/sqlSafety");
const { withRequestMonitor } = require("../shared/securityMonitor");
const { MODULE_AUDIT_TABLES, ensureAuditColumnsForTables, hydrateActorUsernames } = require("../shared/auditTrail");
const { safeEmitNotification, checkAndEmitStockAlerts } = require("../shared/notificationCenter");

let servicesBootSchemaDone = false;

async function ensureServicesSchema(sql) {
  if (servicesBootSchemaDone) return;
  try {
    await Promise.all([
      sql`
        CREATE TABLE IF NOT EXISTS mechanics (
          id SERIAL PRIMARY KEY,
          company_id INT REFERENCES companies(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          phone VARCHAR(20),
          role VARCHAR(100),
          specialization VARCHAR(255),
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `.catch(() => {}),
      sql`
        CREATE TABLE IF NOT EXISTS service_jobs (
          id SERIAL PRIMARY KEY,
          company_id INT REFERENCES companies(id) ON DELETE CASCADE,
          job_number VARCHAR(50) NOT NULL,
          customer_id INT REFERENCES customers(id) ON DELETE SET NULL,
          product_id INT REFERENCES products(id) ON DELETE SET NULL,
          sale_id INT REFERENCES sales(id) ON DELETE SET NULL,
          invoice_id INT REFERENCES invoices(id) ON DELETE SET NULL,
          serial_number VARCHAR(100),
          service_type VARCHAR(20),
          warranty_eligible BOOLEAN DEFAULT false,
          complaint TEXT,
          diagnosis TEXT,
          mechanic_id INT REFERENCES mechanics(id) ON DELETE SET NULL,
          status VARCHAR(30) DEFAULT 'open',
          technician_remarks TEXT,
          labor_charge NUMERIC(15,2) DEFAULT 0,
          total_parts_cost NUMERIC(15,2) DEFAULT 0,
          gst_amount NUMERIC(15,2) DEFAULT 0,
          grand_total NUMERIC(15,2) DEFAULT 0,
          paid_amount NUMERIC(15,2) DEFAULT 0,
          pending_amount NUMERIC(15,2) DEFAULT 0,
          payment_status VARCHAR(30) DEFAULT 'unpaid',
          barcode_ref VARCHAR(100),
          created_at TIMESTAMP DEFAULT NOW(),
          closed_at TIMESTAMP
        )
      `.catch(() => {}),
      sql`
        CREATE TABLE IF NOT EXISTS service_parts (
          id SERIAL PRIMARY KEY,
          job_id INT REFERENCES service_jobs(id) ON DELETE CASCADE,
          product_id INT REFERENCES products(id) ON DELETE SET NULL,
          part_name VARCHAR(255),
          quantity INT NOT NULL,
          unit_price NUMERIC(15,2),
          discount NUMERIC(15,2) DEFAULT 0,
          hsn VARCHAR(20),
          gst_rate NUMERIC(5,2),
          cgst NUMERIC(15,2),
          sgst NUMERIC(15,2),
          igst NUMERIC(15,2),
          total NUMERIC(15,2),
          from_inventory BOOLEAN DEFAULT false
        )
      `.catch(() => {}),
      sql`
        CREATE TABLE IF NOT EXISTS service_payments (
          id SERIAL PRIMARY KEY,
          company_id INT REFERENCES companies(id) ON DELETE CASCADE,
          job_id INT REFERENCES service_jobs(id) ON DELETE CASCADE,
          payment_date TIMESTAMP DEFAULT NOW(),
          payment_mode VARCHAR(50) DEFAULT 'cash',
          bank_sub_type VARCHAR(50),
          transaction_ref VARCHAR(100),
          cheque_dd_no VARCHAR(50),
          cheque_dd_date DATE,
          receiving_bank VARCHAR(100),
          bank_account_id INT,
          amount NUMERIC(15,2) NOT NULL,
          cashier_id INT,
          notes TEXT,
          receipt_number VARCHAR(50),
          created_at TIMESTAMP DEFAULT NOW()
        )
      `.catch(() => {}),
      sql`
        CREATE TABLE IF NOT EXISTS warranty_replacements (
          id SERIAL PRIMARY KEY,
          replacement_number VARCHAR(50) NOT NULL,
          company_id INT REFERENCES companies(id) ON DELETE CASCADE,
          orig_sale_id INT REFERENCES sales(id) ON DELETE SET NULL,
          orig_sale_item_id INT,
          orig_invoice_number VARCHAR(100),
          orig_challan_number VARCHAR(100),
          orig_sale_date DATE,
          customer_id INT REFERENCES customers(id) ON DELETE SET NULL,
          customer_name VARCHAR(255),
          customer_phone VARCHAR(50),
          customer_address TEXT,
          customer_gstin VARCHAR(50),
          replaced_product_id INT REFERENCES products(id) ON DELETE SET NULL,
          replaced_product_name VARCHAR(255),
          replaced_sku VARCHAR(100),
          replaced_brand VARCHAR(100),
          replaced_model VARCHAR(100),
          replaced_serial_number VARCHAR(150),
          replaced_quantity INT NOT NULL DEFAULT 1,
          replaced_unit_rate NUMERIC(12,2) DEFAULT 0,
          fault_reason TEXT,
          replacement_status VARCHAR(40) DEFAULT 'pending_billing',
          stock_disposition VARCHAR(50) DEFAULT 'pending_service',
          service_job_id INT REFERENCES service_jobs(id) ON DELETE SET NULL,
          mechanic_id INT REFERENCES mechanics(id) ON DELETE SET NULL,
          mechanic_service_notes TEXT,
          serviced_restocked_at TIMESTAMP,
          restocked_qty INT DEFAULT 0,
          supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL,
          supplier_name VARCHAR(255),
          supplier_claim_mode VARCHAR(40),
          supplier_claim_ref VARCHAR(120),
          supplier_credit_amount NUMERIC(12,2) DEFAULT 0,
          supplier_dispatched_at TIMESTAMP,
          supplier_resolved_at TIMESTAMP,
          new_sale_id INT REFERENCES sales(id) ON DELETE SET NULL,
          new_invoice_number VARCHAR(100),
          new_challan_number VARCHAR(100),
          new_product_id INT REFERENCES products(id) ON DELETE SET NULL,
          new_product_name VARCHAR(255),
          new_serial_number VARCHAR(150),
          replacement_billed_at TIMESTAMP,
          created_by INT REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `.catch(() => {})
    ]);
  } catch (e) {}
  await ensureAuditColumnsForTables(sql, "services", MODULE_AUDIT_TABLES.services);
  servicesBootSchemaDone = true;
}

module.exports = withRequestMonitor("services", async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  const user = await verifySessionToken(req, sql);
  if (!user) return res.status(401).json({ error: "Unauthorized. Please login." });
  const action = req.query.action || req.body?.action || "job-list";

  try {
    const isSuper = isSuperadminUser(user);
    const rawComp = req.query.company_id || req.body?.company_id;
    if (!isSuper && rawComp && rawComp !== "all" && !(await canAccessCompany(sql, user, rawComp, { allowFamily: true }))) {
      return res.status(403).json({ error: "Access denied for another company's service records." });
    }
    const compQuery = isSuper ? (rawComp || "all") : (rawComp && rawComp !== "all" ? rawComp : user.company_id);
    const isAll = isSuper && (!compQuery || compQuery === "all" || isNaN(parseInt(compQuery)));
    await ensureServicesSchema(sql);

    // ═══════════════ LOOKUP WARRANTY & SALE DETAILS ═══════════════
    if (action === "lookup-warranty") {
      const query = (req.query.query || req.body?.query || "").trim();
      if (!query) return res.status(400).json({ error: "Please enter or scan an Invoice No, DC No, Serial No, or Barcode" });

      const cleanQ = query.toLowerCase();

      // Search sales by challan_number, invoice_number, or items' serial_number
      let saleRows = await sql`
        SELECT s.*, c.name as customer_name_ref, c.phone as customer_phone_ref, comp.name as company_name
        FROM sales s
        LEFT JOIN customers c ON s.customer_id = c.id
        LEFT JOIN companies comp ON s.company_id = comp.id
        WHERE LOWER(TRIM(COALESCE(s.challan_number, ''))) = ${cleanQ}
           OR LOWER(TRIM(COALESCE(s.invoice_number, ''))) = ${cleanQ}
           OR CAST(s.id AS TEXT) = ${cleanQ}
        ORDER BY s.created_at DESC
        LIMIT 1
      `;

      let matchedItem = null;
      let matchedSale = saleRows[0] || null;

      if (!matchedSale) {
        // Search by sale_items serial_number or barcode
        const itemRows = await sql`
          SELECT si.*, s.id as sale_id_ref, s.challan_number, s.invoice_number, s.sale_date, s.created_at, s.customer_id, s.customer_name, s.cell_phone, s.village, s.mandal,
                 p.name as product_name, p.serial_no as prod_serial_no, p.barcode as prod_barcode,
                 c.name as customer_name_ref, c.phone as customer_phone_ref, comp.name as company_name
          FROM sale_items si
          JOIN sales s ON si.sale_id = s.id
          LEFT JOIN products p ON si.product_id = p.id
          LEFT JOIN customers c ON s.customer_id = c.id
          LEFT JOIN companies comp ON s.company_id = comp.id
          WHERE LOWER(TRIM(COALESCE(si.serial_number, ''))) = ${cleanQ}
             OR LOWER(TRIM(COALESCE(p.serial_no, ''))) = ${cleanQ}
             OR LOWER(TRIM(COALESCE(p.barcode, ''))) = ${cleanQ}
             OR LOWER(TRIM(COALESCE(p.sku, ''))) = ${cleanQ}
             OR LOWER(TRIM(COALESCE(s.challan_number, ''))) LIKE ${'%' + cleanQ + '%'}
          ORDER BY s.created_at DESC
          LIMIT 1
        `;
        if (itemRows.length > 0) {
          matchedSale = itemRows[0];
          matchedItem = itemRows[0];
        }
      }

      if (!matchedSale) {
        // Fallback: search products table directly by serial_no, barcode, or sku
        const prodRows = await sql`
          SELECT p.*, comp.name as company_name
          FROM products p
          LEFT JOIN companies comp ON p.company_id = comp.id
          WHERE LOWER(TRIM(COALESCE(p.serial_no, ''))) = ${cleanQ}
             OR LOWER(TRIM(COALESCE(p.barcode, ''))) = ${cleanQ}
             OR LOWER(TRIM(COALESCE(p.sku, ''))) = ${cleanQ}
          LIMIT 1
        `;
        if (prodRows.length > 0) {
          const prod = prodRows[0];
          return res.status(200).json({
            success: true,
            found: true,
            source: "product_master",
            warranty_eligible: false,
            warranty_status: "NO_SALE_RECORD",
            warranty_message: `⚠️ Product "${prod.name}" found in inventory (Serial: ${prod.serial_no || '—'}), but no sales invoice/DC is linked. Service will be billed as Paid Repair.`,
            recommended_service_type: "paid",
            details: {
              product_id: prod.id,
              product_name: prod.name,
              serial_number: prod.serial_no || query,
              purchase_date: null,
              days_elapsed: null,
              customer_name: "",
              customer_phone: ""
            }
          });
        }

        return res.status(200).json({
          success: true,
          found: false,
          warranty_eligible: false,
          warranty_status: "NOT_FOUND",
          warranty_message: `ℹ️ No sales record or product found for barcode/ref "${query}". You can proceed to book a Paid Service Job manually.`,
          recommended_service_type: "paid",
          details: { serial_number: query }
        });
      }

      // Calculate Warranty Eligibility: Use stored warranty_months (or warranty_term from sale, default 12 months)
      const warrantyTerm = matchedSale.warranty_term || '1_year';
      let warrantyMonths = matchedSale.warranty_months !== undefined && matchedSale.warranty_months !== null
        ? parseInt(matchedSale.warranty_months, 10)
        : (warrantyTerm === '1_month' ? 1 :
           warrantyTerm === '3_months' ? 3 :
           warrantyTerm === '6_months' ? 6 :
           warrantyTerm === '2_years' ? 24 :
           warrantyTerm === '3_years' ? 36 :
           warrantyTerm === 'no_warranty' ? 0 : 12);

      const purchaseDateStr = matchedSale.sale_date || matchedSale.created_at;
      const purchaseDate = new Date(purchaseDateStr);
      const now = new Date();

      // Calculate exact Warranty Expiry Date
      const warrantyExpiryDate = new Date(purchaseDate);
      warrantyExpiryDate.setMonth(warrantyExpiryDate.getMonth() + warrantyMonths);

      const isEligible = warrantyMonths > 0 && now <= warrantyExpiryDate;

      const diffTime = Math.max(0, now - purchaseDate);
      const daysElapsed = Math.floor(diffTime / (1000 * 60 * 60 * 24));

      const formattedPurchaseDate = purchaseDate.toLocaleDateString("en-IN", { day: '2-digit', month: 'short', year: 'numeric' });
      const formattedExpiryDate = warrantyExpiryDate.toLocaleDateString("en-IN", { day: '2-digit', month: 'short', year: 'numeric' });

      const warrantyLabelMap = {
        1: "1 Month Warranty",
        3: "3 Months Warranty",
        6: "6 Months Warranty",
        12: "1 Year Warranty (12 Months)",
        24: "2 Years Warranty (24 Months)",
        36: "3 Years Warranty (36 Months)",
        0: "No Warranty (0 Months)"
      };
      const warrantyTermLabel = warrantyLabelMap[warrantyMonths] || `${warrantyMonths} Months Warranty`;

      const itemsInSale = await sql`
        SELECT si.*, p.name as product_name
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ${matchedSale.sale_id_ref || matchedSale.id}
      `;

      return res.status(200).json({
        success: true,
        found: true,
        source: "sales_record",
        warranty_eligible: isEligible,
        warranty_status: isEligible ? "ELIGIBLE_WARRANTY" : (warrantyMonths === 0 ? "NO_WARRANTY" : "EXPIRED_WARRANTY"),
        warranty_message: isEligible
          ? `✅ ELIGIBLE FOR FREE WARRANTY SERVICE (${warrantyTermLabel} — Purchased on ${formattedPurchaseDate}, Valid until ${formattedExpiryDate}, ${daysElapsed} days elapsed)`
          : (warrantyMonths === 0
              ? `🚫 NO WARRANTY COVERAGE (Purchased on ${formattedPurchaseDate} under No Warranty terms)`
              : `⚠️ WARRANTY EXPIRED (${warrantyTermLabel} — Purchased on ${formattedPurchaseDate}, Expired on ${formattedExpiryDate}, ${daysElapsed} days elapsed)`
            ),
        recommended_service_type: isEligible ? "warranty" : "paid",
        details: {
          sale_id: matchedSale.sale_id_ref || matchedSale.id,
          challan_number: matchedSale.challan_number,
          invoice_number: matchedSale.invoice_number,
          customer_id: matchedSale.customer_id,
          customer_name: matchedSale.customer_name || matchedSale.customer_name_ref || "Counter Customer",
          customer_phone: matchedSale.cell_phone || matchedSale.customer_phone_ref || "",
          village: matchedSale.village || "",
          mandal: matchedSale.mandal || "",
          product_id: matchedItem?.product_id || itemsInSale[0]?.product_id || null,
          product_name: matchedItem?.product_name || itemsInSale[0]?.product_name || "Purchased Equipment",
          serial_number: matchedItem?.serial_number || matchedSale.serial_number || itemsInSale[0]?.serial_number || query,
          purchase_date: formattedPurchaseDate,
          warranty_term: warrantyTerm,
          warranty_months: warrantyMonths,
          warranty_term_label: warrantyTermLabel,
          warranty_expiry_date: formattedExpiryDate,
          days_elapsed: daysElapsed,
          items: itemsInSale
        }
      });
    }

    // ═══════════════ SERVICE JOBS LIST ═══════════════
    else if (action === "job-list") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const typeFilter = String(req.query.type || req.query.tab || "all").toLowerCase().trim();
      const todayIso = new Date().toISOString().slice(0, 10);
      const cId = isAll ? null : (parseInt(compQuery, 10) || parseInt(user.company_id, 10) || null);

      let totalCount = 0;
      let summary = null;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT
            COUNT(*)::int as total,
            COALESCE(SUM(COALESCE(sj.total_parts_cost, 0)), 0) as sum_parts_base,
            COALESCE(SUM(COALESCE(sj.gst_amount, 0)), 0) as sum_parts_gst,
            COALESCE(SUM(COALESCE(sj.labor_charge, 0)), 0) as sum_labor,
            COALESCE(SUM(COALESCE(sj.grand_total, 0)), 0) as sum_grand,
            COALESCE(SUM(COALESCE(sj.paid_amount, 0)), 0) as sum_paid,
            COALESCE(SUM(GREATEST(0, COALESCE(sj.grand_total, 0) - COALESCE(sj.paid_amount, 0))), 0) as sum_pending
          FROM service_jobs sj
          LEFT JOIN customers cust ON sj.customer_id = cust.id
          LEFT JOIN mechanics m ON sj.mechanic_id = m.id
          LEFT JOIN companies c ON sj.company_id = c.id
          LEFT JOIN products p ON sj.product_id = p.id
          WHERE (${isAll} OR sj.company_id = ${cId})
            AND (
              ${typeFilter === 'all' || typeFilter === ''}
              OR (${typeFilter === 'warranty'} AND (sj.service_type = 'warranty' OR sj.warranty_eligible = true))
              OR (${typeFilter === 'paid'} AND (sj.service_type = 'paid' AND COALESCE(sj.warranty_eligible, false) = false))
              OR (${typeFilter === 'replacement'} AND (sj.service_type = 'replacement' OR COALESCE(sj.status, '') ILIKE '%replace%'))
              OR (${typeFilter === 'today'} AND sj.created_at::date = ${todayIso}::date)
            )
            AND (
              ${searchPat === null}
              OR COALESCE(sj.job_number, '') ILIKE ${searchPat}
              OR COALESCE(cust.name, '') ILIKE ${searchPat}
              OR COALESCE(sj.serial_number, '') ILIKE ${searchPat}
              OR COALESCE(p.name, '') ILIKE ${searchPat}
              OR COALESCE(m.name, '') ILIKE ${searchPat}
              OR COALESCE(sj.complaint, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        const cRow = cntRows[0] || {};
        totalCount = cRow.total || 0;
        summary = {
          sum_parts_base: parseFloat(cRow.sum_parts_base || 0),
          sum_parts_gst: parseFloat(cRow.sum_parts_gst || 0),
          sum_labor: parseFloat(cRow.sum_labor || 0),
          sum_grand: parseFloat(cRow.sum_grand || 0),
          sum_paid: parseFloat(cRow.sum_paid || 0),
          sum_pending: parseFloat(cRow.sum_pending || 0)
        };
      }

      const rows = await sql`
        SELECT sj.*, cust.name as customer_name_ref, m.name as mechanic_name, c.name as company_name, p.name as product_name,
               u_mod.username as modified_by_username
        FROM service_jobs sj
        LEFT JOIN customers cust ON sj.customer_id = cust.id
        LEFT JOIN mechanics m ON sj.mechanic_id = m.id
        LEFT JOIN companies c ON sj.company_id = c.id
        LEFT JOIN products p ON sj.product_id = p.id
        LEFT JOIN users u_mod ON u_mod.id = sj.modified_by
        WHERE (${isAll} OR sj.company_id = ${cId})
          AND (
            ${typeFilter === 'all' || typeFilter === ''}
            OR (${typeFilter === 'warranty'} AND (sj.service_type = 'warranty' OR sj.warranty_eligible = true))
            OR (${typeFilter === 'paid'} AND (sj.service_type = 'paid' AND COALESCE(sj.warranty_eligible, false) = false))
            OR (${typeFilter === 'replacement'} AND (sj.service_type = 'replacement' OR COALESCE(sj.status, '') ILIKE '%replace%'))
            OR (${typeFilter === 'today'} AND sj.created_at::date = ${todayIso}::date)
          )
          AND (
            ${searchPat === null}
            OR COALESCE(sj.job_number, '') ILIKE ${searchPat}
            OR COALESCE(cust.name, '') ILIKE ${searchPat}
            OR COALESCE(sj.serial_number, '') ILIKE ${searchPat}
            OR COALESCE(p.name, '') ILIKE ${searchPat}
            OR COALESCE(m.name, '') ILIKE ${searchPat}
            OR COALESCE(sj.complaint, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY sj.created_at DESC, sj.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);

      return res.status(200).json({
        success: true,
        jobs: rows,
        summary,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ CREATE SERVICE JOB (WARRANTY OR PAID) ═══════════════
    else if (action === "job-create") {
      const {
        company_id, customer_id, customer_name, customer_phone, product_id, sale_id, serial_number, service_type,
        warranty_eligible, complaint, mechanic_id, labor_charge, parts_cost, barcode_ref
      } = req.body;

      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : null) : user.company_id;
      if (!compId || !complaint) return res.status(400).json({ error: "Company and Complaint description required" });

      const jobNum = await getNextFamilyServiceJobNumber(sql, compId);
      const isWarranty = service_type === 'warranty' || warranty_eligible === true;
      const lCharge = parseFloat(labor_charge) || 0;
      const pCost = parseFloat(parts_cost) || 0;
      const grandTotal = lCharge + pCost;

      let custId = customer_id ? parseInt(customer_id) : null;
      if (!custId && customer_name && customer_name.trim()) {
        try {
          const cCheck = await sql`SELECT id FROM customers WHERE company_id = ${compId} AND LOWER(name) = LOWER(${customer_name.trim()}) LIMIT 1`;
          if (cCheck.length > 0) custId = cCheck[0].id;
        } catch (e) {}
      }

      const newJob = await sql`
        INSERT INTO service_jobs (
          company_id, job_number, customer_id, product_id, sale_id, serial_number, service_type,
          warranty_eligible, complaint, mechanic_id, labor_charge, total_parts_cost, grand_total,
          paid_amount, pending_amount, payment_status, status, barcode_ref
        ) VALUES (
          ${compId}, ${jobNum}, ${custId},
          ${product_id ? parseInt(product_id) : null}, ${sale_id ? parseInt(sale_id) : null}, ${serial_number || null},
          ${service_type || (isWarranty ? 'warranty' : 'paid')}, ${isWarranty}, ${complaint},
          ${mechanic_id ? parseInt(mechanic_id) : null}, ${lCharge}, ${pCost}, ${grandTotal},
          0, ${grandTotal}, 'unpaid', 'open', ${barcode_ref || serial_number || null}
        )
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "service"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: isWarranty ? "high" : "medium",
        module: "services",
        category: isWarranty ? "warranty_job_created" : "service_job_created",
        icon: isWarranty ? "🛡️" : "🔧",
        title: `${isWarranty ? "Warranty " : ""}Service Job #${jobNum} Created`,
        message: `${customer_name ? `Customer: ${customer_name} • ` : ""}${String(complaint || "").slice(0, 140)}`,
        targetRoute: isWarranty ? "svc_warranty" : "svc_paid",
        referenceType: "service_jobs",
        referenceId: newJob[0]?.id
      });

      return res.status(200).json({ success: true, job: newJob[0], message: `Service Job ${jobNum} created successfully!` });
    }

    // ═══════════════ UPDATE JOB STATUS / DIAGNOSIS ═══════════════
    else if (action === "job-update-status") {
      const { id, status, diagnosis, technician_remarks, labor_charge } = req.body;
      const jobId = parseInt(id);
      if (!jobId) return res.status(400).json({ error: "Job ID required" });

      const existing = await sql`SELECT * FROM service_jobs WHERE id = ${jobId}`;
      if (existing.length === 0) return res.status(404).json({ error: "Job not found" });

      const currentJob = existing[0];
      if (!isSuper && Number(currentJob.company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot update job status for another company." });
      }
      const newStatus = status || currentJob.status;
      const newLabor = labor_charge !== undefined && labor_charge !== "" ? parseFloat(labor_charge) : parseFloat(currentJob.labor_charge || 0);
      const newGrand = newLabor + parseFloat(currentJob.total_parts_cost || 0) + parseFloat(currentJob.gst_amount || 0);
      const paidAmt = parseFloat(currentJob.paid_amount || 0);
      const newPending = Math.max(0, newGrand - paidAmt);
      const isClosed = newStatus === 'delivered' || newStatus === 'repaired' || newStatus === 'closed';

      let payStatus = currentJob.payment_status || 'unpaid';
      if (newPending <= 0.01 && newGrand > 0) payStatus = 'paid';
      else if (paidAmt > 0) payStatus = 'partially_paid';

      const updated = await sql`
        UPDATE service_jobs SET
          status = ${newStatus},
          diagnosis = COALESCE(${diagnosis || null}, diagnosis),
          technician_remarks = COALESCE(${technician_remarks || null}, technician_remarks),
          labor_charge = ${newLabor},
          grand_total = ${newGrand},
          pending_amount = ${newPending},
          payment_status = ${payStatus},
          closed_at = ${isClosed ? new Date() : currentJob.closed_at}
        WHERE id = ${jobId}
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: currentJob.company_id,
        roles: ["storeadmin", "service"],
        includeSuperadmins: false,
        excludeActor: true,
        actorUser: user,
        priority: isClosed ? "medium" : "low",
        module: "services",
        category: "service_job_status_updated",
        icon: isClosed ? "✅" : "🔧",
        title: `Service Job #${currentJob.job_number || jobId} -> ${String(newStatus).toUpperCase()}`,
        message: `${diagnosis ? `Diagnosis: ${String(diagnosis).slice(0, 120)}` : `Updated by @${user.username}`}`,
        targetRoute: currentJob.service_type === "warranty" ? "svc_warranty" : "svc_paid",
        referenceType: "service_jobs",
        referenceId: jobId
      });

      return res.status(200).json({ success: true, job: updated[0], message: `Job status updated to '${newStatus}'` });
    }

    // ═══════════════ ADD SPARE PART TO SERVICE JOB ═══════════════
    else if (action === "add-spare-part") {
      const { job_id, product_id, part_name, quantity, unit_price, gst_rate, hsn, from_inventory } = req.body;
      const jId = parseInt(job_id);
      if (!jId) return res.status(400).json({ error: "Job ID required" });

      const jobRows = await sql`SELECT company_id, labor_charge, paid_amount FROM service_jobs WHERE id = ${jId}`;
      if (jobRows.length === 0) return res.status(404).json({ error: "Service job not found" });
      if (!isSuper && Number(jobRows[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot modify service job from another company." });
      }

      const qty = parseInt(quantity || 1, 10);
      const price = parseFloat(unit_price || 0);
      const gstRate = parseFloat(gst_rate || 0);

      const baseTotal = qty * price;
      const gstAmount = (baseTotal * gstRate) / 100;
      const cgst = gstAmount / 2;
      const sgst = gstAmount / 2;
      const totalWithGst = baseTotal + gstAmount;

      const pId = product_id ? parseInt(product_id) : null;
      let pName = part_name || "Spare Part";

      if (pId) {
        const pRows = await sql`SELECT name, current_stock FROM products WHERE id = ${pId}`;
        if (pRows.length > 0) {
          pName = pRows[0].name;
          if (from_inventory) {
            await sql`UPDATE products SET current_stock = GREATEST(0, current_stock - ${qty}) WHERE id = ${pId} RETURNING id`;
          }
        }
      }

      await sql`
        INSERT INTO service_parts (
          job_id, product_id, part_name, quantity, unit_price, hsn, gst_rate, cgst, sgst, igst, total, from_inventory
        ) VALUES (
          ${jId}, ${pId}, ${pName}, ${qty}, ${price}, ${hsn || null}, ${gstRate}, ${cgst}, ${sgst}, 0, ${totalWithGst}, ${from_inventory ? true : false}
        )
        RETURNING id
      `;

      // Recalculate job total parts cost, gst amount & grand total
      const partsSumRows = await sql`
        SELECT 
          COALESCE(SUM(quantity * unit_price), 0) as total_parts_base,
          COALESCE(SUM(COALESCE(cgst, 0) + COALESCE(sgst, 0) + COALESCE(igst, 0)), 0) as total_parts_gst,
          COALESCE(SUM(total), 0) as total_parts_grand
        FROM service_parts WHERE job_id = ${jId}
      `;
      const partsBase = parseFloat(partsSumRows[0].total_parts_base || 0);
      const partsGst = parseFloat(partsSumRows[0].total_parts_gst || 0);
      const partsGrand = parseFloat(partsSumRows[0].total_parts_grand || 0);

      const lCharge = parseFloat(jobRows[0]?.labor_charge || 0);
      const paidAmt = parseFloat(jobRows[0]?.paid_amount || 0);

      const grandTotal = lCharge + partsGrand;
      const newPending = Math.max(0, grandTotal - paidAmt);
      let payStatus = 'unpaid';
      if (newPending <= 0.01 && grandTotal > 0) payStatus = 'paid';
      else if (paidAmt > 0) payStatus = 'partially_paid';

      await sql`
        UPDATE service_jobs SET
          total_parts_cost = ${partsBase},
          gst_amount = ${partsGst},
          grand_total = ${grandTotal},
          pending_amount = ${newPending},
          payment_status = ${payStatus}
        WHERE id = ${jId}
        RETURNING id
      `;

      if (pId && from_inventory) {
        await checkAndEmitStockAlerts(sql, { productIds: [pId], companyId: user.company_id, actorUser: user });
      }
      return res.status(200).json({ success: true, message: `Spare part '${pName}' added to job!` });
    }

    // ═══════════════ ADD SERVICE PAYMENT ═══════════════
    else if (action === "add-service-payment") {
      const {
        job_id, payment_date, payment_mode, bank_sub_type, transaction_ref,
        cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id, amount, notes
      } = req.body;

      const jId = parseInt(job_id);
      const payAmount = parseFloat(amount || 0);
      if (!jId || payAmount <= 0) return res.status(400).json({ error: "Job ID and valid payment amount required" });

      const jobRows = await sql`SELECT * FROM service_jobs WHERE id = ${jId}`;
      if (jobRows.length === 0) return res.status(404).json({ error: "Service job not found" });

      const job = jobRows[0];
      if (!isSuper && Number(job.company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot record payment for another company's service job." });
      }
      const compId = job.company_id;

      const newRcptNo = await getNextFamilyServiceReceiptNumber(sql, compId);

      const newPay = await sql`
        INSERT INTO service_payments (
          company_id, job_id, payment_date, payment_mode, bank_sub_type, transaction_ref,
          cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id, amount, cashier_id, notes, receipt_number
        ) VALUES (
          ${compId}, ${jId}, ${payment_date || 'NOW()'}, ${payment_mode || 'cash'}, ${bank_sub_type || null}, ${transaction_ref || null},
          ${cheque_dd_no || null}, ${cheque_dd_date || null}, ${receiving_bank || null}, ${bank_account_id ? parseInt(bank_account_id) : null},
          ${payAmount}, ${user.id}, ${notes || 'Service Payment Collected'}, ${newRcptNo}
        )
        RETURNING *
      `;

      // Recalculate total paid
      const sumRes = await sql`SELECT COALESCE(SUM(amount), 0) as total_paid FROM service_payments WHERE job_id = ${jId}`;
      const totalPaid = parseFloat(sumRes[0].total_paid || 0);
      const grandTotal = parseFloat(job.grand_total || 0);
      const newPending = Math.max(0, grandTotal - totalPaid);

      let newPayStatus = 'unpaid';
      if (newPending <= 0.01 && grandTotal > 0) newPayStatus = 'paid';
      else if (totalPaid > 0) newPayStatus = 'partially_paid';

      await sql`
        UPDATE service_jobs SET
          paid_amount = ${totalPaid},
          pending_amount = ${newPending},
          payment_status = ${newPayStatus}
        WHERE id = ${jId}
        RETURNING id
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "service", "accountant"],
        includeSuperadmins: false,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "services",
        category: "service_payment_received",
        icon: "💸",
        title: `Service Payment Collected: ₹${payAmount.toLocaleString("en-IN")}`,
        message: `Receipt #${newRcptNo} for Job #${job.job_number || jId} • Balance Due: ₹${newPending.toLocaleString("en-IN")}.`,
        targetRoute: "svc_receipts",
        referenceType: "service_payments",
        referenceId: newPay[0]?.id
      });

      return res.status(200).json({
        success: true,
        payment: newPay[0],
        total_paid: totalPaid,
        pending_amount: newPending,
        payment_status: newPayStatus,
        message: `Payment of ₹${payAmount.toFixed(2)} recorded. Receipt #${newRcptNo}`
      });
    }

    // ═══════════════ SERVICE PAYMENTS / RECEIPTS LIST ═══════════════
    else if (action === "service-payments-list") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const cId = isAll ? null : (parseInt(compQuery, 10) || parseInt(user.company_id, 10) || null);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM service_payments sp
          LEFT JOIN service_jobs sj ON sp.job_id = sj.id
          LEFT JOIN customers cust ON sj.customer_id = cust.id
          LEFT JOIN companies c ON sp.company_id = c.id
          WHERE (${isAll} OR sp.company_id = ${cId})
            AND (
              ${searchPat === null}
              OR COALESCE(sp.receipt_number, '') ILIKE ${searchPat}
              OR COALESCE(sj.job_number, '') ILIKE ${searchPat}
              OR COALESCE(cust.name, '') ILIKE ${searchPat}
              OR COALESCE(cust.phone, '') ILIKE ${searchPat}
              OR COALESCE(sp.notes, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT sp.*, sj.job_number, sj.service_type, sj.serial_number, cust.name as customer_name, cust.phone as customer_phone, c.name as company_name,
               u_mod.username as modified_by_username
        FROM service_payments sp
        LEFT JOIN service_jobs sj ON sp.job_id = sj.id
        LEFT JOIN customers cust ON sj.customer_id = cust.id
        LEFT JOIN companies c ON sp.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(sp.modified_by, sp.cashier_id)
        WHERE (${isAll} OR sp.company_id = ${cId})
          AND (
            ${searchPat === null}
            OR COALESCE(sp.receipt_number, '') ILIKE ${searchPat}
            OR COALESCE(sj.job_number, '') ILIKE ${searchPat}
            OR COALESCE(cust.name, '') ILIKE ${searchPat}
            OR COALESCE(cust.phone, '') ILIKE ${searchPat}
            OR COALESCE(sp.notes, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY sp.created_at DESC, sp.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        payments: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ JOB DETAILS (FULL VIEW) ═══════════════
    else if (action === "job-details") {
      const jobId = parseInt(req.query.id);
      if (!jobId) return res.status(400).json({ error: "Job ID required" });

      const jobRows = await sql`
        SELECT sj.*, cust.name as customer_name_ref, cust.phone as customer_phone_ref, m.name as mechanic_name, m.phone as mechanic_phone, c.name as company_name, p.name as product_name,
               u_mod.username as modified_by_username
        FROM service_jobs sj
        LEFT JOIN customers cust ON sj.customer_id = cust.id
        LEFT JOIN mechanics m ON sj.mechanic_id = m.id
        LEFT JOIN companies c ON sj.company_id = c.id
        LEFT JOIN products p ON sj.product_id = p.id
        LEFT JOIN users u_mod ON u_mod.id = sj.modified_by
        WHERE sj.id = ${jobId}
      `;
      if (jobRows.length === 0) return res.status(404).json({ error: "Job not found" });
      if (!isSuper && !(await canAccessCompany(sql, user, jobRows[0].company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot view service job from another company." });
      }
      hydrateActorUsernames(jobRows);

      const parts = await sql`SELECT * FROM service_parts WHERE job_id = ${jobId} ORDER BY id ASC`;
      const payments = await sql`SELECT * FROM service_payments WHERE job_id = ${jobId} ORDER BY created_at DESC`;

      return res.status(200).json({ success: true, job: jobRows[0], parts: parts, payments: payments });
    }

    // ═══════════════ MECHANICS MASTER ═══════════════
    else if (action === "mechanics-list") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const cId = isAll ? null : (parseInt(compQuery, 10) || parseInt(user.company_id, 10) || null);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM mechanics
          WHERE is_active = true
            AND (${isAll} OR company_id = ${cId} OR company_id IS NULL)
            AND (
              ${searchPat === null}
              OR COALESCE(name, '') ILIKE ${searchPat}
              OR COALESCE(phone, '') ILIKE ${searchPat}
              OR COALESCE(role, '') ILIKE ${searchPat}
              OR COALESCE(specialization, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT m.*, u_mod.username as modified_by_username
        FROM mechanics m
        LEFT JOIN users u_mod ON u_mod.id = m.modified_by
        WHERE m.is_active = true
          AND (${isAll} OR m.company_id = ${cId} OR m.company_id IS NULL)
          AND (
            ${searchPat === null}
            OR COALESCE(m.name, '') ILIKE ${searchPat}
            OR COALESCE(m.phone, '') ILIKE ${searchPat}
            OR COALESCE(m.role, '') ILIKE ${searchPat}
            OR COALESCE(m.specialization, '') ILIKE ${searchPat}
          )
        ORDER BY m.id ASC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        mechanics: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "mechanic-create") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "service", "service_manager", "hr", "hr_manager", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Admin/Service/HR managers can add technicians." });
      }
      const { company_id, name, phone, role, specialization } = req.body;
      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : null) : user.company_id;
      if (!compId || !name) return res.status(400).json({ error: "Company and Mechanic Name required" });

      const newMech = await sql`
        INSERT INTO mechanics (company_id, name, phone, role, specialization)
        VALUES (${compId}, ${name}, ${phone || null}, ${role || 'Mechanic'}, ${specialization || null})
        RETURNING *
      `;

      return res.status(200).json({ success: true, mechanic: newMech[0], message: "Mechanic added" });
    }

    // ═══════════════ DELETE SERVICE JOB (SUPERADMIN ONLY) ═══════════════
    else if (action === "job-delete") {
      if (user.role !== "superadmin") return res.status(403).json({ error: "Only superadmin can delete service jobs" });
      const jobId = parseInt(req.body?.id || req.query.id);
      if (!jobId) return res.status(400).json({ error: "Job ID required" });

      await sql`DELETE FROM service_parts WHERE job_id = ${jobId}`;
      await sql`DELETE FROM service_payments WHERE job_id = ${jobId}`;
      const deleted = await sql`DELETE FROM service_jobs WHERE id = ${jobId} RETURNING id, job_number`;
      if (deleted.length === 0) return res.status(404).json({ error: "Job not found" });

      await safeEmitNotification(sql, {
        companyId: null,
        roles: ["storeadmin", "service"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "high",
        module: "services",
        category: "service_job_deleted",
        icon: "🗑️",
        title: `Service Job #${deleted[0].job_number} Deleted`,
        message: `Deleted by Superadmin @${user.username}.`,
        targetRoute: "svc_warranty"
      });

      return res.status(200).json({ success: true, message: `Service Job #${deleted[0].job_number} deleted successfully` });
    }

    // ═══════════════ REMOVE SPARE PART FROM SERVICE JOB CART ═══════════════
    else if (action === "spare-part-delete") {
      const partId = parseInt(req.body?.id || req.query.id);
      if (!partId) return res.status(400).json({ error: "Part ID required" });

      const partRow = await sql`SELECT sp.*, sj.company_id as job_company_id FROM service_parts sp LEFT JOIN service_jobs sj ON sp.job_id = sj.id WHERE sp.id = ${partId}`;
      if (partRow.length === 0) return res.status(404).json({ error: "Spare part not found" });

      const part = partRow[0];
      if (!isSuper && part.job_company_id && Number(part.job_company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot delete spare parts from another company's service job." });
      }
      await sql`DELETE FROM service_parts WHERE id = ${partId}`;

      // Restore inventory stock if it was deducted from inventory
      if (part.product_id && part.from_inventory && part.quantity > 0) {
        try {
          await sql`UPDATE products SET current_stock = current_stock + ${part.quantity} WHERE id = ${part.product_id}`;
        } catch (e) {
          console.warn("Stock restore error:", e.message);
        }
      }

      // Recalculate job totals & GST
      if (part.job_id) {
        const partsSumRows = await sql`
          SELECT 
            COALESCE(SUM(quantity * unit_price), 0) as total_parts_base,
            COALESCE(SUM(COALESCE(cgst, 0) + COALESCE(sgst, 0) + COALESCE(igst, 0)), 0) as total_parts_gst,
            COALESCE(SUM(total), 0) as total_parts_grand
          FROM service_parts WHERE job_id = ${part.job_id}
        `;
        const partsBase = parseFloat(partsSumRows[0].total_parts_base || 0);
        const partsGst = parseFloat(partsSumRows[0].total_parts_gst || 0);
        const partsGrand = parseFloat(partsSumRows[0].total_parts_grand || 0);

        const jobRows = await sql`SELECT labor_charge, paid_amount FROM service_jobs WHERE id = ${part.job_id}`;
        const lCharge = parseFloat(jobRows[0]?.labor_charge || 0);
        const paidAmt = parseFloat(jobRows[0]?.paid_amount || 0);

        const grandTotal = lCharge + partsGrand;
        const newPending = Math.max(0, grandTotal - paidAmt);
        let payStatus = 'unpaid';
        if (newPending <= 0.01 && grandTotal > 0) payStatus = 'paid';
        else if (paidAmt > 0) payStatus = 'partially_paid';

        await sql`
          UPDATE service_jobs SET
            total_parts_cost = ${partsBase},
            gst_amount = ${partsGst},
            grand_total = ${grandTotal},
            pending_amount = ${newPending},
            payment_status = ${payStatus}
          WHERE id = ${part.job_id}
          RETURNING id
        `;
      }

      return res.status(200).json({ success: true, message: `Spare part '${part.part_name}' removed from job` });
    }

    // ═══════════════ DELETE SERVICE PAYMENT (SUPERADMIN ONLY) ═══════════════
    else if (action === "delete-service-payment") {
      if (user.role !== "superadmin") return res.status(403).json({ error: "Only superadmin can delete payments" });
      const payId = parseInt(req.body?.id || req.query.id);
      if (!payId) return res.status(400).json({ error: "Payment ID required" });

      const payRows = await sql`SELECT * FROM service_payments WHERE id = ${payId}`;
      if (payRows.length === 0) return res.status(404).json({ error: "Payment record not found" });

      const pay = payRows[0];
      await sql`DELETE FROM service_payments WHERE id = ${payId}`;

      if (pay.job_id) {
        const sumRes = await sql`SELECT COALESCE(SUM(amount), 0) as total_paid FROM service_payments WHERE job_id = ${pay.job_id}`;
        const totalPaid = parseFloat(sumRes[0].total_paid || 0);
        const jobRows = await sql`SELECT grand_total FROM service_jobs WHERE id = ${pay.job_id}`;
        const grandTotal = parseFloat(jobRows[0]?.grand_total || 0);
        const newPending = Math.max(0, grandTotal - totalPaid);

        let newPayStatus = 'unpaid';
        if (newPending <= 0.01 && grandTotal > 0) newPayStatus = 'paid';
        else if (totalPaid > 0) newPayStatus = 'partially_paid';

        await sql`
          UPDATE service_jobs SET
            paid_amount = ${totalPaid},
            pending_amount = ${newPending},
            payment_status = ${newPayStatus}
          WHERE id = ${pay.job_id}
          RETURNING id
        `;
      }

      await safeEmitNotification(sql, {
        companyId: pay.company_id || null,
        roles: ["storeadmin", "accountant", "service"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "high",
        module: "services",
        category: "service_payment_deleted",
        icon: "🗑️",
        title: `Service Payment #${pay.receipt_number || payId} Deleted`,
        message: `Deleted by Superadmin @${user.username}. Service job balance updated.`,
        targetRoute: "svc_payments"
      });

      return res.status(200).json({ success: true, message: `Payment receipt #${pay.receipt_number || payId} deleted` });
    }

    // ═══════════════ DELETE MECHANIC (SUPERADMIN ONLY) ═══════════════
    else if (action === "mechanic-delete") {
      if (user.role !== "superadmin") return res.status(403).json({ error: "Only superadmin can delete mechanics" });
      const mechId = parseInt(req.body?.id || req.query.id);
      if (!mechId) return res.status(400).json({ error: "Mechanic ID required" });

      const updated = await sql`UPDATE mechanics SET is_active = false WHERE id = ${mechId} RETURNING id, name`;
      if (updated.length === 0) return res.status(404).json({ error: "Mechanic not found" });

      return res.status(200).json({ success: true, message: `Mechanic '${updated[0].name}' deleted successfully` });
    }

    // ═══════════════ WARRANTY REPLACEMENTS ═══════════════
    else if (action === "search-invoiced-items") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const cId = isAll ? null : (parseInt(compQuery, 10) || parseInt(user.company_id, 10) || null);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM sale_items si
          JOIN sales s ON si.sale_id = s.id
          LEFT JOIN invoices inv ON inv.sale_id = s.id
          LEFT JOIN products p ON si.product_id = p.id
          WHERE (${isAll} OR s.company_id = ${cId})
            AND COALESCE(s.is_custom, false) = false
            AND (inv.id IS NOT NULL OR NULLIF(TRIM(COALESCE(s.invoice_number, '')), '') IS NOT NULL)
            AND (
              ${searchPat === null}
              OR COALESCE(inv.invoice_number, '') ILIKE ${searchPat}
              OR COALESCE(s.invoice_number, '') ILIKE ${searchPat}
              OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
              OR COALESCE(s.customer_name, '') ILIKE ${searchPat}
              OR COALESCE(s.cell_phone, '') ILIKE ${searchPat}
              OR COALESCE(p.sku, '') ILIKE ${searchPat}
              OR COALESCE(p.name, '') ILIKE ${searchPat}
              OR COALESCE(p.brand, '') ILIKE ${searchPat}
              OR COALESCE(p.model, '') ILIKE ${searchPat}
              OR COALESCE(si.description, '') ILIKE ${searchPat}
              OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT si.*,
               COALESCE(NULLIF(TRIM(inv.invoice_number), ''), s.invoice_number) as invoice_number,
               s.challan_number,
               s.sale_date,
               s.warranty_term,
               s.warranty_months,
               s.customer_id,
               s.customer_name,
               s.cell_phone,
               s.village,
               s.mandal,
               s.customer_gstin,
               s.company_id,
               c.name as company_name,
               COALESCE(p.name, si.description, 'Invoiced Product') as product_name,
               p.sku,
               p.brand,
               p.model,
               p.supplier_id as default_supplier_id,
               COALESCE(sup.trade_name, sup.legal_name) as default_supplier_name,
               COALESCE(wr_agg.replaced_qty_sum, 0)::int as replaced_qty_sum,
               wr_agg.latest_replacement_number as replacement_number,
               wr_agg.latest_replacement_id as replacement_id,
               wr_agg.latest_new_invoice_number as new_invoice_number
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        LEFT JOIN invoices inv ON inv.sale_id = s.id
        LEFT JOIN products p ON si.product_id = p.id
        LEFT JOIN suppliers sup ON p.supplier_id = sup.id
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN (
          SELECT orig_sale_id,
                 orig_sale_item_id,
                 replaced_product_id,
                 LOWER(TRIM(COALESCE(replaced_serial_number, ''))) as norm_sn,
                 SUM(COALESCE(replaced_quantity, 1))::int as replaced_qty_sum,
                 MAX(replacement_number) as latest_replacement_number,
                 MAX(id)::int as latest_replacement_id,
                 MAX(new_invoice_number) as latest_new_invoice_number
          FROM warranty_replacements
          GROUP BY orig_sale_id, orig_sale_item_id, replaced_product_id, LOWER(TRIM(COALESCE(replaced_serial_number, '')))
        ) wr_agg ON wr_agg.orig_sale_id = si.sale_id
                 AND (
                   wr_agg.orig_sale_item_id = si.id
                   OR (
                     NULLIF(TRIM(COALESCE(si.serial_number, '')), '') IS NOT NULL
                     AND wr_agg.norm_sn = LOWER(TRIM(COALESCE(si.serial_number, '')))
                   )
                   OR (
                     NULLIF(TRIM(COALESCE(si.serial_number, '')), '') IS NULL
                     AND wr_agg.orig_sale_item_id IS NULL
                     AND wr_agg.replaced_product_id = si.product_id
                   )
                 )
        WHERE (${isAll} OR s.company_id = ${cId})
          AND COALESCE(s.is_custom, false) = false
          AND (inv.id IS NOT NULL OR NULLIF(TRIM(COALESCE(s.invoice_number, '')), '') IS NOT NULL)
          AND (
            ${searchPat === null}
            OR COALESCE(inv.invoice_number, '') ILIKE ${searchPat}
            OR COALESCE(s.invoice_number, '') ILIKE ${searchPat}
            OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
            OR COALESCE(s.customer_name, '') ILIKE ${searchPat}
            OR COALESCE(s.cell_phone, '') ILIKE ${searchPat}
            OR COALESCE(p.sku, '') ILIKE ${searchPat}
            OR COALESCE(p.name, '') ILIKE ${searchPat}
            OR COALESCE(p.brand, '') ILIKE ${searchPat}
            OR COALESCE(p.model, '') ILIKE ${searchPat}
            OR COALESCE(si.description, '') ILIKE ${searchPat}
            OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
          )
        ORDER BY COALESCE(inv.invoice_date, s.sale_date, s.created_at) DESC, si.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      return res.status(200).json({
        success: true,
        items: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "warranty-replacement-list") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const filter = String(req.query.filter || "all").toLowerCase().trim();
      const cId = isAll ? null : (parseInt(compQuery, 10) || parseInt(user.company_id, 10) || null);

      let totalCount = 0;
      let summary = null;
      const sumRows = await sql`
        SELECT
          COUNT(*)::int as total_claims,
          COUNT(*) FILTER (WHERE new_sale_id IS NULL)::int as pending_billing,
          COUNT(*) FILTER (WHERE stock_disposition = 'pending_service')::int as quarantined_pending_service,
          COUNT(*) FILTER (WHERE stock_disposition IN ('supplier_physical_pending', 'supplier_credit_pending'))::int as supplier_claims_pending,
          COUNT(*) FILTER (WHERE stock_disposition IN ('serviced_restocked', 'supplier_physical_received'))::int as restocked_count,
          COUNT(*) FILTER (WHERE new_sale_id IS NOT NULL)::int as billed_count
        FROM warranty_replacements
        WHERE (${isAll} OR company_id = ${cId})
      `;
      const sRow = sumRows[0] || {};
      summary = {
        total_claims: sRow.total_claims || 0,
        pending_billing: sRow.pending_billing || 0,
        quarantined_pending_service: sRow.quarantined_pending_service || 0,
        supplier_claims_pending: sRow.supplier_claims_pending || 0,
        restocked_count: sRow.restocked_count || 0,
        billed_count: sRow.billed_count || 0
      };

      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM warranty_replacements wr
          WHERE (${isAll} OR wr.company_id = ${cId})
            AND (
              ${filter === 'all' || filter === ''}
              OR (${filter === 'pending_billing'} AND wr.new_sale_id IS NULL)
              OR (${filter === 'pending_service'} AND wr.stock_disposition = 'pending_service')
              OR (${filter === 'supplier_claims'} AND wr.stock_disposition IN ('supplier_physical_pending', 'supplier_credit_pending', 'supplier_physical_received', 'supplier_credit_settled'))
              OR (${filter === 'restocked'} AND wr.stock_disposition IN ('serviced_restocked', 'supplier_physical_received'))
              OR (${filter === 'billed'} AND wr.new_sale_id IS NOT NULL)
            )
            AND (
              ${searchPat === null}
              OR COALESCE(wr.replacement_number, '') ILIKE ${searchPat}
              OR COALESCE(wr.orig_invoice_number, '') ILIKE ${searchPat}
              OR COALESCE(wr.new_invoice_number, '') ILIKE ${searchPat}
              OR COALESCE(wr.customer_name, '') ILIKE ${searchPat}
              OR COALESCE(wr.customer_phone, '') ILIKE ${searchPat}
              OR COALESCE(wr.replaced_product_name, '') ILIKE ${searchPat}
              OR COALESCE(wr.replaced_serial_number, '') ILIKE ${searchPat}
              OR COALESCE(wr.supplier_name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT wr.*,
               c.name as company_name,
               c.gstin as company_gstin,
               c.address as company_address,
               c.phone as company_phone,
               c.logo_data as company_logo,
               m.name as mechanic_name,
               sj.job_number as service_job_number,
               sj.status as service_job_status,
               COALESCE(sup.trade_name, sup.legal_name, wr.supplier_name) as supplier_display_name,
               u_mod.username as modified_by_username
        FROM warranty_replacements wr
        LEFT JOIN companies c ON wr.company_id = c.id
        LEFT JOIN mechanics m ON wr.mechanic_id = m.id
        LEFT JOIN service_jobs sj ON wr.service_job_id = sj.id
        LEFT JOIN suppliers sup ON wr.supplier_id = sup.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(wr.modified_by, wr.created_by)
        WHERE (${isAll} OR wr.company_id = ${cId})
          AND (
            ${filter === 'all' || filter === ''}
            OR (${filter === 'pending_billing'} AND wr.new_sale_id IS NULL)
            OR (${filter === 'pending_service'} AND wr.stock_disposition = 'pending_service')
            OR (${filter === 'supplier_claims'} AND wr.stock_disposition IN ('supplier_physical_pending', 'supplier_credit_pending', 'supplier_physical_received', 'supplier_credit_settled'))
            OR (${filter === 'restocked'} AND wr.stock_disposition IN ('serviced_restocked', 'supplier_physical_received'))
            OR (${filter === 'billed'} AND wr.new_sale_id IS NOT NULL)
          )
          AND (
            ${searchPat === null}
            OR COALESCE(wr.replacement_number, '') ILIKE ${searchPat}
            OR COALESCE(wr.orig_invoice_number, '') ILIKE ${searchPat}
            OR COALESCE(wr.new_invoice_number, '') ILIKE ${searchPat}
            OR COALESCE(wr.customer_name, '') ILIKE ${searchPat}
            OR COALESCE(wr.customer_phone, '') ILIKE ${searchPat}
            OR COALESCE(wr.replaced_product_name, '') ILIKE ${searchPat}
            OR COALESCE(wr.replaced_serial_number, '') ILIKE ${searchPat}
            OR COALESCE(wr.supplier_name, '') ILIKE ${searchPat}
          )
        ORDER BY wr.created_at DESC, wr.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);

      return res.status(200).json({
        success: true,
        replacements: rows,
        summary,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "warranty-replacement-get") {
      const wrId = parseInt(req.query.id || req.body?.id, 10);
      if (!wrId) return res.status(400).json({ error: "Warranty Replacement ID required" });

      const rows = await sql`
        SELECT wr.*,
               c.name as company_name,
               c.gstin as company_gstin,
               c.address as company_address,
               c.city as company_city,
               c.state as company_state,
               c.phone as company_phone,
               c.logo_data as company_logo,
               m.name as mechanic_name,
               sj.job_number as service_job_number,
               sj.status as service_job_status,
               COALESCE(sup.trade_name, sup.legal_name, wr.supplier_name) as supplier_display_name,
               ns.payment_mode as new_payment_mode,
               ns.grand_total as new_grand_total,
               ns.paid_amount as new_paid_amount
        FROM warranty_replacements wr
        LEFT JOIN companies c ON wr.company_id = c.id
        LEFT JOIN mechanics m ON wr.mechanic_id = m.id
        LEFT JOIN service_jobs sj ON wr.service_job_id = sj.id
        LEFT JOIN suppliers sup ON wr.supplier_id = sup.id
        LEFT JOIN sales ns ON wr.new_sale_id = ns.id
        WHERE wr.id = ${wrId}
      `;
      if (rows.length === 0) return res.status(404).json({ error: "Warranty replacement record not found" });
      if (!isSuper && !(await canAccessCompany(sql, user, rows[0].company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot view warranty replacement from another company." });
      }

      return res.status(200).json({ success: true, replacement: rows[0] });
    }

    else if (action === "warranty-replacement-create") {
      const {
        orig_sale_id,
        orig_sale_item_id,
        replaced_product_id,
        replaced_product_name,
        replaced_serial_number,
        replaced_quantity,
        fault_reason,
        stock_disposition,
        mechanic_id,
        supplier_id,
        supplier_claim_mode,
        supplier_claim_ref,
        supplier_credit_amount,
        auto_create_service_job
      } = req.body || {};

      const saleIdInt = parseInt(orig_sale_id, 10);
      const qtyInt = Math.max(1, parseInt(replaced_quantity || 1, 10) || 1);
      if (!saleIdInt) return res.status(400).json({ error: "Valid invoiced Sale ID is required" });

      const saleRows = await sql`
        SELECT s.*, inv.invoice_number as inv_no_ref
        FROM sales s
        LEFT JOIN invoices inv ON inv.sale_id = s.id
        WHERE s.id = ${saleIdInt}
        LIMIT 1
      `;
      if (saleRows.length === 0) return res.status(404).json({ error: "Original invoiced sale record not found" });
      const saleObj = saleRows[0];
      if (!isSuper && !(await canAccessCompany(sql, user, saleObj.company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot create warranty replacement for another company's invoice." });
      }

      const origInvNo = (saleObj.inv_no_ref || saleObj.invoice_number || "").trim();
      if (!origInvNo) {
        return res.status(400).json({ error: "Selected sale does not have a generated Tax Invoice yet. Select an already invoiced item." });
      }

      const compId = parseInt(saleObj.company_id || user.company_id || 1, 10);
      let saleItemObj = null;
      if (orig_sale_item_id) {
        const siRows = await sql`SELECT * FROM sale_items WHERE id = ${parseInt(orig_sale_item_id, 10)} AND sale_id = ${saleIdInt} LIMIT 1`;
        saleItemObj = siRows[0] || null;
      }

      const prodIdInt = (replaced_product_id ? parseInt(replaced_product_id, 10) : null) || (saleItemObj?.product_id ? parseInt(saleItemObj.product_id, 10) : null);
      let prodObj = {};
      if (prodIdInt) {
        const pRows = await sql`SELECT * FROM products WHERE id = ${prodIdInt} LIMIT 1`;
        prodObj = pRows[0] || {};
      }

      const finalSerial = String(replaced_serial_number || saleItemObj?.serial_number || "").trim();
      if (finalSerial) {
        const dupWr = await sql`
          SELECT replacement_number FROM warranty_replacements
          WHERE orig_sale_id = ${saleIdInt}
            AND LOWER(TRIM(COALESCE(replaced_serial_number, ''))) = LOWER(TRIM(${finalSerial}))
          LIMIT 1
        `;
        if (dupWr.length > 0) {
          return res.status(400).json({ error: `Serial # '${finalSerial}' from Invoice #${origInvNo} already has Warranty Replacement #${dupWr[0].replacement_number}.` });
        }
      } else if (saleItemObj) {
        const sumWr = await sql`
          SELECT COALESCE(SUM(replaced_quantity), 0)::int as sum_qty
          FROM warranty_replacements
          WHERE orig_sale_id = ${saleIdInt}
            AND (orig_sale_item_id = ${saleItemObj.id} OR replaced_product_id = ${prodIdInt || null})
        `;
        const soldQty = parseInt(saleItemObj.quantity || 1, 10) || 1;
        if ((sumWr[0]?.sum_qty || 0) + qtyInt > soldQty) {
          return res.status(400).json({ error: `Already initiated ${sumWr[0].sum_qty} of ${soldQty} invoiced units for warranty replacement.` });
        }
      }

      const allowedDispositions = ["pending_service", "supplier_physical_pending", "supplier_credit_pending"];
      const disp = allowedDispositions.includes(String(stock_disposition || "").trim())
        ? String(stock_disposition).trim()
        : "pending_service";

      let resolvedSupId = supplier_id ? parseInt(supplier_id, 10) : (prodObj.supplier_id ? parseInt(prodObj.supplier_id, 10) : null);
      let resolvedSupName = null;
      if (resolvedSupId) {
        const supRows = await sql`SELECT COALESCE(trade_name, legal_name) as sup_name FROM suppliers WHERE id = ${resolvedSupId} LIMIT 1`;
        resolvedSupName = supRows[0]?.sup_name || null;
      }

      let supClaimMode = null;
      let supDispatchedAt = null;
      if (disp === "supplier_physical_pending") {
        if (!resolvedSupId) return res.status(400).json({ error: "Select a Supplier for direct supplier physical replacement." });
        supClaimMode = "physical_replacement";
        supDispatchedAt = new Date();
      } else if (disp === "supplier_credit_pending") {
        if (!resolvedSupId) return res.status(400).json({ error: "Select a Supplier for supplier credit note replacement." });
        supClaimMode = "credit_note";
        supDispatchedAt = new Date();
      }

      const repNo = await getNextFamilyWarrantyReplacementNumber(sql, compId);
      const itemTitle = prodObj.name || replaced_product_name || saleItemObj?.description || "Invoiced Product";
      const custAddr = [saleObj.village, saleObj.mandal].filter(Boolean).join(", ");
      const unitRate = parseFloat(saleItemObj?.rate || prodObj.selling_rate || 0) || 0;

      let createdServiceJob = null;
      let linkedJobId = null;
      if (disp === "pending_service" && auto_create_service_job !== false) {
        try {
          const jobNum = await getNextFamilyServiceJobNumber(sql, compId);
          const mechId = mechanic_id ? parseInt(mechanic_id, 10) : null;
          const jobComplaint = `Warranty Replacement #${repNo} (Orig Inv #${origInvNo}): ${fault_reason || "Defective unit returned by customer — inspect & restore to full condition before restocking"}`;
          const sjRes = await sql`
            INSERT INTO service_jobs (
              company_id, job_number, customer_id, product_id, sale_id, serial_number,
              service_type, warranty_eligible, complaint, mechanic_id, labor_charge,
              total_parts_cost, grand_total, paid_amount, pending_amount, payment_status,
              status, barcode_ref
            ) VALUES (
              ${compId}, ${jobNum}, ${saleObj.customer_id || null}, ${prodIdInt || null}, ${saleIdInt}, ${finalSerial || null},
              'replacement', true, ${jobComplaint}, ${mechId}, 0,
              0, 0, 0, 0, 'paid',
              'open', ${finalSerial || repNo}
            )
            RETURNING *
          `;
          createdServiceJob = sjRes[0] || null;
          linkedJobId = createdServiceJob?.id || null;
        } catch (sjErr) {
          console.warn("Auto-create replacement service job warning:", sjErr.message);
        }
      }

      // IMPORTANT: Never add replaced defective product into products.current_stock here.
      // Stock is only restored once serviced by mechanic in full condition OR physical supplier replacement is received.
      const inserted = await sql`
        INSERT INTO warranty_replacements (
          replacement_number, company_id, orig_sale_id, orig_sale_item_id, orig_invoice_number, orig_challan_number, orig_sale_date,
          customer_id, customer_name, customer_phone, customer_address, customer_gstin,
          replaced_product_id, replaced_product_name, replaced_sku, replaced_brand, replaced_model,
          replaced_serial_number, replaced_quantity, replaced_unit_rate, fault_reason,
          replacement_status, stock_disposition, service_job_id, mechanic_id,
          supplier_id, supplier_name, supplier_claim_mode, supplier_claim_ref, supplier_credit_amount, supplier_dispatched_at,
          created_by
        ) VALUES (
          ${repNo}, ${compId}, ${saleIdInt}, ${saleItemObj?.id || null}, ${origInvNo}, ${saleObj.challan_number || null}, ${saleObj.sale_date || null},
          ${saleObj.customer_id || null}, ${saleObj.customer_name || 'Counter Customer'}, ${saleObj.cell_phone || null}, ${custAddr || null}, ${saleObj.customer_gstin || null},
          ${prodIdInt || null}, ${itemTitle}, ${prodObj.sku || null}, ${prodObj.brand || null}, ${prodObj.model || null},
          ${finalSerial || null}, ${qtyInt}, ${unitRate}, ${fault_reason || 'Warranty defect replacement initiated'},
          'pending_billing', ${disp}, ${linkedJobId}, ${mechanic_id ? parseInt(mechanic_id, 10) : null},
          ${resolvedSupId || null}, ${resolvedSupName}, ${supClaimMode}, ${supplier_claim_ref || null}, ${parseFloat(supplier_credit_amount || 0) || 0}, ${supDispatchedAt},
          ${user.id}
        )
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "service", "sales", "inventory"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "services",
        category: "warranty_replacement_initiated",
        icon: "🔄",
        title: `Warranty Replacement #${repNo} Initiated`,
        message: `${qtyInt}x ${itemTitle}${finalSerial ? ` (S/N: ${finalSerial})` : ""} from Inv #${origInvNo}. Held out of stock (${disp.replace(/_/g, " ")}).`,
        targetRoute: "svc_replacement",
        referenceType: "warranty_replacements",
        referenceId: inserted[0]?.id
      });

      return res.status(200).json({
        success: true,
        replacement: inserted[0],
        service_job: createdServiceJob,
        message: `Warranty Replacement #${repNo} initiated! Defective item quarantined (NOT added to sellable stock yet).`
      });
    }

    else if (action === "warranty-replacement-update-disposition") {
      const { id, mode, supplier_id, supplier_claim_ref, supplier_credit_amount, mechanic_id, notes } = req.body || {};
      const wrId = parseInt(id, 10);
      if (!wrId) return res.status(400).json({ error: "Replacement ID required" });

      const existingRows = await sql`SELECT * FROM warranty_replacements WHERE id = ${wrId} LIMIT 1`;
      if (existingRows.length === 0) return res.status(404).json({ error: "Warranty replacement record not found" });
      const wr = existingRows[0];
      if (!isSuper && !(await canAccessCompany(sql, user, wr.company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot update warranty replacement from another company." });
      }

      if (["serviced_restocked", "supplier_physical_received", "supplier_credit_settled"].includes(wr.stock_disposition)) {
        return res.status(400).json({ error: `Stock disposition is already finalized (${wr.stock_disposition}).` });
      }

      if (mode === "supplier_physical" || mode === "supplier_credit") {
        const supId = parseInt(supplier_id, 10);
        if (!supId) return res.status(400).json({ error: "Supplier selection is required for direct supplier replacement." });
        const supRows = await sql`SELECT COALESCE(trade_name, legal_name) as sup_name FROM suppliers WHERE id = ${supId} LIMIT 1`;
        const supName = supRows[0]?.sup_name || "Supplier";
        const nextDisp = mode === "supplier_physical" ? "supplier_physical_pending" : "supplier_credit_pending";
        const claimMode = mode === "supplier_physical" ? "physical_replacement" : "credit_note";
        const creditAmt = mode === "supplier_credit" ? (parseFloat(supplier_credit_amount || 0) || 0) : 0;

        const updated = await sql`
          UPDATE warranty_replacements SET
            stock_disposition = ${nextDisp},
            supplier_id = ${supId},
            supplier_name = ${supName},
            supplier_claim_mode = ${claimMode},
            supplier_claim_ref = ${supplier_claim_ref || wr.supplier_claim_ref || null},
            supplier_credit_amount = ${creditAmt},
            supplier_dispatched_at = COALESCE(supplier_dispatched_at, NOW()),
            mechanic_service_notes = COALESCE(${notes || null}, mechanic_service_notes)
          WHERE id = ${wrId}
          RETURNING *
        `;
        return res.status(200).json({
          success: true,
          replacement: updated[0],
          message: mode === "supplier_physical"
            ? `Direct supplier physical replacement initiated with ${supName}. Stock stays quarantined until replacement unit arrives.`
            : `Direct supplier credit note claim raised with ${supName}.`
        });
      } else if (mode === "pending_service") {
        const mechId = mechanic_id ? parseInt(mechanic_id, 10) : wr.mechanic_id;
        const updated = await sql`
          UPDATE warranty_replacements SET
            stock_disposition = 'pending_service',
            mechanic_id = ${mechId || null},
            mechanic_service_notes = COALESCE(${notes || null}, mechanic_service_notes)
          WHERE id = ${wrId}
          RETURNING *
        `;
        return res.status(200).json({
          success: true,
          replacement: updated[0],
          message: "Defective unit assigned to mechanic inspection / service queue."
        });
      } else {
        return res.status(400).json({ error: "Invalid disposition mode" });
      }
    }

    else if (action === "warranty-replacement-resolve-stock") {
      const { id, resolution, condition_verified, mechanic_id, mechanic_service_notes, supplier_claim_ref, supplier_credit_amount } = req.body || {};
      const wrId = parseInt(id, 10);
      if (!wrId) return res.status(400).json({ error: "Replacement ID required" });

      const existingRows = await sql`SELECT * FROM warranty_replacements WHERE id = ${wrId} LIMIT 1`;
      if (existingRows.length === 0) return res.status(404).json({ error: "Warranty replacement record not found" });
      const wr = existingRows[0];
      if (!isSuper && !(await canAccessCompany(sql, user, wr.company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot update warranty replacement from another company." });
      }

      if (["serviced_restocked", "supplier_physical_received", "supplier_credit_settled"].includes(wr.stock_disposition)) {
        return res.status(400).json({ error: `Stock disposition already completed (${wr.stock_disposition}). Cannot restock twice.` });
      }

      const qty = Math.max(1, parseInt(wr.replaced_quantity || 1, 10) || 1);
      const prodId = wr.replaced_product_id ? parseInt(wr.replaced_product_id, 10) : null;

      if (resolution === "mechanic_serviced_restock") {
        if (condition_verified !== true) {
          return res.status(400).json({ error: "Mechanic must verify full working condition before adding product back to inventory stock." });
        }
        const mechId = mechanic_id ? parseInt(mechanic_id, 10) : wr.mechanic_id;
        let mechName = "Mechanic";
        if (mechId) {
          const mRows = await sql`SELECT name FROM mechanics WHERE id = ${mechId} LIMIT 1`;
          if (mRows[0]?.name) mechName = mRows[0].name;
        }
        const svcNotes = mechanic_service_notes || "Serviced by mechanic and verified in full working condition.";

        if (prodId) {
          await sql`UPDATE products SET current_stock = current_stock + ${qty} WHERE id = ${prodId}`;
          try {
            await sql`
              INSERT INTO inventory_transactions (company_id, product_id, transaction_type, quantity, reference_type, reference_id, performed_by, notes)
              VALUES (${wr.company_id}, ${prodId}, 'in', ${qty}, 'warranty_replacement_service', ${wrId}, ${user.id}, ${`Warranty Replacement #${wr.replacement_number} serviced by ${mechName} (Full Condition): ${svcNotes}`})
            `;
          } catch (_) {}
        }

        if (wr.service_job_id) {
          try {
            await sql`
              UPDATE service_jobs SET
                mechanic_id = COALESCE(${mechId || null}, mechanic_id),
                diagnosis = ${svcNotes},
                status = 'repaired',
                closed_at = NOW()
              WHERE id = ${wr.service_job_id}
            `;
          } catch (_) {}
        }

        const updated = await sql`
          UPDATE warranty_replacements SET
            stock_disposition = 'serviced_restocked',
            mechanic_id = COALESCE(${mechId || null}, mechanic_id),
            mechanic_service_notes = ${svcNotes},
            serviced_restocked_at = NOW(),
            restocked_qty = ${prodId ? qty : 0}
          WHERE id = ${wrId}
          RETURNING *
        `;
        return res.status(200).json({
          success: true,
          replacement: updated[0],
          message: prodId
            ? `Verified serviced in full condition by ${mechName}! +${qty} unit(s) added back to inventory stock.`
            : `Verified serviced in full condition by ${mechName}!`
        });
      } else if (resolution === "supplier_physical_received") {
        if (prodId) {
          await sql`UPDATE products SET current_stock = current_stock + ${qty} WHERE id = ${prodId}`;
          try {
            await sql`
              INSERT INTO inventory_transactions (company_id, product_id, transaction_type, quantity, reference_type, reference_id, performed_by, notes)
              VALUES (${wr.company_id}, ${prodId}, 'in', ${qty}, 'warranty_replacement_supplier', ${wrId}, ${user.id}, ${`Physical replacement unit received from ${wr.supplier_name || 'Supplier'} for #${wr.replacement_number}${supplier_claim_ref ? ' (Ref: ' + supplier_claim_ref + ')' : ''}`})
            `;
          } catch (_) {}
        }

        const updated = await sql`
          UPDATE warranty_replacements SET
            stock_disposition = 'supplier_physical_received',
            supplier_claim_mode = 'physical_replacement',
            supplier_claim_ref = COALESCE(${supplier_claim_ref || null}, supplier_claim_ref),
            supplier_resolved_at = NOW(),
            restocked_qty = ${prodId ? qty : 0}
          WHERE id = ${wrId}
          RETURNING *
        `;
        return res.status(200).json({
          success: true,
          replacement: updated[0],
          message: prodId
            ? `Supplier replacement unit received from ${wr.supplier_name || 'Supplier'} and +${qty} unit(s) added to inventory!`
            : `Supplier physical replacement received!`
        });
      } else if (resolution === "supplier_credit_settled") {
        const creditAmt = parseFloat(supplier_credit_amount !== undefined ? supplier_credit_amount : wr.supplier_credit_amount || 0) || 0;
        if (wr.supplier_id && creditAmt > 0) {
          try {
            await sql`
              INSERT INTO entity_ledger (
                company_id, entity_type, entity_id, post_date, document_no, entry_type,
                narration, debit, credit, payment_mode, reference_id, created_by
              ) VALUES (
                ${wr.company_id}, 'supplier', ${wr.supplier_id}, CURRENT_DATE, ${supplier_claim_ref || wr.supplier_claim_ref || wr.replacement_number}, 'warranty_credit',
                ${`Warranty Replacement Credit Note for #${wr.replacement_number} (${wr.replaced_product_name || 'Item'})`}, 0, ${creditAmt}, 'credit_note', ${wrId}, ${user.id}
              )
            `;
          } catch (_) {}
        }

        const updated = await sql`
          UPDATE warranty_replacements SET
            stock_disposition = 'supplier_credit_settled',
            supplier_claim_mode = 'credit_note',
            supplier_claim_ref = COALESCE(${supplier_claim_ref || null}, supplier_claim_ref),
            supplier_credit_amount = ${creditAmt},
            supplier_resolved_at = NOW(),
            restocked_qty = 0
          WHERE id = ${wrId}
          RETURNING *
        `;
        return res.status(200).json({
          success: true,
          replacement: updated[0],
          message: `Supplier credit note settled (₹${creditAmt.toFixed(2)}). Replaced item NOT added to sellable inventory.`
        });
      } else {
        return res.status(400).json({ error: "Invalid stock resolution type" });
      }
    }

    else {
      return res.status(404).json({ error: `Action '${action}' not recognized` });
    }

  } catch (error) {
    console.error(`api/services error [${action}]:`, error);
    return res.status(500).json(safeErrorPayload("Server error", error));
  }
});
