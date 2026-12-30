/**
 * 文件说明：支出模块路由定义（含页面权限保护、上传文件魔数签名校验、UUID 参数校验与语音/WhatsApp 快捷记账）
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const { validateBody, quickParseSchema } = require('../../middleware/validate');
const upload = require('../../middleware/upload');
const ctrl = require('../controller/expenses.controller');

const router = express.Router();

router.use(verifyAccessToken, requirePageAccess('expenses'));

router.get('/', ctrl.listExpenses);
router.post('/', ctrl.createExpense);
router.post('/ai-scan', upload.single('file'), upload.validateUploadedFileContent, ctrl.aiScanExpense);
router.post('/quick-parse', validateBody(quickParseSchema), ctrl.quickParseExpense);
router.post('/voice-transcribe', upload.audio.single('audio'), ctrl.voiceTranscribeExpense);
router.put('/:id', validateUuidParam('id'), ctrl.updateExpense);
router.delete('/:id', validateUuidParam('id'), ctrl.removeExpense);

module.exports = router;
