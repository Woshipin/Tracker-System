/**
 * 文件说明：周期性账单与自动订阅识别控制器
 */

const recurringDb = require('../db/recurring.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { cacheDelPrefix } = require('../../config/cache');
const { sendSafeError } = require('../../middleware/security');

async function list(req, res) {
  try {
    const [rules, detected] = await Promise.all([
      recurringDb.listRules(req.user.id, {
        entryType: req.query.entry_type || 'all',
        status: req.query.status || 'all',
        autoCreate: req.query.auto_create || '',
        frequency: req.query.frequency || 'all',
        search: req.query.search || '',
        dateFrom: req.query.start_date || req.query.date_from || '',
        dateTo: req.query.end_date || req.query.date_to || '',
      }),
      recurringDb.detectRecurringCandidates(req.user.id),
    ]);

    const activeRules = rules.filter((r) => r.status === 'active');

    const monthlyCommitted = Number(
      activeRules
        .filter((r) => r.entry_type === 'expense')
        .reduce((sum, r) => {
          if (r.frequency === 'daily') return sum + r.amount * 30;
          if (r.frequency === 'weekly') return sum + r.amount * 4.33;
          if (r.frequency === 'yearly') return sum + r.amount / 12;
          return sum + r.amount;
        }, 0)
        .toFixed(2)
    );

    const monthlyIncome = Number(
      activeRules
        .filter((r) => r.entry_type === 'income')
        .reduce((sum, r) => {
          if (r.frequency === 'daily') return sum + r.amount * 30;
          if (r.frequency === 'weekly') return sum + r.amount * 4.33;
          if (r.frequency === 'yearly') return sum + r.amount / 12;
          return sum + r.amount;
        }, 0)
        .toFixed(2)
    );

    const dailyRules = activeRules.filter((r) => r.frequency === 'daily');
    const monthlyRules = activeRules.filter((r) => r.frequency === 'monthly');
    const yearlyRules = activeRules.filter((r) => r.frequency === 'yearly');

    return res.json({
      rules,
      detected_subscriptions: detected,
      summary: {
        active_rules: activeRules.length,
        monthly_committed_expense: monthlyCommitted,
        monthly_recurring_income: monthlyIncome,
        detected_count: detected.length,
        daily_count: dailyRules.length,
        monthly_count: monthlyRules.length,
        yearly_count: yearlyRules.length,
        daily_total: Number(dailyRules.reduce((s, r) => s + r.amount, 0).toFixed(2)),
        monthly_total: Number(monthlyRules.reduce((s, r) => s + r.amount, 0).toFixed(2)),
        yearly_total: Number(yearlyRules.reduce((s, r) => s + r.amount, 0).toFixed(2)),
      },
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function create(req, res) {
  try {
    const created = await recurringDb.createRule(req.user.id, req.validatedBody || req.body);
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Recurring Bills',
      action: 'Created',
      target: created.rule_name,
      details: `Added ${created.frequency} ${created.entry_type} rule: ${created.currency} ${created.amount.toFixed(2)}, next run ${created.next_run_date}.`,
    });
    return res.status(201).json({ message: 'Recurring Rule Created Successfully.', rule: created });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function update(req, res) {
  try {
    const updated = await recurringDb.updateRule(req.params.id, req.user.id, req.validatedBody || req.body);
    if (!updated) return res.status(404).json({ error: 'Recurring Rule Not Found.' });
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Recurring Bills',
      action: 'Updated',
      target: updated.rule_name,
      details: `Updated rule status=${updated.status}, amount=${updated.currency} ${updated.amount.toFixed(2)}.`,
    });
    return res.json({ message: 'Recurring Rule Updated Successfully.', rule: updated });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function remove(req, res) {
  try {
    const ok = await recurringDb.deleteRule(req.params.id, req.user.id);
    if (!ok) return res.status(404).json({ error: 'Recurring Rule Not Found.' });
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Recurring Bills',
      action: 'Deleted',
      target: `Rule ${req.params.id.slice(0, 8)}`,
      details: 'Deleted recurring bill rule.',
    });
    return res.json({ message: 'Recurring Rule Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function runNow(req, res) {
  try {
    const rule = await recurringDb.getRuleById(req.params.id, req.user.id);
    if (!rule) return res.status(404).json({ error: 'Recurring Rule Not Found.' });
    if (rule.status === 'paused') {
      return res.status(400).json({ error: 'Paused rule cannot be run. Please resume it first.' });
    }
    if (recurringDb.hasRunInCurrentPeriod(rule)) {
      const waitMsg =
        rule.frequency === 'daily'
          ? 'tomorrow'
          : rule.frequency === 'yearly'
          ? 'next year'
          : 'next month';
      return res.status(400).json({
        error: `This ${rule.frequency} rule has already run for the current period. Wait until ${waitMsg}.`,
      });
    }
    const result = await recurringDb.executeRuleNow(rule);
    await Promise.all([
      cacheDelPrefix(`dash:${req.user.id}`),
      cacheDelPrefix(`counts:${req.user.id}`),
      cacheDelPrefix(`exp_cnt:${req.user.id}`),
      cacheDelPrefix(`inc_cnt:${req.user.id}`),
    ]);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Recurring Bills',
      action: 'Executed',
      target: rule.rule_name,
      details: `Generated ${rule.entry_type} entry ${result.createdRecord.id.slice(0, 8)} (${rule.currency} ${rule.amount.toFixed(2)}).`,
    });

    return res.json({
      message: `Recurring ${rule.entry_type === 'income' ? 'Income' : 'Expense'} Generated & Saved To Database.`,
      ...result,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

async function runDue(req, res) {
  try {
    const executed = await recurringDb.processDueRecurringRules(req.user.id);
    await Promise.all([
      cacheDelPrefix(`dash:${req.user.id}`),
      cacheDelPrefix(`counts:${req.user.id}`),
      cacheDelPrefix(`exp_cnt:${req.user.id}`),
      cacheDelPrefix(`inc_cnt:${req.user.id}`),
    ]);
    return res.json({
      message:
        executed.length > 0
          ? `Processed ${executed.length} Due Recurring Rule(s) Into Database.`
          : 'No Due Recurring Rules Right Now.',
      count: executed.length,
      executed,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = { list, create, update, remove, runNow, runDue };
