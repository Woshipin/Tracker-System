/**
 * 文件说明：认证模块数据库迁移（users、refresh_tokens 含 1 小时活跃时间戳、password_resets、ai_usage_logs）
 */

const pool = require('../../config/db');
const bcrypt = require('bcryptjs');

async function runAuthMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 用户表（全 UUID 主键）
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name VARCHAR(120) NOT NULL,
        username VARCHAR(60) UNIQUE NOT NULL,
        email VARCHAR(180) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(30) NOT NULL DEFAULT 'normal_user',
        phone VARCHAR(50) NOT NULL DEFAULT '',
        duitnow_id VARCHAR(80) NOT NULL DEFAULT '',
        currency VARCHAR(10) NOT NULL DEFAULT 'MYR',
        status VARCHAR(30) NOT NULL DEFAULT 'Active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS duitnow_id VARCHAR(80) NOT NULL DEFAULT '';");

    // 2. Refresh Token 会话表（记录 last_activity_at 用于 1 小时无操作自动登出）
    await client.query(`
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL,
        last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(
      'ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW();'
    );
    await client.query(
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_quota_override INTEGER;'
    );

    // 3. 密码重置验证码表（含 failed_attempts 暴力破解锁定计数）
    await client.query(`
      CREATE TABLE IF NOT EXISTS password_resets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        email VARCHAR(180) NOT NULL,
        reset_code_hash VARCHAR(255) NOT NULL,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        expires_at TIMESTAMPTZ NOT NULL,
        used BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(
      'ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0;'
    );

    // 4. AI 使用量记录表（按月统计）
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        feature_type VARCHAR(50) NOT NULL,
        billing_month VARCHAR(10) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 5. 百万级用户检索与高并发会话索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_fullname_trgm ON users USING gin (full_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_email_trgm ON users USING gin (email gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id, revoked);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets(email);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_ai_usage_user_month ON ai_usage_logs(user_id, billing_month);');

    // 6. 仅初始化唯一必备的系统超级管理员账号 pin1（全小写 pin1 / pin1@gmail.com）
    const defaultPasswordHash = await bcrypt.hash('Pin@776253', 10);
    const exists = await client.query(
      "SELECT id FROM users WHERE LOWER(email) = 'pin1@gmail.com' OR LOWER(username) = 'pin1' LIMIT 1"
    );
    if (exists.rowCount === 0) {
      await client.query(
        `INSERT INTO users (full_name, username, email, password_hash, role, phone, currency, status)
         VALUES ('pin1', 'pin1', 'pin1@gmail.com', $1, 'superadmin', '+60 12-776 2531', 'MYR', 'Active')`,
        [defaultPasswordHash]
      );
    } else {
      await client.query(
        "UPDATE users SET full_name = 'pin1', username = 'pin1', email = 'pin1@gmail.com', role = 'superadmin', password_hash = $1, status = 'Active', updated_at = NOW() WHERE id = $2",
        [defaultPasswordHash, exists.rows[0].id]
      );
    }

    await client.query('COMMIT');
    console.log('Auth module migration succeeded (users, refresh_tokens, password_resets, ai_usage_logs).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runAuthMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runAuthMigration };
