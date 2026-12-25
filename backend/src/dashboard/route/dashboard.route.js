/**
 * 文件说明：仪表盘与 AI 聊天持久化路由配置
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const ctrl = require('../controller/dashboard.controller');

const router = express.Router();

router.get('/summary', verifyAccessToken, requirePageAccess('dashboard'), ctrl.getSummary);
router.get('/counts', verifyAccessToken, ctrl.getSidebarCounts);
router.post('/ai-analysis', verifyAccessToken, requirePageAccess('ai_analysis'), ctrl.runAiAnalysis);
router.post('/ai-chat', verifyAccessToken, requirePageAccess('ai_analysis'), ctrl.chatAi);
router.post('/ai-chat/stream', verifyAccessToken, requirePageAccess('ai_analysis'), ctrl.chatAiStream);

// AI 聊天数据库持久化与问候接口
router.get('/ai-chat/greeting', verifyAccessToken, requirePageAccess('ai_analysis'), ctrl.getAiGreeting);
router.get('/ai-chat/sessions', verifyAccessToken, requirePageAccess('ai_analysis'), ctrl.listChatSessions);
router.post('/ai-chat/sessions', verifyAccessToken, requirePageAccess('ai_analysis'), ctrl.createChatSession);
router.get(
  '/ai-chat/sessions/:id/messages',
  verifyAccessToken,
  requirePageAccess('ai_analysis'),
  validateUuidParam('id'),
  ctrl.getChatSessionMessages
);
router.delete(
  '/ai-chat/sessions/:id',
  verifyAccessToken,
  requirePageAccess('ai_analysis'),
  validateUuidParam('id'),
  ctrl.deleteChatSession
);

module.exports = router;
