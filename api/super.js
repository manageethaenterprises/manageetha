const { getSQL } = require('../shared/db');
const bcrypt = require('bcryptjs');
const { verifySessionToken, revokeUserSessions } = require('../shared/authSession');
const {
  ensureInvoiceSeriesSchema,
  ensureInvoiceCancelColumns,
  normalizePartyType,
  normalizeBillingType,
  makeSeriesKey,
  loadCompanyInvoiceRules,
  resolveInvoiceSeriesRule,
  getCompanyFamilyInfo,
  formatInvoiceNumber,
  getNextFamilyInvoiceNumber,
  resequenceInvoices,
  getIndianFinancialYear
} = require('../shared/companyFamily');
const { ensureMenuCatalogSynced } = require('../shared/menuCatalog');
const { validateAndNormalizeUpload } = require('../shared/uploadSecurity');
const { parsePaginationParams, buildPaginationMeta, normalizeSearchQuery, buildSafeIlikePattern, applyPagedSliceFallback } = require('../shared/pagination');
const { toSafeInt, toSafeDateStr, isSuperadminUser, hasAnyRole, canAccessCompany, safeErrorPayload } = require('../shared/sqlSafety');
const { handleSecurityAdminAction } = require('../shared/securityAdminHandler');
const { SECURITY_ONLY_MENU_KEYS, isAuthorizedSecuritySuperadmin, withRequestMonitor } = require('../shared/securityMonitor');
const { MODULE_AUDIT_TABLES, ensureAuditColumnsForTables, ensureAuditLogsSchema, hydrateActorUsernames } = require('../shared/auditTrail');
const { getModificationAlertConfig, saveModificationAlertConfig } = require('../shared/modificationAlert');
const { safeEmitNotification, normalizePriority } = require('../shared/notificationCenter');

let invoiceColsEnsured = false;
async function ensureCompanyInvoiceColumns(sql) {
  if (invoiceColsEnsured) return;
  try {
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_format_enabled BOOLEAN DEFAULT true;`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_prefix VARCHAR(50);`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_year_format VARCHAR(30) DEFAULT 'FY_SHORT';`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_month_format VARCHAR(20) DEFAULT 'NONE';`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_date_format VARCHAR(20) DEFAULT 'NONE';`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_separator VARCHAR(10) DEFAULT '/';`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_padding_digits INT DEFAULT 4;`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_start_number INT DEFAULT 1;`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_from_date DATE;`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_suffix VARCHAR(50);`;
    await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS invoice_custom_template VARCHAR(150);`;
    invoiceColsEnsured = true;
  } catch (_) {}
}

function getCompanyCodePrefix(companyName) {
  if (!companyName) return "COMP";
  const clean = String(companyName).toUpperCase().replace(/[^A-Z]/g, '');
  if (clean.length >= 4) {
    return clean.slice(0, 4);
  } else if (clean.length > 0) {
    return clean.padEnd(4, 'X');
  }
  return "COMP";
}

async function generateNextEmpCode(sql, companyId) {
  if (!companyId) companyId = 1;
  const compRows = await sql`SELECT name FROM companies WHERE id = ${companyId}`;
  const compName = compRows.length > 0 ? compRows[0].name : "COMP";
  const prefix = getCompanyCodePrefix(compName);
  const fullPrefix = `${prefix}-EMP-`;

  const empCodes = await sql`
    SELECT employee_code FROM employees
    WHERE company_id = ${companyId} AND employee_code IS NOT NULL
  `;

  let maxNum = 0;
  for (const row of empCodes) {
    const code = String(row.employee_code || '').trim();
    const match = code.match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }

  const nextNum = maxNum + 1;
  const paddedNum = String(nextNum).padStart(3, '0');
  return `${fullPrefix}${paddedNum}`;
}

module.exports = withRequestMonitor('super', async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();

  const sql = getSQL();
  const user = await verifySessionToken(req, sql);
  if (!user) return res.status(401).json({ error: 'Unauthorized. Please login.' });
  const action = req.query.action || req.body?.action || 'dashboard-stats';

  try {
    if (!global.__usersCustomMenusMigrated) {
      await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_menus_json TEXT, ADD COLUMN IF NOT EXISTS full_name VARCHAR(150)`.catch(() => {});
      global.__usersCustomMenusMigrated = true;
    }
    await ensureAuditColumnsForTables(sql, 'super', MODULE_AUDIT_TABLES.super);
    await ensureInvoiceCancelColumns(sql);

    if (action && String(action).startsWith('security-')) {
      return await handleSecurityAdminAction(sql, req, res, String(action), user);
    }

    // ═══════════════ 1. DASHBOARD STATS ═══════════════
    if (action === 'dashboard-stats') {
      const isSuper = isSuperadminUser(user);
      const requestedComp = req.query.company_id || user.company_id || (isSuper ? 'all' : '1');
      if (!isSuper && requestedComp && requestedComp !== 'all') {
        const allowed = await canAccessCompany(sql, user, requestedComp, { allowFamily: true });
        if (!allowed) {
          return res.status(403).json({ error: 'Access denied. You can only view dashboard stats for your own company.' });
        }
      }
      const companyId = isSuper ? requestedComp : (requestedComp === 'all' ? String(toSafeInt(user.company_id, 1)) : requestedComp);
      const startDate = toSafeDateStr(req.query.start_date, '1970-01-01');
      const endDate = toSafeDateStr(req.query.end_date, '2099-12-31');

      const cId = companyId !== 'all' ? toSafeInt(companyId) : null;
      const filterCompany = Boolean(cId);

      const startMs = Date.parse(`${startDate}T00:00:00Z`);
      const endMs = Date.parse(`${endDate}T00:00:00Z`);
      const spanDays = (!isNaN(startMs) && !isNaN(endMs)) ? Math.max(0, Math.round((endMs - startMs) / 86400000)) : 365;
      const granularity = spanDays <= 62 ? 'day' : 'month';
      const bucketFmt = granularity === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';

      let companyIds = [];
      if (filterCompany) {
        companyIds = [cId];
        try {
          const children = await sql`SELECT id FROM companies WHERE parent_company_id = ${cId}`;
          children.forEach(c => { if (!companyIds.includes(c.id)) companyIds.push(c.id); });
        } catch (e) {}
      }

      // Run all KPI, company-breakdown, and chart time-series aggregations concurrently
      const [
        salesQuery,
        returnsQuery,
        serviceQuery,
        expenseQuery,
        salaryQuery,
        purchaseQuery,
        capitalQuery,
        companyBreakdown,
        coreSeriesRows,
        extraSeriesRows
      ] = await Promise.all([
        filterCompany
          ? sql`SELECT COALESCE(SUM(grand_total), 0) as total_sales, COUNT(id) as count_sales FROM sales WHERE sale_date BETWEEN ${startDate} AND ${endDate} AND company_id = ANY(${companyIds}) AND COALESCE(cancelled, false) = false`
          : sql`SELECT COALESCE(SUM(grand_total), 0) as total_sales, COUNT(id) as count_sales FROM sales WHERE sale_date BETWEEN ${startDate} AND ${endDate} AND COALESCE(cancelled, false) = false`,
        (filterCompany
          ? sql`SELECT COALESCE(SUM(refund_amount), 0) as total_returns, COUNT(id) as count_returns FROM sales_returns WHERE (return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate})) AND company_id = ANY(${companyIds})`
          : sql`SELECT COALESCE(SUM(refund_amount), 0) as total_returns, COUNT(id) as count_returns FROM sales_returns WHERE return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate})`
        ).catch(() => [{ total_returns: 0, count_returns: 0 }]),
        filterCompany
          ? sql`SELECT COALESCE(SUM(grand_total), 0) as total_service, COUNT(id) as count_services FROM service_jobs WHERE created_at::date BETWEEN ${startDate} AND ${endDate} AND company_id = ANY(${companyIds})`
          : sql`SELECT COALESCE(SUM(grand_total), 0) as total_service, COUNT(id) as count_services FROM service_jobs WHERE created_at::date BETWEEN ${startDate} AND ${endDate}`,
        filterCompany
          ? sql`SELECT COALESCE(SUM(amount), 0) as total_expenses, COUNT(id) as count_expenses FROM expenses WHERE expense_date BETWEEN ${startDate} AND ${endDate} AND company_id = ANY(${companyIds}) AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')`
          : sql`SELECT COALESCE(SUM(amount), 0) as total_expenses, COUNT(id) as count_expenses FROM expenses WHERE expense_date BETWEEN ${startDate} AND ${endDate} AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')`,
        (filterCompany
          ? sql`SELECT COALESCE(SUM(net_salary), 0) as total_salaries FROM payroll WHERE payment_status = 'paid' AND (payment_date BETWEEN ${startDate} AND ${endDate} OR (payment_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate})) AND company_id = ANY(${companyIds})`
          : sql`SELECT COALESCE(SUM(net_salary), 0) as total_salaries FROM payroll WHERE payment_status = 'paid' AND (payment_date BETWEEN ${startDate} AND ${endDate} OR (payment_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}))`
        ).catch(() => [{ total_salaries: 0 }]),
        filterCompany
          ? sql`SELECT COALESCE(SUM(grand_total), 0) as total_purchases FROM purchases WHERE purchase_date BETWEEN ${startDate} AND ${endDate} AND company_id = ANY(${companyIds})`
          : sql`SELECT COALESCE(SUM(grand_total), 0) as total_purchases FROM purchases WHERE purchase_date BETWEEN ${startDate} AND ${endDate}`,
        filterCompany
          ? sql`SELECT COALESCE(SUM(new_value), 0) as current_capital FROM capital_entries WHERE id IN (SELECT MAX(id) FROM capital_entries GROUP BY company_id) AND company_id = ANY(${companyIds})`
          : sql`SELECT COALESCE(SUM(new_value), 0) as current_capital FROM capital_entries WHERE id IN (SELECT MAX(id) FROM capital_entries GROUP BY company_id)`,
        (isSuper && companyId === 'all')
          ? sql`
              SELECT c.id, c.name, c.city,
                     c.modified_by,
                     COALESCE(NULLIF(CASE WHEN c.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(c.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                     COALESCE(c.modified_at, c.created_at) as modified_at,
                     COALESCE(s.total_sales, 0) as sales,
                     COALESCE(ret.total_returns, 0) as returns,
                     COALESCE(e.total_expenses, 0) as expenses,
                     COALESCE(srv.total_service, 0) as services
              FROM companies c
              LEFT JOIN users u_mod ON u_mod.id = c.modified_by
              LEFT JOIN (
                SELECT company_id, SUM(grand_total) as total_sales FROM sales
                WHERE sale_date BETWEEN ${startDate} AND ${endDate} AND COALESCE(cancelled, false) = false GROUP BY company_id
              ) s ON c.id = s.company_id
              LEFT JOIN (
                SELECT company_id, SUM(refund_amount) as total_returns FROM sales_returns
                WHERE return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}) GROUP BY company_id
              ) ret ON c.id = ret.company_id
              LEFT JOIN (
                SELECT company_id, SUM(amount) as total_expenses FROM expenses
                WHERE expense_date BETWEEN ${startDate} AND ${endDate}
                  AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')
                GROUP BY company_id
              ) e ON c.id = e.company_id
              LEFT JOIN (
                SELECT company_id, SUM(grand_total) as total_service FROM service_jobs
                WHERE created_at::date BETWEEN ${startDate} AND ${endDate} GROUP BY company_id
              ) srv ON c.id = srv.company_id
              WHERE c.is_active = true
              ORDER BY c.name
            `
          : sql`
              SELECT c.id, c.name, c.city,
                     c.modified_by,
                     COALESCE(NULLIF(CASE WHEN c.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(c.modified_by_name) END, ''), u_mod.username) as modified_by_name,
                     COALESCE(c.modified_at, c.created_at) as modified_at,
                     COALESCE(s.total_sales, 0) as sales,
                     COALESCE(ret.total_returns, 0) as returns,
                     COALESCE(e.total_expenses, 0) as expenses,
                     COALESCE(srv.total_service, 0) as services
              FROM companies c
              LEFT JOIN users u_mod ON u_mod.id = c.modified_by
              LEFT JOIN (
                SELECT company_id, SUM(grand_total) as total_sales FROM sales
                WHERE sale_date BETWEEN ${startDate} AND ${endDate} AND COALESCE(cancelled, false) = false GROUP BY company_id
              ) s ON c.id = s.company_id
              LEFT JOIN (
                SELECT company_id, SUM(refund_amount) as total_returns FROM sales_returns
                WHERE return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}) GROUP BY company_id
              ) ret ON c.id = ret.company_id
              LEFT JOIN (
                SELECT company_id, SUM(amount) as total_expenses FROM expenses
                WHERE expense_date BETWEEN ${startDate} AND ${endDate}
                  AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')
                GROUP BY company_id
              ) e ON c.id = e.company_id
              LEFT JOIN (
                SELECT company_id, SUM(grand_total) as total_service FROM service_jobs
                WHERE created_at::date BETWEEN ${startDate} AND ${endDate} GROUP BY company_id
              ) srv ON c.id = srv.company_id
              WHERE c.id = ANY(${companyIds})
              ORDER BY c.name
            `,
        (sql`
          SELECT bucket,
                 SUM(sales)::numeric(15,2) as sales,
                 SUM(services)::numeric(15,2) as services,
                 SUM(expenses)::numeric(15,2) as expenses,
                 SUM(purchases)::numeric(15,2) as purchases
          FROM (
            SELECT TO_CHAR(sale_date::date, ${bucketFmt}) as bucket, SUM(grand_total) as sales, 0::numeric as services, 0::numeric as expenses, 0::numeric as purchases
            FROM sales
            WHERE sale_date IS NOT NULL AND sale_date BETWEEN ${startDate} AND ${endDate}
              AND COALESCE(cancelled, false) = false
              AND (${!filterCompany} OR company_id = ANY(${companyIds}))
            GROUP BY 1
            UNION ALL
            SELECT TO_CHAR(created_at::date, ${bucketFmt}) as bucket, 0::numeric, SUM(grand_total), 0::numeric, 0::numeric
            FROM service_jobs
            WHERE created_at IS NOT NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}
              AND (${!filterCompany} OR company_id = ANY(${companyIds}))
            GROUP BY 1
            UNION ALL
            SELECT TO_CHAR(expense_date::date, ${bucketFmt}) as bucket, 0::numeric, 0::numeric, SUM(amount), 0::numeric
            FROM expenses
            WHERE expense_date IS NOT NULL AND expense_date BETWEEN ${startDate} AND ${endDate}
              AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')
              AND (${!filterCompany} OR company_id = ANY(${companyIds}))
            GROUP BY 1
            UNION ALL
            SELECT TO_CHAR(purchase_date::date, ${bucketFmt}) as bucket, 0::numeric, 0::numeric, 0::numeric, SUM(grand_total)
            FROM purchases
            WHERE purchase_date IS NOT NULL AND purchase_date BETWEEN ${startDate} AND ${endDate}
              AND (${!filterCompany} OR company_id = ANY(${companyIds}))
            GROUP BY 1
          ) core_streams
          WHERE bucket IS NOT NULL
          GROUP BY bucket
          ORDER BY bucket ASC
        `).catch(() => []),
        (sql`
          SELECT bucket,
                 SUM(returns)::numeric(15,2) as returns,
                 SUM(salaries)::numeric(15,2) as salaries
          FROM (
            SELECT TO_CHAR(COALESCE(return_date::date, created_at::date), ${bucketFmt}) as bucket, SUM(refund_amount) as returns, 0::numeric as salaries
            FROM sales_returns
            WHERE (return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}))
              AND (${!filterCompany} OR company_id = ANY(${companyIds}))
            GROUP BY 1
            UNION ALL
            SELECT TO_CHAR(COALESCE(payment_date::date, created_at::date), ${bucketFmt}) as bucket, 0::numeric, SUM(net_salary)
            FROM payroll
            WHERE payment_status = 'paid'
              AND (payment_date BETWEEN ${startDate} AND ${endDate} OR (payment_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}))
              AND (${!filterCompany} OR company_id = ANY(${companyIds}))
            GROUP BY 1
          ) extra_streams
          WHERE bucket IS NOT NULL
          GROUP BY bucket
          ORDER BY bucket ASC
        `).catch(() => [])
      ]);

      const totalSalesGross = parseFloat(salesQuery[0].total_sales || 0);
      const totalReturnsAmt = parseFloat(returnsQuery[0].total_returns || 0);
      const netSales = totalSalesGross - totalReturnsAmt;
      const totalRevenue = netSales + parseFloat(serviceQuery[0].total_service || 0);
      const totalOutflow = parseFloat(expenseQuery[0].total_expenses || 0) + parseFloat(salaryQuery[0].total_salaries || 0) + parseFloat(purchaseQuery[0].total_purchases || 0);
      const netProfit = totalRevenue - totalOutflow;

      // Merge core & optional trend buckets chronologically
      const seriesMap = new Map();
      const upsertBucket = (b) => {
        if (!b) return null;
        if (!seriesMap.has(b)) {
          seriesMap.set(b, { bucket: b, sales: 0, services: 0, returns: 0, expenses: 0, salaries: 0, purchases: 0 });
        }
        return seriesMap.get(b);
      };
      (Array.isArray(coreSeriesRows) ? coreSeriesRows : []).forEach(r => {
        const entry = upsertBucket(r.bucket);
        if (!entry) return;
        entry.sales += parseFloat(r.sales || 0);
        entry.services += parseFloat(r.services || 0);
        entry.expenses += parseFloat(r.expenses || 0);
        entry.purchases += parseFloat(r.purchases || 0);
      });
      (Array.isArray(extraSeriesRows) ? extraSeriesRows : []).forEach(r => {
        const entry = upsertBucket(r.bucket);
        if (!entry) return;
        entry.returns += parseFloat(r.returns || 0);
        entry.salaries += parseFloat(r.salaries || 0);
      });

      const chartSeries = Array.from(seriesMap.values())
        .sort((a, b) => a.bucket.localeCompare(b.bucket))
        .map(item => {
          const inflow = (item.sales - item.returns) + item.services;
          const outflow = item.expenses + item.salaries + item.purchases;
          return {
            ...item,
            inflow,
            outflow,
            net: inflow - outflow
          };
        });

      return res.status(200).json({
        success: true,
        stats: {
          total_sales: totalSalesGross,
          count_sales: parseInt(salesQuery[0].count_sales || 0),
          total_returns: totalReturnsAmt,
          count_returns: parseInt(returnsQuery[0].count_returns || 0),
          net_sales: netSales,
          total_service: parseFloat(serviceQuery[0].total_service || 0),
          count_services: parseInt(serviceQuery[0].count_services || 0),
          total_expenses: parseFloat(expenseQuery[0].total_expenses || 0),
          total_salaries: parseFloat(salaryQuery[0].total_salaries || 0),
          total_purchases: parseFloat(purchaseQuery[0].total_purchases || 0),
          total_revenue: totalRevenue,
          total_outflow: totalOutflow,
          net_profit: netProfit,
          is_loss: netProfit < 0,
          current_capital: parseFloat(capitalQuery[0].current_capital || 0),
        },
        company_breakdown: companyBreakdown,
        chart_series: chartSeries,
        chart_meta: { granularity, start_date: startDate, end_date: endDate }
      });
    }

    // ═══════════════ 2. COMPANIES CRUD ═══════════════
    else if (action === 'companies-list') {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = buildSafeIlikePattern(req);

      if (user.role === 'superadmin') {
        let totalCount = 0;
        let parentOptions = undefined;
        if (pg.isPaged) {
          const [cntRows, pRows] = await Promise.all([
            sql`
              SELECT COUNT(*)::int as total
              FROM companies c
              LEFT JOIN companies p ON c.parent_company_id = p.id
              WHERE (${searchPat === null} OR COALESCE(c.name, '') ILIKE ${searchPat} OR COALESCE(c.gstin, '') ILIKE ${searchPat} OR COALESCE(c.city, '') ILIKE ${searchPat})
            `,
            sql`SELECT id, name, gstin FROM companies WHERE parent_company_id IS NULL ORDER BY id ASC`
          ]);
          totalCount = cntRows[0]?.total || 0;
          parentOptions = pRows;
        }
        const rows = await sql`
          SELECT c.*, p.name as parent_name, u_mod.username as modified_by_username
          FROM companies c
          LEFT JOIN companies p ON c.parent_company_id = p.id
          LEFT JOIN users u_mod ON u_mod.id = c.modified_by
          WHERE (${searchPat === null} OR COALESCE(c.name, '') ILIKE ${searchPat} OR COALESCE(c.gstin, '') ILIKE ${searchPat} OR COALESCE(c.city, '') ILIKE ${searchPat})
          ORDER BY c.id ASC
          LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
        `;
        hydrateActorUsernames(rows);
        return res.status(200).json({
          success: true,
          companies: rows,
          parent_options: parentOptions,
          pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
        });
      }

      let rows = [];
      if (user.company_id) {
        const userCompId = toSafeInt(user.company_id);
        if (userCompId) {
          rows = await sql`
            WITH target AS (
              SELECT id, parent_company_id, gstin FROM companies WHERE id = ${userCompId}
            )
            SELECT c.*, p.name as parent_name, u_mod.username as modified_by_username
            FROM companies c
            LEFT JOIN companies p ON c.parent_company_id = p.id
            LEFT JOIN users u_mod ON u_mod.id = c.modified_by
            CROSS JOIN target t
            WHERE c.id = COALESCE(t.parent_company_id, t.id)
               OR c.parent_company_id = COALESCE(t.parent_company_id, t.id)
               OR (NULLIF(TRIM(COALESCE(t.gstin, '')), '') IS NOT NULL AND c.gstin IS NOT NULL AND c.gstin != '' AND LOWER(TRIM(c.gstin)) = LOWER(TRIM(t.gstin)))
            ORDER BY c.id ASC
          `;
        }
      }
      hydrateActorUsernames(rows);
      const qLower = searchQ.toLowerCase();
      const filteredRows = qLower
        ? rows.filter(r => (r.name || '').toLowerCase().includes(qLower) || (r.gstin || '').toLowerCase().includes(qLower) || (r.city || '').toLowerCase().includes(qLower))
        : rows;
      const sliced = pg.isPaged ? applyPagedSliceFallback(filteredRows, pg) : { rows: filteredRows, pagination: undefined };
      const parentOptions = pg.isPaged ? rows.filter(c => !c.parent_company_id).map(c => ({ id: c.id, name: c.name, gstin: c.gstin })) : undefined;
      return res.status(200).json({
        success: true,
        companies: sliced.rows,
        parent_options: parentOptions,
        pagination: sliced.pagination
      });
    }

    else if (action === 'company-create') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const {
        name, trade_name, parent_company_id, gstin, pan, hsn_code, website, address, city, state, state_code,
        pincode, phone, email, logo_data, bank_name, bank_account, bank_ifsc, bank_branch,
        capital_editable, inventory_add_control
      } = req.body;

      if (!name) return res.status(400).json({ error: 'Company name is required' });

      let finalParentId = parent_company_id ? parseInt(parent_company_id) : null;
      let finalGstin = gstin ? gstin.trim().toUpperCase() : null;
      let finalPan = pan ? pan.trim().toUpperCase() : null;

      if (finalParentId) {
        const parentComp = await sql`SELECT gstin, pan, state, state_code FROM companies WHERE id = ${finalParentId}`;
        if (parentComp && parentComp.length > 0) {
          if (parentComp[0].gstin) finalGstin = parentComp[0].gstin;
          if (parentComp[0].pan) finalPan = parentComp[0].pan;
          else if (finalGstin && finalGstin.length >= 12) finalPan = finalGstin.substring(2, 12);
        }
      }

      const logoCheck = validateAndNormalizeUpload(logo_data, { mode: 'image', allowEmpty: true, label: 'Company logo' });
      if (!logoCheck.ok) return res.status(400).json({ error: logoCheck.error });

      const newComp = await sql`
        INSERT INTO companies (
          name, trade_name, parent_company_id, gstin, pan, hsn_code, website, address, city, state, state_code,
          pincode, phone, email, logo_data, bank_name, bank_account, bank_ifsc, bank_branch,
          capital_editable, inventory_add_control
        ) VALUES (
          ${name}, ${trade_name || null}, ${finalParentId},
          ${finalGstin}, ${finalPan}, ${hsn_code || null}, ${website || 'https://manageetha.in'}, ${address || null}, ${city || null}, ${state || null}, ${state_code || null},
          ${pincode || null}, ${phone || null}, ${email || null}, ${logoCheck.value},
          ${bank_name || null}, ${bank_account || null}, ${bank_ifsc || null}, ${bank_branch || null},
          ${capital_editable !== undefined ? capital_editable : true}, ${inventory_add_control || '["storeadmin","superadmin"]'}
        )
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: newComp[0]?.id || null,
        companyName: newComp[0]?.name || name,
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "superadmin",
        category: "company_created",
        icon: "🏢",
        title: `New Company / Branch Created: ${name}`,
        message: `${user.username} added ${finalParentId ? "branch" : "company"} "${name}".`,
        targetRoute: "sa_companies",
        referenceType: "companies",
        referenceId: newComp[0]?.id
      });

      return res.status(200).json({ success: true, company: newComp[0], message: 'Company created successfully' });
    }

    else if (action === 'company-update') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const { id } = req.query;
      if (!id) return res.status(400).json({ error: 'Company ID required' });

      const {
        name, trade_name, parent_company_id, gstin, pan, hsn_code, website, address, city, state, state_code,
        pincode, phone, email, logo_data, bank_name, bank_account, bank_ifsc, bank_branch,
        capital_editable, inventory_add_control, is_active
      } = req.body;

      let finalParentId = parent_company_id ? parseInt(parent_company_id) : null;
      let finalGstin = gstin ? gstin.trim().toUpperCase() : null;
      let finalPan = pan ? pan.trim().toUpperCase() : null;

      if (finalParentId) {
        const parentComp = await sql`SELECT gstin, pan, state, state_code FROM companies WHERE id = ${finalParentId}`;
        if (parentComp && parentComp.length > 0) {
          if (parentComp[0].gstin) finalGstin = parentComp[0].gstin;
          if (parentComp[0].pan) finalPan = parentComp[0].pan;
          else if (finalGstin && finalGstin.length >= 12) finalPan = finalGstin.substring(2, 12);
        }
      }

      let existingCompLogo = null;
      try {
        const curRows = await sql`SELECT logo_data FROM companies WHERE id = ${parseInt(id)}`;
        existingCompLogo = curRows[0]?.logo_data ?? null;
      } catch (_) {}
      let finalLogoData = existingCompLogo;
      if (logo_data !== undefined) {
        const logoCheck = validateAndNormalizeUpload(logo_data, { mode: 'image', allowEmpty: true, label: 'Company logo' });
        if (!logoCheck.ok) return res.status(400).json({ error: logoCheck.error });
        finalLogoData = logoCheck.value;
      }

      const updated = await sql`
        UPDATE companies SET
          name = ${name},
          trade_name = ${trade_name || null},
          parent_company_id = ${finalParentId},
          gstin = ${finalGstin},
          pan = ${finalPan},
          hsn_code = ${hsn_code || null},
          website = ${website || 'https://manageetha.in'},
          address = ${address || null},
          city = ${city || null},
          state = ${state || null},
          state_code = ${state_code || null},
          pincode = ${pincode || null},
          phone = ${phone || null},
          email = ${email || null},
          logo_data = ${finalLogoData},
          bank_name = ${bank_name || null},
          bank_account = ${bank_account || null},
          bank_ifsc = ${bank_ifsc || null},
          bank_branch = ${bank_branch || null},
          capital_editable = ${capital_editable !== undefined ? capital_editable : true},
          inventory_add_control = ${typeof inventory_add_control === 'object' ? JSON.stringify(inventory_add_control) : (inventory_add_control || '["storeadmin","superadmin"]')},
          is_active = ${is_active !== undefined ? is_active : true}
        WHERE id = ${parseInt(id)}
        RETURNING *
      `;

      return res.status(200).json({ success: true, company: updated[0], message: 'Company updated successfully' });
    }

    else if (action === 'capital-toggle') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const { company_id, capital_editable } = req.body;
      if (!company_id) return res.status(400).json({ error: 'Company ID required' });

      await sql`
        UPDATE companies SET capital_editable = ${capital_editable} WHERE id = ${parseInt(company_id)} RETURNING id
      `;

      return res.status(200).json({
        success: true,
        message: `Capital editing ${capital_editable ? 'enabled' : 'disabled'} for company`
      });
    }

    else if (action === 'get-modification-alert-config') {
      if (user.role !== 'superadmin' && String(user.username || '').toLowerCase().trim() !== 'superadmin') {
        return res.status(403).json({ error: 'Superadmin access required' });
      }
      const cfg = await getModificationAlertConfig(sql);
      return res.status(200).json({ success: true, ...cfg });
    }

    else if (action === 'save-modification-alert-config') {
      if (user.role !== 'superadmin' && String(user.username || '').toLowerCase().trim() !== 'superadmin') {
        return res.status(403).json({ error: 'Superadmin access required' });
      }
      const alertEmail = req.body?.alert_email ?? req.body?.modification_alert_email;
      const alwaysCc = req.body?.always_cc_alert_email ?? req.body?.always_notify_alert_email;
      try {
        const cfg = await saveModificationAlertConfig(sql, {
          alertEmail,
          alwaysCcAlertEmail: alwaysCc === true || alwaysCc === 'true',
          actorUser: user
        });
        await safeEmitNotification(sql, {
          companyId: null,
          includeSuperadmins: true,
          excludeActor: true,
          actorUser: user,
          priority: "low",
          module: "superadmin",
          category: "alert_config_updated",
          icon: "⚙️",
          title: "Modification Alert Email Updated",
          message: `Alert email updated to ${cfg.alert_email} (Always CC: ${cfg.always_cc_alert_email ? "Yes" : "No"}).`,
          targetRoute: "sa_controls"
        });
        return res.status(200).json({
          success: true,
          message: `Modification notification email saved (${cfg.alert_email})`,
          ...cfg
        });
      } catch (cfgErr) {
        return res.status(cfgErr.statusCode || 400).json({ error: cfgErr.message });
      }
    }

    else if (action === 'get-payment-terms') {
      const companyId = req.query.company_id || user.company_id || 1;
      const cId = !isNaN(parseInt(companyId)) ? parseInt(companyId) : 1;
      let terms = [];
      let parentTerms = [];
      try {
        terms = await sql`SELECT * FROM company_payment_terms WHERE company_id = ${cId} ORDER BY payment_mode ASC`;
        const pComp = await sql`SELECT parent_company_id FROM companies WHERE id = ${cId}`;
        if (pComp[0]?.parent_company_id) {
          parentTerms = await sql`SELECT * FROM company_payment_terms WHERE company_id = ${parseInt(pComp[0].parent_company_id)} ORDER BY payment_mode ASC`;
        }
      } catch (_) {}
      return res.status(200).json({ success: true, company_id: cId, terms, parent_terms: parentTerms });
    }

    else if (action === 'save-payment-terms') {
      if (user.role !== 'superadmin' && user.role !== 'accountant') {
        return res.status(403).json({ error: 'Superadmin or Accountant access required' });
      }
      const { company_id, payment_mode, terms_text, terms_list } = req.body;
      const requestedCId = parseInt(company_id || user.company_id || 1);
      const cId = user.role === 'superadmin' ? requestedCId : (user.company_id ? parseInt(user.company_id) : requestedCId);

      try {
        await sql`
          CREATE TABLE IF NOT EXISTS company_payment_terms (
            id SERIAL PRIMARY KEY,
            company_id INT REFERENCES companies(id) ON DELETE CASCADE,
            payment_mode VARCHAR(50) NOT NULL,
            terms_text TEXT,
            updated_at TIMESTAMP DEFAULT NOW(),
            UNIQUE(company_id, payment_mode)
          )
        `;
      } catch (_) {}

      const entries = Array.isArray(terms_list) && terms_list.length > 0
        ? terms_list.filter(it => it && it.payment_mode).map(it => ({
            payment_mode: String(it.payment_mode).toLowerCase().trim(),
            terms_text: it.terms_text !== undefined && it.terms_text !== null ? String(it.terms_text) : ''
          }))
        : (payment_mode ? [{
            payment_mode: String(payment_mode).toLowerCase().trim(),
            terms_text: terms_text !== undefined && terms_text !== null ? String(terms_text) : ''
          }] : []);

      if (entries.length === 0) return res.status(400).json({ error: 'payment_mode or terms_list required' });

      await sql`
        INSERT INTO company_payment_terms (company_id, payment_mode, terms_text, updated_at)
        SELECT ${cId}, v.payment_mode, v.terms_text, NOW()
        FROM unnest(
          ${entries.map(e => e.payment_mode)}::text[],
          ${entries.map(e => e.terms_text)}::text[]
        ) AS v(payment_mode, terms_text)
        ON CONFLICT (company_id, payment_mode) DO UPDATE SET
          terms_text = EXCLUDED.terms_text,
          updated_at = NOW()
        RETURNING id
      `;

      const savedTerms = await sql`SELECT * FROM company_payment_terms WHERE company_id = ${cId} ORDER BY payment_mode ASC`;
      return res.status(200).json({
        success: true,
        terms: savedTerms,
        message: entries.length > 1
          ? `Payment terms saved across ${entries.length} payment modes!`
          : `Payment terms updated for ${entries[0].payment_mode.toUpperCase()}`
      });
    }

    // ═══════════════ INVOICE NUMBER & FORMAT CONFIGURATION ═══════════════
    else if (action === 'get-company-invoice-format') {
      try {
        const companyId = req.query.company_id || req.body?.company_id || user.company_id || 1;
        const cId = !isNaN(parseInt(companyId)) ? parseInt(companyId) : 1;
        const reqPartyType = normalizePartyType(req.query.party_type || req.body?.party_type || 'all');
        const reqBillingType = normalizeBillingType(req.query.billing_type || req.body?.billing_type || 'all');
        const reqSeriesKey = makeSeriesKey(reqPartyType, reqBillingType);

        // Auto-migrate schema if needed (once per server cold start)
        try {
          await ensureCompanyInvoiceColumns(sql);
          await ensureInvoiceSeriesSchema(sql);
        } catch (migErr) {
          console.warn("Invoice schema migration notice:", migErr.message);
        }

        const compRows = await sql`SELECT * FROM companies WHERE id = ${cId}`;
        if (compRows.length === 0) return res.status(404).json({ error: 'Company entity not found' });
        const c = compRows[0];

        // Get family info (multi-branch sharing parent or GSTIN)
        const familyInfo = await getCompanyFamilyInfo(sql, cId);
        const isChild = Boolean(familyInfo?.rootParentId && familyInfo.rootParentId !== cId);

        const loaded = await loadCompanyInvoiceRules(sql, cId, familyInfo);
        const allRules = loaded.rules || [];

        const exactRule = allRules.find(r => r.series_key === reqSeriesKey && !r.is_default_fallback) || null;
        const resolvedRule = resolveInvoiceSeriesRule(allRules, reqPartyType, reqBillingType, reqBillingType === 'Custom Invoice')
          || allRules.find(r => r.series_key === 'all::all')
          || c;

        let fromDateClean = '2026-04-01';
        if (resolvedRule && resolvedRule.invoice_from_date) {
          try {
            const d = new Date(resolvedRule.invoice_from_date);
            if (!isNaN(d.getTime())) fromDateClean = d.toISOString().split('T')[0];
          } catch (_) {}
        }

        const settings = {
          company_id: c.id,
          company_name: c.name,
          company_gstin: c.gstin || '',
          party_type: reqPartyType,
          billing_type: reqBillingType,
          series_key: reqSeriesKey,
          series_name: exactRule ? (exactRule.series_name || '') : '',
          exact_rule_exists: Boolean(exactRule) || (reqSeriesKey === 'all::all'),
          resolved_from_key: resolvedRule?.series_key || 'all::all',
          resolved_from_label: resolvedRule?.match_scope_label || 'Company Default Series',
          invoice_format_enabled: resolvedRule.invoice_format_enabled !== false,
          invoice_prefix: resolvedRule.invoice_prefix !== null && resolvedRule.invoice_prefix !== undefined ? resolvedRule.invoice_prefix : '',
          invoice_separator: resolvedRule.invoice_separator !== undefined && resolvedRule.invoice_separator !== null ? resolvedRule.invoice_separator : '/',
          invoice_year_format: resolvedRule.invoice_year_format !== undefined && resolvedRule.invoice_year_format !== null ? resolvedRule.invoice_year_format : 'NONE',
          invoice_month_format: resolvedRule.invoice_month_format || 'NONE',
          invoice_date_format: resolvedRule.invoice_date_format || 'NONE',
          invoice_padding_digits: resolvedRule.invoice_padding_digits !== null && resolvedRule.invoice_padding_digits !== undefined ? parseInt(resolvedRule.invoice_padding_digits, 10) : 0,
          invoice_start_number: resolvedRule.invoice_start_number !== null && resolvedRule.invoice_start_number !== undefined ? parseInt(resolvedRule.invoice_start_number, 10) : 1,
          invoice_from_date: fromDateClean,
          invoice_suffix: resolvedRule.invoice_suffix || '',
          invoice_custom_template: resolvedRule.invoice_custom_template || ''
        };

        // Get next sequence and formatted preview for THIS exact rule selection
        let invNo = "1";
        let nextSeq = settings.invoice_start_number || 1;
        try {
          const resSeq = await getNextFamilyInvoiceNumber(sql, cId, new Date(), {
            partyType: reqPartyType,
            billingType: reqBillingType,
            isCustom: reqBillingType === 'Custom Invoice'
          });
          if (resSeq) {
            invNo = resSeq.invNo;
            nextSeq = resSeq.nextSeq;
          }
        } catch (seqErr) {
          console.warn("Next sequence calculation warning:", seqErr.message);
        }

        const charCount = invNo ? invNo.length : 0;
        const isGstCompliant = charCount <= 16;

        const targetCompIds = (familyInfo?.familyCompIds && familyInfo.familyCompIds.length > 0)
          ? familyInfo.familyCompIds.map(x => parseInt(x))
          : [cId];

        // Build summary of ALL active series rules concurrently
        const allRulesSummary = await Promise.all(allRules.map(async (r) => {
          let rFromDate = '2026-04-01';
          if (r.invoice_from_date) {
            try {
              const rd = new Date(r.invoice_from_date);
              if (!isNaN(rd.getTime())) rFromDate = rd.toISOString().split('T')[0];
            } catch (_) {}
          }
          let rNextPreview = formatInvoiceNumber(r, r.invoice_start_number || 1, new Date(), c.name);
          let rNextSeq = r.invoice_start_number || 1;
          let rCount = 0;

          const countPromise = (r.series_key === 'all::all')
            ? sql`
                SELECT COUNT(*)::int as count FROM invoices
                WHERE company_id = ANY(${targetCompIds})
                  AND (series_key IS NULL OR series_key = '' OR series_key = 'all::all')
                  AND (invoice_date >= ${rFromDate} OR created_at >= ${rFromDate})
              `.catch(() => [{ count: 0 }])
            : sql`
                SELECT COUNT(*)::int as count FROM invoices
                WHERE company_id = ANY(${targetCompIds})
                  AND series_key = ${r.series_key}
                  AND (invoice_date >= ${rFromDate} OR created_at >= ${rFromDate})
              `.catch(() => [{ count: 0 }]);

          const [seqRes, cntR] = await Promise.all([
            getNextFamilyInvoiceNumber(sql, cId, new Date(), {
              forcedSeriesKey: r.series_key,
              partyType: r.party_type,
              billingType: r.billing_type,
              isCustom: r.billing_type === 'Custom Invoice'
            }).catch(() => null),
            countPromise
          ]);

          if (seqRes) {
            rNextPreview = seqRes.invNo;
            rNextSeq = seqRes.nextSeq;
          }
          rCount = cntR?.[0]?.count || 0;

          return {
            id: r.id || null,
            series_key: r.series_key,
            party_type: r.party_type,
            billing_type: r.billing_type,
            series_name: r.series_name || '',
            invoice_prefix: r.invoice_prefix || '',
            invoice_separator: r.invoice_separator || '/',
            invoice_year_format: r.invoice_year_format || 'NONE',
            invoice_month_format: r.invoice_month_format || 'NONE',
            invoice_date_format: r.invoice_date_format || 'NONE',
            invoice_padding_digits: r.invoice_padding_digits ?? 0,
            invoice_start_number: r.invoice_start_number ?? 1,
            invoice_from_date: rFromDate,
            invoice_suffix: r.invoice_suffix || '',
            invoice_custom_template: r.invoice_custom_template || '',
            preview_invoice_no: rNextPreview,
            next_seq: rNextSeq,
            active_count: rCount,
            is_default: r.series_key === 'all::all'
          };
        }));

        // Active invoices count on/after from_date for selected rule
        let activeCount = 0;
        try {
          if (reqSeriesKey === 'all::all') {
            const countRows = await sql`
              SELECT COUNT(*)::int as count FROM invoices 
              WHERE company_id = ANY(${targetCompIds})
                AND (series_key IS NULL OR series_key = '' OR series_key = 'all::all')
                AND (invoice_date >= ${settings.invoice_from_date} OR created_at >= ${settings.invoice_from_date})
            `;
            activeCount = countRows[0]?.count || 0;
          } else {
            const countRows = await sql`
              SELECT COUNT(*)::int as count FROM invoices 
              WHERE company_id = ANY(${targetCompIds})
                AND series_key = ${reqSeriesKey}
                AND (invoice_date >= ${settings.invoice_from_date} OR created_at >= ${settings.invoice_from_date})
            `;
            activeCount = countRows[0]?.count || 0;
          }
        } catch (_) {}

        // Sibling / Child branch details for UI multi-branch info
        let siblingComps = [];
        try {
          siblingComps = await sql`
            SELECT id, name, city, gstin, parent_company_id FROM companies 
            WHERE id = ANY(${targetCompIds})
            ORDER BY id ASC
          `;
        } catch (_) {}

        // Fetch recent invoices across the family with party & billing context
        let recentInvoices = [];
        try {
          recentInvoices = await sql`
            SELECT i.id, i.company_id, i.sale_id, i.invoice_number, i.invoice_date, i.grand_total, i.created_at,
                   i.series_key,
                   COALESCE(i.party_type, s.party_type, 'customer') as party_type,
                   COALESCE(i.billing_type, s.supply_type, 'Direct Sale') as billing_type
            FROM invoices i
            LEFT JOIN sales s ON i.sale_id = s.id
            WHERE i.company_id = ANY(${targetCompIds}) AND i.invoice_number IS NOT NULL AND i.invoice_number != ''
            ORDER BY i.id DESC LIMIT 10
          `;
        } catch (_) {}

        return res.status(200).json({
          success: true,
          settings,
          all_rules: allRulesSummary,
          next_seq: nextSeq,
          preview_invoice_no: invNo,
          char_count: charCount,
          is_gst_compliant: isGstCompliant,
          active_invoices_count: activeCount,
          recent_invoices: recentInvoices,
          family_info: {
            root_parent_id: familyInfo.rootParentId,
            root_name: familyInfo.rootName,
            shared_gstin: familyInfo.sharedGstin,
            is_multi_branch: targetCompIds.length > 1,
            family_branches: siblingComps,
            is_inherited: isChild
          }
        });
      } catch (err) {
        console.error("get-company-invoice-format error:", err);
        return res.status(500).json({ error: "Failed to load company invoice settings: " + err.message });
      }
    }

    else if (action === 'save-company-invoice-format') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const {
        company_id,
        apply_to_family,
        party_type,
        billing_type,
        series_name,
        invoice_format_enabled,
        invoice_prefix,
        invoice_separator,
        invoice_year_format,
        invoice_month_format,
        invoice_date_format,
        invoice_padding_digits,
        invoice_start_number,
        invoice_from_date,
        invoice_suffix,
        invoice_custom_template
      } = req.body;

      if (!company_id) return res.status(400).json({ error: 'Company ID is required' });
      const cId = parseInt(company_id);

      await ensureInvoiceSeriesSchema(sql);

      const pTypeVal = normalizePartyType(party_type || 'all');
      const bTypeVal = normalizeBillingType(billing_type || 'all');
      const seriesKeyVal = makeSeriesKey(pTypeVal, bTypeVal);
      const isDefaultRule = (pTypeVal === 'all' && bTypeVal === 'all');

      const prefixVal = invoice_prefix !== undefined && invoice_prefix !== null ? String(invoice_prefix).trim() : '';
      const sepVal = invoice_separator !== undefined && invoice_separator !== null ? String(invoice_separator) : '/';
      const yearFmtVal = invoice_year_format || 'NONE';
      const monthFmtVal = invoice_month_format || 'NONE';
      const dateFmtVal = invoice_date_format || 'NONE';
      const padDigitsVal = invoice_padding_digits !== undefined && invoice_padding_digits !== null ? parseInt(invoice_padding_digits, 10) : 0;
      const startNumVal = invoice_start_number !== undefined ? Math.max(1, parseInt(invoice_start_number, 10)) : 1;
      const fromDateVal = invoice_from_date ? new Date(invoice_from_date).toISOString().split('T')[0] : '2026-04-01';
      const suffixVal = invoice_suffix ? String(invoice_suffix).trim() : null;
      const customTplVal = invoice_custom_template ? String(invoice_custom_template).trim() : null;
      const seriesNameVal = series_name ? String(series_name).trim() : null;
      const enabledVal = invoice_format_enabled !== false;

      // Get family info to apply to branch entities sharing parent/GSTIN
      const familyInfo = await getCompanyFamilyInfo(sql, cId);
      const shouldApplyFamily = (apply_to_family !== false);
      const targetIds = (shouldApplyFamily && familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
        ? familyInfo.familyCompIds
        : [cId];

      // Prevent duplicate sample format collision across different active series on the same company (GST unique invoice # rule)
      try {
        const existingLoaded = await loadCompanyInvoiceRules(sql, cId, familyInfo);
        const testRuleObj = {
          invoice_prefix: prefixVal,
          invoice_separator: sepVal,
          invoice_year_format: yearFmtVal,
          invoice_month_format: monthFmtVal,
          invoice_date_format: dateFmtVal,
          invoice_padding_digits: padDigitsVal,
          invoice_suffix: suffixVal || '',
          invoice_custom_template: customTplVal || ''
        };
        const sampleNumNew = formatInvoiceNumber(testRuleObj, 1, fromDateVal, existingLoaded.compName);
        const conflicting = (existingLoaded.rules || []).find(r => {
          if (r.series_key === seriesKeyVal) return false;
          // Ignore synthesized default if no non-default rule exists yet and we are saving a non-default rule? No, check it too!
          const sampleOther = formatInvoiceNumber(r, 1, fromDateVal, existingLoaded.compName);
          return sampleOther === sampleNumNew;
        });
        if (conflicting) {
          return res.status(400).json({
            error: `Format Conflict with "${conflicting.party_type} / ${conflicting.billing_type}" (${sampleNumNew}). Under GST rules, each separate series must have a unique Prefix, Suffix, or Format pattern (e.g. CNT/, DLR/, SUB/).`
          });
        }
      } catch (_) {}

      // Ensure columns exist on companies (once per cold start)
      await ensureCompanyInvoiceColumns(sql);

      // If this is the Company Default rule (all::all), sync companies table columns
      if (isDefaultRule) {
        await sql`
          UPDATE companies SET
            invoice_format_enabled = ${enabledVal},
            invoice_prefix = ${prefixVal},
            invoice_separator = ${sepVal},
            invoice_year_format = ${yearFmtVal},
            invoice_month_format = ${monthFmtVal},
            invoice_date_format = ${dateFmtVal},
            invoice_padding_digits = ${padDigitsVal},
            invoice_start_number = ${startNumVal},
            invoice_from_date = ${fromDateVal},
            invoice_suffix = ${suffixVal},
            invoice_custom_template = ${customTplVal}
          WHERE id = ANY(${targetIds})
        `;
      }

      // Batch upsert into live invoice_series_rules across all target companies
      if (targetIds.length > 0) {
        await sql`
          INSERT INTO invoice_series_rules (
            company_id, party_type, billing_type, series_name,
            invoice_format_enabled, invoice_prefix, invoice_separator,
            invoice_year_format, invoice_month_format, invoice_date_format,
            invoice_padding_digits, invoice_start_number, invoice_from_date,
            invoice_suffix, invoice_custom_template, is_active, updated_at
          )
          SELECT
            t_id, ${pTypeVal}, ${bTypeVal}, ${seriesNameVal},
            ${enabledVal}, ${prefixVal}, ${sepVal},
            ${yearFmtVal}, ${monthFmtVal}, ${dateFmtVal},
            ${padDigitsVal}, ${startNumVal}, ${fromDateVal},
            ${suffixVal}, ${customTplVal}, true, NOW()
          FROM unnest(${targetIds}::int[]) AS t_id
          ON CONFLICT (company_id, party_type, billing_type)
          DO UPDATE SET
            series_name = EXCLUDED.series_name,
            invoice_format_enabled = EXCLUDED.invoice_format_enabled,
            invoice_prefix = EXCLUDED.invoice_prefix,
            invoice_separator = EXCLUDED.invoice_separator,
            invoice_year_format = EXCLUDED.invoice_year_format,
            invoice_month_format = EXCLUDED.invoice_month_format,
            invoice_date_format = EXCLUDED.invoice_date_format,
            invoice_padding_digits = EXCLUDED.invoice_padding_digits,
            invoice_start_number = EXCLUDED.invoice_start_number,
            invoice_from_date = EXCLUDED.invoice_from_date,
            invoice_suffix = EXCLUDED.invoice_suffix,
            invoice_custom_template = EXCLUDED.invoice_custom_template,
            is_active = true,
            updated_at = NOW()
          RETURNING id
        `;

        // Log into audit trail in 1 batch
        await sql`
          INSERT INTO company_invoice_formats (
            company_id, party_type, billing_type, prefix, year_format, month_format, date_format,
            separator, padding_digits, start_number, from_date, suffix, custom_template
          )
          SELECT
            t_id, ${pTypeVal}, ${bTypeVal}, ${prefixVal}, ${yearFmtVal}, ${monthFmtVal}, ${dateFmtVal},
            ${sepVal}, ${padDigitsVal}, ${startNumVal}, ${fromDateVal}, ${suffixVal}, ${customTplVal}
          FROM unnest(${targetIds}::int[]) AS t_id
        `.catch((logErr) => console.warn("Audit format log warning:", logErr.message));
      }

      // Auto-resequence existing invoices from effective date if requested (scoped to THIS series)
      if (req.body.resequence_now === true) {
        try {
          await resequenceInvoices(sql, cId, fromDateVal, seriesKeyVal);
        } catch (rErr) {
          console.warn("Auto-resequence on save notice:", rErr.message);
        }
      }

      // Compute fresh next preview for this series
      const { invNo, nextSeq } = await getNextFamilyInvoiceNumber(sql, cId, new Date(), {
        partyType: pTypeVal,
        billingType: bTypeVal,
        isCustom: bTypeVal === 'Custom Invoice'
      });
      const charCount = invNo ? invNo.length : 0;
      const isGstCompliant = charCount <= 16;

      const scopeLabel = isDefaultRule ? 'Company Default Series' : `${pTypeVal.toUpperCase()} / ${bTypeVal}`;
      const successMsg = targetIds.length > 1
        ? `Series [${scopeLabel}] saved and applied to all ${targetIds.length} branches under GST: ${familyInfo.sharedGstin || 'Family'}!`
        : `Series [${scopeLabel}] effective ${fromDateVal} onwards saved successfully!`;

      return res.status(200).json({
        success: true,
        message: successMsg,
        series_key: seriesKeyVal,
        target_company_ids: targetIds,
        next_seq: nextSeq,
        preview_invoice_no: invNo,
        char_count: charCount,
        is_gst_compliant: isGstCompliant
      });
    }

    else if (action === 'delete-company-invoice-series') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const { company_id, party_type, billing_type, apply_to_family } = req.body;
      if (!company_id) return res.status(400).json({ error: 'Company ID is required' });
      const cId = parseInt(company_id, 10);
      const pTypeVal = normalizePartyType(party_type || 'all');
      const bTypeVal = normalizeBillingType(billing_type || 'all');

      if (pTypeVal === 'all' && bTypeVal === 'all') {
        return res.status(400).json({ error: 'Cannot delete the Company Default fallback series.' });
      }

      await ensureInvoiceSeriesSchema(sql);
      const familyInfo = await getCompanyFamilyInfo(sql, cId);
      const shouldApplyFamily = (apply_to_family !== false);
      const targetIds = (shouldApplyFamily && familyInfo?.familyCompIds?.length > 0)
        ? familyInfo.familyCompIds
        : [cId];

      await sql`
        DELETE FROM invoice_series_rules
        WHERE company_id = ANY(${targetIds})
          AND party_type = ${pTypeVal}
          AND billing_type = ${bTypeVal}
        RETURNING id
      `;

      return res.status(200).json({
        success: true,
        message: `Series rule [${pTypeVal.toUpperCase()} / ${bTypeVal}] deleted! Future bills for this combination will fall back to parent/default series.`
      });
    }

    else if (action === 'resequence-company-invoices') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const { company_id, from_date, party_type, billing_type, all_series } = req.body;
      if (!company_id) return res.status(400).json({ error: 'Company ID is required' });
      const cId = parseInt(company_id);

      const pTypeVal = normalizePartyType(party_type || 'all');
      const bTypeVal = normalizeBillingType(billing_type || 'all');
      const seriesFilter = all_series ? null : makeSeriesKey(pTypeVal, bTypeVal);

      const result = await resequenceInvoices(sql, cId, from_date || null, seriesFilter);
      const { invNo, nextSeq } = await getNextFamilyInvoiceNumber(sql, cId, new Date(), {
        partyType: pTypeVal,
        billingType: bTypeVal,
        isCustom: bTypeVal === 'Custom Invoice'
      });

      return res.status(200).json({
        success: true,
        message: result?.message || `Invoices resequenced successfully!`,
        updated_count: result?.updated_count || 0,
        first_invoice_no: result?.first_invoice_no || null,
        last_invoice_no: result?.last_invoice_no || null,
        next_preview: invNo,
        next_seq: nextSeq
      });
    }

    else if (action === 'delete-company-invoice') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const invId = parseInt(req.query.id || req.body?.id, 10);
      if (!invId) return res.status(400).json({ error: 'Invoice ID is required' });

      const invRows = await sql`SELECT * FROM invoices WHERE id = ${invId}`;
      if (invRows.length === 0) return res.status(404).json({ error: 'Invoice not found' });
      const invObj = invRows[0];
      const compId = invObj.company_id;
      const saleId = invObj.sale_id;
      const seriesFilter = invObj.series_key || null;

      // Delete from invoices
      await sql`DELETE FROM invoices WHERE id = ${invId}`;

      // Reset sale's invoice_number if linked
      if (saleId) {
        try {
          await sql`UPDATE sales SET invoice_number = NULL, invoice_date = NULL WHERE id = ${saleId}`;
        } catch (_) {}
      }

      // Re-align remaining sequence strictly within this invoice's series
      await resequenceInvoices(sql, compId, null, seriesFilter);

      const pTypeVal = invObj.party_type || 'all';
      const bTypeVal = invObj.billing_type || 'all';
      const { invNo, nextSeq } = await getNextFamilyInvoiceNumber(sql, compId, new Date(), {
        partyType: pTypeVal,
        billingType: bTypeVal,
        isCustom: bTypeVal === 'Custom Invoice'
      });
      await safeEmitNotification(sql, {
        companyId: compId || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "superadmin",
        category: "invoice_deleted_super",
        icon: "🗑️",
        title: `Tax Invoice #${invObj.invoice_number} Deleted`,
        message: `Superadmin @${user.username} deleted invoice #${invObj.invoice_number} and re-aligned sequence.`,
        targetRoute: "sales_invoices",
        referenceType: "invoices",
        referenceId: invId
      });

      return res.status(200).json({
        success: true,
        message: `Invoice #${invObj.invoice_number} deleted and sequence re-aligned!`,
        next_seq: nextSeq,
        next_preview: invNo
      });
    }

    else if (action === 'reset-company-invoice-sequence') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      const { company_id, start_number, from_date, party_type, billing_type } = req.body;
      if (!company_id) return res.status(400).json({ error: 'Company ID is required' });
      const cId = parseInt(company_id, 10);
      const startNumVal = parseInt(start_number, 10) || 1;
      const fromDateVal = from_date ? new Date(from_date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];

      await ensureInvoiceSeriesSchema(sql);
      const pTypeVal = normalizePartyType(party_type || 'all');
      const bTypeVal = normalizeBillingType(billing_type || 'all');
      const seriesKeyVal = makeSeriesKey(pTypeVal, bTypeVal);
      const isDefaultRule = (pTypeVal === 'all' && bTypeVal === 'all');

      const familyInfo = await getCompanyFamilyInfo(sql, cId);
      const targetIds = (familyInfo?.familyCompIds && familyInfo.familyCompIds.length > 0)
        ? familyInfo.familyCompIds
        : [cId];

      // Update companies table if resetting default rule
      if (isDefaultRule) {
        await sql`
          UPDATE companies SET
            invoice_start_number = ${startNumVal},
            invoice_from_date = ${fromDateVal}
          WHERE id = ANY(${targetIds})
        `;
      }

      // Ensure rule row exists / updates cleanly in invoice_series_rules
      const loaded = await loadCompanyInvoiceRules(sql, cId, familyInfo);
      const existingRule = (loaded.rules || []).find(r => r.series_key === seriesKeyVal)
        || resolveInvoiceSeriesRule(loaded.rules || [], pTypeVal, bTypeVal)
        || {};

      if (targetIds.length > 0) {
        await sql`
          INSERT INTO invoice_series_rules (
            company_id, party_type, billing_type, series_name,
            invoice_format_enabled, invoice_prefix, invoice_separator,
            invoice_year_format, invoice_month_format, invoice_date_format,
            invoice_padding_digits, invoice_start_number, invoice_from_date,
            invoice_suffix, invoice_custom_template, is_active, updated_at
          )
          SELECT
            t_id, ${pTypeVal}, ${bTypeVal}, ${existingRule.series_name || null},
            ${existingRule.invoice_format_enabled !== false}, ${existingRule.invoice_prefix || ''}, ${existingRule.invoice_separator || '/'},
            ${existingRule.invoice_year_format || 'NONE'}, ${existingRule.invoice_month_format || 'NONE'}, ${existingRule.invoice_date_format || 'NONE'},
            ${existingRule.invoice_padding_digits ?? 0}, ${startNumVal}, ${fromDateVal},
            ${existingRule.invoice_suffix || null}, ${existingRule.invoice_custom_template || null}, true, NOW()
          FROM unnest(${targetIds}::int[]) AS t_id
          ON CONFLICT (company_id, party_type, billing_type)
          DO UPDATE SET
            invoice_start_number = EXCLUDED.invoice_start_number,
            invoice_from_date = EXCLUDED.invoice_from_date,
            updated_at = NOW()
        `;
      }

      // Resequence invoices ONLY in this series from effective date
      const reseqRes = await resequenceInvoices(sql, cId, fromDateVal, seriesKeyVal);
      const { invNo, nextSeq } = await getNextFamilyInvoiceNumber(sql, cId, new Date(), {
        partyType: pTypeVal,
        billingType: bTypeVal,
        isCustom: bTypeVal === 'Custom Invoice'
      });

      return res.status(200).json({
        success: true,
        message: `Series [${pTypeVal.toUpperCase()} / ${bTypeVal}] sequence reset to #${startNumVal} starting from ${fromDateVal}!`,
        resequence_result: reseqRes,
        next_seq: nextSeq,
        next_preview: invNo
      });
    }

    // ═══════════════ 3. ROLES & MENU MAPPING ═══════════════
    else if (action === 'roles-list') {
      const isSuper = isSuperadminUser(user);
      const companyId = isSuper ? (req.query.company_id || user.company_id) : user.company_id;
      const roles = await sql`
        SELECT * FROM roles
        WHERE company_id IS NULL OR company_id = ${companyId ? parseInt(companyId) : null}
        ORDER BY role_name
      `;
      return res.status(200).json({ success: true, roles });
    }

    else if (action === 'menu-categories-list') {
      await ensureMenuCatalogSynced(sql);
      const categories = await sql`
        SELECT mc.*,
               COALESCE(
                 json_agg(json_build_object(
                   'menu_key', m.menu_key,
                   'menu_label', m.menu_label,
                   'icon', m.icon,
                   'sort_order', m.sort_order
                 ) ORDER BY m.sort_order) FILTER (WHERE m.id IS NOT NULL AND NOT (m.menu_key = ANY(${SECURITY_ONLY_MENU_KEYS}))),
                 '[]'::json
               ) as menus
        FROM menu_categories mc
        LEFT JOIN menus m ON mc.id = m.category_id
        GROUP BY mc.id
        ORDER BY mc.sort_order
      `;
      return res.status(200).json({ success: true, categories });
    }

    else if (action === 'get-role-menu-mapping') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }
      await ensureMenuCatalogSynced(sql);
      const { role_name, company_id } = req.query;
      if (!role_name) return res.status(400).json({ error: 'role_name required' });

      const targetCompany = isSuperadminUser(user)
        ? (company_id && !isNaN(parseInt(company_id)) ? parseInt(company_id) : user.company_id)
        : toSafeInt(user.company_id, 0);
      const mappings = targetCompany
        ? await sql`SELECT menu_key FROM role_menu_mappings WHERE role_name = ${role_name} AND company_id = ${targetCompany}`
        : await sql`SELECT menu_key FROM role_menu_mappings WHERE role_name = ${role_name}`;
      return res.status(200).json({ success: true, mapped_keys: mappings.map(m => m.menu_key) });
    }

    else if (action === 'get-user-menu-mapping') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }
      await ensureMenuCatalogSynced(sql);
      const { user_id } = req.query;
      if (!user_id) return res.status(400).json({ error: 'user_id required' });

      const uRows = await sql`
        SELECT u.id, u.username, u.email, u.role, u.company_id, u.custom_menus_json, c.name as company_name
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE u.id = ${parseInt(user_id)}
      `;
      if (uRows.length === 0) return res.status(404).json({ error: 'User not found' });
      const targetUser = uRows[0];
      if (!isSuperadminUser(user)) {
        if (isSuperadminUser(targetUser) || !(await canAccessCompany(sql, user, targetUser.company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: 'Access denied. You can only view permissions for users in your own company.' });
        }
      }

      let mappedKeys = [];
      let isCustom = false;

      if (targetUser.custom_menus_json && typeof targetUser.custom_menus_json === "string" && targetUser.custom_menus_json.trim() !== "") {
        try {
          mappedKeys = JSON.parse(targetUser.custom_menus_json);
          isCustom = true;
        } catch (e) {
          mappedKeys = [];
        }
      } else if (targetUser.role === 'superadmin') {
        const allM = await sql`SELECT menu_key FROM menus`;
        mappedKeys = allM.map(m => m.menu_key);
        if (!isAuthorizedSecuritySuperadmin({ ...targetUser, is_active: true })) {
          mappedKeys = mappedKeys.filter(k => !SECURITY_ONLY_MENU_KEYS.includes(k));
        }
        isCustom = false;
      } else if (targetUser.company_id && targetUser.role) {
        const roleMappings = await sql`
          SELECT menu_key FROM role_menu_mappings
          WHERE company_id = ${targetUser.company_id} AND role_name = ${targetUser.role}
        `;
        mappedKeys = roleMappings.map(m => m.menu_key);
        isCustom = false;
      }

      return res.status(200).json({
        success: true,
        user: {
          id: targetUser.id,
          username: targetUser.username,
          role: targetUser.role,
          company_id: targetUser.company_id,
          company_name: targetUser.company_name
        },
        mapped_keys: mappedKeys,
        is_custom: isCustom
      });
    }

    else if (action === 'save-user-menu-mapping') {
      await ensureMenuCatalogSynced(sql);
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const { user_id, menu_keys } = req.body;
      const targetUid = toSafeInt(user_id);
      if (!targetUid || !Array.isArray(menu_keys)) {
        return res.status(400).json({ error: 'user_id and menu_keys array required' });
      }

      const isSuper = isSuperadminUser(user);
      const targetRows = await sql`SELECT id, role, company_id, username FROM users WHERE id = ${targetUid} LIMIT 1`;
      if (targetRows.length === 0) return res.status(404).json({ error: 'User not found' });
      const targetUser = targetRows[0];

      if (!isSuper) {
        if (isSuperadminUser(targetUser) || String(targetUser.username || '').toLowerCase().trim() === 'superadmin') {
          return res.status(403).json({ error: 'Only Superadmin can modify Superadmin permissions.' });
        }
        if (!(await canAccessCompany(sql, user, targetUser.company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: 'Access denied. You cannot modify users in another company.' });
        }
      }

      const sanitizedKeys = menu_keys.filter(k => {
        if (SECURITY_ONLY_MENU_KEYS.includes(k)) return false;
        if (!isSuper && String(k || '').startsWith('sa_')) return false;
        return true;
      });

      await sql`
        UPDATE users
        SET custom_menus_json = ${JSON.stringify(sanitizedKeys)}
        WHERE id = ${targetUid}
        RETURNING id
      `;

      return res.status(200).json({ success: true, message: 'Custom user permissions saved successfully' });
    }

    else if (action === 'reset-user-menu-mapping') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const { user_id } = req.body;
      const targetUid = toSafeInt(user_id);
      if (!targetUid) return res.status(400).json({ error: 'user_id required' });

      const targetRows = await sql`SELECT id, role, company_id, username FROM users WHERE id = ${targetUid} LIMIT 1`;
      if (targetRows.length === 0) return res.status(404).json({ error: 'User not found' });
      const targetUser = targetRows[0];

      if (!isSuperadminUser(user)) {
        if (isSuperadminUser(targetUser) || String(targetUser.username || '').toLowerCase().trim() === 'superadmin') {
          return res.status(403).json({ error: 'Only Superadmin can reset Superadmin permissions.' });
        }
        if (!(await canAccessCompany(sql, user, targetUser.company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: 'Access denied. You cannot reset users in another company.' });
        }
      }

      await sql`
        UPDATE users
        SET custom_menus_json = NULL
        WHERE id = ${targetUid}
        RETURNING id
      `;

      return res.status(200).json({ success: true, message: 'User permissions reset to role defaults successfully' });
    }

    else if (action === 'save-role-menu-mapping') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      await ensureMenuCatalogSynced(sql);
      const { company_id, role_name, menu_keys } = req.body;

      if (!company_id || !role_name || !Array.isArray(menu_keys)) {
        return res.status(400).json({ error: 'company_id, role_name, and menu_keys array required' });
      }
      const sanitizedKeys = menu_keys.filter(k => !SECURITY_ONLY_MENU_KEYS.includes(k));

      // Delete existing mappings for this role & company
      await sql`
        DELETE FROM role_menu_mappings
        WHERE company_id = ${parseInt(company_id)} AND role_name = ${role_name}
      `;

      // Batch insert metadata in single round-trip instead of per-menu loop
      if (sanitizedKeys.length > 0) {
        const compIdInt = toSafeInt(company_id);
        await sql`
          INSERT INTO role_menu_mappings (company_id, role_name, menu_key, menu_label, menu_icon)
          SELECT ${compIdInt}, ${role_name}, m.menu_key, m.menu_label, m.icon
          FROM menus m
          WHERE m.menu_key = ANY(${sanitizedKeys})
          ON CONFLICT DO NOTHING
        `;
      }

      await safeEmitNotification(sql, {
        companyId: parseInt(company_id, 10) || null,
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "low",
        module: "superadmin",
        category: "role_menus_updated",
        icon: "🔐",
        title: `Role Permissions Updated: ${role_name}`,
        message: `${user.username} updated menu access (${sanitizedKeys.length} items) for role "${role_name}".`,
        targetRoute: "sa_menu_mapping"
      });

      return res.status(200).json({ success: true, message: 'Role menu mappings saved successfully' });
    }

    else if (action === 'menu-reorder') {
      if (user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required' });
      await ensureMenuCatalogSynced(sql);
      const { menu_orders } = req.body;
      if (!Array.isArray(menu_orders)) return res.status(400).json({ error: 'menu_orders array required' });

      const validOrders = menu_orders.filter(m => m && m.menu_key && m.sort_order !== undefined);
      if (validOrders.length > 0) {
        await sql`
          UPDATE menus AS m SET
            sort_order = v.sort_order
          FROM unnest(
            ${validOrders.map(m => String(m.menu_key))}::text[],
            ${validOrders.map(m => toSafeInt(m.sort_order, 0))}::int[]
          ) AS v(menu_key, sort_order)
          WHERE m.menu_key = v.menu_key
          RETURNING m.id
        `;
      }

      return res.status(200).json({ success: true, message: 'Menu order updated successfully' });
    }

    // ═══════════════ 4. USER ACCOUNTS MANAGEMENT ═══════════════
    else if (action === 'users-list') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'User management access restricted to Superadmin, Storeadmin, and HR' });
      }
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = buildSafeIlikePattern(req);
      const isSuper = isSuperadminUser(user);
      const companyId = isSuper ? (req.query.company_id || user.company_id || 'all') : (user.company_id || 0);
      if (!isSuper && req.query.company_id && req.query.company_id !== 'all' && !(await canAccessCompany(sql, user, req.query.company_id, { allowFamily: false }))) {
        return res.status(403).json({ error: 'Access denied. Cannot view users from another company.' });
      }
      const isAllUsers = isSuper && companyId === 'all';
      const cId = isAllUsers ? null : toSafeInt(companyId, 0);

      const listPromise = sql`
        SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.is_active, u.last_login_at, u.created_at,
               u.company_id, u.employee_id, u.custom_menus_json, c.name as company_name, e.name as employee_name,
               u.modified_by,
               COALESCE(NULLIF(CASE WHEN u.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(u.modified_by_name) END, ''), u_mod.username) as modified_by_name,
               COALESCE(u.modified_at, u.created_at) as modified_at
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        LEFT JOIN employees e ON u.employee_id = e.id
        LEFT JOIN users u_mod ON u_mod.id = u.modified_by
        WHERE (${isAllUsers} OR u.company_id = ${cId})
          AND (
            ${searchPat === null}
            OR COALESCE(u.username, '') ILIKE ${searchPat}
            OR COALESCE(u.email, '') ILIKE ${searchPat}
            OR COALESCE(u.phone, '') ILIKE ${searchPat}
            OR COALESCE(u.role, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY u.created_at DESC, u.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, usersList] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM users u
              LEFT JOIN companies c ON u.company_id = c.id
              LEFT JOIN employees e ON u.employee_id = e.id
              WHERE (${isAllUsers} OR u.company_id = ${cId})
                AND (
                  ${searchPat === null}
                  OR COALESCE(u.username, '') ILIKE ${searchPat}
                  OR COALESCE(u.email, '') ILIKE ${searchPat}
                  OR COALESCE(u.phone, '') ILIKE ${searchPat}
                  OR COALESCE(u.role, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        listPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      return res.status(200).json({
        success: true,
        users: usersList,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === 'user-create') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'User management access restricted to Superadmin, Storeadmin, and HR' });
      }
      const { company_id, username, password, email, phone, role, employee_id } = req.body;

      if (!username || !password || !role) {
        return res.status(400).json({ error: 'Username, password, and role are required' });
      }

      const isSuper = isSuperadminUser(user);
      const cleanRole = String(role || '').trim();
      if (!isSuper && ['superadmin', 'super_admin'].includes(cleanRole.toLowerCase())) {
        return res.status(403).json({ error: 'Only Superadmin can create Superadmin accounts.' });
      }
      if (!isSuper && company_id && !(await canAccessCompany(sql, user, company_id, { allowFamily: false }))) {
        return res.status(403).json({ error: 'Access denied. Cannot create users for another company.' });
      }

      const targetCompany = isSuper
        ? (cleanRole.toLowerCase() === 'superadmin' ? null : (company_id ? parseInt(company_id) : null))
        : toSafeInt(user.company_id, 0);

      const existing = await sql`SELECT id FROM users WHERE username = ${username.trim()}`;
      if (existing.length > 0) return res.status(400).json({ error: 'Username already exists' });

      const hash = await bcrypt.hash(password, 10);
      const newUser = await sql`
        INSERT INTO users (company_id, username, password_hash, email, phone, role, employee_id)
        VALUES (
          ${targetCompany},
          ${username.trim()}, ${hash}, ${email || null}, ${phone || null}, ${cleanRole},
          ${employee_id ? parseInt(employee_id) : null}
        )
        RETURNING id, username, email, phone, role, company_id, employee_id, is_active
      `;

      const uRec = newUser[0];
      if (role !== 'superadmin' && uRec.company_id) {
        if (uRec.employee_id) {
          await sql`UPDATE employees SET user_id = ${uRec.id}, company_id = ${uRec.company_id}, department = ${role}, designation = ${role} WHERE id = ${uRec.employee_id} RETURNING id`;
        } else {
          const code = await generateNextEmpCode(sql, uRec.company_id);
          const createdEmp = await sql`
            INSERT INTO employees (
              company_id, user_id, employee_code, name, phone, email,
              department, designation, employment_type, basic_salary, employment_status
            ) VALUES (
              ${uRec.company_id}, ${uRec.id}, ${code}, ${uRec.username}, ${uRec.phone || null}, ${uRec.email || null},
              ${role}, ${role}, 'full_time', 0, 'active'
            )
            RETURNING id
          `;
          if (createdEmp.length > 0) {
            await sql`UPDATE users SET employee_id = ${createdEmp[0].id} WHERE id = ${uRec.id} RETURNING id`;
            uRec.employee_id = createdEmp[0].id;
          }
        }
      }

      await safeEmitNotification(sql, {
        companyId: uRec.company_id || null,
        roles: ["storeadmin", "hr"],
        targetUserIds: [uRec.id],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "superadmin",
        category: "user_created",
        icon: "👤",
        title: `New User Account Created: @${uRec.username}`,
        message: `Role: ${uRec.role}. Created by ${user.username}.`,
        targetRoute: "sa_users",
        referenceType: "users",
        referenceId: uRec.id
      });

      return res.status(200).json({ success: true, user: uRec, message: 'User account created successfully' });
    }

    else if (action === 'user-update') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'User management access restricted to Superadmin, Storeadmin, and HR' });
      }
      const { user_id, username, password, email, phone, role, company_id, employee_id } = req.body;
      const targetUid = toSafeInt(user_id);

      if (!targetUid || !username || !role) {
        return res.status(400).json({ error: 'user_id, username, and role are required' });
      }

      const isSuper = isSuperadminUser(user);
      const targetRows = await sql`SELECT id, role, username, company_id FROM users WHERE id = ${targetUid} LIMIT 1`;
      if (targetRows.length === 0) return res.status(404).json({ error: 'User not found' });
      const targetExisting = targetRows[0];

      if (!isSuper) {
        if (isSuperadminUser(targetExisting) || String(targetExisting.username || '').toLowerCase().trim() === 'superadmin') {
          return res.status(403).json({ error: 'Only Superadmin can modify Superadmin accounts.' });
        }
        if (['superadmin', 'super_admin'].includes(String(role || '').toLowerCase().trim())) {
          return res.status(403).json({ error: 'Only Superadmin can assign Superadmin role.' });
        }
        if (!(await canAccessCompany(sql, user, targetExisting.company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: 'Access denied. Cannot update users from another company.' });
        }
        if (company_id && !(await canAccessCompany(sql, user, company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: 'Access denied. Cannot reassign user to another company.' });
        }
      }

      const existing = await sql`SELECT id FROM users WHERE username = ${username.trim()} AND id != ${targetUid}`;
      if (existing.length > 0) return res.status(400).json({ error: 'Username already exists' });

      const cleanRole = String(role || '').trim();
      const targetCompany = isSuper
        ? (cleanRole.toLowerCase() === 'superadmin' ? null : (company_id ? parseInt(company_id) : null))
        : toSafeInt(user.company_id, 0);
      const targetEmp = employee_id ? parseInt(employee_id) : null;

      let updated;
      if (password && password.trim()) {
        const hash = await bcrypt.hash(password.trim(), 10);
        updated = await sql`
          UPDATE users SET
            username = ${username.trim()},
            password_hash = ${hash},
            email = ${email || null},
            phone = ${phone || null},
            role = ${role},
            company_id = ${targetCompany},
            employee_id = ${targetEmp}
          WHERE id = ${parseInt(user_id)}
          RETURNING id, username, email, phone, role, company_id, employee_id, is_active
        `;
        await revokeUserSessions(sql, parseInt(user_id, 10), { bumpVersion: true });
      } else {
        updated = await sql`
          UPDATE users SET
            username = ${username.trim()},
            email = ${email || null},
            phone = ${phone || null},
            role = ${role},
            company_id = ${targetCompany},
            employee_id = ${targetEmp}
          WHERE id = ${parseInt(user_id)}
          RETURNING id, username, email, phone, role, company_id, employee_id, is_active
        `;
      }

      if (role !== 'superadmin' && targetCompany) {
        if (targetEmp) {
          await sql`UPDATE employees SET user_id = ${parseInt(user_id)}, company_id = ${targetCompany}, department = ${role}, designation = ${role} WHERE id = ${targetEmp}`;
        } else {
          const checkEmp = await sql`SELECT id FROM employees WHERE user_id = ${parseInt(user_id)} OR id = (SELECT employee_id FROM users WHERE id = ${parseInt(user_id)})`;
          if (checkEmp.length > 0) {
            await sql`UPDATE employees SET company_id = ${targetCompany}, department = ${role}, designation = ${role} WHERE id = ${checkEmp[0].id}`;
          } else {
            const code = await generateNextEmpCode(sql, targetCompany);
            const createdEmp = await sql`
              INSERT INTO employees (
                company_id, user_id, employee_code, name, phone, email,
                department, designation, employment_type, basic_salary, employment_status
              ) VALUES (
                ${targetCompany}, ${parseInt(user_id)}, ${code}, ${username.trim()}, ${phone || null}, ${email || null},
                ${role}, ${role}, 'full_time', 0, 'active'
              )
              RETURNING id
            `;
            if (createdEmp.length > 0) {
              await sql`UPDATE users SET employee_id = ${createdEmp[0].id} WHERE id = ${parseInt(user_id)}`;
            }
          }
        }
      }

      return res.status(200).json({ success: true, user: updated[0], message: 'User account updated successfully' });
    }

    else if (action === 'user-toggle-active') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'User management access restricted to Superadmin, Storeadmin, and HR' });
      }
      const { user_id, is_active } = req.body;
      const targetUid = toSafeInt(user_id);
      if (!targetUid) return res.status(400).json({ error: 'User ID required' });

      const targetU = await sql`SELECT id, role, username, company_id FROM users WHERE id = ${targetUid} LIMIT 1`;
      if (targetU.length === 0) return res.status(404).json({ error: 'User not found' });
      if (targetU[0].role === 'superadmin' || String(targetU[0].username).toLowerCase().trim() === 'superadmin') {
        return res.status(400).json({ error: 'Superadmin account cannot be disabled' });
      }
      if (!isSuperadminUser(user) && !(await canAccessCompany(sql, user, targetU[0].company_id, { allowFamily: false }))) {
        return res.status(403).json({ error: 'Access denied. Cannot modify users from another company.' });
      }
      if (targetUid === user.id) {
        return res.status(400).json({ error: 'You cannot disable your own active account' });
      }

      await sql`UPDATE users SET is_active = ${is_active} WHERE id = ${targetUid} RETURNING id`;
      if (!is_active) {
        await revokeUserSessions(sql, targetUid, { bumpVersion: true });
      }
      await safeEmitNotification(sql, {
        companyId: targetU[0].company_id || null,
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: is_active ? "medium" : "high",
        module: "superadmin",
        category: "user_status_changed",
        icon: is_active ? "✅" : "⛔",
        title: `User @${targetU[0]?.username || targetUid} ${is_active ? "Activated" : "Disabled"}`,
        message: `Account status changed to ${is_active ? "active" : "disabled"} by ${user.username}.`,
        targetRoute: "sa_users",
        referenceType: "users",
        referenceId: targetUid
      });
      return res.status(200).json({ success: true, message: `User status updated to ${is_active ? 'active' : 'disabled'}` });
    }

    else if (action === 'user-reset-password') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'User management access restricted to Superadmin, Storeadmin, and HR' });
      }
      const { user_id, new_password } = req.body;
      const targetUid = toSafeInt(user_id);
      if (!targetUid || !new_password) return res.status(400).json({ error: 'user_id and new_password required' });

      const targetU = await sql`SELECT id, role, username, company_id FROM users WHERE id = ${targetUid} LIMIT 1`;
      if (targetU.length === 0) return res.status(404).json({ error: 'User not found' });
      if (!isSuperadminUser(user)) {
        if (isSuperadminUser(targetU[0]) || String(targetU[0].username || '').toLowerCase().trim() === 'superadmin') {
          return res.status(403).json({ error: 'Only Superadmin can reset Superadmin password.' });
        }
        if (!(await canAccessCompany(sql, user, targetU[0].company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: 'Access denied. Cannot reset password for users in another company.' });
        }
      }

      const hash = await bcrypt.hash(new_password, 10);
      await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${targetUid} RETURNING id`;
      await revokeUserSessions(sql, targetUid, { bumpVersion: true });
      await safeEmitNotification(sql, {
        companyId: targetU[0].company_id || null,
        targetUserIds: [targetUid],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "security",
        category: "user_password_reset",
        icon: "🔑",
        title: "Account Password Reset",
        message: `Password for user #${targetUid} was reset by ${user.username}.`,
        targetRoute: "sa_users"
      });
      return res.status(200).json({ success: true, message: 'User password reset successfully' });
    }

    else if (action === 'user-delete') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'User management access restricted to Superadmin, Storeadmin, and HR' });
      }
      const { user_id } = req.body;
      const targetUid = toSafeInt(user_id);
      if (!targetUid) return res.status(400).json({ error: 'user_id required' });

      const targetU = await sql`SELECT id, role, username, company_id FROM users WHERE id = ${targetUid} LIMIT 1`;
      if (targetU.length === 0) return res.status(404).json({ error: 'User not found' });
      if (targetU[0].role === 'superadmin' || String(targetU[0].username).toLowerCase().trim() === 'superadmin') {
        return res.status(400).json({ error: 'Superadmin account cannot be deleted' });
      }
      if (!isSuperadminUser(user) && !(await canAccessCompany(sql, user, targetU[0].company_id, { allowFamily: false }))) {
        return res.status(403).json({ error: 'Access denied. Cannot delete users from another company.' });
      }

      if (targetUid === user.id) {
        return res.status(400).json({ error: 'You cannot delete your own active account' });
      }

      await sql`DELETE FROM users WHERE id = ${targetUid} RETURNING id`;
      await safeEmitNotification(sql, {
        companyId: null,
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "superadmin",
        category: "user_deleted",
        icon: "🗑️",
        title: `User Account Deleted: @${targetU[0]?.username || user_id}`,
        message: `User account #${user_id} (${targetU[0]?.role || "staff"}) was permanently deleted by ${user.username}.`,
        targetRoute: "sa_users"
      });
      return res.status(200).json({ success: true, message: 'User account deleted successfully' });
    }

    // ═══════════════ 5. WORK MANAGEMENT & ONLINE STATUS ═══════════════
    else if (action === 'work-management-status') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const isSuper = isSuperadminUser(user);
      const companyId = isSuper ? (req.query.company_id || user.company_id || 'all') : String(toSafeInt(user.company_id, 0));
      const todayDate = new Date().toISOString().split('T')[0];

      if (!global.__usersLogoutMigrated) {
        try { await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_logout_at TIMESTAMP`; } catch (e) {}
        global.__usersLogoutMigrated = true;
      }

      let onlineUsers;
      if (companyId === 'all' && isSuper) {
        onlineUsers = await sql`
          SELECT u.id, u.username, u.role, u.last_login_at, u.last_logout_at, 
                 COALESCE(u.company_id, e.company_id) as company_id, 
                 c.name as company_name,
                 e.id as employee_id, COALESCE(e.name, u.username) as employee_name, 
                 e.department, e.designation,
                 a.login_time, a.status as attendance_status
          FROM users u
          LEFT JOIN employees e ON u.employee_id = e.id
          LEFT JOIN companies c ON COALESCE(u.company_id, e.company_id) = c.id
          LEFT JOIN attendance a ON (a.employee_id = u.employee_id OR a.employee_id = e.id) AND a.date = ${todayDate}
          WHERE u.is_active = true

          UNION ALL

          SELECT NULL as id, '—' as username, 'employee' as role, NULL as last_login_at, NULL as last_logout_at,
                 e.company_id, c.name as company_name,
                 e.id as employee_id, e.name as employee_name, e.department, e.designation,
                 a.login_time, a.status as attendance_status
          FROM employees e
          LEFT JOIN companies c ON e.company_id = c.id
          LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ${todayDate}
          WHERE (e.employment_status IS NULL OR e.employment_status = 'active') 
            AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.employee_id = e.id AND u2.is_active = true)

          ORDER BY last_login_at DESC NULLS LAST, employee_name ASC
        `;
      } else {
        const cId = toSafeInt(companyId, 1);
        onlineUsers = await sql`
          SELECT u.id, u.username, u.role, u.last_login_at, u.last_logout_at, 
                 COALESCE(u.company_id, e.company_id) as company_id, 
                 c.name as company_name,
                 e.id as employee_id, COALESCE(e.name, u.username) as employee_name, 
                 e.department, e.designation,
                 a.login_time, a.status as attendance_status
          FROM users u
          LEFT JOIN employees e ON u.employee_id = e.id
          LEFT JOIN companies c ON COALESCE(u.company_id, e.company_id) = c.id
          LEFT JOIN attendance a ON (a.employee_id = u.employee_id OR a.employee_id = e.id) AND a.date = ${todayDate}
          WHERE (u.company_id = ${cId} OR e.company_id = ${cId} OR u.company_id IS NULL) AND u.is_active = true

          UNION ALL

          SELECT NULL as id, '—' as username, 'employee' as role, NULL as last_login_at, NULL as last_logout_at,
                 e.company_id, c.name as company_name,
                 e.id as employee_id, e.name as employee_name, e.department, e.designation,
                 a.login_time, a.status as attendance_status
          FROM employees e
          LEFT JOIN companies c ON e.company_id = c.id
          LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ${todayDate}
          WHERE e.company_id = ${cId} AND (e.employment_status IS NULL OR e.employment_status = 'active') 
            AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.employee_id = e.id AND u2.is_active = true)

          ORDER BY last_login_at DESC NULLS LAST, employee_name ASC
        `;
      }

      // Real-time online threshold (active within last 3 minutes via heartbeat)
      const now = new Date();
      const onlineThreshold = 3 * 60 * 1000;

      const formatted = onlineUsers.map(u => {
        const lastLogin = u.last_login_at ? new Date(u.last_login_at) : null;
        const lastLogout = u.last_logout_at ? new Date(u.last_logout_at) : null;

        const hasLoggedOut = lastLogout && lastLogin && (lastLogout >= lastLogin);
        const isOnline = lastLogin && !hasLoggedOut && (now - lastLogin) < onlineThreshold;
        const isSuperadmin = u.role === 'superadmin';

        return {
          ...u,
          is_online: isOnline,
          status_label: isOnline ? 'Online' : (lastLogin ? 'Offline' : 'Never Logged In'),
          attendance_status: isSuperadmin ? 'exempt' : (u.attendance_status || 'not_checked_in'),
          login_time: isSuperadmin ? '—' : (u.login_time || '—'),
        };
      });

      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req).toLowerCase();
      const filteredFormatted = searchQ
        ? formatted.filter(u =>
            (u.employee_name || '').toLowerCase().includes(searchQ) ||
            (u.username || '').toLowerCase().includes(searchQ) ||
            (u.role || '').toLowerCase().includes(searchQ) ||
            (u.company_name || '').toLowerCase().includes(searchQ)
          )
        : formatted;
      const sliced = pg.isPaged ? applyPagedSliceFallback(filteredFormatted, pg) : { rows: filteredFormatted, pagination: undefined };

      return res.status(200).json({
        success: true,
        users: sliced.rows,
        pagination: sliced.pagination
      });
    }

    // ═══════════════ ASSIGNEES LIST (USERS & EMPLOYEES) ═══════════════
    else if (action === 'assignees-list') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const isSuper = isSuperadminUser(user);
      const companyId = isSuper ? (req.query.company_id || user.company_id || 'all') : String(toSafeInt(user.company_id, 0));
      let assignees;
      if (companyId === 'all' && isSuper) {
        assignees = await sql`
          SELECT u.id as user_id, u.username, u.role, u.company_id, u.employee_id,
                 c.name as company_name, e.name as employee_name, e.department
          FROM users u
          LEFT JOIN companies c ON u.company_id = c.id
          LEFT JOIN employees e ON u.employee_id = e.id
          WHERE u.is_active = true
          ORDER BY COALESCE(e.name, u.username) ASC
        `;
      } else {
        assignees = await sql`
          SELECT u.id as user_id, u.username, u.role, u.company_id, u.employee_id,
                 c.name as company_name, e.name as employee_name, e.department
          FROM users u
          LEFT JOIN companies c ON u.company_id = c.id
          LEFT JOIN employees e ON u.employee_id = e.id
          WHERE u.is_active = true
            AND u.company_id = ${parseInt(companyId)}
            AND LOWER(COALESCE(u.role, '')) != 'superadmin'
          ORDER BY COALESCE(e.name, u.username) ASC
        `;
      }

      const formatted = assignees.map(a => ({
        id: a.user_id,
        user_id: a.user_id,
        employee_id: a.employee_id,
        name: a.employee_name || a.username,
        username: a.username,
        role: a.role,
        department: a.department || a.role.replace(/_/g, ' '),
        company_id: a.company_id,
        company_name: a.company_name || 'Global'
      }));

      return res.status(200).json({ success: true, assignees: formatted });
    }

    // ═══════════════ EMPLOYEE WORK TASK ASSIGNMENTS ═══════════════
    else if (action === 'tasks-list') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const isSuper = isSuperadminUser(user);
      const companyId = isSuper ? (req.query.company_id || user.company_id || 'all') : String(toSafeInt(user.company_id, 0));
      const isAllTasks = (companyId === 'all' && isSuper);
      const targetCompId = isAllTasks ? null : parseInt(companyId, 10);
      const targetDateVal = String(req.query.date || '').trim() || null;
      const rawStatus = String(req.query.status || '').trim();
      const statusVal = (rawStatus && rawStatus !== 'all') ? rawStatus : null;
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM employee_tasks t
          LEFT JOIN users u_assigned ON t.user_id = u_assigned.id
          LEFT JOIN employees e ON t.employee_id = e.id OR u_assigned.employee_id = e.id
          LEFT JOIN companies c ON t.company_id = c.id
          WHERE (${isAllTasks} OR t.company_id = ${targetCompId})
            AND (${targetDateVal === null} OR (t.due_date IS NOT NULL AND t.due_date::date = ${targetDateVal}::date) OR t.created_at::date = ${targetDateVal}::date)
            AND (${statusVal === null} OR t.status = ${statusVal})
            AND (
              ${searchPat === null}
              OR COALESCE(t.title, '') ILIKE ${searchPat}
              OR COALESCE(t.description, '') ILIKE ${searchPat}
              OR COALESCE(e.name, u_assigned.username, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT t.*,
               COALESCE(e.name, u_assigned.username) as employee_name,
               COALESCE(e.department, u_assigned.role) as department,
               c.name as company_name,
               u_creator.username as assigned_by_name,
               u_mod.username as modified_by_username
        FROM employee_tasks t
        LEFT JOIN users u_assigned ON t.user_id = u_assigned.id
        LEFT JOIN employees e ON t.employee_id = e.id OR u_assigned.employee_id = e.id
        LEFT JOIN companies c ON t.company_id = c.id
        LEFT JOIN users u_creator ON t.assigned_by = u_creator.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(t.modified_by, t.assigned_by, t.user_id)
        WHERE (${isAllTasks} OR t.company_id = ${targetCompId})
          AND (${targetDateVal === null} OR (t.due_date IS NOT NULL AND t.due_date::date = ${targetDateVal}::date) OR t.created_at::date = ${targetDateVal}::date)
          AND (${statusVal === null} OR t.status = ${statusVal})
          AND (
            ${searchPat === null}
            OR COALESCE(t.title, '') ILIKE ${searchPat}
            OR COALESCE(t.description, '') ILIKE ${searchPat}
            OR COALESCE(e.name, u_assigned.username, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY t.due_date DESC NULLS LAST, t.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);

      return res.status(200).json({
        success: true,
        tasks: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === 'my-tasks') {
      const targetDateVal = String(req.query.date || '').trim() || null;
      const rawStatus = String(req.query.status || '').trim();
      const statusVal = (rawStatus && rawStatus !== 'all') ? rawStatus : null;
      const empId = user.employee_id ? parseInt(user.employee_id, 10) : null;
      const pg = parsePaginationParams(req, 10);

      const aggRows = await sql`
        SELECT COUNT(*)::int as total,
               COUNT(*) FILTER (WHERE t.status = 'pending')::int as pending,
               COUNT(*) FILTER (WHERE t.status = 'in_progress')::int as in_progress,
               COUNT(*) FILTER (WHERE t.status = 'completed')::int as completed
        FROM employee_tasks t
        WHERE (t.user_id = ${user.id} OR (${empId !== null} AND t.employee_id = ${empId}))
          AND (${targetDateVal === null} OR (t.due_date IS NOT NULL AND t.due_date::date = ${targetDateVal}::date) OR t.created_at::date = ${targetDateVal}::date)
          AND (${statusVal === null} OR t.status = ${statusVal})
      `;
      const summary = {
        total: aggRows[0]?.total || 0,
        pending: aggRows[0]?.pending || 0,
        in_progress: aggRows[0]?.in_progress || 0,
        completed: aggRows[0]?.completed || 0
      };

      const rows = await sql`
        SELECT t.*,
               COALESCE(e.name, u_assigned.username) as employee_name,
               c.name as company_name,
               u_creator.username as assigned_by_name,
               u_mod.username as modified_by_username
        FROM employee_tasks t
        LEFT JOIN users u_assigned ON t.user_id = u_assigned.id
        LEFT JOIN employees e ON (${empId !== null} AND (t.employee_id = e.id OR u_assigned.employee_id = e.id))
                              OR (${empId === null} AND t.employee_id = e.id)
        LEFT JOIN companies c ON t.company_id = c.id
        LEFT JOIN users u_creator ON t.assigned_by = u_creator.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(t.modified_by, t.assigned_by, t.user_id)
        WHERE (t.user_id = ${user.id} OR (${empId !== null} AND t.employee_id = ${empId}))
          AND (${targetDateVal === null} OR (t.due_date IS NOT NULL AND t.due_date::date = ${targetDateVal}::date) OR t.created_at::date = ${targetDateVal}::date)
          AND (${statusVal === null} OR t.status = ${statusVal})
        ORDER BY t.due_date DESC NULLS LAST, t.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);

      return res.status(200).json({
        success: true,
        tasks: rows,
        summary,
        pagination: pg.isPaged ? buildPaginationMeta(summary.total, pg.page, pg.limit) : undefined
      });
    }

    else if (action === 'task-create') {
      if (!hasAnyRole(user, ['superadmin', 'storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])) {
        return res.status(403).json({ error: 'Access denied. Managers only can assign tasks.' });
      }
      const { company_id, user_id, employee_id, title, description, priority, due_date } = req.body;
      const isSuper = isSuperadminUser(user);
      const compId = isSuper ? (company_id ? parseInt(company_id) : user.company_id) : toSafeInt(user.company_id, 0);
      if ((!user_id && !employee_id) || !title) {
        return res.status(400).json({ error: 'Assignee User/Employee and Task Title required' });
      }

      const userIdVal = user_id ? parseInt(user_id) : null;
      const empIdVal = employee_id ? parseInt(employee_id) : null;
      if (!isSuper) {
        if (userIdVal) {
          const uCheck = await sql`SELECT company_id FROM users WHERE id = ${userIdVal} LIMIT 1`;
          if (uCheck.length === 0 || Number(uCheck[0].company_id) !== Number(compId)) {
            return res.status(403).json({ error: 'Access denied. Cannot assign tasks to users outside your company.' });
          }
        }
        if (empIdVal) {
          const eCheck = await sql`SELECT company_id FROM employees WHERE id = ${empIdVal} LIMIT 1`;
          if (eCheck.length === 0 || Number(eCheck[0].company_id) !== Number(compId)) {
            return res.status(403).json({ error: 'Access denied. Cannot assign tasks to employees outside your company.' });
          }
        }
      }

      const newTask = await sql`
        INSERT INTO employee_tasks (company_id, user_id, employee_id, assigned_by, title, description, priority, due_date, status)
        VALUES (${compId || null}, ${userIdVal}, ${empIdVal}, ${user.id}, ${title}, ${description || null}, ${priority || 'medium'}, ${due_date || null}, 'pending')
        RETURNING *
      `;
      const taskPrio = normalizePriority(priority || 'medium');
      await safeEmitNotification(sql, {
        companyId: compId || null,
        targetUserIds: userIdVal ? [userIdVal] : [],
        targetEmployeeIds: empIdVal ? [empIdVal] : [],
        includeSuperadmins: false,
        excludeActor: false,
        actorUser: user,
        priority: taskPrio,
        module: "general",
        category: "task_assigned",
        icon: taskPrio === "critical" || taskPrio === "high" ? "🔥" : "📋",
        title: `New Work Task Assigned: ${title}`,
        message: `${description ? `${description} — ` : ""}${due_date ? `Due: ${due_date}. ` : ""}Assigned by ${user.username}.`,
        targetRoute: "gen_today_tasks",
        referenceType: "employee_tasks",
        referenceId: newTask[0]?.id
      });
      return res.status(200).json({ success: true, task: newTask[0], message: 'Work task assigned successfully' });
    }

    else if (action === 'task-update-status') {
      const { task_id, status } = req.body;
      const tId = toSafeInt(task_id);
      if (!tId || !status) return res.status(400).json({ error: 'task_id and status required' });

      const existingRows = await sql`
        SELECT id, user_id, employee_id, assigned_by, company_id, title
        FROM employee_tasks
        WHERE id = ${tId}
        LIMIT 1
      `;
      if (existingRows.length === 0) return res.status(404).json({ error: 'Task not found' });
      const existingTask = existingRows[0];
      const isAssignee = Number(existingTask.user_id) === Number(user.id)
        || (user.employee_id && Number(existingTask.employee_id) === Number(user.employee_id));
      const isCompanyManager = hasAnyRole(user, ['storeadmin', 'store_admin', 'hr', 'hr_manager', 'admin', 'owner'])
        && Number(existingTask.company_id) === Number(user.company_id);

      if (!isSuperadminUser(user) && !isAssignee && !isCompanyManager) {
        return res.status(403).json({ error: 'Access denied. You cannot modify tasks assigned to another user or company.' });
      }

      const updatedTaskRows = await sql`UPDATE employee_tasks SET status = ${status}, updated_at = NOW() WHERE id = ${tId} RETURNING id, title, assigned_by, company_id`;
      const tRow = updatedTaskRows[0];
      if (tRow) {
        await safeEmitNotification(sql, {
          companyId: tRow.company_id || user.company_id || null,
          targetUserIds: tRow.assigned_by ? [tRow.assigned_by] : [],
          includeSuperadmins: true,
          excludeActor: true,
          actorUser: user,
          priority: String(status).toLowerCase() === "completed" ? "high" : "low",
          module: "superadmin",
          category: "task_status_updated",
          icon: String(status).toLowerCase() === "completed" ? "✅" : "🔄",
          title: `Task "${tRow.title || `#${task_id}`}" Marked ${status.replace(/_/g, " ").toUpperCase()}`,
          message: `Updated by @${user.username}.`,
          targetRoute: "sa_work_mgmt",
          referenceType: "employee_tasks",
          referenceId: tRow.id
        });
      }
      return res.status(200).json({ success: true, message: `Task status updated to ${status}` });
    }

    else if (action === 'audit-logs-list') {
      if (user.role !== 'superadmin' && String(user.username || '').toLowerCase().trim() !== 'superadmin') {
        return res.status(403).json({ error: 'Superadmin access required to view Action & Audit Logs' });
      }
      await ensureAuditLogsSchema(sql);
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const rawModule = String(req.query.module || 'all').trim().toLowerCase();
      const moduleFilter = (rawModule && rawModule !== 'all') ? rawModule : null;
      const fromDate = toSafeDateStr(req.query.from_date);
      const toDate = toSafeDateStr(req.query.to_date);
      const compIdRaw = req.query.company_id;
      const compId = (compIdRaw && compIdRaw !== 'all') ? toSafeInt(compIdRaw) : null;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM audit_logs a
              LEFT JOIN users u ON a.user_id = u.id
              LEFT JOIN companies c ON a.company_id = c.id
              WHERE (${moduleFilter === null} OR LOWER(COALESCE(a.module, '')) = ${moduleFilter})
                AND (${compId === null} OR a.company_id = ${compId})
                AND (${fromDate === null} OR a.created_at::date >= ${fromDate}::date)
                AND (${toDate === null} OR a.created_at::date <= ${toDate}::date)
                AND (
                  ${searchPat === null}
                  OR COALESCE(a.username, u.username, '') ILIKE ${searchPat}
                  OR COALESCE(a.user_full_name, u.full_name, '') ILIKE ${searchPat}
                  OR COALESCE(a.action, '') ILIKE ${searchPat}
                  OR COALESCE(a.entity, '') ILIKE ${searchPat}
                  OR COALESCE(a.reason, '') ILIKE ${searchPat}
                  OR COALESCE(a.ip_address, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        sql`
          SELECT a.id, a.company_id, c.name as company_name,
                 a.user_id, COALESCE(NULLIF(a.username, ''), u.username, 'system') as username,
                 COALESCE(NULLIF(a.user_full_name, ''), NULLIF(u.full_name, ''), NULLIF(a.username, ''), u.username, 'system') as modified_by_name,
                 a.action, a.module, a.entity, a.record_id, a.record_ids_json,
                 a.old_value_json, a.new_value_json, a.reason, a.ip_address,
                 COALESCE(a.created_at, a.timestamp) as created_at,
                 COALESCE(a.created_at, a.timestamp) as modified_at
          FROM audit_logs a
          LEFT JOIN users u ON a.user_id = u.id
          LEFT JOIN companies c ON a.company_id = c.id
          WHERE (${moduleFilter === null} OR LOWER(COALESCE(a.module, '')) = ${moduleFilter})
            AND (${compId === null} OR a.company_id = ${compId})
            AND (${fromDate === null} OR a.created_at::date >= ${fromDate}::date)
            AND (${toDate === null} OR a.created_at::date <= ${toDate}::date)
            AND (
              ${searchPat === null}
              OR COALESCE(a.username, u.username, '') ILIKE ${searchPat}
              OR COALESCE(a.user_full_name, u.full_name, '') ILIKE ${searchPat}
              OR COALESCE(a.action, '') ILIKE ${searchPat}
              OR COALESCE(a.entity, '') ILIKE ${searchPat}
              OR COALESCE(a.reason, '') ILIKE ${searchPat}
              OR COALESCE(a.ip_address, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
          ORDER BY COALESCE(a.created_at, a.timestamp) DESC, a.id DESC
          LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
        `
      ]);

      const totalCount = cntRows ? (cntRows[0]?.total || 0) : rows.length;
      return res.status(200).json({
        success: true,
        logs: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else {
      return res.status(404).json({ error: `Action '${action}' not recognized` });
    }

  } catch (error) {
    console.error(`api/super error [${action}]:`, error);
    return res.status(500).json(safeErrorPayload('Server error', error));
  }
});
