const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const LEGACY_FALLBACK_JWT_SECRET = "business-erp-jwt-secret-key-2026";
const AUTH_COOKIE_NAME = "erp_auth";
const SECURITY_COOKIE_NAME = "erp_sec_token";

let runtimeJwtSecretCache = null;
let runtimeSecretPromise = null;
let sessionSchemaEnsured = false;
let sessionSchemaPromise = null;

function hasLiveDbEnv() {
  return Boolean(
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING
  );
}

function isProductionRuntime() {
  return Boolean(
    process.env.VERCEL === "1" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.NODE_ENV === "production"
  );
}

function isMockOrTestSqlEnv() {
  if (process.env.ENFORCE_SESSION_REVOCATION === "1") return false;
  if (!hasLiveDbEnv()) return true;
  const dbUrl = String(
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_URL ||
    ""
  );
  if (/ep-test|ep-fake|mock/i.test(dbUrl)) return true;
  if (process.env.DISABLE_REQUEST_METRICS === "1" && !isProductionRuntime()) return true;
  return false;
}

function shouldEnforceDbSessionCheck(sql) {
  if (!sql) return false;
  if (process.env.ENFORCE_SESSION_REVOCATION === "1") return true;
  if (isProductionRuntime() && hasLiveDbEnv() && !isMockOrTestSqlEnv()) return true;
  if (hasLiveDbEnv() && !isMockOrTestSqlEnv()) return true;
  return false;
}

function getCachedJwtSecret() {
  const envSecret = String(process.env.JWT_SECRET || "").trim();
  if (envSecret && envSecret !== LEGACY_FALLBACK_JWT_SECRET && envSecret.length >= 16) {
    return envSecret;
  }
  if (runtimeJwtSecretCache) return runtimeJwtSecretCache;
  if (envSecret) return envSecret;
  return LEGACY_FALLBACK_JWT_SECRET;
}

async function resolveSigningSecret(sql) {
  const envSecret = String(process.env.JWT_SECRET || "").trim();
  if (envSecret && envSecret !== LEGACY_FALLBACK_JWT_SECRET && envSecret.length >= 16) {
    runtimeJwtSecretCache = envSecret;
    return envSecret;
  }
  if (runtimeJwtSecretCache) return runtimeJwtSecretCache;

  // In live DB / production without a strong JWT_SECRET env var, persist a 512-bit CSPRNG secret in DB
  if (sql && (isProductionRuntime() || process.env.ENFORCE_STRONG_JWT_SECRET === "1") && !isMockOrTestSqlEnv()) {
    if (!runtimeSecretPromise) {
      runtimeSecretPromise = (async () => {
        try {
          await sql`
            CREATE TABLE IF NOT EXISTS security_runtime_secrets (
              secret_key VARCHAR(64) PRIMARY KEY,
              secret_value TEXT NOT NULL,
              created_at TIMESTAMP DEFAULT NOW()
            )
          `;
          const generated = crypto.randomBytes(64).toString("hex");
          await sql`
            INSERT INTO security_runtime_secrets (secret_key, secret_value)
            VALUES ('jwt_signing_secret', ${generated})
            ON CONFLICT (secret_key) DO NOTHING
          `;
          const rows = await sql`
            SELECT secret_value FROM security_runtime_secrets
            WHERE secret_key = 'jwt_signing_secret'
            LIMIT 1
          `;
          if (rows && rows[0] && rows[0].secret_value) {
            runtimeJwtSecretCache = String(rows[0].secret_value);
            return runtimeJwtSecretCache;
          }
        } catch (err) {
          console.error("[authSession] Failed to load DB runtime secret:", err.message);
        }
        return null;
      })();
    }
    const dbSec = await runtimeSecretPromise;
    if (dbSec) return dbSec;
  }

  return envSecret || LEGACY_FALLBACK_JWT_SECRET;
}

async function ensureSessionSchema(sql) {
  if (!sql || sessionSchemaEnsured || isMockOrTestSqlEnv()) return;
  if (!sessionSchemaPromise) {
    sessionSchemaPromise = (async () => {
      try {
        await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INT DEFAULT 1`;
        await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_logout_at TIMESTAMP`;
        await sql`
          CREATE TABLE IF NOT EXISTS revoked_tokens (
            jti VARCHAR(96) PRIMARY KEY,
            user_id INT,
            expires_at TIMESTAMP,
            revoked_at TIMESTAMP DEFAULT NOW()
          )
        `;
        await sql`CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at)`;
        sessionSchemaEnsured = true;
      } catch (_) {}
    })();
  }
  await sessionSchemaPromise;
}

function parseCookies(req) {
  const out = {};
  const raw = req?.headers?.cookie || req?.headers?.Cookie || "";
  if (!raw || typeof raw !== "string") return out;
  const parts = raw.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch (_) {
      out[k] = v;
    }
  }
  return out;
}

function isPlaceholderToken(tok) {
  if (!tok || typeof tok !== "string") return true;
  const clean = tok.trim();
  return !clean || clean === "null" || clean === "undefined" || clean === "__httponly__" || clean === "__cookie__";
}

function extractAuthToken(req) {
  if (!req) return null;
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (authHeader && typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const hdrTok = authHeader.slice(7).trim();
    if (!isPlaceholderToken(hdrTok)) return hdrTok;
  }
  const cookies = parseCookies(req);
  if (cookies[AUTH_COOKIE_NAME] && !isPlaceholderToken(cookies[AUTH_COOKIE_NAME])) {
    return cookies[AUTH_COOKIE_NAME];
  }
  // Security hardening: explicitly ignore URL query-string ?token=... to prevent history/log leakage
  return null;
}

function extractSecurityOtpToken(req) {
  if (!req) return null;
  const hdr = req.headers?.["x-security-token"] || req.headers?.["X-Security-Token"];
  if (hdr && typeof hdr === "string" && !isPlaceholderToken(hdr)) {
    return hdr.trim();
  }
  const cookies = parseCookies(req);
  if (cookies[SECURITY_COOKIE_NAME] && !isPlaceholderToken(cookies[SECURITY_COOKIE_NAME])) {
    return cookies[SECURITY_COOKIE_NAME];
  }
  if (req.body?.security_token && typeof req.body.security_token === "string" && !isPlaceholderToken(req.body.security_token)) {
    return req.body.security_token.trim();
  }
  return null;
}

function buildDeviceContextHash(req) {
  const ua = String(req?.headers?.["user-agent"] || "").trim();
  if (!ua) return "";
  let family = "Other";
  if (/Edg\//i.test(ua)) family = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) family = "Opera";
  else if (/Firefox\//i.test(ua)) family = "Firefox";
  else if (/Chrome\//i.test(ua) || /Electron\//i.test(ua)) family = "Chromium";
  else if (/Safari\//i.test(ua)) family = "Safari";
  else if (/curl|wget|python|node|postman|powershell/i.test(ua)) family = "CLI";

  let os = "OtherOS";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return crypto.createHash("sha256").update(`${family}|${os}|erp_ctx_v1`).digest("hex").slice(0, 16);
}

async function issueSessionToken(sql, user, req) {
  const secret = await resolveSigningSecret(sql);
  const jti = crypto.randomBytes(16).toString("hex");
  const sv = Number(user.session_version || 1) || 1;
  const ctx = buildDeviceContextHash(req);
  const payload = {
    id: user.id,
    username: user.username,
    full_name: user.full_name || user.username,
    role: user.role,
    company_id: user.company_id ?? null,
    employee_id: user.employee_id ?? null,
    jti,
    sv,
    ...(ctx ? { ctx } : {})
  };
  const token = jwt.sign(payload, secret, { algorithm: "HS256", expiresIn: "24h" });
  return { token, jti, sv, ctx };
}

function appendSetCookieHeader(res, cookieStr) {
  if (!res || typeof res.setHeader !== "function") return;
  try {
    const prev = typeof res.getHeader === "function" ? res.getHeader("Set-Cookie") : null;
    if (!prev) {
      res.setHeader("Set-Cookie", [cookieStr]);
    } else if (Array.isArray(prev)) {
      res.setHeader("Set-Cookie", [...prev, cookieStr]);
    } else {
      res.setHeader("Set-Cookie", [String(prev), cookieStr]);
    }
  } catch (_) {}
}

function isHttpsRequest(req) {
  const proto = String(req?.headers?.["x-forwarded-proto"] || "").toLowerCase();
  const host = String(req?.headers?.host || "").toLowerCase();
  if (proto === "https") return true;
  if (process.env.VERCEL && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")) return true;
  return false;
}

function buildCookieString(name, value, { maxAge = 86400, path = "/", sameSite = "Strict", secure = false } = {}) {
  const parts = [
    `${name}=${encodeURIComponent(String(value || ""))}`,
    `Path=${path}`,
    "HttpOnly",
    `SameSite=${sameSite}`,
    `Max-Age=${maxAge}`
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function setHttpOnlyAuthCookie(res, req, token, maxAge = 86400) {
  appendSetCookieHeader(res, buildCookieString(AUTH_COOKIE_NAME, token, {
    maxAge,
    path: "/",
    sameSite: "Strict",
    secure: isHttpsRequest(req)
  }));
}

function clearHttpOnlyAuthCookie(res, req) {
  appendSetCookieHeader(res, buildCookieString(AUTH_COOKIE_NAME, "", {
    maxAge: 0,
    path: "/",
    sameSite: "Strict",
    secure: isHttpsRequest(req)
  }));
}

function setHttpOnlySecurityCookie(res, req, token, maxAge = 1800) {
  appendSetCookieHeader(res, buildCookieString(SECURITY_COOKIE_NAME, token, {
    maxAge,
    path: "/api/super",
    sameSite: "Strict",
    secure: isHttpsRequest(req)
  }));
}

function clearHttpOnlySecurityCookie(res, req) {
  appendSetCookieHeader(res, buildCookieString(SECURITY_COOKIE_NAME, "", {
    maxAge: 0,
    path: "/api/super",
    sameSite: "Strict",
    secure: isHttpsRequest(req)
  }));
}

async function verifySessionToken(req, sql) {
  const token = extractAuthToken(req);
  if (!token) return null;

  let decoded = null;
  try {
    const secret = await resolveSigningSecret(sql);
    decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  } catch (_) {
    return null;
  }
  if (!decoded || !decoded.id) return null;

  // Bind session to Browser/OS family when issued with ctx & request sends User-Agent
  if (decoded.ctx && req?.headers?.["user-agent"]) {
    const reqCtx = buildDeviceContextHash(req);
    if (reqCtx && reqCtx !== decoded.ctx) {
      return null;
    }
  }

  // Server-side revocation check (jti blacklist, session_version mismatch, active flag, logout timestamp)
  if (sql && shouldEnforceDbSessionCheck(sql)) {
    try {
      await ensureSessionSchema(sql);
      const jtiParam = decoded.jti ? String(decoded.jti) : "";
      const rows = await sql`
        SELECT u.id, u.is_active, COALESCE(u.session_version, 1) AS session_version, u.last_logout_at,
               (rt.jti IS NOT NULL) AS is_revoked
        FROM users u
        LEFT JOIN revoked_tokens rt ON rt.jti = ${jtiParam} AND ${Boolean(jtiParam)}
        WHERE u.id = ${parseInt(decoded.id, 10)}
        LIMIT 1
      `;

      if (rows && rows.length > 0) {
        const u = rows[0];
        if (u.is_active === false) return null;
        if (u.is_revoked === true) return null;
        if (decoded.sv && Number(u.session_version || 1) !== Number(decoded.sv)) {
          return null;
        }
        if (u.last_logout_at && decoded.iat) {
          const logoutMs = new Date(u.last_logout_at).getTime();
          const iatMs = Number(decoded.iat) * 1000;
          if (!isNaN(logoutMs) && iatMs < (logoutMs - 2000)) {
            return null;
          }
        }
      } else if (shouldEnforceDbSessionCheck(sql)) {
        return null;
      }
    } catch (err) {
      if (shouldEnforceDbSessionCheck(sql)) {
        return null;
      }
    }
  }

  return decoded;
}

async function revokeUserSessions(sql, userId, { jti = null, bumpVersion = false, markLogout = false } = {}) {
  if (!sql || !userId) return;
  try {
    await ensureSessionSchema(sql);
    const uid = parseInt(userId, 10);
    if (jti) {
      await sql`
        INSERT INTO revoked_tokens (jti, user_id, expires_at, revoked_at)
        VALUES (${String(jti)}, ${uid}, NOW() + INTERVAL '25 hours', NOW())
        ON CONFLICT (jti) DO NOTHING
      `;
      if (Math.random() < 0.05) {
        await sql`DELETE FROM revoked_tokens WHERE expires_at < NOW()`.catch(() => {});
      }
    }
    if (bumpVersion && markLogout) {
      await sql`
        UPDATE users
        SET session_version = COALESCE(session_version, 1) + 1,
            last_logout_at = NOW()
        WHERE id = ${uid}
      `;
    } else if (bumpVersion) {
      await sql`
        UPDATE users
        SET session_version = COALESCE(session_version, 1) + 1
        WHERE id = ${uid}
      `;
    } else if (markLogout) {
      await sql`
        UPDATE users
        SET last_logout_at = NOW()
        WHERE id = ${uid}
      `;
    }
  } catch (_) {}
}

const TRUSTED_ORIGINS = [
  "https://manageetha.in",
  "https://www.manageetha.in",
  "https://marketing.manageetha.in"
];

function isTrustedOrigin(origin) {
  if (!origin || typeof origin !== "string") return false;
  const clean = origin.trim().replace(/\/$/, "").toLowerCase();
  if (TRUSTED_ORIGINS.includes(clean)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(clean)) return true;
  return false;
}

function applyStrictCorsAndCsrf(req, res) {
  const origin = req?.headers?.origin || req?.headers?.Origin || "";
  if (origin) {
    if (isTrustedOrigin(origin)) {
      if (typeof res?.setHeader === "function") {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Vary", "Origin");
      }
    } else {
      // Untrusted external origin calling mutating or credentialed API -> block CSRF cleanly
      const method = String(req?.method || "GET").toUpperCase();
      const hasCookieAuth = Boolean(parseCookies(req)[AUTH_COOKIE_NAME] || parseCookies(req)[SECURITY_COOKIE_NAME]);
      if (hasCookieAuth || ["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
        return { ok: false, status: 403, error: "Untrusted cross-origin request blocked." };
      }
    }
  }

  // Referer double-check on cookie-authenticated mutations when Origin header is omitted
  const method = String(req?.method || "GET").toUpperCase();
  if (!origin && ["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
    const hasCookieAuth = Boolean(parseCookies(req)[AUTH_COOKIE_NAME] || parseCookies(req)[SECURITY_COOKIE_NAME]);
    const hasBearer = Boolean(req?.headers?.authorization || req?.headers?.Authorization);
    const ref = req?.headers?.referer || req?.headers?.Referer || "";
    if (hasCookieAuth && !hasBearer && ref) {
      try {
        const refOrigin = new URL(ref).origin;
        if (!isTrustedOrigin(refOrigin)) {
          return { ok: false, status: 403, error: "Cross-site request blocked (CSRF referer mismatch)." };
        }
      } catch (_) {}
    }
  }

  return { ok: true };
}

function resetAuthSessionCachesForTest() {
  runtimeJwtSecretCache = null;
  runtimeSecretPromise = null;
  sessionSchemaEnsured = false;
  sessionSchemaPromise = null;
}

module.exports = {
  LEGACY_FALLBACK_JWT_SECRET,
  AUTH_COOKIE_NAME,
  SECURITY_COOKIE_NAME,
  hasLiveDbEnv,
  isProductionRuntime,
  getCachedJwtSecret,
  resolveSigningSecret,
  ensureSessionSchema,
  parseCookies,
  extractAuthToken,
  extractSecurityOtpToken,
  buildDeviceContextHash,
  issueSessionToken,
  verifySessionToken,
  revokeUserSessions,
  setHttpOnlyAuthCookie,
  clearHttpOnlyAuthCookie,
  setHttpOnlySecurityCookie,
  clearHttpOnlySecurityCookie,
  isTrustedOrigin,
  applyStrictCorsAndCsrf,
  resetAuthSessionCachesForTest
};
