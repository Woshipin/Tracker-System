/**
 * File: Roles Module DB Queries
 */

const pool = require('../../config/db');

async function getAllRolePermissions() {
  const { rows } = await pool.query(
    'SELECT role_key, page_key, page_label, is_admin_page, can_access, sort_order, updated_at FROM role_page_permissions ORDER BY sort_order ASC, role_key ASC'
  );
  return rows;
}

async function getPermissionsByRole(roleKey) {
  const { rows } = await pool.query(
    'SELECT page_key, page_label, is_admin_page, can_access FROM role_page_permissions WHERE role_key = $1 ORDER BY sort_order ASC',
    [roleKey]
  );
  return rows;
}

async function updateRolePagePermission(roleKey, pageKey, canAccess) {
  const { rows } = await pool.query(
    `UPDATE role_page_permissions
     SET can_access = $1, updated_at = NOW()
     WHERE role_key = $2 AND page_key = $3
     RETURNING *`,
    [Boolean(canAccess), roleKey, pageKey]
  );
  return rows[0] || null;
}

module.exports = { getAllRolePermissions, getPermissionsByRole, updateRolePagePermission };
