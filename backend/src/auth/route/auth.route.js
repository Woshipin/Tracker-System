/**
 * 文件说明：认证模块路由定义
 */

const express = require('express');
const { verifyAccessToken } = require('../../middleware/protect');
const ctrl = require('../controller/auth.controller');

const router = express.Router();

// 公开认证接口
router.post('/register', ctrl.register);
router.post('/login', ctrl.login);
router.post('/refresh', ctrl.refresh);
router.post('/forgot-password', ctrl.forgotPassword);
router.post('/reset-password', ctrl.resetPassword);

// 需登录保护的账号接口
router.post('/logout', verifyAccessToken, ctrl.logout);
router.post('/heartbeat', verifyAccessToken, ctrl.heartbeat);
router.get('/me', verifyAccessToken, ctrl.getMe);
router.patch('/profile', verifyAccessToken, ctrl.updateProfile);
router.patch('/change-password', verifyAccessToken, ctrl.changePassword);

module.exports = router;
