/**
 * 文件说明：群组多人群账模块数据库查询层（批量零 N+1 加载、跨组越权成员强校验、防级联误删账单保护与最优清账计算）
 */

const pool = require('../../config/db');
const { formatPgDate } = require('../../middleware/security');
const { simplifyGroupDebts } = require('../services/debtSimplifier');
const { convertToMyr } = require('../../fx/services/fx.service');

// 1. 组装单个群组 DTO 并计算最小转账次数债务简化结果
function assembleGroupDto(groupRow, membersRows, expensesRows, settlementsRows) {
  if (!groupRow) return null;
  const expenses = expensesRows.map((e) => ({
    ...e,
    amount: Number(e.amount || 0),
    exchange_rate: Number(e.exchange_rate || 1),
    base_amount_myr: Number(e.base_amount_myr || e.amount || 0),
    expense_date: formatPgDate(e.expense_date),
    split_member_ids: Array.isArray(e.split_member_ids) ? e.split_member_ids : [],
  }));
  const settlements = settlementsRows.map((s) => ({
    ...s,
    amount: Number(s.amount || 0),
  }));

  const simplification = simplifyGroupDebts(membersRows, expenses, settlements);

  return {
    id: groupRow.id,
    user_id: groupRow.user_id,
    group_name: groupRow.group_name,
    description: groupRow.description || '',
    currency: groupRow.currency || 'MYR',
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

async function hydrateGroup(groupRow) {
  if (!groupRow) return null;
  const [membersRes, expensesRes, settlementsRes] = await Promise.all([
    pool.query('SELECT * FROM trip_group_members WHERE group_id = $1 ORDER BY created_at ASC', [groupRow.id]),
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

// 2. 批量查询用户全部群组（采用 ANY($1::uuid[]) 一次性加载子表，彻底消除 1+3N 查询）
async function listGroups(userId) {
  const { rows: groups } = await pool.query(
    'SELECT * FROM trip_groups WHERE user_id = $1 ORDER BY created_at DESC',
    [userId]
  );
  if (groups.length === 0) return [];

  const groupIds = groups.map((g) => g.id);
  const [membersRes, expensesRes, settlementsRes] = await Promise.all([
    pool.query('SELECT * FROM trip_group_members WHERE group_id = ANY($1::uuid[]) ORDER BY created_at ASC', [groupIds]),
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
    'SELECT * FROM trip_groups WHERE id = $1 AND user_id = $2 LIMIT 1',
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
      `INSERT INTO trip_groups (user_id, group_name, description, currency, trip_start_date, trip_end_date)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [
        userId,
        String(data.group_name).trim(),
        String(data.description || '').trim(),
        String(data.currency || 'MYR').toUpperCase(),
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
  const { rows } = await pool.query(
    `UPDATE trip_groups
     SET group_name = COALESCE($1, group_name),
         description = COALESCE($2, description),
         currency = COALESCE($3, currency),
         trip_start_date = COALESCE($4, trip_start_date),
         trip_end_date = COALESCE($5, trip_end_date),
         status = COALESCE($6, status),
         updated_at = NOW()
     WHERE id = $7 AND user_id = $8
     RETURNING *`,
    [
      data.group_name ? String(data.group_name).trim() : null,
      data.description ?? null,
      data.currency ? String(data.currency).toUpperCase() : null,
      data.trip_start_date ? formatPgDate(data.trip_start_date) : null,
      data.trip_end_date ? formatPgDate(data.trip_end_date) : null,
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

// 5. 新增群组共享消费（强校验付款人与所有分摊成员均属于当前 group_id）
async function addGroupExpense(groupId, userId, data) {
  const owner = await pool.query('SELECT id, currency FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;

  const groupMembersRes = await pool.query('SELECT id FROM trip_group_members WHERE group_id = $1', [groupId]);
  const validMemberIds = new Set(groupMembersRes.rows.map((r) => r.id));

  if (!validMemberIds.has(data.paid_by_member_id)) {
    const err = new Error('Selected Payer Does Not Belong To This Trip Group.');
    err.statusCode = 400;
    throw err;
  }

  const splitIds = Array.from(new Set(data.split_member_ids || []));
  if (splitIds.length === 0 || splitIds.some((id) => !validMemberIds.has(id))) {
    const err = new Error('All Split Members Must Belong To This Trip Group.');
    err.statusCode = 400;
    throw err;
  }

  const currency = String(data.currency || owner.rows[0].currency || 'MYR').toUpperCase();
  const fx = await convertToMyr(Number(data.amount), currency);

  const { rows } = await pool.query(
    `INSERT INTO trip_group_expenses (
       group_id, paid_by_member_id, title, category, amount, currency,
       exchange_rate, base_amount_myr, expense_date, split_member_ids, notes
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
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
      JSON.stringify(splitIds),
      String(data.notes || '').trim(),
    ]
  );
  return rows[0];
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

// 6. 记录群组内部清账结算（强校验转出与转入成员属于当前群组且不为同一人）
async function recordSettlement(groupId, userId, data) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;

  if (data.from_member_id === data.to_member_id) {
    const err = new Error('From Member And To Member Cannot Be The Same Person.');
    err.statusCode = 400;
    throw err;
  }

  const groupMembersRes = await pool.query('SELECT id FROM trip_group_members WHERE group_id = $1', [groupId]);
  const validMemberIds = new Set(groupMembersRes.rows.map((r) => r.id));
  if (!validMemberIds.has(data.from_member_id) || !validMemberIds.has(data.to_member_id)) {
    const err = new Error('Settlement Members Must Belong To This Trip Group.');
    err.statusCode = 400;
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
  removeGroupExpense,
  recordSettlement,
};
