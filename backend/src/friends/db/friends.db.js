/**
 * 文件说明：好友记录模块数据库操作层（支持 1M+ 数据服务端分页、搜索与 Add/Edit 自动记录日期时间）
 */

const pool = require('../../config/db');
const { assertValidDateFilters, monthToDateRange } = require('../../middleware/security');

// 1. 分页查询用户的好友记录
async function listFriendRecords(
  userId,
  { search = '', category = '', status = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = {}
) {
  assertValidDateFilters({ month, startDate, endDate });
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [userId];
  const conditions = ['user_id = $1'];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(friend_name ILIKE $${idx} OR email ILIKE $${idx} OR phone ILIKE $${idx} OR notes ILIKE $${idx})`);
  }
  if (category && category !== 'all' && category !== 'All') {
    params.push(category.toLowerCase());
    conditions.push(`category = $${params.length}`);
  }
  if (status && status !== 'all' && status !== 'All') {
    params.push(status.toLowerCase());
    conditions.push(`status = $${params.length}`);
  }
  if (month) {
    const range = monthToDateRange(month);
    if (range) {
      params.push(range.start, range.endExclusive);
      conditions.push(`record_date >= $${params.length - 1}::date AND record_date < $${params.length}::date`);
    }
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`record_date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`record_date <= $${params.length}::date`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM friend_records ${where}`, params),
    pool.query(
      `SELECT * FROM friend_records ${where}
       ORDER BY record_date DESC, record_time DESC, updated_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, safeLimit, offset]
    ),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    rows: dataRes.rows,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      total_pages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
}

// 2. 按 UUID 查找单条好友记录
async function findFriendRecordById(id, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM friend_records WHERE id = $1 AND user_id = $2 LIMIT 1',
    [id, userId]
  );
  return rows[0] || null;
}

// 3. 新增好友记录（自动写入当前记录日期 record_date 与时间 record_time）
async function createFriendRecord(userId, data) {
  const now = new Date();
  const recordDate = now.toISOString().slice(0, 10);
  const recordTime = now.toTimeString().slice(0, 8);

  const { rows } = await pool.query(
    `INSERT INTO friend_records (
       user_id, linked_user_id, friend_name, category, status, email, phone, notes, record_date, record_time
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      userId,
      data.linked_user_id || null,
      data.friend_name,
      data.category,
      data.status,
      data.email,
      data.phone,
      data.notes,
      recordDate,
      recordTime,
    ]
  );
  return rows[0];
}

// 4. 编辑好友记录（每次编辑自动更新 record_date 与 record_time）
async function updateFriendRecord(id, userId, data) {
  const now = new Date();
  const recordDate = now.toISOString().slice(0, 10);
  const recordTime = now.toTimeString().slice(0, 8);

  const { rows } = await pool.query(
    `UPDATE friend_records
     SET friend_name = $1,
         category = $2,
         status = $3,
         email = $4,
         phone = $5,
         notes = $6,
         linked_user_id = COALESCE($7, linked_user_id),
         record_date = $8,
         record_time = $9,
         updated_at = NOW()
     WHERE id = $10 AND user_id = $11
     RETURNING *`,
    [
      data.friend_name,
      data.category,
      data.status,
      data.email,
      data.phone,
      data.notes,
      data.linked_user_id || null,
      recordDate,
      recordTime,
      id,
      userId,
    ]
  );
  return rows[0] || null;
}

// 5. 删除好友记录
async function deleteFriendRecord(id, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM friend_records WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  return rowCount > 0;
}

module.exports = {
  listFriendRecords,
  findFriendRecordById,
  createFriendRecord,
  updateFriendRecord,
  deleteFriendRecord,
};
