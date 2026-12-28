/**
 * 文件说明：通知中心数据库查询层（支持 1M+ 分页、最新记录置顶与未读统计）
 */

const pool = require('../../config/db');
const { cacheDelPrefix } = require('../../config/cache');
const { assertValidDateFilters, monthToDateRange } = require('../../middleware/security');

async function invalidateUserNotificationCaches(userId) {
  if (!userId) return;
  await Promise.all([
    cacheDelPrefix(`notif:${userId}:`),
    cacheDelPrefix(`counts:${userId}`),
  ]);
}

// 1. 新增系统或好友分账通知（同步失效该用户通知与红点计数缓存，保证 0 延迟实时可见）
async function createNotification({ userId, type = 'system', title, message, relatedId = '', relatedEntityId = '' }) {
  const { rows } = await pool.query(
    `INSERT INTO notifications (user_id, type, title, message, related_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [userId, type, title, message, String(relatedId || relatedEntityId || '')]
  );
  await invalidateUserNotificationCaches(userId);
  return rows[0];
}

// 2. 分页筛选查询用户通知（最新数据永远排在最上面）
async function listUserNotifications(
  userId,
  { search = '', status = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = {}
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
    conditions.push(`(title ILIKE $${idx} OR message ILIKE $${idx})`);
  }
  if (status === 'Unread') {
    conditions.push('is_read = FALSE');
  } else if (status === 'Read') {
    conditions.push('is_read = TRUE');
  }
  if (month) {
    const range = monthToDateRange(month);
    if (range) {
      params.push(`${range.start}T00:00:00Z`, `${range.endExclusive}T00:00:00Z`);
      conditions.push(`created_at >= $${params.length - 1}::timestamptz AND created_at < $${params.length}::timestamptz`);
    }
  }
  if (startDate) {
    params.push(`${startDate.trim()}T00:00:00Z`);
    conditions.push(`created_at >= $${params.length}::timestamptz`);
  }
  if (endDate) {
    params.push(endDate.trim());
    conditions.push(`created_at < ($${params.length}::date + INTERVAL '1 day')`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  const [countRes, dataRes, unreadRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM notifications ${where}`, params),
    pool.query(
      `SELECT * FROM notifications ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, safeLimit, offset]
    ),
    pool.query(
      'SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id = $1 AND is_read = FALSE',
      [userId]
    ),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    unreadCount: unreadRes.rows[0]?.unread || 0,
    items: dataRes.rows,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
}

// 3. 标记单条通知已读
async function markNotificationRead(id, userId) {
  const { rows } = await pool.query(
    'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING *',
    [id, userId]
  );
  if (rows[0]) await invalidateUserNotificationCaches(userId);
  return rows[0] || null;
}

// 4. 标记全部通知已读
async function markAllNotificationsRead(userId) {
  await pool.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE', [userId]);
  await invalidateUserNotificationCaches(userId);
}

// 5. 删除单条已读通知（未读通知禁止删除）
async function deleteReadNotification(id, userId) {
  const { rows: existing } = await pool.query(
    'SELECT id, title, is_read FROM notifications WHERE id = $1 AND user_id = $2 LIMIT 1',
    [id, userId]
  );
  if (!existing[0]) return { status: 'not_found' };
  if (!existing[0].is_read) return { status: 'unread', title: existing[0].title };

  await pool.query('DELETE FROM notifications WHERE id = $1 AND user_id = $2 AND is_read = TRUE', [id, userId]);
  await invalidateUserNotificationCaches(userId);
  return { status: 'deleted', title: existing[0].title };
}

// 6. 批量删除已读通知（自动拦截未读通知，仅删除 is_read = TRUE 的记录）
async function bulkDeleteReadNotifications(ids, userId) {
  const { rows: targets } = await pool.query(
    'SELECT id, is_read FROM notifications WHERE id = ANY($1::uuid[]) AND user_id = $2',
    [ids, userId]
  );
  const readIds = targets.filter((r) => r.is_read).map((r) => r.id);
  const unreadCount = targets.filter((r) => !r.is_read).length;

  if (readIds.length === 0) {
    return { deletedCount: 0, skippedUnreadCount: unreadCount };
  }

  const { rowCount } = await pool.query(
    'DELETE FROM notifications WHERE id = ANY($1::uuid[]) AND user_id = $2 AND is_read = TRUE',
    [readIds, userId]
  );
  await invalidateUserNotificationCaches(userId);
  return { deletedCount: rowCount || 0, skippedUnreadCount: unreadCount };
}

module.exports = {
  createNotification,
  listUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteReadNotification,
  bulkDeleteReadNotifications,
};
