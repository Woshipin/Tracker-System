/**
 * 文件说明：好友记录模块路由定义（含页面权限与 UUID 参数保护）
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/friends.controller');

const router = express.Router();

router.use(verifyAccessToken, requirePageAccess('friends'));

router.get('/', ctrl.listFriends);
router.post('/', ctrl.createFriend);
router.put('/:id', validateUuidParam('id'), ctrl.updateFriend);
router.delete('/:id', validateUuidParam('id'), ctrl.removeFriend);

module.exports = router;
