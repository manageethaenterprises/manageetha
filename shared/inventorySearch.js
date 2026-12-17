const { escapeIlikePattern, normalizeSearchQuery } = require("./pagination");
const { stripNullBytes } = require("./sqlSafety");

const STANDARD_SKU_PG_MATCH_RE = "^(?:DEL-[0-9]+-)*SKU[-_[:space:]]*0*[0-9]+$";
const STANDARD_SKU_PG_EXTRACT_RE = "^(?:DEL-[0-9]+-)*SKU[-_[:space:]]*0*([0-9]+)$";
const STANDARD_SKU_JS_RE = /^(?:DEL-\d+-)*SKU[-_\s#:]*0*(\d+)$/i;

/**
 * Parses inventory / product search queries into normalized SKU numbers,
 * exact patterns, token arrays, and word-boundary regexes.
 * Supports: "sku-001", "sku001", "sku1", "sku-1", "001", "1", product names,
 * multi-word phrases, brands, models, HSN codes, and serial numbers.
 */
function parseProductSearchTerms(reqOrStr) {
  const trimmed = (typeof reqOrStr === "string")
    ? stripNullBytes(reqOrStr).trim().slice(0, 120)
    : (reqOrStr && typeof reqOrStr === "object" ? normalizeSearchQuery(reqOrStr) : "");

  if (!trimmed) {
    return {
      hasSearch: false,
      trimmed: "",
      trimmedLower: "",
      cleanAlnum: "",
      isExplicitSku: false,
      isPureDigits: false,
      isShortNumeric: false,
      hasLeadingZeroDigits: false,
      skuNum: null,
      searchPat: null,
      prefixPat: null,
      compactPat: null,
      tokens: [],
      tokenPats: [],
      hasMultiTokens: false,
      hasDigits: false,
      exactWordNumRegex: null,
      skuRegexMatch: STANDARD_SKU_PG_MATCH_RE,
      skuRegexExtract: STANDARD_SKU_PG_EXTRACT_RE
    };
  }

  const trimmedLower = trimmed.toLowerCase();
  const cleanAlnum = trimmedLower.replace(/[^a-z0-9]/g, "");

  const expMatch = trimmed.match(/^(?:DEL-\d+-)*SKU[\s\-_#:]*0*(\d+)$/i);
  const pureDigitsMatch = /^\d+$/.test(trimmed) ? trimmed.match(/^0*(\d+)$/) : null;

  const isExplicitSku = Boolean(expMatch);
  const isPureDigits = Boolean(pureDigitsMatch);
  const hasDigits = /\d/.test(trimmed);

  let skuNum = null;
  if (expMatch) {
    const n = parseInt(expMatch[1], 10);
    if (!isNaN(n) && n >= 0 && n <= 2147483647) skuNum = n;
  } else if (pureDigitsMatch && trimmed.length <= 6) {
    const n = parseInt(pureDigitsMatch[1], 10);
    if (!isNaN(n) && n >= 0 && n <= 2147483647) skuNum = n;
  }

  const hasLeadingZeroDigits = Boolean(isPureDigits && skuNum !== null && trimmed.length > String(skuNum).length);
  const isShortNumeric = Boolean(isPureDigits && trimmed.length <= 3);
  const exactWordNumRegex = (isShortNumeric && skuNum !== null && !hasLeadingZeroDigits)
    ? `(^|[^0-9])0*${skuNum}([^0-9]|$)`
    : null;

  const tokens = trimmedLower
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 6);

  const searchPat = `%${escapeIlikePattern(trimmed)}%`;
  const prefixPat = `${escapeIlikePattern(trimmed)}%`;
  const compactPat = cleanAlnum.length >= 2 ? `%${escapeIlikePattern(cleanAlnum)}%` : null;
  const tokenPats = tokens.map((t) => {
    const skuTokM = t.match(/^(?:del-\d+-)*sku[\s\-_#:]*0*(\d+)$/i);
    if (skuTokM) {
      return `%[sku${parseInt(skuTokM[1], 10)}]%`;
    }
    return `%${escapeIlikePattern(t)}%`;
  });

  return {
    hasSearch: true,
    trimmed,
    trimmedLower,
    cleanAlnum,
    isExplicitSku,
    isPureDigits,
    isShortNumeric,
    hasLeadingZeroDigits,
    skuNum,
    searchPat,
    prefixPat,
    compactPat,
    tokens,
    tokenPats,
    hasMultiTokens: tokens.length > 1,
    hasDigits,
    exactWordNumRegex,
    skuRegexMatch: STANDARD_SKU_PG_MATCH_RE,
    skuRegexExtract: STANDARD_SKU_PG_EXTRACT_RE
  };
}

function extractJsSkuNumber(skuVal) {
  if (!skuVal) return null;
  const m = String(skuVal).trim().match(STANDARD_SKU_JS_RE);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return !isNaN(n) ? n : null;
}

/**
 * Returns relevance rank (0 = best exact SKU, 1..5 = progressively broader matches)
 * or -1 if the row does not match the search query.
 */
function getProductSearchRank(row, rawQuery) {
  if (!row || typeof row !== "object") return -1;
  const t = parseProductSearchTerms(rawQuery);
  if (!t.hasSearch) return 0;

  const skuRaw = String(row.all_companies_sku || row.display_sku || row.sku || row.original_sku || "").trim();
  const baseSkuRaw = String(row.sku || row.original_sku || "").trim();
  const allSkuRaw = String(row.all_companies_sku || "").trim();

  const skuCandidates = [skuRaw, baseSkuRaw, allSkuRaw].filter(Boolean);
  const nameLower = String(row.name || row.product_name || "").toLowerCase();
  const brandLower = String(row.brand || "").toLowerCase();
  const modelLower = String(row.model || "").toLowerCase();
  const serialLower = String(row.serial_no || row.serial_number || "").toLowerCase();
  const hsnLower = String(row.hsn_sac || row.hsn_code || "").toLowerCase();
  const barcodeLower = String(row.barcode || "").toLowerCase();
  const rackLower = String(row.rack_no || "").toLowerCase();
  const supplierLower = String(row.supplier_name || row.legal_name || "").toLowerCase();
  const companyLower = String(row.company_name || "").toLowerCase();
  const invNoLower = String(row.purchase_invoice_no || "").toLowerCase();

  // 1. Exact SKU match across all variations: sku-001, sku001, sku1, 001, 1
  for (const cand of skuCandidates) {
    const candLower = cand.toLowerCase();
    const candAlnum = candLower.replace(/[^a-z0-9]/g, "");
    const candNum = extractJsSkuNumber(cand);
    if (candLower === t.trimmedLower || (t.cleanAlnum && candAlnum === t.cleanAlnum)) {
      return 0;
    }
    if (t.skuNum !== null && candNum !== null && candNum === t.skuNum) {
      return 0;
    }
  }

  // Exact full field matches (Product Name, Serial No, Barcode, HSN, Purchase Invoice No)
  if (
    nameLower.trim() === t.trimmedLower ||
    (serialLower && serialLower.trim() === t.trimmedLower) ||
    (barcodeLower && barcodeLower.trim() === t.trimmedLower) ||
    (hsnLower && hsnLower.trim() === t.trimmedLower) ||
    (invNoLower && invNoLower.trim() === t.trimmedLower)
  ) {
    return 1;
  }

  // Short numeric searches (e.g. "001", "1", "18"): avoid noisy mid-string hits inside 14-digit serials/SKU-010
  if (t.isShortNumeric) {
    if (t.hasLeadingZeroDigits) {
      if (nameLower.startsWith(t.trimmedLower)) return 2;
      if (nameLower.includes(t.trimmedLower)) return 3;
      if (brandLower.includes(t.trimmedLower) || modelLower.includes(t.trimmedLower) || rackLower.includes(t.trimmedLower)) return 4;
      for (const cand of skuCandidates) {
        if (extractJsSkuNumber(cand) === null && cand.toLowerCase().includes(t.trimmedLower)) return 4;
      }
      return -1;
    }

    const numRe = new RegExp(`(^|[^0-9])0*${t.skuNum}([^0-9]|$)`, "i");
    if (numRe.test(nameLower)) return 2;
    if (numRe.test(brandLower) || numRe.test(modelLower) || numRe.test(rackLower)) return 4;
    for (const cand of skuCandidates) {
      if (extractJsSkuNumber(cand) === null && numRe.test(cand)) return 4;
    }
    return -1;
  }

  // Prefix / substring Product Name match
  if (nameLower.startsWith(t.trimmedLower)) return 2;
  if (nameLower.includes(t.trimmedLower)) return 3;

  // Compact alphanumeric Product Name / Custom SKU match (e.g. "spacerb" -> "SPACER -B")
  if (t.cleanAlnum.length >= 2) {
    const compactName = nameLower.replace(/[^a-z0-9]/g, "");
    if (compactName.includes(t.cleanAlnum)) return 3;
    for (const cand of skuCandidates) {
      const candNum = extractJsSkuNumber(cand);
      if (candNum === null && cand.toLowerCase().replace(/[^a-z0-9]/g, "").includes(t.cleanAlnum)) {
        return 4;
      }
    }
  }

  if (t.isExplicitSku) {
    if (modelLower.includes(t.trimmedLower) || barcodeLower.includes(t.trimmedLower)) return 4;
    return -1;
  }

  // Brand / Model / Rack / Serial / HSN / Barcode / Supplier / Company / Invoice
  if (!t.hasDigits && skuCandidates.some((c) => c.toLowerCase().includes(t.trimmedLower))) {
    return 4;
  }
  if (brandLower.includes(t.trimmedLower) || modelLower.includes(t.trimmedLower) || rackLower.includes(t.trimmedLower)) {
    return 4;
  }
  if (
    serialLower.includes(t.trimmedLower) ||
    hsnLower.includes(t.trimmedLower) ||
    barcodeLower.includes(t.trimmedLower) ||
    supplierLower.includes(t.trimmedLower) ||
    companyLower.includes(t.trimmedLower) ||
    invNoLower.includes(t.trimmedLower)
  ) {
    return 5;
  }

  // Linked suppliers array
  if (Array.isArray(row.suppliers)) {
    for (const s of row.suppliers) {
      const sn = `${s.supplier_name || ""} ${s.trade_name || ""}`.toLowerCase();
      if (sn.includes(t.trimmedLower)) return 5;
    }
  }

  // Multi-word AND token matching across all searchable attributes
  if (t.hasMultiTokens) {
    const skuVariants = [];
    for (const cand of skuCandidates) {
      const cNum = extractJsSkuNumber(cand);
      if (cNum !== null) {
        skuVariants.push(`sku-${String(cNum).padStart(3, "0")}`, `sku${String(cNum).padStart(3, "0")}`, `sku${cNum}`, `sku-${cNum}`);
      } else {
        skuVariants.push(cand);
      }
    }
    const supNames = Array.isArray(row.suppliers)
      ? row.suppliers.map((s) => `${s.supplier_name || ""} ${s.trade_name || ""}`).join(" ")
      : "";
    const textFields = `${nameLower} ${brandLower} ${modelLower} ${rackLower}`;
    const combinedAll = `${skuVariants.join(" ")} ${textFields} ${serialLower} ${hsnLower} ${barcodeLower} ${supplierLower} ${companyLower} ${invNoLower} ${supNames}`.toLowerCase();

    const allMatched = t.tokens.every((tok) => {
      const tokSkuM = tok.match(/^(?:del-\d+-)*sku[\s\-_#:]*0*(\d+)$/i);
      if (tokSkuM) {
        const tokSkuNum = parseInt(tokSkuM[1], 10);
        return skuCandidates.some((c) => extractJsSkuNumber(c) === tokSkuNum) || textFields.includes(tok);
      }
      if (/^\d{1,3}$/.test(tok)) {
        const tokNum = parseInt(tok, 10);
        const skuHit = skuCandidates.some((c) => extractJsSkuNumber(c) === tokNum);
        const textNumRe = new RegExp(`(^|[^0-9])${tok.replace(/^0+/, "") ? `0*${tokNum}` : tok}([^0-9]|$)`, "i");
        return skuHit || textNumRe.test(textFields);
      }
      return combinedAll.includes(tok);
    });
    if (allMatched) return 5;
  }

  return -1;
}

function matchesProductRowInMemory(row, rawQuery) {
  return getProductSearchRank(row, rawQuery) >= 0;
}

function filterAndRankProductRows(rows, rawQuery) {
  const list = Array.isArray(rows) ? rows : [];
  const t = parseProductSearchTerms(rawQuery);
  if (!t.hasSearch) return list;
  return list
    .map((r, idx) => ({ row: r, rank: getProductSearchRank(r, rawQuery), idx }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((x) => x.row);
}

module.exports = {
  STANDARD_SKU_PG_MATCH_RE,
  STANDARD_SKU_PG_EXTRACT_RE,
  parseProductSearchTerms,
  extractJsSkuNumber,
  getProductSearchRank,
  matchesProductRowInMemory,
  filterAndRankProductRows
};
