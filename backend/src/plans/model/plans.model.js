/**
 * 文件说明：套餐模块 DTO 格式化器（返回套餐包含的 Workspace 页面权限列表与角色解耦标记）
 */

const {
  DEFAULT_WORKSPACE_PAGE_KEYS,
  DEFAULT_SYSTEM_FUNCTION_KEYS,
  LEGACY_PLAN_ROLES,
  sanitizeAllowedPages,
  sanitizeAllowedFunctions,
} = require('../../services/entitlements.service');

const ROLE_TIER_LABELS = {
  normal_user: 'Normal User (Default Tier)',
  premium_user: 'Premium User (Default Tier)',
  luxury_user: 'Luxury User (Default Tier)',
  custom: 'Custom Plan (Decoupled)',
};

function toPlanDto(row) {
  if (!row) return null;
  const aiLimit = Number(row.ai_monthly_limit);
  const mappedRole = row.mapped_role || 'custom';
  const allowedPages = Array.isArray(row.allowed_pages)
    ? sanitizeAllowedPages(row.allowed_pages, { fallbackToAll: false })
    : [...DEFAULT_WORKSPACE_PAGE_KEYS];
  const allowedFunctions = Array.isArray(row.allowed_functions)
    ? sanitizeAllowedFunctions(row.allowed_functions, { fallbackToAll: false })
    : [...DEFAULT_SYSTEM_FUNCTION_KEYS];

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    mappedRole,
    mappedRoleLabel: ROLE_TIER_LABELS[mappedRole] || 'Custom Plan (Decoupled)',
    isCustomPlan: !LEGACY_PLAN_ROLES.includes(mappedRole),
    tagline: row.tagline,
    monthlyPrice: Number(row.monthly_price),
    annualPrice: Number(row.annual_price),
    aiMonthlyLimit: aiLimit,
    isUnlimitedAi: aiLimit < 0,
    recommended: Boolean(row.recommended),
    isActive: Boolean(row.is_active),
    features: Array.isArray(row.features) ? row.features : [],
    allowedPages,
    allowedPagesCount: allowedPages.length,
    totalWorkspacePages: DEFAULT_WORKSPACE_PAGE_KEYS.length,
    allowedFunctions,
    allowedFunctionsCount: allowedFunctions.length,
    totalSystemFunctions: DEFAULT_SYSTEM_FUNCTION_KEYS.length,
    sortOrder: Number(row.sort_order),
    updatedAt: row.updated_at,
  };
}

module.exports = { toPlanDto };
