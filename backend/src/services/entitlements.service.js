/**
 * 文件说明：方案 B 核心权益解析引擎（角色与套餐解耦，支持无限新增自定义套餐并按套餐独立控制 Workspace 页面权限与 AI 配额）
 * 设计原则：
 * - superadmin / admin 属于系统管理角色，由 Role & Access Settings（role_page_permissions）控制权限，不受客户套餐限制。
 * - 客户账号（normal_user / premium_user / luxury_user）可订阅任意数量的自定义套餐，无需新增 Role；
 *   其 Workspace 页面访问权限与月度 AI 额度直接由当前生效套餐（plans.allowed_pages / ai_monthly_limit）决定，
 *   同时保留 role_page_permissions 作为全局角色安全底线。
 */

const pool = require('../config/db');
const { DEFAULT_PAGES } = require('../roles/db/migration');

// 1. 全部 15 个用户工作区（Workspace）模块目录（自动与 roles 迁移表保持 100% 同步）
const WORKSPACE_PAGES = DEFAULT_PAGES.filter((p) => !p.isAdmin).map((p) => ({
  pageKey: p.key,
  pageLabel: p.label,
  sortOrder: p.sort,
}));

const WORKSPACE_PAGE_KEY_SET = new Set(WORKSPACE_PAGES.map((p) => p.pageKey));
const DEFAULT_WORKSPACE_PAGE_KEYS = WORKSPACE_PAGES.map((p) => p.pageKey);

// 2. 传统默认角色层级（兼容内置 Free / Premium / Luxury 套餐及 pin1~pin5 账号）
const LEGACY_PLAN_ROLES = ['normal_user', 'premium_user', 'luxury_user'];

// 3. 清洗并校验套餐的 allowed_pages 数组（过滤非法 key，按标准顺序去重）
function sanitizeAllowedPages(input, { fallbackToAll = true } = {}) {
  if (!Array.isArray(input)) {
    return fallbackToAll ? [...DEFAULT_WORKSPACE_PAGE_KEYS] : [];
  }
  const picked = new Set(
    input
      .map((k) => String(k || '').trim())
      .filter((k) => WORKSPACE_PAGE_KEY_SET.has(k))
  );
  return DEFAULT_WORKSPACE_PAGE_KEYS.filter((k) => picked.has(k));
}

// 4. 解析用户当前生效的套餐（优先有效 subscriptions.plan_id，其次按角色默认套餐，最后兜底 Free Plan）
async function getUserEffectivePlan(userId, userRole) {
  // 4a. 优先查询用户最新的一条有效订阅关联的套餐
  if (userId) {
    const subRes = await pool.query(
      `SELECT p.id, p.slug, p.name, p.mapped_role, p.ai_monthly_limit, p.allowed_pages, p.is_active
       FROM subscriptions s
       JOIN plans p ON p.id = s.plan_id
       WHERE s.user_id = $1 AND LOWER(s.status) = 'active'
       ORDER BY s.created_at DESC
       LIMIT 1`,
      [userId]
    );
    if (subRes.rows[0]) {
      const row = subRes.rows[0];
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        mappedRole: row.mapped_role,
        aiMonthlyLimit: Number(row.ai_monthly_limit),
        allowedPages: Array.isArray(row.allowed_pages)
          ? sanitizeAllowedPages(row.allowed_pages, { fallbackToAll: false })
          : [...DEFAULT_WORKSPACE_PAGE_KEYS],
        fromSubscription: true,
      };
    }
  }

  // 4b. 若无显式订阅行，则按角色对应的内置默认套餐兜底（normal_user -> Free, premium_user -> Premium, luxury_user -> Luxury）
  if (LEGACY_PLAN_ROLES.includes(userRole)) {
    const rolePlanRes = await pool.query(
      `SELECT id, slug, name, mapped_role, ai_monthly_limit, allowed_pages
       FROM plans
       WHERE mapped_role = $1
       ORDER BY is_active DESC, sort_order ASC, created_at ASC
       LIMIT 1`,
      [userRole]
    );
    if (rolePlanRes.rows[0]) {
      const row = rolePlanRes.rows[0];
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        mappedRole: row.mapped_role,
        aiMonthlyLimit: Number(row.ai_monthly_limit),
        allowedPages: Array.isArray(row.allowed_pages)
          ? sanitizeAllowedPages(row.allowed_pages, { fallbackToAll: false })
          : [...DEFAULT_WORKSPACE_PAGE_KEYS],
        fromSubscription: false,
      };
    }
  }

  // 4c. 最终兜底 Free Plan
  const freeRes = await pool.query(
    `SELECT id, slug, name, mapped_role, ai_monthly_limit, allowed_pages
     FROM plans
     WHERE slug = 'free'
     ORDER BY sort_order ASC
     LIMIT 1`
  );
  if (freeRes.rows[0]) {
    const row = freeRes.rows[0];
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      mappedRole: row.mapped_role,
      aiMonthlyLimit: Number(row.ai_monthly_limit),
      allowedPages: Array.isArray(row.allowed_pages)
        ? sanitizeAllowedPages(row.allowed_pages, { fallbackToAll: false })
        : [...DEFAULT_WORKSPACE_PAGE_KEYS],
      fromSubscription: false,
    };
  }

  return {
    id: null,
    slug: 'free',
    name: 'Free Plan',
    mappedRole: 'normal_user',
    aiMonthlyLimit: 5,
    allowedPages: [...DEFAULT_WORKSPACE_PAGE_KEYS],
    fromSubscription: false,
  };
}

// 5. 计算用户的实时完整页面访问权限列表（供 Auth、Sidebar、Route Protect 与 AI RBAC 四处共用）
async function resolveUserPagePermissions(userId, userRole) {
  const { rows } = await pool.query(
    `SELECT page_key, page_label, is_admin_page, can_access
     FROM role_page_permissions
     WHERE role_key = $1
     ORDER BY sort_order ASC`,
    [userRole]
  );

  // Super Admin 与 Admin 走系统角色矩阵控制，不受客户订阅套餐限制
  const isStaffRole = userRole === 'superadmin' || userRole === 'admin';
  const effectivePlan = isStaffRole ? null : await getUserEffectivePlan(userId, userRole);
  const planAllowedSet = effectivePlan ? new Set(effectivePlan.allowedPages) : null;

  const pageMap = {};
  const pages = rows.map((r) => {
    let allowed = Boolean(r.can_access);
    let restrictedBy = allowed ? null : 'role';

    if (!isStaffRole && !r.is_admin_page && planAllowedSet) {
      if (allowed && !planAllowedSet.has(r.page_key)) {
        allowed = false;
        restrictedBy = 'plan';
      }
    }

    pageMap[r.page_key] = allowed;
    return {
      pageKey: r.page_key,
      pageLabel: r.page_label,
      isAdminPage: Boolean(r.is_admin_page),
      canAccess: allowed,
      restrictedBy,
    };
  });

  return {
    pages,
    pageMap,
    effectivePlan,
  };
}

// 6. 单页访问校验（供后端 Express requirePageAccess 中间件调用）
async function checkUserPageAccess(userId, userRole, pageKey) {
  if (userRole === 'superadmin') {
    return { allowed: true, restrictedBy: null, planName: 'Super Admin' };
  }

  const { pages, effectivePlan } = await resolveUserPagePermissions(userId, userRole);
  const entry = pages.find((p) => p.pageKey === pageKey);
  if (!entry) {
    return { allowed: true, restrictedBy: null, planName: effectivePlan?.name || userRole };
  }

  return {
    allowed: entry.canAccess,
    restrictedBy: entry.restrictedBy,
    planName: effectivePlan?.name || userRole,
    pageLabel: entry.pageLabel,
  };
}

module.exports = {
  WORKSPACE_PAGES,
  DEFAULT_WORKSPACE_PAGE_KEYS,
  LEGACY_PLAN_ROLES,
  sanitizeAllowedPages,
  getUserEffectivePlan,
  resolveUserPagePermissions,
  checkUserPageAccess,
};
