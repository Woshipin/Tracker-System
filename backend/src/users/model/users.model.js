/**
 * File: Users Module Model Formatter
 */

const { ROLE_LABELS } = require('../../auth/model/auth.model');

const VALID_ROLES = ['superadmin', 'admin', 'luxury_user', 'premium_user', 'normal_user'];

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
