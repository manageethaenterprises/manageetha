const { getSQL } = require("../shared/db");
const { getNextFamilyEmployeeCode, getCompanyFamilyInfo } = require("../shared/companyFamily");
const {
  validateAndNormalizeUpload,
  applyNoIndexSecurityHeaders,
  parseStoredDataUrlForDownload
} = require("../shared/uploadSecurity");
const {
  parsePaginationParams,
  buildPaginationMeta,
  normalizeSearchQuery,
  buildSafeIlikePattern
} = require("../shared/pagination");
const { toSafeInt, isSuperadminUser, hasAnyRole, canAccessCompany, safeErrorPayload } = require("../shared/sqlSafety");
const HR_MGMT_ROLES = ["superadmin", "storeadmin", "store_admin", "hr", "hr_manager", "admin", "owner"];
const { verifySessionToken } = require("../shared/authSession");
const bcrypt = require("bcryptjs");
const { withRequestMonitor } = require("../shared/securityMonitor");
const { MODULE_AUDIT_TABLES, ensureAuditColumnsForTables, hydrateActorUsernames } = require("../shared/auditTrail");
const { safeEmitNotification } = require("../shared/notificationCenter");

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
let dealersColsEnsured = false;
async function ensureDealersColumns(sql) {
  if (dealersColsEnsured) return;
  try {
    await sql`
      ALTER TABLE dealers
        ADD COLUMN IF NOT EXISTS bank_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS bank_account_no VARCHAR(100),
        ADD COLUMN IF NOT EXISTS bank_ifsc VARCHAR(20),
        ADD COLUMN IF NOT EXISTS bank_branch VARCHAR(255),
        ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(15,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS credit_period_days INT DEFAULT 0,
        ADD COLUMN IF NOT EXISTS credit_interest_rate NUMERIC(15,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(15,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS opening_balance_type VARCHAR(20) DEFAULT 'payable',
        ADD COLUMN IF NOT EXISTS opening_balance_date DATE,
        ADD COLUMN IF NOT EXISTS opening_balance_notes TEXT,
        ADD COLUMN IF NOT EXISTS opening_balance_doc TEXT,
        ADD COLUMN IF NOT EXISTS share_across_branches BOOLEAN DEFAULT true,
        ADD COLUMN IF NOT EXISTS source_parent_dealer_id INT,
        ADD COLUMN IF NOT EXISTS modified_by INT,
        ADD COLUMN IF NOT EXISTS modified_by_name VARCHAR(150),
        ADD COLUMN IF NOT EXISTS modified_at TIMESTAMP DEFAULT NOW()
    `;
    dealersColsEnsured = true;
  } catch (e) {
    // Ignore migration error if columns exist
  }
}

let empAutoSyncDone = false;
let customersColsEnsured = false;
async function ensureCustomersColumns(sql) {
  if (customersColsEnsured) return;
  try {
    await sql`
      ALTER TABLE customers
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'inquired',
        ADD COLUMN IF NOT EXISTS sales_terms VARCHAR(255),
        ADD COLUMN IF NOT EXISTS modified_by INT,
        ADD COLUMN IF NOT EXISTS modified_by_name VARCHAR(150),
        ADD COLUMN IF NOT EXISTS modified_at TIMESTAMP DEFAULT NOW()
    `;
    customersColsEnsured = true;
  } catch (e) {}
}

async function generateNextEmpCode(sql, companyId) {
  return await getNextFamilyEmployeeCode(sql, companyId);
}

async function backfillEmployeeCodes(sql) {
  try {
    // Single bulk read for companies + employees instead of N company queries & M update queries
    const [allComps, allEmps] = await Promise.all([
      sql`SELECT id, name, parent_company_id, gstin, pan FROM companies ORDER BY id ASC`,
      sql`SELECT id, company_id, employee_code FROM employees ORDER BY id ASC`
    ]);

    const compById = new Map(allComps.map(c => [parseInt(c.id, 10), c]));
    const familyOfComp = new Map();
    const empsByFamilyRoot = new Map();

    for (const c of allComps) {
      const cid = parseInt(c.id, 10);
      let rootId = cid;
      let cursor = c;
      const seen = new Set([cid]);
      while (cursor && cursor.parent_company_id) {
        const pid = parseInt(cursor.parent_company_id, 10);
        if (isNaN(pid) || seen.has(pid)) break;
        seen.add(pid);
        rootId = pid;
        cursor = compById.get(pid);
      }
      const rootComp = compById.get(rootId) || c;
      familyOfComp.set(cid, {
        rootId,
        prefix: `${getCompanyCodePrefix(rootComp?.name)}-EMP-`
      });
    }

    for (const emp of allEmps) {
      const cid = parseInt(emp.company_id || 1, 10);
      const fam = familyOfComp.get(cid) || { rootId: cid, prefix: 'COMP-EMP-' };
      if (!empsByFamilyRoot.has(fam.rootId)) {
        empsByFamilyRoot.set(fam.rootId, { prefix: fam.prefix, rows: [] });
      }
      empsByFamilyRoot.get(fam.rootId).rows.push(emp);
    }

    const updateIds = [];
    const updateCodes = [];
    for (const group of empsByFamilyRoot.values()) {
      let seq = 1;
      for (const emp of group.rows) {
        if (!emp.employee_code || !emp.employee_code.startsWith(group.prefix)) {
          updateIds.push(parseInt(emp.id, 10));
          updateCodes.push(`${group.prefix}${String(seq).padStart(3, '0')}`);
        } else {
          const match = String(emp.employee_code).match(/(\d+)$/);
          if (match) {
            const currentNum = parseInt(match[1], 10);
            if (!isNaN(currentNum) && currentNum >= seq) seq = currentNum;
          }
        }
        seq++;
      }
    }

    if (updateIds.length > 0) {
      await sql`
        UPDATE employees AS e SET employee_code = v.code
        FROM unnest(${updateIds}::int[], ${updateCodes}::text[]) AS v(id, code)
        WHERE e.id = v.id
      `;
    }
  } catch (err) {
    console.error("Backfill employee codes error:", err);
  }
}

module.exports = withRequestMonitor("employees", async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  const user = await verifySessionToken(req, sql);
  if (!user) return res.status(401).json({ error: "Unauthorized. Please login." });
  const action = req.query.action || req.body?.action || "list";

  try {
    const isSuper = isSuperadminUser(user);
    const rawComp = req.query.company_id || req.body?.company_id;
    if (!isSuper && rawComp && rawComp !== "all" && !(await canAccessCompany(sql, user, rawComp, { allowFamily: true }))) {
      return res.status(403).json({ error: "Access denied for another company's directory." });
    }
    const compQuery = isSuper ? (rawComp || "all") : (rawComp && rawComp !== "all" ? String(toSafeInt(rawComp, user.company_id || 1)) : (user.company_id || 1));
    const isAll = isSuper && (!compQuery || compQuery === "all" || isNaN(parseInt(compQuery)));
    if (action !== "dealers-list" && action !== "customers-list") {
      await ensureAuditColumnsForTables(sql, "employees_other", ["employees", "financers"]);
    }

    // ═══════════════ EMPLOYEES ═══════════════
    if (action === "list") {
      const pg = parsePaginationParams(req, 10);
      // Run one-time link/code sync on initial page-1 cold boot only (never on every paginated click/search)
      if (!empAutoSyncDone && (!pg.isPaged || pg.page === 1)) {
        try {
          await sql`
            UPDATE users SET employee_id = NULL
            WHERE id IN (
              SELECT u.id FROM users u
              JOIN employees e ON u.employee_id = e.id
              WHERE e.user_id IS NOT NULL AND e.user_id != u.id
            )
          `;
          await sql`
            UPDATE employees SET user_id = u.id
            FROM users u
            WHERE u.employee_id = employees.id AND employees.user_id IS NULL
          `;
          await backfillEmployeeCodes(sql);
          empAutoSyncDone = true;
        } catch (syncErr) {
          console.error("Auto-sync unlinked users error:", syncErr);
        }
      }

      const searchPat = buildSafeIlikePattern(req);
      const sortKey = String(req.query.sort_key || 'created_at').trim();
      const sortDir = String(req.query.sort_dir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
      const cId = isAll ? null : toSafeInt(compQuery);

      const rowsPromise = sql`
        SELECT e.*, c.name as company_name, m.name as manager_name,
               u.id as sys_user_id, u.role as user_role, u.is_active as sys_user_active, u.username as sys_username,
               u_mod.username as modified_by_username
        FROM employees e
        LEFT JOIN companies c ON e.company_id = c.id
        LEFT JOIN employees m ON e.reporting_manager_id = m.id
        LEFT JOIN users u ON (e.user_id = u.id OR u.employee_id = e.id)
        LEFT JOIN users u_mod ON u_mod.id = e.modified_by
        WHERE (${isAll} OR e.company_id = ${cId})
          AND LOWER(COALESCE(e.name, '')) != 'superadmin'
          AND LOWER(COALESCE(e.department, '')) != 'superadmin'
          AND (${!isAll} OR u.role IS NULL OR LOWER(u.role) != 'superadmin')
          AND (
            ${searchPat === null}
            OR COALESCE(e.name, '') ILIKE ${searchPat}
            OR COALESCE(e.employee_code, '') ILIKE ${searchPat}
            OR COALESCE(e.department, '') ILIKE ${searchPat}
            OR COALESCE(e.designation, '') ILIKE ${searchPat}
            OR COALESCE(e.phone, '') ILIKE ${searchPat}
            OR COALESCE(e.email, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
            OR COALESCE(u.username, '') ILIKE ${searchPat}
          )
        ORDER BY
          CASE WHEN ${pg.isPaged && sortKey === 'name' && sortDir === 'asc'} THEN e.name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'name' && sortDir === 'desc'} THEN e.name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'employee_code' && sortDir === 'asc'} THEN e.employee_code END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'employee_code' && sortDir === 'desc'} THEN e.employee_code END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'department' && sortDir === 'asc'} THEN e.department END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'department' && sortDir === 'desc'} THEN e.department END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'basic_salary' && sortDir === 'asc'} THEN COALESCE(e.basic_salary, 0) END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'basic_salary' && sortDir === 'desc'} THEN COALESCE(e.basic_salary, 0) END DESC NULLS LAST,
          e.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM employees e
              LEFT JOIN companies c ON e.company_id = c.id
              LEFT JOIN employees m ON e.reporting_manager_id = m.id
              LEFT JOIN users u ON (e.user_id = u.id OR u.employee_id = e.id)
              WHERE (${isAll} OR e.company_id = ${cId})
                AND LOWER(COALESCE(e.name, '')) != 'superadmin'
                AND LOWER(COALESCE(e.department, '')) != 'superadmin'
                AND (${!isAll} OR u.role IS NULL OR LOWER(u.role) != 'superadmin')
                AND (
                  ${searchPat === null}
                  OR COALESCE(e.name, '') ILIKE ${searchPat}
                  OR COALESCE(e.employee_code, '') ILIKE ${searchPat}
                  OR COALESCE(e.department, '') ILIKE ${searchPat}
                  OR COALESCE(e.designation, '') ILIKE ${searchPat}
                  OR COALESCE(e.phone, '') ILIKE ${searchPat}
                  OR COALESCE(e.email, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR COALESCE(u.username, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;
      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        employees: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "create") {
      if (!hasAnyRole(user, HR_MGMT_ROLES)) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and HR can add employees." });
      }
      const {
        company_id, employee_code, name, phone, email, address, joining_date,
        department, designation, reporting_manager_id, employment_type, basic_salary,
        bank_name, bank_account, bank_ifsc, statutory_json
      } = req.body;

      const isSuper = isSuperadminUser(user);
      if (!isSuper) {
        const deptStr = (department || '').toLowerCase().trim();
        const desigStr = (designation || '').toLowerCase().trim();
        if (deptStr === 'superadmin' || desigStr === 'superadmin') {
          return res.status(403).json({ error: "Superadmin records can only be created by Superadmin." });
        }
        if (company_id && !(await canAccessCompany(sql, user, company_id, { allowFamily: false }))) {
          return res.status(403).json({ error: "Access denied. You can only add employees to your assigned store." });
        }
      }

      const compId = isSuper ? (company_id && !isNaN(parseInt(company_id)) ? parseInt(company_id) : (user.company_id || 1)) : (user.company_id || 1);
      if (!compId || !name) return res.status(400).json({ error: "Company ID and Name are required" });

      // Anti-double-submission check: prevent creating exact same employee within 5 seconds
      const duplicateCheck = await sql`
        SELECT id FROM employees
        WHERE company_id = ${compId}
          AND LOWER(TRIM(name)) = LOWER(TRIM(${name}))
          AND (phone IS NOT NULL AND phone = ${phone || null})
          AND created_at > NOW() - INTERVAL '5 seconds'
      `;
      if (duplicateCheck.length > 0) {
        return res.status(400).json({ error: "Duplicate submission detected. Employee is already created." });
      }

      let finalEmpCode = employee_code ? employee_code.trim() : "";
      if (!finalEmpCode || finalEmpCode === 'EMP-001' || finalEmpCode.startsWith('EMP-')) {
        finalEmpCode = await generateNextEmpCode(sql, compId);
      }

      const newEmp = await sql`
        INSERT INTO employees (
          company_id, employee_code, name, phone, email, address, joining_date,
          department, designation, reporting_manager_id, employment_type, basic_salary,
          bank_name, bank_account, bank_ifsc, statutory_json
        ) VALUES (
          ${compId}, ${finalEmpCode}, ${name}, ${phone || null}, ${email || null},
          ${address || null}, ${joining_date || null}, ${department || null}, ${designation || null},
          ${reporting_manager_id ? parseInt(reporting_manager_id) : null}, ${employment_type || 'full_time'},
          ${basic_salary ? parseFloat(basic_salary) : 0}, ${bank_name || null}, ${bank_account || null},
          ${bank_ifsc || null}, ${typeof statutory_json === 'object' ? JSON.stringify(statutory_json) : (statutory_json || null)}
        )
        RETURNING *
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "hr"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "hr",
        category: "employee_created",
        icon: "👤",
        title: `New Employee Onboarded: ${name} (${finalEmpCode})`,
        message: `Role/Dept: ${designation || department || "Staff"} • Added by @${user.username}.`,
        targetRoute: "hr_employees",
        referenceType: "employees",
        referenceId: newEmp[0]?.id
      });

      return res.status(200).json({ success: true, employee: newEmp[0], message: "Employee created successfully" });
    }


    else if (action === "update") {
      if (!hasAnyRole(user, HR_MGMT_ROLES)) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and HR can edit employees." });
      }
      const { id } = req.query;
      const empId = parseInt(id || req.body?.id);
      if (!empId) return res.status(400).json({ error: "Employee ID required" });

      const isSuper = isSuperadminUser(user);
      if (!isSuper) {
        const checkEmp = await sql`
          SELECT e.id, e.user_id, e.company_id, e.name, e.department, e.designation, u.role
          FROM employees e
          LEFT JOIN users u ON e.user_id = u.id
          WHERE e.id = ${empId}
        `;
        if (checkEmp.length === 0) {
          return res.status(404).json({ error: "Employee record not found" });
        }
        const eRec = checkEmp[0];
        if (Number(eRec.company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. You can only manage employees in your store." });
        }
        const deptStr = (eRec.department || '').toLowerCase().trim();
        const roleStr = (eRec.role || '').toLowerCase().trim();
        const nameStr = (eRec.name || '').toLowerCase().trim();
        if (nameStr === 'superadmin' || deptStr === 'superadmin' || roleStr === 'superadmin') {
          return res.status(403).json({ error: "Superadmin profiles can only be edited by Superadmin." });
        }
        if ((eRec.user_id && eRec.user_id === user.id) || (user.employee_id && eRec.id === user.employee_id)) {
          return res.status(403).json({ error: "You cannot edit your own employee profile. Please contact Superadmin." });
        }
        if (req.body?.company_id && Number(req.body.company_id) !== Number(user.company_id)) {
          return res.status(403).json({ error: "Access denied. Cannot transfer employee to another store." });
        }
      }

      const {
        company_id, employee_code, name, phone, email, address, joining_date,
        department, designation, reporting_manager_id, employment_type, employment_status,
        basic_salary, bank_name, bank_account, bank_ifsc
      } = req.body;

      const compIdVal = (company_id && !isNaN(parseInt(company_id))) ? parseInt(company_id) : null;

      const updated = await sql`
        UPDATE employees SET
          company_id = COALESCE(${compIdVal}, company_id),
          employee_code = ${employee_code || null},
          name = ${name},
          phone = ${phone || null},
          email = ${email || null},
          address = ${address || null},
          joining_date = ${joining_date || null},
          department = ${department || null},
          designation = ${designation || null},
          reporting_manager_id = ${reporting_manager_id ? parseInt(reporting_manager_id) : null},
          employment_type = ${employment_type || 'full_time'},
          employment_status = ${employment_status || 'active'},
          basic_salary = ${basic_salary ? parseFloat(basic_salary) : 0},
          bank_name = ${bank_name || null},
          bank_account = ${bank_account || null},
          bank_ifsc = ${bank_ifsc || null},
          updated_at = NOW()
        WHERE id = ${empId}
        RETURNING *
      `;

      return res.status(200).json({ success: true, employee: updated[0], message: "Employee updated successfully" });
    }

    else if (action === "delete") {
      if (!hasAnyRole(user, HR_MGMT_ROLES)) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and HR can delete employees." });
      }
      const empId = parseInt(req.query.id || req.body?.id);
      if (!empId) return res.status(400).json({ error: "Employee ID required" });

      const empRows = await sql`
        SELECT e.*, u.role as user_role
        FROM employees e
        LEFT JOIN users u ON e.user_id = u.id
        WHERE e.id = ${empId}
      `;
      if (empRows.length === 0) return res.status(404).json({ error: "Employee record not found" });

      const targetEmp = empRows[0];
      const deptStr = (targetEmp.department || '').toLowerCase().trim();
      const desigStr = (targetEmp.designation || '').toLowerCase().trim();
      const roleStr = (targetEmp.user_role || '').toLowerCase().trim();
      const nameStr = (targetEmp.name || '').toLowerCase().trim();

      if (nameStr === 'superadmin' || deptStr === 'superadmin' || desigStr === 'superadmin' || roleStr === 'superadmin') {
        return res.status(400).json({ error: "Superadmin employee records cannot be deleted." });
      }

      const isSuper = (user.role === 'superadmin' || user.username === 'superadmin');

      if (!isSuper) {
        if (targetEmp.company_id !== user.company_id) {
          return res.status(403).json({ error: "Access denied. You can only delete employees in your assigned store." });
        }
        if ((targetEmp.user_id && targetEmp.user_id === user.id) || (user.employee_id && targetEmp.id === user.employee_id)) {
          return res.status(403).json({ error: "You cannot delete your own employee profile." });
        }
      }

      // Delete any linked user account for this employee so it is not auto-recreated
      let linkedUserIds = [];
      if (targetEmp.user_id) {
        linkedUserIds = await sql`SELECT id FROM users WHERE employee_id = ${empId} OR id = ${targetEmp.user_id}`;
      } else {
        linkedUserIds = await sql`SELECT id FROM users WHERE employee_id = ${empId}`;
      }

      if (linkedUserIds.length > 0) {
        const uids = linkedUserIds.map(r => parseInt(r.id, 10)).filter(n => !isNaN(n));
        if (uids.length > 0) {
          try {
            await sql`DELETE FROM users WHERE id = ANY(${uids})`;
          } catch (uErr) {
            console.error("Error deleting linked user account during employee delete:", uErr);
            await sql`UPDATE users SET employee_id = NULL, is_active = false WHERE id = ANY(${uids}) RETURNING id`;
          }
        }
      }

      await sql`DELETE FROM employees WHERE id = ${empId}`;
      return res.status(200).json({ success: true, message: "Employee record deleted successfully" });
    }

    // ═══════════════ ONLINE USER ACCESS MANAGEMENT ═══════════════
    else if (action === "enable-user-access") {
      if (!hasAnyRole(user, HR_MGMT_ROLES)) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and HR can enable user login access." });
      }
      const { employee_id, username, password, role } = req.body;
      const empId = parseInt(employee_id || req.body?.id);
      if (!empId || !username || !password) {
        return res.status(400).json({ error: "Employee ID, Username, and Password are required" });
      }

      if (password.length < 3) {
        return res.status(400).json({ error: "Password must be at least 3 characters long" });
      }

      const empRows = await sql`
        SELECT e.*, u.id as linked_user_id, u.role as linked_user_role
        FROM employees e
        LEFT JOIN users u ON (e.user_id = u.id OR u.employee_id = e.id)
        WHERE e.id = ${empId}
      `;
      if (empRows.length === 0) return res.status(404).json({ error: "Employee not found" });

      const emp = empRows[0];
      const isSuper = isSuperadminUser(user);
      if (!isSuper && Number(emp.company_id) !== Number(user.company_id)) {
        return res.status(403).json({ error: "Access denied. Cannot manage users for another store." });
      }

      const deptStr = (emp.department || '').toLowerCase().trim();
      const desigStr = (emp.designation || '').toLowerCase().trim();
      const nameStr = (emp.name || '').toLowerCase().trim();
      if (!isSuper && (nameStr === 'superadmin' || deptStr === 'superadmin' || desigStr === 'superadmin' || String(emp.linked_user_role || '').toLowerCase() === 'superadmin')) {
        return res.status(403).json({ error: "Superadmin user accounts can only be managed by Superadmin." });
      }

      const userRole = String(role || emp.department || 'staff').trim();
      if (!isSuper && ['superadmin', 'super_admin'].includes(userRole.toLowerCase())) {
        return res.status(403).json({ error: "Only Superadmin can grant the Superadmin role." });
      }

      const cleanUsername = username.trim();
      const existingUser = await sql`
        SELECT id FROM users
        WHERE LOWER(username) = LOWER(${cleanUsername})
          AND (${emp.linked_user_id ? sql`id != ${emp.linked_user_id}` : sql`true`})
      `;
      if (existingUser.length > 0) {
        return res.status(400).json({ error: `Username '${cleanUsername}' is already taken by another user.` });
      }

      const passwordHash = await bcrypt.hash(password.trim(), 10);

      let userId = emp.linked_user_id;
      if (userId) {
        await sql`
          UPDATE users SET
            username = ${cleanUsername},
            password_hash = ${passwordHash},
            role = ${userRole},
            is_active = true,
            company_id = ${emp.company_id},
            phone = COALESCE(${emp.phone || null}, phone),
            email = COALESCE(${emp.email || null}, email)
          WHERE id = ${userId}
          RETURNING id
        `;
      } else {
        const newUser = await sql`
          INSERT INTO users (
            company_id, employee_id, username, password_hash, role, is_active, phone, email
          ) VALUES (
            ${emp.company_id}, ${emp.id}, ${cleanUsername}, ${passwordHash}, ${userRole}, true, ${emp.phone || null}, ${emp.email || null}
          )
          RETURNING id
        `;
        userId = newUser[0].id;
        await sql`UPDATE employees SET user_id = ${userId} WHERE id = ${emp.id} RETURNING id`;
      }

      await safeEmitNotification(sql, {
        companyId: emp.company_id,
        roles: ["storeadmin", "hr"],
        targetUserIds: userId ? [userId] : [],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "medium",
        module: "hr",
        category: "user_access_enabled",
        icon: "🔓",
        title: `ERP Login Enabled for ${emp.name} (@${cleanUsername})`,
        message: `Role assigned: ${userRole} • Enabled by @${user.username}.`,
        targetRoute: "hr_employees"
      });

      return res.status(200).json({
        success: true,
        user_id: userId,
        username: cleanUsername,
        message: `Online access enabled for ${emp.name}! Username: '${cleanUsername}'`
      });
    }

    else if (action === "disable-user-access") {
      if (!hasAnyRole(user, HR_MGMT_ROLES)) {
        return res.status(403).json({ error: "Access denied. Only Superadmin, Storeadmin, and HR can disable user login access." });
      }
      const { employee_id } = req.body;
      const empId = parseInt(employee_id || req.body?.id || req.query?.id);
      if (!empId) return res.status(400).json({ error: "Employee ID required" });

      const empRows = await sql`
        SELECT e.*, u.id as linked_user_id, u.role as user_role, u.username as sys_username
        FROM employees e
        JOIN users u ON (e.user_id = u.id OR u.employee_id = e.id)
        WHERE e.id = ${empId}
      `;
      if (empRows.length === 0) {
        return res.status(404).json({ error: "No system user account found for this employee" });
      }

      const emp = empRows[0];
      const isSuper = user.role === 'superadmin' || user.username === 'superadmin';

      if (!isSuper && emp.company_id !== user.company_id) {
        return res.status(403).json({ error: "Access denied." });
      }

      if ((user.employee_id && parseInt(user.employee_id) === empId) || (emp.linked_user_id === user.id)) {
        return res.status(403).json({ error: "You cannot disable your own active user account." });
      }

      const deptStr = (emp.department || '').toLowerCase().trim();
      const roleStr = (emp.user_role || '').toLowerCase().trim();
      const nameStr = (emp.name || '').toLowerCase().trim();
      if (nameStr === 'superadmin' || deptStr === 'superadmin' || roleStr === 'superadmin') {
        return res.status(403).json({ error: "Superadmin user accounts cannot be disabled." });
      }

      await sql`UPDATE users SET is_active = false WHERE id = ${emp.linked_user_id} RETURNING id`;

      await safeEmitNotification(sql, {
        companyId: emp.company_id,
        roles: ["storeadmin", "hr"],
        includeSuperadmins: true,
        excludeActor: true,
        actorUser: user,
        priority: "critical",
        module: "hr",
        category: "user_access_disabled",
        icon: "⛔",
        title: `User Login Access Disabled: ${emp.name} (@${emp.sys_username})`,
        message: `Account disabled by @${user.username}.`,
        targetRoute: "hr_employees"
      });

      return res.status(200).json({
        success: true,
        message: `Online access disabled for ${emp.name} (${emp.sys_username})`
      });
    }

    // ═══════════════ dealerS (WITH GST DETAILS) ═══════════════

    else if (action === "dealers-list") {
      await ensureDealersColumns(sql);
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const sortKey = String(req.query.sort_key || '').trim();
      const sortDir = String(req.query.sort_dir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

      const now = new Date();
      let fyStartYear = now.getFullYear();
      if (now.getMonth() < 3) fyStartYear -= 1;
      const fyStartMs = new Date(`${fyStartYear}-04-01T00:00:00Z`).getTime();
      const fyEndMs = new Date(`${fyStartYear + 1}-03-31T23:59:59Z`).getTime();

      const reqCompId = isAll ? null : (toSafeInt(compQuery) || toSafeInt(user.company_id, 1));
      let familyCompIds = reqCompId ? [reqCompId] : [];
      if (!isAll && reqCompId) {
        try {
          const fam = await getCompanyFamilyInfo(sql, reqCompId);
          if (fam && Array.isArray(fam.familyCompIds) && fam.familyCompIds.length > 0) {
            familyCompIds = fam.familyCompIds.map(x => parseInt(x, 10)).filter(n => !isNaN(n));
          }
        } catch (e) {}
      }

      const rowsPromise = sql`
        SELECT v.id, v.company_id, v.dealer_code, v.legal_name, v.trade_name, v.gstin, v.pan, v.address,
               v.state, v.state_code, v.contact_person, v.phone, v.email, v.bank_details_json,
               v.bank_name, v.bank_account_no, v.bank_ifsc, v.bank_branch, v.gst_registration_type,
               v.credit_terms, v.credit_limit, v.credit_period_days, v.credit_interest_rate,
               v.opening_balance, v.opening_balance_type, v.opening_balance_date, v.opening_balance_notes,
               v.account_code, v.notes, v.is_active, v.created_at, v.source_parent_dealer_id,
               v.modified_by,
               COALESCE(NULLIF(CASE WHEN v.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(v.modified_by_name) END, ''), u_mod.username) as modified_by_name,
               COALESCE(v.modified_at, v.created_at) as modified_at,
               (v.opening_balance_doc IS NOT NULL AND octet_length(v.opening_balance_doc) > 10) as has_opening_doc,
               c.name as company_name, c.parent_company_id as company_parent_id,
               COALESCE(v.share_across_branches, true) as share_across_branches
        FROM dealers v
        LEFT JOIN companies c ON v.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = v.modified_by
        WHERE (${isAll} OR v.company_id = ${reqCompId} OR (COALESCE(v.share_across_branches, true) = true AND (v.company_id = ANY(${familyCompIds}) OR v.company_id IS NULL)))
          AND (
            ${searchPat === null}
            OR COALESCE(v.legal_name, '') ILIKE ${searchPat}
            OR COALESCE(v.trade_name, '') ILIKE ${searchPat}
            OR COALESCE(v.gstin, '') ILIKE ${searchPat}
            OR COALESCE(v.contact_person, '') ILIKE ${searchPat}
            OR COALESCE(v.phone, '') ILIKE ${searchPat}
            OR COALESCE(v.email, '') ILIKE ${searchPat}
            OR COALESCE(v.address, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
            OR COALESCE(v.dealer_code, '') ILIKE ${searchPat}
          )
        ORDER BY
          CASE WHEN ${pg.isPaged && sortKey === 'legal_name' && sortDir === 'asc'} THEN v.legal_name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'legal_name' && sortDir === 'desc'} THEN v.legal_name END DESC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'company_name' && sortDir === 'asc'} THEN c.name END ASC NULLS LAST,
          CASE WHEN ${pg.isPaged && sortKey === 'company_name' && sortDir === 'desc'} THEN c.name END DESC NULLS LAST,
          CASE WHEN ${!isAll} THEN (CASE WHEN v.company_id = ${reqCompId} THEN 0 ELSE 1 END) END ASC NULLS LAST,
          v.created_at DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM dealers v
              LEFT JOIN companies c ON v.company_id = c.id
              WHERE (${isAll} OR v.company_id = ${reqCompId} OR (COALESCE(v.share_across_branches, true) = true AND (v.company_id = ANY(${familyCompIds}) OR v.company_id IS NULL)))
                AND (
                  ${searchPat === null}
                  OR COALESCE(v.legal_name, '') ILIKE ${searchPat}
                  OR COALESCE(v.trade_name, '') ILIKE ${searchPat}
                  OR COALESCE(v.gstin, '') ILIKE ${searchPat}
                  OR COALESCE(v.contact_person, '') ILIKE ${searchPat}
                  OR COALESCE(v.phone, '') ILIKE ${searchPat}
                  OR COALESCE(v.email, '') ILIKE ${searchPat}
                  OR COALESCE(v.address, '') ILIKE ${searchPat}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR COALESCE(v.dealer_code, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      // Batch compute total_orders and fy_orders_count for the fetched slice (eliminating 2N correlated subqueries)
      if (rows.length > 0) {
        const dealerIds = rows.map(r => parseInt(r.id, 10)).filter(n => !isNaN(n));
        const gstins = [...new Set(rows.map(r => String(r.gstin || '').trim().toUpperCase()).filter(Boolean))];
        const namesLower = [...new Set(rows.flatMap(r => [String(r.trade_name || '').trim().toLowerCase(), String(r.legal_name || '').trim().toLowerCase()]).filter(Boolean))];
        const phones = [...new Set(rows.map(r => String(r.phone || '').trim()).filter(Boolean))];

        const matchedSales = await sql`
          SELECT s.id, s.dealer_id, s.party_type, UPPER(TRIM(COALESCE(s.customer_gstin, ''))) AS u_gstin,
                 LOWER(TRIM(COALESCE(s.customer_name, ''))) AS l_name, TRIM(COALESCE(s.cell_phone, '')) AS t_phone,
                 s.sale_date
          FROM sales s
          WHERE s.dealer_id = ANY(${dealerIds})
             OR (
               s.party_type = 'dealer' AND (
                 (UPPER(TRIM(COALESCE(s.customer_gstin, ''))) = ANY(${gstins.length ? gstins : ['__none__']}))
                 OR (LOWER(TRIM(COALESCE(s.customer_name, ''))) = ANY(${namesLower.length ? namesLower : ['__none__']}))
                 OR (TRIM(COALESCE(s.cell_phone, '')) = ANY(${phones.length ? phones : ['__none__']}))
               )
             )
        `.catch(() => []);

        for (const d of rows) {
          const dGstin = String(d.gstin || '').trim().toUpperCase();
          const dTrade = String(d.trade_name || '').trim().toLowerCase();
          const dLegal = String(d.legal_name || '').trim().toLowerCase();
          const dPhone = String(d.phone || '').trim();
          let totalOrders = 0;
          let fyOrders = 0;
          for (const s of matchedSales) {
            const match =
              s.dealer_id === d.id ||
              (s.party_type === 'dealer' && (
                (dGstin && s.u_gstin === dGstin) ||
                (dTrade && s.l_name === dTrade) ||
                (dLegal && s.l_name === dLegal) ||
                (dPhone && s.t_phone === dPhone)
              ));
            if (match) {
              totalOrders++;
              if (s.sale_date) {
                const ms = new Date(s.sale_date).getTime();
                if (ms >= fyStartMs && ms <= fyEndMs) fyOrders++;
              }
            }
          }
          d.total_orders = totalOrders;
          d.fy_orders_count = fyOrders;
        }
      }

      return res.status(200).json({
        success: true,
        dealers: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "dealer-create") {
      await ensureDealersColumns(sql);
      const {
        company_id, dealer_code, legal_name, trade_name, gstin, pan, address, state, state_code,
        contact_person, phone, email, credit_terms,
        bank_name, bank_account_no, bank_ifsc, bank_branch,
        credit_limit, credit_period_days, credit_interest_rate,
        opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, opening_balance_doc,
        share_across_branches, source_parent_dealer_id
      } = req.body;

      let compId = (company_id && !isNaN(parseInt(company_id))) ? parseInt(company_id) : (user.company_id || null);
      if (!compId) {
        const firstC = await sql`SELECT id FROM companies ORDER BY id ASC LIMIT 1`;
        if (firstC.length > 0) compId = firstC[0].id;
      }

      if (!compId || !legal_name || !legal_name.trim()) {
        return res.status(400).json({ error: "Company and Legal Name required" });
      }

      const isShared = !(share_across_branches === false || share_across_branches === "false");
      const srcParentDealerId = (source_parent_dealer_id && !isNaN(parseInt(source_parent_dealer_id, 10))) ? parseInt(source_parent_dealer_id, 10) : null;

      const dealerDocCheck = validateAndNormalizeUpload(opening_balance_doc, {
        mode: "doc_or_image",
        allowEmpty: true,
        label: "Opening balance document"
      });
      if (!dealerDocCheck.ok) return res.status(400).json({ error: dealerDocCheck.error });

      const newVen = await sql`
        INSERT INTO dealers (
          company_id, dealer_code, legal_name, trade_name, gstin, pan, address, state, state_code,
          contact_person, phone, email, credit_terms,
          bank_name, bank_account_no, bank_ifsc, bank_branch,
          credit_limit, credit_period_days, credit_interest_rate,
          opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, opening_balance_doc,
          share_across_branches, source_parent_dealer_id
        ) VALUES (
          ${compId}, ${dealer_code || null}, ${legal_name.trim()}, ${trade_name ? trade_name.trim() : null}, ${gstin ? gstin.trim() : null},
          ${pan ? pan.trim() : null}, ${address ? address.trim() : null}, ${state ? state.trim() : null}, ${state_code ? state_code.trim() : null},
          ${contact_person ? contact_person.trim() : null}, ${phone ? phone.trim() : null}, ${email ? email.trim() : null}, ${credit_terms ? credit_terms.trim() : null},
          ${bank_name ? bank_name.trim() : null}, ${bank_account_no ? bank_account_no.trim() : null}, ${bank_ifsc ? bank_ifsc.trim() : null}, ${bank_branch ? bank_branch.trim() : null},
          ${credit_limit ? parseFloat(credit_limit) : 0}, ${credit_period_days ? parseInt(credit_period_days) : 0}, ${credit_interest_rate ? parseFloat(credit_interest_rate) : 0},
          ${opening_balance ? parseFloat(opening_balance) : 0}, ${opening_balance_type || 'payable'}, ${opening_balance_date || null}, ${opening_balance_notes ? opening_balance_notes.trim() : null}, ${dealerDocCheck.value},
          ${isShared}, ${srcParentDealerId}
        )
        RETURNING id, company_id, dealer_code, legal_name, trade_name, gstin, pan, address, state, state_code, contact_person, phone, email, bank_name, bank_account_no, bank_ifsc, bank_branch, credit_terms, credit_limit, credit_period_days, credit_interest_rate, opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, share_across_branches, source_parent_dealer_id, is_active, created_at, modified_by, modified_by_name, modified_at
      `;

      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "hr", "inventory"],
        includeSuperadmins: false,
        excludeActor: true,
        actorUser: user,
        priority: "low",
        module: "hr",
        category: "dealer_created",
        icon: "🏪",
        title: `New Dealer Added: ${legal_name.trim()}`,
        message: `Added by @${user.username}${isShared ? " (Shared across branches)" : ""}.`,
        targetRoute: "hr_dealers",
        referenceType: "dealers",
        referenceId: newVen[0]?.id
      });

      return res.status(200).json({ success: true, dealer: newVen[0], message: "dealer created successfully" });
    }

    else if (action === "dealer-update") {
      await ensureDealersColumns(sql);
      const {
        id, company_id, legal_name, trade_name, gstin, pan, address, state, state_code,
        contact_person, phone, email, credit_terms,
        bank_name, bank_account_no, bank_ifsc, bank_branch,
        credit_limit, credit_period_days, credit_interest_rate,
        opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, opening_balance_doc,
        share_across_branches
      } = req.body;
      const vId = parseInt(id);
      if (!vId || !legal_name || !legal_name.trim()) return res.status(400).json({ error: "dealer ID and Legal Name required" });

      const compId = (company_id && !isNaN(parseInt(company_id))) ? parseInt(company_id) : null;
      const userCompId = parseInt(user.company_id || 1);
      const isSuperAdmin = (user.role === 'superadmin' || user.username === 'superadmin');
      const hasShareFlag = share_across_branches !== undefined && share_across_branches !== null;
      const isShared = hasShareFlag ? !(share_across_branches === false || share_across_branches === "false") : true;

      let familyCompIds = [userCompId];
      try {
        const fam = await getCompanyFamilyInfo(sql, userCompId);
        if (fam && Array.isArray(fam.familyCompIds) && fam.familyCompIds.length > 0) {
          familyCompIds = fam.familyCompIds.map(x => parseInt(x, 10)).filter(n => !isNaN(n));
        }
      } catch (e) {}

      let nextDealerDoc = undefined;
      if (req.body?.clear_opening_balance_doc === true || opening_balance_doc === null) {
        nextDealerDoc = null;
      } else if (opening_balance_doc !== undefined && String(opening_balance_doc).trim() !== '') {
        const dealerUpdDoc = validateAndNormalizeUpload(opening_balance_doc, {
          mode: "doc_or_image",
          allowEmpty: true,
          label: "Opening balance document"
        });
        if (!dealerUpdDoc.ok) return res.status(400).json({ error: dealerUpdDoc.error });
        nextDealerDoc = dealerUpdDoc.value;
      }

      const updated = await sql`
        UPDATE dealers SET
          company_id = COALESCE(${compId}, company_id),
          legal_name = ${legal_name.trim()},
          trade_name = ${trade_name ? trade_name.trim() : null},
          gstin = ${gstin ? gstin.trim() : null},
          pan = ${pan ? pan.trim() : null},
          address = ${address ? address.trim() : null},
          state = ${state ? state.trim() : null},
          state_code = ${state_code ? state_code.trim() : null},
          contact_person = ${contact_person ? contact_person.trim() : null},
          phone = ${phone ? phone.trim() : null},
          email = ${email ? email.trim() : null},
          credit_terms = ${credit_terms ? credit_terms.trim() : null},
          bank_name = ${bank_name ? bank_name.trim() : null},
          bank_account_no = ${bank_account_no ? bank_account_no.trim() : null},
          bank_ifsc = ${bank_ifsc ? bank_ifsc.trim() : null},
          bank_branch = ${bank_branch ? bank_branch.trim() : null},
          credit_limit = ${credit_limit ? parseFloat(credit_limit) : 0},
          credit_period_days = ${credit_period_days ? parseInt(credit_period_days) : 0},
          credit_interest_rate = ${credit_interest_rate ? parseFloat(credit_interest_rate) : 0},
          opening_balance = ${opening_balance ? parseFloat(opening_balance) : 0},
          opening_balance_type = ${opening_balance_type || 'payable'},
          opening_balance_date = ${opening_balance_date || null},
          opening_balance_notes = ${opening_balance_notes ? opening_balance_notes.trim() : null},
          opening_balance_doc = CASE WHEN ${nextDealerDoc !== undefined} THEN ${nextDealerDoc ?? null} ELSE opening_balance_doc END,
          share_across_branches = CASE WHEN ${hasShareFlag} THEN ${isShared} ELSE COALESCE(share_across_branches, true) END
        WHERE id = ${vId} AND (company_id = ANY(${familyCompIds}) OR company_id IS NULL OR ${isSuperAdmin})
        RETURNING id, company_id, dealer_code, legal_name, trade_name, gstin, pan, address, state, state_code, contact_person, phone, email, bank_name, bank_account_no, bank_ifsc, bank_branch, credit_terms, credit_limit, credit_period_days, credit_interest_rate, opening_balance, opening_balance_type, opening_balance_date, opening_balance_notes, share_across_branches, source_parent_dealer_id, is_active, created_at, modified_by, modified_by_name, modified_at
      `;

      return res.status(200).json({ success: true, dealer: updated[0], message: "dealer updated successfully" });
    }

    else if (action === "dealer-delete") {
      const isSuper = user.role === 'superadmin' || user.username === 'superadmin';
      if (!isSuper) {
        return res.status(403).json({ error: "Access denied. Only Superadmin can delete dealers." });
      }
      const vId = parseInt(req.body?.id || req.query?.id);
      if (!vId) return res.status(400).json({ error: "dealer ID required" });

      await sql`DELETE FROM dealers WHERE id = ${vId}`;
      return res.status(200).json({ success: true, message: "dealer deleted successfully" });
    }

    // ═══════════════ FINANCERS ═══════════════
    else if (action === "financers-list") {
      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const cId = isAll ? null : parseInt(compQuery, 10);

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM financers f
          LEFT JOIN companies c ON f.company_id = c.id
          WHERE (${isAll} OR f.company_id = ${cId})
            AND (${searchPat === null} OR COALESCE(f.name, '') ILIKE ${searchPat} OR COALESCE(f.contact_person, '') ILIKE ${searchPat} OR COALESCE(f.phone, '') ILIKE ${searchPat})
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT f.*, c.name as company_name
        FROM financers f
        LEFT JOIN companies c ON f.company_id = c.id
        WHERE (${isAll} OR f.company_id = ${cId})
          AND (${searchPat === null} OR COALESCE(f.name, '') ILIKE ${searchPat} OR COALESCE(f.contact_person, '') ILIKE ${searchPat} OR COALESCE(f.phone, '') ILIKE ${searchPat})
        ORDER BY f.name
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;
      return res.status(200).json({
        success: true,
        financers: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "financer-create") {
      const { company_id, name, type, contact_person, phone, email, address } = req.body;
      const compId = isSuper
        ? ((company_id && company_id !== "all" && !isNaN(parseInt(company_id))) ? parseInt(company_id) : (user.company_id || 1))
        : (toSafeInt(user.company_id, 1));
      if (!name) return res.status(400).json({ error: "Financer Name required" });

      const newFin = await sql`
        INSERT INTO financers (company_id, name, type, contact_person, phone, email, address)
        VALUES (${compId}, ${name}, ${type || 'finance_company'}, ${contact_person || null}, ${phone || null}, ${email || null}, ${address || null})
        RETURNING *
      `;
      return res.status(200).json({ success: true, financer: newFin[0], message: "Financer added successfully" });
    }

    // ═══════════════ CUSTOMERS ═══════════════
    else if (action === "customers-list") {
      await ensureCustomersColumns(sql);

      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);
      const sortKey = String(req.query.sort_key || 'created_at').trim();
      const sortDir = String(req.query.sort_dir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
      const statusFilter = String(req.query.status || 'all').toLowerCase().trim();
      const statusGroup =
        statusFilter === 'all' ? 'all' :
        (statusFilter === 'converted' || statusFilter === 'purchased' || statusFilter === 'active') ? 'converted_group' :
        (statusFilter === 'inactive' || statusFilter === 'closed') ? 'inactive_group' : 'exact';
      const cId = isAll ? null : toSafeInt(compQuery);

      const now = new Date();
      let fyStartYear = now.getFullYear();
      if (now.getMonth() < 3) fyStartYear -= 1; // Financial year starts in April (Month index 3)
      const fyStartStr = `${fyStartYear}-04-01 00:00:00`;
      const fyEndStr = `${fyStartYear + 1}-03-31 23:59:59`;
      const fyStartMs = new Date(`${fyStartYear}-04-01T00:00:00Z`).getTime();
      const fyEndMs = new Date(`${fyStartYear + 1}-03-31T23:59:59Z`).getTime();

      const sortByPurchaseCount = (sortKey === 'total_purchases');
      const rowsPromise = sortByPurchaseCount
        ? sql`
            SELECT c.*, comp.name as company_name,
              u_mod.username as modified_by_username,
              COALESCE(cs.total_purchases, 0)::int as total_purchases,
              COALESCE(cs.fy_purchases_count, 0)::int as fy_purchases_count
            FROM customers c
            LEFT JOIN companies comp ON c.company_id = comp.id
            LEFT JOIN users u_mod ON u_mod.id = c.modified_by
            LEFT JOIN LATERAL (
              SELECT
                COUNT(*)::int as total_purchases,
                COUNT(*) FILTER (WHERE s.sale_date >= ${fyStartStr}::timestamp AND s.sale_date <= ${fyEndStr}::timestamp)::int as fy_purchases_count
              FROM sales s
              WHERE s.customer_id = c.id
                 OR (s.cell_phone IS NOT NULL AND NULLIF(TRIM(c.phone), '') IS NOT NULL AND TRIM(s.cell_phone) = TRIM(c.phone))
            ) cs ON true
            WHERE (${isAll} OR c.company_id = ${cId})
              AND (
                ${statusGroup === 'all'}
                OR (${statusGroup === 'converted_group'} AND LOWER(COALESCE(c.status, 'inquired')) IN ('converted', 'purchased', 'active'))
                OR (${statusGroup === 'inactive_group'} AND LOWER(COALESCE(c.status, 'inquired')) IN ('inactive', 'closed'))
                OR (${statusGroup === 'exact'} AND LOWER(COALESCE(c.status, 'inquired')) = ${statusFilter})
              )
              AND (
                ${searchPat === null}
                OR COALESCE(c.name, '') ILIKE ${searchPat}
                OR COALESCE(c.phone, '') ILIKE ${searchPat}
                OR COALESCE(c.email, '') ILIKE ${searchPat}
                OR COALESCE(c.village, '') ILIKE ${searchPat}
                OR COALESCE(c.mandal, '') ILIKE ${searchPat}
                OR COALESCE(c.gstin, '') ILIKE ${searchPat}
                OR COALESCE(comp.name, '') ILIKE ${searchPat}
                OR COALESCE(c.address, '') ILIKE ${searchPat}
                OR COALESCE(c.sales_terms, '') ILIKE ${searchPat}
                OR COALESCE(c.status, '') ILIKE ${searchPat}
              )
            ORDER BY
              CASE WHEN ${sortDir === 'asc'} THEN COALESCE(cs.total_purchases, 0) END ASC NULLS LAST,
              CASE WHEN ${sortDir === 'desc'} THEN COALESCE(cs.total_purchases, 0) END DESC NULLS LAST,
              c.created_at DESC, c.name ASC
            LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
          `
        : sql`
            SELECT c.*, comp.name as company_name,
                   u_mod.username as modified_by_username
            FROM customers c
            LEFT JOIN companies comp ON c.company_id = comp.id
            LEFT JOIN users u_mod ON u_mod.id = c.modified_by
            WHERE (${isAll} OR c.company_id = ${cId})
              AND (
                ${statusGroup === 'all'}
                OR (${statusGroup === 'converted_group'} AND LOWER(COALESCE(c.status, 'inquired')) IN ('converted', 'purchased', 'active'))
                OR (${statusGroup === 'inactive_group'} AND LOWER(COALESCE(c.status, 'inquired')) IN ('inactive', 'closed'))
                OR (${statusGroup === 'exact'} AND LOWER(COALESCE(c.status, 'inquired')) = ${statusFilter})
              )
              AND (
                ${searchPat === null}
                OR COALESCE(c.name, '') ILIKE ${searchPat}
                OR COALESCE(c.phone, '') ILIKE ${searchPat}
                OR COALESCE(c.email, '') ILIKE ${searchPat}
                OR COALESCE(c.village, '') ILIKE ${searchPat}
                OR COALESCE(c.mandal, '') ILIKE ${searchPat}
                OR COALESCE(c.gstin, '') ILIKE ${searchPat}
                OR COALESCE(comp.name, '') ILIKE ${searchPat}
                OR COALESCE(c.address, '') ILIKE ${searchPat}
                OR COALESCE(c.sales_terms, '') ILIKE ${searchPat}
                OR COALESCE(c.status, '') ILIKE ${searchPat}
              )
            ORDER BY
              CASE WHEN ${sortKey === 'name' && sortDir === 'asc'} THEN c.name END ASC NULLS LAST,
              CASE WHEN ${sortKey === 'name' && sortDir === 'desc'} THEN c.name END DESC NULLS LAST,
              CASE WHEN ${sortKey === 'company_name' && sortDir === 'asc'} THEN comp.name END ASC NULLS LAST,
              CASE WHEN ${sortKey === 'company_name' && sortDir === 'desc'} THEN comp.name END DESC NULLS LAST,
              CASE WHEN ${sortKey === 'phone' && sortDir === 'asc'} THEN c.phone END ASC NULLS LAST,
              CASE WHEN ${sortKey === 'phone' && sortDir === 'desc'} THEN c.phone END DESC NULLS LAST,
              CASE WHEN ${sortKey === 'address' && sortDir === 'asc'} THEN c.address END ASC NULLS LAST,
              CASE WHEN ${sortKey === 'address' && sortDir === 'desc'} THEN c.address END DESC NULLS LAST,
              CASE WHEN ${sortKey === 'status' && sortDir === 'asc'} THEN COALESCE(c.status, 'inquired') END ASC NULLS LAST,
              CASE WHEN ${sortKey === 'status' && sortDir === 'desc'} THEN COALESCE(c.status, 'inquired') END DESC NULLS LAST,
              CASE WHEN ${sortKey === 'sales_terms' && sortDir === 'asc'} THEN c.sales_terms END ASC NULLS LAST,
              CASE WHEN ${sortKey === 'sales_terms' && sortDir === 'desc'} THEN c.sales_terms END DESC NULLS LAST,
              CASE WHEN ${sortKey === 'created_at' && sortDir === 'asc'} THEN c.created_at END ASC NULLS LAST,
              c.created_at DESC, c.name ASC
            LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
          `;

      const [cntRows, rows] = await Promise.all([
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int as total
              FROM customers c
              LEFT JOIN companies comp ON c.company_id = comp.id
              WHERE (${isAll} OR c.company_id = ${cId})
                AND (
                  ${statusGroup === 'all'}
                  OR (${statusGroup === 'converted_group'} AND LOWER(COALESCE(c.status, 'inquired')) IN ('converted', 'purchased', 'active'))
                  OR (${statusGroup === 'inactive_group'} AND LOWER(COALESCE(c.status, 'inquired')) IN ('inactive', 'closed'))
                  OR (${statusGroup === 'exact'} AND LOWER(COALESCE(c.status, 'inquired')) = ${statusFilter})
                )
                AND (
                  ${searchPat === null}
                  OR COALESCE(c.name, '') ILIKE ${searchPat}
                  OR COALESCE(c.phone, '') ILIKE ${searchPat}
                  OR COALESCE(c.email, '') ILIKE ${searchPat}
                  OR COALESCE(c.village, '') ILIKE ${searchPat}
                  OR COALESCE(c.mandal, '') ILIKE ${searchPat}
                  OR COALESCE(c.gstin, '') ILIKE ${searchPat}
                  OR COALESCE(comp.name, '') ILIKE ${searchPat}
                  OR COALESCE(c.address, '') ILIKE ${searchPat}
                  OR COALESCE(c.sales_terms, '') ILIKE ${searchPat}
                  OR COALESCE(c.status, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve(null),
        rowsPromise
      ]);
      const totalCount = cntRows ? (cntRows[0]?.total || 0) : 0;

      // Batch-fetch customer order counts in 1 query for the returned page slice instead of 4 correlated subqueries per row
      if (!sortByPurchaseCount && rows.length > 0) {
        const custIds = rows.map(r => parseInt(r.id, 10)).filter(n => !isNaN(n));
        const custPhones = [...new Set(rows.map(r => String(r.phone || '').trim()).filter(Boolean))];
        const matchedSales = await sql`
          SELECT s.id, s.customer_id, TRIM(COALESCE(s.cell_phone, '')) AS t_phone, s.sale_date
          FROM sales s
          WHERE s.customer_id = ANY(${custIds})
             OR (s.cell_phone IS NOT NULL AND TRIM(s.cell_phone) = ANY(${custPhones.length ? custPhones : ['__none__']}))
        `.catch(() => []);

        for (const c of rows) {
          const cPhone = String(c.phone || '').trim();
          let totalPurchases = 0;
          let fyPurchases = 0;
          for (const s of matchedSales) {
            if (s.customer_id === c.id || (cPhone && s.t_phone === cPhone)) {
              totalPurchases++;
              if (s.sale_date) {
                const ms = new Date(s.sale_date).getTime();
                if (ms >= fyStartMs && ms <= fyEndMs) fyPurchases++;
              }
            }
          }
          c.total_purchases = totalPurchases;
          c.fy_purchases_count = fyPurchases;
        }
      }

      hydrateActorUsernames(rows);
      return res.status(200).json({
        success: true,
        customers: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    else if (action === "customer-create") {
      await ensureCustomersColumns(sql);
      const { company_id, name, phone, email, address, gstin, state, state_code, father_name, village, mandal, status, sales_terms } = req.body;
      if (!isSuper && company_id && company_id !== "all" && !(await canAccessCompany(sql, user, company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot create customer for another company." });
      }
      const compId = (company_id && company_id !== "all" && !isNaN(parseInt(company_id))) ? parseInt(company_id) : (user.company_id || 1);
      if (!name || !name.trim()) return res.status(400).json({ error: "Customer Name required" });

      const newCust = await sql`
        INSERT INTO customers (company_id, name, phone, email, address, gstin, state, state_code, father_name, village, mandal, status, sales_terms)
        VALUES (
          ${compId}, ${name.trim()}, ${phone ? phone.trim() : null}, ${email ? email.trim() : null}, ${address ? address.trim() : null},
          ${gstin ? gstin.trim() : null}, ${state || null}, ${state_code || null}, ${father_name ? father_name.trim() : null},
          ${village ? village.trim() : null}, ${mandal ? mandal.trim() : null}, ${status || 'inquired'}, ${sales_terms ? sales_terms.trim() : null}
        )
        RETURNING *
      `;
      await safeEmitNotification(sql, {
        companyId: compId,
        roles: ["storeadmin", "sales"],
        includeSuperadmins: false,
        excludeActor: true,
        actorUser: user,
        priority: "low",
        module: "hr",
        category: "customer_created",
        icon: "🧑",
        title: `New Customer Registered: ${name.trim()}`,
        message: `${phone ? `Phone: ${phone.trim()} • ` : ""}Added by @${user.username}.`,
        targetRoute: "hr_customers",
        referenceType: "customers",
        referenceId: newCust[0]?.id
      });

      return res.status(200).json({ success: true, customer: newCust[0], message: "Customer created successfully" });
    }

    else if (action === "customer-update") {
      await ensureCustomersColumns(sql);
      const { id, company_id, name, phone, email, address, gstin, state, state_code, father_name, village, mandal, status, sales_terms } = req.body;
      const cId = parseInt(id, 10);
      if (!cId || !name || !name.trim()) return res.status(400).json({ error: "Customer ID and Name required" });

      const existingCust = await sql`SELECT id, company_id FROM customers WHERE id = ${cId} LIMIT 1`;
      if (existingCust.length === 0) return res.status(404).json({ error: "Customer not found" });
      if (!isSuper && !(await canAccessCompany(sql, user, existingCust[0].company_id, { allowFamily: true, allowNull: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot update customers from another company." });
      }

      const compId = isSuper
        ? ((company_id && company_id !== "all" && !isNaN(parseInt(company_id))) ? parseInt(company_id) : null)
        : ((company_id && company_id !== "all" && (await canAccessCompany(sql, user, company_id, { allowFamily: true }))) ? parseInt(company_id) : null);

      const updated = await sql`
        UPDATE customers SET
          company_id = COALESCE(${compId}, company_id),
          name = ${name.trim()},
          phone = ${phone ? phone.trim() : null},
          email = ${email ? email.trim() : null},
          address = ${address ? address.trim() : null},
          gstin = ${gstin ? gstin.trim() : null},
          state = ${state || null},
          state_code = ${state_code || null},
          father_name = ${father_name ? father_name.trim() : null},
          village = ${village ? village.trim() : null},
          mandal = ${mandal ? mandal.trim() : null},
          status = ${status || 'inquired'},
          sales_terms = ${sales_terms ? sales_terms.trim() : null}
        WHERE id = ${cId}
        RETURNING *
      `;
      return res.status(200).json({ success: true, customer: updated[0], message: "Customer updated successfully" });
    }

    else if (action === "customer-delete") {
      if (!hasAnyRole(user, HR_MGMT_ROLES)) {
        return res.status(403).json({ error: "Access denied. Only Managers and Superadmin can delete customer records." });
      }
      const cId = parseInt(req.body?.id || req.query?.id, 10);
      if (!cId) return res.status(400).json({ error: "Customer ID required" });

      const existingCust = await sql`SELECT id, company_id FROM customers WHERE id = ${cId} LIMIT 1`;
      if (existingCust.length === 0) return res.status(404).json({ error: "Customer not found" });
      if (!isSuper && !(await canAccessCompany(sql, user, existingCust[0].company_id, { allowFamily: true }))) {
        return res.status(403).json({ error: "Access denied. Cannot delete customers from another company." });
      }

      await sql`DELETE FROM customers WHERE id = ${cId}`;
      return res.status(200).json({ success: true, message: "Customer deleted successfully" });
    }

    else if (action === "view-doc" || action === "document-get") {
      const recId = parseInt(req.query.id || req.body?.id);
      const isSuperAdmin = (user.role === 'superadmin' || user.role === 'Superadmin');
      const userCompId = parseInt(user.company_id || 0);
      if (!recId) return res.status(400).send("Record ID required");

      const fam = userCompId ? await getCompanyFamilyInfo(sql, userCompId).catch(() => null) : null;
      const familyCompIds = fam && Array.isArray(fam.familyCompIds) && fam.familyCompIds.length > 0 ? fam.familyCompIds : [userCompId];

      const rows = await sql`
        SELECT opening_balance_doc FROM dealers
        WHERE id = ${recId}
          AND (${isSuperAdmin} OR company_id = ${userCompId} OR company_id IS NULL OR (COALESCE(share_across_branches, true) = true AND company_id = ANY(${familyCompIds})))
      `;
      const docData = rows[0]?.opening_balance_doc;
      if (!docData) return res.status(404).send("Dealer document not found");

      if (String(req.query.format || '') === 'json') {
        applyNoIndexSecurityHeaders(res, `dealer-doc-${recId}`, 'application/json', false);
        return res.status(200).json({ success: true, dataUrl: docData });
      }
      const parsed = parseStoredDataUrlForDownload(docData, "doc_or_image");
      if (!parsed) return res.status(400).send("Document failed signature integrity check");
      let ext = "bin";
      if (parsed.mime.includes("pdf")) ext = "pdf";
      else if (parsed.mime.includes("png")) ext = "png";
      else if (parsed.mime.includes("webp")) ext = "webp";
      else if (parsed.mime.includes("jpeg")) ext = "jpg";
      applyNoIndexSecurityHeaders(res, `dealer-doc-${recId}.${ext}`, parsed.mime, String(req.query.download || '') === '1');
      return res.status(200).send(parsed.buffer);
    }

    else {
      return res.status(404).json({ error: `Action '${action}' not recognized` });
    }

  } catch (error) {
    console.error(`api/employees error [${action}]:`, error);
    return res.status(500).json(safeErrorPayload("Server error", error));
  }
});
