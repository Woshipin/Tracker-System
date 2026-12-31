/**
 * 文件说明：角色与页面权限矩阵路由配置（强校验 admin_roles 权限矩阵，防止未授权角色读取或篡改权限表）
 */

const express = require('express');
const { verifyAccessToken, requireRole, requirePageAccess } = require('../../middleware/protect');
const ctrl = require('../controller/roles.controller');

const router = express.Router();

// 1. 当前登录用户获取自身实时生效页面权限
router.get('/me', verifyAccessToken, ctrl.getMyPermissions);

// 2. 查看与修改系统角色权限矩阵（需具备 DB 中配置的 admin_roles 页面权限，支持 Super Admin 与 Admin）
router.get(
  '/matrix',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_roles'),
  ctrl.getMatrix
);
router.put(
  '/matrix',
  verifyAccessToken,
  requireRole('superadmin', 'admin'),
  requirePageAccess('admin_roles'),
  ctrl.updateMatrixCell
);

module.exports = router;
