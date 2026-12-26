/**
 * 文件说明：认证模块数据模型与用户信息脱敏工具（映射固定角色显示名称、剔除 password_hash 等敏感字段）
 */

// 1. 系统 5 大固定角色显示名称映射表
const ROLE_LABELS = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  luxury_user: 'Luxury User',
  premium_user: 'Premium User',
  normal_user: 'Normal User',
};

// 2. 清理数据库用户记录为前端安全 DTO（确保绝不泄露 password_hash）
function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role] || 'Normal User',
    phone: row.phone || '',
    duitnowId: row.duitnow_id || '',
    currency: row.currency || 'MYR',
    status: row.status || 'Active',
    createdAt: row.created_at,
  };
}

// 3. 规范化用户名（自动转小写、过滤非法特殊字符）
function normalizeUsername(raw, fallbackEmail = '') {
  const base = String(raw || fallbackEmail.split('@')[0] || 'user')
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  return base.slice(0, 30) || `user_${Date.now().toString().slice(-4)}`;
}

module.exports = { ROLE_LABELS, sanitizeUser, normalizeUsername };
