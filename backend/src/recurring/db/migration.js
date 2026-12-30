/**
 * 文件说明：周期性账单与固定收支自动化表迁移（recurring_rules，UUID 主键）
 */

const pool = require('../../config/db');

async function runRecurringMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    await client.query(`
      CREATE TABLE IF NOT EXISTS recurring_rules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rule_name VARCHAR(180) NOT NULL,
        entry_type VARCHAR(20) NOT NULL DEFAULT 'expense',
        category VARCHAR(60) NOT NULL DEFAULT 'utilities',
        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        payment_method VARCHAR(60) NOT NULL DEFAULT 'duitnow',
        frequency VARCHAR(20) NOT NULL DEFAULT 'monthly',
        next_run_date DATE NOT NULL DEFAULT CURRENT_DATE,
        last_run_date DATE,
        auto_create BOOLEAN NOT NULL DEFAULT TRUE,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        tax_relief_category VARCHAR(60) NOT NULL DEFAULT 'none',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      ALTER TABLE recurring_rules
      ADD COLUMN IF NOT EXISTS tax_relief_category VARCHAR(60) NOT NULL DEFAULT 'none',
      ADD COLUMN IF NOT EXISTS start_date DATE NOT NULL DEFAULT CURRENT_DATE,
      ADD COLUMN IF NOT EXISTS end_date DATE,
      ADD COLUMN IF NOT EXISTS alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
      ADD COLUMN IF NOT EXISTS is_custom_budget BOOLEAN NOT NULL DEFAULT FALSE;
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_recurring_user_status ON recurring_rules(user_id, status, next_run_date ASC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_recurring_due ON recurring_rules(status, auto_create, next_run_date ASC);');
    await client.query('COMMIT');
    console.log('Recurring module migration succeeded (recurring_rules).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runRecurringMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runRecurringMigration };
