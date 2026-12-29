const { getSQL } = require("../shared/db");
const { getNextFamilyPoNumber, getCompanyFamilyInfo } = require("../shared/companyFamily");
const {
  validateAndNormalizeUpload,
  validateUploadAttachmentList,
  applyNoIndexSecurityHeaders,
  parseStoredDataUrlForDownload
} = require("../shared/uploadSecurity");
const {
  parsePaginationParams,
  buildPaginationMeta,
  normalizeSearchQuery,
  buildSafeIlikePattern,
  applyPagedSliceFallback
} = require("../shared/pagination");
const { verifySessionToken } = require("../shared/authSession");
const { withRequestMonitor } = require("../shared/securityMonitor");
const { validateAndSanitizeRequest, isSuperadminUser, hasAnyRole, canAccessCompany, generateSecureOtp, safeErrorPayload } = require("../shared/sqlSafety");
const { MODULE_AUDIT_TABLES, ensureAuditColumnsForTables, hydrateActorUsernames } = require("../shared/auditTrail");
const { checkAndEmitStockAlerts, safeEmitNotification } = require("../shared/notificationCenter");
const { parseProductSearchTerms, filterAndRankProductRows } = require("../shared/inventorySearch");
const {
  buildReadCacheKey,
  shouldBypassReadCache,
  getOrLoadCached,
  sendCachedJsonResponse
} = require("../shared/readCache");
const {
  roundCurrency,
  parseSpreadsheetNumber,
  parseSpreadsheetGstRate,
  calculateRates
} = require("../shared/inventoryPricing");

let inventoryBootSchemaDone = false;

function safeInt(val, fallback = null) {
  if (val === null || val === undefined || val === "" || val === "all") return fallback;
  const p = parseInt(val, 10);
  return isNaN(p) ? fallback : p;
}

function safeNum(val, fallback = 0) {
  if (val === null || val === undefined || val === "" || val === "all") return fallback;
  const p = parseFloat(val);
  return isNaN(p) ? fallback : p;
}

async function ensureExpensesColumns(sql) {
  try {
    await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS invoice_date DATE;`;
    await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gstin VARCHAR(50);`;
    await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS dealer_receiver VARCHAR(255);`;
    await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS dealer_receiver_number VARCHAR(20);`;
    await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS dealer_receiver_email VARCHAR(100);`;
    await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS dealer_receiver_company VARCHAR(255);`;
  } catch (e) {
    // Ignore migration error if already exists
  }
}

let productSuppliersTableEnsured = false;
async function ensureProductSuppliersTable(sql) {
  if (productSuppliersTableEnsured) return;
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS product_suppliers (
        id SERIAL PRIMARY KEY,
        company_id INT REFERENCES companies(id) ON DELETE CASCADE,
        product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        supplier_id INT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
        is_primary BOOLEAN DEFAULT false,
        supplier_part_no VARCHAR(100),
        purchase_rate NUMERIC(15,2) DEFAULT 0,
        purchase_rate_incl_tax NUMERIC(15,2) DEFAULT 0,
        min_order_qty INT DEFAULT 1,
        lead_time_days INT DEFAULT 0,
        last_purchase_date DATE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        CONSTRAINT uq_product_supplier UNIQUE(product_id, supplier_id)
      )
    `;
    try { await sql`CREATE INDEX IF NOT EXISTS idx_prod_sup_product ON product_suppliers(product_id)`; } catch(e){}
    try { await sql`CREATE INDEX IF NOT EXISTS idx_prod_sup_supplier ON product_suppliers(supplier_id)`; } catch(e){}

    // Backfill existing single-supplier links into product_suppliers
    try {
      await sql`
        INSERT INTO product_suppliers (company_id, product_id, supplier_id, is_primary, purchase_rate, purchase_rate_incl_tax)
        SELECT p.company_id, p.id, p.supplier_id, true, COALESCE(p.purchase_rate, 0), COALESCE(p.purchase_rate_incl_tax, 0)
        FROM products p
        WHERE p.supplier_id IS NOT NULL AND p.is_active = true
        ON CONFLICT (product_id, supplier_id) DO NOTHING;
      `;
    } catch(e){}

    productSuppliersTableEnsured = true;
  } catch (err) {
    console.error("ensureProductSuppliersTable error:", err.message);
  }
}

async function syncProductSuppliers(sql, compId, productId, suppliersList, primarySupplierId) {
  const pId = safeInt(productId);
  if (!pId) return;
  const cId = safeInt(compId) || 1;

  if (!Array.isArray(suppliersList) || suppliersList.length === 0) {
    const singleSupId = safeInt(primarySupplierId);
    if (singleSupId) {
      await sql`
        INSERT INTO product_suppliers (company_id, product_id, supplier_id, is_primary, updated_at)
        VALUES (${cId}, ${pId}, ${singleSupId}, true, NOW())
        ON CONFLICT (product_id, supplier_id) DO UPDATE SET is_primary = true, updated_at = NOW();
      `;
      await sql`UPDATE product_suppliers SET is_primary = false WHERE product_id = ${pId} AND supplier_id != ${singleSupId}`;
      await sql`UPDATE products SET supplier_id = ${singleSupId} WHERE id = ${pId}`;
    } else if (Array.isArray(suppliersList) && suppliersList.length === 0) {
      await sql`DELETE FROM product_suppliers WHERE product_id = ${pId}`;
      await sql`UPDATE products SET supplier_id = NULL WHERE id = ${pId}`;
    }
    return;
  }

  // Find which supplier is primary
  let primarySup = suppliersList.find(s => Boolean(s.is_primary));
  if (!primarySup && primarySupplierId) {
    primarySup = suppliersList.find(s => safeInt(s.supplier_id) === safeInt(primarySupplierId));
  }
  if (!primarySup) {
    primarySup = suppliersList[0];
  }
  const resolvedPrimaryId = safeInt(primarySup?.supplier_id);

  const incomingSupIds = [];
  for (const s of suppliersList) {
    const sId = safeInt(s.supplier_id);
    if (!sId) continue;
    incomingSupIds.push(sId);

    const isPrimary = (sId === resolvedPrimaryId);
    const partNo = (s.supplier_part_no || s.part_no || '').toString().trim() || null;
    const pRate = safeNum(s.purchase_rate, 0);
    const pRateIncl = safeNum(s.purchase_rate_incl_tax, 0);
    const minQty = safeInt(s.min_order_qty, 1);
    const leadDays = safeInt(s.lead_time_days, 0);
    const lastDate = s.last_purchase_date ? new Date(s.last_purchase_date) : null;
    const notes = (s.notes || '').toString().trim() || null;

    await sql`
      INSERT INTO product_suppliers (
        company_id, product_id, supplier_id, is_primary, supplier_part_no,
        purchase_rate, purchase_rate_incl_tax, min_order_qty, lead_time_days,
        last_purchase_date, notes, created_at, updated_at
      ) VALUES (
        ${cId}, ${pId}, ${sId}, ${isPrimary}, ${partNo},
        ${pRate}, ${pRateIncl}, ${minQty}, ${leadDays},
        ${lastDate}, ${notes}, NOW(), NOW()
      )
      ON CONFLICT (product_id, supplier_id) DO UPDATE SET
        is_primary = EXCLUDED.is_primary,
        supplier_part_no = COALESCE(EXCLUDED.supplier_part_no, product_suppliers.supplier_part_no),
        purchase_rate = CASE WHEN EXCLUDED.purchase_rate > 0 THEN EXCLUDED.purchase_rate ELSE product_suppliers.purchase_rate END,
        purchase_rate_incl_tax = CASE WHEN EXCLUDED.purchase_rate_incl_tax > 0 THEN EXCLUDED.purchase_rate_incl_tax ELSE product_suppliers.purchase_rate_incl_tax END,
        min_order_qty = COALESCE(EXCLUDED.min_order_qty, product_suppliers.min_order_qty),
        lead_time_days = COALESCE(EXCLUDED.lead_time_days, product_suppliers.lead_time_days),
        last_purchase_date = COALESCE(EXCLUDED.last_purchase_date, product_suppliers.last_purchase_date),
        notes = COALESCE(EXCLUDED.notes, product_suppliers.notes),
        updated_at = NOW();
    `;
  }

  // Remove suppliers that were deleted from the list
  if (incomingSupIds.length > 0) {
    await sql`
      DELETE FROM product_suppliers
      WHERE product_id = ${pId} AND supplier_id != ALL(${incomingSupIds});
    `;
  }

  // Keep products.supplier_id synced with the primary supplier
  if (resolvedPrimaryId) {
    await sql`UPDATE products SET supplier_id = ${resolvedPrimaryId} WHERE id = ${pId}`;
  }
}

function buildSiblingSupplierSyncPlan(sourceLinks = [], existingSiblingLinks = [], sourcePrimarySupplierId = null) {
  const shareableLinks = (sourceLinks || []).filter(l => l && l.supplier_id && l.sup_shared !== false);
  const shareableIds = shareableLinks.map(l => parseInt(l.supplier_id, 10)).filter(n => !isNaN(n));
  const shareablePrimary = shareableLinks.find(l => Boolean(l.is_primary))
    || shareableLinks.find(l => sourcePrimarySupplierId && parseInt(l.supplier_id, 10) === parseInt(sourcePrimarySupplierId, 10))
    || shareableLinks[0]
    || null;
  const shareablePrimaryId = shareablePrimary ? parseInt(shareablePrimary.supplier_id, 10) : null;

  const existingHasPrivatePrimary = (existingSiblingLinks || []).some(
    l => Boolean(l.is_primary) && l.sup_shared === false
  );
  const sharedIdsToRemove = (existingSiblingLinks || [])
    .filter(l => l.sup_shared !== false && !shareableIds.includes(parseInt(l.supplier_id, 10)))
    .map(l => parseInt(l.supplier_id, 10));

  return {
    shareableLinks,
    shareableIds,
    shareablePrimaryId,
    existingHasPrivatePrimary,
    sharedIdsToRemove
  };
}

async function resolveFamilyCompIds(sql, compId) {
  const cid = safeInt(compId) || 1;
  try {
    const famInfo = await getCompanyFamilyInfo(sql, cid);
    if (famInfo && Array.isArray(famInfo.familyCompIds) && famInfo.familyCompIds.length > 0) {
      return famInfo.familyCompIds.map(x => parseInt(x, 10)).filter(n => !isNaN(n));
    }
  } catch (e) {}
  return [cid];
}

async function findOrCreateCompanySupplier(sql, compId, supplierName, options = {}) {
  const cleanName = (supplierName || '').toString().trim();
  if (!cleanName || /^(unassigned|supplier\s*name|n\/a|none|-)$/i.test(cleanName)) return null;
  const cid = safeInt(compId) || 1;
  const familyIds = await resolveFamilyCompIds(sql, cid);

  // Prioritize: 1) Exact branch supplier, 2) Shared supplier in company family, 3) Shared universal (company_id IS NULL)
  const matches = await sql`
    SELECT id, company_id, COALESCE(share_across_branches, true) as share_across_branches
    FROM suppliers
    WHERE is_active = true
      AND (LOWER(TRIM(legal_name)) = LOWER(${cleanName}) OR LOWER(TRIM(COALESCE(trade_name, ''))) = LOWER(${cleanName}))
      AND (
        company_id = ${cid}
        OR (COALESCE(share_across_branches, true) = true AND (company_id = ANY(${familyIds}) OR company_id IS NULL))
      )
    ORDER BY
      CASE
        WHEN company_id = ${cid} THEN 1
        WHEN company_id = ANY(${familyIds}) THEN 2
        ELSE 3
      END ASC,
      id ASC
    LIMIT 1
  `;

  if (matches.length > 0) return matches[0].id;

  const isShared = options.share_across_branches !== false;
  const inserted = await sql`
    INSERT INTO suppliers (company_id, legal_name, trade_name, share_across_branches, is_active)
    VALUES (${cid}, ${cleanName}, ${cleanName}, ${isShared}, true)
    RETURNING id
  `;
  return inserted[0]?.id || null;
}

async function upsertProductSupplierLinks(sql, destCompId, destProdId, linksToSync = [], {
  replaceRemovedShared = false,
  sourcePrimarySupplierId = null
} = {}) {
  const cid = safeInt(destCompId) || 1;
  const pid = safeInt(destProdId);
  if (!pid) return;

  const existingDestLinks = await sql`
    SELECT ps.supplier_id, ps.is_primary, COALESCE(s.share_across_branches, true) as sup_shared
    FROM product_suppliers ps
    JOIN suppliers s ON ps.supplier_id = s.id
    WHERE ps.product_id = ${pid}
  `;

  const plan = buildSiblingSupplierSyncPlan(linksToSync, existingDestLinks, sourcePrimarySupplierId);

  for (const link of plan.shareableLinks) {
    const sid = safeInt(link.supplier_id);
    if (!sid) continue;
    const isPrim = !plan.existingHasPrivatePrimary && (sid === plan.shareablePrimaryId);
    await sql`
      INSERT INTO product_suppliers (
        company_id, product_id, supplier_id, is_primary, supplier_part_no,
        purchase_rate, purchase_rate_incl_tax, min_order_qty, lead_time_days,
        last_purchase_date, notes, created_at, updated_at
      ) VALUES (
        ${cid}, ${pid}, ${sid}, ${isPrim}, ${link.supplier_part_no || null},
        ${safeNum(link.purchase_rate, 0)}, ${safeNum(link.purchase_rate_incl_tax, 0)},
        ${safeInt(link.min_order_qty, 1)}, ${safeInt(link.lead_time_days, 0)},
        ${link.last_purchase_date || null}, ${link.notes || null}, NOW(), NOW()
      )
      ON CONFLICT (product_id, supplier_id) DO UPDATE SET
        company_id = EXCLUDED.company_id,
        is_primary = CASE WHEN ${plan.existingHasPrivatePrimary} THEN product_suppliers.is_primary ELSE EXCLUDED.is_primary END,
        supplier_part_no = COALESCE(EXCLUDED.supplier_part_no, product_suppliers.supplier_part_no),
        purchase_rate = CASE WHEN EXCLUDED.purchase_rate > 0 THEN EXCLUDED.purchase_rate ELSE product_suppliers.purchase_rate END,
        purchase_rate_incl_tax = CASE WHEN EXCLUDED.purchase_rate_incl_tax > 0 THEN EXCLUDED.purchase_rate_incl_tax ELSE product_suppliers.purchase_rate_incl_tax END,
        min_order_qty = COALESCE(EXCLUDED.min_order_qty, product_suppliers.min_order_qty),
        lead_time_days = COALESCE(EXCLUDED.lead_time_days, product_suppliers.lead_time_days),
        last_purchase_date = COALESCE(EXCLUDED.last_purchase_date, product_suppliers.last_purchase_date),
        notes = COALESCE(EXCLUDED.notes, product_suppliers.notes),
        updated_at = NOW();
    `;
  }

  if (replaceRemovedShared && plan.sharedIdsToRemove.length > 0) {
    await sql`
      DELETE FROM product_suppliers
      WHERE product_id = ${pid} AND supplier_id = ANY(${plan.sharedIdsToRemove})
    `;
  }

  if (!plan.existingHasPrivatePrimary) {
    if (plan.shareablePrimaryId) {
      await sql`UPDATE products SET supplier_id = ${plan.shareablePrimaryId} WHERE id = ${pid}`;
    } else if (replaceRemovedShared) {
      await sql`
        UPDATE products SET supplier_id = (
          SELECT supplier_id FROM product_suppliers WHERE product_id = ${pid} ORDER BY is_primary DESC, id ASC LIMIT 1
        ) WHERE id = ${pid}
      `;
    }
  }
}

async function syncProductSuppliersAcrossFamilyBranches(sql, sourceCompId, sourceProdMeta, { force = false } = {}) {
  const srcCompId = safeInt(sourceCompId);
  const srcProdId = safeInt(sourceProdMeta?.id);
  const pName = (sourceProdMeta?.name || '').toString().trim();
  if (!srcCompId || !srcProdId || !pName) return 0;
  if (sourceProdMeta.sync_suppliers_across_branches === false && !force) return 0;

  const familyIds = await resolveFamilyCompIds(sql, srcCompId);
  const siblingIds = familyIds.filter(id => id !== srcCompId);
  if (siblingIds.length === 0) return 0;

  const pModel = (sourceProdMeta.model || '').toString().trim();
  const pBrand = (sourceProdMeta.brand || '').toString().trim();

  let siblingProducts = [];
  if (pModel) {
    siblingProducts = await sql`
      SELECT id, company_id, brand, supplier_id, COALESCE(sync_suppliers_across_branches, true) as sync_suppliers_across_branches
      FROM products
      WHERE is_active = true
        AND company_id = ANY(${siblingIds})
        AND LOWER(TRIM(name)) = LOWER(TRIM(${pName}))
        AND LOWER(TRIM(COALESCE(model, ''))) = LOWER(TRIM(${pModel}))
        AND COALESCE(sync_suppliers_across_branches, true) = true
    `;
  } else {
    siblingProducts = await sql`
      SELECT id, company_id, brand, supplier_id, COALESCE(sync_suppliers_across_branches, true) as sync_suppliers_across_branches
      FROM products
      WHERE is_active = true
        AND company_id = ANY(${siblingIds})
        AND LOWER(TRIM(name)) = LOWER(TRIM(${pName}))
        AND (model IS NULL OR TRIM(model) = '')
        AND COALESCE(sync_suppliers_across_branches, true) = true
    `;
  }

  if (pBrand) {
    const exactBrandMatches = siblingProducts.filter(
      sp => !sp.brand || sp.brand.trim().toLowerCase() === pBrand.toLowerCase()
    );
    siblingProducts = exactBrandMatches;
  }

  if (siblingProducts.length === 0) return 0;

  const sourceLinks = await sql`
    SELECT ps.*, COALESCE(s.share_across_branches, true) as sup_shared
    FROM product_suppliers ps
    JOIN suppliers s ON ps.supplier_id = s.id
    WHERE ps.product_id = ${srcProdId}
    ORDER BY ps.is_primary DESC, ps.id ASC
  `;

  let syncedCount = 0;
  for (const sib of siblingProducts) {
    await upsertProductSupplierLinks(sql, sib.company_id, sib.id, sourceLinks, {
      replaceRemovedShared: true,
      sourcePrimarySupplierId: sourceProdMeta.supplier_id
    });
    syncedCount++;
  }
  return syncedCount;
}

async function syncTransferredProductSuppliers(sql, srcProdId, destCompId, destProdId) {
  const sPid = safeInt(srcProdId);
  const dCid = safeInt(destCompId);
  const dPid = safeInt(destProdId);
  if (!sPid || !dCid || !dPid) return;

  const destProdRows = await sql`SELECT id, supplier_id, COALESCE(sync_suppliers_across_branches, true) as sync_suppliers_across_branches FROM products WHERE id = ${dPid}`;
  const destProd = destProdRows[0];
  if (!destProd || destProd.sync_suppliers_across_branches === false) return;

  const srcLinks = await sql`
    SELECT ps.*,
      CASE
        WHEN COALESCE(s.share_across_branches, true) = true OR s.company_id = ${dCid} OR s.company_id IS NULL THEN true
        ELSE false
      END as sup_shared
    FROM product_suppliers ps
    JOIN suppliers s ON ps.supplier_id = s.id
    WHERE ps.product_id = ${sPid}
    ORDER BY ps.is_primary DESC, ps.id ASC
  `;

  if (srcLinks.length > 0) {
    await upsertProductSupplierLinks(sql, dCid, dPid, srcLinks, {
      replaceRemovedShared: false
    });
  }
}

function parseSkuNumber(sku) {
  if (!sku) return null;
  const unwrapped = sku.toString().trim().replace(/^(?:DEL-\d+-)+/i, '').trim();
  const m = unwrapped.match(/^SKU-(\d+)$/i);
  return m ? parseInt(m[1], 10) : null;
}

function unwrapDeletedSkuPrefix(sku) {
  if (!sku) return '';
  return sku.toString().trim().replace(/^(?:DEL-\d+-)+/i, '').trim();
}

/**
 * Repairs duplicate, DEL-prefixed, TEMP-, or blank active SKUs for a company
 * WITHOUT ever shifting clean SKUs across deleted-product gaps.
 * Printed barcodes on existing products are preserved verbatim.
 */
async function repairDuplicateCompanySkus(sql, compId) {
  const cid = safeInt(compId);
  if (!cid) return { fixedCount: 0 };
  try {
    const products = await sql`
      SELECT id, sku, created_at FROM products
      WHERE company_id = ${cid} AND is_active = true
      ORDER BY id ASC
    `;
    if (!products || products.length === 0) return { fixedCount: 0 };

    const numericRows = [];
    const customRows = [];
    const missingRows = [];

    for (const p of products) {
      const origSku = p.sku ? p.sku.toString().trim() : '';
      const cleanSku = unwrapDeletedSkuPrefix(origSku);
      if (!cleanSku || /^TEMP-SKU-/i.test(cleanSku)) {
        missingRows.push({ id: p.id, origSku });
        continue;
      }
      const numMatch = cleanSku.match(/^SKU-(\d+)$/i);
      if (numMatch) {
        numericRows.push({
          id: p.id,
          origSku,
          cleanSku,
          num: parseInt(numMatch[1], 10)
        });
      } else {
        customRows.push({ id: p.id, origSku, cleanSku });
      }
    }

    numericRows.sort((a, b) => (a.num - b.num) || (a.id - b.id));

    const usedLowerSkus = new Set();
    const changes = [];
    let lastNum = 0;

    for (const r of numericRows) {
      let targetSku = r.cleanSku;
      if (r.num > lastNum && !usedLowerSkus.has(r.cleanSku.toLowerCase())) {
        lastNum = r.num;
        usedLowerSkus.add(targetSku.toLowerCase());
      } else {
        let nextNum = Math.max(lastNum, r.num) + 1;
        while (usedLowerSkus.has(`sku-${String(nextNum).padStart(3, '0')}`)) {
          nextNum++;
        }
        targetSku = `SKU-${String(nextNum).padStart(3, '0')}`;
        lastNum = nextNum;
        usedLowerSkus.add(targetSku.toLowerCase());
      }
      if (targetSku !== r.origSku) {
        changes.push({ id: r.id, nextSku: targetSku });
      }
    }

    for (const r of customRows) {
      let targetSku = r.cleanSku;
      if (!usedLowerSkus.has(targetSku.toLowerCase())) {
        usedLowerSkus.add(targetSku.toLowerCase());
      } else {
        let suffix = 2;
        while (usedLowerSkus.has(`${r.cleanSku}-${suffix}`.toLowerCase())) {
          suffix++;
        }
        targetSku = `${r.cleanSku}-${suffix}`;
        usedLowerSkus.add(targetSku.toLowerCase());
      }
      if (targetSku !== r.origSku) {
        changes.push({ id: r.id, nextSku: targetSku });
      }
    }

    if (missingRows.length > 0) {
      const allCompSkus = await sql`
        SELECT sku FROM products WHERE company_id = ${cid} AND sku IS NOT NULL
      `;
      let baseMax = lastNum;
      for (const row of (allCompSkus || [])) {
        const n = parseSkuNumber(row.sku);
        if (n !== null && n > baseMax) baseMax = n;
      }
      for (const m of missingRows) {
        let nextNum = baseMax + 1;
        while (usedLowerSkus.has(`sku-${String(nextNum).padStart(3, '0')}`)) {
          nextNum++;
        }
        baseMax = nextNum;
        const targetSku = `SKU-${String(nextNum).padStart(3, '0')}`;
        usedLowerSkus.add(targetSku.toLowerCase());
        changes.push({ id: m.id, nextSku: targetSku });
      }
    }

    if (changes.length === 0) return { fixedCount: 0 };

    // Pass 1: Temporary unique SKUs on changed rows only
    for (const c of changes) {
      await sql`UPDATE products SET sku = ${'TEMP-SKU-' + c.id} WHERE id = ${c.id}`;
    }
    // Pass 2: Assign final deduplicated SKUs
    for (const c of changes) {
      await sql`UPDATE products SET sku = ${c.nextSku} WHERE id = ${c.id}`;
    }

    return { fixedCount: changes.length };
  } catch (err) {
    console.error(`repairDuplicateCompanySkus error for company ${cid}:`, err.message);
    return { fixedCount: 0 };
  }
}

async function ensureCompanySkusUnique(sql, compId) {
  const cid = safeInt(compId);
  if (!cid) return;
  try {
    const chk = await sql`
      SELECT
        EXISTS (
          SELECT 1 FROM products
          WHERE company_id = ${cid} AND is_active = true
            AND sku IS NOT NULL AND TRIM(sku) != ''
          GROUP BY LOWER(TRIM(sku)) HAVING COUNT(*) > 1
        ) AS has_dups,
        EXISTS (
          SELECT 1 FROM products
          WHERE company_id = ${cid} AND is_active = true
            AND (sku IS NULL OR TRIM(sku) = '' OR sku ~* '^DEL-[0-9]+-' OR sku ~* '^TEMP-SKU-')
        ) AS has_broken
    `;
    if (chk[0]?.has_dups || chk[0]?.has_broken) {
      await repairDuplicateCompanySkus(sql, cid);
    }
  } catch (err) {
    console.error(`ensureCompanySkusUnique error for company ${cid}:`, err.message);
  }
}

async function getNextSkuNumber(sql, compId) {
  const cid = safeInt(compId) || 1;
  try {
    // Check ALL rows (active + deleted) so deleted SKU numbers are never reused or shifted
    const allProducts = await sql`
      SELECT sku FROM products
      WHERE company_id = ${cid} AND sku IS NOT NULL
    `;

    let maxNum = 0;
    for (const p of (allProducts || [])) {
      const num = parseSkuNumber(p.sku);
      if (num !== null && num > maxNum) maxNum = num;
    }
    return maxNum;
  } catch (err) {
    console.error(`getNextSkuNumber error for company ${cid}:`, err.message);
    return 0;
  }
}

// Rate / GST helpers are imported from ../shared/inventoryPricing (roundCurrency, parseSpreadsheetNumber, parseSpreadsheetGstRate, calculateRates)

function roundMoney(n) {
  return Math.round(((parseFloat(n) || 0) + Number.EPSILON) * 100) / 100;
}

function resolvePurchaseDiscountRupees(baseAmount, discType, discValue, fallbackRupees = 0) {
  const mode = (discType || 'flat').toString().toLowerCase() === 'percent' ? 'percent' : 'flat';
  const parsedVal = (discValue !== undefined && discValue !== null && discValue !== '')
    ? parseFloat(discValue)
    : NaN;
  const fallbackAmt = parseFloat(fallbackRupees) || 0;
  // Legacy rows created prior to discount_value column have discount_type='flat', discount_value=0, discount=N
  let rawVal = !isNaN(parsedVal) ? parsedVal : fallbackAmt;
  if (mode === 'flat' && !(rawVal > 0) && fallbackAmt > 0) {
    rawVal = fallbackAmt;
  }
  const cleanVal = Math.max(0, rawVal);
  if (mode === 'percent') {
    const pct = Math.min(100, cleanVal);
    return {
      discountType: 'percent',
      discountValue: pct,
      discountAmount: Math.max(0, roundMoney((Math.max(0, baseAmount) * pct) / 100))
    };
  }
  return {
    discountType: 'flat',
    discountValue: cleanVal,
    discountAmount: Math.max(0, roundMoney(cleanVal))
  };
}

function computePurchaseTotals({
  items = [],
  taxType = 'intra',
  overallDiscountType = 'flat',
  overallDiscountValue = 0,
  overallDiscountScope = 'before_gst',
  roundOff = 0,
  clientGrandTotal = null
}) {
  const isIntra = (taxType || 'intra').toString().toLowerCase() === 'intra';
  const scope = (overallDiscountScope || 'before_gst').toString().toLowerCase() === 'after_gst'
    ? 'after_gst'
    : 'before_gst';

  let rawTaxableSum = 0;
  let rawGstSum = 0;
  let rawItemsTotal = 0;

  const processedItems = items.map(i => {
    const qty = Math.max(1, safeInt(i.quantity) || 1);
    const rate = parseFloat(i.rate || i.purchase_rate || 0) || 0;
    const lineBase = qty * rate;
    const { discountType, discountValue, discountAmount } = resolvePurchaseDiscountRupees(
      lineBase,
      i.discount_type,
      i.discount_value,
      i.discount
    );
    const gstRate = (i.gst_rate !== undefined && i.gst_rate !== null && String(i.gst_rate).trim() !== '') ? parseSpreadsheetGstRate(i.gst_rate, 18) : 18;
    const transport = parseFloat(i.transport_expenses || 0) || 0;
    const packaging = parseFloat(i.packaging_charges || i.packaging || 0) || 0;
    const taxable = Math.max(0, roundMoney(lineBase - discountAmount + transport + packaging));

    let cgst = 0, sgst = 0, igst = 0, rowGst = 0;
    if (isIntra) {
      cgst = roundMoney(taxable * (gstRate / 200));
      sgst = roundMoney(taxable * (gstRate / 200));
      rowGst = roundMoney(cgst + sgst);
    } else {
      igst = roundMoney(taxable * (gstRate / 100));
      rowGst = igst;
    }

    let lineTotal = roundMoney(taxable + rowGst);
    if (i.total !== undefined && i.total !== null && Math.abs(parseFloat(i.total) - lineTotal) <= 0.05) {
      lineTotal = roundMoney(i.total);
    }

    rawTaxableSum = roundMoney(rawTaxableSum + taxable);
    rawGstSum = roundMoney(rawGstSum + rowGst);
    rawItemsTotal = roundMoney(rawItemsTotal + lineTotal);

    return {
      ...i,
      prodId: safeInt(i.product_id),
      qty,
      rate,
      discount: discountAmount,
      discountType,
      discountValue,
      gstRate,
      transport,
      packaging,
      taxable,
      cgst,
      sgst,
      igst,
      rowGst,
      lineTotal,
      effectiveTaxable: taxable
    };
  });

  const ovBaseForPct = scope === 'before_gst' ? rawTaxableSum : rawItemsTotal;
  const ovResolved = resolvePurchaseDiscountRupees(ovBaseForPct, overallDiscountType, overallDiscountValue, 0);
  const overallDiscountAmount = Math.min(ovBaseForPct, ovResolved.discountAmount);

  let overallDiscountTaxAdj = 0;
  let calculatedSubtotal = rawItemsTotal;

  if (scope === 'before_gst' && overallDiscountAmount > 0 && rawTaxableSum > 0) {
    let allocRunning = 0;
    let lastPosIdx = -1;
    processedItems.forEach((it, idx) => {
      if (it.taxable > 0) lastPosIdx = idx;
    });

    let netGstSum = 0;
    let netTaxableSum = 0;
    processedItems.forEach((it, idx) => {
      let alloc = 0;
      if (it.taxable > 0) {
        if (idx === lastPosIdx) {
          alloc = roundMoney(overallDiscountAmount - allocRunning);
        } else {
          alloc = roundMoney(overallDiscountAmount * (it.taxable / rawTaxableSum));
          allocRunning = roundMoney(allocRunning + alloc);
        }
      }
      const effTax = Math.max(0, roundMoney(it.taxable - alloc));
      it.effectiveTaxable = effTax;
      netTaxableSum = roundMoney(netTaxableSum + effTax);
      if (isIntra) {
        const effCgst = roundMoney(effTax * (it.gstRate / 200));
        const effSgst = roundMoney(effTax * (it.gstRate / 200));
        netGstSum = roundMoney(netGstSum + roundMoney(effCgst + effSgst));
      } else {
        netGstSum = roundMoney(netGstSum + roundMoney(effTax * (it.gstRate / 100)));
      }
    });

    overallDiscountTaxAdj = roundMoney(rawGstSum - netGstSum);
    calculatedSubtotal = Math.max(0, roundMoney(netTaxableSum + netGstSum));
  } else if (scope === 'after_gst' && overallDiscountAmount > 0) {
    calculatedSubtotal = Math.max(0, roundMoney(rawItemsTotal - overallDiscountAmount));
  }

  let roundOffVal = parseFloat(roundOff !== undefined && roundOff !== null ? roundOff : 0) || 0;
  let finalGrandTotal = roundMoney(calculatedSubtotal + roundOffVal);

  if (clientGrandTotal !== undefined && clientGrandTotal !== null && Math.abs(parseFloat(clientGrandTotal) - finalGrandTotal) <= 0.05) {
    finalGrandTotal = roundMoney(clientGrandTotal);
    roundOffVal = roundMoney(finalGrandTotal - calculatedSubtotal);
  }

  return {
    isIntra,
    processedItems,
    rawTaxableSum,
    rawGstSum,
    rawItemsTotal,
    overallDiscountType: ovResolved.discountType,
    overallDiscountValue: ovResolved.discountValue,
    overallDiscountAmount,
    overallDiscountTaxAdj,
    overallDiscountScope: scope,
    calculatedSubtotal,
    roundOffVal,
    finalGrandTotal
  };
}

async function persistMultiPurchaseLineItems(sql, {
  purId,
  compId,
  supId,
  userId,
  billNo,
  notes,
  processedItems,
  recordStockReceiptTx = false
}) {
  for (const item of processedItems) {
    const prodId = item.prodId;
    if (!prodId) continue;

    const qty = item.qty;
    const rate = item.rate;
    const curP = (await sql`SELECT transport_expenses, packaging_charges, gst_rate, selling_percentage FROM products WHERE id = ${prodId}`)[0] || {};
    const baseNetExCharges = Math.max(0, item.effectiveTaxable - item.transport - item.packaging);
    const unitRateAfterDisc = qty > 0 ? Math.max(0, roundMoney(baseNetExCharges / qty)) : rate;
    const rates = calculateRates(
      unitRateAfterDisc,
      null,
      curP.transport_expenses || item.transport || 0,
      item.gstRate || curP.gst_rate || 18,
      curP.selling_percentage || 0,
      null,
      null,
      curP.packaging_charges || item.packaging || 0
    );

    await sql`
      UPDATE products SET
        current_stock = current_stock + ${qty},
        purchase_rate = ${rates.purchase_rate},
        purchase_rate_incl_tax = ${rates.purchase_rate_incl_tax},
        selling_rate = ${rates.selling_rate},
        mrp = ${rates.mrp},
        gst_rate = COALESCE(${item.gstRate}, gst_rate),
        serial_no = COALESCE(${item.serial_no || item.product_serial_no || null}, serial_no),
        model = COALESCE(${item.model ? item.model.trim() : null}, model),
        supplier_id = COALESCE(${safeInt(item.supplier_id) || supId}, supplier_id),
        packaging_charges = COALESCE(${item.packaging > 0 ? item.packaging : null}, packaging_charges)
      WHERE id = ${prodId}
    `;

    await sql`
      INSERT INTO purchase_items (
        purchase_id, product_id, quantity, rate, total, serial_no, packaging_charges, transport_expenses,
        gst_rate, discount, discount_type, discount_value, taxable_amount, gst_amount, cgst_amount, sgst_amount, igst_amount
      )
      VALUES (
        ${purId}, ${prodId}, ${qty}, ${rate}, ${item.lineTotal}, ${item.serial_no || item.product_serial_no || null},
        ${item.packaging}, ${item.transport}, ${item.gstRate}, ${item.discount}, ${item.discountType}, ${item.discountValue},
        ${item.taxable}, ${item.rowGst}, ${item.cgst}, ${item.sgst}, ${item.igst}
      )
    `;

    if (recordStockReceiptTx) {
      await sql`
        INSERT INTO inventory_transactions (company_id, product_id, transaction_type, quantity, reference_type, reference_id, performed_by, notes)
        VALUES (${compId}, ${prodId}, 'receipt', ${qty}, 'purchase', ${purId}, ${userId}, ${notes || `Multi-Purchase Entry - Bill #${billNo || 'N/A'}`})
      `;
    }
  }
}

let hsnConstraintsMigrated = false;
async function ensureHsnConstraints(sql) {
  if (hsnConstraintsMigrated) return;
  try {
    await sql`ALTER TABLE hsn_codes DROP CONSTRAINT IF EXISTS hsn_codes_code_key;`;
    await sql`DROP INDEX IF EXISTS hsn_codes_code_key;`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_hsn_codes_code_gst ON hsn_codes (LOWER(TRIM(code)), gst_rate);`;

    // Fix corrupt fractional rates from legacy Excel import (e.g. 0.18 -> 18, 0.05 -> 5, 0.12 -> 12)
    try {
      await sql`
        UPDATE products 
        SET gst_rate = ROUND(gst_rate * 100) 
        WHERE gst_rate > 0 AND gst_rate < 1;
      `;
      await sql`
        DELETE FROM hsn_codes WHERE gst_rate > 0 AND gst_rate < 1;
      `;
    } catch (cleanErr) { }

    hsnConstraintsMigrated = true;
  } catch (e) {
    console.warn("ensureHsnConstraints non-critical:", e.message);
    hsnConstraintsMigrated = true;
  }
}

// ── Helper 1: Track and Validate HSN Codes & GST Rates (Supports Multi-Rate Flexibility) ──
async function trackAndValidateHsn(sql, hsnCode, gstRate, description = null, options = {}) {
  if (!hsnCode || !hsnCode.toString().trim()) {
    const fallbackRate = parseSpreadsheetGstRate(gstRate, 0);
    return { valid: true, hsnCode: null, masterGstRate: fallbackRate, masterGstRates: [fallbackRate], isMismatch: false };
  }
  const cleanCode = hsnCode.toString().trim();
  const rate = parseSpreadsheetGstRate(gstRate, 0);
  const allowNewRate = Boolean(options.allowNewRate || options.allow_new_hsn_rates || options.allow_new_hsn_rate || options.autoAddNewRates);

  await ensureHsnConstraints(sql);

  try {
    const existing = await sql`
      SELECT * FROM hsn_codes 
      WHERE LOWER(TRIM(code)) = LOWER(TRIM(${cleanCode})) AND is_active = true
      ORDER BY gst_rate ASC
    `;

    if (existing.length > 0) {
      const masterRates = existing.map(r => parseFloat(r.gst_rate || 0));
      const exactMatch = existing.find(r => Math.abs(parseFloat(r.gst_rate || 0) - rate) < 0.01);

      if (exactMatch) {
        return {
          valid: true,
          hsnCode: exactMatch.code,
          masterGstRate: parseFloat(exactMatch.gst_rate || 0),
          masterGstRates: masterRates,
          providedGstRate: rate,
          isMismatch: false,
          description: exactMatch.description
        };
      }

      // If user confirmed adding this new rate to HSN Master
      if (allowNewRate) {
        try {
          await sql`
            INSERT INTO hsn_codes (code, description, gst_rate, is_active)
            VALUES (${cleanCode}, ${description || existing[0]?.description || 'Additional Rate Category'}, ${rate}, true)
            ON CONFLICT (LOWER(TRIM(code)), gst_rate) DO UPDATE
            SET is_active = true, updated_at = CURRENT_TIMESTAMP
          `;
          return {
            valid: true,
            hsnCode: cleanCode,
            masterGstRate: rate,
            masterGstRates: [...masterRates, rate],
            providedGstRate: rate,
            isMismatch: false,
            addedNewRate: true
          };
        } catch (insErr) {
          console.warn("trackAndValidateHsn allowNewRate insert:", insErr.message);
          return { valid: true, hsnCode: cleanCode, masterGstRate: rate, masterGstRates: [...masterRates, rate], providedGstRate: rate, isMismatch: false };
        }
      }

      const ratesStr = masterRates.map(r => `${r}%`).join(', ');
      return {
        valid: false,
        hsnCode: cleanCode,
        masterGstRate: masterRates[0],
        masterGstRates: masterRates,
        existingRatesStr: ratesStr,
        providedGstRate: rate,
        isMismatch: true,
        canAddRate: true,
        error: `HSN GST Rate Mismatch! HSN Code '${cleanCode}' is registered in HSN Master with ${ratesStr} GST rate, but entry/upload specifies ${rate}%.`
      };
    } else {
      // HSN code does not exist yet: store in hsn_codes for future tracking
      try {
        await sql`
          INSERT INTO hsn_codes (code, description, gst_rate, is_active)
          VALUES (${cleanCode}, ${description || null}, ${rate}, true)
          ON CONFLICT (LOWER(TRIM(code)), gst_rate) DO NOTHING
        `;
      } catch (insertErr) {
        console.warn("hsn_codes auto-insert info:", insertErr.message);
      }
      return {
        valid: true,
        hsnCode: cleanCode,
        masterGstRate: rate,
        masterGstRates: [rate],
        providedGstRate: rate,
        isMismatch: false,
        autoCreated: true
      };
    }
  } catch (err) {
    console.error("trackAndValidateHsn error:", err.message);
    return { valid: true, hsnCode: cleanCode, masterGstRate: rate, providedGstRate: rate, isMismatch: false };
  }
}

async function collectHsnMismatchesForItems(sql, items) {
  const mismatchesMap = {};
  const hsnCheckCache = new Map();
  for (const item of items) {
    const hsnClean = (item.hsn_sac || item.hsncode || item.hsn || item.hsnsac || item.hsn_code || '').toString().trim();
    if (!hsnClean) continue;
    const pRate = parseSpreadsheetGstRate(item.gst_rate, 0);
    const key = `${hsnClean.toLowerCase()}__${pRate}`;
    let hsnCheck = hsnCheckCache.get(key);
    if (!hsnCheck) {
      hsnCheck = await trackAndValidateHsn(sql, hsnClean, pRate, item.hsn_description || null, { allowNewRate: false });
      hsnCheckCache.set(key, hsnCheck);
    }
    if (!hsnCheck.valid && hsnCheck.isMismatch) {
      if (!mismatchesMap[key]) {
        mismatchesMap[key] = {
          hsn_code: hsnClean,
          existing_rates: hsnCheck.masterGstRates || [hsnCheck.masterGstRate],
          existing_rates_str: hsnCheck.existingRatesStr,
          new_rate: pRate,
          sample_products: [],
          count: 0
        };
      }
      mismatchesMap[key].count += (parseInt(item.count, 10) > 0 ? parseInt(item.count, 10) : 1);
      if (mismatchesMap[key].sample_products.length < 3) {
        const pSample = item.product_name || item.name;
        if (pSample && !mismatchesMap[key].sample_products.includes(pSample)) {
          mismatchesMap[key].sample_products.push(pSample);
        }
      }
    }
  }
  return Object.values(mismatchesMap);
}

function normalizeProductMatchText(val) {
  if (val === undefined || val === null) return null;
  const cleaned = String(val).trim().replace(/\s+/g, ' ');
  return cleaned !== "" ? cleaned : null;
}

function resolveSafeSerialForUpdate(incomingSerial, existingSerial) {
  const inc = (incomingSerial !== undefined && incomingSerial !== null) ? String(incomingSerial).trim() : "";
  if (!inc) return null;
  const isScientific = /^\d+(?:\.\d+)?e[+-]?\d+$/i.test(inc);
  const prev = (existingSerial !== undefined && existingSerial !== null) ? String(existingSerial).trim() : "";
  if (isScientific && prev && !/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(prev)) {
    return null;
  }
  return inc;
}

// ── Helper 2: Exact Product Matcher & Upsert (Matches Company + Name + Model + Brand cleanly) ──
async function findMatchingProductForUpsert(sql, compId, { pName, skuClean, barcodeClean, brandClean, modelClean }) {
  const normNameLower = pName.toLowerCase();
  const normModelLower = modelClean ? modelClean.toLowerCase() : "";
  const normBrandLower = brandClean ? brandClean.toLowerCase() : "";

  if (skuClean) {
    const rows = await sql`
      SELECT * FROM products
      WHERE company_id = ${compId} AND LOWER(TRIM(sku)) = LOWER(TRIM(${skuClean})) AND is_active = true
      LIMIT 1
    `;
    if (rows.length > 0) {
      const skuName = normalizeProductMatchText(rows[0].name);
      // Only trust incoming SKU when product name matches (and non-empty model/brand don't contradict),
      // so All Companies cross-branch / truncated export SKUs cannot overwrite a different product.
      if (skuName && skuName.toLowerCase() === normNameLower) {
        const skuModel = (normalizeProductMatchText(rows[0].model) || "").toLowerCase();
        const skuBrand = (normalizeProductMatchText(rows[0].brand) || "").toLowerCase();
        if ((!modelClean || skuModel === normModelLower) && (!brandClean || skuBrand === normBrandLower)) {
          return rows[0];
        }
      }
    }
  }

  if (barcodeClean) {
    const rows = await sql`
      SELECT * FROM products
      WHERE company_id = ${compId} AND barcode = ${barcodeClean} AND is_active = true
      LIMIT 1
    `;
    if (rows.length > 0) {
      const barName = normalizeProductMatchText(rows[0].name);
      if (!barName || barName.toLowerCase() === normNameLower) {
        return rows[0];
      }
    }
  }

  // Primary exact match: (company_id, normalized name, normalized model, normalized brand)
  // NOTE: Uses POSIX '[[:space:]]+' (no backslashes) so JS template literals cannot unescape \s into 's'.
  const exactRows = await sql`
    SELECT * FROM products
    WHERE company_id = ${compId} AND is_active = true
      AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
      AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(model, ''))), '[[:space:]]+', ' ', 'g') = ${normModelLower}
      AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(brand, ''))), '[[:space:]]+', ' ', 'g') = ${normBrandLower}
    ORDER BY id ASC
    LIMIT 1
  `;
  if (exactRows.length > 0) return exactRows[0];

  // Fallback for trailing inch quotes across CSV vs Excel (e.g. B-DIN-447_1/2 vs B-DIN-447_1/2")
  if (modelClean) {
    const normModelNoQuote = modelClean.replace(/["']+$/g, "").trim().toLowerCase();
    if (normModelNoQuote) {
      const quoteRows = await sql`
        SELECT * FROM products
        WHERE company_id = ${compId} AND is_active = true
          AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
          AND RTRIM(REGEXP_REPLACE(LOWER(TRIM(COALESCE(model, ''))), '[[:space:]]+', ' ', 'g'), '"') = ${normModelNoQuote}
          AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(brand, ''))), '[[:space:]]+', ' ', 'g') = ${normBrandLower}
        LIMIT 2
      `;
      if (quoteRows.length === 1) return quoteRows[0];

      if (quoteRows.length === 0 && !brandClean) {
        const anyBrandQuoteRows = await sql`
          SELECT * FROM products
          WHERE company_id = ${compId} AND is_active = true
            AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
            AND RTRIM(REGEXP_REPLACE(LOWER(TRIM(COALESCE(model, ''))), '[[:space:]]+', ' ', 'g'), '"') = ${normModelNoQuote}
          LIMIT 2
        `;
        if (anyBrandQuoteRows.length === 1) return anyBrandQuoteRows[0];
      }
    }
  }

  // Safe blank-field backfill fallbacks (only when one side omitted brand/model and match is unambiguous)
  if (modelClean && brandClean) {
    const backfillRows = await sql`
      SELECT * FROM products
      WHERE company_id = ${compId} AND is_active = true
        AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
        AND (
          (REGEXP_REPLACE(LOWER(TRIM(COALESCE(brand, ''))), '[[:space:]]+', ' ', 'g') = ${normBrandLower} AND (model IS NULL OR TRIM(model) = ''))
          OR
          (REGEXP_REPLACE(LOWER(TRIM(COALESCE(model, ''))), '[[:space:]]+', ' ', 'g') = ${normModelLower} AND (brand IS NULL OR TRIM(brand) = ''))
        )
      LIMIT 2
    `;
    if (backfillRows.length === 1) return backfillRows[0];
  }

  if (modelClean && !brandClean) {
    const uniqueModelRows = await sql`
      SELECT * FROM products
      WHERE company_id = ${compId} AND is_active = true
        AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
        AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(model, ''))), '[[:space:]]+', ' ', 'g') = ${normModelLower}
      LIMIT 2
    `;
    if (uniqueModelRows.length === 1) return uniqueModelRows[0];
  }

  if (!modelClean && brandClean) {
    const uniqueBrandRows = await sql`
      SELECT * FROM products
      WHERE company_id = ${compId} AND is_active = true
        AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
        AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(brand, ''))), '[[:space:]]+', ' ', 'g') = ${normBrandLower}
      LIMIT 2
    `;
    if (uniqueBrandRows.length === 1) return uniqueBrandRows[0];
  }

  if (!modelClean && !brandClean) {
    const uniqueNameRows = await sql`
      SELECT * FROM products
      WHERE company_id = ${compId} AND is_active = true
        AND REGEXP_REPLACE(LOWER(TRIM(COALESCE(name, ''))), '[[:space:]]+', ' ', 'g') = ${normNameLower}
      LIMIT 2
    `;
    if (uniqueNameRows.length === 1) return uniqueNameRows[0];
  }

  return null;
}

async function upsertProduct(sql, compId, itemData, options = {}) {
  const pName = normalizeProductMatchText(itemData.name || itemData.product_name);
  if (!pName) return null;

  const skuClean = (itemData.sku && itemData.sku.toString().trim() !== "") ? itemData.sku.toString().trim() : null;
  const barcodeClean = (itemData.barcode && itemData.barcode.toString().trim() !== "") ? itemData.barcode.toString().trim() : null;
  const modelClean = normalizeProductMatchText(itemData.model);
  const brandClean = normalizeProductMatchText(itemData.brand);
  const unitClean = (itemData.unit_of_measure && String(itemData.unit_of_measure).trim() !== "") ? String(itemData.unit_of_measure).trim() : null;
  const supId = safeInt(itemData.supplier_id);
  const hsnClean = (itemData.hsn_sac || itemData.hsn || itemData.hsn_code || '').toString().trim() || null;
  const hasExplicitGst = itemData.gst_rate !== undefined && itemData.gst_rate !== null && String(itemData.gst_rate).trim() !== "";
  const hasExplicitPkg = itemData.packaging_charges !== undefined && itemData.packaging_charges !== null && String(itemData.packaging_charges).trim() !== "";
  let gstRate = hasExplicitGst ? parseSpreadsheetGstRate(itemData.gst_rate, 0) : 0;

  const existingProd = await findMatchingProductForUpsert(sql, compId, {
    pName,
    skuClean,
    barcodeClean,
    brandClean,
    modelClean
  });

  if (!hasExplicitGst && existingProd && existingProd.gst_rate !== undefined && existingProd.gst_rate !== null) {
    gstRate = parseSpreadsheetGstRate(existingProd.gst_rate, 0);
  }

  if (hsnClean) {
    const hsnCheck = await trackAndValidateHsn(sql, hsnClean, gstRate, itemData.hsn_description || null, options);
    if (!hsnCheck.valid) {
      throw new Error(hsnCheck.error);
    }
  }

  const rawSellInput = itemData.selling_rate ?? itemData.selling_price ?? itemData.selling_price_excl_tax;
  const rawMrpInput = itemData.mrp ?? itemData.mrp_incl_tax;
  const parsedMrpVal = parseSpreadsheetNumber(rawMrpInput, 0);
  const preferMrpExcl = options.mode === 'inventory_upload' && parsedMrpVal > 0;

  const rates = calculateRates(
    itemData.purchase_rate ?? itemData.purchase_rate_excl_tax,
    itemData.purchase_rate_incl_tax,
    itemData.transport_expenses ?? itemData.transport,
    gstRate,
    itemData.selling_percentage ?? itemData.selling_pct,
    rawSellInput,
    rawMrpInput,
    itemData.packaging_charges ?? itemData.packaging ?? 0,
    { preferMrpExcl }
  );

  const uploadedQty = (itemData.current_stock !== undefined) ? parseInt(itemData.current_stock, 10) :
    (itemData.quantity !== undefined ? parseInt(itemData.quantity, 10) :
      (itemData.initial_stock !== undefined ? parseInt(itemData.initial_stock, 10) : 0));

  const weightClean = parseFloat(itemData.weight || itemData.weight_kg || 0);
  const serialNoClean = (itemData.serial_no || itemData.serial_number || itemData.serial || itemData.product_serial_no || '').toString().trim() || null;

  if (existingProd) {
    let newStock = existingProd.current_stock || 0;
    if (options.mode === 'purchase_upload') {
      newStock = (existingProd.current_stock || 0) + uploadedQty;
    } else if (options.mode === 'inventory_upload') {
      newStock = (itemData.current_stock !== undefined || itemData.initial_stock !== undefined) ? uploadedQty : existingProd.current_stock;
    }

    const updated = await sql`
      UPDATE products SET
        name = ${pName},
        brand = COALESCE(${brandClean}, brand),
        model = COALESCE(${modelClean}, model),
        hsn_sac = COALESCE(${hsnClean}, hsn_sac),
        unit_of_measure = COALESCE(${unitClean}, unit_of_measure),
        gst_rate = COALESCE(${hasExplicitGst ? gstRate : (gstRate > 0 ? gstRate : null)}, gst_rate),
        purchase_rate = COALESCE(${rates.purchase_rate > 0 ? rates.purchase_rate : null}, purchase_rate),
        purchase_rate_incl_tax = COALESCE(${rates.purchase_rate_incl_tax > 0 ? rates.purchase_rate_incl_tax : null}, purchase_rate_incl_tax),
        packaging_charges = COALESCE(${hasExplicitPkg ? rates.packaging_charges : null}, packaging_charges),
        transport_expenses = COALESCE(${rates.transport_expenses >= 0 ? rates.transport_expenses : null}, transport_expenses),
        selling_percentage = COALESCE(${rates.selling_percentage >= 0 ? rates.selling_percentage : null}, selling_percentage),
        selling_rate = COALESCE(${rates.selling_rate > 0 ? rates.selling_rate : null}, selling_rate),
        mrp = COALESCE(${rates.mrp > 0 ? rates.mrp : null}, mrp),
        current_stock = ${newStock},
        min_stock = COALESCE(${itemData.min_stock !== undefined && itemData.min_stock !== null && itemData.min_stock !== '' ? parseInt(itemData.min_stock, 10) : null}, min_stock),
        rack_no = COALESCE(${itemData.rack_no || itemData.rack || null}, rack_no),
        weight = COALESCE(${weightClean > 0 ? weightClean : null}, weight),
        serial_no = COALESCE(${resolveSafeSerialForUpdate(serialNoClean, existingProd.serial_no)}, serial_no),
        supplier_id = COALESCE(${supId}, supplier_id),
        is_active = true
      WHERE id = ${existingProd.id}
      RETURNING *
    `;

    var targetProduct = updated[0];
  } else {
    let finalSku = skuClean;
    if (!finalSku) {
      const maxNum = await getNextSkuNumber(sql, compId);
      finalSku = `SKU-${String(maxNum + 1).padStart(3, '0')}`;
    }

    const created = await sql`
      INSERT INTO products (
        company_id, sku, name, brand, model, hsn_sac, unit_of_measure, gst_rate,
        purchase_rate, purchase_rate_incl_tax, packaging_charges, transport_expenses, selling_percentage,
        selling_rate, mrp, current_stock, min_stock, rack_no, weight, serial_no, supplier_id, is_active
      ) VALUES (
        ${compId}, ${finalSku}, ${pName}, ${brandClean}, ${modelClean}, ${hsnClean},
        ${unitClean || 'NOS'}, ${gstRate},
        ${rates.purchase_rate}, ${rates.purchase_rate_incl_tax}, ${rates.packaging_charges}, ${rates.transport_expenses}, ${rates.selling_percentage},
        ${rates.selling_rate}, ${rates.mrp}, ${uploadedQty}, ${itemData.min_stock !== undefined && itemData.min_stock !== null && itemData.min_stock !== '' && !isNaN(parseInt(itemData.min_stock, 10)) ? parseInt(itemData.min_stock, 10) : 5},
        ${itemData.rack_no || itemData.rack || null}, ${weightClean}, ${serialNoClean}, ${supId}, true
      )
      RETURNING *
    `;

    var targetProduct = created[0];
  }

  const targetProdId = targetProduct.id;
  try {
    if (Array.isArray(itemData.suppliers) && itemData.suppliers.length > 0) {
      await syncProductSuppliers(sql, compId, targetProdId, itemData.suppliers, supId);
    } else if (supId) {
      const existingPs = await sql`
        SELECT supplier_id, is_primary FROM product_suppliers WHERE product_id = ${targetProdId}
      `;
      const hasPrimary = existingPs.some(row => row.is_primary);
      const shouldBePrimary = !hasPrimary || (targetProduct.supplier_id === supId);
      const lastDate = (options.mode === 'purchase_upload' && itemData.bill_date)
        ? new Date(itemData.bill_date)
        : (options.mode === 'purchase_upload' ? new Date() : null);
      const partNo = (itemData.supplier_part_no || itemData.part_no || '').toString().trim() || null;

      await sql`
        INSERT INTO product_suppliers (
          company_id, product_id, supplier_id, is_primary, supplier_part_no,
          purchase_rate, purchase_rate_incl_tax, last_purchase_date, updated_at
        ) VALUES (
          ${compId}, ${targetProdId}, ${supId}, ${shouldBePrimary}, ${partNo},
          ${rates.purchase_rate || 0}, ${rates.purchase_rate_incl_tax || 0}, ${lastDate}, NOW()
        )
        ON CONFLICT (product_id, supplier_id) DO UPDATE SET
          is_primary = CASE WHEN ${shouldBePrimary} THEN true ELSE product_suppliers.is_primary END,
          purchase_rate = CASE WHEN EXCLUDED.purchase_rate > 0 THEN EXCLUDED.purchase_rate ELSE product_suppliers.purchase_rate END,
          purchase_rate_incl_tax = CASE WHEN EXCLUDED.purchase_rate_incl_tax > 0 THEN EXCLUDED.purchase_rate_incl_tax ELSE product_suppliers.purchase_rate_incl_tax END,
          supplier_part_no = COALESCE(EXCLUDED.supplier_part_no, product_suppliers.supplier_part_no),
          last_purchase_date = COALESCE(EXCLUDED.last_purchase_date, product_suppliers.last_purchase_date),
          updated_at = NOW();
      `;

      if (shouldBePrimary && !targetProduct.supplier_id) {
        await sql`UPDATE products SET supplier_id = ${supId} WHERE id = ${targetProdId}`;
        targetProduct.supplier_id = supId;
      }
    }
    if (targetProduct.sync_suppliers_across_branches !== false) {
      await syncProductSuppliersAcrossFamilyBranches(sql, compId, targetProduct);
    }
  } catch (errPs) {
    console.error("upsertProduct product_suppliers sync error:", errPs.message);
  }

  return { product: targetProduct, isCreated: !existingProd, isUpdated: !!existingProd, warning: null };
}

module.exports = withRequestMonitor("inventory", async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  const user = await verifySessionToken(req, sql);
  if (!user) return res.status(401).json({ error: "Unauthorized. Please login." });
  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
      const bodyCheck = validateAndSanitizeRequest({ body });
      if (!bodyCheck.ok) {
        return res.status(400).json({ error: bodyCheck.error, sql_injection_blocked: true });
      }
      body = bodyCheck.ok ? body : {};
    } catch (e) { }
  }
  const action = req.query.action || body.action || "products";

  try {
    if (!inventoryBootSchemaDone) {
      try {
        await Promise.all([
          sql`
            CREATE TABLE IF NOT EXISTS entity_ledger (
              id SERIAL PRIMARY KEY,
              company_id INT REFERENCES companies(id) ON DELETE CASCADE,
              entity_type VARCHAR(20) NOT NULL,
              entity_id INT NOT NULL,
              post_date DATE NOT NULL DEFAULT CURRENT_DATE,
              document_no VARCHAR(100),
              entry_type VARCHAR(50) NOT NULL,
              narration TEXT,
              debit NUMERIC(15,2) DEFAULT 0,
              credit NUMERIC(15,2) DEFAULT 0,
              balance NUMERIC(15,2) DEFAULT 0,
              payment_mode VARCHAR(50),
              bank_name VARCHAR(100),
              reference_id INT,
              attachments_json TEXT,
              created_by INT,
              created_at TIMESTAMP DEFAULT NOW()
            )
          `.catch(() => {}),
          sql`
            CREATE TABLE IF NOT EXISTS inter_branch_transfers (
              id SERIAL PRIMARY KEY,
              transfer_number VARCHAR(50) UNIQUE NOT NULL,
              from_company_id INT REFERENCES companies(id) ON DELETE CASCADE,
              to_company_id INT REFERENCES companies(id) ON DELETE CASCADE,
              product_id INT REFERENCES products(id) ON DELETE SET NULL,
              product_name VARCHAR(255) NOT NULL,
              brand VARCHAR(100),
              model VARCHAR(100),
              hsn_sac VARCHAR(20),
              quantity INT NOT NULL,
              dispatch_date_time TIMESTAMP DEFAULT NOW(),
              transport_charges NUMERIC(15,2) DEFAULT 0,
              vehicle_details VARCHAR(255),
              driver_info VARCHAR(255),
              dispatch_notes TEXT,
              dispatched_by_user_id INT,
              received_date_time TIMESTAMP,
              receiving_vehicle_details VARCHAR(255),
              receipt_attachment_url TEXT,
              receiving_notes TEXT,
              received_by_user_id INT,
              status VARCHAR(30) DEFAULT 'in_transit',
              created_at TIMESTAMP DEFAULT NOW()
            )
          `.catch(() => {})
        ]);

        await Promise.all([
          sql`CREATE INDEX IF NOT EXISTS idx_entity_ledger_lookup ON entity_ledger (entity_type, entity_id, post_date)`.catch(() => {}),
          sql`
            ALTER TABLE dealers
              ADD COLUMN IF NOT EXISTS opening_balance_date DATE,
              ADD COLUMN IF NOT EXISTS opening_balance_type VARCHAR(50) DEFAULT 'debit',
              ADD COLUMN IF NOT EXISTS account_code VARCHAR(50)
          `.catch(() => {}),
          sql`
            ALTER TABLE products
              ADD COLUMN IF NOT EXISTS purchase_rate_incl_tax NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS transport_expenses NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS packaging_charges NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS selling_percentage NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS serial_no VARCHAR(255),
              ADD COLUMN IF NOT EXISTS sync_suppliers_across_branches BOOLEAN DEFAULT true
          `.catch(() => {}),
          sql`
            ALTER TABLE purchase_items
              ADD COLUMN IF NOT EXISTS serial_no VARCHAR(255),
              ADD COLUMN IF NOT EXISTS packaging_charges NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS transport_expenses NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(15,2),
              ADD COLUMN IF NOT EXISTS discount NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) DEFAULT 'flat',
              ADD COLUMN IF NOT EXISTS discount_value NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(15,2) DEFAULT 0
          `.catch(() => {}),
          sql`
            ALTER TABLE purchases
              ADD COLUMN IF NOT EXISTS tax_type VARCHAR(50) DEFAULT 'intra',
              ADD COLUMN IF NOT EXISTS subtotal NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS overall_discount_type VARCHAR(20) DEFAULT 'flat',
              ADD COLUMN IF NOT EXISTS overall_discount_value NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS overall_discount_amount NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS overall_discount_tax_adj NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS overall_discount_scope VARCHAR(20) DEFAULT 'before_gst',
              ADD COLUMN IF NOT EXISTS round_off NUMERIC(10,2) DEFAULT 0
          `.catch(() => {}),
          sql`
            ALTER TABLE suppliers
              ADD COLUMN IF NOT EXISTS opening_balance_date DATE,
              ADD COLUMN IF NOT EXISTS opening_balance_type VARCHAR(20) DEFAULT 'payable',
              ADD COLUMN IF NOT EXISTS account_code VARCHAR(50),
              ADD COLUMN IF NOT EXISTS company_id INT REFERENCES companies(id) ON DELETE SET NULL,
              ADD COLUMN IF NOT EXISTS supply_state VARCHAR(100) DEFAULT 'Andhra Pradesh',
              ADD COLUMN IF NOT EXISTS designation VARCHAR(100),
              ADD COLUMN IF NOT EXISTS contacts_json TEXT,
              ADD COLUMN IF NOT EXISTS bank_name VARCHAR(255),
              ADD COLUMN IF NOT EXISTS bank_account_no VARCHAR(100),
              ADD COLUMN IF NOT EXISTS bank_ifsc VARCHAR(50),
              ADD COLUMN IF NOT EXISTS bank_branch VARCHAR(255),
              ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS credit_period_days INT DEFAULT 0,
              ADD COLUMN IF NOT EXISTS credit_interest_rate NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(15,2) DEFAULT 0,
              ADD COLUMN IF NOT EXISTS opening_balance_notes TEXT,
              ADD COLUMN IF NOT EXISTS opening_balance_doc TEXT,
              ADD COLUMN IF NOT EXISTS share_across_branches BOOLEAN DEFAULT true,
              ADD COLUMN IF NOT EXISTS is_inhouse BOOLEAN DEFAULT false,
              ADD COLUMN IF NOT EXISTS source_parent_supplier_id INT
          `.catch(() => {})
        ]);

        await Promise.all([
          sql`ALTER TABLE products ALTER COLUMN selling_percentage TYPE NUMERIC(15,2)`.catch(() => {}),
          sql`ALTER TABLE products ALTER COLUMN gst_rate TYPE NUMERIC(15,2)`.catch(() => {}),
          ensureProductSuppliersTable(sql)
        ]);

        await Promise.all([
          sql`
            UPDATE purchase_items
            SET gst_rate = CASE 
              WHEN ((quantity * rate) - COALESCE(discount, 0) + COALESCE(packaging_charges, 0) + COALESCE(transport_expenses, 0)) > 0 
                   AND total > ((quantity * rate) - COALESCE(discount, 0) + COALESCE(packaging_charges, 0) + COALESCE(transport_expenses, 0))
              THEN ROUND((((total / ((quantity * rate) - COALESCE(discount, 0) + COALESCE(packaging_charges, 0) + COALESCE(transport_expenses, 0))) - 1.0) * 100)::numeric, 2)
              ELSE 18
            END
            WHERE gst_rate IS NULL
          `.catch(() => {}),
          sql`
            UPDATE purchases p
            SET round_off = ROUND((p.grand_total - item_sums.subtotal)::numeric, 2)
            FROM (SELECT purchase_id, SUM(total) as subtotal FROM purchase_items GROUP BY purchase_id) item_sums
            WHERE p.id = item_sums.purchase_id
              AND (p.round_off IS NULL OR p.round_off = 0)
              AND COALESCE(p.overall_discount_amount, 0) = 0
              AND p.grand_total > 0
              AND ABS(p.grand_total - item_sums.subtotal) > 0.005
              AND ABS(p.grand_total - item_sums.subtotal) < 5.0
          `.catch(() => {}),
          sql`
            UPDATE purchases
            SET pending_amount = 0, payment_status = 'paid'
            WHERE payment_status != 'paid' AND pending_amount > 0 AND pending_amount <= 1.00
          `.catch(() => {}),
          sql`
            UPDATE suppliers s
            SET company_id = p.company_id
            FROM purchases p
            WHERE s.company_id IS NULL AND p.supplier_id = s.id AND p.company_id IS NOT NULL
          `.catch(() => {}),
          sql`
            UPDATE suppliers s
            SET company_id = pr.company_id
            FROM products pr
            WHERE s.company_id IS NULL AND pr.supplier_id = s.id AND pr.company_id IS NOT NULL
          `.catch(() => {})
        ]);
      } catch (e) { }
      await ensureAuditColumnsForTables(sql, "inventory", MODULE_AUDIT_TABLES.inventory);
      inventoryBootSchemaDone = true;
    }

    const isSuperAdmin = isSuperadminUser(user);
    const rawReqComp = req.query.company_id || req.body?.company_id;
    if (!isSuperAdmin && rawReqComp && rawReqComp !== "all" && !(await canAccessCompany(sql, user, rawReqComp, { allowFamily: true }))) {
      return res.status(403).json({ error: "Access denied for another company's inventory." });
    }
    const compQuery = isSuperAdmin ? (req.query.company_id || "all") : (rawReqComp && rawReqComp !== "all" ? rawReqComp : user.company_id);
    const isAll = isSuperAdmin && (!compQuery || compQuery === "all" || isNaN(parseInt(compQuery, 10)));
    const targetCompId = !isAll ? (parseInt(compQuery, 10) || parseInt(user.company_id, 10) || 1) : null;

    // ═══════════════ SUPPLIERS MASTER (SCOPED BY USER COMPANY) ═══════════════
    if (action === "suppliers-list") {
      const userRole = (user && user.role ? user.role : "").toLowerCase();
      const isSuper = (userRole === "superadmin");
      const userCompId = safeInt(user?.company_id) || 1;
      const reqCompId = safeInt(req.query.company_id || req.body?.company_id);

      let targetCompIds = [];
      let compToInspect = userCompId;
      let isAllSup = false;

      if (isSuper && (!reqCompId || req.query.company_id === "all")) {
        isAllSup = true;
      } else {
        compToInspect = (isSuper && reqCompId) ? reqCompId : userCompId;
        targetCompIds = await resolveFamilyCompIds(sql, compToInspect);
      }

      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const sortKey = String(req.query.sort_key || 'legal_name').trim();
      const sortDir = String(req.query.sort_dir || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
      const supCacheKey = buildReadCacheKey(
        "inventory",
        "suppliers-list",
        { sa: isSuper ? 1 : 0, all: isAllSup ? 1 : 0, comp: isAllSup ? "all" : compToInspect },
        req.query
      );

      const cachedSup = await getOrLoadCached(
        "inventory",
        supCacheKey,
        { ttlMs: 25000, bypass: shouldBypassReadCache(req) },
        async () => {
          const rowsPromise = sql`
            SELECT s.id, s.company_id, s.supplier_code, s.legal_name, s.trade_name, s.gstin, s.pan,
                   s.address, s.state, s.state_code, s.contact_person, s.designation, s.phone, s.email,
                   s.supply_state, s.contacts_json, s.bank_details_json, s.bank_name, s.bank_account_no,
                   s.bank_ifsc, s.bank_branch, s.gst_registration_type, s.credit_terms, s.credit_limit,
                   s.credit_period_days, s.credit_interest_rate, s.opening_balance, s.opening_balance_type,
                   s.opening_balance_date, s.opening_balance_notes, s.account_code, s.notes, s.is_active,
                   s.created_at, s.source_parent_supplier_id,
                   s.modified_by,
                   COALESCE(NULLIF(CASE WHEN s.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(s.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                   COALESCE(s.modified_at, s.created_at) as modified_at,
                   (s.opening_balance_doc IS NOT NULL AND octet_length(s.opening_balance_doc) > 10) as has_opening_doc,
                   c.name as company_name,
                   c.parent_company_id as company_parent_id,
                   COALESCE(s.share_across_branches, true) as share_across_branches,
                   COALESCE(s.is_inhouse, false) as is_inhouse
            FROM suppliers s
            LEFT JOIN companies c ON s.company_id = c.id
            LEFT JOIN users u_mod ON u_mod.id = s.modified_by
            WHERE s.is_active = true
              AND (
                ${isAllSup}
                OR s.company_id = ${compToInspect}
                OR (
                  COALESCE(s.share_across_branches, true) = true
                  AND (s.company_id = ANY(${targetCompIds}) OR s.company_id IS NULL)
                )
                OR (
                  s.company_id IS NULL
                  AND (
                    EXISTS (SELECT 1 FROM products p WHERE p.supplier_id = s.id AND p.company_id = ANY(${targetCompIds}))
                    OR EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.supplier_id = s.id AND ps.company_id = ANY(${targetCompIds}))
                    OR EXISTS (SELECT 1 FROM purchases pu WHERE pu.supplier_id = s.id AND pu.company_id = ANY(${targetCompIds}))
                  )
                )
              )
              AND (
                ${searchPat === null}
                OR COALESCE(s.legal_name, '') ILIKE ${searchPat}
                OR COALESCE(s.trade_name, '') ILIKE ${searchPat}
                OR COALESCE(s.gstin, '') ILIKE ${searchPat}
                OR COALESCE(s.supply_state, '') ILIKE ${searchPat}
                OR COALESCE(c.name, '') ILIKE ${searchPat}
                OR COALESCE(s.contact_person, '') ILIKE ${searchPat}
                OR COALESCE(s.designation, '') ILIKE ${searchPat}
                OR COALESCE(s.email, '') ILIKE ${searchPat}
                OR COALESCE(s.phone, '') ILIKE ${searchPat}
                OR COALESCE(s.address, '') ILIKE ${searchPat}
                OR COALESCE(s.credit_terms, '') ILIKE ${searchPat}
                OR COALESCE(s.bank_name, '') ILIKE ${searchPat}
                OR COALESCE(s.bank_account_no, '') ILIKE ${searchPat}
                OR COALESCE(s.opening_balance_notes, '') ILIKE ${searchPat}
                OR COALESCE(s.contacts_json::text, '') ILIKE ${searchPat}
              )
            ORDER BY
              CASE WHEN ${pg.isPaged && sortKey === 'legal_name' && sortDir === 'desc'} THEN s.legal_name END DESC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'company_name' && sortDir === 'asc'} THEN c.name END ASC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'company_name' && sortDir === 'desc'} THEN c.name END DESC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'gstin' && sortDir === 'asc'} THEN s.gstin END ASC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'gstin' && sortDir === 'desc'} THEN s.gstin END DESC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'supply_state' && sortDir === 'asc'} THEN s.supply_state END ASC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'supply_state' && sortDir === 'desc'} THEN s.supply_state END DESC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'opening_balance' && sortDir === 'asc'} THEN COALESCE(s.opening_balance, 0) END ASC NULLS LAST,
              CASE WHEN ${pg.isPaged && sortKey === 'opening_balance' && sortDir === 'desc'} THEN COALESCE(s.opening_balance, 0) END DESC NULLS LAST,
              CASE WHEN ${!pg.isPaged && !isAllSup} THEN (CASE WHEN s.company_id = ${compToInspect} THEN 0 ELSE 1 END) END ASC NULLS LAST,
              s.legal_name ASC
            LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
          `;

          const [cntRows, rows] = await Promise.all([
            pg.isPaged
              ? sql`
                  SELECT COUNT(*)::int as total
                  FROM suppliers s
                  LEFT JOIN companies c ON s.company_id = c.id
                  WHERE s.is_active = true
                    AND (
                      ${isAllSup}
                      OR s.company_id = ${compToInspect}
                      OR (
                        COALESCE(s.share_across_branches, true) = true
                        AND (s.company_id = ANY(${targetCompIds}) OR s.company_id IS NULL)
                      )
                      OR (
                        s.company_id IS NULL
                        AND (
                          EXISTS (SELECT 1 FROM products p WHERE p.supplier_id = s.id AND p.company_id = ANY(${targetCompIds}))
                          OR EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.supplier_id = s.id AND ps.company_id = ANY(${targetCompIds}))
                          OR EXISTS (SELECT 1 FROM purchases pu WHERE pu.supplier_id = s.id AND pu.company_id = ANY(${targetCompIds}))
                        )
                      )
                    )
                    AND (
                      ${searchPat === null}
                      OR COALESCE(s.legal_name, '') ILIKE ${searchPat}
                      OR COALESCE(s.trade_name, '') ILIKE ${searchPat}
                      OR COALESCE(s.gstin, '') ILIKE ${searchPat}
                      OR COALESCE(s.supply_state, '') ILIKE ${searchPat}
                      OR COALESCE(c.name, '') ILIKE ${searchPat}
                      OR COALESCE(s.contact_person, '') ILIKE ${searchPat}
                      OR COALESCE(s.designation, '') ILIKE ${searchPat}
                      OR COALESCE(s.email, '') ILIKE ${searchPat}
                      OR COALESCE(s.phone, '') ILIKE ${searchPat}
                      OR COALESCE(s.address, '') ILIKE ${searchPat}
                      OR COALESCE(s.credit_terms, '') ILIKE ${searchPat}
                      OR COALESCE(s.bank_name, '') ILIKE ${searchPat}
                      OR COALESCE(s.bank_account_no, '') ILIKE ${searchPat}
                      OR COALESCE(s.opening_balance_notes, '') ILIKE ${searchPat}
                      OR COALESCE(s.contacts_json::text, '') ILIKE ${searchPat}
                    )
                `
              : Promise.resolve(null),
            rowsPromise
          ]);
          const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;
          return {
            success: true,
            suppliers: rows,
            pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
          };
        }
      );
      return sendCachedJsonResponse(req, res, cachedSup, { maxAgeSec: 15, swrSec: 30 });
    }

    else if (action === "supplier-create") {
      const {
        company_id, legal_name, trade_name, gstin, phone, address, contact_person, designation, email, supply_state, credit_terms, contacts_json,
        bank_name, bank_account_no, bank_ifsc, bank_branch, credit_limit, credit_period_days, credit_interest_rate,
        opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, opening_balance_doc,
        share_across_branches, is_inhouse, source_parent_supplier_id
      } = req.body;
      if (!legal_name || !legal_name.trim()) return res.status(400).json({ error: "Supplier Legal Name required" });
      const explicitUniversal = isSuperAdmin && (company_id === null || company_id === "" || company_id === "all");
      const compId = explicitUniversal ? null : (safeInt(company_id) || safeInt(user.company_id) || 1);
      const isShared = !(share_across_branches === false || share_across_branches === "false");
      const inhouseFlag = Boolean(is_inhouse === true || is_inhouse === "true");
      const srcParentSupId = safeInt(source_parent_supplier_id);
      const contactsStr = typeof contacts_json === 'object' ? JSON.stringify(contacts_json) : (contacts_json || null);

      const supDocCheck = validateAndNormalizeUpload(opening_balance_doc, {
        mode: "doc_or_image",
        allowEmpty: true,
        label: "Supplier opening balance document"
      });
      if (!supDocCheck.ok) return res.status(400).json({ error: supDocCheck.error });

      const newSup = await sql`
        INSERT INTO suppliers (
          company_id, legal_name, trade_name, gstin, phone, address, contact_person, designation, email, supply_state, credit_terms, contacts_json, is_active,
          bank_name, bank_account_no, bank_ifsc, bank_branch, credit_limit, credit_period_days, credit_interest_rate,
          opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, opening_balance_doc,
          share_across_branches, is_inhouse, source_parent_supplier_id
        )
        VALUES (
          ${compId}, ${legal_name.trim()}, ${trade_name ? trade_name.trim() : null}, ${gstin ? gstin.trim() : null},
          ${phone ? phone.trim() : null}, ${address ? address.trim() : null}, ${contact_person ? contact_person.trim() : null},
          ${designation ? designation.trim() : null}, ${email ? email.trim() : null}, ${supply_state || 'Andhra Pradesh'},
          ${credit_terms || 'Immediate'}, ${contactsStr}, true,
          ${bank_name ? bank_name.trim() : null}, ${bank_account_no ? bank_account_no.trim() : null}, ${bank_ifsc ? bank_ifsc.trim() : null}, ${bank_branch ? bank_branch.trim() : null},
          ${safeNum(credit_limit)}, ${safeInt(credit_period_days, 0)}, ${safeNum(credit_interest_rate)},
          ${safeNum(opening_balance)}, ${opening_balance_type || 'payable'}, ${opening_balance_date || null}, ${opening_balance_notes ? opening_balance_notes.trim() : null}, ${supDocCheck.value},
          ${isShared}, ${inhouseFlag}, ${srcParentSupId}
        )
        RETURNING id, company_id, supplier_code, legal_name, trade_name, gstin, pan, address, state, state_code, contact_person, designation, phone, email, supply_state, bank_name, bank_account_no, bank_ifsc, bank_branch, credit_terms, credit_limit, credit_period_days, credit_interest_rate, opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, share_across_branches, is_inhouse, source_parent_supplier_id, is_active, created_at, modified_by, modified_by_name, modified_at
      `;
      return res.status(200).json({ success: true, supplier: newSup[0], message: "Supplier registered successfully!" });
    }

    else if (action === "supplier-update") {
      const {
        id, company_id, legal_name, trade_name, gstin, phone, address, contact_person, designation, email, supply_state, credit_terms, contacts_json,
        bank_name, bank_account_no, bank_ifsc, bank_branch, credit_limit, credit_period_days, credit_interest_rate,
        opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, opening_balance_doc,
        share_across_branches, is_inhouse
      } = req.body;
      const supId = safeInt(id);
      if (!supId || !legal_name || !legal_name.trim()) return res.status(400).json({ error: "Supplier ID and Legal Name required" });

      const curSup = await sql`SELECT id, company_id FROM suppliers WHERE id = ${supId} LIMIT 1`;
      if (curSup.length === 0) return res.status(404).json({ error: "Supplier not found" });
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, curSup[0].company_id, { allowFamily: true, allowNull: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot update supplier from another company." });
      }

      const explicitUniversal = isSuperAdmin && (company_id === null || company_id === "" || company_id === "all");
      const compId = explicitUniversal ? null : (isSuperAdmin ? (safeInt(company_id) || null) : (safeInt(user.company_id) || 1));
      const hasShareFlag = share_across_branches !== undefined && share_across_branches !== null;
      const isShared = hasShareFlag ? !(share_across_branches === false || share_across_branches === "false") : true;
      const hasInhouseFlag = is_inhouse !== undefined && is_inhouse !== null;
      const inhouseFlag = hasInhouseFlag ? Boolean(is_inhouse === true || is_inhouse === "true") : false;
      const contactsStr = typeof contacts_json === 'object' ? JSON.stringify(contacts_json) : (contacts_json || null);
      let nextSupDoc = undefined;
      if (req.body?.clear_opening_balance_doc === true || opening_balance_doc === null) {
        nextSupDoc = null;
      } else if (opening_balance_doc !== undefined && String(opening_balance_doc).trim() !== '') {
        const supUpdDoc = validateAndNormalizeUpload(opening_balance_doc, {
          mode: "doc_or_image",
          allowEmpty: true,
          label: "Supplier opening balance document"
        });
        if (!supUpdDoc.ok) return res.status(400).json({ error: supUpdDoc.error });
        nextSupDoc = supUpdDoc.value;
      }

      const updated = await sql`
        UPDATE suppliers
        SET company_id = ${compId},
            legal_name = ${legal_name.trim()},
            trade_name = ${trade_name ? trade_name.trim() : null},
            gstin = ${gstin ? gstin.trim() : null},
            phone = ${phone ? phone.trim() : null},
            address = ${address ? address.trim() : null},
            contact_person = ${contact_person ? contact_person.trim() : null},
            designation = ${designation ? designation.trim() : null},
            email = ${email ? email.trim() : null},
            supply_state = ${supply_state || 'Andhra Pradesh'},
            credit_terms = ${credit_terms || 'Immediate'},
            contacts_json = ${contactsStr},
            bank_name = ${bank_name ? bank_name.trim() : null},
            bank_account_no = ${bank_account_no ? bank_account_no.trim() : null},
            bank_ifsc = ${bank_ifsc ? bank_ifsc.trim() : null},
            bank_branch = ${bank_branch ? bank_branch.trim() : null},
            credit_limit = ${safeNum(credit_limit)},
            credit_period_days = ${safeInt(credit_period_days, 0)},
            credit_interest_rate = ${safeNum(credit_interest_rate)},
            opening_balance = ${safeNum(opening_balance)},
            opening_balance_type = ${opening_balance_type || 'payable'},
            opening_balance_date = ${opening_balance_date || null},
            opening_balance_notes = ${opening_balance_notes ? opening_balance_notes.trim() : null},
            opening_balance_doc = CASE WHEN ${nextSupDoc !== undefined} THEN ${nextSupDoc ?? null} ELSE opening_balance_doc END,
            share_across_branches = CASE WHEN ${hasShareFlag} THEN ${isShared} ELSE COALESCE(share_across_branches, true) END,
            is_inhouse = CASE WHEN ${hasInhouseFlag} THEN ${inhouseFlag} ELSE COALESCE(is_inhouse, false) END
        WHERE id = ${supId}
        RETURNING id, company_id, supplier_code, legal_name, trade_name, gstin, pan, address, state, state_code, contact_person, designation, phone, email, supply_state, bank_name, bank_account_no, bank_ifsc, bank_branch, credit_terms, credit_limit, credit_period_days, credit_interest_rate, opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, share_across_branches, is_inhouse, source_parent_supplier_id, is_active, created_at, modified_by, modified_by_name, modified_at
      `;
      return res.status(200).json({ success: true, supplier: updated[0], message: "Supplier updated successfully!" });
    }

    else if (action === "supplier-delete") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "inventory", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, or Inventory Manager can delete suppliers." });
      }
      const supId = safeInt(req.query.id || req.body?.id);
      if (!supId) return res.status(400).json({ error: "Supplier ID required" });

      const curSup = await sql`SELECT id, company_id FROM suppliers WHERE id = ${supId} LIMIT 1`;
      if (curSup.length === 0) return res.status(404).json({ error: "Supplier not found" });
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, curSup[0].company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot delete supplier from another company." });
      }

      await sql`UPDATE suppliers SET is_active = false WHERE id = ${supId}`;
      return res.status(200).json({ success: true, message: "Supplier deleted successfully!" });
    }

    // ═══════════════ ENTITY LEDGER (SUPPLIERS & DEALERS) ═══════════════
    else if (action === "entity-ledger-list") {
      const entityType = (req.query.entity_type || req.body?.entity_type || "supplier").toLowerCase().trim();
      const entityId = safeInt(req.query.entity_id || req.body?.entity_id);
      const fromDate = req.query.from_date || req.body?.from_date || null;
      const toDate = req.query.to_date || req.body?.to_date || null;
      const includeAuto = req.query.include_auto !== "false";

      if (!entityId) return res.status(400).json({ error: "entity_id is required" });
      if (entityType !== "supplier" && entityType !== "dealer") {
        return res.status(400).json({ error: "entity_type must be 'supplier' or 'dealer'" });
      }

      let entity = null;
      if (entityType === "supplier") {
        const rows = await sql`
          SELECT s.id, s.company_id, s.supplier_code, s.legal_name, s.trade_name, s.gstin, s.pan,
                 s.address, s.state, s.state_code, s.contact_person, s.phone, s.email, s.credit_terms,
                 s.credit_limit, s.credit_period_days, s.credit_interest_rate,
                 s.opening_balance, s.opening_balance_type, s.opening_balance_date, s.opening_balance_notes, s.account_code,
                 (s.opening_balance_doc IS NOT NULL AND octet_length(s.opening_balance_doc) > 10) as has_opening_doc,
                 c.name as company_name, c.address as company_address, c.gstin as company_gstin, c.phone as company_phone, c.email as company_email
          FROM suppliers s
          LEFT JOIN companies c ON s.company_id = c.id
          WHERE s.id = ${entityId}
        `;
        if (rows.length === 0) return res.status(404).json({ error: "Supplier not found" });
        entity = rows[0];
      } else {
        const rows = await sql`
          SELECT d.id, d.company_id, d.dealer_code, d.legal_name, d.trade_name, d.gstin, d.pan,
                 d.address, d.state, d.state_code, d.contact_person, d.phone, d.email, d.credit_terms,
                 d.credit_limit, d.credit_period_days, d.credit_interest_rate,
                 d.opening_balance, d.opening_balance_type, d.opening_balance_date, d.opening_balance_notes, d.account_code,
                 (d.opening_balance_doc IS NOT NULL AND octet_length(d.opening_balance_doc) > 10) as has_opening_doc,
                 c.name as company_name, c.address as company_address, c.gstin as company_gstin, c.phone as company_phone, c.email as company_email
          FROM dealers d
          LEFT JOIN companies c ON d.company_id = c.id
          WHERE d.id = ${entityId}
        `;
        if (rows.length === 0) return res.status(404).json({ error: "Dealer not found" });
        entity = rows[0];
      }

      const compIdToUse = entity.company_id || (safeInt(compQuery) || safeInt(user.company_id) || 1);
      const compRows = await sql`SELECT * FROM companies WHERE id = ${compIdToUse}`;
      const company = compRows[0] || {};

      // 1. Fetch manual entries from entity_ledger (omit heavy attachments_json blob in list payload)
      const manualEntries = await sql`
        SELECT el.id, el.company_id, el.entity_type, el.entity_id, el.post_date, el.document_no,
               el.entry_type, el.narration, el.debit, el.credit, el.payment_mode, el.bank_name,
               el.reference_id, el.created_by, el.created_at,
               el.modified_by,
               COALESCE(NULLIF(CASE WHEN el.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(el.modified_by_name) END, ''), u_mod.username, u.username) as modified_by_name,
               COALESCE(el.modified_at, el.created_at) as modified_at,
               (el.attachments_json IS NOT NULL AND octet_length(el.attachments_json) > 10) as has_attachments,
               u.username as created_by_name
        FROM entity_ledger el
        LEFT JOIN users u ON el.created_by = u.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(el.modified_by, el.created_by)
        WHERE el.entity_type = ${entityType} AND el.entity_id = ${entityId}
        ORDER BY el.post_date ASC, el.id ASC
      `;

      let allRawEntries = [...manualEntries.map(e => ({
        id: e.id,
        post_date: e.post_date ? new Date(e.post_date).toISOString().split('T')[0] : '',
        document_no: e.document_no || '',
        entry_type: e.entry_type || 'manual_entry',
        narration: e.narration || '',
        debit: parseFloat(e.debit || 0),
        credit: parseFloat(e.credit || 0),
        payment_mode: e.payment_mode || '',
        bank_name: e.bank_name || '',
        has_attachments: Boolean(e.has_attachments),
        is_manual: true,
        modified_by: e.modified_by || e.created_by || null,
        modified_by_name: e.modified_by_name || e.created_by_name || null,
        modified_at: e.modified_at || e.created_at,
        created_at: e.created_at
      }))];

      // 2. Auto-linked ERP entries
      if (includeAuto) {
        const manualDocNos = new Set(allRawEntries.map(e => (e.document_no || '').toLowerCase().trim()).filter(Boolean));

        if (entityType === "supplier") {
          try {
            const purRows = await sql`
              SELECT p.id, p.purchase_date, p.purchase_invoice_no, p.bill_number, p.grand_total, p.total_amount, p.created_at, p.created_by,
                     COALESCE(p.modified_by, p.created_by) as modified_by,
                     COALESCE(NULLIF(CASE WHEN p.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(p.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                     COALESCE(p.modified_at, p.created_at) as modified_at
              FROM purchases p
              LEFT JOIN users u_mod ON u_mod.id = COALESCE(p.modified_by, p.created_by)
              WHERE p.supplier_id = ${entityId}
              ORDER BY p.purchase_date ASC, p.id ASC
            `;
            for (const p of purRows) {
              const docNo = (p.purchase_invoice_no || p.bill_number || `PUR-${p.id}`).trim();
              if (manualDocNos.has(docNo.toLowerCase())) continue;
              allRawEntries.push({
                id: `pur-${p.id}`,
                post_date: p.purchase_date ? new Date(p.purchase_date).toISOString().split('T')[0] : '',
                document_no: docNo,
                entry_type: 'purchase_invoice',
                narration: `Purchase Bill #${docNo}`,
                debit: 0,
                credit: parseFloat(p.grand_total || p.total_amount || 0),
                payment_mode: '',
                bank_name: '',
                is_manual: false,
                modified_by: p.modified_by || null,
                modified_by_name: p.modified_by_name || null,
                modified_at: p.modified_at || p.created_at,
                created_at: p.created_at
              });
            }
          } catch(e){}

          try {
            const expRows = await sql`
              SELECT e.id, e.expense_date, e.receipt_number, e.amount, e.payment_mode, e.notes, e.created_at, e.created_by,
                     COALESCE(e.modified_by, e.created_by) as modified_by,
                     COALESCE(NULLIF(CASE WHEN e.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(e.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                     COALESCE(e.modified_at, e.created_at) as modified_at
              FROM expenses e
              LEFT JOIN users u_mod ON u_mod.id = COALESCE(e.modified_by, e.created_by)
              WHERE (
                LOWER(TRIM(COALESCE(e.dealer_receiver, ''))) = LOWER(TRIM(${entity.legal_name}))
                OR (e.receipt_number LIKE 'EXP-PUR-%' AND EXISTS (
                     SELECT 1 FROM purchases pu WHERE pu.supplier_id = ${entityId} AND ('EXP-PUR-' || pu.id::text) = e.receipt_number
                   ))
              )
              ORDER BY e.expense_date ASC, e.id ASC
            `;
            for (const e of expRows) {
              const docNo = (e.receipt_number || `EXP-${e.id}`).trim();
              if (manualDocNos.has(docNo.toLowerCase())) continue;
              allRawEntries.push({
                id: `exp-${e.id}`,
                post_date: e.expense_date ? new Date(e.expense_date).toISOString().split('T')[0] : '',
                document_no: docNo,
                entry_type: 'bank_payment',
                narration: e.notes ? `${e.notes} (${e.payment_mode || 'Bank'})` : `Payment to Supplier: ${e.payment_mode || 'Bank Transfer'}`,
                debit: parseFloat(e.amount || 0),
                credit: 0,
                payment_mode: e.payment_mode || 'Bank Transfer',
                bank_name: '',
                is_manual: false,
                modified_by: e.modified_by || null,
                modified_by_name: e.modified_by_name || null,
                modified_at: e.modified_at || e.created_at,
                created_at: e.created_at
              });
            }
          } catch(e){}
        } else if (entityType === "dealer") {
          try {
            const saleRows = await sql`
              SELECT s.id, s.invoice_date, s.sale_date, s.invoice_number, s.challan_number, s.grand_total, s.total_amount, s.paid_amount, s.payment_mode, s.created_at, s.created_by,
                     COALESCE(s.modified_by, s.created_by) as modified_by,
                     COALESCE(NULLIF(CASE WHEN s.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(s.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                     COALESCE(s.modified_at, s.created_at) as modified_at
              FROM sales s
              LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, s.created_by)
              WHERE s.dealer_id = ${entityId}
                 OR LOWER(TRIM(COALESCE(s.customer_name, ''))) = LOWER(TRIM(${entity.legal_name}))
                 OR LOWER(TRIM(COALESCE(s.customer_name, ''))) = LOWER(TRIM(${entity.trade_name || '---'}))
              ORDER BY COALESCE(s.invoice_date, s.sale_date) ASC, s.id ASC
            `;
            for (const s of saleRows) {
              const docNo = (s.invoice_number || s.challan_number || `INV-${s.id}`).trim();
              if (manualDocNos.has(docNo.toLowerCase())) continue;
              const sDate = s.invoice_date || s.sale_date;
              allRawEntries.push({
                id: `sale-${s.id}`,
                post_date: sDate ? new Date(sDate).toISOString().split('T')[0] : '',
                document_no: docNo,
                entry_type: 'sale_invoice',
                narration: `Sales Invoice #${docNo}`,
                debit: parseFloat(s.grand_total || s.total_amount || 0),
                credit: 0,
                payment_mode: '',
                bank_name: '',
                is_manual: false,
                modified_by: s.modified_by || null,
                modified_by_name: s.modified_by_name || null,
                modified_at: s.modified_at || s.created_at,
                created_at: s.created_at
              });
              if (parseFloat(s.paid_amount || 0) > 0) {
                allRawEntries.push({
                  id: `sale-pay-${s.id}`,
                  post_date: sDate ? new Date(sDate).toISOString().split('T')[0] : '',
                  document_no: `RCPT-${docNo}`,
                  entry_type: 'bank_receipt',
                  narration: `Receipt against Invoice #${docNo} (${s.payment_mode || 'Bank'})`,
                  debit: 0,
                  credit: parseFloat(s.paid_amount || 0),
                  payment_mode: s.payment_mode || 'Bank',
                  bank_name: '',
                  is_manual: false,
                  modified_by: s.modified_by || null,
                  modified_by_name: s.modified_by_name || null,
                  modified_at: s.modified_at || s.created_at,
                  created_at: s.created_at
                });
              }
            }
          } catch(e){}
        }
      }

      // Sort all chronologically
      allRawEntries.sort((a, b) => {
        const da = a.post_date || '';
        const db = b.post_date || '';
        if (da !== db) return da.localeCompare(db);
        return String(a.id).localeCompare(String(b.id));
      });

      // Calculate Running Balance
      const rawOpeningAmt = parseFloat(entity.opening_balance || 0);
      const rawOpeningType = (entity.opening_balance_type || (entityType === "supplier" ? "Credit" : "Debit")).trim();
      const isSupplier = (entityType === "supplier");

      let runningBalance = isSupplier
        ? (rawOpeningType.toLowerCase() === "debit" ? -rawOpeningAmt : rawOpeningAmt)
        : (rawOpeningType.toLowerCase() === "credit" ? -rawOpeningAmt : rawOpeningAmt);

      let effectiveOpeningBalance = rawOpeningAmt;
      let effectiveOpeningType = rawOpeningType;

      const filteredEntries = [];
      let totalPeriodDebit = 0;
      let totalPeriodCredit = 0;

      for (const entry of allRawEntries) {
        const d = entry.post_date;
        const isBeforeFrom = fromDate && d && d < fromDate;
        const isAfterTo = toDate && d && d > toDate;

        if (isSupplier) {
          runningBalance = runningBalance + entry.credit - entry.debit;
        } else {
          runningBalance = runningBalance + entry.debit - entry.credit;
        }

        entry.balance = Math.abs(runningBalance);
        if (isSupplier) {
          entry.balance_type = runningBalance >= 0 ? "Credit" : "Debit";
          entry.balance_formatted = runningBalance >= 0 
            ? `${entry.balance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}-` 
            : `${entry.balance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} Dr`;
        } else {
          entry.balance_type = runningBalance >= 0 ? "Debit" : "Credit";
          entry.balance_formatted = runningBalance >= 0 
            ? `${entry.balance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} Dr` 
            : `${entry.balance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} Cr`;
        }

        if (isBeforeFrom) {
          effectiveOpeningBalance = Math.abs(runningBalance);
          effectiveOpeningType = entry.balance_type;
        } else if (!isAfterTo) {
          filteredEntries.push(entry);
          totalPeriodDebit += entry.debit;
          totalPeriodCredit += entry.credit;
        }
      }

      const closingBalance = Math.abs(runningBalance);
      const closingBalanceType = isSupplier
        ? (runningBalance >= 0 ? "Credit" : "Debit")
        : (runningBalance >= 0 ? "Debit" : "Credit");

      return res.status(200).json({
        success: true,
        entity,
        company,
        entity_type: entityType,
        opening_balance: effectiveOpeningBalance,
        opening_balance_type: effectiveOpeningType,
        opening_balance_date: entity.opening_balance_date || '2025-04-01',
        entries: filteredEntries,
        totals: {
          total_debit: Math.round(totalPeriodDebit * 100) / 100,
          total_credit: Math.round(totalPeriodCredit * 100) / 100,
          closing_balance: Math.round(closingBalance * 100) / 100,
          closing_balance_type: closingBalanceType,
          closing_balance_formatted: isSupplier 
            ? (runningBalance >= 0 ? `${closingBalance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}-` : `${closingBalance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} Dr`)
            : (runningBalance >= 0 ? `${closingBalance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} Dr` : `${closingBalance.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} Cr`)
        }
      });
    }

    else if (action === "entity-ledger-create") {
      const {
        entity_type, entity_id, company_id, post_date, document_no,
        entry_type, narration, debit, credit, payment_mode, bank_name,
        attachments_json
      } = body;

      const eType = (entity_type || "supplier").toLowerCase().trim();
      const eId = safeInt(entity_id);
      if (!eId) return res.status(400).json({ error: "entity_id required" });

      let compId = safeInt(company_id) || safeInt(body.company_id);
      if (!compId) {
        if (eType === 'dealer') {
          const dRow = await sql`SELECT company_id FROM dealers WHERE id = ${eId}`;
          if (dRow.length > 0) compId = dRow[0].company_id;
        } else {
          const sRow = await sql`SELECT company_id FROM suppliers WHERE id = ${eId}`;
          if (sRow.length > 0) compId = sRow[0].company_id;
        }
      }
      if (!compId) compId = safeInt(user.company_id) || 1;

      const pDate = post_date || new Date().toISOString().split('T')[0];
      const docNo = (document_no || '').trim() || null;
      const eNarration = (narration || '').trim() || 'Ledger Entry';
      const debAmt = parseFloat(debit || 0);
      const credAmt = parseFloat(credit || 0);

      const ledgerAttCheck = validateUploadAttachmentList(attachments_json, {
        mode: "doc_or_image",
        maxFiles: 5,
        label: "Ledger attachment"
      });
      if (!ledgerAttCheck.ok) return res.status(400).json({ error: ledgerAttCheck.error });
      const safeLedgerAttJson = ledgerAttCheck.list.length > 0 ? ledgerAttCheck.json : null;

      const inserted = await sql`
        INSERT INTO entity_ledger (
          company_id, entity_type, entity_id, post_date, document_no,
          entry_type, narration, debit, credit, payment_mode, bank_name,
          attachments_json, created_by
        ) VALUES (
          ${compId}, ${eType}, ${eId}, ${pDate}, ${docNo},
          ${entry_type || 'manual_entry'}, ${eNarration}, ${debAmt}, ${credAmt},
          ${payment_mode || null}, ${bank_name || null}, ${safeLedgerAttJson},
          ${user.id || user.userId || null}
        )
        RETURNING id, company_id, entity_type, entity_id, post_date, document_no, entry_type, narration, debit, credit, payment_mode, bank_name, created_by, created_at
      `;

      return res.status(200).json({ success: true, entry: inserted[0], message: "Ledger entry recorded successfully!" });
    }

    else if (action === "entity-ledger-update") {
      const {
        id, post_date, document_no, entry_type, narration,
        debit, credit, payment_mode, bank_name, attachments_json
      } = body;
      const recId = safeInt(id);
      if (!recId) return res.status(400).json({ error: "Ledger entry id required" });

      let safeUpdAtt = undefined;
      if (body.clear_attachments === true || attachments_json === null) {
        safeUpdAtt = null;
      } else if (attachments_json !== undefined && attachments_json !== '') {
        const attCheck = validateUploadAttachmentList(attachments_json, {
          mode: "doc_or_image",
          maxFiles: 5,
          label: "Ledger attachment"
        });
        if (!attCheck.ok) return res.status(400).json({ error: attCheck.error });
        safeUpdAtt = attCheck.list.length > 0 ? attCheck.json : null;
      }

      const updated = await sql`
        UPDATE entity_ledger SET
          post_date = COALESCE(${post_date || null}, post_date),
          document_no = COALESCE(${document_no || null}, document_no),
          entry_type = COALESCE(${entry_type || null}, entry_type),
          narration = COALESCE(${narration || null}, narration),
          debit = ${parseFloat(debit || 0)},
          credit = ${parseFloat(credit || 0)},
          payment_mode = COALESCE(${payment_mode || null}, payment_mode),
          bank_name = COALESCE(${bank_name || null}, bank_name),
          attachments_json = CASE WHEN ${safeUpdAtt !== undefined} THEN ${safeUpdAtt ?? null} ELSE attachments_json END
        WHERE id = ${recId}
        RETURNING id, company_id, entity_type, entity_id, post_date, document_no, entry_type, narration, debit, credit, payment_mode, bank_name, created_by, created_at
      `;

      return res.status(200).json({ success: true, entry: updated[0], message: "Ledger entry updated successfully!" });
    }

    else if (action === "entity-ledger-delete") {
      const recId = safeInt(req.query.id || body?.id);
      if (!recId) return res.status(400).json({ error: "Ledger entry id required" });

      await sql`DELETE FROM entity_ledger WHERE id = ${recId}`;
      return res.status(200).json({ success: true, message: "Ledger entry deleted successfully!" });
    }

    else if (action === "entity-ledger-update-opening") {
      const { entity_type, entity_id, opening_balance, opening_balance_type, opening_balance_date, account_code } = body;
      const eType = (entity_type || "supplier").toLowerCase().trim();
      const eId = safeInt(entity_id);
      if (!eId) return res.status(400).json({ error: "entity_id required" });

      const opBal = parseFloat(opening_balance || 0);
      const opType = (opening_balance_type || (eType === "supplier" ? "Credit" : "Debit")).trim();
      const opDate = opening_balance_date || '2025-04-01';
      const accCode = (account_code || '').trim() || null;

      if (eType === "supplier") {
        await sql`
          UPDATE suppliers SET
            opening_balance = ${opBal},
            opening_balance_type = ${opType},
            opening_balance_date = ${opDate},
            account_code = COALESCE(${accCode}, account_code)
          WHERE id = ${eId}
          RETURNING id
        `;
      } else {
        await sql`
          UPDATE dealers SET
            opening_balance = ${opBal},
            opening_balance_type = ${opType},
            opening_balance_date = ${opDate},
            account_code = COALESCE(${accCode}, account_code)
          WHERE id = ${eId}
          RETURNING id
        `;
      }

      return res.status(200).json({ success: true, message: "Opening balance updated successfully!" });
    }

    // ═══════════════ HSN MASTER / GST RATES ═══════════════
    else if (action === "hsn-list") {
      await ensureHsnConstraints(sql);
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const rateRaw = String(req.query.rate || 'all').trim();
      const rateNum = (rateRaw && rateRaw !== 'all' && !isNaN(parseFloat(rateRaw))) ? parseFloat(rateRaw) : null;
      const hsnCacheKey = buildReadCacheKey("inventory", "hsn-list", {}, req.query);
      const cachedHsn = await getOrLoadCached(
        "inventory",
        hsnCacheKey,
        { ttlMs: 30000, bypass: shouldBypassReadCache(req) },
        async () => {
          let totalCount = 0;
          let summary = null;
          const rowsPromise = sql`
            WITH rate_summary AS (
              SELECT LOWER(TRIM(code)) as code_key,
                     COUNT(*)::int as code_rate_count,
                     string_agg((gst_rate::text || '%'), ', ' ORDER BY gst_rate ASC) as supported_rates
              FROM hsn_codes
              GROUP BY LOWER(TRIM(code))
            )
            SELECT h.*,
                   COALESCE(rs.code_rate_count, 1)::int as code_rate_count,
                   COALESCE(rs.supported_rates, h.gst_rate::text || '%') as supported_rates,
                   u_mod.username as modified_by_username
            FROM hsn_codes h
            LEFT JOIN rate_summary rs ON LOWER(TRIM(h.code)) = rs.code_key
            LEFT JOIN users u_mod ON u_mod.id = h.modified_by
            WHERE (${searchPat === null} OR COALESCE(h.code, '') ILIKE ${searchPat} OR COALESCE(h.description, '') ILIKE ${searchPat})
              AND (${rateNum === null} OR ABS(COALESCE(h.gst_rate, 0) - COALESCE(${rateNum}::numeric, 0)) < 0.01)
            ORDER BY h.is_active DESC, h.code ASC, h.gst_rate ASC
            LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
          `;

          const [sumRows, cntRows, rows] = await Promise.all([
            pg.isPaged
              ? sql`
                  SELECT
                    COUNT(DISTINCT LOWER(TRIM(code)))::int as distinct_codes,
                    COUNT(*)::int as total_rates,
                    COUNT(*) FILTER (WHERE is_active = true)::int as active_count,
                    COUNT(*) FILTER (WHERE ROUND(COALESCE(gst_rate, 0)::numeric, 2) = 18)::int as gst_18_count,
                    COUNT(*) FILTER (WHERE ROUND(COALESCE(gst_rate, 0)::numeric, 2) = 12)::int as gst_12_count
                  FROM hsn_codes
                `
              : Promise.resolve(null),
            pg.isPaged
              ? sql`
                  SELECT COUNT(*)::int as total
                  FROM hsn_codes
                  WHERE (${searchPat === null} OR COALESCE(code, '') ILIKE ${searchPat} OR COALESCE(description, '') ILIKE ${searchPat})
                    AND (${rateNum === null} OR ABS(COALESCE(h.gst_rate, 0) - COALESCE(${rateNum}::numeric, 0)) < 0.01)
                `
              : Promise.resolve(null),
            rowsPromise
          ]);

          if (pg.isPaged && sumRows) {
            const sr = sumRows[0] || {};
            summary = {
              distinct_codes: sr.distinct_codes || 0,
              total_rates: sr.total_rates || 0,
              active_count: sr.active_count || 0,
              gst_18_count: sr.gst_18_count || 0,
              gst_12_count: sr.gst_12_count || 0
            };
            totalCount = cntRows?.[0]?.total || 0;
          }
          hydrateActorUsernames(rows);
          return {
            success: true,
            hsn_codes: rows,
            summary: summary || undefined,
            pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
          };
        }
      );
      return sendCachedJsonResponse(req, res, cachedHsn, { maxAgeSec: 20, swrSec: 40 });
    }

    else if (action === "save-hsn") {
      const userRole = (user?.role || '').toLowerCase();
      const isPrivileged = userRole === 'superadmin' || userRole === 'super_admin' || userRole === 'admin' || userRole === 'storeadmin' || user?.username === 'superadmin';
      if (!isPrivileged) {
        return res.status(403).json({ error: "Access denied. Only Superadmin / Admin can create or edit HSN Master GST rates." });
      }

      await ensureHsnConstraints(sql);

      const { id, code, description, gst_rate, is_active } = body;
      if (!code || !code.toString().trim()) return res.status(400).json({ error: "HSN / SAC Code is required" });

      const cleanCode = code.toString().trim();
      let rate = parseFloat(gst_rate || 0);
      // Auto-normalize fractional percentage (e.g. 0.18 -> 18) if user or Excel imports raw decimal
      if (rate > 0 && rate < 1) {
        rate = Math.round(rate * 100);
      }
      const activeStatus = is_active !== undefined ? Boolean(is_active) : true;

      let savedRecord;
      if (id) {
        const targetId = safeInt(id);

        // Fetch old record details for product sync
        const oldRows = await sql`SELECT * FROM hsn_codes WHERE id = ${targetId}`;
        const oldRow = oldRows[0];

        // Check if another row already exists with this exact (code, rate)
        const duplicateRows = await sql`
          SELECT id FROM hsn_codes 
          WHERE LOWER(TRIM(code)) = LOWER(TRIM(${cleanCode})) 
            AND ABS(gst_rate - ${rate}) < 0.01 
            AND id != ${targetId}
          LIMIT 1
        `;

        if (duplicateRows.length > 0) {
          // Merge: update the existing matching record, and remove this duplicate entry
          const mergeTargetId = duplicateRows[0].id;
          const updated = await sql`
            UPDATE hsn_codes SET
              description = COALESCE(${description || null}, description),
              is_active = ${activeStatus},
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ${mergeTargetId}
            RETURNING *
          `;
          await sql`DELETE FROM hsn_codes WHERE id = ${targetId}`;
          savedRecord = updated[0];
        } else {
          const updated = await sql`
            UPDATE hsn_codes SET
              code = ${cleanCode},
              description = ${description || null},
              gst_rate = ${rate},
              is_active = ${activeStatus},
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ${targetId}
            RETURNING *
          `;
          savedRecord = updated[0];
        }

        // If oldRow was modified, cascade update to any matching products with the old HSN/rate
        if (oldRow) {
          const oldCode = (oldRow.code || '').trim();
          const oldRate = parseFloat(oldRow.gst_rate || 0);
          if (oldCode) {
            await sql`
              UPDATE products 
              SET hsn_sac = ${cleanCode},
                  gst_rate = ${rate}
              WHERE LOWER(TRIM(hsn_sac)) = LOWER(TRIM(${oldCode})) 
                AND (ABS(gst_rate - ${oldRate}) < 0.01 OR (oldRate < 1 AND ABS(gst_rate - ${oldRate}) < 0.005))
            `;
          }
        }
      } else {
        // Creating new HSN code
        const existing = await sql`
          SELECT id FROM hsn_codes 
          WHERE LOWER(TRIM(code)) = LOWER(TRIM(${cleanCode})) AND ABS(gst_rate - ${rate}) < 0.01 
          LIMIT 1
        `;
        if (existing.length > 0) {
          const updated = await sql`
            UPDATE hsn_codes SET
              description = COALESCE(${description || null}, description),
              is_active = ${activeStatus},
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ${existing[0].id}
            RETURNING *
          `;
          savedRecord = updated[0];
        } else {
          const inserted = await sql`
            INSERT INTO hsn_codes (code, description, gst_rate, is_active)
            VALUES (${cleanCode}, ${description || null}, ${rate}, ${activeStatus})
            RETURNING *
          `;
          savedRecord = inserted[0];
        }
      }

      return res.status(200).json({ success: true, hsn: savedRecord, message: "HSN Code saved successfully!" });
    }

    else if (action === "delete-hsn") {
      const userRole = (user?.role || '').toLowerCase();
      const isPrivileged = userRole === 'superadmin' || userRole === 'super_admin' || userRole === 'admin' || userRole === 'storeadmin' || user?.username === 'superadmin';
      if (!isPrivileged) {
        return res.status(403).json({ error: "Access denied. Only Superadmin / Admin can delete HSN Master codes." });
      }

      const hsnId = safeInt(req.query.id || body?.id || body?.hsn_id);
      if (!hsnId) return res.status(400).json({ error: "HSN Code ID required" });

      const toDelete = await sql`SELECT * FROM hsn_codes WHERE id = ${hsnId}`;
      if (toDelete.length > 0) {
        const delCode = (toDelete[0].code || '').trim();
        const delRate = parseFloat(toDelete[0].gst_rate || 0);

        // Delete from hsn_codes
        await sql`DELETE FROM hsn_codes WHERE id = ${hsnId}`;

        // If delRate was a corrupt decimal rate from Excel import (< 1, e.g. 0.18), normalize products to 18%
        if (delRate > 0 && delRate < 1) {
          const normalizedRate = Math.round(delRate * 100);
          await sql`
            UPDATE products 
            SET gst_rate = ${normalizedRate} 
            WHERE LOWER(TRIM(hsn_sac)) = LOWER(TRIM(${delCode})) AND ABS(gst_rate - ${delRate}) < 0.005
          `;
        }
      }

      return res.status(200).json({ success: true, message: "HSN Code deleted successfully!" });
    }

    // ═══════════════ PRODUCTS ═══════════════
    else if (action === "products") {
      const userRole = (user.role || "").toLowerCase();
      const isSuperAdmin = (userRole === "superadmin");

      let targetCompId = null;
      if (isSuperAdmin) {
        if (!isAll && compQuery && compQuery !== 'all') {
          targetCompId = safeInt(compQuery);
        }
      } else {
        const userCompId = safeInt(user.company_id) || 1;
        const requestedCompId = safeInt(compQuery);
        if (requestedCompId && requestedCompId !== userCompId) {
          const uCompRows = await sql`SELECT id, parent_company_id, gstin FROM companies WHERE id = ${userCompId}`;
          const uComp = uCompRows[0];
          const rootId = uComp?.parent_company_id ? parseInt(uComp.parent_company_id) : (uComp ? parseInt(uComp.id) : userCompId);
          const gstinVal = uComp?.gstin ? uComp.gstin.trim() : null;

          let allowed;
          if (gstinVal) {
            allowed = await sql`
              SELECT id FROM companies 
              WHERE id = ${requestedCompId} 
                AND (id = ${rootId} 
                     OR parent_company_id = ${rootId} 
                     OR (gstin IS NOT NULL AND gstin != '' AND LOWER(TRIM(gstin)) = LOWER(TRIM(${gstinVal}))))
            `;
          } else {
            allowed = await sql`
              SELECT id FROM companies 
              WHERE id = ${requestedCompId} 
                AND (id = ${rootId} 
                     OR parent_company_id = ${rootId})
            `;
          }
          if (allowed.length > 0) {
            targetCompId = requestedCompId;
          } else {
            targetCompId = userCompId;
          }
        } else {
          targetCompId = userCompId;
        }
      }

      const pg = parsePaginationParams(req, 10);

      // Only repair accidental duplicate/broken SKUs (e.g. after a direct DB row recovery); NEVER compact gaps!
      if (!pg.isPaged || pg.page === 1) {
        if (targetCompId) {
          await ensureCompanySkusUnique(sql, targetCompId);
        } else {
          const affectedComps = await sql`
            SELECT DISTINCT company_id FROM (
              SELECT company_id FROM products
              WHERE is_active = true AND company_id IS NOT NULL AND sku IS NOT NULL AND TRIM(sku) != ''
              GROUP BY company_id, LOWER(TRIM(sku)) HAVING COUNT(*) > 1
              UNION ALL
              SELECT company_id FROM products
              WHERE is_active = true AND company_id IS NOT NULL
                AND (sku IS NULL OR TRIM(sku) = '' OR sku ~* '^DEL-[0-9]+-' OR sku ~* '^TEMP-SKU-')
            ) t
          `;
          for (const ac of (affectedComps || [])) {
            await repairDuplicateCompanySkus(sql, ac.company_id);
          }
        }
      }
      const st = parseProductSearchTerms(req);
      const hasSearch = st.hasSearch;
      const isShortNum = st.isShortNumeric;
      const isExplicitSku = st.isExplicitSku;
      const hasLeadingZeroDigits = st.hasLeadingZeroDigits;
      const hasSkuNum = st.skuNum !== null;
      const skuNumVal = hasSkuNum ? st.skuNum : -1;
      const searchPat = st.searchPat || "";
      const prefixPat = st.prefixPat || "";
      const trimmedLower = st.trimmedLower || "";
      const cleanAlnum = st.cleanAlnum || "";
      const compactPat = st.compactPat;
      const hasMultiTokens = st.hasMultiTokens;
      const tokenPats = st.tokenPats.length > 0 ? st.tokenPats : [""];
      const hasDigits = st.hasDigits;
      const wordNumRe = st.exactWordNumRegex || "^$";
      const skuRegexMatch = st.skuRegexMatch;
      const skuRegexExtract = st.skuRegexExtract;

      const sortKey = String(req.query.sort_key || "").trim();
      const sortDir = String(req.query.sort_dir || "asc").toLowerCase() === "desc" ? "desc" : "asc";
      const sortByRelevance = hasSearch && (!pg.isPaged || !sortKey || sortKey === "relevance");
      const filterSupId = safeInt(req.query.supplier_id);
      const compScopeNull = !targetCompId;

      const rowsPromise = sql`
        WITH ordered_products AS (
          SELECT p.*, v.legal_name as supplier_name, c.name as company_name,
            ROW_NUMBER() OVER (ORDER BY c.name ASC NULLS LAST, p.id ASC) as all_rn
          FROM products p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = true
            AND (${compScopeNull} OR p.company_id = ${targetCompId})
            AND (${filterSupId === null} OR p.supplier_id = ${filterSupId} OR EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.product_id = p.id AND ps.supplier_id = ${filterSupId}))
        ),
        ranked_products AS (
          SELECT op.*,
            ('SKU-' || CASE WHEN op.all_rn < 1000 THEN LPAD(op.all_rn::text, 3, '0') ELSE op.all_rn::text END) as computed_all_sku
          FROM ordered_products op
        ),
        matched_products AS (
          SELECT rp.*,
            (CASE
              WHEN ${!hasSearch} THEN 0
              WHEN (
                (${hasSkuNum} AND (
                  (${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ~* ${skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(rp.computed_all_sku)) FROM ${skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                  OR (COALESCE(rp.sku, '') ~* ${skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(rp.sku)) FROM ${skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                ))
                OR (${cleanAlnum !== ""} AND (
                  REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') = ${cleanAlnum}
                  OR (${compScopeNull} AND REGEXP_REPLACE(LOWER(COALESCE(rp.computed_all_sku, '')), '[^a-z0-9]', '', 'g') = ${cleanAlnum})
                ))
              ) THEN 0
              WHEN LOWER(TRIM(COALESCE(rp.name, ''))) = ${trimmedLower}
                OR LOWER(TRIM(COALESCE(rp.serial_no, ''))) = ${trimmedLower}
                OR LOWER(TRIM(COALESCE(rp.barcode, ''))) = ${trimmedLower}
                OR LOWER(TRIM(COALESCE(rp.hsn_sac, ''))) = ${trimmedLower}
                THEN 1
              WHEN (
                ${hasSearch} AND (
                  COALESCE(rp.name, '') ILIKE ${prefixPat}
                  OR (${st.exactWordNumRegex !== null} AND COALESCE(rp.name, '') ~* ${wordNumRe})
                )
              ) THEN 2
              WHEN (
                ${hasSearch} AND (
                  COALESCE(rp.name, '') ILIKE ${searchPat}
                  OR (${compactPat !== null} AND REGEXP_REPLACE(LOWER(COALESCE(rp.name, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat})
                )
              ) THEN 3
              WHEN (
                ${hasSearch} AND (
                  COALESCE(rp.brand, '') ILIKE ${searchPat}
                  OR COALESCE(rp.model, '') ILIKE ${searchPat}
                  OR COALESCE(rp.rack_no, '') ILIKE ${searchPat}
                )
              ) THEN 4
              ELSE 5
            END)::int AS search_match_rank
          FROM ranked_products rp
          WHERE (
            ${!hasSearch}
            OR (
              ${hasSkuNum} AND (
                (COALESCE(rp.sku, '') ~* ${skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(rp.sku)) FROM ${skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                OR (${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ~* ${skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(rp.computed_all_sku)) FROM ${skuRegexExtract}) AS BIGINT) = ${skuNumVal})
              )
            )
            OR (
              ${cleanAlnum !== ""} AND (
                REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') = ${cleanAlnum}
                OR (${compScopeNull} AND REGEXP_REPLACE(LOWER(COALESCE(rp.computed_all_sku, '')), '[^a-z0-9]', '', 'g') = ${cleanAlnum})
              )
            )
            OR (
              LOWER(TRIM(COALESCE(rp.name, ''))) = ${trimmedLower}
              OR LOWER(TRIM(COALESCE(rp.serial_no, ''))) = ${trimmedLower}
              OR LOWER(TRIM(COALESCE(rp.barcode, ''))) = ${trimmedLower}
              OR LOWER(TRIM(COALESCE(rp.hsn_sac, ''))) = ${trimmedLower}
              OR LOWER(TRIM(COALESCE(rp.rack_no, ''))) = ${trimmedLower}
            )
            OR (
              ${isShortNum} AND (
                (${hasLeadingZeroDigits} AND (
                  COALESCE(rp.name, '') ILIKE ${searchPat}
                  OR COALESCE(rp.brand, '') ILIKE ${searchPat}
                  OR COALESCE(rp.model, '') ILIKE ${searchPat}
                  OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ILIKE ${searchPat})
                ))
                OR (${!hasLeadingZeroDigits} AND (
                  COALESCE(rp.name, '') ~* ${wordNumRe}
                  OR COALESCE(rp.brand, '') ~* ${wordNumRe}
                  OR COALESCE(rp.model, '') ~* ${wordNumRe}
                  OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ~* ${wordNumRe})
                ))
              )
            )
            OR (
              ${isExplicitSku} AND (
                COALESCE(rp.name, '') ILIKE ${searchPat}
                OR COALESCE(rp.model, '') ILIKE ${searchPat}
                OR COALESCE(rp.barcode, '') ILIKE ${searchPat}
                OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ILIKE ${searchPat})
              )
            )
            OR (
              ${!isShortNum && !isExplicitSku} AND (
                COALESCE(rp.name, '') ILIKE ${searchPat}
                OR COALESCE(rp.brand, '') ILIKE ${searchPat}
                OR COALESCE(rp.model, '') ILIKE ${searchPat}
                OR COALESCE(rp.serial_no, '') ILIKE ${searchPat}
                OR COALESCE(rp.supplier_name, '') ILIKE ${searchPat}
                OR COALESCE(rp.hsn_sac, '') ILIKE ${searchPat}
                OR COALESCE(rp.company_name, '') ILIKE ${searchPat}
                OR COALESCE(rp.rack_no, '') ILIKE ${searchPat}
                OR COALESCE(rp.barcode, '') ILIKE ${searchPat}
                OR (${!hasDigits} AND (COALESCE(rp.sku, '') ILIKE ${searchPat} OR (${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ILIKE ${searchPat})))
                OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ILIKE ${searchPat})
                OR (${compactPat !== null} AND (
                  REGEXP_REPLACE(LOWER(COALESCE(rp.name, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat}
                  OR REGEXP_REPLACE(LOWER(COALESCE(rp.model, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat}
                  OR REGEXP_REPLACE(LOWER(COALESCE(rp.serial_no, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat}
                  OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat})
                ))
                OR EXISTS (
                  SELECT 1 FROM product_suppliers ps JOIN suppliers s ON ps.supplier_id = s.id
                  WHERE ps.product_id = rp.id AND (COALESCE(s.legal_name, '') ILIKE ${searchPat} OR COALESCE(s.trade_name, '') ILIKE ${searchPat})
                )
                OR (${hasMultiTokens} AND NOT EXISTS (
                  SELECT 1 FROM unnest(${tokenPats}::text[]) AS tok
                  WHERE NOT (
                    (
                      COALESCE(rp.sku, '') || ' ' ||
                      COALESCE(rp.computed_all_sku, '') || ' ' ||
                      REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') || ' ' ||
                      REGEXP_REPLACE(LOWER(COALESCE(rp.computed_all_sku, '')), '[^a-z0-9]', '', 'g') || ' ' ||
                      CASE WHEN COALESCE(rp.sku, '') ~* ${skuRegexMatch} THEN '[sku' || CAST(SUBSTRING(UPPER(TRIM(rp.sku)) FROM ${skuRegexExtract}) AS BIGINT)::text || ']' ELSE '' END || ' ' ||
                      CASE WHEN ${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ~* ${skuRegexMatch} THEN '[sku' || CAST(SUBSTRING(UPPER(TRIM(rp.computed_all_sku)) FROM ${skuRegexExtract}) AS BIGINT)::text || ']' ELSE '' END || ' ' ||
                      COALESCE(rp.name, '') || ' ' ||
                      COALESCE(rp.brand, '') || ' ' ||
                      COALESCE(rp.model, '') || ' ' ||
                      COALESCE(rp.serial_no, '') || ' ' ||
                      COALESCE(rp.hsn_sac, '') || ' ' ||
                      COALESCE(rp.supplier_name, '') || ' ' ||
                      COALESCE(rp.company_name, '') || ' ' ||
                      COALESCE(rp.rack_no, '') || ' ' ||
                      COALESCE(rp.barcode, '')
                    ) ILIKE tok
                    OR EXISTS (
                      SELECT 1 FROM product_suppliers ps2 JOIN suppliers s2 ON ps2.supplier_id = s2.id
                      WHERE ps2.product_id = rp.id AND (COALESCE(s2.legal_name, '') ILIKE tok OR COALESCE(s2.trade_name, '') ILIKE tok)
                    )
                  )
                ))
              )
            )
          )
        )
        SELECT mp.*, u_mod.username as modified_by_username
        FROM matched_products mp
        LEFT JOIN users u_mod ON u_mod.id = mp.modified_by
        ORDER BY
          CASE WHEN ${sortByRelevance} THEN mp.search_match_rank END ASC NULLS LAST,
          CASE WHEN ${sortByRelevance} THEN COALESCE(mp.name, '') END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'sku' && sortDir === 'asc'} THEN (CASE WHEN ${compScopeNull} THEN mp.computed_all_sku ELSE mp.sku END) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'sku' && sortDir === 'desc'} THEN (CASE WHEN ${compScopeNull} THEN mp.computed_all_sku ELSE mp.sku END) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'name' && sortDir === 'asc'} THEN mp.name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'name' && sortDir === 'desc'} THEN mp.name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'brand' && sortDir === 'asc'} THEN mp.brand END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'brand' && sortDir === 'desc'} THEN mp.brand END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'serial_no' && sortDir === 'asc'} THEN mp.serial_no END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'serial_no' && sortDir === 'desc'} THEN mp.serial_no END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'supplier_name' && sortDir === 'asc'} THEN mp.supplier_name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'supplier_name' && sortDir === 'desc'} THEN mp.supplier_name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'hsn_sac' && sortDir === 'asc'} THEN mp.hsn_sac END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'hsn_sac' && sortDir === 'desc'} THEN mp.hsn_sac END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'gst_rate' && sortDir === 'asc'} THEN COALESCE(mp.gst_rate, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'gst_rate' && sortDir === 'desc'} THEN COALESCE(mp.gst_rate, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'purchase_rate' && sortDir === 'asc'} THEN COALESCE(mp.purchase_rate, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'purchase_rate' && sortDir === 'desc'} THEN COALESCE(mp.purchase_rate, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'transport_expenses' && sortDir === 'asc'} THEN COALESCE(mp.transport_expenses, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'transport_expenses' && sortDir === 'desc'} THEN COALESCE(mp.transport_expenses, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'selling_percentage' && sortDir === 'asc'} THEN COALESCE(mp.selling_percentage, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'selling_percentage' && sortDir === 'desc'} THEN COALESCE(mp.selling_percentage, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'selling_rate' && sortDir === 'asc'} THEN COALESCE(mp.selling_rate, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'selling_rate' && sortDir === 'desc'} THEN COALESCE(mp.selling_rate, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'mrp' && sortDir === 'asc'} THEN COALESCE(mp.mrp, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'mrp' && sortDir === 'desc'} THEN COALESCE(mp.mrp, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'current_stock' && sortDir === 'asc'} THEN COALESCE(mp.current_stock, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'current_stock' && sortDir === 'desc'} THEN COALESCE(mp.current_stock, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'weight' && sortDir === 'asc'} THEN COALESCE(mp.weight, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'weight' && sortDir === 'desc'} THEN COALESCE(mp.weight, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'rack_no' && sortDir === 'asc'} THEN mp.rack_no END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'rack_no' && sortDir === 'desc'} THEN mp.rack_no END DESC NULLS LAST,
          CASE WHEN ${compScopeNull} THEN mp.company_name END ASC NULLS LAST,
          mp.id ASC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              WITH ordered_products AS (
                SELECT p.id, p.company_id, p.supplier_id, p.sku, p.name, p.brand, p.model, p.serial_no,
                       p.hsn_sac, p.rack_no, p.barcode, v.legal_name as supplier_name, c.name as company_name,
                       ROW_NUMBER() OVER (ORDER BY c.name ASC NULLS LAST, p.id ASC) as all_rn
                FROM products p
                LEFT JOIN suppliers v ON p.supplier_id = v.id
                LEFT JOIN companies c ON p.company_id = c.id
                WHERE p.is_active = true
                  AND (${compScopeNull} OR p.company_id = ${targetCompId})
                  AND (${filterSupId === null} OR p.supplier_id = ${filterSupId} OR EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.product_id = p.id AND ps.supplier_id = ${filterSupId}))
              ),
              ranked_products AS (
                SELECT op.*,
                       ('SKU-' || CASE WHEN op.all_rn < 1000 THEN LPAD(op.all_rn::text, 3, '0') ELSE op.all_rn::text END) as computed_all_sku
                FROM ordered_products op
              )
              SELECT COUNT(*)::int as total
              FROM ranked_products rp
              WHERE (
                ${!hasSearch}
                OR (
                  ${hasSkuNum} AND (
                    (COALESCE(rp.sku, '') ~* ${skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(rp.sku)) FROM ${skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                    OR (${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ~* ${skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(rp.computed_all_sku)) FROM ${skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                  )
                )
                OR (
                  ${cleanAlnum !== ""} AND (
                    REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') = ${cleanAlnum}
                    OR (${compScopeNull} AND REGEXP_REPLACE(LOWER(COALESCE(rp.computed_all_sku, '')), '[^a-z0-9]', '', 'g') = ${cleanAlnum})
                  )
                )
                OR (
                  LOWER(TRIM(COALESCE(rp.name, ''))) = ${trimmedLower}
                  OR LOWER(TRIM(COALESCE(rp.serial_no, ''))) = ${trimmedLower}
                  OR LOWER(TRIM(COALESCE(rp.barcode, ''))) = ${trimmedLower}
                  OR LOWER(TRIM(COALESCE(rp.hsn_sac, ''))) = ${trimmedLower}
                  OR LOWER(TRIM(COALESCE(rp.rack_no, ''))) = ${trimmedLower}
                )
                OR (
                  ${isShortNum} AND (
                    (${hasLeadingZeroDigits} AND (
                      COALESCE(rp.name, '') ILIKE ${searchPat}
                      OR COALESCE(rp.brand, '') ILIKE ${searchPat}
                      OR COALESCE(rp.model, '') ILIKE ${searchPat}
                      OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ILIKE ${searchPat})
                    ))
                    OR (${!hasLeadingZeroDigits} AND (
                      COALESCE(rp.name, '') ~* ${wordNumRe}
                      OR COALESCE(rp.brand, '') ~* ${wordNumRe}
                      OR COALESCE(rp.model, '') ~* ${wordNumRe}
                      OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ~* ${wordNumRe})
                    ))
                  )
                )
                OR (
                  ${isExplicitSku} AND (
                    COALESCE(rp.name, '') ILIKE ${searchPat}
                    OR COALESCE(rp.model, '') ILIKE ${searchPat}
                    OR COALESCE(rp.barcode, '') ILIKE ${searchPat}
                    OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ILIKE ${searchPat})
                  )
                )
                OR (
                  ${!isShortNum && !isExplicitSku} AND (
                    COALESCE(rp.name, '') ILIKE ${searchPat}
                    OR COALESCE(rp.brand, '') ILIKE ${searchPat}
                    OR COALESCE(rp.model, '') ILIKE ${searchPat}
                    OR COALESCE(rp.serial_no, '') ILIKE ${searchPat}
                    OR COALESCE(rp.supplier_name, '') ILIKE ${searchPat}
                    OR COALESCE(rp.hsn_sac, '') ILIKE ${searchPat}
                    OR COALESCE(rp.company_name, '') ILIKE ${searchPat}
                    OR COALESCE(rp.rack_no, '') ILIKE ${searchPat}
                    OR COALESCE(rp.barcode, '') ILIKE ${searchPat}
                    OR (${!hasDigits} AND (COALESCE(rp.sku, '') ILIKE ${searchPat} OR (${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ILIKE ${searchPat})))
                    OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND COALESCE(rp.sku, '') ILIKE ${searchPat})
                    OR (${compactPat !== null} AND (
                      REGEXP_REPLACE(LOWER(COALESCE(rp.name, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat}
                      OR REGEXP_REPLACE(LOWER(COALESCE(rp.model, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat}
                      OR REGEXP_REPLACE(LOWER(COALESCE(rp.serial_no, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat}
                      OR (NOT (COALESCE(rp.sku, '') ~* ${skuRegexMatch}) AND REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') ILIKE ${compactPat})
                    ))
                    OR EXISTS (
                      SELECT 1 FROM product_suppliers ps JOIN suppliers s ON ps.supplier_id = s.id
                      WHERE ps.product_id = rp.id AND (COALESCE(s.legal_name, '') ILIKE ${searchPat} OR COALESCE(s.trade_name, '') ILIKE ${searchPat})
                    )
                    OR (${hasMultiTokens} AND NOT EXISTS (
                      SELECT 1 FROM unnest(${tokenPats}::text[]) AS tok
                      WHERE NOT (
                        (
                          COALESCE(rp.sku, '') || ' ' ||
                          COALESCE(rp.computed_all_sku, '') || ' ' ||
                          REGEXP_REPLACE(LOWER(COALESCE(rp.sku, '')), '[^a-z0-9]', '', 'g') || ' ' ||
                          REGEXP_REPLACE(LOWER(COALESCE(rp.computed_all_sku, '')), '[^a-z0-9]', '', 'g') || ' ' ||
                          CASE WHEN COALESCE(rp.sku, '') ~* ${skuRegexMatch} THEN '[sku' || CAST(SUBSTRING(UPPER(TRIM(rp.sku)) FROM ${skuRegexExtract}) AS BIGINT)::text || ']' ELSE '' END || ' ' ||
                      CASE WHEN ${compScopeNull} AND COALESCE(rp.computed_all_sku, '') ~* ${skuRegexMatch} THEN '[sku' || CAST(SUBSTRING(UPPER(TRIM(rp.computed_all_sku)) FROM ${skuRegexExtract}) AS BIGINT)::text || ']' ELSE '' END || ' ' ||
                          COALESCE(rp.name, '') || ' ' ||
                          COALESCE(rp.brand, '') || ' ' ||
                          COALESCE(rp.model, '') || ' ' ||
                          COALESCE(rp.serial_no, '') || ' ' ||
                          COALESCE(rp.hsn_sac, '') || ' ' ||
                          COALESCE(rp.supplier_name, '') || ' ' ||
                          COALESCE(rp.company_name, '') || ' ' ||
                          COALESCE(rp.rack_no, '') || ' ' ||
                          COALESCE(rp.barcode, '')
                        ) ILIKE tok
                        OR EXISTS (
                          SELECT 1 FROM product_suppliers ps2 JOIN suppliers s2 ON ps2.supplier_id = s2.id
                          WHERE ps2.product_id = rp.id AND (COALESCE(s2.legal_name, '') ILIKE tok OR COALESCE(s2.trade_name, '') ILIKE tok)
                        )
                      )
                    ))
                  )
                )
              )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      // Batch-fetch product_suppliers ONLY for the 10 returned product IDs instead of LATERAL across all rows
      const pageProdIds = rows.map(r => parseInt(r.id, 10)).filter(n => !isNaN(n));
      const supByProd = new Map();
      if (pageProdIds.length > 0) {
        const supLinks = await sql`
          SELECT ps.product_id, ps.id, ps.supplier_id,
                 COALESCE(s.legal_name, s.trade_name, 'Unknown') AS supplier_name,
                 s.trade_name, ps.is_primary, ps.supplier_part_no,
                 ps.purchase_rate, ps.purchase_rate_incl_tax, ps.min_order_qty,
                 ps.lead_time_days, ps.last_purchase_date, ps.notes
          FROM product_suppliers ps
          JOIN suppliers s ON ps.supplier_id = s.id
          WHERE ps.product_id = ANY(${pageProdIds})
          ORDER BY ps.is_primary DESC, ps.id ASC
        `.catch(() => []);
        for (const sl of supLinks) {
          if (!supByProd.has(sl.product_id)) supByProd.set(sl.product_id, []);
          const { product_id, ...supItem } = sl;
          supByProd.get(sl.product_id).push(supItem);
        }
      }

      rows.forEach(r => {
        if (compScopeNull && r.computed_all_sku) {
          r.all_companies_sku = r.computed_all_sku;
        }
        delete r.computed_all_sku;
        delete r.search_match_rank;
        r.suppliers = supByProd.get(r.id) || [];
        if (!r.supplier_name && r.suppliers.length > 0) {
          r.supplier_name = r.suppliers[0].supplier_name;
        }
      });
      hydrateActorUsernames(rows);

      return res.status(200).json({
        success: true,
        products: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "product-update") {
      const {
        id, sku, name, brand, model, hsn_sac, unit_of_measure, gst_rate,
        purchase_rate, purchase_rate_incl_tax, transport_expenses, selling_percentage,
        selling_rate, mrp, current_stock, min_stock, rack_no, weight, serial_no, supplier_id,
        suppliers, sync_suppliers_across_branches
      } = req.body;

      const pId = safeInt(id);
      if (!pId || !name) return res.status(400).json({ error: "Product ID and Name required" });

      const curProd = await sql`SELECT company_id, sku FROM products WHERE id = ${pId}`;
      if (curProd.length === 0) return res.status(404).json({ error: "Product not found" });
      const oldCompId = curProd[0]?.company_id;
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, oldCompId, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot update product from another company." });
      }
      const targetCompId = isSuperAdmin
        ? (safeInt(req.body.company_id) || oldCompId || 1)
        : (oldCompId || safeInt(user.company_id) || 1);

      let suppliersArr = suppliers;
      if (typeof suppliersArr === 'string') {
        try { suppliersArr = JSON.parse(suppliersArr); } catch(e){}
      }
      let supId = safeInt(supplier_id);
      if (!supId && Array.isArray(suppliersArr) && suppliersArr.length > 0) {
        const primaryItem = suppliersArr.find(s => Boolean(s.is_primary)) || suppliersArr[0];
        supId = safeInt(primaryItem?.supplier_id);
      }

      const explicitSku = (sku && sku.toString().trim() !== "" && sku.toString().trim().toLowerCase() !== "auto") ? sku.toString().trim() : null;
      let finalSku = explicitSku || (curProd[0]?.sku || null);
      if (finalSku) {
        const dupSku = await sql`
          SELECT id, name FROM products
          WHERE company_id = ${targetCompId} AND is_active = true AND id != ${pId}
            AND LOWER(TRIM(sku)) = LOWER(TRIM(${finalSku}))
          LIMIT 1
        `;
        if (dupSku.length > 0) {
          if (oldCompId && targetCompId !== oldCompId && !explicitSku) {
            const maxNum = await getNextSkuNumber(sql, targetCompId);
            finalSku = `SKU-${String(maxNum + 1).padStart(3, '0')}`;
          } else {
            return res.status(400).json({ error: `SKU '${finalSku}' is already assigned to another active product (${dupSku[0].name}). Please use a unique SKU.` });
          }
        }
      } else {
        const maxNum = await getNextSkuNumber(sql, targetCompId);
        finalSku = `SKU-${String(maxNum + 1).padStart(3, '0')}`;
      }

      if (hsn_sac) {
        const hsnCheck = await trackAndValidateHsn(sql, hsn_sac, gst_rate, null, { allowNewRate: Boolean(req.body.allow_new_hsn_rate) });
        if (!hsnCheck.valid) {
          return res.status(200).json({
            success: false,
            hsn_rate_confirmation_required: true,
            hsn_code: hsnCheck.hsnCode,
            existing_rates: hsnCheck.masterGstRates,
            existing_rates_str: hsnCheck.existingRatesStr,
            new_rate: hsnCheck.providedGstRate,
            error: hsnCheck.error,
            message: `HSN Code '${hsnCheck.hsnCode}' is currently registered in HSN Master with ${hsnCheck.existingRatesStr} GST. Do you want to add ${hsnCheck.providedGstRate}% as an additional valid rate for this HSN code while keeping ${hsnCheck.existingRatesStr}?`
          });
        }
      }

      const rates = calculateRates(
        purchase_rate, purchase_rate_incl_tax, transport_expenses, gst_rate,
        selling_percentage, selling_rate, mrp
      );

      const shouldSyncSuppliers = sync_suppliers_across_branches === undefined || sync_suppliers_across_branches === null
        ? true
        : !(sync_suppliers_across_branches === false || sync_suppliers_across_branches === "false");

      const updated = await sql`
        UPDATE products SET
          company_id = COALESCE(${targetCompId}, company_id),
          sku = ${finalSku},
          name = ${name},
          brand = ${brand || null},
          model = ${model || null},
          hsn_sac = ${hsn_sac || null},
          unit_of_measure = ${unit_of_measure || 'NOS'},
          gst_rate = ${gst_rate !== undefined && gst_rate !== null && String(gst_rate).trim() !== '' ? parseSpreadsheetGstRate(gst_rate, 0) : 0},
          purchase_rate = ${rates.purchase_rate},
          purchase_rate_incl_tax = ${rates.purchase_rate_incl_tax},
          transport_expenses = ${rates.transport_expenses},
          selling_percentage = ${rates.selling_percentage},
          selling_rate = ${rates.selling_rate},
          mrp = ${rates.mrp},
          current_stock = ${current_stock !== undefined ? parseInt(current_stock, 10) : 0},
          min_stock = ${min_stock !== undefined ? parseInt(min_stock, 10) : 5},
          rack_no = ${rack_no || null},
          weight = COALESCE(${weight !== undefined && weight !== null && weight !== '' && !isNaN(parseFloat(weight)) ? parseFloat(weight) : null}, weight),
          serial_no = ${serial_no ? serial_no.toString().trim() : null},
          supplier_id = ${supId},
          sync_suppliers_across_branches = ${shouldSyncSuppliers}
        WHERE id = ${pId}
        RETURNING *
      `;

      if (Array.isArray(suppliersArr)) {
        await syncProductSuppliers(sql, targetCompId, pId, suppliersArr, supId);
      } else if (supId) {
        await syncProductSuppliers(sql, targetCompId, pId, [{ supplier_id: supId, is_primary: true, purchase_rate: rates.purchase_rate, purchase_rate_incl_tax: rates.purchase_rate_incl_tax }], supId);
      }

      let syncedBranchesCount = 0;
      if (shouldSyncSuppliers && updated[0]) {
        syncedBranchesCount = await syncProductSuppliersAcrossFamilyBranches(sql, targetCompId, updated[0]);
      }

      if (updated[0]) {
        await checkAndEmitStockAlerts(sql, { productIds: [updated[0].id], companyId: targetCompId, actorUser: user });
      }
      return res.status(200).json({
        success: true,
        product: updated[0],
        synced_branches_count: syncedBranchesCount,
        message: syncedBranchesCount > 0
          ? `Product updated & suppliers synced across ${syncedBranchesCount} matching branch product(s)!`
          : "Product updated successfully"
      });
    }

    else if (action === "product-sync-suppliers") {
      const targetProdId = safeInt(req.query.product_id || req.body?.product_id);
      const reqCompId = safeInt(req.query.company_id || req.body?.company_id || user.company_id) || 1;
      let totalSynced = 0;

      if (targetProdId) {
        const pRows = await sql`SELECT * FROM products WHERE id = ${targetProdId} AND is_active = true`;
        if (pRows.length === 0) return res.status(404).json({ error: "Product not found" });
        totalSynced = await syncProductSuppliersAcrossFamilyBranches(sql, pRows[0].company_id, pRows[0], { force: true });
      } else {
        const familyIds = await resolveFamilyCompIds(sql, reqCompId);
        const srcProducts = await sql`
          SELECT p.*
          FROM products p
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = true
            AND p.company_id = ANY(${familyIds})
            AND COALESCE(p.sync_suppliers_across_branches, true) = true
            AND (p.supplier_id IS NOT NULL OR EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.product_id = p.id))
          ORDER BY CASE WHEN c.parent_company_id IS NULL THEN 0 ELSE 1 END ASC, p.id ASC
        `;
        for (const sp of srcProducts) {
          totalSynced += await syncProductSuppliersAcrossFamilyBranches(sql, sp.company_id, sp);
        }
      }

      return res.status(200).json({
        success: true,
        synced_count: totalSynced,
        message: totalSynced > 0
          ? `Synced product suppliers across ${totalSynced} matching branch item(s)!`
          : "All matching branch products are already synced."
      });
    }

    else if (action === "product-delete") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "inventory", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, or Inventory Manager can delete products." });
      }
      const pId = safeInt(req.query.id || req.body?.id);
      if (!pId) return res.status(400).json({ error: "Product ID required" });

      const prodRows = await sql`SELECT id, company_id FROM products WHERE id = ${pId}`;
      if (prodRows.length === 0) return res.status(404).json({ error: "Product not found" });
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, prodRows[0].company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot delete product from another company." });
      }

      // Soft-delete only: keep this product's SKU intact and NEVER shift other products' printed SKUs!
      await sql`UPDATE products SET is_active = false WHERE id = ${pId}`;

      await safeEmitNotification(sql, {
        companyId: prodRows[0].company_id || null,
        roles: ["storeadmin", "inventory"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "inventory",
        category: "product_deleted",
        icon: "🗑️",
        title: `Product Archived (#${pId})`,
        message: `Inventory item #${pId} was archived by @${user.username}. Barcode SKU preserved.`,
        targetRoute: "inv_inventory",
        referenceType: "products",
        referenceId: pId
      });

      return res.status(200).json({
        success: true,
        message: "Product deleted cleanly. Existing SKU codes were preserved so printed barcodes remain unaffected."
      });
    }

    else if (action === "deleted-products-list") {
      const pg = parsePaginationParams(req, 10);
      const st = parseProductSearchTerms(req);
      const filterCompId = isAll ? null : safeInt(compQuery);
      const useAll = !filterCompId;
      const hasSkuNum = st.skuNum !== null;
      const skuNumVal = hasSkuNum ? st.skuNum : -1;
      const wordNumRe = st.exactWordNumRegex || "^$";

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int AS total
          FROM products p
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = false
            AND (${useAll} OR p.company_id = ${filterCompId})
            AND (
              ${!st.hasSearch}
              OR (
                ${hasSkuNum} AND COALESCE(p.sku, '') ~* ${st.skuRegexMatch}
                AND CAST(SUBSTRING(UPPER(TRIM(p.sku)) FROM ${st.skuRegexExtract}) AS BIGINT) = ${skuNumVal}
              )
              OR (${!st.isShortNumeric} AND (
                COALESCE(p.name, '') ILIKE ${st.searchPat}
                OR COALESCE(p.brand, '') ILIKE ${st.searchPat}
                OR COALESCE(p.model, '') ILIKE ${st.searchPat}
                OR COALESCE(p.serial_no, '') ILIKE ${st.searchPat}
                OR COALESCE(c.name, '') ILIKE ${st.searchPat}
                OR (${!st.hasDigits} AND COALESCE(p.sku, '') ILIKE ${st.searchPat})
              ))
              OR (${st.isShortNumeric} AND (
                (${st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ILIKE ${st.searchPat} OR COALESCE(p.model, '') ILIKE ${st.searchPat}))
                OR (${!st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ~* ${wordNumRe} OR COALESCE(p.model, '') ~* ${wordNumRe}))
              ))
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT p.id, p.company_id, p.sku, p.name, p.brand, p.model, p.serial_no, p.hsn_sac,
               p.current_stock, p.selling_rate, p.mrp, p.created_at, p.modified_by, p.modified_by_name,
               COALESCE(p.modified_at, p.created_at) as modified_at, c.name AS company_name
        FROM products p
        LEFT JOIN companies c ON p.company_id = c.id
        WHERE p.is_active = false
          AND (${useAll} OR p.company_id = ${filterCompId})
          AND (
            ${!st.hasSearch}
            OR (
              ${hasSkuNum} AND COALESCE(p.sku, '') ~* ${st.skuRegexMatch}
              AND CAST(SUBSTRING(UPPER(TRIM(p.sku)) FROM ${st.skuRegexExtract}) AS BIGINT) = ${skuNumVal}
            )
            OR (${!st.isShortNumeric} AND (
              COALESCE(p.name, '') ILIKE ${st.searchPat}
              OR COALESCE(p.brand, '') ILIKE ${st.searchPat}
              OR COALESCE(p.model, '') ILIKE ${st.searchPat}
              OR COALESCE(p.serial_no, '') ILIKE ${st.searchPat}
              OR COALESCE(c.name, '') ILIKE ${st.searchPat}
              OR (${!st.hasDigits} AND COALESCE(p.sku, '') ILIKE ${st.searchPat})
            ))
            OR (${st.isShortNumeric} AND (
              (${st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ILIKE ${st.searchPat} OR COALESCE(p.model, '') ILIKE ${st.searchPat}))
              OR (${!st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ~* ${wordNumRe} OR COALESCE(p.model, '') ~* ${wordNumRe}))
            ))
          )
        ORDER BY p.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      for (const r of (rows || [])) {
        r.original_sku = unwrapDeletedSkuPrefix(r.sku) || r.sku;
      }

      return res.status(200).json({
        success: true,
        products: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "product-recover" || action === "product-restore") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "inventory", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, or Inventory Manager can restore deleted products." });
      }
      const pId = safeInt(req.query.id || req.body?.id);
      if (!pId) return res.status(400).json({ error: "Product ID required" });

      const prodRows = await sql`SELECT id, company_id, name, sku, is_active FROM products WHERE id = ${pId}`;
      if (prodRows.length === 0) return res.status(404).json({ error: "Product not found" });

      const prod = prodRows[0];
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, prod.company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot restore product from another company." });
      }
      const compId = prod.company_id || 1;
      const restoredSku = unwrapDeletedSkuPrefix(prod.sku);

      await sql`
        UPDATE products
        SET is_active = true, sku = ${restoredSku || prod.sku}
        WHERE id = ${pId}
      `;

      const { fixedCount } = await repairDuplicateCompanySkus(sql, compId);

      const finalRow = await sql`SELECT id, company_id, name, sku FROM products WHERE id = ${pId}`;
      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "inventory"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "low",
        module: "inventory",
        category: "product_recovered",
        icon: "♻️",
        title: `Product Recovered: ${prod.name} (${finalRow[0]?.sku || restoredSku || prod.sku})`,
        message: `Restored to active inventory by @${user.username}.`,
        targetRoute: "inv_inventory",
        referenceType: "products",
        referenceId: pId
      });
      return res.status(200).json({
        success: true,
        product: finalRow[0] || prod,
        repaired_duplicates: fixedCount,
        message: fixedCount > 0
          ? `Product '${prod.name}' recovered with ${finalRow[0]?.sku || restoredSku} and ${fixedCount} shifted SKU(s) restored cleanly!`
          : `Product '${prod.name}' recovered successfully with SKU ${finalRow[0]?.sku || restoredSku}!`
      });
    }

    else if (action === "realign-skus" || action === "resequence-skus" || action === "repair-duplicate-skus") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "inventory", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied." });
      }
      const reqComp = safeInt(req.query.company_id || req.body?.company_id);
      if (!isSuperAdmin && !reqComp) {
        // Scope non-superadmins strictly to their own company
      }
      const compId = isSuperAdmin ? reqComp : safeInt(user.company_id, 1);
      let totalFixed = 0;
      if (compId) {
        const resFix = await repairDuplicateCompanySkus(sql, compId);
        totalFixed += resFix.fixedCount || 0;
      } else {
        const distinctComps = await sql`SELECT DISTINCT company_id FROM products WHERE is_active = true AND company_id IS NOT NULL`;
        for (const dc of distinctComps) {
          const resFix = await repairDuplicateCompanySkus(sql, dc.company_id);
          totalFixed += resFix.fixedCount || 0;
        }
      }
      return res.status(200).json({
        success: true,
        fixed_count: totalFixed,
        message: totalFixed > 0
          ? `Resolved ${totalFixed} duplicate or shifted SKU code(s) while preserving existing printed barcodes!`
          : "All active SKU codes are already unique — existing printed barcodes preserved!"
      });
    }

    else if (action === "deduplicate-products-preview") {
      const isSuperRole = user.role === "superadmin" || user.username === "superadmin";
      if (!isSuperRole) return res.status(403).json({ error: "Superadmin access required" });

      const compQuery = req.query.company_id;
      const filterCompId = (compQuery && compQuery !== "all") ? safeInt(compQuery) : null;
      const useAll = !filterCompId;

      const dupRows = await sql`
        WITH normalized_products AS (
          SELECT p.id, p.company_id, p.sku, p.name, p.brand, p.model, p.serial_no,
                 p.purchase_rate, p.selling_rate, p.mrp, p.current_stock, p.gst_rate, p.rack_no,
                 p.supplier_id, p.created_at, p.modified_at,
                 c.name AS company_name,
                 v.legal_name AS supplier_name,
                 REGEXP_REPLACE(LOWER(TRIM(COALESCE(p.name, ''))), '[[:space:]]+', ' ', 'g') AS norm_name,
                 REGEXP_REPLACE(LOWER(TRIM(COALESCE(p.brand, ''))), '[[:space:]]+', ' ', 'g') AS norm_brand,
                 REGEXP_REPLACE(LOWER(TRIM(COALESCE(p.model, ''))), '[[:space:]]+', ' ', 'g') AS norm_model
          FROM products p
          LEFT JOIN companies c ON p.company_id = c.id
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          WHERE p.is_active = true
            AND (${useAll} OR p.company_id = ${filterCompId})
        ),
        dup_keys AS (
          SELECT company_id, norm_name, norm_brand, norm_model
          FROM normalized_products
          WHERE norm_name != ''
          GROUP BY company_id, norm_name, norm_brand, norm_model
          HAVING COUNT(*) > 1
        )
        SELECT np.*
        FROM normalized_products np
        JOIN dup_keys dk
          ON np.company_id = dk.company_id
         AND np.norm_name = dk.norm_name
         AND np.norm_brand = dk.norm_brand
         AND np.norm_model = dk.norm_model
        ORDER BY np.company_id ASC, np.norm_name ASC, np.id ASC
      `;

      const dupIds = dupRows.map(r => safeInt(r.id)).filter(Boolean);
      const refMap = new Map();
      if (dupIds.length > 0) {
        const refQueries = await Promise.all([
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM sale_items WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM purchase_items WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM inventory_transactions WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM purchase_order_items WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM inter_branch_transfers WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM sales_returns WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM service_jobs WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => []),
          sql`SELECT product_id, COUNT(*)::int AS cnt FROM service_parts WHERE product_id = ANY(${dupIds}) GROUP BY product_id`.catch(() => [])
        ]);
        for (const rows of refQueries) {
          for (const rr of (rows || [])) {
            const pid = safeInt(rr.product_id);
            if (pid) refMap.set(pid, (refMap.get(pid) || 0) + (rr.cnt || 0));
          }
        }
      }

      const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      const groupsMap = new Map();
      for (const r of dupRows) {
        const key = `${r.company_id}::${r.norm_name}::${r.norm_brand}::${r.norm_model}`;
        if (!groupsMap.has(key)) groupsMap.set(key, []);
        const createdIso = r.created_at ? new Date(new Date(r.created_at).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10) : '';
        groupsMap.get(key).push({
          ...r,
          ref_count: refMap.get(safeInt(r.id)) || 0,
          created_ist_date: createdIso,
          sku_num: parseSkuNumber(r.sku) ?? Number.MAX_SAFE_INTEGER
        });
      }

      const groups = [];
      let todayPairsCount = 0;
      let totalPairsCount = 0;
      for (const items of groupsMap.values()) {
        items.sort((a, b) => {
          if (b.ref_count !== a.ref_count) return b.ref_count - a.ref_count;
          const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
          const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
          if (aTime !== bTime) return aTime - bTime;
          if (a.sku_num !== b.sku_num) return a.sku_num - b.sku_num;
          return a.id - b.id;
        });
        const canonical = items[0];
        const duplicates = items.slice(1).map(d => {
          const isCreatedToday = d.created_ist_date === todayIst && canonical.created_ist_date !== todayIst
            ? true
            : (d.created_ist_date === todayIst && d.id > canonical.id && d.ref_count === 0);
          if (isCreatedToday) todayPairsCount++;
          totalPairsCount++;
          return {
            ...d,
            is_today_duplicate: isCreatedToday
          };
        });
        groups.push({
          company_id: canonical.company_id,
          company_name: canonical.company_name || `Company #${canonical.company_id}`,
          name: canonical.name,
          brand: canonical.brand || '',
          model: canonical.model || '',
          canonical,
          duplicates
        });
      }

      return res.status(200).json({
        success: true,
        today_ist: todayIst,
        groups,
        group_count: groups.length,
        today_pairs_count: todayPairsCount,
        total_pairs_count: totalPairsCount
      });
    }

    else if (action === "deduplicate-products-apply") {
      const isSuperRole = user.role === "superadmin" || user.username === "superadmin";
      if (!isSuperRole) return res.status(403).json({ error: "Superadmin access required" });

      const { pairs, apply_latest_pricing } = req.body || {};
      if (!Array.isArray(pairs) || pairs.length === 0) {
        return res.status(400).json({ error: "At least one duplicate pair is required" });
      }

      const duplicateIdsSet = new Set();
      const validPairs = [];
      for (const pair of pairs) {
        const cid = safeInt(pair?.canonical_id);
        const did = safeInt(pair?.duplicate_id);
        if (cid && did && cid !== did && !duplicateIdsSet.has(did)) {
          duplicateIdsSet.add(did);
          validPairs.push({ canonical_id: cid, duplicate_id: did });
        }
      }
      if (validPairs.some(p => duplicateIdsSet.has(p.canonical_id))) {
        return res.status(400).json({ error: "Invalid merge plan: a canonical product ID cannot also be marked for removal" });
      }
      if (validPairs.length === 0) {
        return res.status(400).json({ error: "No valid duplicate pairs provided" });
      }

      let removedCount = 0;
      for (const pair of validPairs) {
        const rowPair = await sql`
          SELECT id, company_id, name, mrp, selling_rate, purchase_rate, purchase_rate_incl_tax,
                 gst_rate, selling_percentage, rack_no, serial_no
          FROM products
          WHERE id = ANY(${[pair.canonical_id, pair.duplicate_id]}) AND is_active = true
        `;
        const canRow = rowPair.find(r => safeInt(r.id) === pair.canonical_id);
        const dupRow = rowPair.find(r => safeInt(r.id) === pair.duplicate_id);
        if (!canRow || !dupRow || safeInt(canRow.company_id) !== safeInt(dupRow.company_id)) continue;

        if (apply_latest_pricing) {
          const safeDupSerial = resolveSafeSerialForUpdate(dupRow.serial_no, canRow.serial_no);
          await sql`
            UPDATE products SET
              mrp = COALESCE(${parseFloat(dupRow.mrp) > 0 ? parseFloat(dupRow.mrp) : null}, mrp),
              selling_rate = COALESCE(${parseFloat(dupRow.selling_rate) > 0 ? parseFloat(dupRow.selling_rate) : null}, selling_rate),
              purchase_rate = COALESCE(${parseFloat(dupRow.purchase_rate) > 0 ? parseFloat(dupRow.purchase_rate) : null}, purchase_rate),
              purchase_rate_incl_tax = COALESCE(${parseFloat(dupRow.purchase_rate_incl_tax) > 0 ? parseFloat(dupRow.purchase_rate_incl_tax) : null}, purchase_rate_incl_tax),
              gst_rate = COALESCE(${dupRow.gst_rate !== null && dupRow.gst_rate !== undefined ? parseFloat(dupRow.gst_rate) : null}, gst_rate),
              selling_percentage = COALESCE(${dupRow.selling_percentage !== null && dupRow.selling_percentage !== undefined ? parseFloat(dupRow.selling_percentage) : null}, selling_percentage),
              rack_no = COALESCE(${dupRow.rack_no || null}, rack_no),
              serial_no = COALESCE(${safeDupSerial}, serial_no)
            WHERE id = ${canRow.id}
          `;
        }

        await sql`
          INSERT INTO product_suppliers (
            company_id, product_id, supplier_id, is_primary, supplier_part_no,
            purchase_rate, purchase_rate_incl_tax, min_order_qty, lead_time_days, last_purchase_date, notes, updated_at
          )
          SELECT company_id, ${canRow.id}, supplier_id, false, supplier_part_no,
                 purchase_rate, purchase_rate_incl_tax, min_order_qty, lead_time_days, last_purchase_date, notes, NOW()
          FROM product_suppliers
          WHERE product_id = ${dupRow.id}
          ON CONFLICT (product_id, supplier_id) DO NOTHING
        `.catch(() => {});

        await Promise.all([
          sql`UPDATE sale_items SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE purchase_items SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE purchase_order_items SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE inter_branch_transfers SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE inventory_transactions SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE sales_returns SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE service_jobs SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {}),
          sql`UPDATE service_parts SET product_id = ${canRow.id} WHERE product_id = ${dupRow.id}`.catch(() => {})
        ]);

        await sql`DELETE FROM product_suppliers WHERE product_id = ${dupRow.id}`.catch(() => {});
        const delRes = await sql`DELETE FROM products WHERE id = ${dupRow.id} RETURNING id`;
        if (delRes.length > 0) removedCount++;
      }

      if (removedCount > 0) {
        await safeEmitNotification(sql, {
          companyId: null,
          roles: ["storeadmin", "inventory"],
          includeSuperadmins: true,
          excludeActor: true,
          actorUser: user,
          priority: "medium",
          module: "inventory",
          category: "product_updated",
          icon: "🧹",
          title: `Cleaned ${removedCount} Duplicate Product(s)`,
          message: `@${user.username} merged & removed ${removedCount} duplicate inventory item(s). Original SKUs preserved.`,
          targetRoute: "inv_inventory"
        });
      }

      return res.status(200).json({
        success: true,
        removedCount,
        message: `Cleaned ${removedCount} duplicate product(s) cleanly and preserved original SKUs!`
      });
    }

    else if (action === "product-create" || action === "add-product") {
      const {
        company_id, sku, name, brand, model, hsn_sac, unit_of_measure, gst_rate,
        purchase_rate, purchase_rate_incl_tax, transport_expenses, selling_percentage,
        selling_rate, mrp, current_stock, min_stock, rack_no, weight, serial_no, supplier_id,
        serial_tracking, warranty_duration, suppliers, sync_suppliers_across_branches
      } = req.body;

      const compId = safeInt(company_id) || safeInt(user.company_id) || 1;
      if (!compId || !name) return res.status(400).json({ error: "Company and Product Name required" });

      if (hsn_sac) {
        const hsnCheck = await trackAndValidateHsn(sql, hsn_sac, gst_rate, null, { allowNewRate: Boolean(req.body.allow_new_hsn_rate) });
        if (!hsnCheck.valid) {
          return res.status(200).json({
            success: false,
            hsn_rate_confirmation_required: true,
            hsn_code: hsnCheck.hsnCode,
            existing_rates: hsnCheck.masterGstRates,
            existing_rates_str: hsnCheck.existingRatesStr,
            new_rate: hsnCheck.providedGstRate,
            error: hsnCheck.error,
            message: `HSN Code '${hsnCheck.hsnCode}' is currently registered in HSN Master with ${hsnCheck.existingRatesStr} GST. Do you want to add ${hsnCheck.providedGstRate}% as an additional valid rate for this HSN code while keeping ${hsnCheck.existingRatesStr}?`
          });
        }
      }

      let suppliersArr = suppliers;
      if (typeof suppliersArr === 'string') {
        try { suppliersArr = JSON.parse(suppliersArr); } catch(e){}
      }
      let supId = safeInt(supplier_id);
      if (!supId && Array.isArray(suppliersArr) && suppliersArr.length > 0) {
        const primaryItem = suppliersArr.find(s => Boolean(s.is_primary)) || suppliersArr[0];
        supId = safeInt(primaryItem?.supplier_id);
      }

      let finalSku = (sku && sku.toString().trim() !== "" && sku.toString().trim().toLowerCase() !== "auto") ? sku.toString().trim() : null;
      if (finalSku) {
        const dupSku = await sql`
          SELECT id, name FROM products
          WHERE company_id = ${compId} AND is_active = true AND LOWER(TRIM(sku)) = LOWER(TRIM(${finalSku}))
          LIMIT 1
        `;
        if (dupSku.length > 0) {
          return res.status(400).json({ error: `SKU '${finalSku}' is already assigned to active product '${dupSku[0].name}'. Please use a unique SKU or leave blank for auto-generation.` });
        }
      } else {
        const maxNum = await getNextSkuNumber(sql, compId);
        finalSku = `SKU-${String(maxNum + 1).padStart(3, '0')}`;
      }

      const rates = calculateRates(
        purchase_rate, purchase_rate_incl_tax, transport_expenses, gst_rate,
        selling_percentage, selling_rate, mrp
      );

      const shouldSyncSuppliers = sync_suppliers_across_branches === undefined || sync_suppliers_across_branches === null
        ? true
        : !(sync_suppliers_across_branches === false || sync_suppliers_across_branches === "false");

      const newProd = await sql`
        INSERT INTO products (
          company_id, sku, name, brand, model, hsn_sac, unit_of_measure, gst_rate,
          purchase_rate, purchase_rate_incl_tax, transport_expenses, selling_percentage,
          selling_rate, mrp, current_stock, min_stock, rack_no, weight, serial_no, supplier_id,
          serial_tracking, warranty_duration, sync_suppliers_across_branches
        ) VALUES (
          ${compId}, ${finalSku}, ${name}, ${brand || null}, ${model || null}, ${hsn_sac || null},
          ${unit_of_measure || 'NOS'}, ${gst_rate !== undefined && gst_rate !== null && String(gst_rate).trim() !== '' ? parseSpreadsheetGstRate(gst_rate, 0) : 0},
          ${rates.purchase_rate}, ${rates.purchase_rate_incl_tax}, ${rates.transport_expenses}, ${rates.selling_percentage},
          ${rates.selling_rate}, ${rates.mrp}, ${current_stock ? parseInt(current_stock, 10) : 0},
          ${min_stock ? parseInt(min_stock, 10) : 5}, ${rack_no || null}, ${weight ? parseFloat(weight) : 0}, ${serial_no ? serial_no.toString().trim() : null}, ${supId},
          ${serial_tracking || false}, ${warranty_duration || null}, ${shouldSyncSuppliers}
        )
        RETURNING *
      `;

      const createdProdId = newProd[0].id;
      if (Array.isArray(suppliersArr) && suppliersArr.length > 0) {
        await syncProductSuppliers(sql, compId, createdProdId, suppliersArr, supId);
      } else if (supId) {
        await syncProductSuppliers(sql, compId, createdProdId, [{ supplier_id: supId, is_primary: true, purchase_rate: rates.purchase_rate, purchase_rate_incl_tax: rates.purchase_rate_incl_tax }], supId);
      }

      let syncedBranchesCount = 0;
      if (shouldSyncSuppliers && newProd[0]) {
        syncedBranchesCount = await syncProductSuppliersAcrossFamilyBranches(sql, compId, newProd[0]);
      }

      if (createdProdId) {
        await checkAndEmitStockAlerts(sql, { productIds: [createdProdId], companyId: compId, actorUser: user });
        await safeEmitNotification(sql, {
          companyId: compId,
          roles: ["storeadmin", "inventory"],
          includeSuperadmins: false,
          excludeActor: true,
          actorUser: user,
          priority: "low",
          module: "inventory",
          category: "product_created",
          icon: "📦",
          title: `New Product Added: ${name} (${finalSku})`,
          message: `Initial stock: ${parseInt(current_stock || 0, 10)} units • Rate: ₹${parseFloat(rates.selling_rate || 0).toLocaleString("en-IN")}.`,
          targetRoute: "inv_inventory",
          referenceType: "products",
          referenceId: createdProdId
        });
      }

      return res.status(200).json({
        success: true,
        product: newProd[0],
        synced_branches_count: syncedBranchesCount,
        message: syncedBranchesCount > 0
          ? `Product created & suppliers synced across ${syncedBranchesCount} matching branch product(s)!`
          : "Product created successfully"
      });
    }

    else if (action === "bulk-create") {
      const { company_id, products, allow_new_hsn_rates, validate_hsn_only, skip_hsn_precheck, skip_sku_repair } = req.body;
      const compId = safeInt(company_id) || safeInt(user.company_id) || 1;
      if (!Array.isArray(products) || products.length === 0) {
        return res.status(400).json({ error: "Array of products required for bulk create" });
      }

      await ensureHsnConstraints(sql);

      if (!allow_new_hsn_rates && !skip_hsn_precheck) {
        const mismatchList = await collectHsnMismatchesForItems(sql, products);
        if (mismatchList.length > 0) {
          const first = mismatchList[0];
          return res.status(200).json({
            success: false,
            hsn_rate_confirmation_required: true,
            mismatches: mismatchList,
            message: `HSN Code '${first.hsn_code}' already exists in HSN Master with ${first.existing_rates_str} GST, but your upload specifies ${first.new_rate}% for ${first.count} product(s) (e.g. ${first.sample_products.join(', ')}). Do you want to add ${first.new_rate}% to HSN Master while keeping the existing ${first.existing_rates_str}?`
          });
        }
      }

      if (validate_hsn_only) {
        return res.status(200).json({
          success: true,
          hsn_valid: true,
          checked_count: products.length
        });
      }

      const compList = await sql`SELECT id, LOWER(name) as lower_name FROM companies WHERE is_active = true`;
      const compMap = new Map();
      compList.forEach(c => { compMap.set((c.lower_name || "").replace(/\s+/g, ' ').trim(), c.id); });

      let createdCount = 0;
      let updatedCount = 0;
      const createdNames = [];
      const warnings = [];
      const touchedCompIds = new Set();
      const supLookupCache = new Map();

      async function getCachedCompanySupplierId(cid, nameStr) {
        const key = `${cid}::${String(nameStr || "").trim().toLowerCase()}`;
        if (supLookupCache.has(key)) return supLookupCache.get(key);
        const id = await findOrCreateCompanySupplier(sql, cid, nameStr);
        if (id) supLookupCache.set(key, id);
        return id;
      }

      for (const p of products) {
        if (!p.name) continue;
        let pCompId = compId;
        const rawCompName = (p.company || p.company_name || "").toString().replace(/\s+/g, ' ').trim().toLowerCase();
        if (rawCompName && compMap.has(rawCompName)) {
          pCompId = compMap.get(rawCompName);
        }
        touchedCompIds.add(pCompId);

        let supId = safeInt(p.supplier_id);
        const supName = (p.supplier_name || p.supplier || p.dealer || "").toString().trim();
        let supList = [];

        if (Array.isArray(p.suppliers) && p.suppliers.length > 0) {
          supList = p.suppliers;
        } else if (supName && (supName.includes(";") || supName.includes(","))) {
          const names = supName.split(/[;,]+/).map(s => s.trim()).filter(Boolean);
          for (let i = 0; i < names.length; i++) {
            const n = names[i];
            const matchedId = await getCachedCompanySupplierId(pCompId, n);
            if (matchedId) {
              supList.push({
                supplier_id: matchedId,
                supplier_name: n,
                is_primary: (i === 0),
                purchase_rate: p.purchase_rate || 0,
                purchase_rate_incl_tax: p.purchase_rate_incl_tax || 0
              });
            }
          }
        }

        if (supList.length > 0) {
          p.suppliers = supList;
          supId = supList.find(s => s.is_primary)?.supplier_id || supList[0].supplier_id;
        } else if (!supId && supName) {
          supId = await getCachedCompanySupplierId(pCompId, supName);
        }
        p.supplier_id = supId;

        const resObj = await upsertProduct(sql, pCompId, p, { mode: 'inventory_upload', allowNewRate: Boolean(allow_new_hsn_rates) });
        if (resObj) {
          if (resObj.isCreated) {
            createdCount++;
            createdNames.push(resObj.product?.name || p.name);
          }
          if (resObj.isUpdated) updatedCount++;
          if (resObj.warning) warnings.push(`[${p.name}] ${resObj.warning}`);
        }
      }

      if (!skip_sku_repair) {
        for (const cid of touchedCompIds) {
          await repairDuplicateCompanySkus(sql, cid);
        }
      }

      let msg = `Bulk inventory import completed! ${createdCount} new product(s) created, ${updatedCount} existing product(s) updated.`;
      if (createdNames.length > 0) {
        const previewCreated = createdNames.slice(0, 5).join(', ');
        msg += ` New item(s): ${previewCreated}${createdNames.length > 5 ? ` (+${createdNames.length - 5} more)` : ''}.`;
      }
      if (warnings.length > 0) {
        msg += ` (${warnings.length} GST rate mismatch warning(s) flagged).`;
      }

      return res.status(200).json({
        success: true,
        createdCount,
        updatedCount,
        created_names: createdNames,
        count: createdCount + updatedCount,
        warnings,
        message: msg
      });
    }

    // ═══════════════ INTER-BRANCH TRANSFERS ═══════════════
    else if (action === "inter-branch-list") {
      const statusFilter = req.query.status || "all";
      const requestedCompId = safeInt(req.query.company_id);
      const userRole = (user.role || "").toLowerCase();
      const isSuperAdmin = (userRole === "superadmin");

      let targetCompanyIds = [];

      if (isSuperAdmin) {
        if (requestedCompId && !isAll) {
          targetCompanyIds = [requestedCompId];
          const childBranches = await sql`SELECT id FROM companies WHERE parent_company_id = ${requestedCompId}`;
          childBranches.forEach(b => { if (!targetCompanyIds.includes(b.id)) targetCompanyIds.push(b.id); });
        }
      } else {
        const userCompId = safeInt(user.company_id) || 1;
        const compRows = await sql`SELECT id, parent_company_id, gstin FROM companies WHERE id = ${userCompId}`;
        const uComp = compRows[0];
        const rootId = uComp?.parent_company_id ? parseInt(uComp.parent_company_id) : (uComp ? parseInt(uComp.id) : userCompId);
        const gstinVal = uComp?.gstin ? uComp.gstin.trim() : null;

        let familyRows;
        if (gstinVal) {
          familyRows = await sql`
            SELECT id FROM companies 
            WHERE id = ${rootId} 
               OR parent_company_id = ${rootId}
               OR (gstin IS NOT NULL AND gstin != '' AND LOWER(TRIM(gstin)) = LOWER(TRIM(${gstinVal})))
          `;
        } else {
          familyRows = await sql`
            SELECT id FROM companies 
            WHERE id = ${rootId} 
               OR parent_company_id = ${rootId}
          `;
        }
        const allFamilyIds = familyRows.map(r => r.id);
        if (!allFamilyIds.includes(userCompId)) allFamilyIds.push(userCompId);

        if (requestedCompId && allFamilyIds.includes(requestedCompId)) {
          targetCompanyIds = [requestedCompId];
        } else {
          targetCompanyIds = allFamilyIds;
        }
      }

      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const sortKey = String(req.query.sort_key || 'dispatched_at').trim();
      const sortDir = String(req.query.sort_dir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
      const hasTargetIds = targetCompanyIds.length > 0;
      const hasStatus = statusFilter !== "all";

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM inter_branch_transfers t
          LEFT JOIN companies fc ON t.from_company_id = fc.id
          LEFT JOIN companies tc ON t.to_company_id = tc.id
          WHERE (${!hasStatus} OR t.status = ${statusFilter})
            AND (${!hasTargetIds} OR t.from_company_id = ANY(${targetCompanyIds}) OR t.to_company_id = ANY(${targetCompanyIds}))
            AND (
              ${searchPat === null}
              OR COALESCE(t.transfer_number, '') ILIKE ${searchPat}
              OR ('TRF-' || LPAD(t.id::text, 4, '0')) ILIKE ${searchPat}
              OR COALESCE(fc.name, '') ILIKE ${searchPat}
              OR COALESCE(tc.name, '') ILIKE ${searchPat}
              OR COALESCE(t.product_name, '') ILIKE ${searchPat}
              OR COALESCE(t.brand, '') ILIKE ${searchPat}
              OR COALESCE(t.model, '') ILIKE ${searchPat}
              OR COALESCE(t.vehicle_details, '') ILIKE ${searchPat}
              OR COALESCE(t.driver_info, '') ILIKE ${searchPat}
              OR COALESCE(t.status, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT t.id, t.transfer_number, t.from_company_id, t.to_company_id, t.product_id,
               t.product_name, t.brand, t.model, t.hsn_sac, t.quantity,
               t.dispatch_date_time, t.transport_charges, t.vehicle_details, t.driver_info,
               t.dispatch_notes, t.dispatched_by_user_id, t.received_date_time,
               t.receiving_vehicle_details, t.receiving_notes, t.received_by_user_id,
               t.status, t.created_at,
               COALESCE(t.modified_by, t.received_by_user_id, t.dispatched_by_user_id) as modified_by,
               COALESCE(NULLIF(CASE WHEN t.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(t.modified_by_name) END, ''), u_mod.username) as modified_by_name,
               COALESCE(t.modified_at, t.created_at) as modified_at,
               t.transfer_number as transfer_code,
               t.vehicle_details as vehicle_no,
               t.driver_info as driver_name,
               (t.receipt_attachment_url IS NOT NULL AND octet_length(t.receipt_attachment_url) > 10) as has_receipt_image,
               t.dispatch_date_time as dispatched_at,
               t.received_date_time as received_at,
               fc.name as from_company_name,
               fc.gstin as from_company_gstin,
               fc.phone as from_company_phone,
               fc.address as from_company_address,
               fc.hsn_code as from_company_hsn,
               tc.name as to_company_name,
               tc.gstin as to_company_gstin,
               tc.phone as to_company_phone,
               tc.address as to_company_address,
               COALESCE(NULLIF(p.hsn_sac, ''), NULLIF(fc.hsn_code, ''), NULLIF(t.hsn_sac, ''), '') as hsn_code,
               COALESCE(p.gst_rate, 18) as gst_rate,
               COALESCE(p.selling_rate, p.purchase_rate, 0) as unit_price,
               p.current_stock as source_current_stock
        FROM inter_branch_transfers t
        LEFT JOIN companies fc ON t.from_company_id = fc.id
        LEFT JOIN companies tc ON t.to_company_id = tc.id
        LEFT JOIN products p ON t.product_id = p.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(t.modified_by, t.received_by_user_id, t.dispatched_by_user_id)
        WHERE (${!hasStatus} OR t.status = ${statusFilter})
          AND (${!hasTargetIds} OR t.from_company_id = ANY(${targetCompanyIds}) OR t.to_company_id = ANY(${targetCompanyIds}))
          AND (
            ${searchPat === null}
            OR COALESCE(t.transfer_number, '') ILIKE ${searchPat}
            OR ('TRF-' || LPAD(t.id::text, 4, '0')) ILIKE ${searchPat}
            OR COALESCE(fc.name, '') ILIKE ${searchPat}
            OR COALESCE(tc.name, '') ILIKE ${searchPat}
            OR COALESCE(t.product_name, '') ILIKE ${searchPat}
            OR COALESCE(t.brand, '') ILIKE ${searchPat}
            OR COALESCE(t.model, '') ILIKE ${searchPat}
            OR COALESCE(t.vehicle_details, '') ILIKE ${searchPat}
            OR COALESCE(t.driver_info, '') ILIKE ${searchPat}
            OR COALESCE(t.status, '') ILIKE ${searchPat}
          )
        ORDER BY
          CASE WHEN ${pg.isPaged && sortKey === 'transfer_code' && sortDir === 'asc'} THEN t.transfer_number END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'transfer_code' && sortDir === 'desc'} THEN t.transfer_number END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'from_company_name' && sortDir === 'asc'} THEN fc.name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'from_company_name' && sortDir === 'desc'} THEN fc.name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'to_company_name' && sortDir === 'asc'} THEN tc.name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'to_company_name' && sortDir === 'desc'} THEN tc.name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'product_name' && sortDir === 'asc'} THEN t.product_name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'product_name' && sortDir === 'desc'} THEN t.product_name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'quantity' && sortDir === 'asc'} THEN COALESCE(t.quantity, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'quantity' && sortDir === 'desc'} THEN COALESCE(t.quantity, 0) END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'status' && sortDir === 'asc'} THEN t.status END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'status' && sortDir === 'desc'} THEN t.status END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'dispatched_at' && sortDir === 'asc'} THEN t.dispatch_date_time END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'dispatched_at' && sortDir === 'desc'} THEN t.dispatch_date_time END DESC NULLS LAST,
          t.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        transfers: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "inter-branch-dispatch") {
      const {
        from_company_id, to_company_id, product_id, quantity,
        transport_charges, vehicle_no, vehicle_details, driver_name, driver_phone, driver_info, notes, dispatch_notes, dispatch_date_time
      } = body;

      const fCompId = safeInt(from_company_id);
      const tCompId = safeInt(to_company_id);
      const pId = safeInt(product_id);
      const qty = safeInt(quantity, 0);

      if (!fCompId || !tCompId || !pId || qty <= 0) {
        return res.status(400).json({ error: "Source Branch, Destination Branch, Product, and positive Quantity are required." });
      }
      if (fCompId === tCompId) {
        return res.status(400).json({ error: "Source and Destination branches must be different." });
      }

      // Check if both branches belong to the same company family (same parent group or GSTIN)
      const compRows = await sql`SELECT id, parent_company_id, gstin FROM companies WHERE id IN (${fCompId}, ${tCompId})`;
      if (compRows.length < 2) {
        return res.status(400).json({ error: "Invalid source or destination branch selected." });
      }
      const cFrom = compRows.find(c => c.id === fCompId);
      const cTo = compRows.find(c => c.id === tCompId);

      const rootFrom = cFrom.parent_company_id ? parseInt(cFrom.parent_company_id) : parseInt(cFrom.id);
      const rootTo = cTo.parent_company_id ? parseInt(cTo.parent_company_id) : parseInt(cTo.id);

      const isSameFamily = (
        rootFrom === rootTo ||
        (cFrom.parent_company_id && parseInt(cFrom.parent_company_id) === parseInt(cTo.id)) ||
        (cTo.parent_company_id && parseInt(cTo.parent_company_id) === parseInt(cFrom.id)) ||
        (cFrom.gstin && cTo.gstin && cFrom.gstin.trim().toLowerCase() === cTo.gstin.trim().toLowerCase())
      );

      if (!isSameFamily) {
        return res.status(400).json({ error: "Stock transfer is only allowed between branches of the same company (matching parent group or GSTIN)." });
      }

      // If not superadmin, verify that user belongs to this company family
      const userRole = (user.role || "").toLowerCase();
      if (userRole !== "superadmin") {
        const userCompId = safeInt(user.company_id) || 1;
        const uCompRows = await sql`SELECT id, parent_company_id, gstin FROM companies WHERE id = ${userCompId}`;
        const uComp = uCompRows[0];
        const rootUser = uComp?.parent_company_id ? parseInt(uComp.parent_company_id) : (uComp ? parseInt(uComp.id) : userCompId);
        const userInFamily = (
          userCompId === fCompId ||
          userCompId === tCompId ||
          rootUser === rootFrom ||
          rootUser === rootTo ||
          (uComp?.gstin && cFrom.gstin && uComp.gstin.trim().toLowerCase() === cFrom.gstin.trim().toLowerCase())
        );
        if (!userInFamily) {
          return res.status(403).json({ error: "Unauthorized. You can only dispatch stock between branches in your own company group." });
        }
      }

      const prodRows = await sql`SELECT * FROM products WHERE id = ${pId} AND company_id = ${fCompId}`;
      if (prodRows.length === 0) return res.status(404).json({ error: "Product not found at source branch." });

      const srcProd = prodRows[0];
      if (srcProd.current_stock < qty) {
        return res.status(400).json({ error: `Insufficient stock at source branch. Available: ${srcProd.current_stock}, Requested: ${qty}` });
      }

      // Deduct stock from source branch atomically with concurrency check
      await sql`UPDATE products SET current_stock = GREATEST(0, current_stock - ${qty}) WHERE id = ${pId} AND current_stock >= ${qty}`;

      // Generate transfer number TR-YYYY-XXXX
      const year = new Date().getFullYear();
      const countRes = await sql`SELECT COUNT(*)::int as count FROM inter_branch_transfers`;
      const seq = (countRes[0]?.count || 0) + 1;
      const transfer_number = `TR-${year}-${String(seq).padStart(4, '0')}`;

      const dispatchTime = dispatch_date_time ? new Date(dispatch_date_time) : new Date();

      const vehStr = vehicle_no || vehicle_details || null;
      const drvStr = driver_info || [driver_name, driver_phone].filter(Boolean).join(" | ") || null;
      const ntsStr = notes || dispatch_notes || null;

      const newTransfer = await sql`
        INSERT INTO inter_branch_transfers (
          transfer_number, from_company_id, to_company_id, product_id,
          product_name, brand, model, hsn_sac, quantity,
          dispatch_date_time, transport_charges, vehicle_details, driver_info, dispatch_notes, dispatched_by_user_id, status
        ) VALUES (
          ${transfer_number}, ${fCompId}, ${tCompId}, ${pId},
          ${srcProd.name}, ${srcProd.brand || null}, ${srcProd.model || null}, ${srcProd.hsn_sac || null}, ${qty},
          ${dispatchTime}, ${parseFloat(transport_charges || 0)}, ${vehStr}, ${drvStr}, ${ntsStr}, ${user.id || null}, 'in_transit'
        )
        RETURNING *
      `;

      await checkAndEmitStockAlerts(sql, { productIds: [pId], companyId: fCompId, actorUser: user });
      await safeEmitNotification(sql, {
        companyId: fCompId,
        extraCompanyIds: [tCompId],
        roles: ["storeadmin", "inventory"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "inventory",
        category: "inter_branch_dispatched",
        icon: "🚚",
        title: `Inter-Branch Transfer Dispatched #${transfer_number}`,
        message: `${qty}x ${srcProd.name} dispatched to branch #${tCompId}${vehStr ? ` (Vehicle: ${vehStr})` : ""}. Receive on arrival.`,
        targetRoute: "inv_branch_transfer",
        referenceType: "inter_branch_transfers",
        referenceId: newTransfer[0]?.id
      });

      return res.status(200).json({ success: true, transfer: newTransfer[0], message: `Stock of ${qty} units dispatched successfully. Transfer #${transfer_number}` });
    }

    else if (action === "inter-branch-receive") {
      const transferId = safeInt(req.query.id || req.query.transfer_id || body.id || body.transfer_id || req.body?.id || req.body?.transfer_id);
      if (!transferId) return res.status(400).json({ error: "Transfer ID required" });

      const tRows = await sql`SELECT * FROM inter_branch_transfers WHERE id = ${transferId}`;
      if (tRows.length === 0) return res.status(404).json({ error: "Transfer record not found" });

      const transfer = tRows[0];
      if (transfer.status !== 'in_transit') {
        return res.status(400).json({ error: `Transfer is already ${transfer.status}` });
      }

      const receivingVeh = req.body?.receiving_vehicle_no || req.body?.receiving_vehicle_details || body.receiving_vehicle_no || body.receiving_vehicle_details || null;
      const rawReceiptImg = req.body?.receipt_image || req.body?.receipt_attachment_url || body.receipt_image || body.receipt_attachment_url || null;
      const receiptCheck = validateAndNormalizeUpload(rawReceiptImg, {
        mode: "doc_or_image",
        allowEmpty: true,
        label: "Transfer receipt"
      });
      if (!receiptCheck.ok) return res.status(400).json({ error: receiptCheck.error });
      const receiptImg = receiptCheck.value;
      const recNotes = req.body?.receiving_notes || body.receiving_notes || null;
      const receiveTime = req.body?.received_date_time ? new Date(req.body.received_date_time) : new Date();

      // Find matching product in destination company (by name and model)
      let destProd = [];
      if (transfer.model) {
        destProd = await sql`
          SELECT * FROM products 
          WHERE company_id = ${transfer.to_company_id} 
            AND LOWER(name) = LOWER(${transfer.product_name})
            AND LOWER(model) = LOWER(${transfer.model})
            AND is_active = true
          LIMIT 1
        `;
      } else {
        destProd = await sql`
          SELECT * FROM products 
          WHERE company_id = ${transfer.to_company_id} 
            AND LOWER(name) = LOWER(${transfer.product_name})
            AND (model IS NULL OR model = '')
            AND is_active = true
          LIMIT 1
        `;
      }

      let destProdId = null;
      if (destProd.length > 0) {
        destProdId = destProd[0].id;
        // Increase stock at destination
        await sql`UPDATE products SET current_stock = current_stock + ${transfer.quantity} WHERE id = ${destProdId}`;
      } else {
        // Fetch full source product info
        const srcProdRows = await sql`SELECT * FROM products WHERE id = ${transfer.product_id}`;
        const srcProd = srcProdRows[0] || {};
        const maxNum = await getNextSkuNumber(sql, transfer.to_company_id);
        const newSku = `SKU-${String(maxNum + 1).padStart(3, '0')}`;

        // Only inherit source supplier_id if that supplier is shared or owned by destination branch
        let inheritedSupId = null;
        if (srcProd.supplier_id) {
          const sRows = await sql`
            SELECT id FROM suppliers
            WHERE id = ${srcProd.supplier_id}
              AND (COALESCE(share_across_branches, true) = true OR company_id = ${transfer.to_company_id} OR company_id IS NULL)
            LIMIT 1
          `;
          if (sRows.length > 0) inheritedSupId = sRows[0].id;
        }

        const insertedDest = await sql`
          INSERT INTO products (
            company_id, sku, name, brand, model, hsn_sac, unit_of_measure, gst_rate,
            purchase_rate, purchase_rate_incl_tax, transport_expenses, packaging_charges, selling_percentage,
            selling_rate, mrp, current_stock, min_stock, rack_no, weight, supplier_id,
            serial_tracking, warranty_duration, sync_suppliers_across_branches, is_active
          ) VALUES (
            ${transfer.to_company_id}, ${newSku}, ${transfer.product_name}, ${transfer.brand || srcProd.brand || null},
            ${transfer.model || srcProd.model || null}, ${transfer.hsn_sac || srcProd.hsn_sac || null},
            ${srcProd.unit_of_measure || 'NOS'}, ${srcProd.gst_rate || 0},
            ${srcProd.purchase_rate || 0}, ${srcProd.purchase_rate_incl_tax || 0}, ${srcProd.transport_expenses || 0}, ${srcProd.packaging_charges || 0},
            ${srcProd.selling_percentage || 0}, ${srcProd.selling_rate || 0}, ${srcProd.mrp || null},
            ${transfer.quantity}, ${srcProd.min_stock || 5}, ${srcProd.rack_no || null}, ${srcProd.weight || 0}, ${inheritedSupId},
            ${srcProd.serial_tracking || false}, ${srcProd.warranty_duration || null}, ${srcProd.sync_suppliers_across_branches !== false}, true
          )
          RETURNING id
        `;
        destProdId = insertedDest[0]?.id || null;
      }

      if (transfer.product_id && destProdId) {
        await syncTransferredProductSuppliers(sql, transfer.product_id, transfer.to_company_id, destProdId);
      }

      // Update transfer record
      const updatedT = await sql`
        UPDATE inter_branch_transfers SET
          status = 'received',
          received_date_time = ${receiveTime},
          receiving_vehicle_details = ${receivingVeh},
          receipt_attachment_url = ${receiptImg},
          receiving_notes = ${recNotes},
          received_by_user_id = ${user.id || null}
        WHERE id = ${transferId}
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: transfer.to_company_id,
        extraCompanyIds: [transfer.from_company_id],
        roles: ["storeadmin", "inventory"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "inventory",
        category: "inter_branch_received",
        icon: "✅",
        title: `Inter-Branch Stock Received #${transfer.transfer_number}`,
        message: `${transfer.quantity}x ${transfer.product_name} received into destination branch inventory.`,
        targetRoute: "inv_branch_transfer",
        referenceType: "inter_branch_transfers",
        referenceId: transferId
      });

      return res.status(200).json({ success: true, transfer: updatedT[0], message: "Stock received successfully into destination branch inventory!" });
    }

    else if (action === "inter-branch-cancel" || action === "inter-branch-delete") {
      const transferId = safeInt(req.query.id || req.query.transfer_id || body.id || body.transfer_id || req.body?.id || req.body?.transfer_id);
      if (!transferId) return res.status(400).json({ error: "Transfer ID required." });

      const tRows = await sql`SELECT * FROM inter_branch_transfers WHERE id = ${transferId}`;
      if (tRows.length === 0) return res.status(404).json({ error: "Transfer record not found." });

      const transfer = tRows[0];
      const userRole = (user.role || "").toLowerCase();

      if (action === "inter-branch-delete") {
        if (userRole !== 'superadmin' && userRole !== 'storeadmin' && userRole !== 'admin') {
          return res.status(403).json({ error: "Only Super Admin and Store Admin can delete transfer records." });
        }
        await sql`DELETE FROM inter_branch_transfers WHERE id = ${transferId}`;
        return res.status(200).json({ success: true, message: "Transfer record deleted successfully." });
      }

      if (transfer.status === 'in_transit') {
        if (transfer.product_id) {
          await sql`UPDATE products SET current_stock = current_stock + ${transfer.quantity} WHERE id = ${transfer.product_id}`;
        }
        await sql`UPDATE inter_branch_transfers SET status = 'cancelled' WHERE id = ${transferId}`;
        return res.status(200).json({ success: true, message: `Transfer cancelled and ${transfer.quantity} units restored to source branch.` });
      }

      if (userRole === 'superadmin' || userRole === 'storeadmin' || userRole === 'admin') {
        await sql`DELETE FROM inter_branch_transfers WHERE id = ${transferId}`;
        return res.status(200).json({ success: true, message: "Transfer record deleted successfully." });
      } else {
        return res.status(400).json({ error: `Cannot cancel transfer with status '${transfer.status}'.` });
      }
    }

    else if (action === "reorder-check") {
      const pg = parsePaginationParams(req, 10);
      const st = parseProductSearchTerms(req);
      const cId = isAll ? null : (safeInt(compQuery) || safeInt(user.company_id) || 1);
      const hasSkuNum = st.skuNum !== null;
      const skuNumVal = hasSkuNum ? st.skuNum : -1;
      const wordNumRe = st.exactWordNumRegex || "^$";

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM products p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          WHERE p.current_stock <= p.min_stock AND p.is_active = true
            AND (${isAll} OR p.company_id = ${cId})
            AND (
              ${!st.hasSearch}
              OR (${hasSkuNum} AND COALESCE(p.sku, '') ~* ${st.skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(p.sku)) FROM ${st.skuRegexExtract}) AS BIGINT) = ${skuNumVal})
              OR (${!st.isShortNumeric} AND (
                COALESCE(p.name, '') ILIKE ${st.searchPat}
                OR COALESCE(p.brand, '') ILIKE ${st.searchPat}
                OR COALESCE(p.model, '') ILIKE ${st.searchPat}
                OR COALESCE(v.legal_name, '') ILIKE ${st.searchPat}
                OR (${!st.hasDigits} AND COALESCE(p.sku, '') ILIKE ${st.searchPat})
                OR (NOT (COALESCE(p.sku, '') ~* ${st.skuRegexMatch}) AND COALESCE(p.sku, '') ILIKE ${st.searchPat})
              ))
              OR (${st.isShortNumeric} AND (
                (${st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ILIKE ${st.searchPat} OR COALESCE(p.model, '') ILIKE ${st.searchPat}))
                OR (${!st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ~* ${wordNumRe} OR COALESCE(p.model, '') ~* ${wordNumRe}))
              ))
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT p.*, v.legal_name as supplier_name, c.name as company_name,
               (
                 SELECT json_build_object('id', po.id, 'po_number', po.po_number, 'status', po.status, 'order_date', po.order_date)
                 FROM purchase_orders po
                 JOIN purchase_order_items poi ON poi.po_id = po.id
                 WHERE poi.product_id = p.id AND (po.status IS NULL OR LOWER(po.status) NOT IN ('deleted', 'cancelled', 'received', 'completed'))
                 ORDER BY po.id DESC LIMIT 1
               ) as active_po
        FROM products p
        LEFT JOIN suppliers v ON p.supplier_id = v.id
        LEFT JOIN companies c ON p.company_id = c.id
        WHERE p.current_stock <= p.min_stock AND p.is_active = true
          AND (${isAll} OR p.company_id = ${cId})
          AND (
            ${!st.hasSearch}
            OR (${hasSkuNum} AND COALESCE(p.sku, '') ~* ${st.skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(p.sku)) FROM ${st.skuRegexExtract}) AS BIGINT) = ${skuNumVal})
            OR (${!st.isShortNumeric} AND (
              COALESCE(p.name, '') ILIKE ${st.searchPat}
              OR COALESCE(p.brand, '') ILIKE ${st.searchPat}
              OR COALESCE(p.model, '') ILIKE ${st.searchPat}
              OR COALESCE(v.legal_name, '') ILIKE ${st.searchPat}
              OR (${!st.hasDigits} AND COALESCE(p.sku, '') ILIKE ${st.searchPat})
              OR (NOT (COALESCE(p.sku, '') ~* ${st.skuRegexMatch}) AND COALESCE(p.sku, '') ILIKE ${st.searchPat})
            ))
            OR (${st.isShortNumeric} AND (
              (${st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ILIKE ${st.searchPat} OR COALESCE(p.model, '') ILIKE ${st.searchPat}))
              OR (${!st.hasLeadingZeroDigits} AND (COALESCE(p.name, '') ~* ${wordNumRe} OR COALESCE(p.model, '') ~* ${wordNumRe}))
            ))
          )
        ORDER BY p.current_stock ASC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        low_stock: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "auto-create-po") {
      const { orders, company_id } = req.body;
      const compId = safeInt(company_id) || safeInt(user.company_id) || 1;

      if (!Array.isArray(orders) || orders.length === 0) {
        return res.status(400).json({ error: "Orders list required for generating PO" });
      }

      const allProdIds = [...new Set(
        orders.flatMap(o => (o.items || []).map(i => safeInt(i.product_id))).filter(Boolean)
      )];

      const [compArr, prodRows] = await Promise.all([
        sql`SELECT state FROM companies WHERE id = ${compId}`,
        allProdIds.length > 0
          ? sql`SELECT id, gst_rate FROM products WHERE id = ANY(${allProdIds})`
          : Promise.resolve([])
      ]);
      const compState = (compArr[0]?.state || "").trim().toLowerCase();
      const gstByProdId = new Map(prodRows.map(p => [parseInt(p.id, 10), p.gst_rate !== null ? parseFloat(p.gst_rate) : 18]));

      const createdPOs = [];
      for (const ord of orders) {
        const supId = safeInt(ord.supplier_id);
        if (!supId) {
          return res.status(400).json({ error: "Supplier selection is mandatory to generate a Purchase Order!" });
        }

        const items = ord.items || [];
        if (items.length === 0) continue;

        const poNum = "PO-REORDER-" + generateSecureOtp(6);
        let taxableSum = 0;
        let taxSum = 0;

        for (const i of items) {
          const qty = safeInt(i.quantity) || 1;
          const rate = parseFloat(i.rate || 0);
          const pId = safeInt(i.product_id);
          const gstRate = (pId && gstByProdId.has(pId)) ? gstByProdId.get(pId) : 18;
          const lineTaxable = qty * rate;
          const lineTax = (lineTaxable * gstRate) / 100;
          taxableSum += lineTaxable;
          taxSum += lineTax;
        }

        const grandTotalPO = taxableSum + taxSum;
        const reqState = (ord.supply_state || "").trim().toLowerCase();
        const isSameState = (!compState || !reqState || reqState === compState || reqState === "same state" || reqState.includes("intra"));
        const gstTypeStr = isSameState ? "Intra-State (CGST+SGST)" : "Inter-State (IGST)";

        const po = await sql`
          INSERT INTO purchase_orders (company_id, po_number, supplier_id, order_date, total_amount, notes, created_by, status)
          VALUES (${compId}, ${poNum}, ${supId}, NOW(), ${grandTotalPO}, ${ord.notes || `Reorder PO [${gstTypeStr}] - Taxable: ₹${taxableSum.toFixed(2)}, Tax: ₹${taxSum.toFixed(2)}`}, ${user.id}, 'created')
          RETURNING *
        `;

        const poItemProdIds = [], poItemQtys = [], poItemRates = [], poItemTotals = [], supBackfillProdIds = [];
        for (const i of items) {
          const pId = safeInt(i.product_id);
          const qty = safeInt(i.quantity) || 1;
          const rate = parseFloat(i.rate || 0);
          poItemProdIds.push(pId || null);
          poItemQtys.push(qty);
          poItemRates.push(rate);
          poItemTotals.push(qty * rate);
          if (pId) supBackfillProdIds.push(pId);
        }

        await Promise.all([
          poItemQtys.length > 0
            ? sql`
                INSERT INTO purchase_order_items (po_id, product_id, quantity, rate, total)
                SELECT ${po[0].id}, v.pid, v.qty, v.rate, v.total
                FROM unnest(${poItemProdIds}::int[], ${poItemQtys}::int[], ${poItemRates}::numeric[], ${poItemTotals}::numeric[]) AS v(pid, qty, rate, total)
              `
            : Promise.resolve(),
          supBackfillProdIds.length > 0
            ? sql`UPDATE products SET supplier_id = ${supId} WHERE id = ANY(${supBackfillProdIds}) AND supplier_id IS NULL`
            : Promise.resolve()
        ]);
        createdPOs.push(po[0]);
      }

      if (createdPOs.length > 0) {
        await safeEmitNotification(sql, {
          companyId: compId,
          roles: ["storeadmin", "inventory", "accountant"],
          includeSuperadmins: true,
          excludeActor: true,
          actorUser: user,
          priority: "high",
          module: "inventory",
          category: "po_auto_created",
          icon: "📝",
          title: `${createdPOs.length} Reorder Purchase Order${createdPOs.length === 1 ? "" : "s"} Generated`,
          message: `PO ${createdPOs.map(p => p.po_number).join(", ")} created by @${user.username}.`,
          targetRoute: "inv_purchase_order",
          referenceType: "purchase_orders",
          referenceId: createdPOs[0]?.id
        });
      }

      return res.status(200).json({
        success: true,
        created_pos: createdPOs,
        message: `Successfully generated ${createdPOs.length} Purchase Order(s)!`
      });
    }

    // ═══════════════ PURCHASE ORDERS ═══════════════
    else if (action === "po-list") {
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const sortKey = String(req.query.sort_key || '').trim();
      const sortDir = String(req.query.sort_dir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
      const cId = isAll ? null : (safeInt(compQuery) || safeInt(user.company_id) || 1);

      const rowsPromise = sql`
        SELECT po.*, v.legal_name as supplier_name, c.name as company_name,
               u_mod.username as modified_by_username
        FROM purchase_orders po
        LEFT JOIN suppliers v ON po.supplier_id = v.id
        LEFT JOIN companies c ON po.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(po.modified_by, po.created_by)
        WHERE (${isAll} OR po.company_id = ${cId})
          AND (
            ${searchPat === null}
            OR COALESCE(po.po_number, '') ILIKE ${searchPat}
            OR COALESCE(v.legal_name, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
            OR COALESCE(po.status, '') ILIKE ${searchPat}
            OR COALESCE(po.order_date::text, '') ILIKE ${searchPat}
          )
        ORDER BY
          CASE WHEN ${pg.isPaged && sortKey === 'order_date' && sortDir === 'asc'} THEN po.order_date END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'order_date' && sortDir === 'desc'} THEN po.order_date END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'po_number' && sortDir === 'asc'} THEN po.po_number END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'po_number' && sortDir === 'desc'} THEN po.po_number END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'supplier_name' && sortDir === 'asc'} THEN v.legal_name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'supplier_name' && sortDir === 'desc'} THEN v.legal_name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'total_amount' && sortDir === 'asc'} THEN COALESCE(po.total_amount, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'total_amount' && sortDir === 'desc'} THEN COALESCE(po.total_amount, 0) END DESC NULLS LAST,
          po.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM purchase_orders po
              LEFT JOIN suppliers v ON po.supplier_id = v.id
              LEFT JOIN companies c ON po.company_id = c.id
              WHERE (${isAll} OR po.company_id = ${cId})
                AND (
                  ${searchPat === null}
                  OR COALESCE(po.po_number, '') ILIKE ${searchPat}
                  OR COALESCE(v.legal_name, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR COALESCE(po.status, '') ILIKE ${searchPat}
                  OR COALESCE(po.order_date::text, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      if (rows.length > 0) {
        const poIds = rows.map(r => parseInt(r.id, 10)).filter(n => !isNaN(n));
        const itemCounts = poIds.length > 0
          ? await sql`
              SELECT po_id, COUNT(*)::int as item_count
              FROM purchase_order_items
              WHERE po_id = ANY(${poIds})
              GROUP BY po_id
            `.catch(() => [])
          : [];
        const cntMap = new Map(itemCounts.map(ic => [parseInt(ic.po_id, 10), ic.item_count]));
        rows.forEach(r => { r.item_count = cntMap.get(r.id) || 0; });
      }
      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        purchase_orders: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "po-details") {
      const poId = safeInt(req.query.id || req.body?.id);
      if (!poId) return res.status(400).json({ error: "PO ID required" });

      const po = await sql`
        SELECT po.*,
               v.legal_name as supplier_name, v.trade_name as supplier_trade_name, v.gstin as supplier_gstin,
               v.phone as supplier_phone, v.email as supplier_email, v.address as supplier_address, v.contact_person as supplier_contact,
               c.name as company_name, c.address as company_address, c.phone as company_phone, c.email as company_email, c.gstin as company_gstin, c.state as company_state, c.state_code as company_state_code,
               u_mod.username as modified_by_username
        FROM purchase_orders po
        LEFT JOIN suppliers v ON po.supplier_id = v.id
        LEFT JOIN companies c ON po.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(po.modified_by, po.created_by)
        WHERE po.id = ${poId}
      `;
      if (po.length === 0) return res.status(404).json({ error: "Purchase Order not found" });
      hydrateActorUsernames(po);

      const items = await sql`
        SELECT poi.*, p.name as product_name, p.brand, p.model, p.sku, p.hsn_sac, p.unit_of_measure, p.gst_rate
        FROM purchase_order_items poi
        LEFT JOIN products p ON poi.product_id = p.id
        WHERE poi.po_id = ${poId}
      `;

      return res.status(200).json({ success: true, po: po[0], items });
    }

    else if (action === "po-create") {
      const { company_id, supplier_id, order_date, expected_date, items, notes } = req.body;
      const compId = safeInt(company_id) || safeInt(user.company_id) || 1;
      const supId = safeInt(supplier_id);

      if (!compId || !supId || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "Company, Supplier, and items array required" });
      }

      const poNum = await getNextFamilyPoNumber(sql, compId);
      let totalAmount = 0;
      items.forEach(i => totalAmount += (parseFloat(i.rate) * parseInt(i.quantity, 10)));

      const po = await sql`
        INSERT INTO purchase_orders (company_id, po_number, supplier_id, order_date, expected_date, total_amount, notes, created_by, status)
        VALUES (${compId}, ${poNum}, ${supId}, ${order_date || 'NOW()'}, ${expected_date || null}, ${totalAmount}, ${notes || null}, ${user.id}, 'created')
        RETURNING *
      `;

      for (const item of items) {
        const itemProdId = safeInt(item.product_id);
        const itemQty = safeInt(item.quantity) || 1;
        const itemRate = parseFloat(item.rate || 0);
        await sql`
          INSERT INTO purchase_order_items (po_id, product_id, quantity, rate, total)
          VALUES (${po[0].id}, ${itemProdId}, ${itemQty}, ${itemRate}, ${itemRate * itemQty})
        `;
      }

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "inventory", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "inventory",
        category: "po_created",
        icon: "📝",
        title: `New Purchase Order #${poNum} (₹${totalAmount.toLocaleString("en-IN")})`,
        message: `${items.length} item line(s) ordered by @${user.username}.`,
        targetRoute: "inv_purchase_order",
        referenceType: "purchase_orders",
        referenceId: po[0]?.id
      });

      return res.status(200).json({ success: true, po: po[0], message: `Purchase Order ${poNum} created` });
    }

    else if (action === "po-delete") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "inventory", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, or Inventory Manager can delete Purchase Orders." });
      }
      const poId = safeInt(req.query.id || req.body?.id);
      if (!poId) return res.status(400).json({ error: "Purchase Order ID required" });

      const existingPo = await sql`SELECT id, company_id FROM purchase_orders WHERE id = ${poId} LIMIT 1`;
      if (existingPo.length === 0) return res.status(404).json({ error: "Purchase Order not found" });
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, existingPo[0].company_id, { allowFamily: false }))) {
        return res.status(403).json({ error: "Access denied. Cannot delete another company's Purchase Order." });
      }

      await sql`DELETE FROM purchase_orders WHERE id = ${poId}`;
      return res.status(200).json({ success: true, message: "Purchase Order deleted successfully!" });
    }

    else if (action === "po-update") {
      if (!hasAnyRole(user, ["superadmin", "storeadmin", "store_admin", "inventory", "admin", "owner"])) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, or Inventory Manager can update Purchase Orders." });
      }
      const { id, company_id, supplier_id, status, expected_date, notes, total_amount } = req.body;
      const poId = safeInt(id);
      if (!poId) return res.status(400).json({ error: "Purchase Order ID required" });

      const existingPo = await sql`SELECT id, company_id FROM purchase_orders WHERE id = ${poId} LIMIT 1`;
      if (existingPo.length === 0) return res.status(404).json({ error: "Purchase Order not found" });
      if (!isSuperAdmin && !(await canAccessCompany(sql, user, existingPo[0].company_id, { allowFamily: false }))) {
        return res.status(403).json({ error: "Access denied. Cannot modify another company's Purchase Order." });
      }

      const compId = isSuperAdmin ? safeInt(company_id) : existingPo[0].company_id;
      const supId = safeInt(supplier_id);
      const totAmt = total_amount ? parseFloat(total_amount) : null;

      const updated = await sql`
        UPDATE purchase_orders SET
          company_id = COALESCE(${compId}, company_id),
          supplier_id = COALESCE(${supId}, supplier_id),
          status = COALESCE(${status || null}, status),
          expected_date = ${expected_date || null},
          notes = ${notes || null},
          total_amount = COALESCE(${totAmt}, total_amount)
        WHERE id = ${poId}
        RETURNING *
      `;

      return res.status(200).json({ success: true, po: updated[0], message: "Purchase Order updated successfully!" });
    }

    // ═══════════════ STOCK RECEIPT & PURCHASES ═══════════════
    else if (action === "stock-receipt") {
      const { product_id, supplier_id, supply_state, quantity, purchase_rate, discount, discount_type, discount_value, bill_no, billed_amount, bill_doc, notes, paid_amount, interest_rate, interest_frequency, due_date, model } = req.body;
      const pId = safeInt(product_id);
      const qty = safeInt(quantity);
      const stateVal = supply_state || "Andhra Pradesh";
      const modelClean = (model && model.toString().trim() !== "") ? model.toString().trim() : null;

      if (!pId || !qty) return res.status(400).json({ error: "product_id and quantity required" });

      const singleBillCheck = validateAndNormalizeUpload(bill_doc, {
        mode: "doc_or_image",
        allowEmpty: true,
        label: "Supplier invoice attachment"
      });
      if (!singleBillCheck.ok) return res.status(400).json({ error: singleBillCheck.error });
      const safeSingleBillDoc = singleBillCheck.value;

      const prodRows = await sql`SELECT hsn_sac, gst_rate FROM products WHERE id = ${pId}`;
      if (prodRows.length > 0 && prodRows[0].hsn_sac) {
        const hsnCheck = await trackAndValidateHsn(sql, prodRows[0].hsn_sac, prodRows[0].gst_rate);
        if (!hsnCheck.valid) {
          return res.status(400).json({ error: hsnCheck.error });
        }
      }

      const purRate = purchase_rate ? parseFloat(purchase_rate) : null;
      const supId = safeInt(supplier_id);
      const lineBase = (purRate || 0) * qty;
      const discResolved = resolvePurchaseDiscountRupees(lineBase, discount_type, discount_value, discount);
      const prodGstRate = (prodRows[0] && prodRows[0].gst_rate !== null && prodRows[0].gst_rate !== undefined) ? (parseFloat(prodRows[0].gst_rate) || 0) : 18;
      const itemTaxable = Math.max(0, roundMoney(lineBase - discResolved.discountAmount));
      const itemGstAmt = roundMoney(itemTaxable * (prodGstRate / 100));
      const autoBilled = roundMoney(itemTaxable + itemGstAmt);
      const bAmt = (billed_amount !== undefined && billed_amount !== null && billed_amount !== '') ? parseFloat(billed_amount) : autoBilled;

      let paidAmt = Math.min(bAmt, Math.max(0, parseFloat(paid_amount !== undefined && paid_amount !== null && paid_amount !== '' ? paid_amount : bAmt)));
      if (Math.abs(bAmt - paidAmt) <= 1.00) {
        paidAmt = bAmt;
      }
      const pendingAmt = Math.max(0, bAmt - paidAmt);
      const pStatus = pendingAmt <= 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'unpaid');
      const intRate = parseFloat(interest_rate || 0);
      const intFreq = (interest_frequency || 'monthly').toString().trim().toLowerCase();

      // Update product stock and automatically recalculate rates, selling price & MRP
      let updated;
      if (purRate) {
        const curP = (await sql`SELECT transport_expenses, gst_rate, selling_percentage FROM products WHERE id = ${pId}`)[0] || {};
        const unitRateAfterDisc = discResolved.discountAmount > 0 && qty > 0
          ? Math.max(0, roundMoney(purRate - (discResolved.discountAmount / qty)))
          : purRate;
        const rates = calculateRates(
          unitRateAfterDisc,
          null,
          curP.transport_expenses || 0,
          curP.gst_rate || 18,
          curP.selling_percentage || 0,
          null,
          null
        );

        updated = await sql`
          UPDATE products SET
            current_stock = current_stock + ${qty},
            purchase_rate = ${rates.purchase_rate},
            purchase_rate_incl_tax = ${rates.purchase_rate_incl_tax},
            selling_rate = ${rates.selling_rate},
            mrp = ${rates.mrp},
            model = COALESCE(${modelClean}, model),
            supplier_id = COALESCE(${supId}, supplier_id)
          WHERE id = ${pId} RETURNING *
        `;
      } else if (supId) {
        updated = await sql`
          UPDATE products SET current_stock = current_stock + ${qty}, model = COALESCE(${modelClean}, model), supplier_id = ${supId}
          WHERE id = ${pId} RETURNING *
        `;
      } else {
        updated = await sql`
          UPDATE products SET current_stock = current_stock + ${qty}, model = COALESCE(${modelClean}, model)
          WHERE id = ${pId} RETURNING *
        `;
      }

      if (updated.length > 0) {
        const compArr = await sql`SELECT state FROM companies WHERE id = ${updated[0].company_id}`;
        const compState = (compArr[0]?.state || "").trim().toLowerCase();
        const reqState = (stateVal || "").trim().toLowerCase();
        const isSameState = (!compState || !reqState || reqState === compState || reqState === "same state" || reqState.includes("intra"));
        const taxTypeVal = isSameState ? 'intra' : 'inter';
        const cgstAmt = isSameState ? roundMoney(itemGstAmt / 2) : 0;
        const sgstAmt = isSameState ? roundMoney(itemGstAmt / 2) : 0;
        const igstAmt = isSameState ? 0 : itemGstAmt;

        const purchaseRec = await sql`
          INSERT INTO purchases (
            company_id, purchase_invoice_no, purchase_date, supplier_id, total_amount, grand_total, subtotal, tax_type,
            paid_amount, pending_amount, payment_status, interest_rate, interest_frequency, due_date,
            attachments_json, created_by
          )
          VALUES (
            ${updated[0].company_id}, ${bill_no || null}, NOW(), ${supId || updated[0].supplier_id}, ${bAmt}, ${bAmt}, ${autoBilled}, ${taxTypeVal},
            ${paidAmt}, ${pendingAmt}, ${pStatus}, ${intRate}, ${intFreq}, ${due_date || null},
            ${safeSingleBillDoc ? JSON.stringify([safeSingleBillDoc]) : null}, ${user.id}
          )
          RETURNING *
        `;

        if (purchaseRec.length > 0) {
          await sql`
            INSERT INTO purchase_items (
              purchase_id, product_id, quantity, rate, total, discount, discount_type, discount_value,
              gst_rate, taxable_amount, gst_amount, cgst_amount, sgst_amount, igst_amount
            )
            VALUES (
              ${purchaseRec[0].id}, ${pId}, ${qty}, ${purRate || updated[0].purchase_rate || 0}, ${bAmt},
              ${discResolved.discountAmount}, ${discResolved.discountType}, ${discResolved.discountValue},
              ${prodGstRate}, ${itemTaxable}, ${itemGstAmt}, ${cgstAmt}, ${sgstAmt}, ${igstAmt}
            )
          `;

          // Auto-record supplier purchase bill as an expense in company expenses if paid
          if (paidAmt > 0) {
            let sName = "dealer / Universal Supplier";
            const actualSupId = supId || updated[0].supplier_id;
            if (actualSupId) {
              const vRes = await sql`SELECT legal_name FROM suppliers WHERE id = ${actualSupId}`;
              if (vRes.length > 0) sName = vRes[0].legal_name;
            }
            const gstTypeStr = isSameState ? "Intra-State (CGST+SGST)" : "Inter-State (IGST)";

            await sql`
              INSERT INTO expenses (
                company_id, expense_date, invoice_date, category, dealer_receiver, amount, payment_mode,
                description, receipt_number, approval_status, created_by
              ) VALUES (
                ${updated[0].company_id}, NOW(), ${purchase_date ? new Date(purchase_date) : new Date()}, 'Inventory Purchase', ${sName},
                ${paidAmt}, 'bank', ${notes || `Stock Receipt Purchase [${gstTypeStr}] - Bill #${bill_no || 'N/A'}`},
                ${'EXP-PUR-' + purchaseRec[0].id}, 'approved', ${user.id}
              )
            `;
          }
        }

        await sql`
          INSERT INTO inventory_transactions (company_id, product_id, transaction_type, quantity, reference_type, reference_id, performed_by, notes)
          VALUES (${updated[0].company_id}, ${pId}, 'receipt', ${qty}, 'purchase', ${purchaseRec[0]?.id || null}, ${user.id}, ${notes || `Stock receipt [${stateVal}] - Bill #${bill_no || 'N/A'}, Amount ₹${bAmt}`})
        `;
      }

      if (updated.length > 0) {
        await safeEmitNotification(sql, {
          companyId: updated[0].company_id,
          roles: ["storeadmin", "inventory", "accountant"],
          includeSuperadmins: false,
          excludeActor: true,
          actorUser: user,
          priority: "medium",
          module: "inventory",
          category: "stock_receipt_recorded",
          icon: "📥",
          title: `Stock Receipt Recorded (+${qty} ${updated[0].name})`,
          message: `${bill_no ? `Bill #${bill_no} • ` : ""}Amount: ₹${parseFloat(bAmt || 0).toLocaleString("en-IN")}.`,
          targetRoute: "inv_stock_receipt",
          referenceType: "products",
          referenceId: pId
        });
      }

      return res.status(200).json({ success: true, product: updated[0], message: "Stock receipt & purchase entry recorded successfully!" });
    }

    else if (action === "bulk-stock-receipt") {
      const { company_id, receipts } = req.body;
      const compId = safeInt(company_id) || safeInt(user.company_id) || 1;
      if (!compId || !Array.isArray(receipts) || receipts.length === 0) {
        return res.status(400).json({ error: "Company ID and array of receipts required" });
      }

      const validatedBulkDocs = [];
      for (let i = 0; i < receipts.length; i++) {
        const dc = validateAndNormalizeUpload(receipts[i]?.bill_doc, {
          mode: "doc_or_image",
          allowEmpty: true,
          label: `Receipt #${i + 1} document`
        });
        if (!dc.ok) return res.status(400).json({ error: dc.error });
        validatedBulkDocs.push(dc.value);
      }

      let count = 0;
      for (let ri = 0; ri < receipts.length; ri++) {
        const r = receipts[ri];
        const safeReceiptDoc = validatedBulkDocs[ri];
        let prodId = safeInt(r.product_id);
        if (!prodId && r.sku) {
          const pBySku = await sql`SELECT id FROM products WHERE company_id = ${compId} AND is_active = true AND LOWER(TRIM(sku)) = LOWER(TRIM(${r.sku})) LIMIT 1`;
          if (pBySku.length > 0) prodId = pBySku[0].id;
        }
        if (!prodId && r.name) {
          const pByName = await sql`SELECT id FROM products WHERE company_id = ${compId} AND is_active = true AND LOWER(TRIM(name)) = LOWER(TRIM(${r.name})) LIMIT 1`;
          if (pByName.length > 0) prodId = pByName[0].id;
        }
        if (!prodId) continue;

        const qty = safeInt(r.quantity) || 0;
        if (qty <= 0) continue;

        const purRate = r.purchase_rate ? parseFloat(r.purchase_rate) : null;
        const supId = safeInt(r.supplier_id);
        const bAmt = r.billed_amount ? parseFloat(r.billed_amount) : (purRate ? purRate * qty : 0);

        let updated;
        if (purRate && supId) {
          updated = await sql`
            UPDATE products SET current_stock = current_stock + ${qty}, purchase_rate = ${purRate}, supplier_id = ${supId}
            WHERE id = ${prodId} RETURNING *
          `;
        } else {
          updated = await sql`
            UPDATE products SET current_stock = current_stock + ${qty}
            WHERE id = ${prodId} RETURNING *
          `;
        }

        if (updated.length > 0) {
          const purchaseRec = await sql`
            INSERT INTO purchases (company_id, purchase_invoice_no, purchase_date, supplier_id, total_amount, grand_total, attachments_json, created_by)
            VALUES (${compId}, ${r.bill_no || null}, NOW(), ${supId || updated[0].supplier_id}, ${bAmt}, ${bAmt}, ${safeReceiptDoc ? JSON.stringify([safeReceiptDoc]) : null}, ${user.id})
            RETURNING *
          `;

          if (purchaseRec.length > 0) {
            await sql`
              INSERT INTO purchase_items (purchase_id, product_id, quantity, rate, total)
              VALUES (${purchaseRec[0].id}, ${prodId}, ${qty}, ${purRate || updated[0].purchase_rate || 0}, ${bAmt})
            `;

            if (bAmt > 0) {
              let sName = "dealer / Universal Supplier";
              const actualSupId = supId || updated[0].supplier_id;
              if (actualSupId) {
                const vRes = await sql`SELECT legal_name FROM suppliers WHERE id = ${actualSupId}`;
                if (vRes.length > 0) sName = vRes[0].legal_name;
              }
              await sql`
                INSERT INTO expenses (
                  company_id, expense_date, invoice_date, category, dealer_receiver, amount, payment_mode,
                  description, receipt_number, approval_status, created_by
                ) VALUES (
                  ${compId}, NOW(), ${r.purchase_date ? new Date(r.purchase_date) : new Date()}, 'Inventory Purchase', ${sName},
                  ${bAmt}, 'bank', ${r.notes || `Stock Receipt Purchase - Bill #${r.bill_no || 'N/A'}`},
                  ${'EXP-PUR-' + purchaseRec[0].id}, 'approved', ${user.id}
                )
              `;
            }
          }

          await sql`
            INSERT INTO inventory_transactions (company_id, product_id, transaction_type, quantity, reference_type, reference_id, performed_by, notes)
            VALUES (${compId}, ${prodId}, 'receipt', ${qty}, 'purchase', ${purchaseRec[0]?.id || null}, ${user.id}, ${r.notes || `Bulk Stock Receipt - Bill #${r.bill_no || 'N/A'}`})
          `;
          count++;
        }
      }

      return res.status(200).json({ success: true, count, message: `Successfully imported ${count} stock receipts & updated inventory!` });
    }

    else if (action === "multi-purchase-entry") {
      const {
        company_id, supplier_id, bill_no, purchase_date, items, bill_doc, notes,
        paid_amount, interest_rate, interest_frequency, due_date, tax_type, round_off, grand_total,
        overall_discount_type, overall_discount_value, overall_discount_scope
      } = req.body;
      const compId = safeInt(company_id) || safeInt(user.company_id) || 1;
      const supId = safeInt(supplier_id);

      if (!compId || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "Company ID and at least 1 item required" });
      }

      const multiBillCheck = validateAndNormalizeUpload(bill_doc, {
        mode: "doc_or_image",
        allowEmpty: true,
        label: "Supplier invoice attachment"
      });
      if (!multiBillCheck.ok) return res.status(400).json({ error: multiBillCheck.error });
      const safeMultiBillDoc = multiBillCheck.value;

      for (const item of items) {
        const prodId = safeInt(item.product_id);
        const itemGstRate = parseFloat(item.gst_rate || 18);
        if (prodId) {
          const prodRows = await sql`SELECT hsn_sac, gst_rate FROM products WHERE id = ${prodId}`;
          if (prodRows.length > 0 && prodRows[0].hsn_sac) {
            const hsnCheck = await trackAndValidateHsn(sql, prodRows[0].hsn_sac, itemGstRate);
            if (!hsnCheck.valid) {
              return res.status(400).json({ error: hsnCheck.error });
            }
          }
        }
      }

      const computed = computePurchaseTotals({
        items,
        taxType: tax_type || 'intra',
        overallDiscountType: overall_discount_type || 'flat',
        overallDiscountValue: overall_discount_value || 0,
        overallDiscountScope: overall_discount_scope || 'before_gst',
        roundOff: round_off || 0,
        clientGrandTotal: grand_total
      });

      const {
        isIntra, processedItems, overallDiscountType, overallDiscountValue,
        overallDiscountAmount, overallDiscountTaxAdj, overallDiscountScope,
        calculatedSubtotal, roundOffVal, finalGrandTotal
      } = computed;

      let paidAmt = finalGrandTotal;
      if (paid_amount !== undefined && paid_amount !== null && paid_amount !== '') {
        paidAmt = parseFloat(paid_amount);
      }
      // If paid within Rs 1 of grand total, mark as fully settled to avoid penny pending balances
      if (Math.abs(finalGrandTotal - paidAmt) <= 1.00) {
        paidAmt = finalGrandTotal;
      }
      paidAmt = Math.min(finalGrandTotal, Math.max(0, paidAmt));
      const pendingAmt = Math.max(0, finalGrandTotal - paidAmt);
      const pStatus = pendingAmt <= 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'unpaid');
      const intRate = parseFloat(interest_rate || 0);
      const intFreq = (interest_frequency || 'monthly').toString().trim().toLowerCase();

      const purchaseRec = await sql`
        INSERT INTO purchases (
          company_id, purchase_invoice_no, purchase_date, supplier_id, total_amount, grand_total, round_off,
          paid_amount, pending_amount, payment_status, interest_rate, interest_frequency, due_date,
          attachments_json, created_by, tax_type, subtotal,
          overall_discount_type, overall_discount_value, overall_discount_amount, overall_discount_tax_adj, overall_discount_scope
        )
        VALUES (
          ${compId}, ${bill_no || null}, ${purchase_date ? new Date(purchase_date) : new Date()}, ${supId || null},
          ${finalGrandTotal}, ${finalGrandTotal}, ${roundOffVal}, ${paidAmt}, ${pendingAmt}, ${pStatus}, ${intRate}, ${intFreq}, ${due_date || null},
          ${safeMultiBillDoc ? JSON.stringify([safeMultiBillDoc]) : null}, ${user.id}, ${isIntra ? 'intra' : 'inter'}, ${calculatedSubtotal},
          ${overallDiscountType}, ${overallDiscountValue}, ${overallDiscountAmount}, ${overallDiscountTaxAdj}, ${overallDiscountScope}
        )
        RETURNING *
      `;

      const purId = purchaseRec[0].id;
      await persistMultiPurchaseLineItems(sql, {
        purId,
        compId,
        supId,
        userId: user.id,
        billNo: bill_no,
        notes,
        processedItems,
        recordStockReceiptTx: true
      });

      if (paidAmt > 0) {
        let dealerName = "Supplier Purchase";
        if (supId) {
          const vRes = await sql`SELECT legal_name FROM suppliers WHERE id = ${supId}`;
          if (vRes.length > 0) dealerName = vRes[0].legal_name;
        }
        await ensureExpensesColumns(sql);
        await sql`
          INSERT INTO expenses (
            company_id, expense_date, invoice_date, category, dealer_receiver, amount, payment_mode,
            description, receipt_number, approval_status, created_by
          ) VALUES (
            ${compId}, ${purchase_date ? new Date(purchase_date) : new Date()}, ${purchase_date ? new Date(purchase_date) : null}, 'Inventory Purchase', ${dealerName},
            ${paidAmt}, 'bank', ${notes || `Purchase Entry - Bill #${bill_no || 'N/A'}`},
            ${'EXP-PUR-' + purId}, 'approved', ${user.id}
          )
        `;
      }

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "inventory", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: pendingAmt > 0 ? "high" : "medium",
        module: "inventory",
        category: "multi_purchase_recorded",
        icon: "📥",
        title: `Purchase Entry #${bill_no || purId} (₹${finalGrandTotal.toLocaleString("en-IN")})`,
        message: `${items.length} item(s) added${pendingAmt > 0 ? ` • Pending Payable: ₹${pendingAmt.toLocaleString("en-IN")}` : " • Paid"}.`,
        targetRoute: pendingAmt > 0 ? "inv_payables" : "inv_stock_receipt",
        referenceType: "purchases",
        referenceId: purId
      });

      return res.status(200).json({ success: true, message: `Purchase Entry recorded successfully with ${items.length} item(s)!`, purchase: purchaseRec[0] });
    }

    else if (action === "bulk-purchase-import") {
      const { company_id, supplier_groups, allow_new_hsn_rates, validate_hsn_only, skip_hsn_precheck } = req.body;
      const defaultCompId = safeInt(company_id) || safeInt(user.company_id) || 1;

      if (!Array.isArray(supplier_groups) || supplier_groups.length === 0) {
        return res.status(400).json({ error: "Company ID and supplier_groups array required" });
      }

      await ensureHsnConstraints(sql);

      if (!allow_new_hsn_rates && !skip_hsn_precheck) {
        const flatPurchaseItems = supplier_groups.flatMap(g => Array.isArray(g.items) ? g.items : []);
        const mismatchList = await collectHsnMismatchesForItems(sql, flatPurchaseItems);
        if (mismatchList.length > 0) {
          const first = mismatchList[0];
          return res.status(200).json({
            success: false,
            hsn_rate_confirmation_required: true,
            mismatches: mismatchList,
            message: `HSN Code '${first.hsn_code}' already exists in HSN Master with ${first.existing_rates_str} GST, but your upload specifies ${first.new_rate}% for ${first.count} item(s) (e.g. ${first.sample_products.join(', ')}). Do you want to add ${first.new_rate}% to HSN Master while keeping the existing ${first.existing_rates_str}?`
          });
        }
      }

      if (validate_hsn_only) {
        return res.status(200).json({
          success: true,
          hsn_valid: true,
          checked_count: supplier_groups.reduce((s, g) => s + (Array.isArray(g.items) ? g.items.length : 0), 0)
        });
      }

      const validatedGroupDocs = [];
      for (let gi = 0; gi < supplier_groups.length; gi++) {
        const gDocCheck = validateAndNormalizeUpload(supplier_groups[gi]?.invoice_doc, {
          mode: "doc_or_image",
          allowEmpty: true,
          label: `Supplier group #${gi + 1} invoice document`
        });
        if (!gDocCheck.ok) return res.status(400).json({ error: gDocCheck.error });
        validatedGroupDocs.push(gDocCheck.value);
      }

      let totalPurchasesCreated = 0;
      let totalProductsCreated = 0;
      let totalItemsProcessed = 0;

      for (let gi = 0; gi < supplier_groups.length; gi++) {
        const group = supplier_groups[gi];
        const safeGroupInvoiceDoc = validatedGroupDocs[gi];
        const { supplier_name, bill_no, invoice_date, invoice_doc, notes, items, company_name, company } = group;
        if (!Array.isArray(items) || items.length === 0) continue;

        let groupCompId = defaultCompId;
        const compStr = (company_name || company || "").toString().trim();
        if (compStr) {
          const compRows = await sql`
            SELECT id FROM companies 
            WHERE LOWER(name) = LOWER(${compStr}) OR LOWER(trade_name) = LOWER(${compStr}) 
            LIMIT 1
          `;
          if (compRows.length > 0) {
            groupCompId = compRows[0].id;
          }
        }

        // 1. Find or create supplier (reusing shared company family suppliers across branches)
        let supId = null;
        if (supplier_name && supplier_name.trim()) {
          supId = await findOrCreateCompanySupplier(sql, groupCompId, supplier_name);
        }

        let groupGrandTotal = 0;
        const processedItems = [];

        // 2. Resolve products via Upsert (find existing or create new, updating stock & rates)
        for (const item of items) {
          const pName = (item.product_name || item.name || '').trim();
          if (!pName) continue;

          item.supplier_id = supId;
          item.bill_date = invoice_date || null;
          item.supplier_part_no = item.supplier_part_no || item.part_no || null;
          const resObj = await upsertProduct(sql, groupCompId, item, { mode: 'purchase_upload', allowNewRate: Boolean(allow_new_hsn_rates) });
          if (!resObj || !resObj.product) continue;

          const prodObj = resObj.product;
          const prodId = prodObj.id;

          if (resObj.isCreated) totalProductsCreated++;

          const qty = safeInt(item.quantity) || 1;
          const purRate = parseFloat(item.purchase_rate || item.rate || 0);
          const gstRate = parseFloat(item.gst_rate || prodObj.gst_rate || 18);
          const transport = parseFloat(item.transport_expenses || 0);
          const packaging = parseFloat(item.packaging_charges || item.packaging || 0);
          const taxable = (qty * purRate) + transport + packaging;
          const lineTotal = taxable * (1 + gstRate / 100);
          const serialNo = item.serial_no || item.product_serial_no || item.serial || null;
          groupGrandTotal += lineTotal;

          processedItems.push({ prodId, qty, purRate, lineTotal, serialNo, packaging, transport });
          totalItemsProcessed++;
        }

        // 3. Create purchase record
        if (processedItems.length > 0) {
          const parseSafeDate = (dStr) => {
            if (!dStr) return new Date();
            if (dStr instanceof Date && !isNaN(dStr)) return dStr;
            const s = dStr.toString().trim();
            if (!s) return new Date();
            const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
            if (dmyMatch) {
              const day = parseInt(dmyMatch[1], 10);
              const month = parseInt(dmyMatch[2], 10) - 1;
              const year = parseInt(dmyMatch[3], 10);
              return new Date(year, month, day);
            }
            const dt = new Date(s);
            return isNaN(dt.getTime()) ? new Date() : dt;
          };

          const pDate = invoice_date ? parseSafeDate(invoice_date) : new Date();
          const paidAmt = Math.min(groupGrandTotal, Math.max(0, parseFloat(group.paid_amount !== undefined ? group.paid_amount : groupGrandTotal)));
          const pendingAmt = Math.max(0, groupGrandTotal - paidAmt);
          const pStatus = pendingAmt <= 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'unpaid');
          const intRate = parseFloat(group.interest_rate || 0);
          const intFreq = (group.interest_frequency || 'monthly').toString().trim().toLowerCase();
          const dueDate = group.due_date ? parseSafeDate(group.due_date) : null;

          const purchaseRec = await sql`
            INSERT INTO purchases (
              company_id, purchase_invoice_no, purchase_date, supplier_id, total_amount, grand_total,
              paid_amount, pending_amount, payment_status, interest_rate, interest_frequency, due_date,
              attachments_json, created_by
            )
            VALUES (
              ${groupCompId}, ${bill_no || null}, ${pDate}, ${supId || null}, ${groupGrandTotal}, ${groupGrandTotal},
              ${paidAmt}, ${pendingAmt}, ${pStatus}, ${intRate}, ${intFreq}, ${dueDate},
              ${safeGroupInvoiceDoc ? JSON.stringify([safeGroupInvoiceDoc]) : null}, ${user.id}
            )
            RETURNING id
          `;
          const purId = purchaseRec[0].id;

          for (const item of processedItems) {
            await sql`
              INSERT INTO purchase_items (purchase_id, product_id, quantity, rate, total, serial_no, packaging_charges, transport_expenses)
              VALUES (${purId}, ${item.prodId}, ${item.qty}, ${item.purRate}, ${item.lineTotal}, ${item.serialNo}, ${item.packaging || 0}, ${item.transport || 0})
            `;
            await sql`
              INSERT INTO inventory_transactions (company_id, product_id, transaction_type, quantity, reference_type, reference_id, performed_by, notes)
              VALUES (${groupCompId}, ${item.prodId}, 'receipt', ${item.qty}, 'purchase', ${purId}, ${user.id}, ${notes || `Bulk Purchase Import - Bill #${bill_no || 'N/A'}`})
            `;
          }

          if (paidAmt > 0) {
            await ensureExpensesColumns(sql);
            await sql`
              INSERT INTO expenses (
                company_id, expense_date, invoice_date, category, dealer_receiver, amount, payment_mode,
                description, receipt_number, approval_status, created_by
              ) VALUES (
                ${groupCompId}, ${pDate}, ${pDate}, 'Inventory Purchase', ${supplier_name || 'Supplier'},
                ${paidAmt}, 'bank', ${notes || `Bulk Import - Bill #${bill_no || 'N/A'}`},
                ${'EXP-PUR-' + purId}, 'approved', ${user.id}
              )
            `;
          }
          totalPurchasesCreated++;
        }
      }

      return res.status(200).json({
        success: true,
        message: `Bulk import completed! ${totalPurchasesCreated} purchase invoices created, ${totalProductsCreated} new products added to inventory, ${totalItemsProcessed} line items processed.`,
        stats: { totalPurchasesCreated, totalProductsCreated, totalItemsProcessed }
      });
    }

    else if (action === "stock-receipts-list") {
      const pg = parsePaginationParams(req, 10);
      const st = parseProductSearchTerms(req);
      const hasSkuNum = st.skuNum !== null;
      const skuNumVal = hasSkuNum ? st.skuNum : -1;
      const wordNumRe = st.exactWordNumRegex || "^$";
      const sortKey = String(req.query.sort_key || 'purchase_date').trim();
      const sortDir = String(req.query.sort_dir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
      const cId = isAll ? null : (safeInt(compQuery) || safeInt(user.company_id) || 1);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM purchases p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          WHERE (${isAll} OR p.company_id = ${cId})
            AND (
              ${!st.hasSearch}
              OR COALESCE(p.purchase_invoice_no, '') ILIKE ${st.searchPat}
              OR COALESCE(v.legal_name, '') ILIKE ${st.searchPat}
              OR COALESCE(p.purchase_date::text, '') ILIKE ${st.searchPat}
              OR EXISTS (
                SELECT 1 FROM purchase_items pi
                LEFT JOIN products prod ON pi.product_id = prod.id
                WHERE pi.purchase_id = p.id AND (
                  (${hasSkuNum} AND COALESCE(prod.sku, '') ~* ${st.skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(prod.sku)) FROM ${st.skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                  OR (${!st.isShortNumeric} AND (
                    COALESCE(prod.name, '') ILIKE ${st.searchPat}
                    OR COALESCE(prod.model, '') ILIKE ${st.searchPat}
                    OR COALESCE(pi.serial_no, '') ILIKE ${st.searchPat}
                    OR (${!st.hasDigits} AND COALESCE(prod.sku, '') ILIKE ${st.searchPat})
                  ))
                  OR (${st.isShortNumeric} AND (
                    (${st.hasLeadingZeroDigits} AND (COALESCE(prod.name, '') ILIKE ${st.searchPat} OR COALESCE(prod.model, '') ILIKE ${st.searchPat}))
                    OR (${!st.hasLeadingZeroDigits} AND (COALESCE(prod.name, '') ~* ${wordNumRe} OR COALESCE(prod.model, '') ~* ${wordNumRe}))
                  ))
                )
              )
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT p.id, p.company_id, p.purchase_invoice_no, p.purchase_date, p.supplier_id, p.po_id,
               p.total_amount, p.gst_amount, p.grand_total, p.payment_status, p.paid_amount, p.pending_amount,
               p.interest_rate, p.interest_frequency, p.due_date, p.tax_type, p.subtotal,
               p.overall_discount_type, p.overall_discount_value, p.overall_discount_amount,
               p.overall_discount_tax_adj, p.overall_discount_scope, p.round_off, p.created_by, p.created_at,
               COALESCE(p.modified_by, p.created_by) as modified_by,
               COALESCE(NULLIF(CASE WHEN p.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(p.modified_by_name) END, ''), u_mod.username) as modified_by_name,
               COALESCE(p.modified_at, p.created_at) as modified_at,
               (p.attachments_json IS NOT NULL AND octet_length(p.attachments_json) > 10) as has_bill_doc,
               v.legal_name as supplier_name,
               v.trade_name as supplier_trade_name,
               v.state as supplier_state,
               v.gstin as supplier_gstin,
               c.name as company_name,
               c.state as company_state,
               c.gstin as company_gstin
        FROM purchases p
        LEFT JOIN suppliers v ON p.supplier_id = v.id
        LEFT JOIN companies c ON p.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(p.modified_by, p.created_by)
        WHERE (${isAll} OR p.company_id = ${cId})
          AND (
            ${!st.hasSearch}
            OR COALESCE(p.purchase_invoice_no, '') ILIKE ${st.searchPat}
            OR COALESCE(v.legal_name, '') ILIKE ${st.searchPat}
            OR COALESCE(p.purchase_date::text, '') ILIKE ${st.searchPat}
            OR EXISTS (
              SELECT 1 FROM purchase_items pi
              LEFT JOIN products prod ON pi.product_id = prod.id
              WHERE pi.purchase_id = p.id AND (
                (${hasSkuNum} AND COALESCE(prod.sku, '') ~* ${st.skuRegexMatch} AND CAST(SUBSTRING(UPPER(TRIM(prod.sku)) FROM ${st.skuRegexExtract}) AS BIGINT) = ${skuNumVal})
                OR (${!st.isShortNumeric} AND (
                  COALESCE(prod.name, '') ILIKE ${st.searchPat}
                  OR COALESCE(prod.model, '') ILIKE ${st.searchPat}
                  OR COALESCE(pi.serial_no, '') ILIKE ${st.searchPat}
                  OR (${!st.hasDigits} AND COALESCE(prod.sku, '') ILIKE ${st.searchPat})
                ))
                OR (${st.isShortNumeric} AND (
                  (${st.hasLeadingZeroDigits} AND (COALESCE(prod.name, '') ILIKE ${st.searchPat} OR COALESCE(prod.model, '') ILIKE ${st.searchPat}))
                  OR (${!st.hasLeadingZeroDigits} AND (COALESCE(prod.name, '') ~* ${wordNumRe} OR COALESCE(prod.model, '') ~* ${wordNumRe}))
                ))
              )
            )
          )
        ORDER BY
          CASE WHEN ${pg.isPaged && sortKey === 'purchase_date' && sortDir === 'asc'} THEN p.purchase_date END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'purchase_date' && sortDir === 'desc'} THEN p.purchase_date END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'purchase_invoice_no' && sortDir === 'asc'} THEN p.purchase_invoice_no END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'purchase_invoice_no' && sortDir === 'desc'} THEN p.purchase_invoice_no END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'supplier_name' && sortDir === 'asc'} THEN v.legal_name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'supplier_name' && sortDir === 'desc'} THEN v.legal_name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'grand_total' && sortDir === 'asc'} THEN COALESCE(p.grand_total, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'grand_total' && sortDir === 'desc'} THEN COALESCE(p.grand_total, 0) END DESC NULLS LAST,
          p.purchase_date DESC, p.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const purIds = rows.map(p => p.id);
      let itemsMap = {};
      if (purIds.length > 0) {
        const itemRows = await sql`
          SELECT pi.id, pi.purchase_id, pi.product_id, pi.quantity, pi.rate, pi.total,
                 pi.serial_no, pi.packaging_charges, pi.transport_expenses,
                 pi.gst_rate, COALESCE(pi.discount, 0) as discount,
                 COALESCE(pi.discount_type, 'flat') as discount_type,
                 CASE
                   WHEN COALESCE(pi.discount_type, 'flat') = 'percent' THEN COALESCE(pi.discount_value, 0)
                   WHEN COALESCE(pi.discount_value, 0) = 0 AND COALESCE(pi.discount, 0) > 0 THEN pi.discount
                   ELSE COALESCE(pi.discount_value, COALESCE(pi.discount, 0))
                 END as discount_value,
                 pi.taxable_amount, pi.gst_amount,
                 prod.gst_rate as prod_gst_rate,
                 prod.name as product_name, prod.sku, COALESCE(prod.model, '') as model, prod.brand, prod.unit_of_measure
          FROM purchase_items pi
          LEFT JOIN products prod ON pi.product_id = prod.id
          WHERE pi.purchase_id = ANY(${purIds})
          ORDER BY pi.id ASC
        `;
        itemRows.forEach(item => {
          let itemGst = null;
          if (item.gst_rate !== null && item.gst_rate !== undefined && item.gst_rate !== '') {
            itemGst = parseFloat(item.gst_rate);
          }

          const qty = parseFloat(item.quantity) || 1;
          const rate = parseFloat(item.rate) || 0;
          const disc = parseFloat(item.discount || 0);
          const pkg = parseFloat(item.packaging_charges) || 0;
          const trp = parseFloat(item.transport_expenses) || 0;
          const taxable = Math.max(0, (qty * rate) - disc + pkg + trp);
          const savedTot = parseFloat(item.total) || 0;

          // If gst_rate is missing or 0, deduce from ratio if available
          if ((itemGst === null || isNaN(itemGst) || itemGst <= 0) && taxable > 0 && savedTot > 0) {
            const ratio = savedTot / taxable;
            if (ratio > 0.99) {
              const deduced = Math.round((ratio - 1) * 100 * 100) / 100;
              if (Math.abs(deduced - 5) < 0.25) itemGst = 5;
              else if (Math.abs(deduced - 12) < 0.25) itemGst = 12;
              else if (Math.abs(deduced - 18) < 0.25) itemGst = 18;
              else if (Math.abs(deduced - 28) < 0.25) itemGst = 28;
              else if (Math.abs(deduced) < 0.25) itemGst = 0;
            }
          }

          if (itemGst === null || isNaN(itemGst)) {
            itemGst = parseFloat(item.prod_gst_rate || 18);
          }
          item.gst_rate = itemGst;

          // Retain exact saved line total from database if present; otherwise compute
          if (savedTot > 0) {
            item.total = savedTot;
          } else {
            item.total = Math.round((taxable * (1 + itemGst / 100)) * 100) / 100;
          }

          if (!itemsMap[item.purchase_id]) itemsMap[item.purchase_id] = [];
          itemsMap[item.purchase_id].push(item);
        });
      }

      const receipts = rows.map(p => {
        const items = itemsMap[p.id] || [];
        const totalQty = items.reduce((sum, i) => sum + (parseInt(i.quantity, 10) || 0), 0);
        return {
          ...p,
          items,
          items_count: items.length,
          total_qty: totalQty
        };
      });

      return res.status(200).json({
        success: true,
        receipts,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ PAYABLES & INTEREST CALCULATOR ═══════════════
    else if (action === "payables-list") {
      const compParam = req.query.company_id || req.body?.company_id;
      const isAllComps = compParam === "all" || (!compParam && user.role === "superadmin") || compQuery === "all";
      const cId = safeInt(compParam) || safeInt(compQuery) || safeInt(user.company_id) || 1;
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const statusFilter = String(req.query.status || 'all').toLowerCase().trim();

      let totalCount = 0;
      let summary = null;
      if (pg.isPaged) {
        const sumRows = await sql`
          WITH calc AS (
            SELECT p.id, p.payment_status,
                   COALESCE(p.paid_amount, 0)::numeric as paid_amt,
                   (CASE
                     WHEN GREATEST(0, COALESCE(p.pending_amount, COALESCE(p.grand_total, p.total_amount, 0) - COALESCE(p.paid_amount, 0)))::numeric <= 0.05 THEN 0
                     ELSE GREATEST(0, COALESCE(p.pending_amount, COALESCE(p.grand_total, p.total_amount, 0) - COALESCE(p.paid_amount, 0)))::numeric
                   END) as pending_amt,
                   GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(p.purchase_date::timestamp, p.created_at, NOW()))) / 86400.0))::numeric as days_elapsed,
                   COALESCE(p.interest_rate, 0)::numeric as int_rate,
                   LOWER(COALESCE(p.interest_frequency, 'monthly')) as freq
            FROM purchases p
            WHERE (${isAllComps} OR p.company_id = ${cId})
          ),
          with_int AS (
            SELECT *,
                   ROUND((CASE
                     WHEN pending_amt > 0 AND int_rate > 0 AND days_elapsed > 0 THEN
                       pending_amt * (int_rate / 100.0) * (
                         CASE freq
                           WHEN 'daily' THEN days_elapsed
                           WHEN 'yearly' THEN days_elapsed / 365.25
                           ELSE days_elapsed / 30.4375
                         END
                       )
                     ELSE 0
                   END)::numeric, 2) as accrued_int
            FROM calc
          )
          SELECT COUNT(*)::int as all_count,
                 COUNT(*) FILTER (WHERE payment_status != 'paid' AND pending_amt > 0)::int as unpaid_count,
                 COUNT(*) FILTER (WHERE payment_status = 'paid' OR pending_amt <= 0)::int as paid_count,
                 COALESCE(SUM(pending_amt), 0)::float as total_pending_principal,
                 COALESCE(SUM(paid_amt), 0)::float as total_paid,
                 COALESCE(SUM(accrued_int), 0)::float as total_accrued_interest,
                 COALESCE(SUM(pending_amt + accrued_int), 0)::float as total_net_payable
          FROM with_int
        `;
        const sr = sumRows[0] || {};
        summary = {
          all_count: sr.all_count || 0,
          unpaid_count: sr.unpaid_count || 0,
          paid_count: sr.paid_count || 0,
          total_pending_principal: parseFloat(sr.total_pending_principal || 0),
          total_paid: parseFloat(sr.total_paid || 0),
          total_accrued_interest: parseFloat(sr.total_accrued_interest || 0),
          total_net_payable: parseFloat(sr.total_net_payable || 0)
        };

        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM purchases p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE (${isAllComps} OR p.company_id = ${cId})
            AND (
              ${statusFilter === 'all'}
              OR (${statusFilter === 'unpaid'} AND COALESCE(p.payment_status, '') != 'paid' AND COALESCE(p.pending_amount, COALESCE(p.grand_total, p.total_amount, 0) - COALESCE(p.paid_amount, 0)) > 0.05)
              OR (${statusFilter === 'paid'} AND (p.payment_status = 'paid' OR COALESCE(p.pending_amount, COALESCE(p.grand_total, p.total_amount, 0) - COALESCE(p.paid_amount, 0)) <= 0.05))
            )
            AND (
              ${searchPat === null}
              OR COALESCE(v.legal_name, '') ILIKE ${searchPat}
              OR COALESCE(v.trade_name, '') ILIKE ${searchPat}
              OR COALESCE(p.purchase_invoice_no, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT p.id, p.company_id, p.purchase_invoice_no, p.purchase_date, p.supplier_id, p.po_id,
               p.total_amount, p.gst_amount, p.grand_total, p.payment_status, p.paid_amount, p.pending_amount,
               p.interest_rate, p.interest_frequency, p.due_date, p.tax_type, p.subtotal,
               p.overall_discount_type, p.overall_discount_value, p.overall_discount_amount,
               p.overall_discount_tax_adj, p.overall_discount_scope, p.round_off, p.created_by, p.created_at,
               COALESCE(p.modified_by, p.created_by) as modified_by,
               COALESCE(NULLIF(CASE WHEN p.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(p.modified_by_name) END, ''), u_mod.username) as modified_by_name,
               COALESCE(p.modified_at, p.created_at) as modified_at,
               (p.attachments_json IS NOT NULL AND octet_length(p.attachments_json) > 10) as has_bill_doc,
               v.legal_name as supplier_name, v.legal_name as supplier_legal_name, v.phone as supplier_phone, v.trade_name as supplier_trade_name, c.name as company_name
        FROM purchases p
        LEFT JOIN suppliers v ON p.supplier_id = v.id
        LEFT JOIN companies c ON p.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(p.modified_by, p.created_by)
        WHERE (${isAllComps} OR p.company_id = ${cId})
          AND (
            ${statusFilter === 'all'}
            OR (${statusFilter === 'unpaid'} AND COALESCE(p.payment_status, '') != 'paid' AND COALESCE(p.pending_amount, COALESCE(p.grand_total, p.total_amount, 0) - COALESCE(p.paid_amount, 0)) > 0.05)
            OR (${statusFilter === 'paid'} AND (p.payment_status = 'paid' OR COALESCE(p.pending_amount, COALESCE(p.grand_total, p.total_amount, 0) - COALESCE(p.paid_amount, 0)) <= 0.05))
          )
          AND (
            ${searchPat === null}
            OR COALESCE(v.legal_name, '') ILIKE ${searchPat}
            OR COALESCE(v.trade_name, '') ILIKE ${searchPat}
            OR COALESCE(p.purchase_invoice_no, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY p.purchase_date DESC, p.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const payables = rows.map(r => {
        const pDate = new Date(r.purchase_date || r.created_at || new Date());
        const now = new Date();
        const daysElapsed = Math.max(0, Math.floor((now - pDate) / (1000 * 60 * 60 * 24)));

        const grand = parseFloat(r.grand_total || r.total_amount || 0);
        const paid = parseFloat(r.paid_amount || 0);
        let pending = Math.max(0, parseFloat(r.pending_amount !== undefined && r.pending_amount !== null ? r.pending_amount : (grand - paid)));
        if (pending <= 0.05) pending = 0;
        const intRate = parseFloat(r.interest_rate || 0);
        const freq = (r.interest_frequency || 'monthly').toString().toLowerCase();

        let accruedInterest = 0;
        if (pending > 0 && intRate > 0 && daysElapsed > 0) {
          if (freq === 'daily') {
            accruedInterest = pending * (intRate / 100) * daysElapsed;
          } else if (freq === 'yearly') {
            accruedInterest = pending * (intRate / 100) * (daysElapsed / 365.25);
          } else { // monthly
            accruedInterest = pending * (intRate / 100) * (daysElapsed / 30.4375);
          }
        }

        accruedInterest = Math.round(accruedInterest * 100) / 100;
        const netPayable = Math.round((pending + accruedInterest) * 100) / 100;

        return {
          ...r,
          grand_total: grand,
          paid_amount: paid,
          pending_amount: pending,
          days_elapsed: daysElapsed,
          accrued_interest: accruedInterest,
          net_payable: netPayable
        };
      });

      return res.status(200).json({
        success: true,
        payables,
        summary: summary || undefined,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "record-purchase-payment") {
      const { purchase_id, payment_amount, payment_mode, notes } = req.body;
      const purId = safeInt(purchase_id);
      const payAmt = parseFloat(payment_amount || 0);
      if (!purId || payAmt <= 0) return res.status(400).json({ error: "Purchase ID and positive payment amount required" });

      const pRecs = await sql`SELECT * FROM purchases WHERE id = ${purId}`;
      if (pRecs.length === 0) return res.status(404).json({ error: "Purchase record not found" });

      const p = pRecs[0];
      let newPaid = parseFloat(p.paid_amount || 0) + payAmt;
      const grand = parseFloat(p.grand_total || p.total_amount || 0);
      let newPending = Math.max(0, grand - newPaid);
      if (newPending <= 1.00) {
        newPending = 0;
        newPaid = grand;
      }
      const newStatus = newPending <= 0 ? 'paid' : (newPaid > 0 ? 'partial' : 'pending');

      await sql`
        UPDATE purchases SET
          paid_amount = ${newPaid},
          pending_amount = ${newPending},
          payment_status = ${newStatus}
        WHERE id = ${purId}
        RETURNING id
      `;

      let vName = "Supplier Payment";
      if (p.supplier_id) {
        const vRes = await sql`SELECT legal_name FROM suppliers WHERE id = ${p.supplier_id}`;
        if (vRes.length > 0) vName = vRes[0].legal_name;
      }

      await ensureExpensesColumns(sql);
      await sql`
        INSERT INTO expenses (
          company_id, expense_date, category, dealer_receiver, amount, payment_mode,
          description, receipt_number, approval_status, created_by
        ) VALUES (
          ${p.company_id}, NOW(), 'Supplier Payment', ${vName},
          ${payAmt}, ${payment_mode || 'bank'}, ${notes || `Payment towards Purchase Bill #${p.purchase_invoice_no || 'N/A'}`},
          ${'PAY-PUR-' + purId}, 'approved', ${user.id}
        )
        RETURNING id
      `;

      await safeEmitNotification(sql, {
        companyId: p.company_id,
        roles: ["storeadmin", "inventory", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: payAmt >= 50000 ? "high" : "medium",
        module: "inventory",
        category: "purchase_payment_recorded",
        icon: "💳",
        title: `Supplier Payment Recorded: ₹${payAmt.toLocaleString("en-IN")} (${vName})`,
        message: `Purchase #${p.purchase_invoice_no || purId} • Balance left: ₹${newPending.toLocaleString("en-IN")}.`,
        targetRoute: "inv_payables",
        referenceType: "purchases",
        referenceId: purId
      });

      return res.status(200).json({ success: true, message: `Payment of ₹${payAmt.toFixed(2)} recorded successfully!` });
    }

    else if (action === "update-purchase-interest") {
      const { purchase_id, interest_rate, interest_frequency, due_date } = req.body;
      const purId = safeInt(purchase_id);
      if (!purId) return res.status(400).json({ error: "Purchase ID required" });

      const rate = parseFloat(interest_rate || 0);
      const freq = (interest_frequency || 'monthly').toString().toLowerCase();

      await sql`
        UPDATE purchases SET
          interest_rate = ${rate},
          interest_frequency = ${freq},
          due_date = ${due_date || null}
        WHERE id = ${purId}
        RETURNING id
      `;

      return res.status(200).json({ success: true, message: "Interest parameters updated successfully!" });
    }

    else if (action === "dealer-dues-list") {
      const cId = safeInt(compQuery) || safeInt(user.company_id) || 1;
      let rows;
      if (isAll) {
        rows = await sql`
          SELECT p.id, p.company_id, p.purchase_invoice_no, p.purchase_date, p.supplier_id, p.po_id,
                 p.total_amount, p.gst_amount, p.grand_total, p.payment_status, p.paid_amount, p.pending_amount,
                 p.interest_rate, p.interest_frequency, p.due_date, p.tax_type, p.subtotal,
                 p.overall_discount_type, p.overall_discount_value, p.overall_discount_amount,
                 p.overall_discount_tax_adj, p.overall_discount_scope, p.round_off, p.created_by, p.created_at,
                 COALESCE(p.modified_by, p.created_by) as modified_by,
                 COALESCE(NULLIF(CASE WHEN p.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(p.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                 COALESCE(p.modified_at, p.created_at) as modified_at,
                 (p.attachments_json IS NOT NULL AND octet_length(p.attachments_json) > 10) as has_bill_doc,
                 v.legal_name as supplier_name, v.phone as supplier_phone, v.email as supplier_email,
                 c.name as company_name
          FROM purchases p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          LEFT JOIN users u_mod ON u_mod.id = COALESCE(p.modified_by, p.created_by)
          WHERE p.pending_amount > 0 OR p.payment_status != 'paid'
          ORDER BY p.purchase_date ASC
        `;
      } else {
        rows = await sql`
          SELECT p.id, p.company_id, p.purchase_invoice_no, p.purchase_date, p.supplier_id, p.po_id,
                 p.total_amount, p.gst_amount, p.grand_total, p.payment_status, p.paid_amount, p.pending_amount,
                 p.interest_rate, p.interest_frequency, p.due_date, p.tax_type, p.subtotal,
                 p.overall_discount_type, p.overall_discount_value, p.overall_discount_amount,
                 p.overall_discount_tax_adj, p.overall_discount_scope, p.round_off, p.created_by, p.created_at,
                 COALESCE(p.modified_by, p.created_by) as modified_by,
                 COALESCE(NULLIF(CASE WHEN p.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(p.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                 COALESCE(p.modified_at, p.created_at) as modified_at,
                 (p.attachments_json IS NOT NULL AND octet_length(p.attachments_json) > 10) as has_bill_doc,
                 v.legal_name as supplier_name, v.phone as supplier_phone, v.email as supplier_email,
                 c.name as company_name
          FROM purchases p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          LEFT JOIN users u_mod ON u_mod.id = COALESCE(p.modified_by, p.created_by)
          WHERE p.company_id = ${cId} AND (p.pending_amount > 0 OR p.payment_status != 'paid')
          ORDER BY p.purchase_date ASC
        `;
      }
      return res.status(200).json({ success: true, dues: rows });
    }

    else if (action === "dealer-dues-pay") {
      const { purchase_id, payment_amount, notes, payment_mode } = req.body;
      const purId = safeInt(purchase_id);
      const payAmt = parseFloat(payment_amount || 0);
      if (!purId || payAmt <= 0) return res.status(400).json({ error: "Purchase ID and payment amount > 0 required" });

      const pRows = await sql`SELECT p.*, v.legal_name as supplier_name FROM purchases p LEFT JOIN suppliers v ON p.supplier_id = v.id WHERE p.id = ${purId}`;
      if (pRows.length === 0) return res.status(400).json({ error: "Purchase record not found" });

      const pur = pRows[0];
      const grandTotal = parseFloat(pur.grand_total || pur.total_amount || 0);
      const currentPaid = parseFloat(pur.paid_amount || 0);
      const newPaid = currentPaid + payAmt;
      const newPending = Math.max(0, grandTotal - newPaid);
      const newStatus = newPending <= 0 ? 'paid' : 'partial';

      const updated = await sql`
        UPDATE purchases SET
          paid_amount = ${newPaid},
          pending_amount = ${newPending},
          payment_status = ${newStatus}
        WHERE id = ${purId}
        RETURNING *
      `;

      // Record payment in expenses log
      await sql`
        INSERT INTO expenses (
          company_id, expense_date, category, dealer_receiver, amount, payment_mode,
          description, receipt_number, approval_status, created_by
        ) VALUES (
          ${pur.company_id}, NOW(), 'dealer Payment', ${pur.supplier_name || 'dealer Dues'},
          ${payAmt}, ${payment_mode || 'bank'}, ${notes || `dealer Dues Payment for Bill #${pur.purchase_invoice_no || purId}`},
          ${'EXP-VD-PAY-' + purId}, 'approved', ${user.id}
        )
        RETURNING id
      `;

      await safeEmitNotification(sql, {
        companyId: pur.company_id,
        roles: ["storeadmin", "inventory", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: payAmt >= 50000 ? "high" : "medium",
        module: "inventory",
        category: "dealer_dues_paid",
        icon: "💳",
        title: `Dealer Dues Payment: ₹${payAmt.toLocaleString("en-IN")} (${pur.supplier_name || "Supplier"})`,
        message: `Remaining balance: ₹${newPending.toLocaleString("en-IN")}.`,
        targetRoute: "inv_payables",
        referenceType: "purchases",
        referenceId: purId
      });

      return res.status(200).json({ success: true, purchase: updated[0], message: `Payment of ₹${payAmt} recorded successfully!` });
    }

    else if (action === "stock-receipt-update") {
      const { id, purchase_invoice_no, supplier_id, total_amount, grand_total } = req.body;
      const recId = safeInt(id);
      if (!recId) return res.status(400).json({ error: "Purchase Receipt ID required" });

      const supId = safeInt(supplier_id);
      const amt = parseFloat(grand_total || total_amount || 0);

      const updated = await sql`
        UPDATE purchases SET
          purchase_invoice_no = ${purchase_invoice_no || null},
          supplier_id = COALESCE(${supId}, supplier_id),
          total_amount = ${amt},
          grand_total = ${amt}
        WHERE id = ${recId}
        RETURNING *
      `;

      return res.status(200).json({ success: true, receipt: updated[0], message: "Stock receipt purchase entry updated!" });
    }

    else if (action === "stock-receipt-delete") {
      const userRole = (user.role || '').toLowerCase();
      const isSuperAdmin = userRole === 'superadmin' || userRole === 'super_admin' || user.username === 'superadmin';
      if (!isSuperAdmin) {
        return res.status(403).json({ error: "Access denied. Only Superadmin can delete an entire purchase invoice/bill. You can delete or edit individual sub-items instead." });
      }

      const recId = safeInt(req.query.id || req.body?.id);
      if (!recId) return res.status(400).json({ error: "Purchase Receipt ID required" });

      // First fetch items to adjust product current_stock back
      const items = await sql`SELECT product_id, quantity FROM purchase_items WHERE purchase_id = ${recId}`;
      for (const item of items) {
        if (item.product_id && item.quantity) {
          await sql`UPDATE products SET current_stock = GREATEST(0, current_stock - ${item.quantity}) WHERE id = ${item.product_id} RETURNING id`;
        }
      }

      // Delete auto-recorded expense entry for this purchase so P&L reports stay accurate
      const expReceiptNum = 'EXP-PUR-' + recId;
      try {
        await sql`DELETE FROM expenses WHERE receipt_number = ${expReceiptNum} OR description LIKE ${'%EXP-PUR-' + recId + '%'}`;
      } catch (e) { }

      await sql`DELETE FROM purchase_items WHERE purchase_id = ${recId}`;
      await sql`DELETE FROM purchases WHERE id = ${recId}`;

      return res.status(200).json({ success: true, message: "Purchase receipt entry deleted, stock adjusted, and expense record removed!" });
    }

    else if (action === "stock-receipt-item-delete") {
      const userRole = (user.role || '').toLowerCase();
      const isSuperAdmin = userRole === 'superadmin' || userRole === 'super_admin' || user.username === 'superadmin';
      const isStoreAdmin = userRole === 'storeadmin' || userRole === 'store_admin';
      if (!isSuperAdmin && !isStoreAdmin && userRole !== 'admin') {
        return res.status(403).json({ error: "Access denied. Only Superadmin and Storeadmin can delete purchase items." });
      }

      const itemId = safeInt(req.query.item_id || req.body?.item_id);
      let purId = safeInt(req.query.purchase_id || req.body?.purchase_id);
      if (!itemId) return res.status(400).json({ error: "item_id required" });

      const itemRows = purId ?
        await sql`SELECT * FROM purchase_items WHERE id = ${itemId} AND purchase_id = ${purId}` :
        await sql`SELECT * FROM purchase_items WHERE id = ${itemId}`;
      if (itemRows.length === 0) return res.status(404).json({ error: "Purchase item not found" });

      const item = itemRows[0];
      purId = item.purchase_id;

      // If this is the only item in the purchase bill, only Superadmin is allowed to delete it (as it deletes the entire bill)
      const allItemsForPur = await sql`SELECT id FROM purchase_items WHERE purchase_id = ${purId}`;
      if (allItemsForPur.length <= 1 && !isSuperAdmin) {
        return res.status(403).json({ 
          error: "Access denied. Cannot delete the only item in this purchase bill because deleting it would delete the entire invoice. Only Superadmin can delete an entire purchase invoice. You can edit this item instead." 
        });
      }

      if (item.product_id && item.quantity) {
        await sql`UPDATE products SET current_stock = GREATEST(0, current_stock - ${item.quantity}) WHERE id = ${item.product_id}`;
      }

      await sql`DELETE FROM purchase_items WHERE id = ${itemId}`;

      // Check remaining items for this purchase
      const remainingItems = await sql`SELECT * FROM purchase_items WHERE purchase_id = ${purId}`;
      if (remainingItems.length === 0) {
        const expReceiptNum = 'EXP-PUR-' + purId;
        try {
          await sql`DELETE FROM expenses WHERE receipt_number = ${expReceiptNum} OR description LIKE ${'%EXP-PUR-' + purId + '%'}`;
        } catch (e) { }
        await sql`DELETE FROM purchases WHERE id = ${purId}`;
        return res.status(200).json({ success: true, message: "Sub-item deleted. Since it was the last item, the entire purchase entry was removed.", deleted_bill: true });
      }

      // Recalculate purchase totals from remaining items (preserving overall supplier discount + round-off)
      const purRows = await sql`
        SELECT paid_amount, round_off, tax_type, overall_discount_type, overall_discount_value, overall_discount_scope
        FROM purchases WHERE id = ${purId}
      `;
      const purMeta = purRows[0] || {};
      const recomputed = computePurchaseTotals({
        items: remainingItems,
        taxType: purMeta.tax_type || 'intra',
        overallDiscountType: purMeta.overall_discount_type || 'flat',
        overallDiscountValue: purMeta.overall_discount_value || 0,
        overallDiscountScope: purMeta.overall_discount_scope || 'before_gst',
        roundOff: purMeta.round_off || 0
      });
      const newGrandTotal = recomputed.finalGrandTotal;

      const paidAmt = parseFloat(purMeta.paid_amount || 0);
      const newPaidAmt = Math.min(newGrandTotal, paidAmt);
      const newPendingAmt = Math.max(0, newGrandTotal - newPaidAmt);
      const newStatus = newPendingAmt <= 0 ? 'paid' : (newPaidAmt > 0 ? 'partial' : 'unpaid');

      await sql`
        UPDATE purchases SET
          total_amount = ${newGrandTotal},
          grand_total = ${newGrandTotal},
          subtotal = ${recomputed.calculatedSubtotal},
          overall_discount_amount = ${recomputed.overallDiscountAmount},
          overall_discount_tax_adj = ${recomputed.overallDiscountTaxAdj},
          paid_amount = ${newPaidAmt},
          pending_amount = ${newPendingAmt},
          payment_status = ${newStatus}
        WHERE id = ${purId}
      `;

      try {
        const expReceiptNum = 'EXP-PUR-' + purId;
        await sql`UPDATE expenses SET amount = ${newPaidAmt} WHERE receipt_number = ${expReceiptNum} OR description LIKE ${'%EXP-PUR-' + purId + '%'}`;
      } catch (e) { }

      return res.status(200).json({
        success: true,
        message: "Sub-item deleted and bill total recalculated successfully!",
        remaining_count: remainingItems.length,
        new_grand_total: newGrandTotal
      });
    }

    else if (action === "multi-purchase-update") {
      const userRole = (user.role || '').toLowerCase();
      const isSuperAdmin = userRole === 'superadmin' || userRole === 'super_admin' || user.username === 'superadmin';
      const isStoreAdmin = userRole === 'storeadmin' || userRole === 'store_admin';
      if (!isSuperAdmin && !isStoreAdmin && userRole !== 'admin') {
        return res.status(403).json({ error: "Access denied. Only Superadmin and Storeadmin can edit purchase entries." });
      }

      const {
        purchase_id, company_id, supplier_id, bill_no, purchase_date,
        paid_amount, interest_rate, interest_frequency, due_date, bill_doc, items,
        tax_type, round_off, grand_total,
        overall_discount_type, overall_discount_value, overall_discount_scope
      } = req.body;

      const purId = safeInt(purchase_id);
      if (!purId) return res.status(400).json({ error: "purchase_id required" });
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "At least 1 item is required" });
      }

      const updBillCheck = validateAndNormalizeUpload(bill_doc, {
        mode: "doc_or_image",
        allowEmpty: true,
        label: "Supplier invoice attachment"
      });
      if (!updBillCheck.ok) return res.status(400).json({ error: updBillCheck.error });
      const validatedUpdateBillDoc = updBillCheck.value;

      const existingPur = await sql`SELECT * FROM purchases WHERE id = ${purId}`;
      if (existingPur.length === 0) return res.status(404).json({ error: "Purchase entry not found" });

      const compId = safeInt(company_id) || existingPur[0].company_id || safeInt(user.company_id) || 1;
      const supId = safeInt(supplier_id) || existingPur[0].supplier_id;

      // 1. Revert previous stock from old purchase_items
      const oldItems = await sql`SELECT product_id, quantity FROM purchase_items WHERE purchase_id = ${purId}`;
      for (const oldIt of oldItems) {
        if (oldIt.product_id && oldIt.quantity) {
          await sql`UPDATE products SET current_stock = GREATEST(0, current_stock - ${oldIt.quantity}) WHERE id = ${oldIt.product_id}`;
        }
      }

      // 2. Delete old purchase items
      await sql`DELETE FROM purchase_items WHERE purchase_id = ${purId}`;

      // 3. Process updated purchase items & overall supplier discount
      const effectiveTaxType = (tax_type || existingPur[0].tax_type || 'intra').toString().toLowerCase();
      const computed = computePurchaseTotals({
        items,
        taxType: effectiveTaxType,
        overallDiscountType: overall_discount_type !== undefined ? overall_discount_type : (existingPur[0].overall_discount_type || 'flat'),
        overallDiscountValue: overall_discount_value !== undefined ? overall_discount_value : (existingPur[0].overall_discount_value || 0),
        overallDiscountScope: overall_discount_scope !== undefined ? overall_discount_scope : (existingPur[0].overall_discount_scope || 'before_gst'),
        roundOff: round_off !== undefined && round_off !== null ? round_off : (existingPur[0].round_off || 0),
        clientGrandTotal: grand_total
      });

      const {
        isIntra, processedItems, overallDiscountType, overallDiscountValue,
        overallDiscountAmount, overallDiscountTaxAdj, overallDiscountScope,
        calculatedSubtotal, roundOffVal, finalGrandTotal
      } = computed;

      await persistMultiPurchaseLineItems(sql, {
        purId,
        compId,
        supId,
        userId: user.id,
        billNo: bill_no,
        notes: null,
        processedItems,
        recordStockReceiptTx: false
      });

      let paidAmt = finalGrandTotal;
      if (paid_amount !== undefined && paid_amount !== null && paid_amount !== '') {
        paidAmt = parseFloat(paid_amount);
      }
      if (Math.abs(finalGrandTotal - paidAmt) <= 1.00) {
        paidAmt = finalGrandTotal;
      }
      paidAmt = Math.min(finalGrandTotal, Math.max(0, paidAmt));
      const pendingAmt = Math.max(0, finalGrandTotal - paidAmt);
      const pStatus = pendingAmt <= 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'unpaid');
      const intRate = parseFloat(interest_rate || 0);
      const intFreq = (interest_frequency || 'monthly').toString().trim().toLowerCase();

      let finalBillDoc = existingPur[0].attachments_json;
      if (req.body?.clear_bill_doc === true || bill_doc === null) {
        finalBillDoc = null;
      } else if (validatedUpdateBillDoc) {
        finalBillDoc = JSON.stringify([validatedUpdateBillDoc]);
      }

      const updatedPur = await sql`
        UPDATE purchases SET
          company_id = ${compId},
          purchase_invoice_no = ${bill_no || null},
          purchase_date = ${purchase_date ? new Date(purchase_date) : existingPur[0].purchase_date},
          supplier_id = ${supId || null},
          total_amount = ${finalGrandTotal},
          grand_total = ${finalGrandTotal},
          round_off = ${roundOffVal},
          subtotal = ${calculatedSubtotal},
          tax_type = ${isIntra ? 'intra' : 'inter'},
          overall_discount_type = ${overallDiscountType},
          overall_discount_value = ${overallDiscountValue},
          overall_discount_amount = ${overallDiscountAmount},
          overall_discount_tax_adj = ${overallDiscountTaxAdj},
          overall_discount_scope = ${overallDiscountScope},
          paid_amount = ${paidAmt},
          pending_amount = ${pendingAmt},
          payment_status = ${pStatus},
          interest_rate = ${intRate},
          interest_frequency = ${intFreq},
          due_date = ${due_date || null},
          attachments_json = ${finalBillDoc}
        WHERE id = ${purId}
        RETURNING *
      `;

      // Update expense entry if exists
      if (paidAmt > 0) {
        let dealerName = "Supplier Purchase";
        if (supId) {
          const vRes = await sql`SELECT legal_name FROM suppliers WHERE id = ${supId}`;
          if (vRes.length > 0) dealerName = vRes[0].legal_name;
        }
        await ensureExpensesColumns(sql);
        const expReceiptNum = 'EXP-PUR-' + purId;
        const expExists = await sql`SELECT id FROM expenses WHERE receipt_number = ${expReceiptNum} LIMIT 1`;
        if (expExists.length > 0) {
          await sql`
            UPDATE expenses SET
              amount = ${paidAmt},
              dealer_receiver = ${dealerName},
              expense_date = ${purchase_date ? new Date(purchase_date) : new Date()},
              invoice_date = ${purchase_date ? new Date(purchase_date) : null},
              description = ${`Purchase Entry - Bill #${bill_no || 'N/A'}`}
            WHERE id = ${expExists[0].id}
            RETURNING id
          `;
        } else {
          await sql`
            INSERT INTO expenses (
              company_id, expense_date, invoice_date, category, dealer_receiver, amount, payment_mode,
              description, receipt_number, approval_status, created_by
            ) VALUES (
              ${compId}, ${purchase_date ? new Date(purchase_date) : new Date()}, ${purchase_date ? new Date(purchase_date) : null}, 'Inventory Purchase', ${dealerName},
              ${paidAmt}, 'bank', ${`Purchase Entry - Bill #${bill_no || 'N/A'}`},
              ${expReceiptNum}, 'approved', ${user.id}
            )
            RETURNING id
          `;
        }
      }

      return res.status(200).json({
        success: true,
        message: `Purchase Entry Bill #${bill_no || purId} updated successfully with ${items.length} item(s)!`,
        purchase: updatedPur[0]
      });
    }

    else if (action === "view-doc" || action === "document-get") {
      const recId = safeInt(req.query.id);
      if (!recId) return res.status(400).send("Record ID required");

      const docType = String(req.query.type || "purchase").toLowerCase().trim();
      const userCompId = safeInt(user.company_id);
      const isSuperAdmin = (user.role === 'superadmin' || user.role === 'Superadmin');
      const familyCompIds = userCompId ? await resolveFamilyCompIds(sql, userCompId) : [];

      let docData = null;
      let docList = null;
      let fileName = `${docType}-doc-${recId}`;

      if (docType === "supplier") {
        const rows = await sql`
          SELECT opening_balance_doc FROM suppliers 
          WHERE id = ${recId}
            AND (${isSuperAdmin} OR company_id = ${userCompId} OR company_id IS NULL OR (COALESCE(share_across_branches, true) = true AND company_id = ANY(${familyCompIds})))
        `;
        if (!rows || rows.length === 0 || !rows[0].opening_balance_doc) {
          return res.status(404).send("Supplier document not found");
        }
        docData = rows[0].opening_balance_doc;
      } else if (docType === "dealer") {
        const rows = await sql`
          SELECT opening_balance_doc FROM dealers 
          WHERE id = ${recId}
            AND (${isSuperAdmin} OR company_id = ${userCompId} OR company_id IS NULL OR (COALESCE(share_across_branches, true) = true AND company_id = ANY(${familyCompIds})))
        `;
        if (!rows || rows.length === 0 || !rows[0].opening_balance_doc) {
          return res.status(404).send("Dealer document not found");
        }
        docData = rows[0].opening_balance_doc;
      } else if (docType === "transfer") {
        const rows = await sql`
          SELECT receipt_attachment_url, transfer_number FROM inter_branch_transfers
          WHERE id = ${recId}
            AND (${isSuperAdmin} OR from_company_id = ANY(${familyCompIds}) OR to_company_id = ANY(${familyCompIds}))
        `;
        if (!rows || rows.length === 0 || !rows[0].receipt_attachment_url) {
          return res.status(404).send("Transfer receipt document not found");
        }
        docData = rows[0].receipt_attachment_url;
        if (rows[0].transfer_number) fileName = `receipt-${rows[0].transfer_number}`;
      } else if (docType === "entity_ledger") {
        const rows = await sql`
          SELECT attachments_json FROM entity_ledger
          WHERE id = ${recId}
            AND (${isSuperAdmin} OR company_id = ${userCompId} OR company_id = ANY(${familyCompIds}))
        `;
        if (!rows || rows.length === 0 || !rows[0].attachments_json) {
          return res.status(404).send("Ledger attachments not found");
        }
        let docs = [];
        try {
          docs = typeof rows[0].attachments_json === "string" ? JSON.parse(rows[0].attachments_json) : rows[0].attachments_json;
        } catch (e) { docs = []; }
        docList = Array.isArray(docs) ? docs : [];
        const docIdx = safeInt(req.query.index, 0) || 0;
        const picked = docList[docIdx];
        docData = typeof picked === 'object' && picked ? (picked.data || picked.dataUrl || picked.url) : picked;
      } else {
        const rows = await sql`
          SELECT attachments_json FROM purchases 
          WHERE id = ${recId} AND (${isSuperAdmin} OR company_id = ${userCompId} OR company_id = ANY(${familyCompIds}))
        `;
        if (!rows || rows.length === 0 || !rows[0].attachments_json) {
          return res.status(404).send("Purchase document not found");
        }
        let docs = [];
        try {
          docs = typeof rows[0].attachments_json === "string" ? JSON.parse(rows[0].attachments_json) : rows[0].attachments_json;
        } catch (e) {
          docs = [];
        }
        if (!Array.isArray(docs) || docs.length === 0 || !docs[0]) {
          return res.status(404).send("Document content empty");
        }
        docList = docs;
        docData = typeof docs[0] === 'object' && docs[0] ? (docs[0].data || docs[0].dataUrl) : docs[0];
      }

      if (String(req.query.format || '') === 'json') {
        applyNoIndexSecurityHeaders(res, fileName, 'application/json', false);
        return res.status(200).json({ success: true, dataUrl: docData || null, attachments: docList || (docData ? [docData] : []) });
      }

      const parsed = parseStoredDataUrlForDownload(docData, "doc_or_image");
      if (!parsed) {
        return res.status(400).send("Document failed signature verification or invalid format");
      }

      let extension = "bin";
      if (parsed.mime.includes("pdf")) extension = "pdf";
      else if (parsed.mime.includes("png")) extension = "png";
      else if (parsed.mime.includes("webp")) extension = "webp";
      else if (parsed.mime.includes("jpeg")) extension = "jpg";

      const forceDownload = String(req.query.download || '') === '1';
      applyNoIndexSecurityHeaders(res, `${fileName}.${extension}`, parsed.mime, forceDownload);
      return res.status(200).send(parsed.buffer);
    }

    else if (action === "inventory-reports") {
      const type = req.query.type || "current-stock";
      const daysThreshold = safeInt(req.query.days) || 30;
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req).toLowerCase();
      const cId = isAll ? null : (safeInt(compQuery) || safeInt(user.company_id) || 1);
      const repCacheKey = buildReadCacheKey(
        "inventory",
        "inventory-reports",
        { sa: isAll ? 1 : 0, comp: isAll ? "all" : cId },
        { type, days: daysThreshold }
      );

      async function loadRawReport(filterAndPaginateReport, localRes) {

      if (type === "current-stock") {
        const rows = await sql`
          SELECT p.id, p.sku, p.name, p.brand, p.model, p.current_stock, p.min_stock,
                 p.purchase_rate, p.unit_of_measure as unit, p.rack_no,
                 v.legal_name as supplier_name, c.name as company_name
          FROM products p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = true AND (${isAll} OR p.company_id = ${cId})
          ORDER BY p.name ASC
        `;
        return filterAndPaginateReport(rows, (list) => {
          let totalQty = 0, totalVal = 0, lowCount = 0;
          list.forEach(r => {
            totalQty += (r.current_stock || 0);
            totalVal += (r.current_stock || 0) * parseFloat(r.purchase_rate || 0);
            if ((r.current_stock || 0) <= (r.min_stock || 0)) lowCount++;
          });
          return { total_skus: list.length, total_stock_qty: totalQty, total_stock_value: totalVal, low_stock_count: lowCount };
        });
      }

      else if (type === "stock-valuation") {
        const rows = await sql`
          SELECT p.id, p.sku, p.name, p.brand, p.model, p.current_stock, p.purchase_rate,
                 p.selling_rate as selling_price, c.name as company_name
          FROM products p
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = true AND (${isAll} OR p.company_id = ${cId})
          ORDER BY p.name ASC
        `;
        const processed = rows.map(r => {
          const stk = r.current_stock || 0;
          const pRate = parseFloat(r.purchase_rate || 0);
          const sPrice = parseFloat(r.selling_price || 0);
          const costVal = stk * pRate;
          const retailVal = stk * sPrice;
          const margin = retailVal - costVal;
          const marginPct = costVal > 0 ? ((margin / costVal) * 100).toFixed(2) : 0;
          return { ...r, cost_valuation: costVal, retail_valuation: retailVal, potential_margin: margin, margin_percentage: marginPct };
        });
        return filterAndPaginateReport(processed, (list) => {
          let totCostVal = 0, totRetailVal = 0, totMargin = 0;
          list.forEach(r => {
            totCostVal += (r.cost_valuation || 0);
            totRetailVal += (r.retail_valuation || 0);
            totMargin += (r.potential_margin || 0);
          });
          const overallMarginPct = totCostVal > 0 ? ((totMargin / totCostVal) * 100).toFixed(2) : 0;
          return { total_skus: list.length, total_cost_valuation: totCostVal, total_retail_valuation: totRetailVal, total_potential_margin: totMargin, overall_margin_percentage: overallMarginPct };
        });
      }

      else if (type === "low-stock") {
        const rows = await sql`
          SELECT p.id, p.sku, p.name, p.brand, p.model, p.current_stock, p.min_stock, p.purchase_rate,
                 v.legal_name as supplier_name, c.name as company_name
          FROM products p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = true AND p.current_stock <= p.min_stock AND (${isAll} OR p.company_id = ${cId})
          ORDER BY (p.min_stock - p.current_stock) DESC
        `;
        return filterAndPaginateReport(rows, (list) => {
          let totalDeficit = 0, estCost = 0;
          list.forEach(r => {
            const def = Math.max(0, (r.min_stock || 0) - (r.current_stock || 0));
            totalDeficit += def;
            estCost += def * parseFloat(r.purchase_rate || 0);
          });
          return { total_low_items: list.length, total_deficit_units: totalDeficit, estimated_reorder_cost: estCost };
        });
      }

      else if (type === "product-movement") {
        const rows = await sql`
          SELECT t.*, p.name as product_name, p.sku, u.username as user_name, c.name as company_name
          FROM inventory_transactions t
          LEFT JOIN products p ON t.product_id = p.id
          LEFT JOIN users u ON t.performed_by = u.id
          LEFT JOIN companies c ON t.company_id = c.id
          WHERE (${isAll} OR t.company_id = ${cId})
          ORDER BY t.created_at DESC
          LIMIT 500
        `;
        return filterAndPaginateReport(rows, (list) => {
          let inQty = 0, outQty = 0;
          list.forEach(r => {
            if (r.transaction_type === 'receipt' || r.transaction_type === 'in') inQty += Math.abs(r.quantity || 0);
            else outQty += Math.abs(r.quantity || 0);
          });
          return { total_transactions: list.length, total_inward_qty: inQty, total_outward_qty: outQty, net_change: inQty - outQty };
        });
      }

      else if (type === "purchase-register") {
        const rows = await sql`
          SELECT p.id, p.company_id, p.purchase_invoice_no, p.purchase_date, p.supplier_id, p.po_id,
                 p.total_amount, p.gst_amount, p.grand_total, p.payment_status, p.paid_amount, p.pending_amount,
                 p.interest_rate, p.interest_frequency, p.due_date, p.tax_type, p.subtotal,
                 p.overall_discount_type, p.overall_discount_value, p.overall_discount_amount,
                 p.overall_discount_tax_adj, p.overall_discount_scope, p.round_off, p.created_by, p.created_at,
                 p.modified_by, p.modified_by_name, COALESCE(p.modified_at, p.created_at) as modified_at,
                 (p.attachments_json IS NOT NULL AND octet_length(p.attachments_json) > 10) as has_bill_doc,
                 v.legal_name as supplier_name, c.name as company_name, u.username as created_by_name,
                 (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id)::int as items_count
          FROM purchases p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          LEFT JOIN users u ON p.created_by = u.id
          WHERE (${isAll} OR p.company_id = ${cId})
          ORDER BY p.created_at DESC
        `;
        return filterAndPaginateReport(rows, (list) => {
          let totAmt = 0;
          list.forEach(r => totAmt += parseFloat(r.grand_total || r.total_amount || 0));
          return { total_bills: list.length, total_billed_amount: totAmt };
        });
      }

      else if (type === "supplier-purchase") {
        const rows = isAll
          ? await sql`
              SELECT v.id, v.legal_name, v.trade_name, v.gstin, v.phone,
                     COUNT(p.id)::int as total_bills,
                     COALESCE(SUM(p.grand_total), 0) as total_spend,
                     COALESCE(AVG(p.grand_total), 0) as avg_bill_value
              FROM suppliers v
              LEFT JOIN purchases p ON p.supplier_id = v.id
              GROUP BY v.id
              ORDER BY total_spend DESC
            `
          : await sql`
              SELECT v.id, v.legal_name, v.trade_name, v.gstin, v.phone,
                     COUNT(p.id)::int as total_bills,
                     COALESCE(SUM(p.grand_total), 0) as total_spend,
                     COALESCE(AVG(p.grand_total), 0) as avg_bill_value
              FROM suppliers v
              LEFT JOIN purchases p ON p.supplier_id = v.id AND p.company_id = ${cId}
              GROUP BY v.id
              ORDER BY total_spend DESC
            `;
        return filterAndPaginateReport(rows, (list) => {
          let totSpendAll = 0, totBillsAll = 0;
          list.forEach(r => {
            totSpendAll += parseFloat(r.total_spend || 0);
            totBillsAll += parseInt(r.total_bills || 0, 10);
          });
          return { total_suppliers: list.length, total_bills: totBillsAll, total_spend: totSpendAll };
        });
      }

      else if (type === "product-purchase") {
        const rows = await sql`
          SELECT pr.id, pr.sku, pr.name as product_name, pr.brand,
                 COUNT(pi.id)::int as total_purchases_count,
                 COALESCE(SUM(pi.quantity), 0) as total_qty_purchased,
                 COALESCE(SUM(pi.total), 0) as total_spend,
                 COALESCE(AVG(pi.rate), 0) as avg_rate
          FROM products pr
          JOIN purchase_items pi ON pi.product_id = pr.id
          WHERE (${isAll} OR pr.company_id = ${cId})
          GROUP BY pr.id
          ORDER BY total_spend DESC
        `;
        return filterAndPaginateReport(rows, (list) => {
          let totProdQty = 0, totProdSpend = 0;
          list.forEach(r => {
            totProdQty += parseInt(r.total_qty_purchased || 0, 10);
            totProdSpend += parseFloat(r.total_spend || 0);
          });
          return { unique_products_purchased: list.length, total_qty_purchased: totProdQty, total_spend: totProdSpend };
        });
      }

      else if (type === "serial-history") {
        const rows = await sql`
          SELECT t.*, p.name as product_name, p.sku, u.username as user_name
          FROM inventory_transactions t
          LEFT JOIN products p ON t.product_id = p.id
          LEFT JOIN users u ON t.performed_by = u.id
          WHERE (${isAll} OR t.company_id = ${cId})
            AND t.serial_numbers_json IS NOT NULL AND t.serial_numbers_json != ''
          ORDER BY t.created_at DESC
          LIMIT 500
        `;
        return filterAndPaginateReport(rows, (list) => ({ total_serial_logs: list.length }));
      }

      else if (type === "stock-adjustments") {
        const rows = await sql`
          SELECT t.*, p.name as product_name, p.sku, u.username as user_name, c.name as company_name
          FROM inventory_transactions t
          LEFT JOIN products p ON t.product_id = p.id
          LEFT JOIN users u ON t.performed_by = u.id
          LEFT JOIN companies c ON t.company_id = c.id
          WHERE (${isAll} OR t.company_id = ${cId})
            AND (t.transaction_type IN ('adjustment', 'correction', 'manual', 'waste', 'loss', 'damage') OR t.reference_type = 'adjustment')
          ORDER BY t.created_at DESC
        `;
        return filterAndPaginateReport(rows, (list) => {
          let netAdjustedQty = 0;
          list.forEach(r => netAdjustedQty += (r.quantity || 0));
          return { total_adjustment_entries: list.length, net_adjusted_quantity: netAdjustedQty };
        });
      }

      else if (type === "dead-slow-stock") {
        const rows = await sql`
          SELECT p.id, p.sku, p.name, p.brand, p.model, p.current_stock, p.purchase_rate,
                 v.legal_name as supplier_name, c.name as company_name,
                 (p.current_stock * p.purchase_rate) as tied_capital,
                 (SELECT MAX(created_at) FROM inventory_transactions it WHERE it.product_id = p.id) as last_movement_date
          FROM products p
          LEFT JOIN suppliers v ON p.supplier_id = v.id
          LEFT JOIN companies c ON p.company_id = c.id
          WHERE p.is_active = true AND p.current_stock > 0 AND (${isAll} OR p.company_id = ${cId})
            AND (
              (SELECT MAX(created_at) FROM inventory_transactions it WHERE it.product_id = p.id) IS NULL
              OR (SELECT MAX(created_at) FROM inventory_transactions it WHERE it.product_id = p.id) < NOW() - INTERVAL '1 day' * ${daysThreshold}
            )
          ORDER BY tied_capital DESC
        `;
        return filterAndPaginateReport(rows, (list) => {
          let totalTiedCapital = 0, totalSlowStockUnits = 0;
          list.forEach(r => {
            totalTiedCapital += parseFloat(r.tied_capital || 0);
            totalSlowStockUnits += (r.current_stock || 0);
          });
          return { total_dead_skus: list.length, total_slow_units: totalSlowStockUnits, total_tied_capital: totalTiedCapital, days_threshold: daysThreshold };
        });
      }

      else {
        return localRes.status(400).json({ error: "Invalid report type specified" });
      }
      }

      // Cache unfiltered report rows so page changes and instant filter searches hit memory with 0 DB queries
      const cachedRaw = await getOrLoadCached(
        "inventory",
        repCacheKey,
        { ttlMs: 25000, bypass: shouldBypassReadCache(req) },
        async () => {
          let payloadResult = null;
          const resStub = {
            status() { return this; },
            json(obj) { payloadResult = obj; return this; }
          };
          const captureRaw = (rawRows, computeSummary) => {
            payloadResult = { success: true, rawRows, computeSummary };
            return payloadResult;
          };
          const out = await loadRawReport(captureRaw, resStub);
          return payloadResult || out;
        }
      );

      if (!cachedRaw?.payload || !cachedRaw.payload.success) {
        return res.status(400).json({ error: cachedRaw?.payload?.error || "Invalid report type specified" });
      }

      const rawRows = cachedRaw.payload.rawRows || [];
      const computeSummary = cachedRaw.payload.computeSummary;
      const filtered = searchQ ? filterAndRankProductRows(rawRows, searchQ) : rawRows;
      const summary = computeSummary ? computeSummary(filtered) : {};
      const sliced = pg.isPaged ? applyPagedSliceFallback(filtered, pg) : { rows: filtered, pagination: undefined };
      const finalPayload = {
        success: true,
        report: type,
        summary,
        total_unfiltered: rawRows.length,
        data: sliced.rows,
        pagination: sliced.pagination
      };
      return sendCachedJsonResponse(req, res, { payload: finalPayload, etag: null, cacheStatus: cachedRaw.cacheStatus }, { maxAgeSec: 15, swrSec: 30 });
    }

    else {
      return res.status(404).json({ error: `Action '${action}' not recognized` });
    }

  } catch (error) {
    console.error(`api/inventory error [${action}]:`, error);
    const msg = error.message || "Server error";
    const isUserErr = msg.includes("HSN GST Rate Mismatch") || msg.includes("blocked") || msg.includes("required") || msg.includes("invalid");
    return res.status(isUserErr ? 400 : 500).json(safeErrorPayload(isUserErr ? msg : "Server error", error));
  }
});
