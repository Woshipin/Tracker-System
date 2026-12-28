/**
 * 文件说明：用户管理模块路由定义（同时执行系统角色保护与动态 RBAC 页面权限保护）
 */

const express = require('express');
const {
  verifyAccessToken,
  requireRole,
  requirePageAccess,
  requireAnyPageAccess,
} = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/users.controller');

const router = express.Router();

// 1. 搜索好友账号（需具备分账、好友记录或群组旅行任一模块访问权限，且限制至少输入 2 个字符）
router.get(
  '/friends/search',
  verifyAccessToken,
  requireAnyPageAccess('splits', 'friends', 'groups'),
  ctrl.searchFriendAccounts
);

// 2. 后台用户管理 CRUD 与 AI 配额覆盖（同时校验管理员身份与 admin_users / admin_roles 页面开关权限）
router.get(
  '/ai-quotas',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requireAnyPageAccess('admin_users', 'admin_roles'),
  ctrl.listUserAiQuotas
);
router.patch(
  '/:id/ai-quota',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requireAnyPageAccess('admin_users', 'admin_roles'),
  validateUuidParam('id'),
  ctrl.updateUserAiQuota
);
router.get('/', verifyAccessToken, requireRole('superadmin', 'admin'), requirePageAccess('admin_users'), ctrl.listUsers);
router.post('/', verifyAccessToken, requireRole('superadmin', 'admin'), requirePageAccess('admin_users'), ctrl.createUser);
router.patch(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_users'),
  validateUuidParam('id'),
  ctrl.updateUser
);
router.delete(
  '/:id',
  verifyAccessToken,
  requireRole('superadmin'),
  requirePageAccess('admin_users'),
  validateUuidParam('id'),
  ctrl.deleteUser
);

module.exports = router;
