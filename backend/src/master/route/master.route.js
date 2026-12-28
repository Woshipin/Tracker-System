/**
 * 文件说明：系统基础字典路由（挂载 /api/master/*）
 */

const express = require('express');
const { verifyAccessToken } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const controller = require('../controller/master.controller');

const router = express.Router();
router.use(verifyAccessToken);

router.get('/expense-options', controller.getExpenseOptions);
router.get('/:type', controller.listItems);
router.post('/:type', controller.createItem);
router.put('/:type/:id', validateUuidParam('id'), controller.updateItem);
router.delete('/:type/:id', validateUuidParam('id'), controller.deleteItem);

module.exports = router;
