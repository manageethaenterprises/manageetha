/**
 * Shared Input Sanitization & SQL Injection Prevention Helpers
 * Protects all query parameters, JSON body payloads, integer/date filters,
 * and LIKE/ILIKE search terms across every API endpoint.
 */

const PROTO_POLLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// Exact multi-token SQL injection signatures designed to block malicious SQLi probes
// without false-positives on legitimate business names, notes, or punctuation.
const SQLI_PATTERNS = [
  /\bUNION\s+(?:ALL\s+)?(?:\/\*[\s\S]*?\*\/\s*)?SELECT\b/i,
  /;\s*(?:SELECT|INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE|EXEC(?:UTE)?|CALL|COPY|DO)\b/i,
  /(?:['"`]|\))\s*(?:OR|AND)\s+(?:['"`]?[A-Za-z0-9_]+['"`]?\s*(?:=|!=|<>|LIKE|ILIKE)\s*['"`]?[A-Za-z0-9_]+|TRUE\b|FALSE\b)/i,
  /(?:['"`]\s*;\s*--|^\s*['"`]\s*--|['"`]\s*--(?:\s|$))/i,
  /\b(?:PG_SLEEP|SLEEP|WAITFOR\s+DELAY|BENCHMARK|DBMS_PIPE\.RECEIVE_MESSAGE|XP_CMDSHELL|LO_IMPORT|LO_EXPORT|PG_READ_FILE)\s*\(/i,
  /\b(?:INFORMATION_SCHEMA\.(?:TABLES|COLUMNS|SCHEMATA|ROUTINES)|PG_CATALOG\.|SQLITE_MASTER)\b/i,
  /\/\*![0-9]*[\s\S]*?\*\/|['"`]\s*\/\*[\s\S]*?\*\//i
];

const BODY_EXEMPT_FIELD_RE = /(password|passcode|app_password|dataUrl|logo_data|opening_balance_doc|doc_data|signature_data|image_data|attachments_json|custom_menus_json|body_html|html_content)/i;

function stripNullBytes(str) {
  return String(str).replace(/\u0000/g, "");
}

function containsSqlInjectionPattern(value) {
  if (typeof value !== "string") return false;
  const clean = stripNullBytes(value);
  if (!clean || clean.length < 3) return false;
  // Never flag binary data URLs
  if (/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(clean)) return false;
  return SQLI_PATTERNS.some((re) => re.test(clean));
}

function sanitizeValueRecursive(val, keyPath, errors, checkSqli = true, depth = 0) {
  if (depth > 16) return val;
  if (val === null || val === undefined) return val;

  if (typeof val === "string") {
    const clean = stripNullBytes(val);
    const shouldCheck = checkSqli && !BODY_EXEMPT_FIELD_RE.test(keyPath || "");
    if (shouldCheck && containsSqlInjectionPattern(clean)) {
      errors.push(keyPath || "input");
    }
    return clean;
  }

  if (Array.isArray(val)) {
    return val.map((item, idx) =>
      sanitizeValueRecursive(item, `${keyPath}[${idx}]`, errors, checkSqli, depth + 1)
    );
  }

  if (typeof val === "object") {
    const cleanObj = {};
    for (const [k, v] of Object.entries(val)) {
      if (PROTO_POLLUTION_KEYS.has(k)) {
        errors.push(`forbidden_key:${k}`);
        continue;
      }
      const nextPath = keyPath ? `${keyPath}.${k}` : k;
      cleanObj[k] = sanitizeValueRecursive(v, nextPath, errors, checkSqli, depth + 1);
    }
    return cleanObj;
  }

  return val;
}

function validateAndSanitizeRequest(req) {
  const errors = [];
  if (!req || typeof req !== "object") {
    return { ok: true };
  }

  if (req.query && typeof req.query === "object") {
    req.query = sanitizeValueRecursive(req.query, "query", errors, true, 0);
  }

  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValueRecursive(req.body, "body", errors, true, 0);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      blockedField: errors[0],
      error: "Invalid characters or unsafe SQL syntax detected in input."
    };
  }
  return { ok: true };
}

function toSafeInt(val, fallback = null) {
  if (val === null || val === undefined || val === "" || val === "all") return fallback;
  const s = String(val).trim();
  if (!/^-?\d+$/.test(s)) return fallback;
  const n = parseInt(s, 10);
  return Number.isSafeInteger(n) ? n : fallback;
}

function toSafeDateStr(val, fallback = null) {
  if (val === null || val === undefined || val === "") return fallback;
  const s = String(val).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return fallback;
  const dt = new Date(`${s}T00:00:00Z`);
  return isNaN(dt.getTime()) ? fallback : s;
}

function escapeIlikePattern(val) {
  if (val === null || val === undefined) return "";
  return stripNullBytes(val).replace(/[\\%_]/g, "\\$&");
}

module.exports = {
  SQLI_PATTERNS,
  stripNullBytes,
  containsSqlInjectionPattern,
  validateAndSanitizeRequest,
  toSafeInt,
  toSafeDateStr,
  escapeIlikePattern
};
