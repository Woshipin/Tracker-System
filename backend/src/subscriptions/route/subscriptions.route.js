/**
 * 文件说明：订阅与支付卡路由定义（完整支持支付卡 Add / Edit / View / Delete、UUID 校验与页面权限控制）
 */

const express = require('express');
const { verifyAccessToken, requireRole, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/subscriptions.controller');

const router = express.Router();

// 1. 订阅与交易查询接口
router.get('/me', verifyAccessToken, ctrl.getMyBilling);
router.post('/checkout', verifyAccessToken, requirePageAccess('billing'), ctrl.checkoutSubscription);
router.patch('/:id/auto-renew', verifyAccessToken, requirePageAccess('billing'), validateUuidParam('id'), ctrl.toggleAutoRenew);

// 2. 我的支付卡完整 CRUD 接口（List / View / Add / Edit / Delete）
router.get('/cards', verifyAccessToken, requirePageAccess('payment_cards'), ctrl.listMyCards);
router.get('/cards/:id', verifyAccessToken, requirePageAccess('payment_cards'), validateUuidParam('id'), ctrl.getMyCardById);
router.post('/cards', verifyAccessToken, requirePageAccess('payment_cards'), ctrl.addSavedCard);
router.put('/cards/:id', verifyAccessToken, requirePageAccess('payment_cards'), validateUuidParam('id'), ctrl.editSavedCard);
router.delete('/cards/:id', verifyAccessToken, requirePageAccess('payment_cards'), validateUuidParam('id'), ctrl.removeSavedCard);

// 3. 管理员 SaaS 概览与老板专属 AI 经营分析接口
router.get('/admin/overview', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.getAdminOverview);
router.post('/admin/ai-analysis', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.runSaasExecutiveAiAnalysis);
router.post('/admin/ai-chat', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.chatSaasExecutiveAi);

module.exports = router;
