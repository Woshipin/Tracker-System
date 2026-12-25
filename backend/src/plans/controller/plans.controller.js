/**
 * 文件说明：套餐与 AI 额度模块控制器（完整增删改查并自动写入审计日志）
 */

const plansDb = require('../db/plans.db');
const { toPlanDto } = require('../model/plans.model');
const { insertAuditLog } = require('../../audit/db/audit.db');

// 1. 获取套餐列表
async function getPlans(req, res) {
  try {
    const rows = await plansDb.listPlans({
      search: String(req.query.search || '').trim(),
      status: String(req.query.status || '').trim(),
    });
    return res.json({ plans: rows.map(toPlanDto) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 2. 新增套餐
async function createNewPlan(req, res) {
  try {
    const {
      name,
      mappedRole = 'premium_user',
      tagline = '',
      monthlyPrice = 0,
      annualPrice = 0,
      aiMonthlyLimit = 50,
      recommended = false,
      isActive = true,
      features = [],
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Plan Name Is Required.' });
    }
    if (Number.isNaN(Number(monthlyPrice)) || Number(monthlyPrice) < 0) {
      return res.status(400).json({ error: 'Monthly Price Must Be A Non-Negative Number.' });
    }
    if (Number.isNaN(Number(annualPrice)) || Number(annualPrice) < 0) {
      return res.status(400).json({ error: 'Annual Price Must Be A Non-Negative Number.' });
    }
    if (Number.isNaN(Number(aiMonthlyLimit))) {
      return res.status(400).json({ error: 'AI Monthly Limit Must Be A Valid Integer (-1 For Unlimited).' });
    }

    const created = await plansDb.createPlan({
      name: String(name).trim(),
      mappedRole,
      tagline: String(tagline).trim(),
      monthlyPrice: Number(monthlyPrice),
      annualPrice: Number(annualPrice),
      aiMonthlyLimit: parseInt(String(aiMonthlyLimit), 10),
      recommended: Boolean(recommended),
      isActive: Boolean(isActive),
      features: Array.isArray(features)
        ? features.map((f) => String(f).trim()).filter(Boolean)
        : String(features || '')
            .split('\n')
            .map((f) => f.trim())
            .filter(Boolean),
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Created',
      target: `Plan ${created.name}`,
      details: `Created plan ${created.name} (monthly RM ${created.monthly_price}, AI quota ${created.ai_monthly_limit}).`,
    });

    return res.status(201).json({
      message: `${created.name} Created Successfully.`,
      plan: toPlanDto(created),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 3. 更新套餐配置
async function updatePlanSettings(req, res) {
  try {
    const { id } = req.params;
    const { name, mappedRole, tagline, monthlyPrice, annualPrice, aiMonthlyLimit, recommended, isActive, features } =
      req.body || {};

    if (monthlyPrice !== undefined && (Number.isNaN(Number(monthlyPrice)) || Number(monthlyPrice) < 0)) {
      return res.status(400).json({ error: 'Monthly Price Must Be A Non-Negative Number.' });
    }
    if (annualPrice !== undefined && (Number.isNaN(Number(annualPrice)) || Number(annualPrice) < 0)) {
      return res.status(400).json({ error: 'Annual Price Must Be A Non-Negative Number.' });
    }
    if (aiMonthlyLimit !== undefined && Number.isNaN(Number(aiMonthlyLimit))) {
      return res.status(400).json({ error: 'AI Monthly Limit Must Be A Valid Integer (-1 For Unlimited).' });
    }

    const updated = await plansDb.updatePlan(id, {
      name: name !== undefined ? String(name).trim() : undefined,
      mappedRole: mappedRole !== undefined ? String(mappedRole).trim() : undefined,
      tagline: tagline !== undefined ? String(tagline).trim() : undefined,
      monthlyPrice: monthlyPrice !== undefined ? Number(monthlyPrice) : undefined,
      annualPrice: annualPrice !== undefined ? Number(annualPrice) : undefined,
      aiMonthlyLimit: aiMonthlyLimit !== undefined ? parseInt(aiMonthlyLimit, 10) : undefined,
      recommended: recommended !== undefined ? Boolean(recommended) : undefined,
      isActive: isActive !== undefined ? Boolean(isActive) : undefined,
      features: Array.isArray(features) ? features.map((f) => String(f).trim()).filter(Boolean) : undefined,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Updated',
      target: `Plan ${updated.name}`,
      details: `Updated plan ${updated.name} (monthly RM ${updated.monthly_price}, AI quota ${updated.ai_monthly_limit}).`,
    });

    return res.json({
      message: `${updated.name} Settings Updated Successfully.`,
      plan: toPlanDto(updated),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 4. 删除套餐
async function deletePlanById(req, res) {
  try {
    const existing = await plansDb.findPlanById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }
    await plansDb.deletePlan(req.params.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Deleted',
      target: `Plan ${existing.name}`,
      details: `Deleted plan ${existing.name} (${existing.id}).`,
    });

    return res.json({ message: `${existing.name} Deleted Successfully.` });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = { getPlans, createNewPlan, updatePlanSettings, deletePlanById };
