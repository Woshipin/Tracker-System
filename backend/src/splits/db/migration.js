/**
 * 文件说明：好友分账模块数据库迁移（expense_splits，支持整单支付与多明细行支付，状态为 paid/unpaid）
 */

const pool = require('../../config/db');

async function runSplitsMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 创建好友分账主表（全小写字段名与枚举值，UUID 主键）
    await client.query(`
      CREATE TABLE IF NOT EXISTS expense_splits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        expense_id UUID NOT NULL REFERENCES expense_record(id) ON DELETE CASCADE,
        owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        friend_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        friend_record_id UUID REFERENCES friend_records(id) ON DELETE SET NULL,
        friend_name VARCHAR(150) NOT NULL DEFAULT '',
        items_name VARCHAR(200) NOT NULL DEFAULT '',
        category VARCHAR(60) NOT NULL DEFAULT 'other',
        payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
        payment_time VARCHAR(20) NOT NULL DEFAULT TO_CHAR(NOW(), 'HH24:MI:SS'),
        original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        payment_method VARCHAR(60) NOT NULL DEFAULT 'cash',
        status VARCHAR(30) NOT NULL DEFAULT 'unpaid',
        split_mode VARCHAR(20) NOT NULL DEFAULT 'items',
        items_line JSONB NOT NULL DEFAULT '[]'::jsonb,
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        payment_note TEXT NOT NULL DEFAULT '',
        paid_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 兼容升级旧表结构
    await client.query(`ALTER TABLE expense_splits ALTER COLUMN friend_user_id DROP NOT NULL;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS friend_record_id UUID REFERENCES friend_records(id) ON DELETE SET NULL;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS friend_name VARCHAR(150) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS items_name VARCHAR(200) NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS category VARCHAR(60) NOT NULL DEFAULT 'other';`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS payment_date DATE NOT NULL DEFAULT CURRENT_DATE;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS payment_time VARCHAR(20) NOT NULL DEFAULT '00:00:00';`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS original_total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS total_tax NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS total_price NUMERIC(12, 2) NOT NULL DEFAULT 0;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS payment_method VARCHAR(60) NOT NULL DEFAULT 'cash';`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS split_mode VARCHAR(20) NOT NULL DEFAULT 'items';`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS items_line JSONB NOT NULL DEFAULT '[]'::jsonb;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS unsplit_original_total_price NUMERIC(12, 2);`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS unsplit_total_tax NUMERIC(12, 2);`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS unsplit_total_price NUMERIC(12, 2);`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS split_divisor INT NOT NULL DEFAULT 1;`);
    await client.query(`ALTER TABLE expense_splits ADD COLUMN IF NOT EXISTS share_token VARCHAR(64);`);
    await client.query(`UPDATE expense_splits SET share_token = encode(gen_random_bytes(16), 'hex') WHERE share_token IS NULL OR share_token = '';`);
    await client.query(`
      UPDATE expense_splits sp
      SET items_name = LOWER(e.item_name)
      FROM expense_record e
      WHERE sp.expense_id = e.id AND (sp.items_name IS NULL OR sp.items_name = '' OR sp.items_name = 'undefined');
    `);
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_splits_share_token ON expense_splits(share_token);');

    // 2. 百万级查询与 7 天逾期未付款快速检索索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_splits_owner_status ON expense_splits(owner_user_id, status, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_splits_friend_status ON expense_splits(friend_user_id, status, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_splits_expense ON expense_splits(expense_id);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_splits_friend_name_trgm ON expense_splits USING gin (friend_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_splits_items_name_trgm ON expense_splits USING gin (items_name gin_trgm_ops);');

    await client.query('COMMIT');
    console.log('Splits module migration succeeded (expense_splits).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runSplitsMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runSplitsMigration };
