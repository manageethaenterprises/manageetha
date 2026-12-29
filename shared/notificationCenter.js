const { getSQL } = require("./db");
const { verifySessionToken } = require("./authSession");
const { parsePaginationParams, buildPaginationMeta, buildSafeIlikePattern } = require("./pagination");
const { toSafeDateStr, toSafeInt } = require("./sqlSafety");

const SECURITY_ADMIN_EMAILS = ["info@inspenox.in", "inspenox@gmail.com"];
const SUPERADMIN_ONLY_CATEGORIES = new Set(["sales_document_modified"]);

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
  muted_priorities: [],
  email_enabled: false,
  min_email_priority: "critical",
  email_smtp_id: null,
  email_to_user_account: true,
  email_cc_addresses: ""
};

const EMAIL_ADDR_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function getSettingsMailHelpers() {
  return require("./settingsHandler");
}

function getSecurityConfigHelper() {
  return require("./securityMonitor");
}

function parseEmailList(raw) {
  const parts = Array.isArray(raw)
    ? raw
    : String(raw || "").split(/[,;\s\n\r]+/);
  const seen = new Set();
  const out = [];
  for (const p of parts) {
    const em = String(p || "").trim();
    const emLower = em.toLowerCase();
    if (em && em.length <= 240 && EMAIL_ADDR_RE.test(em) && !seen.has(emLower)) {
      seen.add(emLower);
      out.push(em);
      if (out.length >= 100) break;
    }
  }
  return out;
}

function formatIstEmailTimestamp(dateObj = new Date()) {
  try {
    return dateObj.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  } catch (_) {
    return dateObj.toISOString();
  }
}

function renderNotificationEmailHtml({
  title,
  message,
  priorityCode,
  moduleCode,
  companyName,
  actorName,
  kindLabel = "System Notification"
}) {
  const { escapeEmailHtml } = getSettingsMailHelpers();
  const prioMeta = PRIORITY_META[priorityCode] || PRIORITY_META.medium;
  const modLabel = MODULE_DEFAULTS[moduleCode]?.label || "General";
  const compLabel = String(companyName || "Business ERP Suite").trim() || "Business ERP Suite";
  const whenIst = formatIstEmailTimestamp();
  const safeMsgHtml = escapeEmailHtml(message || "").replace(/\r?\n/g, "<br>");

  return `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#f8fafc;padding:20px;margin:0;color:#1e293b;">
      <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.06);">
        <div style="background:linear-gradient(135deg,#1e293b,#312e81);color:#ffffff;padding:20px 24px;">
          <div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;opacity:0.85;">${escapeEmailHtml(compLabel)} &bull; ${escapeEmailHtml(kindLabel)}</div>
          <h2 style="margin:8px 0 0;font-size:19px;line-height:1.35;">${escapeEmailHtml(prioMeta.icon + " " + title)}</h2>
        </div>
        <div style="padding:22px 24px;">
          <div style="margin-bottom:14px;">
            <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;color:#ffffff;background:${prioMeta.color};margin-right:6px;">${escapeEmailHtml(prioMeta.label)} Priority</span>
            <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;color:#334155;background:#f1f5f9;border:1px solid #cbd5e1;">${escapeEmailHtml(modLabel)}</span>
          </div>
          <div style="background:#f8fafc;border-left:4px solid ${prioMeta.color};border-radius:6px;padding:14px 16px;font-size:13.5px;line-height:1.6;color:#0f172a;margin-bottom:18px;">
            ${safeMsgHtml}
          </div>
          <div style="font-size:12px;color:#475569;line-height:1.65;border-top:1px solid #e2e8f0;padding-top:12px;">
            <div><strong>Sent / Triggered By:</strong> ${escapeEmailHtml(actorName || "System")}</div>
            <div><strong>Time (IST):</strong> ${escapeEmailHtml(whenIst)}</div>
          </div>
        </div>
        <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:12px 18px;text-align:center;font-size:11px;color:#64748b;">
          Powered by <a href="https://inspenox.in/products/business-suite" target="_blank" rel="noopener noreferrer" style="color:#2563eb;font-weight:700;text-decoration:none;">Inspenox Business Suite</a>
        </div>
      </div>
    </body>
    </html>
  `;
}

async function dispatchNotificationEmailBatch(sql, {
  recipients,
  companyId = null,
  userId = null,
  smtpId = null,
  companyName = null,
  title,
  message,
  priorityCode = "high",
  moduleCode = "general",
  actorName = "System",
  customSubject = null,
  kindLabel = "System Notification"
}) {
  const emailList = parseEmailList(recipients);
  if (emailList.length === 0) {
    return { sent: false, skipped: true, reason: "no_recipients", count: 0 };
  }

  const { sendErpMailWithFallback } = getSettingsMailHelpers();
  const prioMeta = PRIORITY_META[priorityCode] || PRIORITY_META.high;
  const compLabel = String(companyName || "Business ERP").trim() || "Business ERP";
  const subject = String(customSubject || "").trim()
    || `${prioMeta.icon} [${prioMeta.label}] ${String(title || "ERP Notification").trim()}`;
  const html = renderNotificationEmailHtml({
    title,
    message,
    priorityCode,
    moduleCode,
    companyName: compLabel,
    actorName,
    kindLabel
  });
  const text = `${title}\nPriority: ${prioMeta.label} | Module: ${MODULE_DEFAULTS[moduleCode]?.label || moduleCode}\n\n${message}\n\nSent By: ${actorName}\nTime (IST): ${formatIstEmailTimestamp()}`;

  const mailRes = await sendErpMailWithFallback(sql, {
    companyId: companyId || null,
    userId: userId || null,
    smtpId: smtpId || null,
    fromLabel: `${compLabel} Notifications`,
    to: emailList[0],
    bcc: emailList.slice(1),
    subject: subject.slice(0, 220),
    html,
    text,
    logSubject: `${kindLabel}: ${String(title || "").slice(0, 180)}`,
    logBodyText: String(message || "").slice(0, 1800),
    fallbackWarnPrefix: "Notification SMTP send failed, falling back to inspenox@gmail.com:"
  });

  return {
    sent: true,
    count: emailList.length,
    recipients: emailList,
    mailer: mailRes.mailer,
    from_email: mailRes.from_email,
    smtp_id: mailRes.smtp_id,
    profile_name: mailRes.profile_name || null
  };
}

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
  const minEmail = String(row.min_email_priority || "critical").toLowerCase();
  const sortMode = String(row.default_sort || "priority").toLowerCase() === "latest" ? "latest" : "priority";
  const smtpIdParsed = row.email_smtp_id ? parseInt(row.email_smtp_id, 10) : null;
  return {
    min_web_push_priority: ["critical", "high", "medium", "low", "off"].includes(minPush) ? minPush : "high",
    min_toast_priority: ["critical", "high", "medium", "low", "off"].includes(minToast) ? minToast : "high",
    web_push_enabled: row.web_push_enabled !== false,
    sound_enabled: row.sound_enabled !== false,
    default_sort: sortMode,
    muted_modules: safeJsonArray(row.muted_modules_json),
    muted_priorities: safeJsonArray(row.muted_priorities_json),
    email_enabled: row.email_enabled === true,
    min_email_priority: ["critical", "high", "medium", "low", "off"].includes(minEmail) ? minEmail : "critical",
    email_smtp_id: smtpIdParsed && !isNaN(smtpIdParsed) && smtpIdParsed > 0 ? smtpIdParsed : null,
    email_to_user_account: row.email_to_user_account !== false,
    email_cc_addresses: String(row.email_cc_addresses || "").trim()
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
        email_enabled BOOLEAN DEFAULT false,
        min_email_priority VARCHAR(20) DEFAULT 'critical',
        email_smtp_id INT,
        email_to_user_account BOOLEAN DEFAULT true,
        email_cc_addresses TEXT,
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `;
    await sql`ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS email_enabled BOOLEAN DEFAULT false`;
    await sql`ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS min_email_priority VARCHAR(20) DEFAULT 'critical'`;
    await sql`ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS email_smtp_id INT`;
    await sql`ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS email_to_user_account BOOLEAN DEFAULT true`;
    await sql`ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS email_cc_addresses TEXT`;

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

    // Ensure invoice / sales document edit notifications are never left visible on non-superadmin employee accounts
    await sql`
      DELETE FROM notifications n
      USING users u
      WHERE n.user_id = u.id
        AND n.category = 'sales_document_modified'
        AND LOWER(COALESCE(u.role, '')) != 'superadmin'
    `.catch(() => {});

    notifSchemaEnsured = true;
  } catch (_) {}
}

async function forwardNotificationEmailIfEnabled(sql, {
  recipientIds = [],
  companyId = null,
  companyName = null,
  actorId = null,
  actorName = "System",
  title,
  message,
  priorityCode = "high",
  priorityRank = 2,
  moduleCode = "general"
}) {
  try {
    const cleanRecipIds = (recipientIds || []).map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0);
    const moduleMutePat = `%"${moduleCode}"%`;
    const priorityMutePat = `%"${priorityCode}"%`;
    const emailRuleRows = await sql`
      WITH active_email_rule AS (
        SELECT p.min_email_priority, p.email_smtp_id, p.email_to_user_account, p.email_cc_addresses
        FROM user_notification_preferences p
        JOIN users u ON u.id = p.user_id
        WHERE COALESCE(u.is_active, true) = true
          AND LOWER(COALESCE(u.role, '')) = 'superadmin'
          AND COALESCE(p.email_enabled, false) = true
          AND COALESCE(p.min_email_priority, 'off') != 'off'
          AND NOT (COALESCE(p.muted_modules_json, '[]') ILIKE ${moduleMutePat})
          AND NOT (COALESCE(p.muted_priorities_json, '[]') ILIKE ${priorityMutePat})
        ORDER BY p.updated_at DESC NULLS LAST, u.id ASC
        LIMIT 1
      )
      SELECT r.min_email_priority, r.email_smtp_id, r.email_to_user_account, r.email_cc_addresses,
             ARRAY(
               SELECT DISTINCT TRIM(u2.email)
               FROM users u2
               WHERE ${cleanRecipIds.length > 0}
                 AND u2.id = ANY(${cleanRecipIds}::int[])
                 AND COALESCE(u2.is_active, true) = true
                 AND NULLIF(TRIM(COALESCE(u2.email, '')), '') IS NOT NULL
             ) AS user_emails
      FROM active_email_rule r
    `.catch(() => []);

    if (!Array.isArray(emailRuleRows) || emailRuleRows.length === 0) return;
    const rule = emailRuleRows[0];
    if (priorityRank > getPriorityRank(rule.min_email_priority || "off")) return;

    // Hourly cap on automatic background notification emails to prevent exhausting Gmail SMTP quotas
    const recentAutoRows = await sql`
      SELECT COUNT(*)::int AS cnt
      FROM email_logs
      WHERE status = 'sent'
        AND subject LIKE 'System Notification:%'
        AND created_at >= NOW() - INTERVAL '1 hour'
    `.catch(() => []);
    if ((recentAutoRows[0]?.cnt || 0) >= 25) return;

    const targets = [
      ...(rule.email_to_user_account !== false && Array.isArray(rule.user_emails) ? rule.user_emails : []),
      ...parseEmailList(rule.email_cc_addresses || "")
    ];
    if (targets.length === 0) return;

    await dispatchNotificationEmailBatch(sql, {
      recipients: targets,
      companyId: companyId || null,
      userId: actorId || null,
      smtpId: rule.email_smtp_id ? parseInt(rule.email_smtp_id, 10) : null,
      companyName: companyName || "Business ERP",
      title,
      message,
      priorityCode,
      moduleCode,
      actorName,
      kindLabel: "System Notification"
    });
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

  const isSuperadminOnly = Boolean(opts.superadminOnly) || SUPERADMIN_ONLY_CATEGORIES.has(cleanCategory || "");

  const explicitUserIds = (!isSuperadminOnly && Array.isArray(opts.targetUserIds))
    ? [...new Set(opts.targetUserIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0))]
    : [];
  const explicitEmpIds = (!isSuperadminOnly && Array.isArray(opts.targetEmployeeIds))
    ? [...new Set(opts.targetEmployeeIds.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x) && x > 0))]
    : [];

  const rawRoles = (!isSuperadminOnly && Array.isArray(opts.roles)) ? opts.roles : [];
  const roleSet = new Set(rawRoles.map((r) => String(r || "").trim().toLowerCase()).filter(Boolean));
  // Normalize HR aliases cleanly
  if (roleSet.has("hr") && !roleSet.has("hr_manager")) roleSet.add("hr_manager");
  if (roleSet.has("storeadmin") && !roleSet.has("admin")) roleSet.add("admin");

  const includeSupers = isSuperadminOnly
    ? true
    : (opts.includeSuperadmins !== undefined ? Boolean(opts.includeSuperadmins) : roleSet.has("superadmin"));
  roleSet.delete("superadmin");
  const roleList = isSuperadminOnly ? [] : Array.from(roleSet);

  const securityOnlyFlag = Boolean(opts.securityOnly);
  const includeParentRoles = opts.includeParentCompanyRoles !== false;
  const shouldExcludeActor = opts.excludeActor !== false;
  const actorId = opts.actorUser?.id ? (parseInt(opts.actorUser.id, 10) || null) : null;
  const actorNameVal = opts.actorName ? String(opts.actorName).trim().slice(0, 145) : formatActorLabel(opts.actorUser);

  const routeMenuKey = isSuperadminOnly
    ? null
    : (opts.menuKey !== undefined ? (opts.menuKey || null) : (opts.matchMenuAccess !== false ? cleanTargetRoute : null));
  const routeMenuPat = routeMenuKey ? `%"${routeMenuKey}"%` : null;
  const hasAudienceFilter = !isSuperadminOnly && (roleList.length > 0 || Boolean(routeMenuKey));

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

  const recipients = Array.isArray(inserted) ? inserted : [];

  // Optional automatic Email forwarding via configured Settings/SMTP preferences
  if (
    !opts.skipEmail &&
    !opts.suppressEmailForward &&
    cleanCategory !== "broadcast_announcement" &&
    cleanCategory !== "sales_document_modified" &&
    cleanCategory !== "test_notification" &&
    cleanCategory !== "security_otp_sent" &&
    cleanCategory !== "password_reset_otp" &&
    !String(cleanCategory || "").endsWith("_digest")
  ) {
    await forwardNotificationEmailIfEnabled(sql, {
      recipientIds: recipients.map((r) => r.user_id),
      companyId: compIdVal,
      companyName: compNameVal || "Business ERP",
      actorId,
      actorName: actorNameVal,
      title: cleanTitle,
      message: cleanMessage,
      priorityCode,
      priorityRank,
      moduleCode: cleanModule
    });
  }

  return {
    insertedCount: recipients.length,
    recipients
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
 * or HIGH Low-Stock alerts (deduped once per product/tier/day). Batches multi-item emails into 1 digest.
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
    const isMulti = (rows || []).length > 1;
    const allNotifRecipientIds = new Set();
    const alertedRows = [];

    for (const p of rows || []) {
      const stock = parseInt(p.current_stock || 0, 10);
      const minStock = parseInt(p.min_stock || 5, 10);
      const isOos = stock <= 0;
      const emitRes = await safeEmitNotification(sql, {
        companyId: p.company_id || companyId,
        companyName: p.company_name || null,
        roles: isOos ? ["storeadmin", "inventory", "sales"] : ["storeadmin", "inventory"],
        includeSuperadmins: true,
        excludeActor: false,
        skipEmail: isMulti,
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
      if ((emitRes?.insertedCount || 0) > 0) alertedRows.push(p);
      for (const rec of emitRes?.recipients || []) {
        if (rec?.user_id) allNotifRecipientIds.add(rec.user_id);
      }
    }

    if (isMulti && allNotifRecipientIds.size > 0 && alertedRows.length > 0) {
      const oosItems = alertedRows.filter((r) => parseInt(r.current_stock || 0, 10) <= 0);
      const lowItems = alertedRows.filter((r) => parseInt(r.current_stock || 0, 10) > 0);
      const batchPrio = oosItems.length > 0 ? "critical" : "high";
      const summaryLines = alertedRows.slice(0, 15).map((r) =>
        `• ${r.name}${r.sku ? ` (${r.sku})` : ""}: ${parseInt(r.current_stock || 0, 10)} left (Min ${parseInt(r.min_stock || 5, 10)})`
      );
      if (alertedRows.length > 15) summaryLines.push(`...and ${alertedRows.length - 15} more item(s).`);

      await forwardNotificationEmailIfEnabled(sql, {
        recipientIds: [...allNotifRecipientIds],
        companyId: alertedRows[0]?.company_id || companyId,
        companyName: alertedRows[0]?.company_name || "Business ERP",
        actorId: actorUser?.id || null,
        actorName: formatActorLabel(actorUser),
        priorityCode: batchPrio,
        priorityRank: getPriorityRank(batchPrio),
        moduleCode: "inventory",
        title: `Stock Alert Summary: ${oosItems.length} Out of Stock, ${lowItems.length} Low Stock`,
        message: `${alertedRows.length} inventory item(s) require restock:\n\n${summaryLines.join("\n")}`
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
  const decoded = await verifySessionToken(req, sql);
  if (!decoded || !decoded.id) return null;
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
  const isSuperViewer = String(user.role || "").trim().toLowerCase() === "superadmin";

  try {
    // ═══════════════ 1. POLL (TOPBAR BELL + LIVE DESKTOP PUSH) ═══════════════
    if (action === "poll" || action === "summary") {
      if (String(req.query?.include_digest || "") === "1") {
        await runLazyOperationalDigest(sql, user);
      }

      const sinceId = Math.max(0, toSafeInt(req.query?.since_id, 0) || 0);
      const drawerLimit = Math.min(30, Math.max(5, toSafeInt(req.query?.limit, 20) || 20));
      const sortReq = String(req.query?.sort || "").trim().toLowerCase();
      const includeHeartbeat = String(req.query?.heartbeat || "") === "1";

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
            AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
        `,
        sql`SELECT * FROM user_notification_preferences WHERE user_id = ${user.id} LIMIT 1`,
        sortReq === "latest"
          ? sql`
              SELECT id, company_id, company_name, title, message, type, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     reference_type, reference_id, actor_id, actor_name, is_read, created_at
              FROM notifications
              WHERE user_id = ${user.id}
                AND COALESCE(is_dismissed, false) = false
                AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
              ORDER BY created_at DESC, id DESC
              LIMIT ${drawerLimit}
            `
          : sql`
              SELECT id, company_id, company_name, title, message, type, priority, priority_rank,
                     module, category, icon, action_url, target_route, target_subtab,
                     reference_type, reference_id, actor_id, actor_name, is_read, created_at
              FROM notifications
              WHERE user_id = ${user.id}
                AND COALESCE(is_dismissed, false) = false
                AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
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
                AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
              ORDER BY COALESCE(priority_rank, 3) ASC, id DESC
              LIMIT 25
            `
          : Promise.resolve([]),
        includeHeartbeat
          ? sql`
              UPDATE users
              SET last_login_at = NOW()
              WHERE id = ${user.id}
                AND (last_login_at IS NULL OR last_login_at < NOW() - INTERVAL '90 seconds')
            `.catch(() => [])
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
      const pg = parsePaginationParams(req, 10, 500);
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
          WHERE user_id = ${user.id}
            AND COALESCE(is_dismissed, false) = false
            AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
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
                AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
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
                AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
              ORDER BY created_at DESC, id DESC
              LIMIT ${pg.isPaged ? pg.limit : 2000} OFFSET ${pg.isPaged ? pg.offset : 0}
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
                AND (${isSuperViewer} = true OR COALESCE(category, '') != 'sales_document_modified')
              ORDER BY COALESCE(is_read, false) ASC, COALESCE(priority_rank, 3) ASC, created_at DESC, id DESC
              LIMIT ${pg.isPaged ? pg.limit : 2000} OFFSET ${pg.isPaged ? pg.offset : 0}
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

    // ═══════════════ 4. USER NOTIFICATION PREFERENCES & SMTP LIST ═══════════════
    else if (action === "smtp-profiles") {
      if (String(user.role || "").toLowerCase() !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can view SMTP server profiles" });
      }
      const profiles = await sql`
        SELECT s.id, s.company_id, s.user_id, s.profile_name, s.smtp_host, s.smtp_port,
               s.smtp_secure, s.smtp_user, s.from_email, s.from_name, s.is_default, s.created_at,
               c.name AS company_name, u.username AS user_name
        FROM smtp_settings s
        LEFT JOIN companies c ON s.company_id = c.id
        LEFT JOIN users u ON s.user_id = u.id
        WHERE NULLIF(TRIM(COALESCE(s.smtp_host, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(s.from_email, '')), '') IS NOT NULL
        ORDER BY s.is_default DESC, s.company_id ASC NULLS LAST, s.id ASC
      `.catch(() => []);
      const { getInspenoxGmailConfig } = getSecurityConfigHelper();
      const fallbackCfg = await getInspenoxGmailConfig(sql).catch(() => null);
      return res.status(200).json({
        success: true,
        profiles: profiles || [],
        fallback_available: Boolean(fallbackCfg && fallbackCfg.pass)
      });
    }

    else if (action === "get-preferences") {
      const isSuper = String(user.role || "").toLowerCase() === "superadmin";
      const rows = await sql`SELECT * FROM user_notification_preferences WHERE user_id = ${user.id} LIMIT 1`;
      let smtpProfiles = [];
      let fallbackAvailable = false;
      if (isSuper) {
        smtpProfiles = await sql`
          SELECT s.id, s.company_id, s.user_id, s.profile_name, s.smtp_host, s.smtp_port,
                 s.smtp_secure, s.from_email, s.from_name, s.is_default,
                 c.name AS company_name
          FROM smtp_settings s
          LEFT JOIN companies c ON s.company_id = c.id
          WHERE NULLIF(TRIM(COALESCE(s.smtp_host, '')), '') IS NOT NULL
            AND NULLIF(TRIM(COALESCE(s.from_email, '')), '') IS NOT NULL
          ORDER BY s.is_default DESC, s.company_id ASC NULLS LAST, s.id ASC
        `.catch(() => []);
        const { getInspenoxGmailConfig } = getSecurityConfigHelper();
        const fallbackCfg = await getInspenoxGmailConfig(sql).catch(() => null);
        fallbackAvailable = Boolean(fallbackCfg && fallbackCfg.pass);
      }
      return res.status(200).json({
        success: true,
        preferences: parseUserPrefsRow(rows[0]),
        modules: Object.entries(MODULE_DEFAULTS).map(([k, v]) => ({ key: k, label: v.label, icon: v.icon })),
        priorities: Object.values(PRIORITY_META),
        ...(isSuper ? { smtp_profiles: smtpProfiles || [], fallback_available: fallbackAvailable } : {})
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

      const emailEnabled = b.email_enabled === true;
      const minEmailPriority = ["critical", "high", "medium", "low", "off"].includes(String(b.min_email_priority || "").toLowerCase())
        ? String(b.min_email_priority).toLowerCase()
        : "critical";
      const emailSmtpId = (b.email_smtp_id && b.email_smtp_id !== "auto" && !isNaN(parseInt(b.email_smtp_id, 10)))
        ? parseInt(b.email_smtp_id, 10)
        : null;
      const emailToUserAccount = b.email_to_user_account !== false;
      const emailCcAddresses = parseEmailList(b.email_cc_addresses || "").join(", ");

      await sql`
        INSERT INTO user_notification_preferences (
          user_id, min_web_push_priority, min_toast_priority, web_push_enabled,
          sound_enabled, default_sort, muted_modules_json, muted_priorities_json,
          email_enabled, min_email_priority, email_smtp_id, email_to_user_account, email_cc_addresses,
          updated_at
        ) VALUES (
          ${user.id}, ${minPush}, ${minToast}, ${webPushEnabled},
          ${soundEnabled}, ${defaultSort}, ${JSON.stringify(mutedModules)}, ${JSON.stringify(mutedPriorities)},
          ${emailEnabled}, ${minEmailPriority}, ${emailSmtpId}, ${emailToUserAccount}, ${emailCcAddresses || null},
          NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
          min_web_push_priority = EXCLUDED.min_web_push_priority,
          min_toast_priority = EXCLUDED.min_toast_priority,
          web_push_enabled = EXCLUDED.web_push_enabled,
          sound_enabled = EXCLUDED.sound_enabled,
          default_sort = EXCLUDED.default_sort,
          muted_modules_json = EXCLUDED.muted_modules_json,
          muted_priorities_json = EXCLUDED.muted_priorities_json,
          email_enabled = EXCLUDED.email_enabled,
          min_email_priority = EXCLUDED.min_email_priority,
          email_smtp_id = EXCLUDED.email_smtp_id,
          email_to_user_account = EXCLUDED.email_to_user_account,
          email_cc_addresses = EXCLUDED.email_cc_addresses,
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
          muted_priorities: mutedPriorities,
          email_enabled: emailEnabled,
          min_email_priority: minEmailPriority,
          email_smtp_id: emailSmtpId,
          email_to_user_account: emailToUserAccount,
          email_cc_addresses: emailCcAddresses
        }
      });
    }

    else if (action === "test-email") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
      if (String(user.role || "").toLowerCase() !== "superadmin") {
        return res.status(403).json({ error: "Only Superadmin can test notification email dispatch" });
      }
      const b = req.body || {};
      const prefRows = await sql`SELECT email_smtp_id, email_cc_addresses FROM user_notification_preferences WHERE user_id = ${user.id} LIMIT 1`.catch(() => []);
      const chosenSmtpId = (b.smtp_id && b.smtp_id !== "auto" && !isNaN(parseInt(b.smtp_id, 10)))
        ? parseInt(b.smtp_id, 10)
        : (prefRows[0]?.email_smtp_id ? parseInt(prefRows[0].email_smtp_id, 10) : null);

      const candidates = parseEmailList([
        ...(b.target_email ? parseEmailList(b.target_email) : []),
        ...(user.email ? [user.email] : []),
        ...(prefRows[0]?.email_cc_addresses ? parseEmailList(prefRows[0].email_cc_addresses) : [])
      ]);
      if (candidates.length === 0) {
        return res.status(400).json({ error: "Please enter a recipient email address (or configure your account email) to test email notifications." });
      }

      const mailOut = await dispatchNotificationEmailBatch(sql, {
        recipients: candidates,
        companyId: user.company_id || null,
        userId: user.id,
        smtpId: chosenSmtpId,
        companyName: user.company_name || "Business ERP Suite",
        title: "Test Email Notification Delivery",
        message: "Your configured ERP SMTP notification delivery is working cleanly. Critical/High alerts and announcements sent via Email will use this setup.",
        priorityCode: normalizePriority(b.priority || "high"),
        moduleCode: "superadmin",
        actorName: formatActorLabel(user),
        kindLabel: "Notification Email Test"
      });

      return res.status(200).json({
        success: true,
        sent_to: mailOut.recipients,
        mailer: mailOut.mailer,
        from_email: mailOut.from_email,
        profile_name: mailOut.profile_name,
        message: `Test notification email delivered to ${mailOut.recipients.join(", ")} via ${mailOut.profile_name || mailOut.from_email}!`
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
        skipEmail: true,
        actorUser: user,
        priority,
        module: mod,
        category: "broadcast_announcement",
        icon: PRIORITY_META[priority].icon,
        title,
        message,
        targetRoute
      });

      const sendEmailRequested = Boolean(b.send_email);
      let emailSent = false;
      let emailRecipientCount = 0;
      let emailSkippedNoEmailCount = 0;
      let emailMailer = null;
      let emailFrom = null;
      let emailProfileName = null;
      let emailError = null;

      if (sendEmailRequested) {
        try {
          const includeMatchedUsers = b.email_include_matched_users !== false;
          const matchedIds = (out.recipients || [])
            .map((r) => parseInt(r.user_id, 10))
            .filter((x) => !isNaN(x) && x > 0);
          let matchedEmails = [];
          if (includeMatchedUsers && matchedIds.length > 0) {
            const uEmailRows = await sql`
              SELECT id, email
              FROM users
              WHERE id = ANY(${matchedIds}::int[])
                AND COALESCE(is_active, true) = true
            `.catch(() => []);
            for (const ur of uEmailRows || []) {
              const valid = parseEmailList(ur.email);
              if (valid.length > 0) matchedEmails.push(...valid);
              else emailSkippedNoEmailCount++;
            }
          }
          const extraEmails = parseEmailList(b.extra_emails || b.email_recipients || "");
          const allEmailTargets = parseEmailList([...matchedEmails, ...extraEmails]);
          emailRecipientCount = allEmailTargets.length;

          if (allEmailTargets.length > 0) {
            let compNameLabel = user.company_name || "All Companies & Branches";
            if (targetCompanyId) {
              const cRows = await sql`SELECT name FROM companies WHERE id = ${targetCompanyId} LIMIT 1`.catch(() => []);
              if (cRows.length > 0 && cRows[0].name) compNameLabel = cRows[0].name;
            }
            const chosenSmtpId = (b.smtp_id && b.smtp_id !== "auto" && !isNaN(parseInt(b.smtp_id, 10)))
              ? parseInt(b.smtp_id, 10)
              : null;
            const customSubject = b.email_subject ? String(b.email_subject).trim() : null;

            const mailOut = await dispatchNotificationEmailBatch(sql, {
              recipients: allEmailTargets,
              companyId: targetCompanyId,
              userId: user.id,
              smtpId: chosenSmtpId,
              companyName: compNameLabel,
              title,
              message,
              priorityCode: priority,
              moduleCode: mod,
              actorName: formatActorLabel(user),
              customSubject,
              kindLabel: "Official ERP Announcement"
            });
            emailSent = Boolean(mailOut.sent);
            emailMailer = mailOut.mailer || null;
            emailFrom = mailOut.from_email || null;
            emailProfileName = mailOut.profile_name || null;
          } else {
            emailError = "No valid email addresses found among target users or custom recipients.";
          }
        } catch (mailErr) {
          emailError = mailErr.message || "Email dispatch failed";
        }
      }

      let summaryMsg = `Announcement dispatched to ${out.insertedCount} user${out.insertedCount === 1 ? "" : "s"}`;
      if (sendEmailRequested) {
        if (emailSent) {
          summaryMsg += ` and emailed to ${emailRecipientCount} recipient${emailRecipientCount === 1 ? "" : "s"}${emailProfileName ? ` via ${emailProfileName}` : ""}`;
        } else {
          summaryMsg += ` (Email skipped/failed: ${emailError || "no recipients"})`;
        }
      }

      return res.status(200).json({
        success: true,
        recipient_count: out.insertedCount,
        email_requested: sendEmailRequested,
        email_sent: emailSent,
        email_recipient_count: emailRecipientCount,
        email_skipped_no_email_count: emailSkippedNoEmailCount,
        email_mailer: emailMailer,
        email_from: emailFrom,
        email_profile_name: emailProfileName,
        email_error: emailError,
        message: summaryMsg
      });
    }

    return res.status(400).json({ error: `Unknown notification action: ${action || "none"}` });
  } catch (err) {
    console.error("Notification API error:", err);
    const isProd = Boolean(process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production");
    return res.status(500).json({ error: "Notification operation failed", ...(isProd ? {} : { details: err.message }) });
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
