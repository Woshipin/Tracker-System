/**
 * 文件说明：套餐与 AI 额度模块数据库迁移（plans）
 */

const pool = require('../../config/db');

// 1. 系统内置基础套餐配置（Free / Premium / Luxury）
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
    features: [
      'Full Expense & Income CRUD Ledger With Items Line',
      '5 Free AI Receipt Scans & Analyses Per Month',
      'Line-Item & Full Expense Friend Split Tagging',
      'Instant Friend Payment & Overdue Notifications',
      'Interactive Live Database Dashboard & Charts',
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
    features: [
      'Everything In Free Plan, Plus:',
      '100 AI Receipt & Income Slip Scans Per Month',
      'Persistent AI Financial Analysis Chatbot History',
      'Official Downloadable Subscription Receipts',
      'Optional Card Vault For Seamless Auto-Subscription',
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
    features: [
      'Everything In Premium Plan, Plus:',
      'Unlimited AI Receipt & Income Slip Scans',
      'Unlimited Deep AI Financial Health & Chat Sessions',
      'Priority Auto-Renewal Billing Protection',
      'Multi-Currency Tracking & Full Friend Records',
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
        mapped_role VARCHAR(30) NOT NULL,
        tagline TEXT NOT NULL DEFAULT '',
        monthly_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
        annual_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
        ai_monthly_limit INTEGER NOT NULL DEFAULT 5,
        recommended BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        features JSONB NOT NULL DEFAULT '[]'::jsonb,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query('CREATE INDEX IF NOT EXISTS idx_plans_sort ON plans(sort_order ASC, monthly_price ASC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_plans_name_trgm ON plans USING gin (name gin_trgm_ops);');

    for (const p of INITIAL_PLANS) {
      await client.query(
        `INSERT INTO plans (slug, name, mapped_role, tagline, monthly_price, annual_price, ai_monthly_limit, recommended, features, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (slug) DO UPDATE
         SET features = EXCLUDED.features, tagline = EXCLUDED.tagline`,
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
          p.sortOrder,
        ]
      );
    }

    await client.query('COMMIT');
    console.log('Plans module migration succeeded (plans).');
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
