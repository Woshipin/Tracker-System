/**
 * 文件说明：AI 聊天记录、反馈数据飞轮与隔离用户习惯记忆数据库操作层
 * 所有聊天内容在写入数据库前强制脱敏银行卡号与 CVV；候选训练样本强制做 PII 脱敏并默认 pending 待人工审核。
 */

const pool = require('../../config/db');

// 1. 聊天落库前强制脱敏完整卡号与 CVV（防止用户在对话中输入支付卡敏感信息被明文落库）
function redactChatSensitiveText(text) {
  if (!text) return '';
  return String(text)
    .replace(/\b(?:\d[ -]?){13,19}\b/g, '•••• •••• •••• [REDACTED]')
    .replace(/\b(cvv|cvc)\s*[:：=]?\s*\d{3,4}\b/gi, '$1 [REDACTED]')
    .replace(/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/g, '[REDACTED_HASH]');
}

// 2. 候选训练样本强制 PII 脱敏（隐藏邮箱、手机号、UUID、卡号、CVV）
function redactPiiForTraining(text) {
  return redactChatSensitiveText(text)
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]')
    .replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, '[UUID]')
    .replace(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?){2,3}\d{3,4}/g, '[PHONE]');
}

function detectSampleLanguage(text) {
  const s = String(text || '');
  if (/[\u4e00-\u9fff]/.test(s)) return 'zh';
  if (/\b(?:saya|tolong|perbelanjaan|pendapatan|bajet|rakan|cukai|semalam|makan|pelan)\b/i.test(s)) return 'ms';
  return 'en';
}

// 3. 查询用户的 AI 聊天会话列表（最新活跃置顶）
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

// 4. 新建 AI 聊天会话并插入热情拟人化自我介绍欢迎消息
async function createSession(userId, title = 'New Conversation', welcomeMessage = '') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sessRes = await client.query(
      `INSERT INTO ai_chat_sessions (user_id, title)
       VALUES ($1, $2)
       RETURNING *`,
      [userId, redactChatSensitiveText(String(title || 'New Conversation')).slice(0, 160)]
    );
    const session = sessRes.rows[0];

    const greeting =
      welcomeMessage ||
      "Hi! I'm Aria (小追), your friendly Tracker System AI financial assistant ✨ What can I help you with today?";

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

// 5. 按 UUID 查询归属该用户的会话
async function findSessionById(sessionId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM ai_chat_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
    [sessionId, userId]
  );
  return rows[0] || null;
}

// 6. 查询某会话的全部聊天消息（附带用户已提交的 👍/👎 反馈状态，零 N+1）
async function listSessionMessages(sessionId, userId, limit = 200) {
  const { rows } = await pool.query(
    `SELECT m.id, m.session_id, m.role, m.content, m.created_at,
            f.rating AS feedback_rating, f.reason AS feedback_reason
     FROM ai_chat_messages m
     LEFT JOIN ai_chat_feedback f ON f.message_id = m.id AND f.user_id = $2
     WHERE m.session_id = $1 AND m.user_id = $2
     ORDER BY m.created_at ASC
     LIMIT $3`,
    [sessionId, userId, limit]
  );
  return rows;
}

async function listMessagesForSessions(sessionIds, userId) {
  if (!Array.isArray(sessionIds) || sessionIds.length === 0) return new Map();
  const { rows } = await pool.query(
    `SELECT m.id, m.session_id, m.role, m.content, m.created_at,
            f.rating AS feedback_rating, f.reason AS feedback_reason
     FROM ai_chat_messages m
     LEFT JOIN ai_chat_feedback f ON f.message_id = m.id AND f.user_id = $1
     WHERE m.user_id = $1 AND m.session_id = ANY($2::uuid[])
     ORDER BY m.created_at ASC`,
    [userId, sessionIds]
  );
  const bySess = new Map();
  for (const m of rows) {
    if (!bySess.has(m.session_id)) bySess.set(m.session_id, []);
    bySess.get(m.session_id).push(m);
  }
  return bySess;
}

// 7. 追加单条聊天消息（写入前自动脱敏完整卡号/CVV）并更新会话活跃时间
async function appendMessage({ sessionId, userId, role, content, updateTitleIfDefault = '' }) {
  const safeContent = redactChatSensitiveText(content);
  const { rows } = await pool.query(
    `INSERT INTO ai_chat_messages (session_id, user_id, role, content)
     VALUES ($1, $2, $3, $4)
     RETURNING id, session_id, role, content, created_at`,
    [sessionId, userId, role, safeContent]
  );

  if (updateTitleIfDefault) {
    const safeTitle = redactChatSensitiveText(updateTitleIfDefault).slice(0, 60);
    await pool.query(
      `UPDATE ai_chat_sessions
       SET title = CASE WHEN title IN ('New Conversation', 'Welcome Financial Check') THEN $1 ELSE title END,
           updated_at = NOW()
       WHERE id = $2 AND user_id = $3`,
      [safeTitle, sessionId, userId]
    );
  } else {
    await pool.query(
      'UPDATE ai_chat_sessions SET updated_at = NOW() WHERE id = $1 AND user_id = $2',
      [sessionId, userId]
    );
  }
  return rows[0];
}

// 8. 删除 AI 聊天会话（级联删除关联消息与反馈）
async function deleteSession(sessionId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM ai_chat_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, userId]
  );
  return rowCount > 0;
}

// 9. 记录用户对 AI 回复的 👍/👎 反馈，并自动生成 PII 脱敏后的 pending 候选训练样本
async function upsertMessageFeedback({ userId, messageId, rating, reason = '' }) {
  const safeRating = rating === 'down' ? 'down' : 'up';
  const safeReason = redactChatSensitiveText(String(reason || '').trim()).slice(0, 160);

  // 验证该消息归属当前用户且为助手回复
  const msgRes = await pool.query(
    `SELECT id, session_id, role, content, created_at
     FROM ai_chat_messages
     WHERE id = $1 AND user_id = $2 AND role = 'assistant'
     LIMIT 1`,
    [messageId, userId]
  );
  const assistantMsg = msgRes.rows[0];
  if (!assistantMsg) return null;

  const fbRes = await pool.query(
    `INSERT INTO ai_chat_feedback (message_id, session_id, user_id, rating, reason)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (message_id, user_id) DO UPDATE
     SET rating = EXCLUDED.rating, reason = EXCLUDED.reason, updated_at = NOW()
     RETURNING *`,
    [assistantMsg.id, assistantMsg.session_id, userId, safeRating, safeReason]
  );

  // 检查该用户是否允许匿名脱敏样本进入待审核队列
  const memRes = await pool.query(
    'SELECT allow_training_opt_in FROM ai_user_memories WHERE user_id = $1 LIMIT 1',
    [userId]
  );
  const allowOptIn = memRes.rows[0] ? Boolean(memRes.rows[0].allow_training_opt_in) : true;

  let sampleRow = null;
  if (allowOptIn) {
    // 找紧邻上一条用户提问，组合成完整的脱敏 (Prompt, Reply) 候选样本
    const prevUserRes = await pool.query(
      `SELECT content FROM ai_chat_messages
       WHERE session_id = $1 AND user_id = $2 AND role = 'user' AND created_at <= $3
       ORDER BY created_at DESC
       LIMIT 1`,
      [assistantMsg.session_id, userId, assistantMsg.created_at]
    );
    const userPrompt = prevUserRes.rows[0]?.content || '';
    if (userPrompt.trim()) {
      const redactedPrompt = redactPiiForTraining(userPrompt);
      const redactedReply = redactPiiForTraining(assistantMsg.content);
      const lang = detectSampleLanguage(redactedPrompt);
      const category = safeRating === 'up' ? 'user_positive_feedback' : 'user_needs_improvement';

      const sRes = await pool.query(
        `INSERT INTO ai_training_samples (
           source_message_id, category, language, redacted_prompt, redacted_reply, rating, status, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
         ON CONFLICT (source_message_id) DO UPDATE
         SET rating = EXCLUDED.rating,
             category = EXCLUDED.category,
             status = CASE WHEN ai_training_samples.status = 'approved' THEN 'approved' ELSE 'pending' END,
             updated_at = NOW()
         RETURNING id, status, category, language, rating`,
        [assistantMsg.id, category, lang, redactedPrompt, redactedReply, safeRating, userId]
      );
      sampleRow = sRes.rows[0] || null;
    }
  }

  return { feedback: fbRes.rows[0], trainingSample: sampleRow };
}

// 10. 读取或按需刷新当前用户隔离的个人习惯记忆（仅读取本人数据，10 分钟内复用缓存记录）
async function getOrComputeUserMemory(userId, latestMessage = '') {
  const existingRes = await pool.query(
    'SELECT * FROM ai_user_memories WHERE user_id = $1 LIMIT 1',
    [userId]
  );
  const existing = existingRes.rows[0];
  const nowMs = Date.now();
  const staleMs = 10 * 60 * 1000;

  if (existing && nowMs - new Date(existing.updated_at).getTime() < staleMs) {
    return {
      preferred_language: existing.preferred_language,
      default_payment_method: existing.default_payment_method,
      frequent_categories: Array.isArray(existing.frequent_categories) ? existing.frequent_categories : [],
      frequent_friends: Array.isArray(existing.frequent_friends) ? existing.frequent_friends : [],
      allow_training_opt_in: Boolean(existing.allow_training_opt_in),
    };
  }

  // 仅从当前 userId 本人的历史记录中聚合习惯偏好（零跨租户数据）
  const [payRes, catRes, friendRes] = await Promise.all([
    pool.query(
      `SELECT LOWER(payment_method) AS pm, COUNT(*)::int AS cnt
       FROM expense_record WHERE user_id = $1 AND payment_method IS NOT NULL AND payment_method <> ''
       GROUP BY LOWER(payment_method) ORDER BY cnt DESC LIMIT 1`,
      [userId]
    ),
    pool.query(
      `SELECT LOWER(category) AS cat, COUNT(*)::int AS cnt
       FROM expense_record WHERE user_id = $1 AND category IS NOT NULL AND category <> ''
       GROUP BY LOWER(category) ORDER BY cnt DESC LIMIT 5`,
      [userId]
    ),
    pool.query(
      `SELECT LOWER(friend_name) AS fn, COUNT(*)::int AS cnt
       FROM expense_splits WHERE owner_user_id = $1 AND friend_name IS NOT NULL AND friend_name <> ''
       GROUP BY LOWER(friend_name) ORDER BY cnt DESC LIMIT 5`,
      [userId]
    ),
  ]);

  const preferredLang = latestMessage
    ? detectSampleLanguage(latestMessage)
    : existing?.preferred_language || 'en';
  const defaultPaymentMethod = payRes.rows[0]?.pm || existing?.default_payment_method || 'card';
  const frequentCategories = catRes.rows.map((r) => r.cat);
  const frequentFriends = friendRes.rows.map((r) => r.fn);
  const allowOptIn = existing ? Boolean(existing.allow_training_opt_in) : true;

  await pool.query(
    `INSERT INTO ai_user_memories (
       user_id, preferred_language, default_payment_method, frequent_categories, frequent_friends, allow_training_opt_in, updated_at
     )
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE
     SET preferred_language = EXCLUDED.preferred_language,
         default_payment_method = EXCLUDED.default_payment_method,
         frequent_categories = EXCLUDED.frequent_categories,
         frequent_friends = EXCLUDED.frequent_friends,
         updated_at = NOW()`,
    [
      userId,
      preferredLang,
      defaultPaymentMethod,
      JSON.stringify(frequentCategories),
      JSON.stringify(frequentFriends),
      allowOptIn,
    ]
  );

  return {
    preferred_language: preferredLang,
    default_payment_method: defaultPaymentMethod,
    frequent_categories: frequentCategories,
    frequent_friends: frequentFriends,
    allow_training_opt_in: allowOptIn,
  };
}

// 11. 管理员查看与审核脱敏后的 AI 候选训练样本
async function listTrainingSamples({ status = '', limit = 50 } = {}) {
  const params = [];
  const conds = [];
  if (status && ['pending', 'approved', 'rejected'].includes(status)) {
    params.push(status);
    conds.push(`status = $${params.length}`);
  }
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 200));
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT id, category, language, redacted_prompt, redacted_reply, rating, status, created_at, updated_at
     FROM ai_training_samples
     ${where}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

async function reviewTrainingSample(sampleId, reviewerId, status) {
  const safeStatus = ['approved', 'rejected', 'pending'].includes(status) ? status : 'pending';
  const { rows } = await pool.query(
    `UPDATE ai_training_samples
     SET status = $1, reviewed_by = $2, updated_at = NOW()
     WHERE id = $3
     RETURNING id, category, language, redacted_prompt, redacted_reply, rating, status, updated_at`,
    [safeStatus, reviewerId, sampleId]
  );
  return rows[0] || null;
}

module.exports = {
  redactChatSensitiveText,
  redactPiiForTraining,
  listUserSessions,
  createSession,
  findSessionById,
  listSessionMessages,
  listMessagesForSessions,
  appendMessage,
  deleteSession,
  upsertMessageFeedback,
  getOrComputeUserMemory,
  listTrainingSamples,
  reviewTrainingSample,
};
