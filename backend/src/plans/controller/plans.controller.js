/**
 * 文件说明：套餐与 AI 额度模块控制器（方案 B：支持无限自定义套餐 CRUD + 套餐级 Workspace 页面权限勾选、保护内置 Free 兜底套餐并同步失效权益缓存）
 */

const plansDb = require('../db/plans.db');
const { toPlanDto } = require('../model/plans.model');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { cacheDelPrefix } = require('../../config/cache');
const {
  WORKSPACE_PAGES,
  SYSTEM_FUNCTIONS,
  sanitizeAllowedPages,
  invalidateEntitlementsCache,
} = require('../../services/entitlements.service');
const { sendSafeError } = require('../../middleware/security');

const VALID_MAPPED_ROLES = new Set(['custom', 'normal_user', 'premium_user', 'luxury_user']);

// 1. 获取套餐列表（同时附带系统全部 Workspace 页面目录，方便前端勾选权限）
async function getPlans(req, res) {
  try {
    const rows = await plansDb.listPlans({
      search: String(req.query.search || '').trim(),
      status: String(req.query.status || '').trim(),
    });
    return res.json({
      plans: rows.map(toPlanDto),
      workspacePages: WORKSPACE_PAGES,
      systemFunctions: SYSTEM_FUNCTIONS,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Plans.');
  }
}

// 2. 新增无限自定义套餐（默认角色解耦 mappedRole = 'custom'，无需创建新 Role）
async function createNewPlan(req, res) {
  try {
    const {
      name,
      mappedRole = 'custom',
      tagline = '',
      monthlyPrice = 0,
      annualPrice = 0,
      aiMonthlyLimit = 50,
      recommended = false,
      isActive = true,
      features = [],
      allowedPages,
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

    const safeMappedRole = VALID_MAPPED_ROLES.has(String(mappedRole).trim())
      ? String(mappedRole).trim()
      : 'custom';

    const cleanAllowedPages =
      allowedPages !== undefined
        ? sanitizeAllowedPages(allowedPages, { fallbackToAll: false })
        : sanitizeAllowedPages(null, { fallbackToAll: true });

    const created = await plansDb.createPlan({
      name: String(name).trim(),
      mappedRole: safeMappedRole,
      tagline: String(tagline).trim(),
      monthlyPrice: Number(monthlyPrice),
      annualPrice: Number(annualPrice),
      aiMonthlyLimit: parseInt(String(aiMonthlyLimit), 10),
      recommended: Boolean(recommended),
      isActive: Boolean(isActive),
      allowedPages: cleanAllowedPages,
      features: Array.isArray(features)
        ? features.map((f) => String(f).trim()).filter(Boolean)
        : String(features || '')
            .split('\n')
            .map((f) => f.trim())
            .filter(Boolean),
    });

    await invalidateEntitlementsCache();
    await cacheDelPrefix('counts:');

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Created',
      target: `Plan ${created.name}`,
      details: `Created plan ${created.name} (monthly RM ${created.monthly_price}, AI quota ${created.ai_monthly_limit}, accessMode=${created.mapped_role}, pages=${cleanAllowedPages.length}).`,
    });

    return res.status(201).json({
      message: `${created.name} Created Successfully.`,
      plan: toPlanDto(created),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Create Plan.');
  }
}

// 3. 更新套餐配置与包含的 Workspace 页面
async function updatePlanSettings(req, res) {
  try {
    const { id } = req.params;
    const {
      name,
      mappedRole,
      tagline,
      monthlyPrice,
      annualPrice,
      aiMonthlyLimit,
      recommended,
      isActive,
      features,
      allowedPages,
    } = req.body || {};

    if (monthlyPrice !== undefined && (Number.isNaN(Number(monthlyPrice)) || Number(monthlyPrice) < 0)) {
      return res.status(400).json({ error: 'Monthly Price Must Be A Non-Negative Number.' });
    }
    if (annualPrice !== undefined && (Number.isNaN(Number(annualPrice)) || Number(annualPrice) < 0)) {
      return res.status(400).json({ error: 'Annual Price Must Be A Non-Negative Number.' });
    }
    if (aiMonthlyLimit !== undefined && Number.isNaN(Number(aiMonthlyLimit))) {
      return res.status(400).json({ error: 'AI Monthly Limit Must Be A Valid Integer (-1 For Unlimited).' });
    }

    const safeMappedRole =
      mappedRole !== undefined
        ? VALID_MAPPED_ROLES.has(String(mappedRole).trim())
          ? String(mappedRole).trim()
          : 'custom'
        : undefined;

    const updated = await plansDb.updatePlan(id, {
      name: name !== undefined ? String(name).trim() : undefined,
      mappedRole: safeMappedRole,
      tagline: tagline !== undefined ? String(tagline).trim() : undefined,
      monthlyPrice: monthlyPrice !== undefined ? Number(monthlyPrice) : undefined,
      annualPrice: annualPrice !== undefined ? Number(annualPrice) : undefined,
      aiMonthlyLimit: aiMonthlyLimit !== undefined ? parseInt(aiMonthlyLimit, 10) : undefined,
      recommended: recommended !== undefined ? Boolean(recommended) : undefined,
      isActive: isActive !== undefined ? Boolean(isActive) : undefined,
      features: Array.isArray(features) ? features.map((f) => String(f).trim()).filter(Boolean) : undefined,
      allowedPages: allowedPages !== undefined ? sanitizeAllowedPages(allowedPages, { fallbackToAll: false }) : undefined,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }

    await invalidateEntitlementsCache();
    const dto = toPlanDto(updated);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Updated',
      target: `Plan ${updated.name}`,
      details: `Updated plan ${updated.name} (monthly RM ${updated.monthly_price}, AI quota ${updated.ai_monthly_limit}, pages=${dto.allowedPagesCount}).`,
    });

    return res.json({
      message: `${updated.name} Settings Updated Successfully.`,
      plan: dto,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Plan.');
  }
}

// 3b. 单独切换某个套餐对单个 Workspace 页面的访问开关（供 Role & Access Settings -> Plan Workspace Access 实时勾选）
async function togglePlanPageAccess(req, res) {
  try {
    const { id } = req.params;
    const { pageKey, canAccess } = req.body || {};

    if (!pageKey || typeof canAccess !== 'boolean') {
      return res.status(400).json({ error: 'Page Key And Access Flag Are Required.' });
    }

    const existing = await plansDb.findPlanById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }

    const currentPages = new Set(toPlanDto(existing).allowedPages);
    if (canAccess) {
      currentPages.add(String(pageKey).trim());
    } else {
      currentPages.delete(String(pageKey).trim());
    }

    const updated = await plansDb.updatePlanAllowedPages(id, Array.from(currentPages));
    await invalidateEntitlementsCache();
    const dto = toPlanDto(updated);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Permission',
      target: `${dto.name} -> ${pageKey}`,
      details: `Set Workspace access for plan ${dto.name} on ${pageKey} to ${canAccess ? 'Allowed' : 'Blocked'}.`,
    });

    return res.json({
      message: `Updated ${dto.name} Access For ${pageKey}.`,
      plan: dto,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Toggle Plan Page Access.');
  }
}

// 3c. 单独切换某个套餐对单个系统功能（Function）的开关
async function togglePlanFunctionAccess(req, res) {
  try {
    const { id } = req.params;
    const { functionKey, canAccess } = req.body || {};

    if (!functionKey || typeof canAccess !== 'boolean') {
      return res.status(400).json({ error: 'Function Key And Access Flag Are Required.' });
    }

    const existing = await plansDb.findPlanById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }

    const currentFns = new Set(toPlanDto(existing).allowedFunctions);
    if (canAccess) {
      currentFns.add(String(functionKey).trim());
    } else {
      currentFns.delete(String(functionKey).trim());
    }

    const updated = await plansDb.updatePlanAllowedFunctions(id, Array.from(currentFns));
    await invalidateEntitlementsCache();
    const dto = toPlanDto(updated);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Permission',
      target: `${dto.name} -> fn:${functionKey}`,
      details: `Set function access for plan ${dto.name} on ${functionKey} to ${canAccess ? 'Allowed' : 'Blocked'}.`,
    });

    return res.json({
      message: `Updated ${dto.name} Function (${functionKey}).`,
      plan: dto,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Toggle Plan Function.');
  }
}

// 3d. 直接在 Role & Access Settings 修改某个套餐的每月 AI 次数上限（-1 表示无限）
async function updatePlanQuota(req, res) {
  try {
    const { id } = req.params;
    const rawLimit = req.body?.aiMonthlyLimit;
    const parsed = parseInt(String(rawLimit), 10);
    if (Number.isNaN(parsed) || parsed < -1) {
      return res.status(400).json({ error: 'AI Monthly Limit Must Be -1 (Unlimited) Or >= 0.' });
    }

    const updated = await plansDb.updatePlan(id, { aiMonthlyLimit: parsed });
    if (!updated) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }

    await invalidateEntitlementsCache();
    const dto = toPlanDto(updated);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Plans',
      action: 'Updated',
      target: `Plan ${dto.name} AI Quota`,
      details: `Updated ${dto.name} monthly AI quota to ${parsed < 0 ? 'Unlimited' : parsed}.`,
    });

    return res.json({
      message: `Updated ${dto.name} Monthly AI Quota (${parsed < 0 ? 'Unlimited' : `${parsed} / mo`}).`,
      plan: dto,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Plan AI Quota.');
  }
}

// 4. 删除套餐（保护系统兜底内置 Free Plan 不可误删，自定义套餐可随时删除）
async function deletePlanById(req, res) {
  try {
    const existing = await plansDb.findPlanById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Plan Not Found.' });
    }
    if (String(existing.slug || '').toLowerCase() === 'free') {
      return res.status(400).json({
        error: 'Built-In Free Plan Is The Default Fallback Tier And Cannot Be Deleted. You May Edit Its Settings Instead.',
      });
    }
    await plansDb.deletePlan(req.params.id);
    await invalidateEntitlementsCache();
    await cacheDelPrefix('counts:');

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
    return sendSafeError(res, err, 'Failed To Delete Plan.');
  }
}

module.exports = {
  getPlans,
  createNewPlan,
  updatePlanSettings,
  togglePlanPageAccess,
  togglePlanFunctionAccess,
  updatePlanQuota,
  deletePlanById,
};
