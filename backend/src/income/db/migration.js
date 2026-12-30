/**
 * 文件说明：收入模块数据库迁移（income_records 与 income_items，字段与前端表单顺序 100% 一致，created_at/updated_at 在最后，item_name 单数、quantity 为 integer）
 */

const pool = require('../../config/db');

async function runIncomeMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 若表不存在，按标准顺序新建（id 在前，created_at / updated_at 在最后）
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

    await client.query(`
      CREATE TABLE IF NOT EXISTS income_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        income_id UUID NOT NULL REFERENCES income_records(id) ON DELETE CASCADE,
        item_name VARCHAR(200) NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL DEFAULT 1,
        unit_price NUMERIC(12, 2),
        original_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
        total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. 检测列顺序与旧列名，若不一致则事务重建并无损迁移数据
    const { rows: incCols } = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'income_records' ORDER BY ordinal_position`
    );
    const { rows: itemCols } = await client.query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'income_items' ORDER BY ordinal_position`
    );

    const expectedIncOrder = [
      'id', 'user_id', 'income_name', 'category', 'reference', 'date', 'time',
      'total_amount', 'original_total_price', 'total_tax', 'currency', 'notes',
      'document_image', 'entry_source', 'exchange_rate', 'base_amount_myr', 'created_at', 'updated_at',
    ];
    const expectedItemOrder = [
      'id', 'income_id', 'item_name', 'quantity', 'unit_price', 'original_price', 'tax', 'total_price', 'created_at',
    ];

    const incMatches =
      incCols.length === expectedIncOrder.length &&
      incCols.every((c, i) => c.column_name === expectedIncOrder[i]);
    const itemMatches =
      itemCols.length === expectedItemOrder.length &&
      itemCols.every((c, i) => c.column_name === expectedItemOrder[i]) &&
      itemCols.find((c) => c.column_name === 'quantity')?.data_type === 'integer';

    if (!incMatches || !itemMatches) {
      const incSet = new Set(incCols.map((c) => c.column_name));
      const itemSet = new Set(itemCols.map((c) => c.column_name));

      const dateExpr = incSet.has('date') ? 'date' : incSet.has('income_date') ? 'income_date' : 'CURRENT_DATE';
      const timeExpr = incSet.has('time') ? 'time' : incSet.has('income_time') ? 'income_time' : "'00:00:00'";
      const srcExpr = incSet.has('entry_source')
        ? "LOWER(REPLACE(entry_source, ' ', '_'))"
        : incSet.has('source')
          ? "LOWER(REPLACE(source, ' ', '_'))"
          : "'manual'";
      const itemNameExpr = itemSet.has('item_name')
        ? 'item_name'
        : itemSet.has('items_name')
          ? 'items_name'
          : "''";
      const docImgExpr = incSet.has('document_image') ? 'document_image' : "''";
      const unitPriceExpr = itemSet.has('unit_price') ? 'unit_price' : 'original_price';

      await client.query(`
        CREATE TABLE income_records_aligned (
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
          entry_source VARCHAR(40) NOT NULL DEFAULT 'manual',
          exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000,
          base_amount_myr NUMERIC(12, 2) NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        INSERT INTO income_records_aligned (
          id, user_id, income_name, category, reference, date, time,
          total_amount, original_total_price, total_tax, currency, notes,
          document_image, entry_source, exchange_rate, base_amount_myr, created_at, updated_at
        )
        SELECT
          id, user_id, income_name, category, reference, ${dateExpr}, ${timeExpr},
          total_amount, original_total_price, total_tax, currency, notes,
          ${docImgExpr}, ${srcExpr}, exchange_rate,
          CASE WHEN base_amount_myr = 0 AND total_amount > 0 THEN total_amount ELSE base_amount_myr END,
          created_at, updated_at
        FROM income_records;
      `);

      await client.query(`
        CREATE TABLE income_items_aligned (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          income_id UUID NOT NULL REFERENCES income_records_aligned(id) ON DELETE CASCADE,
          item_name VARCHAR(200) NOT NULL DEFAULT '',
          quantity INTEGER NOT NULL DEFAULT 1,
          unit_price NUMERIC(12, 2),
          original_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
          tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
          total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        INSERT INTO income_items_aligned (
          id, income_id, item_name, quantity, unit_price, original_price, tax, total_price, created_at
        )
        SELECT
          id, income_id, ${itemNameExpr}, GREATEST(1, ROUND(quantity))::integer,
          ${unitPriceExpr}, original_price, tax, total_price, created_at
        FROM income_items;
      `);

      await client.query('DROP TABLE income_items CASCADE;');
      await client.query('DROP TABLE income_records CASCADE;');
      await client.query('ALTER TABLE income_records_aligned RENAME TO income_records;');
      await client.query('ALTER TABLE income_items_aligned RENAME TO income_items;');
      await client.query(
        'ALTER TABLE income_items DROP CONSTRAINT IF EXISTS income_items_income_id_fkey;'
      );
      await client.query(
        'ALTER TABLE income_items ADD CONSTRAINT income_items_income_id_fkey FOREIGN KEY (income_id) REFERENCES income_records(id) ON DELETE CASCADE;'
      );
    }

    // 3. 建立百万级查询复合索引与 GIN 全文索引
    await client.query(`ALTER TABLE income_records ADD COLUMN IF NOT EXISTS document_image TEXT NOT NULL DEFAULT '';`);
    await client.query(`ALTER TABLE income_items ADD COLUMN IF NOT EXISTS unit_price NUMERIC(12, 2);`);
    await client.query('DROP INDEX IF EXISTS idx_income_user_date;');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_user_date ON income_records(user_id, date DESC, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_user_cat ON income_records(user_id, category);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_name_trgm ON income_records USING gin (income_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_ref_trgm ON income_records USING gin (reference gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_income_items_income ON income_items(income_id);');

    await client.query('COMMIT');
    console.log('Income module migration succeeded (income_records, income_items aligned).');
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
