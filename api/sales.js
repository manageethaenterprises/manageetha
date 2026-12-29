async function resolveCompanyPaymentTerms(sql, compId, modeCandidate, explicitTerms, displayModeLabel, warrantyLine) {
  const cleanWarrantyLine = (warrantyLine && String(warrantyLine).trim()) ? String(warrantyLine).trim() : '';
  if (explicitTerms !== undefined && explicitTerms !== null && String(explicitTerms).trim() !== '') {
    let txt = String(explicitTerms).trim();
    if (cleanWarrantyLine && !/warranty replacement\s*:\s*(replaced|unit replaced)/i.test(txt)) {
      txt = `${txt}\n${cleanWarrantyLine}`;
    }
    return txt;
  }
  const cleanMode = String(modeCandidate || 'cash').toLowerCase().trim();
  let resolved = '';
  try {
    const termsRows = await sql`
      SELECT payment_mode, terms_text FROM company_payment_terms
      WHERE company_id = ${parseInt(compId)} AND payment_mode IN (${cleanMode}, 'all')
    `;
    const exactRow = termsRows.find(r => r.payment_mode === cleanMode && r.terms_text && r.terms_text.trim());
    const allRow = termsRows.find(r => r.payment_mode === 'all' && r.terms_text && r.terms_text.trim());
    if (exactRow) resolved = exactRow.terms_text.trim();
    else if (allRow) resolved = allRow.terms_text.trim();

    if (!resolved) {
      const parentRows = await sql`SELECT parent_company_id FROM companies WHERE id = ${parseInt(compId)}`;
      const parentId = parentRows[0]?.parent_company_id;
      if (parentId) {
        const pTerms = await sql`
          SELECT payment_mode, terms_text FROM company_payment_terms
          WHERE company_id = ${parseInt(parentId)} AND payment_mode IN (${cleanMode}, 'all')
        `;
        const pExact = pTerms.find(r => r.payment_mode === cleanMode && r.terms_text && r.terms_text.trim());
        const pAll = pTerms.find(r => r.payment_mode === 'all' && r.terms_text && r.terms_text.trim());
        if (pExact) resolved = pExact.terms_text.trim();
        else if (pAll) resolved = pAll.terms_text.trim();
      }
    }
  } catch (_) {}

  if (!resolved) {
    const label = String(displayModeLabel || cleanMode || 'cash').toUpperCase();
    resolved = `1. All goods supplied in good working condition.\n2. Payment terms as agreed upon under ${label}.\n3. Warranty as per manufacturer norms.`;
  }
  if (cleanWarrantyLine && !/warranty replacement\s*:\s*(replaced|unit replaced)/i.test(resolved)) {
    resolved = `${resolved}\n${cleanWarrantyLine}`;
  }
  return resolved;
}

/**
 * Attach itemized product/SKU/serial summaries to sales/orders/invoice rows in one query.
 */
async function attachSaleItemsSummary(sql, rows, idField = 'id') {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const saleIds = [...new Set(
    rows.map(r => parseInt(r[idField], 10)).filter(id => !isNaN(id) && id > 0)
  )];
  const itemsMap = {};
  const returnsMap = new Map();
  if (saleIds.length > 0) {
    const [items, retRows] = await Promise.all([
      sql`
        SELECT si.sale_id, si.product_id, si.quantity, si.rate, si.taxable_value, si.total,
               si.serial_number, si.description, si.hsn_code,
               p.name as product_name, p.sku, p.barcode, p.brand, p.model
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ANY(${saleIds})
        ORDER BY si.id ASC
      `,
      sql`
        SELECT sale_id, COUNT(id)::int as return_count, COALESCE(SUM(refund_amount), 0)::numeric as total_refunded
        FROM sales_returns
        WHERE sale_id = ANY(${saleIds})
        GROUP BY sale_id
      `.catch(() => [])
    ]);

    items.forEach(it => {
      const cleanSku = it.sku && String(it.sku).trim() ? String(it.sku).trim() : (it.product_id ? `SKU-${it.product_id}` : '');
      it.display_sku = cleanSku;
      if (!itemsMap[it.sale_id]) itemsMap[it.sale_id] = [];
      itemsMap[it.sale_id].push(it);
    });
    (retRows || []).forEach(rr => {
      returnsMap.set(parseInt(rr.sale_id, 10), rr);
    });
  }
  rows.forEach(r => {
    const sid = parseInt(r[idField], 10);
    const sItems = (!isNaN(sid) && itemsMap[sid]) ? itemsMap[sid] : [];
    r.items_summary = sItems;
    const retInfo = !isNaN(sid) ? returnsMap.get(sid) : null;
    if (r.return_count === undefined) r.return_count = retInfo?.return_count || 0;
    if (r.total_refunded === undefined) r.total_refunded = retInfo?.total_refunded || 0;
    if (r.max_item_rate === undefined) {
      let maxRate = 0;
      for (const it of sItems) {
        const cand = Math.max(Number(it.rate || 0), Number(it.taxable_value || 0), Number(it.total || 0));
        if (cand > maxRate) maxRate = cand;
      }
      r.max_item_rate = maxRate || Number(r.grand_total || 0);
    }
  });
  return rows;
}

/**
 * Compute unique per-product_id (SKU) quantities remaining to restore for a sale,
 * subtracting any quantities already returned via sales_returns or already restored
 * by a prior invoice cancellation transaction so stock is never duplicated or missed.
 */
async function computePendingRestoreItemsForSale(sql, saleId, invId = null, fallbackCompId = null) {
  if (!saleId) {
    return { itemsToRestore: [], nonInventoryItems: [] };
  }
  const [rawItems, priorReturns, priorCancelTxs] = await Promise.all([
    sql`
      SELECT si.id as sale_item_id, si.product_id, si.quantity, si.description, si.serial_number,
             p.id as prod_exists_id, p.sku, p.name as product_name, p.company_id as prod_company_id,
             COALESCE(p.current_stock, 0)::int as current_stock
      FROM sale_items si
      LEFT JOIN products p ON si.product_id = p.id
      WHERE si.sale_id = ${saleId}
      ORDER BY si.id ASC
    `,
    sql`
      SELECT product_id, COALESCE(SUM(quantity_returned), 0)::int as returned_qty
      FROM sales_returns
      WHERE sale_id = ${saleId} AND product_id IS NOT NULL
      GROUP BY product_id
    `.catch(() => []),
    invId
      ? sql`
          SELECT product_id, COALESCE(SUM(quantity), 0)::int as restored_qty
          FROM inventory_transactions
          WHERE reference_type = 'invoice_cancel' AND reference_id = ${invId} AND product_id IS NOT NULL
          GROUP BY product_id
        `.catch(() => [])
      : Promise.resolve([])
  ]);

  const returnedMap = new Map((priorReturns || []).map(r => [parseInt(r.product_id, 10), parseInt(r.returned_qty, 10) || 0]));
  const txRestoredMap = new Map((priorCancelTxs || []).map(r => [parseInt(r.product_id, 10), parseInt(r.restored_qty, 10) || 0]));

  const skuMap = new Map();
  const nonInventoryItems = [];

  for (const it of rawItems) {
    const pid = toSafeInt(it.product_id);
    const qty = Math.max(0, parseInt(it.quantity, 10) || 0);
    if (!pid || !it.prod_exists_id || qty <= 0) {
      nonInventoryItems.push({
        sale_item_id: it.sale_item_id,
        product_id: pid || null,
        description: it.description || it.product_name || "Custom / Non-Inventory Item",
        quantity: qty,
        reason: !pid ? "Custom non-inventory item (stock not deducted at billing)" : (!it.prod_exists_id ? "Product record no longer exists" : "Zero quantity")
      });
      continue;
    }
    if (!skuMap.has(pid)) {
      skuMap.set(pid, {
        product_id: pid,
        sku: (it.sku && String(it.sku).trim()) ? String(it.sku).trim() : `SKU-${pid}`,
        name: it.product_name || it.description || `Product #${pid}`,
        prod_company_id: toSafeInt(it.prod_company_id) || fallbackCompId || null,
        prev_stock: parseInt(it.current_stock, 10) || 0,
        sold_qty: 0,
        serials: []
      });
    }
    const entry = skuMap.get(pid);
    entry.sold_qty += qty;
    const sn = it.serial_number ? String(it.serial_number).trim() : "";
    if (sn && !entry.serials.includes(sn)) entry.serials.push(sn);
  }

  const itemsToRestore = [];
  for (const [pid, entry] of skuMap.entries()) {
    const alreadyReturnedQty = returnedMap.get(pid) || 0;
    const alreadyTxRestoredQty = txRestoredMap.get(pid) || 0;
    const netRestoreQty = Math.max(0, entry.sold_qty - alreadyReturnedQty - alreadyTxRestoredQty);
    itemsToRestore.push({
      ...entry,
      already_returned_qty: alreadyReturnedQty,
      already_tx_restored_qty: alreadyTxRestoredQty,
      restored_qty: netRestoreQty
    });
  }

  return { itemsToRestore, nonInventoryItems };
}

async function recordSalePaymentSafely(sql, payRow) {
  const {
    compId, saleId, invDateVal, paymentMode, bankSubType,
    transRef, chequeDdNo, chequeDdDate, receivingBank, bankAccountId,
    amount, cashierId, notes, rcptNo, denomObj
  } = payRow;

  const dJson = (denomObj && typeof denomObj === 'object') ? JSON.stringify(denomObj) : '{}';
  const bAcctId = (bankAccountId && !isNaN(parseInt(bankAccountId))) ? parseInt(bankAccountId) : null;

  try {
    // 1. Try insert with ::jsonb
    const res = await sql`
      INSERT INTO sale_payments (
        company_id, sale_id, payment_date, payment_mode, bank_sub_type,
        transaction_ref, cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id,
        amount, cashier_id, notes, receipt_number, denominations
      ) VALUES (
        ${compId}, ${saleId}, ${invDateVal}, ${paymentMode || 'cash'},
        ${bankSubType || null}, ${transRef || null}, ${chequeDdNo || null},
        ${chequeDdDate || null}, ${receivingBank || null}, ${bAcctId},
        ${amount}, ${cashierId},
        ${notes},
        ${rcptNo},
        ${dJson}::jsonb
      )
      RETURNING *
    `;
    return res[0] || null;
  } catch (errJsonb) {
    try {
      // 2. Try insert with plain text (if column is TEXT)
      const res = await sql`
        INSERT INTO sale_payments (
          company_id, sale_id, payment_date, payment_mode, bank_sub_type,
          transaction_ref, cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id,
          amount, cashier_id, notes, receipt_number, denominations
        ) VALUES (
          ${compId}, ${saleId}, ${invDateVal}, ${paymentMode || 'cash'},
          ${bankSubType || null}, ${transRef || null}, ${chequeDdNo || null},
          ${chequeDdDate || null}, ${receivingBank || null}, ${bAcctId},
          ${amount}, ${cashierId},
          ${notes},
          ${rcptNo},
          ${dJson}
        )
        RETURNING *
      `;
      return res[0] || null;
    } catch (errCol) {
      try {
        // 3. Fallback: Column does not exist on sale_payments, insert WITHOUT denominations so payment is NEVER lost!
        const res = await sql`
          INSERT INTO sale_payments (
            company_id, sale_id, payment_date, payment_mode, bank_sub_type,
            transaction_ref, cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id,
            amount, cashier_id, notes, receipt_number
          ) VALUES (
            ${compId}, ${saleId}, ${invDateVal}, ${paymentMode || 'cash'},
            ${bankSubType || null}, ${transRef || null}, ${chequeDdNo || null},
            ${chequeDdDate || null}, ${receivingBank || null}, ${bAcctId},
            ${amount}, ${cashierId},
            ${notes},
            ${rcptNo}
          )
          RETURNING *
        `;
        try {
          await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS denominations JSONB DEFAULT '{}'::jsonb;`;
          await sql`UPDATE sale_payments SET denominations = ${dJson}::jsonb WHERE receipt_number = ${rcptNo}`;
        } catch (_) {}
        return res[0] || null;
      } catch (errCol2) {
        // 4. Absolute fallback: Insert without bank_account_id if column missing
        const res = await sql`
          INSERT INTO sale_payments (
            company_id, sale_id, payment_date, payment_mode, bank_sub_type,
            transaction_ref, cheque_dd_no, cheque_dd_date, receiving_bank,
            amount, cashier_id, notes, receipt_number
          ) VALUES (
            ${compId}, ${saleId}, ${invDateVal}, ${paymentMode || 'cash'},
            ${bankSubType || null}, ${transRef || null}, ${chequeDdNo || null},
            ${chequeDdDate || null}, ${receivingBank || null},
            ${amount}, ${cashierId},
            ${notes},
            ${rcptNo}
          )
          RETURNING *
        `;
        return res[0] || null;
      }
    }
  }
}

const { getSQL, requestMetricsStorage } = require("../shared/db");
const {
  ensureInvoiceSeriesSchema,
  ensureInvoiceCancelColumns,
  normalizePartyType,
  normalizeBillingType,
  makeSeriesKey,
  loadCompanyInvoiceRules,
  resolveInvoiceSeriesRule,
  formatDdmmyy,
  getCompanyBrandKey,
  getCompanyFamilyInfo,
  getNextFamilyInvoiceNumber,
  resequenceInvoices,
  getNextFamilyDcNumber,
  getNextFamilyReceiptNumber,
  resequenceReceipts,
  getNextFamilyCustomInvoiceNumber,
  getNextFamilyReturnNumber
} = require("../shared/companyFamily");
const {
  parsePaginationParams,
  buildPaginationMeta,
  normalizeSearchQuery,
  buildSafeIlikePattern
} = require("../shared/pagination");
const { toSafeInt, toSafeDateStr, isSuperadminUser, hasAnyRole, canAccessCompany, safeErrorPayload } = require("../shared/sqlSafety");
const jwt = require("jsonwebtoken");
const { withRequestMonitor } = require("../shared/securityMonitor");
const { safeEmitNotification, checkAndEmitStockAlerts } = require("../shared/notificationCenter");
const { MODULE_AUDIT_TABLES, ensureAuditColumnsForTables, hydrateActorUsernames, formatActorDisplayName } = require("../shared/auditTrail");
const { computeFieldChanges, recordSalesDocumentModification } = require("../shared/modificationAlert");

let salesBootSchemaDone = false;
let invoiceExtraColsEnsured = false;

async function ensureInvoiceDispatchColumns(sql) {
  if (invoiceExtraColsEnsured) return;
  try {
    await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS motor_vehicle_no VARCHAR(50);`;
    await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS dispatched_through VARCHAR(255);`;
    await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS destination VARCHAR(255);`;
    await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS delivery_note VARCHAR(255);`;
    await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS delivery_note_date DATE;`;
    await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS transporter_name VARCHAR(255);`;
    await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS transporter_vehicle_no VARCHAR(100);`;
    await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS dc_grand_total NUMERIC(15,2);`;
    invoiceExtraColsEnsured = true;
  } catch (_) {}
}

function syncDispatchFieldsOnRow(row) {
  if (!row || typeof row !== "object") return row;
  const pick = (...vals) => {
    for (const v of vals) {
      const s = v !== null && v !== undefined ? String(v).trim() : "";
      if (s && s.toLowerCase() !== "null") return s;
    }
    return "";
  };
  const veh = pick(row.inv_motor_vehicle_no, row.motor_vehicle_no, row.s_transporter_vehicle_no, row.transporter_vehicle_no);
  const disp = pick(row.inv_dispatched_through, row.dispatched_through, row.s_transporter_name, row.transporter_name);
  const fallbackLoc = [pick(row.village), pick(row.mandal)].filter(Boolean).join(", ");
  const dest = pick(row.inv_destination, row.destination, fallbackLoc);
  const dcNo = pick(row.challan_number);
  const delivNote = pick(row.inv_delivery_note, row.delivery_note, dcNo ? `DC #${dcNo}` : "");
  const delivDate = row.inv_delivery_note_date || row.delivery_note_date || row.sale_date || null;

  row.motor_vehicle_no = veh;
  row.transporter_vehicle_no = pick(row.transporter_vehicle_no, row.s_transporter_vehicle_no, veh);
  row.dispatched_through = disp;
  row.transporter_name = pick(row.transporter_name, row.s_transporter_name, disp);
  row.destination = dest;
  row.delivery_note = delivNote;
  row.delivery_note_date = delivDate;

  delete row.inv_motor_vehicle_no;
  delete row.inv_dispatched_through;
  delete row.inv_destination;
  delete row.inv_delivery_note;
  delete row.inv_delivery_note_date;
  delete row.s_transporter_vehicle_no;
  delete row.s_transporter_name;
  return row;
}

async function canUserEditCompanyRecord(sql, user, recordCompId) {
  if (!user || !user.id) return false;
  if (isSuperadminUser(user)) return true;
  const targetId = parseInt(recordCompId, 10);
  const userCompId = parseInt(user.company_id, 10);
  if (!targetId || !userCompId) return false;
  if (targetId === userCompId) return true;
  return await canAccessCompany(sql, user, targetId, { allowFamily: true });
}

const { verifySessionToken } = require("../shared/authSession");

module.exports = withRequestMonitor("sales", async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  const user = await verifySessionToken(req, sql);
  if (!user) return res.status(401).json({ error: "Unauthorized. Please login." });
  if (!salesBootSchemaDone) {
    try {
      await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(50);`;
      await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS denominations JSONB DEFAULT '{}'::jsonb;`;
      await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS denominations JSONB DEFAULT '{}'::jsonb;`;
    } catch (e) {
      try {
        await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS denominations TEXT DEFAULT '{}';`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS denominations TEXT DEFAULT '{}';`;
      } catch (_) {}
    }
    await ensureAuditColumnsForTables(sql, "sales", MODULE_AUDIT_TABLES.sales);
    await ensureInvoiceCancelColumns(sql);
    salesBootSchemaDone = true;
  }

  const action = req.query.action || req.body?.action || "list";

  try {
    const isSuper = isSuperadminUser(user);
    const rawComp = req.query.company_id || req.body?.company_id || (isSuper ? "all" : user.company_id);
    if (!isSuper && rawComp && rawComp !== "all" && !(await canAccessCompany(sql, user, rawComp, { allowFamily: true }))) {
      return res.status(403).json({ error: "Access denied. Cannot access another company's sales records." });
    }
    const compQuery = isSuper ? rawComp : (rawComp && rawComp !== "all" ? String(toSafeInt(rawComp, toSafeInt(user.company_id, 1))) : (user.company_id || 1));
    const isAll = isSuper && (!compQuery || compQuery === "all" || isNaN(parseInt(compQuery)));

    // ═══════════════ FINANCERS LIST ═══════════════
    if (action === "financers-list") {
      const compId = isAll ? 1 : parseInt(compQuery);
      const finRows = await sql`
        SELECT * FROM financers WHERE (company_id = ${compId} OR company_id IS NULL) AND is_active = true ORDER BY name ASC
      `;
      return res.status(200).json({ success: true, financers: finRows });
    }

    // ═══════════════ LIVE PREVIEW NEXT INVOICE NUMBER BY PARTY & BILLING TYPE ═══════════════
    else if (action === "preview-next-invoice-number") {
      const cId = isSuper
        ? (parseInt(req.query.company_id || req.body?.company_id || user.company_id || 1, 10) || 1)
        : (parseInt(user.company_id || 1, 10) || 1);
      const pType = normalizePartyType(req.query.party_type || req.body?.party_type || 'customer');
      const bType = normalizeBillingType(req.query.billing_type || req.body?.billing_type || req.query.supply_type || 'Direct Sale');
      const dateVal = req.query.date || req.body?.date || new Date().toISOString().split('T')[0];
      const isCustom = Boolean(req.query.is_custom === 'true' || req.body?.is_custom);
      const customType = req.query.custom_type || req.body?.custom_type || null;
      const forcedSeriesKey = req.query.series_key || req.body?.series_key || null;

      await ensureInvoiceSeriesSchema(sql);
      const [seqRes, loadedRules] = await Promise.all([
        getNextFamilyInvoiceNumber(sql, cId, dateVal, {
          partyType: pType,
          billingType: bType,
          isCustom,
          customType,
          forcedSeriesKey
        }),
        loadCompanyInvoiceRules(sql, cId)
      ]);

      return res.status(200).json({
        success: true,
        preview_invoice_no: seqRes.invNo,
        next_seq: seqRes.nextSeq,
        series_key: seqRes.seriesKey || 'all::all',
        matched_rule: seqRes.matchedRule ? {
          series_key: seqRes.matchedRule.series_key,
          party_type: seqRes.matchedRule.party_type,
          billing_type: seqRes.matchedRule.billing_type,
          series_name: seqRes.matchedRule.series_name || '',
          match_scope: seqRes.matchedRule.match_scope || 'company_default',
          match_scope_label: seqRes.matchedRule.match_scope_label || 'Company Default Series',
          invoice_prefix: seqRes.matchedRule.invoice_prefix || '',
          invoice_from_date: seqRes.matchedRule.invoice_from_date || null
        } : null,
        available_series: (loadedRules.rules || []).map(r => ({
          series_key: r.series_key,
          party_type: r.party_type,
          billing_type: r.billing_type,
          series_name: r.series_name || '',
          invoice_prefix: r.invoice_prefix || ''
        }))
      });
    }

    // ═══════════════ UPDATE INCENTIVE ═══════════════
    else if (action === "update-incentive") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "accountant", "hr", "hr_manager", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Managers/Accountants/Superadmin can update incentive amounts." });
      }
      const { sale_id, lead_incentive_amount } = req.body;
      if (!sale_id) return res.status(400).json({ error: "Sale ID required" });
      const saleRows = await sql`SELECT id, company_id FROM sales WHERE id = ${parseInt(sale_id)} LIMIT 1`;
      if (saleRows.length === 0) return res.status(404).json({ error: "Sale not found" });
      if (!(await canUserEditCompanyRecord(sql, user, saleRows[0].company_id))) {
        return res.status(403).json({ error: "Access denied for another company's sale incentive." });
      }
      await sql`
        UPDATE sales SET lead_incentive_amount = ${parseFloat(lead_incentive_amount || 0)} WHERE id = ${parseInt(sale_id)} RETURNING id
      `;
      return res.status(200).json({ success: true, message: "Lead generator incentive updated successfully!" });
    }

    // ═══════════════ INCENTIVES SUMMARY & RELEASE ═══════════════
    else if (action === "incentives-summary") {
      const monthFilter = req.query.month;
      const hasMonth = Boolean(monthFilter && monthFilter !== "all");
      const pg = parsePaginationParams(req, 10);
      const cId = isAll ? null : parseInt(compQuery, 10);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total FROM (
            SELECT 1
            FROM sales s
            WHERE s.lead_generated_by IS NOT NULL AND TRIM(s.lead_generated_by) != ''
              AND (${isAll} OR s.company_id = ${cId})
              AND (${!hasMonth} OR TO_CHAR(COALESCE(s.sale_date, s.created_at), 'YYYY-MM') = ${monthFilter})
            GROUP BY s.lead_generated_by, s.company_id
          ) sub
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT 
          s.lead_generated_by,
          s.company_id,
          comp.name as company_name,
          COUNT(s.id)::int as total_sales_count,
          COALESCE(SUM(s.lead_incentive_amount), 0)::numeric as total_incentive_amount,
          COALESCE(SUM(CASE WHEN s.incentive_released = true THEN s.lead_incentive_amount ELSE 0 END), 0)::numeric as released_incentive_amount,
          COALESCE(SUM(CASE WHEN s.incentive_released = false OR s.incentive_released IS NULL THEN s.lead_incentive_amount ELSE 0 END), 0)::numeric as pending_incentive_amount,
          MAX(COALESCE(s.modified_at, s.created_at)) as modified_at,
          (ARRAY_AGG(
            COALESCE(
              NULLIF(CASE WHEN s.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(s.modified_by_name) END, ''),
              u_mod.username
            ) ORDER BY COALESCE(s.modified_at, s.created_at) DESC NULLS LAST
          ))[1] as modified_by_name
        FROM sales s
        LEFT JOIN companies comp ON s.company_id = comp.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, s.created_by)
        WHERE s.lead_generated_by IS NOT NULL AND TRIM(s.lead_generated_by) != ''
          AND (${isAll} OR s.company_id = ${cId})
          AND (${!hasMonth} OR TO_CHAR(COALESCE(s.sale_date, s.created_at), 'YYYY-MM') = ${monthFilter})
        GROUP BY s.lead_generated_by, s.company_id, comp.name
        ORDER BY s.lead_generated_by ASC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        summary: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "get-lead-sales") {
      const { lead_name, month: monthFilter } = req.query;
      if (!lead_name) return res.status(400).json({ error: "Lead generator name required" });

      const pg = parsePaginationParams(req, 10);
      const hasMonth = Boolean(monthFilter && monthFilter !== "all");
      const cId = isAll ? null : parseInt(compQuery, 10);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM sales s
          WHERE LOWER(TRIM(s.lead_generated_by)) = LOWER(TRIM(${lead_name}))
            AND (${isAll} OR s.company_id = ${cId})
            AND (${!hasMonth} OR TO_CHAR(COALESCE(s.sale_date, s.created_at), 'YYYY-MM') = ${monthFilter})
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT s.*, comp.name as company_name, cust.name as customer_name, cust.village, cust.mandal
        FROM sales s
        LEFT JOIN companies comp ON s.company_id = comp.id
        LEFT JOIN customers cust ON s.customer_id = cust.id
        WHERE LOWER(TRIM(s.lead_generated_by)) = LOWER(TRIM(${lead_name}))
          AND (${isAll} OR s.company_id = ${cId})
          AND (${!hasMonth} OR TO_CHAR(COALESCE(s.sale_date, s.created_at), 'YYYY-MM') = ${monthFilter})
        ORDER BY s.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const saleIds = rows.map(r => r.id);
      let items = [];
      if (saleIds.length > 0) {
        items = await sql`
          SELECT si.*, p.name as product_name, p.brand, p.model
          FROM sale_items si
          LEFT JOIN products p ON si.product_id = p.id
          WHERE si.sale_id = ANY(${saleIds})
        `;
      }

      return res.status(200).json({
        success: true,
        sales: rows,
        items,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "release-incentives") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "accountant", "hr", "hr_manager", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Managers/Accountants/Superadmin can release lead incentives." });
      }
      const { sale_ids, updates, lead_name } = req.body;
      const salesToSync = [];
      const userComp = toSafeInt(user.company_id, 0);

      if (Array.isArray(updates) && updates.length > 0) {
        const validUpd = updates.filter(u => u && toSafeInt(u.id));
        if (validUpd.length > 0) {
          const uIds = validUpd.map(u => toSafeInt(u.id));
          const uAmts = validUpd.map(u => parseFloat(u.incentive_amount || 0));
          const updatedRows = await sql`
            UPDATE sales AS s SET
              lead_incentive_amount = v.amt,
              incentive_released = true,
              incentive_release_date = NOW(),
              incentive_released_by = ${user.id}
            FROM unnest(${uIds}::int[], ${uAmts}::numeric[]) AS v(id, amt)
            WHERE s.id = v.id AND (${isSuper} OR s.company_id = ${userComp})
            RETURNING s.id, s.company_id, s.lead_generated_by, s.challan_number, s.lead_incentive_amount
          `;
          salesToSync.push(...updatedRows);
        }
      } else if (Array.isArray(sale_ids) && sale_ids.length > 0) {
        const sIds = sale_ids.map(x => toSafeInt(x)).filter(Boolean);
        if (sIds.length > 0) {
          const updatedRows = await sql`
            UPDATE sales
            SET incentive_released = true,
                incentive_release_date = NOW(),
                incentive_released_by = ${user.id}
            WHERE id = ANY(${sIds}) AND (${isSuper} OR company_id = ${userComp})
            RETURNING id, company_id, lead_generated_by, challan_number, lead_incentive_amount
          `;
          salesToSync.push(...updatedRows);
        }
      }

      if (salesToSync.length > 0) {
        const rcpts = salesToSync.map(s => 'EXP-INC-' + s.id);
        const existingExps = await sql`SELECT id, receipt_number FROM expenses WHERE receipt_number = ANY(${rcpts})`;
        const expByRcpt = new Map(existingExps.map(e => [e.receipt_number, e.id]));

        const expOps = salesToSync.map(s => {
          const sId = s.id;
          const incAmt = parseFloat(s.lead_incentive_amount || 0);
          const compId = s.company_id || 1;
          const leadGen = lead_name || s.lead_generated_by || "Lead Generator";
          const dcNum = s.challan_number || sId;
          const expReceiptNum = 'EXP-INC-' + sId;
          const existingId = expByRcpt.get(expReceiptNum);

          if (incAmt > 0) {
            if (existingId) {
              return sql`
                UPDATE expenses
                SET amount = ${incAmt},
                    dealer_receiver = ${leadGen},
                    company_id = ${compId},
                    expense_date = NOW(),
                    description = ${'Lead Sales Incentive Release for ' + leadGen + ' (DC/Inv #' + dcNum + ')'}
                WHERE id = ${existingId}
              `;
            }
            return sql`
              INSERT INTO expenses (
                company_id, expense_date, category, dealer_receiver, amount, payment_mode,
                description, receipt_number, approval_status, created_by
              ) VALUES (
                ${compId}, NOW(), 'Lead Incentives', ${leadGen}, ${incAmt}, 'bank',
                ${'Lead Sales Incentive Release for ' + leadGen + ' (DC/Inv #' + dcNum + ')'},
                ${expReceiptNum}, 'approved', ${user.id}
              )
            `;
          }
          return existingId ? sql`DELETE FROM expenses WHERE id = ${existingId}` : Promise.resolve();
        });
        await Promise.all(expOps);
      }

      // Bulk sync any unsynced released incentives into expenses table
      try {
        await sql`
          INSERT INTO expenses (
            company_id, expense_date, category, dealer_receiver, amount, payment_mode,
            description, receipt_number, approval_status, created_by
          )
          SELECT 
            s.company_id, 
            COALESCE(s.incentive_release_date, s.created_at, CURRENT_DATE), 
            'Lead Incentives', 
            COALESCE(NULLIF(TRIM(s.lead_generated_by), ''), 'Lead Generator'), 
            s.lead_incentive_amount, 
            'bank', 
            'Lead Sales Incentive Release for ' || COALESCE(NULLIF(TRIM(s.lead_generated_by), ''), 'Lead Generator') || ' (DC/Inv #' || COALESCE(s.challan_number, s.id::text) || ')', 
            'EXP-INC-' || s.id, 
            'approved', 
            s.incentive_released_by
          FROM sales s
          WHERE s.incentive_released = true 
            AND s.lead_incentive_amount > 0
            AND NOT EXISTS (
              SELECT 1 FROM expenses e WHERE e.receipt_number = 'EXP-INC-' || s.id
            )
        `;
      } catch (err) {
        console.error("Incentive expense bulk sync error:", err.message);
      }

      await safeEmitNotification(sql, {
        companyId: null,
        roles: ["storeadmin", "hr", "sales", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "hr",
        category: "incentives_released",
        icon: "🎁",
        title: "Lead Sales Incentives Released",
        message: `Incentives released & posted to expenses by @${user.username}.`,
        targetRoute: "hr_incentives"
      });

      return res.status(200).json({ success: true, message: "Incentives released & added to company expenses successfully!" });
    }

    // ═══════════════ DELETE LEAD INCENTIVE (SUPERADMIN ONLY) ═══════════════
    else if (action === "delete-lead-incentive") {
      if (user.role !== "superadmin" && user.username !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can delete lead incentives." });
      }
      const { lead_name, company_id, month } = req.body;
      const leadNameStr = (lead_name || "").trim();
      if (!leadNameStr) return res.status(400).json({ error: "Lead generator name required" });

      const targetCompId = company_id || req.query.company_id || compQuery;
      const targetIsAll = !targetCompId || targetCompId === "all" || isNaN(parseInt(targetCompId));

      let targetSales;
      if (month && month !== "all") {
        if (targetIsAll) {
          targetSales = await sql`
            SELECT id FROM sales
            WHERE LOWER(TRIM(COALESCE(lead_generated_by, ''))) = LOWER(TRIM(${leadNameStr}))
              AND TO_CHAR(COALESCE(sale_date, created_at), 'YYYY-MM') = ${month}
          `;
        } else {
          const cId = parseInt(targetCompId);
          targetSales = await sql`
            SELECT id FROM sales
            WHERE (company_id = ${cId} OR company_id IS NULL)
              AND LOWER(TRIM(COALESCE(lead_generated_by, ''))) = LOWER(TRIM(${leadNameStr}))
              AND TO_CHAR(COALESCE(sale_date, created_at), 'YYYY-MM') = ${month}
          `;
        }
      } else {
        if (targetIsAll) {
          targetSales = await sql`
            SELECT id FROM sales
            WHERE LOWER(TRIM(COALESCE(lead_generated_by, ''))) = LOWER(TRIM(${leadNameStr}))
          `;
        } else {
          const cId = parseInt(targetCompId);
          targetSales = await sql`
            SELECT id FROM sales
            WHERE (company_id = ${cId} OR company_id IS NULL)
              AND LOWER(TRIM(COALESCE(lead_generated_by, ''))) = LOWER(TRIM(${leadNameStr}))
          `;
        }
      }

      const saleIds = targetSales.map(s => s.id);

      if (saleIds.length > 0) {
        await sql`
          UPDATE sales
          SET lead_generated_by = NULL,
              lead_incentive_amount = 0,
              incentive_released = false,
              incentive_release_date = NULL,
              incentive_released_by = NULL
          WHERE id = ANY(${saleIds})
        `;

        const expReceiptNums = saleIds.map(id => `EXP-INC-${id}`);
        await sql`
          DELETE FROM expenses
          WHERE receipt_number = ANY(${expReceiptNums})
        `;
      } else {
        if (targetIsAll) {
          await sql`
            UPDATE sales
            SET lead_generated_by = NULL,
                lead_incentive_amount = 0,
                incentive_released = false,
                incentive_release_date = NULL,
                incentive_released_by = NULL
            WHERE LOWER(TRIM(COALESCE(lead_generated_by, ''))) = LOWER(TRIM(${leadNameStr}))
          `;
        } else {
          const cId = parseInt(targetCompId);
          await sql`
            UPDATE sales
            SET lead_generated_by = NULL,
                lead_incentive_amount = 0,
                incentive_released = false,
                incentive_release_date = NULL,
                incentive_released_by = NULL
            WHERE (company_id = ${cId} OR company_id IS NULL)
              AND LOWER(TRIM(COALESCE(lead_generated_by, ''))) = LOWER(TRIM(${leadNameStr}))
          `;
        }
      }

      try {
        await sql`
          DELETE FROM expenses
          WHERE category = 'Lead Incentives'
            AND LOWER(TRIM(COALESCE(dealer_receiver, ''))) = LOWER(TRIM(${leadNameStr}))
        `;
      } catch (e) {}

      return res.status(200).json({ success: true, message: `Incentives for '${leadNameStr}' deleted & company expenses updated successfully!` });
    }

    // ═══════════════ SALES LIST ═══════════════
    else if (action === "list") {
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const rawCancelStatus = String(req.query.cancel_status || req.query.invoice_status || 'all').trim().toLowerCase();
      const cancelStatus = ['cancelled', 'active'].includes(rawCancelStatus) ? rawCancelStatus : 'all';
      const cId = isAll ? null : toSafeInt(compQuery);

      const rowsPromise = sql`
        SELECT s.*, cust.name as customer_name_ref, COALESCE(s.customer_name, cust.name, 'Counter Customer') as customer_name,
               COALESCE(s.cell_phone, cust.phone, '') as customer_phone,
               COALESCE(inv.cancelled, s.cancelled, false) as is_cancelled,
               COALESCE(NULLIF(TRIM(inv.cancel_reason), ''), NULLIF(TRIM(s.cancel_reason), ''), '') as cancel_reason,
               COALESCE(inv.cancelled_at, s.cancelled_at) as cancelled_at,
               COALESCE(NULLIF(TRIM(inv.cancelled_by_name), ''), NULLIF(TRIM(s.cancelled_by_name), ''), '') as cancelled_by_name,
               COALESCE(inv.inventory_restored, s.inventory_restored, false) as inventory_restored,
               inv.invoice_number as inv_invoice_number,
               c.name as company_name,
               c.gstin as company_gstin, c.hsn_code as company_hsn,
               c.address as company_address, c.city as company_city, c.state as company_state,
               c.pincode as company_pincode, c.state_code as company_state_code,
               c.phone as company_phone, c.email as company_email, c.website as company_website,
               c.bank_name, c.bank_account, c.bank_ifsc, c.bank_branch,
               u_mod.username as modified_by_username
        FROM sales s
        LEFT JOIN invoices inv ON inv.sale_id = s.id
        LEFT JOIN customers cust ON s.customer_id = cust.id
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, s.created_by)
        WHERE (${isAll} OR s.company_id = ${cId})
          AND (
            ${cancelStatus === 'all'}
            OR (${cancelStatus === 'cancelled'} AND (COALESCE(inv.cancelled, false) = true OR COALESCE(s.cancelled, false) = true OR LOWER(COALESCE(inv.status, '')) = 'cancelled' OR LOWER(COALESCE(s.status, '')) = 'cancelled'))
            OR (${cancelStatus === 'active'} AND COALESCE(inv.cancelled, false) = false AND COALESCE(s.cancelled, false) = false AND LOWER(COALESCE(inv.status, '')) != 'cancelled' AND LOWER(COALESCE(s.status, '')) != 'cancelled')
          )
          AND (
            ${searchPat === null}
            OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
            OR s.id::text ILIKE ${searchPat}
            OR COALESCE(s.customer_name, cust.name, '') ILIKE ${searchPat}
            OR COALESCE(s.cell_phone, cust.phone, '') ILIKE ${searchPat}
            OR COALESCE(s.village, '') ILIKE ${searchPat}
            OR COALESCE(s.mandal, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
            OR EXISTS (
              SELECT 1 FROM sale_items si
              LEFT JOIN products p ON si.product_id = p.id
              WHERE si.sale_id = s.id AND (
                COALESCE(p.sku, '') ILIKE ${searchPat}
                OR ('SKU-' || si.product_id::text) ILIKE ${searchPat}
                OR COALESCE(p.name, '') ILIKE ${searchPat}
                OR COALESCE(si.description, '') ILIKE ${searchPat}
                OR COALESCE(p.brand, '') ILIKE ${searchPat}
                OR COALESCE(p.model, '') ILIKE ${searchPat}
                OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
              )
            )
          )
        ORDER BY s.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM sales s
              LEFT JOIN invoices inv ON inv.sale_id = s.id
              LEFT JOIN customers cust ON s.customer_id = cust.id
              LEFT JOIN companies c ON s.company_id = c.id
              WHERE (${isAll} OR s.company_id = ${cId})
                AND (
                  ${cancelStatus === 'all'}
                  OR (${cancelStatus === 'cancelled'} AND (COALESCE(inv.cancelled, false) = true OR COALESCE(s.cancelled, false) = true OR LOWER(COALESCE(inv.status, '')) = 'cancelled' OR LOWER(COALESCE(s.status, '')) = 'cancelled'))
                  OR (${cancelStatus === 'active'} AND COALESCE(inv.cancelled, false) = false AND COALESCE(s.cancelled, false) = false AND LOWER(COALESCE(inv.status, '')) != 'cancelled' AND LOWER(COALESCE(s.status, '')) != 'cancelled')
                )
                AND (
                  ${searchPat === null}
                  OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
                  OR s.id::text ILIKE ${searchPat}
                  OR COALESCE(s.customer_name, cust.name, '') ILIKE ${searchPat}
                  OR COALESCE(s.cell_phone, cust.phone, '') ILIKE ${searchPat}
                  OR COALESCE(s.village, '') ILIKE ${searchPat}
                  OR COALESCE(s.mandal, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR EXISTS (
                    SELECT 1 FROM sale_items si
                    LEFT JOIN products p ON si.product_id = p.id
                    WHERE si.sale_id = s.id AND (
                      COALESCE(p.sku, '') ILIKE ${searchPat}
                      OR ('SKU-' || si.product_id::text) ILIKE ${searchPat}
                      OR COALESCE(p.name, '') ILIKE ${searchPat}
                      OR COALESCE(si.description, '') ILIKE ${searchPat}
                      OR COALESCE(p.brand, '') ILIKE ${searchPat}
                      OR COALESCE(p.model, '') ILIKE ${searchPat}
                      OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
                    )
                  )
                )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      await attachSaleItemsSummary(sql, rows, 'id');
      hydrateActorUsernames(rows);

      return res.status(200).json({
        success: true,
        sales: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "get-details") {
      const saleId = req.query.id || req.body?.id;
      if (!saleId) return res.status(400).json({ error: "Sale ID required" });

      const sale = await sql`
        SELECT s.*, c.name as company_name, c.gstin as company_gstin, c.hsn_code as company_hsn,
               c.address as company_address, c.city as company_city, c.state as company_state,
               c.pincode as company_pincode, c.state_code as company_state_code,
               c.phone as company_phone, c.email as company_email, c.website as company_website,
               c.logo_data as company_logo,
               c.bank_name, c.bank_account, c.bank_ifsc, c.bank_branch,
               cust.name as cust_name, cust.phone as cust_phone,
               fin.name as financer_name,
               inv.motor_vehicle_no as inv_motor_vehicle_no,
               inv.dispatched_through as inv_dispatched_through,
               inv.destination as inv_destination,
               inv.delivery_note as inv_delivery_note,
               inv.delivery_note_date as inv_delivery_note_date,
               inv.id as invoice_id,
               inv.invoice_number as inv_invoice_number,
               inv.invoice_date as inv_invoice_date,
               inv.cancelled as inv_cancelled,
               inv.cancel_reason as inv_cancel_reason,
               inv.cancelled_at as inv_cancelled_at,
               inv.cancelled_by_name as inv_cancelled_by_name,
               inv.inventory_restored as inv_inventory_restored,
               inv.inventory_restored_at as inv_inventory_restored_at,
               inv.inventory_restored_summary_json as inv_inventory_restored_summary_json,
               u_mod.username as modified_by_username
        FROM sales s
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN customers cust ON s.customer_id = cust.id
        LEFT JOIN financers fin ON s.financer_id = fin.id
        LEFT JOIN invoices inv ON inv.sale_id = s.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, s.created_by)
        WHERE s.id = ${parseInt(saleId)}
      `;

      if (sale.length === 0) return res.status(404).json({ error: "Sale not found" });
      if (!(await canUserEditCompanyRecord(sql, user, sale[0].company_id))) {
        return res.status(403).json({ error: "Access denied for another company's sale record." });
      }
      hydrateActorUsernames(sale);
      syncDispatchFieldsOnRow(sale[0]);
      sale[0].is_cancelled = Boolean(sale[0].inv_cancelled || sale[0].cancelled);
      sale[0].cancelled = sale[0].is_cancelled;
      sale[0].cancel_reason = sale[0].inv_cancel_reason || sale[0].cancel_reason || "";
      sale[0].cancelled_at = sale[0].inv_cancelled_at || sale[0].cancelled_at || null;
      sale[0].cancelled_by_name = sale[0].inv_cancelled_by_name || sale[0].cancelled_by_name || "";
      sale[0].inventory_restored = Boolean(sale[0].inv_inventory_restored || sale[0].inventory_restored);
      sale[0].inventory_restored_at = sale[0].inv_inventory_restored_at || sale[0].inventory_restored_at || null;
      sale[0].inventory_restored_summary_json = sale[0].inv_inventory_restored_summary_json || null;
      if (sale[0].inv_invoice_number && !sale[0].invoice_number) sale[0].invoice_number = sale[0].inv_invoice_number;
      if (sale[0].inv_invoice_date && !sale[0].invoice_date) sale[0].invoice_date = sale[0].inv_invoice_date;

      const items = await sql`
        SELECT si.*, p.name as product_name, p.brand, p.model, p.hsn_sac, p.sku
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ${parseInt(saleId)}
      `;

      // Auto-heal custom invoice items if gst_rate was saved as 0 or missing but sale has tax
      if (sale[0] && sale[0].is_custom && items && items.length > 0) {
        const sObj = sale[0];
        let sGrand = parseFloat(sObj.grand_total || sObj.total_amount || 0);
        let sTaxable = parseFloat(sObj.taxable_amount || 0);
        if (sTaxable <= 0) {
          sTaxable = items.reduce((acc, it) => acc + parseFloat(it.taxable_value || (parseFloat(it.rate || 0) * (parseFloat(it.quantity) || 1)) || 0), 0);
        }

        let sTax = Math.max(0, sGrand - sTaxable);

        // Check if invoices table has invoice grand_total or tax_total recorded
        try {
          const invRows = await sql`
            SELECT grand_total, taxable_total, tax_total, cgst_total, sgst_total, igst_total
            FROM invoices 
            WHERE sale_id = ${sObj.id} OR (invoice_number IS NOT NULL AND invoice_number = ${sObj.invoice_number})
            LIMIT 1
          `;
          if (invRows.length > 0) {
            const invG = parseFloat(invRows[0].grand_total || 0);
            if (invG > sGrand) {
              sGrand = invG;
              sObj.grand_total = invG;
            }
            const invTax = parseFloat(invRows[0].tax_total || 0);
            if (invTax > sTax) {
              sTax = invTax;
            }
          }
        } catch (e) {}

        const isIgst = Boolean(sObj.is_igst || (sObj.consignee_state && !['AP', 'ANDHRA PRADESH', '37'].includes(String(sObj.consignee_state).toUpperCase())));

        items.forEach(it => {
          let itGst = parseFloat(it.gst_rate || 0);
          let itCgst = parseFloat(it.cgst || 0);
          let itSgst = parseFloat(it.sgst || 0);
          let itIgst = parseFloat(it.igst || 0);
          const itTaxable = parseFloat(it.taxable_value || it.rate || 0);

          if (itGst <= 0 && sTax > 0 && itTaxable > 0) {
            itGst = Math.round((sTax / itTaxable) * 100);
            it.gst_rate = itGst;
            if (isIgst) {
              it.igst = (itTaxable * itGst) / 100;
              it.cgst = 0;
              it.sgst = 0;
            } else {
              it.cgst = (itTaxable * (itGst / 2)) / 100;
              it.sgst = (itTaxable * (itGst / 2)) / 100;
              it.igst = 0;
            }
            it.total = itTaxable + (it.cgst || 0) + (it.sgst || 0) + (it.igst || 0);

            sql`
              UPDATE sale_items 
              SET gst_rate = ${itGst}, cgst = ${it.cgst}, sgst = ${it.sgst}, igst = ${it.igst}, total = ${it.total}
              WHERE id = ${it.id}
            `.catch(e => console.warn("Auto-heal sale_item error:", e.message));
          }
        });

        if (parseFloat(sObj.tax_amount || 0) <= 0 && sTax > 0) {
          sObj.tax_amount = sTax;
          if (isIgst) {
            sObj.igst = sTax;
            sObj.cgst = 0;
            sObj.sgst = 0;
          } else {
            const halfTax = sTax / 2;
            sObj.cgst = halfTax;
            sObj.sgst = halfTax;
            sObj.igst = 0;
          }
          sObj.grand_total = sGrand;
          sql`
            UPDATE sales 
            SET cgst = ${sObj.cgst}, sgst = ${sObj.sgst}, igst = ${sObj.igst}, tax_amount = ${sTax}, grand_total = ${sGrand}
            WHERE id = ${sObj.id}
          `.catch(e => console.warn("Auto-heal sales tax error:", e.message));
        }
      }

      const payments = await sql`
        SELECT sp.*, u.username as cashier_name
        FROM sale_payments sp
        LEFT JOIN users u ON sp.cashier_id = u.id
        WHERE sp.sale_id = ${parseInt(saleId)}
        ORDER BY sp.payment_date ASC, sp.id ASC
      `;

      const returns = await sql`
        SELECT r.*, p.brand, p.model
        FROM sales_returns r
        LEFT JOIN products p ON r.product_id = p.id
        WHERE r.sale_id = ${parseInt(saleId)}
        ORDER BY r.return_date ASC, r.id ASC
      `;

      let warrantyReplacements = [];
      let initiatedReplacements = [];
      try {
        const wrRows = await sql`
          SELECT wr.*,
                 COALESCE(wr.replaced_product_name, p_orig.name) as replaced_product_name,
                 COALESCE(wr.replaced_sku, p_orig.sku) as replaced_sku,
                 COALESCE(wr.replaced_brand, p_orig.brand) as replaced_brand,
                 COALESCE(wr.replaced_model, p_orig.model) as replaced_model,
                 COALESCE(sup.trade_name, sup.legal_name, wr.supplier_name) as supplier_display_name,
                 m.name as mechanic_name,
                 sj.job_number as service_job_number,
                 c.name as company_name, c.gstin as company_gstin,
                 c.address as company_address, c.city as company_city, c.state as company_state,
                 c.pincode as company_pincode, c.phone as company_phone, c.email as company_email,
                 c.logo_data as company_logo
          FROM warranty_replacements wr
          LEFT JOIN products p_orig ON wr.replaced_product_id = p_orig.id
          LEFT JOIN suppliers sup ON wr.supplier_id = sup.id
          LEFT JOIN mechanics m ON wr.mechanic_id = m.id
          LEFT JOIN service_jobs sj ON wr.service_job_id = sj.id
          LEFT JOIN companies c ON wr.company_id = c.id
          WHERE wr.new_sale_id = ${parseInt(saleId)} OR wr.orig_sale_id = ${parseInt(saleId)}
          ORDER BY wr.created_at ASC, wr.id ASC
        `;
        warrantyReplacements = wrRows.filter(w => parseInt(w.new_sale_id) === parseInt(saleId));
        initiatedReplacements = wrRows.filter(w => parseInt(w.orig_sale_id) === parseInt(saleId));
      } catch (_) {}

      if (sale[0]) {
        sale[0].warranty_replacements = warrantyReplacements;
        sale[0].initiated_replacements = initiatedReplacements;
      }

      return res.status(200).json({
        success: true,
        sale: sale[0],
        items,
        payments,
        returns,
        warranty_replacements: warrantyReplacements,
        initiated_replacements: initiatedReplacements
      });
    }

    // ═══════════════ CREATE SALE & DELIVERY CHALLAN ═══════════════
    else if (action === "create") {
      const {
        company_id, customer_id, customer_name, father_name, village, mandal, cell_phone,
        lead_generated_by, lead_incentive_amount, supply_type, scheme_department, scheme_app_no,
        transporter_name, transporter_vehicle_no, sale_date, items, payment_mode, bank_sub_type,
        utr_number, transaction_ref, cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id, advance_amount,
        paid_amount, financer_id, finance_amount, discount_amount, vip_perk_notes,
        customer_gstin, party_type, dealer_id, supplier_id, split_payments, denominations, terms_conditions,
        warranty_replacement_id, warranty_replacement_info
      } = req.body;

      // Auto-migrate columns if missing
      try {
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_gstin VARCHAR(50)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS party_type VARCHAR(50) DEFAULT 'customer'`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS dealer_id INT REFERENCES dealers(id) ON DELETE SET NULL`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS bank_account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS invoice_date DATE`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS dc_grand_total NUMERIC(12,2)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS warranty_term VARCHAR(50) DEFAULT '1_year'`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS warranty_months INT DEFAULT NULL`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS price_mode VARCHAR(50) DEFAULT 'selling_price'`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS discount NUMERIC(15,2) DEFAULT 0`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS dc_rate NUMERIC(12,2)`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS dc_taxable_value NUMERIC(12,2)`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS dc_total NUMERIC(12,2)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(15,2) DEFAULT 0;`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat';`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0;`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS custom_meta_json JSONB;`;
        await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS bank_account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_finalized BOOLEAN DEFAULT true;`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'generated';`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_id INT;`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS taxable_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cgst_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sgst_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS igst_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tax_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS grand_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(15,2) DEFAULT 0;`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat';`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0;`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS father_name VARCHAR(255);`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS village VARCHAR(255);`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS mandal VARCHAR(255);`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'inquired';`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS total_purchases INT DEFAULT 0;`;
      } catch (e) {}

      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : (user.company_id || 1)) : (user.company_id || 1);
      if (!compId || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "Company and items array required" });
      }

      const isCounter = (party_type === 'counter' || (customer_name && customer_name.trim().toLowerCase() === 'counter customer'));
      const shouldGenerateTaxInvoice = (party_type === "counter" || isCounter || req.body.generate_tax_invoice === true);
      const shouldGenerateDc = (req.body.generate_dc === true);

      // Fetch company for sequential numbering and tax state calculation
      const compArr = await sql`SELECT * FROM companies WHERE id = ${compId}`;
      const company = compArr[0] || {};

      await ensureInvoiceSeriesSchema(sql);
      const effPartyType = normalizePartyType(party_type || (isCounter ? 'counter' : 'customer'));
      const effBillingType = normalizeBillingType(supply_type || 'Direct Sale');
      const forcedSeriesKey = req.body.series_key || null;

      // Sequential invoice number scoped by Party Type & Billing Type (and family GSTIN)
      let invSeqRes = await getNextFamilyInvoiceNumber(sql, compId, sale_date, {
        partyType: effPartyType,
        billingType: effBillingType,
        forcedSeriesKey
      });
      let invNo = invSeqRes.invNo;
      let resolvedSeriesKey = invSeqRes.seriesKey || 'all::all';
      let isManualNumber = false;

      // Superadmin optional manual invoice number override while billing
      if (user.role === "superadmin" && req.body.custom_invoice_number && String(req.body.custom_invoice_number).trim() !== '') {
        const manualInvStr = String(req.body.custom_invoice_number).trim();
        const dupManual = await sql`
          SELECT id FROM invoices WHERE company_id = ${compId} AND invoice_number = ${manualInvStr} LIMIT 1
        `;
        if (dupManual.length > 0) {
          return res.status(400).json({ error: `Invoice number '${manualInvStr}' already exists in this company.` });
        }
        invNo = manualInvStr;
        isManualNumber = true;
      }

      let dcNo = null;
      if (shouldGenerateDc) {
        dcNo = await getNextFamilyDcNumber(sql, compId);
      }
      const initialRcptNo = await getNextFamilyReceiptNumber(sql, compId);

      const compStateStr = (company.state || "").trim().toLowerCase();
      const reqSupplyState = (req.body.supply_state || "").trim().toLowerCase();
      const isSameState = (!compStateStr || !reqSupplyState || reqSupplyState === compStateStr || reqSupplyState === "same state" || reqSupplyState.includes("intra"));
      const isInterstate = !isSameState;
      let taxableSum = 0;
      let taxSum = 0;
      let itemsTotalSum = 0;

      items.forEach(i => {
        const lineTaxable = parseFloat(i.taxable_value !== undefined ? i.taxable_value : (parseFloat(i.rate) * parseInt(i.quantity)));
        const gstRate = parseFloat(i.gst_rate || 18);
        const lineTax = parseFloat(i.gst_amount !== undefined ? i.gst_amount : ((lineTaxable * gstRate) / 100));
        const lineTotal = parseFloat(i.total !== undefined ? i.total : (lineTaxable + lineTax));
        taxableSum += lineTaxable;
        taxSum += lineTax;
        itemsTotalSum += lineTotal;
      });

      taxableSum = Math.round(taxableSum * 100) / 100;
      taxSum = Math.round(taxSum * 100) / 100;
      itemsTotalSum = Math.round(itemsTotalSum * 100) / 100;

      // Check if custom / overridden grand total was sent from client
      const passedGrand = (req.body.custom_grand_total !== undefined && req.body.custom_grand_total !== null && req.body.custom_grand_total !== "" && !isNaN(parseFloat(req.body.custom_grand_total)))
        ? parseFloat(req.body.custom_grand_total)
        : ((req.body.grand_total !== undefined && req.body.grand_total !== null && req.body.grand_total !== "" && !isNaN(parseFloat(req.body.grand_total)))
            ? parseFloat(req.body.grand_total)
            : null);

      let wrInfo = (warranty_replacement_info && typeof warranty_replacement_info === 'object') ? { ...warranty_replacement_info } : null;
      if (warranty_replacement_id) {
        try {
          const wrLookup = await sql`
            SELECT wr.*, COALESCE(wr.replaced_product_name, p.name) as resolved_prod_name,
                   COALESCE(wr.replaced_sku, p.sku) as resolved_sku,
                   COALESCE(wr.replaced_brand, p.brand) as resolved_brand,
                   COALESCE(wr.replaced_model, p.model) as resolved_model
            FROM warranty_replacements wr
            LEFT JOIN products p ON wr.replaced_product_id = p.id
            WHERE wr.id = ${parseInt(warranty_replacement_id)}
            LIMIT 1
          `;
          if (wrLookup.length > 0) {
            const w = wrLookup[0];
            wrInfo = {
              id: w.id,
              replacement_number: w.replacement_number,
              orig_sale_id: w.orig_sale_id,
              orig_invoice_number: w.orig_invoice_number,
              orig_challan_number: w.orig_challan_number,
              orig_sale_date: w.orig_sale_date,
              replaced_product_id: w.replaced_product_id,
              replaced_product_name: w.resolved_prod_name || w.replaced_product_name,
              replaced_sku: w.resolved_sku || w.replaced_sku,
              replaced_brand: w.resolved_brand || w.replaced_brand,
              replaced_model: w.resolved_model || w.replaced_model,
              replaced_serial_number: w.replaced_serial_number || (wrInfo && (wrInfo.replaced_serial_number || wrInfo.orig_serial_number)) || null,
              replaced_quantity: parseInt(w.replaced_quantity || 1),
              fault_reason: w.fault_reason || null,
              stock_disposition: w.stock_disposition || null
            };
          }
        } catch (_) {}
      }
      const wrProdLabel = wrInfo ? (wrInfo.replaced_product_name || wrInfo.orig_product_name || 'Item') : '';
      const wrSerialLabel = wrInfo ? (wrInfo.replaced_serial_number || wrInfo.orig_serial_number || '') : '';
      const wrOrigInvLabel = wrInfo ? (wrInfo.orig_invoice_number || '') : '';
      const wrRepNoLabel = wrInfo ? (wrInfo.replacement_number || wrInfo.replacement_no || '') : '';
      const isWarrantyReplacementSale = Boolean(wrInfo || String(payment_mode || '').toLowerCase().trim() === 'warranty_replacement');
      const warrantyLine = wrInfo
        ? `Warranty Replacement: Replaced ${wrProdLabel}${wrSerialLabel ? ` (S/N: ${wrSerialLabel})` : ''}${wrOrigInvLabel ? ` against Inv #${wrOrigInvLabel}` : ''}${wrRepNoLabel ? ` [Claim ${wrRepNoLabel}]` : ''}`
        : (String(payment_mode || '').toLowerCase().trim() === 'warranty_replacement' ? 'Warranty Replacement: Replacement issued under warranty coverage.' : '');

      let grandTotal;
      if (passedGrand !== null && (passedGrand > 0 || (passedGrand === 0 && isWarrantyReplacementSale))) {
        grandTotal = Math.round(passedGrand * 100) / 100;
      } else if (isWarrantyReplacementSale && itemsTotalSum === 0) {
        grandTotal = 0;
      } else {
        grandTotal = itemsTotalSum > 0 ? itemsTotalSum : Math.round((taxableSum + taxSum) * 100) / 100;
      }

      // Ensure exact mathematical harmony: taxableSum + taxSum = grandTotal
      if (Math.abs((taxableSum + taxSum) - grandTotal) > 0.01 && grandTotal > 0 && taxableSum > 0) {
        taxableSum = Math.round((grandTotal - taxSum) * 100) / 100;
      }

      const discVal = parseFloat(discount_amount || 0);
      const cgst = isInterstate ? 0 : Math.round((taxSum / 2) * 100) / 100;
      const sgst = isInterstate ? 0 : Math.round((taxSum - cgst) * 100) / 100;
      const igst = isInterstate ? taxSum : 0;

      const splitList = (Array.isArray(split_payments) ? split_payments : [])
        .map(p => ({
          payment_mode: String(p.payment_mode || 'cash').toLowerCase().trim(),
          amount: Math.round(parseFloat(p.amount || 0) * 100) / 100,
          bank_sub_type: p.bank_sub_type ? String(p.bank_sub_type).trim() : null,
          transaction_ref: p.transaction_ref ? String(p.transaction_ref).trim() : (p.utr_number ? String(p.utr_number).trim() : null),
          cheque_dd_no: p.cheque_dd_no ? String(p.cheque_dd_no).trim() : null,
          cheque_dd_date: p.cheque_dd_date || null,
          receiving_bank: p.receiving_bank ? String(p.receiving_bank).trim() : null,
          bank_account_id: p.bank_account_id ? parseInt(p.bank_account_id) : null,
          notes: p.notes ? String(p.notes).trim() : null
        }))
        .filter(p => p.amount > 0);

      const splitTotal = splitList.reduce((s, p) => s + p.amount, 0);
      const rawPaid = (splitList.length > 0)
        ? splitTotal
        : ((paid_amount !== undefined && paid_amount !== null && paid_amount !== "" && !isNaN(parseFloat(paid_amount)))
            ? parseFloat(paid_amount)
            : (payment_mode === 'credit'
                ? (parseFloat(advance_amount || 0))
                : (payment_mode === 'finance' ? (parseFloat(finance_amount || 0)) : grandTotal)));
      
      const initialPaid = Math.min(grandTotal, Math.max(0, rawPaid));
      const pendingAmt = Math.max(0, grandTotal - initialPaid);
      let status = 'unpaid';
      if (pendingAmt <= 0.01) status = 'paid';
      else if (initialPaid > 0) status = 'partially_paid';

      let effectivePaymentMode = payment_mode || 'cash';
      if (splitList.length > 1) {
        const modes = splitList.map(p => p.payment_mode.toUpperCase()).filter((v, i, a) => a.indexOf(v) === i);
        effectivePaymentMode = modes.join(' + ').substring(0, 50);
      } else if (splitList.length === 1) {
        effectivePaymentMode = splitList[0].payment_mode;
      }

      let effectiveUtr = utr_number || transaction_ref || null;
      if (splitList.length > 0) {
        const allRefs = splitList.map(p => p.transaction_ref).filter(Boolean);
        if (allRefs.length > 0) effectiveUtr = allRefs.join(', ').substring(0, 100);
      }

      // Fetch terms snapshot for payment mode (explicit override > exact mode > 'all' default > fallback)
      const termsModeCandidate = (splitList.length > 1 || String(payment_mode || '').toLowerCase() === 'split')
        ? 'split'
        : String(payment_mode || 'cash').toLowerCase().trim();
      const termsSnapshot = await resolveCompanyPaymentTerms(sql, compId, termsModeCandidate, terms_conditions, effectivePaymentMode, warrantyLine);

      // Auto-resolve or register customer in customers table (for both Registered & Counter bills)
      let finalCustId = customer_id ? parseInt(customer_id) : null;
      if (customer_name && customer_name.trim() && party_type !== 'dealer' && party_type !== 'supplier') {
        try {
          const cleanName = customer_name.trim();
          const cleanPhone = (cell_phone && cell_phone.trim()) ? cell_phone.trim() : null;
          const cleanFather = (father_name && father_name.trim()) ? father_name.trim() : null;
          const cleanVillage = (village && village.trim()) ? village.trim() : null;
          const cleanMandal = (mandal && mandal.trim()) ? mandal.trim() : null;
          const cleanGstin = (customer_gstin && customer_gstin.trim()) ? customer_gstin.trim().toUpperCase() : null;
          const cleanState = (req.body.supply_state && req.body.supply_state.trim())
            ? req.body.supply_state.trim()
            : (company.state || null);

          let existing = null;
          if (finalCustId) {
            const byId = await sql`
              SELECT id FROM customers
              WHERE id = ${finalCustId} AND (company_id = ${compId} OR company_id IS NULL)
              LIMIT 1
            `;
            if (byId.length > 0) existing = byId;
            else finalCustId = null;
          }
          if ((!existing || existing.length === 0) && cleanPhone) {
            existing = await sql`
              SELECT id FROM customers
              WHERE (company_id = ${compId} OR company_id IS NULL)
                AND phone IS NOT NULL AND TRIM(phone) = ${cleanPhone}
              ORDER BY CASE WHEN company_id = ${compId} THEN 0 ELSE 1 END, id ASC
              LIMIT 1
            `;
          }
          if ((!existing || existing.length === 0) && cleanFather) {
            existing = await sql`
              SELECT id FROM customers
              WHERE (company_id = ${compId} OR company_id IS NULL)
                AND LOWER(TRIM(name)) = LOWER(${cleanName})
                AND LOWER(TRIM(COALESCE(father_name, ''))) = LOWER(${cleanFather})
              ORDER BY CASE WHEN company_id = ${compId} THEN 0 ELSE 1 END, id ASC
              LIMIT 1
            `;
          }
          if (!existing || existing.length === 0) {
            existing = await sql`
              SELECT id FROM customers
              WHERE (company_id = ${compId} OR company_id IS NULL)
                AND LOWER(TRIM(name)) = LOWER(${cleanName})
              ORDER BY CASE WHEN company_id = ${compId} THEN 0 ELSE 1 END, id ASC
              LIMIT 1
            `;
          }

          if (existing && existing.length > 0) {
            finalCustId = existing[0].id;
            await sql`
              UPDATE customers SET
                company_id = COALESCE(company_id, ${compId}),
                name = COALESCE(NULLIF(TRIM(name), ''), ${cleanName}),
                phone = COALESCE(NULLIF(TRIM(phone), ''), ${cleanPhone}),
                father_name = COALESCE(NULLIF(TRIM(father_name), ''), ${cleanFather}),
                village = COALESCE(NULLIF(TRIM(village), ''), ${cleanVillage}),
                mandal = COALESCE(NULLIF(TRIM(mandal), ''), ${cleanMandal}),
                address = COALESCE(NULLIF(TRIM(address), ''), ${cleanVillage}),
                gstin = COALESCE(NULLIF(TRIM(gstin), ''), ${cleanGstin}),
                state = COALESCE(NULLIF(TRIM(state), ''), ${cleanState}),
                status = CASE WHEN status IS NULL OR status = 'inquired' THEN 'purchased' ELSE status END
              WHERE id = ${finalCustId}
            `;
          } else {
            const insertedCust = await sql`
              INSERT INTO customers (
                company_id, name, phone, father_name, village, mandal, address, gstin, state, status, created_at
              )
              VALUES (
                ${compId}, ${cleanName}, ${cleanPhone}, ${cleanFather}, ${cleanVillage}, ${cleanMandal},
                ${cleanVillage}, ${cleanGstin}, ${cleanState}, 'purchased', NOW()
              )
              RETURNING id
            `;
            if (insertedCust.length > 0) finalCustId = insertedCust[0].id;
          }
        } catch (err) {
          console.error("Auto customer creation error during sale:", err);
        }
      } else if (party_type === 'dealer' || party_type === 'supplier') {
        finalCustId = null;
      }

      if (finalCustId && party_type !== 'dealer' && party_type !== 'supplier') {
        try {
          await sql`UPDATE customers SET total_purchases = COALESCE(total_purchases, 0) + 1 WHERE id = ${finalCustId}`;
        } catch (e) {}
      }

      const invDateVal = sale_date || new Date().toISOString().split('T')[0];

      const warrantyTermVal = req.body.warranty_term || '1_year';
      let warrantyMonthsVal = 12;
      if (warrantyTermVal === '1_month') warrantyMonthsVal = 1;
      else if (warrantyTermVal === '3_months') warrantyMonthsVal = 3;
      else if (warrantyTermVal === '6_months') warrantyMonthsVal = 6;
      else if (warrantyTermVal === '1_year') warrantyMonthsVal = 12;
      else if (warrantyTermVal === '2_years') warrantyMonthsVal = 24;
      else if (warrantyTermVal === '3_years') warrantyMonthsVal = 36;
      else if (warrantyTermVal === 'no_warranty') warrantyMonthsVal = 0;

      const denomJson = (denominations && typeof denominations === 'object') ? JSON.stringify(denominations) : '{}';

      let newSale;
      try {
        // Tier 1: Try with ::jsonb cast
        newSale = await sql`
          INSERT INTO sales (
            company_id, customer_id, customer_name, father_name, village, mandal,
            cell_phone, customer_gstin, party_type, dealer_id, supplier_id, lead_generated_by, lead_incentive_amount, supply_type, scheme_department, scheme_app_no,
            transporter_name, transporter_vehicle_no, challan_number, sale_date, total_amount, taxable_amount,
            cgst, sgst, igst, tax_amount, grand_total, advance_amount, paid_amount, pending_amount,
            payment_status, payment_mode, bank_sub_type, utr_number, cheque_dd_no, cheque_dd_date,
            receiving_bank, bank_account_id, terms_conditions, financer_id, finance_amount, discount_amount, vip_perk_notes, created_by,
            invoice_number, invoice_date, warranty_term, warranty_months, denominations
          ) VALUES (
            ${compId}, ${finalCustId}, ${customer_name || null},
            ${father_name || null}, ${village || null}, ${mandal || null}, ${cell_phone || null},
            ${customer_gstin || null}, ${party_type || 'customer'}, ${dealer_id ? parseInt(dealer_id) : null}, ${supplier_id ? parseInt(supplier_id) : null},
            ${lead_generated_by || null}, ${parseFloat(lead_incentive_amount || 0)}, ${supply_type || 'Direct Sale'},
            ${scheme_department || null}, ${scheme_app_no || null}, ${transporter_name || null},
            ${transporter_vehicle_no || null}, ${dcNo}, ${invDateVal},
            ${taxableSum}, ${taxableSum}, ${cgst}, ${sgst}, ${igst}, ${taxSum}, ${grandTotal},
            ${parseFloat(advance_amount || 0)}, ${initialPaid}, ${pendingAmt}, ${status}, ${effectivePaymentMode},
            ${bank_sub_type || null}, ${effectiveUtr}, ${cheque_dd_no || null},
            ${cheque_dd_date || null}, ${receiving_bank || null}, ${bank_account_id ? parseInt(bank_account_id) : null}, ${termsSnapshot},
            ${financer_id ? parseInt(financer_id) : null}, ${finance_amount ? parseFloat(finance_amount) : 0}, ${discVal}, ${vip_perk_notes || null}, ${user.id},
            ${shouldGenerateTaxInvoice ? invNo : null}, ${shouldGenerateTaxInvoice ? invDateVal : null}, ${warrantyTermVal}, ${warrantyMonthsVal},
            ${denomJson}::jsonb
          )
          RETURNING *
        `;
      } catch (errJsonb) {
        console.warn("Tier 1 sales insert failed, trying Tier 2 (plain text):", errJsonb.message);
        try {
          // Tier 2: Try without ::jsonb (if column is TEXT)
          newSale = await sql`
            INSERT INTO sales (
              company_id, customer_id, customer_name, father_name, village, mandal,
              cell_phone, customer_gstin, party_type, dealer_id, supplier_id, lead_generated_by, lead_incentive_amount, supply_type, scheme_department, scheme_app_no,
              transporter_name, transporter_vehicle_no, challan_number, sale_date, total_amount, taxable_amount,
              cgst, sgst, igst, tax_amount, grand_total, advance_amount, paid_amount, pending_amount,
              payment_status, payment_mode, bank_sub_type, utr_number, cheque_dd_no, cheque_dd_date,
              receiving_bank, bank_account_id, terms_conditions, financer_id, finance_amount, discount_amount, vip_perk_notes, created_by,
              invoice_number, invoice_date, warranty_term, warranty_months, denominations
            ) VALUES (
              ${compId}, ${finalCustId}, ${customer_name || null},
              ${father_name || null}, ${village || null}, ${mandal || null}, ${cell_phone || null},
              ${customer_gstin || null}, ${party_type || 'customer'}, ${dealer_id ? parseInt(dealer_id) : null}, ${supplier_id ? parseInt(supplier_id) : null},
              ${lead_generated_by || null}, ${parseFloat(lead_incentive_amount || 0)}, ${supply_type || 'Direct Sale'},
              ${scheme_department || null}, ${scheme_app_no || null}, ${transporter_name || null},
              ${transporter_vehicle_no || null}, ${dcNo}, ${invDateVal},
              ${taxableSum}, ${taxableSum}, ${cgst}, ${sgst}, ${igst}, ${taxSum}, ${grandTotal},
              ${parseFloat(advance_amount || 0)}, ${initialPaid}, ${pendingAmt}, ${status}, ${effectivePaymentMode},
              ${bank_sub_type || null}, ${effectiveUtr}, ${cheque_dd_no || null},
              ${cheque_dd_date || null}, ${receiving_bank || null}, ${bank_account_id ? parseInt(bank_account_id) : null}, ${termsSnapshot},
              ${financer_id ? parseInt(financer_id) : null}, ${finance_amount ? parseFloat(finance_amount) : 0}, ${discVal}, ${vip_perk_notes || null}, ${user.id},
              ${shouldGenerateTaxInvoice ? invNo : null}, ${shouldGenerateTaxInvoice ? invDateVal : null}, ${warrantyTermVal}, ${warrantyMonthsVal},
              ${denomJson}
            )
            RETURNING *
          `;
        } catch (errCol) {
          console.warn("Tier 2 failed, Tier 3 inserting WITHOUT denominations column so invoice is never blocked:", errCol.message);
          // Tier 3: Insert WITHOUT denominations column completely!
          newSale = await sql`
            INSERT INTO sales (
              company_id, customer_id, customer_name, father_name, village, mandal,
              cell_phone, customer_gstin, party_type, dealer_id, supplier_id, lead_generated_by, lead_incentive_amount, supply_type, scheme_department, scheme_app_no,
              transporter_name, transporter_vehicle_no, challan_number, sale_date, total_amount, taxable_amount,
              cgst, sgst, igst, tax_amount, grand_total, advance_amount, paid_amount, pending_amount,
              payment_status, payment_mode, bank_sub_type, utr_number, cheque_dd_no, cheque_dd_date,
              receiving_bank, bank_account_id, terms_conditions, financer_id, finance_amount, discount_amount, vip_perk_notes, created_by,
              invoice_number, invoice_date, warranty_term, warranty_months
            ) VALUES (
              ${compId}, ${finalCustId}, ${customer_name || null},
              ${father_name || null}, ${village || null}, ${mandal || null}, ${cell_phone || null},
              ${customer_gstin || null}, ${party_type || 'customer'}, ${dealer_id ? parseInt(dealer_id) : null}, ${supplier_id ? parseInt(supplier_id) : null},
              ${lead_generated_by || null}, ${parseFloat(lead_incentive_amount || 0)}, ${supply_type || 'Direct Sale'},
              ${scheme_department || null}, ${scheme_app_no || null}, ${transporter_name || null},
              ${transporter_vehicle_no || null}, ${dcNo}, ${invDateVal},
              ${taxableSum}, ${taxableSum}, ${cgst}, ${sgst}, ${igst}, ${taxSum}, ${grandTotal},
              ${parseFloat(advance_amount || 0)}, ${initialPaid}, ${pendingAmt}, ${status}, ${effectivePaymentMode},
              ${bank_sub_type || null}, ${effectiveUtr}, ${cheque_dd_no || null},
              ${cheque_dd_date || null}, ${receiving_bank || null}, ${bank_account_id ? parseInt(bank_account_id) : null}, ${termsSnapshot},
              ${financer_id ? parseInt(financer_id) : null}, ${finance_amount ? parseFloat(finance_amount) : 0}, ${discVal}, ${vip_perk_notes || null}, ${user.id},
              ${shouldGenerateTaxInvoice ? invNo : null}, ${shouldGenerateTaxInvoice ? invDateVal : null}, ${warrantyTermVal}, ${warrantyMonthsVal}
            )
            RETURNING *
          `;

          try {
            await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS denominations JSONB DEFAULT '{}'::jsonb;`;
            await sql`UPDATE sales SET denominations = ${denomJson}::jsonb, dc_grand_total = ${grandTotal} WHERE id = ${newSale[0].id}`;
          } catch (_) {
            try {
              await sql`UPDATE sales SET dc_grand_total = ${grandTotal} WHERE id = ${newSale[0].id}`;
            } catch (_) {}
          }
        }
      }

      try {
        if (wrInfo) {
          const wrMetaJson = JSON.stringify({ warranty_replacement: wrInfo });
          await sql`
            UPDATE sales SET
              dc_grand_total = ${grandTotal},
              discount_type = ${req.body.discount_type || 'flat'},
              discount_value = ${parseFloat(req.body.discount_value || 0)},
              custom_meta_json = COALESCE(custom_meta_json, '{}'::jsonb) || ${wrMetaJson}::jsonb
            WHERE id = ${newSale[0].id}
            RETURNING id
          `;
        } else {
          await sql`
            UPDATE sales SET
              dc_grand_total = ${grandTotal},
              discount_type = ${req.body.discount_type || 'flat'},
              discount_value = ${parseFloat(req.body.discount_value || 0)}
            WHERE id = ${newSale[0].id}
            RETURNING id
          `;
        }
      } catch (_) {}

      if (wrInfo && wrInfo.id) {
        try {
          const linkedInvNo = shouldGenerateTaxInvoice ? invNo : null;
          const linkedDcNo = dcNo || null;
          const firstNewItem = Array.isArray(items) && items.length > 0 ? items[0] : {};
          const newProdId = firstNewItem.product_id ? parseInt(firstNewItem.product_id, 10) : null;
          const newProdName = String(firstNewItem.product_name || firstNewItem.description || '').trim() || null;
          const newSerialNo = String(firstNewItem.serial_number || '').trim() || null;
          await sql`
            UPDATE warranty_replacements SET
              new_sale_id = ${newSale[0].id},
              new_invoice_number = ${linkedInvNo},
              new_challan_number = ${linkedDcNo},
              new_product_id = ${newProdId},
              new_product_name = ${newProdName},
              new_serial_number = ${newSerialNo},
              replacement_status = 'billed',
              replacement_billed_at = NOW()
            WHERE id = ${parseInt(wrInfo.id)}
          `;
          try {
            await sql`
              UPDATE warranty_replacements SET
                modified_by = ${user.id},
                modified_by_name = ${user.username},
                modified_at = CURRENT_TIMESTAMP
              WHERE id = ${parseInt(wrInfo.id)}
            `;
          } catch (_) {}
        } catch (wrLinkErr) {
          console.warn("Warranty replacement link update warning:", wrLinkErr.message);
        }
      }

      // If generating Tax Invoice directly on POS sale (Counter Quick Bill or Direct Tax Invoice mode), record in invoices table
      if (shouldGenerateTaxInvoice) {
        try {
          await sql`
            INSERT INTO invoices (
              company_id, invoice_number, invoice_date, sale_id, customer_id, taxable_total,
              cgst_total, sgst_total, igst_total, tax_total, grand_total, is_finalized,
              discount_amount, discount_type, discount_value,
              series_key, party_type, billing_type, is_manual_number
            ) VALUES (
              ${compId}, ${invNo}, ${invDateVal}, ${newSale[0].id},
              ${finalCustId ? parseInt(finalCustId) : null}, ${taxableSum}, ${cgst}, ${sgst},
              ${igst}, ${taxSum}, ${grandTotal}, true,
              ${discVal}, ${req.body.discount_type || 'flat'}, ${parseFloat(req.body.discount_value || 0)},
              ${resolvedSeriesKey}, ${effPartyType}, ${effBillingType}, ${isManualNumber}
            )
          `;
        } catch (invErr) {
          console.error("Direct invoice insertion error:", invErr);
        }
      }

      // Save initial payment records safely (supports single or multi-mode split payments)
      if (splitList.length > 0) {
        for (let idx = 0; idx < splitList.length; idx++) {
          const sp = splitList[idx];
          const rcptNo = idx === 0 ? initialRcptNo : await getNextFamilyReceiptNumber(sql, compId);
          const defaultNote = (pendingAmt > 0.01)
            ? `Initial Part Payment (${sp.payment_mode.toUpperCase()})`
            : `Initial Full POS Payment (${sp.payment_mode.toUpperCase()})`;
          const spDenom = sp.denominations || (sp.payment_mode === 'cash' ? denominations : null);
          await recordSalePaymentSafely(sql, {
            compId,
            saleId: newSale[0].id,
            invDateVal,
            paymentMode: sp.payment_mode || 'cash',
            bankSubType: sp.bank_sub_type || null,
            transRef: sp.transaction_ref || null,
            chequeDdNo: sp.cheque_dd_no || null,
            chequeDdDate: sp.cheque_dd_date || null,
            receivingBank: sp.receiving_bank || null,
            bankAccountId: sp.bank_account_id ? parseInt(sp.bank_account_id) : null,
            amount: sp.amount,
            cashierId: user.id,
            notes: sp.notes || defaultNote,
            rcptNo,
            denomObj: spDenom
          });
        }
      } else if (initialPaid > 0) {
        const singleDenom = (payment_mode === 'cash' || !payment_mode) ? denominations : null;
        await recordSalePaymentSafely(sql, {
          compId,
          saleId: newSale[0].id,
          invDateVal,
          paymentMode: payment_mode || 'cash',
          bankSubType: bank_sub_type || null,
          transRef: utr_number || transaction_ref || null,
          chequeDdNo: cheque_dd_no || null,
          chequeDdDate: cheque_dd_date || null,
          receivingBank: receiving_bank || null,
          bankAccountId: bank_account_id ? parseInt(bank_account_id) : null,
          amount: initialPaid,
          cashierId: user.id,
          notes: payment_mode === 'credit' ? 'Initial Advance Payment' : (pendingAmt > 0.01 ? 'Initial Part Payment' : 'Initial Full POS Payment'),
          rcptNo: initialRcptNo,
          denomObj: singleDenom
        });
      }

      // Batch insert sale_items & deduct inventory stock atomically in parallel instead of per-item loops
      let soldProdIds = [];
      if (Array.isArray(items) && items.length > 0) {
        const sSaleIds = [], sProdIds = [], sDescs = [], sHsns = [], sQtys = [], sRates = [], sDiscounts = [], sTaxables = [];
        const sGstRates = [], sCgsts = [], sSgsts = [], sIgsts = [], sTotals = [], sSerials = [], sPriceModes = [];
        const sDcRates = [], sDcTaxables = [], sDcTotals = [];
        const stockDeductByProd = new Map();

        for (const item of items) {
          const qty = parseInt(item.quantity, 10) || 1;
          const rate = parseFloat(item.rate || 0);
          const lineTotal = parseFloat(item.taxable_value !== undefined ? item.taxable_value : (rate * qty));
          const gstRate = parseFloat(item.gst_rate || 18);
          const lineTax = parseFloat(item.gst_amount !== undefined ? item.gst_amount : ((lineTotal * gstRate) / 100));
          const itemTotal = parseFloat(item.total !== undefined ? item.total : (lineTotal + lineTax));
          const validProdId = toSafeInt(item.product_id);
          const itemDesc = (!validProdId && item.model)
            ? `${item.name || item.description || 'Item'} / ${item.model}`
            : (item.description || item.name || null);

          sSaleIds.push(newSale[0].id);
          sProdIds.push(validProdId || null);
          sDescs.push(itemDesc);
          sHsns.push(item.hsn_code || item.hsn_sac || null);
          sQtys.push(qty);
          sRates.push(rate);
          sDiscounts.push(parseFloat(item.discount !== undefined ? item.discount : (item.discount_percent || 0)));
          sTaxables.push(lineTotal);
          sGstRates.push(gstRate);
          sCgsts.push(isInterstate ? 0 : lineTax / 2);
          sSgsts.push(isInterstate ? 0 : lineTax / 2);
          sIgsts.push(isInterstate ? lineTax : 0);
          sTotals.push(itemTotal);
          sSerials.push(item.serial_number || null);
          sPriceModes.push(item.price_mode || 'selling_price');
          sDcRates.push(parseFloat(item.dc_rate || rate));
          sDcTaxables.push(parseFloat(item.dc_taxable_value || lineTotal));
          sDcTotals.push(parseFloat(item.dc_total || itemTotal));

          if (validProdId && qty > 0) {
            stockDeductByProd.set(validProdId, (stockDeductByProd.get(validProdId) || 0) + qty);
          }
        }

        const dedProdIds = Array.from(stockDeductByProd.keys());
        soldProdIds = dedProdIds;
        const dedQtys = dedProdIds.map(pid => stockDeductByProd.get(pid));

        await Promise.all([
          sql`
            INSERT INTO sale_items (
              sale_id, product_id, description, hsn_code, quantity, rate, discount, taxable_value,
              gst_rate, cgst, sgst, igst, total, serial_number, price_mode,
              dc_rate, dc_taxable_value, dc_total
            )
            SELECT * FROM unnest(
              ${sSaleIds}::int[], ${sProdIds}::int[], ${sDescs}::text[], ${sHsns}::text[],
              ${sQtys}::int[], ${sRates}::numeric[], ${sDiscounts}::numeric[], ${sTaxables}::numeric[],
              ${sGstRates}::numeric[], ${sCgsts}::numeric[], ${sSgsts}::numeric[], ${sIgsts}::numeric[], ${sTotals}::numeric[],
              ${sSerials}::text[], ${sPriceModes}::text[],
              ${sDcRates}::numeric[], ${sDcTaxables}::numeric[], ${sDcTotals}::numeric[]
            )
          `,
          dedProdIds.length > 0
            ? sql`
                UPDATE products AS p SET
                  current_stock = GREATEST(0, p.current_stock - v.qty)
                FROM unnest(${dedProdIds}::int[], ${dedQtys}::int[]) AS v(id, qty)
                WHERE p.id = v.id AND p.current_stock >= v.qty
              `
            : Promise.resolve()
        ]);
      }

      // Fetch complete sale details with company and customer metadata for instant accurate printing
      const fullSaleDetails = await sql`
        SELECT s.*, c.name as company_name, c.gstin as company_gstin, c.hsn_code as company_hsn,
               c.address as company_address, c.city as company_city, c.state as company_state,
               c.pincode as company_pincode, c.state_code as company_state_code,
               c.phone as company_phone, c.email as company_email, c.website as company_website,
               c.logo_data as company_logo,
               c.bank_name, c.bank_account, c.bank_ifsc, c.bank_branch,
               cust.name as cust_name, cust.phone as cust_phone,
               fin.name as financer_name
        FROM sales s
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN customers cust ON s.customer_id = cust.id
        LEFT JOIN financers fin ON s.financer_id = fin.id
        WHERE s.id = ${newSale[0].id}
      `;

      const createdPayments = await sql`
        SELECT sp.*, u.username as cashier_name
        FROM sale_payments sp
        LEFT JOIN users u ON sp.cashier_id = u.id
        WHERE sp.sale_id = ${newSale[0].id}
        ORDER BY sp.payment_date ASC, sp.id ASC
      `;

      if (soldProdIds.length > 0) {
        await checkAndEmitStockAlerts(sql, { productIds: soldProdIds, companyId: compId, actorUser: user });
      }
      const isHighCreditSale = pendingAmt > 10000;
      await safeEmitNotification(sql, {
        companyId: compId,
        companyName: fullSaleDetails[0]?.company_name || null,
        roles: ["storeadmin", "sales", "accountant"],
        includeSuperadmins: true,
        excludeActor: !isHighCreditSale,
        actorUser: user,
        priority: isHighCreditSale ? "high" : "medium",
        module: "sales",
        category: shouldGenerateTaxInvoice ? "direct_invoice_created" : "sale_created",
        icon: isHighCreditSale ? "⚠️" : "🛒",
        title: shouldGenerateTaxInvoice
          ? `Direct Invoice #${invNo} (₹${Number(grandTotal).toLocaleString("en-IN")})`
          : `New Sale #${dcNo || newSale[0].id} (₹${Number(grandTotal).toLocaleString("en-IN")})`,
        message: `Customer: ${customer_name || "Walk-in"}${pendingAmt > 0.01 ? ` • Pending Balance: ₹${pendingAmt.toLocaleString("en-IN")}` : " • Paid"}.`,
        targetRoute: shouldGenerateTaxInvoice ? "sales_invoices" : "sales_dc_payments",
        referenceType: "sales",
        referenceId: newSale[0].id
      });

      let linkedWrRows = [];
      if (wrInfo && wrInfo.id) {
        try {
          linkedWrRows = await sql`
            SELECT wr.*, COALESCE(wr.replaced_product_name, p.name) as replaced_product_name,
                   COALESCE(wr.replaced_sku, p.sku) as replaced_sku,
                   COALESCE(wr.replaced_brand, p.brand) as replaced_brand,
                   COALESCE(wr.replaced_model, p.model) as replaced_model,
                   COALESCE(sup.trade_name, sup.legal_name, wr.supplier_name) as supplier_display_name,
                   m.name as mechanic_name,
                   sj.job_number as service_job_number,
                   c.name as company_name, c.gstin as company_gstin,
                   c.address as company_address, c.city as company_city, c.state as company_state,
                   c.pincode as company_pincode, c.phone as company_phone, c.email as company_email,
                   c.logo_data as company_logo
            FROM warranty_replacements wr
            LEFT JOIN products p ON wr.replaced_product_id = p.id
            LEFT JOIN suppliers sup ON wr.supplier_id = sup.id
            LEFT JOIN mechanics m ON wr.mechanic_id = m.id
            LEFT JOIN service_jobs sj ON wr.service_job_id = sj.id
            LEFT JOIN companies c ON wr.company_id = c.id
            WHERE wr.id = ${parseInt(wrInfo.id)}
          `;
        } catch (_) {}
      }
      if (linkedWrRows.length === 0 && wrInfo) linkedWrRows = [wrInfo];
      if (fullSaleDetails[0]) {
        fullSaleDetails[0].warranty_replacements = linkedWrRows;
      }

      return res.status(200).json({
        success: true,
        sale: fullSaleDetails[0] || newSale[0],
        customer_id: finalCustId || null,
        items: items,
        payments: createdPayments,
        initial_receipt: createdPayments[0] || null,
        warranty_replacements: linkedWrRows,
        warranty_replacement: linkedWrRows[0] || null,
        is_direct_invoice: shouldGenerateTaxInvoice,
        invoice_number: shouldGenerateTaxInvoice ? invNo : null,
        series_key: resolvedSeriesKey,
        challan_number: dcNo,
        message: shouldGenerateTaxInvoice 
          ? `Tax Invoice #${invNo} generated directly${dcNo ? ` with DC #${dcNo}` : ''}!`
          : `Order #${newSale[0].id} confirmed successfully${dcNo ? ` with DC #${dcNo}` : ''}! Payment Receipt issued.`
      });
    }

    // ═══════════════ CREATE CUSTOM INVOICE ═══════════════
    else if (action === "create-custom-invoice") {
      const {
        company_id, custom_type, invoice_number, sale_date,
        receiver_name, receiver_address, receiver_state, receiver_state_code, receiver_gstin,
        consignee_name, consignee_address, consignee_state, consignee_state_code, consignee_gstin,
        items, grand_total, custom_meta_json, terms_conditions, payment_mode
      } = req.body;

      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : (user.company_id || 1)) : (user.company_id || 1);
      if (!compId || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "Company ID and items array required" });
      }

      // Auto-migrate custom columns if missing
      try {
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS is_custom BOOLEAN DEFAULT FALSE`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS custom_type VARCHAR(50)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS consignee_name VARCHAR(255)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS consignee_address TEXT`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS consignee_state VARCHAR(100)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS consignee_state_code VARCHAR(20)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS consignee_gstin VARCHAR(50)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS receiver_address TEXT`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS receiver_state VARCHAR(100)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS receiver_state_code VARCHAR(20)`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS custom_meta_json TEXT`;
      } catch (e) {}

      await ensureInvoiceSeriesSchema(sql);

      // Format custom invoice serial number (check if Custom Invoice rule is configured in Super Panel)
      let invNo = invoice_number ? String(invoice_number).trim() : null;
      let customSeriesKey = 'all::Custom Invoice';
      const effCustomBilling = custom_type ? String(custom_type).trim() : 'Custom Invoice';
      let isManualCustomNo = Boolean(invNo);
      if (!invNo) {
        const customSeqRes = await getNextFamilyInvoiceNumber(sql, compId, sale_date, {
          partyType: req.body.party_type || 'all',
          billingType: req.body.billing_type || 'Custom Invoice',
          isCustom: true,
          customType: effCustomBilling,
          forcedSeriesKey: req.body.series_key || null
        });
        if (customSeqRes && customSeqRes.isExplicitCustomSeriesRule) {
          invNo = customSeqRes.invNo;
          customSeriesKey = customSeqRes.seriesKey;
        } else {
          invNo = await getNextFamilyCustomInvoiceNumber(sql, compId);
        }
      }

      // Calculate totals
      let taxableSum = 0;
      let cgstSum = 0;
      let sgstSum = 0;
      let igstSum = 0;

      items.forEach(it => {
        const tVal = parseFloat(it.taxable_value || (parseFloat(it.rate || 0) * (parseInt(it.qty || it.quantity) || 1)));
        const gRate = parseFloat(it.gst_rate || 0);
        const isIgst = Boolean(it.is_igst || (consignee_state && consignee_state.toUpperCase() !== 'AP' && consignee_state.toUpperCase() !== 'ANDHRA PRADESH' && consignee_state.toUpperCase() !== '37'));

        let cRate = parseFloat(it.cgst_rate || 0);
        let sRate = parseFloat(it.sgst_rate || 0);
        let iRate = parseFloat(it.igst_rate || 0);

        if (gRate > 0 && !cRate && !sRate && !iRate) {
          if (isIgst) {
            iRate = gRate;
          } else {
            cRate = gRate / 2;
            sRate = gRate / 2;
          }
        }

        const cAmt = parseFloat(it.cgst_amount || it.cgst || (tVal * cRate / 100));
        const sAmt = parseFloat(it.sgst_amount || it.sgst || (tVal * sRate / 100));
        const iAmt = parseFloat(it.igst_amount || it.igst || (tVal * iRate / 100));

        taxableSum += tVal;
        cgstSum += cAmt;
        sgstSum += sAmt;
        igstSum += iAmt;
      });

      const totalTax = cgstSum + sgstSum + igstSum;
      const computedGrandTotal = parseFloat(grand_total || (taxableSum + totalTax));

      const customTermsSnapshot = await resolveCompanyPaymentTerms(
        sql,
        compId,
        payment_mode || 'custom',
        terms_conditions,
        payment_mode || custom_type || 'custom'
      );

      // Insert custom invoice into sales table
      const newCustomSale = await sql`
        INSERT INTO sales (
          company_id, is_custom, custom_type, invoice_number, sale_date,
          customer_name, receiver_address, receiver_state, receiver_state_code, customer_gstin,
          consignee_name, consignee_address, consignee_state, consignee_state_code, consignee_gstin,
          taxable_amount, cgst, sgst, igst, tax_amount, grand_total, total_amount, paid_amount,
          pending_amount, payment_status, terms_conditions, custom_meta_json, created_by
        ) VALUES (
          ${compId}, TRUE, ${custom_type || 'misc'}, ${invNo}, ${sale_date || 'NOW()'},
          ${receiver_name || 'BTL EPC LTD'}, ${receiver_address || null},
          ${receiver_state || 'AP'}, ${receiver_state_code || '37'}, ${receiver_gstin || null},
          ${consignee_name || receiver_name || 'BTL EPC LTD'}, ${consignee_address || receiver_address || null},
          ${consignee_state || receiver_state || 'AP'}, ${consignee_state_code || receiver_state_code || '37'},
          ${consignee_gstin || receiver_gstin || null},
          ${taxableSum}, ${cgstSum}, ${sgstSum}, ${igstSum}, ${totalTax}, ${computedGrandTotal}, ${computedGrandTotal},
          ${computedGrandTotal}, 0, 'paid', ${customTermsSnapshot}, ${custom_meta_json ? (typeof custom_meta_json === 'string' ? custom_meta_json : JSON.stringify(custom_meta_json)) : null}, ${user.userId || null}
        ) RETURNING *
      `;

      const saleId = newCustomSale[0].id;

      // Insert line items
      for (const item of items) {
        const qty = parseInt(item.qty || item.quantity) || 1;
        const rate = parseFloat(item.rate || 0);
        const tVal = parseFloat(item.taxable_value || (rate * qty));
        const gRate = parseFloat(item.gst_rate || 0);
        const isIgst = Boolean(item.is_igst || (consignee_state && consignee_state.toUpperCase() !== 'AP' && consignee_state.toUpperCase() !== 'ANDHRA PRADESH' && consignee_state.toUpperCase() !== '37'));

        let cRate = parseFloat(item.cgst_rate || 0);
        let sRate = parseFloat(item.sgst_rate || 0);
        let iRate = parseFloat(item.igst_rate || 0);

        if (gRate > 0 && !cRate && !sRate && !iRate) {
          if (isIgst) {
            iRate = gRate;
          } else {
            cRate = gRate / 2;
            sRate = gRate / 2;
          }
        }

        const cAmt = parseFloat(item.cgst_amount || item.cgst || (tVal * cRate / 100));
        const sAmt = parseFloat(item.sgst_amount || item.sgst || (tVal * sRate / 100));
        const iAmt = parseFloat(item.igst_amount || item.igst || (tVal * iRate / 100));
        const effectiveGstRate = gRate > 0 ? gRate : (cRate + sRate + iRate);
        const lineTotal = parseFloat(item.total || (tVal + cAmt + sAmt + iAmt));

        await sql`
          INSERT INTO sale_items (
            sale_id, description, hsn_code, quantity, unit, rate,
            taxable_value, gst_rate, cgst, sgst, igst, total
          ) VALUES (
            ${saleId}, ${item.description || 'Service Charges'}, ${item.hsn_code || item.hsn_sac || null},
            ${qty}, ${item.unit || 'NOS'}, ${rate}, ${tVal}, ${effectiveGstRate},
            ${cAmt}, ${sAmt}, ${iAmt}, ${lineTotal}
          )
        `;
      }

      // Automatically record in invoices table
      await sql`
        INSERT INTO invoices (
          company_id, invoice_number, invoice_date, sale_id, taxable_total,
          cgst_total, sgst_total, igst_total, tax_total, grand_total, is_finalized,
          series_key, party_type, billing_type, is_manual_number
        ) VALUES (
          ${compId}, ${invNo}, ${sale_date || 'NOW()'}, ${saleId}, ${taxableSum},
          ${cgstSum}, ${sgstSum}, ${igstSum}, ${totalTax}, ${computedGrandTotal}, true,
          ${customSeriesKey}, ${normalizePartyType(req.body.party_type || 'all')}, ${effCustomBilling}, ${isManualCustomNo}
        )
      `;

      let fullCustomSale = newCustomSale[0];
      try {
        const compDet = await sql`
          SELECT name as company_name, gstin as company_gstin, hsn_code as company_hsn,
                 address as company_address, city as company_city, state as company_state,
                 pincode as company_pincode, state_code as company_state_code,
                 phone as company_phone, email as company_email, website as company_website,
                 logo_data as company_logo, bank_name, bank_account, bank_ifsc, bank_branch
          FROM companies WHERE id = ${compId}
        `;
        if (compDet.length > 0) fullCustomSale = { ...fullCustomSale, ...compDet[0] };
      } catch (_) {}

      await safeEmitNotification(sql, {
        companyId: compId,
        companyName: fullCustomSale?.company_name || null,
        roles: ["storeadmin", "sales", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: computedGrandTotal >= 100000 ? "high" : "medium",
        module: "sales",
        category: "custom_invoice_created",
        icon: "🧾",
        title: `Custom Invoice #${invNo} (₹${Number(computedGrandTotal).toLocaleString("en-IN")})`,
        message: `Billed to ${customer_name || "Customer"} by @${user.username}.`,
        targetRoute: "sales_invoices",
        referenceType: "sales",
        referenceId: saleId
      });

      return res.status(200).json({
        success: true,
        sale_id: saleId,
        invoice_number: invNo,
        sale: fullCustomSale,
        items: items,
        message: "Custom Invoice created successfully!"
      });
    }

    // ═══════════════ ADD PART / FULL PAYMENT & SETTLEMENT DISCOUNT ═══════════════
    else if (action === "add-payment") {
      const {
        sale_id, payment_date, payment_mode, bank_sub_type, transaction_ref,
        cheque_dd_no, cheque_dd_date, receiving_bank, bank_account_id, amount, notes,
        split_payments, denominations, discount_amount, discount_type, discount_value
      } = req.body;

      const splitList = (Array.isArray(split_payments) ? split_payments : [])
        .map(p => ({
          payment_mode: String(p.payment_mode || 'cash').toLowerCase().trim(),
          amount: Math.round(parseFloat(p.amount || 0) * 100) / 100,
          bank_sub_type: p.bank_sub_type ? String(p.bank_sub_type).trim() : null,
          transaction_ref: p.transaction_ref ? String(p.transaction_ref).trim() : (p.utr_number ? String(p.utr_number).trim() : null),
          cheque_dd_no: p.cheque_dd_no ? String(p.cheque_dd_no).trim() : null,
          cheque_dd_date: p.cheque_dd_date || null,
          receiving_bank: p.receiving_bank ? String(p.receiving_bank).trim() : null,
          bank_account_id: p.bank_account_id ? parseInt(p.bank_account_id) : null,
          notes: p.notes ? String(p.notes).trim() : null
        }))
        .filter(p => p.amount > 0);

      const payAmount = splitList.length > 0
        ? splitList.reduce((s, p) => s + p.amount, 0)
        : Math.max(0, parseFloat(amount || 0));

      const discAmount = Math.max(0, parseFloat(discount_amount || 0));
      const discType = discount_type || 'flat';
      const discVal = parseFloat(discount_value || 0);

      if (!sale_id || (payAmount <= 0 && discAmount <= 0)) {
        return res.status(400).json({ error: "Sale ID and valid payment amount or settlement discount required" });
      }

      const saleArr = await sql`SELECT * FROM sales WHERE id = ${parseInt(sale_id)}`;
      if (saleArr.length === 0) return res.status(404).json({ error: "Sale not found" });

      const sale = saleArr[0];
      if (sale.cancelled === true || String(sale.status || '').toLowerCase() === 'cancelled') {
        return res.status(400).json({ error: "Cannot record payment: This invoice / sale has been cancelled." });
      }
      const linkedCancelledInv = await sql`
        SELECT id FROM invoices WHERE sale_id = ${sale.id} AND COALESCE(cancelled, false) = true LIMIT 1
      `.catch(() => []);
      if (linkedCancelledInv.length > 0) {
        return res.status(400).json({ error: "Cannot record payment: Linked Tax Invoice has been cancelled." });
      }
      if (!(await canUserEditCompanyRecord(sql, user, sale.company_id))) {
        return res.status(403).json({ error: "Access denied. Cannot record payment for another company's sale." });
      }

      // Auto-migrate sale_payments and sales/invoices columns if missing
      try {
        await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS bank_account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL`;
        await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(50)`;
        await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS denominations JSONB DEFAULT '{}'::jsonb`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(15,2) DEFAULT 0`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat'`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(15,2) DEFAULT 0`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat'`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0`;
      } catch (_) {
        try {
          await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS bank_account_id INT`;
          await sql`ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS denominations TEXT DEFAULT '{}'`;
        } catch (__) {}
      }

      let currentGrand = parseFloat(sale.grand_total || 0);

      // Process settlement discount & recalculate GST / Taxable breakdown if discount provided
      if (discAmount > 0) {
        const prevDisc = parseFloat(sale.discount_amount || 0);
        const totalDisc = Math.round((prevDisc + discAmount) * 100) / 100;
        const oldGrand = currentGrand;
        currentGrand = Math.max(0, Math.round((oldGrand - discAmount) * 100) / 100);
        const ratio = oldGrand > 0 ? (currentGrand / oldGrand) : 1;

        let updatedTaxable = Math.round((parseFloat(sale.taxable_amount || sale.total_amount || 0) * ratio) * 100) / 100;
        let updatedCgst = Math.round((parseFloat(sale.cgst || 0) * ratio) * 100) / 100;
        let updatedSgst = Math.round((parseFloat(sale.sgst || 0) * ratio) * 100) / 100;
        let updatedIgst = Math.round((parseFloat(sale.igst || 0) * ratio) * 100) / 100;
        let updatedTax = updatedCgst + updatedSgst + updatedIgst;

        if (Math.abs((updatedTaxable + updatedTax) - currentGrand) > 0.01 && currentGrand > 0 && updatedTaxable > 0) {
          updatedTaxable = Math.round((currentGrand - updatedTax) * 100) / 100;
        }

        // Update sales table with new totals and discount details
        await sql`
          UPDATE sales SET
            discount_amount = ${totalDisc},
            discount_type = ${discType},
            discount_value = ${discVal},
            grand_total = ${currentGrand},
            taxable_amount = ${updatedTaxable},
            tax_amount = ${updatedTax},
            cgst = ${updatedCgst},
            sgst = ${updatedSgst},
            igst = ${updatedIgst}
          WHERE id = ${sale.id}
          RETURNING id
        `;

        // Update invoices table if invoice was already raised
        try {
          await sql`
            UPDATE invoices SET
              discount_amount = ${totalDisc},
              discount_type = ${discType},
              discount_value = ${discVal},
              grand_total = ${currentGrand},
              taxable_total = ${updatedTaxable},
              tax_total = ${updatedTax},
              cgst_total = ${updatedCgst},
              sgst_total = ${updatedSgst},
              igst_total = ${updatedIgst}
            WHERE sale_id = ${sale.id}
            RETURNING id
          `;
        } catch (invErr) {
          console.warn("Could not update invoice totals on settlement discount:", invErr.message);
        }

        // Scale sale_items proportionally
        try {
          const saleItems = await sql`SELECT * FROM sale_items WHERE sale_id = ${sale.id}`;
          for (const item of saleItems) {
            const itmTaxable = Math.round((parseFloat(item.taxable_value || 0) * ratio) * 100) / 100;
            const itmCgst = Math.round((parseFloat(item.cgst || 0) * ratio) * 100) / 100;
            const itmSgst = Math.round((parseFloat(item.sgst || 0) * ratio) * 100) / 100;
            const itmIgst = Math.round((parseFloat(item.igst || 0) * ratio) * 100) / 100;
            const itmTotal = Math.round((parseFloat(item.total || 0) * ratio) * 100) / 100;
            const qty = parseInt(item.quantity, 10) || 1;
            const itmRate = Math.round((itmTaxable / qty) * 100) / 100;

            await sql`
              UPDATE sale_items SET
                taxable_value = ${itmTaxable},
                cgst = ${itmCgst},
                sgst = ${itmSgst},
                igst = ${itmIgst},
                total = ${itmTotal},
                rate = ${itmRate}
              WHERE id = ${item.id}
            `;
          }
        } catch (itemErr) {
          console.warn("Could not scale sale_items on settlement discount:", itemErr.message);
        }
      }

      let newPay = null;

      // Record payment in sale_payments safely if payAmount > 0
      if (payAmount > 0) {
        if (splitList.length > 0) {
          for (let idx = 0; idx < splitList.length; idx++) {
            const sp = splitList[idx];
            const spDenom = sp.denominations || (sp.payment_mode === 'cash' ? denominations : null);
            const newRcptNo = await getNextFamilyReceiptNumber(sql, sale.company_id);
            const inserted = await recordSalePaymentSafely(sql, {
              compId: sale.company_id,
              saleId: sale.id,
              invDateVal: payment_date || 'NOW()',
              paymentMode: sp.payment_mode || 'cash',
              bankSubType: sp.bank_sub_type || null,
              transRef: sp.transaction_ref || null,
              chequeDdNo: sp.cheque_dd_no || null,
              chequeDdDate: sp.cheque_dd_date || null,
              receivingBank: sp.receiving_bank || null,
              bankAccountId: sp.bank_account_id ? parseInt(sp.bank_account_id) : null,
              amount: sp.amount,
              cashierId: user.id,
              notes: sp.notes || (sp.payment_mode.toUpperCase() + ' payment collected'),
              rcptNo: newRcptNo,
              denomObj: spDenom
            });
            if (!newPay) newPay = inserted;
          }
        } else {
          const singleDenom = (payment_mode === 'cash' || !payment_mode) ? denominations : null;
          const newRcptNo = await getNextFamilyReceiptNumber(sql, sale.company_id);
          newPay = await recordSalePaymentSafely(sql, {
            compId: sale.company_id,
            saleId: sale.id,
            invDateVal: payment_date || 'NOW()',
            paymentMode: payment_mode || 'cash',
            bankSubType: bank_sub_type || null,
            transRef: transaction_ref || null,
            chequeDdNo: cheque_dd_no || null,
            chequeDdDate: cheque_dd_date || null,
            receivingBank: receiving_bank || null,
            bankAccountId: bank_account_id ? parseInt(bank_account_id) : null,
            amount: payAmount,
            cashierId: user.id,
            notes: notes || (discAmount > 0 ? `Payment collected with ₹${discAmount.toFixed(2)} settlement discount` : 'Part/Full payment collected'),
            rcptNo: newRcptNo,
            denomObj: singleDenom
          });
          if (singleDenom) {
            const sJson = JSON.stringify(singleDenom);
            try { await sql`UPDATE sales SET denominations = ${sJson}::jsonb WHERE id = ${sale.id}`; }
            catch (_) {
              try { await sql`UPDATE sales SET denominations = ${sJson} WHERE id = ${sale.id}`; } catch (__) {}
            }
          }
        }
      }

      // Recalculate total payments strictly from sale_payments table
      const sumRes = await sql`
        SELECT COALESCE(SUM(amount), 0) as total_paid FROM sale_payments WHERE sale_id = ${sale.id}
      `;
      const totalPaid = parseFloat(sumRes[0].total_paid);
      const grandTotal = currentGrand;
      const newPending = Math.max(0, Math.round((grandTotal - totalPaid) * 100) / 100);

      let newStatus = 'unpaid';
      if (newPending <= 0.01) newStatus = 'paid';
      else if (totalPaid > 0) newStatus = 'partially_paid';

      await sql`
        UPDATE sales SET
          paid_amount = ${totalPaid},
          pending_amount = ${newPending},
          payment_status = ${newStatus}
        WHERE id = ${sale.id}
      `;

      // Trigger DLT SMS customer notification log
      const custPhone = sale.cell_phone || sale.phone;
      if (custPhone && payAmount > 0) {
        try {
          const modeStr = String(payment_mode || (splitList[0] ? splitList[0].payment_mode : 'payment')).toUpperCase();
          const smsText = `Dear ${sale.customer_name || 'Customer'}, received payment of Rs.${payAmount.toFixed(2)} via ${modeStr} for Invoice #${sale.challan_number || sale.id}. Remaining pending balance: Rs.${newPending.toFixed(2)}. Thank you!`;
          await sql`
            INSERT INTO sms_logs (company_id, phone, message_text, status, provider_response)
            VALUES (${sale.company_id}, ${custPhone}, ${smsText}, 'delivered', 'DLT_STATUS_SUCCESS_200')
          `;
        } catch (smsErr) {}
      }

      const succMsg = payAmount > 0
        ? `Payment of ₹${payAmount.toFixed(2)}${discAmount > 0 ? ` with ₹${discAmount.toFixed(2)} discount` : ''} recorded successfully!`
        : `Settlement discount of ₹${discAmount.toFixed(2)} applied successfully!`;

      await safeEmitNotification(sql, {
        companyId: sale.company_id,
        roles: ["storeadmin", "sales", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: discAmount > 0 ? "high" : "medium",
        module: "sales",
        category: "sale_payment_received",
        icon: "💳",
        title: payAmount > 0
          ? `Payment Collected: ₹${payAmount.toLocaleString("en-IN")} (${sale.customer_name || "Customer"})`
          : `Settlement Discount Applied: ₹${discAmount.toLocaleString("en-IN")}`,
        message: `${sale.challan_number ? `DC #${sale.challan_number}` : `Order #${sale.id}`} • Remaining Due: ₹${newPending.toLocaleString("en-IN")}.`,
        targetRoute: "sales_receipts",
        referenceType: "sales",
        referenceId: sale.id
      });

      return res.status(200).json({
        success: true,
        payment: newPay || null,
        total_paid: totalPaid,
        pending_amount: newPending,
        status: newStatus,
        discount_amount: discAmount,
        grand_total: currentGrand,
        message: succMsg
      });
    }

    // ═══════════════ PENDING DCS LIST (Waiting for Tax Invoice) ═══════════════
    else if (action === "pending-dcs") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = buildSafeIlikePattern(req);
      const skuPat = buildSafeIlikePattern(String(req.query.sku_q || '').trim());
      const fromDate = toSafeDateStr(req.query.from_date);
      const toDate = toSafeDateStr(req.query.to_date);
      const deliveryStatus = String(req.query.delivery_status || 'all').toLowerCase().trim();
      const cId = isAll ? null : toSafeInt(compQuery);

      const pendingRowsPromise = sql`
        SELECT s.*,
               COALESCE(s.customer_name, cust.name, 'Counter Customer') as customer_name,
               s.cell_phone, c.name as company_name,
               u_mod.username as modified_by_username
        FROM sales s
        LEFT JOIN customers cust ON s.customer_id = cust.id
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, s.created_by)
        WHERE (${isAll} OR s.company_id = ${cId})
          AND (s.is_custom IS NOT TRUE OR s.is_custom = false)
          AND (s.invoice_number IS NULL OR s.invoice_number = '' OR NOT EXISTS (SELECT 1 FROM invoices i WHERE i.sale_id = s.id))
          AND (${fromDate === null} OR COALESCE(s.sale_date, s.created_at)::date >= ${fromDate}::date)
          AND (${toDate === null} OR COALESCE(s.sale_date, s.created_at)::date <= ${toDate}::date)
          AND (
            ${deliveryStatus === 'all'}
            OR (${deliveryStatus === 'delivered'} AND NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NOT NULL AND LOWER(TRIM(s.challan_number)) != 'null')
            OR (${deliveryStatus === 'pending'} AND (NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NULL OR LOWER(TRIM(s.challan_number)) = 'null'))
          )
          AND (
            ${skuPat === null}
            OR EXISTS (
              SELECT 1 FROM sale_items si
              LEFT JOIN products p ON si.product_id = p.id
              WHERE si.sale_id = s.id AND (
                COALESCE(p.sku, '') ILIKE ${skuPat}
                OR ('SKU-' || si.product_id::text) ILIKE ${skuPat}
                OR COALESCE(p.name, '') ILIKE ${skuPat}
                OR COALESCE(si.description, '') ILIKE ${skuPat}
                OR COALESCE(p.brand, '') ILIKE ${skuPat}
                OR COALESCE(p.model, '') ILIKE ${skuPat}
                OR COALESCE(si.serial_number, '') ILIKE ${skuPat}
              )
            )
          )
          AND (
            ${searchPat === null}
            OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
            OR s.id::text ILIKE ${searchPat}
            OR COALESCE(s.customer_name, cust.name, '') ILIKE ${searchPat}
            OR COALESCE(s.cell_phone, cust.phone, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
            OR COALESCE(s.supply_type, '') ILIKE ${searchPat}
            OR EXISTS (
              SELECT 1 FROM sale_items si
              LEFT JOIN products p ON si.product_id = p.id
              WHERE si.sale_id = s.id AND (
                COALESCE(p.sku, '') ILIKE ${searchPat}
                OR ('SKU-' || si.product_id::text) ILIKE ${searchPat}
                OR COALESCE(p.name, '') ILIKE ${searchPat}
                OR COALESCE(si.description, '') ILIKE ${searchPat}
                OR COALESCE(p.brand, '') ILIKE ${searchPat}
                OR COALESCE(p.model, '') ILIKE ${searchPat}
                OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
              )
            )
          )
        ORDER BY s.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, pendingRows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM sales s
              LEFT JOIN customers cust ON s.customer_id = cust.id
              LEFT JOIN companies c ON s.company_id = c.id
              WHERE (${isAll} OR s.company_id = ${cId})
                AND (s.is_custom IS NOT TRUE OR s.is_custom = false)
                AND (s.invoice_number IS NULL OR s.invoice_number = '' OR NOT EXISTS (SELECT 1 FROM invoices i WHERE i.sale_id = s.id))
                AND (${fromDate === null} OR COALESCE(s.sale_date, s.created_at)::date >= ${fromDate}::date)
                AND (${toDate === null} OR COALESCE(s.sale_date, s.created_at)::date <= ${toDate}::date)
                AND (
                  ${deliveryStatus === 'all'}
                  OR (${deliveryStatus === 'delivered'} AND NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NOT NULL AND LOWER(TRIM(s.challan_number)) != 'null')
                  OR (${deliveryStatus === 'pending'} AND (NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NULL OR LOWER(TRIM(s.challan_number)) = 'null'))
                )
                AND (
                  ${skuPat === null}
                  OR EXISTS (
                    SELECT 1 FROM sale_items si
                    LEFT JOIN products p ON si.product_id = p.id
                    WHERE si.sale_id = s.id AND (
                      COALESCE(p.sku, '') ILIKE ${skuPat}
                      OR ('SKU-' || si.product_id::text) ILIKE ${skuPat}
                      OR COALESCE(p.name, '') ILIKE ${skuPat}
                      OR COALESCE(si.description, '') ILIKE ${skuPat}
                      OR COALESCE(p.brand, '') ILIKE ${skuPat}
                      OR COALESCE(p.model, '') ILIKE ${skuPat}
                      OR COALESCE(si.serial_number, '') ILIKE ${skuPat}
                    )
                  )
                )
                AND (
                  ${searchPat === null}
                  OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
                  OR s.id::text ILIKE ${searchPat}
                  OR COALESCE(s.customer_name, cust.name, '') ILIKE ${searchPat}
                  OR COALESCE(s.cell_phone, cust.phone, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR COALESCE(s.supply_type, '') ILIKE ${searchPat}
                  OR EXISTS (
                    SELECT 1 FROM sale_items si
                    LEFT JOIN products p ON si.product_id = p.id
                    WHERE si.sale_id = s.id AND (
                      COALESCE(p.sku, '') ILIKE ${searchPat}
                      OR ('SKU-' || si.product_id::text) ILIKE ${searchPat}
                      OR COALESCE(p.name, '') ILIKE ${searchPat}
                      OR COALESCE(si.description, '') ILIKE ${searchPat}
                      OR COALESCE(p.brand, '') ILIKE ${searchPat}
                      OR COALESCE(p.model, '') ILIKE ${searchPat}
                      OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
                    )
                  )
                )
            `
          : Promise.resolve(null),
        pendingRowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      // Batch-fetch payment sums + item summaries in parallel ONLY for the returned page slice
      const pendingSaleIds = pendingRows.map(r => parseInt(r.id, 10)).filter(n => !isNaN(n) && n > 0);
      const [paySums] = await Promise.all([
        pendingSaleIds.length > 0
          ? sql`SELECT sale_id, SUM(amount)::numeric as paid_sum FROM sale_payments WHERE sale_id = ANY(${pendingSaleIds}) GROUP BY sale_id`.catch(() => [])
          : Promise.resolve([]),
        attachSaleItemsSummary(sql, pendingRows, 'id')
      ]);
      const payMap = new Map((paySums || []).map(p => [parseInt(p.sale_id, 10), p.paid_sum]));
      pendingRows.forEach(r => {
        if (payMap.has(r.id)) r.paid_amount = payMap.get(r.id);
        else r.paid_amount = r.paid_amount ?? 0;
      });
      hydrateActorUsernames(pendingRows);
      return res.status(200).json({
        success: true,
        sales: pendingRows,
        pending_dcs: pendingRows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ RAISE TAX INVOICE FOR A DC ═══════════════
    else if (action === "raise-invoice") {
      const { sale_id, invoice_date, custom_grand_total, custom_taxable_amount, editable_grand_total, editable_taxable_amount, item_serials, terms_conditions } = req.body;
      if (!sale_id) return res.status(400).json({ error: "Sale ID is required to raise Tax Invoice" });

      const sRows = await sql`SELECT * FROM sales WHERE id = ${parseInt(sale_id)}`;
      if (sRows.length === 0) return res.status(404).json({ error: "Sale / Delivery Challan not found" });

      const sale = sRows[0];
      if (sale.cancelled === true || String(sale.status || '').toLowerCase() === 'cancelled') {
        return res.status(400).json({ error: "Cannot raise Tax Invoice: This order / sale has been cancelled." });
      }
      const compId = sale.company_id;

      // Update item serial / chassis numbers in sale_items if provided
      if (item_serials && Array.isArray(item_serials)) {
        for (const itm of item_serials) {
          if (itm && itm.id) {
            const snVal = itm.serial_number ? String(itm.serial_number).trim() : null;
            await sql`
              UPDATE sale_items 
              SET serial_number = ${snVal}
              WHERE id = ${parseInt(itm.id)} AND sale_id = ${sale.id}
            `;
          }
        }
      }

      // Auto-migrate missing columns on invoices and sales tables to avoid DB schema errors
      try {
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100);`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS invoice_date DATE;`;
        await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS dc_grand_total NUMERIC(12,2);`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS dc_rate NUMERIC(12,2);`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS dc_taxable_value NUMERIC(12,2);`;
        await sql`ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS dc_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_finalized BOOLEAN DEFAULT true;`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'generated';`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_id INT;`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS taxable_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cgst_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sgst_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS igst_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tax_total NUMERIC(12,2);`;
        await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS grand_total NUMERIC(12,2);`;
      } catch (e) {}

      const invDate = invoice_date || sale.sale_date || new Date().toISOString().split('T')[0];

      // Check if invoice already raised for this DC
      const existingInv = await sql`SELECT id, invoice_number FROM invoices WHERE sale_id = ${sale.id}`;
      if (existingInv.length > 0 && existingInv[0].invoice_number) {
        const invNo = existingInv[0].invoice_number;
        const overrideTerms = (terms_conditions !== undefined && terms_conditions !== null && String(terms_conditions).trim() !== '') ? String(terms_conditions).trim() : null;
        await sql`
          UPDATE sales SET
            invoice_number = ${invNo},
            invoice_date = ${invDate},
            terms_conditions = COALESCE(${overrideTerms}, terms_conditions)
          WHERE id = ${sale.id}
        `;

        const fullSale = await sql`
          SELECT s.*, c.name as company_name, c.gstin as company_gstin, c.hsn_code as company_hsn,
                 c.address as company_address, c.city as company_city, c.state as company_state,
                 c.pincode as company_pincode, c.state_code as company_state_code,
                 c.phone as company_phone, c.email as company_email, c.website as company_website,
                 c.logo_data as company_logo,
                 c.bank_name, c.bank_account, c.bank_ifsc, c.bank_branch,
                 cust.name as cust_name, cust.phone as cust_phone
          FROM sales s
          LEFT JOIN companies c ON s.company_id = c.id
          LEFT JOIN customers cust ON s.customer_id = cust.id
          WHERE s.id = ${sale.id}
        `;
        const items = await sql`
          SELECT si.*, p.name as product_name, p.brand, p.model, p.hsn_sac
          FROM sale_items si
          LEFT JOIN products p ON si.product_id = p.id
          WHERE si.sale_id = ${sale.id}
        `;
        const payments = await sql`
          SELECT sp.*, u.username as cashier_name
          FROM sale_payments sp
          LEFT JOIN users u ON sp.cashier_id = u.id
          WHERE sp.sale_id = ${sale.id}
          ORDER BY sp.payment_date ASC, sp.id ASC
        `;

        return res.status(200).json({
          success: true,
          message: `Tax Invoice #${invNo} raised successfully!`,
          invoice_number: invNo,
          sale: fullSale[0] || sale,
          items: items,
          payments: payments
        });
      }

      await ensureInvoiceSeriesSchema(sql);

      const effPartyType = normalizePartyType(req.body.party_type || sale.party_type || 'customer');
      const effBillingType = normalizeBillingType(req.body.billing_type || sale.supply_type || 'Direct Sale');
      const forcedSeriesKey = user.role === "superadmin" ? (req.body.series_key || null) : null;

      // Sequential invoice number scoped by Party Type & Billing Type (and family GSTIN)
      let invSeqRes = await getNextFamilyInvoiceNumber(sql, compId, invDate, {
        partyType: effPartyType,
        billingType: effBillingType,
        forcedSeriesKey
      });
      let invNo = invSeqRes.invNo;
      let resolvedSeriesKey = invSeqRes.seriesKey || 'all::all';
      let isManualNum = false;

      if (user.role === "superadmin" && req.body.custom_invoice_number && String(req.body.custom_invoice_number).trim() !== '') {
        const manualInv = String(req.body.custom_invoice_number).trim();
        const dupManual = await sql`
          SELECT id FROM invoices WHERE company_id = ${compId} AND invoice_number = ${manualInv} LIMIT 1
        `;
        if (dupManual.length > 0) {
          return res.status(400).json({ error: `Invoice number '${manualInv}' already exists in this company.` });
        }
        invNo = manualInv;
        isManualNum = true;
      }

      let taxableTotal = parseFloat(sale.taxable_amount || sale.total_amount || 0);
      let taxTotal = parseFloat(sale.tax_amount || 0);
      let grandTotal = parseFloat(sale.grand_total || 0);
      let cgstTotal = parseFloat(sale.cgst || 0);
      let sgstTotal = parseFloat(sale.sgst || 0);
      let igstTotal = parseFloat(sale.igst || 0);

      // Handle Department Subsidy / Subcity Scheme custom grand total override if provided
      const customGrandVal = custom_grand_total || editable_grand_total || custom_taxable_amount || editable_taxable_amount;
      const supplyStr = (sale.supply_type || '').toLowerCase();
      const isSubsidy = supplyStr.includes('sub') || supplyStr.includes('dept') || supplyStr.includes('scheme');

      if (isSubsidy && customGrandVal && !isNaN(parseFloat(customGrandVal)) && parseFloat(customGrandVal) > 0) {
        const newGrand = parseFloat(customGrandVal);
        const oldGrand = grandTotal > 0 ? grandTotal : (taxableTotal + taxTotal);
        const ratio = oldGrand > 0 ? (newGrand / oldGrand) : 1;

        const originalDcGrand = sale.dc_grand_total || sale.grand_total || oldGrand;

        taxableTotal = Math.round((taxableTotal * ratio) * 100) / 100;
        cgstTotal = Math.round((cgstTotal * ratio) * 100) / 100;
        sgstTotal = Math.round((sgstTotal * ratio) * 100) / 100;
        igstTotal = Math.round((igstTotal * ratio) * 100) / 100;
        taxTotal = cgstTotal + sgstTotal + igstTotal;
        grandTotal = newGrand;

        // Update sales table with the overridden amounts as well as storing original dc_grand_total
        await sql`
          UPDATE sales SET
            dc_grand_total = COALESCE(dc_grand_total, ${originalDcGrand}),
            taxable_amount = ${taxableTotal},
            tax_amount = ${taxTotal},
            cgst = ${cgstTotal},
            sgst = ${sgstTotal},
            igst = ${igstTotal},
            grand_total = ${grandTotal}
          WHERE id = ${sale.id}
        `;

        // Update sale_items with scaled rates while preserving original dc_rate, dc_taxable_value, dc_total
        const saleItems = await sql`SELECT * FROM sale_items WHERE sale_id = ${sale.id}`;
        for (const item of saleItems) {
          const itemOldRate = parseFloat(item.rate || 0);
          const itemOldTaxable = parseFloat(item.taxable_value || (itemOldRate * (item.quantity || 1)));
          const itemOldCgst = parseFloat(item.cgst || 0);
          const itemOldSgst = parseFloat(item.sgst || 0);
          const itemOldIgst = parseFloat(item.igst || 0);
          const itemOldTotal = parseFloat(item.total || (itemOldTaxable + itemOldCgst + itemOldSgst + itemOldIgst));

          const newRate = Math.round((itemOldRate * ratio) * 100) / 100;
          const newTaxable = Math.round((itemOldTaxable * ratio) * 100) / 100;
          const newCgst = Math.round((itemOldCgst * ratio) * 100) / 100;
          const newSgst = Math.round((itemOldSgst * ratio) * 100) / 100;
          const newIgst = Math.round((itemOldIgst * ratio) * 100) / 100;
          const newTotal = Math.round((itemOldTotal * ratio) * 100) / 100;

          await sql`
            UPDATE sale_items SET
              dc_rate = COALESCE(dc_rate, ${itemOldRate}),
              dc_taxable_value = COALESCE(dc_taxable_value, ${itemOldTaxable}),
              dc_total = COALESCE(dc_total, ${itemOldTotal}),
              rate = ${newRate},
              taxable_value = ${newTaxable},
              cgst = ${newCgst},
              sgst = ${newSgst},
              igst = ${newIgst},
              total = ${newTotal}
            WHERE id = ${item.id}
          `;
        }
      }

      // Insert into invoices (inheriting Dispatch & Vehicle details from linked sale/DC)
      await ensureInvoiceDispatchColumns(sql);
      const saleDelivNote = (sale.challan_number && String(sale.challan_number).trim() && String(sale.challan_number).toLowerCase() !== "null")
        ? `DC #${String(sale.challan_number).trim()}`
        : null;
      const saleDest = [sale.village, sale.mandal].map((x) => (x ? String(x).trim() : "")).filter(Boolean).join(", ") || null;
      await sql`
        INSERT INTO invoices (
          company_id, invoice_number, invoice_date, sale_id, customer_id, taxable_total,
          cgst_total, sgst_total, igst_total, tax_total, grand_total, is_finalized,
          discount_amount, discount_type, discount_value,
          series_key, party_type, billing_type, is_manual_number,
          motor_vehicle_no, dispatched_through, destination, delivery_note, delivery_note_date
        ) VALUES (
          ${compId}, ${invNo}, ${invDate}, ${sale.id},
          ${sale.customer_id ? parseInt(sale.customer_id) : null}, ${taxableTotal}, ${cgstTotal}, ${sgstTotal},
          ${igstTotal}, ${taxTotal}, ${grandTotal}, true,
          ${parseFloat(sale.discount_amount || 0)}, ${sale.discount_type || 'flat'}, ${parseFloat(sale.discount_value || 0)},
          ${resolvedSeriesKey}, ${effPartyType}, ${effBillingType}, ${isManualNum},
          ${sale.transporter_vehicle_no || null}, ${sale.transporter_name || null}, ${saleDest}, ${saleDelivNote}, ${sale.sale_date || null}
        )
        RETURNING id
      `;

      // Update sales table with invoice_number and invoice_date (and party/supply type & optional terms if updated)
      const overrideTermsNew = (terms_conditions !== undefined && terms_conditions !== null && String(terms_conditions).trim() !== '') ? String(terms_conditions).trim() : null;
      await sql`
        UPDATE sales SET
          invoice_number = ${invNo},
          invoice_date = ${invDate},
          party_type = ${effPartyType},
          supply_type = ${effBillingType},
          terms_conditions = COALESCE(${overrideTermsNew}, terms_conditions)
        WHERE id = ${sale.id}
        RETURNING id
      `;

      let raisedWrRows = [];
      try {
        await sql`
          UPDATE warranty_replacements SET
            new_invoice_number = ${invNo},
            replacement_status = 'billed',
            replacement_billed_at = COALESCE(replacement_billed_at, NOW())
          WHERE new_sale_id = ${sale.id}
        `;
        try {
          await sql`
            UPDATE warranty_replacements SET
              modified_by = ${user.id},
              modified_by_name = ${user.username},
              modified_at = CURRENT_TIMESTAMP
            WHERE new_sale_id = ${sale.id}
          `;
        } catch (_) {}
        raisedWrRows = await sql`
          SELECT wr.*, COALESCE(wr.replaced_product_name, p.name) as replaced_product_name,
                 COALESCE(wr.replaced_sku, p.sku) as replaced_sku,
                 COALESCE(wr.replaced_brand, p.brand) as replaced_brand,
                 COALESCE(wr.replaced_model, p.model) as replaced_model
          FROM warranty_replacements wr
          LEFT JOIN products p ON wr.replaced_product_id = p.id
          WHERE wr.new_sale_id = ${sale.id}
        `;
      } catch (_) {}

      // Fetch updated sale details and items for printing
      const fullSale = await sql`
        SELECT s.*, c.name as company_name, c.gstin as company_gstin, c.hsn_code as company_hsn,
               c.address as company_address, c.city as company_city, c.state as company_state,
               c.pincode as company_pincode, c.state_code as company_state_code,
               c.phone as company_phone, c.email as company_email, c.website as company_website,
               c.logo_data as company_logo,
               c.bank_name, c.bank_account, c.bank_ifsc, c.bank_branch,
               cust.name as cust_name, cust.phone as cust_phone
        FROM sales s
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN customers cust ON s.customer_id = cust.id
        WHERE s.id = ${sale.id}
      `;

      const items = await sql`
        SELECT si.*, p.name as product_name, p.brand, p.model, p.hsn_sac
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ${sale.id}
      `;

      const payments = await sql`
        SELECT sp.*, u.username as cashier_name
        FROM sale_payments sp
        LEFT JOIN users u ON sp.cashier_id = u.id
        WHERE sp.sale_id = ${sale.id}
        ORDER BY sp.payment_date ASC, sp.id ASC
      `;

      await safeEmitNotification(sql, {
        companyId: sale.company_id,
        companyName: fullSale[0]?.company_name || null,
        roles: ["storeadmin", "sales", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "sales",
        category: "tax_invoice_raised",
        icon: "🧾",
        title: `Tax Invoice #${invNo} Raised`,
        message: `Customer: ${fullSale[0]?.customer_name || sale.customer_name || "Walk-in"} • Total: ₹${Number(sale.grand_total || 0).toLocaleString("en-IN")}.`,
        targetRoute: "sales_invoices",
        referenceType: "sales",
        referenceId: sale.id
      });

      if (fullSale[0]) {
        fullSale[0].warranty_replacements = raisedWrRows;
      }

      return res.status(200).json({
        success: true,
        message: `Tax Invoice #${invNo} raised successfully!`,
        invoice_number: invNo,
        sale: fullSale[0],
        items: items,
        payments: payments,
        warranty_replacements: raisedWrRows
      });
    }

    // ═══════════════ RAISE DELIVERY CHALLAN ON DEMAND ═══════════════
    else if (action === "raise-dc") {
      const { sale_id, dc_date, transporter_name, transporter_vehicle_no, delivery_notes, item_serials } = req.body;
      if (!sale_id) return res.status(400).json({ error: "Sale ID is required to raise Delivery Challan" });

      const sRows = await sql`SELECT * FROM sales WHERE id = ${parseInt(sale_id)}`;
      if (sRows.length === 0) return res.status(404).json({ error: "Order / Sale not found" });

      const sale = sRows[0];
      if (sale.cancelled === true || String(sale.status || '').toLowerCase() === 'cancelled') {
        return res.status(400).json({ error: "Cannot issue Delivery Challan: This order / sale has been cancelled." });
      }
      const linkedCancelledInvDc = await sql`
        SELECT id FROM invoices WHERE sale_id = ${sale.id} AND COALESCE(cancelled, false) = true LIMIT 1
      `.catch(() => []);
      if (linkedCancelledInvDc.length > 0) {
        return res.status(400).json({ error: "Cannot issue Delivery Challan: Linked Tax Invoice has been cancelled." });
      }
      const compId = sale.company_id;

      // Permission guard:
      // If no Tax Invoice raised: employees can ONLY raise DC directly if there is NO pending balance (full payment).
      // If Tax Invoice is already raised: employees can raise DC if pending balance is <= ₹10,000.
      if (user.role !== "superadmin") {
        const invRows = await sql`
          SELECT id, invoice_number FROM invoices 
          WHERE sale_id = ${sale.id}
          LIMIT 1
        `;
        const hasInvoice = Boolean((sale.invoice_number && sale.invoice_number.trim() !== '') || (invRows.length > 0 && invRows[0].invoice_number));

        const paySum = await sql`
          SELECT COALESCE(SUM(amount), 0) as total_paid 
          FROM sale_payments 
          WHERE sale_id = ${sale.id}
        `;
        const totalPaid = parseFloat(paySum[0]?.total_paid || sale.paid_amount || 0);
        const grandTotal = parseFloat(sale.grand_total || 0);
        const pendingBalance = Math.max(0, grandTotal - totalPaid);

        if (!hasInvoice) {
          if (pendingBalance > 0.01) {
            return res.status(400).json({
              error: `Delivery Challan cannot be issued without raising Tax Invoice when there is an outstanding balance of ₹${pendingBalance.toFixed(2)}. Full payment of the bill is required to issue DC directly without an invoice. (Only Superadmin can bypass).`
            });
          }
        } else {
          if (pendingBalance > 10000) {
            return res.status(400).json({
              error: `Delivery Challan cannot be issued with an outstanding balance of ₹${pendingBalance.toFixed(2)}. Employees can only issue DC if the pending balance is ₹10,000 or less. (Only Superadmin can bypass).`
            });
          }
        }
      }

      let dcNo = sale.challan_number;
      if (!dcNo || dcNo === "" || dcNo === "null") {
        dcNo = await getNextFamilyDcNumber(sql, compId);
      }

      const dcDateVal = dc_date || sale.sale_date || new Date().toISOString().split('T')[0];

      await ensureInvoiceDispatchColumns(sql);
      await sql`
        UPDATE sales SET
          challan_number = ${dcNo},
          sale_date = COALESCE(sale_date, ${dcDateVal}),
          transporter_name = COALESCE(${transporter_name || null}, transporter_name),
          transporter_vehicle_no = COALESCE(${transporter_vehicle_no || null}, transporter_vehicle_no)
        WHERE id = ${sale.id}
        RETURNING id
      `;
      await sql`
        UPDATE invoices SET
          motor_vehicle_no = COALESCE(NULLIF(TRIM(motor_vehicle_no), ''), ${transporter_vehicle_no || sale.transporter_vehicle_no || null}),
          dispatched_through = COALESCE(NULLIF(TRIM(dispatched_through), ''), ${transporter_name || sale.transporter_name || null}),
          delivery_note = COALESCE(NULLIF(TRIM(delivery_note), ''), ${`DC #${dcNo}`}),
          delivery_note_date = COALESCE(delivery_note_date, ${dcDateVal})
        WHERE sale_id = ${sale.id}
      `.catch(() => {});

      // Update item serial / chassis numbers in sale_items if provided
      if (item_serials && Array.isArray(item_serials)) {
        for (const itm of item_serials) {
          if (itm && itm.id) {
            const snVal = itm.serial_number ? String(itm.serial_number).trim() : null;
            await sql`
              UPDATE sale_items 
              SET serial_number = ${snVal}
              WHERE id = ${parseInt(itm.id)} AND sale_id = ${sale.id}
            `;
          }
        }
      }

      const fullSale = await sql`
        SELECT s.*, c.name as company_name, c.gstin as company_gstin, c.hsn_code as company_hsn,
               c.address as company_address, c.city as company_city, c.state as company_state,
               c.pincode as company_pincode, c.state_code as company_state_code,
               c.phone as company_phone, c.email as company_email, c.website as company_website,
               c.logo_data as company_logo,
               c.bank_name, c.bank_account, c.bank_ifsc, c.bank_branch,
               COALESCE(s.customer_name, cust.name) as cust_name,
               COALESCE(s.cell_phone, cust.phone) as cust_phone
        FROM sales s
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN customers cust ON s.customer_id = cust.id
        WHERE s.id = ${sale.id}
      `;

      const items = await sql`
        SELECT si.*, p.name as product_name, p.brand, p.model, p.hsn_sac
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ${sale.id}
      `;

      const payments = await sql`
        SELECT sp.*, u.username as cashier_name
        FROM sale_payments sp
        LEFT JOIN users u ON sp.cashier_id = u.id
        WHERE sp.sale_id = ${sale.id}
        ORDER BY sp.payment_date ASC, sp.id ASC
      `;

      const dcDueAmt = parseFloat(sale.pending_amount || 0);
      await safeEmitNotification(sql, {
        companyId: compId,
        companyName: fullSale[0]?.company_name || null,
        roles: ["storeadmin", "sales", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: dcDueAmt > 0.01 ? "high" : "medium",
        module: "sales",
        category: "dc_raised",
        icon: "🚛",
        title: `Delivery Challan #${dcNo} Issued`,
        message: `Dispatched for ${fullSale[0]?.cust_name || sale.customer_name || "Customer"}${dcDueAmt > 0.01 ? ` (Balance Due: ₹${dcDueAmt.toLocaleString("en-IN")})` : ""}.`,
        targetRoute: "sales_invoices",
        referenceType: "sales",
        referenceId: sale.id
      });

      return res.status(200).json({
        success: true,
        message: `Delivery Challan #${dcNo} raised successfully!`,
        challan_number: dcNo,
        sale: fullSale[0] || sale,
        items: items,
        payments: payments
      });
    }

    // ═══════════════ INVOICES LIST ═══════════════
    else if (action === "invoices-list") {
      if (!global.__invoicesListBootSynced) {
        global.__invoicesListBootSynced = true;
        try {
          await ensureInvoiceSeriesSchema(sql);
          await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(15,2) DEFAULT 0;`;
          await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat';`;
          await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0;`;
          await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(15,2) DEFAULT 0;`;
          await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat';`;
          await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0;`;
        } catch (_) {}

        try {
          await sql`
            UPDATE sales s
            SET invoice_number = i.invoice_number,
                invoice_date = COALESCE(s.invoice_date, i.invoice_date)
            FROM invoices i
            WHERE i.sale_id = s.id
              AND (s.invoice_number IS NULL OR s.invoice_number = '' OR s.invoice_number != i.invoice_number)
          `;
        } catch (_) {}
      }

      if (req.query.resync === "true" || req.query.resequence === "true") {
        await resequenceInvoices(sql, isAll ? null : parseInt(compQuery));
      } else {
        try {
          const dupCheck = await sql`
            SELECT company_id, invoice_number FROM invoices 
            WHERE invoice_number IS NOT NULL AND invoice_number != ''
            GROUP BY company_id, invoice_number HAVING COUNT(*) > 1 LIMIT 1
          `;
          if (dupCheck.length > 0) {
            await resequenceInvoices(sql, dupCheck[0].company_id);
          }
        } catch (_) {}
      }

      try {
        const pg = parsePaginationParams(req, 10);
        const searchPat = buildSafeIlikePattern(req);
        const skuPat = buildSafeIlikePattern(String(req.query.sku_q || '').trim());
        const fromDate = toSafeDateStr(req.query.from_date);
        const toDate = toSafeDateStr(req.query.to_date);
        const deliveryStatus = String(req.query.delivery_status || 'all').toLowerCase().trim();
        const rawInvStatus = String(req.query.invoice_status || req.query.cancel_status || 'all').toLowerCase().trim();
        const invoiceStatus = ['cancelled', 'active'].includes(rawInvStatus) ? rawInvStatus : 'all';
        const cId = isAll ? null : toSafeInt(compQuery);

        let totalCount = 0;
        let summaryData = null;

        const rowsPromise = sql`
          SELECT i.*, s.challan_number, s.paid_amount, s.pending_amount, s.payment_status, s.payment_mode, s.is_custom, s.custom_type,
                 COALESCE(i.cancelled, s.cancelled, false) as is_cancelled,
                 COALESCE(NULLIF(TRIM(i.cancel_reason), ''), NULLIF(TRIM(s.cancel_reason), ''), '') as cancel_reason,
                 COALESCE(i.cancelled_at, s.cancelled_at) as cancelled_at,
                 COALESCE(NULLIF(TRIM(i.cancelled_by_name), ''), NULLIF(TRIM(s.cancelled_by_name), ''), '') as cancelled_by_name,
                 COALESCE(i.inventory_restored, s.inventory_restored, false) as inventory_restored,
                 COALESCE(i.inventory_restored_at, s.inventory_restored_at) as inventory_restored_at,
                 COALESCE(i.party_type, s.party_type, 'customer') as party_type,
                 COALESCE(i.billing_type, s.supply_type, 'Direct Sale') as billing_type,
                 s.supply_type, s.terms_conditions, s.custom_meta_json,
                 COALESCE(s.discount_amount, 0)::numeric as discount_amount,
                 COALESCE(s.customer_name, cust.name, 'Counter Customer') as customer_name,
                 COALESCE(s.cell_phone, cust.phone, '') as customer_phone,
                 COALESCE(i.modified_by, s.modified_by, s.created_by) as modified_by,
                 COALESCE(
                   CASE WHEN i.modified_by IS NOT NULL
                     THEN NULLIF(CASE WHEN i.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(i.modified_by_name) END, '')
                     ELSE COALESCE(
                       NULLIF(CASE WHEN i.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(i.modified_by_name) END, ''),
                       NULLIF(CASE WHEN s.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(s.modified_by_name) END, '')
                     )
                   END,
                   u_mod.username
                 ) as modified_by_name,
                 GREATEST(COALESCE(i.modified_at, i.created_at), COALESCE(s.modified_at, s.created_at)) as modified_at,
                 c.name as company_name
          FROM invoices i
          LEFT JOIN sales s ON i.sale_id = s.id
          LEFT JOIN customers cust ON i.customer_id = cust.id
          LEFT JOIN companies c ON i.company_id = c.id
          LEFT JOIN users u_mod ON u_mod.id = COALESCE(i.modified_by, s.modified_by, s.created_by)
          WHERE (${isAll} OR i.company_id = ${cId})
            AND (${fromDate === null} OR COALESCE(i.invoice_date, s.sale_date, i.created_at)::date >= ${fromDate}::date)
            AND (${toDate === null} OR COALESCE(i.invoice_date, s.sale_date, i.created_at)::date <= ${toDate}::date)
            AND (
              ${invoiceStatus === 'all'}
              OR (${invoiceStatus === 'cancelled'} AND (COALESCE(i.cancelled, false) = true OR COALESCE(s.cancelled, false) = true OR LOWER(COALESCE(i.status, '')) = 'cancelled' OR LOWER(COALESCE(s.status, '')) = 'cancelled'))
              OR (${invoiceStatus === 'active'} AND COALESCE(i.cancelled, false) = false AND COALESCE(s.cancelled, false) = false AND LOWER(COALESCE(i.status, '')) != 'cancelled' AND LOWER(COALESCE(s.status, '')) != 'cancelled')
            )
            AND (
              ${deliveryStatus === 'all'}
              OR (${deliveryStatus === 'delivered'} AND NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NOT NULL AND LOWER(TRIM(s.challan_number)) != 'null')
              OR (${deliveryStatus === 'pending'} AND (NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NULL OR LOWER(TRIM(s.challan_number)) = 'null'))
            )
            AND (
              ${skuPat === null}
              OR EXISTS (
                SELECT 1 FROM sale_items si
                LEFT JOIN products p ON si.product_id = p.id
                WHERE si.sale_id = i.sale_id AND (
                  COALESCE(p.sku, '') ILIKE ${skuPat}
                  OR ('SKU-' || si.product_id::text) ILIKE ${skuPat}
                  OR COALESCE(p.name, '') ILIKE ${skuPat}
                  OR COALESCE(si.description, '') ILIKE ${skuPat}
                  OR COALESCE(p.brand, '') ILIKE ${skuPat}
                  OR COALESCE(p.model, '') ILIKE ${skuPat}
                  OR COALESCE(si.serial_number, '') ILIKE ${skuPat}
                )
              )
            )
            AND (
              ${searchPat === null}
              OR COALESCE(i.invoice_number, '') ILIKE ${searchPat}
              OR COALESCE(s.customer_name, cust.name, '') ILIKE ${searchPat}
              OR COALESCE(s.cell_phone, cust.phone, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
              OR EXISTS (
                SELECT 1 FROM sale_items si
                LEFT JOIN products p ON si.product_id = p.id
                WHERE si.sale_id = i.sale_id AND (
                  COALESCE(p.sku, '') ILIKE ${searchPat}
                  OR ('SKU-' || si.product_id::text) ILIKE ${searchPat}
                  OR COALESCE(p.name, '') ILIKE ${searchPat}
                  OR COALESCE(si.description, '') ILIKE ${searchPat}
                  OR COALESCE(p.brand, '') ILIKE ${searchPat}
                  OR COALESCE(p.model, '') ILIKE ${searchPat}
                  OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
                )
              )
            )
          ORDER BY i.created_at DESC
          LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
        `;

        const [cntRows, rows] = await Promise.all([
          pg.isPaged
            ? sql`
                SELECT COUNT(*)::int as total,
                       COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NOT NULL AND LOWER(TRIM(s.challan_number)) != 'null')::int as delivered_count,
                       COUNT(*) FILTER (WHERE COALESCE(i.cancelled, false) = true OR COALESCE(s.cancelled, false) = true OR LOWER(COALESCE(i.status, '')) = 'cancelled' OR LOWER(COALESCE(s.status, '')) = 'cancelled')::int as cancelled_count
                FROM invoices i
                LEFT JOIN sales s ON i.sale_id = s.id
                LEFT JOIN customers cust ON i.customer_id = cust.id
                LEFT JOIN companies c ON i.company_id = c.id
                WHERE (${isAll} OR i.company_id = ${cId})
                  AND (${fromDate === null} OR COALESCE(i.invoice_date, s.sale_date, i.created_at)::date >= ${fromDate}::date)
                  AND (${toDate === null} OR COALESCE(i.invoice_date, s.sale_date, i.created_at)::date <= ${toDate}::date)
                  AND (
                    ${invoiceStatus === 'all'}
                    OR (${invoiceStatus === 'cancelled'} AND (COALESCE(i.cancelled, false) = true OR COALESCE(s.cancelled, false) = true OR LOWER(COALESCE(i.status, '')) = 'cancelled' OR LOWER(COALESCE(s.status, '')) = 'cancelled'))
                    OR (${invoiceStatus === 'active'} AND COALESCE(i.cancelled, false) = false AND COALESCE(s.cancelled, false) = false AND LOWER(COALESCE(i.status, '')) != 'cancelled' AND LOWER(COALESCE(s.status, '')) != 'cancelled')
                  )
                  AND (
                    ${deliveryStatus === 'all'}
                    OR (${deliveryStatus === 'delivered'} AND NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NOT NULL AND LOWER(TRIM(s.challan_number)) != 'null')
                    OR (${deliveryStatus === 'pending'} AND (NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NULL OR LOWER(TRIM(s.challan_number)) = 'null'))
                  )
                  AND (
                    ${skuPat === null}
                    OR EXISTS (
                      SELECT 1 FROM sale_items si
                      LEFT JOIN products p ON si.product_id = p.id
                      WHERE si.sale_id = i.sale_id AND (
                        COALESCE(p.sku, '') ILIKE ${skuPat}
                        OR ('SKU-' || si.product_id::text) ILIKE ${skuPat}
                        OR COALESCE(p.name, '') ILIKE ${skuPat}
                        OR COALESCE(si.description, '') ILIKE ${skuPat}
                        OR COALESCE(p.brand, '') ILIKE ${skuPat}
                        OR COALESCE(p.model, '') ILIKE ${skuPat}
                        OR COALESCE(si.serial_number, '') ILIKE ${skuPat}
                      )
                    )
                  )
                  AND (
                    ${searchPat === null}
                    OR COALESCE(i.invoice_number, '') ILIKE ${searchPat}
                    OR COALESCE(s.customer_name, cust.name, '') ILIKE ${searchPat}
                    OR COALESCE(s.cell_phone, cust.phone, '') ILIKE ${searchPat}
                    OR COALESCE(c.name, '') ILIKE ${searchPat}
                    OR EXISTS (
                      SELECT 1 FROM sale_items si
                      LEFT JOIN products p ON si.product_id = p.id
                      WHERE si.sale_id = i.sale_id AND (
                        COALESCE(p.sku, '') ILIKE ${searchPat}
                        OR ('SKU-' || si.product_id::text) ILIKE ${searchPat}
                        OR COALESCE(p.name, '') ILIKE ${searchPat}
                        OR COALESCE(si.description, '') ILIKE ${searchPat}
                        OR COALESCE(p.brand, '') ILIKE ${searchPat}
                        OR COALESCE(p.model, '') ILIKE ${searchPat}
                        OR COALESCE(si.serial_number, '') ILIKE ${searchPat}
                      )
                    )
                  )
              `
            : Promise.resolve(null),
          rowsPromise
        ]);

        if (cntRows) {
          totalCount = cntRows[0]?.total || 0;
          summaryData = {
            invoice_count: totalCount,
            delivered_count: cntRows[0]?.delivered_count || 0,
            pending_delivery_count: Math.max(0, totalCount - (cntRows[0]?.delivered_count || 0)),
            cancelled_count: cntRows[0]?.cancelled_count || 0
          };
        }
        await attachSaleItemsSummary(sql, rows, 'sale_id');
        return res.status(200).json({
          success: true,
          invoices: rows,
          summary: summaryData,
          pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
        });
      } catch (listErr) {
        console.error("invoices-list query error:", listErr);
        return res.status(500).json({ error: "Failed to fetch invoices: " + listErr.message });
      }
    }

    // ═══════════════ BUYER / SKU FILTER SUMMARY ═══════════════
    else if (action === "buyer-summary") {
      const skuPat = buildSafeIlikePattern(String(req.query.sku_q || '').trim());
      const fromDate = toSafeDateStr(req.query.from_date);
      const toDate = toSafeDateStr(req.query.to_date);
      const deliveryStatus = String(req.query.delivery_status || 'all').toLowerCase().trim();
      const cId = isAll ? null : toSafeInt(compQuery);

      const matched = await sql`
        SELECT s.id as sale_id, i.id as invoice_id, i.invoice_number, s.challan_number,
               COALESCE(s.customer_name, cust.name, 'Counter Customer') as customer_name,
               COALESCE(s.cell_phone, cust.phone, '') as customer_phone,
               COALESCE(it.qty_sum, 0)::int as matched_units
        FROM sales s
        LEFT JOIN invoices i ON i.sale_id = s.id
        LEFT JOIN customers cust ON COALESCE(i.customer_id, s.customer_id) = cust.id
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(si.quantity), 0) as qty_sum
          FROM sale_items si
          LEFT JOIN products p ON si.product_id = p.id
          WHERE si.sale_id = s.id
            AND (
              ${skuPat === null}
              OR COALESCE(p.sku, '') ILIKE ${skuPat}
              OR ('SKU-' || si.product_id::text) ILIKE ${skuPat}
              OR COALESCE(p.name, '') ILIKE ${skuPat}
              OR COALESCE(si.description, '') ILIKE ${skuPat}
              OR COALESCE(p.brand, '') ILIKE ${skuPat}
              OR COALESCE(p.model, '') ILIKE ${skuPat}
              OR COALESCE(si.serial_number, '') ILIKE ${skuPat}
            )
        ) it ON true
        WHERE (${isAll} OR COALESCE(i.company_id, s.company_id) = ${cId})
          AND (${fromDate === null} OR COALESCE(i.invoice_date, s.sale_date, s.created_at)::date >= ${fromDate}::date)
          AND (${toDate === null} OR COALESCE(i.invoice_date, s.sale_date, s.created_at)::date <= ${toDate}::date)
          AND (
            ${deliveryStatus === 'all'}
            OR (${deliveryStatus === 'delivered'} AND NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NOT NULL AND LOWER(TRIM(s.challan_number)) != 'null')
            OR (${deliveryStatus === 'pending'} AND (NULLIF(TRIM(COALESCE(s.challan_number, '')), '') IS NULL OR LOWER(TRIM(s.challan_number)) = 'null'))
          )
          AND (${skuPat === null} OR it.qty_sum > 0)
        ORDER BY s.created_at DESC
        LIMIT 500
      `;

      const buyerMap = new Map();
      let invCount = 0;
      let openCount = 0;
      let delivCount = 0;
      let totalUnits = 0;
      for (const r of matched) {
        if (r.invoice_id) invCount++;
        else openCount++;
        const hasDc = r.challan_number && String(r.challan_number).trim() !== '' && String(r.challan_number).toLowerCase() !== 'null';
        if (hasDc) delivCount++;
        totalUnits += (r.matched_units || 0);
        const key = `${String(r.customer_name).trim().toLowerCase()}|${String(r.customer_phone || '').trim()}`;
        if (!buyerMap.has(key)) {
          buyerMap.set(key, { name: r.customer_name, phone: r.customer_phone || '', qty: 0, docs: [] });
        }
        const entry = buyerMap.get(key);
        entry.qty += (r.matched_units || 0);
        entry.docs.push(r.invoice_number || (r.challan_number ? `DC #${r.challan_number}` : `Order #${r.sale_id}`));
      }

      return res.status(200).json({
        success: true,
        customer_count: buyerMap.size,
        invoice_count: invCount,
        pending_order_count: openCount,
        delivered_count: delivCount,
        pending_delivery_count: matched.length - delivCount,
        total_units: totalUnits,
        buyers: Array.from(buyerMap.values()).slice(0, 15)
      });
    }

    // ═══════════════ RESEQUENCE INVOICES MANUAL TRIGGER ═══════════════
    else if (action === "resequence-invoices") {
      if (!isSuper) {
        return res.status(403).json({ error: "Only Superadmin can manually resequence invoice series." });
      }
      const cId = req.query.company_id || req.body?.company_id;
      await resequenceInvoices(sql, cId && cId !== 'all' ? parseInt(cId) : null);
      return res.status(200).json({ success: true, message: "Invoices re-sequenced successfully across branch families!" });
    }

    // ═══════════════ GET INVOICE EDIT DETAILS (ALL USERS; INVOICE # LOCKED FOR NON-SUPERADMIN) ═══════════════
    else if (action === "get-invoice-edit-details") {
      const invId = parseInt(req.query.id || req.body?.id || req.query.invoice_id, 10);
      if (!invId) return res.status(400).json({ error: "Invoice ID required" });

      await ensureInvoiceDispatchColumns(sql);

      const invRows = await sql`
        SELECT i.*, 
               s.challan_number, s.paid_amount, s.pending_amount, s.payment_status, s.payment_mode,
               s.supply_type, s.terms_conditions, s.is_custom, s.custom_type, s.sale_date,
               s.transporter_name as s_transporter_name,
               s.transporter_vehicle_no as s_transporter_vehicle_no,
               COALESCE(s.customer_name, cust.name, 'Counter Customer') as customer_name,
               COALESCE(s.cell_phone, cust.phone, '') as customer_phone,
               COALESCE(s.customer_gstin, cust.gstin, '') as customer_gstin,
               COALESCE(s.village, cust.village, '') as village,
               COALESCE(s.mandal, cust.mandal, '') as mandal,
               c.name as company_name, c.gstin as company_gstin, c.logo_data as company_logo,
               u_mod.username as modified_by_username
        FROM invoices i
        LEFT JOIN sales s ON i.sale_id = s.id
        LEFT JOIN customers cust ON i.customer_id = cust.id
        LEFT JOIN companies c ON i.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(i.modified_by, s.modified_by, s.created_by)
        WHERE i.id = ${invId}
      `;
      if (invRows.length === 0) return res.status(404).json({ error: "Invoice not found" });
      if (!(await canUserEditCompanyRecord(sql, user, invRows[0].company_id))) {
        return res.status(403).json({ error: "Access denied for this company's invoice." });
      }
      hydrateActorUsernames(invRows);
      syncDispatchFieldsOnRow(invRows[0]);

      const invoice = invRows[0];
      const saleId = invoice.sale_id;

      let items = [];
      if (saleId) {
        items = await sql`
          SELECT si.*, p.name as product_name, p.brand, p.model, p.hsn_sac
          FROM sale_items si
          LEFT JOIN products p ON si.product_id = p.id
          WHERE si.sale_id = ${saleId}
          ORDER BY si.id ASC
        `;
      }

      return res.status(200).json({
        success: true,
        invoice,
        items
      });
    }

    // ═══════════════ UPDATE INVOICE (ALL USERS EXCEPT INVOICE # CHANGE REQUIRES SUPERADMIN) ═══════════════
    else if (action === "update-invoice") {
      const isSuper = (user.role === "superadmin" || user.username === "superadmin");

      const {
        id, invoice_id,
        invoice_number, invoice_date,
        customer_name, customer_phone, customer_gstin,
        village, mandal,
        motor_vehicle_no, dispatched_through, destination,
        delivery_note, delivery_note_date,
        taxable_total, tax_total, grand_total, terms_conditions,
        items
      } = req.body;

      const invId = parseInt(invoice_id || id, 10);
      if (!invId) return res.status(400).json({ error: "Invoice ID is required" });

      await ensureInvoiceDispatchColumns(sql);

      const invRows = await sql`SELECT * FROM invoices WHERE id = ${invId}`;
      if (invRows.length === 0) return res.status(404).json({ error: "Invoice not found" });
      const currentInv = invRows[0];
      if (currentInv.cancelled === true || String(currentInv.status || '').toLowerCase() === 'cancelled') {
        return res.status(400).json({ error: "Cancelled invoice cannot be edited." });
      }
      const compId = currentInv.company_id;
      const saleId = currentInv.sale_id;

      if (!(await canUserEditCompanyRecord(sql, user, compId))) {
        return res.status(403).json({ error: "Access denied: you cannot edit invoices from another company." });
      }

      const requestedInvNo = (invoice_number !== undefined && invoice_number !== null) ? String(invoice_number).trim() : String(currentInv.invoice_number || "").trim();
      const origInvNo = String(currentInv.invoice_number || "").trim();
      if (!isSuper && invoice_number !== undefined && invoice_number !== null && requestedInvNo !== origInvNo) {
        return res.status(403).json({ error: "Access Restricted: Generated Tax Invoice number cannot be modified. Only Superadmin can change Invoice numbers." });
      }

      const newInvNo = isSuper ? requestedInvNo : origInvNo;
      if (!newInvNo) return res.status(400).json({ error: "Invoice number cannot be empty" });

      const dupCheck = await sql`
        SELECT id FROM invoices 
        WHERE company_id = ${compId} AND invoice_number = ${newInvNo} AND id != ${invId}
        LIMIT 1
      `;
      if (dupCheck.length > 0) {
        return res.status(400).json({ error: `Invoice number '${newInvNo}' already exists in this company (Invoice #${dupCheck[0].id}). Please choose a unique number.` });
      }

      let currentSale = {};
      if (saleId) {
        const sRows = await sql`SELECT * FROM sales WHERE id = ${saleId} LIMIT 1`;
        if (sRows.length > 0) currentSale = sRows[0];
      }
      const beforeItems = saleId
        ? await sql`
            SELECT si.id, si.serial_number, si.rate, si.quantity, si.total, si.description, p.name as product_name
            FROM sale_items si LEFT JOIN products p ON si.product_id = p.id
            WHERE si.sale_id = ${saleId} ORDER BY si.id ASC
          `.catch(() => [])
        : [];
      let companyName = "";
      try {
        const cRows = await sql`SELECT name FROM companies WHERE id = ${compId} LIMIT 1`;
        companyName = cRows[0]?.name || "";
      } catch (_) {}

      const effectiveBefore = syncDispatchFieldsOnRow({
        ...currentSale,
        ...currentInv,
        customer_name: currentSale.customer_name || "",
        customer_phone: currentSale.cell_phone || "",
        customer_gstin: currentSale.customer_gstin || "",
        village: currentSale.village || "",
        mandal: currentSale.mandal || "",
        terms_conditions: currentSale.terms_conditions || "",
        s_transporter_name: currentSale.transporter_name || "",
        s_transporter_vehicle_no: currentSale.transporter_vehicle_no || ""
      });

      const newInvDate = invoice_date ? new Date(invoice_date).toISOString().split('T')[0] : currentInv.invoice_date;
      const newDelivDate = delivery_note_date ? new Date(delivery_note_date).toISOString().split('T')[0] : (currentInv.delivery_note_date || currentSale.sale_date || null);
      const nextVehNo = motor_vehicle_no !== undefined ? (String(motor_vehicle_no).trim() || null) : (effectiveBefore.motor_vehicle_no || null);
      const nextTransporter = dispatched_through !== undefined ? (String(dispatched_through).trim() || null) : (effectiveBefore.dispatched_through || null);
      const nextDestination = destination !== undefined ? (String(destination).trim() || null) : (effectiveBefore.destination || null);
      const nextDelivNote = delivery_note !== undefined ? (String(delivery_note).trim() || null) : (effectiveBefore.delivery_note || null);

      const invNoChanged = newInvNo !== currentInv.invoice_number;
      const actorDisplay = formatActorDisplayName(user);
      const actorId = user?.id ? parseInt(user.id, 10) || null : null;

      await sql`
        UPDATE invoices SET
          invoice_number = ${newInvNo},
          invoice_date = ${newInvDate},
          is_manual_number = CASE WHEN ${invNoChanged} THEN true ELSE COALESCE(is_manual_number, false) END,
          delivery_note = ${nextDelivNote},
          delivery_note_date = ${newDelivDate},
          motor_vehicle_no = ${nextVehNo},
          dispatched_through = ${nextTransporter},
          destination = ${nextDestination},
          taxable_total = COALESCE(${taxable_total !== undefined && !isNaN(parseFloat(taxable_total)) ? parseFloat(taxable_total) : null}, taxable_total),
          tax_total = COALESCE(${tax_total !== undefined && !isNaN(parseFloat(tax_total)) ? parseFloat(tax_total) : null}, tax_total),
          grand_total = COALESCE(${grand_total !== undefined && !isNaN(parseFloat(grand_total)) ? parseFloat(grand_total) : null}, grand_total),
          modified_by = ${actorId},
          modified_by_name = ${actorDisplay},
          modified_at = NOW()
        WHERE id = ${invId}
        RETURNING id
      `;

      const itemChanges = [];
      const afterItemSerials = [];
      if (saleId) {
        const grandNum = grand_total !== undefined && !isNaN(parseFloat(grand_total)) ? parseFloat(grand_total) : null;
        const taxableNum = taxable_total !== undefined && !isNaN(parseFloat(taxable_total)) ? parseFloat(taxable_total) : null;
        const taxNum = tax_total !== undefined && !isNaN(parseFloat(tax_total)) ? parseFloat(tax_total) : null;

        await sql`
          UPDATE sales SET
            invoice_number = ${newInvNo},
            invoice_date = ${newInvDate},
            customer_name = COALESCE(${customer_name !== undefined ? String(customer_name).trim() : null}, customer_name),
            cell_phone = COALESCE(${customer_phone !== undefined ? String(customer_phone).trim() : null}, cell_phone),
            customer_gstin = COALESCE(${customer_gstin !== undefined ? String(customer_gstin).trim() : null}, customer_gstin),
            village = COALESCE(${village !== undefined ? String(village).trim() : null}, village),
            mandal = COALESCE(${mandal !== undefined ? String(mandal).trim() : null}, mandal),
            transporter_vehicle_no = CASE WHEN ${motor_vehicle_no !== undefined} THEN ${nextVehNo} ELSE transporter_vehicle_no END,
            transporter_name = CASE WHEN ${dispatched_through !== undefined} THEN ${nextTransporter} ELSE transporter_name END,
            terms_conditions = COALESCE(${terms_conditions !== undefined ? String(terms_conditions).trim() : null}, terms_conditions),
            taxable_amount = COALESCE(${taxableNum}, taxable_amount),
            tax_amount = COALESCE(${taxNum}, tax_amount),
            grand_total = COALESCE(${grandNum}, grand_total),
            modified_by = ${actorId},
            modified_by_name = ${actorDisplay},
            modified_at = NOW()
          WHERE id = ${saleId}
          RETURNING id
        `;

        if (motor_vehicle_no !== undefined || dispatched_through !== undefined) {
          await sql`
            UPDATE delivery_challans SET
              transporter_name = CASE WHEN ${dispatched_through !== undefined} THEN ${nextTransporter} ELSE transporter_name END,
              vehicle_number = CASE WHEN ${motor_vehicle_no !== undefined} THEN ${nextVehNo} ELSE vehicle_number END
            WHERE sale_id = ${saleId}
          `.catch(() => {});
        }

        if (grandNum !== null) {
          try {
            const paySum = await sql`
              SELECT COALESCE(SUM(amount), 0) as total_paid 
              FROM sale_payments 
              WHERE sale_id = ${saleId}
            `;
            const totalPaid = parseFloat(paySum[0]?.total_paid || 0);
            const newPending = Math.max(0, grandNum - totalPaid);
            const newStatus = newPending <= 0.01 ? 'paid' : (totalPaid > 0 ? 'partial' : 'unpaid');
            await sql`
              UPDATE sales SET
                paid_amount = ${totalPaid},
                pending_amount = ${newPending},
                payment_status = ${newStatus}
              WHERE id = ${saleId}
              RETURNING id
            `;
          } catch (_) {}
        }

        if (Array.isArray(items) && items.length > 0) {
          const beforeItemMap = new Map(beforeItems.map((bi) => [String(bi.id), bi]));
          for (const itm of items) {
            if (itm && itm.id) {
              const itmId = parseInt(itm.id, 10);
              const sn = itm.serial_number !== undefined ? String(itm.serial_number).trim() : null;
              const rateVal = itm.rate !== undefined && !isNaN(parseFloat(itm.rate)) ? parseFloat(itm.rate) : null;
              const qtyVal = itm.quantity !== undefined && !isNaN(parseInt(itm.quantity, 10)) ? parseInt(itm.quantity, 10) : null;
              const totVal = itm.total !== undefined && !isNaN(parseFloat(itm.total)) ? parseFloat(itm.total) : null;
              const descVal = itm.description !== undefined ? String(itm.description).trim() : null;

              const prevItem = beforeItemMap.get(String(itmId));
              if (prevItem) {
                const itmLabel = prevItem.product_name || prevItem.description || `Item #${itmId}`;
                const oldSn = String(prevItem.serial_number || "").trim();
                if (sn !== null && sn !== oldSn) {
                  itemChanges.push({
                    field: `item_${itmId}_serial`,
                    label: `Serial / Chassis (${itmLabel})`,
                    oldValue: oldSn || "—",
                    newValue: sn || "—"
                  });
                }
                afterItemSerials.push({ id: itmId, name: itmLabel, serial_number: sn ?? oldSn });
              }

              await sql`
                UPDATE sale_items SET
                  serial_number = ${sn !== null ? (sn || null) : prevItem?.serial_number || null},
                  rate = COALESCE(${rateVal}, rate),
                  quantity = COALESCE(${qtyVal}, quantity),
                  total = COALESCE(${totVal}, total),
                  description = COALESCE(${descVal}, description)
                WHERE id = ${itmId} AND sale_id = ${saleId}
              `;
            }
          }
        }
      }

      const afterSnapshot = {
        invoice_number: newInvNo,
        invoice_date: newInvDate,
        customer_name: customer_name !== undefined ? String(customer_name).trim() : effectiveBefore.customer_name,
        customer_phone: customer_phone !== undefined ? String(customer_phone).trim() : effectiveBefore.customer_phone,
        customer_gstin: customer_gstin !== undefined ? String(customer_gstin).trim() : effectiveBefore.customer_gstin,
        village: village !== undefined ? String(village).trim() : effectiveBefore.village,
        mandal: mandal !== undefined ? String(mandal).trim() : effectiveBefore.mandal,
        motor_vehicle_no: nextVehNo || "",
        dispatched_through: nextTransporter || "",
        destination: nextDestination || "",
        delivery_note: nextDelivNote || "",
        taxable_total: taxable_total !== undefined && !isNaN(parseFloat(taxable_total)) ? parseFloat(taxable_total) : currentInv.taxable_total,
        tax_total: tax_total !== undefined && !isNaN(parseFloat(tax_total)) ? parseFloat(tax_total) : currentInv.tax_total,
        grand_total: grand_total !== undefined && !isNaN(parseFloat(grand_total)) ? parseFloat(grand_total) : currentInv.grand_total,
        terms_conditions: terms_conditions !== undefined ? String(terms_conditions).trim() : effectiveBefore.terms_conditions,
        items: afterItemSerials
      };

      const oldSnapshot = {
        invoice_number: effectiveBefore.invoice_number || "",
        invoice_date: currentInv.invoice_date,
        customer_name: effectiveBefore.customer_name || "",
        customer_phone: effectiveBefore.customer_phone || "",
        customer_gstin: effectiveBefore.customer_gstin || "",
        village: effectiveBefore.village || "",
        mandal: effectiveBefore.mandal || "",
        motor_vehicle_no: effectiveBefore.motor_vehicle_no || "",
        dispatched_through: effectiveBefore.dispatched_through || "",
        destination: effectiveBefore.destination || "",
        delivery_note: effectiveBefore.delivery_note || "",
        taxable_total: currentInv.taxable_total,
        tax_total: currentInv.tax_total,
        grand_total: currentInv.grand_total,
        terms_conditions: effectiveBefore.terms_conditions || "",
        items: beforeItems.map((bi) => ({
          id: bi.id,
          name: bi.product_name || bi.description || `Item #${bi.id}`,
          serial_number: bi.serial_number || ""
        }))
      };

      const changes = [
        ...computeFieldChanges([
          { key: "invoice_number", label: "Tax Invoice Number" },
          { key: "invoice_date", label: "Invoice Date", type: "date" },
          { key: "customer_name", label: "Customer Name" },
          { key: "customer_phone", label: "Contact Phone" },
          { key: "customer_gstin", label: "Customer GSTIN" },
          { key: "village", label: "Village / Town" },
          { key: "mandal", label: "Mandal / District" },
          { key: "motor_vehicle_no", label: "Motor Vehicle No" },
          { key: "dispatched_through", label: "Dispatched Through / Transporter" },
          { key: "destination", label: "Destination" },
          { key: "delivery_note", label: "Delivery Note / Ref" },
          { key: "taxable_total", label: "Taxable Total (₹)", type: "number" },
          { key: "tax_total", label: "Tax Total (₹)", type: "number" },
          { key: "grand_total", label: "Grand Total (₹)", type: "number" },
          { key: "terms_conditions", label: "Company Terms / Notes" }
        ], oldSnapshot, afterSnapshot),
        ...itemChanges
      ];

      const store = (requestMetricsStorage && typeof requestMetricsStorage.getStore === "function")
        ? requestMetricsStorage.getStore()
        : null;
      const { emailAlert } = await recordSalesDocumentModification(sql, store, {
        docType: "Tax Invoice",
        actionName: "update-invoice",
        docNumber: newInvNo,
        recordId: invId,
        saleId,
        entityTable: "invoices",
        companyId: compId,
        companyName,
        user,
        req,
        changes,
        oldSnapshot,
        newSnapshot: afterSnapshot
      });

      return res.status(200).json({
        success: true,
        message: isSuper
          ? `Tax Invoice #${newInvNo} updated successfully!`
          : `Tax Invoice #${newInvNo} updated successfully (logged & Superadmin notified)!`,
        invoice_number: newInvNo,
        invoice_id: invId,
        changes_count: changes.length,
        email_alert: emailAlert
      });
    }

    // ═══════════════ UPDATE DELIVERY CHALLAN (ALL USERS EXCEPT DC # CHANGE REQUIRES SUPERADMIN) ═══════════════
    else if (action === "update-dc") {
      const isSuper = (user.role === "superadmin" || user.username === "superadmin");

      const {
        sale_id, id,
        challan_number, dc_date,
        customer_name, customer_phone,
        village, mandal,
        transporter_name, transporter_vehicle_no,
        supply_type, dc_grand_total,
        items
      } = req.body;

      const targetSaleId = parseInt(sale_id || id, 10);
      if (!targetSaleId) return res.status(400).json({ error: "Sale / Delivery Challan ID required" });

      await ensureInvoiceDispatchColumns(sql);

      const sRows = await sql`SELECT * FROM sales WHERE id = ${targetSaleId}`;
      if (sRows.length === 0) return res.status(404).json({ error: "Delivery Challan not found" });
      const currentSale = sRows[0];
      if (currentSale.cancelled === true || String(currentSale.status || '').toLowerCase() === 'cancelled') {
        return res.status(400).json({ error: "Cancelled Delivery Challan cannot be edited." });
      }
      const compId = currentSale.company_id;

      if (!(await canUserEditCompanyRecord(sql, user, compId))) {
        return res.status(403).json({ error: "Access denied: you cannot edit Delivery Challans from another company." });
      }

      const requestedDcNo = (challan_number !== undefined && challan_number !== null) ? String(challan_number).trim() : String(currentSale.challan_number || "").trim();
      const origDcNo = String(currentSale.challan_number || "").trim();
      if (!isSuper && challan_number !== undefined && challan_number !== null && requestedDcNo !== origDcNo) {
        return res.status(403).json({ error: "Access Restricted: Generated Delivery Challan number cannot be modified. Only Superadmin can change DC numbers." });
      }

      const newDcNo = isSuper ? requestedDcNo : origDcNo;
      if (!newDcNo) return res.status(400).json({ error: "Delivery Challan number cannot be empty" });

      const dupCheck = await sql`
        SELECT id FROM sales 
        WHERE company_id = ${compId} AND challan_number = ${newDcNo} AND id != ${targetSaleId}
        LIMIT 1
      `;
      if (dupCheck.length > 0) {
        return res.status(400).json({ error: `Delivery Challan number '${newDcNo}' already exists in this company (Sale #${dupCheck[0].id}). Please choose a unique number.` });
      }

      const beforeItems = await sql`
        SELECT si.id, si.serial_number, si.description, p.name as product_name
        FROM sale_items si LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ${targetSaleId} ORDER BY si.id ASC
      `.catch(() => []);
      let companyName = "";
      try {
        const cRows = await sql`SELECT name FROM companies WHERE id = ${compId} LIMIT 1`;
        companyName = cRows[0]?.name || "";
      } catch (_) {}

      const newDcDate = dc_date ? new Date(dc_date).toISOString().split('T')[0] : currentSale.sale_date;
      const nextTransporter = transporter_name !== undefined ? (String(transporter_name).trim() || null) : (currentSale.transporter_name || null);
      const nextVehNo = transporter_vehicle_no !== undefined ? (String(transporter_vehicle_no).trim() || null) : (currentSale.transporter_vehicle_no || null);
      const nextVillage = village !== undefined ? String(village).trim() : (currentSale.village || "");
      const nextMandal = mandal !== undefined ? String(mandal).trim() : (currentSale.mandal || "");
      const syncedDest = [nextVillage, nextMandal].filter(Boolean).join(", ") || null;
      const syncedDelivNote = `DC #${newDcNo}`;

      const actorDisplay = formatActorDisplayName(user);
      const actorId = user?.id ? parseInt(user.id, 10) || null : null;

      await sql`
        UPDATE sales SET
          challan_number = ${newDcNo},
          sale_date = ${newDcDate},
          customer_name = COALESCE(${customer_name !== undefined ? String(customer_name).trim() : null}, customer_name),
          cell_phone = COALESCE(${customer_phone !== undefined ? String(customer_phone).trim() : null}, cell_phone),
          village = COALESCE(${village !== undefined ? String(village).trim() : null}, village),
          mandal = COALESCE(${mandal !== undefined ? String(mandal).trim() : null}, mandal),
          transporter_name = ${nextTransporter},
          transporter_vehicle_no = ${nextVehNo},
          supply_type = COALESCE(${supply_type !== undefined ? String(supply_type).trim() : null}, supply_type),
          dc_grand_total = COALESCE(${dc_grand_total !== undefined && !isNaN(parseFloat(dc_grand_total)) ? parseFloat(dc_grand_total) : null}, dc_grand_total),
          modified_by = ${actorId},
          modified_by_name = ${actorDisplay},
          modified_at = NOW()
        WHERE id = ${targetSaleId}
        RETURNING id
      `;

      // Sync Delivery & Vehicle Details to linked Tax Invoice & delivery_challans table
      try {
        await sql`
          UPDATE invoices SET
            motor_vehicle_no = CASE WHEN ${transporter_vehicle_no !== undefined} THEN ${nextVehNo} ELSE motor_vehicle_no END,
            dispatched_through = CASE WHEN ${transporter_name !== undefined} THEN ${nextTransporter} ELSE dispatched_through END,
            destination = COALESCE(${syncedDest}, destination),
            delivery_note = COALESCE(NULLIF(TRIM(delivery_note), ''), ${syncedDelivNote}),
            delivery_note_date = COALESCE(${newDcDate}, delivery_note_date),
            modified_by = ${actorId},
            modified_by_name = ${actorDisplay},
            modified_at = NOW()
          WHERE sale_id = ${targetSaleId}
        `;
      } catch (_) {}

      try {
        await sql`
          UPDATE delivery_challans SET
            dc_number = ${newDcNo},
            dc_date = ${newDcDate},
            transporter_name = ${nextTransporter},
            vehicle_number = ${nextVehNo},
            supply_type = COALESCE(${supply_type !== undefined ? String(supply_type).trim() : null}, supply_type)
          WHERE sale_id = ${targetSaleId}
        `;
      } catch (_) {}

      const itemChanges = [];
      const afterItemSerials = [];
      if (Array.isArray(items) && items.length > 0) {
        const beforeItemMap = new Map(beforeItems.map((bi) => [String(bi.id), bi]));
        for (const itm of items) {
          if (itm && itm.id) {
            const itmId = parseInt(itm.id, 10);
            const sn = itm.serial_number !== undefined ? String(itm.serial_number).trim() : null;
            const prevItem = beforeItemMap.get(String(itmId));
            if (prevItem) {
              const itmLabel = prevItem.product_name || prevItem.description || `Item #${itmId}`;
              const oldSn = String(prevItem.serial_number || "").trim();
              if (sn !== null && sn !== oldSn) {
                itemChanges.push({
                  field: `item_${itmId}_serial`,
                  label: `Serial / Chassis (${itmLabel})`,
                  oldValue: oldSn || "—",
                  newValue: sn || "—"
                });
              }
              afterItemSerials.push({ id: itmId, name: itmLabel, serial_number: sn ?? oldSn });
            }
            await sql`
              UPDATE sale_items SET
                serial_number = ${sn !== null ? (sn || null) : prevItem?.serial_number || null}
              WHERE id = ${itmId} AND sale_id = ${targetSaleId}
            `;
          }
        }
      }

      const oldSnapshot = {
        challan_number: currentSale.challan_number || "",
        dc_date: currentSale.sale_date,
        customer_name: currentSale.customer_name || "",
        customer_phone: currentSale.cell_phone || "",
        village: currentSale.village || "",
        mandal: currentSale.mandal || "",
        transporter_name: currentSale.transporter_name || "",
        transporter_vehicle_no: currentSale.transporter_vehicle_no || "",
        supply_type: currentSale.supply_type || "Direct Sale",
        dc_grand_total: currentSale.dc_grand_total || currentSale.grand_total,
        items: beforeItems.map((bi) => ({
          id: bi.id,
          name: bi.product_name || bi.description || `Item #${bi.id}`,
          serial_number: bi.serial_number || ""
        }))
      };

      const afterSnapshot = {
        challan_number: newDcNo,
        dc_date: newDcDate,
        customer_name: customer_name !== undefined ? String(customer_name).trim() : (currentSale.customer_name || ""),
        customer_phone: customer_phone !== undefined ? String(customer_phone).trim() : (currentSale.cell_phone || ""),
        village: nextVillage,
        mandal: nextMandal,
        transporter_name: nextTransporter || "",
        transporter_vehicle_no: nextVehNo || "",
        supply_type: supply_type !== undefined ? String(supply_type).trim() : (currentSale.supply_type || "Direct Sale"),
        dc_grand_total: dc_grand_total !== undefined && !isNaN(parseFloat(dc_grand_total)) ? parseFloat(dc_grand_total) : (currentSale.dc_grand_total || currentSale.grand_total),
        items: afterItemSerials
      };

      const changes = [
        ...computeFieldChanges([
          { key: "challan_number", label: "Delivery Challan Number" },
          { key: "dc_date", label: "Delivery Challan Date", type: "date" },
          { key: "customer_name", label: "Customer Name" },
          { key: "customer_phone", label: "Contact Phone" },
          { key: "village", label: "Village / Town" },
          { key: "mandal", label: "Mandal / District" },
          { key: "transporter_name", label: "Transporter Name" },
          { key: "transporter_vehicle_no", label: "Vehicle Number" },
          { key: "supply_type", label: "Supply Type" },
          { key: "dc_grand_total", label: "Delivery Challan Value (₹)", type: "number" }
        ], oldSnapshot, afterSnapshot),
        ...itemChanges
      ];

      const store = (requestMetricsStorage && typeof requestMetricsStorage.getStore === "function")
        ? requestMetricsStorage.getStore()
        : null;
      const { emailAlert } = await recordSalesDocumentModification(sql, store, {
        docType: "Delivery Challan",
        actionName: "update-dc",
        docNumber: newDcNo,
        recordId: targetSaleId,
        saleId: targetSaleId,
        entityTable: "sales",
        companyId: compId,
        companyName,
        user,
        req,
        changes,
        oldSnapshot,
        newSnapshot: afterSnapshot
      });

      return res.status(200).json({
        success: true,
        message: isSuper
          ? `Delivery Challan #${newDcNo} updated successfully!`
          : `Delivery Challan #${newDcNo} updated successfully (logged & Superadmin notified)!`,
        challan_number: newDcNo,
        sale_id: targetSaleId,
        changes_count: changes.length,
        email_alert: emailAlert
      });
    }

    // ═══════════════ CANCEL INVOICE (KEEP INVOICE, MARK CANCELLED, ADJUST INVENTORY ONCE PER SKU) ═══════════════
    else if (action === "cancel-invoice") {
      await ensureInvoiceCancelColumns(sql);

      const invId = parseInt(req.body?.invoice_id || req.body?.id || req.query.id, 10);
      if (!invId || isNaN(invId)) {
        return res.status(400).json({ error: "Valid Invoice ID is required." });
      }

      const rawReason = req.body?.cancel_reason ?? req.body?.reason ?? req.body?.description ?? "";
      const cleanReason = String(rawReason || "").trim().slice(0, 2000);
      if (!cleanReason) {
        return res.status(400).json({ error: "Cancellation description / reason is required." });
      }

      const invRows = await sql`SELECT * FROM invoices WHERE id = ${invId} LIMIT 1`;
      if (invRows.length === 0) {
        return res.status(404).json({ error: "Invoice not found." });
      }
      const invObj = invRows[0];
      const compId = invObj.company_id;
      const saleId = invObj.sale_id ? parseInt(invObj.sale_id, 10) : null;

      if (!(await canUserEditCompanyRecord(sql, user, compId))) {
        return res.status(403).json({ error: "Access denied: you cannot cancel invoices from another company." });
      }

      if (invObj.cancelled === true || invObj.inventory_restored === true || String(invObj.status || "").toLowerCase() === "cancelled") {
        return res.status(400).json({
          error: `Invoice #${invObj.invoice_number || invId} is already marked Cancelled and inventory has already been adjusted.`
        });
      }

      let saleObj = null;
      if (saleId) {
        const sRows = await sql`SELECT * FROM sales WHERE id = ${saleId} LIMIT 1`;
        if (sRows.length > 0) {
          saleObj = sRows[0];
          if (saleObj.cancelled === true || saleObj.inventory_restored === true || String(saleObj.status || "").toLowerCase() === "cancelled") {
            return res.status(400).json({
              error: `Linked sale / DC for Invoice #${invObj.invoice_number || invId} is already marked Cancelled and inventory has already been restored.`
            });
          }
        }
      }

      const { itemsToRestore, nonInventoryItems } = await computePendingRestoreItemsForSale(sql, saleId, invId, compId);
      const activeRestoreItems = itemsToRestore.filter(it => it.restored_qty > 0);

      const invNoLabel = invObj.invoice_number || `INV-${invId}`;
      const dcNoLabel = saleObj?.challan_number && String(saleObj.challan_number).trim() && String(saleObj.challan_number).toLowerCase() !== "null"
        ? String(saleObj.challan_number).trim()
        : null;

      const restoreProdIds = activeRestoreItems.map(it => it.product_id);
      const restoreQtys = activeRestoreItems.map(it => it.restored_qty);
      const restoreSerialsJson = activeRestoreItems.map(it => (it.serials.length > 0 ? JSON.stringify(it.serials) : null));
      const restoreNotes = activeRestoreItems.map(it =>
        `Invoice #${invNoLabel}${dcNoLabel ? ` / DC #${dcNoLabel}` : ""} Cancelled (+${it.restored_qty} ${it.sku}) — Reason: ${cleanReason}`.slice(0, 500)
      );

      const plannedSummary = itemsToRestore.map(it => ({
        product_id: it.product_id,
        sku: it.sku,
        name: it.name,
        sold_qty: it.sold_qty,
        already_returned_qty: it.already_returned_qty,
        restored_qty: it.restored_qty,
        prev_stock: it.prev_stock,
        new_stock: it.prev_stock + it.restored_qty,
        serial_numbers: it.serials
      }));
      const summaryJson = JSON.stringify(plannedSummary);

      const actorDisplay = formatActorDisplayName(user);
      const actorId = user?.id ? parseInt(user.id, 10) || null : null;

      // Single-statement atomic PostgreSQL CTE: prevents race conditions, duplicate SKU restocks, or partial writes
      let cteRes;
      if (restoreProdIds.length > 0) {
        cteRes = await sql`
          WITH claimed_inv AS (
            UPDATE invoices SET
              cancelled = true,
              status = 'cancelled',
              cancel_reason = ${cleanReason},
              cancelled_at = NOW(),
              cancelled_by = ${actorId},
              cancelled_by_name = ${actorDisplay},
              inventory_restored = true,
              inventory_restored_at = NOW(),
              inventory_restored_summary_json = ${summaryJson},
              modified_by = ${actorId},
              modified_by_name = ${actorDisplay},
              modified_at = NOW()
            WHERE id = ${invId}
              AND COALESCE(cancelled, false) = false
              AND COALESCE(inventory_restored, false) = false
            RETURNING id, sale_id, company_id, invoice_number
          ),
          upd_sale AS (
            UPDATE sales s SET
              cancelled = true,
              status = 'cancelled',
              cancel_reason = ${cleanReason},
              cancelled_at = NOW(),
              cancelled_by = ${actorId},
              cancelled_by_name = ${actorDisplay},
              inventory_restored = true,
              inventory_restored_at = NOW(),
              modified_by = ${actorId},
              modified_by_name = ${actorDisplay},
              modified_at = NOW()
            FROM claimed_inv ci
            WHERE ci.sale_id IS NOT NULL AND s.id = ci.sale_id
            RETURNING s.id
          ),
          upd_dc AS (
            UPDATE delivery_challans dc SET
              status = 'cancelled',
              cancelled_reason = ${cleanReason}
            FROM claimed_inv ci
            WHERE dc.invoice_id = ci.id OR (ci.sale_id IS NOT NULL AND dc.sale_id = ci.sale_id)
            RETURNING dc.id
          ),
          upd_products AS (
            UPDATE products p SET
              current_stock = COALESCE(p.current_stock, 0) + v.qty
            FROM claimed_inv ci,
                 unnest(${restoreProdIds}::int[], ${restoreQtys}::int[]) AS v(id, qty)
            WHERE p.id = v.id
              AND v.qty > 0
              AND NOT EXISTS (
                SELECT 1 FROM inventory_transactions it
                WHERE it.reference_type = 'invoice_cancel'
                  AND it.reference_id = ci.id
                  AND it.product_id = v.id
              )
            RETURNING p.id, p.sku, p.name, p.company_id, p.current_stock
          ),
          ins_tx AS (
            INSERT INTO inventory_transactions (
              company_id, product_id, transaction_type, quantity,
              reference_type, reference_id, serial_numbers_json, performed_by, notes
            )
            SELECT
              COALESCE(up.company_id, ci.company_id),
              up.id,
              'in',
              v.qty,
              'invoice_cancel',
              ci.id,
              v.serials_json,
              ${actorId},
              v.note
            FROM claimed_inv ci
            JOIN unnest(${restoreProdIds}::int[], ${restoreQtys}::int[], ${restoreSerialsJson}::text[], ${restoreNotes}::text[]) AS v(id, qty, serials_json, note) ON true
            JOIN upd_products up ON up.id = v.id
            WHERE NOT EXISTS (
              SELECT 1 FROM inventory_transactions it
              WHERE it.reference_type = 'invoice_cancel'
                AND it.reference_id = ci.id
                AND it.product_id = up.id
            )
            RETURNING id, product_id
          )
          SELECT
            (SELECT id FROM claimed_inv) AS claimed_invoice_id,
            COALESCE((SELECT json_agg(row_to_json(up)) FROM upd_products up), '[]'::json) AS updated_products_json,
            (SELECT COUNT(*)::int FROM ins_tx) AS tx_count
        `;
      } else {
        cteRes = await sql`
          WITH claimed_inv AS (
            UPDATE invoices SET
              cancelled = true,
              status = 'cancelled',
              cancel_reason = ${cleanReason},
              cancelled_at = NOW(),
              cancelled_by = ${actorId},
              cancelled_by_name = ${actorDisplay},
              inventory_restored = true,
              inventory_restored_at = NOW(),
              inventory_restored_summary_json = ${summaryJson},
              modified_by = ${actorId},
              modified_by_name = ${actorDisplay},
              modified_at = NOW()
            WHERE id = ${invId}
              AND COALESCE(cancelled, false) = false
              AND COALESCE(inventory_restored, false) = false
            RETURNING id, sale_id, company_id, invoice_number
          ),
          upd_sale AS (
            UPDATE sales s SET
              cancelled = true,
              status = 'cancelled',
              cancel_reason = ${cleanReason},
              cancelled_at = NOW(),
              cancelled_by = ${actorId},
              cancelled_by_name = ${actorDisplay},
              inventory_restored = true,
              inventory_restored_at = NOW(),
              modified_by = ${actorId},
              modified_by_name = ${actorDisplay},
              modified_at = NOW()
            FROM claimed_inv ci
            WHERE ci.sale_id IS NOT NULL AND s.id = ci.sale_id
            RETURNING s.id
          ),
          upd_dc AS (
            UPDATE delivery_challans dc SET
              status = 'cancelled',
              cancelled_reason = ${cleanReason}
            FROM claimed_inv ci
            WHERE dc.invoice_id = ci.id OR (ci.sale_id IS NOT NULL AND dc.sale_id = ci.sale_id)
            RETURNING dc.id
          )
          SELECT
            (SELECT id FROM claimed_inv) AS claimed_invoice_id,
            '[]'::json AS updated_products_json,
            0::int AS tx_count
        `;
      }

      const rowRes = cteRes[0] || {};
      if (!rowRes.claimed_invoice_id) {
        return res.status(400).json({
          error: `Invoice #${invNoLabel} has already been cancelled and inventory has already been adjusted.`
        });
      }

      let updatedProducts = [];
      try {
        updatedProducts = typeof rowRes.updated_products_json === "string"
          ? JSON.parse(rowRes.updated_products_json)
          : (rowRes.updated_products_json || []);
      } catch (_) {}
      const updatedStockByPid = new Map(updatedProducts.map(up => [parseInt(up.id, 10), up]));

      const finalRestoredItems = plannedSummary.map(it => {
        const up = updatedStockByPid.get(it.product_id);
        return {
          ...it,
          new_stock: up ? parseInt(up.current_stock, 10) : it.new_stock
        };
      });

      let companyName = "";
      try {
        const cRows = await sql`SELECT name FROM companies WHERE id = ${compId} LIMIT 1`;
        companyName = cRows[0]?.name || "";
      } catch (_) {}

      const skuSummaryTxt = activeRestoreItems.length > 0
        ? activeRestoreItems.map(it => `${it.sku} (+${it.restored_qty})`).join(", ")
        : "No physical SKU stock adjustment needed";

      const store = (requestMetricsStorage && typeof requestMetricsStorage.getStore === "function")
        ? requestMetricsStorage.getStore()
        : null;
      await recordSalesDocumentModification(sql, store, {
        docType: dcNoLabel ? `Tax Invoice & DC #${dcNoLabel}` : "Tax Invoice",
        actionName: "cancel-invoice",
        docNumber: invNoLabel,
        recordId: invId,
        saleId,
        entityTable: "invoices",
        companyId: compId,
        companyName,
        user,
        req,
        changes: [
          { field: "cancelled", label: "Invoice & DC Status", oldValue: "Active", newValue: "Cancelled (Inventory Added)" },
          { field: "cancel_reason", label: "Cancellation Reason", oldValue: "—", newValue: cleanReason },
          { field: "inventory_restored", label: "SKU Stock Added Back", oldValue: "—", newValue: skuSummaryTxt }
        ],
        oldSnapshot: { cancelled: false, status: invObj.status || "generated", invoice_number: invNoLabel, challan_number: dcNoLabel },
        newSnapshot: { cancelled: true, status: "cancelled", cancel_reason: cleanReason, restored_items: finalRestoredItems }
      });

      await safeEmitNotification(sql, {
        companyId: compId,
        companyName: companyName || null,
        roles: ["storeadmin", "sales", "inventory", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "sales",
        category: "invoice_cancelled",
        icon: "❌",
        title: `Invoice #${invNoLabel}${dcNoLabel ? ` & DC #${dcNoLabel}` : ""} Cancelled`,
        message: `Cancelled by ${actorDisplay}. Inventory restored: ${skuSummaryTxt}. Reason: ${cleanReason}`,
        targetRoute: "sales_invoices",
        referenceType: "invoices",
        referenceId: invId
      });

      return res.status(200).json({
        success: true,
        message: `Invoice #${invNoLabel}${dcNoLabel ? ` & DC #${dcNoLabel}` : ""} marked as Cancelled and inventory adjusted (${skuSummaryTxt})!`,
        invoice_id: invId,
        sale_id: saleId,
        invoice_number: invNoLabel,
        challan_number: dcNoLabel,
        cancel_reason: cleanReason,
        cancelled_by_name: actorDisplay,
        restored_items: finalRestoredItems,
        non_inventory_items: nonInventoryItems,
        tx_count: rowRes.tx_count || 0
      });
    }

    // ═══════════════ DELETE INVOICE (SUPERADMIN ONLY) ═══════════════
    else if (action === "delete-invoice") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can delete invoices." });
      }
      const invId = parseInt(req.query.id || req.body?.id);
      if (!invId) return res.status(400).json({ error: "Invoice ID required" });

      const invRows = await sql`SELECT * FROM invoices WHERE id = ${invId}`;
      if (invRows.length === 0) return res.status(404).json({ error: "Invoice not found" });

      const invObj = invRows[0];
      const compId = invObj.company_id;
      const saleId = invObj.sale_id;
      const seriesFilter = invObj.series_key || null;

      // Restore inventory stock for sale items ONLY if not already restored via cancellation / returns
      if (saleId) {
        const sRowsDel = await sql`SELECT cancelled, inventory_restored FROM sales WHERE id = ${saleId} LIMIT 1`;
        const alreadyRestored = Boolean(
          invObj.cancelled || invObj.inventory_restored ||
          sRowsDel[0]?.cancelled || sRowsDel[0]?.inventory_restored
        );
        if (!alreadyRestored) {
          const { itemsToRestore } = await computePendingRestoreItemsForSale(sql, saleId, invId, compId);
          const dedIds = itemsToRestore.filter(x => x.restored_qty > 0).map(x => x.product_id);
          const dedQtys = itemsToRestore.filter(x => x.restored_qty > 0).map(x => x.restored_qty);
          if (dedIds.length > 0) {
            await sql`
              UPDATE products AS p SET
                current_stock = COALESCE(p.current_stock, 0) + v.qty
              FROM unnest(${dedIds}::int[], ${dedQtys}::int[]) AS v(id, qty)
              WHERE p.id = v.id
            `;
          }
        }
        await sql`DELETE FROM sale_items WHERE sale_id = ${saleId}`;
        await sql`DELETE FROM sale_payments WHERE sale_id = ${saleId}`;
        await sql`DELETE FROM sales_returns WHERE sale_id = ${saleId}`;
        await sql`DELETE FROM sales WHERE id = ${saleId}`;
      }

      await sql`DELETE FROM invoices WHERE id = ${invId}`;

      // Re-sequence remaining invoices within THIS series only so numbers stay gapless
      await resequenceInvoices(sql, compId, null, seriesFilter);

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "sales",
        category: "invoice_deleted",
        icon: "🗑️",
        title: `Tax Invoice #${invObj.invoice_number || invId} Deleted`,
        message: `Deleted by @${user.username}. Linked stock restored and remaining invoice series re-sequenced.`,
        targetRoute: "sales_invoices"
      });

      return res.status(200).json({ success: true, message: "Invoice & sale deleted, product stock restored to inventory, and remaining invoice numbers re-sequenced successfully!" });
    }

    // ═══════════════ DELETE SALE / DELIVERY CHALLAN (SUPERADMIN ONLY) ═══════════════
    else if (action === "delete-sale" || action === "delete-dc") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can delete Delivery Challans." });
      }
      const saleId = parseInt(req.query.id || req.body?.id);
      if (!saleId) return res.status(400).json({ error: "Sale / Delivery Challan ID required" });

      const saleRows = await sql`SELECT * FROM sales WHERE id = ${saleId}`;
      if (saleRows.length === 0) return res.status(404).json({ error: "Delivery Challan not found" });

      const saleDelObj = saleRows[0];
      const linkedInvDel = await sql`SELECT id, cancelled, inventory_restored FROM invoices WHERE sale_id = ${saleId} LIMIT 1`.catch(() => []);
      const alreadyRestored = Boolean(
        saleDelObj.cancelled || saleDelObj.inventory_restored ||
        linkedInvDel[0]?.cancelled || linkedInvDel[0]?.inventory_restored
      );

      // Restore inventory stock for sale items ONLY if not already restored via cancellation / returns
      if (!alreadyRestored) {
        const { itemsToRestore } = await computePendingRestoreItemsForSale(sql, saleId, linkedInvDel[0]?.id || null, saleDelObj.company_id);
        const dedIds = itemsToRestore.filter(x => x.restored_qty > 0).map(x => x.product_id);
        const dedQtys = itemsToRestore.filter(x => x.restored_qty > 0).map(x => x.restored_qty);
        if (dedIds.length > 0) {
          await sql`
            UPDATE products AS p SET
              current_stock = COALESCE(p.current_stock, 0) + v.qty
            FROM unnest(${dedIds}::int[], ${dedQtys}::int[]) AS v(id, qty)
            WHERE p.id = v.id
          `;
        }
      }

      await sql`DELETE FROM sale_items WHERE sale_id = ${saleId}`;
      await sql`DELETE FROM sale_payments WHERE sale_id = ${saleId}`;
      await sql`DELETE FROM sales_returns WHERE sale_id = ${saleId}`;
      await sql`DELETE FROM invoices WHERE sale_id = ${saleId}`;
      await sql`DELETE FROM sales WHERE id = ${saleId}`;

      await safeEmitNotification(sql, {
        companyId: saleRows[0]?.company_id || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "sales",
        category: "dc_deleted",
        icon: "🗑️",
        title: `Delivery Challan #${saleRows[0]?.challan_number || saleId} Deleted`,
        message: `Deleted by @${user.username}. Product stock restored to inventory.`,
        targetRoute: "sales_dc_payments"
      });

      return res.status(200).json({ success: true, message: "Delivery Challan deleted and product stock restored to inventory successfully!" });
    }

    // ═══════════════ PAYMENT RECEIPTS LIST ═══════════════
    else if (action === "receipts-list") {
      if (!global.__receiptsBootResequenced) {
        global.__receiptsBootResequenced = true;
        await resequenceReceipts(sql, null);
      }

      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const cId = isAll ? null : toSafeInt(compQuery);

      const rowsPromise = sql`
        SELECT sp.*, s.challan_number, s.customer_name, s.cell_phone, s.grand_total as sale_grand_total,
               s.paid_amount as sale_paid_amount, s.pending_amount as sale_pending_amount,
               s.terms_conditions,
               COALESCE(
                 NULLIF(CASE WHEN sp.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(sp.modified_by_name) END, ''),
                 u_mod.username,
                 u.username
               ) as modified_by_name,
               COALESCE(sp.modified_at, sp.created_at) as modified_at,
               c.name as company_name, u.username as cashier_name, inv.invoice_number
        FROM sale_payments sp
        LEFT JOIN sales s ON sp.sale_id = s.id
        LEFT JOIN invoices inv ON inv.sale_id = s.id
        LEFT JOIN companies c ON sp.company_id = c.id
        LEFT JOIN users u ON sp.cashier_id = u.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(sp.modified_by, sp.cashier_id)
        WHERE (${isAll} OR sp.company_id = ${cId})
          AND (
            ${searchPat === null}
            OR COALESCE(sp.receipt_number, 'RCP-' || LPAD(sp.id::text, 3, '0')) ILIKE ${searchPat}
            OR COALESCE(inv.invoice_number, '') ILIKE ${searchPat}
            OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
            OR COALESCE(s.customer_name, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
            OR COALESCE(sp.payment_mode, '') ILIKE ${searchPat}
            OR COALESCE(sp.notes, '') ILIKE ${searchPat}
            OR COALESCE(sp.transaction_ref, '') ILIKE ${searchPat}
          )
        ORDER BY sp.payment_date DESC, sp.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM sale_payments sp
              LEFT JOIN sales s ON sp.sale_id = s.id
              LEFT JOIN invoices inv ON inv.sale_id = s.id
              LEFT JOIN companies c ON sp.company_id = c.id
              WHERE (${isAll} OR sp.company_id = ${cId})
                AND (
                  ${searchPat === null}
                  OR COALESCE(sp.receipt_number, 'RCP-' || LPAD(sp.id::text, 3, '0')) ILIKE ${searchPat}
                  OR COALESCE(inv.invoice_number, '') ILIKE ${searchPat}
                  OR COALESCE(s.challan_number, '') ILIKE ${searchPat}
                  OR COALESCE(s.customer_name, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR COALESCE(sp.payment_mode, '') ILIKE ${searchPat}
                  OR COALESCE(sp.notes, '') ILIKE ${searchPat}
                  OR COALESCE(sp.transaction_ref, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      const rcptSaleIds = [...new Set(rows.map(r => parseInt(r.sale_id, 10)).filter(n => !isNaN(n) && n > 0))];
      const retMap = new Map();
      if (rcptSaleIds.length > 0) {
        const retRows = await sql`
          SELECT sale_id, COUNT(id)::int as return_count, COALESCE(SUM(refund_amount), 0)::numeric as total_refunded
          FROM sales_returns WHERE sale_id = ANY(${rcptSaleIds}) GROUP BY sale_id
        `.catch(() => []);
        retRows.forEach(rr => retMap.set(parseInt(rr.sale_id, 10), rr));
      }
      rows.forEach(r => {
        const ret = retMap.get(r.sale_id);
        r.return_count = ret?.return_count || 0;
        r.total_refunded = ret?.total_refunded || 0;
      });
      return res.status(200).json({
        success: true,
        receipts: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ DELETE PAYMENT RECEIPT (SUPERADMIN ONLY) ═══════════════
    else if (action === "delete-payment" || action === "delete-receipt") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can delete payment receipts." });
      }
      const payId = parseInt(req.query.id || req.body?.id);
      if (!payId) return res.status(400).json({ error: "Payment Receipt ID required" });

      const payRows = await sql`SELECT * FROM sale_payments WHERE id = ${payId}`;
      if (payRows.length === 0) return res.status(404).json({ error: "Payment receipt not found" });

      const payObj = payRows[0];
      const saleId = payObj.sale_id;
      const compId = payObj.company_id;

      await sql`DELETE FROM sale_payments WHERE id = ${payId}`;

      // Recalculate sale payment totals
      if (saleId) {
        const sumRes = await sql`SELECT COALESCE(SUM(amount), 0) as total_paid FROM sale_payments WHERE sale_id = ${saleId}`;
        const totalPaid = parseFloat(sumRes[0].total_paid);
        const saleArr = await sql`SELECT grand_total FROM sales WHERE id = ${saleId}`;
        if (saleArr.length > 0) {
          const grandTotal = parseFloat(saleArr[0].grand_total);
          const newPending = Math.max(0, grandTotal - totalPaid);
          let newStatus = 'unpaid';
          if (newPending <= 0.01) newStatus = 'paid';
          else if (totalPaid > 0) newStatus = 'partially_paid';

          await sql`
            UPDATE sales SET
              paid_amount = ${totalPaid},
              pending_amount = ${newPending},
              payment_status = ${newStatus}
            WHERE id = ${saleId}
            RETURNING id
          `;
        }
      }

      // Re-sequence remaining payment receipts so numbers stay gapless and strictly sequential
      await resequenceReceipts(sql, compId);

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "sales",
        category: "receipt_deleted",
        icon: "🗑️",
        title: `Payment Receipt #${payObj.receipt_number || payId} Deleted (₹${parseFloat(payObj.amount || 0).toLocaleString("en-IN")})`,
        message: `Deleted by @${user.username}. Sale balance recalculated & receipt sequence updated.`,
        targetRoute: "sales_receipts"
      });

      return res.status(200).json({ success: true, message: "Payment receipt deleted, balance updated & receipt numbers re-sequenced successfully!" });
    }

    // ═══════════════ SEARCH SOLD ITEMS FOR RETURNS ═══════════════
    else if (action === "search-sold-items") {
      const { q } = req.query;
      const pg = parsePaginationParams(req, 10);
      const searchStr = (q || "").trim();
      const pattern = searchStr ? ('%' + searchStr + '%') : null;
      const cId = isNaN(parseInt(compQuery, 10)) ? null : parseInt(compQuery, 10);
      const useAll = isAll || !cId;

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM sale_items si
          JOIN sales s ON si.sale_id = s.id
          LEFT JOIN invoices inv ON inv.sale_id = s.id
          LEFT JOIN products p ON si.product_id = p.id
          WHERE (${useAll} OR s.company_id = ${cId})
            AND (s.is_custom IS NOT TRUE OR s.is_custom = false)
            AND COALESCE(s.cancelled, false) = false
            AND COALESCE(inv.cancelled, false) = false
            AND (
              ${pattern === null}
              OR s.challan_number ILIKE ${pattern}
              OR inv.invoice_number ILIKE ${pattern}
              OR s.customer_name ILIKE ${pattern}
              OR s.cell_phone ILIKE ${pattern}
              OR p.name ILIKE ${pattern}
              OR p.brand ILIKE ${pattern}
              OR p.model ILIKE ${pattern}
              OR si.description ILIKE ${pattern}
              OR si.serial_number ILIKE ${pattern}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT si.*, s.challan_number, inv.invoice_number, s.sale_date, s.customer_name, s.cell_phone, s.company_id,
               COALESCE(p.name, si.description, 'Product Item') as product_name, p.brand, p.model, c.name as company_name,
               COALESCE(s.modified_by, si.modified_by, s.created_by) as modified_by,
               COALESCE(
                 NULLIF(CASE WHEN COALESCE(s.modified_by_name, si.modified_by_name) ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(COALESCE(s.modified_by_name, si.modified_by_name)) END, ''),
                 u_mod.username
               ) as modified_by_name,
               COALESCE(s.modified_at, si.modified_at, s.created_at) as modified_at,
               COALESCE(sr.total_returned_qty, 0)::int as returned_qty,
               CASE WHEN COALESCE(sr.total_returned_qty, 0) >= si.quantity THEN true ELSE false END as is_returned,
               sr.return_number, sr.return_date
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        LEFT JOIN invoices inv ON inv.sale_id = s.id
        LEFT JOIN products p ON si.product_id = p.id
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, si.modified_by, s.created_by)
        LEFT JOIN (
          SELECT sale_id, product_id, serial_number,
                 SUM(quantity_returned)::int as total_returned_qty,
                 MAX(return_number) as return_number,
                 MAX(return_date) as return_date
          FROM sales_returns
          GROUP BY sale_id, product_id, serial_number
        ) sr ON sr.sale_id = si.sale_id
             AND (
               (si.serial_number IS NOT NULL AND si.serial_number != '' AND LOWER(TRIM(sr.serial_number)) = LOWER(TRIM(si.serial_number)))
               OR ((si.serial_number IS NULL OR si.serial_number = '') AND (sr.product_id = si.product_id OR sr.product_id IS NULL))
             )
        WHERE (${useAll} OR s.company_id = ${cId})
          AND (s.is_custom IS NOT TRUE OR s.is_custom = false)
          AND COALESCE(s.cancelled, false) = false
          AND COALESCE(inv.cancelled, false) = false
          AND (
            ${pattern === null}
            OR s.challan_number ILIKE ${pattern}
            OR inv.invoice_number ILIKE ${pattern}
            OR s.customer_name ILIKE ${pattern}
            OR s.cell_phone ILIKE ${pattern}
            OR p.name ILIKE ${pattern}
            OR p.brand ILIKE ${pattern}
            OR p.model ILIKE ${pattern}
            OR si.description ILIKE ${pattern}
            OR si.serial_number ILIKE ${pattern}
          )
        ORDER BY s.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 50} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        items: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ PROCESS SALES RETURN ═══════════════
    else if (action === "process-return") {
      const {
        sale_id, product_id, product_name, serial_number, quantity_returned, rate,
        refund_amount, cash_amount, upi_amount, bank_amount,
        upi_ref, bank_ref, receiving_bank, reason, return_date
      } = req.body;

      let saleId = sale_id ? parseInt(sale_id) : null;
      let productId = product_id ? parseInt(product_id) : null;
      let qtyRet = parseInt(quantity_returned || 1);

      if (!saleId || isNaN(saleId) || !qtyRet || isNaN(qtyRet) || qtyRet <= 0) {
        return res.status(400).json({ error: "Valid Sale ID and Quantity Returned are required" });
      }

      await sql`
        CREATE TABLE IF NOT EXISTS sales_returns (
          id SERIAL PRIMARY KEY,
          return_number VARCHAR(50) NOT NULL,
          company_id INT REFERENCES companies(id) ON DELETE CASCADE,
          sale_id INT REFERENCES sales(id) ON DELETE CASCADE,
          customer_id INT REFERENCES customers(id) ON DELETE SET NULL,
          customer_name VARCHAR(255),
          customer_phone VARCHAR(50),
          product_id INT REFERENCES products(id) ON DELETE CASCADE,
          product_name VARCHAR(255),
          serial_number VARCHAR(100),
          quantity_returned INT NOT NULL DEFAULT 1,
          rate NUMERIC(12,2) DEFAULT 0,
          refund_amount NUMERIC(12,2) DEFAULT 0,
          cash_amount NUMERIC(12,2) DEFAULT 0,
          upi_amount NUMERIC(12,2) DEFAULT 0,
          bank_amount NUMERIC(12,2) DEFAULT 0,
          upi_ref VARCHAR(100),
          bank_ref VARCHAR(100),
          receiving_bank VARCHAR(100),
          reason TEXT,
          return_date TIMESTAMP DEFAULT NOW(),
          created_by INT REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMP DEFAULT NOW()
        );
      `;

      const sRows = await sql`SELECT * FROM sales WHERE id = ${saleId}`;
      if (sRows.length === 0) return res.status(404).json({ error: "Sale record not found" });
      const saleObj = sRows[0];
      if (saleObj.cancelled === true || String(saleObj.status || "").toLowerCase() === "cancelled") {
        return res.status(400).json({ error: "Cannot process sales return: This invoice / sale has already been cancelled and inventory has already been restored." });
      }
      const cancelledInvForReturn = await sql`
        SELECT id FROM invoices WHERE sale_id = ${saleId} AND COALESCE(cancelled, false) = true LIMIT 1
      `.catch(() => []);
      if (cancelledInvForReturn.length > 0) {
        return res.status(400).json({ error: "Cannot process sales return: Linked Tax Invoice has already been cancelled and inventory restored." });
      }
      if (!(await canUserEditCompanyRecord(sql, user, saleObj.company_id))) {
        return res.status(403).json({ error: "Access denied. Cannot process return for another company's sale." });
      }

      // 10-day return eligibility policy enforcement: only Superadmin can authorize returns past 10 days
      if (saleObj.sale_date) {
        const dateStr = String(saleObj.sale_date).split('T')[0];
        const parts = dateStr.split('-');
        let daysPassed = 0;
        if (parts.length === 3) {
          const sDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
          const now = new Date();
          const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          daysPassed = Math.max(0, Math.floor((today.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)));
        }
        const isSuper = user && (user.role === 'superadmin' || user.username === 'superadmin');

        if (daysPassed > 10 && !isSuper) {
          return res.status(403).json({
            error: `Return window expired! This product was purchased on ${dateStr} (${daysPassed} days ago). Returns are only eligible within 10 days of purchase. Only a Superadmin can authorize returns beyond 10 days.`
          });
        }
      }

      // Duplicate return check to prevent returning an already returned product or serial number
      if (serial_number && serial_number.trim()) {
        const existingRet = await sql`
          SELECT return_number FROM sales_returns 
          WHERE sale_id = ${saleId} AND LOWER(TRIM(serial_number)) = LOWER(TRIM(${serial_number.trim()}))
          LIMIT 1
        `;
        if (existingRet.length > 0) {
          return res.status(400).json({ error: `This product item with Serial No. '${serial_number.trim()}' has already been returned (Return Voucher #${existingRet[0].return_number}) and cannot be re-initiated for return.` });
        }
      } else {
        const targetPId = productId || null;
        if (targetPId) {
          const sumRet = await sql`
            SELECT COALESCE(SUM(quantity_returned), 0)::int as total_returned 
            FROM sales_returns 
            WHERE sale_id = ${saleId} AND product_id = ${targetPId}
          `;
          const itemQtyRes = await sql`
            SELECT quantity FROM sale_items 
            WHERE sale_id = ${saleId} AND product_id = ${targetPId} 
            LIMIT 1
          `;
          const soldQty = itemQtyRes.length > 0 ? itemQtyRes[0].quantity : 1;
          if ((sumRet[0].total_returned + qtyRet) > soldQty) {
            return res.status(400).json({ error: `Cannot process return. Already returned ${sumRet[0].total_returned} out of ${soldQty} sold units for this product.` });
          }
        }
      }

      let validProductId = null;
      let prodObj = {};

      if (productId && !isNaN(productId)) {
        const pRows = await sql`SELECT * FROM products WHERE id = ${productId}`;
        if (pRows.length > 0) {
          validProductId = pRows[0].id;
          prodObj = pRows[0];
        }
      }

      // Auto-resolve product_id if null or not found in products table
      if (!validProductId) {
        let matchingItems;
        if (serial_number && serial_number.trim()) {
          matchingItems = await sql`SELECT product_id FROM sale_items WHERE sale_id = ${saleObj.id} AND serial_number = ${serial_number.trim()} AND product_id IS NOT NULL LIMIT 1`;
        }
        if (!matchingItems || matchingItems.length === 0 || !matchingItems[0].product_id) {
          matchingItems = await sql`SELECT product_id FROM sale_items WHERE sale_id = ${saleObj.id} AND product_id IS NOT NULL LIMIT 1`;
        }
        if (matchingItems && matchingItems.length > 0 && matchingItems[0].product_id) {
          const candidateId = parseInt(matchingItems[0].product_id);
          const pCheck = await sql`SELECT * FROM products WHERE id = ${candidateId}`;
          if (pCheck.length > 0) {
            validProductId = pCheck[0].id;
            prodObj = pCheck[0];
          }
        }
      }

      const returnNo = await getNextFamilyReturnNumber(sql, saleObj.company_id);

      const refAmt = parseFloat(refund_amount || 0);
      const cashAmt = parseFloat(cash_amount || 0);
      const upiAmt = parseFloat(upi_amount || 0);
      const bankAmt = parseFloat(bank_amount || 0);

      const newRet = await sql`
        INSERT INTO sales_returns (
          return_number, company_id, sale_id, customer_id, customer_name, customer_phone,
          product_id, product_name, serial_number, quantity_returned, rate,
          refund_amount, cash_amount, upi_amount, bank_amount, upi_ref, bank_ref,
          receiving_bank, reason, return_date, created_by
        ) VALUES (
          ${returnNo}, ${saleObj.company_id}, ${saleObj.id}, ${saleObj.customer_id},
          ${saleObj.customer_name || 'Counter Customer'}, ${saleObj.cell_phone || null},
          ${validProductId || null}, ${prodObj.name || product_name || 'Returned Product'}, ${serial_number || null},
          ${qtyRet}, ${parseFloat(rate || 0)}, ${refAmt}, ${cashAmt}, ${upiAmt}, ${bankAmt},
          ${upi_ref || null}, ${bank_ref || null}, ${receiving_bank || null}, ${reason || null},
          ${return_date || 'NOW()'}, ${user.id}
        )
        RETURNING *
      `;

      // INCREMENT INVENTORY STOCK FOR THE RETURNED PRODUCT IF PRODUCT ID IS VALID
      if (validProductId) {
        await sql`
          UPDATE products SET current_stock = current_stock + ${qtyRet}
          WHERE id = ${validProductId}
        `;
      }

      const compRows = await sql`SELECT * FROM companies WHERE id = ${saleObj.company_id}`;
      const companyObj = compRows[0] || {};

      await safeEmitNotification(sql, {
        companyId: saleObj.company_id,
        companyName: companyObj.name || null,
        roles: ["storeadmin", "sales", "inventory", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "sales",
        category: "sales_return_processed",
        icon: "↩️",
        title: `Sales Return #${returnNo} Processed (₹${refAmt.toLocaleString("en-IN")})`,
        message: `${qtyRet}x ${prodObj.name || product_name || "Item"} returned by ${saleObj.customer_name || "Customer"}${reason ? ` • Reason: ${reason}` : ""}.`,
        targetRoute: "sales_returns",
        referenceType: "sales_returns",
        referenceId: newRet[0]?.id
      });

      return res.status(200).json({
        success: true,
        message: `Sales return ${returnNo} processed successfully! Stock updated.`,
        return_data: newRet[0],
        sale_data: saleObj,
        company_data: companyObj,
        product_data: prodObj
      });
    }

    // ═══════════════ LIST SALES RETURNS ═══════════════
    else if (action === "list-returns") {
      const pg = parsePaginationParams(req, 10);
      const cId = isAll ? null : parseInt(compQuery, 10);
      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total FROM sales_returns r
          WHERE (${isAll} OR r.company_id = ${cId})
        `;
        totalCount = cntRows[0]?.total || 0;
      }
      const rows = await sql`
        SELECT r.*, c.name as company_name, s.challan_number,
               u_mod.username as modified_by_username
        FROM sales_returns r
        LEFT JOIN sales s ON r.sale_id = s.id
        LEFT JOIN companies c ON r.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(r.modified_by, r.created_by)
        WHERE (${isAll} OR r.company_id = ${cId})
        ORDER BY r.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        returns: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ GET RETURN DETAILS FOR PRINTING ═══════════════
    else if (action === "get-return-details") {
      const { id } = req.query;
      if (!id) return res.status(400).json({ error: "Return ID required" });

      const retRows = await sql`SELECT * FROM sales_returns WHERE id = ${parseInt(id)}`;
      if (retRows.length === 0) return res.status(404).json({ error: "Return record not found" });

      const retObj = retRows[0];
      if (!(await canUserEditCompanyRecord(sql, user, retObj.company_id))) {
        return res.status(403).json({ error: "Access denied for another company's return record." });
      }
      const sRows = await sql`SELECT * FROM sales WHERE id = ${retObj.sale_id}`;
      const cRows = await sql`SELECT * FROM companies WHERE id = ${retObj.company_id}`;
      const pRows = await sql`SELECT * FROM products WHERE id = ${retObj.product_id}`;

      return res.status(200).json({
        success: true,
        return_data: retObj,
        sale_data: sRows[0] || {},
        company_data: cRows[0] || {},
        product_data: pRows[0] || {}
      });
    }

    else {
      return res.status(404).json({ error: `Action '${action}' not recognized` });
    }

  } catch (error) {
    console.error(`api/sales error [${action}]:`, error);
    return res.status(500).json(safeErrorPayload("Server error", error));
  }
});
