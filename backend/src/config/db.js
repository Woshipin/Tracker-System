/**
 * 文件说明：PostgreSQL 数据库连接池配置（兼容 PgBouncer 事务级连接池、支持 10,000+ 并发与 RLS 行级安全上下文）
 */

const { Pool, types } = require('pg');
require('dotenv').config();

// 1. 保持 PostgreSQL DATE 列（OID 1082）原样返回 'YYYY-MM-DD' 字符串，杜绝时区偏移或年份错误
types.setTypeParser(1082, (val) => val);

// 2. 支持 PgBouncer（设置 PGBOUNCER_URL 或 DB_PORT=6432 自动切换）与常规直连两种模式
const isPgBouncer =
  String(process.env.PGBOUNCER_MODE || '').toLowerCase() === 'true' ||
  Boolean((process.env.PGBOUNCER_URL || '').trim());

const poolConfig = (process.env.PGBOUNCER_URL || '').trim()
  ? {
      connectionString: process.env.PGBOUNCER_URL.trim(),
      max: Number(process.env.DB_POOL_MAX) || 60,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 5000,
      allowExitOnIdle: true,
    }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME || 'tracker_system_db',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD ?? '',
      max: Number(process.env.DB_POOL_MAX) || 50,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 15000,
      application_name: 'tracker_system_api',
      allowExitOnIdle: true,
    };

const pool = new Pool(poolConfig);

// 3. 监听连接池异常，避免未捕获错误导致进程退出
pool.on('error', (err) => {
  console.error('PostgreSQL 连接池错误:', err.message);
});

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
    max: poolConfig.max,
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  };
}

pool.withRlsContext = withRlsContext;
pool.getPoolStatus = getPoolStatus;

module.exports = pool;
