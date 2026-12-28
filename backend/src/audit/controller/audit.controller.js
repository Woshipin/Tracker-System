/**
 * 文件说明：系统审计日志控制器（支持分页筛选查询、新增手动备注、删除日志）
 */

const auditDb = require('../db/audit.db');
const { toAuditLogDto } = require('../model/audit.model');
const { sendSafeError } = require('../../middleware/security');
const { readRecentSystemLogs } = require('../../services/systemLogger.service');

// 1. 分页查询审计日志
async function getAuditLogs(req, res) {
  try {
    const result = await auditDb.listAuditLogs({
      page: req.query.page,
      limit: req.query.limit || 25,
      search: String(req.query.search || '').trim(),
      module: String(req.query.module || '').trim(),
      action: String(req.query.action || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || '').trim(),
      endDate: String(req.query.endDate || '').trim(),
    });
    return res.json({
      logs: result.items.map(toAuditLogDto),
      pagination: result.pagination,
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 2. 管理员手动添加审计备注
async function createAuditNote(req, res) {
  try {
    const { module = 'System', action = 'Note', target = '-', details = '' } = req.body || {};
    if (!String(details).trim()) {
      return res.status(400).json({ error: 'Audit Details Are Required.' });
    }
    const created = await auditDb.insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: String(module).trim() || 'System',
      action: String(action).trim() || 'Note',
      target: String(target).trim() || '-',
      details: String(details).trim(),
    });
    return res.status(201).json({
      message: 'Audit Note Recorded Successfully.',
      log: toAuditLogDto(created),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 3. SuperAdmin 删除指定 UUID 审计日志
async function deleteAuditLog(req, res) {
  try {
    const deleted = await auditDb.deleteAuditLogById(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Audit Log Not Found.' });
    }
    return res.json({ message: 'Audit Log Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4. SuperAdmin 查询结构化系统运行日志（用于开发与生产快速排查报错/输出）
async function getSystemDiagnosticsLogs(req, res) {
  try {
    const result = readRecentSystemLogs({
      date: req.query.date,
      level: req.query.level,
      category: req.query.category,
      search: req.query.search,
      lines: req.query.lines || 150,
    });
    return res.json(result);
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = { getAuditLogs, createAuditNote, deleteAuditLog, getSystemDiagnosticsLogs };
