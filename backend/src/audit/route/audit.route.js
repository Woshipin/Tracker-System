/**
 * 文件说明：系统审计日志路由配置（附带角色权限与 UUID 参数保护）
 */

const express = require('express');
const { verifyAccessToken, requireRole } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/audit.controller');

const router = express.Router();

// 1. 查询审计日志（Super Admin / Admin）
router.get('/', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.getAuditLogs);

// 2. 新增审计备注（Super Admin / Admin）
router.post('/', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.createAuditNote);

// 3. 删除审计日志（仅 Super Admin，校验 UUID）
router.delete(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin'),
  validateUuidParam('id'),
  ctrl.deleteAuditLog
);

module.exports = router;
