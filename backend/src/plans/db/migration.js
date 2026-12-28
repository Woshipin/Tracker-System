/**
 * 文件说明：套餐与 AI 额度模块数据库迁移（plans，支持方案 B 无限自定义套餐与套餐级 Workspace 页面权益 allowed_pages）
 */

const pool = require('../../config/db');
const { DEFAULT_PAGES } = require('../../roles/db/migration');

const ALL_WORKSPACE_KEYS = DEFAULT_PAGES.filter((p) => !p.isAdmin).map((p) => p.key);

// 1. 系统内置基础套餐配置（Free / Premium / Luxury，默认解锁全部工作区页面，管理员可随时自由勾选调整）
const INITIAL_PLANS = [
  {
    slug: 'free',
    name: 'Free Plan',
    mappedRole: 'normal_user',
    tagline: 'Essential Personal Tracking With Monthly Starter AI Scans.',
    monthlyPrice: 0,
    annualPrice: 0,
    aiMonthlyLimit: 5,
    recommended: false,
    sortOrder: 1,
    allowedPages: ALL_WORKSPACE_KEYS,
    features: [
      'Expense Tracker & Income Records (Items Line)',
      '5 AI Receipt Scans & AI Assistant Analyses / Month',
      'Friend Splits (Equal Multi-Friend) & Group Trips',
      'Daily / Monthly / Yearly Budgets & Recurring Bills',
      'Live Dashboard, Notifications & LHDN Tax Reports',
    ],
  },
  {
    slug: 'premium',
    name: 'Premium Plan',
    mappedRole: 'premium_user',
    tagline: 'Built For Active Users, Freelancers & Small Teams Needing More AI Scans.',
    monthlyPrice: 29,
    annualPrice: 290,
    aiMonthlyLimit: 100,
    recommended: true,
    sortOrder: 2,
    allowedPages: ALL_WORKSPACE_KEYS,
    features: [
      'Everything In Free Plan, Plus:',
      '100 AI Receipt Scans & AI Assistant Analyses / Month',
      'Persistent AI Assistant Chat History & Function Calling',
      'Excel (.xlsx) & LHDN PDF Financial Reports Export',
      'Saved Payment Cards & Auto-Renew Subscription Protection',
    ],
  },
  {
    slug: 'luxury',
    name: 'Luxury Plan',
    mappedRole: 'luxury_user',
    tagline: 'Unrestricted AI Intelligence For Power Users & Executives.',
    monthlyPrice: 79,
    annualPrice: 790,
    aiMonthlyLimit: -1,
    recommended: false,
    sortOrder: 3,
    allowedPages: ALL_WORKSPACE_KEYS,
    features: [
      'Everything In Premium Plan, Plus:',
      'Unlimited AI Receipt Scans & AI Assistant Analyses',
      'Full Multi-Currency Live FX & LHDN Tax Relief Tags',
      'Group Trips Smart Debt Simplification & DuitNow QR',
      'Priority Auto-Renewal Protection & Full Friend Records',
    ],
  },
];

async function runPlansMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    await client.query(`
      CREATE TABLE IF NOT EXISTS plans (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug VARCHAR(60) UNIQUE NOT NULL,
        name VARCHAR(80) NOT NULL,
        mapped_role VARCHAR(30) NOT NULL DEFAULT 'custom',
        tagline TEXT NOT NULL DEFAULT '',
        monthly_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
        annual_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
        ai_monthly_limit INTEGER NOT NULL DEFAULT 5,
        recommended BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        features JSONB NOT NULL DEFAULT '[]'::jsonb,
        allowed_pages JSONB,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. 兼容已有数据库：补充 allowed_pages 与 allowed_functions 字段并将 mapped_role 默认值改为 custom（角色解耦）
    await client.query('ALTER TABLE plans ADD COLUMN IF NOT EXISTS allowed_pages JSONB;');
    await client.query('ALTER TABLE plans ADD COLUMN IF NOT EXISTS allowed_functions JSONB;');
    await client.query("ALTER TABLE plans ALTER COLUMN mapped_role SET DEFAULT 'custom';");

    await client.query('CREATE INDEX IF NOT EXISTS idx_plans_sort ON plans(sort_order ASC, monthly_price ASC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_plans_name_trgm ON plans USING gin (name gin_trgm_ops);');

    for (const p of INITIAL_PLANS) {
      await client.query(
        `INSERT INTO plans (slug, name, mapped_role, tagline, monthly_price, annual_price, ai_monthly_limit, recommended, features, allowed_pages, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (slug) DO UPDATE
         SET features = EXCLUDED.features,
             tagline = EXCLUDED.tagline,
             allowed_pages = COALESCE(plans.allowed_pages, EXCLUDED.allowed_pages)`,
        [
          p.slug,
          p.name,
          p.mappedRole,
          p.tagline,
          p.monthlyPrice,
          p.annualPrice,
          p.aiMonthlyLimit,
          p.recommended,
          JSON.stringify(p.features),
          JSON.stringify(p.allowedPages),
          p.sortOrder,
        ]
      );
    }

    // 3. 为任何历史未配置 allowed_pages 的旧套餐补全默认工作区页面
    await client.query(
      'UPDATE plans SET allowed_pages = $1::jsonb WHERE allowed_pages IS NULL',
      [JSON.stringify(ALL_WORKSPACE_KEYS)]
    );

    await client.query('COMMIT');
    console.log('Plans module migration succeeded (plans + allowed_pages).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runPlansMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runPlansMigration };
