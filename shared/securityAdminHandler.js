const { parsePaginationParams, buildPaginationMeta, normalizeSearchQuery } = require("./pagination");
const { generateSecureOtp } = require("./sqlSafety");
const { setHttpOnlySecurityCookie } = require("./authSession");
const {
  ALLOWED_SECURITY_EMAILS,
  getClientIp,
  isAuthorizedSecuritySuperadmin,
  resolveSecurityOtpRecipient,
  signSecurityPageToken,
  verifySecurityPageToken,
  getInfoInspenoxSmtpConfig,
  getCompanySmtpFallbackProfiles,
  getInspenoxGmailConfig,
  sendSecurityOtpEmail,
  ensureSecurityMonitorSchema,
  getSecurityPolicy,
  logLoginAudit,
  isDailySendingLimitError
} = require("./securityMonitor");
const { safeEmitNotification } = require("./notificationCenter");

function resolveWindowHours(winStr) {
  const w = String(winStr || "24h").trim().toLowerCase();
  if (w === "1h") return 1;
  if (w === "7d") return 24 * 7;
  if (w === "30d") return 24 * 30;
  return 24;
}

async function fetchLiveUser(sql, userId) {
  const rows = await sql`
    SELECT id, username, email, role, company_id, is_active
    FROM users
    WHERE id = ${parseInt(userId, 10)}
    LIMIT 1
  `;
  return rows[0] || null;
}

async function requireInspenoxSecurityAccess(sql, user, req, res, { requireOtp = true } = {}) {
  if (!user || !user.id) {
    res.status(401).json({ error: "Unauthorized. Please log in." });
    return null;
  }
  await ensureSecurityMonitorSchema(sql);
  const dbUser = await fetchLiveUser(sql, user.id);
  if (!isAuthorizedSecuritySuperadmin(dbUser)) {
    res.status(403).json({
      error: "Access denied. Only Superadmin accounts authorized for Inspenox (info@inspenox.in / inspenox@gmail.com) can access security & server monitoring.",
      security_access_denied: true
    });
    return null;
  }
  if (requireOtp) {
    const otpSession = verifySecurityPageToken(req, dbUser.id);
    if (!otpSession) {
      res.status(403).json({
        error: "OTP verification required to access Security & Server Monitoring pages.",
        security_otp_required: true
      });
      return null;
    }
    return { dbUser, otpSession };
  }
  return { dbUser, otpSession: null };
}

async function handleSecurityAdminAction(sql, req, res, action, user) {
  // 1. Check eligibility & current OTP verification status
  if (action === "security-access-status") {
    await ensureSecurityMonitorSchema(sql);
    const dbUser = await fetchLiveUser(sql, user.id);
    const eligible = isAuthorizedSecuritySuperadmin(dbUser);
    if (!eligible) {
      return res.status(200).json({
        success: true,
        eligible: false,
        verified: false,
        reason: "Your superadmin account email is not authorized for Inspenox security pages."
      });
    }
    const profileEmail = String(dbUser.email || "").trim().toLowerCase();
    const allowedEmails = (profileEmail && ALLOWED_SECURITY_EMAILS.includes(profileEmail))
      ? ALLOWED_SECURITY_EMAILS
      : ALLOWED_SECURITY_EMAILS;
    const defaultEmail = (profileEmail && ALLOWED_SECURITY_EMAILS.includes(profileEmail))
      ? profileEmail
      : "inspenox@gmail.com";

    const otpSession = verifySecurityPageToken(req, dbUser.id);
    const [gmailCfg, infoSmtp, companyFallbacks] = await Promise.all([
      getInspenoxGmailConfig(sql),
      getInfoInspenoxSmtpConfig(sql),
      getCompanySmtpFallbackProfiles(sql)
    ]);
    const gmailOk = Boolean(gmailCfg && gmailCfg.pass);
    const infoOk = Boolean(infoSmtp);
    const companyCount = Array.isArray(companyFallbacks) ? companyFallbacks.length : 0;
    return res.status(200).json({
      success: true,
      eligible: true,
      verified: Boolean(otpSession),
      verified_email: otpSession?.email || null,
      expires_at: otpSession?.exp ? otpSession.exp * 1000 : null,
      allowed_emails: allowedEmails,
      default_email: defaultEmail,
      gmail_configured: gmailOk,
      info_inspenox_configured: infoOk,
      company_smtp_count: companyCount,
      any_mailer_configured: Boolean(gmailOk || infoOk || companyCount > 0)
    });
  }

  // 2. Send Inspenox OTP (primary: inspenox@gmail.com; failover: info@inspenox.in or Company SMTP)
  if (action === "security-otp-send") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const ctx = await requireInspenoxSecurityAccess(sql, user, req, res, { requireOtp: false });
    if (!ctx) return;

    const recipientRes = resolveSecurityOtpRecipient(ctx.dbUser, req.body?.target_email);
    if (!recipientRes.allowed) {
      return res.status(403).json({ error: recipientRes.error });
    }

    const targetEmail = recipientRes.email;
    const clientIp = getClientIp(req);
    const ua = req.headers?.["user-agent"] || "";
    const otpCode = generateSecureOtp(6);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await sql`UPDATE security_page_otps SET is_used = true WHERE user_id = ${ctx.dbUser.id} AND is_used = false`;
    await sql`
      INSERT INTO security_page_otps (user_id, target_email, otp_code, attempts, ip_address, expires_at, is_used)
      VALUES (${ctx.dbUser.id}, ${targetEmail}, ${otpCode}, 0, ${clientIp}, ${expiresAt}, false)
    `;

    let mailOut = null;
    try {
      mailOut = await sendSecurityOtpEmail(sql, targetEmail, otpCode, ctx.dbUser.username, clientIp);
    } catch (mailErr) {
      const isQuota = Boolean(mailErr.quota_exceeded || isDailySendingLimitError(mailErr));
      const statusCode = mailErr.code === "GMAIL_APP_PASSWORD_MISSING" ? 400 : (isQuota ? 429 : 500);
      return res.status(statusCode).json({
        error: mailErr.message,
        quota_exceeded: isQuota,
        gmail_app_password_missing: mailErr.code === "GMAIL_APP_PASSWORD_MISSING"
      });
    }

    const senderNote = mailOut?.failover_used
      ? ` via fallback ${mailOut.from_email}`
      : "";

    await logLoginAudit(sql, {
      userId: ctx.dbUser.id,
      usernameAttempted: ctx.dbUser.username,
      companyId: ctx.dbUser.company_id,
      role: ctx.dbUser.role,
      eventType: "otp_sent",
      ip: clientIp,
      ua,
      reason: `Security Monitor OTP sent to ${targetEmail}${senderNote}`
    });
    await safeEmitNotification(sql, {
      companyId: ctx.dbUser.company_id,
      includeSuperadmins: true,
      securityOnly: true,
      excludeActor: false,
      skipEmail: true,
      actorUser: ctx.dbUser,
      priority: "high",
      module: "security",
      category: "security_otp_sent",
      icon: "🔐",
      title: `Security Monitor OTP Requested by ${ctx.dbUser.username}`,
      message: `Verification code sent to ${targetEmail}${senderNote} from IP ${clientIp}.`,
      targetRoute: "sa_login_logs"
    });

    return res.status(200).json({
      success: true,
      sent_to: targetEmail,
      sent_from: mailOut?.from_email || "inspenox@gmail.com",
      mailer: mailOut?.mailer || "inspenox_gmail",
      failover_used: Boolean(mailOut?.failover_used),
      failover_reason: mailOut?.failover_reason || null,
      expires_in_seconds: 600,
      message: mailOut?.failover_used
        ? `Security OTP sent to ${targetEmail} via fallback sender ${mailOut.from_email} (inspenox@gmail.com limit exceeded). Valid for 10 minutes.`
        : `Security OTP sent cleanly to ${targetEmail}. Valid for 10 minutes.`
    });
  }

  // 3. Verify Inspenox OTP & issue 30-min page session token
  if (action === "security-otp-verify") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const ctx = await requireInspenoxSecurityAccess(sql, user, req, res, { requireOtp: false });
    if (!ctx) return;

    const cleanOtp = String(req.body?.otp_code || "").trim();
    if (!cleanOtp || cleanOtp.length < 4) {
      return res.status(400).json({ error: "Please enter the 6-digit OTP code." });
    }

    const clientIp = getClientIp(req);
    const ua = req.headers?.["user-agent"] || "";
    const otpRows = await sql`
      SELECT * FROM security_page_otps
      WHERE user_id = ${ctx.dbUser.id} AND is_used = false
      ORDER BY id DESC
      LIMIT 1
    `;

    if (otpRows.length === 0) {
      return res.status(400).json({ error: "No active OTP request found. Please click 'Send OTP' first." });
    }

    const otpRow = otpRows[0];
    if (new Date(otpRow.expires_at) <= new Date()) {
      await sql`UPDATE security_page_otps SET is_used = true WHERE id = ${otpRow.id}`;
      return res.status(400).json({ error: "OTP has expired. Please request a new OTP code." });
    }

    if ((parseInt(otpRow.attempts, 10) || 0) >= 5) {
      await sql`UPDATE security_page_otps SET is_used = true WHERE id = ${otpRow.id}`;
      return res.status(429).json({ error: "Too many wrong OTP attempts. Please request a fresh OTP." });
    }

    if (otpRow.otp_code !== cleanOtp) {
      const nextAtt = (parseInt(otpRow.attempts, 10) || 0) + 1;
      await sql`UPDATE security_page_otps SET attempts = ${nextAtt}, is_used = ${nextAtt >= 5} WHERE id = ${otpRow.id}`;
      await logLoginAudit(sql, {
        userId: ctx.dbUser.id,
        usernameAttempted: ctx.dbUser.username,
        companyId: ctx.dbUser.company_id,
        role: ctx.dbUser.role,
        eventType: "otp_failed",
        ip: clientIp,
        ua,
        reason: `Wrong Security Page OTP (${nextAtt}/5)`
      });
      return res.status(400).json({ error: `Invalid OTP code (${5 - nextAtt} attempt(s) left).` });
    }

    await sql`UPDATE security_page_otps SET is_used = true WHERE id = ${otpRow.id}`;
    const securityToken = signSecurityPageToken(ctx.dbUser, otpRow.target_email, req);
    setHttpOnlySecurityCookie(res, req, securityToken, 1800);
    const wantsCookieOnly = String(req.headers?.["x-erp-session-mode"] || "").toLowerCase() === "httponly";

    await logLoginAudit(sql, {
      userId: ctx.dbUser.id,
      usernameAttempted: ctx.dbUser.username,
      companyId: ctx.dbUser.company_id,
      role: ctx.dbUser.role,
      eventType: "otp_verified",
      ip: clientIp,
      ua,
      reason: `Unlocked Security Pages via ${otpRow.target_email}`
    });

    return res.status(200).json({
      success: true,
      ...(wantsCookieOnly ? { cookie_auth: true } : { security_token: securityToken }),
      verified_email: otpRow.target_email,
      expires_in_seconds: 1800,
      message: "Security & Server Monitoring pages unlocked."
    });
  }

  // ═══════════════ ALL REMAINING ACTIONS REQUIRE VERIFIED OTP TOKEN ═══════════════
  const secCtx = await requireInspenoxSecurityAccess(sql, user, req, res, { requireOtp: true });
  if (!secCtx) return;

  // 4. Page 1: Login Logs Summary + Policy
  if (action === "security-logs-summary") {
    const policy = await getSecurityPolicy(sql);
    const statsRows = await sql`
      SELECT
        COUNT(*)::int AS total_events,
        COUNT(*) FILTER (WHERE event_type = 'login_success' AND created_at >= NOW() - INTERVAL '24 hours')::int AS success_24h,
        COUNT(*) FILTER (WHERE event_type = 'login_failed' AND created_at >= NOW() - INTERVAL '24 hours')::int AS failed_24h,
        COUNT(*) FILTER (WHERE event_type IN ('login_blocked', 'ip_blocked') AND created_at >= NOW() - INTERVAL '24 hours')::int AS blocked_events_24h,
        COUNT(DISTINCT ip_address) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS unique_ips_24h
      FROM login_audit_logs
    `;
    const blkRows = await sql`
      SELECT COUNT(*)::int AS active_blocked_count
      FROM ip_login_blocks
      WHERE is_blocked = true AND (blocked_until IS NULL OR blocked_until > NOW())
    `;
    return res.status(200).json({
      success: true,
      policy,
      summary: {
        ...(statsRows[0] || {}),
        active_blocked_count: blkRows[0]?.active_blocked_count || 0
      }
    });
  }

  // 5. Page 1: Paginated Login & Security Audit Logs
  if (action === "security-logs-list") {
    const pg = parsePaginationParams(req, 10);
    const searchQ = normalizeSearchQuery(req);
    const searchPat = searchQ ? `%${searchQ}%` : null;
    const eventType = String(req.query.event_type || "all").trim();
    const eventFilter = (eventType && eventType !== "all") ? eventType : null;
    const fromDate = String(req.query.from_date || "").trim() || null;
    const toDate = String(req.query.to_date || "").trim() || null;

    let totalCount = 0;
    if (pg.isPaged) {
      const cntRows = await sql`
        SELECT COUNT(*)::int AS total
        FROM login_audit_logs l
        LEFT JOIN companies c ON l.company_id = c.id
        WHERE (${eventFilter === null} OR l.event_type = ${eventFilter})
          AND (${fromDate === null} OR l.created_at::date >= ${fromDate}::date)
          AND (${toDate === null} OR l.created_at::date <= ${toDate}::date)
          AND (
            ${searchPat === null}
            OR COALESCE(l.username_attempted, '') ILIKE ${searchPat}
            OR COALESCE(l.ip_address, '') ILIKE ${searchPat}
            OR COALESCE(l.device_summary, '') ILIKE ${searchPat}
            OR COALESCE(l.failure_reason, '') ILIKE ${searchPat}
            OR COALESCE(l.role, '') ILIKE ${searchPat}
            OR COALESCE(c.name, '') ILIKE ${searchPat}
          )
      `;
      totalCount = cntRows[0]?.total || 0;
    }

    const rows = await sql`
      SELECT l.*,
             c.name AS company_name,
             EXISTS (
               SELECT 1 FROM ip_login_blocks b
               WHERE b.ip_address = l.ip_address
                 AND b.is_blocked = true
                 AND (b.blocked_until IS NULL OR b.blocked_until > NOW())
             ) AS ip_currently_blocked
      FROM login_audit_logs l
      LEFT JOIN companies c ON l.company_id = c.id
      WHERE (${eventFilter === null} OR l.event_type = ${eventFilter})
        AND (${fromDate === null} OR l.created_at::date >= ${fromDate}::date)
        AND (${toDate === null} OR l.created_at::date <= ${toDate}::date)
        AND (
          ${searchPat === null}
          OR COALESCE(l.username_attempted, '') ILIKE ${searchPat}
          OR COALESCE(l.ip_address, '') ILIKE ${searchPat}
          OR COALESCE(l.device_summary, '') ILIKE ${searchPat}
          OR COALESCE(l.failure_reason, '') ILIKE ${searchPat}
          OR COALESCE(l.role, '') ILIKE ${searchPat}
          OR COALESCE(c.name, '') ILIKE ${searchPat}
        )
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
    `;

    return res.status(200).json({
      success: true,
      logs: rows,
      pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
    });
  }

  // 6. Page 1: Paginated Blocked IPs & Failed Counters
  if (action === "security-blocked-list") {
    const pg = parsePaginationParams(req, 10);
    const searchQ = normalizeSearchQuery(req);
    const searchPat = searchQ ? `%${searchQ}%` : null;
    const onlyBlocked = String(req.query.only_blocked || "1") !== "0";

    let totalCount = 0;
    if (pg.isPaged) {
      const cntRows = await sql`
        SELECT COUNT(*)::int AS total
        FROM ip_login_blocks b
        WHERE (
          (${onlyBlocked} AND b.is_blocked = true AND (b.blocked_until IS NULL OR b.blocked_until > NOW()))
          OR (${!onlyBlocked} AND (b.is_blocked = true OR b.failed_attempts > 0))
        )
          AND (
            ${searchPat === null}
            OR COALESCE(b.ip_address, '') ILIKE ${searchPat}
            OR COALESCE(b.last_username, '') ILIKE ${searchPat}
            OR COALESCE(b.username_key, '') ILIKE ${searchPat}
            OR COALESCE(b.block_reason, '') ILIKE ${searchPat}
          )
      `;
      totalCount = cntRows[0]?.total || 0;
    }

    const rows = await sql`
      SELECT b.*, u.username AS unblocked_by_name
      FROM ip_login_blocks b
      LEFT JOIN users u ON b.unblocked_by = u.id
      WHERE (
        (${onlyBlocked} AND b.is_blocked = true AND (b.blocked_until IS NULL OR b.blocked_until > NOW()))
        OR (${!onlyBlocked} AND (b.is_blocked = true OR b.failed_attempts > 0))
      )
        AND (
          ${searchPat === null}
          OR COALESCE(b.ip_address, '') ILIKE ${searchPat}
          OR COALESCE(b.last_username, '') ILIKE ${searchPat}
          OR COALESCE(b.username_key, '') ILIKE ${searchPat}
          OR COALESCE(b.block_reason, '') ILIKE ${searchPat}
        )
      ORDER BY b.is_blocked DESC, b.last_attempt_at DESC, b.id DESC
      LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
    `;

    return res.status(200).json({
      success: true,
      blocks: rows,
      pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
    });
  }

  // 7. Page 1: Save Failed-Login Lockout Policy
  if (action === "security-policy-save") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const enabled = req.body?.login_protection_enabled !== false && req.body?.login_protection_enabled !== "false";
    const maxAttempts = Math.min(50, Math.max(2, parseInt(req.body?.max_wrong_attempts, 10) || 5));
    const scope = req.body?.lockout_scope === "ip_and_user" ? "ip_and_user" : "ip_only";
    const autoUnlock = Math.min(43200, Math.max(0, parseInt(req.body?.auto_unlock_minutes, 10) || 0));

    await sql`
      UPDATE security_settings
      SET login_protection_enabled = ${enabled},
          max_wrong_attempts = ${maxAttempts},
          lockout_scope = ${scope},
          auto_unlock_minutes = ${autoUnlock},
          updated_by = ${secCtx.dbUser.id},
          updated_at = NOW()
      WHERE id = 1
    `;

    await logLoginAudit(sql, {
      userId: secCtx.dbUser.id,
      usernameAttempted: secCtx.dbUser.username,
      companyId: secCtx.dbUser.company_id,
      role: secCtx.dbUser.role,
      eventType: "policy_updated",
      ip: getClientIp(req),
      ua: req.headers?.["user-agent"] || "",
      reason: `Lockout: ${enabled ? "ON" : "OFF"}, Max: ${maxAttempts}, Scope: ${scope}, AutoUnlock: ${autoUnlock}m`
    });

    return res.status(200).json({
      success: true,
      policy: {
        login_protection_enabled: enabled,
        max_wrong_attempts: maxAttempts,
        lockout_scope: scope,
        auto_unlock_minutes: autoUnlock
      },
      message: "Login protection policy updated successfully!"
    });
  }

  // 8. Page 1: Unblock IP / Account
  if (action === "security-ip-unblock") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const blockId = req.body?.id || req.query?.id;
    const ipAddr = String(req.body?.ip_address || req.query?.ip_address || "").trim();
    if (!blockId && !ipAddr) {
      return res.status(400).json({ error: "Block ID or IP address required to unblock." });
    }

    let affectedIp = ipAddr;
    if (blockId) {
      const targetRows = await sql`SELECT ip_address FROM ip_login_blocks WHERE id = ${parseInt(blockId, 10)}`;
      if (targetRows[0]?.ip_address) affectedIp = targetRows[0].ip_address;
      await sql`
        UPDATE ip_login_blocks
        SET is_blocked = false, failed_attempts = 0, blocked_until = NULL, unblocked_at = NOW(), unblocked_by = ${secCtx.dbUser.id}
        WHERE id = ${parseInt(blockId, 10)}
      `;
    } else {
      await sql`
        UPDATE ip_login_blocks
        SET is_blocked = false, failed_attempts = 0, blocked_until = NULL, unblocked_at = NOW(), unblocked_by = ${secCtx.dbUser.id}
        WHERE ip_address = ${ipAddr}
      `;
    }

    await logLoginAudit(sql, {
      userId: secCtx.dbUser.id,
      usernameAttempted: secCtx.dbUser.username,
      companyId: secCtx.dbUser.company_id,
      role: secCtx.dbUser.role,
      eventType: "unblocked",
      ip: affectedIp || getClientIp(req),
      ua: req.headers?.["user-agent"] || "",
      reason: `Unblocked IP ${affectedIp || blockId} by ${secCtx.dbUser.username}`
    });
    await safeEmitNotification(sql, {
      companyId: secCtx.dbUser.company_id,
      includeSuperadmins: true,
      securityOnly: true,
      excludeActor: true,
      actorUser: secCtx.dbUser,
      priority: "high",
      module: "security",
      category: "ip_unblocked",
      icon: "🔓",
      title: `IP Unblocked: ${affectedIp || blockId}`,
      message: `${secCtx.dbUser.username} unblocked IP ${affectedIp || blockId} for login access.`,
      targetRoute: "sa_login_logs"
    });

    return res.status(200).json({
      success: true,
      message: `Unblocked ${affectedIp || "entry"} cleanly. Login access restored.`
    });
  }

  // 9. Page 1 / Page 2: Manual Block IP
  if (action === "security-ip-block") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const ipAddr = String(req.body?.ip_address || "").trim().slice(0, 75);
    const reason = String(req.body?.reason || "Manually blocked by Superadmin").trim().slice(0, 240);
    if (!ipAddr || ipAddr === "unknown") {
      return res.status(400).json({ error: "Valid IP address is required." });
    }

    const blockKey = `${ipAddr}::__any__`.slice(0, 310);
    await sql`
      INSERT INTO ip_login_blocks (
        block_key, ip_address, username_key, failed_attempts, is_blocked,
        block_reason, blocked_at, blocked_until, last_attempt_at
      ) VALUES (
        ${blockKey}, ${ipAddr}, '__any__', 0, true, ${reason}, NOW(), NULL, NOW()
      )
      ON CONFLICT (block_key) DO UPDATE SET
        is_blocked = true,
        block_reason = ${reason},
        blocked_at = NOW(),
        blocked_until = NULL
    `;

    await logLoginAudit(sql, {
      userId: secCtx.dbUser.id,
      usernameAttempted: secCtx.dbUser.username,
      companyId: secCtx.dbUser.company_id,
      role: secCtx.dbUser.role,
      eventType: "ip_blocked",
      ip: ipAddr,
      ua: req.headers?.["user-agent"] || "",
      reason
    });
    await safeEmitNotification(sql, {
      companyId: secCtx.dbUser.company_id,
      includeSuperadmins: true,
      securityOnly: true,
      excludeActor: true,
      actorUser: secCtx.dbUser,
      priority: "critical",
      module: "security",
      category: "ip_blocked_manual",
      icon: "⛔",
      title: `IP Manually Blocked: ${ipAddr}`,
      message: `${secCtx.dbUser.username} blocked IP ${ipAddr}. Reason: ${reason}`,
      targetRoute: "sa_login_logs"
    });

    return res.status(200).json({
      success: true,
      message: `IP ${ipAddr} blocked successfully.`
    });
  }

  // 10. Page 2: Server & Optimization Summary Dashboard Metrics
  if (action === "security-server-summary") {
    const windowHours = resolveWindowHours(req.query.window);
    const kpiRows = await sql`
      SELECT
        COUNT(*)::int AS total_requests,
        COUNT(*) FILTER (WHERE status_code >= 200 AND status_code < 400)::int AS success_count,
        COUNT(*) FILTER (WHERE status_code >= 400 AND status_code < 500)::int AS client_4xx_count,
        COUNT(*) FILTER (WHERE status_code >= 500)::int AS server_5xx_count,
        COUNT(*) FILTER (WHERE status_code IN (401, 403, 429))::int AS security_reject_count,
        COALESCE(ROUND(AVG(duration_ms))::int, 0) AS avg_duration_ms,
        COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)::int, 0) AS p95_duration_ms,
        COALESCE(MAX(duration_ms)::int, 0) AS max_duration_ms,
        COALESCE(ROUND(AVG(db_ms))::int, 0) AS avg_db_ms,
        COALESCE(SUM(query_count)::bigint, 0)::bigint AS total_queries,
        COALESCE(ROUND(AVG(query_count), 1), 0)::numeric AS avg_queries_per_req,
        COALESCE(SUM(response_bytes)::bigint, 0)::bigint AS total_response_bytes,
        COALESCE(ROUND(AVG(response_bytes))::bigint, 0)::bigint AS avg_response_bytes
      FROM server_request_metrics
      WHERE created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
    `;

    const secRows = await sql`
      SELECT
        COUNT(*) FILTER (WHERE event_type = 'login_failed')::int AS failed_logins_window,
        COUNT(*) FILTER (WHERE event_type IN ('login_blocked', 'ip_blocked'))::int AS blocked_attempts_window
      FROM login_audit_logs
      WHERE created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
    `;

    const topIps = await sql`
      SELECT m.ip_address,
             COUNT(*)::int AS request_count,
             COUNT(*) FILTER (WHERE m.status_code IN (401, 403, 429))::int AS security_hits,
             COUNT(*) FILTER (WHERE m.status_code >= 500)::int AS error_5xx_hits,
             COALESCE(SUM(m.response_bytes)::bigint, 0)::bigint AS total_bytes,
             MAX(m.created_at) AS last_seen,
             EXISTS (
               SELECT 1 FROM ip_login_blocks b
               WHERE b.ip_address = m.ip_address AND b.is_blocked = true AND (b.blocked_until IS NULL OR b.blocked_until > NOW())
             ) AS is_blocked
      FROM server_request_metrics m
      WHERE m.created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
        AND m.ip_address IS NOT NULL AND m.ip_address != ''
      GROUP BY m.ip_address
      ORDER BY security_hits DESC, request_count DESC
      LIMIT 10
    `;

    let dbTables = [];
    try {
      dbTables = await sql`
        SELECT relname AS table_name,
               COALESCE(n_live_tup, 0)::bigint AS live_rows,
               COALESCE(seq_scan, 0)::bigint AS seq_scan,
               COALESCE(idx_scan, 0)::bigint AS idx_scan,
               pg_total_relation_size(relid)::bigint AS total_bytes
        FROM pg_stat_user_tables
        ORDER BY pg_total_relation_size(relid) DESC
        LIMIT 15
      `;
    } catch (_) {
      dbTables = [];
    }

    const mem = process.memoryUsage();
    return res.status(200).json({
      success: true,
      window: req.query.window || "24h",
      kpis: {
        ...(kpiRows[0] || {}),
        failed_logins_window: secRows[0]?.failed_logins_window || 0,
        blocked_attempts_window: secRows[0]?.blocked_attempts_window || 0
      },
      top_ips: topIps,
      db_tables: dbTables,
      runtime: {
        node_version: process.version,
        uptime_seconds: Math.round(process.uptime()),
        rss_mb: Math.round((mem.rss || 0) / (1024 * 1024)),
        heap_used_mb: Math.round((mem.heapUsed || 0) / (1024 * 1024)),
        region: process.env.VERCEL_REGION || "local"
      }
    });
  }

  // 11. Page 2: Endpoint Optimization Leaderboard (10 rows/page)
  if (action === "security-endpoint-stats") {
    const pg = parsePaginationParams(req, 10);
    const windowHours = resolveWindowHours(req.query.window);
    const searchQ = normalizeSearchQuery(req);
    const searchPat = searchQ ? `%${searchQ}%` : null;
    const sortBy = String(req.query.sort_by || "total_bytes").trim();

    let totalCount = 0;
    if (pg.isPaged) {
      const cntRows = await sql`
        SELECT COUNT(*)::int AS total FROM (
          SELECT endpoint, COALESCE(action, '') AS act
          FROM server_request_metrics
          WHERE created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
            AND (${searchPat === null} OR endpoint ILIKE ${searchPat} OR COALESCE(action, '') ILIKE ${searchPat})
          GROUP BY endpoint, COALESCE(action, '')
        ) g
      `;
      totalCount = cntRows[0]?.total || 0;
    }

    const rows = await sql`
      SELECT endpoint,
             COALESCE(action, '') AS action,
             COUNT(*)::int AS hits,
             COALESCE(ROUND(AVG(duration_ms))::int, 0) AS avg_ms,
             COALESCE(MAX(duration_ms)::int, 0) AS max_ms,
             COALESCE(ROUND(AVG(db_ms))::int, 0) AS avg_db_ms,
             COALESCE(ROUND(AVG(query_count), 1), 0)::numeric AS avg_queries,
             COALESCE(SUM(response_bytes)::bigint, 0)::bigint AS total_bytes,
             COALESCE(ROUND(AVG(response_bytes))::bigint, 0)::bigint AS avg_bytes,
             COUNT(*) FILTER (WHERE status_code >= 400)::int AS error_count
      FROM server_request_metrics
      WHERE created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
        AND (${searchPat === null} OR endpoint ILIKE ${searchPat} OR COALESCE(action, '') ILIKE ${searchPat})
      GROUP BY endpoint, COALESCE(action, '')
      ORDER BY
        CASE WHEN ${sortBy === "avg_ms"} THEN COALESCE(ROUND(AVG(duration_ms)), 0) END DESC NULLS LAST,
        CASE WHEN ${sortBy === "hits"} THEN COUNT(*) END DESC NULLS LAST,
        CASE WHEN ${sortBy === "errors"} THEN COUNT(*) FILTER (WHERE status_code >= 400) END DESC NULLS LAST,
        CASE WHEN ${sortBy === "avg_queries"} THEN COALESCE(AVG(query_count), 0) END DESC NULLS LAST,
        COALESCE(SUM(response_bytes), 0) DESC
      LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
    `;

    return res.status(200).json({
      success: true,
      endpoints: rows,
      pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
    });
  }

  // 12. Page 2: Raw Server Request Stream (10 rows/page + ?limit=all export)
  if (action === "security-request-logs") {
    const pg = parsePaginationParams(req, 10);
    const windowHours = resolveWindowHours(req.query.window);
    const searchQ = normalizeSearchQuery(req);
    const searchPat = searchQ ? `%${searchQ}%` : null;
    const filterMode = String(req.query.filter || "all").trim();

    let totalCount = 0;
    if (pg.isPaged) {
      const cntRows = await sql`
        SELECT COUNT(*)::int AS total
        FROM server_request_metrics
        WHERE created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
          AND (
            ${filterMode === "all"}
            OR (${filterMode === "errors"} AND status_code >= 400)
            OR (${filterMode === "slow"} AND duration_ms >= 500)
            OR (${filterMode === "heavy"} AND response_bytes >= 51200)
            OR (${filterMode === "security"} AND status_code IN (401, 403, 429))
          )
          AND (
            ${searchPat === null}
            OR endpoint ILIKE ${searchPat}
            OR COALESCE(action, '') ILIKE ${searchPat}
            OR COALESCE(ip_address, '') ILIKE ${searchPat}
            OR COALESCE(username, '') ILIKE ${searchPat}
            OR COALESCE(error_message, '') ILIKE ${searchPat}
            OR status_code::text ILIKE ${searchPat}
          )
      `;
      totalCount = cntRows[0]?.total || 0;
    }

    const rows = await sql`
      SELECT *
      FROM server_request_metrics
      WHERE created_at >= NOW() - (${windowHours} * INTERVAL '1 hour')
        AND (
          ${filterMode === "all"}
          OR (${filterMode === "errors"} AND status_code >= 400)
          OR (${filterMode === "slow"} AND duration_ms >= 500)
          OR (${filterMode === "heavy"} AND response_bytes >= 51200)
          OR (${filterMode === "security"} AND status_code IN (401, 403, 429))
        )
        AND (
          ${searchPat === null}
          OR endpoint ILIKE ${searchPat}
          OR COALESCE(action, '') ILIKE ${searchPat}
          OR COALESCE(ip_address, '') ILIKE ${searchPat}
          OR COALESCE(username, '') ILIKE ${searchPat}
          OR COALESCE(error_message, '') ILIKE ${searchPat}
          OR status_code::text ILIKE ${searchPat}
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${pg.isPaged ? pg.limit : 100000} OFFSET ${pg.isPaged ? pg.offset : 0}
    `;

    return res.status(200).json({
      success: true,
      requests: rows,
      pagination: pg.isPaged ? buildPaginationMeta(totalCount, pg.page, pg.limit) : undefined
    });
  }

  // 13. Page 2: Prune Old Telemetry Logs to Save Neon Storage
  if (action === "security-metrics-prune") {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const keepDays = Math.min(365, Math.max(1, parseInt(req.body?.keep_days, 10) || 7));
    const delMetrics = await sql`
      DELETE FROM server_request_metrics
      WHERE created_at < NOW() - (${keepDays} * INTERVAL '1 day')
      RETURNING id
    `;
    let delLoginsCount = 0;
    if (req.body?.include_login_logs) {
      const delLogins = await sql`
        DELETE FROM login_audit_logs
        WHERE created_at < NOW() - (${keepDays} * INTERVAL '1 day')
        RETURNING id
      `;
      delLoginsCount = delLogins.length;
    }

    return res.status(200).json({
      success: true,
      deleted_metrics: delMetrics.length,
      deleted_login_logs: delLoginsCount,
      message: `Pruned ${delMetrics.length} request metrics${delLoginsCount ? ` and ${delLoginsCount} login logs` : ""} older than ${keepDays} day(s).`
    });
  }

  return res.status(404).json({ error: `Security action '${action}' not recognized` });
}

module.exports = { handleSecurityAdminAction };
