/**
 * 文件说明：系统基础字典表迁移（合并单一 categories 表并通过 module 区分 expense/income/friend，严格按 user_id 隔离）
 */

const pool = require('../../config/db');
const { LHDN_RELIEF_CATEGORIES } = require('../../reports/services/lhdn.constants');

const DEFAULT_EXPENSE_CATEGORIES = [
  'dining',
  'groceries',
  'transport',
  'utilities',
  'shopping',
  'health',
  'entertainment',
  'travel',
  'education',
  'other',
];

const DEFAULT_INCOME_CATEGORIES = [
  'salary',
  'sales',
  'freelance',
  'business',
  'investment',
  'rental',
  'bonus',
  'refund',
  'other',
];

const DEFAULT_FRIEND_CATEGORIES = [
  'friend',
  'family',
  'colleague',
  'classmate',
  'roommate',
  'business',
  'other',
];

const DEFAULT_PAYMENT_METHODS = [
  'cash',
  'card',
  'duitnow',
  'bank_transfer',
  'e_wallet',
  'other',
];

const DEFAULT_CURRENCIES = [
  { code: 'MYR', name: 'malaysian ringgit', symbol: 'RM' },
  { code: 'USD', name: 'us dollar', symbol: '$' },
  { code: 'SGD', name: 'singapore dollar', symbol: 'S$' },
  { code: 'EUR', name: 'euro', symbol: '€' },
  { code: 'GBP', name: 'british pound', symbol: '£' },
  { code: 'JPY', name: 'japanese yen', symbol: '¥' },
  { code: 'CNY', name: 'chinese yuan', symbol: '¥' },
  { code: 'THB', name: 'thai baht', symbol: '฿' },
  { code: 'AUD', name: 'australian dollar', symbol: 'A$' },
  { code: 'IDR', name: 'indonesian rupiah', symbol: 'Rp' },
];

// 为指定用户初始化全套系统默认字典数据（幂等）
async function seedDefaultMasterDataForUser(userId, dbClient = pool) {
  if (!userId) return;

  const categoryGroups = [
    { module: 'expense', items: DEFAULT_EXPENSE_CATEGORIES },
    { module: 'income', items: DEFAULT_INCOME_CATEGORIES },
    { module: 'friend', items: DEFAULT_FRIEND_CATEGORIES },
  ];

  for (const grp of categoryGroups) {
    for (const name of grp.items) {
      await dbClient.query(
        `INSERT INTO categories (user_id, name, module, is_system_default)
         SELECT $1::uuid, $2::varchar, $3::varchar, TRUE
         WHERE NOT EXISTS (
           SELECT 1 FROM categories
           WHERE user_id = $1::uuid AND LOWER(module) = LOWER($3::varchar) AND LOWER(name) = LOWER($2::varchar)
         )`,
        [userId, name, grp.module]
      );
    }
  }

  for (const name of DEFAULT_PAYMENT_METHODS) {
    await dbClient.query(
      `INSERT INTO payment_methods (user_id, name, is_system_default)
       SELECT $1::uuid, $2::varchar, TRUE
       WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE user_id = $1::uuid AND LOWER(name) = LOWER($2::varchar))`,
      [userId, name]
    );
  }

  for (const cur of DEFAULT_CURRENCIES) {
    await dbClient.query(
      `INSERT INTO currencies (user_id, code, name, symbol, is_system_default)
       SELECT $1::uuid, $2::varchar, $3::varchar, $4::varchar, TRUE
       WHERE NOT EXISTS (SELECT 1 FROM currencies WHERE user_id = $1::uuid AND UPPER(code) = UPPER($2::varchar))`,
      [userId, cur.code, cur.name, cur.symbol]
    );
  }

  const defaultTags = [
    { key: 'none', label: 'None (Non-Deductible)', annual_cap_myr: 0 },
    ...LHDN_RELIEF_CATEGORIES,
  ];
  for (const tag of defaultTags) {
    await dbClient.query(
      `INSERT INTO lhdn_tax_tags (user_id, tag_key, label, annual_cap_myr, is_system_default)
       SELECT $1::uuid, $2::varchar, $3::varchar, $4::numeric, TRUE
       WHERE NOT EXISTS (SELECT 1 FROM lhdn_tax_tags WHERE user_id = $1::uuid AND LOWER(tag_key) = LOWER($2::varchar))`,
      [userId, tag.key, tag.label, Number(tag.annual_cap_myr || 0)]
    );
  }
}

async function runMasterDataMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('DROP TABLE IF EXISTS total_taxes CASCADE;');

    // 1. 统一 categories 表（含 module 列区分 expense / income / friend）
    await client.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(60) NOT NULL,
        module VARCHAR(30) NOT NULL DEFAULT 'expense',
        is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 若旧版 categories 缺少 module 或列顺序未对齐，则无损重建
    const { rows: catCols } = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'categories' ORDER BY ordinal_position`
    );
    const expectedCatCols = ['id', 'user_id', 'name', 'module', 'is_system_default', 'created_at', 'updated_at'];
    const catAligned =
      catCols.length === expectedCatCols.length &&
      catCols.every((c, i) => c.column_name === expectedCatCols[i]);

    if (!catAligned) {
      const hasMod = catCols.some((c) => c.column_name === 'module');
      await client.query(`
        CREATE TABLE categories_aligned (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name VARCHAR(60) NOT NULL,
          module VARCHAR(30) NOT NULL DEFAULT 'expense',
          is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`
        INSERT INTO categories_aligned (id, user_id, name, module, is_system_default, created_at, updated_at)
        SELECT id, user_id, name, ${hasMod ? 'module' : "'expense'"}, is_system_default, created_at, updated_at
        FROM categories
        WHERE user_id IS NOT NULL;
      `);
      await client.query('DROP TABLE categories CASCADE;');
      await client.query('ALTER TABLE categories_aligned RENAME TO categories;');
    }

    // 2. 将旧版 income_categories / friend_categories 合并入 categories 并删除旧表
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='income_categories') THEN
          INSERT INTO categories (id, user_id, name, module, is_system_default, created_at, updated_at)
          SELECT id, user_id, name, 'income', is_system_default, created_at, updated_at
          FROM income_categories
          WHERE user_id IS NOT NULL
          ON CONFLICT DO NOTHING;
          DROP TABLE income_categories CASCADE;
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='friend_categories') THEN
          INSERT INTO categories (id, user_id, name, module, is_system_default, created_at, updated_at)
          SELECT id, user_id, name, 'friend', is_system_default, created_at, updated_at
          FROM friend_categories
          WHERE user_id IS NOT NULL
          ON CONFLICT DO NOTHING;
          DROP TABLE friend_categories CASCADE;
        END IF;
      END $$;
    `);

    await client.query('DROP INDEX IF EXISTS idx_categories_default_name;');
    await client.query('DROP INDEX IF EXISTS idx_categories_user_name;');
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_user_mod_name ON categories (user_id, LOWER(module), LOWER(name));');

    // 3. payment_methods 表
    await client.query(`
      CREATE TABLE IF NOT EXISTS payment_methods (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(60) NOT NULL,
        is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query('DROP INDEX IF EXISTS idx_payment_methods_default_name;');
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_methods_user_name ON payment_methods (user_id, LOWER(name));');

    // 4. currencies 表
    await client.query(`
      CREATE TABLE IF NOT EXISTS currencies (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code VARCHAR(10) NOT NULL,
        name VARCHAR(80) NOT NULL DEFAULT '',
        symbol VARCHAR(12) NOT NULL DEFAULT '',
        is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query('DROP INDEX IF EXISTS idx_currencies_default_code;');
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_currencies_user_code ON currencies (user_id, UPPER(code));');

    // 5. lhdn_tax_tags 表
    await client.query(`
      CREATE TABLE IF NOT EXISTS lhdn_tax_tags (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tag_key VARCHAR(60) NOT NULL,
        label VARCHAR(160) NOT NULL,
        annual_cap_myr NUMERIC(12, 2) NOT NULL DEFAULT 0,
        is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query('DROP INDEX IF EXISTS idx_lhdn_tags_default_key;');
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_lhdn_tags_user_key ON lhdn_tax_tags (user_id, LOWER(tag_key));');

    // 6. 为所有现有用户补全各自 user_id 下的默认数据
    const { rows: users } = await client.query('SELECT id FROM users');
    for (const u of users) {
      await seedDefaultMasterDataForUser(u.id, client);
    }

    await client.query('COMMIT');
    console.log('Master data migration succeeded (unified categories with module + payment_methods, currencies, lhdn_tax_tags).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runMasterDataMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { runMasterDataMigration, seedDefaultMasterDataForUser };
