const { getSQL } = require("./db");
const { parsePaginationParams, buildPaginationMeta, normalizeSearchQuery } = require("./pagination");
const {
  INFO_INSPENOX_EMAIL,
  PRIMARY_INSPENOX_GMAIL,
  isDailySendingLimitError,
  makeMailerCooldownKey,
  markMailerQuotaExceeded,
  isMailerInQuotaCooldown,
  isGmailHostOrEmail,
  buildSmtpTransportOptions,
  getInfoInspenoxSmtpConfig,
  getInspenoxGmailConfig
} = require("./securityMonitor");
const { ensureAuditColumnsForTables } = require("./auditTrail");
const { generateSecureOtp, buildSafeErrorDetails } = require("./sqlSafety");
const { safeEmitNotification } = require("./notificationCenter");
const { verifySessionToken, revokeUserSessions } = require("./authSession");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");

async function authenticateUser(req, sql) {
  return await verifySessionToken(req, sql);
}

async function ensureSettingsTables(sql) {
  try {
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(150);`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(150);`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(50);`;
  } catch (_) {}

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS password_reset_otps (
        id SERIAL PRIMARY KEY,
        user_id INT REFERENCES users(id) ON DELETE CASCADE,
        email VARCHAR(255) NOT NULL,
        otp_code VARCHAR(10) NOT NULL,
        attempts INT DEFAULT 0,
        expires_at TIMESTAMP NOT NULL,
        is_used BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `;
    await sql`ALTER TABLE password_reset_otps ADD COLUMN IF NOT EXISTS attempts INT DEFAULT 0;`;
    await sql`CREATE INDEX IF NOT EXISTS idx_reset_otps_user ON password_reset_otps(user_id, otp_code, is_used);`;
    await ensureAuditColumnsForTables(sql, "settings_users", ["users", "employees"]);
  } catch (_) {}
}

function escapeEmailHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hasUsableSmtpConfig(smtp) {
  if (!smtp) return false;
  const host = String(smtp.smtp_host || "").trim();
  const fromEmail = String(smtp.from_email || "").trim();
  const authUser = String(smtp.smtp_user || smtp.from_email || "").trim();
  return Boolean(host && fromEmail && authUser);
}

async function getSmtpConfigForCompany(sql, companyId, userId = null, preferredSmtpId = null) {
  try {
    let smtp = null;
    const cId = companyId ? parseInt(companyId, 10) : null;
    const uId = userId ? parseInt(userId, 10) : null;
    const sId = preferredSmtpId ? parseInt(preferredSmtpId, 10) : null;

    if (sId && !isNaN(sId) && sId > 0) {
      const explicitSmtp = await sql`
        SELECT * FROM smtp_settings
        WHERE id = ${sId}
          AND NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
        LIMIT 1
      `;
      if (explicitSmtp.length > 0) smtp = explicitSmtp[0];
    }

    if (!smtp && cId) {
      const compSmtp = await sql`
        SELECT * FROM smtp_settings
        WHERE company_id = ${cId}
          AND user_id IS NULL
          AND NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
        ORDER BY is_default DESC, id ASC
        LIMIT 1
      `;
      if (compSmtp.length > 0) smtp = compSmtp[0];
    }

    if (!smtp) {
      const globalSmtp = await sql`
        SELECT * FROM smtp_settings
        WHERE company_id IS NULL
          AND user_id IS NULL
          AND NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
        ORDER BY is_default DESC, id ASC
        LIMIT 1
      `;
      if (globalSmtp.length > 0) smtp = globalSmtp[0];
    }

    if (!smtp && uId) {
      const userSmtp = await sql`
        SELECT * FROM smtp_settings
        WHERE user_id = ${uId}
          AND NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
        ORDER BY is_default DESC, id ASC
        LIMIT 1
      `;
      if (userSmtp.length > 0) smtp = userSmtp[0];
    }

    if (!smtp) {
      const defSmtp = await sql`
        SELECT * FROM smtp_settings
        WHERE user_id IS NULL
          AND NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
        ORDER BY is_default DESC, id ASC
        LIMIT 1
      `;
      if (defSmtp.length > 0) smtp = defSmtp[0];
    }

    return hasUsableSmtpConfig(smtp) ? smtp : null;
  } catch (err) {
    console.warn("getSmtpConfigForCompany warning:", err.message);
    return null;
  }
}

function createTransporter(smtp) {
  return nodemailer.createTransport(buildSmtpTransportOptions(smtp));
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return email || '';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0]}*@${domain}`;
  const first = local[0];
  const last = local[local.length - 1];
  const asterisks = '*'.repeat(Math.min(local.length - 2, 5));
  return `${first}${asterisks}${last}@${domain}`;
}

async function handleSettings(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const sql = getSQL();
  const user = await authenticateUser(req, sql);
  if (!user) {
    return res.status(401).json({ error: "Unauthorized. Please log in." });
  }

  await ensureSettingsTables(sql);

  const action = req.query.action || req.body?.action;

  try {
    // ═══════════════ 1. GET PROFILE ═══════════════
    if (action === "get-profile") {
      const rows = await sql`
        SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.company_id,
               u.employee_id, u.is_active, u.created_at, u.last_login_at,
               u.modified_by,
               COALESCE(
                 NULLIF(CASE WHEN u.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(u.modified_by_name) END, ''),
                 (SELECT u_mod.username FROM users u_mod WHERE u_mod.id = u.modified_by LIMIT 1)
               ) as modified_by_name,
               COALESCE(u.modified_at, u.created_at) as modified_at,
               c.name as company_name, c.gstin as company_gstin, c.logo_data as company_logo
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE u.id = ${user.id}
      `;

      if (rows.length === 0) {
        return res.status(404).json({ error: "User profile not found" });
      }

      const userProfile = rows[0];

      // Check if SMTP is configured for this company/user (or fallback info@inspenox.in / Inspenox mailer)
      const smtp = await getSmtpConfigForCompany(sql, userProfile.company_id, userProfile.id);
      const [fallbackGmail, infoSmtp] = smtp
        ? [null, null]
        : await Promise.all([
            getInspenoxGmailConfig(sql).catch(() => null),
            getInfoInspenoxSmtpConfig(sql).catch(() => null)
          ]);
      const emailConfig = {
        has_smtp: Boolean(smtp),
        has_fallback_mailer: Boolean((fallbackGmail && fallbackGmail.pass) || infoSmtp),
        has_info_inspenox: Boolean(infoSmtp),
        smtp_host: smtp ? smtp.smtp_host : null,
        from_email: smtp ? maskEmail(smtp.from_email) : null,
        from_name: smtp ? (smtp.from_name || smtp.profile_name) : null
      };

      return res.status(200).json({
        success: true,
        user: userProfile,
        email_config: emailConfig
      });
    }

    // ═══════════════ 2. UPDATE PROFILE ═══════════════
    else if (action === "update-profile") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

      const { full_name, email, phone } = req.body;

      const cleanFullName = full_name ? full_name.trim() : null;
      const cleanEmail = email ? email.trim().toLowerCase() : null;
      const cleanPhone = phone ? phone.trim() : null;

      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: "Please enter a valid email address." });
      }

      // Check if email already used by another user
      if (cleanEmail) {
        const existingEmail = await sql`
          SELECT id FROM users 
          WHERE LOWER(TRIM(email)) = ${cleanEmail} AND id != ${user.id}
        `;
        if (existingEmail.length > 0) {
          return res.status(400).json({ error: "This email address is already associated with another user account." });
        }
      }

      const updated = await sql`
        UPDATE users SET
          full_name = ${cleanFullName},
          email = ${cleanEmail},
          phone = ${cleanPhone}
        WHERE id = ${user.id}
        RETURNING id, username, full_name, email, phone, role, company_id
      `;

      // If user is linked to employee record, keep employee contact in sync
      if (user.employee_id) {
        try {
          await sql`
            UPDATE employees SET
              name = COALESCE(${cleanFullName}, name),
              email = COALESCE(${cleanEmail}, email),
              phone = COALESCE(${cleanPhone}, phone)
            WHERE id = ${user.employee_id}
            RETURNING id
          `;
        } catch (_) {}
      }

      // Audit log
      try {
        await sql`
          INSERT INTO audit_logs (company_id, user_id, action, module, entity, record_id)
          VALUES (${user.company_id}, ${user.id}, 'update_profile', 'settings', 'users', ${user.id})
        `;
      } catch (_) {}

      await safeEmitNotification(sql, {
        companyId: user.company_id,
        targetUserIds: [user.id],
        includeSuperadmins: false,
        excludeActor: false,
        actorUser: user,
        priority: "low",
        module: "general",
        category: "profile_updated",
        icon: "👤",
        title: "Profile Details Updated",
        message: "Your personal contact details and email settings have been saved.",
        targetRoute: "gen_settings"
      });

      return res.status(200).json({
        success: true,
        user: updated[0],
        message: "Profile updated successfully!"
      });
    }

    // ═══════════════ 3. SEND PASSWORD RESET OTP ═══════════════
    else if (action === "send-otp") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

      const userRows = await sql`
        SELECT u.id, u.username, u.full_name, u.email, u.company_id,
               c.name as company_name, c.logo_data as company_logo
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE u.id = ${user.id}
      `;

      if (userRows.length === 0) return res.status(404).json({ error: "User not found" });
      const curUser = userRows[0];

      if (!curUser.email || !curUser.email.trim()) {
        return res.status(400).json({
          error: "No email address found on your profile. Please add and save your email in the Profile section above first."
        });
      }

      const targetEmail = curUser.email.trim();

      // Invalidate existing unused OTPs for this user
      await sql`UPDATE password_reset_otps SET is_used = true WHERE user_id = ${user.id} AND is_used = false`;

      // Generate 6-digit cryptographically secure OTP
      const otpCode = generateSecureOtp(6);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

      await sql`
        INSERT INTO password_reset_otps (user_id, email, otp_code, attempts, expires_at, is_used)
        VALUES (${user.id}, ${targetEmail}, ${otpCode}, 0, ${expiresAt}, false)
      `;

      try {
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

        return res.status(200).json({
          success: true,
          message: `OTP sent successfully to ${maskEmail(targetEmail)}${viaNote}! Check your inbox/spam folder.`,
          masked_email: maskEmail(targetEmail),
          failover_used: Boolean(mailOut?.failover_used),
          mailer: mailOut?.mailer || null
        });
      } catch (mailErr) {
        console.error("Email send error:", mailErr);
        const statusCode = mailErr.code === "SMTP_NOT_CONFIGURED" ? 400 : (mailErr.quota_exceeded ? 429 : 500);
        return res.status(statusCode).json({
          error: `Failed to send email OTP: ${mailErr.message}. Please verify SMTP / mail configuration.`,
          quota_exceeded: Boolean(mailErr.quota_exceeded)
        });
      }
    }

    // ═══════════════ 4. VERIFY OTP & RESET PASSWORD ═══════════════
    else if (action === "reset-password-otp") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

      const { otp_code, new_password, confirm_password } = req.body;

      const cleanOtp = (otp_code || '').toString().trim();
      if (!cleanOtp) {
        return res.status(400).json({ error: "Please enter the 6-digit verification code (OTP)." });
      }

      if (!new_password || !confirm_password) {
        return res.status(400).json({ error: "Please enter your new password and confirmation." });
      }

      if (new_password.length < 6) {
        return res.status(400).json({ error: "New password must be at least 6 characters long." });
      }

      // Two-time confirmation check as requested
      if (new_password !== confirm_password) {
        return res.status(400).json({ error: "New password and Confirm password do not match. Please re-enter." });
      }

      // Check active OTP in DB (with brute-force attempt limit)
      const otpRows = await sql`
        SELECT * FROM password_reset_otps
        WHERE user_id = ${user.id}
          AND is_used = false
        ORDER BY id DESC
        LIMIT 1
      `;

      if (otpRows.length === 0) {
        return res.status(400).json({ error: "No active OTP request found. Please click 'Send OTP' to receive a new code." });
      }

      const otpRecord = otpRows[0];
      const now = new Date();
      if (new Date(otpRecord.expires_at) < now) {
        await sql`UPDATE password_reset_otps SET is_used = true WHERE id = ${otpRecord.id}`;
        return res.status(400).json({ error: "This OTP code has expired. Please click 'Send OTP' to receive a new code." });
      }

      const curAttempts = parseInt(otpRecord.attempts, 10) || 0;
      if (curAttempts >= 5) {
        await sql`UPDATE password_reset_otps SET is_used = true WHERE id = ${otpRecord.id}`;
        return res.status(429).json({ error: "Too many wrong OTP attempts. Please request a fresh OTP." });
      }

      if (otpRecord.otp_code !== cleanOtp) {
        const nextAttempts = curAttempts + 1;
        await sql`
          UPDATE password_reset_otps
          SET attempts = ${nextAttempts}, is_used = ${nextAttempts >= 5}
          WHERE id = ${otpRecord.id}
        `;
        return res.status(400).json({ error: `Invalid OTP code (${5 - nextAttempts} attempt(s) remaining). Please enter the correct code or request a new one.` });
      }

      // Hash password and update user
      const hash = await bcrypt.hash(new_password, 10);
      await sql`UPDATE users SET password_hash = ${hash}, session_version = COALESCE(session_version, 1) + 1 WHERE id = ${user.id} RETURNING id`.catch(async () => {
        await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${user.id} RETURNING id`;
      });
      await revokeUserSessions(sql, user.id, { bumpVersion: true });

      // Mark OTP as used
      await sql`UPDATE password_reset_otps SET is_used = true WHERE id = ${otpRecord.id}`;

      // Audit log
      try {
        await sql`
          INSERT INTO audit_logs (company_id, user_id, action, module, entity, record_id)
          VALUES (${user.company_id}, ${user.id}, 'password_reset_otp', 'settings', 'users', ${user.id})
        `;
      } catch (_) {}

      await safeEmitNotification(sql, {
        companyId: user.company_id,
        targetUserIds: [user.id],
        includeSuperadmins: true,
        securityOnly: false,
        excludeActor: false,
        actorUser: user,
        priority: "high",
        module: "security",
        category: "password_reset_otp",
        icon: "🔐",
        title: `Password Reset via OTP (${user.username})`,
        message: `Account password for @${user.username} was reset using Email OTP verification.`,
        targetRoute: "gen_security"
      });

      return res.status(200).json({
        success: true,
        message: "Password reset successfully! You can now use your new password."
      });
    }

    // ═══════════════ 5. SUPERADMIN: LIST ALL USERS ═══════════════
    else if (action === "admin-users-list") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Access denied. Only Superadmin can manage other user accounts." });
      }

      const pg = parsePaginationParams(req, 10);
      const searchQ = normalizeSearchQuery(req);
      const searchPat = searchQ ? `%${searchQ}%` : null;
      const compParam = req.query.company_id;
      const filterByComp = Boolean(compParam && compParam !== "all");
      const cId = filterByComp ? parseInt(compParam, 10) : null;

      let totalCount = 0;
      if (pg.isPaged) {
        const cntRows = await sql`
          SELECT COUNT(*)::int as total
          FROM users u
          LEFT JOIN companies c ON u.company_id = c.id
          WHERE (${!filterByComp} OR u.company_id = ${cId})
            AND (
              ${searchPat === null}
              OR COALESCE(u.username, '') ILIKE ${searchPat}
              OR COALESCE(u.full_name, '') ILIKE ${searchPat}
              OR COALESCE(u.email, '') ILIKE ${searchPat}
              OR COALESCE(u.phone, '') ILIKE ${searchPat}
              OR COALESCE(u.role, '') ILIKE ${searchPat}
              OR COALESCE(c.name, '') ILIKE ${searchPat}
            )
        `;
        totalCount = cntRows[0]?.total || 0;
      }

      const rows = await sql`
        SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.company_id,
               u.employee_id, u.is_active, u.created_at, u.last_login_at,
               u.modified_by,
               COALESCE(NULLIF(CASE WHEN u.modified_by_name ~ '^User #[0-9]+$' THEN NULL ELSE TRIM(u.modified_by_name) END, ''), u_mod.username) as modified_by_name,
               COALESCE(u.modified_at, u.created_at) as modified_at,
               c.name as company_name, c.gstin as company_gstin
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        LEFT JOIN users u_mod ON u_mod.id = u.modified_by
        WHERE (${!filterByComp} OR u.company_id = ${cId})
          AND (
            ${searchPat === null}
            OR COALESCE(u.username, '') ILIKE ${searchPat}
            OR COALESCE(u.full_name, '') ILIKE ${searchPat}
            OR COALESCE(u.email, '') ILIKE ${searchPat}
            OR COALESCE(u.phone, '') ILIKE ${searchPat}
            OR COALESCE(u.role, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
        ORDER BY u.id DESC
        LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
      `;

      return res.status(200).json({
        success: true,
        users: rows,
        pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
      });
    }

    // ═══════════════ 6. SUPERADMIN: UPDATE ANOTHER USER PROFILE ═══════════════
    else if (action === "admin-update-user") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Access denied. Only Superadmin can manage other user accounts." });
      }

      const { user_id, full_name, username, email, phone, role, company_id, is_active } = req.body;
      const targetId = parseInt(user_id);
      if (!targetId) return res.status(400).json({ error: "User ID required" });

      const cleanUsername = username ? username.trim() : null;
      const cleanFullName = full_name ? full_name.trim() : null;
      const cleanEmail = email ? email.trim().toLowerCase() : null;
      const cleanPhone = phone ? phone.trim() : null;

      if (cleanUsername) {
        const dupUser = await sql`
          SELECT id FROM users WHERE LOWER(username) = LOWER(${cleanUsername}) AND id != ${targetId}
        `;
        if (dupUser.length > 0) return res.status(400).json({ error: "Username already taken." });
      }

      if (cleanEmail) {
        const dupEmail = await sql`
          SELECT id FROM users WHERE LOWER(TRIM(email)) = ${cleanEmail} AND id != ${targetId}
        `;
        if (dupEmail.length > 0) return res.status(400).json({ error: "Email already in use by another user." });
      }

      const targetCompany = (role === "superadmin") ? null : (company_id ? parseInt(company_id) : null);

      const updated = await sql`
        UPDATE users SET
          username = COALESCE(${cleanUsername}, username),
          full_name = ${cleanFullName},
          email = ${cleanEmail},
          phone = ${cleanPhone},
          role = COALESCE(${role}, role),
          company_id = ${targetCompany},
          is_active = COALESCE(${is_active !== undefined ? Boolean(is_active) : null}, is_active)
        WHERE id = ${targetId}
        RETURNING id, username, full_name, email, phone, role, company_id, is_active
      `;

      return res.status(200).json({
        success: true,
        user: updated[0],
        message: "User profile updated successfully!"
      });
    }

    // ═══════════════ 7. SUPERADMIN: DIRECT PASSWORD RESET (2-TIME CONFIRMATION) ═══════════════
    else if (action === "admin-reset-password") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Access denied. Only Superadmin can reset user passwords." });
      }

      const { target_user_id, new_password, confirm_password } = req.body;
      const targetId = parseInt(target_user_id);
      if (!targetId) return res.status(400).json({ error: "Target User ID required." });

      if (!new_password || !confirm_password) {
        return res.status(400).json({ error: "New password and Confirmation password are both required." });
      }

      if (new_password.length < 6) {
        return res.status(400).json({ error: "Password must be at least 6 characters long." });
      }

      if (new_password !== confirm_password) {
        return res.status(400).json({ error: "New password and Confirm password do not match." });
      }

      const hash = await bcrypt.hash(new_password, 10);
      await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${targetId} RETURNING id`;
      await revokeUserSessions(sql, targetId, { bumpVersion: true });

      await safeEmitNotification(sql, {
        companyId: null,
        targetUserIds: [targetId],
        includeSuperadmins: true,
        excludeActor: false,
        actorUser: user,
        priority: "high",
        module: "security",
        category: "admin_password_reset",
        icon: "🔑",
        title: "Account Password Reset by Superadmin",
        message: `Password for user #${targetId} was updated directly by Superadmin @${user.username}.`,
        targetRoute: "sa_users"
      });

      return res.status(200).json({
        success: true,
        message: "Password updated successfully for the user!"
      });
    }

    // ═══════════════ 8. SUPERADMIN: TRIGGER USER OTP RESET EMAIL ═══════════════
    else if (action === "admin-send-user-otp") {
      if (user.role !== "superadmin") {
        return res.status(403).json({ error: "Access denied." });
      }

      const { target_user_id } = req.body;
      const targetId = parseInt(target_user_id);
      if (!targetId) return res.status(400).json({ error: "Target User ID required." });

      const targetRows = await sql`
        SELECT u.id, u.username, u.full_name, u.email, u.company_id,
               c.name as company_name
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE u.id = ${targetId}
      `;
      if (targetRows.length === 0) return res.status(404).json({ error: "Target user not found." });
      const targetUser = targetRows[0];

      if (!targetUser.email) {
        return res.status(400).json({ error: "User does not have an email address registered." });
      }

      const otpCode = generateSecureOtp(6);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      await sql`UPDATE password_reset_otps SET is_used = true WHERE user_id = ${targetId} AND is_used = false`;
      await sql`
        INSERT INTO password_reset_otps (user_id, email, otp_code, attempts, expires_at, is_used)
        VALUES (${targetId}, ${targetUser.email}, ${otpCode}, 0, ${expiresAt}, false)
      `;

      try {
        const mailOut = await sendPasswordResetOtpMail(sql, {
          companyId: targetUser.company_id,
          userId: targetUser.id,
          username: targetUser.username,
          fullName: targetUser.full_name,
          companyName: targetUser.company_name,
          targetEmail: targetUser.email,
          otpCode
        });

        const viaNote = mailOut?.failover_used && mailOut?.profile_name
          ? ` (via ${mailOut.profile_name})`
          : "";

        return res.status(200).json({
          success: true,
          message: `OTP successfully emailed to ${maskEmail(targetUser.email)}${viaNote}!`,
          failover_used: Boolean(mailOut?.failover_used),
          mailer: mailOut?.mailer || null
        });
      } catch (mailErr) {
        const statusCode = mailErr.code === "SMTP_NOT_CONFIGURED" ? 400 : (mailErr.quota_exceeded ? 429 : 500);
        return res.status(statusCode).json({
          error: `Failed to send OTP email: ${mailErr.message}`,
          quota_exceeded: Boolean(mailErr.quota_exceeded)
        });
      }
    }

    else {
      return res.status(400).json({ error: "Unknown settings action requested." });
    }
  } catch (err) {
    console.error("Settings handler error:", err);
    const details = buildSafeErrorDetails(err);
    return res.status(500).json({ error: "Settings server error", ...(details ? { details } : {}) });
  }
}

async function buildOrderedSmtpAttempts(sql, companyId, userId = null, preferredSmtpId = null) {
  const [primarySmtp, allRowsRaw, infoSmtp, gmailCfg] = await Promise.all([
    getSmtpConfigForCompany(sql, companyId, userId, preferredSmtpId),
    sql`
      SELECT * FROM smtp_settings
      WHERE NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
        AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
      ORDER BY is_default DESC, id ASC
    `.catch(() => []),
    getInfoInspenoxSmtpConfig(sql).catch(() => null),
    getInspenoxGmailConfig(sql).catch(() => null)
  ]);

  const attempts = [];
  const seenKeys = new Set();

  const pushSmtpCandidate = (row, mailerKind = "erp_smtp") => {
    if (!hasUsableSmtpConfig(row)) return;
    const tOpts = buildSmtpTransportOptions(row);
    const key = makeMailerCooldownKey(tOpts.host, tOpts.auth.user);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    attempts.push({
      kind: mailerKind,
      row,
      tOpts,
      inCooldown: isMailerInQuotaCooldown(tOpts.host, tOpts.auth.user)
    });
  };

  // 1. Primary SMTP resolved for company / user / explicit SMTP ID (prefer non-inspenox@gmail when primary)
  if (primarySmtp) {
    const pEmail = String(primarySmtp.smtp_user || primarySmtp.from_email || "").trim().toLowerCase();
    const pKind = pEmail === INFO_INSPENOX_EMAIL ? "info_inspenox_smtp" : "erp_smtp";
    pushSmtpCandidate(primarySmtp, pKind);
  }

  // 2. Prioritize info@inspenox.in SMTP (DB or env), then other configured Company non-Gmail SMTPs, then other Company SMTPs
  const sortedCompanyBackups = [...(allRowsRaw || [])]
    .filter((r) => hasUsableSmtpConfig(r))
    .sort((a, b) => {
      const aAuth = String(a.smtp_user || a.from_email || "").trim().toLowerCase();
      const bAuth = String(b.smtp_user || b.from_email || "").trim().toLowerCase();
      const aPrimaryGmail = aAuth === PRIMARY_INSPENOX_GMAIL ? 1 : 0;
      const bPrimaryGmail = bAuth === PRIMARY_INSPENOX_GMAIL ? 1 : 0;
      if (aPrimaryGmail !== bPrimaryGmail) return aPrimaryGmail - bPrimaryGmail;

      const aInfo = (aAuth === INFO_INSPENOX_EMAIL || String(a.from_email || "").trim().toLowerCase() === INFO_INSPENOX_EMAIL) ? 0 : 1;
      const bInfo = (bAuth === INFO_INSPENOX_EMAIL || String(b.from_email || "").trim().toLowerCase() === INFO_INSPENOX_EMAIL) ? 0 : 1;
      if (aInfo !== bInfo) return aInfo - bInfo;

      const aGmail = isGmailHostOrEmail(a.smtp_host, a.from_email) ? 1 : 0;
      const bGmail = isGmailHostOrEmail(b.smtp_host, b.from_email) ? 1 : 0;
      if (aGmail !== bGmail) return aGmail - bGmail;

      if (Boolean(b.is_default) !== Boolean(a.is_default)) return b.is_default ? 1 : -1;
      return Number(a.id || 0) - Number(b.id || 0);
    });

  if (infoSmtp) {
    pushSmtpCandidate(infoSmtp, "info_inspenox_smtp");
  }
  for (const r of sortedCompanyBackups) {
    const rAuth = String(r.smtp_user || r.from_email || "").trim().toLowerCase();
    const kind = rAuth === INFO_INSPENOX_EMAIL ? "info_inspenox_smtp"
      : (rAuth === PRIMARY_INSPENOX_GMAIL ? "inspenox_gmail" : "company_smtp");
    if (kind !== "inspenox_gmail") {
      pushSmtpCandidate(r, kind);
    }
  }

  // 3. Fallback to inspenox@gmail.com only AFTER info@inspenox.in & Company SMTPs (or as primary when none are configured)
  if (gmailCfg && gmailCfg.pass) {
    const senderEmail = String(gmailCfg.user || PRIMARY_INSPENOX_GMAIL).trim() || PRIMARY_INSPENOX_GMAIL;
    pushSmtpCandidate({
      id: null,
      profile_name: senderEmail,
      smtp_host: "smtp.gmail.com",
      smtp_port: 465,
      smtp_secure: "ssl",
      smtp_user: senderEmail,
      smtp_password: gmailCfg.pass,
      from_email: senderEmail,
      from_name: ""
    }, "inspenox_gmail");
  }

  // Run healthy candidates first; keep any cooldown candidates out unless no healthy candidate existed at all
  const healthy = attempts.filter((a) => !a.inCooldown);
  return {
    candidates: healthy.length > 0 ? healthy : [],
    skippedCooldown: attempts.filter((a) => a.inCooldown),
    hasAnyConfigured: attempts.length > 0
  };
}

async function sendErpMailWithFallback(sql, {
  companyId = null,
  userId = null,
  smtpId: preferredSmtpId = null,
  fromLabel = "Business ERP",
  to,
  bcc = null,
  subject,
  html,
  text,
  logSubject = null,
  logBodyText = null,
  fallbackWarnPrefix = "ERP SMTP send failed, falling back to info@inspenox.in / Company SMTP / inspenox@gmail.com:"
}) {
  const { candidates, skippedCooldown, hasAnyConfigured } = await buildOrderedSmtpAttempts(
    sql, companyId, userId, preferredSmtpId
  );
  const safeFromLabel = String(fromLabel || "Business ERP").replace(/["\r\n]+/g, "").trim() || "Business ERP";
  const bccList = Array.isArray(bcc) ? bcc.filter(Boolean) : (bcc ? [bcc] : []);
  const mailContent = {
    to,
    ...(bccList.length > 0 ? { bcc: bccList } : {}),
    subject,
    html,
    text
  };
  const allLoggedRecipients = [to, ...bccList].filter(Boolean).join(", ").slice(0, 250);

  if (!hasAnyConfigured) {
    const err = new Error("No outgoing SMTP mail server or Gmail App Password is configured. Please configure Company SMTP, info@inspenox.in SMTP, or INSPENOX_GMAIL_APP_PASSWORD.");
    err.code = "SMTP_NOT_CONFIGURED";
    throw err;
  }

  let sentVia = null;
  let fromAddr = "";
  let smtpId = null;
  let profileName = null;
  const attemptErrors = [];
  let quotaHit = skippedCooldown.length > 0;
  let primaryErrorMsg = skippedCooldown.length > 0
    ? `Daily quota cooldown active on ${skippedCooldown.map(c => c.tOpts.auth.user).join(", ")}`
    : null;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const row = cand.row;
    const cleanFromName = String(row.from_name || (cand.kind === "inspenox_gmail" || cand.kind === "info_inspenox_smtp" ? safeFromLabel : "")).replace(/["\r\n]+/g, "").trim();
    const cleanFromEmail = String(row.from_email || cand.tOpts.auth.user).trim();
    const candidateFromAddr = cleanFromName ? `"${cleanFromName}" <${cleanFromEmail}>` : cleanFromEmail;
    try {
      const transporter = nodemailer.createTransport(cand.tOpts);
      await transporter.sendMail({ from: candidateFromAddr, ...mailContent });
      sentVia = cand.kind;
      fromAddr = candidateFromAddr;
      smtpId = row.id || null;
      profileName = row.profile_name || cleanFromEmail;
      break;
    } catch (sendErr) {
      if (isDailySendingLimitError(sendErr)) {
        quotaHit = true;
        markMailerQuotaExceeded(cand.tOpts.host, cand.tOpts.auth.user);
      }
      if (!primaryErrorMsg) primaryErrorMsg = sendErr.message;
      attemptErrors.push({ from: cleanFromEmail, error: sendErr.message, isQuota: isDailySendingLimitError(sendErr) });
      console.warn(i === 0 ? fallbackWarnPrefix : `Backup SMTP failover error (${cleanFromEmail}):`, sendErr.message);
    }
  }

  if (!sentVia) {
    const errSummary = attemptErrors.length > 0
      ? attemptErrors.map((e) => `${e.from}: ${e.error}`).join("; ")
      : primaryErrorMsg || "All configured mailers are in quota cooldown";
    try {
      await sql`
        INSERT INTO email_logs (company_id, user_id, smtp_id, from_email, to_email, subject, body_text, status, error_message)
        VALUES (${companyId || null}, ${userId || null}, ${null}, ${attemptErrors[0]?.from || PRIMARY_INSPENOX_GMAIL}, ${allLoggedRecipients}, ${String(logSubject || subject || "").slice(0, 240)}, ${String(logBodyText || text || "").slice(0, 2000)}, 'failed', ${errSummary.slice(0, 1000)})
      `;
    } catch (_) {}

    const err = new Error(
      quotaHit
        ? `Gmail daily sending limit exceeded (550-5.4.5). Please configure info@inspenox.in or a Company Domain SMTP profile (Hostinger/Zoho/O365) under Marketing → Email Settings (SMTP). Details: ${errSummary}`
        : `Failed to send email (${errSummary})`
    );
    if (quotaHit) {
      err.code = "GMAIL_DAILY_LIMIT_EXCEEDED";
      err.quota_exceeded = true;
    }
    throw err;
  }

  try {
    await sql`
      INSERT INTO email_logs (company_id, user_id, smtp_id, from_email, to_email, subject, body_text, status)
      VALUES (${companyId || null}, ${userId || null}, ${smtpId}, ${fromAddr}, ${allLoggedRecipients}, ${String(logSubject || subject || "").slice(0, 240)}, ${String(logBodyText || text || "").slice(0, 2000)}, 'sent')
    `;
  } catch (_) {}

  return {
    mailer: sentVia,
    from_email: fromAddr,
    smtp_id: smtpId,
    profile_name: profileName,
    failover_used: attemptErrors.length > 0 || skippedCooldown.length > 0,
    primary_error: primaryErrorMsg
  };
}

async function sendPasswordResetOtpMail(sql, { companyId, userId, username, fullName, companyName, targetEmail, otpCode }) {
  const safeCompNameRaw = String(companyName || "").replace(/["\r\n]+/g, "").trim();
  const smtp = await getSmtpConfigForCompany(sql, companyId, userId);
  const compName = safeCompNameRaw || String(smtp?.from_name || "").replace(/["\r\n]+/g, "").trim() || "Business ERP Suite";
  const displayName = fullName || username || "User";

  const compHtml = escapeEmailHtml(compName);
  const displayHtml = escapeEmailHtml(displayName);
  const userHtml = escapeEmailHtml(username || "user");
  const otpHtml = escapeEmailHtml(otpCode);

  const htmlBody = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 24px; background: #f8fafc; color: #1e293b; }
        .card { max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); }
        .header { background: linear-gradient(135deg, #1e3a8a, #2563eb); color: #ffffff; padding: 24px 28px; text-align: center; }
        .content { padding: 28px; }
        .otp-box { background: #f1f5f9; border: 2px dashed #93c5fd; border-radius: 8px; padding: 18px; text-align: center; margin: 22px 0; }
        .otp-number { font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #1d4ed8; font-family: monospace; }
        .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px; text-align: center; font-size: 11px; color: #64748b; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <h2 style="margin:0;font-size:20px;font-weight:700;">${compHtml}</h2>
          <div style="font-size:12px;opacity:0.85;margin-top:4px;">Password Recovery &amp; Verification</div>
        </div>
        <div class="content">
          <p style="font-size:15px;margin-top:0;">Hello <strong>${displayHtml}</strong>,</p>
          <p style="font-size:13.5px;color:#475569;line-height:1.5;">
            We received a request to reset the password for account (<strong>${userHtml}</strong>). Use the verification code below:
          </p>
          <div class="otp-box">
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Your One-Time Password (OTP)</div>
            <div class="otp-number">${otpHtml}</div>
            <div style="font-size:11px;color:#dc2626;font-weight:600;margin-top:6px;">⏱️ Valid for 10 minutes only</div>
          </div>
          <p style="font-size:12.5px;color:#64748b;line-height:1.4;">
            If you did not request a password reset, please ignore this email and contact your administrator.
          </p>
        </div>
        <div class="footer">
          <p style="margin:0 0 10px 0;">Automated security email from ${compHtml} ERP.</p>
          <div style="padding-top:10px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;">
            ⚡ Powered by <a href="https://inspenox.in/products/business-suite" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:none;font-weight:700;">inspenox Business Suite</a>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  return sendErpMailWithFallback(sql, {
    companyId,
    userId,
    fromLabel: `${compName} Security`,
    to: targetEmail,
    subject: `🔐 Your Password Reset OTP: ${otpCode} — ${compName}`,
    html: htmlBody,
    text: `Your password reset OTP for ${username} is ${otpCode}. Valid for 10 minutes.`,
    logSubject: "Password Reset OTP",
    logBodyText: "OTP Code Sent",
    fallbackWarnPrefix: "ERP SMTP OTP send failed, falling back to inspenox@gmail.com:"
  });
}

module.exports = {
  handleSettings,
  ensureSettingsTables,
  maskEmail,
  escapeEmailHtml,
  hasUsableSmtpConfig,
  getSmtpConfigForCompany,
  createTransporter,
  sendErpMailWithFallback,
  sendPasswordResetOtpMail
};
