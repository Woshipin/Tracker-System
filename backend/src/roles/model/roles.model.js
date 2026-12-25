/**
 * File: Roles Module Model Formatter
 */

const { ROLE_LABELS } = require('../../auth/model/auth.model');

function formatRoleMatrix(rows) {
  const pageMap = new Map();
  for (const r of rows) {
    if (!pageMap.has(r.page_key)) {
      pageMap.set(r.page_key, {
        pageKey: r.page_key,
        pageLabel: r.page_label,
        isAdminPage: r.is_admin_page,
        sortOrder: r.sort_order,
        permissions: {},
      });
    }
    pageMap.get(r.page_key).permissions[r.role_key] = r.can_access;
  }

  return {
    roles: [
      { key: 'superadmin', label: ROLE_LABELS.superadmin },
      { key: 'admin', label: ROLE_LABELS.admin },
      { key: 'luxury_user', label: ROLE_LABELS.luxury_user },
      { key: 'premium_user', label: ROLE_LABELS.premium_user },
      { key: 'normal_user', label: ROLE_LABELS.normal_user },
    ],
    pages: Array.from(pageMap.values()),
  };
}

module.exports = { formatRoleMatrix };
