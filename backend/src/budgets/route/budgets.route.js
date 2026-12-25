/**
 * 文件说明：月度分类预算与消费超速预警路由配置（受 JWT、页面 RBAC 与 Zod 校验保护）
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const { validateBody, budgetUpsertSchema } = require('../../middleware/validate');
const ctrl = require('../controller/budgets.controller');

const router = express.Router();

router.get('/', verifyAccessToken, requirePageAccess('budgets'), ctrl.list);
router.post('/', verifyAccessToken, requirePageAccess('budgets'), validateBody(budgetUpsertSchema), ctrl.create);
router.put('/:id', verifyAccessToken, requirePageAccess('budgets'), validateUuidParam('id'), validateBody(budgetUpsertSchema.partial()), ctrl.update);
router.delete('/:id', verifyAccessToken, requirePageAccess('budgets'), validateUuidParam('id'), ctrl.remove);

module.exports = router;
