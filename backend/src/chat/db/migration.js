/**
 * 文件说明：AI 聊天记录与数据飞轮模块数据库迁移（ai_chat_sessions、ai_chat_messages、ai_chat_feedback、ai_training_samples、ai_user_memories，全 UUID 持久化存储）
 */

const pool = require('../../config/db');

async function runChatMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    // 1. AI 聊天会话表
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_chat_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(180) NOT NULL DEFAULT 'New Conversation',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. AI 聊天消息明细表（落库前强制脱敏完整卡号与 CVV）
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_chat_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id UUID NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 3. 用户对 AI 回复的 👍/👎 质量反馈表（用于持续追踪回答质量与数据飞轮）
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_chat_feedback (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        message_id UUID NOT NULL REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
        session_id UUID NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rating VARCHAR(10) NOT NULL CHECK (rating IN ('up', 'down')),
        reason VARCHAR(160) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (message_id, user_id)
      );
    `);

    // 4. 经过自动 PII 脱敏的候选微调样本表（需管理员审核为 approved 后才可合并入训练集，防数据投毒）
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_training_samples (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        source_message_id UUID UNIQUE REFERENCES ai_chat_messages(id) ON DELETE SET NULL,
        category VARCHAR(80) NOT NULL DEFAULT 'user_feedback',
        language VARCHAR(10) NOT NULL DEFAULT 'en',
        redacted_prompt TEXT NOT NULL,
        redacted_reply TEXT NOT NULL,
        rating VARCHAR(10) NOT NULL DEFAULT 'up',
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 5. 严格按 user_id 隔离的用户个人习惯记忆表（不跨用户共享，实时提升 AI 记账与语言贴合度）
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_user_memories (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
        default_payment_method VARCHAR(30) NOT NULL DEFAULT 'card',
        frequent_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
        frequent_friends JSONB NOT NULL DEFAULT '[]'::jsonb,
        allow_training_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 6. 高性能查询索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_user ON ai_chat_sessions(user_id, updated_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_session ON ai_chat_messages(session_id, created_at ASC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user ON ai_chat_messages(user_id, created_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_ai_chat_feedback_session ON ai_chat_feedback(session_id, user_id);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_ai_training_samples_status ON ai_training_samples(status, created_at DESC);');

    await client.query('COMMIT');
    console.log('AI Chat & Data Flywheel migration succeeded (5 tables ready).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runChatMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runChatMigration };
