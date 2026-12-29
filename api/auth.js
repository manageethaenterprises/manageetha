const { getSQL } = require("../shared/db");
const bcrypt = require("bcryptjs");
const {
  ensureSessionSchema,
  issueSessionToken,
  verifySessionToken,
  revokeUserSessions,
  setHttpOnlyAuthCookie,
  clearHttpOnlyAuthCookie,
  clearHttpOnlySecurityCookie
} = require("../shared/authSession");
const {
  handleSettings,
  ensureSettingsTables,
  maskEmail,
  sendPasswordResetOtpMail
} = require("../shared/settingsHandler");
const { ensureMenuCatalogSynced } = require("../shared/menuCatalog");
const { generateSecureOtp, safeErrorPayload } = require("../shared/sqlSafety");
const { handleNotifications, safeEmitNotification } = require("../shared/notificationCenter");
const {
  ALLOWED_SECURITY_EMAILS,
  getClientIp,
  isAuthorizedSecuritySuperadmin,
  SECURITY_ONLY_MENU_KEYS,
  checkLoginBlocked,
  logLoginAudit,
  recordLoginFailure,
  recordLoginSuccess,
  withRequestMonitor
} = require("../shared/securityMonitor");

let usersLogoutColChecked = false;
async function ensureUsersLogoutCol(sql) {
  if (usersLogoutColChecked) return;
  try { await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_logout_at TIMESTAMP`; } catch (e) {}
  await ensureSessionSchema(sql);
  usersLogoutColChecked = true;
}

module.exports = withRequestMonitor("auth", async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const rawAction = req.query.action || req.body?.action;
  if (rawAction === "not-found" || rawAction === "forbidden") {
    return res.status(404).json({ error: "Not found" });
  }

  const action =
    rawAction ||
    (req.url && req.url.includes("/login")
      ? "login"
      : req.url && req.url.includes("/logout")
        ? "logout"
        : req.url && req.url.includes("/me")
          ? "me"
          : req.url && req.url.includes("/heartbeat")
            ? "heartbeat"
            : req.url && req.url.includes("/change-password")
              ? "change-password"
              : null);

  const settingsActions = [
    "get-profile",
    "update-profile",
    "send-otp",
    "reset-password-otp",
    "admin-users-list",
    "admin-update-user",
    "admin-reset-password",
    "admin-send-user-otp",
  ];
  if (settingsActions.includes(action) || (req.url && req.url.includes("/settings"))) {
    return handleSettings(req, res);
  }

  if (
    (req.url && req.url.includes("/notifications")) ||
    (action && String(action).toLowerCase().startsWith("notifications-"))
  ) {
    return handleNotifications(req, res);
  }

  const sql = getSQL();

  // ═══════════════ LOGIN ═══════════════
  if (action === "login") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    try {
      const { username, password } = req.body;
      if (!username || !password) {
        return res.status(400).json({ error: "Username and password are required" });
      }

      const identifier = username.trim();
      const clientIp = getClientIp(req);
      const userAgent = req.headers?.["user-agent"] || "";

      const blockStatus = await checkLoginBlocked(sql, clientIp, identifier);
      if (blockStatus.blocked) {
        await logLoginAudit(sql, {
          usernameAttempted: identifier,
          eventType: "login_blocked",
          ip: clientIp,
          ua: userAgent,
          reason: blockStatus.blockRecord?.block_reason || "IP or account blocked"
        });
        const untilStr = blockStatus.blockRecord?.blocked_until
          ? ` Retry after ${new Date(blockStatus.blockRecord.blocked_until).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}.`
          : " Please contact your Superadmin to unblock this IP.";
        return res.status(429).json({
          error: `Login blocked for IP ${clientIp} due to too many failed attempts.${untilStr}`,
          blocked: true,
          ip_address: clientIp
        });
      }

      const rows = await sql`
        SELECT u.*, c.name as company_name, c.logo_data as company_logo,
               c.gstin as company_gstin, c.state as company_state,
               c.parent_company_id, c.settings_json as company_settings_json
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE (u.username = ${identifier} OR u.phone = ${identifier} OR u.email = ${identifier})
          AND u.is_active = true
      `;

      if (rows.length === 0) {
        const failRes = await recordLoginFailure(sql, {
          ip: clientIp,
          identifier,
          reason: "Unknown username or inactive account",
          ua: userAgent
        });
        if (failRes.blockedNow) {
          return res.status(429).json({
            error: `Too many wrong login attempts (${failRes.policy.max_wrong_attempts}). IP ${clientIp} is now blocked. Contact your Superadmin to unblock.`,
            blocked: true,
            ip_address: clientIp
          });
        }
        const remMsg = failRes.remaining !== null
          ? ` (${failRes.remaining} attempt${failRes.remaining === 1 ? "" : "s"} remaining before lock)`
          : "";
        return res.status(401).json({ error: `Invalid credentials${remMsg}` });
      }

      const user = rows[0];
      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        const failRes = await recordLoginFailure(sql, {
          ip: clientIp,
          identifier,
          userId: user.id,
          companyId: user.company_id,
          role: user.role,
          reason: "Wrong password",
          ua: userAgent
        });
        if (failRes.blockedNow) {
          return res.status(429).json({
            error: `Too many wrong login attempts (${failRes.policy.max_wrong_attempts}). IP ${clientIp} is now blocked. Contact your Superadmin to unblock.`,
            blocked: true,
            ip_address: clientIp
          });
        }
        const remMsg = failRes.remaining !== null
          ? ` (${failRes.remaining} attempt${failRes.remaining === 1 ? "" : "s"} remaining before lock)`
          : "";
        return res.status(401).json({ error: `Invalid credentials${remMsg}` });
      }

      await recordLoginSuccess(sql, { ip: clientIp, identifier, user, ua: userAgent });

      // Update last login
      await ensureUsersLogoutCol(sql);
      await sql`
        UPDATE users
        SET last_login_at = NOW(), last_logout_at = NULL
        WHERE id = ${user.id}
      `;

function getISTDate(d = new Date()) {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function getISTTime(d = new Date()) {
  return d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false });
}

      // Auto-record attendance on login (for non-superadmin with employee_id)
      if (user.role !== "superadmin" && user.employee_id && user.company_id) {
        const today = getISTDate();
        const loginTime = getISTTime();

        // Check if attendance already exists for today
        const existingAtt = await sql`
          SELECT id FROM attendance
          WHERE company_id = ${user.company_id} AND employee_id = ${user.employee_id} AND date = ${today}
        `;

        if (existingAtt.length === 0) {
          // Reuse company settings fetched in login query instead of redundant companies round-trip
          let cutoffNormal = "10:30";
          let cutoffLeave = "11:00";
          try {
            if (user.company_settings_json) {
              const settings = JSON.parse(user.company_settings_json);
              if (settings.attendance_cutoff_normal) cutoffNormal = settings.attendance_cutoff_normal;
              if (settings.attendance_cutoff_leave) cutoffLeave = settings.attendance_cutoff_leave;
            }
          } catch (e) { /* use defaults */ }

          let status = "present";
          if (loginTime > cutoffLeave) {
            status = "leave";
          } else if (loginTime > cutoffNormal) {
            status = "late";
          }

          const loginActorName = user.full_name && user.full_name.toLowerCase() !== String(user.username || "").toLowerCase()
            ? `${user.full_name} (${user.username})`.slice(0, 145)
            : (user.full_name || user.username || "system");
          await sql`
            INSERT INTO attendance (company_id, employee_id, date, login_time, status, marked_by, modified_by, modified_by_name, modified_at)
            VALUES (${user.company_id}, ${user.employee_id}, ${today}, ${loginTime}, ${status}, ${user.id}, ${user.id}, ${loginActorName}, NOW())
            ON CONFLICT (company_id, employee_id, date) DO NOTHING
          `.catch(async () => {
            await sql`
              INSERT INTO attendance (company_id, employee_id, date, login_time, status, marked_by)
              VALUES (${user.company_id}, ${user.employee_id}, ${today}, ${loginTime}, ${status}, ${user.id})
              ON CONFLICT (company_id, employee_id, date) DO NOTHING
            `;
          });
        }
      }

      const isSuperadmin = (user.role === "superadmin");
      // Issue cryptographically bound session JWT (24h max, with jti + device context + session_version)
      const { token } = await issueSessionToken(sql, user, req);
      setHttpOnlyAuthCookie(res, req, token, 86400);
      const wantsCookieOnly = String(req.headers?.["x-erp-session-mode"] || "").toLowerCase() === "httponly";

      // Get companies list (all for superadmin, assigned company + branches for others in 1 CTE query)
      const menusOnly = String(req.query.menus_only || "") === "1";
      let companies = [];
      if (!menusOnly) {
        if (user.role === "superadmin") {
          companies = await sql`
            SELECT * FROM companies ORDER BY name ASC
          `;
        } else if (user.company_id) {
          const userCompId = parseInt(user.company_id, 10);
          companies = await sql`
            WITH target AS (
              SELECT id, parent_company_id, gstin FROM companies WHERE id = ${userCompId}
            )
            SELECT c.*
            FROM companies c
            CROSS JOIN target t
            WHERE c.id = COALESCE(t.parent_company_id, t.id)
               OR c.parent_company_id = COALESCE(t.parent_company_id, t.id)
               OR (NULLIF(TRIM(COALESCE(t.gstin, '')), '') IS NOT NULL AND c.gstin IS NOT NULL AND c.gstin != '' AND LOWER(TRIM(c.gstin)) = LOWER(TRIM(t.gstin)))
            ORDER BY c.id ASC
          `;
        }
      }

      return res.status(200).json({
        success: true,
        ...(wantsCookieOnly ? { cookie_auth: true } : { token }),
        session_timeout_seconds: isSuperadmin ? null : 600,
        user: {
          id: user.id,
          username: user.username,
          email: user.email || "",
          role: user.role,
          company_id: user.company_id,
          employee_id: user.employee_id,
          company_name: user.company_name || (user.role === "superadmin" ? "Super Admin Portal" : "Business ERP"),
          company_logo: user.company_logo || "",
          company_gstin: user.company_gstin || "",
          company_state: user.company_state || "",
        },
        companies: companies,
      });
    } catch (error) {
      console.error("Login error:", error);
      return res.status(500).json(safeErrorPayload("Login failed", error));
    }
  }

  // ═══════════════ HEARTBEAT PING ═══════════════
  else if (action === "heartbeat") {
    try {
      const decoded = await verifySessionToken(req, sql);
      if (!decoded || !decoded.id) {
        return res.status(401).json({ error: "Invalid or expired session" });
      }
      await sql`
        UPDATE users
        SET last_login_at = NOW()
        WHERE id = ${decoded.id}
          AND (last_login_at IS NULL OR last_login_at < NOW() - INTERVAL '90 seconds')
      `;
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).json({ success: true, online: true });
    } catch (err) {
      return res.status(401).json({ error: "Invalid token" });
    }
  }

  // ═══════════════ LOGOUT ═══════════════
  else if (action === "logout") {
    try {
      // Page refresh/unload beacons do not revoke active session tokens (only explicit logout / inactivity expires them)
      const isUnloadBeacon = Boolean(req.body && req.body.unload_beacon && !req.body.explicit_logout);
      if (isUnloadBeacon) {
        return res.status(200).json({ success: true, unload_noted: true });
      }

      const decodedLogout = await verifySessionToken(req, sql);
      const userId = decodedLogout?.id || null;

      if (userId) {
        await ensureUsersLogoutCol(sql);
        await revokeUserSessions(sql, userId, { jti: decodedLogout?.jti || null, markLogout: true });
        await logLoginAudit(sql, {
          userId,
          usernameAttempted: decodedLogout?.username || `user_${userId}`,
          companyId: decodedLogout?.company_id || null,
          role: decodedLogout?.role || null,
          eventType: "logout",
          ip: getClientIp(req),
          ua: req.headers?.["user-agent"] || ""
        });
      }
      clearHttpOnlyAuthCookie(res, req);
      clearHttpOnlySecurityCookie(res, req);
      return res.status(200).json({ success: true, message: "Logged out successfully" });
    } catch (err) {
      clearHttpOnlyAuthCookie(res, req);
      clearHttpOnlySecurityCookie(res, req);
      return res.status(200).json({ success: true });
    }
  }

  // ═══════════════ VERIFY TOKEN (ME) ═══════════════
  else if (action === "me") {
    if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

    try {
      const decoded = await verifySessionToken(req, sql);
      if (!decoded || !decoded.id) {
        return res.status(401).json({ error: "Session invalid or expired" });
      }

      // Fetch user + update activity pulse + sync menu catalog in parallel (no serial round-trips)
      const [, userRows] = await Promise.all([
        sql`
          UPDATE users
          SET last_login_at = NOW()
          WHERE id = ${decoded.id}
            AND (last_login_at IS NULL OR last_login_at < NOW() - INTERVAL '60 seconds')
        `,
        sql`
          SELECT u.*, c.name as company_name, c.logo_data as company_logo,
                 c.gstin as company_gstin, c.state as company_state
          FROM users u
          LEFT JOIN companies c ON u.company_id = c.id
          WHERE u.id = ${decoded.id} AND u.is_active = true
        `,
        ensureMenuCatalogSynced(sql)
      ]);

      if (userRows.length === 0) {
        return res.status(404).json({ error: "User not found" });
      }
      const user = userRows[0];

      // Get mapped menus for this user (supports custom per-user menu configuration or role defaults)
      let mappedMenus = [];
      if (user.role === "superadmin") {
        // Superadmin gets all superadmin menus (excluding module-level Today Tasks),
        // restricting Security Logs & Server Monitor solely to Inspenox-authorized superadmins
        const allowSecurityPages = isAuthorizedSecuritySuperadmin(user);
        mappedMenus = await sql`
          SELECT m.menu_key, m.menu_label, m.icon, mc.category_key, mc.category_label, mc.icon as category_icon
          FROM menus m
          JOIN menu_categories mc ON m.category_id = mc.id
          WHERE m.menu_key NOT ILIKE '%today_tasks%' AND m.menu_label NOT ILIKE '%today task%'
          ORDER BY mc.sort_order, m.sort_order
        `;
        if (!allowSecurityPages) {
          mappedMenus = mappedMenus.filter(m => !SECURITY_ONLY_MENU_KEYS.includes(m.menu_key));
        }
      } else if (user.custom_menus_json && typeof user.custom_menus_json === "string" && user.custom_menus_json.trim() !== "") {
        // Individual custom menu override for this specific user
        let customKeys = [];
        try {
          customKeys = JSON.parse(user.custom_menus_json);
        } catch (e) {
          customKeys = [];
        }

        if (Array.isArray(customKeys) && customKeys.length > 0) {
          mappedMenus = await sql`
            SELECT m.menu_key, m.menu_label, m.icon,
                   mc.category_key, mc.category_label, mc.icon as category_icon
            FROM menus m
            JOIN menu_categories mc ON m.category_id = mc.id
            WHERE m.menu_key = ANY(${customKeys})
            ORDER BY mc.sort_order, m.sort_order
          `;
        } else {
          mappedMenus = [];
        }
      } else if (user.company_id) {
        // Role default mapping
        mappedMenus = await sql`
          SELECT rmm.menu_key, COALESCE(m.menu_label, rmm.menu_label) as menu_label, COALESCE(m.icon, rmm.menu_icon) as icon,
                 mc.category_key, mc.category_label, mc.icon as category_icon
          FROM role_menu_mappings rmm
          LEFT JOIN menus m ON rmm.menu_key = m.menu_key
          LEFT JOIN menu_categories mc ON m.category_id = mc.id
          WHERE rmm.company_id = ${user.company_id} AND rmm.role_name = ${user.role}
          ORDER BY mc.sort_order, m.sort_order
        `;
      }

      // Ensure 'gen_settings' (My Profile in General menu) is always present for all users
      if (!mappedMenus.some(m => (m.menu_key || '').trim().toLowerCase() === 'gen_settings')) {
        mappedMenus.push({
          menu_key: 'gen_settings',
          menu_label: 'My Profile',
          icon: '👤',
          category_key: 'general',
          category_label: 'General',
          category_icon: '📋'
        });
      }

      // Send companies (all for superadmin, assigned company + branches in 1 CTE query)
      const menusOnly = String(req.query.menus_only || "") === "1";
      let companies = [];
      if (!menusOnly) {
        if (user.role === "superadmin") {
          companies = await sql`
            SELECT * FROM companies ORDER BY name ASC
          `;
        } else if (user.company_id) {
          const userCompId = parseInt(user.company_id, 10);
          companies = await sql`
            WITH target AS (
              SELECT id, parent_company_id, gstin FROM companies WHERE id = ${userCompId}
            )
            SELECT c.*
            FROM companies c
            CROSS JOIN target t
            WHERE c.id = COALESCE(t.parent_company_id, t.id)
               OR c.parent_company_id = COALESCE(t.parent_company_id, t.id)
               OR (NULLIF(TRIM(COALESCE(t.gstin, '')), '') IS NOT NULL AND c.gstin IS NOT NULL AND c.gstin != '' AND LOWER(TRIM(c.gstin)) = LOWER(TRIM(t.gstin)))
            ORDER BY c.id ASC
          `;
        }
      }

      return res.status(200).json({
        success: true,
        session_timeout_seconds: user.role === "superadmin" ? null : 600,
        user: {
          id: user.id,
          username: user.username,
          email: user.email || "",
          role: user.role,
          company_id: user.company_id,
          employee_id: user.employee_id,
          company_name: user.company_name || (user.role === "superadmin" ? "Super Admin Portal" : "Business ERP"),
          company_logo: user.company_logo || "",
          company_gstin: user.company_gstin || "",
          company_state: user.company_state || "",
          has_custom_menus: Boolean(user.custom_menus_json && user.custom_menus_json.trim() !== ""),
        },
        menus: mappedMenus,
        companies: companies,
      });
    } catch (error) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
  }

  // ═══════════════ CHANGE PASSWORD ═══════════════
  else if (action === "change-password") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    try {
      const decoded = await verifySessionToken(req, sql);
      if (!decoded || !decoded.id) {
        return res.status(401).json({ error: "Unauthorized. Please log in." });
      }

      const { current_password, new_password } = req.body;
      if (!current_password || !new_password) {
        return res.status(400).json({ error: "Current and new passwords are required" });
      }
      if (new_password.length < 6) {
        return res.status(400).json({ error: "New password must be at least 6 characters" });
      }

      const userRows = await sql`SELECT * FROM users WHERE id = ${decoded.id}`;
      if (userRows.length === 0) return res.status(404).json({ error: "User not found" });

      const valid = await bcrypt.compare(current_password, userRows[0].password_hash);
      if (!valid) return res.status(401).json({ error: "Current password is incorrect" });

      const newHash = await bcrypt.hash(new_password, 10);
      await sql`UPDATE users SET password_hash = ${newHash} WHERE id = ${decoded.id}`;
      await revokeUserSessions(sql, decoded.id, { bumpVersion: true });

      // Audit log
      await sql`
        INSERT INTO audit_logs (company_id, user_id, action, module, entity, record_id)
        VALUES (${decoded.company_id}, ${decoded.id}, 'change_password', 'auth', 'users', ${decoded.id})
      `;

      await safeEmitNotification(sql, {
        companyId: decoded.company_id || null,
        targetUserIds: [decoded.id],
        includeSuperadmins: false,
        excludeActor: false,
        actorUser: userRows[0],
        priority: "medium",
        module: "security",
        category: "password_changed",
        icon: "🔒",
        title: "Password Changed",
        message: "Your login password was updated successfully.",
        targetRoute: "gen_settings"
      });

      return res.status(200).json({ success: true, message: "Password changed successfully" });
    } catch (error) {
      return res.status(500).json(safeErrorPayload("Failed to change password", error));
    }
  }

  // ═══════════════ FORGOT PASSWORD: STEP 1 (CHECK USER / ASK EMAIL IF MISSING / SEND OTP) ═══════════════
  else if (action === "forgot-password-init") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    try {
      const identifier = String(req.body?.identifier || req.body?.username || "").trim();
      const providedEmail = String(req.body?.email || "").trim().toLowerCase();
      if (!identifier) {
        return res.status(400).json({ error: "Please enter your Username, Email, or Phone number." });
      }

      const clientIp = getClientIp(req);
      const userAgent = req.headers?.["user-agent"] || "";

      const blockStatus = await checkLoginBlocked(sql, clientIp, identifier);
      if (blockStatus.blocked) {
        await logLoginAudit(sql, {
          usernameAttempted: identifier,
          eventType: "login_blocked",
          ip: clientIp,
          ua: userAgent,
          reason: "Forgot password blocked due to IP lockout"
        });
        return res.status(429).json({
          error: `Requests blocked for IP ${clientIp} due to repeated failed attempts. Contact your Superadmin to unblock.`,
          blocked: true
        });
      }

      const userRows = await sql`
        SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.company_id, u.employee_id,
               e.email AS employee_email, c.name AS company_name
        FROM users u
        LEFT JOIN employees e ON u.employee_id = e.id
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE (
          LOWER(TRIM(u.username)) = LOWER(TRIM(${identifier}))
          OR LOWER(TRIM(COALESCE(u.phone, ''))) = LOWER(TRIM(${identifier}))
          OR LOWER(TRIM(COALESCE(u.email, ''))) = LOWER(TRIM(${identifier}))
        )
          AND u.is_active = true
        LIMIT 1
      `;

      if (userRows.length === 0) {
        const failRes = await recordLoginFailure(sql, {
          ip: clientIp,
          identifier,
          reason: "Forgot password: account not found",
          ua: userAgent
        });
        if (failRes.blockedNow) {
          return res.status(429).json({
            error: `Too many wrong attempts. IP ${clientIp} is now blocked.`,
            blocked: true
          });
        }
        return res.status(404).json({ error: "Account not found. Please verify your Username, Email, or Phone." });
      }

      const curUser = userRows[0];
      const existingEmail = String(curUser.email || "").trim() || String(curUser.employee_email || "").trim();

      let targetEmail = existingEmail;
      let emailWasMissing = false;

      if (!targetEmail) {
        emailWasMissing = true;
        if (!providedEmail) {
          return res.status(200).json({
            success: true,
            needs_email: true,
            username: curUser.username,
            is_superadmin: String(curUser.role || "").toLowerCase() === "superadmin",
            message: "No email address is saved on this account. Please enter your email address to receive the OTP."
          });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(providedEmail)) {
          return res.status(400).json({ error: "Please enter a valid email address." });
        }

        // Prevent unauthenticated takeover of a blank-email superadmin account by arbitrary external emails
        if (String(curUser.role || "").toLowerCase() === "superadmin" && !ALLOWED_SECURITY_EMAILS.includes(providedEmail)) {
          return res.status(403).json({
            error: "For security, superadmin accounts without a saved email can only verify via info@inspenox.in or inspenox@gmail.com."
          });
        }

        const dupEmail = await sql`
          SELECT id FROM users
          WHERE LOWER(TRIM(email)) = LOWER(TRIM(${providedEmail})) AND id != ${curUser.id} AND is_active = true
          LIMIT 1
        `;
        if (dupEmail.length > 0) {
          return res.status(400).json({ error: "This email address is already registered to another user account." });
        }

        targetEmail = providedEmail;
      }

      await ensureSettingsTables(sql);

      const otpCode = generateSecureOtp(6);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      await sql`UPDATE password_reset_otps SET is_used = true WHERE user_id = ${curUser.id} AND is_used = false`;
      await sql`
        INSERT INTO password_reset_otps (user_id, email, otp_code, attempts, expires_at, is_used)
        VALUES (${curUser.id}, ${targetEmail}, ${otpCode}, 0, ${expiresAt}, false)
      `;

      const mailOut = await sendPasswordResetOtpMail(sql, {
        companyId: curUser.company_id,
        userId: curUser.id,
        username: curUser.username,
        fullName: curUser.full_name,
        companyName: curUser.company_name,
        targetEmail,
        otpCode
      });

      const viaNote = mailOut?.failover_used && mailOut?.profile_name
        ? ` (via ${mailOut.profile_name})`
        : "";

      await logLoginAudit(sql, {
        userId: curUser.id,
        usernameAttempted: curUser.username,
        companyId: curUser.company_id,
        role: curUser.role,
        eventType: "otp_sent",
        ip: clientIp,
        ua: userAgent,
        reason: `Forgot password OTP sent to ${maskEmail(targetEmail)}${viaNote}`
      });

      return res.status(200).json({
        success: true,
        needs_email: false,
        username: curUser.username,
        masked_email: maskEmail(targetEmail),
        email_was_missing: emailWasMissing,
        failover_used: Boolean(mailOut?.failover_used),
        mailer: mailOut?.mailer || null,
        message: `OTP sent successfully to ${maskEmail(targetEmail)}${viaNote}. Check your inbox or spam folder.`
      });
    } catch (error) {
      console.error("forgot-password-init error:", error);
      const statusCode = error.code === "SMTP_NOT_CONFIGURED" ? 400 : (error.quota_exceeded ? 429 : 500);
      return res.status(statusCode).json({
        error: error.message || "Failed to send password reset OTP.",
        quota_exceeded: Boolean(error.quota_exceeded)
      });
    }
  }

  // ═══════════════ FORGOT PASSWORD: STEP 2 (VERIFY OTP & RESET PASSWORD) ═══════════════
  else if (action === "forgot-password-reset") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    try {
      const identifier = String(req.body?.identifier || req.body?.username || "").trim();
      const cleanOtp = String(req.body?.otp_code || "").trim();
      const newPassword = String(req.body?.new_password || "");
      const confirmPassword = String(req.body?.confirm_password || "");

      if (!identifier) return res.status(400).json({ error: "Username / Email / Phone is required." });
      if (!cleanOtp) return res.status(400).json({ error: "Please enter the 6-digit OTP code." });
      if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: "New password must be at least 6 characters long." });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: "New password and Confirm password do not match." });
      }

      const clientIp = getClientIp(req);
      const userAgent = req.headers?.["user-agent"] || "";

      const blockStatus = await checkLoginBlocked(sql, clientIp, identifier);
      if (blockStatus.blocked) {
        return res.status(429).json({
          error: `Requests blocked for IP ${clientIp} due to too many failed attempts. Contact your Superadmin to unblock.`,
          blocked: true
        });
      }

      const userRows = await sql`
        SELECT u.*, e.email AS employee_email
        FROM users u
        LEFT JOIN employees e ON u.employee_id = e.id
        WHERE (
          LOWER(TRIM(u.username)) = LOWER(TRIM(${identifier}))
          OR LOWER(TRIM(COALESCE(u.phone, ''))) = LOWER(TRIM(${identifier}))
          OR LOWER(TRIM(COALESCE(u.email, ''))) = LOWER(TRIM(${identifier}))
        )
          AND u.is_active = true
        LIMIT 1
      `;
      if (userRows.length === 0) {
        return res.status(404).json({ error: "Account not found." });
      }
      const curUser = userRows[0];

      await ensureSettingsTables(sql);
      const otpRows = await sql`
        SELECT * FROM password_reset_otps
        WHERE user_id = ${curUser.id} AND is_used = false
        ORDER BY id DESC
        LIMIT 1
      `;

      if (otpRows.length === 0) {
        return res.status(400).json({ error: "No active OTP request found. Please click 'Send OTP' again." });
      }

      const otpRecord = otpRows[0];
      if (new Date(otpRecord.expires_at) <= new Date()) {
        await sql`UPDATE password_reset_otps SET is_used = true WHERE id = ${otpRecord.id}`;
      await revokeUserSessions(sql, curUser.id, { bumpVersion: true });
        return res.status(400).json({ error: "OTP has expired. Please request a new OTP code." });
      }

      const curAttempts = parseInt(otpRecord.attempts, 10) || 0;
      if (curAttempts >= 5) {
        await sql`UPDATE password_reset_otps SET is_used = true WHERE id = ${otpRecord.id}`;
      await revokeUserSessions(sql, curUser.id, { bumpVersion: true });
        return res.status(429).json({ error: "Too many wrong OTP attempts. Please request a fresh OTP." });
      }

      if (otpRecord.otp_code !== cleanOtp) {
        const nextAtt = curAttempts + 1;
        await sql`
          UPDATE password_reset_otps
          SET attempts = ${nextAtt}, is_used = ${nextAtt >= 5}
          WHERE id = ${otpRecord.id}
        `;
        const failRes = await recordLoginFailure(sql, {
          ip: clientIp,
          identifier: curUser.username,
          userId: curUser.id,
          companyId: curUser.company_id,
          role: curUser.role,
          reason: `Wrong Forgot-Password OTP (${nextAtt}/5)`,
          ua: userAgent
        });
        if (failRes.blockedNow) {
          return res.status(429).json({
            error: `Too many failed attempts. IP ${clientIp} is now blocked.`,
            blocked: true
          });
        }
        return res.status(400).json({ error: `Invalid OTP code (${5 - nextAtt} attempt(s) remaining).` });
      }

      const hash = await bcrypt.hash(newPassword, 10);
      const hadEmailInUsers = Boolean(curUser.email && String(curUser.email).trim() !== "");
      let emailSaved = false;

      if (!hadEmailInUsers && otpRecord.email) {
        const dup = await sql`
          SELECT id FROM users
          WHERE LOWER(TRIM(email)) = LOWER(TRIM(${otpRecord.email})) AND id != ${curUser.id} AND is_active = true
          LIMIT 1
        `;
        if (dup.length === 0) {
          await sql`
            UPDATE users SET password_hash = ${hash}, email = ${otpRecord.email}
            WHERE id = ${curUser.id}
          `;
          emailSaved = true;
          if (curUser.employee_id) {
            try {
              await sql`
                UPDATE employees SET email = ${otpRecord.email}
                WHERE id = ${curUser.employee_id} AND (email IS NULL OR TRIM(email) = '')
              `;
            } catch (_) {}
          }
        } else {
          await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${curUser.id}`;
        }
      } else {
        await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${curUser.id}`;
      }

      await sql`UPDATE password_reset_otps SET is_used = true WHERE id = ${otpRecord.id}`;
      await revokeUserSessions(sql, curUser.id, { bumpVersion: true });

      await logLoginAudit(sql, {
        userId: curUser.id,
        usernameAttempted: curUser.username,
        companyId: curUser.company_id,
        role: curUser.role,
        eventType: "otp_verified",
        ip: clientIp,
        ua: userAgent,
        reason: `Password reset via Forgot Password OTP (${maskEmail(otpRecord.email)})`
      });

      try {
        await sql`
          INSERT INTO audit_logs (company_id, user_id, action, module, entity, record_id, ip_address)
          VALUES (${curUser.company_id}, ${curUser.id}, 'forgot_password_reset_otp', 'auth', 'users', ${curUser.id}, ${clientIp})
        `;
      } catch (_) {}

      await safeEmitNotification(sql, {
        companyId: curUser.company_id || null,
        targetUserIds: [curUser.id],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: curUser,
        priority: "high",
        module: "security",
        category: "forgot_password_reset",
        icon: "🔑",
        title: `Password Recovered via Forgot-Password OTP (@${curUser.username})`,
        message: `Password for @${curUser.username} was reset from IP ${clientIp}.`,
        targetRoute: "sa_login_logs"
      });

      return res.status(200).json({
        success: true,
        email_saved: emailSaved,
        message: emailSaved
          ? `Password reset and email (${maskEmail(otpRecord.email)}) saved! You can now sign in.`
          : "Password reset successfully! You can now sign in with your new password."
      });
    } catch (error) {
      console.error("forgot-password-reset error:", error);
      return res.status(500).json(safeErrorPayload("Failed to reset password", error));
    }
  }

  else {
    return res.status(404).json({ error: "Endpoint action not found" });
  }
});
