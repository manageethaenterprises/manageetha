const jwt = require("jsonwebtoken");
const { getSQL } = require("./db");
const { parsePaginationParams, buildPaginationMeta, buildSafeIlikePattern } = require("./pagination");
const { toSafeDateStr, toSafeInt } = require("./sqlSafety");

const SECURITY_ADMIN_EMAILS = ["info@inspenox.in", "inspenox@gmail.com"];

const JWT_SECRET = process.env.JWT_SECRET || "business-erp-jwt-secret-key-2026";

const PRIORITY_META = {
  critical: { code: "critical", rank: 1, label: "Critical", icon: "🚨", color: "#ef4444" },
  high:     { code: "high",     rank: 2, label: "High",     icon: "🟠", color: "#f59e0b" },
  medium:   { code: "medium",   rank: 3, label: "Medium",   icon: "🔵", color: "#3b82f6" },
  low:      { code: "low",      rank: 4, label: "Low",      icon: "⚪", color: "#64748b" }
};

const VALID_MODULES = new Set([
  "security",
  "superadmin",
  "sales",
  "inventory",
  "services",
  "hr",
  "attendance",
  "payroll",
  "accountant",
  "marketing",
  "general"
]);

const MODULE_DEFAULTS = {
  security:   { label: "Security",   icon: "🔐", route: "sa_login_logs" },
  superadmin: { label: "Superadmin", icon: "🛡️", route: "sa_dashboard" },
  sales:      { label: "Sales",      icon: "🛒", route: "sales_dc_payments" },
  inventory:  { label: "Inventory",  icon: "📦", route: "inv_inventory" },
  services:   { label: "Services",   icon: "🔧", route: "svc_warranty" },
  hr:         { label: "HR",         icon: "👥", route: "hr_employees" },
  attendance: { label: "Attendance", icon: "📅", route: "hr_attendance" },
  payroll:    { label: "Payroll",    icon: "💵", route: "hr_process_salary" },
  accountant: { label: "Accounting", icon: "📊", route: "acc_capital" },
  marketing:  { label: "Marketing",  icon: "📢", route: "mkt_email" },
  general:    { label: "General",    icon: "📋", route: "gen_notifications" }
};

const DEFAULT_PREFS = {
  min_web_push_priority: "high",
  min_toast_priority: "high",
  web_push_enabled: true,
  sound_enabled: true,
  default_sort: "priority",
  muted_modules: [],
  muted_priorities: []
};

let notifSchemaEnsured = false;

function normalizePriority(priority) {
  const raw = String(priority || "").trim().toLowerCase();
  if (raw === "urgent" || raw === "critical" || raw === "error" || raw === "danger") return "critical";
  if (raw === "high" || raw === "warning" || raw === "important") return "high";
  if (raw === "low" || raw === "info") return "low";
  return "medium";
}

function getPriorityRank(priority) {
  const p = normalizePriority(priority);
  return PRIORITY_META[p]?.rank || 3;
}

function normalizeModule(mod) {
  const raw = String(mod || "").trim().toLowerCase();
  if (VALID_MODULES.has(raw)) return raw;
  return "general";
}

function formatActorLabel(actor) {
  if (!actor || typeof actor !== "object") return "System";
  const un = String(actor.username || "").trim();
  const fn = String(actor.full_name || "").trim();
  if (fn && un && fn.toLowerCase() !== un.toLowerCase()) return `${fn} (${un})`.slice(0, 140);
  return (fn || un || (actor.id ? `User #${actor.id}` : "System")).slice(0, 140);
}

function getIstDateString(dateObj = new Date()) {
  try {
    return dateObj.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  } catch (_) {
    return dateObj.toISOString().split("T")[0];
  }
}

function safeJsonArray(raw) {
  if (Array.isArray(raw)) return raw.map((v) => String(v || "").trim().toLowerCase()).filter(Boolean);
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v || "").trim().toLowerCase()).filter(Boolean) : [];
  } catch (_) {
    return [];
  }
}

function parseUserPrefsRow(row) {
  if (!row) return { ...DEFAULT_PREFS };
  const minPush = String(row.min_web_push_priority || "high").toLowerCase();
  const minToast = String(row.min_toast_priority || "high").toLowerCase();
  const sortMode = String(row.default_sort || "priority").toLowerCase() === "latest" ? "latest" : "priority";
  return {
    min_web_push_priority: ["critical", "high", "medium", "low", "off"].includes(minPush) ? minPush : "high",
    min_toast_priority: ["critical", "high", "medium", "low", "off"].includes(minToast) ? minToast : "high",
    web_push_enabled: row.web_push_enabled !== false,
    sound_enabled: row.sound_enabled !== false,
    default_sort: sortMode,
    muted_modules: safeJsonArray(row.muted_modules_json),
    muted_priorities: safeJsonArray(row.muted_priorities_json)
  };
}

async function ensureNotificationsSchema(sql) {
  if (!sql || notifSchemaEnsured) return;
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        company_id INT REFERENCES companies(id) ON DELETE CASCADE,
        user_id INT REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(255),
        message TEXT,
        type VARCHAR(50),
        reference_type VARCHAR(50),
        reference_id INT,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS priority VARCHAR(20) DEFAULT 'medium'`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS priority_rank SMALLINT DEFAULT 3`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS module VARCHAR(50) DEFAULT 'general'`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS category VARCHAR(80)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS icon VARCHAR(20)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS action_url VARCHAR(255)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_route VARCHAR(80)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_subtab VARCHAR(80)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS company_name VARCHAR(160)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_id INT`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_name VARCHAR(150)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata_json TEXT`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedup_key VARCHAR(160)`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_dismissed BOOLEAN DEFAULT false`;
    await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMP`;

    await sql`
      CREATE TABLE IF NOT EXISTS user_notification_preferences (
        user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        min_web_push_priority VARCHAR(20) DEFAULT 'high',
        min_toast_priority VARCHAR(20) DEFAULT 'high',
        web_push_enabled BOOLEAN DEFAULT true,
        sound_enabled BOOLEAN DEFAULT true,
        default_sort VARCHAR(20) DEFAULT 'priority',
        muted_modules_json TEXT DEFAULT '[]',
        muted_priorities_json TEXT DEFAULT '[]',
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS web_push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INT REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT UNIQUE NOT NULL,
        p256dh TEXT,
        auth TEXT,
        user_agent VARCHAR(240),
        created_at TIMESTAMP DEFAULT NOW(),
        last_seen_at TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_dismissed, is_read, priority_rank, created_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_notifications_dedup ON notifications(user_id, dedup_key, created_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_notifications_comp_date ON notifications(company_id, created_at DESC)`;

    notifSchemaEnsured = true;
  } catch (_) {}
}

/**
 * Single atomic CTE emitter resolving recipients by explicit user_ids, employee_ids,
 * role names, menu permissions, and parent-company oversight, with per-user mute & dedup filtering.
 */
async function emitNotification(sql, opts = {}) {
  if (!sql) return { insertedCount: 0, recipients: [] };
  await ensureNotificationsSchema(sql);

  const priorityCode = normalizePriority(opts.priority);
  const priorityRank = getPriorityRank(priorityCode);
  const cleanModule = normalizeModule(opts.module);
  const modMeta = MODULE_DEFAULTS[cleanModule] || MODULE_DEFAULTS.general;

  const cleanTitle = String(opts.title || "Notification").trim().slice(0, 250);
  const cleanMessage = String(opts.message || cleanTitle).trim().slice(0, 2000);
  const cleanCategory = opts.category ? String(opts.category).trim().slice(0, 75) : null;
  const cleanType = String(opts.type || priorityCode).trim().slice(0, 48);
  const cleanIcon = String(opts.icon || modMeta.icon || PRIORITY_META[priorityCode].icon).trim().slice(0, 18);

  const cleanTargetRoute = opts.targetRoute ? String(opts.targetRoute).trim().slice(0, 75) : modMeta.route;
  const cleanSubtab = opts.targetSubtab ? String(opts.targetSubtab).trim().slice(0, 75) : null;
  const cleanActionUrl = opts.actionUrl
    ? String(opts.actionUrl).trim().slice(0, 240)
    : (cleanTargetRoute ? `#${cleanTargetRoute}` : "#gen_notifications");

  const compIdVal = opts.companyId && !isNaN(parseInt(opts.companyId, 10)) ? parseInt(opts.companyId, 10) : null;
  const extraCompIds = Array.isArray(opts.extraCompanyIds)
    ? opts.extraCompanyIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0)
    : [];
  const allCompIds = [...new Set([...(compIdVal ? [compIdVal] : []), ...extraCompIds])];
  const compNameVal = opts.companyName ? String(opts.companyName).trim().slice(0, 155) : null;

  const explicitUserIds = Array.isArray(opts.targetUserIds)
    ? [...new Set(opts.targetUserIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0))]
    : [];
  const explicitEmpIds = Array.isArray(opts.targetEmployeeIds)
    ? [...new Set(opts.targetEmployeeIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0))]
    : [];

  const rawRoles = Array.isArray(opts.roles) ? opts.roles : [];
  const roleSet = new Set(rawRoles.map((r) => String(r || "").trim().toLowerCase()).filter(Boolean));
  // Normalize HR aliases cleanly
  if (roleSet.has("hr") && !roleSet.has("hr_manager")) roleSet.add("hr_manager");
  if (roleSet.has("storeadmin") && !roleSet.has("admin")) roleSet.add("admin");

  const includeSupers = opts.includeSuperadmins !== undefined
    ? Boolean(opts.includeSuperadmins)
    : roleSet.has("superadmin");
  roleSet.delete("superadmin");
  const roleList = Array.from(roleSet);

  const securityOnlyFlag = Boolean(opts.securityOnly);
  const includeParentRoles = opts.includeParentCompanyRoles !== false;
  const shouldExcludeActor = opts.excludeActor !== false;
  const actorId = opts.actorUser?.id ? (parseInt(opts.actorUser.id, 10) || null) : null;
  const actorNameVal = opts.actorName ? String(opts.actorName).trim().slice(0, 145) : formatActorLabel(opts.actorUser);

  const routeMenuKey = opts.menuKey !== undefined ? (opts.menuKey || null) : (opts.matchMenuAccess !== false ? cleanTargetRoute : null);
  const routeMenuPat = routeMenuKey ? `%"${routeMenuKey}"%` : null;
  const hasAudienceFilter = roleList.length > 0 || Boolean(routeMenuKey);

  const dedupKeyVal = opts.dedupKey ? String(opts.dedupKey).trim().slice(0, 155) : null;
  const dedupHoursInt = Math.max(1, Math.min(720, parseInt(opts.dedupHours || 12, 10) || 12));

  const cleanRefType = opts.referenceType ? String(opts.referenceType).trim().slice(0, 48) : null;
  const refIdVal = opts.referenceId && !isNaN(parseInt(opts.referenceId, 10)) ? parseInt(opts.referenceId, 10) : null;
  const metaJson = opts.metadata ? JSON.stringify(opts.metadata).slice(0, 4000) : null;

  const moduleMutePat = `%"${cleanModule}"%`;
  const priorityMutePat = `%"${priorityCode}"%`;
  const allowedSecEmails = SECURITY_ADMIN_EMAILS.map((e) => String(e).toLowerCase());

  const inserted = await sql`
    WITH notif_company_scope AS (
      SELECT DISTINCT c.id
      FROM companies c
      WHERE ${allCompIds.length > 0} AND (
        c.id = ANY(${allCompIds}::int[])
        OR (${includeParentRoles} AND c.id IN (
          SELECT p_comp.parent_company_id
          FROM companies p_comp
          WHERE p_comp.id = ANY(${allCompIds}::int[]) AND p_comp.parent_company_id IS NOT NULL
        ))
      )
    ),
    notif_recipients AS (
      SELECT DISTINCT u.id AS uid
      FROM users u
      LEFT JOIN user_notification_preferences p ON p.user_id = u.id
      WHERE COALESCE(u.is_active, true) = true
        AND (NOT ${shouldExcludeActor} OR ${actorId === null} OR u.id != ${actorId})
        AND (${securityOnlyFlag} = true OR NOT (COALESCE(p.muted_modules_json, '[]') ILIKE ${moduleMutePat}))
        AND (${securityOnlyFlag} = true OR NOT (COALESCE(p.muted_priorities_json, '[]') ILIKE ${priorityMutePat}))
        AND (
          (${explicitUserIds.length > 0} AND u.id = ANY(${explicitUserIds}::int[]))
          OR (${explicitEmpIds.length > 0} AND u.employee_id = ANY(${explicitEmpIds}::int[]))
          OR (
            ${includeSupers} = true
            AND LOWER(COALESCE(u.role, '')) = 'superadmin'
            AND (${securityOnlyFlag} = false OR COALESCE(TRIM(u.email), '') = '' OR LOWER(TRIM(u.email)) = ANY(${allowedSecEmails}::text[]))
          )
          OR (
            ${hasAudienceFilter} = true
            AND LOWER(COALESCE(u.role, '')) != 'superadmin'
            AND (${allCompIds.length === 0} OR u.company_id IN (SELECT id FROM notif_company_scope))
            AND (
              (${roleList.length > 0} AND LOWER(COALESCE(u.role, '')) = ANY(${roleList}::text[]))
              OR (
                ${routeMenuKey !== null} AND (
                  (NULLIF(TRIM(COALESCE(u.custom_menus_json, '')), '') IS NOT NULL AND u.custom_menus_json ILIKE ${routeMenuPat})
                  OR (
                    NULLIF(TRIM(COALESCE(u.custom_menus_json, '')), '') IS NULL
                    AND EXISTS (
                      SELECT 1 FROM role_menu_mappings rmm
                      WHERE rmm.company_id = u.company_id
                        AND LOWER(rmm.role_name) = LOWER(u.role)
                        AND rmm.menu_key = ${routeMenuKey}
                    )
                  )
                )
              )
            )
          )
        )
    ),
    deduped_recipients AS (
      SELECT nr.uid
      FROM notif_recipients nr
      WHERE ${dedupKeyVal === null}
         OR NOT EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.user_id = nr.uid
             AND n.dedup_key = ${dedupKeyVal}
             AND n.created_at >= NOW() - (${dedupHoursInt}::int * INTERVAL '1 hour')
         )
    )
    INSERT INTO notifications (
      company_id, company_name, user_id, title, message, type,
      priority, priority_rank, module, category, icon,
      action_url, target_route, target_subtab,
      reference_type, reference_id, actor_id, actor_name,
      metadata_json, dedup_key, is_read, is_dismissed, created_at
    )
    SELECT
      ${compIdVal},
      COALESCE(${compNameVal}, (SELECT c2.name FROM companies c2 WHERE c2.id = ${compIdVal} LIMIT 1)),
      dr.uid,
      ${cleanTitle},
      ${cleanMessage},
      ${cleanType},
      ${priorityCode},
      ${priorityRank},
      ${cleanModule},
      ${cleanCategory},
      ${cleanIcon},
      ${cleanActionUrl},
      ${cleanTargetRoute},
      ${cleanSubtab},
      ${cleanRefType},
      ${refIdVal},
      ${actorId},
      ${actorNameVal},
      ${metaJson},
      ${dedupKeyVal},
      false,
      false,
      NOW()
    FROM deduped_recipients dr
    RETURNING id, user_id
  `;

  return {
    insertedCount: Array.isArray(inserted) ? inserted.length : 0,
    recipients: Array.isArray(inserted) ? inserted : []
  };
}

async function safeEmitNotification(sql, opts = {}) {
  try {
    return await emitNotification(sql, opts);
  } catch (_) {
    return { insertedCount: 0, recipients: [] };
  }
}

/**
 * Checks post-deduction stock for mutated product IDs and emits CRITICAL Out-of-Stock
 * or HIGH Low-Stock alerts (deduped once per product/tier/day).
 */
async function checkAndEmitStockAlerts(sql, { productIds = [], companyId = null, actorUser = null } = {}) {
  try {
    const cleanIds = [...new Set((productIds || []).map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0))];
    if (!sql || cleanIds.length === 0) return;

    const rows = await sql`
      SELECT p.id, p.company_id, p.name, p.sku, p.current_stock, COALESCE(p.min_stock, 5) AS min_stock,
             c.name AS company_name
      FROM products p
      LEFT JOIN companies c ON p.company_id = c.id
      WHERE p.id = ANY(${cleanIds}::int[])
        AND COALESCE(p.is_active, true) = true
        AND COALESCE(p.current_stock, 0) <= COALESCE(p.min_stock, 5)
    `;

    const todayStr = getIstDateString();
    for (const p of rows || []) {
      const stock = parseInt(p.current_stock || 0, 10);
      const minStock = parseInt(p.min_stock || 5, 10);
      const isOos = stock <= 0;
      await safeEmitNotification(sql, {
        companyId: p.company_id || companyId,
        companyName: p.company_name || null,
        roles: isOos ? ["storeadmin", "inventory", "sales"] : ["storeadmin", "inventory"],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser,
        priority: isOos ? "critical" : "high",
        module: "inventory",
        category: isOos ? "out_of_stock" : "low_stock",
        icon: isOos ? "🚨" : "📉",
        title: isOos
          ? `Out of Stock: ${p.name}${p.sku ? ` (${p.sku})` : ""}`
          : `Low Stock Alert: ${p.name}${p.sku ? ` (${p.sku})` : ""}`,
        message: isOos
          ? `${p.name} has reached 0 units at ${p.company_name || "branch"}. Immediate Purchase Order or stock transfer recommended.`
          : `${p.name} has only ${stock} unit${stock === 1 ? "" : "s"} remaining (Min threshold: ${minStock}).`,
        targetRoute: "inv_purchase_order",
        referenceType: "product",
        referenceId: p.id,
        dedupKey: `${isOos ? "oos" : "low"}_stock_${p.id}_${todayStr}`,
        dedupHours: 24,
        metadata: { sku: p.sku || null, current_stock: stock, min_stock: minStock }
      });
    }
  } catch (_) {}
}

/**
 * Lazy operational digest check (runs max once per 6h per user on initial dashboard session poll).
 * Emits high/medium operational alerts for overdue payables, overdue tasks, and pending leaves.
 */
async function runLazyOperationalDigest(sql, user) {
  if (!sql || !user?.id) return;
  const todayStr = getIstDateString();
  const digestBucket = `${todayStr}_${Math.floor(new Date().getHours() / 6)}`;
  const isSuper = user.role === "superadmin";
  const isManager = isSuper || ["storeadmin", "admin", "accountant", "inventory", "hr", "hr_manager", "sales"].includes(String(user.role || "").toLowerCase());

  try {
    // 1. Overdue personal tasks for any user
    const empId = user.employee_id ? parseInt(user.employee_id, 10) : null;
    const overdueTasks = await sql`
      SELECT id, title, priority, due_date, company_id
      FROM employee_tasks
      WHERE (user_id = ${user.id} OR (${empId !== null} AND employee_id = ${empId}))
        AND status IN ('pending', 'in_progress')
        AND due_date IS NOT NULL
        AND due_date::date < ${todayStr}::date
      ORDER BY due_date ASC
      LIMIT 5
    `.catch(() => []);

    if (overdueTasks.length > 0) {
      await safeEmitNotification(sql, {
        companyId: overdueTasks[0].company_id || user.company_id,
        targetUserIds: [user.id],
        includeSuperadmins: false,
        excludeActor: false,
        priority: "high",
        module: "general",
        category: "overdue_tasks_digest",
        icon: "⏰",
        title: `${overdueTasks.length} Overdue Work Task${overdueTasks.length === 1 ? "" : "s"}`,
        message: `Pending overdue task: "${overdueTasks[0].title}"${overdueTasks.length > 1 ? ` and ${overdueTasks.length - 1} more.` : ""}`,
        targetRoute: isSuper ? "sa_work_mgmt" : "gen_today_tasks",
        dedupKey: `digest_tasks_${user.id}_${digestBucket}`,
        dedupHours: 6
      });
    }

    if (!isManager) return;

    const compFilterId = isSuper ? null : (user.company_id ? parseInt(user.company_id, 10) : null);
    const [overduePayables, pendingLeaves] = await Promise.all([
      sql`
        SELECT COUNT(*)::int AS cnt, COALESCE(SUM(pending_amount), 0)::numeric AS total_due
        FROM purchases
        WHERE (${compFilterId === null} OR company_id = ${compFilterId})
          AND COALESCE(pending_amount, 0) > 1
          AND due_date IS NOT NULL
          AND due_date::date < ${todayStr}::date
      `.catch(() => []),
      sql`
        SELECT COUNT(*)::int AS cnt
        FROM leave_applications
        WHERE (${compFilterId === null} OR company_id = ${compFilterId})
          AND status = 'pending'
      `.catch(() => [])
    ]);

    const payCnt = overduePayables[0]?.cnt || 0;
    const payDue = parseFloat(overduePayables[0]?.total_due || 0);
    if (payCnt > 0 && (isSuper || ["storeadmin", "admin", "accountant", "inventory"].includes(String(user.role || "").toLowerCase()))) {
      await safeEmitNotification(sql, {
        companyId: compFilterId,
        targetUserIds: [user.id],
        includeSuperadmins: false,
        excludeActor: false,
        priority: "high",
        module: "inventory",
        category: "overdue_payables_digest",
        icon: "💳",
        title: `${payCnt} Overdue Supplier Payable${payCnt === 1 ? "" : "s"}`,
        message: `Total overdue supplier dues: ₹${payDue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Review in Supplier Payables.`,
        targetRoute: "inv_payables",
        dedupKey: `digest_payables_${user.id}_${digestBucket}`,
        dedupHours: 6
      });
    }

    const leaveCnt = pendingLeaves[0]?.cnt || 0;
    if (leaveCnt > 0 && (isSuper || ["storeadmin", "admin", "hr", "hr_manager"].includes(String(user.role || "").toLowerCase()))) {
      await safeEmitNotification(sql, {
        companyId: compFilterId,
        targetUserIds: [user.id],
        includeSuperadmins: false,
        excludeActor: false,
        priority: "medium",
        module: "hr",
        category: "pending_leaves_digest",
        icon: "🏖️",
        title: `${leaveCnt} Pending Leave Request${leaveCnt === 1 ? "" : "s"}`,
        message: `${leaveCnt} employee leave application${leaveCnt === 1 ? " is" : "s are"} awaiting manager review.`,
        targetRoute: "hr_leave_mgmt",
        dedupKey: `digest_leaves_${user.id}_${digestBucket}`,
        dedupHours: 6
      });
    }
  } catch (_) {}
}

function getNormalizedNotifAction(req) {
  let raw = req.query?.action || req.body?.action || "";
  raw = String(raw).trim().toLowerCase();
  if (raw.startsWith("notifications-")) {
    raw = raw.slice("notifications-".length);
  }
  if (!raw && req.url && req.url.includes("/notifications")) {
    return req.method === "GET" ? "list" : "mark-read";
  }
  return raw;
}

async function authenticateNotifUser(req, sql) {
  const authHeader = req.headers?.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.split(" ")[1];
  const decoded = jwt.verify(token, JWT_SECRET);
  const uRows = await sql`
    SELECT u.id, u.username, u.full_name, u.role, u.company_id, u.employee_id, u.email, u.is_active,
           c.name AS company_name
    FROM users u
    LEFT JOIN companies c ON u.company_id = c.id
    WHERE u.id = ${decoded.id} AND COALESCE(u.is_active, true) = true
    LIMIT 1
  `;
  return uRows.length > 0 ? uRows[0] : null;
}

async function handleNotifications(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  let user = null;
  try {
    user = await authenticateNotifUser(req, sql);
  } catch (_) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  if (!user) {
    return res.status(401).json({ error: "Authentication required" });
  }

  await ensureNotificationsSchema(sql);
  const action = getNormalizedNotifAction(req);

  try {
    // ═══════════════ 1. POLL (TOPBAR BELL + LIVE DESKTOP PUSH) ═══════════════
    if (action === "poll" || action === "summary") {
      if (String(req.query?.include_digest || "") === "1") {
        await runLazyOperationalDigest(sql, user);
      }

      const sinceId = Math.max(0, toSafeInt(req.query?.since_id, 0) || 0);
      const drawerLimit = Math.min(30, Math.max(5, toSafeInt(req.query?.limit, 20) || 20));
      const sortReq = String(req.query?.sort || "").trim().toLowerCase();

      const [countRows, prefRows, recentRows, newRows] = await Promise.all([
        sql`
          SELECT
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false)::int AS unread_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'critical')::int AS critical_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'high')::int AS high_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'medium')::int AS medium_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'low')::int AS low_count,
            COUNT(*)::int AS total_active,
            COALESCE(MAX(id), 0)::int AS max_id
          FROM notifications
          WHERE user_id = ${user.id}
            AND COALESCE(is_dismissed, false) = false
        `,
        sql`SELECT * FROM user_notification_preferences WHERE user_id = ${user.id} LIMIT 1`,
        sortReq === "latest"
          ? sql`
              SELECT id, company_id, company_name, title, message, type, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     reference_type, reference_id, actor_id, actor_name, is_read, created_at
              FROM notifications
              WHERE user_id = ${user.id} AND COALESCE(is_dismissed, false) = false
              ORDER BY created_at DESC, id DESC
              LIMIT ${drawerLimit}
            `
          : sql`
              SELECT id, company_id, company_name, title, message, type, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     reference_type, reference_id, actor_id, actor_name, is_read, created_at
              FROM notifications
              WHERE user_id = ${user.id} AND COALESCE(is_dismissed, false) = false
              ORDER BY is_read ASC, COALESCE(priority_rank, 3) ASC, created_at DESC, id DESC
              LIMIT ${drawerLimit}
            `,
        sinceId > 0
          ? sql`
              SELECT id, company_id, company_name, title, message, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     actor_name, created_at
              FROM notifications
              WHERE user_id = ${user.id}
                AND COALESCE(is_dismissed, false) = false
                AND COALESCE(is_read, false) = false
                AND id > ${sinceId}
              ORDER BY COALESCE(priority_rank, 3) ASC, id DESC
              LIMIT 25
            `
          : Promise.resolve([])
      ]);

      const counts = countRows[0] || {
        unread_count: 0,
        critical_count: 0,
        high_count: 0,
        medium_count: 0,
        low_count: 0,
        total_active: 0,
        max_id: 0
      };

      return res.status(200).json({
        success: true,
        summary: counts,
        preferences: parseUserPrefsRow(prefRows[0]),
        notifications: recentRows || [],
        new_items: newRows || []
      });
    }

    // ═══════════════ 2. PAGINATED NOTIFICATION CENTER LIST ═══════════════
    else if (action === "list") {
      const pg = parsePaginationParams(req, 10);
      const searchPat = buildSafeIlikePattern(req);

      const rawPriority = String(req.query?.priority || "all").trim().toLowerCase();
      const priorityFilter = ["critical", "high", "medium", "low"].includes(rawPriority) ? rawPriority : null;

      const rawModule = String(req.query?.module || "all").trim().toLowerCase();
      const moduleFilter = VALID_MODULES.has(rawModule) ? rawModule : null;

      const rawStatus = String(req.query?.status || "all").trim().toLowerCase();
      const onlyUnread = rawStatus === "unread";
      const onlyRead = rawStatus === "read";

      const sortMode = String(req.query?.sort || "priority").trim().toLowerCase() === "latest" ? "latest" : "priority";
      const fromDate = toSafeDateStr(req.query?.from_date);
      const toDate = toSafeDateStr(req.query?.to_date);

      const [sumRows, cntRows, rows] = await Promise.all([
        sql`
          SELECT
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false)::int AS unread_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'critical')::int AS critical_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'high')::int AS high_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'medium')::int AS medium_count,
            COUNT(*) FILTER (WHERE COALESCE(is_read, false) = false AND priority = 'low')::int AS low_count,
            COUNT(*)::int AS total_active
          FROM notifications
          WHERE user_id = ${user.id} AND COALESCE(is_dismissed, false) = false
        `,
        pg.isPaged
          ? sql`
              SELECT COUNT(*)::int AS total
              FROM notifications
              WHERE user_id = ${user.id}
                AND COALESCE(is_dismissed, false) = false
                AND (${priorityFilter === null} OR priority = ${priorityFilter})
                AND (${moduleFilter === null} OR module = ${moduleFilter})
                AND (NOT ${onlyUnread} OR COALESCE(is_read, false) = false)
                AND (NOT ${onlyRead} OR COALESCE(is_read, false) = true)
                AND (${fromDate === null} OR created_at::date >= ${fromDate}::date)
                AND (${toDate === null} OR created_at::date <= ${toDate}::date)
                AND (
                  ${searchPat === null}
                  OR COALESCE(title, '') ILIKE ${searchPat}
                  OR COALESCE(message, '') ILIKE ${searchPat}
                  OR COALESCE(module, '') ILIKE ${searchPat}
                  OR COALESCE(actor_name, '') ILIKE ${searchPat}
                  OR COALESCE(company_name, '') ILIKE ${searchPat}
                )
            `
          : Promise.resolve([{ total: 0 }]),
        sortMode === "latest"
          ? sql`
              SELECT id, company_id, company_name, title, message, type, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     reference_type, reference_id, actor_id, actor_name, metadata_json,
                     is_read, read_at, created_at
              FROM notifications
              WHERE user_id = ${user.id}
                AND COALESCE(is_dismissed, false) = false
                AND (${priorityFilter === null} OR priority = ${priorityFilter})
                AND (${moduleFilter === null} OR module = ${moduleFilter})
                AND (NOT ${onlyUnread} OR COALESCE(is_read, false) = false)
                AND (NOT ${onlyRead} OR COALESCE(is_read, false) = true)
                AND (${fromDate === null} OR created_at::date >= ${fromDate}::date)
                AND (${toDate === null} OR created_at::date <= ${toDate}::date)
                AND (
                  ${searchPat === null}
                  OR COALESCE(title, '') ILIKE ${searchPat}
                  OR COALESCE(message, '') ILIKE ${searchPat}
                  OR COALESCE(module, '') ILIKE ${searchPat}
                  OR COALESCE(actor_name, '') ILIKE ${searchPat}
                  OR COALESCE(company_name, '') ILIKE ${searchPat}
                )
              ORDER BY created_at DESC, id DESC
              LIMIT ${pg.isPaged ? pg.limit : 100} OFFSET ${pg.isPaged ? pg.offset : 0}
            `
          : sql`
              SELECT id, company_id, company_name, title, message, type, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     reference_type, reference_id, actor_id, actor_name, metadata_json,
                     is_read, read_at, created_at
              FROM notifications
              WHERE user_id = ${user.id}
                AND COALESCE(is_dismissed, false) = false
                AND (${priorityFilter === null} OR priority = ${priorityFilter})
                AND (${moduleFilter === null} OR module = ${moduleFilter})
                AND (NOT ${onlyUnread} OR COALESCE(is_read, false) = false)
                AND (NOT ${onlyRead} OR COALESCE(is_read, false) = true)
                AND (${fromDate === null} OR created_at::date >= ${fromDate}::date)
                AND (${toDate === null} OR created_at::date <= ${toDate}::date)
                AND (
                  ${searchPat === null}
                  OR COALESCE(title, '') ILIKE ${searchPat}
                  OR COALESCE(message, '') ILIKE ${searchPat}
                  OR COALESCE(module, '') ILIKE ${searchPat}
                  OR COALESCE(actor_name, '') ILIKE ${searchPat}
                  OR COALESCE(company_name, '') ILIKE ${searchPat}
                )
              ORDER BY COALESCE(is_read, false) ASC, COALESCE(priority_rank, 3) ASC, created_at DESC, id DESC
              LIMIT ${pg.isPaged ? pg.limit : 100} OFFSET ${pg.isPaged ? pg.offset : 0}
            `
      ]);

      const total = pg.isPaged ? (cntRows[0]?.total || 0) : rows.length;
      return res.status(200).json({
        success: true,
        summary: sumRows[0] || {},
        notifications: rows || [],
        pagination: pg.isPaged ? buildPaginationMeta(total, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ 3. MARK READ / MARK ALL READ / DISMISS / CLEAR ═══════════════
    else if (action === "mark-read") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      const rawIds = Array.isArray(req.body?.ids)
        ? req.body.ids
        : (req.body?.id ? [req.body.id] : (req.query?.id ? [req.query.id] : []));
      const cleanIds = rawIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0);
      if (cleanIds.length === 0) return res.status(400).json({ error: "Notification ID(s) required" });

      await sql`
        UPDATE notifications
        SET is_read = true, read_at = COALESCE(read_at, NOW())
        WHERE user_id = ${user.id} AND id = ANY(${cleanIds}::int[])
      `;
      return res.status(200).json({ success: true, marked_count: cleanIds.length });
    }

    else if (action === "mark-all-read") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      const rawPriority = String(req.body?.priority || "all").trim().toLowerCase();
      const prioFilter = ["critical", "high", "medium", "low"].includes(rawPriority) ? rawPriority : null;
      const rawModule = String(req.body?.module || "all").trim().toLowerCase();
      const modFilter = VALID_MODULES.has(rawModule) ? rawModule : null;

      await sql`
        UPDATE notifications
        SET is_read = true, read_at = COALESCE(read_at, NOW())
        WHERE user_id = ${user.id}
          AND COALESCE(is_dismissed, false) = false
          AND COALESCE(is_read, false) = false
          AND (${prioFilter === null} OR priority = ${prioFilter})
          AND (${modFilter === null} OR module = ${modFilter})
      `;
      return res.status(200).json({ success: true, message: "Notifications marked as read" });
    }

    else if (action === "dismiss") {
      if (req.method !== "POST" && req.method !== "DELETE") return res.status(405).json({ error: "Method not allowed" });
      const rawIds = Array.isArray(req.body?.ids)
        ? req.body.ids
        : (req.body?.id ? [req.body.id] : (req.query?.id ? [req.query.id] : []));
      const cleanIds = rawIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0);
      if (cleanIds.length === 0) return res.status(400).json({ error: "Notification ID(s) required" });

      await sql`
        UPDATE notifications
        SET is_dismissed = true, is_read = true, read_at = COALESCE(read_at, NOW())
        WHERE user_id = ${user.id} AND id = ANY(${cleanIds}::int[])
      `;
      return res.status(200).json({ success: true });
    }

    else if (action === "clear-read") {
      if (req.method !== "POST" && req.method !== "DELETE") return res.status(405).json({ error: "Method not allowed" });
      await sql`
        UPDATE notifications
        SET is_dismissed = true
        WHERE user_id = ${user.id}
          AND COALESCE(is_read, false) = true
          AND COALESCE(is_dismissed, false) = false
      `;
      return res.status(200).json({ success: true, message: "Cleared read notifications" });
    }

    // ═══════════════ 4. USER NOTIFICATION PREFERENCES ═══════════════
    else if (action === "get-preferences") {
      const rows = await sql`SELECT * FROM user_notification_preferences WHERE user_id = ${user.id} LIMIT 1`;
      return res.status(200).json({
        success: true,
        preferences: parseUserPrefsRow(rows[0]),
        modules: Object.entries(MODULE_DEFAULTS).map(([k, v]) => ({ key: k, label: v.label, icon: v.icon })),
        priorities: Object.values(PRIORITY_META)
      });
    }

    else if (action === "save-preferences") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      const roleLower = String(user.role || "").toLowerCase();
      const b = req.body || {};
      const soundEnabled = b.sound_enabled !== false;

      if (roleLower !== "superadmin") {
        // Non-superadmin users may toggle bell sound only; full Web & Priority Preferences remain Superadmin-only
        await sql`
          INSERT INTO user_notification_preferences (user_id, sound_enabled, updated_at)
          VALUES (${user.id}, ${soundEnabled}, NOW())
          ON CONFLICT (user_id) DO UPDATE SET
            sound_enabled = EXCLUDED.sound_enabled,
            updated_at = NOW()
        `;
        const curRows = await sql`SELECT * FROM user_notification_preferences WHERE user_id = ${user.id} LIMIT 1`;
        return res.status(200).json({
          success: true,
          message: "Alert sound preference updated",
          preferences: parseUserPrefsRow(curRows[0] || { sound_enabled: soundEnabled })
        });
      }

      const minPush = ["critical", "high", "medium", "low", "off"].includes(String(b.min_web_push_priority || "").toLowerCase())
        ? String(b.min_web_push_priority).toLowerCase()
        : "high";
      const minToast = ["critical", "high", "medium", "low", "off"].includes(String(b.min_toast_priority || "").toLowerCase())
        ? String(b.min_toast_priority).toLowerCase()
        : "high";
      const webPushEnabled = b.web_push_enabled !== false;
      const defaultSort = String(b.default_sort || "").toLowerCase() === "latest" ? "latest" : "priority";
      const mutedModules = safeJsonArray(b.muted_modules).filter((m) => VALID_MODULES.has(m));
      const mutedPriorities = safeJsonArray(b.muted_priorities).filter((p) => ["low", "medium", "high"].includes(p)); // critical cannot be permanently silenced

      await sql`
        INSERT INTO user_notification_preferences (
          user_id, min_web_push_priority, min_toast_priority, web_push_enabled,
          sound_enabled, default_sort, muted_modules_json, muted_priorities_json, updated_at
        ) VALUES (
          ${user.id}, ${minPush}, ${minToast}, ${webPushEnabled},
          ${soundEnabled}, ${defaultSort}, ${JSON.stringify(mutedModules)}, ${JSON.stringify(mutedPriorities)}, NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
          min_web_push_priority = EXCLUDED.min_web_push_priority,
          min_toast_priority = EXCLUDED.min_toast_priority,
          web_push_enabled = EXCLUDED.web_push_enabled,
          sound_enabled = EXCLUDED.sound_enabled,
          default_sort = EXCLUDED.default_sort,
          muted_modules_json = EXCLUDED.muted_modules_json,
          muted_priorities_json = EXCLUDED.muted_priorities_json,
          updated_at = NOW()
      `;

      return res.status(200).json({
        success: true,
        message: "Notification preferences saved",
        preferences: {
          min_web_push_priority: minPush,
          min_toast_priority: minToast,
          web_push_enabled: webPushEnabled,
          sound_enabled: soundEnabled,
          default_sort: defaultSort,
          muted_modules: mutedModules,
          muted_priorities: mutedPriorities
        }
      });
    }

    // ═══════════════ 5. WEB PUSH CLIENT REGISTRATION ═══════════════
    else if (action === "push-subscribe") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      const endpoint = String(req.body?.endpoint || "").trim().slice(0, 1000);
      if (!endpoint) return res.status(400).json({ error: "Subscription endpoint required" });
      const p256dh = req.body?.keys?.p256dh ? String(req.body.keys.p256dh).slice(0, 500) : null;
      const authKey = req.body?.keys?.auth ? String(req.body.keys.auth).slice(0, 250) : null;
      const ua = String(req.headers?.["user-agent"] || "").slice(0, 230);

      await sql`
        INSERT INTO web_push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, last_seen_at)
        VALUES (${user.id}, ${endpoint}, ${p256dh}, ${authKey}, ${ua}, NOW())
        ON CONFLICT (endpoint) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          p256dh = COALESCE(EXCLUDED.p256dh, web_push_subscriptions.p256dh),
          auth = COALESCE(EXCLUDED.auth, web_push_subscriptions.auth),
          user_agent = EXCLUDED.user_agent,
          last_seen_at = NOW()
      `;
      return res.status(200).json({ success: true });
    }

    // ═══════════════ 6. BROADCAST / TEST WEB NOTIFICATION ═══════════════
    else if (action === "send-test") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      const testPrio = normalizePriority(req.body?.priority || "high");
      const out = await emitNotification(sql, {
        companyId: user.company_id,
        companyName: user.company_name || "Business ERP",
        targetUserIds: [user.id],
        includeSuperadmins: false,
        excludeActor: false,
        actorUser: user,
        priority: testPrio,
        module: "general",
        category: "test_notification",
        icon: "🔔",
        title: `Test ${PRIORITY_META[testPrio].label} Web Notification`,
        message: "Live browser desktop notifications, bell drawer alerts, and sound cues are working properly.",
        targetRoute: "gen_notifications"
      });
      return res.status(200).json({ success: true, inserted_count: out.insertedCount, message: "Test notification sent" });
    }

    else if (action === "broadcast") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      const roleLower = String(user.role || "").toLowerCase();
      if (roleLower !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can send broadcast announcements" });
      }

      const b = req.body || {};
      const title = String(b.title || "").trim();
      const message = String(b.message || "").trim();
      if (!title || !message) {
        return res.status(400).json({ error: "Announcement title and message are required" });
      }

      const priority = normalizePriority(b.priority || "high");
      const mod = normalizeModule(b.module || "superadmin");
      const targetRoute = b.target_route ? String(b.target_route).trim() : (MODULE_DEFAULTS[mod]?.route || "gen_notifications");

      let targetCompanyId = null;
      if (roleLower === "superadmin") {
        targetCompanyId = (b.company_id && b.company_id !== "all") ? toSafeInt(b.company_id) : null;
      } else {
        targetCompanyId = user.company_id ? parseInt(user.company_id, 10) : null;
      }

      const ALL_STD_ROLES = ["storeadmin", "admin", "sales", "inventory", "hr", "hr_manager", "accountant", "service", "marketing", "staff", "employee"];
      let targetRoles = ALL_STD_ROLES;
      if (Array.isArray(b.target_roles) && b.target_roles.length > 0 && !b.target_roles.includes("all")) {
        targetRoles = b.target_roles.map((r) => String(r || "").trim().toLowerCase()).filter(Boolean);
      } else if (b.target_role && b.target_role !== "all") {
        targetRoles = [String(b.target_role).trim().toLowerCase()];
      }

      const includeSupers = roleLower === "superadmin"
        ? (b.include_superadmins !== false || targetRoles.includes("superadmin"))
        : false;

      const out = await emitNotification(sql, {
        companyId: targetCompanyId,
        roles: targetRoles,
        includeSuperadmins: includeSupers,
        includeParentCompanyRoles: false,
        excludeActor: false,
        matchMenuAccess: false,
        actorUser: user,
        priority,
        module: mod,
        category: "broadcast_announcement",
        icon: PRIORITY_META[priority].icon,
        title,
        message,
        targetRoute
      });

      return res.status(200).json({
        success: true,
        recipient_count: out.insertedCount,
        message: `Announcement dispatched to ${out.insertedCount} user${out.insertedCount === 1 ? "" : "s"}`
      });
    }

    return res.status(400).json({ error: `Unknown notification action: ${action || "none"}` });
  } catch (err) {
    console.error("Notification API error:", err);
    return res.status(500).json({ error: "Notification operation failed", details: err.message });
  }
}

module.exports = {
  PRIORITY_META,
  VALID_MODULES,
  MODULE_DEFAULTS,
  DEFAULT_PREFS,
  normalizePriority,
  getPriorityRank,
  normalizeModule,
  getIstDateString,
  ensureNotificationsSchema,
  emitNotification,
  safeEmitNotification,
  checkAndEmitStockAlerts,
  runLazyOperationalDigest,
  handleNotifications,
  _resetSchemaFlag: () => { notifSchemaEnsured = false; }
};
