# Developer Pre-Deployment Checklist (Inspenox Business Suite)

> Mandatory engineering gates before pushing **any new feature, API change, DB migration, UI tweak, or bug fix** to production (`main` -> `manageetha.in`).  
> Remember: Vercel deploys strictly from `public/` (built by `npm run vercel-build`), so `.md` files like this guide stay private in Git and never ship as static web pages.

---

## 1. Platform & Routing Constraints (Vercel Hobby)

- [ ] **Keep Serverless Function Count `<= 12`**: Verify `api/` contains **at most 12 `.js` files** (`accountant`, `attendance`, `auth`, `employees`, `inventory`, `marketing`, `payroll`, `reports`, `sales`, `services`, `setup`, `super`).
  - Never add a 13th `api/*.js` file — add new features as an `?action=` branch inside an existing service or a module in `shared/*.js` wired into an existing `api/*.js` router.
- [ ] **Verify `vercel-build` & Static Isolation (`public/`)**:
  - Public assets live in `public/` only during Vercel build (`package.json` `"vercel-build"` copies whitelisted root files, `admin/`, and `assets/`).
  - Never move `shared/*.js`, `desktop/`, `.env*`, or server code into `admin/` or `assets/`, or Vercel will serve them publicly.
  - Keep `dev-server.js` rewrites and static blocks in sync with `vercel.json`.

---

## 2. Version Sync & Live Update Banner Check (CRITICAL)

Whenever **any frontend file** (`admin/**`, `index.html`, `sw.js`, `assets/**`) OR `version.json` changes, **every version token must stay synchronized** or users will see an infinite *"New App Update Deployed"* popup after refreshing:

- [ ] Increment `seq` and `web_version` in [`version.json`](version.json) (e.g., `seq: 32` -> `33`, `"web_version": "20261221_v33"`).
- [ ] Update cache-busting query params in **all three** frontend entry files to match:
  - [`admin/dashboard.js`](admin/dashboard.js): `const ERP_MODULE_VERSION = "20261221_v33";`
  - [`admin/dashboard.html`](admin/dashboard.html): `?v=20261221_v33` on `pwa-app.js` and `dashboard.js` (and `dashboard.css` if modified)
  - [`admin/index.html`](admin/index.html): `?v=20261221_v33` on `pwa-app.js` and `login.js`
- [ ] Update `CURRENT_WEB_SEQ` in [`admin/pwa-app.js`](admin/pwa-app.js) and `CURRENT_SITE_SEQ` in [`index.html`](index.html) to match `version.json.seq`.
- [ ] Confirm [`shared/securityMonitor.js`](shared/securityMonitor.js) (`APP_BUILD_SEQ` via `require("../version.json")`) matches `version.json.seq`.
- [ ] If caching behavior or offline assets changed, bump `ERP_SW_CACHE` in [`sw.js`](sw.js).
- [ ] Keep `version.json.desktop_version` and Download `.exe` links (`index.html`, `admin/index.html`) matching [`desktop/package.json`](desktop/package.json) `version`.

---

## 3. Security, RBAC & Multi-Tenant Isolation

Every new API `?action=` or handler edit must enforce defense-in-depth from [`shared/sqlSafety.js`](shared/sqlSafety.js), [`shared/authSession.js`](shared/authSession.js), and [`shared/securityMonitor.js`](shared/securityMonitor.js):

- [ ] **Wrapper & Auth**: Handler is wrapped with `withRequestMonitor(serviceName, handler)` and authenticates via `const user = await verifySessionToken(req, sql)` (no custom `jwt.verify`, no URL `?token=` auth).
- [ ] **Role Check (`403`)**: Explicitly enforce allowed roles (`hasAnyRole(user, [...])` or `isSuperadminUser(user)`). Never let non-superadmins create/edit `superadmin` accounts or assign `sa_*` / `SECURITY_ONLY_MENU_KEYS`.
- [ ] **Tenant / Company Isolation (No Cross-Company IDOR)**:
  - Never allow non-superadmins to pass `?company_id=all` or a foreign `company_id`.
  - Before `UPDATE` / `DELETE` / sensitive `GET` by record ID, verify record ownership via `canAccessCompany(sql, user, record.company_id, { allowFamily })`.
  - Validate parent/foreign ownership **before** mutating stock, ledger balances, or downstream tables.
- [ ] **SQL Injection & Input Safety**:
  - Use Neon parameterized tagged-template literals (`sql\`...\``) exclusively — **never** interpolate raw strings into SQL or use `sql.unsafe` with user input.
  - Normalize search terms with `normalizeSearchQuery` / `buildSafeIlikePattern` and integers/dates with `toSafeInt` / `toSafeDateStr`.
  - Remember: in `shared/sqlSafety.js`, JavaScript regex patterns run in memory, while inside PostgreSQL queries (`~*` / `SUBSTRING`), never write unescaped `\s`, `\d`, `\w`, or `\b`.
- [ ] **Cryptography & OTPs**: Never use `Math.random()` for OTPs, tokens, or security codes — use `generateSecureOtp()` (`crypto.randomInt`) and enforce attempt limits + expiration.
- [ ] **File Uploads & Email Hygiene**:
  - Pass every file/image/spreadsheet upload through `validateAndNormalizeUpload(..., { maxBytes < 10MB })` (`shared/uploadSecurity.js`) on backend and `window.prepareSafeUploadDocument()` on frontend.
  - Serve binary previews via `applyNoIndexSecurityHeaders` + `parseStoredDataUrlForDownload`.
  - Strip CR/LF from email subjects/recipients/headers using `sanitizeEmailHeaderValue()`.
- [ ] **Error & Secret Hygiene**:
  - Never return raw stack traces or `details: err.message` in production (`use safeErrorPayload(msg, err)`).
  - Never return `smtp_password`, `password_hash`, or raw JWTs in JSON logs/audit/list responses.
- [ ] **XSS & CSV Formula Injection**:
  - Escape **every** DB/user string inserted into HTML templates or `document.write()` popups with `esc(...)`, and validate image/PDF preview data URLs with `window.isSafePreviewDataUrl(...)`.
  - Wrap **every** cell exported to CSV or Excel with `sanitizeCsvCell(...)` (neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r`).

---

## 4. Database Performance, Migrations & Egress Optimization (Neon Free Tier)

- [ ] **No N+1 Queries**: Never place `await sql\`...\`` inside `for` / `map` loops over rows. Use `ANY(${ids})` or `unnest(...)` batch queries or CTEs.
- [ ] **Zero-Blobs in List Queries**: Never `SELECT *` on tables storing large base64 documents (`logo_data`, `opening_balance_doc`, `auditor_report_attachment`, `file_url`, `attachment`). Select metadata/boolean flags (`has_doc`) and load blobs only via `view-doc`.
- [ ] **Never Index Blobs**: Performance indexes in `api/setup.js` belong only on scalar foreign keys, lookup codes, and dates — never on base64/text blob columns.
- [ ] **Server-Side Pagination (`10 rows/page` + 1-Page Lookahead)**:
  - All new tables/lists must support `parsePaginationParams(req, 10)` on the backend and use `window.createServerPagedTable(...)` on the frontend (prefetches only page `N + 1` in background).
- [ ] **Cold-Start DDL Gating**: Gate `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE` blocks behind module-level booleans so steady-state API calls run `0` migration queries.
- [ ] **SKU Preservation Rule**: Product deletion is soft-delete (`is_active = false`); **never** compact or shift existing active SKU numbers (they are physical printed barcode labels).

---

## 5. Frontend UI, Navigation & Audit Consistency

- [ ] **New Page / Tab / Sub-Tab?**
  - Register its `menu_key`, category, icon, and sort order in [`shared/menuCatalog.js`](shared/menuCatalog.js) (bump `CATALOG_VERSION`) so it appears in **Roles & Menu Permissions** (`Superadmin Panel`) and sidebar accordions.
  - Keep module internal sub-tabs synced with sidebar routes/menu keys.
- [ ] **Search Boxes**: Debounce every DB-backed search input at **300ms** using `window.debounceSearch(...)` (clears pending timer on each keystroke; immediate query allowed on `Enter`/Search button click).
- [ ] **Superadmin Audit Trail**:
  - Register any new transactional tables under `MODULE_AUDIT_TABLES` in [`shared/auditTrail.js`](shared/auditTrail.js).
  - Resolve usernames via `hydrateActorUsernames(rows)` / `u_mod.username` in SQL and render via `window.applySuperadminTableAuditColumn(...)` (hidden from non-superadmins).
- [ ] **Notifications**: Emit important business/security alerts via `safeEmitNotification(sql, ...)` with accurate `priority` (`critical`, `high`, `medium`, `low`) and recipient scoping (e.g., invoice/DC edit alerts -> `superadminOnly: true`).
- [ ] **Light & Dark Themes + Mobile**:
  - Test UI cards/tables under both Light and Dark themes (`[data-theme="dark"]` & light mode CSS vars).
  - Keep mobile top navbar and tables responsive (`.table-responsive` / clean column wrapping).

---

## 6. Automated Pre-Deploy Verification Commands

Run these from `c:\Users\saira\Downloads\manageetha` in **PowerShell** before every `git commit` / `git push`:

### Step A — JavaScript Syntax, CSS Brace & Build Staging Check
```powershell
Get-ChildItem -Path "api\*.js","shared\*.js","admin\*.js","admin\modules\*.js","sw.js","dev-server.js" | ForEach-Object { node --check $_.FullName } ; if ($LASTEXITCODE -eq 0) { Write-Output "SYNTAX_OK" }
npm run vercel-build && node -e "const fs=require('fs'),assert=require('assert'); assert(fs.existsSync('public/index.html')); assert(fs.existsSync('public/admin/dashboard.js')); assert(!fs.existsSync('public/shared')); console.log('PUBLIC_BUILD_OK');" && Remove-Item -Recurse -Force public
```

### Step B — Run All 16 Automated Test Suites (`NODE_ENV=test`)
```powershell
$env:NODE_ENV="test"; $failed=0; $total=0
Get-ChildItem -Path "C:\Users\saira\.gemini\antigravity\brain\7741994e-5b9c-48a7-b983-4ed1186f5081\scratch\test-*.js" | Sort-Object Name | ForEach-Object {
  $total++
  Write-Output "=== RUNNING $($_.Name) ==="
  node $_.FullName
  if ($LASTEXITCODE -ne 0) { $failed++; Write-Output "FAILED: $($_.Name)" }
}
Write-Output "TOTAL_SUITES=$total TOTAL_FAILED=$failed"
```
**Requirement**: `TOTAL_FAILED=0` across all 16 suites before pushing:
1. `test-dashboard-graphs.js` — Dashboard charts & time-series aggregation
2. `test-excel-mrp-gst-import.js` — MRP-inclusive GST stripping, Excel/CSV strict combo matching & progress chunking
3. `test-forgot-password-otp.js` — Forgot Password OTP & Gmail quota failover (`info@inspenox.in` / Company SMTP)
4. `test-full-api-security-audit.js` — Privilege escalation, cross-tenant IDOR, OTP lockout, CRLF/CSV defense & static blocks
5. `test-inventory-sku-search.js` — Multi-format SKU (`sku-001`, `sku001`, `001`, `1`) & report export
6. `test-notifications-system.js` — Priority polling, notification preferences, SMTP/announcement dispatch & superadmin-only alerts
7. `test-pagination-lookahead.js` — Strict 10-row paging & 1-page lookahead across all modules
8. `test-pwa-and-desktop.js` — Manifest, SW caching, Electron security flags, version sync (`seq` parity) & POS card theme styling
9. `test-search-debounce-300ms.js` — 300ms debounce across every search box
10. `test-security-and-egress.js` — <10MB upload signature/malware/zip-bomb defense, `noindex`, blob egress stripping
11. `test-security-pages-and-login-guard.js` — IP brute-force lockout (5 attempts), Inspenox Security Monitor OTP gate
12. `test-session-hijacking-security.js` — CSPRNG JWT signing, `HttpOnly; SameSite=Strict` cookies, `ctx` binding, revocation (`jti`/`session_version`), CORS/CSRF, `/api/setup` gate
13. `test-sku-preservation.js` — Non-compacting SKU deletion & DB recovery repair
14. `test-sqli-and-n1-optimization.js` — SQLi rejection (`HTTP 400` with `0` SQL queries) & CTE/batch N+1 caps
15. `test-superadmin-audit-trail.js` — Audit stamping via `trackedSql`, username hydration, invoice/DC edit lock & alerts
16. `test-warranty-replacement.js` — Warranty lookup, quarantine restock, supplier credit/physical claim & WRP billing

*(If you added a new feature or fixed a bug class, add targeted regression assertions to the relevant suite or create a new `test-*.js` file before committing.)*

---

## 7. Post-Deploy Production Smoke Checks (`manageetha.in`)

Wait ~20-30s after pushing to `main` for Vercel deployment to finish, then verify:

1. **Version & Assets Match**:
   - `GET https://manageetha.in/version.json` returns the new `seq` and `web_version`.
   - `GET https://manageetha.in/api/auth?action=me` (unauthenticated) returns `HTTP 401` with matching header `X-App-Build-Seq`.
2. **Private Paths Remain Blocked (`HTTP 404`)**:
   - `/shared/db.js`, `/shared/authSession.js`, `/desktop/main.js`, `/package.json`, `/README.md`, `/PRE_DEPLOY_CHECKLIST.md` all return `404`.
3. **Auth & Security Headers (`HTTP 401` / `SAMEORIGIN`)**:
   - `/api/setup`, `/api/super?action=users-list`, `/api/accountant?action=capital-get` return `401`.
   - `/admin/` and `/admin/dashboard` return `200` with `X-Frame-Options: SAMEORIGIN`.
4. **Database Schema Sync (Only If Schema/Indexes/Menus Changed)**:
   - Log in as `superadmin` on `manageetha.in/admin` and run `POST /api/setup` once (or visit `/api/setup` in an authenticated superadmin session) so Neon creates new tables/columns/indexes.
5. **Windows Desktop App (`.exe`) Release (Only If Desktop Shell Changed)**:
   - Bump `desktop/package.json` `"version"` and download links in `index.html`, `admin/index.html`, and `version.json`.
   - Push a tag `desktop-vX.Y.Z` (`git tag desktop-vX.Y.Z && git push origin desktop-vX.Y.Z`) to trigger [`.github/workflows/build-desktop-exe.yml`](.github/workflows/build-desktop-exe.yml) and publish the signed-icon NSIS/Portable EXEs cleanly.
