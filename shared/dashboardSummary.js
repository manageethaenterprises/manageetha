const { toSafeInt, toSafeDateStr, isSuperadminUser, canAccessCompany } = require("./sqlSafety");

/**
 * Consolidated executive KPI + company breakdown + cashflow chart summary.
 * Consolidates 10 separate table scans into 4 parallel queries and is shared
 * across /api/reports?action=dashboard-summary and /api/super?action=dashboard-stats.
 */
async function computeConsolidatedDashboardSummary(sql, { user, req }) {
  const isSuper = isSuperadminUser(user);
  const requestedComp = req.query.company_id || user.company_id || (isSuper ? "all" : "1");

  if (!isSuper && requestedComp && requestedComp !== "all") {
    const allowed = await canAccessCompany(sql, user, requestedComp, { allowFamily: true });
    if (!allowed) {
      const err = new Error("Access denied. You can only view dashboard stats for your own company.");
      err.statusCode = 403;
      throw err;
    }
  }

  const companyId = isSuper
    ? requestedComp
    : (requestedComp === "all" ? String(toSafeInt(user.company_id, 1)) : requestedComp);
  const startDate = toSafeDateStr(req.query.start_date, "1970-01-01");
  const endDate = toSafeDateStr(req.query.end_date, "2099-12-31");

  const cId = companyId !== "all" ? toSafeInt(companyId) : null;
  const filterCompany = Boolean(cId);

  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const spanDays = (!isNaN(startMs) && !isNaN(endMs)) ? Math.max(0, Math.round((endMs - startMs) / 86400000)) : 365;
  const granularity = spanDays <= 62 ? "day" : "month";
  const bucketFmt = granularity === "day" ? "YYYY-MM-DD" : "YYYY-MM";

  let companyIds = [];
  if (filterCompany) {
    companyIds = [cId];
    try {
      const children = await sql`SELECT id FROM companies WHERE parent_company_id = ${cId}`;
      children.forEach((c) => {
        if (!companyIds.includes(c.id)) companyIds.push(c.id);
      });
    } catch (_) {}
  }

  const useAllCompanies = !filterCompany;

  const [coreKpiRows, companyBreakdown, coreSeriesRows, optionalReturnsAndSalaries] = await Promise.all([
    // 1. Combined scalar KPIs across core tables (1 round-trip instead of 5)
    sql`
      SELECT 'sales' AS metric, COALESCE(SUM(grand_total), 0)::numeric AS amount, COUNT(id)::int AS row_count
      FROM sales
      WHERE sale_date BETWEEN ${startDate} AND ${endDate}
        AND COALESCE(cancelled, false) = false
        AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
      UNION ALL
      SELECT 'services', COALESCE(SUM(grand_total), 0)::numeric, COUNT(id)::int
      FROM service_jobs
      WHERE created_at::date BETWEEN ${startDate} AND ${endDate}
        AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
      UNION ALL
      SELECT 'expenses', COALESCE(SUM(amount), 0)::numeric, COUNT(id)::int
      FROM expenses
      WHERE expense_date BETWEEN ${startDate} AND ${endDate}
        AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')
        AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
      UNION ALL
      SELECT 'purchases', COALESCE(SUM(grand_total), 0)::numeric, COUNT(id)::int
      FROM purchases
      WHERE purchase_date BETWEEN ${startDate} AND ${endDate}
        AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
      UNION ALL
      SELECT 'capital', COALESCE(SUM(new_value), 0)::numeric, COUNT(*)::int
      FROM capital_entries
      WHERE id IN (SELECT MAX(id) FROM capital_entries GROUP BY company_id)
        AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
    `,

    // 2. Per-company performance breakdown
    (isSuper && companyId === "all")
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
            WHERE (return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate})) GROUP BY company_id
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
            WHERE (return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate})) GROUP BY company_id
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

    // 3. Core chart time series
    sql`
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
          AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
        GROUP BY 1
        UNION ALL
        SELECT TO_CHAR(created_at::date, ${bucketFmt}) as bucket, 0::numeric, SUM(grand_total), 0::numeric, 0::numeric
        FROM service_jobs
        WHERE created_at IS NOT NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}
          AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
        GROUP BY 1
        UNION ALL
        SELECT TO_CHAR(expense_date::date, ${bucketFmt}) as bucket, 0::numeric, 0::numeric, SUM(amount), 0::numeric
        FROM expenses
        WHERE expense_date IS NOT NULL AND expense_date BETWEEN ${startDate} AND ${endDate}
          AND (receipt_number IS NULL OR receipt_number NOT LIKE 'EXP-PUR-%')
          AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
        GROUP BY 1
        UNION ALL
        SELECT TO_CHAR(purchase_date::date, ${bucketFmt}) as bucket, 0::numeric, 0::numeric, 0::numeric, SUM(grand_total)
        FROM purchases
        WHERE purchase_date IS NOT NULL AND purchase_date BETWEEN ${startDate} AND ${endDate}
          AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
        GROUP BY 1
      ) core_streams
      WHERE bucket IS NOT NULL
      GROUP BY bucket
      ORDER BY bucket ASC
    `.catch(() => []),

    // 4. Optional returns + salaries grouped by bucket (replaces 3 separate queries with 1 GROUP BY bucket)
    sql`
      SELECT bucket,
             SUM(returns)::numeric(15,2) as returns,
             SUM(returns_count)::int as returns_count,
             SUM(salaries)::numeric(15,2) as salaries
      FROM (
        SELECT TO_CHAR(COALESCE(return_date::date, created_at::date), ${bucketFmt}) as bucket,
               SUM(refund_amount) as returns,
               COUNT(id)::int as returns_count,
               0::numeric as salaries
        FROM sales_returns
        WHERE (return_date::date BETWEEN ${startDate} AND ${endDate} OR (return_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}))
          AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
        GROUP BY 1
        UNION ALL
        SELECT TO_CHAR(COALESCE(payment_date::date, created_at::date), ${bucketFmt}) as bucket,
               0::numeric,
               0::int,
               SUM(net_salary)
        FROM payroll
        WHERE payment_status = 'paid'
          AND (payment_date BETWEEN ${startDate} AND ${endDate} OR (payment_date IS NULL AND created_at::date BETWEEN ${startDate} AND ${endDate}))
          AND (${useAllCompanies} OR company_id = ANY(${companyIds}))
        GROUP BY 1
      ) extra_streams
      WHERE bucket IS NOT NULL
      GROUP BY bucket
      ORDER BY bucket ASC
    `.catch(() => [])
  ]);

  const kpiMap = new Map((coreKpiRows || []).map((r) => [r.metric, r]));
  const salesRow = kpiMap.get("sales") || { amount: 0, row_count: 0 };
  const svcRow = kpiMap.get("services") || { amount: 0, row_count: 0 };
  const expRow = kpiMap.get("expenses") || { amount: 0, row_count: 0 };
  const purRow = kpiMap.get("purchases") || { amount: 0, row_count: 0 };
  const capRow = kpiMap.get("capital") || { amount: 0, row_count: 0 };

  let totalReturnsAmt = 0;
  let countReturns = 0;
  let totalSalariesAmt = 0;
  (Array.isArray(optionalReturnsAndSalaries) ? optionalReturnsAndSalaries : []).forEach((r) => {
    totalReturnsAmt += parseFloat(r.returns || 0);
    countReturns += parseInt(r.returns_count || 0, 10) || 0;
    totalSalariesAmt += parseFloat(r.salaries || 0);
  });

  const totalSalesGross = parseFloat(salesRow.amount || 0);
  const netSales = totalSalesGross - totalReturnsAmt;
  const totalServiceAmt = parseFloat(svcRow.amount || 0);
  const totalExpensesAmt = parseFloat(expRow.amount || 0);
  const totalPurchasesAmt = parseFloat(purRow.amount || 0);
  const totalRevenue = netSales + totalServiceAmt;
  const totalOutflow = totalExpensesAmt + totalSalariesAmt + totalPurchasesAmt;
  const netProfit = totalRevenue - totalOutflow;

  const seriesMap = new Map();
  const upsertBucket = (b) => {
    if (!b) return null;
    if (!seriesMap.has(b)) {
      seriesMap.set(b, { bucket: b, sales: 0, services: 0, returns: 0, expenses: 0, salaries: 0, purchases: 0 });
    }
    return seriesMap.get(b);
  };

  (Array.isArray(coreSeriesRows) ? coreSeriesRows : []).forEach((r) => {
    const entry = upsertBucket(r.bucket);
    if (!entry) return;
    entry.sales += parseFloat(r.sales || 0);
    entry.services += parseFloat(r.services || 0);
    entry.expenses += parseFloat(r.expenses || 0);
    entry.purchases += parseFloat(r.purchases || 0);
  });

  (Array.isArray(optionalReturnsAndSalaries) ? optionalReturnsAndSalaries : []).forEach((r) => {
    const entry = upsertBucket(r.bucket);
    if (!entry) return;
    entry.returns += parseFloat(r.returns || 0);
    entry.salaries += parseFloat(r.salaries || 0);
  });

  const chartSeries = Array.from(seriesMap.values())
    .sort((a, b) => a.bucket.localeCompare(b.bucket))
    .map((item) => {
      const inflow = (item.sales - item.returns) + item.services;
      const outflow = item.expenses + item.salaries + item.purchases;
      return { ...item, inflow, outflow, net: inflow - outflow };
    });

  return {
    success: true,
    stats: {
      total_sales: totalSalesGross,
      count_sales: parseInt(salesRow.row_count || 0, 10) || 0,
      total_returns: totalReturnsAmt,
      count_returns: countReturns,
      net_sales: netSales,
      total_service: totalServiceAmt,
      count_services: parseInt(svcRow.row_count || 0, 10) || 0,
      total_expenses: totalExpensesAmt,
      total_salaries: totalSalariesAmt,
      total_purchases: totalPurchasesAmt,
      total_revenue: totalRevenue,
      total_outflow: totalOutflow,
      net_profit: netProfit,
      is_loss: netProfit < 0,
      current_capital: parseFloat(capRow.amount || 0)
    },
    company_breakdown: companyBreakdown,
    chart_series: chartSeries,
    chart_meta: {
      granularity,
      start_date: startDate,
      end_date: endDate,
      company_scope: companyId
    }
  };
}

module.exports = { computeConsolidatedDashboardSummary };
