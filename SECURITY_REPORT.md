# Inspenox Business Suite — Security Posture, Attack Prevention & Operations Report

> **Platform**: Multi-Tenant Cloud ERP (`manageetha.in` — Manaswini Enterprises & Geetha Enterprises)  
> **Architecture**: 12 Vercel Serverless Node.js APIs (`api/*.js`), Neon Serverless PostgreSQL (`@neondatabase/serverless`), Zero-Build SPA (`admin/*`), Windows Electron Shell (`desktop/*`)  
> **Prepared**: December 2026 | **Confidential — Internal Engineering & Administration Only**

---

## 1. Executive Security Summary

**Inspenox Business Suite** enforces defense-in-depth across authentication, session custody, role-based access control (RBAC), multi-tenant data isolation, SQL query construction, file uploads, frontend rendering, and hosting boundaries. Every security claim in this report reflects controls implemented and verified in the codebase and covered by the automated test suites.

| Security Layer | Protection Status | Primary Enforcement Modules |
| :--- | :--- | :--- |
| **Session & Token Custody** | Strong (`HttpOnly; SameSite=Strict` JWT + `jti` / `session_version` revocation + device fingerprint `ctx`) | [shared/authSession.js](shared/authSession.js), [api/auth.js](api/auth.js) |
| **CSRF & Cross-Origin Defense** | Strict origin allowlist (no `*` wildcard) + `Origin`/`Referer` check on mutations | [shared/authSession.js](shared/authSession.js), [vercel.json](vercel.json), [dev-server.js](dev-server.js) |
| **SQL Injection Prevention** | Parameterized tagged-template SQL + pre-SQL signature blocker (`HTTP 400`, 0 DB queries) | [shared/sqlSafety.js](shared/sqlSafety.js), [shared/securityMonitor.js](shared/securityMonitor.js) |
| **RBAC & Tenant Isolation (IDOR)** | Centralized `hasAnyRole`, `isSuperadminUser`, `canAccessCompany`, superadmin privilege locks | [shared/sqlSafety.js](shared/sqlSafety.js), all `api/*.js` handlers |
| **Brute-Force & OTP Security** | CSPRNG `crypto.randomInt` OTPs, 5-attempt OTP lockout, IP / IP+User login blocklist | [shared/securityMonitor.js](shared/securityMonitor.js), [shared/securityAdminHandler.js](shared/securityAdminHandler.js), [shared/settingsHandler.js](shared/settingsHandler.js) |
| **Upload Malware & DoS Defense** | `< 10 MB` cap, magic-byte validation, pixel/ZIP/PDF bomb rejection, `script-src 'none'` preview | [shared/uploadSecurity.js](shared/uploadSecurity.js), [admin/dashboard.js](admin/dashboard.js) |
| **XSS, Clickjacking & Exports** | `esc(...)` HTML sanitization, `X-Frame-Options: SAMEORIGIN`, CSP, `sanitizeCsvCell`, CR/LF stripping | [admin/dashboard.js](admin/dashboard.js), [vercel.json](vercel.json), [api/marketing.js](api/marketing.js) |
| **Static Source & Log Hygiene** | `outputDirectory: "public"` build isolation + Express blocks + production error scrubbing | [package.json](package.json), [vercel.json](vercel.json), [dev-server.js](dev-server.js) |

> **Important Operational Reality**: Code-level controls prevent external exploits and unauthorized API actions, but **disaster recovery (daily database backups)** and **edge traffic/runtime log retention** depend on Vercel, Cloudflare, Neon, and Superadmin operational discipline detailed in Sections 5 and 6.

---

## 2. Attacks Prevented & Technical Controls in Codebase

### 2.1 Session Hijacking, JWT Forgery & CSRF Attacks
* **Attacks Prevented**: Forged/manipulated JWTs (`alg: none` or public fallback secret guessing), XSS `localStorage` token theft, URL history/referrer token leakage (`?token=`), replay of stolen tokens from a different browser/OS or after logout/password change/account disable, and cross-site request forgery (CSRF).
* **Implemented Controls**:
  * **Cryptographic Signing (`HS256`)**: [`shared/authSession.js`](shared/authSession.js) signs JWTs using `process.env.JWT_SECRET` (if `>= 16` chars and non-legacy) or automatically generates and stores a 512-bit `crypto.randomBytes(64)` secret inside the PostgreSQL `security_runtime_secrets` table (`resolveSigningSecret`).
  * **`HttpOnly` SameSite Cookies**: Production/HTTPS logins and Security Page 2FA verifications issue `erp_auth` (`Path=/`) and `erp_sec_token` (`Path=/api/super`) with `HttpOnly; SameSite=Strict` (plus `Secure` over HTTPS) and omit raw JWTs from the JSON response body (`X-Erp-Session-Mode: httponly`).
  * **Device Context Binding (`ctx`)**: Each token embeds a SHA-256 hash of browser family and OS (`Chrome/Edge/Firefox/Safari/CLI` + OS). Replaying a cookie/token from a different client environment (e.g., Windows Chrome token replayed from `curl`/Linux) fails verification (`401`).
  * **Immediate Revocation**:
    * Explicit `/api/auth?action=logout` inserts the token `jti` into `revoked_tokens` and records `users.last_logout_at`. Page refreshes (`F5`) use `pagehide` checks without revoking sessions.
    * Password changes, admin password resets, OTP resets, and account disables call `revokeUserSessions(..., { bumpVersion: true })`, incrementing `users.session_version` so all stolen tokens die immediately.
  * **Query-String Rejection**: `extractAuthToken` and `extractSecurityOtpToken` ignore URL query parameters (`?token=`, `?security_token=`).
  * **Strict CORS & CSRF Guard**: `applyStrictCorsAndCsrf` + `vercel.json` allow only trusted origins (`manageetha.in`, `www.manageetha.in`, `marketing.manageetha.in`, local `localhost`/`127.0.0.1`), block untrusted cross-origin cookie/mutating requests (`403`), double-check `Referer`, and set `Cache-Control: no-store` on `/api/(.*)`.
  * **Inactivity Auto-Logout**: Non-superadmin browser sessions trigger automatic sign-out after **10 minutes** (`600` seconds) of inactivity ([`admin/dashboard.js`](admin/dashboard.js)).

### 2.2 SQL Injection (SQLi) & Prototype Pollution
* **Attacks Prevented**: `UNION SELECT` extraction, stacked queries (`; DROP/UPDATE`), boolean/time-based blind SQLi (`OR 1=1`, `PG_SLEEP`), schema enumeration (`INFORMATION_SCHEMA`, `PG_CATALOG`), `ILIKE` wildcard DoS (`%%%`), null-byte truncation (`\0`), and Node object prototype pollution (`__proto__`, `constructor`, `prototype`).
* **Implemented Controls**:
  * Every SQL statement uses Neon's parameterized tagged-template interface (`sql\`...\``).
  * `withRequestMonitor` executes `validateAndSanitizeRequest(req)` ([`shared/sqlSafety.js`](shared/sqlSafety.js)) across **all 12 APIs** before executing handlers or SQL queries — malicious payloads return `HTTP 400` with **0 SQL queries executed**.
  * Frontend [`admin/dashboard.js`](admin/dashboard.js) and [`admin/login.js`](admin/login.js) also pre-block SQLi syntax in inputs and `fetch()` calls.
  * Search inputs escape `%`, `_`, and `\` via `escapeIlikePattern`, while integers and `YYYY-MM-DD` dates are strictly validated with `toSafeInt` and `toSafeDateStr`.

### 2.3 Broken Access Control, Privilege Escalation & Cross-Tenant IDOR
* **Attacks Prevented**:
  * Low-privilege staff (`sales`, `mechanic`, `staff`, `employee`) creating users, promoting accounts to `superadmin`, or modifying company payroll, bank accounts, capital, POs, or SMTP settings.
  * Tenant administrators (`storeadmin`, `hr`, `hr_manager`, `accountant`) creating or editing `superadmin` users, granting themselves `sa_*` / `sa_login_logs` / `sa_server_monitor` menus, or accessing/deleting data from unrelated companies (`?company_id=all` or cross-company ID tampering).
* **Implemented Controls**:
  * **Role Guards (`hasAnyRole`, `isSuperadminUser`)**: Strictly enforced in `api/super.js`, `api/employees.js`, `api/payroll.js`, `api/accountant.js`, `api/marketing.js`, `api/sales.js`, `api/inventory.js`, `api/services.js`, and `api/attendance.js`.
  * **Anti-Escalation Checks**: Non-superadmins receive `403` if passing `role: "superadmin"`, modifying a `superadmin` profile/account, or assigning `sa_*` menu keys. Self-edits/approvals of own attendance, leaves, and user disable/delete are blocked.
  * **Tenant Ownership Verification (`canAccessCompany`)**: Non-superadmins cannot query `company_id=all` or foreign `company_id`s; updates/deletes/sensitive reads check target record ownership before mutating inventory stock, bank balances, advances, customer records, service jobs, or invoices.
  * **Setup Lockout**: `/api/setup` rejects unauthenticated requests (`401`) once users exist, restricting execution strictly to authenticated `superadmin` accounts.
  * **Inspenox Dual-Gate Security Pages**: `sa_login_logs` and `sa_server_monitor` reject tenant/non-Inspenox users and require a 2FA Email OTP delivered only to `info@inspenox.in` or `inspenox@gmail.com` (`signSecurityPageToken`, 30-min `HttpOnly` cookie / `X-Security-Token`).

### 2.4 Brute-Force Password, Credential Stuffing & OTP Attacks
* **Attacks Prevented**: Unlimited password guessing, Forgot-Password email enumeration/takeover of blank-email superadmin accounts, and 6-digit OTP brute-forcing.
* **Implemented Controls**:
  * Passwords stored strictly as salted **bcrypt** hashes (`bcryptjs`, cost `10`).
  * CSPRNG 6-digit numeric OTPs via `crypto.randomInt(100000, 1000000)` (`generateSecureOtp`), single-use (`is_used = true`), 10-minute expiration, and **5-attempt lockout** on Forgot Password (`api/auth.js`), Profile Password Reset (`shared/settingsHandler.js`), and Security Monitor OTP verification (`shared/securityAdminHandler.js`).
  * Blank-email `superadmin` password recovery permits only `ALLOWED_SECURITY_EMAILS` (`info@inspenox.in`, `inspenox@gmail.com`) to prevent unauthenticated account takeover.
  * Configurable failed-login IP/account blocking (`ip_login_blocks` table; default `5` failed attempts, configurable in `sa_login_logs`), auditing client IP + device summary in `login_audit_logs` on every success, failure, lockout, OTP event, and policy change.

### 2.5 Malicious File Uploads, Server Resource Exhaustion & Document Egress
* **Attacks Prevented**: Server OOM crashes from multi-10MB base64 payloads, Windows/Linux binary uploads (`EXE`/`ELF`/PHP/shell scripts), SVG stored XSS, PNG/JPEG polyglots, decompression pixel bombs (`50000x50000`), XLSX zip-bombs (`ratio > 80` or zip-slip `../` paths or VBA macros), and PDF exploits (`/JavaScript`, `/Launch`, `/EmbeddedFile`, `/OpenAction` URI redirects).
* **Implemented Controls**:
  * [`shared/uploadSecurity.js`](shared/uploadSecurity.js) enforces size `< 10 MB` (`10,485,759` bytes), parses real binary magic headers, scans head/tail for polyglot scripts, rejects compressed archive bombs (RAR/7z/GZIP/BZ2/XZ/CAB), checks ZIP Central Directories without decompressing, and verifies PDF `/Filter` depth & keywords.
  * Binary document retrieval endpoints (`view-doc`) enforce company scoping and emit `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and `Content-Security-Policy: script-src 'none'`.

### 2.6 XSS, CSV Formula Injection, Clickjacking & Email Header Injection
* **Attacks Prevented**: Stored/reflected XSS inside print popups (`document.write`), iframe spoofing/clickjacking, Excel DDE/formula command execution (`=CMD|...`) in downloaded CSV/XLSX reports, SMTP CRLF header injection (`\r\nBcc:`), and MiTM on unverified SMTP TLS connections.
* **Implemented Controls**:
  * HTML escaping via `esc(...)` + data-URL allowlist check (`window.isSafePreviewDataUrl`) before opening invoice/supplier preview popups.
  * `sanitizeCsvCell(...)` prepends a single quote (`'`) to any cell beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` across Accountant, HR, Inventory, Reports, and Security Monitor exports.
  * `vercel.json` sets `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `X-Content-Type-Options: nosniff` on `/admin/(.*)`.
  * `sanitizeEmailHeaderValue` strips `\r`, `\n`, and `\0` from email headers/subjects; `buildSmtpTransportOptions` verifies SMTP TLS certificates by default (`SMTP_ALLOW_INSECURE_TLS !== "1"`).

### 2.7 Static Source Exposure, Error Leaks & Search Crawler Indexing
* **Attacks Prevented**: Downloading backend source files (`/shared/*.js`, `/desktop/*.js`, `package.json`, `.env*`, `README.md`), leaking PostgreSQL schema/table names via unhandled `500` errors, and search-engine/AI indexing of admin panels or uploaded invoices.
* **Implemented Controls**:
  * `vercel.json` builds static files strictly into `public/` via `npm run vercel-build`, leaving `shared/`, `desktop/`, `README.md`, `PRE_DEPLOY_CHECKLIST.md`, `SECURITY_REPORT.md`, and server configs completely absent from public CDN routes (`HTTP 404`); `dev-server.js` enforces matching `404` blocks locally.
  * `safeErrorPayload` omits raw `details: err.message` in production (`VERCEL === "1"` / `NODE_ENV === "production"`), and `maskSmtpRow` strips `smtp_password` from API responses.
  * [`robots.txt`](robots.txt) and `vercel.json` headers block crawlers (`User-agent: *`, `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `ChatGPT-User`) from `/admin/`, `/api/`, `/shared/`, and `*.pdf`/`*.xlsx`/`*.xls`/`*.csv`.

### 2.8 Windows Desktop Shell (Electron) Protections
* [`desktop/main.js`](desktop/main.js) enforces `contextIsolation: true`, `nodeIntegration: false`, origin whitelisting (`isTrustedErpOrigin`), HTTPS GitHub-only OTA asset URL verification (`isTrustedGitHubAssetUrl`), and single-instance locking.

---

## 3. Preventing Insider & Authorized-User Security Incidents

Even with strong backend API controls, authorized employees with valid credentials can still pose risks (accidental deletion, credential sharing, modifying invoices/stock, exporting customer lists, or leaving billing terminals unattended). Enforce the following administrative and workflow rules:

### 3.1 Role Assignment & Least-Privilege Policy
1. **Individual Usernames Always**: Never share a single `storeadmin` or `superadmin` account among multiple staff. Every cashier, mechanic, HR user, and accountant must have their own login so every action in `audit_logs` (`modified_by_name`) and `login_audit_logs` traces to an individual person.
2. **Minimum Required Menus**: Assign only module keys needed for the employee's daily job in **Superadmin -> Roles & Menu Permissions**. Never grant `accountant` / `hr_process_salary` / `sa_*` permissions to counter sales or workshop mechanics.
3. **Restrict Superadmin Accounts**: Keep at most 1-2 `superadmin` accounts (`info@inspenox.in` / `inspenox@gmail.com` for platform security pages), and use branch `storeadmin` / role accounts for daily billing operations.

### 3.2 Built-In Anti-Tampering Financial & Inventory Guardrails
* **Locked Numbers & Audit Diffs**: Non-superadmin users cannot alter generated Tax Invoice or Delivery Challan numbers during edits (`api/sales.js`). Every edit computes field-by-field before/after diffs into `audit_logs` and automatically alerts Superadmins (and configurable `modification_alert_email` in **Superadmin -> System Toggles**).
* **Protected Deletions**: Deleting whole Tax Invoices, DCs, Payment Receipts, Whole Purchase Bills (`stock-receipt-delete`), Expenses, Service Jobs/Payments, Dealers, or Mechanics is strictly restricted to `superadmin` (and returns `403` for all other roles).
* **10-Day Return Gate & Price Floors**: Counter sales enforce `totalMinCost` guards, DC approvals cap pending credit above `₹10,000` unless authorized, and returns older than 10 days require `superadmin`.
* **Quarantined Warranty Returns**: Warranty replacement items do **not** re-enter sellable stock until inspected in full condition by a mechanic or physically replaced by the supplier (`api/services.js`).

### 3.3 Staff Offboarding & Shared Counter Hygiene
1. **Instant Revocation on Exit**: Immediately click **Disable User Access** (HR -> Employees) or toggle inactive in **Superadmin -> User Accounts** when an employee resigns or takes extended leave. This bumps `session_version` and invalidates all active cookies/tokens across browsers and desktop apps within 1 request.
2. **Shared Billing Counter PCs**: Never save superadmin passwords in Chrome Password Manager on shared counter PCs; always ensure non-superadmin accounts are used on counter machines so the **10-minute inactivity auto-logout** locks unattended terminals.
3. **Credential Strength**: Although legacy API checks accept 6-character minimum passwords on reset (`3` on `enable-user-access`), enforce **10+ character mixed passphrases** operationally for all Admin/Accountant/Superadmin users and rotate passwords every 90 days.

---

## 4. Daily Database Backup & Disaster Recovery Precautions (Neon PostgreSQL)

> **Critical Warning (Neon Free Tier Limit)**: On the Neon Free plan, instant branch **History Retention is only 6 hours**. If an accidental mass deletion, bad bulk spreadsheet overwrite, or account compromise occurs on Friday evening and is noticed Saturday morning, Neon's built-in 6-hour PITR window **will have already expired**. Off-site automated daily backups are **mandatory**.

### 4.1 Recommended Daily Off-Site Encrypted Backup Setup
Because Neon runs standard PostgreSQL (v18), set up an automated **daily cron backup workflow** using GitHub Actions (free tier supports scheduled workflows) uploading compressed, GPG-encrypted `pg_dump` snapshots to **Cloudflare R2** (10 GB free/month, zero egress) or private S3/B2 storage:

1. **Create a Dedicated Read-Only Backup DB Role** in Neon SQL Editor (least privilege — cannot drop or alter production data):
   ```sql
   CREATE ROLE erp_backup_ro WITH LOGIN PASSWORD '<STRONG_RANDOM_PASSWORD>';
   GRANT CONNECT ON DATABASE neondb TO erp_backup_ro;
   GRANT USAGE ON SCHEMA public TO erp_backup_ro;
   GRANT SELECT ON ALL TABLES IN SCHEMA public TO erp_backup_ro;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO erp_backup_ro;
   ```
2. **Schedule Daily `pg_dump` at Off-Peak Hours (~02:00 IST / 20:30 UTC)** via `.github/workflows/daily-db-backup.yml`:
   - Connect using Neon's **direct (non-pooled)** endpoint URL (`...ep-xxx.us-east-1.aws.neon.tech/neondb?sslmode=require`) because `pg_dump` requires session mode, not PgBouncer transaction pooling.
   - Export custom compressed format (`pg_dump --format=custom --no-owner --no-privileges`) — typically compresses the current ~40 MB DB down to a few MBs.
   - Encrypt with AES-256 (`gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase "$BACKUP_ENC_KEY"`) **before** uploading to private object storage or encrypted release/bucket.
   - Retain **7 daily + 4 weekly + 3 monthly** backups (delete older files automatically with bucket lifecycle rules).
3. **Never Store Unencrypted Dumps in Git or Public Storage**: Customer GSTINs, employee bank accounts, salaries, and SMTP configurations are sensitive PII/financial data. Keep `BACKUP_ENC_KEY` in a secure password manager separate from the storage bucket credentials.

### 4.2 Operational Backup Precautions Before Risky Actions
Always take a manual safety snapshot **before**:
- Importing bulk Excel/CSV product catalogs (`Import Excel / CSV`) or running `deduplicate-products-apply`.
- Running `/api/setup` schema migrations or direct SQL updates in Neon Console.
- Resequencing invoices (`resequence-company-invoices`) or deleting/merging branches.
- In addition, keep the weekly **Inventory Catalog `.xlsx`** export and **Auditor Financial CSV** archived locally by Superadmin as human-readable secondary records.

### 4.3 Quarterly Restore Drill (Proof That Backups Work)
Once per quarter:
1. Create a temporary branch or scratch PostgreSQL DB in Neon.
2. Decrypt and restore the latest `.dump.gpg` snapshot using `pg_restore --clean --if-exists --no-owner -d "$TEST_NEON_URL"`.
3. Verify row counts across `companies`, `users`, `products`, `sales`, `invoices`, `purchases`, and `employees`, then delete the temporary branch cleanly so Neon compute/storage quotas remain minimal.

---

## 5. Server Logs, Resource Limits & Security Monitoring

### 5.1 Built-In ERP Security & Telemetry Console (Inspenox Superadmin Only)
Access **Superadmin Panel -> Security & Login Logs** (`sa_login_logs`) and **Server & API Monitor** (`sa_server_monitor`) + **Action & Audit Logs** (`sa_audit_logs`):

| Page | Telemetry & Controls Available | What to Check Regularly |
| :--- | :--- | :--- |
| **Security & Login Logs** (`sa_login_logs`) | Every `login_success`, `login_failed`, `login_blocked`, `ip_blocked`, `otp_sent/verified/failed`, `policy_updated`, and `ip_unblocked` event + active `ip_login_blocks` table | Check daily for spikes in `login_failed` or repeated `ip_blocked` attempts; confirm IP/branch identity via phone before clicking **Unblock**; verify `login_protection_enabled = true` and `max_wrong_attempts <= 5`. |
| **Server & API Monitor** (`sa_server_monitor`) | HTTP status totals (`2xx/3xx`, `4xx`, `5xx`), security rejections (`401/403/429`), latency (`avg`, `p95`, `max ms`), `avg_db_ms`, `avg_queries_per_req`, `response_bytes`, Top IPs by security hits, Postgres table sizes & `seq_scan` vs `idx_scan` | Inspect weekly (1h / 24h / 7d / 30d windows) for: (a) IPs with high `401/403/429` counts -> click **Block IP** manually; (b) Endpoints with high `avg_queries` or rising `p95_duration_ms`; (c) Endpoints with unexpected `5xx` errors or abnormal `total_response_bytes` egress. |
| **Action & Audit Logs** (`sa_audit_logs`) | Pre- & post-mutation JSON snapshots (`old_value_json`, `new_value_json`), IP address, actor username, module, entity, and timestamp across 70+ audited tables | Review all invoice/DC modifications, manual bank balance adjustments, salary overrides, and product deletions weekly. |

### 5.2 Vercel Runtime Logs & Edge Precautions
* **Vercel Hobby Log Retention**: Vercel's standard Runtime Logs view retains only a short live/recent window (typically ~1 hour on Hobby without paid Log Drains). This is why the ERP persists persistent HTTP/DB metrics inside `server_request_metrics` (auto-pruned past 30 days) and `login_audit_logs` in PostgreSQL.
* **Checking Vercel Runtime Logs**: In **Vercel Dashboard -> Project -> Logs**, filter by Status `>= 500` or Status `401/403/429` after any new deployment or if a user reports an error (since production `500` JSON responses hide `details` from attackers, the exact underlying stack trace appears **only** in Vercel Runtime Logs!).
* **Cloudflare Edge WAF & Rate Limiting** *(Recommended since DNS/domain uses Cloudflare)*:
  1. Keep Cloudflare Proxy (**Orange Cloud**) enabled for `manageetha.in` and set SSL/TLS mode to **Full (Strict)**.
  2. Configure a Cloudflare **Rate Limiting Rule** (Free plan allows 1 rule) targeting `/api/auth*` (e.g., block/challenge > 25 requests per 10 seconds per IP) so credential-stuffing bots are stopped at Cloudflare's edge **before** triggering Vercel invocations or consuming Neon CU-hours.
  3. Enable **Bot Fight Mode** in Cloudflare Security -> Bots, and ensure **Always Use HTTPS** + **Minimum TLS Version 1.2** are active.
* **Uptime Monitoring (Zero DB Load)**: Point a free external monitor (UptimeRobot / Better Stack) at `https://manageetha.in/version.json` every 5 minutes (`version.json` is static CDN and triggers **0 PostgreSQL queries** and **0 Neon CU-hrs**).

### 5.3 Secrets & Email Infrastructure Hygiene
* **Required Vercel Production Environment Variables**:
  * `DATABASE_URL`: Neon pooled connection string (never exposed client-side).
  * `JWT_SECRET`: High-entropy 32+ char random string (`openssl rand -hex 32`), distinct from `.env.example`.
  * `INSPENOX_GMAIL_USER` / `INSPENOX_GMAIL_APP_PASSWORD` and Zoho/Hostinger domain SMTP (`info@inspenox.in` in `smtp_settings`): Use dedicated App Passwords, never primary mailbox passwords.
* **Incident Secret Rotation Protocol**: If a `.env` file, database password, or SMTP password is ever suspected compromised:
  1. Immediately rotate the Neon DB user password + `JWT_SECRET` in Vercel -> Redeploy (rotating `JWT_SECRET` instantly invalidates all non-runtime-DB-fallback JWTs across every user).
  2. Revoke Gmail/Zoho App Passwords and generate fresh credentials.
  3. Audit `login_audit_logs`, `audit_logs`, and `server_request_metrics` for unauthorized IP activity during the exposure window.

---

## 6. Recommended Roadmap Upgrades (Residual Gaps to Close Next)

1. **Automated Daily Encrypted `pg_dump` Workflow**: Add `.github/workflows/daily-db-backup.yml` with a read-only Neon URL and AES-256 encrypted upload to Cloudflare R2 (solving Neon Free Tier's 6-hour history limit).
2. **Edge WAF Rate-Limiting Rule**: Enable Cloudflare's rate-limit rule on `/api/auth*` to absorb brute-force floods before serverless cold starts.
3. **Stronger Minimum Password Complexity**: Raise backend password length minimums from legacy `3` (`enable-user-access`) / `6` (reset paths) to `10+` characters once staff are briefed.
4. **Desktop Code Signing Certificate**: Purchase an Authenticode EV/OV certificate (or Azure Trusted Signing) for the Windows NSIS installer so Windows SmartScreen stops showing "Unknown Publisher" warnings on fresh counter installations.
