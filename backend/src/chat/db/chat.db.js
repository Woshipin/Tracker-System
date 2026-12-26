/**
 * 文件说明：AI 聊天记录数据库操作层（将全部 AI 对话会话与消息持久化至 PostgreSQL）
 */

const pool = require('../../config/db');

// 1. 查询用户的 AI 聊天会话列表（最新活跃置顶）
async function listUserSessions(userId, limit = 30) {
  const { rows } = await pool.query(
    `SELECT id, user_id, title, created_at, updated_at
     FROM ai_chat_sessions
     WHERE user_id = $1
     ORDER BY updated_at DESC
     LIMIT $2`,
    [userId, Math.min(Math.max(Number(limit) || 30, 1), 100)]
  );
  return rows;
}

// 2. 新建 AI 聊天会话并插入热情拟人化自我介绍欢迎消息
async function createSession(userId, title = 'New Conversation', welcomeMessage = '') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sessRes = await client.query(
      `INSERT INTO ai_chat_sessions (user_id, title)
       VALUES ($1, $2)
       RETURNING *`,
      [userId, String(title || 'New Conversation').slice(0, 160)]
    );
    const session = sessRes.rows[0];

    const greeting =
      welcomeMessage ||
      '你好呀！我是小追 (Aria)，你的 Tracker System 专属智能财务助手 ✨ 今天能为你做什么呢？不管是帮你批量添加支出、记录收入、分析仪表盘数据、标记好友分账，还是管理支付卡与查看通知，都可以直接告诉我哦！';

    const welcomeRes = await client.query(
      `INSERT INTO ai_chat_messages (session_id, user_id, role, content)
       VALUES ($1, $2, 'assistant', $3)
       RETURNING *`,
      [session.id, userId, greeting]
    );
    await client.query('COMMIT');
    return { ...session, messages: [welcomeRes.rows[0]] };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 3. 按 UUID 查询归属该用户的会话
async function findSessionById(sessionId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM ai_chat_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
    [sessionId, userId]
  );
  return rows[0] || null;
}

// 4. 查询某会话的全部聊天消息（以及批量查询多个会话消息以消除 1+N 查询）
async function listSessionMessages(sessionId, userId, limit = 200) {
  const { rows } = await pool.query(
    `SELECT id, session_id, role, content, created_at
     FROM ai_chat_messages
     WHERE session_id = $1 AND user_id = $2
     ORDER BY created_at ASC
     LIMIT $3`,
    [sessionId, userId, limit]
  );
  return rows;
}

async function listMessagesForSessions(sessionIds, userId) {
  if (!Array.isArray(sessionIds) || sessionIds.length === 0) return new Map();
  const { rows } = await pool.query(
    `SELECT id, session_id, role, content, created_at
     FROM ai_chat_messages
     WHERE user_id = $1 AND session_id = ANY($2::uuid[])
     ORDER BY created_at ASC`,
    [userId, sessionIds]
  );
  const bySess = new Map();
  for (const m of rows) {
    if (!bySess.has(m.session_id)) bySess.set(m.session_id, []);
    bySess.get(m.session_id).push(m);
  }
  return bySess;
}

// 5. 追加单条聊天消息并更新会话标题和活跃时间
async function appendMessage({ sessionId, userId, role, content, updateTitleIfDefault = '' }) {
  const { rows } = await pool.query(
    `INSERT INTO ai_chat_messages (session_id, user_id, role, content)
     VALUES ($1, $2, $3, $4)
     RETURNING id, session_id, role, content, created_at`,
    [sessionId, userId, role, content]
  );

  if (updateTitleIfDefault) {
    await pool.query(
      `UPDATE ai_chat_sessions
       SET title = CASE WHEN title IN ('New Conversation', 'Welcome Financial Check') THEN $1 ELSE title END,
           updated_at = NOW()
       WHERE id = $2 AND user_id = $3`,
      [String(updateTitleIfDefault).slice(0, 60), sessionId, userId]
    );
  } else {
    await pool.query(
      'UPDATE ai_chat_sessions SET updated_at = NOW() WHERE id = $1 AND user_id = $2',
      [sessionId, userId]
    );
  }
  return rows[0];
}

// 6. 删除 AI 聊天会话（级联删除关联消息）
async function deleteSession(sessionId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM ai_chat_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, userId]
  );
  return rowCount > 0;
}

module.exports = {
  listUserSessions,
  createSession,
  findSessionById,
  listSessionMessages,
  listMessagesForSessions,
  appendMessage,
  deleteSession,
};
