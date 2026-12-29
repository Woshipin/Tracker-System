/**
 * 文件说明：统一按依赖顺序执行所有数据库迁移（含多币种汇率、预算、周期账单、群组旅行、按月声明式分区与 PostgreSQL RLS 行级安全）
 */

process.env.USE_DIRECT_DB = 'true';
const pool = require('./db');
const { ensureDatabase } = require('./setupDb');
const { runAuthMigration } = require('../auth/db/migration');
const { runRolesMigration } = require('../roles/db/migration');
const { runPlansMigration } = require('../plans/db/migration');
const { runSubscriptionsMigration } = require('../subscriptions/db/migration');
const { runExpensesMigration } = require('../expenses/db/migration');
const { runIncomeMigration } = require('../income/db/migration');
const { runFriendsMigration } = require('../friends/db/migration');
const { runSplitsMigration } = require('../splits/db/migration');
const { runNotificationsMigration } = require('../notifications/db/migration');
const { runChatMigration } = require('../chat/db/migration');
const { runAuditMigration } = require('../audit/db/migration');
const { runFxMigration } = require('../fx/db/migration');
const { runMasterDataMigration } = require('../master/db/migration');
const { runBudgetsMigration } = require('../budgets/db/migration');
const { runRecurringMigration } = require('../recurring/db/migration');
const { runGroupsMigration } = require('../groups/db/migration');
const { applyRowLevelSecurity } = require('./rls');

async function migrateAll() {
  // 1. 确保数据库存在
  await ensureDatabase();

  // 2. 删除已废弃的发票表（Invoice Manager 已移除）
  await pool.query('DROP TABLE IF EXISTS invoice_items CASCADE;');
  await pool.query('DROP TABLE IF EXISTS invoices CASCADE;');

  // 3. 按表外键依赖顺序依次执行迁移
  await runAuthMigration();
  await runRolesMigration();
  await runPlansMigration();
  await runSubscriptionsMigration();
  await runExpensesMigration();
  await runIncomeMigration();
  await runFriendsMigration();
  await runSplitsMigration();
  await runNotificationsMigration();
  await runChatMigration();
  await runAuditMigration();
  await runFxMigration();
  await runMasterDataMigration();
  await runBudgetsMigration();
  await runRecurringMigration();
  await runGroupsMigration();

  // 4. 开启 PostgreSQL 行级安全策略（RLS）
  await applyRowLevelSecurity();

  console.log('All Tracker System App database migrations + partitioning + RLS completed cleanly.');
}

if (require.main === module) {
  migrateAll()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}

module.exports = { migrateAll };
