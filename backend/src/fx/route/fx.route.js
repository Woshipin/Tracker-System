/**
 * 文件说明：多币种免费实时汇率路由配置
 */

const express = require('express');
const { verifyAccessToken } = require('../../middleware/protect');
const ctrl = require('../controller/fx.controller');

const router = express.Router();

router.get('/rates', verifyAccessToken, ctrl.listRates);
router.get('/convert', verifyAccessToken, ctrl.convert);

module.exports = router;
