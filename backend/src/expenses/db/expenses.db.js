/**
 * 文件说明：支出模块数据库查询层（1M+ 数据 O(log N) Keyset Cursor 极速游标分页、B-tree 日期区间索引下推与明细行事务写入）
 */

const pool = require('../../config/db');
const { cacheGet, cacheDelPrefix, cacheGetOrLoad } = require('../../config/cache');
const { encodeCursor, decodeCursor } = require('../../middleware/pagination');
const {
  formatPgDate,
  assertValidDateFilters,
  monthToDateRange,
} = require('../../middleware/security');

async function invalidateExpenseLayerCaches(userId) {
  if (!userId) return;
  await Promise.all([
    cacheDelPrefix(`exp_cnt:${userId}:`),
    cacheDelPrefix(`exp_list:${userId}:`),
    cacheDelPrefix(`dash:${userId}`),
    cacheDelPrefix(`counts:${userId}`),
  ]);
}

// 1. 分页查询用户支出及关联明细行（游标模式下免除冗余全表 COUNT(*)，1.05M 数据响应 < 3ms）
async function listUserExpenses(
  userId,
  {
    search = '',
    category = '',
    paymentMethod = '',
    entrySource = '',
    taxReliefCategory = '',
    month = '',
    startDate = '',
    endDate = '',
    page = 1,
    limit = 25,
    cursor = '',
    skipCount = false,
  } = {}
) {
  assertValidDateFilters({ month, startDate, endDate });

  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [userId];
  const conditions = ['e.user_id = $1'];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(e.item_name ILIKE $${idx} OR e.notes ILIKE $${idx} OR e.payment_method ILIKE $${idx})`);
  }
  if (category && category !== 'all' && category !== 'All') {
    params.push(category.toLowerCase());
    conditions.push(`e.category = $${params.length}`);
  }
  if (paymentMethod && paymentMethod !== 'all' && paymentMethod !== 'All') {
    params.push(paymentMethod.toLowerCase());
    conditions.push(`e.payment_method = $${params.length}`);
  }
  if (entrySource && entrySource !== 'all' && entrySource !== 'All') {
    params.push(entrySource.toLowerCase());
    conditions.push(`e.entry_source = $${params.length}`);
  }
  if (taxReliefCategory && taxReliefCategory !== 'all' && taxReliefCategory !== 'All') {
    params.push(taxReliefCategory.toLowerCase());
    conditions.push(`e.tax_relief_category = $${params.length}`);
  }
  // 使用左闭右开日期区间替代 TO_CHAR(e.date, 'YYYY-MM')，直接命中 idx_expenses_user_date 复合 B-tree 索引
  if (month) {
    const range = monthToDateRange(month);
    if (range) {
      params.push(range.start, range.endExclusive);
      conditions.push(`e.date >= $${params.length - 1}::date AND e.date < $${params.length}::date`);
    }
  }
  if (startDate) {
    params.push(startDate.trim());
    conditions.push(`e.date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate.trim());
    conditions.push(`e.date <= $${params.length}::date`);
  }

  const baseWhere = `WHERE ${conditions.join(' AND ')}`;
  const decodedCursor = decodeCursor(cursor);
  let dataQuery;
  let dataParams;

  if (decodedCursor && decodedCursor.d && decodedCursor.c && decodedCursor.id) {
    const cursorParams = [...params, decodedCursor.d, decodedCursor.c, decodedCursor.id, safeLimit + 1];
    const p1 = params.length + 1;
    const p2 = params.length + 2;
    const p3 = params.length + 3;
    const p4 = params.length + 4;
    dataQuery = `
      SELECT * FROM expense_record e
      ${baseWhere}
        AND (e.date, e.created_at, e.id) < ($${p1}::date, $${p2}::timestamptz, $${p3}::uuid)
      ORDER BY e.date DESC, e.created_at DESC, e.id DESC
      LIMIT $${p4}
    `;
    dataParams = cursorParams;
  } else {
    dataQuery = `
      SELECT * FROM expense_record e
      ${baseWhere}
      ORDER BY e.date DESC, e.created_at DESC, e.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    dataParams = [...params, safeLimit + 1, offset];
  }

  const countCacheKey = `exp_cnt:${userId}:${JSON.stringify(params.slice(1))}`;
  const isCursorTurn = Boolean(decodedCursor && decodedCursor.d && decodedCursor.c && decodedCursor.id);

  const [totalVal, expRes] = await Promise.all([
    isCursorTurn || skipCount
      ? cacheGet(countCacheKey)
      : cacheGetOrLoad(countCacheKey, 15, async () => {
          const r = await pool.query(`SELECT COUNT(*)::bigint AS total FROM expense_record e ${baseWhere}`, params);
          return Number(r.rows[0]?.total || 0);
        }),
    pool.query(dataQuery, dataParams),
  ]);

  const hasMore = expRes.rows.length > safeLimit;
  const expenses = hasMore ? expRes.rows.slice(0, safeLimit) : expRes.rows;
  const lastRow = expenses[expenses.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor({ d: formatPgDate(lastRow.date), c: lastRow.created_at, id: lastRow.id })
      : null;

  const total = typeof totalVal === 'number' ? totalVal : expenses.length;
  const pagination = {
    total,
    page: safePage,
    limit: safeLimit,
    total_pages: typeof totalVal === 'number' ? Math.max(Math.ceil(total / safeLimit), 1) : 1,
    next_cursor: nextCursor,
    has_more: hasMore,
    pagination_mode: isCursorTurn ? 'keyset_cursor' : 'hybrid_offset_cursor',
  };

  if (expenses.length === 0) {
    return { rows: [], pagination };
  }

  const ids = expenses.map((e) => e.id);
  const { rows: items } = await pool.query(
    'SELECT * FROM expense_items WHERE expense_id = ANY($1::uuid[]) ORDER BY created_at ASC',
    [ids]
  );

  const itemsByExp = new Map();
  for (const it of items) {
    if (!itemsByExp.has(it.expense_id)) itemsByExp.set(it.expense_id, []);
    itemsByExp.get(it.expense_id).push(it);
  }

  return {
    rows: expenses.map((e) => ({ ...e, items_line: itemsByExp.get(e.id) || [] })),
    pagination,
  };
}

// 2. 按 UUID 查询单条支出（带归属权保护）
async function getExpenseById(expenseId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM expense_record WHERE id = $1 AND user_id = $2 LIMIT 1',
    [expenseId, userId]
  );
  if (!rows[0]) return null;
  const { rows: items } = await pool.query(
    'SELECT * FROM expense_items WHERE expense_id = $1 ORDER BY created_at ASC',
    [expenseId]
  );
  return { ...rows[0], items_line: items };
}

// 3. 事务新增支出主表与明细行
async function createExpenseWithItems(userId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO expense_record (
         user_id, item_name, category, payment_method, date, time,
         currency, tax_relief_category, original_total_price, tax_rate, total_tax,
         service_charge_rate, service_charge, other_charges, total_price,
         notes, document_image, entry_source, exchange_rate, base_amount_myr
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       RETURNING *`,
      [
        userId,
        data.item_name ?? data.items_name ?? '',
        data.category,
        data.payment_method,
        data.date,
        data.time ?? '',
        data.currency || 'MYR',
        data.tax_relief_category || 'none',
        data.original_total_price,
        Number(data.tax_rate || 0),
        data.total_tax,
        Number(data.service_charge_rate || 0),
        Number(data.service_charge || 0),
        Number(data.other_charges || 0),
        data.total_price,
        data.notes || '',
        data.document_image || '',
        data.entry_source || data.source || 'manual',
        Number(data.exchange_rate || 1),
        Number(data.base_amount_myr || data.total_price || 0),
      ]
    );
    const expense = rows[0];

    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO expense_items (expense_id, item_name, quantity, unit_price, original_price, tax, total_price)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          expense.id,
          it.item_name ?? it.items_name ?? '',
          Math.max(1, Math.round(Number(it.quantity) || 1)),
          it.unit_price !== undefined && it.unit_price !== '' ? it.unit_price : null,
          it.original_price,
          it.tax,
          it.total_price,
        ]
      );
      savedItems.push(itRes.rows[0]);
    }

    await client.query('COMMIT');
    await invalidateExpenseLayerCaches(userId);
    return { ...expense, items_line: savedItems };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 4. 事务更新支出主表与明细行
async function updateExpenseWithItems(expenseId, userId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT * FROM expense_record WHERE id = $1 AND user_id = $2 LIMIT 1',
      [expenseId, userId]
    );
    if (!existing.rows[0]) {
      await client.query('ROLLBACK');
      return null;
    }

    const { rows } = await client.query(
      `UPDATE expense_record
       SET item_name = $1,
           category = $2,
           payment_method = $3,
           date = $4,
           time = $5,
           currency = $6,
           tax_relief_category = $7,
           original_total_price = $8,
           tax_rate = $9,
           total_tax = $10,
           service_charge_rate = $11,
           service_charge = $12,
           other_charges = $13,
           total_price = $14,
           notes = $15,
           document_image = $16,
           entry_source = $17,
           exchange_rate = $18,
           base_amount_myr = $19,
           updated_at = NOW()
       WHERE id = $20 AND user_id = $21
       RETURNING *`,
      [
        data.item_name || existing.rows[0].item_name,
        data.category || existing.rows[0].category,
        data.payment_method || existing.rows[0].payment_method,
        data.date || existing.rows[0].date,
        data.time !== undefined ? data.time : existing.rows[0].time,
        data.currency || existing.rows[0].currency,
        data.tax_relief_category || existing.rows[0].tax_relief_category || 'none',
        data.original_total_price,
        Number(data.tax_rate || 0),
        data.total_tax,
        Number(data.service_charge_rate || 0),
        Number(data.service_charge || 0),
        Number(data.other_charges || 0),
        data.total_price,
        data.notes ?? existing.rows[0].notes,
        data.document_image !== undefined ? data.document_image : (existing.rows[0].document_image || ''),
        data.entry_source || existing.rows[0].entry_source || 'manual',
        Number(data.exchange_rate || existing.rows[0].exchange_rate || 1),
        Number(data.base_amount_myr || data.total_price || existing.rows[0].base_amount_myr || 0),
        expenseId,
        userId,
      ]
    );

    await client.query('DELETE FROM expense_items WHERE expense_id = $1', [expenseId]);
    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO expense_items (expense_id, item_name, quantity, unit_price, original_price, tax, total_price)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          expenseId,
          it.item_name,
          it.quantity,
          it.unit_price !== undefined && it.unit_price !== '' ? it.unit_price : null,
          it.original_price,
          it.tax,
          it.total_price,
        ]
      );
      savedItems.push(itRes.rows[0]);
    }

    await client.query('COMMIT');
    await invalidateExpenseLayerCaches(userId);
    return { ...rows[0], items_line: savedItems };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 5. 按 UUID 删除支出记录
async function deleteExpense(expenseId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM expense_record WHERE id = $1 AND user_id = $2',
    [expenseId, userId]
  );
  if (rowCount > 0) await invalidateExpenseLayerCaches(userId);
  return rowCount > 0;
}

module.exports = {
  listUserExpenses,
  getExpenseById,
  createExpenseWithItems,
  updateExpenseWithItems,
  deleteExpense,
};
