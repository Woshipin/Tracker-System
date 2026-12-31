/**
 * 文件说明：收入模块数据库迁移（仅保留 income_records 主表，已彻底移除不再使用的 income_items 明细表）
 */

const pool = require('../../config/db');

async function runIncomeMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 若表不存在，按标准顺序新建 income_records
    await client.query(`
      CREATE TABLE IF NOT EXISTS income_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        income_name VARCHAR(200) NOT NULL DEFAULT '',
        category VARCHAR(60) NOT NULL DEFAULT 'salary',
        reference VARCHAR(120) NOT NULL DEFAULT '',
        date DATE NOT NULL DEFAULT CURRENT_DATE,
        time VARCHAR(20) NOT NULL DEFAULT TO_CHAR(NOW(), 'HH24:MI:SS'),
        total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        notes TEXT NOT NULL DEFAULT '',
        document_image TEXT NOT NULL DEFAULT '',
        entry_source VARCHAR(40) NOT NULL DEFAULT 'manual',
        exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000,
        base_amount_myr NUMERIC(12, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. 删除已不再使用的 income_items 子表，保持数据库干净一致
    await client.query('DROP TABLE IF EXISTS income_items CASCADE;');
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS document_image TEXT NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS converted_currency VARCHAR(10) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS converted_exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS converted_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);

    // 3. 建立百万级查询复合索引与 GIN 全文索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_user_date ON income_records(user_id, date DESC, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_user_cat ON income_records(user_id, category);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_name_trgm ON income_records USING gin (income_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_ref_trgm ON income_records USING gin (reference gin_trgm_ops);');

    await client.query('COMMIT');
    console.log('Income module migration succeeded (income_records clean, income_items dropped).');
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
