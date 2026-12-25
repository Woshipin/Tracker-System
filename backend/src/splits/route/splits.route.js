/**
 * 文件说明：好友分账模块路由定义（含免登录 DuitNow QR 公开分享付款链接 + 受保护分账 CRUD）
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/splits.controller');

const router = express.Router();

// 1. 公开安全分享链接接口（仅通过 32 位随机 Token 访问单条账单，不暴露任何隐私）
router.get('/public/:token', ctrl.getPublicSplitByToken);
router.post('/public/:token/confirm-paid', ctrl.confirmPublicSplitPaid);

// 2. 以下路由需登录与 splits 页面权限
router.use(verifyAccessToken, requirePageAccess('splits'));

router.get('/', ctrl.getSplits);
router.post('/', ctrl.createExpenseSplit);
router.get('/:id/share-qr', validateUuidParam('id'), ctrl.getSplitShareQr);
router.put('/:id', validateUuidParam('id'), ctrl.updateExpenseSplit);
router.post('/:id/pay', validateUuidParam('id'), ctrl.paySplit);
router.post('/:id/remind', validateUuidParam('id'), ctrl.remindSplit);
router.delete('/:id', validateUuidParam('id'), ctrl.removeSplit);

module.exports = router;
