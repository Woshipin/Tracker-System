/**
 * 文件说明：通知中心模块数据库迁移（notifications，最新记录置顶与百万级索引）
 */

const pool = require('../../config/db');

async function runNotificationsMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    await client.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(50) NOT NULL DEFAULT 'system',
        title VARCHAR(180) NOT NULL,
        message TEXT NOT NULL,
        related_id VARCHAR(120) NOT NULL DEFAULT '',
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_notifications_title_trgm ON notifications USING gin (title gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_notifications_msg_trgm ON notifications USING gin (message gin_trgm_ops);');

    await client.query('COMMIT');
    console.log('Notifications module migration succeeded (notifications).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runNotificationsMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runNotificationsMigration };
