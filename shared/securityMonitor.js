const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const { getSQL, getBaseSQL, requestMetricsStorage } = require("./db");
const { validateAndSanitizeRequest } = require("./sqlSafety");
const {
  formatActorDisplayName,
  isMutatingAuditRequest,
  buildSanitizedRequestSummary,
  flushRequestAuditLog
} = require("./auditTrail");
const { safeEmitNotification } = require("./notificationCenter");
const { invalidateCachesForMutation } = require("./readCache");

const {
  getCachedJwtSecret,
  extractAuthToken,
  extractSecurityOtpToken,
  buildDeviceContextHash,
  applyStrictCorsAndCsrf
} = require("./authSession");

const ALLOWED_SECURITY_EMAILS = ["info@inspenox.in", "inspenox@gmail.com"];
const INFO_INSPENOX_EMAIL = "info@inspenox.in";
const PRIMARY_INSPENOX_GMAIL = "inspenox@gmail.com";
const SECURITY_ONLY_MENU_KEYS = ["sa_login_logs", "sa_server_monitor"];
const QUOTA_COOLDOWN_MS = 30 * 60 * 1000;
const mailerQuotaCooldowns = new Map();

let securitySchemaEnsured = false;
let securitySchemaPromise = null;

function hasLiveDbEnv() {
  return Boolean(
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING
  );
}

function getClientIp(req) {
  if (!req) return "unknown";
  const headers = req.headers || {};
  const candidates = [
    headers["x-vercel-forwarded-for"],
    headers["cf-connecting-ip"],
    headers["x-real-ip"],
    headers["x-forwarded-for"]
  ];
  let rawIp = "";
  for (const c of candidates) {
    if (c && typeof c === "string" && c.trim() !== "") {
      rawIp = c.split(",")[0].trim();
      break;
    }
  }
  if (!rawIp) {
    rawIp = req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || "";
  }
  rawIp = String(rawIp || "").trim();
  if (rawIp.startsWith("::ffff:")) {
    rawIp = rawIp.slice(7);
  }
  if (rawIp === "::1") rawIp = "127.0.0.1";
  return rawIp ? rawIp.slice(0, 75) : "unknown";
}

function parseUserAgentSummary(uaRaw) {
  const ua = String(uaRaw || "");
  if (!ua) return "Unknown Device";
  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  else if (/curl|wget|python|node|postman/i.test(ua)) browser = "API Client";

  let os = "Unknown OS";
  if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${browser} / ${os}`.slice(0, 110);
}

function isAuthorizedSecuritySuperadmin(dbUser) {
  if (!dbUser) return false;
  if (String(dbUser.role || "").trim().toLowerCase() !== "superadmin") return false;
  if (dbUser.is_active === false) return false;
  const emailLower = String(dbUser.email || "").trim().toLowerCase();
  if (!emailLower) return true; // Unconfigured superadmin must verify via Inspenox OTP emails
  return ALLOWED_SECURITY_EMAILS.includes(emailLower);
}

function resolveSecurityOtpRecipient(dbUser, requestedEmail = "") {
  if (!isAuthorizedSecuritySuperadmin(dbUser)) {
    return { allowed: false, error: "Access restricted to authorized Inspenox Superadmin accounts only." };
  }
  const profileEmail = String(dbUser.email || "").trim().toLowerCase();
  const reqLower = String(requestedEmail || "").trim().toLowerCase();

  if (reqLower && !ALLOWED_SECURITY_EMAILS.includes(reqLower)) {
    return { allowed: false, error: "OTP can only be sent to info@inspenox.in or inspenox@gmail.com." };
  }

  if (profileEmail && ALLOWED_SECURITY_EMAILS.includes(profileEmail)) {
    return { allowed: true, email: reqLower || profileEmail };
  }

  return { allowed: true, email: reqLower || "inspenox@gmail.com" };
}

function signSecurityPageToken(user, email, req = null) {
  const ctx = req ? buildDeviceContextHash(req) : "";
  return jwt.sign(
    {
      purpose: "superadmin_security_pages",
      user_id: user.id,
      username: user.username,
      email,
      ...(ctx ? { ctx } : {})
    },
    getCachedJwtSecret(),
    { algorithm: "HS256", expiresIn: "30m" }
  );
}

function verifySecurityPageToken(req, expectedUserId) {
  const token = extractSecurityOtpToken(req);
  if (!token || typeof token !== "string") return null;
  try {
    const decoded = jwt.verify(token.trim(), getCachedJwtSecret(), { algorithms: ["HS256"] });
    if (!decoded || decoded.purpose !== "superadmin_security_pages") return null;
    if (expectedUserId && Number(decoded.user_id) !== Number(expectedUserId)) return null;
    if (decoded.ctx && req?.headers?.["user-agent"]) {
      const reqCtx = buildDeviceContextHash(req);
      if (reqCtx && reqCtx !== decoded.ctx) return null;
    }
    return decoded;
  } catch (_) {
    return null;
  }
}

function isDailySendingLimitError(errOrMsg) {
  const parts = [
    errOrMsg?.response,
    errOrMsg?.message,
    typeof errOrMsg === "string" ? errOrMsg : ""
  ].filter(Boolean).join(" ");
  if (!parts) return false;
  return /550[- ]5\.4\.5|\b5\.4\.5\b|daily\s+(?:user\s+)?sending\s+(?:limit|quota)\s+exceeded|daily\s+sending\s+limit|user\s+sending\s+limit/i.test(parts);
}

function isSmtpAuthError(errOrMsg) {
  const parts = [
    errOrMsg?.response,
    errOrMsg?.message,
    typeof errOrMsg === "string" ? errOrMsg : ""
  ].filter(Boolean).join(" ");
  if (!parts) return false;
  return /\b535\b|5\.7\.8|authentication failed|invalid login|username and password not accepted/i.test(parts);
}

function makeMailerCooldownKey(host, userEmail) {
  return `${String(host || "").trim().toLowerCase()}::${String(userEmail || "").trim().toLowerCase()}`;
}

function markMailerQuotaExceeded(host, userEmail, ttlMs = QUOTA_COOLDOWN_MS) {
  const key = makeMailerCooldownKey(host, userEmail);
  if (key === "::") return;
  mailerQuotaCooldowns.set(key, Date.now() + Math.max(1000, ttlMs));
}

function isMailerInQuotaCooldown(host, userEmail) {
  const key = makeMailerCooldownKey(host, userEmail);
  const exp = mailerQuotaCooldowns.get(key);
  if (!exp) return false;
  if (Date.now() > exp) {
    mailerQuotaCooldowns.delete(key);
    return false;
  }
  return true;
}

function isGmailHostOrEmail(host, email) {
  return /gmail\.com|googlemail\.com/i.test(String(host || "")) || /@(gmail|googlemail)\.com$/i.test(String(email || "").trim());
}

function buildSmtpTransportOptions(cfg, { pooled = false } = {}) {
  const port = parseInt(cfg.smtp_port || cfg.port || 587, 10);
  const sec = String(cfg.smtp_secure || cfg.secure || "").toLowerCase();
  const isSecure = sec === "ssl" || sec === "true" || port === 465;

  let authUser = String(cfg.smtp_user || cfg.user || "").trim();
  const fromEmail = String(cfg.from_email || cfg.fromEmail || "").trim();
  if ((!authUser || !authUser.includes("@")) && fromEmail && fromEmail.includes("@")) {
    authUser = fromEmail;
  }

  const transportOpts = {
    host: String(cfg.smtp_host || cfg.host || "").trim(),
    port,
    secure: isSecure,
    auth: {
      user: authUser,
      pass: String(cfg.smtp_password || cfg.pass || "")
    },
    tls: { rejectUnauthorized: process.env.SMTP_ALLOW_INSECURE_TLS !== "1" },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  };
  if (port === 587 || sec === "tls" || sec === "starttls") {
    transportOpts.requireTLS = true;
  }
  if (pooled) {
    transportOpts.pool = true;
    transportOpts.maxConnections = 2;
    transportOpts.maxMessages = 50;
    transportOpts.rateLimit = 5;
  }
  return transportOpts;
}

function formatReadableSmtpError(err, senderEmail = "") {
  const raw = String(err?.message || err || "Unknown SMTP error");
  const senderNote = senderEmail ? ` (${senderEmail})` : "";
  if (isDailySendingLimitError(raw)) {
    return `Daily sending limit exceeded on ${senderEmail || "Gmail SMTP"} (550-5.4.5). Gmail blocks further sends once its 24h quota is reached — configure info@inspenox.in or a custom Company Domain SMTP (e.g. Hostinger, Zoho, Office 365) under Marketing → Email Settings (SMTP), or wait for Gmail's quota reset.`;
  }
  if (isSmtpAuthError(raw)) {
    return `SMTP Authentication Failed${senderNote}: verify SMTP username (${senderEmail || "email"}), password / App Password, and SSL/TLS port (465/587).`;
  }
  return raw;
}

async function getInfoInspenoxSmtpConfig(sql) {
  try {
    const dbRows = await sql`
      SELECT id, company_id, user_id, profile_name, smtp_host, smtp_port, smtp_secure,
             smtp_user, smtp_password, from_email, from_name, is_default
      FROM smtp_settings
      WHERE NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
        AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
        AND (
          LOWER(TRIM(COALESCE(from_email, ''))) = 'info@inspenox.in'
          OR LOWER(TRIM(COALESCE(smtp_user, ''))) = 'info@inspenox.in'
        )
      ORDER BY is_default DESC, id ASC
    `;
    const matched = (dbRows || []).find((r) => {
      const f = String(r.from_email || "").trim().toLowerCase();
      const u = String(r.smtp_user || "").trim().toLowerCase();
      return String(r.smtp_host || "").trim() && (f === INFO_INSPENOX_EMAIL || u === INFO_INSPENOX_EMAIL);
    });
    if (matched) {
      return { ...matched, source: "smtp_settings" };
    }
  } catch (_) {}

  const envPass = String(
    process.env.INFO_INSPENOX_SMTP_PASSWORD ||
    process.env.INFO_INSPENOX_PASSWORD ||
    process.env.INSPENOX_INFO_SMTP_PASSWORD ||
    process.env.INSPENOX_INFO_PASSWORD ||
    process.env.HOSTINGER_INSPENOX_PASSWORD ||
    ""
  ).trim();
  if (envPass) {
    const emailAddr = String(
      process.env.INFO_INSPENOX_EMAIL ||
      process.env.INFO_INSPENOX_SMTP_USER ||
      INFO_INSPENOX_EMAIL
    ).trim() || INFO_INSPENOX_EMAIL;
    return {
      id: null,
      company_id: null,
      user_id: null,
      profile_name: `Inspenox Official (${emailAddr})`,
      smtp_host: String(process.env.INFO_INSPENOX_SMTP_HOST || process.env.INSPENOX_INFO_SMTP_HOST || "smtp.hostinger.com").trim(),
      smtp_port: parseInt(process.env.INFO_INSPENOX_SMTP_PORT || process.env.INSPENOX_INFO_SMTP_PORT || "465", 10),
      smtp_secure: String(process.env.INFO_INSPENOX_SMTP_SECURE || process.env.INSPENOX_INFO_SMTP_SECURE || "ssl").trim(),
      smtp_user: emailAddr,
      smtp_password: envPass,
      from_email: emailAddr,
      from_name: "Inspenox Security",
      is_default: true,
      source: "env"
    };
  }
  return null;
}

async function getCompanySmtpFallbackProfiles(sql) {
  try {
    const rows = await sql`
      SELECT id, company_id, user_id, profile_name, smtp_host, smtp_port, smtp_secure,
             smtp_user, smtp_password, from_email, from_name, is_default
      FROM smtp_settings
      WHERE NULLIF(TRIM(COALESCE(smtp_host, '')), '') IS NOT NULL
        AND NULLIF(TRIM(COALESCE(from_email, '')), '') IS NOT NULL
      ORDER BY is_default DESC, id ASC
    `;
    return (rows || []).filter((r) => {
      const host = String(r.smtp_host || "").trim();
      const from = String(r.from_email || "").trim().toLowerCase();
      const auth = String(r.smtp_user || from).trim().toLowerCase();
      return Boolean(host && from && auth !== PRIMARY_INSPENOX_GMAIL);
    }).sort((a, b) => {
      const aInfo = String(a.from_email || "").trim().toLowerCase() === INFO_INSPENOX_EMAIL || String(a.smtp_user || "").trim().toLowerCase() === INFO_INSPENOX_EMAIL ? 0 : 1;
      const bInfo = String(b.from_email || "").trim().toLowerCase() === INFO_INSPENOX_EMAIL || String(b.smtp_user || "").trim().toLowerCase() === INFO_INSPENOX_EMAIL ? 0 : 1;
      if (aInfo !== bInfo) return aInfo - bInfo;
      const aGmail = isGmailHostOrEmail(a.smtp_host, a.from_email) ? 1 : 0;
      const bGmail = isGmailHostOrEmail(b.smtp_host, b.from_email) ? 1 : 0;
      if (aGmail !== bGmail) return aGmail - bGmail;
      if (Boolean(b.is_default) !== Boolean(a.is_default)) return b.is_default ? 1 : -1;
      return Number(a.id || 0) - Number(b.id || 0);
    });
  } catch (_) {
    return [];
  }
}

async function getInspenoxGmailConfig(sql) {
  const envUser = String(process.env.INSPENOX_GMAIL_USER || PRIMARY_INSPENOX_GMAIL).trim();
  const envPass = String(
    process.env.INSPENOX_GMAIL_APP_PASSWORD ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.INSPENOX_SMTP_APP_PASSWORD ||
    "lhmppcxoboydqqjl"
  ).replace(/\s+/g, "").trim();

  if (envPass) {
    return { user: envUser || PRIMARY_INSPENOX_GMAIL, pass: envPass, source: "env" };
  }

  try {
    const rows = await sql`
      SELECT smtp_user, from_email, smtp_password
      FROM smtp_settings
      WHERE LOWER(TRIM(COALESCE(smtp_user, ''))) = 'inspenox@gmail.com'
         OR LOWER(TRIM(COALESCE(from_email, ''))) = 'inspenox@gmail.com'
      ORDER BY is_default DESC, id ASC
      LIMIT 1
    `;
    if (rows.length > 0 && rows[0].smtp_password) {
      return {
        user: (rows[0].smtp_user || rows[0].from_email || PRIMARY_INSPENOX_GMAIL).trim(),
        pass: String(rows[0].smtp_password).replace(/\s+/g, "").trim(),
        source: "smtp_settings"
      };
    }
  } catch (_) {}

  return null;
}

async function sendSecurityOtpEmail(sql, targetEmail, otpCode, actorUsername = "superadmin", clientIp = "") {
  const gmailCfg = await getInspenoxGmailConfig(sql);
  const infoSmtp = await getInfoInspenoxSmtpConfig(sql);
  const companySmtps = await getCompanySmtpFallbackProfiles(sql);

  const htmlBody = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#ffffff;">
      <div style="background:linear-gradient(135deg,#0f172a,#312e81);color:#fff;padding:22px 26px;">
        <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;opacity:0.8;">Inspenox Platform Security</div>
        <h2 style="margin:6px 0 0;font-size:20px;">Security &amp; Server Monitor OTP</h2>
      </div>
      <div style="padding:26px;color:#1e293b;">
        <p style="margin-top:0;font-size:14px;">A request was made to unlock the restricted <strong>Login Logs</strong> &amp; <strong>Server Monitor</strong> pages.</p>
        <div style="background:#f8fafc;border:2px dashed #6366f1;border-radius:10px;padding:18px;text-align:center;margin:20px 0;">
          <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:1px;">One-Time Security Code</div>
          <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#4f46e5;font-family:monospace;margin:6px 0;">${otpCode}</div>
          <div style="font-size:11.5px;color:#dc2626;font-weight:600;">Valid for 10 minutes • Single use</div>
        </div>
        <div style="font-size:12.5px;color:#475569;line-height:1.6;background:#f1f5f9;padding:10px 14px;border-radius:8px;">
          <div><strong>Account:</strong> ${actorUsername}</div>
          <div><strong>Request IP:</strong> ${clientIp || "unknown"}</div>
          <div><strong>Recipient:</strong> ${targetEmail}</div>
        </div>
      </div>
    </div>
  `;
  const subjectLine = `🔐 Inspenox Security Monitor OTP: ${otpCode}`;
  const textBody = `Your Inspenox Security & Server Monitor OTP is ${otpCode} (valid 10 minutes). Requested by ${actorUsername} from IP ${clientIp || "unknown"}.`;

  const tryLogMail = async (smtpIdVal, fromAddrVal, statusVal, errMsgVal = null) => {
    try {
      await sql`
        INSERT INTO email_logs (company_id, user_id, smtp_id, from_email, to_email, subject, body_text, status, error_message)
        VALUES (${null}, ${null}, ${smtpIdVal || null}, ${String(fromAddrVal || PRIMARY_INSPENOX_GMAIL).slice(0, 240)}, ${String(targetEmail).slice(0, 240)}, ${subjectLine}, ${"Security Monitor OTP"}, ${statusVal}, ${errMsgVal ? String(errMsgVal).slice(0, 1000) : null})
      `;
    } catch (_) {}
  };

  let primaryError = null;
  let primaryQuotaHit = false;

  // 1. Primary path: send from inspenox@gmail.com when configured and not in 550-5.4.5 cooldown
  const senderAddress = PRIMARY_INSPENOX_GMAIL;
  if (gmailCfg && gmailCfg.pass) {
    if (isMailerInQuotaCooldown("smtp.gmail.com", senderAddress)) {
      primaryQuotaHit = true;
      primaryError = new Error(`Gmail daily sending limit cooldown active for ${senderAddress}`);
    } else {
      try {
        const gmailTransporter = nodemailer.createTransport({
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
          auth: { user: senderAddress, pass: gmailCfg.pass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000
        });
        const fromHeader = `"Inspenox Security Guard" <${senderAddress}>`;
        await gmailTransporter.sendMail({
          from: fromHeader,
          to: targetEmail,
          subject: subjectLine,
          html: htmlBody,
          text: textBody
        });
        await tryLogMail(null, fromHeader, "sent", null);
        return {
          mailer: "inspenox_gmail",
          from_email: senderAddress,
          smtp_id: null,
          profile_name: senderAddress,
          failover_used: false
        };
      } catch (gmailErr) {
        primaryError = gmailErr;
        if (isDailySendingLimitError(gmailErr)) {
          primaryQuotaHit = true;
          markMailerQuotaExceeded("smtp.gmail.com", senderAddress);
        }
        console.warn(`Primary Security OTP send failed on ${senderAddress}:`, gmailErr.message);
        await tryLogMail(null, senderAddress, "failed", gmailErr.message);
      }
    }
  }

  // 2. Automatic Failover (on Gmail 550-5.4.5 daily limit or SMTP error):
  //    Try info@inspenox.in first, then Companies' configured SMTPs from smtp_settings.
  const rawFallbacks = [
    ...(infoSmtp ? [infoSmtp] : []),
    ...companySmtps
  ];
  const seenKeys = new Set([makeMailerCooldownKey("smtp.gmail.com", senderAddress)]);
  const fallbackCandidates = [];
  for (const row of rawFallbacks) {
    const tOpts = buildSmtpTransportOptions(row);
    if (!tOpts.host || !tOpts.auth.user) continue;
    const key = makeMailerCooldownKey(tOpts.host, tOpts.auth.user);
    if (seenKeys.has(key) || isMailerInQuotaCooldown(tOpts.host, tOpts.auth.user)) continue;
    seenKeys.add(key);
    fallbackCandidates.push({ row, tOpts });
  }

  const failoverErrors = [];
  for (const { row, tOpts } of fallbackCandidates) {
    const cleanFromEmail = String(row.from_email || tOpts.auth.user).trim();
    const cleanFromName = String(row.from_name || (cleanFromEmail.toLowerCase() === INFO_INSPENOX_EMAIL ? "Inspenox Security Guard" : row.profile_name) || "").replace(/["\r\n]+/g, "").trim();
    const fromHeader = cleanFromName ? `"${cleanFromName}" <${cleanFromEmail}>` : cleanFromEmail;
    try {
      const transporter = nodemailer.createTransport(tOpts);
      await transporter.sendMail({
        from: fromHeader,
        to: targetEmail,
        subject: subjectLine,
        html: htmlBody,
        text: textBody
      });
      await tryLogMail(row.id || null, fromHeader, "sent", null);
      const isInfo = cleanFromEmail.toLowerCase() === INFO_INSPENOX_EMAIL || String(tOpts.auth.user || "").toLowerCase() === INFO_INSPENOX_EMAIL;
      return {
        mailer: isInfo ? "info_inspenox_smtp" : "company_smtp",
        from_email: cleanFromEmail,
        smtp_id: row.id || null,
        profile_name: row.profile_name || cleanFromEmail,
        failover_used: true,
        failover_reason: primaryQuotaHit ? "inspenox_gmail_daily_limit" : "inspenox_gmail_unavailable",
        primary_error: primaryError ? primaryError.message : null
      };
    } catch (fbErr) {
      if (isDailySendingLimitError(fbErr)) {
        markMailerQuotaExceeded(tOpts.host, tOpts.auth.user);
      }
      console.warn(`Failover Security OTP send failed on ${cleanFromEmail} (${tOpts.host}):`, fbErr.message);
      failoverErrors.push(`${cleanFromEmail}: ${fbErr.message}`);
      await tryLogMail(row.id || null, fromHeader, "failed", fbErr.message);
    }
  }

  if (!gmailCfg || !gmailCfg.pass) {
    if (fallbackCandidates.length === 0) {
      const err = new Error(
        "Gmail App Password for inspenox@gmail.com is not configured yet (and no backup SMTP for info@inspenox.in or Company SMTP is configured). Please set INSPENOX_GMAIL_APP_PASSWORD or add an SMTP profile in Marketing → Email Settings."
      );
      err.code = "GMAIL_APP_PASSWORD_MISSING";
      throw err;
    }
  }

  if (primaryQuotaHit) {
    const detail = failoverErrors.length > 0
      ? ` Fallback attempts also failed (${failoverErrors.join("; ")}).`
      : ` No fallback SMTP for info@inspenox.in or Company SMTP is configured yet.`;
    const err = new Error(
      `Gmail daily sending limit exceeded on ${senderAddress} (550-5.4.5).${detail} Configure an SMTP profile for info@inspenox.in or a custom Company email (Hostinger/Zoho/O365) under Marketing → Email Settings (SMTP), or wait for Gmail's 24h limit reset.`
    );
    err.code = "GMAIL_DAILY_LIMIT_EXCEEDED";
    err.quota_exceeded = true;
    throw err;
  }

  const finalErr = new Error(
    primaryError
      ? `Security OTP delivery failed (${primaryError.message}${failoverErrors.length ? `; Fallbacks: ${failoverErrors.join("; ")}` : ""})`
      : `Security OTP delivery failed (${failoverErrors.join("; ") || "No outgoing mailer available"})`
  );
  if (failoverErrors.some((e) => isDailySendingLimitError(e))) {
    finalErr.code = "GMAIL_DAILY_LIMIT_EXCEEDED";
    finalErr.quota_exceeded = true;
  }
  throw finalErr;
}

async function ensureSecurityMonitorSchema(sql) {
  if (securitySchemaEnsured) return;
  if (securitySchemaPromise) return securitySchemaPromise;

  securitySchemaPromise = (async () => {
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS security_settings (
          id INT PRIMARY KEY DEFAULT 1,
          login_protection_enabled BOOLEAN DEFAULT true,
          max_wrong_attempts INT DEFAULT 5,
          lockout_scope VARCHAR(30) DEFAULT 'ip_only',
          auto_unlock_minutes INT DEFAULT 0,
          modification_alert_email VARCHAR(255) DEFAULT 'inspenox@gmail.com',
          always_notify_alert_email BOOLEAN DEFAULT false,
          updated_by INT,
          updated_at TIMESTAMP DEFAULT NOW()
        )
      `;
      await sql`
        INSERT INTO security_settings (id, login_protection_enabled, max_wrong_attempts, lockout_scope, auto_unlock_minutes, modification_alert_email, always_notify_alert_email)
        VALUES (1, true, 5, 'ip_only', 0, 'inspenox@gmail.com', false)
        ON CONFLICT (id) DO NOTHING
      `;
      await sql`ALTER TABLE security_settings ADD COLUMN IF NOT EXISTS modification_alert_email VARCHAR(255) DEFAULT 'inspenox@gmail.com';`.catch(() => {});
      await sql`ALTER TABLE security_settings ADD COLUMN IF NOT EXISTS always_notify_alert_email BOOLEAN DEFAULT false;`.catch(() => {});

      await sql`
        CREATE TABLE IF NOT EXISTS login_audit_logs (
          id SERIAL PRIMARY KEY,
          user_id INT,
          username_attempted VARCHAR(255) NOT NULL,
          company_id INT,
          role VARCHAR(50),
          event_type VARCHAR(40) NOT NULL,
          ip_address VARCHAR(80),
          user_agent VARCHAR(350),
          device_summary VARCHAR(120),
          failure_reason VARCHAR(255),
          created_at TIMESTAMP DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS ip_login_blocks (
          id SERIAL PRIMARY KEY,
          block_key VARCHAR(320) UNIQUE NOT NULL,
          ip_address VARCHAR(80) NOT NULL,
          username_key VARCHAR(255) DEFAULT '__any__',
          failed_attempts INT DEFAULT 0,
          is_blocked BOOLEAN DEFAULT false,
          block_reason VARCHAR(255),
          last_username VARCHAR(255),
          blocked_at TIMESTAMP,
          blocked_until TIMESTAMP,
          unblocked_at TIMESTAMP,
          unblocked_by INT,
          last_attempt_at TIMESTAMP DEFAULT NOW(),
          created_at TIMESTAMP DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS security_page_otps (
          id SERIAL PRIMARY KEY,
          user_id INT,
          target_email VARCHAR(255) NOT NULL,
          otp_code VARCHAR(10) NOT NULL,
          attempts INT DEFAULT 0,
          ip_address VARCHAR(80),
          expires_at TIMESTAMP NOT NULL,
          is_used BOOLEAN DEFAULT false,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS server_request_metrics (
          id SERIAL PRIMARY KEY,
          endpoint VARCHAR(80) NOT NULL,
          action VARCHAR(80),
          method VARCHAR(12) NOT NULL,
          status_code INT NOT NULL,
          duration_ms INT DEFAULT 0,
          db_ms INT DEFAULT 0,
          query_count INT DEFAULT 0,
          response_bytes INT DEFAULT 0,
          ip_address VARCHAR(80),
          user_id INT,
          username VARCHAR(120),
          user_role VARCHAR(40),
          error_message VARCHAR(255),
          created_at TIMESTAMP DEFAULT NOW()
        )
      `;

      const indexes = [
        "CREATE INDEX IF NOT EXISTS idx_login_audit_created ON login_audit_logs(created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_login_audit_ip ON login_audit_logs(ip_address, created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_login_audit_event ON login_audit_logs(event_type, created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_ip_blocks_active ON ip_login_blocks(is_blocked, ip_address)",
        "CREATE INDEX IF NOT EXISTS idx_sec_otps_user ON security_page_otps(user_id, is_used, expires_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_srv_metrics_created ON server_request_metrics(created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_srv_metrics_ep ON server_request_metrics(endpoint, action, created_at DESC)"
      ];
      await Promise.all(indexes.map((idx) => Promise.resolve().then(() => sql.unsafe(idx)).catch(() => {})));

      securitySchemaEnsured = true;
    } catch (err) {
      console.warn("ensureSecurityMonitorSchema warning:", err.message);
    } finally {
      securitySchemaPromise = null;
    }
  })();

  return securitySchemaPromise;
}

async function getSecurityPolicy(sql) {
  await ensureSecurityMonitorSchema(sql);
  try {
    const rows = await sql`SELECT * FROM security_settings WHERE id = 1 LIMIT 1`;
    if (rows.length > 0) {
      return {
        login_protection_enabled: rows[0].login_protection_enabled !== false,
        max_wrong_attempts: Math.max(2, parseInt(rows[0].max_wrong_attempts, 10) || 5),
        lockout_scope: rows[0].lockout_scope === "ip_and_user" ? "ip_and_user" : "ip_only",
        auto_unlock_minutes: Math.max(0, parseInt(rows[0].auto_unlock_minutes, 10) || 0),
        updated_at: rows[0].updated_at
      };
    }
  } catch (_) {}
  return {
    login_protection_enabled: true,
    max_wrong_attempts: 5,
    lockout_scope: "ip_only",
    auto_unlock_minutes: 0
  };
}

function makeBlockKey(ip, identifier, scope) {
  const cleanIp = String(ip || "unknown").trim();
  if (scope === "ip_and_user" && identifier) {
    return `${cleanIp}::${String(identifier).trim().toLowerCase()}`.slice(0, 310);
  }
  return `${cleanIp}::__any__`.slice(0, 310);
}

async function checkLoginBlocked(sql, ip, identifier) {
  const policy = await getSecurityPolicy(sql);
  if (!policy.login_protection_enabled) {
    // Still honor explicit manual IP-wide blocks by superadmin even if auto-lockout is toggled off
    try {
      const manualIpKey = `${ip}::__any__`;
      const rows = await sql`
        SELECT * FROM ip_login_blocks
        WHERE is_blocked = true AND (block_key = ${manualIpKey} OR ip_address = ${ip} AND username_key = '__any__')
          AND (blocked_until IS NULL OR blocked_until > NOW())
        LIMIT 1
      `;
      if (rows.length > 0) {
        return { blocked: true, policy, blockRecord: rows[0] };
      }
    } catch (_) {}
    return { blocked: false, policy };
  }

  try {
    const ipWideKey = makeBlockKey(ip, "", "ip_only");
    const userScopedKey = makeBlockKey(ip, identifier, "ip_and_user");
    const keysToCheck = policy.lockout_scope === "ip_and_user"
      ? [ipWideKey, userScopedKey]
      : [ipWideKey];

    const activeBlocks = await sql`
      SELECT * FROM ip_login_blocks
      WHERE block_key = ANY(${keysToCheck}) AND is_blocked = true
      ORDER BY id ASC
    `;

    for (const blk of activeBlocks) {
      if (blk.blocked_until && new Date(blk.blocked_until) <= new Date()) {
        // Auto-expired block -> reset counter cleanly
        await sql`
          UPDATE ip_login_blocks
          SET is_blocked = false, failed_attempts = 0, unblocked_at = NOW()
          WHERE id = ${blk.id}
        `;
      } else {
        return { blocked: true, policy, blockRecord: blk };
      }
    }
  } catch (err) {
    console.warn("checkLoginBlocked warning:", err.message);
  }
  return { blocked: false, policy };
}

async function logLoginAudit(sql, entry) {
  await ensureSecurityMonitorSchema(sql);
  try {
    await sql`
      INSERT INTO login_audit_logs (
        user_id, username_attempted, company_id, role, event_type,
        ip_address, user_agent, device_summary, failure_reason
      ) VALUES (
        ${entry.userId || null},
        ${String(entry.usernameAttempted || "unknown").slice(0, 250)},
        ${entry.companyId || null},
        ${entry.role ? String(entry.role).slice(0, 50) : null},
        ${String(entry.eventType || "info").slice(0, 40)},
        ${String(entry.ip || "unknown").slice(0, 75)},
        ${entry.ua ? String(entry.ua).slice(0, 340) : null},
        ${parseUserAgentSummary(entry.ua)},
        ${entry.reason ? String(entry.reason).slice(0, 250) : null}
      )
    `;
  } catch (err) {
    console.warn("logLoginAudit error:", err.message);
  }
}

async function recordLoginFailure(sql, { ip, identifier, userId = null, companyId = null, role = null, reason = "Invalid credentials", ua = "" }) {
  const policy = await getSecurityPolicy(sql);
  await logLoginAudit(sql, {
    userId,
    usernameAttempted: identifier,
    companyId,
    role,
    eventType: "login_failed",
    ip,
    ua,
    reason
  });

  if (!policy.login_protection_enabled) {
    return { blockedNow: false, attempts: 0, remaining: null, policy };
  }

  const scope = policy.lockout_scope;
  const blockKey = makeBlockKey(ip, identifier, scope);
  const usernameKey = (scope === "ip_and_user" && identifier) ? String(identifier).trim().toLowerCase() : "__any__";

  try {
    const existing = await sql`SELECT * FROM ip_login_blocks WHERE block_key = ${blockKey} LIMIT 1`;
    const prevAttempts = existing[0] ? (parseInt(existing[0].failed_attempts, 10) || 0) : 0;
    const nextAttempts = prevAttempts + 1;
    const shouldBlock = nextAttempts >= policy.max_wrong_attempts;
    const autoMins = policy.auto_unlock_minutes;
    const blockedUntil = (shouldBlock && autoMins > 0)
      ? new Date(Date.now() + autoMins * 60 * 1000).toISOString()
      : null;
    const blockReason = shouldBlock
      ? `Blocked automatically after ${nextAttempts} wrong login attempts (${scope === "ip_only" ? "IP" : "IP + Account"})`
      : reason;

    await sql`
      INSERT INTO ip_login_blocks (
        block_key, ip_address, username_key, failed_attempts, is_blocked,
        block_reason, last_username, blocked_at, blocked_until, last_attempt_at
      ) VALUES (
        ${blockKey}, ${ip}, ${usernameKey}, ${nextAttempts}, ${shouldBlock},
        ${blockReason}, ${String(identifier || "").slice(0, 250)},
        ${shouldBlock ? new Date().toISOString() : null}, ${blockedUntil}, NOW()
      )
      ON CONFLICT (block_key) DO UPDATE SET
        failed_attempts = ${nextAttempts},
        is_blocked = ${shouldBlock},
        block_reason = ${blockReason},
        last_username = ${String(identifier || "").slice(0, 250)},
        blocked_at = CASE WHEN ${shouldBlock} THEN NOW() ELSE ip_login_blocks.blocked_at END,
        blocked_until = ${blockedUntil},
        last_attempt_at = NOW()
    `;

    if (shouldBlock) {
      await logLoginAudit(sql, {
        userId,
        usernameAttempted: identifier,
        companyId,
        role,
        eventType: "ip_blocked",
        ip,
        ua,
        reason: blockReason
      });
      await safeEmitNotification(sql, {
        companyId: companyId || null,
        includeSuperadmins: true,
        securityOnly: true,
        excludeActor: false,
        priority: "critical",
        module: "security",
        category: "ip_blocked",
        icon: "🚨",
        title: `IP Blocked After Failed Logins: ${ip}`,
        message: `Account "${String(identifier || "unknown")}" triggered automatic lockout after ${nextAttempts} failed login attempts (${scope === "ip_only" ? "IP" : "IP + User"}).`,
        targetRoute: "sa_login_logs",
        referenceType: "ip_login_blocks",
        dedupKey: `ip_blk_${ip}_${Math.floor(Date.now() / (15 * 60 * 1000))}`,
        dedupHours: 1
      });
    } else if (nextAttempts >= 3) {
      await safeEmitNotification(sql, {
        companyId: companyId || null,
        includeSuperadmins: true,
        securityOnly: true,
        excludeActor: false,
        priority: "high",
        module: "security",
        category: "login_warning",
        icon: "⚠️",
        title: `Multiple Failed Logins (${nextAttempts}/${policy.max_wrong_attempts}): ${ip}`,
        message: `Failed login attempt on "${String(identifier || "unknown")}" from IP ${ip}. Reason: ${reason}.`,
        targetRoute: "sa_login_logs",
        dedupKey: `ip_warn_${ip}_${Math.floor(Date.now() / (60 * 60 * 1000))}`,
        dedupHours: 1
      });
    }

    return {
      blockedNow: shouldBlock,
      attempts: nextAttempts,
      remaining: Math.max(0, policy.max_wrong_attempts - nextAttempts),
      policy
    };
  } catch (err) {
    console.warn("recordLoginFailure error:", err.message);
    return { blockedNow: false, attempts: 0, remaining: null, policy };
  }
}

async function recordLoginSuccess(sql, { ip, identifier, user, ua = "" }) {
  await logLoginAudit(sql, {
    userId: user?.id || null,
    usernameAttempted: user?.username || identifier,
    companyId: user?.company_id || null,
    role: user?.role || null,
    eventType: "login_success",
    ip,
    ua
  });

  try {
    const ipWideKey = makeBlockKey(ip, "", "ip_only");
    const userKey = makeBlockKey(ip, identifier, "ip_and_user");
    const keys = [ipWideKey, userKey];
    await sql`
      UPDATE ip_login_blocks
      SET failed_attempts = 0, last_attempt_at = NOW()
      WHERE block_key = ANY(${keys}) AND is_blocked = false
    `;
  } catch (_) {}
}

function parseBearerPayload(req) {
  try {
    const token = extractAuthToken(req);
    if (!token) return null;
    return jwt.verify(token, getCachedJwtSecret(), { algorithms: ["HS256"] });
  } catch (_) {
    return null;
  }
}

function getEndpointPath(req, serviceName) {
  const raw = String(req?.url || "");
  if (raw) {
    const clean = raw.split("?")[0];
    if (clean && clean !== "/api/test") return clean.slice(0, 75);
  }
  return `/api/${serviceName}`.slice(0, 75);
}

function measurePayloadBytes(payload) {
  if (payload === undefined || payload === null) return 0;
  try {
    if (Buffer.isBuffer(payload)) return payload.length;
    if (typeof payload === "string") return Buffer.byteLength(payload, "utf8");
    return Buffer.byteLength(JSON.stringify(payload), "utf8");
  } catch (_) {
    return 0;
  }
}

let _pkgVerMeta = {};
try {
  _pkgVerMeta = require("../version.json") || {};
} catch (_) {
  _pkgVerMeta = {};
}

const APP_BUILD_SEQ = String(_pkgVerMeta.seq || "32").trim();
const APP_BUILD_ID = String(
  process.env.APP_BUILD_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.RAILWAY_GIT_COMMIT_SHA ||
  _pkgVerMeta.web_version ||
  "20261221_v32"
).trim().slice(0, 40);

function withRequestMonitor(serviceName, handler) {
  return function monitoredHandler(req, res) {
    if (res && typeof res.setHeader === "function") {
      try {
        res.setHeader("X-App-Build-Id", APP_BUILD_ID);
        res.setHeader("X-App-Build-Seq", APP_BUILD_SEQ);
      } catch (_) {}
    }
    const startMs = Date.now();
    const actionInit = String(req?.query?.action || req?.body?.action || "").trim().slice(0, 75);
    const initUser = parseBearerPayload(req);
    const shouldAudit =
      hasLiveDbEnv() &&
      process.env.DISABLE_AUDIT_AUTO_STAMP !== "1" &&
      isMutatingAuditRequest(req, serviceName, actionInit);

    const store = {
      queryCount: 0,
      dbMs: 0,
      audit: shouldAudit
        ? {
            shouldAudit: true,
            actorId: initUser?.id ? parseInt(initUser.id, 10) || null : null,
            actorUsername: initUser?.username ? String(initUser.username).slice(0, 110) : null,
            actorName: initUser ? formatActorDisplayName(initUser) : "system",
            companyId: parseInt(req?.body?.company_id || req?.query?.company_id || initUser?.company_id || 0, 10) || null,
            action: actionInit,
            method: String(req?.method || "POST").toUpperCase().slice(0, 12),
            endpoint: getEndpointPath(req, serviceName),
            module: serviceName,
            ip: getClientIp(req),
            payloadSummary: buildSanitizedRequestSummary(req),
            mutations: []
          }
        : null
    };

    const runWithStore = (requestMetricsStorage && typeof requestMetricsStorage.run === "function")
      ? (fn) => requestMetricsStorage.run(store, fn)
      : (fn) => fn();

    return runWithStore(async () => {
      let trackedStatus = (res && typeof res.statusCode === "number") ? res.statusCode : 200;
      let flushed = false;
      let pendingMetricPromise = null;

      const recordMetric = (bytes, errorMsg) => {
        if (flushed) return;
        flushed = true;
        try {
          if (!req || req.method === "OPTIONS") return;
          const reqMethod = String(req.method || "GET").toUpperCase();
          const reqAction = String(req.query?.action || req.body?.action || "").trim();
          if (reqMethod !== "GET" && reqMethod !== "HEAD" && trackedStatus < 400) {
            invalidateCachesForMutation(serviceName, reqAction);
          }
          if (!hasLiveDbEnv()) return;

          const baseSql = getBaseSQL();
          const auditFlushPromise = (store.audit && store.audit.shouldAudit && store.audit.mutations.length > 0 && trackedStatus < 400)
            ? flushRequestAuditLog(baseSql, store, trackedStatus)
            : Promise.resolve();

          if (process.env.DISABLE_REQUEST_METRICS === "1") {
            pendingMetricPromise = auditFlushPromise.catch(() => {});
            return;
          }
          const actionVal = String(req.query?.action || req.body?.action || "").trim().slice(0, 75);
          if (actionVal === "heartbeat") return;

          const durationMs = Math.max(0, Date.now() - startMs);
          const dbMs = Math.max(0, store.dbMs || 0);
          const queryCount = store.queryCount || 0;
          const ip = getClientIp(req);
          const user = initUser || parseBearerPayload(req);
          const endpoint = getEndpointPath(req, serviceName);
          const method = String(req.method || "GET").slice(0, 12);

          const sql = getSQL();
          const metricPromise = Promise.resolve(ensureSecurityMonitorSchema(sql))
            .then(() => sql`
              INSERT INTO server_request_metrics (
                endpoint, action, method, status_code, duration_ms, db_ms,
                query_count, response_bytes, ip_address, user_id, username, user_role, error_message
              ) VALUES (
                ${endpoint}, ${actionVal || null}, ${method}, ${trackedStatus}, ${durationMs}, ${dbMs},
                ${queryCount}, ${bytes}, ${ip}, ${user?.id || null},
                ${user?.username ? String(user.username).slice(0, 110) : null},
                ${user?.role ? String(user.role).slice(0, 35) : null},
                ${errorMsg ? String(errorMsg).slice(0, 240) : null}
              )
            `)
            .then(() => {
              // Keep metrics table compact automatically (~1% of requests prune > 30 days)
              if (Math.random() < 0.01) {
                return sql`DELETE FROM server_request_metrics WHERE created_at < NOW() - INTERVAL '30 days'`;
              }
            })
            .catch(() => {});

          pendingMetricPromise = Promise.all([metricPromise, auditFlushPromise]).catch(() => {});
        } catch (_) {}
      };

      if (res && typeof res === "object") {
        if (typeof res.status === "function") {
          const origStatus = res.status.bind(res);
          res.status = function (code) {
            trackedStatus = Number(code) || 200;
            return origStatus(code);
          };
        }
        if (typeof res.json === "function") {
          const origJson = res.json.bind(res);
          res.json = function (body) {
            const bytes = measurePayloadBytes(body);
            const errMsg = (trackedStatus >= 400 && body && typeof body === "object")
              ? (body.error || body.message || "")
              : "";
            recordMetric(bytes, errMsg);
            return origJson(body);
          };
        }
        if (typeof res.send === "function") {
          const origSend = res.send.bind(res);
          res.send = function (body) {
            const bytes = measurePayloadBytes(body);
            recordMetric(bytes, trackedStatus >= 400 && typeof body === "string" ? body : "");
            return origSend(body);
          };
        }
        if (typeof res.end === "function") {
          const origEnd = res.end.bind(res);
          res.end = function (chunk, ...rest) {
            recordMetric(measurePayloadBytes(chunk), "");
            return origEnd(chunk, ...rest);
          };
        }
      }

      try {
        const corsCheck = applyStrictCorsAndCsrf(req, res);
        if (!corsCheck.ok) {
          return res.status(corsCheck.status || 403).json({
            error: corsCheck.error || "Cross-origin request blocked."
          });
        }
        if (req && req.method !== "OPTIONS") {
          const safeCheck = validateAndSanitizeRequest(req);
          if (!safeCheck.ok) {
            return res.status(400).json({
              error: safeCheck.error,
              sql_injection_blocked: true
            });
          }
        }
        return await handler(req, res);
      } finally {
        if (pendingMetricPromise && process.env.VERCEL) {
          await Promise.race([
            pendingMetricPromise,
            new Promise((r) => setTimeout(r, 800))
          ]).catch(() => {});
        }
      }
    });
  };
}

module.exports = {
  ALLOWED_SECURITY_EMAILS,
  INFO_INSPENOX_EMAIL,
  PRIMARY_INSPENOX_GMAIL,
  SECURITY_ONLY_MENU_KEYS,
  getClientIp,
  parseUserAgentSummary,
  isAuthorizedSecuritySuperadmin,
  resolveSecurityOtpRecipient,
  signSecurityPageToken,
  verifySecurityPageToken,
  isDailySendingLimitError,
  isSmtpAuthError,
  makeMailerCooldownKey,
  markMailerQuotaExceeded,
  isMailerInQuotaCooldown,
  isGmailHostOrEmail,
  buildSmtpTransportOptions,
  formatReadableSmtpError,
  getInfoInspenoxSmtpConfig,
  getCompanySmtpFallbackProfiles,
  getInspenoxGmailConfig,
  sendSecurityOtpEmail,
  ensureSecurityMonitorSchema,
  getSecurityPolicy,
  checkLoginBlocked,
  logLoginAudit,
  recordLoginFailure,
  recordLoginSuccess,
  withRequestMonitor,
  _resetQuotaCooldowns: () => mailerQuotaCooldowns.clear()
};
