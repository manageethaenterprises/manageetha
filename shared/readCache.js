const crypto = require("crypto");

const DEFAULT_MAX_ENTRIES = 300;
const cacheStore = new Map();
const inflightStore = new Map();

const MUTATION_INVALIDATION_MAP = {
  sales: ["sales", "inventory", "reports", "super", "employees"],
  inventory: ["inventory", "reports", "super"],
  services: ["services", "inventory", "reports", "super"],
  accountant: ["accountant", "reports", "super"],
  payroll: ["payroll", "employees", "attendance", "reports", "super"],
  employees: ["employees", "payroll", "attendance", "reports", "super"],
  attendance: ["attendance", "payroll", "employees", "reports", "super"],
  super: ["super", "reports", "auth"],
  auth: ["auth", "super"],
  marketing: ["marketing"],
  notifications: ["notifications"]
};

const SKIP_QUERY_KEYS = new Set(["_", "_cb", "_nocache", "refresh", "ts"]);

function stableSerialize(obj) {
  if (!obj || typeof obj !== "object") return "";
  return Object.keys(obj)
    .filter((k) => !SKIP_QUERY_KEYS.has(k) && obj[k] !== undefined && obj[k] !== null && obj[k] !== "")
    .sort()
    .map((k) => `${k}=${Array.isArray(obj[k]) ? obj[k].join(",") : String(obj[k])}`)
    .join("&");
}

function buildReadCacheKey(namespace, action, scopeObj = {}, queryObj = {}) {
  const ns = String(namespace || "default").trim().toLowerCase();
  const act = String(action || "default").trim().toLowerCase();
  const scopePart = stableSerialize(scopeObj);
  const queryPart = stableSerialize(queryObj);
  return `${ns}|${act}|${scopePart}|${queryPart}`;
}

function shouldBypassReadCache(req) {
  if (!req) return false;
  const h = req.headers || {};
  const q = req.query || {};
  if (String(h["x-skip-cache"] || "") === "1") return true;
  if (String(q._nocache || "") === "1" || String(q.refresh || "") === "1") return true;
  const cc = String(h["cache-control"] || "").toLowerCase();
  return cc.includes("no-cache") || cc.includes("no-store");
}

function computeWeakEtag(payload) {
  try {
    const jsonStr = JSON.stringify(payload);
    const hash = crypto.createHash("sha1").update(jsonStr).digest("hex").slice(0, 16);
    return `W/"${hash}"`;
  } catch (_) {
    return null;
  }
}

function setBoundedCacheEntry(key, namespace, entry, maxEntries = DEFAULT_MAX_ENTRIES) {
  if (cacheStore.has(key)) {
    cacheStore.delete(key);
  }
  cacheStore.set(key, { ...entry, namespace });
  while (cacheStore.size > maxEntries) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey === undefined) break;
    cacheStore.delete(oldestKey);
  }
}

/**
 * Resolves a cacheable read payload with short-TTL in-memory caching and concurrent
 * in-flight promise coalescing so duplicate tab/widget requests execute once.
 */
async function getOrLoadCached(namespace, key, opts, loaderFn) {
  const ttlMs = Math.max(0, Number(opts?.ttlMs ?? 20000));
  const bypass = Boolean(opts?.bypass);
  const now = Date.now();

  if (!bypass && ttlMs > 0 && cacheStore.has(key)) {
    const existing = cacheStore.get(key);
    if (existing && existing.expiresAt > now) {
      cacheStore.delete(key);
      cacheStore.set(key, existing);
      return { payload: existing.payload, etag: existing.etag, cacheStatus: "HIT" };
    }
    cacheStore.delete(key);
  }

  const inflightKey = bypass ? `bypass:${key}` : key;
  if (inflightStore.has(inflightKey)) {
    const shared = await inflightStore.get(inflightKey);
    return { ...shared, cacheStatus: "COALESCED" };
  }

  const runPromise = (async () => {
    const payload = await loaderFn();
    const etag = computeWeakEtag(payload);
    if (ttlMs > 0 && payload && payload.success !== false) {
      setBoundedCacheEntry(key, String(namespace || "default").toLowerCase(), {
        payload,
        etag,
        expiresAt: Date.now() + ttlMs
      });
    }
    return { payload, etag, cacheStatus: bypass ? "BYPASS" : "MISS" };
  })();

  inflightStore.set(inflightKey, runPromise);
  try {
    return await runPromise;
  } finally {
    if (inflightStore.get(inflightKey) === runPromise) {
      inflightStore.delete(inflightKey);
    }
  }
}

function sendCachedJsonResponse(req, res, cachedResult, { maxAgeSec = 15, swrSec = 30 } = {}) {
  const { payload, etag, cacheStatus } = cachedResult || {};
  if (res && typeof res.setHeader === "function") {
    res.setHeader(
      "Cache-Control",
      maxAgeSec > 0
        ? `private, max-age=${maxAgeSec}, stale-while-revalidate=${swrSec}`
        : "private, no-cache, must-revalidate"
    );
    if (etag) res.setHeader("ETag", etag);
    if (cacheStatus) res.setHeader("X-ERP-Cache", cacheStatus);
  }

  const clientEtag = req?.headers?.["if-none-match"];
  if (etag && clientEtag && clientEtag === etag) {
    return res.status(304).end();
  }
  return res.status(200).json(payload);
}

function invalidateCacheNamespaces(namespaces = []) {
  const targets = new Set((Array.isArray(namespaces) ? namespaces : [namespaces]).map((n) => String(n || "").toLowerCase()).filter(Boolean));
  if (targets.size === 0) return 0;
  let removed = 0;
  for (const [k, entry] of cacheStore.entries()) {
    if (targets.has(entry.namespace)) {
      cacheStore.delete(k);
      removed++;
    }
  }
  return removed;
}

function invalidateCachesForMutation(serviceName, actionName = "") {
  const svc = String(serviceName || "").trim().toLowerCase();
  const act = String(actionName || "").trim().toLowerCase();
  if (svc === "auth" && (act === "heartbeat" || act === "logout" || act === "login" || act === "forgot-password-init")) {
    return 0;
  }
  const targets = MUTATION_INVALIDATION_MAP[svc] || [svc, "reports", "super"];
  return invalidateCacheNamespaces(targets);
}

function clearAllReadCaches() {
  cacheStore.clear();
  inflightStore.clear();
}

function getReadCacheStats() {
  return { entries: cacheStore.size, inflight: inflightStore.size };
}

module.exports = {
  buildReadCacheKey,
  shouldBypassReadCache,
  getOrLoadCached,
  sendCachedJsonResponse,
  invalidateCacheNamespaces,
  invalidateCachesForMutation,
  clearAllReadCaches,
  getReadCacheStats
};
