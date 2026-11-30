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

  if (!prefix && compName) {
    const upper = compName.toUpperCase();
    if (upper.includes('GEETHA')) prefix = 'GE';
    else if (upper.includes('MANASWINI')) prefix = 'ME';
    else {
      const clean = upper.replace(/[^A-Z0-9]/g, '');
      prefix = clean.slice(0, 4) || 'INV';
    }
  } else if (!prefix) {
    prefix = 'INV';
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
    : '/';

  const yearFmt = settings.invoice_year_format || 'FY_SHORT';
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

// ── Invoices Sequence (Continuous, Custom-Formatted & ITR/GST Compliant) ──
async function getNextFamilyInvoiceNumber(sql, compId, dateVal) {
  const targetId = parseInt(compId) || 1;
  const familyInfo = await getCompanyFamilyInfo(sql, targetId);
  const familyCompIds = (familyInfo && familyInfo.familyCompIds && familyInfo.familyCompIds.length > 0)
    ? familyInfo.familyCompIds
    : [targetId];
  const comp4Letter = familyInfo ? familyInfo.comp4Letter : 'GEET';
  const ddmmyy = formatDdmmyy(dateVal);

  // Fetch company invoice format configuration (with parent-branch fallback inheritance)
  let compSettings = null;
  let targetCompName = familyInfo.rootName || 'GEETHA ENTERPRISES';
  try {
    const [cRows, pRows] = await Promise.all([
      sql`
        SELECT id, name, gstin, invoice_format_enabled, invoice_prefix, invoice_year_format,
               invoice_month_format, invoice_date_format, invoice_separator,
               invoice_padding_digits, invoice_start_number, invoice_from_date,
               invoice_suffix, invoice_custom_template
        FROM companies
        WHERE id = ${targetId}
      `,
      (familyInfo && familyInfo.rootParentId && familyInfo.rootParentId !== targetId)
        ? sql`
            SELECT id, name, gstin, invoice_format_enabled, invoice_prefix, invoice_year_format,
                   invoice_month_format, invoice_date_format, invoice_separator,
                   invoice_padding_digits, invoice_start_number, invoice_from_date,
                   invoice_suffix, invoice_custom_template
            FROM companies
            WHERE id = ${familyInfo.rootParentId}
          `
        : Promise.resolve([])
    ]);

    const p = (pRows && pRows.length > 0) ? pRows[0] : null;
    const c = (cRows && cRows.length > 0) ? cRows[0] : null;

    if (p || c) {
      compSettings = { ...(p || {}), ...(c || {}) };
      targetCompName = compSettings.name || targetCompName;

      // Enforce parent's critical GST sequence formatting if child is defaulted or unconfigured
      if (p) {
        if (!compSettings.invoice_prefix || compSettings.invoice_prefix === 'INV') {
          compSettings.invoice_prefix = p.invoice_prefix || 'GE';
        }
        if (!compSettings.invoice_year_format || compSettings.invoice_year_format === 'NONE') {
          compSettings.invoice_year_format = (p.invoice_year_format && p.invoice_year_format !== 'NONE') ? p.invoice_year_format : 'FY_SHORT';
        }
        if (!compSettings.invoice_separator) {
          compSettings.invoice_separator = p.invoice_separator || '/';
        }
        if (!compSettings.invoice_padding_digits) {
          compSettings.invoice_padding_digits = p.invoice_padding_digits || 4;
        }
        if (p.invoice_start_number) {
          compSettings.invoice_start_number = p.invoice_start_number;
        }
        if (p.invoice_from_date) {
          compSettings.invoice_from_date = p.invoice_from_date;
        }
      }
    }

    if (compSettings) {
      // Safety: Never omit financial year if name indicates Geetha/Manaswini group
      if (!compSettings.invoice_year_format || compSettings.invoice_year_format === 'NONE') {
        compSettings.invoice_year_format = 'FY_SHORT';
      }
      if (!compSettings.invoice_prefix) {
        compSettings.invoice_prefix = targetCompName.toUpperCase().includes('MANASWINI') ? 'ME' : 'GE';
      }
    }
  } catch (schemaErr) {
    console.warn("Notice: companies table invoice columns being initialized:", schemaErr.message);
  }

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

      // Extract existing sequence numbers from invoices on/after fromDate
      let existingInvs = [];
      try {
        existingInvs = fromDateStr
          ? await sql`
              SELECT invoice_number, invoice_date FROM invoices
              WHERE company_id = ANY(${familyCompIds})
                AND (invoice_date >= ${fromDateStr} OR created_at >= ${fromDateStr})
                AND invoice_number IS NOT NULL AND invoice_number != ''
              ORDER BY id DESC LIMIT 1000
            `
          : await sql`
              SELECT invoice_number, invoice_date FROM invoices
              WHERE company_id = ANY(${familyCompIds})
                AND invoice_number IS NOT NULL AND invoice_number != ''
              ORDER BY id DESC LIMIT 1000
            `;
      } catch (err) {
        console.warn("Sequence query warning (invoices):", err.message);
      }

      const suffixToStrip = compSettings.invoice_suffix ? compSettings.invoice_suffix.trim() : '';

      for (const row of existingInvs) {
        if (row.invoice_number) {
          let invStr = String(row.invoice_number).trim();
          if (suffixToStrip && invStr.endsWith(suffixToStrip)) {
            invStr = invStr.slice(0, -suffixToStrip.length).trim();
          }
          const match = invStr.match(/(\d+)(?:[^\d]*)$/);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxSeq) maxSeq = num;
          }
        }
      }

      // Also check sales table for counter invoices
      let existingSales = [];
      try {
        existingSales = fromDateStr
          ? await sql`
              SELECT invoice_number, invoice_date FROM sales
              WHERE company_id = ANY(${familyCompIds})
                AND (invoice_date >= ${fromDateStr} OR sale_date >= ${fromDateStr})
                AND invoice_number IS NOT NULL AND invoice_number != ''
              ORDER BY id DESC LIMIT 1000
            `
          : await sql`
              SELECT invoice_number, invoice_date FROM sales
              WHERE company_id = ANY(${familyCompIds})
                AND invoice_number IS NOT NULL AND invoice_number != ''
              ORDER BY id DESC LIMIT 1000
            `;
      } catch (err) {
        console.warn("Sequence query warning (sales):", err.message);
      }

      for (const row of existingSales) {
        if (row.invoice_number) {
          let invStr = String(row.invoice_number).trim();
          if (suffixToStrip && invStr.endsWith(suffixToStrip)) {
            invStr = invStr.slice(0, -suffixToStrip.length).trim();
          }
          const match = invStr.match(/(\d+)(?:[^\d]*)$/);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxSeq) maxSeq = num;
          }
        }
      }

      let nextSeq = (maxSeq >= startNum) ? (maxSeq + 1) : startNum;
      let invNo = formatInvoiceNumber(compSettings, nextSeq, targetDateStr, targetCompName);

      // Collision avoidance safety loop
      try {
        let collision = await sql`
          SELECT id FROM invoices 
          WHERE company_id = ANY(${familyCompIds}) AND invoice_number = ${invNo}
          LIMIT 1
        `;
        let attempts = 0;
        while (collision.length > 0 && attempts < 100) {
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

      return { invNo, nextSeq, familyInfo, settings: compSettings };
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
  return { invNo, nextSeq, familyInfo };
}

// ── Resequence Invoices (with Configured Format & Start Number) ──
async function resequenceInvoices(sql, compId = null, fromDateOverride = null) {
  try {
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

    if (compId && compId !== "all" && !isNaN(parseInt(compId))) {
      const familyInfo = await getCompanyFamilyInfo(sql, parseInt(compId));
      if (familyInfo) {
        targetFamilies.push(familyInfo);
      }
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

    let totalUpdated = 0;
    let firstGeneratedNo = null;
    let lastGeneratedNo = null;

    for (const family of targetFamilies) {
      if (!family.familyCompIds || family.familyCompIds.length === 0) continue;

      // Fetch company invoice settings
      let compSettings = null;
      try {
        const cRows = await sql`
          SELECT id, name, gstin, invoice_format_enabled, invoice_prefix, invoice_year_format,
                 invoice_month_format, invoice_date_format, invoice_separator,
                 invoice_padding_digits, invoice_start_number, invoice_from_date,
                 invoice_suffix, invoice_custom_template
          FROM companies
          WHERE id = ${family.rootParentId}
        `;
        if (cRows.length > 0) compSettings = cRows[0];
      } catch (_) {}

      const effectiveFromDate = fromDateOverride || (compSettings?.invoice_from_date ? new Date(compSettings.invoice_from_date).toISOString().split('T')[0] : null);

      if (compSettings) {
        if (!compSettings.invoice_year_format || compSettings.invoice_year_format === 'NONE') {
          compSettings.invoice_year_format = 'FY_SHORT';
        }
        if (!compSettings.invoice_prefix) {
          compSettings.invoice_prefix = (family.rootName || '').toUpperCase().includes('MANASWINI') ? 'ME' : 'GE';
        }
      }

      const invoices = effectiveFromDate
        ? await sql`
            SELECT i.id, i.company_id, i.sale_id, i.invoice_date, i.created_at, i.invoice_number,
                   s.is_custom
            FROM invoices i
            LEFT JOIN sales s ON i.sale_id = s.id
            WHERE i.company_id = ANY(${family.familyCompIds})
              AND (s.is_custom IS NOT TRUE OR s.is_custom = false)
              AND (i.invoice_date >= ${effectiveFromDate} OR i.created_at >= ${effectiveFromDate})
            ORDER BY COALESCE(i.invoice_date, i.created_at) ASC, i.id ASC
          `
        : await sql`
            SELECT i.id, i.company_id, i.sale_id, i.invoice_date, i.created_at, i.invoice_number,
                   s.is_custom
            FROM invoices i
            LEFT JOIN sales s ON i.sale_id = s.id
            WHERE i.company_id = ANY(${family.familyCompIds})
              AND (s.is_custom IS NOT TRUE OR s.is_custom = false)
            ORDER BY COALESCE(i.invoice_date, i.created_at) ASC, i.id ASC
          `;

      if (invoices.length === 0) continue;

      // Phase 1: Set temporary numbers to avoid UNIQUE constraint collisions
      for (const inv of invoices) {
        await sql`UPDATE invoices SET invoice_number = ${`TEMP-${inv.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`} WHERE id = ${inv.id}`;
      }

      // Phase 2: Set continuous sequential numbers using the configured format
      const startNum = parseInt(compSettings?.invoice_start_number, 10) || 1;
      let seq = startNum;

      for (const inv of invoices) {
        const invDate = inv.invoice_date || inv.created_at;
        let formattedNo;

        if (compSettings && compSettings.invoice_format_enabled !== false) {
          formattedNo = formatInvoiceNumber(compSettings, seq, invDate, family.rootName);
        } else {
          const ddmmyy = formatDdmmyy(invDate);
          formattedNo = `${family.comp4Letter}${ddmmyy}-${String(seq).padStart(3, '0')}`;
        }

        await sql`UPDATE invoices SET invoice_number = ${formattedNo} WHERE id = ${inv.id}`;
        if (inv.sale_id) {
          await sql`UPDATE sales SET invoice_number = ${formattedNo} WHERE id = ${inv.sale_id}`;
        }

        if (!firstGeneratedNo) firstGeneratedNo = formattedNo;
        lastGeneratedNo = formattedNo;
        seq++;
        totalUpdated++;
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

module.exports = {
  formatDdmmyy,
  getIndianFinancialYear,
  formatInvoiceNumber,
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
  getNextFamilyReturnNumber
};

