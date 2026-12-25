/**
 * 文件说明：订阅、支付卡与交易收据数据库操作层（支持 1M+ 数据服务端分页与筛选）
 */

const pool = require('../../config/db');

// 1. 获取用户保存的支付卡
async function getUserCards(userId, { search = '', brand = '' } = {}) {
  const params = [userId];
  const conditions = ['user_id = $1'];
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(cardholder_name ILIKE $${idx} OR card_last4 ILIKE $${idx})`);
  }
  if (brand && brand !== 'All') {
    params.push(brand);
    conditions.push(`brand = $${params.length}`);
  }
  const { rows } = await pool.query(
    `SELECT * FROM payment_cards WHERE ${conditions.join(' AND ')} ORDER BY is_default DESC, created_at DESC LIMIT 100`,
    params
  );
  return rows;
}

async function findCardById(cardId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM payment_cards WHERE id = $1 AND user_id = $2 LIMIT 1',
    [cardId, userId]
  );
  return rows[0] || null;
}

// 1b. 新增用户支付卡（支持设置默认卡，绝不保存明文完整卡号与 CVV）
async function createCard(
  userId,
  { cardholderName, brand, cardLast4, cardMasked, expiryDate, isDefault = false, autoRenewConsent = true }
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const countRes = await client.query('SELECT COUNT(*)::int AS c FROM payment_cards WHERE user_id = $1', [userId]);
    const shouldBeDefault = Boolean(isDefault) || countRes.rows[0].c === 0;
    if (shouldBeDefault) {
      await client.query('UPDATE payment_cards SET is_default = FALSE, updated_at = NOW() WHERE user_id = $1', [userId]);
    }
    const { rows } = await client.query(
      `INSERT INTO payment_cards (
         user_id, cardholder_name, brand, card_last4, card_masked, expiry_date,
         is_default, auto_renew_consent, consent_accepted_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       RETURNING *`,
      [
        userId,
        cardholderName,
        brand,
        cardLast4,
        cardMasked,
        expiryDate,
        shouldBeDefault,
        Boolean(autoRenewConsent),
      ]
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 1c. 更新用户支付卡信息（支持修改持卡人姓名、有效期、卡号、默认卡与自动续费开关）
async function updateCard(
  cardId,
  userId,
  { cardholderName, brand, cardLast4, cardMasked, expiryDate, isDefault, autoRenewConsent }
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (isDefault === true) {
      await client.query(
        'UPDATE payment_cards SET is_default = FALSE, updated_at = NOW() WHERE user_id = $1 AND id <> $2',
        [userId, cardId]
      );
    }
    const { rows } = await client.query(
      `UPDATE payment_cards
       SET cardholder_name = COALESCE($1, cardholder_name),
           brand = COALESCE($2, brand),
           card_last4 = COALESCE($3, card_last4),
           card_masked = COALESCE($4, card_masked),
           expiry_date = COALESCE($5, expiry_date),
           is_default = COALESCE($6, is_default),
           auto_renew_consent = COALESCE($7, auto_renew_consent),
           updated_at = NOW()
       WHERE id = $8 AND user_id = $9
       RETURNING *`,
      [
        cardholderName ?? null,
        brand ?? null,
        cardLast4 ?? null,
        cardMasked ?? null,
        expiryDate ?? null,
        isDefault === undefined ? null : Boolean(isDefault),
        autoRenewConsent === undefined ? null : Boolean(autoRenewConsent),
        cardId,
        userId,
      ]
    );
    await client.query('COMMIT');
    return rows[0] || null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 2. 删除支付卡并暂停关联的自动续费
async function deleteCard(cardId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'UPDATE subscriptions SET auto_renew = FALSE, payment_card_id = NULL, next_billing_at = NULL, updated_at = NOW() WHERE payment_card_id = $1 AND user_id = $2',
      [cardId, userId]
    );
    const { rowCount } = await client.query('DELETE FROM payment_cards WHERE id = $1 AND user_id = $2', [cardId, userId]);
    await client.query('COMMIT');
    return rowCount > 0;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 3. 获取用户当前有效订阅
async function getUserActiveSubscription(userId) {
  const { rows } = await pool.query(
    `SELECT s.*, pc.brand AS card_brand, pc.card_last4, pc.card_masked, pc.expiry_date AS card_expiry
     FROM subscriptions s
     LEFT JOIN payment_cards pc ON pc.id = s.payment_card_id
     WHERE s.user_id = $1 AND LOWER(s.status) = 'active'
     ORDER BY s.created_at DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

// 4. 分页筛选查询个人交易记录（支持 1M+ 级别数据）
async function getUserTransactions(userId, { search = '', status = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [userId];
  const conditions = ['user_id = $1'];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(receipt_no ILIKE $${idx} OR plan_name ILIKE $${idx} OR payment_method ILIKE $${idx})`);
  }
  if (status && status !== 'All') {
    params.push(status);
    conditions.push(`LOWER(status) = LOWER($${params.length})`);
  }
  if (month) {
    params.push(month);
    conditions.push(`TO_CHAR(paid_at, 'YYYY-MM') = $${params.length}`);
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`paid_at::date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`paid_at::date <= $${params.length}::date`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM subscription_transactions ${where}`, params),
    pool.query(
      `SELECT * FROM subscription_transactions ${where} ORDER BY paid_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, safeLimit, offset]
    ),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    rows: dataRes.rows,
    pagination: { total, page: safePage, limit: safeLimit, totalPages: Math.max(Math.ceil(total / safeLimit), 1) },
  };
}

// 5. 管理员分页查询全平台订阅记录（1M+ 数据友好）
async function getAdminSubscriptionRecords({ search = '', status = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [];
  const conditions = [];
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(u.full_name ILIKE $${idx} OR u.email ILIKE $${idx} OR s.plan_name ILIKE $${idx})`);
  }
  if (status && status !== 'All') {
    params.push(status);
    conditions.push(`LOWER(s.status) = LOWER($${params.length})`);
  }
  if (month) {
    params.push(month);
    conditions.push(`TO_CHAR(s.started_at, 'YYYY-MM') = $${params.length}`);
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`s.started_at::date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`s.started_at::date <= $${params.length}::date`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM subscriptions s JOIN users u ON u.id = s.user_id ${where}`, params),
    pool.query(
      `SELECT s.*, u.full_name, u.email, u.username, u.role,
              pc.brand AS card_brand, pc.card_masked, pc.card_last4, pc.expiry_date AS card_expiry
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN payment_cards pc ON pc.id = s.payment_card_id
       ${where}
       ORDER BY s.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, safeLimit, offset]
    ),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    rows: dataRes.rows,
    pagination: { total, page: safePage, limit: safeLimit, totalPages: Math.max(Math.ceil(total / safeLimit), 1) },
  };
}

// 6. 管理员分页查询全平台交易收据（1M+ 数据友好）
async function getAdminTransactions({ search = '', status = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [];
  const conditions = [];
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(receipt_no ILIKE $${idx} OR transaction_ref ILIKE $${idx} OR subscriber_name ILIKE $${idx} OR subscriber_email ILIKE $${idx} OR plan_name ILIKE $${idx})`
    );
  }
  if (status && status !== 'All') {
    params.push(status);
    conditions.push(`LOWER(status) = LOWER($${params.length})`);
  }
  if (month) {
    params.push(month);
    conditions.push(`TO_CHAR(paid_at, 'YYYY-MM') = $${params.length}`);
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`paid_at::date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`paid_at::date <= $${params.length}::date`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM subscription_transactions ${where}`, params),
    pool.query(
      `SELECT * FROM subscription_transactions ${where} ORDER BY paid_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, safeLimit, offset]
    ),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    rows: dataRes.rows,
    pagination: { total, page: safePage, limit: safeLimit, totalPages: Math.max(Math.ceil(total / safeLimit), 1) },
  };
}

// 7. 管理员查询已保存支付卡
async function getAdminPaymentCards(search = '') {
  const params = [];
  let where = '';
  if (search) {
    params.push(`%${search}%`);
    where = `WHERE u.full_name ILIKE $1 OR u.email ILIKE $1 OR pc.cardholder_name ILIKE $1 OR pc.card_last4 ILIKE $1`;
  }
  const { rows } = await pool.query(
    `SELECT pc.*, u.full_name AS user_name, u.email AS user_email, u.role AS user_role,
            (SELECT plan_name FROM subscriptions s WHERE s.payment_card_id = pc.id AND LOWER(s.status) = 'active' ORDER BY s.created_at DESC LIMIT 1) AS linked_plan
     FROM payment_cards pc
     JOIN users u ON u.id = pc.user_id
     ${where}
     ORDER BY pc.created_at DESC
     LIMIT 100`,
    params
  );
  return rows;
}

// 8. 管理员 SaaS 概览统计（支持按年份/月份/日期筛选，补充老板视角 MRR、付费转化率、ARPU 与活跃用户数）
async function getAdminSaasOverview({ year = '', month = '', startDate = '', endDate = '' } = {}) {
  const txParams = [];
  const txConds = ["LOWER(status) = 'paid'"];
  const userParams = [];
  const userConds = [];
  const aiParams = [];
  const aiConds = [];

  if (year) {
    txParams.push(Number(year));
    txConds.push(`EXTRACT(YEAR FROM paid_at) = $${txParams.length}`);
    userParams.push(Number(year));
    userConds.push(`EXTRACT(YEAR FROM created_at) = $${userParams.length}`);
    aiParams.push(Number(year));
    aiConds.push(`EXTRACT(YEAR FROM created_at) = $${aiParams.length}`);
  }
  if (month) {
    txParams.push(Number(month));
    txConds.push(`EXTRACT(MONTH FROM paid_at) = $${txParams.length}`);
    userParams.push(Number(month));
    userConds.push(`EXTRACT(MONTH FROM created_at) = $${userParams.length}`);
    aiParams.push(Number(month));
    aiConds.push(`EXTRACT(MONTH FROM created_at) = $${aiParams.length}`);
  }
  if (startDate) {
    txParams.push(startDate);
    txConds.push(`paid_at::date >= $${txParams.length}::date`);
    userParams.push(startDate);
    userConds.push(`created_at::date >= $${userParams.length}::date`);
    aiParams.push(startDate);
    aiConds.push(`created_at::date >= $${aiParams.length}::date`);
  }
  if (endDate) {
    txParams.push(endDate);
    txConds.push(`paid_at::date <= $${txParams.length}::date`);
    userParams.push(endDate);
    userConds.push(`created_at::date <= $${userParams.length}::date`);
    aiParams.push(endDate);
    aiConds.push(`created_at::date <= $${aiParams.length}::date`);
  }

  const txWhere = `WHERE ${txConds.join(' AND ')}`;
  const userWhere = userConds.length ? `WHERE ${userConds.join(' AND ')}` : '';
  const aiWhere = aiConds.length ? `WHERE ${aiConds.join(' AND ')}` : '';

  const [usersRes, activeUsersRes, paidSubRes, mrrCalcRes, revenueRes, cardsRes, aiRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM users ${userWhere}`, userParams),
    pool.query(`SELECT COUNT(*)::int AS total FROM users WHERE LOWER(status) = 'active'`),
    pool.query("SELECT COUNT(*)::int AS total FROM subscriptions WHERE LOWER(status) = 'active' AND amount > 0"),
    pool.query(
      `SELECT COALESCE(SUM(CASE WHEN LOWER(billing_cycle) = 'annual' THEN amount / 12.0 ELSE amount END), 0)::numeric(12,2) AS mrr
       FROM subscriptions
       WHERE LOWER(status) = 'active' AND amount > 0`
    ),
    pool.query(
      `SELECT COALESCE(SUM(grand_total), 0)::numeric AS total, COUNT(*)::int AS tx_count
       FROM subscription_transactions ${txWhere}`,
      txParams
    ),
    pool.query('SELECT COUNT(*)::int AS total FROM payment_cards WHERE auto_renew_consent = TRUE'),
    pool.query(`SELECT COUNT(*)::int AS total FROM ai_usage_logs ${aiWhere}`, aiParams),
  ]);

  const totalUsers = usersRes.rows[0].total;
  const activePaidSubscribers = paidSubRes.rows[0].total;
  const totalRevenue = Number(revenueRes.rows[0].total || 0);
  const paidTransactionsCount = Number(revenueRes.rows[0].tx_count || 0);
  const mrr = Number(mrrCalcRes.rows[0].mrr || 0);
  const paidConversionRate = totalUsers > 0 ? Number(((activePaidSubscribers / totalUsers) * 100).toFixed(1)) : 0;
  const arpu = activePaidSubscribers > 0 ? Number((totalRevenue / activePaidSubscribers).toFixed(2)) : 0;

  return {
    totalUsers,
    activeUsers: activeUsersRes.rows[0].total,
    activePaidSubscribers,
    totalRevenue,
    paidTransactionsCount,
    mrr,
    arr: Number((mrr * 12).toFixed(2)),
    paidConversionRate,
    arpu,
    savedAutoRenewCards: cardsRes.rows[0].total,
    totalAiCalls: aiRes.rows[0].total,
  };
}

module.exports = {
  getUserCards,
  findCardById,
  createCard,
  updateCard,
  deleteCard,
  getUserActiveSubscription,
  getUserTransactions,
  getAdminSubscriptionRecords,
  getAdminTransactions,
  getAdminPaymentCards,
  getAdminSaasOverview,
};
