/**
 * 文件说明：周期性账单与自动订阅识别路由配置
 */

const express = require('express');
const { verifyAccessToken, requireAnyPageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const { validateBody, recurringUpsertSchema } = require('../../middleware/validate');
const ctrl = require('../controller/recurring.controller');

const router = express.Router();

router.get('/', verifyAccessToken, requireAnyPageAccess('recurring', 'income'), ctrl.list);
router.post('/', verifyAccessToken, requireAnyPageAccess('recurring', 'income'), validateBody(recurringUpsertSchema), ctrl.create);
router.post('/run-due', verifyAccessToken, requireAnyPageAccess('recurring', 'income'), ctrl.runDue);
router.post('/:id/run-now', verifyAccessToken, requireAnyPageAccess('recurring', 'income'), validateUuidParam('id'), ctrl.runNow);
router.put('/:id', verifyAccessToken, requireAnyPageAccess('recurring', 'income'), validateUuidParam('id'), validateBody(recurringUpsertSchema.partial()), ctrl.update);
router.delete('/:id', verifyAccessToken, requireAnyPageAccess('recurring', 'income'), validateUuidParam('id'), ctrl.remove);

module.exports = router;
