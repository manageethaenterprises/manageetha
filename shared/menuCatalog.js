const CATALOG_VERSION = "20261217_v7";

const MENU_CATEGORIES = [
  { key: "superadmin", label: "Superadmin Panel", icon: "🛡️", sort: 0 },
  { key: "accountant", label: "Accountant Management", icon: "📊", sort: 1 },
  { key: "inventory", label: "Inventory Management", icon: "📦", sort: 2 },
  { key: "hr", label: "HR Management", icon: "👥", sort: 3 },
  { key: "sales", label: "Sales Management", icon: "🛒", sort: 4 },
  { key: "service", label: "Service Management", icon: "🔧", sort: 5 },
  { key: "marketing", label: "Marketing Management", icon: "📢", sort: 6 },
  { key: "general", label: "General", icon: "📋", sort: 7 },
];

const MENU_ITEMS = [
  // Superadmin Panel
  { cat: "superadmin", key: "sa_dashboard", label: "Dashboard", icon: "📈", sort: 0 },
  {
    cat: "superadmin",
    key: "sa_companies",
    label: "Companies & Branches",
    icon: "🏢",
    sort: 1,
    inheritFromKeys: ["sa_superpanel"],
  },
  {
    cat: "superadmin",
    key: "sa_menu_mapping",
    label: "Roles & Menu Permissions",
    icon: "🔐",
    sort: 2,
    inheritFromKeys: ["sa_superpanel"],
  },
  {
    cat: "superadmin",
    key: "sa_users",
    label: "User Accounts",
    icon: "👤",
    sort: 3,
    inheritFromKeys: ["sa_superpanel"],
  },
  {
    cat: "superadmin",
    key: "sa_controls",
    label: "System Toggles",
    icon: "⚙️",
    sort: 4,
    inheritFromKeys: ["sa_superpanel"],
  },
  { cat: "superadmin", key: "sa_work_mgmt", label: "Work Management", icon: "👁️", sort: 5 },
  { cat: "superadmin", key: "sa_work_schedule", label: "Work Schedule", icon: "📅", sort: 6 },
  { cat: "superadmin", key: "sa_inventory_stock", label: "Inventory Stock", icon: "📦", sort: 7 },
  { cat: "superadmin", key: "sa_login_logs", label: "Security & Login Logs", icon: "🔐", sort: 8, superadminOnly: true },
  { cat: "superadmin", key: "sa_server_monitor", label: "Server & API Monitor", icon: "📡", sort: 9, superadminOnly: true },
  { cat: "superadmin", key: "sa_audit_logs", label: "Action & Audit Logs", icon: "📜", sort: 10, superadminOnly: true },

  // Accountant Management
  { cat: "accountant", key: "acc_today_tasks", label: "Today Tasks", icon: "📋", sort: 0 },
  { cat: "accountant", key: "acc_capital", label: "Set Capital", icon: "💰", sort: 1 },
  { cat: "accountant", key: "acc_loans", label: "Loans / Contra", icon: "🏦", sort: 2 },
  { cat: "accountant", key: "acc_expenses", label: "Expenses", icon: "💸", sort: 3 },
  { cat: "accountant", key: "acc_assets_liabilities", label: "Assets & Liabilities", icon: "🏛️", sort: 4 },
  { cat: "accountant", key: "acc_settings", label: "Settings", icon: "⚙️", sort: 5 },
  { cat: "accountant", key: "rpt_auditor_gst", label: "Auditor & GST Reports", icon: "📑", sort: 6 },
  {
    cat: "accountant",
    key: "rpt_sales_analytics",
    label: "Sales Analytics",
    icon: "📊",
    sort: 7,
    inheritFromKeys: ["rpt_auditor_gst"],
  },

  // Inventory Management
  { cat: "inventory", key: "inv_today_tasks", label: "Today Tasks", icon: "📋", sort: 0 },
  { cat: "inventory", key: "inv_suppliers", label: "Suppliers", icon: "🚚", sort: 1 },
  { cat: "inventory", key: "inv_inventory", label: "Inventory", icon: "📦", sort: 2 },
  { cat: "inventory", key: "inv_branch_transfer", label: "Transport bw Branches", icon: "🚚", sort: 3 },
  { cat: "inventory", key: "inv_purchase_order", label: "Purchase Order / Reorder", icon: "📝", sort: 4 },
  { cat: "inventory", key: "inv_stock_receipt", label: "Purchase / Stock Receipt", icon: "📥", sort: 5 },
  {
    cat: "inventory",
    key: "inv_payables",
    label: "Supplier Payables & Interest",
    icon: "💳",
    sort: 6,
    inheritFromKeys: ["inv_suppliers"],
  },
  {
    cat: "inventory",
    key: "inv_hsn",
    label: "HSN Master / GST Rates",
    icon: "🏷️",
    sort: 7,
    inheritFromKeys: ["inv_inventory"],
  },
  { cat: "inventory", key: "inv_reports", label: "Reports", icon: "📊", sort: 8 },

  // HR Management
  { cat: "hr", key: "hr_today_tasks", label: "Today Tasks", icon: "📋", sort: 0 },
  { cat: "hr", key: "hr_employees", label: "Employees", icon: "👤", sort: 1 },
  { cat: "hr", key: "hr_dealers", label: "Dealers", icon: "🏪", sort: 2 },
  { cat: "hr", key: "hr_financers", label: "Financers", icon: "🏛️", sort: 3 },
  { cat: "hr", key: "hr_customers", label: "Customers", icon: "🧑", sort: 4 },
  { cat: "hr", key: "hr_attendance", label: "Attendance", icon: "📅", sort: 5 },
  { cat: "hr", key: "hr_leave_mgmt", label: "Leave Management", icon: "🏖️", sort: 6 },
  { cat: "hr", key: "hr_process_salary", label: "Process Salaries", icon: "💵", sort: 7 },
  { cat: "hr", key: "hr_advances", label: "Salary Advances", icon: "💳", sort: 8 },
  { cat: "hr", key: "hr_payslips", label: "Payslips", icon: "🧾", sort: 9 },
  { cat: "hr", key: "hr_incentives", label: "Release Incentives", icon: "🎁", sort: 10 },
  { cat: "hr", key: "hr_reports", label: "Reports", icon: "📊", sort: 11 },

  // Sales Management
  { cat: "sales", key: "sales_today_tasks", label: "Today Tasks", icon: "📋", sort: 0 },
  { cat: "sales", key: "sales_dc_payments", label: "Quotation, DC & Counter Bills", icon: "🚛", sort: 1 },
  { cat: "sales", key: "sales_invoices", label: "Invoices", icon: "🧾", sort: 2 },
  { cat: "sales", key: "sales_receipts", label: "Payment Receipts", icon: "🧾", sort: 3 },
  { cat: "sales", key: "sales_returns", label: "Returns", icon: "↩️", sort: 4 },

  // Service Management
  { cat: "service", key: "svc_today_tasks", label: "Today Tasks", icon: "📋", sort: 0 },
  { cat: "service", key: "svc_get_details", label: "Get Details", icon: "🔍", sort: 1 },
  { cat: "service", key: "svc_warranty", label: "Warranty Services", icon: "🛡️", sort: 2 },
  { cat: "service", key: "svc_paid", label: "Paid Services", icon: "💰", sort: 3 },
  { cat: "service", key: "svc_mechanics", label: "Technicians & Staff", icon: "🔧", sort: 4 },
  { cat: "service", key: "svc_payments", label: "Payments & Spare Parts", icon: "💸", sort: 5 },
  { cat: "service", key: "svc_receipts", label: "Receipts", icon: "🧾", sort: 6 },
  { cat: "service", key: "svc_replacement", label: "Warranty Replacement", icon: "🔄", sort: 7 },

  // Marketing Management
  { cat: "marketing", key: "mkt_today_tasks", label: "Today Tasks", icon: "📋", sort: 0 },
  { cat: "marketing", key: "mkt_email", label: "Email Marketing", icon: "✉️", sort: 1 },
  {
    cat: "marketing",
    key: "mkt_templates",
    label: "Email Templates",
    icon: "📄",
    sort: 2,
    inheritFromKeys: ["mkt_email"],
  },
  {
    cat: "marketing",
    key: "mkt_smtp",
    label: "SMTP Server Settings",
    icon: "⚙️",
    sort: 3,
    inheritFromKeys: ["mkt_email"],
  },
  {
    cat: "marketing",
    key: "mkt_logs",
    label: "Sent Email Audit Logs",
    icon: "📜",
    sort: 4,
    inheritFromKeys: ["mkt_email"],
  },
  { cat: "marketing", key: "mkt_sms", label: "SMS Marketing", icon: "📱", sort: 5 },

  // General
  { cat: "general", key: "gen_apply_leave", label: "Apply Leave", icon: "🏖️", sort: 0 },
  { cat: "general", key: "gen_today_tasks", label: "Today Tasks", icon: "📋", sort: 1 },
  {
    cat: "general",
    key: "gen_settings",
    label: "My Profile",
    icon: "👤",
    sort: 2,
    grantExistingRolesOnFirstSeed: true,
  },
  {
    cat: "general",
    key: "gen_security",
    label: "Security & Password Reset",
    icon: "🔐",
    sort: 3,
    inheritFromKeys: ["gen_settings"],
    grantExistingRolesOnFirstSeed: true,
  },
  { cat: "general", key: "gen_manage_users", label: "Manage User Profiles", icon: "👥", sort: 4 },
  {
    cat: "general",
    key: "gen_notifications",
    label: "Notifications Center",
    icon: "🔔",
    sort: 5,
    inheritFromKeys: ["gen_settings"],
    grantExistingRolesOnFirstSeed: true,
  },
];

let syncedVersion = null;
let inFlightSync = null;

async function ensureMenuCatalogSynced(sql, options = {}) {
  const { force = false, resetSortOrder = false } = options;

  if (!force && syncedVersion === CATALOG_VERSION) {
    return;
  }
  if (!force && inFlightSync) {
    return inFlightSync;
  }

  const runSync = async () => {
    try {
      const [existingCats, existingMenus] = await Promise.all([
        sql`SELECT id, category_key, category_label, icon, sort_order FROM menu_categories`,
        sql`SELECT menu_key, menu_label, icon, category_id, sort_order FROM menus`
      ]);

      const catIdMap = new Map(existingCats.map((c) => [c.category_key, c.id]));
      const prevCatMap = new Map(existingCats.map((c) => [c.category_key, c]));

      const catsToUpsert = MENU_CATEGORIES.filter((c) => {
        const prev = prevCatMap.get(c.key);
        return !prev || force || prev.category_label !== c.label || prev.icon !== c.icon || Number(prev.sort_order) !== Number(c.sort);
      });

      if (catsToUpsert.length > 0) {
        const cKeys = catsToUpsert.map((c) => c.key);
        const cLabels = catsToUpsert.map((c) => c.label);
        const cIcons = catsToUpsert.map((c) => c.icon);
        const cSorts = catsToUpsert.map((c) => c.sort);

        const upsertedCats = await sql`
          INSERT INTO menu_categories (category_key, category_label, icon, sort_order)
          SELECT * FROM unnest(
            ${cKeys}::text[],
            ${cLabels}::text[],
            ${cIcons}::text[],
            ${cSorts}::int[]
          ) AS v(category_key, category_label, icon, sort_order)
          ON CONFLICT (category_key) DO UPDATE SET
            category_label = EXCLUDED.category_label,
            icon = EXCLUDED.icon,
            sort_order = EXCLUDED.sort_order
          RETURNING id, category_key
        `;
        upsertedCats.forEach((row) => catIdMap.set(row.category_key, row.id));
      }

      const existingMap = new Map(existingMenus.map((m) => [m.menu_key, m]));
      const newlyInsertedItems = [];
      const menusToUpdate = [];

      for (const m of MENU_ITEMS) {
        const catId = catIdMap.get(m.cat) || null;
        const prev = existingMap.get(m.key);

        if (!prev) {
          newlyInsertedItems.push({ ...m, catId });
        } else if (
          force ||
          prev.category_id !== catId ||
          prev.menu_label !== m.label ||
          prev.icon !== m.icon ||
          (resetSortOrder && Number(prev.sort_order) !== Number(m.sort))
        ) {
          menusToUpdate.push({ ...m, catId });
        }
      }

      if (newlyInsertedItems.length > 0) {
        await sql`
          INSERT INTO menus (category_id, menu_key, menu_label, icon, sort_order)
          SELECT * FROM unnest(
            ${newlyInsertedItems.map((m) => m.catId)}::int[],
            ${newlyInsertedItems.map((m) => m.key)}::text[],
            ${newlyInsertedItems.map((m) => m.label)}::text[],
            ${newlyInsertedItems.map((m) => m.icon)}::text[],
            ${newlyInsertedItems.map((m) => m.sort)}::int[]
          ) AS v(category_id, menu_key, menu_label, icon, sort_order)
          ON CONFLICT (menu_key) DO NOTHING
        `;
      }

      if (menusToUpdate.length > 0) {
        const uKeys = menusToUpdate.map((m) => m.key);
        const uCats = menusToUpdate.map((m) => m.catId);
        const uLabels = menusToUpdate.map((m) => m.label);
        const uIcons = menusToUpdate.map((m) => m.icon);
        const uSorts = menusToUpdate.map((m) => m.sort);

        if (resetSortOrder) {
          await sql`
            UPDATE menus AS m SET
              category_id = v.category_id,
              menu_label = v.menu_label,
              icon = v.icon,
              sort_order = v.sort_order
            FROM unnest(
              ${uKeys}::text[],
              ${uCats}::int[],
              ${uLabels}::text[],
              ${uIcons}::text[],
              ${uSorts}::int[]
            ) AS v(menu_key, category_id, menu_label, icon, sort_order)
            WHERE m.menu_key = v.menu_key
          `;
        } else {
          await sql`
            UPDATE menus AS m SET
              category_id = v.category_id,
              menu_label = v.menu_label,
              icon = v.icon
            FROM unnest(
              ${uKeys}::text[],
              ${uCats}::int[],
              ${uLabels}::text[],
              ${uIcons}::text[]
            ) AS v(menu_key, category_id, menu_label, icon)
            WHERE m.menu_key = v.menu_key
          `;
        }
      }

      // One-time initial permission backfill ONLY for menu keys newly added in this run
      if (newlyInsertedItems.length > 0) {
        const customUsers = await sql`
          SELECT id, custom_menus_json
          FROM users
          WHERE custom_menus_json IS NOT NULL AND TRIM(custom_menus_json) != ''
        `.catch(() => []);

        const parsedUserMenus = new Map();
        for (const u of customUsers) {
          try {
            const arr = JSON.parse(u.custom_menus_json);
            if (Array.isArray(arr)) parsedUserMenus.set(u.id, { set: new Set(arr), dirty: false });
          } catch (_) {}
        }

        const grantOps = [];
        for (const m of newlyInsertedItems) {
          if (Array.isArray(m.inheritFromKeys) && m.inheritFromKeys.length > 0) {
            grantOps.push(
              sql`
                INSERT INTO role_menu_mappings (company_id, role_name, menu_key, menu_label, menu_icon)
                SELECT DISTINCT rmm.company_id, rmm.role_name, ${m.key}, ${m.label}, ${m.icon}
                FROM role_menu_mappings rmm
                WHERE rmm.menu_key = ANY(${m.inheritFromKeys})
                ON CONFLICT DO NOTHING
              `.catch(() => {})
            );

            for (const entry of parsedUserMenus.values()) {
              if (m.inheritFromKeys.some((pk) => entry.set.has(pk)) && !entry.set.has(m.key)) {
                entry.set.add(m.key);
                entry.dirty = true;
              }
            }
          }

          if (m.grantExistingRolesOnFirstSeed && !m.superadminOnly) {
            grantOps.push(
              sql`
                INSERT INTO role_menu_mappings (company_id, role_name, menu_key, menu_label, menu_icon)
                SELECT DISTINCT rmm.company_id, rmm.role_name, ${m.key}, ${m.label}, ${m.icon}
                FROM role_menu_mappings rmm
                ON CONFLICT DO NOTHING
              `.catch(() => {})
            );

            for (const entry of parsedUserMenus.values()) {
              if (entry.set.size > 0 && !entry.set.has(m.key)) {
                entry.set.add(m.key);
                entry.dirty = true;
              }
            }
          }
        }
        if (grantOps.length > 0) await Promise.all(grantOps);

        const dirtyUsers = [];
        for (const [uid, entry] of parsedUserMenus.entries()) {
          if (entry.dirty) dirtyUsers.push({ id: uid, json: JSON.stringify(Array.from(entry.set)) });
        }
        if (dirtyUsers.length > 0) {
          await sql`
            UPDATE users AS u SET
              custom_menus_json = v.json
            FROM unnest(
              ${dirtyUsers.map((x) => x.id)}::int[],
              ${dirtyUsers.map((x) => x.json)}::text[]
            ) AS v(id, json)
            WHERE u.id = v.id
          `.catch(() => {});
        }
      }

      // Clean up legacy monolithic sa_superpanel row once replaced by the 4 explicit subtabs
      if (existingMap.has("sa_superpanel")) {
        const legacyUsers = await sql`
          SELECT id, custom_menus_json
          FROM users
          WHERE custom_menus_json LIKE '%sa_superpanel%'
        `.catch(() => []);

        const migratedUsers = [];
        for (const u of legacyUsers) {
          try {
            const arr = JSON.parse(u.custom_menus_json);
            if (Array.isArray(arr) && arr.includes("sa_superpanel")) {
              const nextSet = new Set(arr.filter((k) => k !== "sa_superpanel"));
              ["sa_companies", "sa_menu_mapping", "sa_users", "sa_controls"].forEach((k) => nextSet.add(k));
              migratedUsers.push({ id: u.id, json: JSON.stringify(Array.from(nextSet)) });
            }
          } catch (_) {}
        }

        await Promise.all([
          migratedUsers.length > 0
            ? sql`
                UPDATE users AS u SET custom_menus_json = v.json
                FROM unnest(${migratedUsers.map((x) => x.id)}::int[], ${migratedUsers.map((x) => x.json)}::text[]) AS v(id, json)
                WHERE u.id = v.id
              `.catch(() => {})
            : Promise.resolve(),
          sql`DELETE FROM role_menu_mappings WHERE menu_key = 'sa_superpanel'`.catch(() => {}),
          sql`DELETE FROM menus WHERE menu_key = 'sa_superpanel'`.catch(() => {})
        ]);
      }

      // Never allow restricted superadmin security pages in non-superadmin role mappings
      await sql`
        DELETE FROM role_menu_mappings
        WHERE menu_key IN ('sa_login_logs', 'sa_server_monitor')
          AND LOWER(role_name) != 'superadmin'
      `.catch(() => {});

      syncedVersion = CATALOG_VERSION;
    } finally {
      inFlightSync = null;
    }
  };

  inFlightSync = runSync();
  return inFlightSync;
}

module.exports = {
  CATALOG_VERSION,
  MENU_CATEGORIES,
  MENU_ITEMS,
  ensureMenuCatalogSynced,
};
