/**
 * 文件说明：收入模块数据库迁移（income_records 与 income_items 明细行，全小写字段与百万级索引）
 */

const pool = require('../../config/db');

async function runIncomeMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 创建收入主表（UUID 主键，支持多商品销售明细汇总）
    await client.query(`
      CREATE TABLE IF NOT EXISTS income_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        income_name VARCHAR(200) NOT NULL DEFAULT '',
        category VARCHAR(60) NOT NULL DEFAULT 'salary',
        reference VARCHAR(120) NOT NULL DEFAULT '',
        income_date DATE NOT NULL DEFAULT CURRENT_DATE,
        income_time VARCHAR(20) NOT NULL DEFAULT TO_CHAR(NOW(), 'HH24:MI:SS'),
        original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        source VARCHAR(40) NOT NULL DEFAULT 'manual',
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 兼容升级旧表字段
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS income_name VARCHAR(200) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS reference VARCHAR(120) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS income_time VARCHAR(20) NOT NULL DEFAULT '00:00:00';`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS source VARCHAR(40) NOT NULL DEFAULT 'manual';`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000;`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS base_amount_myr NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`UPDATE income_records SET base_amount_myr = total_amount WHERE base_amount_myr = 0 AND total_amount > 0;`);
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='income_records' AND column_name='source_name') THEN
          ALTER TABLE income_records ALTER COLUMN source_name SET DEFAULT '';
          ALTER TABLE income_records ALTER COLUMN source_name DROP NOT NULL;
        END IF;
      END $$;
    `);

    // 2. 创建收入明细行表（支持销售多个产品：items_name, quantity, original_price, tax, total_price）
    await client.query(`
      CREATE TABLE IF NOT EXISTS income_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        income_id UUID NOT NULL REFERENCES income_records(id) ON DELETE CASCADE,
        items_name VARCHAR(200) NOT NULL DEFAULT '',
        quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
        original_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 3. 建立百万级查询复合索引与 GIN 全文索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_user_date ON income_records(user_id, income_date DESC, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_user_cat ON income_records(user_id, category);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_name_trgm ON income_records USING gin (income_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_ref_trgm ON income_records USING gin (reference gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_items_income ON income_items(income_id);');

    await client.query('COMMIT');
    console.log('Income module migration succeeded (income_records, income_items).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runIncomeMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runIncomeMigration };
