/**
 * 文件说明：支出模块数据库迁移（expenses 与 expense_items，全小写字段与百万级查询索引）
 */

const pool = require('../../config/db');

async function runExpensesMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 创建支出主表（UUID 主键，所有字段名与枚举值均为小写）
    await client.query(`
      CREATE TABLE IF NOT EXISTS expenses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        items_name VARCHAR(200) NOT NULL DEFAULT '',
        category VARCHAR(60) NOT NULL DEFAULT 'other',
        expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
        expense_time VARCHAR(20) NOT NULL DEFAULT TO_CHAR(NOW(), 'HH24:MI:SS'),
        original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        payment_method VARCHAR(60) NOT NULL DEFAULT 'cash',
        source VARCHAR(40) NOT NULL DEFAULT 'manual',
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 兼容升级旧列结构（安全补充新字段，不会报错）
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS items_name VARCHAR(200) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS expense_time VARCHAR(20) NOT NULL DEFAULT '00:00:00';`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_method VARCHAR(60) NOT NULL DEFAULT 'cash';`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source VARCHAR(40) NOT NULL DEFAULT 'manual';`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000;`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS base_amount_myr NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS tax_relief_category VARCHAR(60) NOT NULL DEFAULT 'none';`);
    await client.query(`UPDATE expenses SET base_amount_myr = total_price WHERE base_amount_myr = 0 AND total_price > 0;`);

    // 若旧列存在且仍带 NOT NULL 约束，放宽旧列以便新代码只写新小写字段
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='expenses' AND column_name='merchant_name') THEN
          ALTER TABLE expenses ALTER COLUMN merchant_name SET DEFAULT '';
          ALTER TABLE expenses ALTER COLUMN merchant_name DROP NOT NULL;
        END IF;
      END $$;
    `);

    // 2. 创建支出明细行表（items line：items_name, quantity, original_price, tax, total_price）
    await client.query(`
      CREATE TABLE IF NOT EXISTS expense_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
        items_name VARCHAR(200) NOT NULL DEFAULT '',
        quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
        original_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS items_name VARCHAR(200) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS original_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS tax NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_items ADD COLUMN IF NOT EXISTS total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='expense_items' AND column_name='item_name') THEN
          ALTER TABLE expense_items ALTER COLUMN item_name SET DEFAULT '';
          ALTER TABLE expense_items ALTER COLUMN item_name DROP NOT NULL;
        END IF;
      END $$;
    `);

    // 3. 创建百万级数据复合索引（含 Keyset Cursor 游标索引、LHDN 税务标签索引与全文搜索索引）
    await client.query('CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses(user_id, expense_date DESC, created_at DESC, id DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expenses_user_cat ON expenses(user_id, category);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expenses_user_tax ON expenses(user_id, tax_relief_category, expense_date DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expenses_user_pm ON expenses(user_id, payment_method);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expenses_items_name_trgm ON expenses USING gin (items_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_expense_items_expense ON expense_items(expense_id);');

    await client.query('COMMIT');
    console.log('Expenses module migration succeeded (expenses, expense_items).');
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
