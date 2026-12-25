/**
 * File: Roles Module Routes
 */

const express = require('express');
const { verifyAccessToken, requireRole } = require('../../middleware/protect');
const ctrl = require('../controller/roles.controller');

const router = express.Router();

router.get('/me', verifyAccessToken, ctrl.getMyPermissions);
router.get('/matrix', verifyAccessToken, requireRole('superadmin', 'admin'), ctrl.getMatrix);
router.put('/matrix', verifyAccessToken, requireRole('superadmin'), ctrl.updateMatrixCell);

module.exports = router;
