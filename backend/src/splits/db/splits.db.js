/**
 * 文件说明：好友分账模块数据库查询层（支持 1M+ 分页筛选、整单/明细行分账与 7 天逾期未付查询）
 */

const crypto = require('crypto');
const pool = require('../../config/db');
const { assertValidDateFilters, monthToDateRange } = require('../../middleware/security');

// 1. 新增好友分账记录（自动生成唯一 share_token 供 DuitNow QR 与一键分享链接使用，并保留未平分原价）
async function createSplit(data) {
  const shareToken = data.share_token || crypto.randomBytes(16).toString('hex');
  const { rows } = await pool.query(
    `INSERT INTO expense_splits (
       expense_id, owner_user_id, friend_user_id, friend_record_id,
       friend_name, items_name, category, payment_date, payment_time,
       original_total_price, total_tax, total_price,
       unsplit_original_total_price, unsplit_total_tax, unsplit_total_price, split_divisor,
       payment_method, status, split_mode, items_line, currency, payment_note, paid_at, share_token
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
     RETURNING *`,
    [
      data.expense_id,
      data.owner_user_id,
      data.friend_user_id || null,
      data.friend_record_id || null,
      data.friend_name,
      data.items_name,
      data.category,
      data.payment_date,
      data.payment_time,
      data.original_total_price,
      data.total_tax,
      data.total_price,
      data.unsplit_original_total_price ?? data.original_total_price,
      data.unsplit_total_tax ?? data.total_tax,
      data.unsplit_total_price ?? data.total_price,
      Math.max(1, Number(data.split_divisor) || 1),
      data.payment_method,
      data.status,
      data.split_mode,
      JSON.stringify(data.items_line),
      data.currency,
      data.payment_note || '',
      data.status === 'paid' ? new Date() : null,
      shareToken,
    ]
  );
  return rows[0];
}

// 2. 分页筛选查询好友分账列表（支持 owed_to_me 与 tagged_to_me 两种视图，适配 1M+ 数据）
async function listSplitsForUser(
  userId,
  { tab = 'owed_to_me', search = '', status = '', category = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = {}
) {
  assertValidDateFilters({ month, startDate, endDate });
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const isTaggedToMe = tab === 'tagged_to_me' || tab === 'iOwe';
  const params = [userId];
  const conditions = [isTaggedToMe ? 'sp.friend_user_id = $1' : 'sp.owner_user_id = $1'];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(sp.friend_name ILIKE $${idx} OR sp.items_name ILIKE $${idx} OR sp.payment_method ILIKE $${idx})`);
  }
  if (status && status !== 'all' && status !== 'All') {
    params.push(status.toLowerCase());
    conditions.push(`LOWER(sp.status) = $${params.length}`);
  }
  if (category && category !== 'all' && category !== 'All') {
    params.push(category.toLowerCase());
    conditions.push(`sp.category = $${params.length}`);
  }
  if (month) {
    const range = monthToDateRange(month);
    if (range) {
      params.push(range.start, range.endExclusive);
      conditions.push(`sp.payment_date >= $${params.length - 1}::date AND sp.payment_date < $${params.length}::date`);
    }
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`sp.payment_date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`sp.payment_date <= $${params.length}::date`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  const [countRes, dataRes, tabCountsRes, overdueRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM expense_splits sp ${where}`, params),
    pool.query(
      `SELECT sp.*,
              e.item_name AS expense_items_name, e.category AS expense_category,
              o.full_name AS owner_name,
              f.full_name AS joined_friend_name
       FROM expense_splits sp
       LEFT JOIN expense_record e ON e.id = sp.expense_id
       LEFT JOIN users o ON o.id = sp.owner_user_id
       LEFT JOIN users f ON f.id = sp.friend_user_id
       ${where}
       ORDER BY sp.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, safeLimit, offset]
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE owner_user_id = $1)::int AS owed_count,
         COUNT(*) FILTER (WHERE friend_user_id = $1)::int AS tagged_count
       FROM expense_splits
       WHERE owner_user_id = $1 OR friend_user_id = $1`,
      [userId]
    ),
    listOverdueSplitsForUser(userId),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    rows: dataRes.rows,
    overdueSplits: overdueRes,
    counts: {
      owed_to_me: Number(tabCountsRes.rows[0]?.owed_count || 0),
      tagged_to_me: Number(tabCountsRes.rows[0]?.tagged_count || 0),
    },
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      total_pages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
}

// 3. 查询超过 1 星期（7 天）仍未付款的好友分账（用于顶部红框警示区）
async function listOverdueSplitsForUser(userId) {
  const { rows } = await pool.query(
    `SELECT sp.*,
            e.item_name AS expense_items_name, e.category AS expense_category,
            o.full_name AS owner_name,
            f.full_name AS joined_friend_name
     FROM expense_splits sp
     LEFT JOIN expense_record e ON e.id = sp.expense_id
     LEFT JOIN users o ON o.id = sp.owner_user_id
     LEFT JOIN users f ON f.id = sp.friend_user_id
     WHERE (sp.owner_user_id = $1 OR sp.friend_user_id = $1)
       AND LOWER(sp.status) = 'unpaid'
       AND sp.created_at <= (NOW() - INTERVAL '7 days')
     ORDER BY sp.created_at DESC
     LIMIT 50`,
    [userId]
  );
  return rows;
}

// 4. 查询单条分账详情（含账单发起人 DuitNow ID 与手机号）
async function findSplitWithDetails(splitId) {
  const { rows } = await pool.query(
    `SELECT sp.*,
            e.item_name AS expense_items_name, e.category AS expense_category,
            o.full_name AS owner_name, o.username AS owner_username,
            o.duitnow_id AS owner_duitnow_id, o.phone AS owner_phone,
            f.full_name AS joined_friend_name, f.username AS friend_username
     FROM expense_splits sp
     LEFT JOIN expense_record e ON e.id = sp.expense_id
     LEFT JOIN users o ON o.id = sp.owner_user_id
     LEFT JOIN users f ON f.id = sp.friend_user_id
     WHERE sp.id = $1
     LIMIT 1`,
    [splitId]
  );
  return rows[0] || null;
}

// 4b. 按公开分享 Token 查询单条分账（供免登录 DuitNow QR 付款链接使用）
async function findSplitByShareToken(shareToken) {
  const { rows } = await pool.query(
    `SELECT sp.*,
            e.item_name AS expense_items_name, e.category AS expense_category,
            o.full_name AS owner_name, o.duitnow_id AS owner_duitnow_id, o.phone AS owner_phone
     FROM expense_splits sp
     LEFT JOIN expense_record e ON e.id = sp.expense_id
     LEFT JOIN users o ON o.id = sp.owner_user_id
     WHERE sp.share_token = $1
     LIMIT 1`,
    [shareToken]
  );
  return rows[0] || null;
}

// 4c. 确保旧分账也有 share_token
async function ensureSplitShareToken(splitId) {
  const token = crypto.randomBytes(16).toString('hex');
  const { rows } = await pool.query(
    `UPDATE expense_splits SET share_token = COALESCE(NULLIF(share_token, ''), $1) WHERE id = $2 RETURNING share_token`,
    [token, splitId]
  );
  return rows[0]?.share_token || token;
}

// 5. 更新分账信息（支付方式、状态、日期时间等）
async function updateSplit(splitId, ownerUserId, fields) {
  const isPaid = fields.status === 'paid';
  const { rows } = await pool.query(
    `UPDATE expense_splits
     SET friend_name = COALESCE($1, friend_name),
         payment_date = COALESCE($2, payment_date),
         payment_time = COALESCE($3, payment_time),
         payment_method = COALESCE($4, payment_method),
         status = COALESCE($5, status),
         payment_note = COALESCE($6, payment_note),
         paid_at = CASE WHEN $5 = 'paid' THEN COALESCE(paid_at, NOW()) WHEN $5 = 'unpaid' THEN NULL ELSE paid_at END,
         updated_at = NOW()
     WHERE id = $7 AND owner_user_id = $8
     RETURNING *`,
    [
      fields.friend_name || null,
      fields.payment_date || null,
      fields.payment_time || null,
      fields.payment_method || null,
      fields.status || null,
      fields.payment_note ?? null,
      splitId,
      ownerUserId,
    ]
  );
  return rows[0] || null;
}

// 6. 原子标记分账已付款（WHERE LOWER(status) <> 'paid' 防止并发重复点击产生重复通知）
async function markSplitPaid(splitId, { paymentNote = '', paymentMethod = null } = {}) {
  const now = new Date();
  const payDate = now.toISOString().slice(0, 10);
  const payTime = now.toTimeString().slice(0, 8);
  const { rows } = await pool.query(
    `UPDATE expense_splits
     SET status = 'paid',
         payment_note = $1,
         payment_method = COALESCE($2, payment_method),
         payment_date = $3,
         payment_time = $4,
         paid_at = NOW(),
         updated_at = NOW()
     WHERE id = $5 AND LOWER(status) <> 'paid'
     RETURNING *`,
    [paymentNote, paymentMethod || null, payDate, payTime, splitId]
  );
  return rows[0] || null;
}

// 7. 删除分账记录
async function deleteSplit(splitId, ownerUserId) {
  const { rowCount } = await pool.query(
    'DELETE FROM expense_splits WHERE id = $1 AND owner_user_id = $2',
    [splitId, ownerUserId]
  );
  return rowCount > 0;
}

module.exports = {
  createSplit,
  listSplitsForUser,
  listOverdueSplitsForUser,
  findSplitWithDetails,
  findSplitByShareToken,
  ensureSplitShareToken,
  updateSplit,
  markSplitPaid,
  deleteSplit,
};
