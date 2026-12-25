/**
 * 文件说明：PostgreSQL 大表按月声明式分区（Declarative Table Partitioning）管理模块
 * 自动将百万级增长的 audit_logs 升级并维护为 RANGE(created_at) 按月分区表（含默认兜底分区），确保 1M+ 日志查询与归档始终毫秒级。
 */

const pool = require('./db');

// 1. 生成某个月份的分区名称与起止时间范围
function getMonthRange(year, monthIndex) {
  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0));
  const y = start.getUTCFullYear();
  const m = String(start.getUTCMonth() + 1).padStart(2, '0');
  return {
    name: `audit_logs_y${y}m${m}`,
    fromIso: start.toISOString(),
    toIso: end.toISOString(),
  };
}

// 2. 为未来与过去数月自动预建按月子分区（幂等安全）
async function ensureMonthlyAuditPartitions(client, monthsBack = 2, monthsForward = 4) {
  const now = new Date();
  const baseY = now.getUTCFullYear();
  const baseM = now.getUTCMonth();

  for (let offset = -monthsBack; offset <= monthsForward; offset += 1) {
    const target = new Date(Date.UTC(baseY, baseM + offset, 1));
    const { name, fromIso, toIso } = getMonthRange(target.getUTCFullYear(), target.getUTCMonth());
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${name}
      PARTITION OF audit_logs
      FOR VALUES FROM ('${fromIso}') TO ('${toIso}');
    `);
  }

  // 创建默认兜底分区，防止任何历史/跨年日期写入失败
  await client.query(`
    CREATE TABLE IF NOT EXISTS audit_logs_default
    PARTITION OF audit_logs DEFAULT;
  `);
}

// 3. 安全将旧普通 audit_logs 表平滑升级为声明式按月分区表（完整保留原有数据）
async function ensureAuditLogsPartitioned() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    const relRes = await client.query(`
      SELECT c.relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'audit_logs'
      LIMIT 1
    `);

    const relkind = relRes.rows[0]?.relkind;

    if (relkind === 'p') {
      // 已经是声明式分区表，直接补齐最新月度分区即可
      await ensureMonthlyAuditPartitions(client);
      await client.query('COMMIT');
      return { partitioned: true, migrated: false };
    }

    if (relkind === 'r') {
      // 将旧普通表重命名为临时备份表，新建声明式分区主表并迁移全部已有记录
      await client.query('DROP TABLE IF EXISTS audit_logs_legacy_backup CASCADE;');
      await client.query('ALTER TABLE audit_logs RENAME TO audit_logs_legacy_backup;');
      // 释放旧索引名称占用
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_created;');
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_module;');
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_action;');
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_actor_trgm;');
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_target_trgm;');
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_details_trgm;');
      await client.query('DROP INDEX IF EXISTS idx_audit_logs_code_trgm;');
    }

    // 创建真正的 PostgreSQL RANGE(created_at) 声明式分区表
    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        log_code VARCHAR(40) NOT NULL DEFAULT '',
        actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        actor VARCHAR(180) NOT NULL DEFAULT 'System',
        role VARCHAR(40) NOT NULL DEFAULT 'system',
        module VARCHAR(80) NOT NULL DEFAULT 'System',
        action VARCHAR(80) NOT NULL DEFAULT 'Action',
        target VARCHAR(220) NOT NULL DEFAULT '-',
        details TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (id, created_at)
      ) PARTITION BY RANGE (created_at);
    `);

    await ensureMonthlyAuditPartitions(client);

    // 迁移原有数据（如存在旧表）
    if (relkind === 'r') {
      await client.query(`
        INSERT INTO audit_logs (id, log_code, actor_user_id, actor, role, module, action, target, details, created_at)
        SELECT id, log_code, actor_user_id, actor, role, module, action, target, details, created_at
        FROM audit_logs_legacy_backup;
      `);
      await client.query('DROP TABLE audit_logs_legacy_backup CASCADE;');
    }

    // 建立百万级分区索引（PostgreSQL 自动下推至所有子分区）
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC, id DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_trgm ON audit_logs USING gin (actor gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_target_trgm ON audit_logs USING gin (target gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_details_trgm ON audit_logs USING gin (details gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_code_trgm ON audit_logs USING gin (log_code gin_trgm_ops);');

    await client.query('COMMIT');
    console.log('Declarative monthly partitioning enabled on audit_logs.');
    return { partitioned: true, migrated: relkind === 'r' };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 4. 查看当前分区信息（供系统运维与测试校验）
async function listAuditPartitions() {
  const { rows } = await pool.query(`
    SELECT c.relname AS partition_name,
           pg_get_expr(c.relpartbound, c.oid) AS bound_expr
    FROM pg_inherits i
    JOIN pg_class p ON p.oid = i.inhparent
    JOIN pg_class c ON c.oid = i.inhrelid
    WHERE p.relname = 'audit_logs'
    ORDER BY c.relname ASC
  `);
  return rows;
}

module.exports = {
  ensureAuditLogsPartitioned,
  listAuditPartitions,
};
