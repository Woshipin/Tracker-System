/**
 * 文件说明：支出模块数据库查询层（支持 1M+ 数据 Keyset Cursor 游标分页 + 传统分页、多币种 MYR 换算、LHDN 标签与明细行事务写入）
 */

const pool = require('../../config/db');
const { encodeCursor, decodeCursor } = require('../../middleware/pagination');
const { formatPgDate } = require('../../middleware/security');

// 1. 分页查询用户支出及关联明细行（同时支持 O(log N) Keyset Cursor 游标分页与常规页码分页）
async function listUserExpenses(
  userId,
  {
    search = '',
    category = '',
    paymentMethod = '',
    source = '',
    taxReliefCategory = '',
    month = '',
    startDate = '',
    endDate = '',
    page = 1,
    limit = 25,
    cursor = '',
  } = {}
) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  const params = [userId];
  const conditions = ['e.user_id = $1'];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(e.items_name ILIKE $${idx} OR e.notes ILIKE $${idx} OR e.payment_method ILIKE $${idx})`);
  }
  if (category && category !== 'all' && category !== 'All') {
    params.push(category.toLowerCase());
    conditions.push(`e.category = $${params.length}`);
  }
  if (paymentMethod && paymentMethod !== 'all' && paymentMethod !== 'All') {
    params.push(paymentMethod.toLowerCase());
    conditions.push(`e.payment_method = $${params.length}`);
  }
  if (source && source !== 'all' && source !== 'All') {
    params.push(source.toLowerCase());
    conditions.push(`e.source = $${params.length}`);
  }
  if (taxReliefCategory && taxReliefCategory !== 'all' && taxReliefCategory !== 'All') {
    params.push(taxReliefCategory.toLowerCase());
    conditions.push(`e.tax_relief_category = $${params.length}`);
  }
  if (month) {
    params.push(month);
    conditions.push(`TO_CHAR(e.expense_date, 'YYYY-MM') = $${params.length}`);
  }
  if (startDate) {
    params.push(startDate);
    conditions.push(`e.expense_date >= $${params.length}::date`);
  }
  if (endDate) {
    params.push(endDate);
    conditions.push(`e.expense_date <= $${params.length}::date`);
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
      SELECT * FROM expenses e
      ${baseWhere}
        AND (e.expense_date, e.created_at, e.id) < ($${p1}::date, $${p2}::timestamptz, $${p3}::uuid)
      ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
      LIMIT $${p4}
    `;
    dataParams = cursorParams;
  } else {
    dataQuery = `
      SELECT * FROM expenses e
      ${baseWhere}
      ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    dataParams = [...params, safeLimit + 1, offset];
  }

  const [countRes, expRes] = await Promise.all([
    pool.query(`SELECT COUNT(*)::bigint AS total FROM expenses e ${baseWhere}`, params),
    pool.query(dataQuery, dataParams),
  ]);

  const hasMore = expRes.rows.length > safeLimit;
  const expenses = hasMore ? expRes.rows.slice(0, safeLimit) : expRes.rows;
  const lastRow = expenses[expenses.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor({ d: formatPgDate(lastRow.expense_date), c: lastRow.created_at, id: lastRow.id })
      : null;

  const total = Number(countRes.rows[0]?.total || 0);
  const pagination = {
    total,
    page: safePage,
    limit: safeLimit,
    total_pages: Math.max(Math.ceil(total / safeLimit), 1),
    next_cursor: nextCursor,
    has_more: hasMore,
    pagination_mode: decodedCursor ? 'keyset_cursor' : 'hybrid_offset_cursor',
  };

  if (expenses.length === 0) {
    return { rows: [], pagination };
  }

  // 批量查询当前页所有支出的明细行（避免 N+1 查询）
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
    'SELECT * FROM expenses WHERE id = $1 AND user_id = $2 LIMIT 1',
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
      `INSERT INTO expenses (
         user_id, items_name, category, expense_date, expense_time,
         original_total_price, total_tax, total_price, payment_method, source,
         currency, exchange_rate, base_amount_myr, tax_relief_category, notes
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        userId,
        data.items_name,
        data.category,
        data.date,
        data.time,
        data.original_total_price,
        data.total_tax,
        data.total_price,
        data.payment_method,
        data.source,
        data.currency || 'MYR',
        Number(data.exchange_rate || 1),
        Number(data.base_amount_myr || data.total_price || 0),
        data.tax_relief_category || 'none',
        data.notes || '',
      ]
    );
    const expense = rows[0];

    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO expense_items (expense_id, items_name, quantity, original_price, tax, total_price)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *`,
        [expense.id, it.items_name, it.quantity, it.original_price, it.tax, it.total_price]
      );
      savedItems.push(itRes.rows[0]);
    }

    await client.query('COMMIT');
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
      'SELECT * FROM expenses WHERE id = $1 AND user_id = $2 LIMIT 1',
      [expenseId, userId]
    );
    if (!existing.rows[0]) {
      await client.query('ROLLBACK');
      return null;
    }

    const { rows } = await client.query(
      `UPDATE expenses
       SET items_name = $1,
           category = $2,
           expense_date = $3,
           expense_time = $4,
           original_total_price = $5,
           total_tax = $6,
           total_price = $7,
           payment_method = $8,
           source = $9,
           currency = $10,
           exchange_rate = $11,
           base_amount_myr = $12,
           tax_relief_category = $13,
           notes = $14,
           updated_at = NOW()
       WHERE id = $15 AND user_id = $16
       RETURNING *`,
      [
        data.items_name || existing.rows[0].items_name,
        data.category || existing.rows[0].category,
        data.date || existing.rows[0].expense_date,
        data.time || existing.rows[0].expense_time,
        data.original_total_price,
        data.total_tax,
        data.total_price,
        data.payment_method || existing.rows[0].payment_method,
        data.source || existing.rows[0].source,
        data.currency || existing.rows[0].currency,
        Number(data.exchange_rate || existing.rows[0].exchange_rate || 1),
        Number(data.base_amount_myr || data.total_price || existing.rows[0].base_amount_myr || 0),
        data.tax_relief_category || existing.rows[0].tax_relief_category || 'none',
        data.notes ?? existing.rows[0].notes,
        expenseId,
        userId,
      ]
    );

    await client.query('DELETE FROM expense_items WHERE expense_id = $1', [expenseId]);
    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO expense_items (expense_id, items_name, quantity, original_price, tax, total_price)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *`,
        [expenseId, it.items_name, it.quantity, it.original_price, it.tax, it.total_price]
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

// 5. 按 UUID 删除支出记录
async function deleteExpense(expenseId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM expenses WHERE id = $1 AND user_id = $2',
    [expenseId, userId]
  );
  return rowCount > 0;
}

module.exports = {
  listUserExpenses,
  getExpenseById,
  createExpenseWithItems,
  updateExpenseWithItems,
  deleteExpense,
};
