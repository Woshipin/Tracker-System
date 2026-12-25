/**
 * 文件说明：财务报表导出与马来西亚 LHDN 扣税路由配置
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const ctrl = require('../controller/reports.controller');

const router = express.Router();

router.get('/tax-summary', verifyAccessToken, requirePageAccess('reports'), ctrl.getTaxSummary);
router.get('/export/xlsx', verifyAccessToken, requirePageAccess('reports'), ctrl.exportExcel);
router.get('/export/pdf', verifyAccessToken, requirePageAccess('reports'), ctrl.exportPdf);

module.exports = router;
