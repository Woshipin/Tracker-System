/**
 * 文件说明：收入模块数据库查询层（支持 1M+ Keyset Cursor 极速游标分页、B-tree 日期区间索引下推与明细行事务操作）
 */

const pool = require('../../config/db');
const { cacheGet, cacheGetOrLoad } = require('../../config/cache');
const { encodeCursor, decodeCursor } = require('../../middleware/pagination');
const {
  formatPgDate,
  assertValidDateFilters,
  monthToDateRange,
} = require('../../middleware/security');

async function listUserIncome(
  userId,
  { search = '', category = '', month = '', startDate = '', endDate = '', page = 1, limit = 25, cursor = '', skipCount = false } = {}
) {
  assertValidDateFilters({ month, startDate, endDate });

  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [userId];
  const conditions = ['i.user_id = $1'];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(i.income_name ILIKE $${idx} OR i.reference ILIKE $${idx} OR i.notes ILIKE $${idx})`);
  }
  if (category && category !== 'all' && category !== 'All') {
    params.push(category.toLowerCase());
    conditions.push(`i.category = $${params.length}`);
  }
  if (month) {
    const range = monthToDateRange(month);
    if (range) {
      params.push(range.start, range.endExclusive);
      conditions.push(`i.date >= $${params.length - 1}::date AND i.date < $${params.length}::date`);
    }
  }
  if (startDate) {
    params.push(startDate.trim());
    conditions.push(`i.date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate.trim());
    conditions.push(`i.date <= $${params.length}::date`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const decodedCursor = decodeCursor(cursor);
  const isCursorTurn = Boolean(decodedCursor && decodedCursor.d && decodedCursor.c && decodedCursor.id);
  let dataQuery;
  let dataParams;

  if (isCursorTurn) {
    const p1 = params.length + 1;
    const p2 = params.length + 2;
    const p3 = params.length + 3;
    const p4 = params.length + 4;
    dataQuery = `
      SELECT * FROM income_records i
      ${where}
        AND (i.date, i.created_at, i.id) < ($${p1}::date, $${p2}::timestamptz, $${p3}::uuid)
      ORDER BY i.date DESC, i.created_at DESC, i.id DESC
      LIMIT $${p4}
    `;
    dataParams = [...params, decodedCursor.d, decodedCursor.c, decodedCursor.id, safeLimit + 1];
  } else {
    dataQuery = `
      SELECT * FROM income_records i
      ${where}
      ORDER BY i.date DESC, i.created_at DESC, i.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    dataParams = [...params, safeLimit + 1, offset];
  }

  const countCacheKey = `inc_cnt:${userId}:${JSON.stringify(params.slice(1))}`;
  const [totalVal, dataRes] = await Promise.all([
    isCursorTurn || skipCount
      ? cacheGet(countCacheKey)
      : cacheGetOrLoad(countCacheKey, 15, async () => {
          const r = await pool.query(`SELECT COUNT(*)::bigint AS total FROM income_records i ${where}`, params);
          return Number(r.rows[0]?.total || 0);
        }),
    pool.query(dataQuery, dataParams),
  ]);

  const hasMore = dataRes.rows.length > safeLimit;
  const records = hasMore ? dataRes.rows.slice(0, safeLimit) : dataRes.rows;
  const lastRow = records[records.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor({ d: formatPgDate(lastRow.date), c: lastRow.created_at, id: lastRow.id })
      : null;

  const total = typeof totalVal === 'number' ? totalVal : records.length;
  const pagination = {
    total,
    page: safePage,
    limit: safeLimit,
    total_pages: typeof totalVal === 'number' ? Math.max(Math.ceil(total / safeLimit), 1) : 1,
    next_cursor: nextCursor,
    has_more: hasMore,
    pagination_mode: isCursorTurn ? 'keyset_cursor' : 'hybrid_offset_cursor',
  };

  return {
    rows: records,
    pagination,
  };
}

async function getIncomeById(id, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM income_records WHERE id = $1 AND user_id = $2 LIMIT 1',
    [id, userId]
  );
  return rows[0] || null;
}

async function createIncomeRecord(userId, data) {
  const { rows } = await pool.query(
    `INSERT INTO income_records (
       user_id, income_name, category, reference, date, time,
       total_amount, original_total_price, total_tax, currency, notes,
       document_image, entry_source, exchange_rate, base_amount_myr,
       converted_currency, converted_exchange_rate, converted_total_price
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     RETURNING *`,
    [
      userId,
      data.income_name,
      data.category,
      data.reference || '',
      data.date,
      data.time,
      data.total_amount,
      data.original_total_price,
      data.total_tax,
      data.currency || 'MYR',
      data.notes || '',
      data.document_image || '',
      data.entry_source || data.source || 'manual',
      Number(data.exchange_rate || 1),
      Number(data.base_amount_myr || data.total_amount || 0),
      String(data.converted_currency || '').toUpperCase(),
      Number(data.converted_exchange_rate || 0),
      Number(data.converted_total_price || 0),
    ]
  );
  return rows[0];
}

async function updateIncomeRecord(id, userId, data) {
  const existing = await pool.query(
    'SELECT * FROM income_records WHERE id = $1 AND user_id = $2 LIMIT 1',
    [id, userId]
  );
  if (!existing.rows[0]) return null;

  const { rows } = await pool.query(
    `UPDATE income_records
     SET income_name = $1,
         category = $2,
         reference = $3,
         date = $4,
         time = $5,
         total_amount = $6,
         original_total_price = $7,
         total_tax = $8,
         currency = $9,
         notes = $10,
         document_image = $11,
         entry_source = $12,
         exchange_rate = $13,
         base_amount_myr = $14,
         converted_currency = $15,
         converted_exchange_rate = $16,
         converted_total_price = $17,
         updated_at = NOW()
     WHERE id = $18 AND user_id = $19
     RETURNING *`,
    [
      data.income_name || existing.rows[0].income_name,
      data.category || existing.rows[0].category,
      data.reference ?? existing.rows[0].reference,
      data.date || existing.rows[0].date,
      data.time || existing.rows[0].time,
      data.total_amount,
      data.original_total_price,
      data.total_tax,
      data.currency || existing.rows[0].currency,
      data.notes ?? existing.rows[0].notes,
      data.document_image !== undefined ? data.document_image : (existing.rows[0].document_image || ''),
      data.entry_source || existing.rows[0].entry_source || 'manual',
      Number(data.exchange_rate || existing.rows[0].exchange_rate || 1),
      Number(data.base_amount_myr || data.total_amount || existing.rows[0].base_amount_myr || 0),
      data.converted_currency !== undefined ? String(data.converted_currency || '').toUpperCase() : (existing.rows[0].converted_currency || ''),
      data.converted_exchange_rate !== undefined ? Number(data.converted_exchange_rate || 0) : Number(existing.rows[0].converted_exchange_rate || 0),
      data.converted_total_price !== undefined ? Number(data.converted_total_price || 0) : Number(existing.rows[0].converted_total_price || 0),
      id,
      userId,
    ]
  );
  return rows[0];
}

async function deleteIncomeRecord(id, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM income_records WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  return rowCount > 0;
}

module.exports = {
  listUserIncome,
  getIncomeById,
  createIncomeRecord,
  createIncomeWithItems: createIncomeRecord,
  updateIncomeRecord,
  deleteIncomeRecord,
};
