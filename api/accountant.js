const { getSQL } = require("../shared/db");
const { getNextFamilyExpenseNumber } = require("../shared/companyFamily");
const {
  validateAndNormalizeUpload,
  applyNoIndexSecurityHeaders,
  parseStoredDataUrlForDownload
} = require("../shared/uploadSecurity");
const {
  parsePaginationParams,
  buildPaginationMeta,
  normalizeSearchQuery
} = require("../shared/pagination");
const { verifySessionToken } = require("../shared/authSession");
const { toSafeInt, isSuperadminUser, hasAnyRole, canAccessCompany, safeErrorPayload } = require("../shared/sqlSafety");
const ACCOUNTANT_MGMT_ROLES = ["superadmin", "super_admin", "storeadmin", "store_admin", "accountant", "admin", "owner"];
const { withRequestMonitor } = require("../shared/securityMonitor");
const { MODULE_AUDIT_TABLES, ensureAuditColumnsForTables, hydrateActorUsernames } = require("../shared/auditTrail");
const { safeEmitNotification } = require("../shared/notificationCenter");

let capitalColEnsured = false;
let expensesBootEnsured = false;
let bankStmtsTableEnsured = false;
let assetsLiabilitiesTableEnsured = false;

module.exports = withRequestMonitor("accountant", async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  const user = await verifySessionToken(req, sql);
  if (!user) return res.status(401).json({ error: "Unauthorized. Please login." });
  const action = req.query.action || req.body?.action || "capital-get";

  try {
    const isSuper = isSuperadminUser(user);
    const isAccountantUser = hasAnyRole(user, ACCOUNTANT_MGMT_ROLES);
    const rawComp = req.query.company_id || req.body?.company_id || (isSuper ? "all" : user.company_id);
    if (!isSuper && rawComp && rawComp !== "all" && !(await canAccessCompany(sql, user, rawComp, { allowFamily: false }))) {
      return res.status(403).json({ error: "Access denied. Cannot access another company's financial records." });
    }
    const compQuery = isSuper ? rawComp : toSafeInt(user.company_id, 1);
    const isAll = isSuper && (!compQuery || compQuery === "all" || isNaN(parseInt(compQuery)));
    if (action !== "bank-accounts-list" && action !== "view-doc" && action !== "document-get" && !isAccountantUser) {
      return res.status(403).json({ error: "Access denied. Accountant, Storeadmin, or Superadmin access required." });
    }
    await ensureAuditColumnsForTables(sql, "accountant", MODULE_AUDIT_TABLES.accountant);

    // ═══════════════ CAPITAL MANAGEMENT ═══════════════
    if (action === "capital-get") {
      const pg = parsePaginationParams(req, 10);
      const cId = isAll ? null : parseInt(compQuery, 10);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM capital_entries ce
          WHERE (${isAll} OR ce.company_id = ${cId})
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT ce.id, ce.company_id, ce.financial_year_id, ce.old_value, ce.new_value,
               ce.effective_date, ce.reason, ce.changed_by, ce.created_at, ce.bank_account_id,
               COALESCE(ce.modified_by, ce.changed_by) as modified_by,
               COALESCE(NULLIF(CASE WHEN ce.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(ce.modified_by_name) END, ''), u_mod.username, u.username) as modified_by_name,
               COALESCE(ce.modified_at, ce.created_at) as modified_at,
               (ce.auditor_report_attachment IS NOT NULL AND octet_length(ce.auditor_report_attachment) > 10) as has_auditor_report,
               c.name as company_name, u.username as changed_by_user
        FROM capital_entries ce
        LEFT JOIN companies c ON ce.company_id = c.id
        LEFT JOIN users u ON ce.changed_by = u.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(ce.modified_by, ce.changed_by)
        WHERE (${isAll} OR ce.company_id = ${cId})
        ORDER BY ce.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        capital_history: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "capital-set") {
      const { company_id, new_value, reason, auditor_report } = req.body;
      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : null) : user.company_id;

      if (!compId || !new_value) return res.status(400).json({ error: "Company ID and new_value required" });
      if (!auditor_report || !String(auditor_report).trim()) return res.status(400).json({ error: "Auditor Report file upload is mandatory!" });

      const docCheck = validateAndNormalizeUpload(auditor_report, {
        mode: "doc_or_image",
        allowEmpty: false,
        label: "Auditor Report"
      });
      if (!docCheck.ok) return res.status(400).json({ error: docCheck.error });

      if (!capitalColEnsured) {
        try { await sql`ALTER TABLE capital_entries ADD COLUMN IF NOT EXISTS auditor_report_attachment TEXT`; } catch (e) {}
        capitalColEnsured = true;
      }

      // Check if capital editing is enabled for this company
      const compInfo = await sql`SELECT capital_editable FROM companies WHERE id = ${compId}`;
      if (compInfo.length > 0 && !compInfo[0].capital_editable && user.role !== 'superadmin') {
        return res.status(403).json({ error: "Capital editing is locked by Superadmin for this company." });
      }

      // Fetch last capital value
      const last = await sql`
        SELECT new_value FROM capital_entries WHERE company_id = ${compId} ORDER BY id DESC LIMIT 1
      `;
      const oldValue = last.length > 0 ? parseFloat(last[0].new_value) : 0;

      const entry = await sql`
        INSERT INTO capital_entries (company_id, old_value, new_value, effective_date, reason, auditor_report_attachment, changed_by)
        VALUES (${compId}, ${oldValue}, ${parseFloat(new_value)}, CURRENT_DATE, ${reason || 'Capital adjustment'}, ${docCheck.value}, ${user.id})
        RETURNING id, company_id, financial_year_id, old_value, new_value, effective_date, reason, changed_by, created_at
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "accountant",
        category: "capital_updated",
        icon: "💰",
        title: `Working Capital Updated: ₹${oldValue.toLocaleString("en-IN")} -> ₹${parseFloat(new_value).toLocaleString("en-IN")}`,
        message: `Reason: ${reason || "Capital adjustment"} • Updated by @${user.username}.`,
        targetRoute: "acc_capital",
        referenceType: "capital_entries",
        referenceId: entry[0]?.id
      });

      return res.status(200).json({ success: true, capital: entry[0], message: "Working capital updated successfully" });
    }

    // ═══════════════ EXPENSES MANAGEMENT ═══════════════
    else if (action === "expenses-list") {
      if (!expensesBootEnsured) {
        try {
          await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS invoice_date DATE;`;
          await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gstin VARCHAR(50);`;
          await sql`
            UPDATE expenses e
            SET invoice_date = p.purchase_date
            FROM purchases p
            WHERE e.invoice_date IS NULL
              AND e.receipt_number = ('EXP-PUR-' || p.id::text)
              AND p.purchase_date IS NOT NULL;
          `;
          await sql`
            UPDATE expenses e
            SET invoice_date = COALESCE(s.invoice_date, s.sale_date)
            FROM sales s
            WHERE e.invoice_date IS NULL
              AND e.receipt_number = ('EXP-INC-' || s.id::text)
              AND (s.invoice_date IS NOT NULL OR s.sale_date IS NOT NULL);
          `;
          await sql`
            INSERT INTO expenses (
              company_id, expense_date, invoice_date, category, dealer_receiver, amount, payment_mode,
              description, receipt_number, approval_status, created_by
            )
            SELECT 
              s.company_id, 
              COALESCE(s.incentive_release_date, s.created_at, CURRENT_DATE), 
              COALESCE(s.invoice_date, s.sale_date),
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
          expensesBootEnsured = true;
        } catch (colErr) {}
      }

      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const cId = isAll ? null : parseInt(compQuery, 10);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM expenses e
          LEFT JOIN companies c ON e.company_id = c.id
          WHERE (${isAll} OR e.company_id = ${cId})
            AND (
              ${searchPat === null}
              OR COALESCE(e.receipt_number, '') ILIKE ${searchPat}
              OR COALESCE(e.category, '') ILIKE ${searchPat}
              OR COALESCE(e.dealer_receiver, '') ILIKE ${searchPat}
              OR COALESCE(e.gstin, '') ILIKE ${searchPat}
              OR COALESCE(e.payment_mode, '') ILIKE ${searchPat}
              OR COALESCE(e.description, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT e.id, e.company_id, e.expense_date, e.category, e.dealer_receiver,
               e.dealer_receiver_number, e.dealer_receiver_email, e.dealer_receiver_company,
               e.gstin, e.amount, e.gst_details_json, e.payment_mode, e.transaction_ref,
               e.bank_account, e.bank_account_id, e.description, e.approval_status,
               e.approved_by, e.receipt_number, e.created_by, e.created_at,
               COALESCE(e.modified_by, e.created_by) as modified_by,
               COALESCE(NULLIF(CASE WHEN e.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(e.modified_by_name) END, ''), u_mod.username, u.username) as modified_by_name,
               COALESCE(e.modified_at, e.created_at) as modified_at,
               (e.attachment IS NOT NULL AND octet_length(e.attachment) > 10) as has_attachment,
               COALESCE(e.invoice_date, p.purchase_date, s.invoice_date, s.sale_date) as invoice_date,
               c.name as company_name, u.username as created_by_user
        FROM expenses e
        LEFT JOIN purchases p ON e.receipt_number = ('EXP-PUR-' || p.id::text)
        LEFT JOIN sales s ON e.receipt_number = ('EXP-INC-' || s.id::text)
        LEFT JOIN companies c ON e.company_id = c.id
        LEFT JOIN users u ON e.created_by = u.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(e.modified_by, e.created_by)
        WHERE (${isAll} OR e.company_id = ${cId})
          AND (
            ${searchPat === null}
            OR COALESCE(e.receipt_number, '') ILIKE ${searchPat}
            OR COALESCE(e.category, '') ILIKE ${searchPat}
            OR COALESCE(e.dealer_receiver, '') ILIKE ${searchPat}
            OR COALESCE(e.gstin, '') ILIKE ${searchPat}
            OR COALESCE(e.payment_mode, '') ILIKE ${searchPat}
            OR COALESCE(e.description, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY e.expense_date DESC, e.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        expenses: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "expense-create") {
      if (!expensesBootEnsured) {
        try {
          await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS invoice_date DATE;`;
          await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gstin VARCHAR(50);`;
          expensesBootEnsured = true;
        } catch (colErr) {}
      }
      const {
        company_id, expense_date, invoice_date, category, dealer_receiver, gstin, amount, payment_mode, description
      } = req.body;

      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : null) : user.company_id;
      if (!compId || !category || !amount) {
        return res.status(400).json({ error: "Company, Category, and Amount required" });
      }

      const receiptNo = await getNextFamilyExpenseNumber(sql, compId);

      const exp = await sql`
        INSERT INTO expenses (
          company_id, expense_date, invoice_date, category, dealer_receiver, gstin, amount, payment_mode,
          description, receipt_number, approval_status, created_by
        ) VALUES (
          ${compId}, ${expense_date ? new Date(expense_date) : new Date()}, ${invoice_date ? new Date(invoice_date) : null}, ${category}, ${dealer_receiver || null}, ${gstin ? gstin.trim().toUpperCase() : null},
          ${parseFloat(amount)}, ${payment_mode || 'cash'}, ${description || null},
          ${receiptNo}, 'approved', ${user.id}
        )
        RETURNING *
      `;

      const compRows = await sql`SELECT name FROM companies WHERE id = ${compId}`;
      const savedExp = { 
        ...exp[0], 
        company_name: compRows[0]?.name || '', 
        created_by_user: user.username || user.name || '' 
      };

      const expAmt = parseFloat(amount || 0);
      await safeEmitNotification(sql, {
        companyId: compId,
        companyName: compRows[0]?.name || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: expAmt >= 25000,
        excludeActor: true,
        actorUser: user,
        priority: expAmt >= 25000 ? "high" : "medium",
        module: "accountant",
        category: "expense_created",
        icon: "💸",
        title: `Expense Recorded: ₹${expAmt.toLocaleString("en-IN")} (${category})`,
        message: `${dealer_receiver ? `Payee: ${dealer_receiver} • ` : ""}Receipt #${receiptNo}.`,
        targetRoute: "acc_expenses",
        referenceType: "expenses",
        referenceId: exp[0]?.id
      });

      return res.status(200).json({ success: true, expense: savedExp, message: "Expense recorded successfully" });
    }

    else if (action === "expense-update") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Access denied. Only Superadmin can edit expenses." });
      }
      try {
        await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS invoice_date DATE;`;
        await sql`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gstin VARCHAR(50);`;
      } catch (colErr) {}
      const { id, expense_date, invoice_date, category, dealer_receiver, gstin, amount, payment_mode, description } = req.body;
      const expId = parseInt(id);
      if (!expId) return res.status(400).json({ error: "Expense ID required" });

      const updated = await sql`
        UPDATE expenses SET
          category = COALESCE(${category}, category),
          expense_date = COALESCE(${expense_date ? new Date(expense_date) : null}, expense_date),
          invoice_date = ${invoice_date ? new Date(invoice_date) : null},
          dealer_receiver = ${dealer_receiver || null},
          gstin = ${gstin ? gstin.trim().toUpperCase() : null},
          amount = ${parseFloat(amount || 0)},
          payment_mode = ${payment_mode || 'cash'},
          description = ${description || null}
        WHERE id = ${expId}
        RETURNING *
      `;

      return res.status(200).json({ success: true, expense: updated[0], message: "Expense updated successfully!" });
    }

    else if (action === "expense-delete") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Access denied. Only Superadmin can delete expenses." });
      }
      const expId = parseInt(req.query.id || req.body?.id);
      if (!expId) return res.status(400).json({ error: "Expense ID required" });

      const deleted = await sql`DELETE FROM expenses WHERE id = ${expId} RETURNING *`;
      if (deleted.length === 0) return res.status(404).json({ error: "Expense entry not found" });

      await safeEmitNotification(sql, {
        companyId: deleted[0]?.company_id || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "accountant",
        category: "expense_deleted",
        icon: "🗑️",
        title: `Expense Deleted (#${deleted[0]?.receipt_number || expId})`,
        message: `₹${parseFloat(deleted[0]?.amount || 0).toLocaleString("en-IN")} (${deleted[0]?.category || "Expense"}) removed by @${user.username}.`,
        targetRoute: "acc_expenses"
      });

      return res.status(200).json({ success: true, message: "Expense deleted successfully!" });
    }

    // ═══════════════ LOANS MANAGEMENT ═══════════════
    else if (action === "loans-list") {
      const pg = parsePaginationParams(req, 10);
      const cId = isAll ? null : parseInt(compQuery, 10);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total FROM loans l WHERE (${isAll} OR l.company_id = ${cId})
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT l.*, c.name as company_name, u_mod.username as modified_by_username
        FROM loans l
        LEFT JOIN companies c ON l.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = l.modified_by
        WHERE (${isAll} OR l.company_id = ${cId})
        ORDER BY l.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        loans: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "loan-create") {
      const {
        company_id, lender_name, loan_type, principal_amount, interest_rate, tenure_months, emi_amount
      } = req.body;

      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : null) : user.company_id;
      if (!compId || !lender_name || !principal_amount) {
        return res.status(400).json({ error: "Company, Lender Name, and Principal Amount required" });
      }

      const loan = await sql`
        INSERT INTO loans (
          company_id, lender_name, loan_type, principal_amount, disbursed_amount,
          interest_rate, tenure_months, emi_amount, outstanding_principal, status
        ) VALUES (
          ${compId}, ${lender_name}, ${loan_type || 'business_loan'}, ${parseFloat(principal_amount)},
          ${parseFloat(principal_amount)}, ${parseFloat(interest_rate || 0)}, ${parseInt(tenure_months || 12)},
          ${parseFloat(emi_amount || 0)}, ${parseFloat(principal_amount)}, 'active'
        )
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "high",
        module: "accountant",
        category: "loan_created",
        icon: "🏦",
        title: `Loan Recorded: ₹${parseFloat(principal_amount).toLocaleString("en-IN")} (${lender_name})`,
        message: `Tenure: ${parseInt(tenure_months || 12, 10)}m @ ${parseFloat(interest_rate || 0)}% • EMI: ₹${parseFloat(emi_amount || 0).toLocaleString("en-IN")}.`,
        targetRoute: "acc_loans",
        referenceType: "loans",
        referenceId: loan[0]?.id
      });

      return res.status(200).json({ success: true, loan: loan[0], message: "Business loan recorded" });
    }

    // ═══════════════ BANK ACCOUNTS MANAGEMENT ═══════════════
    else if (action === "bank-accounts-list") {
      let rows;
      if (isAll) {
        rows = await sql`
          SELECT b.*, c.name as company_name, u_mod.username as modified_by_username
          FROM bank_accounts b
          LEFT JOIN companies c ON b.company_id = c.id
          LEFT JOIN users u_mod ON u_mod.id = b.modified_by
          ORDER BY b.is_primary DESC, b.created_at DESC
        `;
      } else {
        rows = await sql`
          SELECT b.*, c.name as company_name, u_mod.username as modified_by_username
          FROM bank_accounts b
          LEFT JOIN companies c ON b.company_id = c.id
          LEFT JOIN users u_mod ON u_mod.id = b.modified_by
          WHERE b.company_id = ${parseInt(compQuery)}
          ORDER BY b.is_primary DESC, b.created_at DESC
        `;
      }
      hydrateActorUsernames(rows);
      return res.status(200).json({ success: true, bank_accounts: rows });
    }

    else if (action === "bank-account-create") {
      const {
        company_id, bank_name, account_name, account_number, ifsc_code,
        branch_name, branch_address, account_type, opening_balance, current_balance,
        upi_id, is_primary
      } = req.body;

      const compId = user.role === "superadmin" ? (company_id ? parseInt(company_id) : (user.company_id || 1)) : (user.company_id || 1);
      if (!compId || !bank_name || !account_number || !ifsc_code) {
        return res.status(400).json({ error: "Company, Bank Name, Account Number, and IFSC Code are required" });
      }

      const openBal = parseFloat(opening_balance || 0);
      const currBal = current_balance !== undefined && current_balance !== null ? parseFloat(current_balance) : openBal;
      const isPri = !!is_primary;

      if (isPri) {
        await sql`UPDATE bank_accounts SET is_primary = false WHERE company_id = ${compId}`;
      }

      const account = await sql`
        INSERT INTO bank_accounts (
          company_id, bank_name, account_name, account_number, ifsc_code,
          branch_name, branch_address, account_type, opening_balance, current_balance,
          upi_id, is_primary, is_active
        ) VALUES (
          ${compId}, ${bank_name.trim()}, ${account_name ? account_name.trim() : null}, ${account_number.trim()},
          ${ifsc_code.trim().toUpperCase()}, ${branch_name ? branch_name.trim() : null}, ${branch_address ? branch_address.trim() : null},
          ${account_type || 'Current'}, ${openBal}, ${currBal},
          ${upi_id ? upi_id.trim() : null}, ${isPri}, true
        )
        RETURNING *
      `;

      return res.status(200).json({ success: true, bank_account: account[0], message: "Bank account created successfully!" });
    }

    else if (action === "bank-account-update") {
      const {
        id, bank_name, account_name, account_number, ifsc_code,
        branch_name, branch_address, account_type, opening_balance, current_balance,
        upi_id, is_primary, is_active
      } = req.body;

      const accId = parseInt(id);
      if (!accId) return res.status(400).json({ error: "Bank Account ID required" });

      const existing = await sql`SELECT * FROM bank_accounts WHERE id = ${accId}`;
      if (existing.length === 0) return res.status(404).json({ error: "Bank account not found" });
      if (!isSuper && Number(existing[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot update bank account for another company." });
      }

      const compId = existing[0].company_id;
      const isPri = is_primary !== undefined ? !!is_primary : existing[0].is_primary;

      if (isPri && !existing[0].is_primary) {
        await sql`UPDATE bank_accounts SET is_primary = false WHERE company_id = ${compId}`;
      }

      const updated = await sql`
        UPDATE bank_accounts SET
          bank_name = COALESCE(${bank_name ? bank_name.trim() : null}, bank_name),
          account_name = ${account_name !== undefined ? (account_name ? account_name.trim() : null) : existing[0].account_name},
          account_number = COALESCE(${account_number ? account_number.trim() : null}, account_number),
          ifsc_code = COALESCE(${ifsc_code ? ifsc_code.trim().toUpperCase() : null}, ifsc_code),
          branch_name = ${branch_name !== undefined ? (branch_name ? branch_name.trim() : null) : existing[0].branch_name},
          branch_address = ${branch_address !== undefined ? (branch_address ? branch_address.trim() : null) : existing[0].branch_address},
          account_type = COALESCE(${account_type}, account_type),
          opening_balance = ${opening_balance !== undefined ? parseFloat(opening_balance || 0) : existing[0].opening_balance},
          current_balance = ${current_balance !== undefined ? parseFloat(current_balance || 0) : existing[0].current_balance},
          upi_id = ${upi_id !== undefined ? (upi_id ? upi_id.trim() : null) : existing[0].upi_id},
          is_primary = ${isPri},
          is_active = ${is_active !== undefined ? !!is_active : existing[0].is_active},
          updated_at = NOW()
        WHERE id = ${accId}
        RETURNING *
      `;

      return res.status(200).json({ success: true, bank_account: updated[0], message: "Bank account updated successfully!" });
    }

    else if (action === "bank-account-adjust-balance") {
      const { id, new_balance, adjustment_type, adjustment_amount, reason } = req.body;
      const accId = parseInt(id);
      if (!accId) return res.status(400).json({ error: "Bank Account ID required" });

      const existing = await sql`SELECT * FROM bank_accounts WHERE id = ${accId}`;
      if (existing.length === 0) return res.status(404).json({ error: "Bank account not found" });
      if (!isSuper && Number(existing[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot adjust bank balance for another company." });
      }

      let updatedBalance = parseFloat(existing[0].current_balance || 0);
      if (new_balance !== undefined && new_balance !== null && new_balance !== "") {
        updatedBalance = parseFloat(new_balance);
      } else if (adjustment_amount) {
        const amt = parseFloat(adjustment_amount);
        if (adjustment_type === "add" || adjustment_type === "credit") updatedBalance += amt;
        else if (adjustment_type === "subtract" || adjustment_type === "debit") updatedBalance -= amt;
      }

      const updated = await sql`
        UPDATE bank_accounts SET
          current_balance = ${updatedBalance},
          updated_at = NOW()
        WHERE id = ${accId}
        RETURNING *
      `;

      try {
        await sql`
          INSERT INTO audit_logs (company_id, user_id, action, module, entity, record_id, old_value_json, new_value_json, reason)
          VALUES (${existing[0].company_id}, ${user.id}, 'ADJUST_BALANCE', 'Accountant', 'bank_accounts', ${accId},
            ${JSON.stringify({ current_balance: existing[0].current_balance })},
            ${JSON.stringify({ current_balance: updatedBalance })},
            ${reason || 'Direct balance adjustment from settings'})
        `;
      } catch (e) {}

      await safeEmitNotification(sql, {
        companyId: existing[0]?.company_id || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "critical",
        module: "accountant",
        category: "bank_balance_adjusted",
        icon: "🏦",
        title: `Bank Account Balance Adjusted Manually`,
        message: `Account #${accId}: ₹${parseFloat(existing[0]?.current_balance || 0).toLocaleString("en-IN")} -> ₹${parseFloat(updatedBalance || 0).toLocaleString("en-IN")} (${reason || "Manual adjustment"}).`,
        targetRoute: "acc_settings",
        referenceType: "bank_accounts",
        referenceId: accId
      });

      return res.status(200).json({ success: true, bank_account: updated[0], message: "Bank balance adjusted successfully!" });
    }

    else if (action === "bank-account-delete") {
      const accId = parseInt(req.query.id || req.body?.id);
      if (!accId) return res.status(400).json({ error: "Bank Account ID required" });

      const existingAcc = await sql`SELECT id, company_id FROM bank_accounts WHERE id = ${accId} LIMIT 1`;
      if (existingAcc.length === 0) return res.status(404).json({ error: "Bank account not found" });
      if (!isSuper && Number(existingAcc[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot delete another company's bank account." });
      }

      const deleted = await sql`DELETE FROM bank_accounts WHERE id = ${accId} RETURNING *`;
      if (deleted.length === 0) return res.status(404).json({ error: "Bank account not found" });

      await safeEmitNotification(sql, {
        companyId: deleted[0]?.company_id || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "critical",
        module: "accountant",
        category: "bank_account_deleted",
        icon: "🗑️",
        title: `Bank Account Deleted (#${accId})`,
        message: `${deleted[0]?.bank_name || "Bank Account"} removed by @${user.username}.`,
        targetRoute: "acc_settings"
      });

      return res.status(200).json({ success: true, message: "Bank account removed successfully!" });
    }

    else if (action === "bank-statements-list") {
      const bankAccId = parseInt(req.query.bank_account_id || req.body?.bank_account_id);
      if (!bankAccId) return res.status(400).json({ error: "Bank Account ID required" });
      if (!isSuper) {
        const accCheck = await sql`SELECT company_id FROM bank_accounts WHERE id = ${bankAccId} LIMIT 1`;
        if (accCheck.length > 0 && Number(accCheck[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied for another company's bank statements." });
        }
      }

      if (!bankStmtsTableEnsured) {
        try {
          await sql`
            CREATE TABLE IF NOT EXISTS bank_statements (
              id SERIAL PRIMARY KEY,
              bank_account_id INT REFERENCES bank_accounts(id) ON DELETE CASCADE,
              company_id INT REFERENCES companies(id) ON DELETE CASCADE,
              statement_period_from DATE,
              statement_period_to DATE,
              file_name VARCHAR(255),
              file_url TEXT,
              notes TEXT,
              uploaded_by INT REFERENCES users(id) ON DELETE SET NULL,
              uploaded_at TIMESTAMP DEFAULT NOW()
            )
          `;
          bankStmtsTableEnsured = true;
        } catch (e) {}
      }

      const pg = parsePaginationParams(req, 10);
      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`SELECT COUNT(*)::int as total FROM bank_statements WHERE bank_account_id = ${bankAccId}`;
        totalCount = cntRows[0]?.total || 0;
      }

      const statements = await sql`
        SELECT s.id, s.bank_account_id, s.company_id, s.statement_period_from, s.statement_period_to,
               s.file_name, s.notes, s.uploaded_by, s.uploaded_at,
               COALESCE(s.modified_by, s.uploaded_by) as modified_by,
               COALESCE(NULLIF(CASE WHEN s.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(s.modified_by_name) END, ''), u_mod.username, u.username, 'User') as modified_by_name,
               COALESCE(s.modified_at, s.uploaded_at) as modified_at,
               (s.file_url IS NOT NULL AND octet_length(s.file_url) > 10) as has_file,
               COALESCE(u.username, 'User') as uploaded_by_name
        FROM bank_statements s
        LEFT JOIN users u ON s.uploaded_by = u.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(s.modified_by, s.uploaded_by)
        WHERE s.bank_account_id = ${bankAccId}
        ORDER BY s.uploaded_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      return res.status(200).json({
        success: true,
        statements,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "bank-statement-upload") {
      const { bank_account_id, statement_period_from, statement_period_to, file_name, file_url, notes } = req.body;
      const bankAccId = parseInt(bank_account_id);
      if (!bankAccId || !file_url) return res.status(400).json({ error: "Bank Account ID and Statement file are required" });

      const stmtCheck = validateAndNormalizeUpload(file_url, {
        mode: "spreadsheet_or_doc",
        allowEmpty: false,
        label: "Bank statement file"
      });
      if (!stmtCheck.ok) return res.status(400).json({ error: stmtCheck.error });

      const acc = await sql`SELECT company_id FROM bank_accounts WHERE id = ${bankAccId}`;
      if (acc.length === 0) return res.status(404).json({ error: "Bank account not found" });
      if (!isSuper && Number(acc[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot upload statements for another company." });
      }

      function toValidSqlDate(val) {
        if (!val || typeof val !== 'string') return null;
        const trimmed = val.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
        const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
        if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
        const dt = new Date(trimmed);
        if (!isNaN(dt.getTime()) && dt.getFullYear() > 1990 && dt.getFullYear() < 2100) {
          return dt.toISOString().split('T')[0];
        }
        return null;
      }

      const fromDate = toValidSqlDate(statement_period_from);
      const toDate = toValidSqlDate(statement_period_to);

      // Check if duplicate file with same name and bank account was already uploaded recently
      const existing = await sql`
        SELECT id, bank_account_id, company_id, statement_period_from, statement_period_to, file_name, notes, uploaded_by, uploaded_at
        FROM bank_statements 
        WHERE bank_account_id = ${bankAccId} AND file_name = ${file_name || 'Bank_Statement'}
        ORDER BY uploaded_at DESC LIMIT 1
      `;
      if (existing.length > 0) {
        return res.status(200).json({ success: true, statement: existing[0], message: "Bank statement linked to existing archive record!" });
      }

      const inserted = await sql`
        INSERT INTO bank_statements (
          bank_account_id, company_id, statement_period_from, statement_period_to, file_name, file_url, notes, uploaded_by
        ) VALUES (
          ${bankAccId}, ${acc[0].company_id}, ${fromDate}, ${toDate},
          ${file_name || 'Bank_Statement'}, ${stmtCheck.value}, ${notes || null}, ${user.id}
        )
        RETURNING id, bank_account_id, company_id, statement_period_from, statement_period_to, file_name, notes, uploaded_by, uploaded_at
      `;

      await safeEmitNotification(sql, {
        companyId: acc[0]?.company_id || null,
        roles: ["storeadmin", "accountant"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "accountant",
        category: "bank_statement_uploaded",
        icon: "📑",
        title: `Bank Statement Uploaded: ${file_name || "Bank_Statement"}`,
        message: `Uploaded by @${user.username} for reconciliation.`,
        targetRoute: "acc_capital",
        referenceType: "bank_statements",
        referenceId: inserted[0]?.id
      });

      return res.status(200).json({ success: true, statement: inserted[0], message: "Bank statement uploaded and archived successfully!" });
    }

    else if (action === "bank-statement-delete") {
      const stmtId = parseInt(req.query.id || req.body?.id);
      if (!stmtId) return res.status(400).json({ error: "Statement ID required" });

      const stmtCheck = await sql`SELECT company_id FROM bank_statements WHERE id = ${stmtId} LIMIT 1`;
      if (stmtCheck.length === 0) return res.status(404).json({ error: "Bank statement not found" });
      if (!isSuper && Number(stmtCheck[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot delete another company's bank statement." });
      }

      await sql`DELETE FROM bank_statements WHERE id = ${stmtId}`;
      return res.status(200).json({ success: true, message: "Bank statement deleted successfully!" });
    }

    // ═══════════════ BANK STATEMENT PARSED TRANSACTIONS & RECONCILIATION ═══════════════
    else if (action === "reconcile-system-transactions") {
      const bankAccId = parseInt(req.query.bank_account_id || req.body?.bank_account_id);
      if (!bankAccId) return res.status(400).json({ error: "Bank Account ID required" });

      const accRows = await sql`SELECT * FROM bank_accounts WHERE id = ${bankAccId}`;
      if (accRows.length === 0) return res.status(404).json({ error: "Bank account not found" });
      const bankAcc = accRows[0];
      if (!isSuper && Number(bankAcc.company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot reconcile transactions for another company." });
      }
      const compId = bankAcc.company_id;

      // Inflows: Sales, Sale Payments, General Payments, Services, Capital Entries
      let inflows = [];
      try {
        const salesRows = await sql`
          SELECT 
            s.id, 'sales' as module,
            COALESCE(s.customer_name, c.name, 'Customer') as party_name,
            COALESCE(s.challan_number, 'INV-' || s.id) as ref_no,
            s.sale_date as txn_date,
            COALESCE(s.paid_amount, s.grand_total, 0) as amount,
            s.payment_mode
          FROM sales s
          LEFT JOIN customers c ON s.customer_id = c.id
          WHERE s.company_id = ${compId}
            AND COALESCE(s.paid_amount, s.grand_total, 0) > 0
          ORDER BY s.sale_date DESC LIMIT 500
        `;
        inflows = inflows.concat(salesRows);
      } catch (e) {}

      try {
        const spRows = await sql`
          SELECT 
            sp.id, 'sale_payments' as module,
            COALESCE(s.customer_name, c.name, 'Customer') as party_name,
            COALESCE(sp.transaction_ref, sp.cheque_dd_no, 'RCPT-' || sp.id) as ref_no,
            sp.payment_date as txn_date,
            sp.amount as amount,
            sp.payment_mode
          FROM sale_payments sp
          LEFT JOIN sales s ON sp.sale_id = s.id
          LEFT JOIN customers c ON s.customer_id = c.id
          WHERE sp.company_id = ${compId}
            AND sp.amount > 0
          ORDER BY sp.payment_date DESC LIMIT 500
        `;
        inflows = inflows.concat(spRows);
      } catch (e) {}

      try {
        const pRows = await sql`
          SELECT 
            p.id, 'payments' as module,
            COALESCE(c.name, 'Customer') as party_name,
            COALESCE(p.notification_ref, 'PAY-' || p.id) as ref_no,
            p.payment_date as txn_date,
            p.amount as amount,
            p.payment_mode
          FROM payments p
          LEFT JOIN customers c ON p.customer_id = c.id
          WHERE p.company_id = ${compId}
            AND p.amount > 0
          ORDER BY p.payment_date DESC LIMIT 300
        `;
        inflows = inflows.concat(pRows);
      } catch (e) {}

      try {
        const srvRows = await sql`
          SELECT 
            sp.id, 'service_payments' as module,
            COALESCE(sj.customer_name, 'Service Customer') as party_name,
            COALESCE(sp.receipt_number, sp.transaction_ref, 'JOB-' || sp.job_id) as ref_no,
            DATE(sp.payment_date) as txn_date,
            sp.amount as amount,
            sp.payment_mode
          FROM service_payments sp
          LEFT JOIN service_jobs sj ON sp.job_id = sj.id
          WHERE sp.company_id = ${compId}
            AND sp.amount > 0
          ORDER BY sp.payment_date DESC LIMIT 300
        `;
        inflows = inflows.concat(srvRows);
      } catch (e) {}

      try {
        const capRows = await sql`
          SELECT 
            ce.id, 'capital_entries' as module,
            'Working Capital Addition' as party_name,
            COALESCE(ce.reason, 'Capital Deposit') as ref_no,
            ce.effective_date as txn_date,
            CASE WHEN ce.new_value > COALESCE(ce.old_value, 0) THEN (ce.new_value - COALESCE(ce.old_value, 0)) ELSE ce.new_value END as amount,
            'Bank' as payment_mode
          FROM capital_entries ce
          WHERE ce.company_id = ${compId}
            AND (ce.new_value > COALESCE(ce.old_value, 0) OR ce.new_value > 0)
          ORDER BY ce.effective_date DESC LIMIT 100
        `;
        inflows = inflows.concat(capRows);
      } catch (e) {}

      // Outflows: Expenses, Purchases, Loans
      let outflows = [];
      try {
        const expRows = await sql`
          SELECT 
            e.id, 'expenses' as module,
            COALESCE(e.dealer_receiver, e.dealer_receiver_company, e.category, 'Expense Payee') as party_name,
            COALESCE(e.receipt_number, e.transaction_ref, e.category) as ref_no,
            e.expense_date as txn_date,
            e.amount as amount,
            e.payment_mode
          FROM expenses e
          WHERE e.company_id = ${compId}
            AND e.amount > 0
            AND (e.receipt_number IS NULL OR e.receipt_number NOT LIKE 'EXP-PUR-%')
          ORDER BY e.expense_date DESC LIMIT 500
        `;
        outflows = outflows.concat(expRows);
      } catch (e) {}

      try {
        const purRows = await sql`
          SELECT 
            p.id, 'purchases' as module,
            COALESCE(d.name, 'Supplier') as party_name,
            COALESCE(p.purchase_invoice_no, 'PUR-' || p.id) as ref_no,
            COALESCE(p.purchase_date, CURRENT_DATE) as txn_date,
            COALESCE(p.paid_amount, p.grand_total, p.total_amount, 0) as amount,
            'Bank' as payment_mode
          FROM purchases p
          LEFT JOIN dealers d ON p.supplier_id = d.id
          WHERE p.company_id = ${compId}
            AND COALESCE(p.paid_amount, p.grand_total, p.total_amount, 0) > 0
          ORDER BY p.purchase_date DESC LIMIT 500
        `;
        outflows = outflows.concat(purRows);
      } catch (e) {}

      try {
        const loanRows = await sql`
          SELECT 
            li.id, 'loans' as module,
            COALESCE(l.lender_name, 'Loan Lender') as party_name,
            COALESCE(li.payment_ref, l.loan_account_number, 'EMI #' || li.installment_number) as ref_no,
            COALESCE(li.payment_date, li.due_date) as txn_date,
            COALESCE(li.paid_amount, li.total_emi, 0) as amount,
            'Bank' as payment_mode
          FROM loan_installments li
          LEFT JOIN loans l ON li.loan_id = l.id
          WHERE l.company_id = ${compId}
            AND COALESCE(li.paid_amount, li.total_emi, 0) > 0
          ORDER BY COALESCE(li.payment_date, li.due_date) DESC LIMIT 200
        `;
        outflows = outflows.concat(loanRows);
      } catch (e) {}

      return res.status(200).json({ success: true, bank_account: bankAcc, inflows, outflows });
    }

    else if (action === "statement-transaction-validate") {
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS bank_statement_transactions (
            id SERIAL PRIMARY KEY,
            bank_statement_id INT REFERENCES bank_statements(id) ON DELETE CASCADE,
            bank_account_id INT REFERENCES bank_accounts(id) ON DELETE CASCADE,
            company_id INT REFERENCES companies(id) ON DELETE CASCADE,
            bank_format VARCHAR(50),
            txn_date DATE NOT NULL,
            value_date DATE,
            description TEXT,
            ref_no VARCHAR(100),
            branch_code VARCHAR(100),
            txn_type VARCHAR(20) NOT NULL,
            debit_amount NUMERIC(15,2) DEFAULT 0,
            credit_amount NUMERIC(15,2) DEFAULT 0,
            balance NUMERIC(15,2) DEFAULT 0,
            system_matched_id INT,
            system_matched_module VARCHAR(50),
            system_matched_party VARCHAR(255),
            system_matched_amount NUMERIC(15,2),
            system_matched_date DATE,
            system_matched_ref VARCHAR(100),
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            hold_reason TEXT,
            user_description TEXT,
            validated_at TIMESTAMP,
            validated_by INT REFERENCES users(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
          )
        `;
      } catch (e) {}

      const {
        id, bank_statement_id, bank_account_id, company_id, bank_format,
        txn_date, value_date, description, ref_no, branch_code, txn_type,
        debit_amount, credit_amount, balance,
        system_matched_id, system_matched_module, system_matched_party,
        system_matched_amount, system_matched_date, system_matched_ref,
        user_description
      } = req.body;

      const txId = parseInt(id);
      if (txId) {
        const existing = await sql`SELECT * FROM bank_statement_transactions WHERE id = ${txId}`;
        if (existing.length === 0) return res.status(404).json({ error: "Transaction not found" });
        if (!isSuper && Number(existing[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. Cannot validate another company's transaction." });
        }

        // If previously held, enforce that a proper description is provided
        if (existing[0].status === 'held') {
          const finalDesc = (user_description || existing[0].user_description || '').trim();
          if (!finalDesc) {
            return res.status(400).json({ error: "Proper description is required to validate a held transaction." });
          }
        }

        const updated = await sql`
          UPDATE bank_statement_transactions
          SET 
            status = 'validated',
            user_description = ${user_description !== undefined ? user_description : existing[0].user_description},
            validated_at = NOW(),
            validated_by = ${user.id},
            updated_at = NOW()
          WHERE id = ${txId}
          RETURNING *
        `;
        return res.status(200).json({ success: true, transaction: updated[0], message: "Transaction validated successfully!" });
      } else {
        const bankAccId = parseInt(bank_account_id);
        if (!bankAccId) return res.status(400).json({ error: "Bank Account ID required" });
        const acc = await sql`SELECT company_id FROM bank_accounts WHERE id = ${bankAccId}`;
        if (acc.length === 0) return res.status(404).json({ error: "Bank account not found" });
        if (!isSuper && Number(acc[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. Cannot validate transaction for another company's account." });
        }
        const compId = isSuper ? (company_id ? parseInt(company_id) : acc[0].company_id) : acc[0].company_id;

        const inserted = await sql`
          INSERT INTO bank_statement_transactions (
            bank_statement_id, bank_account_id, company_id, bank_format,
            txn_date, value_date, description, ref_no, branch_code, txn_type,
            debit_amount, credit_amount, balance,
            system_matched_id, system_matched_module, system_matched_party,
            system_matched_amount, system_matched_date, system_matched_ref,
            status, hold_reason, user_description, validated_at, validated_by
          ) VALUES (
            ${bank_statement_id ? parseInt(bank_statement_id) : null},
            ${bankAccId}, ${compId}, ${bank_format || 'SBI'},
            ${txn_date || sql`CURRENT_DATE`}, ${value_date || null}, ${description || null},
            ${ref_no || null}, ${branch_code || null}, ${txn_type || 'inflow'},
            ${parseFloat(debit_amount || 0)}, ${parseFloat(credit_amount || 0)}, ${parseFloat(balance || 0)},
            ${system_matched_id ? parseInt(system_matched_id) : null}, ${system_matched_module || null},
            ${system_matched_party || null}, ${system_matched_amount ? parseFloat(system_matched_amount) : null},
            ${system_matched_date || null}, ${system_matched_ref || null},
            'validated', null, ${user_description || null}, NOW(), ${user.id}
          )
          RETURNING *
        `;
        return res.status(200).json({ success: true, transaction: inserted[0], message: "Transaction validated and saved for CA references!" });
      }
    }

    else if (action === "statement-transaction-hold") {
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS bank_statement_transactions (
            id SERIAL PRIMARY KEY,
            bank_statement_id INT REFERENCES bank_statements(id) ON DELETE CASCADE,
            bank_account_id INT REFERENCES bank_accounts(id) ON DELETE CASCADE,
            company_id INT REFERENCES companies(id) ON DELETE CASCADE,
            bank_format VARCHAR(50),
            txn_date DATE NOT NULL,
            value_date DATE,
            description TEXT,
            ref_no VARCHAR(100),
            branch_code VARCHAR(100),
            txn_type VARCHAR(20) NOT NULL,
            debit_amount NUMERIC(15,2) DEFAULT 0,
            credit_amount NUMERIC(15,2) DEFAULT 0,
            balance NUMERIC(15,2) DEFAULT 0,
            system_matched_id INT,
            system_matched_module VARCHAR(50),
            system_matched_party VARCHAR(255),
            system_matched_amount NUMERIC(15,2),
            system_matched_date DATE,
            system_matched_ref VARCHAR(100),
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            hold_reason TEXT,
            user_description TEXT,
            validated_at TIMESTAMP,
            validated_by INT REFERENCES users(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
          )
        `;
      } catch (e) {}

      const {
        id, bank_statement_id, bank_account_id, company_id, bank_format,
        txn_date, value_date, description, ref_no, branch_code, txn_type,
        debit_amount, credit_amount, balance,
        system_matched_id, system_matched_module, system_matched_party,
        system_matched_amount, system_matched_date, system_matched_ref,
        hold_reason, user_description
      } = req.body;

      const trimmedReason = (hold_reason || '').trim();
      if (!trimmedReason) {
        return res.status(400).json({ error: "Hold reason / description is mandatory to hold a transaction." });
      }

      const txId = parseInt(id);
      if (txId) {
        const txCheck = await sql`SELECT id, company_id FROM bank_statement_transactions WHERE id = ${txId} LIMIT 1`;
        if (txCheck.length === 0) return res.status(404).json({ error: "Transaction not found" });
        if (!isSuper && Number(txCheck[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. Cannot hold another company's transaction." });
        }
        const updated = await sql`
          UPDATE bank_statement_transactions
          SET 
            status = 'held',
            hold_reason = ${trimmedReason},
            user_description = ${user_description || null},
            updated_at = NOW()
          WHERE id = ${txId}
          RETURNING *
        `;
        await safeEmitNotification(sql, {
          companyId: updated[0]?.company_id || null,
          roles: ["storeadmin", "accountant"],
          includeSuperadmins: true,
          excludeActor: true,
          actorUser: user,
          priority: "critical",
          module: "accountant",
          category: "bank_txn_held",
          icon: "⏸️",
          title: `Bank Transaction Placed on HOLD (#${txId})`,
          message: `Hold Reason: ${trimmedReason}`,
          targetRoute: "acc_capital",
          referenceType: "bank_statement_transactions",
          referenceId: txId
        });

        return res.status(200).json({ success: true, transaction: updated[0], message: "Transaction placed on hold." });
      } else {
        const bankAccId = parseInt(bank_account_id);
        if (!bankAccId) return res.status(400).json({ error: "Bank Account ID required" });
        const acc = await sql`SELECT company_id FROM bank_accounts WHERE id = ${bankAccId}`;
        if (acc.length === 0) return res.status(404).json({ error: "Bank account not found" });
        if (!isSuper && Number(acc[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. Cannot hold transaction for another company's account." });
        }
        const compId = isSuper ? (company_id ? parseInt(company_id) : acc[0].company_id) : acc[0].company_id;

        const inserted = await sql`
          INSERT INTO bank_statement_transactions (
            bank_statement_id, bank_account_id, company_id, bank_format,
            txn_date, value_date, description, ref_no, branch_code, txn_type,
            debit_amount, credit_amount, balance,
            system_matched_id, system_matched_module, system_matched_party,
            system_matched_amount, system_matched_date, system_matched_ref,
            status, hold_reason, user_description
          ) VALUES (
            ${bank_statement_id ? parseInt(bank_statement_id) : null},
            ${bankAccId}, ${compId}, ${bank_format || 'SBI'},
            ${txn_date || sql`CURRENT_DATE`}, ${value_date || null}, ${description || null},
            ${ref_no || null}, ${branch_code || null}, ${txn_type || 'inflow'},
            ${parseFloat(debit_amount || 0)}, ${parseFloat(credit_amount || 0)}, ${parseFloat(balance || 0)},
            ${system_matched_id ? parseInt(system_matched_id) : null}, ${system_matched_module || null},
            ${system_matched_party || null}, ${system_matched_amount ? parseFloat(system_matched_amount) : null},
            ${system_matched_date || null}, ${system_matched_ref || null},
            'held', ${trimmedReason}, ${user_description || null}
          )
          RETURNING *
        `;
        await safeEmitNotification(sql, {
          companyId: compId,
          roles: ["storeadmin", "accountant"],
          includeSuperadmins: true,
          excludeActor: true,
          actorUser: user,
          priority: "critical",
          module: "accountant",
          category: "bank_txn_held",
          icon: "⏸️",
          title: `Bank Transaction Placed on HOLD (₹${parseFloat(debit_amount || credit_amount || 0).toLocaleString("en-IN")})`,
          message: `Hold Reason: ${trimmedReason}`,
          targetRoute: "acc_capital",
          referenceType: "bank_statement_transactions",
          referenceId: inserted[0]?.id
        });

        return res.status(200).json({ success: true, transaction: inserted[0], message: "Transaction placed on hold." });
      }
    }

    else if (action === "statement-transactions-list") {
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS bank_statement_transactions (
            id SERIAL PRIMARY KEY,
            bank_statement_id INT REFERENCES bank_statements(id) ON DELETE CASCADE,
            bank_account_id INT REFERENCES bank_accounts(id) ON DELETE CASCADE,
            company_id INT REFERENCES companies(id) ON DELETE CASCADE,
            bank_format VARCHAR(50),
            txn_date DATE NOT NULL,
            value_date DATE,
            description TEXT,
            ref_no VARCHAR(100),
            branch_code VARCHAR(100),
            txn_type VARCHAR(20) NOT NULL,
            debit_amount NUMERIC(15,2) DEFAULT 0,
            credit_amount NUMERIC(15,2) DEFAULT 0,
            balance NUMERIC(15,2) DEFAULT 0,
            system_matched_id INT,
            system_matched_module VARCHAR(50),
            system_matched_party VARCHAR(255),
            system_matched_amount NUMERIC(15,2),
            system_matched_date DATE,
            system_matched_ref VARCHAR(100),
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            hold_reason TEXT,
            user_description TEXT,
            validated_at TIMESTAMP,
            validated_by INT REFERENCES users(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
          )
        `;
      } catch (e) {}

      const bankAccId = parseInt(req.query.bank_account_id || req.body?.bank_account_id);
      if (!bankAccId) return res.status(400).json({ error: "Bank Account ID required" });
      if (!isSuper) {
        const accCheck = await sql`SELECT company_id FROM bank_accounts WHERE id = ${bankAccId} LIMIT 1`;
        if (accCheck.length > 0 && Number(accCheck[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied for another company's transactions." });
        }
      }

      const pg = parsePaginationParams(req, 10);
      let fromDate = (req.query.from_date || req.body?.from_date || '').trim() || null;
      let toDate = (req.query.to_date || req.body?.to_date || '').trim() || null;
      const status = String(req.query.status || req.body?.status || 'all').toLowerCase().trim();
      const allTime = req.query.all_time === 'true' || req.body?.all_time === true;

      // Strict user rule: If no filter, show today's!
      let filterToday = false;
      if (!allTime && !fromDate && !toDate) {
        filterToday = true;
      }

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM bank_statement_transactions t
          WHERE t.bank_account_id = ${bankAccId}
            AND (
              (${status === 'validated'} AND t.status = 'validated')
              OR (${status === 'held'} AND t.status = 'held')
              OR (${status !== 'validated' && status !== 'held'} AND t.status IN ('validated', 'held'))
            )
            AND (
              (${filterToday} AND t.txn_date = CURRENT_DATE)
              OR (${!filterToday && Boolean(fromDate && toDate)} AND t.txn_date >= ${fromDate}::date AND t.txn_date <= ${toDate}::date)
              OR (${!filterToday && !(fromDate && toDate)})
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT t.*, u.username as validated_by_name
        FROM bank_statement_transactions t
        LEFT JOIN users u ON t.validated_by = u.id
        WHERE t.bank_account_id = ${bankAccId}
          AND (
            (${status === 'validated'} AND t.status = 'validated')
            OR (${status === 'held'} AND t.status = 'held')
            OR (${status !== 'validated' && status !== 'held'} AND t.status IN ('validated', 'held'))
          )
          AND (
            (${filterToday} AND t.txn_date = CURRENT_DATE)
            OR (${!filterToday && Boolean(fromDate && toDate)} AND t.txn_date >= ${fromDate}::date AND t.txn_date <= ${toDate}::date)
            OR (${!filterToday && !(fromDate && toDate)})
          )
        ORDER BY t.txn_date DESC, t.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      return res.status(200).json({
        success: true,
        transactions: rows,
        is_today_default: filterToday,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "statement-batch-validate") {
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS bank_statement_transactions (
            id SERIAL PRIMARY KEY,
            bank_statement_id INT REFERENCES bank_statements(id) ON DELETE CASCADE,
            bank_account_id INT REFERENCES bank_accounts(id) ON DELETE CASCADE,
            company_id INT REFERENCES companies(id) ON DELETE CASCADE,
            bank_format VARCHAR(50),
            txn_date DATE NOT NULL,
            value_date DATE,
            description TEXT,
            ref_no VARCHAR(100),
            branch_code VARCHAR(100),
            txn_type VARCHAR(20) NOT NULL,
            debit_amount NUMERIC(15,2) DEFAULT 0,
            credit_amount NUMERIC(15,2) DEFAULT 0,
            balance NUMERIC(15,2) DEFAULT 0,
            system_matched_id INT,
            system_matched_module VARCHAR(50),
            system_matched_party VARCHAR(255),
            system_matched_amount NUMERIC(15,2),
            system_matched_date DATE,
            system_matched_ref VARCHAR(100),
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            hold_reason TEXT,
            user_description TEXT,
            validated_at TIMESTAMP,
            validated_by INT REFERENCES users(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
          )
        `;
      } catch (e) {}

      const { items } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "No transactions provided to validate" });
      }

      let count = 0;
      for (const item of items) {
        try {
          if (item.id) {
            const txCheck = await sql`SELECT company_id FROM bank_statement_transactions WHERE id = ${parseInt(item.id)} LIMIT 1`;
            if (txCheck.length === 0) continue;
            if (!isSuper && Number(txCheck[0].company_id) !== Number(user.company_id)) continue;
            await sql`
              UPDATE bank_statement_transactions
              SET status = 'validated', validated_at = NOW(), validated_by = ${user.id}, updated_at = NOW()
              WHERE id = ${parseInt(item.id)}
            `;
            count++;
          } else {
            const bankAccId = parseInt(item.bank_account_id);
            if (!bankAccId) continue;
            const acc = await sql`SELECT company_id FROM bank_accounts WHERE id = ${bankAccId}`;
            if (acc.length === 0) continue;
            if (!isSuper && Number(acc[0].company_id) !== Number(user.company_id)) continue;
            const compId = isSuper ? (item.company_id ? parseInt(item.company_id) : acc[0].company_id) : acc[0].company_id;

            await sql`
              INSERT INTO bank_statement_transactions (
                bank_statement_id, bank_account_id, company_id, bank_format,
                txn_date, value_date, description, ref_no, branch_code, txn_type,
                debit_amount, credit_amount, balance,
                system_matched_id, system_matched_module, system_matched_party,
                system_matched_amount, system_matched_date, system_matched_ref,
                status, hold_reason, user_description, validated_at, validated_by
              ) VALUES (
                ${item.bank_statement_id ? parseInt(item.bank_statement_id) : null},
                ${bankAccId}, ${compId}, ${item.bank_format || 'SBI'},
                ${item.txn_date || sql`CURRENT_DATE`}, ${item.value_date || null}, ${item.description || null},
                ${item.ref_no || null}, ${item.branch_code || null}, ${item.txn_type || 'inflow'},
                ${parseFloat(item.debit_amount || 0)}, ${parseFloat(item.credit_amount || 0)}, ${parseFloat(item.balance || 0)},
                ${item.system_matched_id ? parseInt(item.system_matched_id) : null}, ${item.system_matched_module || null},
                ${item.system_matched_party || null}, ${item.system_matched_amount ? parseFloat(item.system_matched_amount) : null},
                ${item.system_matched_date || null}, ${item.system_matched_ref || null},
                'validated', null, ${item.user_description || null}, NOW(), ${user.id}
              )
            `;
            count++;
          }
        } catch (err) {}
      }
      return res.status(200).json({ success: true, count, message: `${count} transactions validated successfully!` });
    }

    else if (action === "statement-transaction-delete") {
      const txId = parseInt(req.query.id || req.body?.id);
      if (!txId) return res.status(400).json({ error: "Transaction ID required" });

      const txCheck = await sql`SELECT id, company_id FROM bank_statement_transactions WHERE id = ${txId} LIMIT 1`;
      if (txCheck.length === 0) return res.status(404).json({ error: "Transaction not found" });
      if (!isSuper && Number(txCheck[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot delete another company's transaction." });
      }

      await sql`DELETE FROM bank_statement_transactions WHERE id = ${txId}`;
      return res.status(200).json({ success: true, message: "Statement transaction removed successfully!" });
    }

    // ═══════════════ ASSETS & LIABILITIES MANAGEMENT ═══════════════
    else if (action === "assets-liabilities-list" || action === "get-assets-liabilities") {
      if (!assetsLiabilitiesTableEnsured) {
        try {
          await sql`
            CREATE TABLE IF NOT EXISTS assets_liabilities (
              id SERIAL PRIMARY KEY,
              company_id INT REFERENCES companies(id) ON DELETE CASCADE,
              type VARCHAR(20) NOT NULL CHECK (type IN ('asset', 'liability')),
              category VARCHAR(100) NOT NULL,
              title VARCHAR(255) NOT NULL,
              amount NUMERIC(15,2) NOT NULL DEFAULT 0.00,
              purchase_cost NUMERIC(15,2),
              depreciation_rate NUMERIC(5,2) DEFAULT 0.00,
              depreciation_method VARCHAR(30) DEFAULT 'straight_line',
              accumulated_depreciation NUMERIC(15,2) DEFAULT 0.00,
              as_of_date DATE NOT NULL DEFAULT CURRENT_DATE,
              reference_number VARCHAR(100),
              description TEXT,
              attachment TEXT,
              created_by INT REFERENCES users(id) ON DELETE SET NULL,
              created_at TIMESTAMP DEFAULT NOW(),
              updated_at TIMESTAMP DEFAULT NOW()
            )
          `;
          await sql`ALTER TABLE assets_liabilities ADD COLUMN IF NOT EXISTS purchase_cost NUMERIC(15,2)`;
          await sql`ALTER TABLE assets_liabilities ADD COLUMN IF NOT EXISTS depreciation_rate NUMERIC(5,2) DEFAULT 0.00`;
          await sql`ALTER TABLE assets_liabilities ADD COLUMN IF NOT EXISTS depreciation_method VARCHAR(30) DEFAULT 'straight_line'`;
          await sql`ALTER TABLE assets_liabilities ADD COLUMN IF NOT EXISTS accumulated_depreciation NUMERIC(15,2) DEFAULT 0.00`;
          assetsLiabilitiesTableEnsured = true;
        } catch (e) {}
      }

      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const typeFilter = String(req.query.type || 'all').toLowerCase().trim();
      const catFilter = String(req.query.category || 'all').trim();
      const cId = isAll ? null : parseInt(compQuery, 10);

      // Compute full company-scoped summary via SQL regardless of page slice
      const customSumRows = await sql`
        SELECT
          COALESCE(SUM(CASE WHEN type = 'asset' THEN amount ELSE 0 END), 0)::float as total_custom_assets,
          COALESCE(SUM(CASE WHEN type = 'liability' THEN amount ELSE 0 END), 0)::float as total_custom_liabilities,
          COALESCE(SUM(CASE WHEN type = 'asset' THEN COALESCE(accumulated_depreciation, 0) ELSE 0 END), 0)::float as total_accumulated_depreciation
        FROM assets_liabilities
        WHERE (${isAll} OR company_id = ${cId})
      `;

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM assets_liabilities al
          LEFT JOIN companies c ON al.company_id = c.id
          WHERE (${isAll} OR al.company_id = ${cId})
            AND (${typeFilter === 'all'} OR al.type = ${typeFilter})
            AND (${catFilter === 'all'} OR al.category = ${catFilter})
            AND (
              ${searchPat === null}
              OR COALESCE(al.title, '') ILIKE ${searchPat}
              OR COALESCE(al.reference_number, '') ILIKE ${searchPat}
              OR COALESCE(al.category, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const items = await sql`
        SELECT al.id, al.company_id, al.type, al.category, al.title, al.amount,
               al.purchase_cost, al.depreciation_rate, al.depreciation_method, al.accumulated_depreciation,
               al.as_of_date, al.reference_number, al.description, al.created_by, al.created_at, al.updated_at,
               COALESCE(al.modified_by, al.created_by) as modified_by,
               COALESCE(NULLIF(CASE WHEN al.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(al.modified_by_name) END, ''), u_mod.username, u.username) as modified_by_name,
               COALESCE(al.modified_at, al.updated_at, al.created_at) as modified_at,
               (al.attachment IS NOT NULL AND octet_length(al.attachment) > 10) as has_attachment,
               c.name as company_name, u.username as created_by_user
        FROM assets_liabilities al
        LEFT JOIN companies c ON al.company_id = c.id
        LEFT JOIN users u ON al.created_by = u.id
        LEFT JOIN users u_mod ON u_mod.id = COALESCE(al.modified_by, al.created_by)
        WHERE (${isAll} OR al.company_id = ${cId})
          AND (${typeFilter === 'all'} OR al.type = ${typeFilter})
          AND (${catFilter === 'all'} OR al.category = ${catFilter})
          AND (
            ${searchPat === null}
            OR COALESCE(al.title, '') ILIKE ${searchPat}
            OR COALESCE(al.reference_number, '') ILIKE ${searchPat}
            OR COALESCE(al.category, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY al.as_of_date DESC, al.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      // Compute system live assets and liabilities summary
      let totalBankBalance = 0;
      let totalLoanBalance = 0;
      try {
        const bankSum = isAll
          ? await sql`SELECT SUM(current_balance) as total FROM bank_accounts WHERE is_active = true`
          : await sql`SELECT SUM(current_balance) as total FROM bank_accounts WHERE company_id = ${cId} AND is_active = true`;
        totalBankBalance = parseFloat(bankSum[0]?.total || 0);

        const loanSum = isAll
          ? await sql`SELECT SUM(outstanding_principal) as total FROM loans WHERE status = 'active'`
          : await sql`SELECT SUM(outstanding_principal) as total FROM loans WHERE company_id = ${cId} AND status = 'active'`;
        totalLoanBalance = parseFloat(loanSum[0]?.total || 0);
      } catch (e) {}

      const sr = customSumRows[0] || {};
      const totalCustomAssets = parseFloat(sr.total_custom_assets || 0);
      const totalCustomLiabilities = parseFloat(sr.total_custom_liabilities || 0);
      const totalAccumulatedDepreciation = parseFloat(sr.total_accumulated_depreciation || 0);

      const summary = {
        total_custom_assets: totalCustomAssets,
        total_custom_liabilities: totalCustomLiabilities,
        total_accumulated_depreciation: totalAccumulatedDepreciation,
        system_bank_balance: totalBankBalance,
        system_loan_balance: totalLoanBalance,
        grand_total_assets: totalCustomAssets + totalBankBalance,
        grand_total_liabilities: totalCustomLiabilities + totalLoanBalance,
        net_worth: (totalCustomAssets + totalBankBalance) - (totalCustomLiabilities + totalLoanBalance)
      };

      return res.status(200).json({
        success: true,
        items,
        summary,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "save-asset-liability" || action === "asset-liability-create" || action === "asset-liability-update") {
      const userRole = (user.role || '').toLowerCase();
      const allowedRoles = ['superadmin', 'super_admin', 'storeadmin', 'store_admin', 'accountant', 'admin', 'owner'];
      const isSuperAdminUser = userRole === 'superadmin' || userRole === 'super_admin' || user.username === 'superadmin';

      if (!allowedRoles.includes(userRole) && !isSuperAdminUser) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and Accountant can add or edit assets & liabilities." });
      }

      const {
        id, company_id, type, category, title, amount, purchase_cost,
        depreciation_rate, depreciation_method, accumulated_depreciation,
        as_of_date, reference_number, description, attachment
      } = req.body;

      const compId = isSuperAdminUser ? (company_id ? parseInt(company_id) : (user.company_id || 1)) : (user.company_id || 1);
      if (!compId || !type || !category || !title || amount === undefined || amount === null) {
        return res.status(400).json({ error: "Company, Type (asset/liability), Category, Title, and Amount are required." });
      }

      const sanitizeType = (type || 'asset').toLowerCase() === 'liability' ? 'liability' : 'asset';
      const parsedAmount = parseFloat(amount || 0);
      const parsedPurchaseCost = purchase_cost !== undefined && purchase_cost !== null && purchase_cost !== "" ? parseFloat(purchase_cost) : parsedAmount;
      const parsedDepRate = parseFloat(depreciation_rate || 0);
      const parsedDepMethod = depreciation_method || 'straight_line';
      const parsedAccumDep = parseFloat(accumulated_depreciation || 0);
      const parsedDate = as_of_date ? as_of_date : new Date().toISOString().split('T')[0];

      let validatedAssetAttachment = undefined;
      if (attachment !== undefined && attachment !== null && String(attachment).trim() !== '') {
        const attCheck = validateAndNormalizeUpload(attachment, {
          mode: "doc_or_image",
          allowEmpty: true,
          label: "Asset/liability document"
        });
        if (!attCheck.ok) return res.status(400).json({ error: attCheck.error });
        validatedAssetAttachment = attCheck.value;
      } else if (attachment === null || req.body?.clear_attachment === true) {
        validatedAssetAttachment = null;
      }

      let result;
      if (id && parseInt(id) > 0) {
        const existingAL = await sql`SELECT id, company_id FROM assets_liabilities WHERE id = ${parseInt(id)} LIMIT 1`;
        if (existingAL.length === 0) return res.status(404).json({ error: "Asset / Liability record not found." });
        if (!isSuperAdminUser && Number(existingAL[0].company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. Cannot modify another company's asset/liability entry." });
        }
        result = await sql`
          UPDATE assets_liabilities SET
            company_id = ${compId},
            type = ${sanitizeType},
            category = ${category.trim()},
            title = ${title.trim()},
            amount = ${parsedAmount},
            purchase_cost = ${parsedPurchaseCost},
            depreciation_rate = ${parsedDepRate},
            depreciation_method = ${parsedDepMethod},
            accumulated_depreciation = ${parsedAccumDep},
            as_of_date = ${parsedDate},
            reference_number = ${reference_number ? reference_number.trim() : null},
            description = ${description ? description.trim() : null},
            attachment = CASE WHEN ${validatedAssetAttachment !== undefined} THEN ${validatedAssetAttachment ?? null} ELSE attachment END,
            updated_at = NOW()
          WHERE id = ${parseInt(id)}
          RETURNING id, company_id, type, category, title, amount, purchase_cost, depreciation_rate, depreciation_method, accumulated_depreciation, as_of_date, reference_number, description, created_by, created_at, updated_at
        `;
        return res.status(200).json({ success: true, item: result[0], message: "Asset / Liability updated successfully!" });
      } else {
        result = await sql`
          INSERT INTO assets_liabilities (
            company_id, type, category, title, amount, purchase_cost,
            depreciation_rate, depreciation_method, accumulated_depreciation,
            as_of_date, reference_number, description, attachment, created_by
          ) VALUES (
            ${compId}, ${sanitizeType}, ${category.trim()}, ${title.trim()}, ${parsedAmount}, ${parsedPurchaseCost},
            ${parsedDepRate}, ${parsedDepMethod}, ${parsedAccumDep},
            ${parsedDate}, ${reference_number ? reference_number.trim() : null}, ${description ? description.trim() : null}, ${validatedAssetAttachment ?? null}, ${user.id}
          )
          RETURNING id, company_id, type, category, title, amount, purchase_cost, depreciation_rate, depreciation_method, accumulated_depreciation, as_of_date, reference_number, description, created_by, created_at, updated_at
        `;
        return res.status(200).json({ success: true, item: result[0], message: "Asset / Liability entry created successfully!" });
      }
    }

    else if (action === "delete-asset-liability" || action === "asset-liability-delete") {
      const userRole = (user.role || '').toLowerCase();
      const allowedRoles = ['superadmin', 'super_admin', 'storeadmin', 'store_admin', 'accountant', 'admin', 'owner'];
      const isSuperAdminUser = userRole === 'superadmin' || userRole === 'super_admin' || user.username === 'superadmin';

      if (!allowedRoles.includes(userRole) && !isSuperAdminUser) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and Accountant can delete assets & liabilities." });
      }

      const itemId = parseInt(req.query.id || req.body?.id);
      if (!itemId) return res.status(400).json({ error: "Asset / Liability ID required." });

      const existingAL = await sql`SELECT id, company_id FROM assets_liabilities WHERE id = ${itemId} LIMIT 1`;
      if (existingAL.length === 0) return res.status(404).json({ error: "Asset / Liability record not found." });
      if (!isSuperAdminUser && Number(existingAL[0].company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot delete another company's asset/liability entry." });
      }

      const deleted = await sql`DELETE FROM assets_liabilities WHERE id = ${itemId} RETURNING *`;
      if (deleted.length === 0) return res.status(404).json({ error: "Asset / Liability record not found." });

      return res.status(200).json({ success: true, message: "Asset / Liability entry deleted successfully!" });
    }

    else if (action === "view-doc" || action === "document-get") {
      const recId = parseInt(req.query.id || req.body?.id);
      const docType = String(req.query.type || "capital").toLowerCase().trim();
      const isSuperAdmin = (user.role || '').toLowerCase() === 'superadmin' || user.username === 'superadmin';
      const userCompId = parseInt(user.company_id || 0);
      if (!recId) return res.status(400).json({ error: "Document record ID required" });

      let docData = null;
      let fileName = `document-${docType}-${recId}`;
      let mode = "doc_or_image";

      if (docType === "capital") {
        const rows = await sql`
          SELECT auditor_report_attachment FROM capital_entries
          WHERE id = ${recId} AND (company_id = ${userCompId} OR ${isSuperAdmin})
        `;
        docData = rows[0]?.auditor_report_attachment || null;
        fileName = `auditor-report-${recId}`;
      } else if (docType === "bank_statement") {
        const rows = await sql`
          SELECT file_url, file_name FROM bank_statements
          WHERE id = ${recId} AND (company_id = ${userCompId} OR ${isSuperAdmin})
        `;
        docData = rows[0]?.file_url || null;
        if (rows[0]?.file_name) fileName = rows[0].file_name;
        mode = "spreadsheet_or_doc";
      } else if (docType === "asset_liability") {
        const rows = await sql`
          SELECT attachment FROM assets_liabilities
          WHERE id = ${recId} AND (company_id = ${userCompId} OR ${isSuperAdmin})
        `;
        docData = rows[0]?.attachment || null;
        fileName = `asset-liability-${recId}`;
      } else if (docType === "expense") {
        const rows = await sql`
          SELECT attachment FROM expenses
          WHERE id = ${recId} AND (company_id = ${userCompId} OR ${isSuperAdmin})
        `;
        docData = rows[0]?.attachment || null;
        fileName = `expense-doc-${recId}`;
      }

      if (!docData) return res.status(404).json({ error: "Document not found or access denied" });

      if (String(req.query.format || '') === 'json') {
        applyNoIndexSecurityHeaders(res, fileName, 'application/json', false);
        return res.status(200).json({ success: true, dataUrl: docData, file_name: fileName });
      }

      const parsed = parseStoredDataUrlForDownload(docData, mode);
      if (!parsed) return res.status(400).send("Document failed signature integrity verification");

      const forceDownload = String(req.query.download || '') === '1';
      applyNoIndexSecurityHeaders(res, fileName, parsed.mime, forceDownload);
      return res.status(200).send(parsed.buffer);
    }

    else {
      return res.status(404).json({ error: `Action '${action}' not recognized` });
    }

  } catch (error) {
    console.error(`api/accountant error [${action}]:`, error);
    return res.status(500).json(safeErrorPayload("Server error", error));
  }
});
