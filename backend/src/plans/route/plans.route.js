/**
 * 文件说明：套餐模块路由配置（含 UUID 参数校验、管理员角色保护与 RBAC 页面权限矩阵同步防护）
 */

const express = require('express');
const {
  verifyAccessToken,
  requireRole,
  requirePageAccess,
  requireAnyPageAccess,
} = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/plans.controller');

const router = express.Router();

// 1. 公开/客户读取有效套餐列表
router.get('/', ctrl.getPlans);

// 2. 管理员套餐 CRUD 与单页权限切换（强校验 admin_plans / admin_roles 权限矩阵）
router.post(
  '/',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_plans'),
  ctrl.createNewPlan
);
router.put(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_plans'),
  validateUuidParam('id'),
  ctrl.updatePlanSettings
);
router.patch(
  '/:id/pages',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requireAnyPageAccess('admin_plans', 'admin_roles'),
  validateUuidParam('id'),
  ctrl.togglePlanPageAccess
);
router.patch(
  '/:id/functions',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requireAnyPageAccess('admin_plans', 'admin_roles'),
  validateUuidParam('id'),
  ctrl.togglePlanFunctionAccess
);
router.patch(
  '/:id/quota',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requireAnyPageAccess('admin_plans', 'admin_roles'),
  validateUuidParam('id'),
  ctrl.updatePlanQuota
);
router.delete(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin'),
  requirePageAccess('admin_plans'),
  validateUuidParam('id'),
  ctrl.deletePlanById
);

module.exports = router;
