/**
 * 文件说明：用户管理模块数据库操作层（支持 1M+ 级别分页筛选、管理员新增/编辑/删除用户与好友账号搜索）
 */

const pool = require('../../config/db');
const { getCurrentBillingMonth } = require('../../services/gemini.service');

// 1. 搜索可标记分账的好友账号
async function searchFriends(query, excludeUserId) {
  const q = `%${query}%`;
  const { rows } = await pool.query(
    `SELECT id, full_name, username, email
     FROM users
     WHERE id <> $1 AND LOWER(status) = 'active'
       AND (full_name ILIKE $2 OR username ILIKE $2 OR email ILIKE $2)
     ORDER BY full_name ASC
     LIMIT 25`,
    [excludeUserId, q]
  );
  return rows;
}

// 2. 后台管理分页查询用户列表（支持 1M+ 数据，默认每页 25 条）
async function listUsersAdmin({ search = '', role = '', status = '', page = 1, limit = 25 } = {}) {
  const billingMonth = getCurrentBillingMonth();
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const whereParams = [];
  const conditions = [];

  if (search && search.trim()) {
    whereParams.push(`%${search.trim()}%`);
    const idx = whereParams.length;
    conditions.push(`(u.full_name ILIKE $${idx} OR u.email ILIKE $${idx} OR u.username ILIKE $${idx})`);
  }
  if (role && role !== 'All') {
    whereParams.push(role);
    conditions.push(`u.role = $${whereParams.length}`);
  }
  if (status && status !== 'All') {
    whereParams.push(status);
    conditions.push(`LOWER(u.status) = LOWER($${whereParams.length})`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  // 先查总数，再查当前页明细
  const countRes = await pool.query(`SELECT COUNT(*)::bigint AS total FROM users u ${where}`, whereParams);

  const dataParams = [...whereParams, billingMonth, safeLimit, offset];
  const billingIdx = whereParams.length + 1;
  const limitIdx = whereParams.length + 2;
  const offsetIdx = whereParams.length + 3;

  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.email, u.role, u.phone, u.currency, u.status, u.created_at,
            s.plan_name AS active_plan_name,
            s.auto_renew AS active_auto_renew,
            s.expires_at AS active_expires_at,
            COALESCE(ai.cnt, 0)::int AS ai_used_this_month
     FROM users u
     LEFT JOIN LATERAL (
       SELECT plan_name, auto_renew, expires_at
       FROM subscriptions
       WHERE user_id = u.id AND LOWER(status) = 'active'
       ORDER BY created_at DESC LIMIT 1
     ) s ON true
     LEFT JOIN (
       SELECT user_id, COUNT(*)::int AS cnt
       FROM ai_usage_logs
       WHERE billing_month = $${billingIdx}
       GROUP BY user_id
     ) ai ON ai.user_id = u.id
     ${where}
     ORDER BY u.created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    dataParams
  );

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    rows,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
}

// 3. 按 UUID 查找用户
async function findUserById(id) {
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
  return rows[0] || null;
}

// 4. 管理员新增用户（UUID 主键）
async function createUserAdmin({ fullName, username, email, passwordHash, role = 'normal_user', phone = '', currency = 'MYR', status = 'Active' }) {
  const { rows } = await pool.query(
    `INSERT INTO users (full_name, username, email, password_hash, role, phone, currency, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [fullName, username.toLowerCase(), email.toLowerCase(), passwordHash, role, phone, currency, status]
  );
  return rows[0];
}

// 5. 管理员更新用户信息
async function updateUserAdmin(id, { fullName, email, role, status, phone, currency }) {
  const { rows } = await pool.query(
    `UPDATE users
     SET full_name = COALESCE($1, full_name),
         email = COALESCE($2, email),
         role = COALESCE($3, role),
         status = COALESCE($4, status),
         phone = COALESCE($5, phone),
         currency = COALESCE($6, currency),
         updated_at = NOW()
     WHERE id = $7
     RETURNING *`,
    [
      fullName || null,
      email ? email.toLowerCase() : null,
      role || null,
      status || null,
      phone ?? null,
      currency || null,
      id,
    ]
  );
  return rows[0] || null;
}

// 6. 按 UUID 删除用户
async function deleteUserById(id) {
  const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [id]);
  return rowCount > 0;
}

module.exports = {
  searchFriends,
  listUsersAdmin,
  findUserById,
  createUserAdmin,
  updateUserAdmin,
  deleteUserById,
};
