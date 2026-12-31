/**
 * 文件说明：群组多人群账与最优债务简化模块数据库迁移（trip_groups、trip_group_members、trip_group_expenses、trip_settlements）
 */

const pool = require('../../config/db');

async function runGroupsMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    // 1. 群组 / 旅程主表
    await client.query(`
      CREATE TABLE IF NOT EXISTS trip_groups (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        group_name VARCHAR(160) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        trip_start_date DATE NOT NULL DEFAULT CURRENT_DATE,
        trip_end_date DATE,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. 群组成员表
    await client.query(`
      CREATE TABLE IF NOT EXISTS trip_group_members (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        group_id UUID NOT NULL REFERENCES trip_groups(id) ON DELETE CASCADE,
        member_name VARCHAR(120) NOT NULL,
        email VARCHAR(180) NOT NULL DEFAULT '',
        friend_id UUID REFERENCES friend_records(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 3. 群组消费记录表（支持多币种 + 参与分摊成员 JSON）
    await client.query(`
      CREATE TABLE IF NOT EXISTS trip_group_expenses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        group_id UUID NOT NULL REFERENCES trip_groups(id) ON DELETE CASCADE,
        paid_by_member_id UUID NOT NULL REFERENCES trip_group_members(id) ON DELETE CASCADE,
        title VARCHAR(180) NOT NULL,
        category VARCHAR(60) NOT NULL DEFAULT 'travel',
        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000,
        base_amount_myr NUMERIC(12, 2) NOT NULL DEFAULT 0,
        expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
        split_member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 4. 群组债务结算记录表
    await client.query(`
      CREATE TABLE IF NOT EXISTS trip_settlements (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        group_id UUID NOT NULL REFERENCES trip_groups(id) ON DELETE CASCADE,
        from_member_id UUID NOT NULL REFERENCES trip_group_members(id) ON DELETE CASCADE,
        to_member_id UUID NOT NULL REFERENCES trip_group_members(id) ON DELETE CASCADE,
        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      ALTER TABLE trip_groups
      ADD COLUMN IF NOT EXISTS total_budget NUMERIC(12, 2) NOT NULL DEFAULT 0;
    `);

    await client.query(`
      ALTER TABLE trip_group_expenses
      ADD COLUMN IF NOT EXISTS expense_end_date DATE,
      ADD COLUMN IF NOT EXISTS split_mode VARCHAR(20) NOT NULL DEFAULT 'equal',
      ADD COLUMN IF NOT EXISTS custom_splits JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS paid_member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS linked_expense_id UUID REFERENCES expense_record(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS payment_method VARCHAR(60) NOT NULL DEFAULT 'cash',
      ADD COLUMN IF NOT EXISTS expense_time VARCHAR(20) NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS tax_relief_category VARCHAR(60) NOT NULL DEFAULT 'none',
      ADD COLUMN IF NOT EXISTS original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS extra_charge_type VARCHAR(16) NOT NULL DEFAULT 'fixed',
      ADD COLUMN IF NOT EXISTS extra_charge_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS extra_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS document_image TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS entry_source VARCHAR(40) NOT NULL DEFAULT 'manual',
      ADD COLUMN IF NOT EXISTS items_line JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS converted_currency VARCHAR(10) NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS converted_exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS converted_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;
    `);

    await client.query(`
      ALTER TABLE trip_settlements
      ADD COLUMN IF NOT EXISTS expense_id UUID REFERENCES trip_group_expenses(id) ON DELETE CASCADE;
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_trip_groups_user ON trip_groups(user_id, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_trip_members_group ON trip_group_members(group_id);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_trip_expenses_group ON trip_group_expenses(group_id, expense_date DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_trip_settlements_group ON trip_settlements(group_id, settled_at DESC);');

    await client.query('COMMIT');
    console.log('Groups module migration succeeded (trip_groups, members, expenses, settlements).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runGroupsMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runGroupsMigration };
