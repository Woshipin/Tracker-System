/**
 * 文件说明：PostgreSQL 数据库连接池配置（兼容 PgBouncer 事务级连接池、支持 10,000+ 并发与 RLS 行级安全上下文）
 */

const path = require('path');
const { Pool, types } = require('pg');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });

// 1. 保持 PostgreSQL DATE 列（OID 1082）原样返回 'YYYY-MM-DD' 字符串，杜绝时区偏移或年份错误
types.setTypeParser(1082, (val) => val);

// 2. 优先连接本地 PostgreSQL（DB_HOST=localhost），本地不可用时自动回退到云端 Neon DATABASE_URL（Cloud Run 环境则直接使用云端）
const preferDirect = String(process.env.USE_DIRECT_DB || '').toLowerCase() === 'true';
const neonUrl = preferDirect
  ? (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '').trim()
  : (process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || '').trim();
const rawCloudUrl = (process.env.PGBOUNCER_URL || neonUrl || '').trim();
const isPgBouncer =
  String(process.env.PGBOUNCER_MODE || '').toLowerCase() === 'true' ||
  Boolean((process.env.PGBOUNCER_URL || '').trim());
const useCloudSsl =
  String(process.env.DB_SSL || '').toLowerCase() === 'true' ||
  /sslmode=(require|verify-full|verify-ca)/i.test(rawCloudUrl) ||
  /neon\.tech/i.test(rawCloudUrl);

const hasLocalConfig = Boolean((process.env.DB_HOST || '').trim()) || !rawCloudUrl;
const preferLocal =
  !process.env.K_SERVICE &&
  String(process.env.DB_PREFER_LOCAL || 'true').toLowerCase() !== 'false' &&
  hasLocalConfig;

const localPoolConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'tracker_system_db',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD ?? '',
  max: Number(process.env.DB_POOL_MAX) || 50,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2500,
  statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 15000,
  application_name: 'tracker_system_api',
  allowExitOnIdle: true,
};

const cloudPoolConfig = rawCloudUrl
  ? {
      connectionString: rawCloudUrl,
      max: Number(process.env.DB_POOL_MAX) || (isPgBouncer ? 60 : 20),
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 8000,
      allowExitOnIdle: true,
      ...(useCloudSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    }
  : null;

let activePool = preferLocal ? new Pool(localPoolConfig) : new Pool(cloudPoolConfig || localPoolConfig);
let activePoolConfig = preferLocal ? localPoolConfig : cloudPoolConfig || localPoolConfig;
let poolResolutionPromise = null;

activePool.on('error', (err) => {
  console.error('PostgreSQL 连接池错误:', err.message);
});

async function ensureActivePool() {
  if (!preferLocal || !cloudPoolConfig) return activePool;
  if (!poolResolutionPromise) {
    poolResolutionPromise = (async () => {
      try {
        await activePool.query('SELECT 1');
        return activePool;
      } catch (err) {
        console.warn(`[DB] Local PostgreSQL (${localPoolConfig.host}:${localPoolConfig.port}) unavailable (${err.message}); falling back to Cloud DB.`);
        const oldPool = activePool;
        const cloudPool = new Pool(cloudPoolConfig);
        cloudPool.on('error', (poolErr) => {
          console.error('PostgreSQL 连接池错误:', poolErr.message);
        });
        activePool = cloudPool;
        activePoolConfig = cloudPoolConfig;
        oldPool.end().catch(() => {});
        return activePool;
      }
    })();
  }
  return poolResolutionPromise;
}

const pool = {
  async query(...args) {
    const p = await ensureActivePool();
    return p.query(...args);
  },
  async connect() {
    const p = await ensureActivePool();
    return p.connect();
  },
  async end() {
    return activePool.end();
  },
  on(event, listener) {
    return activePool.on(event, listener);
  },
  get totalCount() {
    return activePool.totalCount;
  },
  get idleCount() {
    return activePool.idleCount;
  },
  get waitingCount() {
    return activePool.waitingCount;
  },
};

// 4. 在事务内注入 PostgreSQL RLS 行级安全会话上下文（app.current_user_id / app.current_user_role）
// 兼容 PgBouncer Transaction Pooling（使用 set_config(..., true) 仅在当前事务内生效）
async function withRlsContext(userId, role, callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [String(userId || '')]);
    await client.query("SELECT set_config('app.current_user_role', $1, true)", [String(role || 'normal_user')]);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 5. 连接池运行状态（供健康检查与监控面板展示）
function getPoolStatus() {
  return {
    pgBouncerMode: isPgBouncer,
    max: activePoolConfig.max,
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  };
}

pool.withRlsContext = withRlsContext;
pool.getPoolStatus = getPoolStatus;

module.exports = pool;
