/**
 * 文件说明：清空数据库全部旧数据与 Mock 数据脚本（仅保留系统超级管理员 pin1、基础套餐和权限矩阵）
 */

const pool = require('./db');
const { migrateAll } = require('./migrateAll');

async function clearAllDatabaseData() {
  // 1. 先确保所有最新表结构已就绪
  await migrateAll();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 2. 清空全部业务表与日志表（保留表结构与分区）
    await client.query(`
      TRUNCATE TABLE
        trip_settlements,
        trip_group_expenses,
        trip_group_members,
        trip_groups,
        recurring_rules,
        budgets,
        ai_chat_feedback,
        ai_training_samples,
        ai_user_memories,
        ai_chat_messages,
        ai_chat_sessions,
        expense_splits,
        expense_items,
        expense_record,
        income_items,
        income_records,
        friend_records,
        notifications,
        subscription_transactions,
        subscriptions,
        payment_cards,
        ai_usage_logs,
        password_resets,
        refresh_tokens,
        audit_logs
      CASCADE;
    `);

    // 3. 清除除默认超级管理员 pin1 以外的所有旧/模拟用户
    await client.query("DELETE FROM users WHERE LOWER(email) <> 'pin1@gmail.com';");

    // 4. 清除自定义模拟套餐，保留默认 3 个基础套餐
    await client.query("DELETE FROM plans WHERE slug NOT IN ('free', 'premium', 'luxury');");

    await client.query('COMMIT');
    console.log('All mock data and old business records cleared from PostgreSQL cleanly.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  clearAllDatabaseData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Clear data failed:', err);
      process.exit(1);
    });
}

module.exports = { clearAllDatabaseData };
