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
        period_type VARCHAR(20) NOT NULL DEFAULT 'monthly',
        budget_month VARCHAR(10) NOT NULL,
        monthly_limit NUMERIC(12, 2) NOT NULL DEFAULT 0,
        alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
        last_alert_level VARCHAR(20) NOT NULL DEFAULT 'none',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, category, period_type, budget_month)
      );
    `);

    await client.query(`
      ALTER TABLE budgets ADD COLUMN IF NOT EXISTS period_type VARCHAR(20) NOT NULL DEFAULT 'monthly';
      ALTER TABLE budgets ADD COLUMN IF NOT EXISTS is_custom_override BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE budgets ADD COLUMN IF NOT EXISTS trip_group_id UUID;
      ALTER TABLE budgets ALTER COLUMN budget_month TYPE VARCHAR(10);
      ALTER TABLE budgets DROP CONSTRAINT IF EXISTS budgets_user_id_category_budget_month_key;
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'budgets_user_cat_period_month_key'
        ) THEN
          ALTER TABLE budgets ADD CONSTRAINT budgets_user_cat_period_month_key
            UNIQUE (user_id, category, period_type, budget_month);
        END IF;
      END $$;
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_budgets_user_month ON budgets(user_id, period_type, budget_month DESC);');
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
