/**
 * 文件说明：角色与页面权限矩阵数据库迁移（已移除 Invoice Manager，新增 Friend Records，页面名称与侧边栏保持完全一致）
 */

const pool = require('../../config/db');

const ROLES = ['superadmin', 'admin', 'luxury_user', 'premium_user', 'normal_user'];

// 1. 默认页面权限列表（全部持久化在数据库 role_page_permissions 表中，可在 Role & Access Settings 自由调整，零硬编码）
//    - superadmin: 全页面无限制
//    - admin: 除 System Audit Logs (admin_audit) 外全页面开放
//    - luxury_user (Luxury Plan): 全部用户工作区与高级功能（含 Group Trips / AI / Reports / Splits）
//    - premium_user (Premium Plan): 核心记账 + AI 分析 + Friend Splits & Records + Tax & Reports
//    - normal_user (Free Plan): 核心个人记账（Dashboard / Expense / Income / Budgets / Notifications / Settings / Profile / Billing）
const DEFAULT_PAGES = [
  { key: 'dashboard', label: 'Dashboard', isAdmin: false, sort: 1, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'ai_analysis', label: 'AI Financial Analysis', isAdmin: false, sort: 2, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: false } },
  { key: 'expenses', label: 'Expense Tracker', isAdmin: false, sort: 3, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'income', label: 'Income Records', isAdmin: false, sort: 4, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'budgets', label: 'Budgets & Alerts', isAdmin: false, sort: 5, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'splits', label: 'Friend Splits & Tags', isAdmin: false, sort: 6, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: false } },
  { key: 'groups', label: 'Group Trips', isAdmin: false, sort: 7, access: { superadmin: true, admin: true, luxury_user: true, premium_user: false, normal_user: false } },
  { key: 'friends', label: 'Friend Records', isAdmin: false, sort: 8, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: false } },
  { key: 'reports', label: 'Tax & Reports', isAdmin: false, sort: 9, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: false } },
  { key: 'notifications', label: 'Notifications', isAdmin: false, sort: 10, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'billing', label: 'My Subscription Plans', isAdmin: false, sort: 11, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'payment_cards', label: 'My Payment Cards', isAdmin: false, sort: 12, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'transactions', label: 'Transactions', isAdmin: false, sort: 13, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'categories', label: 'Category', isAdmin: false, sort: 14, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'payment_methods', label: 'Payment Method', isAdmin: false, sort: 15, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'currencies', label: 'Currency (Live FX)', isAdmin: false, sort: 16, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'exchange_rates', label: 'Live Exchange Rates', isAdmin: false, sort: 17, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'lhdn_tags', label: 'Malaysia LHDN Tax Relief Tag', isAdmin: false, sort: 18, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  { key: 'profile', label: 'Profile & Security', isAdmin: false, sort: 19, access: { superadmin: true, admin: true, luxury_user: true, premium_user: true, normal_user: true } },
  // 管理员后台页面
  { key: 'admin_overview', label: 'SaaS Overview', isAdmin: true, sort: 20, access: { superadmin: true, admin: true, luxury_user: false, premium_user: false, normal_user: false } },
  { key: 'admin_users', label: 'User Management', isAdmin: true, sort: 21, access: { superadmin: true, admin: true, luxury_user: false, premium_user: false, normal_user: false } },
  { key: 'admin_plans', label: 'Plan & AI Quotas', isAdmin: true, sort: 22, access: { superadmin: true, admin: true, luxury_user: false, premium_user: false, normal_user: false } },
  { key: 'admin_subscriptions', label: 'All Subscriptions', isAdmin: true, sort: 23, access: { superadmin: true, admin: true, luxury_user: false, premium_user: false, normal_user: false } },
  { key: 'admin_transactions', label: 'All Transactions', isAdmin: true, sort: 24, access: { superadmin: true, admin: true, luxury_user: false, premium_user: false, normal_user: false } },
  { key: 'admin_roles', label: 'Role & Access Settings', isAdmin: true, sort: 25, access: { superadmin: true, admin: true, luxury_user: false, premium_user: false, normal_user: false } },
  { key: 'admin_audit', label: 'System Audit Logs', isAdmin: true, sort: 26, access: { superadmin: true, admin: false, luxury_user: false, premium_user: false, normal_user: false } },
];

async function runRolesMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    // 2. 创建角色页面权限表
    await client.query(`
      CREATE TABLE IF NOT EXISTS role_page_permissions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        role_key VARCHAR(30) NOT NULL,
        page_key VARCHAR(60) NOT NULL,
        page_label VARCHAR(120) NOT NULL,
        is_admin_page BOOLEAN NOT NULL DEFAULT FALSE,
        can_access BOOLEAN NOT NULL DEFAULT FALSE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (role_key, page_key)
      );
    `);
    await client.query('CREATE INDEX IF NOT EXISTS idx_role_page_role ON role_page_permissions(role_key, sort_order);');

    // 3. 清理已移除的 Invoice Manager、Total Tax、Recurring Bills 与旧版冗余 admin_billing 权限项
    await client.query("DELETE FROM role_page_permissions WHERE page_key IN ('invoices', 'admin_billing', 'total_taxes', 'recurring')");

    // 4. 写入或同步最新页面名称与顺序
    for (const p of DEFAULT_PAGES) {
      for (const roleKey of ROLES) {
        await client.query(
          `INSERT INTO role_page_permissions (role_key, page_key, page_label, is_admin_page, can_access, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (role_key, page_key) DO UPDATE
           SET page_label = EXCLUDED.page_label,
               is_admin_page = EXCLUDED.is_admin_page,
               sort_order = EXCLUDED.sort_order`,
          [roleKey, p.key, p.label, p.isAdmin, Boolean(p.access[roleKey]), p.sort]
        );
      }
    }

    // 5. 确保 SuperAdmin 全权无限制，Admin 拥有除 System Audit Logs 外全部权限
    await client.query("UPDATE role_page_permissions SET can_access = TRUE WHERE role_key = 'superadmin'");
    await client.query("UPDATE role_page_permissions SET can_access = TRUE WHERE role_key = 'admin' AND page_key = 'admin_roles'");
    await client.query("UPDATE role_page_permissions SET can_access = FALSE WHERE page_key = 'admin_audit' AND role_key <> 'superadmin'");

    await client.query('COMMIT');
    console.log('Roles module migration succeeded (role_page_permissions).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runRolesMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runRolesMigration, ROLES, DEFAULT_PAGES };
