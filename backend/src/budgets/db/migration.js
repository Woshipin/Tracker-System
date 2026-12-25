/**
 * 文件说明：月度分类预算与消费超速预警表迁移（budgets，UUID 主键，支持按用户与月份高速检索）
 */

const pool = require('../../config/db');

async function runBudgetsMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    await client.query(`
      CREATE TABLE IF NOT EXISTS budgets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category VARCHAR(60) NOT NULL,
        budget_month VARCHAR(7) NOT NULL,
        monthly_limit NUMERIC(12, 2) NOT NULL DEFAULT 0,
        alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
        last_alert_level VARCHAR(20) NOT NULL DEFAULT 'none',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, category, budget_month)
      );
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_budgets_user_month ON budgets(user_id, budget_month DESC);');
    await client.query('COMMIT');
    console.log('Budgets module migration succeeded (budgets).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runBudgetsMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runBudgetsMigration };
