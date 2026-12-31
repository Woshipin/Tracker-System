/**
 * 文件说明：系统 5 大默认角色账号幂等种子脚本（支持本地启动与生产 Deploy 自动运行；已存在邮箱则自动更新姓名、角色与密码，并同步套餐订阅与全局默认字典数据）
 */

require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { runRolesMigration } = require('../roles/db/migration');
const { runPlansMigration } = require('../plans/db/migration');
const { seedDefaultMasterDataForUser } = require('../master/db/migration');
const { invalidateEntitlementsCache } = require('../services/entitlements.service');

const DEFAULT_PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'Pin@776253';

const SEED_ACCOUNTS = [
  {
    fullName: 'superadmin',
    username: 'superadmin',
    email: 'superadmin@gmail.com',
    role: 'superadmin',
    planSlug: null,
  },
  {
    fullName: 'admin',
    username: 'admin',
    email: 'admin@gmail.com',
    role: 'admin',
    planSlug: null,
  },
  {
    fullName: 'user free',
    username: 'userfree',
    email: 'userfree@gmail.com',
    role: 'normal_user',
    planSlug: 'free',
  },
  {
    fullName: 'user premium',
    username: 'userpremium',
    email: 'userpremium@gmail.com',
    role: 'premium_user',
    planSlug: 'premium',
  },
  {
    fullName: 'user luxury',
    username: 'userluxury',
    email: 'userluxury@gmail.com',
    role: 'luxury_user',
    planSlug: 'luxury',
  },
];

async function ensureActiveSubscription(userId, planSlug) {
  if (!planSlug) return;
  const planRes = await pool.query(
    'SELECT id, name, mapped_role, monthly_price FROM plans WHERE LOWER(slug) = LOWER($1) LIMIT 1',
    [planSlug]
  );
  const plan = planRes.rows[0];
  if (!plan) return;

  const existingSub = await pool.query(
    `SELECT id, plan_id FROM subscriptions
     WHERE user_id = $1 AND LOWER(status) = 'active'
     ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );

  if (existingSub.rows[0]) {
    if (existingSub.rows[0].plan_id !== plan.id) {
      await pool.query(
        `UPDATE subscriptions
         SET plan_id = $1, plan_name = $2, mapped_role = $3, amount = $4, updated_at = NOW()
         WHERE id = $5`,
        [plan.id, plan.name, plan.mapped_role, Number(plan.monthly_price || 0), existingSub.rows[0].id]
      );
    }
    return;
  }

  await pool.query(
    `INSERT INTO subscriptions (
       user_id, plan_id, plan_name, mapped_role, billing_cycle, amount,
       status, auto_renew, terms_accepted_at, started_at, expires_at, next_billing_at
     )
     VALUES (
       $1, $2, $3, $4, 'monthly', $5,
       'active', TRUE, NOW(), NOW(), NOW() + INTERVAL '365 days', NOW() + INTERVAL '365 days'
     )`,
    [userId, plan.id, plan.name, plan.mapped_role, Number(plan.monthly_price || 0)]
  );
}

async function seedDefaultRoleAccounts({ syncRolesAndPlans = true } = {}) {
  if (syncRolesAndPlans) {
    await runRolesMigration();
    await runPlansMigration();
  }

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);
  const summary = [];

  for (const acc of SEED_ACCOUNTS) {
    const emailLower = acc.email.trim().toLowerCase();
    const existing = await pool.query(
      'SELECT id, username FROM users WHERE LOWER(email) = $1 LIMIT 1',
      [emailLower]
    );

    let userId;
    let action;

    if (existing.rows[0]) {
      userId = existing.rows[0].id;
      await pool.query(
        `UPDATE users
         SET full_name = $1,
             role = $2,
             password_hash = $3,
             status = 'active',
             updated_at = NOW()
         WHERE id = $4`,
        [acc.fullName, acc.role, passwordHash, userId]
      );
      action = 'updated';
    } else {
      // 确保 username 唯一，避免与已有用户冲突
      let candidateUsername = acc.username;
      const uCheck = await pool.query('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [candidateUsername]);
      if (uCheck.rowCount > 0) {
        candidateUsername = `${acc.username}_${Date.now().toString(36).slice(-4)}`;
      }
      const inserted = await pool.query(
        `INSERT INTO users (full_name, username, email, password_hash, role, currency, status)
         VALUES ($1, $2, $3, $4, $5, 'MYR', 'active')
         RETURNING id`,
        [acc.fullName, candidateUsername, emailLower, passwordHash, acc.role]
      );
      userId = inserted.rows[0].id;
      action = 'created';
    }

    await ensureActiveSubscription(userId, acc.planSlug);
    await seedDefaultMasterDataForUser(userId);
    summary.push({ email: emailLower, fullName: acc.fullName, role: acc.role, planSlug: acc.planSlug, action });
  }

  await invalidateEntitlementsCache();
  return summary;
}

if (require.main === module) {
  seedDefaultRoleAccounts({ syncRolesAndPlans: true })
    .then((summary) => {
      console.log('Seeded 5 default role accounts successfully:', summary);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Failed to seed default role accounts:', err);
      process.exit(1);
    });
}

module.exports = { seedDefaultRoleAccounts, SEED_ACCOUNTS };
