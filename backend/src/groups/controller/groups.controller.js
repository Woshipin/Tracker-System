/**
 * 文件说明：群组多人群账与最优债务简化控制器（完整 CRUD、成员管理、记账、一键清账与审计日志）
 */

const groupsDb = require('../db/groups.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { createNotification } = require('../../notifications/db/notifications.db');
const { cacheDelPrefix } = require('../../config/cache');
const { sendSafeError } = require('../../middleware/security');

// 旅程消费分账通知：同时通知发起人自己与被分摊的已注册好友（好友端仅作通知，无 Mark Paid 按钮）
async function notifyTripExpenseParticipants(group, expId, actorUser, actionLabel = 'added') {
  if (!group) return;
  const targetExp = (group.expenses || []).find((e) => e.id === expId);
  if (!targetExp) return;
  const statuses = Array.isArray(targetExp.member_payment_statuses) ? targetExp.member_payment_statuses : [];
  const nonPayers = statuses.filter((p) => !p.is_payer && Number(p.share_amount || 0) > 0);
  if (nonPayers.length === 0) return;

  const namesList = nonPayers.map((p) => p.member_name).join(', ');
  await createNotification({
    userId: actorUser.id,
    type: 'trip_split_created',
    title: `Trip Expense Split ${actionLabel === 'updated' ? 'Updated' : 'Assigned'}: ${targetExp.title}`,
    message: `Trip "${group.group_name}": ${targetExp.currency} ${Number(targetExp.amount).toFixed(2)} for "${targetExp.title}" split with ${namesList}.`,
    relatedId: targetExp.id,
  });

  const memberById = new Map((group.members || []).map((m) => [m.id, m]));
  for (const p of nonPayers) {
    const memberObj = memberById.get(p.member_id);
    const friendUserId = await groupsDb.resolveTripMemberUserId(memberObj);
    if (friendUserId && friendUserId !== actorUser.id) {
      await createNotification({
        userId: friendUserId,
        type: 'trip_split_assigned',
        title: `Trip Split Assigned By ${actorUser.fullName}`,
        message: `${actorUser.fullName} ${actionLabel === 'updated' ? 'updated' : 'assigned'} your share of ${targetExp.currency} ${Number(p.share_amount).toFixed(2)} for "${targetExp.title}" in trip "${group.group_name}". Please pay ${targetExp.paid_by_name || actorUser.fullName} so they can mark it as paid.`,
        relatedId: targetExp.id,
      });
    }
  }
}

async function list(req, res) {
  try {
    const groups = await groupsDb.listGroups(req.user.id);
    return res.json({ groups });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function getOne(req, res) {
  try {
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    if (!group) return res.status(404).json({ error: 'Trip Group Not Found.' });
    return res.json({ group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function create(req, res) {
  try {
    const group = await groupsDb.createGroup(req.user.id, req.user.fullName, req.validatedBody || req.body);
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Group Trips',
      action: 'Created',
      target: group.group_name,
      details: `Created trip group with ${group.members.length} members (${group.currency}).`,
    });
    return res.status(201).json({ message: 'Trip Group Created Successfully.', group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function update(req, res) {
  try {
    const group = await groupsDb.updateGroup(req.params.id, req.user.id, req.validatedBody || req.body);
    if (!group) return res.status(404).json({ error: 'Trip Group Not Found.' });
    return res.json({ message: 'Trip Group Updated Successfully.', group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function remove(req, res) {
  try {
    const ok = await groupsDb.deleteGroup(req.params.id, req.user.id);
    if (!ok) return res.status(404).json({ error: 'Trip Group Not Found.' });
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Group Trips',
      action: 'Deleted',
      target: `Group ${req.params.id.slice(0, 8)}`,
      details: 'Deleted trip group and its expenses.',
    });
    return res.json({ message: 'Trip Group Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function addMember(req, res) {
  try {
    const name = String(req.body?.member_name || '').trim();
    if (!name) return res.status(400).json({ error: 'Member Name Is Required.' });
    const member = await groupsDb.addMember(req.params.id, req.user.id, {
      member_name: name,
      email: req.body?.email || '',
      friend_id: req.body?.friend_id || null,
    });
    if (!member) return res.status(404).json({ error: 'Trip Group Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    return res.status(201).json({ message: 'Member Added To Group.', member, group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function updateMember(req, res) {
  try {
    const name = String(req.body?.member_name || '').trim();
    if (!name) return res.status(400).json({ error: 'Member Name Is Required.' });
    const member = await groupsDb.updateMember(req.params.id, req.user.id, req.params.memberId, {
      member_name: name,
      email: req.body?.email,
    });
    if (!member) return res.status(404).json({ error: 'Member Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    return res.json({ message: 'Member Updated Successfully.', member, group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function removeMember(req, res) {
  try {
    const ok = await groupsDb.removeMember(req.params.id, req.user.id, req.params.memberId);
    if (!ok) return res.status(404).json({ error: 'Member Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    return res.json({ message: 'Member Removed From Group.', group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function addExpense(req, res) {
  try {
    const exp = await groupsDb.addGroupExpense(req.params.id, req.user.id, req.validatedBody || req.body);
    if (!exp) return res.status(404).json({ error: 'Trip Group Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    await notifyTripExpenseParticipants(group, exp.id, req.user, 'added');
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Group Trips',
      action: 'Logged Expense',
      target: exp.title,
      details: `Added shared expense ${exp.currency} ${Number(exp.amount).toFixed(2)} (MYR ${Number(exp.base_amount_myr).toFixed(2)}) in group ${group.group_name}.`,
    });
    return res.status(201).json({ message: 'Shared Expense Added & Debts Simplified.', expense: exp, group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function updateExpense(req, res) {
  try {
    const exp = await groupsDb.updateGroupExpense(
      req.params.id,
      req.user.id,
      req.params.expenseId,
      req.validatedBody || req.body
    );
    if (!exp) return res.status(404).json({ error: 'Group Expense Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    await notifyTripExpenseParticipants(group, exp.id, req.user, 'updated');
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Group Trips',
      action: 'Updated Expense',
      target: exp.title,
      details: `Updated shared expense ${exp.currency} ${Number(exp.amount).toFixed(2)} in group ${group.group_name}.`,
    });
    return res.json({ message: 'Shared Expense Updated Successfully.', expense: exp, group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function markExpenseMemberPaid(req, res) {
  try {
    const memberId = String(req.body?.member_id || '').trim();
    if (!memberId) {
      return res.status(400).json({ error: 'Please select which member has paid.' });
    }
    const result = await groupsDb.markGroupExpenseMemberPaid(
      req.params.id,
      req.user.id,
      req.params.expenseId,
      memberId
    );
    if (!result) return res.status(404).json({ error: 'Group Expense Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);

    const friendUserId = await groupsDb.resolveTripMemberUserId(result.member);
    if (friendUserId && friendUserId !== req.user.id) {
      await createNotification({
        userId: friendUserId,
        type: 'trip_split_paid',
        title: `Trip Expense Marked Paid: ${result.expense.title}`,
        message: `${req.user.fullName} confirmed your payment for "${result.expense.title}" in trip "${group.group_name}".`,
        relatedId: result.expense.id,
      });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Group Trips',
      action: 'Marked Member Paid',
      target: result.expense.title,
      details: `Marked ${result.member?.member_name || memberId} as paid for "${result.expense.title}".`,
    });
    return res.json({
      message: `Marked ${result.member?.member_name || 'Member'} as paid.`,
      group,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function removeExpense(req, res) {
  try {
    const ok = await groupsDb.removeGroupExpense(req.params.id, req.user.id, req.params.expenseId);
    if (!ok) return res.status(404).json({ error: 'Group Expense Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    return res.json({ message: 'Shared Expense Deleted.', group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function settle(req, res) {
  try {
    const st = await groupsDb.recordSettlement(req.params.id, req.user.id, req.validatedBody || req.body);
    if (!st) return res.status(404).json({ error: 'Trip Group Not Found.' });
    const group = await groupsDb.getGroupById(req.params.id, req.user.id);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Group Trips',
      action: 'Settled',
      target: group.group_name,
      details: `Recorded group settlement MYR ${Number(st.amount).toFixed(2)}.`,
    });
    return res.status(201).json({ message: 'Settlement Recorded & Balances Updated.', settlement: st, group });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = {
  list,
  getOne,
  create,
  update,
  remove,
  addMember,
  updateMember,
  removeMember,
  addExpense,
  updateExpense,
  markExpenseMemberPaid,
  removeExpense,
  settle,
};
