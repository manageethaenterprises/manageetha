/**
 * Shared Server-Side Pagination, Safe Sorting & Response Formatting Helpers
 * Used across API handlers to return 10 rows at a time on demand (avoiding full-table egress).
 */

const { stripNullBytes, escapeIlikePattern } = require("./sqlSafety");

function parsePaginationParams(req, defaultLimit = 10, maxLimit = 200) {
  const q = req.query || {};
  const b = req.body || {};
  const rawPage = q.page !== undefined ? q.page : b.page;
  const rawLimit = q.limit !== undefined ? q.limit : (b.limit !== undefined ? b.limit : q.pageSize);

  const wantsAll = String(rawLimit || '').toLowerCase() === 'all';
  const isPaged = !wantsAll && rawPage !== undefined && rawPage !== null && String(rawPage).trim() !== '';

  const pageNum = Math.max(1, parseInt(rawPage, 10) || 1);
  const limitNum = Math.min(maxLimit, Math.max(1, parseInt(rawLimit, 10) || defaultLimit));
  const offset = (pageNum - 1) * limitNum;

  return { isPaged, page: pageNum, limit: limitNum, offset };
}

function buildPaginationMeta(total, page, limit) {
  const totalNum = Math.max(0, parseInt(total, 10) || 0);
  const limitNum = Math.max(1, parseInt(limit, 10) || 10);
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  return {
    page: pageNum,
    limit: limitNum,
    total: totalNum,
    total_pages: Math.max(1, Math.ceil(totalNum / limitNum))
  };
}

function normalizeSearchQuery(req) {
  const raw = req.query?.search ?? req.query?.q ?? req.body?.search ?? '';
  return stripNullBytes(raw || '').trim().slice(0, 120);
}

function buildSafeIlikePattern(reqOrStr) {
  const clean = (typeof reqOrStr === "string")
    ? stripNullBytes(reqOrStr).trim().slice(0, 120)
    : normalizeSearchQuery(reqOrStr);
  if (!clean) return null;
  return `%${escapeIlikePattern(clean)}%`;
}

function resolveSortClause(req, allowedSortMap = {}, defaultClause = 'id DESC') {
  const sortBy = String(req.query?.sort_by || req.query?.sortBy || '').trim();
  const rawDir = String(req.query?.sort_dir || req.query?.sortDir || 'desc').trim().toLowerCase();
  const dir = rawDir === 'asc' ? 'ASC' : 'DESC';

  const mappedCol = allowedSortMap[sortBy];
  if (!mappedCol) return defaultClause;
  return `${mappedCol} ${dir} NULLS LAST`;
}

function applyPagedSliceFallback(allRows, pg) {
  const rows = Array.isArray(allRows) ? allRows : [];
  if (!pg || !pg.isPaged) {
    return { rows, pagination: buildPaginationMeta(rows.length, 1, Math.max(1, rows.length)) };
  }
  const pagedRows = rows.slice(pg.offset, pg.offset + pg.limit);
  return {
    rows: pagedRows,
    pagination: buildPaginationMeta(rows.length, pg.page, pg.limit)
  };
}

module.exports = {
  parsePaginationParams,
  buildPaginationMeta,
  normalizeSearchQuery,
  buildSafeIlikePattern,
  escapeIlikePattern,
  resolveSortClause,
  applyPagedSliceFallback
};
