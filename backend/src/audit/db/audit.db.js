/**
 * 文件说明：系统审计日志数据库操作层（支持自动写入、PostgreSQL 声明式按月分区裁剪 TIMESTAMPTZ 范围过滤与 1M+ Keyset 游标极速查询）
 */

const pool = require('../../config/db');
const { cacheGetOrLoad, cacheDelPrefix } = require('../../config/cache');
const { encodeCursor, decodeCursor } = require('../../middleware/pagination');
const { assertValidDateFilters, monthToDateRange } = require('../../middleware/security');
const { logSystemEvent } = require('../../services/systemLogger.service');

// 1. 生成易读的日志编号（如 Log-4821）
function generateLogCode() {
  return `Log-${Math.floor(1000 + Math.random() * 9000)}`;
}

// 2. 写入一条系统审计日志（供所有后端模块统一调用，写入后同步失效审计计数短缓存）
async function insertAuditLog({
  actorUserId = null,
  actor = null,
  actorEmail = null,
  role = null,
  actorRole = null,
  module = 'System',
  action = 'Action',
  target = null,
  targetType = '',
  targetId = '',
  details = '',
}) {
  try {
    const finalActor = actor || actorEmail || 'System';
    const finalRole = role || actorRole || 'system';
    const finalTarget =
      target ||
      (targetType ? `${targetType}${targetId ? ` #${String(targetId).slice(0, 12)}` : ''}` : '-');
    const finalDetails =
      typeof details === 'string'
        ? details
        : details && Object.keys(details).length > 0
        ? JSON.stringify(details)
        : '';

    const logCode = generateLogCode();
    const { rows } = await pool.query(
      `INSERT INTO audit_logs (log_code, actor_user_id, actor, role, module, action, target, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [logCode, actorUserId || null, finalActor, finalRole, module, action, finalTarget, finalDetails]
    );
    cacheDelPrefix('aud_cnt:').catch(() => {});
    logSystemEvent('info', 'audit_action', `[${module}] ${action}: ${finalTarget}`, {
      actor: finalActor,
      role: finalRole,
      module,
      action,
      target: finalTarget,
      details: finalDetails,
    });
    return rows[0];
  } catch (err) {
    console.error('审计日志写入失败:', err.message);
    return null;
  }
}

// 3. 分页 + 搜索 + 模块/操作/日期筛选查询（使用 TIMESTAMPTZ 范围谓词触发 PostgreSQL 声明式分区裁剪）
async function listAuditLogs({
  page = 1,
  limit = 25,
  cursor = '',
  skipCount = false,
  search = '',
  module = '',
  action = '',
  month = '',
  startDate = '',
  endDate = '',
} = {}) {
  assertValidDateFilters({ month, startDate, endDate });

  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const conditions = [];
  const params = [];

  if (module && module !== 'All') {
    params.push(module);
    conditions.push(`module = $${params.length}`);
  }
  if (action && action !== 'All') {
    params.push(action);
    conditions.push(`action = $${params.length}`);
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
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(actor ILIKE $${idx} OR target ILIKE $${idx} OR details ILIKE $${idx} OR log_code ILIKE $${idx} OR module ILIKE $${idx} OR action ILIKE $${idx})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const decodedCursor = decodeCursor(cursor);
  let dataQuery;
  let dataParams;

  if (decodedCursor && decodedCursor.c && decodedCursor.id) {
    const p1 = params.length + 1;
    const p2 = params.length + 2;
    const p3 = params.length + 3;
    const extraCond = conditions.length > 0 ? `${whereClause} AND` : 'WHERE';
    dataQuery = `
      SELECT id, log_code, actor_user_id, actor, role, module, action, target, details, created_at
      FROM audit_logs
      ${extraCond} (created_at, id) < ($${p1}::timestamptz, $${p2}::uuid)
      ORDER BY created_at DESC, id DESC
      LIMIT $${p3}
    `;
    dataParams = [...params, decodedCursor.c, decodedCursor.id, safeLimit + 1];
  } else {
    dataQuery = `
      SELECT id, log_code, actor_user_id, actor, role, module, action, target, details, created_at
      FROM audit_logs
      ${whereClause}
      ORDER BY created_at DESC, id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    dataParams = [...params, safeLimit + 1, offset];
  }

  const needCount = !decodedCursor && !skipCount;
  const countCacheKey = `aud_cnt:${JSON.stringify(params)}`;

  const [total, dataRes] = await Promise.all([
    needCount
      ? cacheGetOrLoad(countCacheKey, 15, async () => {
          const r = await pool.query(`SELECT COUNT(*)::bigint AS total FROM audit_logs ${whereClause}`, params);
          return Number(r.rows[0]?.total || 0);
        })
      : Promise.resolve(null),
    pool.query(dataQuery, dataParams),
  ]);

  const hasMore = dataRes.rows.length > safeLimit;
  const items = hasMore ? dataRes.rows.slice(0, safeLimit) : dataRes.rows;
  const lastRow = items[items.length - 1];
  const nextCursor = hasMore && lastRow ? encodeCursor({ c: lastRow.created_at, id: lastRow.id }) : null;
  const resolvedTotal = total !== null ? total : items.length;

  return {
    items,
    pagination: {
      total: resolvedTotal,
      page: safePage,
      limit: safeLimit,
      totalPages: total !== null ? Math.max(Math.ceil(resolvedTotal / safeLimit), 1) : 1,
      next_cursor: nextCursor,
      has_more: hasMore,
      pagination_mode: decodedCursor ? 'keyset_cursor' : 'hybrid_offset_cursor',
    },
  };
}

// 4. 根据 UUID 删除审计日志
async function deleteAuditLogById(id) {
  const { rows } = await pool.query('DELETE FROM audit_logs WHERE id = $1 RETURNING id', [id]);
  await cacheDelPrefix('aud_cnt:');
  return rows[0] || null;
}

module.exports = {
  insertAuditLog,
  listAuditLogs,
  deleteAuditLogById,
};
