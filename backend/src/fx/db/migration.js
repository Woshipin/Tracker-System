/**
 * 文件说明：多币种免费实时汇率缓存表迁移（fx_rates_cache，自动持久化最新免费汇率）
 */

const pool = require('../../config/db');

async function runFxMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    await client.query(`
      CREATE TABLE IF NOT EXISTS fx_rates_cache (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        base_currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        target_currency VARCHAR(10) NOT NULL,
        rate NUMERIC(14, 6) NOT NULL DEFAULT 1.000000,
        source VARCHAR(60) NOT NULL DEFAULT 'open_er_api',
        fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (base_currency, target_currency)
      );
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_fx_base_target ON fx_rates_cache(base_currency, target_currency);');
    await client.query('COMMIT');
    console.log('FX module migration succeeded (fx_rates_cache).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runFxMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runFxMigration };
