/**
 * 文件说明：套餐模块路由配置（含 UUID 参数校验、管理员角色保护与套餐页面权限切换）
 */

const express = require('express');
const { verifyAccessToken, requireRole } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/plans.controller');

const router = express.Router();

router.get('/', ctrl.getPlans);
router.post('/', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.createNewPlan);
router.put('/:id', verifyAccessToken, requireRole('superadmin', 'admin'), validateUuidParam('id'), ctrl.updatePlanSettings);
router.patch('/:id/pages', verifyAccessToken, requireRole('superadmin', 'admin'), validateUuidParam('id'), ctrl.togglePlanPageAccess);
router.delete('/:id', verifyAccessToken, requireRole('superadmin'), validateUuidParam('id'), ctrl.deletePlanById);

module.exports = router;
