/**
 * 文件说明：用户管理模块控制器（支持后台 Add、Edit、View、Delete 与分页筛选，全部记录审计日志）
 */

const bcrypt = require('bcryptjs');
const usersDb = require('../db/users.db');
const authDb = require('../../auth/db/auth.db');
const { findPlanById } = require('../../plans/db/plans.db');
const { isValidUuid } = require('../../middleware/security');
const { normalizeUsername } = require('../../auth/model/auth.model');
const { VALID_ROLES, toAdminUserDto } = require('../model/users.model');
const { insertAuditLog } = require('../../audit/db/audit.db');

// 1. 搜索好友账号（用于分账选人）
async function searchFriendAccounts(req, res) {
  try {
    const q = String(req.query.q || '').trim();
    const rows = await usersDb.searchFriends(q, req.user.id);
    return res.json({
      friends: rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        username: r.username,
        email: r.email,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 2. 分页查询后台用户列表
async function listUsers(req, res) {
  try {
    const { rows, pagination } = await usersDb.listUsersAdmin({
      search: String(req.query.search || '').trim(),
      role: String(req.query.role || '').trim(),
      status: String(req.query.status || '').trim(),
      page: req.query.page,
      limit: req.query.limit || 25,
    });
    return res.json({
      users: rows.map(toAdminUserDto),
      pagination,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 3. 管理员新增用户（Add）
async function createUser(req, res) {
  try {
    const {
      fullName,
      username,
      email,
      password,
      role = 'normal_user',
      status = 'Active',
      phone = '',
      currency = 'MYR',
      assignedPlanId = null,
    } = req.body || {};

    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ error: 'Full Name Is Required.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return res.status(400).json({ error: 'A Valid Email Address Is Required.' });
    }
    if (!password || String(password).length < 8) {
      return res.status(400).json({ error: 'Password Must Be At Least 8 Characters.' });
    }
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid Role Specified.' });
    }
    if (req.user.role !== 'superadmin' && role === 'superadmin') {
      return res.status(403).json({ error: 'Only Super Admin Can Create Super Admin Accounts.' });
    }
    if (!['Active', 'Suspended'].includes(status)) {
      return res.status(400).json({ error: 'Invalid Status. Use Active Or Suspended.' });
    }

    const dupEmail = await authDb.findUserByEmail(email);
    if (dupEmail) {
      return res.status(409).json({ error: 'An Account With This Email Already Exists.' });
    }

    let cleanUsername = normalizeUsername(username, email);
    const dupUser = await authDb.findUserByUsername(cleanUsername);
    if (dupUser) {
      cleanUsername = `${cleanUsername}_${Math.floor(100 + Math.random() * 900)}`;
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const created = await usersDb.createUserAdmin({
      fullName: String(fullName).trim(),
      username: cleanUsername,
      email: String(email).trim(),
      passwordHash,
      role,
      phone: String(phone).trim(),
      currency: String(currency || 'MYR').toUpperCase(),
      status,
    });

    // 方案 B：若管理员新建用户时指定了任意套餐，则同步写入 active subscription
    if (assignedPlanId && isValidUuid(assignedPlanId)) {
      const plan = await findPlanById(assignedPlanId);
      if (plan) {
        await usersDb.assignPlanToUserAdmin(created.id, plan);
      }
    }

    const hydrated = (await usersDb.findUserAdminById(created.id)) || created;

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Users',
      action: 'Created',
      target: `User ${created.email}`,
      details: `Created user ${created.full_name} with role ${created.role}, plan ${hydrated.active_plan_name || 'default'}, and status ${created.status}.`,
    });

    return res.status(201).json({
      message: 'User Account Created Successfully.',
      user: toAdminUserDto(hydrated),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 4. 管理员更新用户（Edit）
async function updateUser(req, res) {
  try {
    const { id } = req.params;
    const { fullName, email, role, status, phone, currency, assignedPlanId } = req.body || {};

    const target = await usersDb.findUserById(id);
    if (!target) {
      return res.status(404).json({ error: 'User Not Found.' });
    }
    if (req.user.role !== 'superadmin' && (target.role === 'superadmin' || role === 'superadmin')) {
      return res.status(403).json({ error: 'Only Super Admin Can Modify Super Admin Accounts.' });
    }
    if (role && !VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid Role Specified.' });
    }
    if (status && !['Active', 'Suspended'].includes(status)) {
      return res.status(400).json({ error: 'Invalid Status. Use Active Or Suspended.' });
    }

    let cleanEmail = undefined;
    if (email !== undefined && String(email).trim()) {
      cleanEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please Enter A Valid Email Address.' });
      }
      const dup = await authDb.findUserByEmail(cleanEmail);
      if (dup && dup.id !== id) {
        return res.status(409).json({ error: 'That Email Address Is Already Taken.' });
      }
    }

    const updated = await usersDb.updateUserAdmin(id, {
      fullName: fullName ? String(fullName).trim() : undefined,
      email: cleanEmail,
      role,
      status,
      phone: phone !== undefined ? String(phone).trim() : undefined,
      currency: currency ? String(currency).toUpperCase() : undefined,
    });

    // 方案 B：若管理员在编辑用户时更换了套餐，支持直接切换至任意自定义套餐
    if (assignedPlanId !== undefined && assignedPlanId !== null && String(assignedPlanId).trim() !== '') {
      if (!isValidUuid(assignedPlanId)) {
        return res.status(400).json({ error: 'Invalid Assigned Plan ID.' });
      }
      const plan = await findPlanById(assignedPlanId);
      if (!plan) {
        return res.status(404).json({ error: 'Assigned Plan Not Found.' });
      }
      const currentAdminRow = await usersDb.findUserAdminById(id);
      if (!currentAdminRow || currentAdminRow.active_plan_id !== plan.id) {
        await usersDb.assignPlanToUserAdmin(id, plan);
      }
    }

    const hydrated = (await usersDb.findUserAdminById(id)) || updated;

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Users',
      action: 'Updated',
      target: `User ${updated.email}`,
      details: `Updated user ${updated.full_name} (role=${updated.role}, plan=${hydrated.active_plan_name || 'default'}, status=${updated.status}).`,
    });

    return res.json({
      message: 'User Account Updated Successfully.',
      user: toAdminUserDto(hydrated),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 5. Super Admin 删除用户（Delete）
async function deleteUser(req, res) {
  try {
    const { id } = req.params;
    if (id === req.user.id) {
      return res.status(400).json({ error: 'You Cannot Delete Your Own Account.' });
    }
    const target = await usersDb.findUserById(id);
    if (!target) {
      return res.status(404).json({ error: 'User Not Found.' });
    }
    await usersDb.deleteUserById(id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Users',
      action: 'Deleted',
      target: `User ${target.email}`,
      details: `Deleted user account ${target.full_name} (${target.id}).`,
    });

    return res.json({ message: 'User Account Deleted Successfully.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = { searchFriendAccounts, listUsers, createUser, updateUser, deleteUser };
