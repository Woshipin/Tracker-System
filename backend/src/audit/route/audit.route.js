/**
 * 文件说明：系统审计日志路由配置（同时校验管理员角色、admin_audit 页面开关权限与 UUID 参数格式）
 */

const express = require('express');
const { verifyAccessToken, requireRole, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/audit.controller');

const router = express.Router();

// 1. 查询审计日志（Super Admin / 已授权 admin_audit 的 Admin）
router.get(
  '/',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_audit'),
  ctrl.getAuditLogs
);

// 2. 新增审计备注（Super Admin / 已授权 admin_audit 的 Admin）
router.post(
  '/',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_audit'),
  ctrl.createAuditNote
);

// 3. 删除审计日志（仅限 Super Admin，校验 UUID）
router.delete(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin'),
  requirePageAccess('admin_audit'),
  validateUuidParam('id'),
  ctrl.deleteAuditLog
);

module.exports = router;
