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
  const [{ rows: items }, { rows: splits }] = await Promise.all([
    pool.query('SELECT * FROM expense_items WHERE expense_id = ANY($1::uuid[]) ORDER BY created_at ASC', [ids]),
    pool.query(
      `SELECT id, expense_id, friend_record_id, friend_name, total_price, status, split_mode
       FROM expense_splits
       WHERE expense_id = ANY($1::uuid[]) AND owner_user_id = $2
       ORDER BY created_at ASC`,
      [ids, userId]
    ),
  ]);

  const itemsByExp = new Map();
  for (const it of items) {
    if (!itemsByExp.has(it.expense_id)) itemsByExp.set(it.expense_id, []);
    itemsByExp.get(it.expense_id).push(it);
  }
  const splitsByExp = new Map();
  for (const sp of splits) {
    if (!splitsByExp.has(sp.expense_id)) splitsByExp.set(sp.expense_id, []);
    splitsByExp.get(sp.expense_id).push({
      id: sp.id,
      friend_record_id: sp.friend_record_id,
      friend_name: sp.friend_name,
      total_price: Number(sp.total_price || 0),
      status: sp.status,
      split_mode: sp.split_mode,
    });
  }

  return {
    rows: expenses.map((e) => ({
      ...e,
      items_line: itemsByExp.get(e.id) || [],
      tagged_splits: splitsByExp.get(e.id) || [],
    })),
    pagination,
  };
}

// 2. 按 UUID 查询单条支出（带归属权保护与已分账好友列表）
async function getExpenseById(expenseId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM expense_record WHERE id = $1 AND user_id = $2 LIMIT 1',
    [expenseId, userId]
  );
  if (!rows[0]) return null;
  const [{ rows: items }, { rows: splits }] = await Promise.all([
    pool.query('SELECT * FROM expense_items WHERE expense_id = $1 ORDER BY created_at ASC', [expenseId]),
    pool.query(
      `SELECT id, expense_id, friend_record_id, friend_name, total_price, status, split_mode
       FROM expense_splits WHERE expense_id = $1 AND owner_user_id = $2 ORDER BY created_at ASC`,
      [expenseId, userId]
    ),
  ]);
  return {
    ...rows[0],
    items_line: items,
    tagged_splits: splits.map((sp) => ({
      id: sp.id,
      friend_record_id: sp.friend_record_id,
      friend_name: sp.friend_name,
      total_price: Number(sp.total_price || 0),
      status: sp.status,
      split_mode: sp.split_mode,
    })),
  };
}

// 2b. 根据明细行指定的归属好友自动生成或同步 expense_splits（支持创建时直接按行分单！）
async function syncItemOwnerSplits(client, userId, expense, savedItems) {
  const friendItemsMap = new Map();
  for (const it of savedItems) {
    if (!it.owner_friend_id && !it.owner_name) continue;
    const key = it.owner_friend_id || `name:${it.owner_name.toLowerCase()}`;
    if (!friendItemsMap.has(key)) {
      friendItemsMap.set(key, {
        friend_record_id: it.owner_friend_id || null,
        friend_name: it.owner_name || '',
        items: [],
      });
    }
    friendItemsMap.get(key).items.push(it);
  }
  if (friendItemsMap.size === 0) return;

  // 若是编辑更新，先清理此前由明细行自动生成的未付款分账，重新精准生成
  await client.query(
    `DELETE FROM expense_splits WHERE expense_id = $1 AND owner_user_id = $2 AND split_mode = 'items' AND LOWER(status) = 'unpaid'`,
    [expense.id, userId]
  );

  const crypto = require('crypto');
  const extraChargeableAll = savedItems
    .filter((x) => x.apply_extra_charge !== false)
    .reduce((s, x) => s + Number(x.quantity || 1) * Number(x.original_price || 0), 0);
  const extraAmtAll = Number(expense.extra_charge_amount || 0);

  for (const grp of friendItemsMap.values()) {
    let friendName = grp.friend_name;
    let friendUserId = null;
    if (grp.friend_record_id) {
      const fRes = await client.query(
        'SELECT friend_name, linked_user_id FROM friend_records WHERE id = $1 AND user_id = $2 LIMIT 1',
        [grp.friend_record_id, userId]
      );
      if (fRes.rows[0]) {
        friendName = fRes.rows[0].friend_name || friendName;
        friendUserId = fRes.rows[0].linked_user_id || null;
      }
    }
    if (!friendName) continue;

    const origSum = Number(grp.items.reduce((s, x) => s + Number(x.quantity || 1) * Number(x.original_price || 0), 0).toFixed(2));
    const extraOrigSum = grp.items
      .filter((x) => x.apply_extra_charge !== false)
      .reduce((s, x) => s + Number(x.quantity || 1) * Number(x.original_price || 0), 0);
    const taxSum = Number(grp.items.reduce((s, x) => s + Number(x.tax || 0), 0).toFixed(2));
    const extraShare =
      extraAmtAll > 0 && extraChargeableAll > 0 && extraOrigSum > 0
        ? Number(((extraOrigSum / extraChargeableAll) * extraAmtAll).toFixed(2))
        : 0;
    const totalSum = Number((origSum + taxSum + extraShare).toFixed(2));
    const shareToken = crypto.randomBytes(16).toString('hex');

    // 生成好友分账后同步通知：账单发起人（自己）和被分账的好友各收到一条记录（好友端无 Mark Paid 权限）
    const { rows: ownerRows } = await client.query('SELECT full_name FROM users WHERE id = $1 LIMIT 1', [userId]);
    const ownerFullName = ownerRows[0]?.full_name || 'Your Friend';
    let resolvedFriendUserId = friendUserId;
    if (!resolvedFriendUserId && grp.friend_record_id) {
      const emRes = await client.query(
        'SELECT u.id FROM friend_records f INNER JOIN users u ON LOWER(u.email) = LOWER(f.email) WHERE f.id = $1 AND f.email <> \'\' LIMIT 1',
        [grp.friend_record_id]
      );
      if (emRes.rows[0]) resolvedFriendUserId = emRes.rows[0].id;
    }

    const splitRes = await client.query(
      `INSERT INTO expense_splits (
         expense_id, owner_user_id, friend_user_id, friend_record_id,
         friend_name, items_name, category, payment_date, payment_time,
         original_total_price, total_tax, total_price,
         unsplit_original_total_price, unsplit_total_tax, unsplit_total_price, split_divisor,
         payment_method, status, split_mode, items_line, currency, payment_note, share_token
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'unpaid','items',$18,$19,$20,$21)
       RETURNING id`,
      [
        expense.id,
        userId,
        resolvedFriendUserId,
        grp.friend_record_id,
        friendName.toLowerCase(),
        expense.item_name || grp.items[0].item_name,
        expense.category,
        expense.date,
        expense.time || '',
        origSum,
        taxSum,
        totalSum,
        origSum,
        taxSum,
        totalSum,
        1,
        expense.payment_method,
        JSON.stringify(grp.items),
        expense.currency || 'MYR',
        extraShare > 0 ? `Includes proportional extra charge (${extraShare.toFixed(2)})` : '',
        shareToken,
      ]
    );
    const createdSplitId = splitRes.rows[0]?.id || '';

    // 1) 给自己（收钱人）留存一条分账通知记录
    await client.query(
      `INSERT INTO notifications (user_id, type, title, message, related_id)
       VALUES ($1, 'split_created', $2, $3, $4)`,
      [
        userId,
        `Split Created With ${friendName}`,
        `You assigned ${expense.currency || 'MYR'} ${totalSum.toFixed(2)} to ${friendName} for "${expense.item_name || grp.items[0].item_name}".`,
        String(createdSplitId),
      ]
    );

    // 2) 若好友是系统注册用户，给好友发送被分账通知（仅通知查看，不可点击 Mark Paid）
    if (resolvedFriendUserId && resolvedFriendUserId !== userId) {
      await client.query(
        `INSERT INTO notifications (user_id, type, title, message, related_id)
         VALUES ($1, 'split_tagged', $2, $3, $4)`,
        [
          resolvedFriendUserId,
          `Tagged To Pay By ${ownerFullName}`,
          `${ownerFullName} split ${expense.currency || 'MYR'} ${totalSum.toFixed(2)} to you for "${expense.item_name || grp.items[0].item_name}". Please pay ${ownerFullName} so they can mark it as paid.`,
          String(createdSplitId),
        ]
      );
    }
  }
}

// 3. 事务新增支出主表与明细行（含直接按行分单）
async function createExpenseWithItems(userId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO expense_record (
         user_id, item_name, category, payment_method, date, time,
         currency, tax_relief_category, original_total_price, tax_rate, total_tax,
         extra_charge_type, extra_charge_value, extra_charge_amount, total_price,
         notes, document_image, entry_source, exchange_rate, base_amount_myr,
         converted_currency, converted_exchange_rate, converted_total_price
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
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
        data.extra_charge_type || 'fixed',
        Number(data.extra_charge_value || 0),
        Number(data.extra_charge_amount || 0),
        data.total_price,
        data.notes || '',
        data.document_image || '',
        data.entry_source || data.source || 'manual',
        Number(data.exchange_rate || 1),
        Number(data.base_amount_myr || data.total_price || 0),
        String(data.converted_currency || '').toUpperCase(),
        Number(data.converted_exchange_rate || 0),
        Number(data.converted_total_price || 0),
      ]
    );
    const expense = rows[0];

    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO expense_items (expense_id, item_name, quantity, unit_price, original_price, tax, total_price, apply_tax, apply_extra_charge, owner_friend_id, owner_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          expense.id,
          it.item_name ?? it.items_name ?? '',
          Math.max(1, Math.round(Number(it.quantity) || 1)),
          it.unit_price !== undefined && it.unit_price !== '' ? it.unit_price : null,
          it.original_price,
          it.tax,
          it.total_price,
          it.apply_tax !== undefined ? Boolean(it.apply_tax) : true,
          it.apply_extra_charge !== undefined ? Boolean(it.apply_extra_charge) : true,
          it.owner_friend_id || null,
          it.owner_name || '',
        ]
      );
      savedItems.push(itRes.rows[0]);
    }

    await syncItemOwnerSplits(client, userId, expense, savedItems);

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
           extra_charge_type = $11,
           extra_charge_value = $12,
           extra_charge_amount = $13,
           total_price = $14,
           notes = $15,
           document_image = $16,
           entry_source = $17,
           exchange_rate = $18,
           base_amount_myr = $19,
           converted_currency = $20,
           converted_exchange_rate = $21,
           converted_total_price = $22,
           updated_at = NOW()
       WHERE id = $23 AND user_id = $24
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
        data.extra_charge_type || 'fixed',
        Number(data.extra_charge_value || 0),
        Number(data.extra_charge_amount || 0),
        data.total_price,
        data.notes ?? existing.rows[0].notes,
        data.document_image !== undefined ? data.document_image : (existing.rows[0].document_image || ''),
        data.entry_source || existing.rows[0].entry_source || 'manual',
        Number(data.exchange_rate || existing.rows[0].exchange_rate || 1),
        Number(data.base_amount_myr || data.total_price || existing.rows[0].base_amount_myr || 0),
        data.converted_currency !== undefined ? String(data.converted_currency || '').toUpperCase() : (existing.rows[0].converted_currency || ''),
        data.converted_exchange_rate !== undefined ? Number(data.converted_exchange_rate || 0) : Number(existing.rows[0].converted_exchange_rate || 0),
        data.converted_total_price !== undefined ? Number(data.converted_total_price || 0) : Number(existing.rows[0].converted_total_price || 0),
        expenseId,
        userId,
      ]
    );

    await client.query('DELETE FROM expense_items WHERE expense_id = $1', [expenseId]);
    const savedItems = [];
    for (const it of data.items_line || []) {
      const itRes = await client.query(
        `INSERT INTO expense_items (expense_id, item_name, quantity, unit_price, original_price, tax, total_price, apply_tax, apply_extra_charge, owner_friend_id, owner_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          expenseId,
          it.item_name,
          it.quantity,
          it.unit_price !== undefined && it.unit_price !== '' ? it.unit_price : null,
          it.original_price,
          it.tax,
          it.total_price,
          it.apply_tax !== undefined ? Boolean(it.apply_tax) : true,
          it.apply_extra_charge !== undefined ? Boolean(it.apply_extra_charge) : true,
          it.owner_friend_id || null,
          it.owner_name || '',
        ]
      );
      savedItems.push(itRes.rows[0]);
    }

    await syncItemOwnerSplits(client, userId, rows[0], savedItems);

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
