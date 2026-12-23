# 🏢 Business ERP — Multi-Tenant Enterprise Management Platform

> **End-to-End Cloud ERP for Commercial Machinery Dealerships, Multi-Branch Retail/Wholesale, Workshops, Inventory, HR/Payroll, and GST Accounting.**  
> Engineered for **Manaswini Enterprises & Geetha Enterprises** (`manageetha.in`), combining fast counter POS workflows with full multi-branch GST compliance, sequential ledger auditability, zero-build web deployment on Vercel, and Serverless PostgreSQL (Neon).

---

## 📑 Table of Contents

1. [High-Level System Architecture](#-high-level-system-architecture)
2. [Technology Stack](#-technology-stack)
3. [Repository & Directory Structure](#-repository--directory-structure)
4. [Core Architectural Patterns](#-core-architectural-patterns)
   - [Multi-Tenant Company Family & Branch Isolation](#1-multi-tenant-company-family--branch-isolation)
   - [RBAC, Sidebar Menu Sync & User Overrides](#2-rbac-sidebar-menu-sync--user-overrides)
   - [Vercel 12-Function Routing & Local Parity](#3-vercel-12-function-routing--local-parity)
   - [Server-Side Pagination with 1-Page Lookahead](#4-server-side-pagination-with-1-page-lookahead)
   - [Security, Request Telemetry & Upload Defense](#5-security-request-telemetry--upload-defense)
5. [API Structure & Endpoint Reference](#-api-structure--endpoint-reference)
   - [URL Rewrites & Serverless Modules](#url-rewrites--serverless-modules)
   - [Endpoint Catalog by Service](#endpoint-catalog-by-service)
6. [Database Schema Architecture](#-database-schema-architecture)
7. [Functional Roles & Core Business Workflows](#-functional-roles--core-business-workflows)
8. [Local Development & Deployment](#-local-development--deployment)
9. [Pre-Deployment Checklist](PRE_DEPLOY_CHECKLIST.md)
10. [Security Posture & Operations Report](SECURITY_REPORT.md)

---

## 🏗 High-Level System Architecture

```mermaid
flowchart TB
  subgraph Client["Frontend Layer (Zero-Build Vanilla JS SPA)"]
    Public["Public Storefront<br/>index.html & Legal Pages"]
    AuthUI["ERP Login & Forgot Password OTP<br/>admin/index.html + login.js"]
    DashUI["Admin Dashboard SPA Shell<br/>admin/dashboard.html + dashboard.js<br/>(fetch SQLi Guard, ErpCharts, Lookahead Pager)"]
    Modules["10 Dynamic Feature Modules<br/>admin/modules/*.js"]
    DashUI --> Modules
  end

  subgraph Edge["Vercel Edge / Express Local Server (dev-server.js)"]
    Rewrites["vercel.json Rewrites & Security Headers<br/>(X-Robots-Tag, nosniff, CORS, X-Frame-Options)"]
    Middleware["shared/securityMonitor.js — withRequestMonitor<br/>• SQLi Input Guard (shared/sqlSafety.js)<br/>• Request Latency / Payload / SQL Metrics"]
  end

  subgraph API["12 Serverless API Functions (api/*.js) + Shared Domain Logic (shared/*.js)"]
    AuthSvc["api/auth.js (+ settingsHandler.js)"]
    SuperSvc["api/super.js (+ securityAdminHandler.js)"]
    CoreBiz["api/sales.js • api/inventory.js • api/services.js"]
    PeopleBiz["api/employees.js • api/attendance.js • api/payroll.js"]
    FinBiz["api/accountant.js • api/reports.js • api/marketing.js • api/setup.js"]
  end

  subgraph Infra["Persistence & External Services"]
    Neon[("Neon Serverless PostgreSQL<br/>@neondatabase/serverless + AsyncLocalStorage SQL Metrics")]
    Mail["SMTP Mailers (nodemailer)<br/>Tenant SMTP + inspenox@gmail.com Security/OTP Fallback"]
  end

  Client -->|HTTPS JSON + Bearer JWT + X-Security-Token| Edge
  Edge --> Middleware --> API
  API -->|Parameterized Tagged-Template SQL| Neon
  API --> Mail
```

The system splits cleanly into three tiers:
1. **Public Storefront (`/` -> `index.html`)**: Search-indexed commercial showcase (`robots.txt` allows `/`, disallows `/admin/`, `/api/`, `/shared/`, and document extensions for search/AI crawlers).
2. **ERP Admin SPA (`/admin` & `/admin/dashboard`)**: Zero-bundler vanilla ES6+ application (`admin/dashboard.js`) orchestrating 10 dynamically loaded modules (`admin/modules/*.js`) with route registration, Light/Dark CSS custom property themes, SVG charting (`window.ErpCharts`), and client-side Excel/PDF parsing.
3. **Stateless Node.js REST/Action API (`/api/*`)**: Strictly scoped to **12 serverless handlers** (`api/*.js`) to comply with Vercel Hobby plan limits, backed by shared domain/security modules (`shared/*.js`) and Neon Serverless PostgreSQL (`shared/db.js`).

---

## 🛠 Technology Stack

| Layer | Technology / Library | Purpose & Implementation Details |
| :--- | :--- | :--- |
| **Runtime & Server** | **Node.js** (v18+), **Express** `^4.19.2` | Stateless REST handlers (`api/*.js`), local parity runner (`dev-server.js`) |
| **Hosting & Routing** | **Vercel Serverless** (`vercel.json`) | Zero-build static hosting (`buildCommand: ""`), rewrites, strict security/`noindex` headers |
| **Database & Driver** | **PostgreSQL (Neon Serverless)**, `@neondatabase/serverless` `^0.10.0` | Tagged-template parameterized queries wrapped via `AsyncLocalStorage` query counter (`shared/db.js`) |
| **Authentication** | **JSON Web Tokens** (`jsonwebtoken` `^9.0.2`), **Bcrypt** (`bcryptjs` `^2.4.3`) | Stateless Bearer JWTs, hashed credentials, Inspenox OTP (`X-Security-Token`), 10-min inactivity logout |
| **Email & OTP** | **Nodemailer** `^6.9.14` | Multi-company SMTP profiles, forgot-password OTP, Superadmin Security Gate OTP (`inspenox@gmail.com`) |
| **PDF / Barcodes / Excel (Server)** | `pdfkit` `^0.15.0`, `bwip-js` `^4.5.1`, `xlsx` `^0.18.5` | Backend document tooling, barcode rendering, and spreadsheet handling |
| **Frontend Core** | **Vanilla ES6+ JavaScript**, **CSS3 Custom Properties**, **HTML5** | Modular dynamic loader (`ERP_MODULE_VERSION`), no React/Vite/Webpack overhead, Dark & Light themes |
| **Frontend Visualization & Docs** | Custom SVG Engine (`window.ErpCharts`), `xlsx@0.18.5` CDN, `pdf.js@3.11.174` CDN | Interactive Bar/Line trend graphs, Cashflow Donut, Branch bars, SKU/QR SVGs, client Excel/PDF import |
| **Typography** | Google Fonts (`Inter`, `Outfit`) | Clean tabular numbers, compact UI headers, print-friendly layouts (`@media print`) |

---

## 📁 Repository & Directory Structure

```text
manageetha/
├── index.html                  # Public commercial landing page (SEO + JSON-LD + dark/light)
├── privacy-policy.html         # Public policy pages
├── terms-of-service.html
├── refund-policy.html
├── robots.txt                  # Allows public site; blocks /admin/, /api/, /shared/, docs from crawlers & AI bots
├── sitemap.xml / llm.txt / site.webmanifest
├── dev-server.js               # Local Express server mirroring Vercel rewrites & static routes
├── package.json                # Dependencies & npm scripts (dev, start, build)
├── vercel.json                 # 15 URL rewrites + CORS, X-Robots-Tag, nosniff, SAMEORIGIN headers
├── .env.example                # Sample DATABASE_URL, JWT_SECRET, PORT variables
│
├── api/                        # 12 Serverless API Functions (RPC-style ?action= handlers)
│   ├── setup.js                # Full PostgreSQL schema initialization, migrations & performance indexes
│   ├── auth.js                 # Auth, session pulse, forgot-password OTP & delegates /api/settings
│   ├── super.js                # Executive dashboard, companies, invoice formats, RBAC menus, tasks & security-*
│   ├── employees.js            # Employees, user access provisioning, dealers, financers, customers
│   ├── attendance.js           # Daily & bulk attendance, check-in/out, leave workflow
│   ├── payroll.js              # Monthly salary calculation, salary adjustments, advances, leave types
│   ├── inventory.js            # Suppliers, product catalog, SKU guard, inter-branch transfers, POs, GRN, payables, HSN
│   ├── sales.js                # POS sales, DC/Tax Invoice raising, buyer search, payments, returns, incentives
│   ├── services.js             # Warranty lookup, service job cards, spare parts, mechanics, service receipts
│   ├── accountant.js           # Working capital, expenses, loans/contra, bank accounts & statement reconciliation, assets
│   ├── marketing.js            # DLT SMS gateway/logs, SMTP configs, email templates & campaign logs
│   └── reports.js              # Auditor transaction ledger, cash denominations, GST/HR/Sales analytics
│
├── shared/                     # Shared Security, Database, Multi-Tenancy & Utility Modules
│   ├── db.js                   # Neon Postgres client + AsyncLocalStorage SQL queryCount/dbMs instrumentation
│   ├── securityMonitor.js      # withRequestMonitor HOC, Inspenox OTP auth, IP brute-force lockout & metrics schema
│   ├── securityAdminHandler.js # Endpoints for Security & Login Logs + Server & API Monitor UI
│   ├── sqlSafety.js            # SQLi pattern detection, NUL-byte stripping, proto-pollution blocking, ILIKE escaping
│   ├── uploadSecurity.js       # <10MB enforcement, magic-byte/ZIP/PDF/dimension-bomb inspection, noindex preview headers
│   ├── companyFamily.js        # Parent-child/GSTIN/brand grouping & sequential codes across branches
│   ├── menuCatalog.js          # Canonical menu tree (CATALOG_VERSION) & batched unnest() Postgres sync
│   ├── pagination.js           # Server-side paging params, metadata builders & safe ILIKE search patterns
│   └── settingsHandler.js      # Self-service profile/OTP password resets + Admin user reset actions
│
├── admin/                      # Authenticated ERP SPA Application
│   ├── index.html              # Login & Forgot Password Email OTP screen
│   ├── login.js / login.css    # Auth handler, SQLi input guard, OTP password reset modal
│   ├── dashboard.html          # Main SPA shell (sidebar, topbar, company switcher, modals)
│   ├── dashboard.js            # Auth/me bootstrap, lookahead pager, ErpCharts SVG engine, fetch SQLi guard, security utils
│   ├── dashboard.css           # Light/Dark themes, collapsible accordion sidebar, chart cards, print CSS
│   └── modules/                # Feature Modules (loaded lazily/sequentially with cache-busting)
│       ├── super-panel.js      # Executive Dashboard (cards + graphs), Companies, Menu Matrix, Security & Server Monitor
│       ├── sales.js            # POS billing, Quotations, Dual DC, Invoices, Receipts, Returns, Denomination counter
│       ├── inventory.js        # Product catalog, Barcode labels, Reorder/PO, GRN receipts, Payables, HSN Master, Reports
│       ├── accountant.js       # Capital, Expenses, Loans/Contra, Bank Reconciliation, Assets & Liabilities
│       ├── hr.js               # Employees, Dealers, Financers, Customers, Attendance, Leaves, Payroll, Incentives, HR BI
│       ├── services.js         # Warranty lookup, Job cards, Mechanics, Spare parts cart, Service receipts
│       ├── marketing.js        # Email composer, HTML templates, SMTP management, Email/SMS audit logs
│       ├── reports.js          # Unified Auditor Transactions Ledger, Cash Denominations & Sales Analytics
│       ├── settings.js         # Personal profile, Email OTP password reset, Admin user management
│       └── today-tasks.js      # Role-agnostic daily check-in banner & assigned work goal tracker
│
└── assets/                     # Favicons and public marketing imagery
```

---

## ⚙ Core Architectural Patterns

### 1. Multi-Tenant Company Family & Branch Isolation
Implemented in [`shared/companyFamily.js`](shared/companyFamily.js) and consumed across `api/auth.js`, `api/employees.js`, `api/inventory.js`, `api/sales.js`, `api/services.js`, and `api/super.js`:
* Non-superadmin users are locked to their assigned `company_id` (plus eligible sibling branches in their company family when accessing shared resources).
* `getCompanyFamilyInfo(sql, compId)` resolves related branches using a priority match:
  1. Direct `id` / `parent_company_id` hierarchy
  2. Matching 15-char GSTIN / 10-char PAN
  3. Canonical brand keys (`GEETHA`, `MANASWINI`)
* **Shared vs. Branch-Specific Entities**:
  * **Suppliers & Dealers** carry `share_across_branches` (`true` by default) and `source_parent_dealer_id` / `source_parent_supplier_id` flags, allowing parent companies to share vendors/dealers across branches while allowing branches to keep private entries.
  * **Unified Sequential Document Numbering**: Tax Invoices, Delivery Challans, POs, Service Job Numbers, and Employee Codes maintain gap-free continuous family/company sequences across financial years (`company_invoice_formats`, `invoice_series_rules`, `financial_years`, `document_sequences`).
* **SKU Preservation**: Deleting inventory items soft-deletes them (`is_active = false`), never re-sequences existing printed barcode SKUs, allocates new products from `MAX + 1`, and auto-repairs duplicate collisions (`repairDuplicateCompanySkus`) on recovery.

### 2. RBAC, Sidebar Menu Sync & User Overrides
Implemented in [`shared/menuCatalog.js`](shared/menuCatalog.js), [`api/auth.js`](api/auth.js), and [`api/super.js`](api/super.js):
* **3-Tier Effective Permissions**:
  1. **Superadmin Account**: Receives all active menus (with `sa_login_logs` and `sa_server_monitor` restricted to authorized Inspenox superadmins).
  2. **Individual User Override (`users.custom_menus_json`)**: When set, completely overrides role defaults for that user while allowing instant reset back to role defaults.
  3. **Company Role Defaults (`role_menu_mappings`)**: Configurable per `(company_id, role_id)` in `#sa_menu_mapping`, with bidirectional inheritance support (`inheritFromKeys`) when new subtabs are added to `CATALOG_VERSION`.
* `ensureMenuCatalogSynced(sql)` checks `CATALOG_VERSION` once per lambda lifecycle and uses batched PostgreSQL `unnest(...)` `INSERT`/`UPDATE` statements rather than row-by-row queries.

### 3. Vercel 12-Function Routing & Local Parity
Vercel Hobby accounts enforce a strict **12 Serverless Function** cap per deployment. To stay within 12 files in `api/` without splitting into dozens of tiny files:
* Each domain exposes one Vercel function (`api/sales.js`, `api/inventory.js`, etc.) dispatching on `req.query.action || req.body?.action`.
* `/api/settings` rewrites to `/api/auth` (`vercel.json` -> `shared/settingsHandler.js`).
* `/api/super` handles both superadmin panel operations and `action=security-*` operations (`shared/securityAdminHandler.js`).
* `dev-server.js` reproduces identical rewrites, query param injections (`/api/auth/login`, `/api/employees/:id`), CORS, `15mb` JSON body parsing, and security response headers locally on Express.

### 4. Server-Side Pagination with 1-Page Lookahead
Implemented cleanly across both backend (`shared/pagination.js`) and frontend (`window.createServerPagedTable` in `admin/dashboard.js`):
* **Backend**: `parsePaginationParams(req, 10)` parses `page` and `limit` (omitting `page` or passing `limit=all` preserves full export responses). List queries run `COUNT(*)` and `LIMIT/OFFSET` slices in `Promise.all` and attach sub-resources (`sale_items`, `sales_returns`, `product_suppliers`, customer/dealer order counts) strictly via batched `ANY($1)` queries **after** `LIMIT`.
* **Frontend**:
  1. Loads **Page 1 (10 rows)** on demand.
  2. Once rendered, waits `80ms` and silently prefetches **only Page 2** into an in-memory generation-scoped cache, then **stops**.
  3. Navigating to Page `N` renders from cache instantly and prefetches **Page `N + 1` only**.
  4. Filter/search/sort resets increment `state.generation` and call `AbortController.abort()` on stale background fetches.

### 5. Security, Request Telemetry & Upload Defense
* **Global Middleware (`withRequestMonitor`)**: Wraps all 12 API modules (`shared/securityMonitor.js`):
  * Runs `validateAndSanitizeRequest(req)` before invoking any handler (returning HTTP `400` `{ sql_injection_blocked: true }` before hitting Postgres).
  * Tracks request duration, SQL query count & DB milliseconds (`requestMetricsStorage`), HTTP status, response egress bytes, user context, and client IP into `server_request_metrics`.
* **Client SQLi Guard**: Both `admin/login.js` and `admin/dashboard.js` run non-password input validation + a `window.fetch` payload/URL interceptor matching `shared/sqlSafety.js` rules (`SQLI_PATTERNS`, NUL byte stripping, prototype-pollution key rejection).
* **Login Brute-Force & Inspenox-Only Security Pages**:
  * Configurable failed-attempt lockout (`security_settings` / `ip_login_blocks`, default 5 wrong attempts per IP or IP+Username) with full login/failure audit trail (`login_audit_logs`) and manual unblock UI (`#sa_login_logs`).
  * `sa_login_logs` (Security & Login Logs) and `sa_server_monitor` (Server & API Monitor) are restricted strictly to superadmins matching `ALLOWED_SECURITY_EMAILS` (`info@inspenox.in` or `inspenox@gmail.com`) and require a dedicated session OTP verified via `X-Security-Token` sent strictly from `inspenox@gmail.com`.
* **Hardened Document Uploads (`shared/uploadSecurity.js`)**:
  * Enforces `< 10 MB` limit (`MAX_UPLOAD_BYTES`) before and after decoding.
  * Inspects binary magic headers for PNG, JPEG, WEBP, PDF, XLSX (ZIP container), OLE XLS, and UTF-8 CSV.
  * Blocks disguised EXEs/ELFs/PHP/SVG XSS, image dimension bombs, polyglot `<script>` tails, ZIP-slip/ZIP-bombs/VBA macros, and active PDF threats (`/JavaScript`, `/S /JS`, `/Launch`, `/EmbeddedFile`, `/OpenAction` URI).
  * Document retrieval endpoints (`view-doc`) omit base64 blobs from table list queries (sending only lightweight boolean indicators like `has_opening_doc`) and serve binary streams with `X-Robots-Tag: noindex`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and `Content-Security-Policy: script-src 'none'`.

---

## 🔌 API Structure & Endpoint Reference

All API calls target `/api/<module>?action=<action_name>` using JSON request/response payloads and `Authorization: Bearer <JWT>` (unless marked Public).

### URL Rewrites & Serverless Modules

| Route / Rewrite (`vercel.json`) | Serverless Target | Auth Scope |
| :--- | :--- | :--- |
| `/api/auth/login` | `/api/auth?action=login` | Public (with IP block check) |
| `/api/auth/me` | `/api/auth?action=me` | Authenticated JWT |
| `/api/auth/change-password` | `/api/auth?action=change-password` | Authenticated JWT |
| `/api/auth` | `api/auth.js` | Mixed (forgot-password OTP is public; others JWT) |
| `/api/settings` | `api/auth.js` -> `shared/settingsHandler.js` | Authenticated JWT |
| `/api/super` | `api/super.js` (-> `shared/securityAdminHandler.js` for `security-*`) | JWT (Admin/Superadmin + Inspenox OTP for `security-*`) |
| `/api/employees/:id` -> `/api/employees?id=:id` | `api/employees.js` | Authenticated JWT |
| `/api/attendance` | `api/attendance.js` | Authenticated JWT |
| `/api/payroll` | `api/payroll.js` | Authenticated JWT |
| `/api/inventory` | `api/inventory.js` | Authenticated JWT |
| `/api/sales` | `api/sales.js` | Authenticated JWT |
| `/api/services` | `api/services.js` | Authenticated JWT |
| `/api/accountant` | `api/accountant.js` | Authenticated JWT |
| `/api/marketing` | `api/marketing.js` | Authenticated JWT |
| `/api/reports` | `api/reports.js` | Authenticated JWT |
| `/api/setup` | `api/setup.js` | Setup / Migration initializer |

---

### Endpoint Catalog by Service

#### 1. Authentication & User Settings (`api/auth.js`, `shared/settingsHandler.js`)
* **Auth Actions**: `login`, `logout`, `heartbeat`, `me` (supports `?menus_only=1` lightweight sidebar refresh + single-CTE related company resolution), `change-password`, `forgot-password-init` (returns `needs_email: true` when DB email absent), `forgot-password-reset`.
* **Settings Actions (`/api/settings` or `?action=`)**: `get-profile`, `update-profile`, `send-otp`, `reset-password-otp`, `admin-users-list`, `admin-update-user`, `admin-reset-password`, `admin-send-user-otp`.
* *Mail Behavior*: Account/profile/forgot-password OTPs use the company's configured active `smtp_settings` first and automatically fall back to `inspenox@gmail.com` if missing or failing.

#### 2. Superadmin, RBAC & Security/Monitoring (`api/super.js`, `shared/securityAdminHandler.js`)
* **Executive Dashboard**: `dashboard-stats` (8 parallel KPI queries + company breakdown + `chart_series` / `chart_meta` daily/monthly cashflow streams).
* **Companies & Financial Formats**: `companies-list`, `company-create`, `company-update`, `capital-toggle`, `get-payment-terms`, `save-payment-terms`, `get-company-invoice-format`, `save-company-invoice-format`, `delete-company-invoice-series`, `resequence-company-invoices`, `delete-company-invoice`, `reset-company-invoice-sequence`.
* **RBAC & Menus**: `roles-list`, `menu-categories-list`, `get-role-menu-mapping`, `save-role-menu-mapping`, `get-user-menu-mapping`, `save-user-menu-mapping`, `reset-user-menu-mapping`, `menu-reorder`.
* **Users & Tasks**: `users-list`, `user-create`, `user-update`, `user-toggle-active`, `user-reset-password`, `user-delete`, `work-management-status`, `assignees-list`, `tasks-list`, `my-tasks`, `task-create`, `task-update-status`.
* **Security & Telemetry (`security-*`, Inspenox Superadmin + OTP required)**: `security-access-status`, `security-otp-send`, `security-otp-verify`, `security-logs-summary`, `security-logs-list`, `security-blocked-list`, `security-policy-save`, `security-ip-unblock`, `security-ip-block`, `security-server-summary`, `security-endpoint-stats`, `security-request-logs`, `security-metrics-prune`.

#### 3. Sales, Quotations, Delivery Challans & Invoices (`api/sales.js`)
* **Sales & Billing**: `list`, `get-details`, `create`, `create-custom-invoice`, `update-dc`, `delete-sale` / `delete-dc`, `financers-list`.
* **Delivery Challans & Invoices**: `pending-dcs`, `raise-dc`, `raise-invoice`, `preview-next-invoice-number`, `invoices-list`, `buyer-summary` (SKU/product buyer search), `get-invoice-edit-details`, `update-invoice`, `delete-invoice`, `resequence-invoices`.
* **Receipts, Returns & Incentives**: `add-payment`, `receipts-list`, `delete-payment` / `delete-receipt`, `search-sold-items`, `process-return`, `list-returns`, `get-return-details`, `incentives-summary`, `get-lead-sales`, `update-incentive`, `release-incentives`, `delete-lead-incentive`.

#### 4. Inventory, Suppliers, Procurement & HSN (`api/inventory.js`)
* **Suppliers & Ledger**: `suppliers-list`, `supplier-create`, `supplier-update`, `supplier-delete`, `entity-ledger-list`, `entity-ledger-create`, `entity-ledger-update`, `entity-ledger-delete`, `entity-ledger-update-opening`.
* **Products & SKUs**: `products`, `product-create` / `add-product`, `bulk-create`, `product-update`, `product-sync-suppliers`, `product-delete`, `deleted-products-list`, `product-recover` / `product-restore`, `realign-skus` / `resequence-skus` / `repair-duplicate-skus`.
* **Branch Transfers, POs & Stock Receipts**: `inter-branch-list`, `inter-branch-dispatch`, `inter-branch-receive`, `inter-branch-cancel` / `inter-branch-delete`, `reorder-check`, `auto-create-po`, `po-list`, `po-details`, `po-create`, `po-update`, `po-delete`, `stock-receipt`, `bulk-stock-receipt`, `multi-purchase-entry`, `bulk-purchase-import`, `stock-receipts-list`, `stock-receipt-update`, `stock-receipt-delete`, `stock-receipt-item-delete`, `multi-purchase-update`.
* **Payables, HSN, Docs & Reports**: `payables-list`, `record-purchase-payment`, `update-purchase-interest`, `dealer-dues-list`, `dealer-dues-pay`, `hsn-list`, `save-hsn`, `delete-hsn`, `view-doc` / `document-get`, `inventory-reports` (`current-stock`, `stock-valuation`, `low-stock`, `product-movement`, `dead-slow-stock`).

#### 5. HR, CRM Directories, Attendance & Payroll (`api/employees.js`, `api/attendance.js`, `api/payroll.js`)
* **`/api/employees`**: `list`, `create`, `update`, `delete`, `enable-user-access`, `disable-user-access`, `dealers-list`, `dealer-create`, `dealer-update`, `dealer-delete`, `financers-list`, `financer-create`, `customers-list`, `customer-create`, `customer-update`, `customer-delete`, `view-doc` / `document-get`.
* **`/api/attendance`**: `list` / `attendance-list`, `monthly-summary` / `attendance-monthly-summary`, `my-status`, `check-in`, `check-out`, `unexpected-leave`, `mark-manual` / `attendance-mark`, `leave-list`, `apply-leave`, `approve-leave` / `reject-leave` (`leave-approve` / `leave-reject`), `leave-types`.
* **`/api/payroll`**: `list`, `process` (batched payroll computation + advance recovery), `adjust-salary` / `salary-adjust`, `update-status`, `release-hold`, `advance-list`, `advance-create`, `advance-repay`, `advance-receipts`, `advance-cancel`, `leave-list`, `leave-apply` / `apply-leave`, `leave-approve` / `leave-reject`, `leave-types` / `leave-types-list`, `save-leave-types` / `leave-types-save`.

#### 6. Workshop & Services (`api/services.js`)
* `lookup-warranty`, `job-list`, `job-create`, `job-update-status`, `job-details`, `job-delete`, `add-spare-part`, `spare-part-delete`, `add-service-payment`, `service-payments-list`, `delete-service-payment`, `mechanics-list`, `mechanic-create`, `mechanic-delete`.

#### 7. Accounting, Banking & Reconciliation (`api/accountant.js`)
* `capital-get`, `capital-set`, `expenses-list`, `expense-create`, `expense-update`, `expense-delete`, `loans-list`, `loan-create`, `bank-accounts-list`, `bank-account-create`, `bank-account-update`, `bank-account-adjust-balance`, `bank-account-delete`, `bank-statements-list`, `bank-statement-upload`, `bank-statement-delete`, `reconcile-system-transactions`, `statement-transactions-list`, `statement-transaction-validate`, `statement-transaction-hold`, `statement-batch-validate`, `statement-transaction-delete`, `assets-liabilities-list` / `get-assets-liabilities`, `save-asset-liability` / `asset-liability-create` / `asset-liability-update`, `delete-asset-liability` / `asset-liability-delete`, `view-doc` / `document-get`.

#### 8. Reports & Analytics (`api/reports.js`)
* `auditor-transactions` / `all-transactions`, `cash-denominations`, `sales-analytics`, `gst-report`, `sales-report`, `hr-report` / `hr-analytics`.

#### 9. Marketing Communications (`api/marketing.js`)
* `recipients-list`, `template-list`, `template-save`, `template-delete`, `smtp-list`, `smtp-save`, `smtp-delete`, `smtp-test`, `send-email` / `email-send`, `email-list` / `email-logs`, `sms-logs`, `sms-send`.

#### 10. Database Setup (`api/setup.js`)
* Idempotently initializes all relational tables, seeds initial roles/menus (`ensureMenuCatalogSynced`), runs security telemetry schema (`ensureSecurityMonitorSchema`), and creates non-blob scalar FK/date indexes concurrently.

---

## 🗄 Database Schema Architecture

Managed via [`api/setup.js`](api/setup.js) and [`shared/securityMonitor.js`](shared/securityMonitor.js) (plus domain self-healing migrations gated per cold start across handlers), covering **70+ PostgreSQL tables**:

| Domain | Core Tables |
| :--- | :--- |
| **Multi-Tenancy & Config** | `companies`, `company_invoice_formats`, `invoice_series_rules`, `financial_years`, `document_sequences`, `payment_terms_config`, `company_payment_terms` |
| **RBAC & Users** | `roles`, `menu_categories`, `menus`, `role_menu_mappings`, `users`, `notifications`, `audit_logs` |
| **Security & Telemetry** | `security_settings`, `login_audit_logs`, `ip_login_blocks`, `security_page_otps`, `server_request_metrics` |
| **Inventory & Procurement** | `product_categories`, `hsn_codes`, `products`, `suppliers`, `product_suppliers`, `inter_branch_transfers`, `inventory_transactions`, `purchase_orders`, `purchase_order_items`, `purchases`, `purchase_items` |
| **Sales & Billing** | `customers`, `dealers`, `financers`, `sales`, `sale_items`, `sale_payments`, `sales_returns`, `invoices`, `delivery_challans`, `payments`, `bank_payment_details`, `upi_payment_details`, `credit_payment_details`, `payment_allocations`, `receipts` |
| **Workshop & Services** | `mechanics`, `service_jobs`, `service_parts`, `service_payments` |
| **Accounting & Banking** | `capital_entries`, `expenses`, `loans`, `loan_installments`, `assets_liabilities`, `bank_accounts`, `bank_statements`, `daily_store_reports` |
| **HR & Payroll** | `employees`, `attendance`, `leave_types`, `leave_requests`, `payroll`, `employee_advances`, `employee_advance_receipts`, `employee_tasks`, `work_schedules` |
| **Marketing** | `smtp_settings`, `email_campaigns`, `email_logs`, `sms_company_settings`, `sms_template_mappings`, `sms_campaigns`, `sms_delivery_logs` |

*Performance Indexing Strategy*: Indexes in `api/setup.js` target scalar foreign keys and date sort columns (`sales(company_id, sale_date DESC)`, `sales(dealer_id)`, `sales(cell_phone)`, `sale_payments(sale_id)`, `purchase_items(purchase_id)`, `users(company_id, is_active)`, `attendance(employee_id, date)`, etc.) and intentionally **never** index large document or base64 columns.

---

## 👥 Functional Roles & Core Business Workflows

* **Platform Roles**: `superadmin` (multi-entity infrastructure, company creation, menu permissions matrix, Inspenox security/telemetry gates), `storeadmin` (branch custody, DC limit overrides, payroll/leave approvals), `accountant`, `sales`, `inventory`, `service`, `hr`, `marketing`, and standard employee self-service (`Today Tasks`, `Apply Leave`, `Payslips`, `My Profile`).
* **Sales Billing Flow**: Quotation -> Counter Bill / Sale (`totalMinCost` price-floor guard, Flat ₹/% settlement discount with proportional GST adjustment, cash note denominations, Split mode, optional Govt Subsidy mode) -> Dual-Copy Delivery Challan (`<= ₹10,000` balance guard or manager override) -> Sequential GST Tax Invoice (HSN table, bank details, company logo, website QR, SVG barcode) -> Payment Receipts / Returns.
* **Procurement Flow**: Low Stock Alert -> Auto/Manual PO grouped by Supplier -> Multi-Product Purchase / GRN (`+ Add Item`, SKU/model search, discount %, freight/packaging, invoice attachment validation) -> Supplier Payables & Accrued Interest Settlement -> Inter-Branch Transfers.
* **Workshop Flow**: Lookup by Phone/Serial/Barcode -> Warranty Coupon vs. Paid Job Card -> Mechanic Assignment -> Inventory Spare Parts Deduction -> Service Payment & Receipt.
* **HR & Payroll Flow**: Daily Check-In/Out or Bulk Attendance -> Leave Quotas & Approvals -> Salary Advances -> Monthly Payroll Processing (proportional attendance + advance auto-settlement + released sales incentives).

---

## 🚀 Local Development & Deployment

### 1. Prerequisites
* **Node.js** v18.0.0 or higher
* **PostgreSQL** instance (recommended: [Neon Serverless Postgres](https://neon.tech))

### 2. Installation
```bash
git clone https://github.com/manageethaenterprises/manageetha.git
cd manageetha
npm install
```

### 3. Environment Configuration
Copy `.env.example` to `.env.local` (or `.env`) and set your variables:

```env
# Neon / PostgreSQL connection URL (DATABASE_URL or NEON_DATABASE_URL / POSTGRES_URL)
DATABASE_URL="postgresql://user:password@ep-host.region.pooler.neon.tech/erpdb?sslmode=require"

# JWT Signing Key
JWT_SECRET="your-super-secret-jwt-key"

# Local Express Port
PORT=3000

# Optional Inspenox Dedicated Security & Fallback OTP Mailer
INSPENOX_GMAIL_USER="inspenox@gmail.com"
INSPENOX_GMAIL_APP_PASSWORD="your-16-char-gmail-app-password"

# Optional Telemetry Toggle (set "1" during automated test suites)
# DISABLE_REQUEST_METRICS=0
```

### 4. Run Locally & Initialize Schema
```bash
npm run dev
```
1. Initialize schema & indexes once by opening or curling: `http://localhost:3000/api/setup`
2. Open the ERP portal at `http://localhost:3000/admin` (redirects to `/admin/dashboard` after login) or view the public landing page at `http://localhost:3000`.

### 5. Deploy to Vercel
```bash
vercel --prod
```
Configure `DATABASE_URL`, `JWT_SECRET`, and (if using Security Pages / OTP fallback) `INSPENOX_GMAIL_USER` / `INSPENOX_GMAIL_APP_PASSWORD` in Vercel Project Settings, then hit `/api/setup` once after schema/index updates.

---

## 📄 Enterprise Support
* **Maintained by**: [Inspenox](https://inspenox.in)
* **Entities**: Manaswini Enterprises & Geetha Enterprises (`https://manageetha.in`)
