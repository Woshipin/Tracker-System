/**
 * 文件说明：认证模块数据库查询层（支持 UUID 用户、Refresh Token 会话管理、密码重置防爆破计数与 1 小时活跃时间戳更新）
 */

const pool = require('../../config/db');
const { seedDefaultMasterDataForUser } = require('../../master/db/migration');

// 1. 按邮箱查找用户（忽略大小写）
async function findUserByEmail(email) {
  const { rows } = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
  return rows[0] || null;
}

// 1b. 按用户名或邮箱查找用户（用于 User Name / Email 登录）
async function findUserByEmailOrUsername(identifier) {
  const clean = String(identifier || '').trim().replace(/^@/, '');
  const { rows } = await pool.query(
    'SELECT * FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1) LIMIT 1',
    [clean]
  );
  return rows[0] || null;
}

// 2. 按用户名查找用户（忽略大小写）
async function findUserByUsername(username) {
  const { rows } = await pool.query('SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [username]);
  return rows[0] || null;
}

// 3. 按 UUID 查找用户
async function findUserById(id) {
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
  return rows[0] || null;
}

// 4. 创建新用户（自动生成 UUID 主键）
async function createUser({ fullName, username, email, passwordHash, role = 'normal_user', phone = '', currency = 'MYR' }) {
  const { rows } = await pool.query(
    `INSERT INTO users (full_name, username, email, password_hash, role, phone, currency, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Active')
     RETURNING *`,
    [fullName, username.toLowerCase(), email.toLowerCase(), passwordHash, role, phone, currency]
  );
  if (rows[0]) {
    await seedDefaultMasterDataForUser(rows[0].id);
  }
  return rows[0];
}

// 5. 创建登录会话并保存 Refresh Token 哈希
async function saveRefreshToken({ id = null, userId, tokenHash, expiresAt }) {
  if (id) {
    const { rows } = await pool.query(
      `INSERT INTO refresh_tokens (id, user_id, token_hash, last_activity_at, expires_at)
       VALUES ($1, $2, $3, NOW(), $4)
       RETURNING *`,
      [id, userId, tokenHash, expiresAt]
    );
    return rows[0];
  }
  const { rows } = await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, last_activity_at, expires_at)
     VALUES ($1, $2, NOW(), $3)
     RETURNING *`,
    [userId, tokenHash, expiresAt]
  );
  return rows[0];
}

// 6. 查询有效的 Refresh Token 记录
async function findValidRefreshToken(userId, tokenHash) {
  const { rows } = await pool.query(
    `SELECT * FROM refresh_tokens
     WHERE user_id = $1 AND token_hash = $2 AND revoked = FALSE AND expires_at > NOW()
     LIMIT 1`,
    [userId, tokenHash]
  );
  return rows[0] || null;
}

// 7. 刷新会话最后活跃时间（用于 1 小时空闲检测）
async function touchRefreshTokenActivity(id) {
  await pool.query('UPDATE refresh_tokens SET last_activity_at = NOW() WHERE id = $1', [id]);
}

// 8. 注销单条会话、其他设备会话或该用户全部会话
async function revokeRefreshTokenById(id) {
  await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE id = $1', [id]);
}

async function revokeRefreshTokensByUser(userId) {
  await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1', [userId]);
}

async function revokeOtherRefreshTokensByUser(userId, keepSessionId = null) {
  if (keepSessionId) {
    await pool.query(
      'UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1 AND id <> $2 AND revoked = FALSE',
      [userId, keepSessionId]
    );
  } else {
    await revokeRefreshTokensByUser(userId);
  }
}

// 9. 密码重置验证码存取与暴力破解尝试锁定（满 5 次错误自动作废）
async function createPasswordReset({ userId, email, resetCodeHash, expiresAt }) {
  await pool.query('UPDATE password_resets SET used = TRUE WHERE LOWER(email) = LOWER($1) AND used = FALSE', [email]);
  await pool.query(
    `INSERT INTO password_resets (user_id, email, reset_code_hash, failed_attempts, expires_at)
     VALUES ($1, $2, $3, 0, $4)`,
    [userId, email.toLowerCase(), resetCodeHash, expiresAt]
  );
}

async function findLatestPasswordReset(email) {
  const { rows } = await pool.query(
    `SELECT * FROM password_resets
     WHERE LOWER(email) = LOWER($1) AND used = FALSE AND failed_attempts < 5 AND expires_at > NOW()
     ORDER BY created_at DESC
     LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

async function incrementPasswordResetAttempts(id, maxAttempts = 5) {
  const { rows } = await pool.query(
    `UPDATE password_resets
     SET failed_attempts = failed_attempts + 1,
         used = CASE WHEN failed_attempts + 1 >= $2 THEN TRUE ELSE used END
     WHERE id = $1
     RETURNING failed_attempts, used`,
    [id, maxAttempts]
  );
  return rows[0] || null;
}

async function markPasswordResetUsed(id) {
  await pool.query('UPDATE password_resets SET used = TRUE WHERE id = $1', [id]);
}

// 10. 更新用户密码与个人资料
async function updateUserPassword(userId, passwordHash) {
  await pool.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [passwordHash, userId]);
}

async function updateUserProfile(userId, { fullName, username, email, phone, duitnowId, currency }) {
  const { rows } = await pool.query(
    `UPDATE users
     SET full_name = COALESCE($1, full_name),
         username = COALESCE($2, username),
         email = COALESCE($3, email),
         phone = COALESCE($4, phone),
         duitnow_id = COALESCE($5, duitnow_id),
         currency = COALESCE($6, currency),
         updated_at = NOW()
     WHERE id = $7
     RETURNING *`,
    [
      fullName || null,
      username ? username.toLowerCase() : null,
      email ? email.toLowerCase() : null,
      phone ?? null,
      duitnowId ?? null,
      currency || null,
      userId,
    ]
  );
  return rows[0];
}

module.exports = {
  findUserByEmail,
  findUserByEmailOrUsername,
  findUserByUsername,
  findUserById,
  createUser,
  saveRefreshToken,
  findValidRefreshToken,
  touchRefreshTokenActivity,
  revokeRefreshTokenById,
  revokeRefreshTokensByUser,
  revokeOtherRefreshTokensByUser,
  createPasswordReset,
  findLatestPasswordReset,
  incrementPasswordResetAttempts,
  markPasswordResetUsed,
  updateUserPassword,
  updateUserProfile,
};
