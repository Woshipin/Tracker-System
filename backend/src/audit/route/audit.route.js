/**
 * 文件说明：系统审计日志路由配置（仅限 SuperAdmin 查看与删除，禁止新增或编辑审计记录）
 */

const express = require('express');
const { verifyAccessToken, requireRole, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/audit.controller');

const router = express.Router();

// 1. 查询审计日志（仅限 SuperAdmin）
router.get(
  '/',
  verifyAccessToken,
  requireRole('superadmin'),
  requirePageAccess('admin_audit'),
  ctrl.getAuditLogs
);

router.get(
  '/system-logs',
  verifyAccessToken,
  requireRole('superadmin'),
  requirePageAccess('admin_audit'),
  ctrl.getSystemDiagnosticsLogs
);

// 2. 删除审计日志（仅限 SuperAdmin，校验 UUID）
router.delete(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin'),
  requirePageAccess('admin_audit'),
  validateUuidParam('id'),
  ctrl.deleteAuditLog
);

module.exports = router;
