/**
 * File: Database Creation Bootstrap Script
 * Creates tracker_system_db if it does not already exist in PostgreSQL.
 */

const { Client } = require('pg');
require('dotenv').config();

async function ensureDatabase() {
  const dbName = process.env.DB_NAME || 'tracker_system_db';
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
