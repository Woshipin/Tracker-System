/**
 * 文件说明：群组多人群账与最优债务简化控制器（完整 CRUD、成员管理、记账、一键清账与审计日志）
 */

const groupsDb = require('../db/groups.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { cacheDelPrefix } = require('../../config/cache');
const { sendSafeError } = require('../../middleware/security');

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
  removeExpense,
  settle,
};
