/**
 * shared/companyFamily.js
 * Multi-branch Company Group & Unified Sequential Numbering Engine
 * Under Indian GST and commercial regulations, all stores / sub-branches operating under
 * the same parent company group or same GSTIN share a single continuous sequential sequence.
 */

function formatDdmmyy(dateVal) {
  if (!dateVal) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yy = String(now.getFullYear()).slice(-2);
    return `${dd}${mm}${yy}`;
  }
  if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateVal)) {
    const parts = dateVal.split('T')[0].split('-');
    return `${parts[2]}${parts[1]}${parts[0].slice(-2)}`;
  }
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yy = String(now.getFullYear()).slice(-2);
    return `${dd}${mm}${yy}`;
  }
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}${mm}${yy}`;
}

function getCompanyBrandKey(comp) {
  if (!comp) return '';
  const gstin = (comp.gstin || '').trim().toUpperCase();
  if (gstin.length === 15) return gstin.slice(2, 12); // PAN portion of GSTIN
  if (gstin.length >= 10) return gstin;

  const pan = (comp.pan || '').trim().toUpperCase();
  if (pan.length >= 10) return pan;

  const rawName = (comp.name || '').toUpperCase().trim();
  if (rawName.includes('GEETHA')) return 'GEETHA';
  if (rawName.includes('MANASWINI')) return 'MANASWINI';

  const clean = rawName.replace(/[^A-Z0-9\s]/g, ' ').trim().split(/\s+/);
  return clean.slice(0, 2).join(' ') || rawName;
}

async function getCompanyFamilyInfo(sql, compId) {
  if (!compId || isNaN(parseInt(compId))) {
    return {
      rootParentId: 1,
      rootName: 'GEETHA ENTERPRISES',
      sharedGstin: '',
      comp4Letter: 'GEET',
      familyCompIds: [1]
    };
  }
  const targetId = parseInt(compId);

  let allComps = [];
  try {
    allComps = await sql`
      SELECT id, name, trade_name, parent_company_id, gstin, pan, city, state 
      FROM companies 
      ORDER BY id ASC
    `;
  } catch (err) {
    console.error("getCompanyFamilyInfo db error:", err.message);
    return {
      rootParentId: targetId,
      rootName: 'GEETHA ENTERPRISES',
      sharedGstin: '',
      comp4Letter: 'GEET',
      familyCompIds: [targetId]
    };
  }

  const target = allComps.find(c => parseInt(c.id) === targetId);
  if (!target) {
    return {
      rootParentId: targetId,
      rootName: 'GEETHA ENTERPRISES',
      sharedGstin: '',
      comp4Letter: 'GEET',
      familyCompIds: [targetId]
    };
  }

  const targetBrandKey = getCompanyBrandKey(target);
  const targetGstin = (target.gstin || '').trim().toUpperCase();
  const targetPan = (target.pan || '').trim().toUpperCase();
  const targetParentId = target.parent_company_id ? parseInt(target.parent_company_id) : null;

  // Find all companies in this family
  const familyComps = [];
  for (const c of allComps) {
    const cId = parseInt(c.id);
    const cBrandKey = getCompanyBrandKey(c);
    const cGstin = (c.gstin || '').trim().toUpperCase();
    const cPan = (c.pan || '').trim().toUpperCase();
    const cParentId = c.parent_company_id ? parseInt(c.parent_company_id) : null;

    let isMatch = false;

    // 1. Direct ID
    if (cId === targetId) {
      isMatch = true;
    }
    // 2. Direct parent-child link (either c is parent, target is parent, or both share parent)
    else if (cParentId && cParentId === targetId) {
      isMatch = true;
    } else if (targetParentId && cId === targetParentId) {
      isMatch = true;
    } else if (targetParentId && cParentId && cParentId === targetParentId) {
      isMatch = true;
    }
    // 3. Matching non-empty GSTIN
    else if (targetGstin && cGstin && targetGstin === cGstin) {
      isMatch = true;
    }
    // 4. Matching non-empty PAN
    else if (targetPan && cPan && targetPan === cPan) {
      isMatch = true;
    }
    // 5. Matching brand name / group key
    else if (targetBrandKey && cBrandKey && targetBrandKey === cBrandKey) {
      isMatch = true;
    }

    if (isMatch && !familyComps.some(x => parseInt(x.id) === cId)) {
      familyComps.push(c);
    }
  }

  // Root company in the family: prioritize parent_company_id == null or lowest ID
  const rootComp = familyComps.find(c => !c.parent_company_id) || familyComps[0] || target;
  const familyCompIds = familyComps.map(c => parseInt(c.id));

  // Determine prefix: 'GEET' for Geetha, 'MANA' for Manaswini
  const brandName = (rootComp.name || target.name || 'GEETHA').trim();
  const cleanName = brandName.replace(/[^a-zA-Z]/g, '').toUpperCase();
  let comp4Letter = (cleanName.slice(0, 4) || 'GEET').padEnd(4, 'X');
  if (targetBrandKey === 'GEETHA' || brandName.toUpperCase().includes('GEETHA')) {
    comp4Letter = 'GEET';
  } else if (targetBrandKey === 'MANASWINI' || brandName.toUpperCase().includes('MANASWINI')) {
    comp4Letter = 'MANA';
  }

  const sharedGstin = (rootComp.gstin || target.gstin || '').trim();

  return {
    rootParentId: parseInt(rootComp.id),
    rootName: rootComp.name || target.name,
    sharedGstin,
    comp4Letter,
    familyCompIds
  };
}

// ── Indian Financial Year & Date Token Extractor ──
function getIndianFinancialYear(dateVal) {
  let validD = new Date();
  if (dateVal) {
    if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateVal)) {
      const parts = dateVal.split('T')[0].split('-');
      validD = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    } else {
      const parsed = new Date(dateVal);
      if (!isNaN(parsed.getTime())) validD = parsed;
    }
  }

  const month = validD.getMonth(); // 0 = Jan, 3 = Apr, 11 = Dec
  const fullYear = validD.getFullYear();
  const startYear = month >= 3 ? fullYear : fullYear - 1;
  const yy = String(startYear).slice(-2);
  const nextYY = String(startYear + 1).slice(-2);
  const dd = String(validD.getDate()).padStart(2, '0');
  const mm = String(validD.getMonth() + 1).padStart(2, '0');
  const monNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  return {
    startYear,
    endYear: startYear + 1,
    fy_short: `${yy}-${nextYY}`, // e.g. "26-27"
    fy_long: `${startYear}-${startYear + 1}`, // e.g. "2026-2027"
    year_yyyy: String(fullYear),
    year_yy: String(fullYear).slice(-2),
    mm,
    mon: monNames[validD.getMonth()],
    dd,
    ddmmyy: `${dd}${mm}${String(fullYear).slice(-2)}`,
    ddmmyyyy: `${dd}${mm}${fullYear}`
  };
}

// ── Party Type & Billing Type Normalizers ──
let _seriesSchemaPromise = null;
let _cancelSchemaPromise = null;

async function ensureInvoiceCancelColumns(sql) {
  if (_cancelSchemaPromise) return _cancelSchemaPromise;
  _cancelSchemaPromise = (async () => {
    try {
      await Promise.all([
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled BOOLEAN DEFAULT false;`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'generated';`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancel_reason TEXT;`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled_by INT;`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled_by_name VARCHAR(255);`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS inventory_restored BOOLEAN DEFAULT false;`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS inventory_restored_at TIMESTAMP;`,
        sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS inventory_restored_summary_json TEXT;`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS cancelled BOOLEAN DEFAULT false;`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS cancel_reason TEXT;`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS cancelled_by INT;`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS cancelled_by_name VARCHAR(255);`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS inventory_restored BOOLEAN DEFAULT false;`,
        sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS inventory_restored_at TIMESTAMP;`,
        sql`ALTER TABLE delivery_challans ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active';`,
        sql`ALTER TABLE delivery_challans ADD COLUMN IF NOT EXISTS cancelled_reason TEXT;`
      ]);
    } catch (err) {
      _cancelSchemaPromise = null;
      console.warn("ensureInvoiceCancelColumns warning:", err.message);
    }
  })();
  return _cancelSchemaPromise;
}

async function ensureInvoiceSeriesSchema(sql) {
  if (_seriesSchemaPromise) return _seriesSchemaPromise;
  _seriesSchemaPromise = (async () => {
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS invoice_series_rules (
          id SERIAL PRIMARY KEY,
          company_id INT REFERENCES companies(id) ON DELETE CASCADE,
          party_type VARCHAR(50) NOT NULL DEFAULT 'all',
          billing_type VARCHAR(80) NOT NULL DEFAULT 'all',
          series_name VARCHAR(120),
          invoice_format_enabled BOOLEAN DEFAULT true,
          invoice_prefix VARCHAR(50) DEFAULT '',
          invoice_separator VARCHAR(10) DEFAULT '/',
          invoice_year_format VARCHAR(30) DEFAULT 'NONE',
          invoice_month_format VARCHAR(20) DEFAULT 'NONE',
          invoice_date_format VARCHAR(20) DEFAULT 'NONE',
          invoice_padding_digits INT DEFAULT 0,
          invoice_start_number INT DEFAULT 1,
          invoice_from_date DATE DEFAULT CURRENT_DATE,
          invoice_suffix VARCHAR(50),
          invoice_custom_template VARCHAR(150),
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `;
      await sql`ALTER TABLE invoice_series_rules DROP CONSTRAINT IF EXISTS inv_series_comp_party_bill_uniq`;
      await sql`ALTER TABLE invoice_series_rules ADD CONSTRAINT inv_series_comp_party_bill_uniq UNIQUE (company_id, party_type, billing_type)`;
      await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS series_key VARCHAR(150);`;
      await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS party_type VARCHAR(50);`;
      await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS billing_type VARCHAR(80);`;
      await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_manual_number BOOLEAN DEFAULT false;`;
      await sql`ALTER TABLE company_invoice_formats ADD COLUMN IF NOT EXISTS party_type VARCHAR(50) DEFAULT 'all';`;
      await sql`ALTER TABLE company_invoice_formats ADD COLUMN IF NOT EXISTS billing_type VARCHAR(80) DEFAULT 'all';`;
    } catch (err) {
      // Reset promise on transient error so next call can retry
      _seriesSchemaPromise = null;
      console.warn("ensureInvoiceSeriesSchema warning:", err.message);
    }
  })();
  return _seriesSchemaPromise;
}

function normalizePartyType(val) {
  const raw = String(val || 'all').trim().toLowerCase();
  if (!raw || raw === 'all' || raw === 'default') return 'all';
  if (raw.includes('counter')) return 'counter';
  if (raw.includes('dealer')) return 'dealer';
  if (raw.includes('supplier')) return 'supplier';
  if (raw.includes('customer') || raw.includes('walk')) return 'customer';
  return raw;
}

function normalizeBillingType(val) {
  const raw = String(val || 'all').trim();
  const low = raw.toLowerCase();
  if (!low || low === 'all' || low === 'default') return 'all';
  if (low === 'direct sale' || low === 'direct') return 'Direct Sale';
  if (low === 'sub dealer' || low === 'subdealer' || low === 'sub_dealer') return 'Sub Dealer';
  if (low === 'dealer sale' || low === 'dealer_sale') return 'Dealer Sale';
  if (low.includes('subsidy') || low.includes('dept') || low.includes('department')) return 'Department Subsidy Scheme';
  if (low === 'custom invoice' || low === 'custom') return 'Custom Invoice';
  return raw;
}

function makeSeriesKey(partyType = 'all', billingType = 'all') {
  return `${normalizePartyType(partyType)}::${normalizeBillingType(billingType)}`;
}

// ── Flexible Custom Invoice Number Formatter ──
function formatInvoiceNumber(settings = {}, seqNumber = 1, dateVal = null, compName = '') {
  const fyInfo = getIndianFinancialYear(dateVal);
  const padDigits = (settings.invoice_padding_digits !== undefined && settings.invoice_padding_digits !== null)
    ? parseInt(settings.invoice_padding_digits, 10)
    : 4;
  const padStr = padDigits > 0 ? String(seqNumber).padStart(padDigits, '0') : String(seqNumber);
  const rawSeqStr = String(seqNumber);

  // Default prefix if not explicitly set
  let prefix = (settings.invoice_prefix !== undefined && settings.invoice_prefix !== null)
    ? String(settings.invoice_prefix).trim()
    : '';

  // Only fallback to company name prefix if prefix property was never set (null/undefined)
  if (settings.invoice_prefix === undefined || settings.invoice_prefix === null) {
    if (compName) {
      const upper = compName.toUpperCase();
      if (upper.includes('GEETHA')) prefix = 'GE';
      else if (upper.includes('MANASWINI')) prefix = 'ME';
      else {
        const clean = upper.replace(/[^A-Z0-9]/g, '');
        prefix = clean.slice(0, 4) || 'INV';
      }
    } else {
      prefix = 'INV';
    }
  }

  const suffix = settings.invoice_suffix ? String(settings.invoice_suffix).trim() : '';

  // Advanced custom template override (e.g. "{PREFIX}/{FY}/{PAD}")
  if (settings.invoice_custom_template && String(settings.invoice_custom_template).trim() !== '') {
    let tpl = String(settings.invoice_custom_template).trim();
    tpl = tpl
      .replace(/{PREFIX}/gi, prefix)
      .replace(/{FY}/gi, fyInfo.fy_short)
      .replace(/{FY_LONG}/gi, fyInfo.fy_long)
      .replace(/{YEAR}/gi, fyInfo.year_yyyy)
      .replace(/{YY}/gi, fyInfo.year_yy)
      .replace(/{MONTH}/gi, fyInfo.mm)
      .replace(/{MON}/gi, fyInfo.mon)
      .replace(/{DATE}/gi, fyInfo.ddmmyy)
      .replace(/{DDMMYYYY}/gi, fyInfo.ddmmyyyy)
      .replace(/{PAD}/gi, padStr)
      .replace(/{SEQ}/gi, rawSeqStr)
      .replace(/{SUFFIX}/gi, suffix);
    return tpl;
  }

  // Standard component builder
  const sep = settings.invoice_separator !== undefined && settings.invoice_separator !== null
    ? (settings.invoice_separator === 'NONE' ? '' : settings.invoice_separator)
    : '';

  const yearFmt = settings.invoice_year_format || 'NONE';
  const monthFmt = settings.invoice_month_format || 'NONE';
  const dateFmt = settings.invoice_date_format || 'NONE';

  const parts = [];
  if (prefix) parts.push(prefix);

  if (yearFmt === 'FY_SHORT') parts.push(fyInfo.fy_short);
  else if (yearFmt === 'FY_LONG') parts.push(fyInfo.fy_long);
  else if (yearFmt === 'CAL_YEAR_YYYY') parts.push(fyInfo.year_yyyy);
  else if (yearFmt === 'CAL_YEAR_YY') parts.push(fyInfo.year_yy);

  if (monthFmt === 'MM') parts.push(fyInfo.mm);
  else if (monthFmt === 'MON') parts.push(fyInfo.mon);

  if (dateFmt === 'DDMMYY') parts.push(fyInfo.ddmmyy);
  else if (dateFmt === 'DDMMYYYY') parts.push(fyInfo.ddmmyyyy);

  parts.push(padStr);

  let res = parts.join(sep);
  // Normalize consecutive duplicate separators (e.g. if prefix was "GE/" and separator is "/")
  if (sep) {
    const escapedSep = sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    res = res.replace(new RegExp(`${escapedSep}{2,}`, 'g'), sep);
  }
  if (suffix) {
    if (suffix.startsWith(sep) || !sep) res += suffix;
    else res += sep + suffix;
  }
  return res;
}

// ── Extract numeric sequence from an existing formatted invoice string ──
function extractSeqFromInvoiceNumber(invNumberStr, rule = {}) {
  if (!invNumberStr) return null;
  let invStr = String(invNumberStr).trim();
  const suffixToStrip = rule.invoice_suffix ? String(rule.invoice_suffix).trim() : '';
  if (suffixToStrip && invStr.endsWith(suffixToStrip)) {
    invStr = invStr.slice(0, -suffixToStrip.length).trim();
  }

  // If custom template places {PAD} or {SEQ} before other tokens, extract its capture group
  if (rule.invoice_custom_template && String(rule.invoice_custom_template).trim() !== '') {
    const tpl = String(rule.invoice_custom_template).trim();
    const seqTokenMatch = tpl.match(/\{(PAD|SEQ)\}/i);
    if (seqTokenMatch) {
      try {
        const escaped = tpl
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          .replace(/\\\{(PAD|SEQ)\\\}/i, '(\\d+)')
          .replace(/\\\{[A-Z_]+\\\}/gi, '.*?');
        const re = new RegExp(`^${escaped}$`, 'i');
        const m = String(invNumberStr).trim().match(re);
        if (m && m[1]) {
          const parsed = parseInt(m[1], 10);
          if (!isNaN(parsed)) return parsed;
        }
      } catch (_) {}
    }
  }

  const match = invStr.match(/(\d+)(?:[^\d]*)$/);
  if (match) {
    const num = parseInt(match[1], 10);
    if (!isNaN(num)) return num;
  }
  return null;
}

// ── Load all effective series rules for a company (with parent inheritance) ──
async function loadCompanyInvoiceRules(sql, compId, familyInfo = null) {
  await ensureInvoiceSeriesSchema(sql);
  const targetId = parseInt(compId, 10) || 1;
  const fInfo = familyInfo || await getCompanyFamilyInfo(sql, targetId);
  const rootParentId = fInfo?.rootParentId || targetId;
  const isChild = Boolean(rootParentId && rootParentId !== targetId);

  let compRows = [];
  let parentRows = [];
  let ruleRows = [];
  try {
    [compRows, parentRows, ruleRows] = await Promise.all([
      sql`
        SELECT id, name, gstin, invoice_format_enabled, invoice_prefix, invoice_year_format,
               invoice_month_format, invoice_date_format, invoice_separator,
               invoice_padding_digits, invoice_start_number, invoice_from_date,
               invoice_suffix, invoice_custom_template
        FROM companies
        WHERE id = ${targetId}
      `,
      isChild
        ? sql`
            SELECT id, name, gstin, invoice_format_enabled, invoice_prefix, invoice_year_format,
                   invoice_month_format, invoice_date_format, invoice_separator,
                   invoice_padding_digits, invoice_start_number, invoice_from_date,
                   invoice_suffix, invoice_custom_template
            FROM companies
            WHERE id = ${rootParentId}
          `
        : Promise.resolve([]),
      sql`
        SELECT * FROM invoice_series_rules
        WHERE company_id = ANY(${isChild ? [targetId, rootParentId] : [targetId]})
          AND is_active = true
        ORDER BY id ASC
      `
    ]);
  } catch (err) {
    console.warn("loadCompanyInvoiceRules notice:", err.message);
  }

  const c = compRows[0] || null;
  const p = parentRows[0] || null;

  // Build base company default rule from companies table
  let baseComp = null;
  if (p || c) {
    baseComp = { ...(p || {}), ...(c || {}) };
    if (p) {
      if (p.invoice_prefix !== undefined && p.invoice_prefix !== null) baseComp.invoice_prefix = p.invoice_prefix;
      if (p.invoice_year_format !== undefined && p.invoice_year_format !== null) baseComp.invoice_year_format = p.invoice_year_format;
      if (p.invoice_month_format !== undefined && p.invoice_month_format !== null) baseComp.invoice_month_format = p.invoice_month_format;
      if (p.invoice_date_format !== undefined && p.invoice_date_format !== null) baseComp.invoice_date_format = p.invoice_date_format;
      if (p.invoice_separator !== undefined && p.invoice_separator !== null) baseComp.invoice_separator = p.invoice_separator;
      if (p.invoice_padding_digits !== undefined && p.invoice_padding_digits !== null) baseComp.invoice_padding_digits = p.invoice_padding_digits;
      if (p.invoice_start_number) baseComp.invoice_start_number = p.invoice_start_number;
      if (p.invoice_from_date) baseComp.invoice_from_date = p.invoice_from_date;
      if (p.invoice_suffix !== undefined) baseComp.invoice_suffix = p.invoice_suffix;
      if (p.invoice_custom_template !== undefined) baseComp.invoice_custom_template = p.invoice_custom_template;
    }
  }

  // Merge rules: rootParentId rules provide family baseline, targetId rules override if distinct
  const mergedMap = new Map();
  if (baseComp) {
    const defKey = 'all::all';
    mergedMap.set(defKey, {
      id: null,
      company_id: targetId,
      party_type: 'all',
      billing_type: 'all',
      series_key: defKey,
      series_name: 'Company Default Series',
      invoice_format_enabled: baseComp.invoice_format_enabled !== false,
      invoice_prefix: baseComp.invoice_prefix !== null && baseComp.invoice_prefix !== undefined ? baseComp.invoice_prefix : '',
      invoice_separator: baseComp.invoice_separator !== undefined && baseComp.invoice_separator !== null ? baseComp.invoice_separator : '/',
      invoice_year_format: baseComp.invoice_year_format || 'NONE',
      invoice_month_format: baseComp.invoice_month_format || 'NONE',
      invoice_date_format: baseComp.invoice_date_format || 'NONE',
      invoice_padding_digits: baseComp.invoice_padding_digits !== null && baseComp.invoice_padding_digits !== undefined ? parseInt(baseComp.invoice_padding_digits, 10) : 0,
      invoice_start_number: baseComp.invoice_start_number !== null && baseComp.invoice_start_number !== undefined ? parseInt(baseComp.invoice_start_number, 10) : 1,
      invoice_from_date: baseComp.invoice_from_date || null,
      invoice_suffix: baseComp.invoice_suffix || '',
      invoice_custom_template: baseComp.invoice_custom_template || '',
      is_default_fallback: true
    });
  }

  // Apply rootParentId rules first, then targetId rules
  const orderedRules = [
    ...ruleRows.filter(r => parseInt(r.company_id, 10) === rootParentId),
    ...(isChild ? ruleRows.filter(r => parseInt(r.company_id, 10) === targetId) : [])
  ];

  for (const r of orderedRules) {
    const pT = normalizePartyType(r.party_type);
    const bT = normalizeBillingType(r.billing_type);
    const sKey = makeSeriesKey(pT, bT);
    mergedMap.set(sKey, {
      ...r,
      party_type: pT,
      billing_type: bT,
      series_key: sKey,
      invoice_format_enabled: r.invoice_format_enabled !== false,
      invoice_prefix: r.invoice_prefix !== null && r.invoice_prefix !== undefined ? r.invoice_prefix : '',
      invoice_separator: r.invoice_separator !== undefined && r.invoice_separator !== null ? r.invoice_separator : '/',
      invoice_year_format: r.invoice_year_format || 'NONE',
      invoice_month_format: r.invoice_month_format || 'NONE',
      invoice_date_format: r.invoice_date_format || 'NONE',
      invoice_padding_digits: r.invoice_padding_digits !== null && r.invoice_padding_digits !== undefined ? parseInt(r.invoice_padding_digits, 10) : 0,
      invoice_start_number: r.invoice_start_number !== null && r.invoice_start_number !== undefined ? parseInt(r.invoice_start_number, 10) : 1,
      invoice_suffix: r.invoice_suffix || '',
      invoice_custom_template: r.invoice_custom_template || '',
      is_default_fallback: false
    });
  }

  return {
    rules: Array.from(mergedMap.values()),
    rulesMap: mergedMap,
    compName: (c?.name || p?.name || fInfo?.rootName || 'GEETHA ENTERPRISES'),
    familyInfo: fInfo
  };
}

// ── Resolve the single best matching series rule using 4-tier specificity ──
function resolveInvoiceSeriesRule(rulesList = [], partyType = 'all', billingType = 'all', isCustom = false, customType = null) {
  const pT = normalizePartyType(partyType);
  let bT = normalizeBillingType(billingType);
  if (isCustom && (!billingType || normalizeBillingType(billingType) === 'all')) {
    bT = customType ? normalizeBillingType(customType) : 'Custom Invoice';
  }

  const candidates = [];
  // Tier 1: Exact Party + Billing match
  if (pT !== 'all' && bT !== 'all') {
    candidates.push({ key: makeSeriesKey(pT, bT), scope: 'exact', scopeLabel: 'Exact Party + Billing Rule' });
  }
  // If custom invoice has a specific sub-type (e.g. 'rent'), also check 'Custom Invoice'
  if (isCustom && bT !== 'Custom Invoice') {
    if (pT !== 'all') {
      candidates.push({ key: makeSeriesKey(pT, 'Custom Invoice'), scope: 'exact_custom', scopeLabel: 'Party + Custom Invoice Rule' });
    }
  }
  // Tier 2: Party-specific rule (all billing types)
  if (pT !== 'all') {
    candidates.push({ key: makeSeriesKey(pT, 'all'), scope: 'party_default', scopeLabel: 'Party Type Series Rule' });
  }
  // Tier 3: Billing-specific rule (all parties)
  if (bT !== 'all') {
    candidates.push({ key: makeSeriesKey('all', bT), scope: 'billing_default', scopeLabel: 'Billing / Supply Type Series Rule' });
  }
  if (isCustom && bT !== 'Custom Invoice') {
    candidates.push({ key: makeSeriesKey('all', 'Custom Invoice'), scope: 'billing_default', scopeLabel: 'Custom Invoice Series Rule' });
  }
  // Tier 4: Company Default fallback
  candidates.push({ key: 'all::all', scope: 'company_default', scopeLabel: 'Company Default Series' });

  for (const cand of candidates) {
    const found = rulesList.find(r => r.series_key === cand.key);
    if (found) {
      return {
        ...found,
        match_scope: cand.scope,
        match_scope_label: cand.scopeLabel
      };
    }
  }
  return null;
}

// ── Determine if an invoice/sale record belongs to the target series rule counter ──
function doesInvoiceRowMatchRule(row, matchedRule, allFamilyRules) {
  const targetSeriesKey = matchedRule.series_key || 'all::all';

  // Explicit stamped series_key always wins cleanly
  if (row.series_key && String(row.series_key).trim() !== '') {
    return String(row.series_key).trim() === targetSeriesKey;
  }

  // Legacy row (series_key is NULL): infer party/billing type and format compatibility
  const rawCustName = String(row.customer_name || '').trim().toLowerCase();
  const rowParty = normalizePartyType(
    row.eff_party_type || row.party_type || (rawCustName === 'counter customer' ? 'counter' : 'customer')
  );
  const rowBilling = normalizeBillingType(row.eff_billing_type || row.billing_type || row.supply_type || 'Direct Sale');
  const legacyResolved = resolveInvoiceSeriesRule(allFamilyRules, rowParty, rowBilling, Boolean(row.is_custom), row.custom_type);

  if (!legacyResolved || legacyResolved.series_key !== targetSeriesKey) {
    return false;
  }

  // Format/Prefix compatibility check for legacy rows so a brand-new specific series (e.g. CNT/)
  // does not inherit a numeric counter from an older un-prefixed or differently prefixed invoice (e.g. legacy plain number)
  const invStr = String(row.invoice_number || '').trim();
  const rulePrefix = (matchedRule.invoice_prefix !== undefined && matchedRule.invoice_prefix !== null)
    ? String(matchedRule.invoice_prefix).trim()
    : '';

  if (targetSeriesKey !== 'all::all') {
    if (rulePrefix) {
      return invStr.toUpperCase().startsWith(rulePrefix.toUpperCase());
    }
    // Specific rule has empty prefix: if legacy invoice had a different alpha prefix (and rule expects none), skip it
    if ((matchedRule.invoice_year_format || 'NONE') === 'NONE' && (matchedRule.invoice_month_format || 'NONE') === 'NONE') {
      return /^[0-9]+$/.test(invStr);
    }
  } else {
    // Even for company_default ('all::all'), avoid mixing other specific series' alpha prefixes into numeric counter
    if (!rulePrefix && (matchedRule.invoice_year_format || 'NONE') === 'NONE' && /^[A-Z]/i.test(invStr)) {
      return false;
    }
    if (rulePrefix && /^[A-Z]/i.test(invStr) && !invStr.toUpperCase().startsWith(rulePrefix.toUpperCase())) {
      return false;
    }
  }

  return true;
}

// ── Invoices Sequence (Per-Party, Per-Billing-Type, Continuous & ITR/GST Compliant) ──
async function getNextFamilyInvoiceNumber(sql, compId, dateVal, options = {}) {
  const targetId = parseInt(compId, 10) || 1;
  const familyInfo = await getCompanyFamilyInfo(sql, targetId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [targetId];
  const comp4Letter = familyInfo ? familyInfo.comp4Letter : 'GEET';
  const ddmmyy = formatDdmmyy(dateVal);

  const partyType = options?.partyType || options?.party_type || 'all';
  const billingType = options?.billingType || options?.billing_type || options?.supply_type || 'all';
  const isCustom = Boolean(options?.isCustom || options?.is_custom);
  const customType = options?.customType || options?.custom_type || null;

  let loaded = { rules: [], compName: familyInfo?.rootName || 'GEETHA ENTERPRISES' };
  try {
    loaded = await loadCompanyInvoiceRules(sql, targetId, familyInfo);
  } catch (err) {
    console.warn("loadCompanyInvoiceRules error:", err.message);
  }

  const allRules = loaded.rules || [];
  const targetCompName = loaded.compName || familyInfo?.rootName || 'GEETHA ENTERPRISES';

  let compSettings = null;
  if (options?.forcedSeriesKey) {
    compSettings = allRules.find(r => r.series_key === options.forcedSeriesKey) || null;
  }
  if (!compSettings && allRules.length > 0) {
    compSettings = resolveInvoiceSeriesRule(allRules, partyType, billingType, isCustom, customType);
  }

  const isExplicitCustomSeriesRule = Boolean(
    isCustom && compSettings && compSettings.series_key && compSettings.series_key !== 'all::all'
  );

  // If custom formatting is active
  if (compSettings && compSettings.invoice_format_enabled !== false) {
    const fromDateStr = compSettings.invoice_from_date
      ? new Date(compSettings.invoice_from_date).toISOString().split('T')[0]
      : null;
    const startNum = parseInt(compSettings.invoice_start_number, 10) || 1;

    let targetDateStr = null;
    if (dateVal) {
      if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateVal)) {
        targetDateStr = dateVal.split('T')[0];
      } else {
        const dObj = new Date(dateVal);
        if (!isNaN(dObj.getTime())) targetDateStr = dObj.toISOString().split('T')[0];
      }
    }
    if (!targetDateStr) targetDateStr = new Date().toISOString().split('T')[0];

    // Check if the invoice date qualifies for this series
    if (!fromDateStr || targetDateStr >= fromDateStr) {
      let maxSeq = 0;

      // Extract existing sequence numbers from invoices belonging to THIS series on/after fromDate
      let existingInvs = [];
      try {
        existingInvs = fromDateStr
          ? await sql`
              SELECT i.id, i.invoice_number, i.invoice_date, i.created_at, i.series_key,
                     COALESCE(i.party_type, s.party_type) as eff_party_type,
                     COALESCE(i.billing_type, s.supply_type) as eff_billing_type,
                     s.customer_name, s.is_custom, s.custom_type
              FROM invoices i
              LEFT JOIN sales s ON i.sale_id = s.id
              WHERE i.company_id = ANY(${familyCompIds})
                AND (i.invoice_date >= ${fromDateStr} OR i.created_at >= ${fromDateStr})
                AND i.invoice_number IS NOT NULL AND i.invoice_number != ''
              ORDER BY i.id DESC LIMIT 2000
            `
          : await sql`
              SELECT i.id, i.invoice_number, i.invoice_date, i.created_at, i.series_key,
                     COALESCE(i.party_type, s.party_type) as eff_party_type,
                     COALESCE(i.billing_type, s.supply_type) as eff_billing_type,
                     s.customer_name, s.is_custom, s.custom_type
              FROM invoices i
              LEFT JOIN sales s ON i.sale_id = s.id
              WHERE i.company_id = ANY(${familyCompIds})
                AND i.invoice_number IS NOT NULL AND i.invoice_number != ''
              ORDER BY i.id DESC LIMIT 2000
            `;
      } catch (err) {
        console.warn("Sequence query warning (invoices):", err.message);
      }

      const seenInvNumbers = new Set();
      for (const row of existingInvs) {
        if (!row.invoice_number) continue;
        seenInvNumbers.add(String(row.invoice_number).trim());
        if (!doesInvoiceRowMatchRule(row, compSettings, allRules)) continue;
        const num = extractSeqFromInvoiceNumber(row.invoice_number, compSettings);
        if (num !== null && num > maxSeq) maxSeq = num;
      }

      // Also check sales table for any orphaned counter invoices not yet mirrored in invoices
      let existingSales = [];
      try {
        existingSales = fromDateStr
          ? await sql`
              SELECT id, invoice_number, invoice_date, sale_date, party_type, supply_type as billing_type,
                     customer_name, is_custom, custom_type
              FROM sales
              WHERE company_id = ANY(${familyCompIds})
                AND (invoice_date >= ${fromDateStr} OR sale_date >= ${fromDateStr})
                AND invoice_number IS NOT NULL AND invoice_number != ''
              ORDER BY id DESC LIMIT 1000
            `
          : await sql`
              SELECT id, invoice_number, invoice_date, sale_date, party_type, supply_type as billing_type,
                     customer_name, is_custom, custom_type
              FROM sales
              WHERE company_id = ANY(${familyCompIds})
                AND invoice_number IS NOT NULL AND invoice_number != ''
              ORDER BY id DESC LIMIT 1000
            `;
      } catch (err) {
        console.warn("Sequence query warning (sales):", err.message);
      }

      for (const row of existingSales) {
        if (!row.invoice_number) continue;
        const invTrim = String(row.invoice_number).trim();
        if (seenInvNumbers.has(invTrim)) continue; // Already checked via invoices table
        if (!doesInvoiceRowMatchRule(row, compSettings, allRules)) continue;
        const num = extractSeqFromInvoiceNumber(invTrim, compSettings);
        if (num !== null && num > maxSeq) maxSeq = num;
      }

      let nextSeq = (maxSeq >= startNum) ? (maxSeq + 1) : startNum;
      let invNo = formatInvoiceNumber(compSettings, nextSeq, targetDateStr, targetCompName);

      // Collision avoidance safety loop across all invoices in this company family
      try {
        let collision = await sql`
          SELECT id FROM invoices 
          WHERE company_id = ANY(${familyCompIds}) AND invoice_number = ${invNo}
          LIMIT 1
        `;
        let attempts = 0;
        while (collision.length > 0 && attempts < 200) {
          nextSeq++;
          invNo = formatInvoiceNumber(compSettings, nextSeq, targetDateStr, targetCompName);
          collision = await sql`
            SELECT id FROM invoices 
            WHERE company_id = ANY(${familyCompIds}) AND invoice_number = ${invNo}
            LIMIT 1
          `;
          attempts++;
        }
      } catch (_) {}

      return {
        invNo,
        nextSeq,
        familyInfo,
        settings: compSettings,
        matchedRule: compSettings,
        seriesKey: compSettings.series_key || 'all::all',
        isExplicitCustomSeriesRule
      };
    }
  }

  // Fallback to legacy format if custom settings are disabled or date is before from_date
  const lastInvs = await sql`
    SELECT invoice_number FROM invoices 
    WHERE company_id = ANY(${familyCompIds}) 
      AND invoice_number IS NOT NULL AND invoice_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastInvs) {
    if (row.invoice_number) {
      const match = row.invoice_number.match(/-(\d+)$/) || row.invoice_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const lastSales = await sql`
    SELECT invoice_number FROM sales
    WHERE company_id = ANY(${familyCompIds})
      AND invoice_number IS NOT NULL AND invoice_number != ''
    ORDER BY id DESC LIMIT 500
  `;
  for (const row of lastSales) {
    if (row.invoice_number) {
      const match = row.invoice_number.match(/-(\d+)$/) || row.invoice_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  const invNo = `${comp4Letter}${ddmmyy}-${String(nextSeq).padStart(3, '0')}`;
  return {
    invNo,
    nextSeq,
    familyInfo,
    settings: compSettings,
    matchedRule: compSettings,
    seriesKey: compSettings?.series_key || 'all::all',
    isExplicitCustomSeriesRule: false
  };
}

// ── Resequence Invoices (Per-Series, Respecting Manual Edits & Effective Dates) ──
async function resequenceInvoices(sql, compId = null, fromDateOverride = null, seriesKeyFilter = null) {
  try {
    await ensureInvoiceSeriesSchema(sql);

    try {
      await sql`
        UPDATE sales s
        SET invoice_number = i.invoice_number,
            invoice_date = COALESCE(s.invoice_date, i.invoice_date)
        FROM invoices i
        WHERE i.sale_id = s.id
          AND (s.invoice_number IS NULL OR s.invoice_number = '' OR s.invoice_number != i.invoice_number)
      `;
    } catch (syncErr) {
      console.warn("Initial sales-invoice sync error:", syncErr.message);
    }

    let targetFamilies = [];

    if (compId && compId !== "all" && !isNaN(parseInt(compId, 10))) {
      const familyInfo = await getCompanyFamilyInfo(sql, parseInt(compId, 10));
      if (familyInfo) targetFamilies.push(familyInfo);
    } else {
      const allComps = await sql`SELECT id, name, parent_company_id, gstin, pan FROM companies ORDER BY id ASC`;
      const processedCompIds = new Set();

      for (const comp of allComps) {
        const cId = parseInt(comp.id, 10);
        if (processedCompIds.has(cId)) continue;
        const familyInfo = await getCompanyFamilyInfo(sql, cId);
        if (familyInfo) {
          targetFamilies.push(familyInfo);
          familyInfo.familyCompIds.forEach(id => processedCompIds.add(id));
        }
      }
    }

    let totalUpdated = 0;
    let firstGeneratedNo = null;
    let lastGeneratedNo = null;

    for (const family of targetFamilies) {
      if (!family.familyCompIds || family.familyCompIds.length === 0) continue;

      const loaded = await loadCompanyInvoiceRules(sql, family.rootParentId, family);
      const allRules = loaded.rules || [];
      if (allRules.length === 0) continue;

      // Fetch all candidate invoices for this family (skip manually overridden Superadmin numbers)
      const allInvs = await sql`
        SELECT i.id, i.company_id, i.sale_id, i.invoice_date, i.created_at, i.invoice_number,
               i.series_key, i.party_type, i.billing_type, COALESCE(i.is_manual_number, false) as is_manual_number,
               s.party_type as sale_party_type, s.supply_type as sale_supply_type,
               s.customer_name, s.is_custom, s.custom_type
        FROM invoices i
        LEFT JOIN sales s ON i.sale_id = s.id
        WHERE i.company_id = ANY(${family.familyCompIds})
          AND COALESCE(i.is_manual_number, false) = false
        ORDER BY COALESCE(i.invoice_date, i.created_at) ASC, i.id ASC
      `;

      if (allInvs.length === 0) continue;

      // Partition invoices into buckets keyed by their effective series rule
      const buckets = new Map();
      for (const inv of allInvs) {
        const rawCustName = String(inv.customer_name || '').trim().toLowerCase();
        const effParty = normalizePartyType(inv.party_type || inv.sale_party_type || (rawCustName === 'counter customer' ? 'counter' : 'customer'));
        const effBilling = normalizeBillingType(inv.billing_type || inv.sale_supply_type || 'Direct Sale');
        const isCustom = Boolean(inv.is_custom);

        let targetRule = null;
        if (inv.series_key && allRules.some(r => r.series_key === inv.series_key)) {
          targetRule = allRules.find(r => r.series_key === inv.series_key);
        } else {
          targetRule = resolveInvoiceSeriesRule(allRules, effParty, effBilling, isCustom, inv.custom_type);
        }

        // Skip custom invoices unless a dedicated Custom Invoice rule matches them (or custom rule specifically filtered)
        if (isCustom && (!targetRule || targetRule.series_key === 'all::all') && (!seriesKeyFilter || !seriesKeyFilter.includes('Custom Invoice'))) {
          continue;
        }

        if (!targetRule) continue;
        if (seriesKeyFilter && targetRule.series_key !== seriesKeyFilter) continue;

        const ruleFromDate = fromDateOverride || (targetRule.invoice_from_date ? new Date(targetRule.invoice_from_date).toISOString().split('T')[0] : null);
        if (ruleFromDate) {
          const invDateVal = inv.invoice_date || inv.created_at;
          const invDateStr = invDateVal ? new Date(invDateVal).toISOString().split('T')[0] : null;
          if (!invDateStr || invDateStr < ruleFromDate) continue;
        }

        if (!buckets.has(targetRule.series_key)) {
          buckets.set(targetRule.series_key, { rule: targetRule, invoices: [] });
        }
        buckets.get(targetRule.series_key).invoices.push({ ...inv, _effParty: effParty, _effBilling: effBilling });
      }

      // Process each series bucket independently!
      for (const { rule, invoices } of buckets.values()) {
        if (!invoices || invoices.length === 0) continue;

        // Phase 1: Temporary numbers to prevent intra-series UNIQUE collisions
        for (const inv of invoices) {
          await sql`
            UPDATE invoices
            SET invoice_number = ${`TEMP-${inv.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`}
            WHERE id = ${inv.id}
          `;
        }

        // Phase 2: Assign continuous sequential numbers from this rule's start_number
        const startNum = parseInt(rule.invoice_start_number, 10) || 1;
        let seq = startNum;

        for (const inv of invoices) {
          const invDate = inv.invoice_date || inv.created_at;
          let formattedNo;
          if (rule.invoice_format_enabled !== false) {
            formattedNo = formatInvoiceNumber(rule, seq, invDate, family.rootName);
          } else {
            const ddmmyy = formatDdmmyy(invDate);
            formattedNo = `${family.comp4Letter}${ddmmyy}-${String(seq).padStart(3, '0')}`;
          }

          // Guard against collision with manual numbers or other series
          let attempts = 0;
          while (attempts < 100) {
            const dup = await sql`
              SELECT id FROM invoices WHERE company_id = ${inv.company_id} AND invoice_number = ${formattedNo} AND id != ${inv.id} LIMIT 1
            `;
            if (dup.length === 0) break;
            seq++;
            formattedNo = formatInvoiceNumber(rule, seq, invDate, family.rootName);
            attempts++;
          }

          await sql`
            UPDATE invoices
            SET invoice_number = ${formattedNo},
                series_key = ${rule.series_key},
                party_type = COALESCE(party_type, ${inv._effParty}),
                billing_type = COALESCE(billing_type, ${inv._effBilling})
            WHERE id = ${inv.id}
          `;
          if (inv.sale_id) {
            await sql`UPDATE sales SET invoice_number = ${formattedNo} WHERE id = ${inv.sale_id}`;
          }

          if (!firstGeneratedNo) firstGeneratedNo = formattedNo;
          lastGeneratedNo = formattedNo;
          seq++;
          totalUpdated++;
        }
      }
    }

    return {
      success: true,
      updated_count: totalUpdated,
      first_invoice_no: firstGeneratedNo,
      last_invoice_no: lastGeneratedNo,
      message: `Successfully resequenced ${totalUpdated} invoices from #${fromDateOverride || 'effective date'}`
    };
  } catch (err) {
    console.error("resequenceInvoices error:", err.message);
    return { success: false, error: err.message };
  }
}

// ── Delivery Challan Sequence ──
async function getNextFamilyDcNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastDc = await sql`
    SELECT challan_number FROM sales 
    WHERE company_id = ANY(${familyCompIds}) 
      AND challan_number IS NOT NULL AND challan_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastDc) {
    if (row.challan_number) {
      const match = row.challan_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return nextSeq.toString();
}

// ── Sale Payment Receipt Sequence ──
async function getNextFamilyReceiptNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastRcpts = await sql`
    SELECT receipt_number FROM sale_payments 
    WHERE company_id = ANY(${familyCompIds}) 
      AND receipt_number IS NOT NULL AND receipt_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastRcpts) {
    if (row.receipt_number) {
      const match = row.receipt_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `RCP-${String(nextSeq).padStart(3, '0')}`;
}

async function resequenceReceipts(sql, compId = null) {
  try {
    let targetFamilies = [];
    if (compId && compId !== "all" && !isNaN(parseInt(compId))) {
      const familyInfo = await getCompanyFamilyInfo(sql, parseInt(compId));
      if (familyInfo) targetFamilies.push(familyInfo);
    } else {
      const allComps = await sql`SELECT id, name, parent_company_id, gstin, pan FROM companies ORDER BY id ASC`;
      const processedCompIds = new Set();
      for (const comp of allComps) {
        const cId = parseInt(comp.id);
        if (processedCompIds.has(cId)) continue;
        const familyInfo = await getCompanyFamilyInfo(sql, cId);
        if (familyInfo) {
          targetFamilies.push(familyInfo);
          familyInfo.familyCompIds.forEach(id => processedCompIds.add(id));
        }
      }
    }

    for (const family of targetFamilies) {
      if (!family.familyCompIds || family.familyCompIds.length === 0) continue;
      const receipts = await sql`
        SELECT id FROM sale_payments 
        WHERE company_id = ANY(${family.familyCompIds})
        ORDER BY payment_date ASC, id ASC
      `;
      let seq = 1;
      for (const r of receipts) {
        const formattedNo = `RCP-${String(seq).padStart(3, '0')}`;
        await sql`UPDATE sale_payments SET receipt_number = ${formattedNo} WHERE id = ${r.id}`;
        seq++;
      }
    }
  } catch (err) {
    console.error("resequenceReceipts error:", err.message);
  }
}

// ── Service Jobs & Service Payments Sequence ──
async function getNextFamilyServiceJobNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastJobs = await sql`
    SELECT job_number FROM service_jobs 
    WHERE company_id = ANY(${familyCompIds}) 
      AND job_number IS NOT NULL AND job_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastJobs) {
    if (row.job_number) {
      const match = row.job_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `JOB-${String(nextSeq).padStart(3, '0')}`;
}

async function getNextFamilyServiceReceiptNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastRcpts = await sql`
    SELECT receipt_number FROM service_payments 
    WHERE company_id = ANY(${familyCompIds}) 
      AND receipt_number IS NOT NULL AND receipt_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastRcpts) {
    if (row.receipt_number) {
      const match = row.receipt_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `RCP-SVC-${String(nextSeq).padStart(3, '0')}`;
}

// ── Expenses Sequence ──
async function getNextFamilyExpenseNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastExps = await sql`
    SELECT receipt_number FROM expenses 
    WHERE company_id = ANY(${familyCompIds}) 
      AND receipt_number IS NOT NULL AND receipt_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastExps) {
    if (row.receipt_number) {
      const match = row.receipt_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `EXP-${String(nextSeq).padStart(3, '0')}`;
}

// ── HR / Employees Code Sequence ──
async function getNextFamilyEmployeeCode(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];
  const prefix = familyInfo ? `${familyInfo.comp4Letter}-EMP-` : 'GEET-EMP-';

  const emps = await sql`
    SELECT employee_code FROM employees
    WHERE company_id = ANY(${familyCompIds}) 
      AND employee_code IS NOT NULL AND employee_code != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of emps) {
    if (row.employee_code) {
      const match = row.employee_code.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

// ── HR / Advances & Repayments Sequence ──
async function getNextFamilyAdvanceNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastAdvs = await sql`
    SELECT receipt_number FROM employee_advances
    WHERE company_id = ANY(${familyCompIds})
      AND receipt_number IS NOT NULL AND receipt_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastAdvs) {
    if (row.receipt_number) {
      const match = row.receipt_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `ADV-${String(nextSeq).padStart(3, '0')}`;
}

async function getNextFamilyAdvanceReceiptNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastRcpts = await sql`
    SELECT receipt_number FROM employee_advance_receipts
    WHERE receipt_number LIKE 'RCP-ADV-%'
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastRcpts) {
    if (row.receipt_number) {
      const match = row.receipt_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `RCP-ADV-${String(nextSeq).padStart(3, '0')}`;
}

// ── Purchase Order Sequence ──
async function getNextFamilyPoNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastPos = await sql`
    SELECT po_number FROM purchase_orders
    WHERE company_id = ANY(${familyCompIds})
      AND po_number IS NOT NULL AND po_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastPos) {
    if (row.po_number) {
      const match = row.po_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `PO-${String(nextSeq).padStart(3, '0')}`;
}

// ── Custom Invoice Sequence ──
async function getNextFamilyCustomInvoiceNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastCustom = await sql`
    SELECT invoice_number FROM sales 
    WHERE company_id = ANY(${familyCompIds}) AND is_custom = TRUE 
      AND invoice_number IS NOT NULL AND invoice_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastCustom) {
    if (row.invoice_number) {
      const match = row.invoice_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  const now = new Date();
  const month = now.getMonth() + 1;
  const fullYear = now.getFullYear();
  const startYear = month >= 4 ? fullYear : fullYear - 1;
  const yy = String(startYear).slice(-2);
  const nextYY = String(startYear + 1).slice(-2);
  return `${yy}-${nextYY}/${String(nextSeq).padStart(2, '0')}`;
}

// ── Sales Return / Credit Note Sequence ──
async function getNextFamilyReturnNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastReturns = await sql`
    SELECT return_number FROM sales_returns 
    WHERE company_id = ANY(${familyCompIds}) 
      AND return_number IS NOT NULL AND return_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastReturns) {
    if (row.return_number) {
      const match = row.return_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `RET-${String(nextSeq).padStart(4, '0')}`;
}

// ── Warranty Replacement Voucher Sequence ──
async function getNextFamilyWarrantyReplacementNumber(sql, compId) {
  const familyInfo = await getCompanyFamilyInfo(sql, compId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [parseInt(compId)];

  const lastRows = await sql`
    SELECT replacement_number FROM warranty_replacements
    WHERE company_id = ANY(${familyCompIds})
      AND replacement_number IS NOT NULL AND replacement_number != ''
    ORDER BY id DESC LIMIT 500
  `;

  let maxSeq = 0;
  for (const row of lastRows) {
    if (row.replacement_number) {
      const match = row.replacement_number.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  return `WRP-${String(nextSeq).padStart(4, '0')}`;
}

module.exports = {
  ensureInvoiceSeriesSchema,
  ensureInvoiceCancelColumns,
  normalizePartyType,
  normalizeBillingType,
  makeSeriesKey,
  formatDdmmyy,
  getIndianFinancialYear,
  formatInvoiceNumber,
  extractSeqFromInvoiceNumber,
  loadCompanyInvoiceRules,
  resolveInvoiceSeriesRule,
  doesInvoiceRowMatchRule,
  getCompanyBrandKey,
  getCompanyFamilyInfo,
  getNextFamilyInvoiceNumber,
  resequenceInvoices,
  getNextFamilyDcNumber,
  getNextFamilyReceiptNumber,
  resequenceReceipts,
  getNextFamilyServiceJobNumber,
  getNextFamilyServiceReceiptNumber,
  getNextFamilyExpenseNumber,
  getNextFamilyEmployeeCode,
  getNextFamilyAdvanceNumber,
  getNextFamilyAdvanceReceiptNumber,
  getNextFamilyPoNumber,
  getNextFamilyCustomInvoiceNumber,
  getNextFamilyReturnNumber,
  getNextFamilyWarrantyReplacementNumber
};

