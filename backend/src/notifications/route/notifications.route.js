/**
 * 文件说明：通知中心路由定义（含 UUID 参数校验）
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/notifications.controller');

const router = express.Router();

router.use(verifyAccessToken, requirePageAccess('notifications'));

router.get('/', ctrl.getMyNotifications);
router.patch('/read-all', ctrl.markAllRead);
router.patch('/:id/read', validateUuidParam('id'), ctrl.markRead);
router.post('/bulk-delete', ctrl.bulkRemove);
router.delete('/:id', validateUuidParam('id'), ctrl.remove);

module.exports = router;
