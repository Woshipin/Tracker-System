/**
 * 文件说明：群组多人群账模块数据库查询层（支持群组、成员、共享消费、结算记录与最优清账计算）
 */

const pool = require('../../config/db');
const { formatPgDate } = require('../../middleware/security');
const { simplifyGroupDebts } = require('../services/debtSimplifier');
const { convertToMyr } = require('../../fx/services/fx.service');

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

  const members = membersRes.rows;
  const expenses = expensesRes.rows.map((e) => ({
    ...e,
    amount: Number(e.amount || 0),
    exchange_rate: Number(e.exchange_rate || 1),
    base_amount_myr: Number(e.base_amount_myr || e.amount || 0),
    expense_date: formatPgDate(e.expense_date),
    split_member_ids: Array.isArray(e.split_member_ids) ? e.split_member_ids : [],
  }));
  const settlements = settlementsRes.rows.map((s) => ({
    ...s,
    amount: Number(s.amount || 0),
  }));

  const simplification = simplifyGroupDebts(members, expenses, settlements);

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
    members,
    expenses,
    settlements,
    ...simplification,
  };
}

async function listGroups(userId) {
  const { rows } = await pool.query(
    'SELECT * FROM trip_groups WHERE user_id = $1 ORDER BY created_at DESC',
    [userId]
  );
  return Promise.all(rows.map(hydrateGroup));
}

async function getGroupById(groupId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM trip_groups WHERE id = $1 AND user_id = $2 LIMIT 1',
    [groupId, userId]
  );
  if (!rows[0]) return null;
  return hydrateGroup(rows[0]);
}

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

    // 默认把创建者自己加入成员列表，方便直接记账
    const initialMembers = Array.isArray(data.members) && data.members.length > 0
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

async function removeMember(groupId, userId, memberId) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return false;
  const { rowCount } = await pool.query(
    'DELETE FROM trip_group_members WHERE id = $1 AND group_id = $2',
    [memberId, groupId]
  );
  return rowCount > 0;
}

async function addGroupExpense(groupId, userId, data) {
  const owner = await pool.query('SELECT id, currency FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;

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
      JSON.stringify(data.split_member_ids || []),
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

async function recordSettlement(groupId, userId, data) {
  const owner = await pool.query('SELECT id FROM trip_groups WHERE id = $1 AND user_id = $2', [groupId, userId]);
  if (owner.rowCount === 0) return null;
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
  removeMember,
  addGroupExpense,
  removeGroupExpense,
  recordSettlement,
};
