/**
 * 文件说明：支出模块数据库迁移（expense_record 与 expense_items，字段名称与前端表单顺序 100% 一致，created_at/updated_at 在最后）
 */

const pool = require('../../config/db');

async function runExpensesMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 0. 若旧表 expenses 存在而 expense_record 不存在，无损重命名为 expense_record
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='expenses')
           AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='expense_record') THEN
          ALTER TABLE expenses RENAME TO expense_record;
        END IF;
      END $$;
    `);

    // 1. 若表不存在，按标准顺序新建 expense_record（id 在前，item_name 在 category 前，created_at / updated_at 在最后）
    await client.query(`
      CREATE TABLE IF NOT EXISTS expense_record (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_name VARCHAR(200) NOT NULL DEFAULT '',
        category VARCHAR(60) NOT NULL DEFAULT 'other',
        payment_method VARCHAR(60) NOT NULL DEFAULT 'cash',
        date DATE NOT NULL DEFAULT CURRENT_DATE,
        time VARCHAR(20) NOT NULL DEFAULT TO_CHAR(NOW(), 'HH24:MI:SS'),
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        tax_relief_category VARCHAR(60) NOT NULL DEFAULT 'none',
        original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
        total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        extra_charge_type VARCHAR(16) NOT NULL DEFAULT 'fixed',
        extra_charge_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
        extra_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        document_image TEXT NOT NULL DEFAULT '',
        entry_source VARCHAR(40) NOT NULL DEFAULT 'manual',
        exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000,
        base_amount_myr NUMERIC(12, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS expense_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        expense_id UUID NOT NULL REFERENCES expense_record(id) ON DELETE CASCADE,
        item_name VARCHAR(200) NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL DEFAULT 1,
        unit_price NUMERIC(12, 2),
        original_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        apply_tax BOOLEAN NOT NULL DEFAULT TRUE,
        apply_extra_charge BOOLEAN NOT NULL DEFAULT TRUE,
        owner_friend_id UUID REFERENCES friend_records(id) ON DELETE SET NULL,
        owner_name VARCHAR(120) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 若之前同时存在 expenses 与 expense_record，删除残留旧 expenses 表
    await client.query('DROP TABLE IF EXISTS expenses CASCADE;');

    // 1b. 无损增量字段（税率 %、Extra Charge 百分比/固定金额、明细行归属好友）并安全迁移后删除旧的 service_charge / other_charges 字段
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS extra_charge_type VARCHAR(16) NOT NULL DEFAULT 'fixed';`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS extra_charge_value NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS extra_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS document_image TEXT NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS converted_currency VARCHAR(10) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS converted_exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_record ADD COLUMN IF NOT EXISTS converted_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='expense_record' AND column_name='service_charge') THEN
          UPDATE expense_record
          SET extra_charge_amount = CASE WHEN extra_charge_amount = 0 THEN COALESCE(service_charge, 0) + COALESCE(other_charges, 0) ELSE extra_charge_amount END,
              extra_charge_type = CASE WHEN COALESCE(service_charge_rate, 0) > 0 AND extra_charge_value = 0 THEN 'percent' ELSE extra_charge_type END,
              extra_charge_value = CASE WHEN extra_charge_value = 0 THEN (CASE WHEN COALESCE(service_charge_rate, 0) > 0 THEN service_charge_rate ELSE COALESCE(service_charge, 0) + COALESCE(other_charges, 0) END) ELSE extra_charge_value END;
        END IF;
      END $$;
    `);
    await client.query(`ALTER TABLE expense_record DROP COLUMN IF EXISTS service_charge_rate;`);
    await client.query(`ALTER TABLE expense_record DROP COLUMN IF EXISTS service_charge;`);
    await client.query(`ALTER TABLE expense_record DROP COLUMN IF EXISTS other_charges;`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS unit_price NUMERIC(12, 2);`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS apply_tax BOOLEAN NOT NULL DEFAULT TRUE;`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS apply_extra_charge BOOLEAN NOT NULL DEFAULT TRUE;`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS owner_friend_id UUID REFERENCES friend_records(id) ON DELETE SET NULL;`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS owner_name VARCHAR(120) NOT NULL DEFAULT '';`);

    // 2. 创建百万级数据复合索引（含 Keyset Cursor 游标索引、LHDN 税务标签索引与全文搜索索引）
    await client.query('DROP INDEX IF EXISTS idx_expenses_user_date;');
    await client.query('DROP INDEX IF EXISTS idx_expenses_user_cat;');
    await client.query('DROP INDEX IF EXISTS idx_expenses_user_tax;');
    await client.query('DROP INDEX IF EXISTS idx_expenses_user_pm;');
    await client.query('DROP INDEX IF EXISTS idx_expenses_item_name_trgm;');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_record_user_date ON expense_record(user_id, date DESC, created_at DESC, id DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_record_user_cat ON expense_record(user_id, category);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_record_user_tax ON expense_record(user_id, tax_relief_category, date DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_record_user_pm ON expense_record(user_id, payment_method);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_record_item_name_trgm ON expense_record USING gin (item_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_items_expense ON expense_items(expense_id);');

    await client.query('COMMIT');
    console.log('Expenses module migration succeeded (expense_record, expense_items).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runExpensesMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runExpensesMigration };
