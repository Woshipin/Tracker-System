/**
 * 文件说明：套餐模块路由配置（含 UUID 参数校验与管理员角色保护）
 */

const express = require('express');
const { verifyAccessToken, requireRole } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/plans.controller');

const router = express.Router();

router.get('/', ctrl.getPlans);
router.post('/', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.createNewPlan);
router.put('/:id', verifyAccessToken, requireRole('superadmin', 'admin'), validateUuidParam('id'), ctrl.updatePlanSettings);
router.delete('/:id', verifyAccessToken, requireRole('superadmin', 'admin'), validateUuidParam('id'), ctrl.deletePlanById);

module.exports = router;
