/**
 * 文件说明：系统审计日志模块数据库迁移（已升级为 PostgreSQL 按月声明式分区表 PARTITION BY RANGE (created_at)）
 */

const { ensureAuditLogsPartitioned } = require('../../config/partitioning');

async function runAuditMigration() {
  await ensureAuditLogsPartitioned();
  console.log('Audit module migration succeeded (audit_logs declarative monthly partitioned).');
}

if (require.main === module) {
  runAuditMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runAuditMigration };
