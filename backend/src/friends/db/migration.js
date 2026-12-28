/**
 * 文件说明：好友记录模块数据库迁移（friend_records，全 UUID 主键与百万级检索索引）
 */

const pool = require('../../config/db');

async function runFriendsMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 创建好友记录表（每次 Add 或 Edit 自动记录 record_date 与 record_time）
    await client.query(`
      CREATE TABLE IF NOT EXISTS friend_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        linked_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        friend_name VARCHAR(150) NOT NULL DEFAULT '',
        category VARCHAR(60) NOT NULL DEFAULT 'friend',
        status VARCHAR(30) NOT NULL DEFAULT 'active',
        email VARCHAR(180) NOT NULL DEFAULT '',
        phone VARCHAR(50) NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        record_date DATE NOT NULL DEFAULT CURRENT_DATE,
        record_time VARCHAR(20) NOT NULL DEFAULT TO_CHAR(NOW(), 'HH24:MI:SS'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. 创建百万级数据复合索引与模糊搜索索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_friends_user_date ON friend_records(user_id, record_date DESC, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_friends_user_status ON friend_records(user_id, status);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_friends_user_cat ON friend_records(user_id, category);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_friends_name_trgm ON friend_records USING gin (friend_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_friends_email_trgm ON friend_records USING gin (email gin_trgm_ops);');

    await client.query('COMMIT');
    console.log('Friends module migration succeeded (friend_records).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runFriendsMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runFriendsMigration };
