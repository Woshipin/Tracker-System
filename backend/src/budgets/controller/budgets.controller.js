/**
 * 文件说明：月度分类预算与超速预警控制器（全 CRUD + 自动评估预警 + 审计日志）
 */

const budgetsDb = require('../db/budgets.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { cacheDelPrefix } = require('../../config/cache');
const { sendSafeError } = require('../../middleware/security');

async function list(req, res) {
  try {
    const periodType = String(req.query.period_type || 'all').trim();
    const month = String(req.query.month || '').trim();
    const startDate = String(req.query.start_date || '').trim();
    const endDate = String(req.query.end_date || '').trim();
    const data = await budgetsDb.listBudgetsWithProgress(req.user.id, { periodType, month, startDate, endDate });
    return res.json(data);
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function create(req, res) {
  try {
    const saved = await budgetsDb.upsertBudget(req.user.id, req.validatedBody || req.body);
    await budgetsDb.evaluateBudgetPaceAlerts(req.user.id, saved.budget_month);
    await Promise.all([cacheDelPrefix(`dash:${req.user.id}`), cacheDelPrefix(`counts:${req.user.id}`)]);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Budgets & Alerts',
      action: 'Saved',
      target: `${saved.category} (${saved.budget_month})`,
      details: `Set monthly budget limit MYR ${Number(saved.monthly_limit).toFixed(2)} with ${saved.alert_threshold_pct}% alert threshold.`,
    });

    const refreshed = await budgetsDb.listBudgetsWithProgress(req.user.id, saved.budget_month);
    const enriched = refreshed.budgets.find((b) => b.id === saved.id) || saved;
    return res.status(201).json({
      message: 'Monthly Budget Saved Successfully.',
      budget: enriched,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function update(req, res) {
  try {
    const updated = await budgetsDb.updateBudgetById(
      req.params.id,
      req.user.id,
      req.validatedBody || req.body
    );
    if (!updated) return res.status(404).json({ error: 'Budget Record Not Found.' });
    await budgetsDb.evaluateBudgetPaceAlerts(req.user.id, updated.budget_month);
    await Promise.all([cacheDelPrefix(`dash:${req.user.id}`), cacheDelPrefix(`counts:${req.user.id}`)]);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Budgets & Alerts',
      action: 'Updated',
      target: `${updated.category} (${updated.budget_month})`,
      details: `Updated monthly limit to MYR ${Number(updated.monthly_limit).toFixed(2)}.`,
    });

    return res.json({ message: 'Budget Updated Successfully.', budget: updated });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function remove(req, res) {
  try {
    const ok = await budgetsDb.deleteBudgetById(req.params.id, req.user.id);
    if (!ok) return res.status(404).json({ error: 'Budget Record Not Found.' });
    await Promise.all([cacheDelPrefix(`dash:${req.user.id}`), cacheDelPrefix(`counts:${req.user.id}`)]);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Budgets & Alerts',
      action: 'Deleted',
      target: `Budget ${req.params.id.slice(0, 8)}`,
      details: 'Deleted monthly category budget.',
    });

    return res.json({ message: 'Budget Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = { list, create, update, remove };
