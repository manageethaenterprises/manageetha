const { neon } = require('@neondatabase/serverless');
const { AsyncLocalStorage } = require('async_hooks');

const requestMetricsStorage = new AsyncLocalStorage();

function getSQL() {
  const connectionString = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set. Please configure DATABASE_URL or NEON_DATABASE_URL in Vercel Project Settings.');
  }
  const baseSql = neon(connectionString);

  function trackedSql(strings, ...values) {
    const store = requestMetricsStorage.getStore();
    if (!store) {
      return baseSql(strings, ...values);
    }
    const start = Date.now();
    store.queryCount = (store.queryCount || 0) + 1;
    return baseSql(strings, ...values).then(
      (res) => {
        store.dbMs = (store.dbMs || 0) + (Date.now() - start);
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
      return baseSql.unsafe(query, params);
    }
    const start = Date.now();
    store.queryCount = (store.queryCount || 0) + 1;
    return baseSql.unsafe(query, params).then(
      (res) => {
        store.dbMs = (store.dbMs || 0) + (Date.now() - start);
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

module.exports = { getSQL, requestMetricsStorage };
