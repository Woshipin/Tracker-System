/**
 * 文件说明：PostgreSQL 数据库自动创建引导脚本（若 tracker_system_db 不存在则安全初始化）
 */

const path = require('path');
const { Client } = require('pg');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });

// 1. 校验数据库名称合法性并自动创建目标数据库（云端 Neon DATABASE_URL 已预建库则跳过）
async function ensureDatabase() {
  if ((process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.PGBOUNCER_URL || '').trim()) {
    console.log('Cloud DATABASE_URL detected; skipping local CREATE DATABASE.');
    return;
  }
  const dbName = String(process.env.DB_NAME || 'tracker_system_db').trim();
  if (!/^[a-zA-Z0-9_]{1,63}$/.test(dbName)) {
    throw new Error(`Invalid DB_NAME "${dbName}". Only letters, numbers, and underscores are allowed.`);
  }

  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    database: 'postgres',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD ?? '',
  });

  await client.connect();
  try {
    const check = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (check.rowCount === 0) {
      await client.query(`CREATE DATABASE "${dbName}"`);
      console.log(`Database "${dbName}" created successfully.`);
    } else {
      console.log(`Database "${dbName}" already exists.`);
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  ensureDatabase()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Failed to ensure database:', err.message);
      process.exit(1);
    });
}

module.exports = { ensureDatabase };
