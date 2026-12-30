/**
 * 文件说明：收入模块路由定义（含页面权限保护、上传文件魔数签名校验与 UUID 参数校验）
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const { validateBody, quickParseSchema } = require('../../middleware/validate');
const upload = require('../../middleware/upload');
const ctrl = require('../controller/income.controller');

const router = express.Router();

router.use(verifyAccessToken, requirePageAccess('income'));

router.get('/', ctrl.listIncome);
router.post('/', ctrl.createIncome);
router.post('/ai-scan', upload.single('file'), upload.validateUploadedFileContent, ctrl.aiScanIncome);
router.post('/quick-parse', validateBody(quickParseSchema), ctrl.quickParseIncome);
router.post('/voice-transcribe', upload.audio.single('audio'), ctrl.voiceTranscribeIncome);
router.put('/:id', validateUuidParam('id'), ctrl.updateIncome);
router.delete('/:id', validateUuidParam('id'), ctrl.removeIncome);

module.exports = router;
