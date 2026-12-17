const { neon } = require('@neondatabase/serverless');
const { AsyncLocalStorage } = require('async_hooks');
const { inspectAndStampSqlMutation } = require('./auditTrail');

const requestMetricsStorage = new AsyncLocalStorage();

function getConnectionString() {
  const connectionString = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set. Please configure DATABASE_URL or NEON_DATABASE_URL in Vercel Project Settings.');
  }
  return connectionString;
}

function execRawOnNeon(baseFn, query, params) {
  if (!baseFn) return Promise.resolve([]);
  try {
    if (typeof baseFn._origUnsafe === 'function') {
      return Promise.resolve(baseFn._origUnsafe(query, params));
    }
    if (typeof baseFn.query === 'function') {
      return Promise.resolve(baseFn.query(query, params));
    }
    const pArr = Array.isArray(params) ? params : [];
    return Promise.resolve(baseFn(String(query || ''), pArr));
  } catch (err) {
    return Promise.reject(err);
  }
}

function wrapBaseSql(baseFn) {
  if (!baseFn || typeof baseFn !== 'function') return baseFn;
  if (typeof baseFn.unsafe === 'function' && !baseFn._hasSafeRawPolyfill) {
    baseFn._origUnsafe = baseFn.unsafe.bind(baseFn);
  }
  if (!baseFn._hasSafeRawPolyfill) {
    baseFn.unsafe = function (query, params) {
      return execRawOnNeon(baseFn, query, params);
    };
    baseFn._hasSafeRawPolyfill = true;
  }
  return baseFn;
}

function getBaseSQL() {
  return wrapBaseSql(neon(getConnectionString()));
}

function getSQL() {
  const baseSql = getBaseSQL();

  function trackedSql(strings, ...values) {
    const store = requestMetricsStorage.getStore();
    if (!store) {
      return baseSql(strings, ...values);
    }
    const start = Date.now();
    store.queryCount = (store.queryCount || 0) + 1;
    const queryText = (store.audit && store.audit.shouldAudit)
      ? (Array.isArray(strings) ? strings.map((s, i) => (i < values.length ? `${s}$${i + 1}` : s)).join('') : String(strings || ''))
      : '';
    return baseSql(strings, ...values).then(
      async (res) => {
        store.dbMs = (store.dbMs || 0) + (Date.now() - start);
        if (queryText) {
          await inspectAndStampSqlMutation(baseSql, store, queryText, res, values);
        }
        return res;
      },
      (err) => {
        store.dbMs = (store.dbMs || 0) + (Date.now() - start);
        throw err;
      }
    );
  }

  trackedSql.unsafe = function (query, params) {
    const store = requestMetricsStorage.getStore();
    if (!store) {
      return execRawOnNeon(baseSql, query, params);
    }
    const start = Date.now();
    store.queryCount = (store.queryCount || 0) + 1;
    const queryText = (store.audit && store.audit.shouldAudit) ? String(query || '') : '';
    return execRawOnNeon(baseSql, query, params).then(
      async (res) => {
        store.dbMs = (store.dbMs || 0) + (Date.now() - start);
        if (queryText) {
          await inspectAndStampSqlMutation(baseSql, store, queryText, res, params);
        }
        return res;
      },
      (err) => {
        store.dbMs = (store.dbMs || 0) + (Date.now() - start);
        throw err;
      }
    );
  };

  return trackedSql;
}

module.exports = { getSQL, getBaseSQL, requestMetricsStorage, execRawOnNeon };
