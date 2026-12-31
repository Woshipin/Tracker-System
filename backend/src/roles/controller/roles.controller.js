/**
 * 文件说明：角色与页面权限矩阵控制器（实时生效、同步清理权益缓存并自动写入审计日志）
 */

const rolesDb = require('../db/roles.db');
const { formatRoleMatrix } = require('../model/roles.model');
const { resolveUserPagePermissions, invalidateEntitlementsCache } = require('../../services/entitlements.service');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { sendSafeError } = require('../../middleware/security');

// 1. 获取完整角色权限矩阵
async function getMatrix(req, res) {
  try {
    const rows = await rolesDb.getAllRolePermissions();
    return res.json(formatRoleMatrix(rows));
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Role Matrix.');
  }
}

// 2. 获取当前登录用户（结合系统角色与生效套餐）的实时页面权限列表
async function getMyPermissions(req, res) {
  try {
    const { pages, effectivePlan } = await resolveUserPagePermissions(req.user.id, req.user.role);
    return res.json({
      role: req.user.role,
      effectivePlan,
      pages,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load User Permissions.');
  }
}

// 3. 更新单个角色对某个页面的访问权限（修改后立即失效全站权益缓存）
async function updateMatrixCell(req, res) {
  try {
    const { roleKey, pageKey, canAccess } = req.body || {};
    if (!roleKey || !pageKey || typeof canAccess !== 'boolean') {
      return res.status(400).json({ error: 'Role Key, Page Key, And Access Flag Are Required.' });
    }
    if (roleKey === 'superadmin') {
      return res.status(400).json({ error: 'Super Admin Always Has Unrestricted Access.' });
    }
    if (req.user.role !== 'superadmin' && pageKey === 'admin_audit') {
      return res.status(403).json({ error: 'Only Super Admin Can Modify System Audit Logs Access.' });
    }

    const updated = await rolesDb.updateRolePagePermission(roleKey, pageKey, canAccess);
    if (!updated) {
      return res.status(404).json({ error: 'Role Permission Entry Not Found.' });
    }
    await invalidateEntitlementsCache();

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Roles',
      action: 'Permission',
      target: `${roleKey} -> ${pageKey}`,
      details: `Set page access for role ${roleKey} on ${pageKey} to ${canAccess ? 'Allowed' : 'Blocked'}.`,
    });

    const rows = await rolesDb.getAllRolePermissions();
    return res.json({
      message: 'Role Page Access Permission Updated Successfully.',
      ...formatRoleMatrix(rows),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Role Permission.');
  }
}

module.exports = { getMatrix, getMyPermissions, updateMatrixCell };
