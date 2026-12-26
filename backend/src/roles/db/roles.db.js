/**
 * 文件说明：角色与页面权限矩阵数据库查询层（读取全部角色权限矩阵、按角色读取权限及单格权限开关更新）
 */

const pool = require('../../config/db');

// 1. 查询全部角色与页面的完整权限矩阵
async function getAllRolePermissions() {
  const { rows } = await pool.query(
    'SELECT role_key, page_key, page_label, is_admin_page, can_access, sort_order, updated_at FROM role_page_permissions ORDER BY sort_order ASC, role_key ASC'
  );
  return rows;
}

// 2. 查询指定单个角色的页面访问权限列表
async function getPermissionsByRole(roleKey) {
  const { rows } = await pool.query(
    'SELECT page_key, page_label, is_admin_page, can_access FROM role_page_permissions WHERE role_key = $1 ORDER BY sort_order ASC',
    [roleKey]
  );
  return rows;
}

// 3. 更新某个角色对指定页面的访问开关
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
