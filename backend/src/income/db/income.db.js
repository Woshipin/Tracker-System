/**
 * 文件说明：收入模块数据库查询层（支持 1M+ Keyset Cursor 游标分页、多币种 MYR 换算与明细行事务操作）
 */

const pool = require('../../config/db');
const { encodeCursor, decodeCursor } = require('../../middleware/pagination');
const { formatPgDate } = require('../../middleware/security');

async function listUserIncome(
  userId,
  { search = '', category = '', month = '', startDate = '', endDate = '', page = 1, limit = 25, cursor = '' } = {}
) {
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
    params.push(month);
    conditions.push(`TO_CHAR(i.income_date, 'YYYY-MM') = $${params.length}`);
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`i.income_date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`i.income_date <= $${params.length}::date`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const decodedCursor = decodeCursor(cursor);
  let dataQuery;
  let dataParams;

  if (decodedCursor && decodedCursor.d && decodedCursor.c && decodedCursor.id) {
    const p1 = params.length + 1;
    const p2 = params.length + 2;
    const p3 = params.length + 3;
    const p4 = params.length + 4;
    dataQuery = `
      SELECT * FROM income_records i
      ${where}
        AND (i.income_date, i.created_at, i.id) < ($${p1}::date, $${p2}::timestamptz, $${p3}::uuid)
      ORDER BY i.income_date DESC, i.created_at DESC, i.id DESC
      LIMIT $${p4}
    `;
    dataParams = [...params, decodedCursor.d, decodedCursor.c, decodedCursor.id, safeLimit + 1];
  } else {
    dataQuery = `
      SELECT * FROM income_records i
      ${where}
      ORDER BY i.income_date DESC, i.created_at DESC, i.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    dataParams = [...params, safeLimit + 1, offset];
  }

  const [countRes, dataRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM income_records i ${where}`, params),
    pool.query(dataQuery, dataParams),
  ]);

  const hasMore = dataRes.rows.length > safeLimit;
  const records = hasMore ? dataRes.rows.slice(0, safeLimit) : dataRes.rows;
  const lastRow = records[records.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor({ d: formatPgDate(lastRow.income_date), c: lastRow.created_at, id: lastRow.id })
      : null;

  const total = Number(countRes.rows[0]?.total || 0);
  const pagination = {
    total,
    page: safePage,
    limit: safeLimit,
    total_pages: Math.max(Math.ceil(total / safeLimit), 1),
    next_cursor: nextCursor,
    has_more: hasMore,
  };

  if (records.length === 0) return { rows: [], pagination };

  const ids = records.map((r) => r.id);
  const { rows: items } = await pool.query(
    'SELECT * FROM income_items WHERE income_id = ANY($1::uuid[]) ORDER BY created_at ASC',
    [ids]
  );

  const itemsByInc = new Map();
  for (const it of items) {
    if (!itemsByInc.has(it.income_id)) itemsByInc.set(it.income_id, []);
    itemsByInc.get(it.income_id).push(it);
  }

  return {
    rows: records.map((r) => ({ ...r, items_line: itemsByInc.get(r.id) || [] })),
    pagination,
  };
}

async function getIncomeById(id, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM income_records WHERE id = $1 AND user_id = $2 LIMIT 1',
    [id, userId]
  );
  if (!rows[0]) return null;
  const { rows: items } = await pool.query(
    'SELECT * FROM income_items WHERE income_id = $1 ORDER BY created_at ASC',
    [id]
  );
  return { ...rows[0], items_line: items };
}

async function createIncomeRecord(userId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO income_records (
         user_id, income_name, category, reference, income_date, income_time,
         original_total_price, total_tax, total_amount, source, currency, exchange_rate, base_amount_myr, notes
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        userId,
        data.income_name,
        data.category,
        data.reference || '',
        data.date,
        data.time,
        data.original_total_price,
        data.total_tax,
        data.total_amount,
        data.source || 'manual',
        data.currency || 'MYR',
        Number(data.exchange_rate || 1),
        Number(data.base_amount_myr || data.total_amount || 0),
        data.notes || '',
      ]
    );
    const income = rows[0];

    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO income_items (income_id, items_name, quantity, original_price, tax, total_price)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *`,
        [income.id, it.items_name, it.quantity, it.original_price, it.tax, it.total_price]
      );
      savedItems.push(itRes.rows[0]);
    }

    await client.query('COMMIT');
    return { ...income, items_line: savedItems };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function updateIncomeRecord(id, userId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT * FROM income_records WHERE id = $1 AND user_id = $2 LIMIT 1',
      [id, userId]
    );
    if (!existing.rows[0]) {
      await client.query('ROLLBACK');
      return null;
    }

    const { rows } = await client.query(
      `UPDATE income_records
       SET income_name = $1,
           category = $2,
           reference = $3,
           income_date = $4,
           income_time = $5,
           original_total_price = $6,
           total_tax = $7,
           total_amount = $8,
           source = $9,
           currency = $10,
           exchange_rate = $11,
           base_amount_myr = $12,
           notes = $13,
           updated_at = NOW()
       WHERE id = $14 AND user_id = $15
       RETURNING *`,
      [
        data.income_name || existing.rows[0].income_name,
        data.category || existing.rows[0].category,
        data.reference ?? existing.rows[0].reference,
        data.date || existing.rows[0].income_date,
        data.time || existing.rows[0].income_time,
        data.original_total_price,
        data.total_tax,
        data.total_amount,
        data.source || existing.rows[0].source,
        data.currency || existing.rows[0].currency,
        Number(data.exchange_rate || existing.rows[0].exchange_rate || 1),
        Number(data.base_amount_myr || data.total_amount || existing.rows[0].base_amount_myr || 0),
        data.notes ?? existing.rows[0].notes,
        id,
        userId,
      ]
    );

    await client.query('DELETE FROM income_items WHERE income_id = $1', [id]);
    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO income_items (income_id, items_name, quantity, original_price, tax, total_price)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *`,
        [id, it.items_name, it.quantity, it.original_price, it.tax, it.total_price]
      );
      savedItems.push(itRes.rows[0]);
    }

    await client.query('COMMIT');
    return { ...rows[0], items_line: savedItems };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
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
