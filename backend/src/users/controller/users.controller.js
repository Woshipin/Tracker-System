/**
 * 文件说明：用户管理模块控制器（支持后台 Add、Edit、View、Delete、防空查询目录枚举、统一强密码校验与审计日志）
 */

const bcrypt = require('bcryptjs');
const pool = require('../../config/db');
const usersDb = require('../db/users.db');
const authDb = require('../../auth/db/auth.db');
const { validateStrongPassword } = require('../../auth/controller/auth.controller');
const { findPlanById } = require('../../plans/db/plans.db');
const { invalidateAuthCache } = require('../../middleware/protect');
const { isValidUuid, sendSafeError } = require('../../middleware/security');
const { normalizeUsername } = require('../../auth/model/auth.model');
const { VALID_ROLES, toAdminUserDto } = require('../model/users.model');
const { insertAuditLog } = require('../../audit/db/audit.db');

// 1. 搜索好友账号（至少输入 2 个字符才检索，防止空参数全表枚举用户邮箱）
async function searchFriendAccounts(req, res) {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.json({ friends: [] });
    }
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
    return sendSafeError(res, err, 'Failed To Search Friend Accounts.');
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
    return sendSafeError(res, err, 'Failed To Load Users.');
  }
}

// 3. 管理员新增用户（Add，强制与注册一致的强密码策略）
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
    const pwError = validateStrongPassword(password);
    if (pwError) {
      return res.status(400).json({ error: pwError });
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
    return sendSafeError(res, err, 'Failed To Create User.');
  }
}

// 4. 管理员更新用户（Edit，修改角色/封禁状态/套餐后立即失效该用户缓存）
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

    if (status && String(status).toLowerCase() !== 'active') {
      await authDb.revokeRefreshTokensByUser(id);
    }
    await invalidateAuthCache(id);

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
    return sendSafeError(res, err, 'Failed To Update User.');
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
    await invalidateAuthCache(id);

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
    return sendSafeError(res, err, 'Failed To Delete User.');
  }
}

// 6. 在 Role & Access Settings 查询各账号 AI 使用次数与自定义上限
async function listUserAiQuotas(req, res) {
  try {
    const search = String(req.query.search || '').trim();
    const billingMonth = new Date().toISOString().slice(0, 7);
    const params = [billingMonth];
    let where = '';
    if (search) {
      params.push(`%${search}%`);
      where = `WHERE (u.full_name ILIKE $2 OR u.email ILIKE $2 OR u.role ILIKE $2)`;
    }

    const { rows } = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.status, u.ai_quota_override,
              COALESCE(p.name, 'Free Plan') AS plan_name,
              COALESCE(p.ai_monthly_limit, 5) AS plan_ai_limit,
              COALESCE(usage.used, 0)::int AS used_this_month
       FROM users u
       LEFT JOIN LATERAL (
         SELECT s.plan_id FROM subscriptions s
         WHERE s.user_id = u.id AND LOWER(s.status) = 'active'
         ORDER BY s.created_at DESC LIMIT 1
       ) sub ON TRUE
       LEFT JOIN plans p ON p.id = sub.plan_id
       LEFT JOIN (
         SELECT user_id, COUNT(*)::int AS used
         FROM ai_usage_logs
         WHERE billing_month = $1
         GROUP BY user_id
       ) usage ON usage.user_id = u.id
       ${where}
       ORDER BY CASE WHEN u.role = 'superadmin' THEN 0 WHEN u.role = 'admin' THEN 1 ELSE 2 END, u.created_at ASC
       LIMIT 100`,
      params
    );

    const accounts = rows.map((r) => {
      const isSuperAdmin = r.role === 'superadmin';
      const hasOverride = !isSuperAdmin && r.ai_quota_override !== null && r.ai_quota_override !== undefined;
      const planLimit = r.role === 'admin' ? -1 : Number(r.plan_ai_limit ?? 5);
      const effectiveLimit = isSuperAdmin ? -1 : hasOverride ? Number(r.ai_quota_override) : planLimit;
      return {
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        role: r.role,
        status: r.status,
        planName: isSuperAdmin ? 'Super Admin' : r.role === 'admin' ? 'Admin' : r.plan_name,
        usedThisMonth: Number(r.used_this_month || 0),
        planAiLimit: planLimit,
        aiQuotaOverride: hasOverride ? Number(r.ai_quota_override) : null,
        effectiveLimit,
      };
    });

    return res.json({ billingMonth, accounts });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Account AI Quotas.');
  }
}

// 7. 设置单个账号的每月 AI 使用次数覆盖（null 恢复套餐默认，-1 设为无限，>= 0 设为指定次数；Super Admin 受保护不可修改）
async function updateUserAiQuota(req, res) {
  try {
    const { id } = req.params;
    const target = await usersDb.findUserById(id);
    if (!target) return res.status(404).json({ error: 'User Not Found.' });
    if (target.role === 'superadmin') {
      return res.status(403).json({ error: 'Super Admin Always Has Unlimited Access And Cannot Be Restricted.' });
    }

    const raw = req.body?.aiQuotaOverride;
    let nextVal = null;
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      const parsed = parseInt(String(raw), 10);
      if (Number.isNaN(parsed) || parsed < -1) {
        return res.status(400).json({ error: 'AI Quota Override Must Be Empty (Plan Default), -1 (Unlimited), Or >= 0.' });
      }
      nextVal = parsed;
    }

    await pool.query('UPDATE users SET ai_quota_override = $1, updated_at = NOW() WHERE id = $2', [nextVal, id]);
    await invalidateAuthCache(id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Roles',
      action: 'Updated',
      target: `AI Quota ${target.email}`,
      details: `Set per-account AI quota override for ${target.email} to ${
        nextVal === null ? 'Plan Default' : nextVal < 0 ? 'Unlimited' : nextVal
      }.`,
    });

    return res.json({
      message: `Updated AI Quota For ${target.full_name} (${
        nextVal === null ? 'Plan Default' : nextVal < 0 ? 'Unlimited' : `${nextVal} / mo`
      }).`,
      aiQuotaOverride: nextVal,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Account AI Quota.');
  }
}

module.exports = {
  searchFriendAccounts,
  listUsers,
  createUser,
  updateUser,
  deleteUser,
  listUserAiQuotas,
  updateUserAiQuota,
};
