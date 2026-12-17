/**
 * Shared inventory GST parsing & rate derivation helpers.
 * Handles numerical ("18", 18), percentage ("18%"), and Excel decimal (0.18 -> 18) GST values,
 * as well as automatic GST reduction from MRP (Incl Tax) to Selling Price (Excl Tax).
 */

function roundCurrency(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function parseSpreadsheetNumber(val, defaultVal = 0) {
  if (val === undefined || val === null) return defaultVal;
  if (typeof val === "number") return Number.isFinite(val) ? val : defaultVal;
  const rawStr = String(val).trim();
  if (rawStr === "") return defaultVal;
  const cleaned = rawStr.replace(/[₹$€£,\s]/g, "").replace(/%$/, "").trim();
  if (cleaned === "") return defaultVal;
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : defaultVal;
}

function parseSpreadsheetGstRate(rawVal, defaultRate = 0) {
  if (rawVal === undefined || rawVal === null) return defaultRate;
  const rawStr = String(rawVal).trim();
  if (rawStr === "") return defaultRate;
  const hasPercent = rawStr.includes("%");
  const cleaned = rawStr.replace(/,/g, "");
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return defaultRate;
  let num = parseFloat(match[0]);
  if (!Number.isFinite(num) || num < 0) return defaultRate;
  // Excel percentage-formatted numeric cells (e.g. 18% -> 0.18, 5% -> 0.05) arrive without '%'
  if (!hasPercent && num > 0 && num < 1) {
    num = num * 100;
  }
  return roundCurrency(num);
}

function calculateRates(
  purchase_rate,
  purchase_rate_incl_tax,
  transport_expenses,
  gst_rate,
  selling_percentage,
  user_selling_rate,
  user_mrp,
  packaging_charges,
  options = {}
) {
  let prExcl = parseSpreadsheetNumber(purchase_rate, 0);
  let prIncl = parseSpreadsheetNumber(purchase_rate_incl_tax, 0);
  const gst = parseSpreadsheetGstRate(gst_rate, 0);
  const transport = parseSpreadsheetNumber(transport_expenses, 0);
  const packaging = parseSpreadsheetNumber(packaging_charges, 0);
  const sellPct = parseSpreadsheetNumber(selling_percentage, 0);

  if (prExcl > 0) {
    prIncl = prExcl * (1 + gst / 100);
  } else if (prExcl <= 0 && prIncl > 0) {
    prExcl = prIncl / (1 + gst / 100);
  }

  const parsedSell = parseSpreadsheetNumber(user_selling_rate, NaN);
  const parsedMrp = parseSpreadsheetNumber(user_mrp, NaN);
  let finalSellingRate = (Number.isFinite(parsedSell) && parsedSell > 0) ? parsedSell : null;
  let finalMrp = (Number.isFinite(parsedMrp) && parsedMrp > 0) ? parsedMrp : null;

  // When MRP (Incl Tax) is provided in Excel import (or Selling Price Excl Tax is omitted/zero),
  // automatically strip GST using the normalized GST rate to derive Selling Price Excl Tax.
  if (finalMrp !== null && finalMrp > 0 && (options.preferMrpExcl === true || finalSellingRate === null || isNaN(finalSellingRate) || finalSellingRate <= 0)) {
    finalSellingRate = roundCurrency(finalMrp / (1 + gst / 100));
  }

  if (finalSellingRate === null || isNaN(finalSellingRate) || finalSellingRate <= 0) {
    const baseCostExcl = prExcl + transport + packaging;
    if (sellPct > 0) {
      finalSellingRate = roundCurrency(baseCostExcl * (1 + sellPct / 100));
    } else {
      finalSellingRate = roundCurrency(baseCostExcl);
    }
  }

  // Forward-compute MRP (Incl Tax) from Selling Price Excl Tax when MRP is omitted
  if (finalMrp === null || isNaN(finalMrp) || finalMrp <= 0) {
    const sellExcl = finalSellingRate || 0;
    finalMrp = roundCurrency(sellExcl * (1 + gst / 100));
  }

  return {
    purchase_rate: roundCurrency(prExcl),
    purchase_rate_incl_tax: roundCurrency(prIncl),
    transport_expenses: roundCurrency(transport),
    packaging_charges: roundCurrency(packaging),
    selling_percentage: roundCurrency(sellPct),
    selling_rate: roundCurrency(finalSellingRate || 0),
    mrp: roundCurrency(finalMrp || 0)
  };
}

module.exports = {
  roundCurrency,
  parseSpreadsheetNumber,
  parseSpreadsheetGstRate,
  calculateRates
};
