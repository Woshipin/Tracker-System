/**
 * 文件说明：用户管理后台数据格式化模型（封装角色白名单、当前生效套餐与本月 AI 用量统计 DTO）
 */

const { ROLE_LABELS } = require('../../auth/model/auth.model');

// 1. 系统允许分配的 5 大固定角色白名单
const VALID_ROLES = ['superadmin', 'admin', 'luxury_user', 'premium_user', 'normal_user'];

// 2. 格式化后台用户管理表格单行 DTO
function toAdminUserDto(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role] || 'Normal User',
    phone: row.phone || '',
    currency: row.currency || 'MYR',
    status: row.status,
    activePlanId: row.active_plan_id || null,
    activePlanName:
      row.active_plan_name ||
      (row.role === 'luxury_user'
        ? 'Luxury Plan'
        : row.role === 'premium_user'
        ? 'Premium Plan'
        : row.role === 'normal_user'
        ? 'Free Plan'
        : ROLE_LABELS[row.role]),
    autoRenew: Boolean(row.active_auto_renew),
    expiresAt: row.active_expires_at || null,
    aiUsedThisMonth: Number(row.ai_used_this_month || 0),
    createdAt: row.created_at,
  };
}

module.exports = { VALID_ROLES, toAdminUserDto };
