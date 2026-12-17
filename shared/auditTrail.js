const MODULE_AUDIT_TABLES = {
  super: [
    "companies",
    "users",
    "company_invoice_formats",
    "company_payment_terms",
    "document_sequences",
    "financial_years",
    "invoice_series_rules",
    "menus",
    "menu_categories",
    "notifications",
    "payment_terms_config",
    "role_menu_mappings",
    "roles",
    "security_settings",
    "smtp_settings",
    "sms_company_settings",
    "sms_template_mappings",
    "work_schedules",
    "employee_tasks"
  ],
  employees: [
    "employees",
    "dealers",
    "financers",
    "customers"
  ],
  attendance: [
    "attendance",
    "leave_applications",
    "leave_requests"
  ],
  payroll: [
    "payroll",
    "employee_advances",
    "employee_advance_receipts",
    "leave_types"
  ],
  inventory: [
    "suppliers",
    "product_categories",
    "product_suppliers",
    "products",
    "inventory_transactions",
    "inter_branch_transfers",
    "purchase_orders",
    "purchase_order_items",
    "purchases",
    "purchase_items",
    "hsn_codes",
    "entity_ledger"
  ],
  sales: [
    "sales",
    "sale_items",
    "sale_payments",
    "delivery_challans",
    "invoices",
    "payments",
    "payment_allocations",
    "receipts",
    "sales_returns"
  ],
  accountant: [
    "expenses",
    "assets_liabilities",
    "loans",
    "loan_installments",
    "capital_entries",
    "bank_accounts",
    "bank_statements",
    "bank_statement_transactions",
    "bank_payment_details",
    "credit_payment_details",
    "upi_payment_details",
    "daily_store_reports"
  ],
  services: [
    "service_jobs",
    "service_parts",
    "service_payments",
    "mechanics"
  ],
  marketing: [
    "email_campaigns",
    "email_templates",
    "email_logs",
    "sms_campaigns",
    "sms_delivery_logs",
    "sms_logs"
  ]
};

const AUDITED_TABLES = new Set(Object.values(MODULE_AUDIT_TABLES).flat());
const AUDIT_ENSURED_CACHE = new Map();
let auditLogSchemaPromise = null;

function sanitizeIdentifier(name) {
  const s = String(name || "").trim().toLowerCase();
  return /^[a-z_][a-z0-9_]*$/.test(s) ? s : null;
}

function formatActorDisplayName(user) {
  if (!user || typeof user !== "object") return "system";
  const username = String(user.username || "").trim();
  const fullName = String(user.full_name || "").trim();
  if (fullName && username && fullName.toLowerCase() !== username.toLowerCase()) {
    return `${fullName} (${username})`.slice(0, 145);
  }
  return (fullName || username || (user.id ? `User #${user.id}` : "system")).slice(0, 145);
}

function safeRawExec(sqlFn, query, params) {
  if (!sqlFn) return Promise.resolve([]);
  try {
    if (typeof sqlFn.unsafe === "function") {
      return Promise.resolve(sqlFn.unsafe(query, params));
    }
    if (typeof sqlFn.query === "function") {
      return Promise.resolve(sqlFn.query(query, params));
    }
    if (typeof sqlFn === "function") {
      return Promise.resolve(Array.isArray(params) && params.length > 0 ? sqlFn(query, params) : sqlFn(query));
    }
  } catch (err) {
    return Promise.reject(err);
  }
  return Promise.resolve([]);
}

/**
 * Ensures modified_by, modified_by_name, modified_at columns exist on the given module tables
 * in a single round-trip DO block (with sequential ALTER fallback).
 * Cached per lambda instance so warm requests incur zero extra queries.
 */
function ensureAuditColumnsForTables(sql, cacheKey, tables) {
  const safeTables = (Array.isArray(tables) ? tables : [])
    .map(sanitizeIdentifier)
    .filter(Boolean);
  if (!sql || safeTables.length === 0 || typeof sql.unsafe !== "function") return Promise.resolve();

  const key = String(cacheKey || safeTables.join(","));
  if (AUDIT_ENSURED_CACHE.has(key)) {
    return AUDIT_ENSURED_CACHE.get(key);
  }

  const runEnsure = async () => {
    const arraySqlList = safeTables.map((t) => `'${t}'`).join(",");
    const doBlock = `
      DO $audit$
      DECLARE t text;
      BEGIN
        FOREACH t IN ARRAY ARRAY[${arraySqlList}] LOOP
          IF to_regclass(quote_ident(t)) IS NOT NULL THEN
            BEGIN
              EXECUTE format(
                'ALTER TABLE %I ADD COLUMN IF NOT EXISTS modified_by INT, ADD COLUMN IF NOT EXISTS modified_by_name VARCHAR(150), ADD COLUMN IF NOT EXISTS modified_at TIMESTAMP DEFAULT NOW()',
                t
              );
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
          END IF;
        END LOOP;
      END $audit$;
    `;
    try {
      await safeRawExec(sql, doBlock);
    } catch (_) {
      for (const tbl of safeTables) {
        await safeRawExec(
          sql,
          `ALTER TABLE IF EXISTS "${tbl}" ADD COLUMN IF NOT EXISTS modified_by INT, ADD COLUMN IF NOT EXISTS modified_by_name VARCHAR(150), ADD COLUMN IF NOT EXISTS modified_at TIMESTAMP DEFAULT NOW()`
        ).catch(() => {});
      }
    }
  };

  const promise = runEnsure().catch(() => {
    AUDIT_ENSURED_CACHE.delete(key);
  });
  AUDIT_ENSURED_CACHE.set(key, promise);
  return promise;
}

function ensureAuditLogsSchema(baseSql) {
  if (!baseSql || (typeof baseSql.unsafe !== "function" && typeof baseSql !== "function")) {
    return Promise.resolve();
  }
  if (auditLogSchemaPromise) return auditLogSchemaPromise;

  auditLogSchemaPromise = Promise.all([
    safeRawExec(
      baseSql,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        company_id INT,
        user_id INT,
        username VARCHAR(120),
        user_full_name VARCHAR(150),
        timestamp TIMESTAMP DEFAULT NOW(),
        action VARCHAR(80) NOT NULL,
        module VARCHAR(60),
        entity VARCHAR(60),
        record_id INT,
        record_ids_json TEXT,
        old_value_json TEXT,
        new_value_json TEXT,
        reason TEXT,
        ip_address VARCHAR(60),
        created_at TIMESTAMP DEFAULT NOW()
      )`
    ),
    safeRawExec(
      baseSql,
      `ALTER TABLE IF EXISTS audit_logs
       ADD COLUMN IF NOT EXISTS username VARCHAR(120),
       ADD COLUMN IF NOT EXISTS user_full_name VARCHAR(150),
       ADD COLUMN IF NOT EXISTS record_ids_json TEXT,
       ADD COLUMN IF NOT EXISTS timestamp TIMESTAMP DEFAULT NOW(),
       ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW()`
    ),
    safeRawExec(baseSql, `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS full_name VARCHAR(150)`)
  ])
    .then(() =>
      Promise.all([
        safeRawExec(baseSql, `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC)`).catch(() => {}),
        safeRawExec(baseSql, `CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity, record_id)`).catch(() => {})
      ])
    )
    .catch(() => {
      auditLogSchemaPromise = null;
    });

  return auditLogSchemaPromise;
}

const SKIP_AUDIT_ACTIONS = new Set([
  "heartbeat",
  "me",
  "login",
  "verify-otp",
  "security-send-otp",
  "security-verify-otp",
  "security-heartbeat"
]);

function isMutatingAuditRequest(req, serviceName, actionVal) {
  if (!req) return false;
  const method = String(req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  if (serviceName === "setup") return false;
  const act = String(actionVal || "").trim().toLowerCase();
  if (SKIP_AUDIT_ACTIONS.has(act)) return false;
  return true;
}

function extractSingleWhereId(strippedQuery, values) {
  if (!strippedQuery || !Array.isArray(values) || values.length === 0) return [];
  const m = strippedQuery.match(/\bWHERE\s+(?:[a-z_]+\.)?id\s*=\s*\$(\d+)\s*;?\s*$/i);
  if (!m) return [];
  const idx = parseInt(m[1], 10) - 1;
  if (idx < 0 || idx >= values.length) return [];
  const idVal = Number(values[idx]);
  return Number.isInteger(idVal) && idVal > 0 ? [idVal] : [];
}

function parseSqlMutation(queryText, res, values) {
  if (!queryText || typeof queryText !== "string") return null;
  const stripped = queryText.replace(/\/\*[\s\S]*?\*\/|--[^\n]*/g, " ").trim();

  let op = null;
  let table = null;

  let m = stripped.match(/^(?:WITH\b[\s\S]*?\)\s*)?INSERT\s+INTO\s+"?([a-z_][a-z0-9_]*)"?/i);
  if (m) {
    op = "INSERT";
    table = m[1].toLowerCase();
  } else {
    m = stripped.match(/^(?:WITH\b[\s\S]*?\)\s*)?UPDATE\s+"?([a-z_][a-z0-9_]*)"?\s+SET\b/i);
    if (m) {
      op = "UPDATE";
      table = m[1].toLowerCase();
    } else {
      m = stripped.match(/^(?:WITH\b[\s\S]*?\)\s*)?DELETE\s+FROM\s+"?([a-z_][a-z0-9_]*)"?/i);
      if (m) {
        op = "DELETE";
        table = m[1].toLowerCase();
      }
    }
  }

  if (!op || !table || !AUDITED_TABLES.has(table)) return null;

  const ids = [];
  if (Array.isArray(res)) {
    for (const row of res) {
      const idNum = row && Number(row.id);
      if (Number.isInteger(idNum) && idNum > 0) {
        ids.push(idNum);
      }
    }
  }
  if (ids.length === 0 && (op === "UPDATE" || op === "DELETE")) {
    const fallbackIds = extractSingleWhereId(stripped, values);
    ids.push(...fallbackIds);
  }

  const alreadyStamped =
    /\bmodified_by_name\s*=/.test(stripped) ||
    /\bmodified_by_name\b[\s\S]*?\bVALUES\b/i.test(stripped);

  return { op, table, ids, alreadyStamped };
}

async function inspectAndStampSqlMutation(baseSql, store, queryText, res, values) {
  if (!store || !store.audit || !store.audit.shouldAudit) return;
  if (process.env.DISABLE_AUDIT_AUTO_STAMP === "1") return;

  const parsed = parseSqlMutation(queryText, res, values);
  if (!parsed) return;

  store.audit.mutations.push({
    op: parsed.op,
    table: parsed.table,
    ids: parsed.ids
  });

  if (
    (parsed.op === "INSERT" || parsed.op === "UPDATE") &&
    parsed.ids.length > 0 &&
    !parsed.alreadyStamped &&
    baseSql
  ) {
    const actorId = store.audit.actorId || null;
    const actorName = store.audit.actorName || "system";
    const nowIso = new Date().toISOString();

    if (Array.isArray(res)) {
      for (const row of res) {
        if (row && typeof row === "object") {
          row.modified_by = actorId;
          row.modified_by_name = actorName;
          row.modified_at = nowIso;
        }
      }
    }

    const safeTable = sanitizeIdentifier(parsed.table);
    if (safeTable) {
      await safeRawExec(
        baseSql,
        `UPDATE "${safeTable}" SET modified_by = $1, modified_by_name = $2, modified_at = NOW() WHERE id = ANY($3::int[])`,
        [actorId, actorName, parsed.ids]
      ).catch(() => {});
    }
  }
}

const SENSITIVE_KEY_RE = /(password|pass_hash|hash|secret|token|otp|pin|data_url|logo_data|photo|signature|attachment|attachments_json|file_data|opening_balance_doc|base64|qr_code)/i;

function sanitizeAuditValue(val, depth = 0) {
  if (val === null || val === undefined) return undefined;
  if (depth > 2) return "[nested]";
  if (typeof val === "boolean" || typeof val === "number") return val;
  if (typeof val === "string") {
    if (val.startsWith("data:") || val.length > 350) {
      return val.startsWith("data:") ? `[data-uri ${val.length} chars]` : `${val.slice(0, 220)}...`;
    }
    return val;
  }
  if (Array.isArray(val)) {
    const sliced = val.slice(0, 12).map((item) => sanitizeAuditValue(item, depth + 1));
    if (val.length > 12) sliced.push(`...+${val.length - 12} more`);
    return sliced;
  }
  if (typeof val === "object") {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[redacted]";
        continue;
      }
      const clean = sanitizeAuditValue(v, depth + 1);
      if (clean !== undefined) {
        out[k] = clean;
        count += 1;
      }
      if (count >= 25) break;
    }
    return out;
  }
  return undefined;
}

function buildSanitizedRequestSummary(req) {
  if (!req) return "{}";
  try {
    const summaryObj = {};
    if (req.query && typeof req.query === "object") {
      const qClean = sanitizeAuditValue(req.query, 0);
      if (qClean && Object.keys(qClean).length > 0) summaryObj.query = qClean;
    }
    if (req.body && typeof req.body === "object") {
      const bClean = sanitizeAuditValue(req.body, 0);
      if (bClean && Object.keys(bClean).length > 0) summaryObj.body = bClean;
    }
    const serialized = JSON.stringify(summaryObj);
    return serialized.length > 3500 ? `${serialized.slice(0, 3480)}...` : serialized;
  } catch (_) {
    return "{}";
  }
}

async function flushRequestAuditLog(baseSql, store, trackedStatus) {
  if (!baseSql || !store || !store.audit || !store.audit.shouldAudit) return;
  if (Number(trackedStatus) >= 400) return;
  const mutations = Array.isArray(store.audit.mutations) ? store.audit.mutations : [];
  if (mutations.length === 0) return;

  await ensureAuditLogsSchema(baseSql);

  const primary = mutations[0];
  const allAffected = [];
  const seenKey = new Set();
  for (const m of mutations) {
    const key = `${m.op}:${m.table}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      allAffected.push({
        op: m.op,
        table: m.table,
        ids: Array.from(new Set(m.ids || [])).slice(0, 50)
      });
    }
  }

  const allIds = Array.from(new Set(mutations.flatMap((m) => m.ids || []))).slice(0, 50);
  const firstId = allIds.length > 0 ? allIds[0] : null;
  const actionStr = store.audit.action
    ? `${store.audit.method}:${store.audit.action}`.slice(0, 78)
    : `${primary.op} ${primary.table}`.slice(0, 78);

  const detailsPayload = {
    method: store.audit.method,
    endpoint: store.audit.endpoint,
    affected: allAffected,
    payload: store.audit.payloadSummary
  };
  let newValJson = "{}";
  try {
    const raw = JSON.stringify(detailsPayload);
    newValJson = raw.length > 3800 ? `${raw.slice(0, 3780)}...` : raw;
  } catch (_) {}

  const recordIdsJson = JSON.stringify(allIds);

  await safeRawExec(
    baseSql,
    `INSERT INTO audit_logs (
      company_id, user_id, username, user_full_name, action, module, entity,
      record_id, record_ids_json, new_value_json, reason, ip_address
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      store.audit.companyId || null,
      store.audit.actorId || null,
      store.audit.actorUsername || null,
      store.audit.actorName || "system",
      actionStr,
      String(store.audit.module || "").slice(0, 58) || null,
      String(primary.table || "").slice(0, 58) || null,
      firstId,
      recordIdsJson,
      newValJson,
      mutations.map((m) => `${m.op} ${m.table}`).filter((v, i, a) => a.indexOf(v) === i).join(", ").slice(0, 240),
      String(store.audit.ip || "").slice(0, 58) || null
    ]
  ).catch(() => {});
}

function resetAuditEnsureCache() {
  AUDIT_ENSURED_CACHE.clear();
  auditLogSchemaPromise = null;
}

module.exports = {
  MODULE_AUDIT_TABLES,
  AUDITED_TABLES,
  formatActorDisplayName,
  ensureAuditColumnsForTables,
  ensureAuditLogsSchema,
  isMutatingAuditRequest,
  parseSqlMutation,
  inspectAndStampSqlMutation,
  buildSanitizedRequestSummary,
  flushRequestAuditLog,
  resetAuditEnsureCache
};
