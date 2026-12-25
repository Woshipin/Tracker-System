/**
 * 文件说明：用户管理模块路由定义（附带角色权限与 UUID 参数校验）
 */

const express = require('express');
const { verifyAccessToken, requireRole } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/users.controller');

const router = express.Router();

// 1. 搜索好友账号
router.get('/friends/search', verifyAccessToken, ctrl.searchFriendAccounts);

// 2. 后台用户列表、新增、编辑、删除
router.get('/', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.listUsers);
router.post('/', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.createUser);
router.patch('/:id', verifyAccessToken, requireRole('superadmin', 'admin'), validateUuidParam('id'), ctrl.updateUser);
router.delete('/:id', verifyAccessToken, requireRole('superadmin'), validateUuidParam('id'), ctrl.deleteUser);

module.exports = router;
