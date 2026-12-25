/**
 * 文件说明：订阅、支付卡与交易收据模块数据库迁移（补充 1M+ 数据 GIN 模糊检索索引）
 */

const pool = require('../../config/db');

async function runSubscriptionsMigration() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');

    // 1. 已保存支付卡表（绝不保存完整卡号或 CVV）
    await client.query(`
      CREATE TABLE IF NOT EXISTS payment_cards (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        cardholder_name VARCHAR(150) NOT NULL,
        brand VARCHAR(40) NOT NULL DEFAULT 'Visa',
        card_last4 VARCHAR(4) NOT NULL,
        card_masked VARCHAR(30) NOT NULL,
        expiry_date VARCHAR(10) NOT NULL,
        is_default BOOLEAN NOT NULL DEFAULT TRUE,
        auto_renew_consent BOOLEAN NOT NULL DEFAULT TRUE,
        consent_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. 用户订阅记录表
    await client.query(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        plan_id UUID REFERENCES plans(id) ON DELETE SET NULL,
        payment_card_id UUID REFERENCES payment_cards(id) ON DELETE SET NULL,
        plan_name VARCHAR(80) NOT NULL,
        mapped_role VARCHAR(30) NOT NULL DEFAULT 'normal_user',
        billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
        amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
        status VARCHAR(30) NOT NULL DEFAULT 'Active',
        auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
        terms_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
        next_billing_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 3. 交易收据明细表
    await client.query(`
      CREATE TABLE IF NOT EXISTS subscription_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        plan_id UUID REFERENCES plans(id) ON DELETE SET NULL,
        receipt_no VARCHAR(60) UNIQUE NOT NULL,
        transaction_ref VARCHAR(80) UNIQUE NOT NULL,
        billing_type VARCHAR(30) NOT NULL DEFAULT 'Initial',
        plan_name VARCHAR(80) NOT NULL,
        billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
        subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
        tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
        grand_total NUMERIC(10, 2) NOT NULL DEFAULT 0,
        payment_method VARCHAR(80) NOT NULL DEFAULT 'Card',
        card_last4 VARCHAR(4) NOT NULL DEFAULT '',
        card_saved BOOLEAN NOT NULL DEFAULT FALSE,
        auto_renew_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        subscriber_name VARCHAR(150) NOT NULL DEFAULT '',
        subscriber_email VARCHAR(180) NOT NULL DEFAULT '',
        status VARCHAR(30) NOT NULL DEFAULT 'Paid',
        paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 4. 百万级分页与搜索索引
    await client.query('CREATE INDEX IF NOT EXISTS idx_payment_cards_user ON payment_cards(user_id, is_default DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, status);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_subscriptions_due ON subscriptions(status, auto_renew, expires_at);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_sub_tx_user ON subscription_transactions(user_id, paid_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_sub_tx_paid ON subscription_transactions(paid_at DESC);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_sub_tx_receipt_trgm ON subscription_transactions USING gin (receipt_no gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_sub_tx_subname_trgm ON subscription_transactions USING gin (subscriber_name gin_trgm_ops);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_sub_tx_plan_trgm ON subscription_transactions USING gin (plan_name gin_trgm_ops);');

    await client.query('COMMIT');
    console.log('Subscriptions module migration succeeded (payment_cards, subscriptions, subscription_transactions).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runSubscriptionsMigration().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runSubscriptionsMigration };
