/**
 * 文件说明：群组多人群账与最优债务简化路由配置
 */

const express = require('express');
const { verifyAccessToken, requirePageAccess } = require('../../middleware/protect');
const { validateUuidParam } = require('../../middleware/security');
const {
  validateBody,
  tripGroupSchema,
  tripExpenseSchema,
  tripSettlementSchema,
} = require('../../middleware/validate');
const ctrl = require('../controller/groups.controller');

const router = express.Router();

router.get('/', verifyAccessToken, requirePageAccess('groups'), ctrl.list);
router.post('/', verifyAccessToken, requirePageAccess('groups'), validateBody(tripGroupSchema), ctrl.create);
router.get('/:id', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), ctrl.getOne);
router.put('/:id', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateBody(tripGroupSchema.partial()), ctrl.update);
router.delete('/:id', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), ctrl.remove);

router.post('/:id/members', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), ctrl.addMember);
router.put('/:id/members/:memberId', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateUuidParam('memberId'), ctrl.updateMember);
router.delete('/:id/members/:memberId', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateUuidParam('memberId'), ctrl.removeMember);

router.post('/:id/expenses', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateBody(tripExpenseSchema), ctrl.addExpense);
router.put('/:id/expenses/:expenseId', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateUuidParam('expenseId'), validateBody(tripExpenseSchema), ctrl.updateExpense);
router.post('/:id/expenses/:expenseId/mark-paid', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateUuidParam('expenseId'), ctrl.markExpenseMemberPaid);
router.delete('/:id/expenses/:expenseId', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateUuidParam('expenseId'), ctrl.removeExpense);

router.post('/:id/settlements', verifyAccessToken, requirePageAccess('groups'), validateUuidParam('id'), validateBody(tripSettlementSchema), ctrl.settle);

module.exports = router;
