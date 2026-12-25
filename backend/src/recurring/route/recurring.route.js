/**
 * 文件说明：周期性账单与自动订阅识别路由配置
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const { validateBody, recurringUpsertSchema } = require('../../middleware/validate');
const ctrl = require('../controller/recurring.controller');

const router = express.Router();

router.get('/', verifyAccessToken, requirePageAccess('recurring'), ctrl.list);
router.post('/', verifyAccessToken, requirePageAccess('recurring'), validateBody(recurringUpsertSchema), ctrl.create);
router.post('/run-due', verifyAccessToken, requirePageAccess('recurring'), ctrl.runDue);
router.post('/:id/run-now', verifyAccessToken, requirePageAccess('recurring'), validateUuidParam('id'), ctrl.runNow);
router.put('/:id', verifyAccessToken, requirePageAccess('recurring'), validateUuidParam('id'), validateBody(recurringUpsertSchema.partial()), ctrl.update);
router.delete('/:id', verifyAccessToken, requirePageAccess('recurring'), validateUuidParam('id'), ctrl.remove);

module.exports = router;
