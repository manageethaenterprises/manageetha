const {
  formatActorDisplayName,
  ensureAuditLogsSchema,
  safeRawExec
} = require("./auditTrail");
const {
  escapeEmailHtml,
  sendErpMailWithFallback
} = require("./settingsHandler");
const { getClientIp, ensureSecurityMonitorSchema } = require("./securityMonitor");
const { safeEmitNotification } = require("./notificationCenter");

const DEFAULT_MOD_ALERT_EMAIL = "inspenox@gmail.com";
const LEGACY_REPLACED_ALERT_EMAIL = "info@inspenox.in";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
let alertColsEnsured = false;

function normalizeAlertRecipientEmail(email) {
  const s = String(email || "").trim();
  if (!s) return "";
  if (s.toLowerCase() === LEGACY_REPLACED_ALERT_EMAIL) return DEFAULT_MOD_ALERT_EMAIL;
  return s;
}

function isValidEmail(email) {
  const s = String(email || "").trim().toLowerCase();
  return Boolean(s && s.length <= 250 && EMAIL_RE.test(s));
}

async function ensureModificationAlertSchema(sql) {
  if (!sql || alertColsEnsured) return;
  await ensureSecurityMonitorSchema(sql).catch(() => {});
  try {
    await sql`ALTER TABLE security_settings ADD COLUMN IF NOT EXISTS modification_alert_email VARCHAR(255) DEFAULT 'inspenox@gmail.com';`;
    await sql`ALTER TABLE security_settings ADD COLUMN IF NOT EXISTS always_notify_alert_email BOOLEAN DEFAULT false;`;
    await sql`
      UPDATE security_settings
      SET modification_alert_email = ${DEFAULT_MOD_ALERT_EMAIL}
      WHERE id = 1
        AND LOWER(TRIM(COALESCE(modification_alert_email, ''))) = ${LEGACY_REPLACED_ALERT_EMAIL}
    `.catch(() => {});
    alertColsEnsured = true;
  } catch (_) {}
}

/**
 * Resolves superadmin email recipients and the configurable fallback alert email.
 * Sends to active superadmins when at least one has a valid email; otherwise falls
 * back to the configured alert email (default: inspenox@gmail.com).
 */
async function getModificationAlertConfig(sql) {
  await ensureModificationAlertSchema(sql);

  let configuredEmail = DEFAULT_MOD_ALERT_EMAIL;
  let alwaysCcAlertEmail = false;
  try {
    const sRows = await sql`
      SELECT modification_alert_email, always_notify_alert_email
      FROM security_settings
      WHERE id = 1
      LIMIT 1
    `;
    if (sRows.length > 0) {
      const candidate = normalizeAlertRecipientEmail(sRows[0].modification_alert_email);
      if (isValidEmail(candidate)) configuredEmail = candidate;
      alwaysCcAlertEmail = sRows[0].always_notify_alert_email === true;
    }
  } catch (_) {}

  let superadminUsers = [];
  try {
    superadminUsers = await sql`
      SELECT id, username, full_name, email
      FROM users
      WHERE LOWER(COALESCE(role, '')) = 'superadmin'
        AND COALESCE(is_active, true) = true
      ORDER BY id ASC
    `;
  } catch (_) {
    try {
      superadminUsers = await sql`
        SELECT id, username, email
        FROM users
        WHERE LOWER(COALESCE(role, '')) = 'superadmin'
          AND COALESCE(is_active, true) = true
        ORDER BY id ASC
      `;
    } catch (_) {}
  }

  const seenEmails = new Set();
  const superadminEmails = [];
  for (const sa of (superadminUsers || [])) {
    const em = normalizeAlertRecipientEmail(sa.email);
    const emLower = em.toLowerCase();
    if (isValidEmail(em) && !seenEmails.has(emLower)) {
      seenEmails.add(emLower);
      superadminEmails.push(em);
    }
  }

  let recipients = [];
  let fallbackUsed = false;
  if (superadminEmails.length > 0) {
    recipients = [...superadminEmails];
    if (alwaysCcAlertEmail && configuredEmail && !seenEmails.has(configuredEmail.toLowerCase())) {
      recipients.push(configuredEmail);
    }
  } else {
    fallbackUsed = true;
    recipients = [configuredEmail || DEFAULT_MOD_ALERT_EMAIL];
  }

  return {
    alert_email: configuredEmail || DEFAULT_MOD_ALERT_EMAIL,
    default_email: DEFAULT_MOD_ALERT_EMAIL,
    always_cc_alert_email: alwaysCcAlertEmail,
    superadmin_emails: superadminEmails,
    active_superadmins: (superadminUsers || []).map((u) => {
      const resolvedEmail = normalizeAlertRecipientEmail(u.email);
      return {
        id: u.id,
        username: u.username,
        full_name: u.full_name || null,
        email: resolvedEmail && isValidEmail(resolvedEmail) ? resolvedEmail : null
      };
    }),
    recipients,
    fallback_used: fallbackUsed
  };
}

async function saveModificationAlertConfig(sql, { alertEmail, alwaysCcAlertEmail, actorUser }) {
  await ensureModificationAlertSchema(sql);
  const cleanEmail = normalizeAlertRecipientEmail(alertEmail);
  if (!isValidEmail(cleanEmail)) {
    const err = new Error("Please enter a valid notification email address.");
    err.statusCode = 400;
    throw err;
  }
  const ccFlag = Boolean(alwaysCcAlertEmail);
  await sql`
    UPDATE security_settings
    SET modification_alert_email = ${cleanEmail},
        always_notify_alert_email = ${ccFlag},
        updated_by = ${actorUser?.id || null},
        updated_at = NOW()
    WHERE id = 1
  `;
  return getModificationAlertConfig(sql);
}

function normalizeComparableValue(val, type = "string") {
  if (val === null || val === undefined) return "";
  if (type === "date") {
    if (val instanceof Date && !isNaN(val.getTime())) return val.toISOString().split("T")[0];
    const s = String(val).trim();
    if (!s) return "";
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const parsed = new Date(s);
    return !isNaN(parsed.getTime()) ? parsed.toISOString().split("T")[0] : s;
  }
  if (type === "number") {
    if (val === "") return "";
    const n = parseFloat(val);
    return isNaN(n) ? String(val).trim() : n.toFixed(2);
  }
  return String(val).trim();
}

function computeFieldChanges(fieldSpecs, beforeObj, afterObj) {
  const changes = [];
  for (const spec of (fieldSpecs || [])) {
    const oldVal = normalizeComparableValue(beforeObj ? beforeObj[spec.key] : "", spec.type || "string");
    const newVal = normalizeComparableValue(afterObj ? afterObj[spec.key] : "", spec.type || "string");
    if (oldVal !== newVal) {
      changes.push({
        field: spec.key,
        label: spec.label,
        oldValue: oldVal || "—",
        newValue: newVal || "—"
      });
    }
  }
  return changes;
}

function formatIstNow() {
  try {
    return new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true
    });
  } catch (_) {
    return new Date().toISOString();
  }
}

async function sendDocumentModificationAlertEmail(sql, {
  docType,
  docNumber,
  companyId,
  companyName,
  user,
  clientIp,
  changes
}) {
  if (!Array.isArray(changes) || changes.length === 0) {
    return { sent: false, skipped: true, reason: "No field modifications detected", recipients: [] };
  }

  let cfg = null;
  try {
    cfg = await getModificationAlertConfig(sql);
  } catch (cfgErr) {
    return { sent: false, recipients: [], error: cfgErr.message };
  }

  const recipients = Array.isArray(cfg.recipients) && cfg.recipients.length > 0
    ? cfg.recipients
    : [DEFAULT_MOD_ALERT_EMAIL];

  const actorLabel = formatActorDisplayName(user);
  const compLabel = String(companyName || "Business ERP Suite").trim() || "Business ERP Suite";
  const docLabel = `${docType} #${docNumber}`;
  const whenIst = formatIstNow();

  const diffRowsHtml = changes.map((c) => `
    <tr>
      <td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:700;color:#1e293b;">${escapeEmailHtml(c.label)}</td>
      <td style="padding:8px 10px;border:1px solid #e2e8f0;color:#b91c1c;background:#fef2f2;">${escapeEmailHtml(c.oldValue)}</td>
      <td style="padding:8px 10px;border:1px solid #e2e8f0;color:#15803d;background:#f0fdf4;font-weight:600;">${escapeEmailHtml(c.newValue)}</td>
    </tr>
  `).join("");

  const htmlBody = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#f8fafc;padding:20px;margin:0;color:#1e293b;">
      <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.06);">
        <div style="background:linear-gradient(135deg,#1e293b,#4f46e5);color:#ffffff;padding:20px 24px;">
          <div style="font-size:11px;letter-spacing:1.1px;text-transform:uppercase;opacity:0.85;">Document Modification Alert &bull; ${escapeEmailHtml(compLabel)}</div>
          <h2 style="margin:6px 0 0;font-size:19px;">${escapeEmailHtml(docLabel)} Modified</h2>
        </div>
        <div style="padding:22px 24px;">
          <div style="background:#f1f5f9;border-radius:8px;padding:12px 14px;font-size:12.5px;line-height:1.7;margin-bottom:18px;">
            <div><strong>Modified By:</strong> ${escapeEmailHtml(actorLabel)} (${escapeEmailHtml(user?.role || "staff")})</div>
            <div><strong>Company / Branch:</strong> ${escapeEmailHtml(compLabel)}</div>
            <div><strong>Timestamp (IST):</strong> ${escapeEmailHtml(whenIst)}</div>
            <div><strong>IP Address:</strong> <span style="font-family:monospace;">${escapeEmailHtml(clientIp || "unknown")}</span></div>
            <div><strong>Alert Mode:</strong> ${cfg.fallback_used ? "Fallback Alert Email (No superadmin email configured)" : "Superadmin Account Emails"}</div>
          </div>
          <div style="font-size:13px;font-weight:700;margin-bottom:8px;color:#0f172a;">Modified Details (${changes.length} change${changes.length === 1 ? "" : "s"})</div>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="background:#f8fafc;">
                <th style="padding:8px 10px;border:1px solid #e2e8f0;text-align:left;">Field</th>
                <th style="padding:8px 10px;border:1px solid #e2e8f0;text-align:left;">Previous Value</th>
                <th style="padding:8px 10px;border:1px solid #e2e8f0;text-align:left;">Updated Value</th>
              </tr>
            </thead>
            <tbody>${diffRowsHtml}</tbody>
          </table>
          <p style="font-size:11.5px;color:#64748b;margin-top:16px;margin-bottom:0;">
            This modification has also been recorded in <strong>System-Wide Action &amp; Audit Logs</strong> for future compliance reference.
          </p>
        </div>
      </div>
    </body>
    </html>
  `;

  const textLines = [
    `${docLabel} modified in ${compLabel}`,
    `Modified By: ${actorLabel} (${user?.role || "staff"})`,
    `Time (IST): ${whenIst}`,
    `IP: ${clientIp || "unknown"}`,
    "",
    "Changes:",
    ...changes.map((c) => `- ${c.label}: "${c.oldValue}" -> "${c.newValue}"`)
  ];

  try {
    const mailRes = await sendErpMailWithFallback(sql, {
      companyId: companyId || null,
      userId: user?.id || null,
      fromLabel: `${compLabel} Audit Alert`,
      to: recipients.join(", "),
      subject: `✏️ ${docLabel} Edited by ${actorLabel} — ${compLabel}`,
      html: htmlBody,
      text: textLines.join("\n"),
      logSubject: `Edit Alert: ${docLabel} (${changes.length} change${changes.length === 1 ? "" : "s"})`,
      logBodyText: textLines.join("\n").slice(0, 1900),
      fallbackWarnPrefix: "ERP SMTP edit-alert send failed, falling back to inspenox@gmail.com:"
    });
    return {
      sent: true,
      recipients,
      mailer: mailRes.mailer,
      fallback_used: cfg.fallback_used
    };
  } catch (err) {
    console.warn("Modification alert email failed:", err.message);
    return {
      sent: false,
      recipients,
      fallback_used: cfg.fallback_used,
      error: err.message
    };
  }
}

async function recordSalesDocumentModification(sql, store, {
  docType,
  actionName,
  docNumber,
  recordId,
  saleId,
  entityTable,
  companyId,
  companyName,
  user,
  req,
  changes,
  oldSnapshot,
  newSnapshot
}) {
  const clientIp = getClientIp(req);
  const emailAlert = await sendDocumentModificationAlertEmail(sql, {
    docType,
    docNumber,
    companyId,
    companyName,
    user,
    clientIp,
    changes
  });

  if (store && store.audit) {
    store.audit.explicitAuditLogged = true;
  }

  await ensureAuditLogsSchema(sql);

  const actorName = formatActorDisplayName(user);
  const idsList = [...new Set([recordId, saleId].map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n) && n > 0))];
  const oldJson = JSON.stringify(oldSnapshot || {});
  const newPayloadObj = {
    doc_type: docType,
    doc_number: docNumber,
    sale_id: saleId || null,
    changes: changes || [],
    new_values: newSnapshot || {},
    email_alert: emailAlert
  };
  let newJson = JSON.stringify(newPayloadObj);
  if (newJson.length > 7500) {
    newPayloadObj.new_values = { truncated: true };
    newJson = JSON.stringify(newPayloadObj).slice(0, 7500);
  }

  const diffPreview = (changes && changes.length > 0)
    ? changes.slice(0, 5).map((c) => `${c.label}: "${c.oldValue}" -> "${c.newValue}"`).join("; ") +
      (changes.length > 5 ? ` (+${changes.length - 5} more)` : "")
    : "Saved without field changes";
  const emailNote = emailAlert.sent
    ? ` | Emailed: ${(emailAlert.recipients || []).join(", ")}`
    : (emailAlert.skipped ? "" : ` | Email pending/error`);
  const reasonStr = `${docType} #${docNumber}: ${diffPreview}${emailNote}`.slice(0, 240);

  await safeRawExec(
    sql,
    `INSERT INTO audit_logs (
      company_id, user_id, username, user_full_name, action, module, entity,
      record_id, record_ids_json, old_value_json, new_value_json, reason, ip_address
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      companyId || null,
      user?.id || null,
      user?.username || null,
      actorName,
      `POST:${actionName}`.slice(0, 78),
      "sales",
      entityTable,
      recordId || saleId || null,
      JSON.stringify(idsList),
      oldJson.slice(0, 7500),
      newJson,
      reasonStr,
      String(clientIp || "").slice(0, 58) || null
    ]
  ).catch(() => {});

  if (Array.isArray(changes) && changes.length > 0) {
    const hasCriticalField = changes.some((c) => ["invoice_number", "challan_number", "grand_total", "taxable_total", "tax_total"].includes(c.field));
    await safeEmitNotification(sql, {
      companyId: companyId || null,
      companyName: companyName || null,
      roles: [],
      includeSuperadmins: true,
      matchMenuAccess: false,
      superadminOnly: true,
      excludeActor: false,
      actorUser: user,
      priority: hasCriticalField ? "critical" : "high",
      module: "sales",
      category: "sales_document_modified",
      icon: hasCriticalField ? "🚨" : "✏️",
      title: `${docType} #${docNumber} Modified by ${actorName}`,
      message: `${diffPreview}${companyName ? ` (${companyName})` : ""}`,
      targetRoute: "sales_invoices",
      referenceType: entityTable,
      referenceId: recordId || saleId || null,
      metadata: { doc_type: docType, doc_number: docNumber, changes_count: changes.length }
    });
  }

  return { emailAlert, reasonStr };
}

function resetModificationAlertCache() {
  alertColsEnsured = false;
}

module.exports = {
  DEFAULT_MOD_ALERT_EMAIL,
  isValidEmail,
  ensureModificationAlertSchema,
  getModificationAlertConfig,
  saveModificationAlertConfig,
  normalizeComparableValue,
  computeFieldChanges,
  sendDocumentModificationAlertEmail,
  recordSalesDocumentModification,
  resetModificationAlertCache
};
