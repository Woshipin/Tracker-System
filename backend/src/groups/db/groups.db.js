/**
 * 文件说明：群组多人群账模块数据库查询层（批量零 N+1 加载、跨组越权成员强校验、防级联误删账单保护与最优清账计算）
 */

const pool = require('../../config/db');
const { formatPgDate } = require('../../middleware/security');
const { simplifyGroupDebts } = require('../services/debtSimplifier');
const { convertToMyr } = require('../../fx/services/fx.service');

// 1. 组装单个群组 DTO 并计算最小转账次数债务简化结果 + 每笔账单成员已付/待付状态、付款人 user_id 与整单 Complete/Pending 状态
function assembleGroupDto(groupRow, membersRows, expensesRows, settlementsRows) {
  if (!groupRow) return null;
  const memberById = new Map(membersRows.map((m) => [m.id, m]));
  const memberNameById = new Map(membersRows.map((m) => [m.id, m.member_name]));

  const expenses = expensesRows.map((e) => {
    const amount = Number(e.amount || 0);
    const baseMyr = Number(e.base_amount_myr || e.amount || 0);
    const splitMode = String(e.split_mode || 'equal').toLowerCase();
    const customSplits = e.custom_splits && typeof e.custom_splits === 'object' ? e.custom_splits : {};
    const splitMemberIds = Array.isArray(e.split_member_ids) ? e.split_member_ids : [];
    const paidMemberIds = Array.isArray(e.paid_member_ids) ? e.paid_member_ids : [];
    const paidSet = new Set(paidMemberIds);
    const payerMember = memberById.get(e.paid_by_member_id);
    const paidByUserId = payerMember?.resolved_user_id || null;

    // 计算每位参与成员的份额及已付/待付状态（Paid By 本人即 Owner，自动视为 Paid，不需要再付）
    const totalCustomRaw =
      splitMode === 'custom'
        ? splitMemberIds.reduce((s, mid) => s + Math.max(0, Number(customSplits[mid] || 0)), 0)
        : 0;

    const memberPaymentStatuses = splitMemberIds.map((mid) => {
      const isPayer = mid === e.paid_by_member_id;
      let shareOrig = 0;
      let shareMyr = 0;
      if (splitMode === 'custom' && totalCustomRaw > 0) {
        shareOrig = Number(Math.max(0, Number(customSplits[mid] || 0)).toFixed(2));
        shareMyr = Number(((shareOrig / totalCustomRaw) * baseMyr).toFixed(2));
      } else if (splitMemberIds.length > 0) {
        shareOrig = Number((amount / splitMemberIds.length).toFixed(2));
        shareMyr = Number((baseMyr / splitMemberIds.length).toFixed(2));
      }
      const isPaid = isPayer || paidSet.has(mid) || shareOrig <= 0;
      return {
        member_id: mid,
        member_name: memberNameById.get(mid) || 'Member',
        share_amount: shareOrig,
        share_amount_myr: shareMyr,
        is_payer: isPayer,
        status: isPaid ? 'paid' : 'pending',
      };
    });

    const nonPayerParticipants = memberPaymentStatuses.filter((p) => !p.is_payer && p.share_amount > 0);
    const allNonPayersPaid =
      nonPayerParticipants.length === 0 || nonPayerParticipants.every((p) => p.status === 'paid');

    return {
      ...e,
      amount,
      exchange_rate: Number(e.exchange_rate || 1),
      base_amount_myr: baseMyr,
      paid_by_user_id: paidByUserId,
      expense_date: formatPgDate(e.expense_date),
      expense_end_date: e.expense_end_date ? formatPgDate(e.expense_end_date) : null,
      split_mode: splitMode,
      custom_splits: customSplits,
      split_member_ids: splitMemberIds,
      paid_member_ids: paidMemberIds,
      member_payment_statuses: memberPaymentStatuses,
      expense_status: allNonPayersPaid ? 'complete' : 'pending',
    };
  });
  const settlements = settlementsRows.map((s) => ({
    ...s,
    amount: Number(s.amount || 0),
  }));

  const simplification = simplifyGroupDebts(membersRows, expenses, settlements);
  const totalBudget = Number(groupRow.total_budget || 0);
  const totalSpend = Number(simplification.total_group_spend || 0);
  const budgetRemaining = totalBudget > 0 ? Number((totalBudget - totalSpend).toFixed(2)) : 0;
  const budgetUsedPct = totalBudget > 0 ? Number(((totalSpend / totalBudget) * 100).toFixed(1)) : 0;

  return {
    id: groupRow.id,
    user_id: groupRow.user_id,
    group_name: groupRow.group_name,
    description: groupRow.description || '',
    currency: groupRow.currency || 'MYR',
    total_budget: totalBudget,
    budget_remaining: budgetRemaining,
    budget_used_pct: budgetUsedPct,
    trip_start_date: formatPgDate(groupRow.trip_start_date),
    trip_end_date: groupRow.trip_end_date ? formatPgDate(groupRow.trip_end_date) : null,
    status: groupRow.status || 'active',
    created_at: groupRow.created_at,
    members: membersRows,
    expenses,
    settlements,
    ...simplification,
  };
}

// 为群组成员批量解析对应的系统注册账号 ID（用于严格校验 Paid By 收款人 Mark Paid 权限）
const MEMBER_WITH_USER_SQL = `
  SELECT m.*,
         COALESCE(
           fr.linked_user_id,
           u_fr.id,
           u_mem.id,
           CASE WHEN LOWER(TRIM(m.member_name)) IN (LOWER(TRIM(u_own.full_name)), 'me') THEN g.user_id ELSE NULL END
         ) AS resolved_user_id
  FROM trip_group_members m
  INNER JOIN trip_groups g ON g.id = m.group_id
  LEFT JOIN users u_own ON u_own.id = g.user_id
  LEFT JOIN friend_records fr ON fr.id = m.friend_id
  LEFT JOIN users u_fr ON fr.email IS NOT NULL AND fr.email <> '' AND LOWER(u_fr.email) = LOWER(fr.email)
  LEFT JOIN users u_mem ON m.email IS NOT NULL AND m.email <> '' AND LOWER(u_mem.email) = LOWER(m.email)
`;

async function hydrateGroup(groupRow) {
  if (!groupRow) return null;
  const [membersRes, expensesRes, settlementsRes] = await Promise.all([
    pool.query(`${MEMBER_WITH_USER_SQL} WHERE m.group_id = $1 ORDER BY m.created_at ASC`, [groupRow.id]),
    pool.query(
      `SELECT e.*, m.member_name AS paid_by_name
       FROM trip_group_expenses e
       LEFT JOIN trip_group_members m ON m.id = e.paid_by_member_id
       WHERE e.group_id = $1
       ORDER BY e.expense_date DESC, e.created_at DESC`,
      [groupRow.id]
    ),
    pool.query(
      `SELECT s.*, fm.member_name AS from_member_name, tm.member_name AS to_member_name
       FROM trip_settlements s
       LEFT JOIN trip_group_members fm ON fm.id = s.from_member_id
       LEFT JOIN trip_group_members tm ON tm.id = s.to_member_id
       WHERE s.group_id = $1
       ORDER BY s.settled_at DESC`,
      [groupRow.id]
    ),
  ]);
  return assembleGroupDto(groupRow, membersRes.rows, expensesRes.rows, settlementsRes.rows);
}

// 2. 批量查询用户全部群组（含自己创建的 + 自己作为已注册成员参与的旅程，便于 Paid By 本人登录操作 Mark Paid）
async function listGroups(userId) {
  const { rows: groups } = await pool.query(
    `SELECT DISTINCT g.*
     FROM trip_groups g
     LEFT JOIN trip_group_members m ON m.group_id = g.id
     LEFT JOIN friend_records fr ON fr.id = m.friend_id
     LEFT JOIN users u_self ON u_self.id = $1
     WHERE g.user_id = $1
        OR fr.linked_user_id = $1
        OR (m.email <> '' AND LOWER(m.email) = LOWER(u_self.email))
        OR (fr.email IS NOT NULL AND fr.email <> '' AND LOWER(fr.email) = LOWER(u_self.email))
     ORDER BY g.created_at DESC`,
    [userId]
  );
  if (groups.length === 0) return [];

  const groupIds = groups.map((g) => g.id);
  const [membersRes, expensesRes, settlementsRes] = await Promise.all([
    pool.query(`${MEMBER_WITH_USER_SQL} WHERE m.group_id = ANY($1::uuid[]) ORDER BY m.created_at ASC`, [groupIds]),
    pool.query(
      `SELECT e.*, m.member_name AS paid_by_name
       FROM trip_group_expenses e
       LEFT JOIN trip_group_members m ON m.id = e.paid_by_member_id
       WHERE e.group_id = ANY($1::uuid[])
       ORDER BY e.expense_date DESC, e.created_at DESC`,
      [groupIds]
    ),
    pool.query(
      `SELECT s.*, fm.member_name AS from_member_name, tm.member_name AS to_member_name
       FROM trip_settlements s
       LEFT JOIN trip_group_members fm ON fm.id = s.from_member_id
       LEFT JOIN trip_group_members tm ON tm.id = s.to_member_id
       WHERE s.group_id = ANY($1::uuid[])
       ORDER BY s.settled_at DESC`,
      [groupIds]
    ),
  ]);

  const byGroup = (rows) => {
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.group_id)) map.set(r.group_id, []);
      map.get(r.group_id).push(r);
    }
    return map;
  };
  const mMap = byGroup(membersRes.rows);
  const eMap = byGroup(expensesRes.rows);
  const sMap = byGroup(settlementsRes.rows);

  return groups.map((g) =>
    assembleGroupDto(g, mMap.get(g.id) || [], eMap.get(g.id) || [], sMap.get(g.id) || [])
  );
}

async function getGroupById(groupId, userId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT g.*
     FROM trip_groups g
     LEFT JOIN trip_group_members m ON m.group_id = g.id
     LEFT JOIN friend_records fr ON fr.id = m.friend_id
     LEFT JOIN users u_self ON u_self.id = $2
     WHERE g.id = $1
       AND (
         g.user_id = $2
         OR fr.linked_user_id = $2
         OR (m.email <> '' AND LOWER(m.email) = LOWER(u_self.email))
         OR (fr.email IS NOT NULL AND fr.email <> '' AND LOWER(fr.email) = LOWER(u_self.email))
       )
     LIMIT 1`,
    [groupId, userId]
  );
  if (!rows[0]) return null;
  return hydrateGroup(rows[0]);
}

// 3. 创建旅行群组并初始化成员
async function createGroup(userId, ownerName, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO trip_groups (user_id, group_name, description, currency, total_budget, trip_start_date, trip_end_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [
        userId,
        String(data.group_name).trim(),
        String(data.description || '').trim(),
        String(data.currency || 'MYR').toUpperCase(),
        Number(data.total_budget || 0),
        formatPgDate(data.trip_start_date, formatPgDate(new Date())),
        data.trip_end_date ? formatPgDate(data.trip_end_date) : null,
      ]
    );
    const group = rows[0];

    const initialMembers =
      Array.isArray(data.members) && data.members.length > 0
        ? data.members
        : [{ member_name: ownerName || 'Me', email: '' }];

    const hasSelf = initialMembers.some(
      (m) => String(m.member_name || '').trim().toLowerCase() === String(ownerName || '').trim().toLowerCase()
    );
    const finalMembers = hasSelf
      ? initialMembers
      : [{ member_name: ownerName || 'Me', email: '' }, ...initialMembers];

    for (const m of finalMembers) {
      if (!String(m.member_name || '').trim()) continue;
      await client.query(
        `INSERT INTO trip_group_members (group_id, member_name, email, friend_id)
         VALUES ($1, $2, $3, $4)`,
        [group.id, String(m.member_name).trim(), String(m.email || '').trim(), m.friend_id || null]
      );
    }

    await client.query('COMMIT');
    return hydrateGroup(group);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function updateGroup(groupId, userId, data) {
  const hasEndDate = Object.prototype.hasOwnProperty.call(data, 'trip_end_date');
  const { rows } = await pool.query(
    `UPDATE trip_groups
     SET group_name = COALESCE($1, group_name),
         description = COALESCE($2, description),
         currency = COALESCE($3, currency),
         total_budget = COALESCE($4, total_budget),
         trip_start_date = COALESCE($5, trip_start_date),
         trip_end_date = CASE WHEN $6::boolean THEN $7::date ELSE trip_end_date END,
         status = COALESCE($8, status),
         updated_at = NOW()
     WHERE id = $9 AND user_id = $10
     RETURNING *`,
    [
      data.group_name ? String(data.group_name).trim() : null,
      data.description ?? null,
      data.currency ? String(data.currency).toUpperCase() : null,
      data.total_budget !== undefined ? Number(data.total_budget) : null,
      data.trip_start_date ? formatPgDate(data.trip_start_date) : null,
      hasEndDate,
      hasEndDate && data.trip_end_date ? formatPgDate(data.trip_end_date) : null,
      data.status || null,
      groupId,
      userId,
    ]
  );
  if (!rows[0]) return null;
  return hydrateGroup(rows[0]);
}

async function deleteGroup(groupId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM trip_groups WHERE id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return rowCount > 0;
}

async function addMember(groupId, userId, { member_name, email = '', friend_id = null }) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;
  const { rows } = await pool.query(
    `INSERT INTO trip_group_members (group_id, member_name, email, friend_id)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [groupId, String(member_name).trim(), String(email || '').trim(), friend_id || null]
  );
  return rows[0];
}

async function updateMember(groupId, userId, memberId, { member_name, email }) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;
  const { rows } = await pool.query(
    `UPDATE trip_group_members
     SET member_name = COALESCE($1, member_name),
         email = COALESCE($2, email)
     WHERE id = $3 AND group_id = $4
     RETURNING *`,
    [
      member_name ? String(member_name).trim() : null,
      email !== undefined ? String(email).trim() : null,
      memberId,
      groupId,
    ]
  );
  return rows[0] || null;
}

// 4. 安全移除群组成员（若该成员已关联群组消费或结算记录则拒绝删除，避免 ON DELETE CASCADE 静默丢失账单）
async function removeMember(groupId, userId, memberId) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return false;

  const [expRef, setRef] = await Promise.all([
    pool.query(
      `SELECT 1 FROM trip_group_expenses
       WHERE group_id = $1 AND (paid_by_member_id = $2 OR split_member_ids @> to_jsonb($2::text))
       LIMIT 1`,
      [groupId, memberId]
    ),
    pool.query(
      `SELECT 1 FROM trip_settlements
       WHERE group_id = $1 AND (from_member_id = $2 OR to_member_id = $2)
       LIMIT 1`,
      [groupId, memberId]
    ),
  ]);

  if (expRef.rowCount > 0 || setRef.rowCount > 0) {
    const err = new Error(
      'Cannot Remove A Member Who Already Has Shared Expenses Or Settlements In This Trip. Remove Related Expenses First.'
    );
    err.statusCode = 400;
    throw err;
  }

  const { rowCount } = await pool.query(
    'DELETE FROM trip_group_members WHERE id = $1 AND group_id = $2',
    [memberId, groupId]
  );
  return rowCount > 0;
}

// 校验自定义分摊总和必须严格等于消费总额（既不能超过也不能少于）
function validateCustomSplitsExact(amount, splitIds, splitMode, customSplits, currency) {
  if (splitMode !== 'custom') return;
  const totalAmount = Number(amount || 0);
  const sum = Number(
    splitIds.reduce((s, id) => s + Math.max(0, Number(customSplits[id] || 0)), 0).toFixed(2)
  );
  const diff = Number((sum - totalAmount).toFixed(2));
  if (diff > 0.01) {
    const err = new Error(
      `Your custom split total (${currency} ${sum.toFixed(2)}) exceeds the expense amount (${currency} ${totalAmount.toFixed(2)}) by ${currency} ${diff.toFixed(2)}. Please adjust the amounts so they match exactly.`
    );
    err.statusCode = 400;
    throw err;
  }
  if (diff < -0.01) {
    const err = new Error(
      `Your custom split total (${currency} ${sum.toFixed(2)}) is less than the expense amount (${currency} ${totalAmount.toFixed(2)}) by ${currency} ${Math.abs(diff).toFixed(2)}. Please assign the remaining amount so they match exactly.`
    );
    err.statusCode = 400;
    throw err;
  }
}

// 5. 新增群组共享消费（强校验付款人、分摊成员与自定义分摊总额精确一致）
async function addGroupExpense(groupId, userId, data) {
  const owner = await pool.query('SELECT id, currency FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;

  const groupMembersRes = await pool.query('SELECT id FROM trip_group_members WHERE group_id = $1', [groupId]);
  const validMemberIds = new Set(groupMembersRes.rows.map((r) => r.id));

  if (!validMemberIds.has(data.paid_by_member_id)) {
    const err = new Error('Selected payer does not belong to this trip group.');
    err.statusCode = 400;
    throw err;
  }

  const splitIds = Array.from(new Set(data.split_member_ids || []));
  if (splitIds.length === 0 || splitIds.some((id) => !validMemberIds.has(id))) {
    const err = new Error('Please select at least one valid member from this trip group to split with.');
    err.statusCode = 400;
    throw err;
  }

  const currency = String(data.currency || owner.rows[0].currency || 'MYR').toUpperCase();
  const splitMode = data.split_mode === 'custom' ? 'custom' : 'equal';
  const customSplits = splitMode === 'custom' && data.custom_splits && typeof data.custom_splits === 'object' ? data.custom_splits : {};
  validateCustomSplitsExact(Number(data.amount), splitIds, splitMode, customSplits, currency);

  const fx = await convertToMyr(Number(data.amount), currency);

  const { rows } = await pool.query(
    `INSERT INTO trip_group_expenses (
       group_id, paid_by_member_id, title, category, amount, currency,
       exchange_rate, base_amount_myr, expense_date, expense_end_date, split_mode, custom_splits, split_member_ids, paid_member_ids, notes
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'[]'::jsonb,$14)
     RETURNING *`,
    [
      groupId,
      data.paid_by_member_id,
      String(data.title).trim(),
      String(data.category || 'travel').trim().toLowerCase(),
      Number(data.amount),
      currency,
      fx.exchange_rate,
      fx.base_amount_myr,
      formatPgDate(data.expense_date, formatPgDate(new Date())),
      data.expense_end_date ? formatPgDate(data.expense_end_date) : null,
      splitMode,
      JSON.stringify(customSplits),
      JSON.stringify(splitIds),
      String(data.notes || '').trim(),
    ]
  );
  return rows[0];
}

// 5b. 编辑群组共享消费（支持修改金额、分摊模式、自定义份额、日期等，同样严格校验自定义分摊总和）
async function updateGroupExpense(groupId, userId, expenseId, data) {
  const owner = await pool.query('SELECT id, currency FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;

  const existingRes = await pool.query(
    'SELECT * FROM trip_group_expenses WHERE id = $1 AND group_id = $2 LIMIT 1',
    [expenseId, groupId]
  );
  if (!existingRes.rows[0]) return null;

  const groupMembersRes = await pool.query('SELECT id FROM trip_group_members WHERE group_id = $1', [groupId]);
  const validMemberIds = new Set(groupMembersRes.rows.map((r) => r.id));

  if (!validMemberIds.has(data.paid_by_member_id)) {
    const err = new Error('Selected payer does not belong to this trip group.');
    err.statusCode = 400;
    throw err;
  }

  const splitIds = Array.from(new Set(data.split_member_ids || []));
  if (splitIds.length === 0 || splitIds.some((id) => !validMemberIds.has(id))) {
    const err = new Error('Please select at least one valid member from this trip group to split with.');
    err.statusCode = 400;
    throw err;
  }

  const currency = String(data.currency || owner.rows[0].currency || 'MYR').toUpperCase();
  const splitMode = data.split_mode === 'custom' ? 'custom' : 'equal';
  const customSplits = splitMode === 'custom' && data.custom_splits && typeof data.custom_splits === 'object' ? data.custom_splits : {};
  validateCustomSplitsExact(Number(data.amount), splitIds, splitMode, customSplits, currency);

  const fx = await convertToMyr(Number(data.amount), currency);
  // 若付款人、金额或分摊发生变化，自动清理该笔账单关联的旧清账记录并重置 paid_member_ids，防止残留旧金额
  const oldExp = existingRes.rows[0];
  await pool.query(
    `DELETE FROM trip_settlements
     WHERE group_id = $1 AND (expense_id = $2 OR (expense_id IS NULL AND notes = $3))`,
    [groupId, expenseId, `Paid for: ${oldExp.title}`]
  );

  const { rows } = await pool.query(
    `UPDATE trip_group_expenses
     SET paid_by_member_id = $1,
         title = $2,
         category = $3,
         amount = $4,
         currency = $5,
         exchange_rate = $6,
         base_amount_myr = $7,
         expense_date = $8,
         expense_end_date = $9,
         split_mode = $10,
         custom_splits = $11,
         split_member_ids = $12,
         paid_member_ids = '[]'::jsonb,
         notes = $13
     WHERE id = $14 AND group_id = $15
     RETURNING *`,
    [
      data.paid_by_member_id,
      String(data.title).trim(),
      String(data.category || 'travel').trim().toLowerCase(),
      Number(data.amount),
      currency,
      fx.exchange_rate,
      fx.base_amount_myr,
      formatPgDate(data.expense_date, formatPgDate(new Date())),
      data.expense_end_date ? formatPgDate(data.expense_end_date) : null,
      splitMode,
      JSON.stringify(customSplits),
      JSON.stringify(splitIds),
      String(data.notes || '').trim(),
      expenseId,
      groupId,
    ]
  );
  return rows[0] || null;
}

// 5c. 严格权限：只有该笔消费的 Paid By（垫付收款人）才能点击 Mark Paid，并同步写入关联 expense_id 的清账记录
async function markGroupExpenseMemberPaid(groupId, userId, expenseId, memberId) {
  const expRes = await pool.query(
    'SELECT * FROM trip_group_expenses WHERE id = $1 AND group_id = $2 LIMIT 1',
    [expenseId, groupId]
  );
  const exp = expRes.rows[0];
  if (!exp) return null;

  // 解析 Paid By 成员对应的系统账号 ID，严格校验只有 Paid By 本人可操作 Mark Paid
  const payerRes = await pool.query(`${MEMBER_WITH_USER_SQL} WHERE m.id = $1 AND m.group_id = $2 LIMIT 1`, [
    exp.paid_by_member_id,
    groupId,
  ]);
  const payerUserId = payerRes.rows[0]?.resolved_user_id || null;
  if (!payerUserId || payerUserId !== userId) {
    const err = new Error('Only the person who paid for this expense (Paid By) can click Mark Paid.');
    err.statusCode = 403;
    throw err;
  }

  const splitIds = Array.isArray(exp.split_member_ids) ? exp.split_member_ids : [];
  if (!splitIds.includes(memberId)) {
    const err = new Error('This member is not part of the selected expense split.');
    err.statusCode = 400;
    throw err;
  }
  if (memberId === exp.paid_by_member_id) {
    const err = new Error('The payer (Paid By) is the owner of this expense and does not need to pay.');
    err.statusCode = 400;
    throw err;
  }

  const paidIds = Array.isArray(exp.paid_member_ids) ? [...exp.paid_member_ids] : [];
  if (paidIds.includes(memberId)) {
    const err = new Error('This member has already been marked as paid for this expense.');
    err.statusCode = 400;
    throw err;
  }

  // 计算该成员在本笔消费中应还的 MYR 折算金额，同步写入带 expense_id 的 trip_settlements 保持总账一致
  const baseMyr = Number(exp.base_amount_myr || exp.amount || 0);
  const splitMode = String(exp.split_mode || 'equal').toLowerCase();
  const customSplits = exp.custom_splits && typeof exp.custom_splits === 'object' ? exp.custom_splits : {};
  let shareMyr = 0;
  if (splitMode === 'custom') {
    const totalCustom = splitIds.reduce((s, id) => s + Math.max(0, Number(customSplits[id] || 0)), 0);
    const rawShare = Math.max(0, Number(customSplits[memberId] || 0));
    shareMyr = totalCustom > 0 ? Number(((rawShare / totalCustom) * baseMyr).toFixed(2)) : 0;
  } else {
    shareMyr = splitIds.length > 0 ? Number((baseMyr / splitIds.length).toFixed(2)) : 0;
  }

  paidIds.push(memberId);
  await pool.query(
    'UPDATE trip_group_expenses SET paid_member_ids = $1 WHERE id = $2 AND group_id = $3',
    [JSON.stringify(paidIds), expenseId, groupId]
  );

  if (shareMyr > 0) {
    await pool.query(
      `INSERT INTO trip_settlements (group_id, expense_id, from_member_id, to_member_id, amount, notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [groupId, expenseId, memberId, exp.paid_by_member_id, shareMyr, `Paid for: ${exp.title}`]
    );
  }

  const memberRes = await pool.query('SELECT * FROM trip_group_members WHERE id = $1 LIMIT 1', [memberId]);
  return { expense: exp, member: memberRes.rows[0] || null, shareMyr };
}

// 5d. 解析群组成员对应的系统注册账号 ID（用于发送通知）
async function resolveTripMemberUserId(member) {
  if (!member) return null;
  if (member.friend_id) {
    const fr = await pool.query(
      `SELECT f.linked_user_id, u.id AS email_user_id
       FROM friend_records f
       LEFT JOIN users u ON LOWER(u.email) = LOWER(f.email) AND f.email <> ''
       WHERE f.id = $1 LIMIT 1`,
      [member.friend_id]
    );
    if (fr.rows[0]?.linked_user_id) return fr.rows[0].linked_user_id;
    if (fr.rows[0]?.email_user_id) return fr.rows[0].email_user_id;
  }
  if (member.email && String(member.email).trim()) {
    const ur = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [
      String(member.email).trim(),
    ]);
    if (ur.rows[0]?.id) return ur.rows[0].id;
  }
  return null;
}

async function removeGroupExpense(groupId, userId, expenseId) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return false;
  const { rowCount } = await pool.query(
    'DELETE FROM trip_group_expenses WHERE id = $1 AND group_id = $2',
    [expenseId, groupId]
  );
  return rowCount > 0;
}

// 6. 记录群组内部清账结算（严格校验：只有收款人 to_member_id 本人才能点击 Mark Paid）
async function recordSettlement(groupId, userId, data) {
  if (data.from_member_id === data.to_member_id) {
    const err = new Error('From Member And To Member Cannot Be The Same Person.');
    err.statusCode = 400;
    throw err;
  }

  const groupMembersRes = await pool.query(`${MEMBER_WITH_USER_SQL} WHERE m.group_id = $1`, [groupId]);
  if (groupMembersRes.rowCount === 0) return null;
  const memberById = new Map(groupMembersRes.rows.map((r) => [r.id, r]));

  if (!memberById.has(data.from_member_id) || !memberById.has(data.to_member_id)) {
    const err = new Error('Settlement Members Must Belong To This Trip Group.');
    err.statusCode = 400;
    throw err;
  }

  const receiver = memberById.get(data.to_member_id);
  if (!receiver?.resolved_user_id || receiver.resolved_user_id !== userId) {
    const err = new Error('Only the person receiving payment (Paid By) can click Mark Paid.');
    err.statusCode = 403;
    throw err;
  }

  const { rows } = await pool.query(
    `INSERT INTO trip_settlements (group_id, from_member_id, to_member_id, amount, notes)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING *`,
    [groupId, data.from_member_id, data.to_member_id, Number(data.amount), String(data.notes || 'Settled')]
  );
  return rows[0];
}

module.exports = {
  listGroups,
  getGroupById,
  createGroup,
  updateGroup,
  deleteGroup,
  addMember,
  updateMember,
  removeMember,
  addGroupExpense,
  updateGroupExpense,
  markGroupExpenseMemberPaid,
  resolveTripMemberUserId,
  removeGroupExpense,
  recordSettlement,
};
