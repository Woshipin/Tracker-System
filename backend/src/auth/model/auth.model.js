/**
 * File: Auth Module Model & Validation Helpers
 */

const ROLE_LABELS = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  luxury_user: 'Luxury User',
  premium_user: 'Premium User',
  normal_user: 'Normal User',
};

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

function normalizeUsername(raw, fallbackEmail = '') {
  const base = String(raw || fallbackEmail.split('@')[0] || 'user')
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  return base.slice(0, 30) || `user_${Date.now().toString().slice(-4)}`;
}

module.exports = { ROLE_LABELS, sanitizeUser, normalizeUsername };
