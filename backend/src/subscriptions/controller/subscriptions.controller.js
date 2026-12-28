/**
 * 文件说明：订阅、支付卡与交易收据控制器（完整服务端分页筛选与审计日志追踪）
 */

const pool = require('../../config/db');
const subDb = require('../db/subscriptions.db');
const { findPlanById } = require('../../plans/db/plans.db');
const {
  detectCardBrand,
  generateReceiptNo,
  generateTransactionRef,
  toCardDto,
  toSubscriptionDto,
  toTransactionDto,
} = require('../model/subscriptions.model');
const { createNotification } = require('../../notifications/db/notifications.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const chatDb = require('../../chat/db/chat.db');
const { cacheDelPrefix } = require('../../config/cache');
const { invalidateAuthCache } = require('../../middleware/protect');
const { isValidUuid, sendSafeError } = require('../../middleware/security');

function isValidCardFormat(digits) {
  return /^\d{13,19}$/.test(digits);
}

function isExpiryNotExpired(expiry) {
  const m = String(expiry || '').trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
  if (!m) return false;
  const expMonth = Number(m[1]);
  const expYear = 2000 + Number(m[2]);
  const now = new Date();
  const curYear = now.getFullYear();
  const notExpired = expYear > curYear || (expYear === curYear && expMonth >= now.getMonth() + 1);
  const withinMaxWindow = expYear <= curYear + 10;
  return notExpired && withinMaxWindow;
}

// 1. 获取当前用户的订阅、支付卡及分页交易收据
async function getMyBilling(req, res) {
  try {
    const [subscription, subscriptions, cards, txResult] = await Promise.all([
      subDb.getUserActiveSubscription(req.user.id),
      subDb.getUserSubscriptions(req.user.id),
      subDb.getUserCards(req.user.id, {
        search: String(req.query.cardSearch || req.query.search || '').trim(),
        brand: String(req.query.brand || '').trim(),
      }),
      subDb.getUserTransactions(req.user.id, {
        search: String(req.query.search || '').trim(),
        status: String(req.query.status || '').trim(),
        month: String(req.query.month || '').trim(),
        startDate: String(req.query.startDate || '').trim(),
        endDate: String(req.query.endDate || '').trim(),
        page: req.query.page,
        limit: req.query.limit || 25,
      }),
    ]);

    return res.json({
      subscription: toSubscriptionDto(subscription),
      subscriptions: subscriptions.map(toSubscriptionDto),
      cards: cards.map(toCardDto),
      transactions: txResult.rows.map(toTransactionDto),
      pagination: txResult.pagination,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 2. 订阅支付结账（支持保存卡自动续费、生成官方收据与审计日志）
async function checkoutSubscription(req, res) {
  const client = await pool.connect();
  try {
    const {
      planId,
      billingCycle = 'monthly',
      savedCardId = null,
      cardholderName = '',
      cardNumber = '',
      expiryDate = '',
      cvv = '',
      saveCard = false,
      termsAccepted = false,
    } = req.body || {};

    if (!planId) {
      return res.status(400).json({ error: 'Please Select A Subscription Plan.' });
    }
    const plan = await findPlanById(planId);
    if (!plan || !plan.is_active) {
      return res.status(404).json({ error: 'Selected Plan Is Not Available.' });
    }

    const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
    const baseAmount = cycle === 'annual' ? Number(plan.annual_price) : Number(plan.monthly_price);
    const isPaidPlan = baseAmount > 0;

    if (isPaidPlan && !termsAccepted) {
      return res.status(400).json({
        error: 'You Must Agree To The Payment Conditions And Auto-Subscription Terms Before Paying.',
      });
    }

    let cardBrand = 'Free Tier';
    let cardLast4 = '';
    let paymentCardId = null;
    let shouldAutoRenew = false;

    if (isPaidPlan) {
      if (savedCardId) {
        const existingCard = await subDb.findCardById(savedCardId, req.user.id);
        if (!existingCard) {
          return res.status(404).json({ error: 'Selected Saved Payment Card Was Not Found.' });
        }
        paymentCardId = existingCard.id;
        cardBrand = existingCard.brand;
        cardLast4 = existingCard.card_last4;
        shouldAutoRenew = true;
      } else {
        const digits = String(cardNumber || '').replace(/\D/g, '');
        if (
          !cardholderName.trim() ||
          !isValidCardFormat(digits) ||
          !isExpiryNotExpired(expiryDate) ||
          !/^\d{3,4}$/.test(String(cvv || '').trim())
        ) {
          return res.status(400).json({
            error: 'Please Enter Valid Cardholder Name, Card Number (13-19 Digits), Valid Expiry (MM/YY Within 10 Years), And 3-4 Digit CVV.',
          });
        }
        cardBrand = detectCardBrand(digits);
        cardLast4 = digits.slice(-4);
      }
    }

    await client.query('BEGIN');

    if (isPaidPlan && !savedCardId && Boolean(saveCard)) {
      await client.query('UPDATE payment_cards SET is_default = FALSE WHERE user_id = $1', [req.user.id]);
      const cardMasked = `•••• •••• •••• ${cardLast4}`;
      const cardRes = await client.query(
        `INSERT INTO payment_cards (user_id, cardholder_name, brand, card_last4, card_masked, expiry_date, is_default, auto_renew_consent, consent_accepted_at)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE, NOW())
         RETURNING *`,
        [req.user.id, cardholderName.trim(), cardBrand, cardLast4, cardMasked, expiryDate.trim()]
      );
      paymentCardId = cardRes.rows[0].id;
      shouldAutoRenew = true;
    }

    await client.query(
      "UPDATE subscriptions SET status = 'Superseded', auto_renew = FALSE, updated_at = NOW() WHERE user_id = $1 AND LOWER(status) = 'active'",
      [req.user.id]
    );

    const days = cycle === 'annual' ? 365 : 30;
    const expiresAt = new Date(Date.now() + days * 86400000);
    const nextBillingAt = shouldAutoRenew ? expiresAt : null;

    const subRes = await client.query(
      `INSERT INTO subscriptions (
         user_id, plan_id, payment_card_id, plan_name, mapped_role, billing_cycle,
         amount, status, auto_renew, terms_accepted_at, started_at, expires_at, next_billing_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Active', $8, NOW(), NOW(), $9, $10)
       RETURNING *`,
      [
        req.user.id,
        plan.id,
        paymentCardId,
        plan.name,
        plan.mapped_role,
        cycle,
        baseAmount,
        shouldAutoRenew,
        expiresAt,
        nextBillingAt,
      ]
    );
    const newSub = subRes.rows[0];

    // 方案 B：仅当套餐映射了传统默认角色层级时同步更新 role；无限自定义套餐（mapped_role='custom'）保持账号原角色，权限与配额直接由 subscriptions.plan_id 决定
    if (
      req.user.role !== 'superadmin' &&
      req.user.role !== 'admin' &&
      ['normal_user', 'premium_user', 'luxury_user'].includes(plan.mapped_role)
    ) {
      await client.query('UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2', [plan.mapped_role, req.user.id]);
    }

    const subtotal = Number(baseAmount.toFixed(2));
    const taxAmount = 0;
    const grandTotal = Number((subtotal + taxAmount).toFixed(2));
    const receiptNo = generateReceiptNo();
    const transactionRef = generateTransactionRef();
    const paymentMethod = isPaidPlan ? `${cardBrand} •••• ${cardLast4}` : 'Free Plan Activation';

    const txRes = await client.query(
      `INSERT INTO subscription_transactions (
         subscription_id, user_id, plan_id, receipt_no, transaction_ref, billing_type,
         plan_name, billing_cycle, subtotal, tax_amount, grand_total, payment_method,
         card_last4, card_saved, auto_renew_enabled, subscriber_name, subscriber_email, status, paid_at
       )
       VALUES ($1,$2,$3,$4,$5,'Initial',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Paid',NOW())
       RETURNING *`,
      [
        newSub.id,
        req.user.id,
        plan.id,
        receiptNo,
        transactionRef,
        plan.name,
        cycle,
        subtotal,
        taxAmount,
        grandTotal,
        paymentMethod,
        cardLast4,
        Boolean(saveCard || savedCardId),
        shouldAutoRenew,
        req.user.fullName,
        req.user.email,
      ]
    );
    const newTx = txRes.rows[0];

    await client.query('COMMIT');
    await invalidateAuthCache(req.user.id);
    await cacheDelPrefix('counts:');

    await createNotification({
      userId: req.user.id,
      type: 'subscription',
      title: `${plan.name} Activated`,
      message: `Receipt ${receiptNo} Issued For ${plan.name} (RM ${grandTotal.toFixed(2)}). ${
        shouldAutoRenew ? 'Auto-Subscription Is Enabled On Your Saved Card.' : 'One-Time Billing Selected.'
      }`,
      relatedId: newTx.id,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Subscriptions',
      action: 'Subscribed',
      target: `${plan.name} (${receiptNo})`,
      details: `Purchased ${plan.name} (${cycle}) for RM ${grandTotal.toFixed(2)}, autoRenew=${shouldAutoRenew}.`,
    });

    return res.status(201).json({
      message: `${plan.name} Activated Successfully. Official Receipt ${receiptNo} Generated.`,
      subscription: toSubscriptionDto(newSub),
      receipt: toTransactionDto(newTx),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return sendSafeError(res, err, 'Failed To Process Subscription Checkout.');
  } finally {
    client.release();
  }
}

// 3. 切换自动续费开关
async function toggleAutoRenew(req, res) {
  try {
    const { id } = req.params;
    const { autoRenew } = req.body || {};
    const { rows } = await pool.query('SELECT * FROM subscriptions WHERE id = $1 AND user_id = $2 LIMIT 1', [id, req.user.id]);
    const sub = rows[0];
    if (!sub) {
      return res.status(404).json({ error: 'Subscription Not Found.' });
    }
    if (Boolean(autoRenew) && !sub.payment_card_id) {
      return res.status(400).json({ error: 'A Saved Payment Card Is Required To Enable Auto-Subscription.' });
    }
    const nextBilling = Boolean(autoRenew) ? sub.expires_at : null;
    const upd = await pool.query(
      'UPDATE subscriptions SET auto_renew = $1, next_billing_at = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
      [Boolean(autoRenew), nextBilling, id]
    );

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Subscriptions',
      action: 'Auto-Renew',
      target: `Subscription ${sub.plan_name}`,
      details: `Changed auto-renew status to ${Boolean(autoRenew) ? 'Enabled' : 'Disabled'}.`,
    });

    return res.json({
      message: Boolean(autoRenew) ? 'Auto-Subscription Enabled Successfully.' : 'Auto-Subscription Disabled Successfully.',
      subscription: toSubscriptionDto(upd.rows[0]),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4a. 查询当前用户的全部支付卡列表
async function listMyCards(req, res) {
  try {
    const cards = await subDb.getUserCards(req.user.id, {
      search: String(req.query.search || req.query.cardSearch || '').trim(),
      brand: String(req.query.brand || '').trim(),
      autoRenew: String(req.query.autoRenew || req.query.auto_renew || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || req.query.start_date || '').trim(),
      endDate: String(req.query.endDate || req.query.end_date || '').trim(),
    });
    return res.json({ cards: cards.map(toCardDto) });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4b. 查看单张支付卡详情（View）
async function getMyCardById(req, res) {
  try {
    const card = await subDb.findCardById(req.params.id, req.user.id);
    if (!card) {
      return res.status(404).json({ error: 'Payment Card Not Found.' });
    }
    return res.json({ card: toCardDto(card) });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4c. 新增支付卡（Add）
async function addSavedCard(req, res) {
  try {
    const {
      cardholderName = '',
      cardNumber = '',
      expiryDate = '',
      cvv = '',
      isDefault = false,
      autoRenewConsent = true,
    } = req.body || {};

    const cleanName = String(cardholderName).trim();
    const digits = String(cardNumber).replace(/\D/g, '');
    const cleanExpiry = String(expiryDate).trim();
    const cleanCvv = String(cvv).replace(/\D/g, '');

    if (!cleanName) {
      return res.status(400).json({ error: 'Cardholder Name Is Required.' });
    }
    if (!isValidCardFormat(digits)) {
      return res.status(400).json({ error: 'Card Number Must Be 13 To 19 Digits.' });
    }
    if (!isExpiryNotExpired(cleanExpiry)) {
      return res.status(400).json({ error: 'Expiry Date Must Follow MM/YY Format, Not Expired, And Within 10 Years.' });
    }
    if (cleanCvv.length < 3 || cleanCvv.length > 4) {
      return res.status(400).json({ error: 'CVV Must Be 3 Or 4 Digits.' });
    }

    const brand = detectCardBrand(digits);
    const cardLast4 = digits.slice(-4);
    const cardMasked = `•••• •••• •••• ${cardLast4}`;

    const created = await subDb.createCard(req.user.id, {
      cardholderName: cleanName,
      brand,
      cardLast4,
      cardMasked,
      expiryDate: cleanExpiry,
      isDefault: Boolean(isDefault),
      autoRenewConsent: Boolean(autoRenewConsent),
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Payment Cards',
      action: 'Created',
      target: `${brand} •••• ${cardLast4}`,
      details: `Added saved payment card for ${cleanName} (exp ${cleanExpiry}, default=${created.is_default}).`,
    });

    return res.status(201).json({
      message: `${brand} Card Ending In ${cardLast4} Added Successfully.`,
      card: toCardDto(created),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4d. 编辑支付卡（Edit）
async function editSavedCard(req, res) {
  try {
    const existing = await subDb.findCardById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Payment Card Not Found.' });
    }

    const {
      cardholderName,
      cardNumber,
      expiryDate,
      isDefault,
      autoRenewConsent,
    } = req.body || {};

    const cleanName = cardholderName !== undefined ? String(cardholderName).trim() : existing.cardholder_name;
    if (!cleanName) {
      return res.status(400).json({ error: 'Cardholder Name Is Required.' });
    }

    const cleanExpiry = expiryDate !== undefined ? String(expiryDate).trim() : existing.expiry_date;
    if (!isExpiryNotExpired(cleanExpiry)) {
      return res.status(400).json({ error: 'Expiry Date Must Follow MM/YY Format, Not Expired, And Within 10 Years.' });
    }

    let brand = existing.brand;
    let cardLast4 = existing.card_last4;
    let cardMasked = existing.card_masked;

    if (cardNumber && String(cardNumber).trim()) {
      const digits = String(cardNumber).replace(/\D/g, '');
      if (!isValidCardFormat(digits)) {
        return res.status(400).json({ error: 'Replacement Card Number Must Be 13 To 19 Digits.' });
      }
      brand = detectCardBrand(digits);
      cardLast4 = digits.slice(-4);
      cardMasked = `•••• •••• •••• ${cardLast4}`;
    }

    const updated = await subDb.updateCard(req.params.id, req.user.id, {
      cardholderName: cleanName,
      brand,
      cardLast4,
      cardMasked,
      expiryDate: cleanExpiry,
      isDefault,
      autoRenewConsent,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Payment Cards',
      action: 'Updated',
      target: `${updated.brand} •••• ${updated.card_last4}`,
      details: `Updated payment card details (holder=${updated.cardholder_name}, exp=${updated.expiry_date}, default=${updated.is_default}).`,
    });

    return res.json({
      message: 'Payment Card Updated Successfully.',
      card: toCardDto(updated),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4e. 删除已保存的支付卡（Delete）
async function removeSavedCard(req, res) {
  try {
    const existing = await subDb.findCardById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Payment Card Not Found.' });
    }
    await subDb.deleteCard(req.params.id, req.user.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Payment Cards',
      action: 'Deleted',
      target: `${existing.brand} •••• ${existing.card_last4}`,
      details: 'Removed saved payment card and paused linked auto-renewal.',
    });

    return res.json({ message: 'Saved Payment Card Removed And Linked Auto-Renewal Paused.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 5. 管理员 SaaS 概览与分页订阅/交易查询（补齐连续 6 个月趋势曲线，杜绝孤立单点）
async function buildAdminOverviewPayload(filterArgs = {}) {
  const rawMonth = String(filterArgs.month || '').trim();
  const cleanMonth = rawMonth.includes('-') ? rawMonth.split('-')[1] : rawMonth;
  const monthYearPrefix = rawMonth.includes('-') ? rawMonth.split('-')[0] : '';

  const [overview, subResult, txResult, cards, planMixRes, roleMixRes, revTrendRes, userTrendRes] =
    await Promise.all([
      subDb.getAdminSaasOverview({
        year: filterArgs.year,
        month: rawMonth,
        startDate: filterArgs.startDate,
        endDate: filterArgs.endDate,
      }),
      subDb.getAdminSubscriptionRecords(filterArgs),
      subDb.getAdminTransactions(filterArgs),
      subDb.getAdminPaymentCards(filterArgs.search),
      pool.query(
        `SELECT p.id,
                p.name,
                p.slug,
                p.mapped_role,
                p.is_active,
                p.monthly_price,
                p.sort_order,
                (
                  SELECT COUNT(DISTINCT u.id)::int
                  FROM users u
                  LEFT JOIN LATERAL (
                    SELECT s.plan_id
                    FROM subscriptions s
                    WHERE s.user_id = u.id AND LOWER(s.status) = 'active'
                    ORDER BY s.created_at DESC
                    LIMIT 1
                  ) active_sub ON TRUE
                  WHERE active_sub.plan_id = p.id
                     OR (
                       active_sub.plan_id IS NULL
                       AND p.mapped_role IN ('normal_user', 'premium_user', 'luxury_user')
                       AND u.role = p.mapped_role
                     )
                ) AS count,
                COALESCE((
                  SELECT SUM(t.grand_total)::numeric
                  FROM subscription_transactions t
                  WHERE t.plan_id = p.id AND LOWER(t.status) = 'paid'
                ), 0) AS total
         FROM plans p
         ORDER BY p.sort_order ASC, p.monthly_price ASC, p.created_at ASC`
      ),
      pool.query(
        `SELECT role AS name, COUNT(*)::int AS count FROM users GROUP BY role ORDER BY count DESC`
      ),
      pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('month', paid_at), 'YYYY-MM') AS ym,
                COALESCE(SUM(grand_total), 0)::numeric AS revenue,
                COUNT(*)::int AS tx_count
         FROM subscription_transactions
         WHERE LOWER(status) = 'paid'
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
      pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM') AS ym,
                COUNT(*)::int AS new_users
         FROM users
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
    ]);

  // 补齐最近连续 6 个月时间轴（让老板看到的趋势面积图与柱状图饱满平滑）
  const revByYm = new Map(revTrendRes.rows.map((r) => [r.ym, { revenue: Number(r.revenue), txCount: Number(r.tx_count) }]));
  const usersByYm = new Map(userTrendRes.rows.map((r) => [r.ym, Number(r.new_users)]));
  const now = new Date();
  const baseYear = filterArgs.year ? Number(filterArgs.year) : monthYearPrefix ? Number(monthYearPrefix) : now.getFullYear();
  const baseMonthIdx = cleanMonth ? Number(cleanMonth) - 1 : now.getMonth();

  const sixMonthTrend = [];
  for (let i = 5; i >= 0; i -= 1) {
    const dt = new Date(baseYear, baseMonthIdx - i, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const label = dt.toLocaleString('en-US', { month: 'short' });
    const revInfo = revByYm.get(ym) || { revenue: 0, txCount: 0 };
    sixMonthTrend.push({
      ym,
      label,
      revenue: revInfo.revenue,
      txCount: revInfo.txCount,
      newUsers: usersByYm.get(ym) || 0,
    });
  }

  return {
    overview: {
      ...overview,
      totalPlansCount: planMixRes.rows.length,
      activePlansCount: planMixRes.rows.filter((r) => r.is_active).length,
    },
    subscriptions: subResult.rows.map(toSubscriptionDto),
    subscriptionsPagination: subResult.pagination,
    transactions: txResult.rows.map(toTransactionDto),
    transactionsPagination: txResult.pagination,
    cards: cards.map(toCardDto),
    charts: {
      planDistribution: planMixRes.rows.map((r) => ({
        id: r.id,
        name: r.name,
        mappedRole: r.mapped_role,
        isActive: Boolean(r.is_active),
        count: Number(r.count),
        total: Number(r.total),
      })),
      roleDistribution: roleMixRes.rows.map((r) => ({
        name: r.name.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        count: Number(r.count),
      })),
      revenueTrend: sixMonthTrend,
    },
  };
}

async function getAdminOverview(req, res) {
  try {
    const filterArgs = {
      search: String(req.query.search || '').trim(),
      status: String(req.query.status || '').trim(),
      year: String(req.query.year || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || '').trim(),
      endDate: String(req.query.endDate || '').trim(),
      page: req.query.page || 1,
      limit: req.query.limit || 25,
    };
    const payload = await buildAdminOverviewPayload(filterArgs);
    return res.json(payload);
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 5b. 老板专属 SaaS Executive AI 商业经营分析（100% 读取实时 PostgreSQL 全平台经营数据）
async function runSaasExecutiveAiAnalysis(req, res) {
  try {
    const data = await buildAdminOverviewPayload({});
    const o = data.overview;
    const plans = data.charts.planDistribution || [];
    const roles = data.charts.roleDistribution || [];
    const topPlan = plans[0] ? `${plans[0].name} (${plans[0].count} active)` : 'None yet';

    const score = Math.max(
      35,
      Math.min(98, Math.round(52 + Math.min(30, o.paidConversionRate * 0.6) + (o.totalRevenue > 0 ? 12 : 0)))
    );
    const headline =
      o.totalRevenue > 0
        ? `Strong SaaS Monetization · RM ${o.totalRevenue.toFixed(2)} Earned`
        : 'Early SaaS Growth Stage · Focus On Paid Conversions';

    const planSummaryText =
      plans.length > 0
        ? plans.map((p) => `• **${p.name}**: ${p.count} active subscriber(s) (RM ${Number(p.total).toFixed(2)})`).join('\n')
        : '• No active paid plans recorded yet.';

    const roleSummaryText = roles.map((r) => `${r.name}: ${r.count}`).join(' · ');

    const formatted = [
      `**[SaaS Executive Health Score: ${score}/100 · ${headline}]**`,
      `Platform Snapshot (Live PostgreSQL):\n• **Total Users**: ${o.totalUsers} registered (${o.activeUsers} active)\n• **Paid Subscribers**: ${o.activePaidSubscribers} (**${o.paidConversionRate}%** conversion rate)\n• **Total Subscription Revenue Earned**: **RM ${o.totalRevenue.toFixed(2)}** (${o.paidTransactionsCount} paid receipts)\n• **Estimated MRR / ARR**: RM ${o.mrr.toFixed(2)}/mo · RM ${o.arr.toFixed(2)}/yr (ARPU: RM ${o.arpu.toFixed(2)})\n• **Auto-Renew Saved Cards**: ${o.savedAutoRenewCards} · **Total Platform AI Calls**: ${o.totalAiCalls}`,
      `**Plan Breakdown:**\n${planSummaryText}\n**Role Mix:** ${roleSummaryText}`,
      `**Boss Growth Recommendations:**\n1. Top performing tier is **${topPlan}** — promote annual billing to lift cashflow and lock in retention.\n2. Target Free/Normal users with an upgrade prompt when they reach 80% of their 5 monthly AI credits.\n3. Keep auto-renewal adoption high (${o.savedAutoRenewCards} saved card(s)) by highlighting zero-interruption AI receipt OCR.`,
    ].join('\n\n');

    let sessionId = req.body?.session_id || req.body?.sessionId || null;
    if (sessionId && isValidUuid(sessionId)) {
      const owned = await chatDb.findSessionById(sessionId, req.user.id);
      if (!owned) sessionId = null;
    } else {
      sessionId = null;
    }
    if (!sessionId) {
      const created = await chatDb.createSession(req.user.id, 'SaaS Executive Business Review');
      sessionId = created.id;
    }

    const userMsg = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'user',
      content: 'Run Full SaaS Executive Business Analysis',
      updateTitleIfDefault: 'SaaS Executive Business Review',
    });
    const assistantMsg = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'assistant',
      content: formatted,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'SaaS Overview',
      action: 'Executive AI Analysis',
      target: `Health Score ${score}/100`,
      details: `Generated boss-level SaaS executive analysis (Users=${o.totalUsers}, Paid=${o.activePaidSubscribers}, Revenue=RM ${o.totalRevenue.toFixed(2)}).`,
    });

    return res.json({
      message: 'SaaS Executive AI Analysis Completed Successfully.',
      analysis: { healthScore: score, headline, summary: formatted },
      sessionId,
      messages: [userMsg, assistantMsg],
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 5c. 老板专属 SaaS Executive AI 问答（支持 EN / 中文 / BM 实时回答全平台营收、用户、套餐与 AI 用量）
async function chatSaasExecutiveAi(req, res) {
  try {
    const cleanMsg = String(req.body?.message || '').trim();
    if (!cleanMsg) {
      return res.status(400).json({ error: 'Please Enter A Business Question For SaaS AI Advisor.' });
    }

    const data = await buildAdminOverviewPayload({});
    const o = data.overview;
    const plans = data.charts.planDistribution || [];
    const roles = data.charts.roleDistribution || [];
    const isZh = /[\u4e00-\u9fff]/.test(cleanMsg);
    const isMs = /\b(berapa|hasil|pelanggan|pengguna|pelan|pendapatan|untung|langganan)\b/i.test(cleanMsg);

    const planLines =
      plans.length > 0
        ? plans.map((p) => `• **${p.name}**: ${p.count} (${isZh ? '订阅人数' : isMs ? 'pelanggan' : 'subscribers'}, RM ${Number(p.total).toFixed(2)})`).join('\n')
        : isZh
        ? '• 暂无有效付费套餐订阅'
        : isMs
        ? '• Tiada langganan berbayar aktif buat masa ini'
        : '• No active paid subscriptions yet';

    const roleLines = roles.map((r) => `${r.name}: ${r.count}`).join(' · ');

    let reply = '';
    if (isZh) {
      reply = [
        `老板你好！我刚核对了 PostgreSQL 全平台实时经营数据 📊`,
        `• **总注册用户**：**${o.totalUsers} 位**（活跃 ${o.activeUsers} 位｜角色分布：${roleLines}）`,
        `• **付费订阅人数**：**${o.activePaidSubscribers} 位**（付费转化率 **${o.paidConversionRate}%**）`,
        `• **平台总营收（Total Earned）**：**RM ${o.totalRevenue.toFixed(2)}**（共 ${o.paidTransactionsCount} 笔已付交易）`,
        `• **预估 MRR / ARR**：**RM ${o.mrr.toFixed(2)}/月** · **RM ${o.arr.toFixed(2)}/年**（客单价 ARPU：RM ${o.arpu.toFixed(2)}）`,
        `• **自动续费绑卡**：${o.savedAutoRenewCards} 张 · **全平台 AI 调用**：${o.totalAiCalls} 次`,
        `**各套餐订阅分布：**\n${planLines}`,
        `💡 建议：继续引导 Free/Normal 用户在体验 AI 收据扫描后升级至 Premium 或 Luxury 年付套餐，可快速放大 MRR！`,
      ].join('\n\n');
    } else if (isMs) {
      reply = [
        `Hai Bos! Saya baru menyemak data langsung PostgreSQL seluruh platform 📊`,
        `• **Jumlah Pengguna**: **${o.totalUsers}** (${o.activeUsers} aktif | Peranan: ${roleLines})`,
        `• **Pelanggan Berbayar**: **${o.activePaidSubscribers}** (Kadar Penukaran **${o.paidConversionRate}%**)`,
        `• **Jumlah Hasil Diperoleh**: **RM ${o.totalRevenue.toFixed(2)}** (${o.paidTransactionsCount} transaksi dibayar)`,
        `• **Anggaran MRR / ARR**: **RM ${o.mrr.toFixed(2)}/bln** · **RM ${o.arr.toFixed(2)}/thn** (ARPU: RM ${o.arpu.toFixed(2)})`,
        `• **Kad Auto-Renew Disimpan**: ${o.savedAutoRenewCards} · **Panggilan AI Platform**: ${o.totalAiCalls}`,
        `**Agihan Pelan Langganan:**\n${planLines}`,
      ].join('\n\n');
    } else {
      reply = [
        `Hi Boss! Here is the live platform-wide PostgreSQL business snapshot 📊`,
        `• **Total Users**: **${o.totalUsers}** (${o.activeUsers} active | Roles: ${roleLines})`,
        `• **Paid Subscribers**: **${o.activePaidSubscribers}** (**${o.paidConversionRate}%** paid conversion rate)`,
        `• **Total Revenue Earned**: **RM ${o.totalRevenue.toFixed(2)}** across ${o.paidTransactionsCount} paid transaction(s)`,
        `• **Estimated MRR / ARR**: **RM ${o.mrr.toFixed(2)}/mo** · **RM ${o.arr.toFixed(2)}/yr** (ARPU: RM ${o.arpu.toFixed(2)})`,
        `• **Auto-Renew Saved Cards**: ${o.savedAutoRenewCards} · **Total Platform AI Calls**: ${o.totalAiCalls}`,
        `**Subscription Plan Distribution:**\n${planLines}`,
        `💡 Insight: Converting remaining free-tier users into annual Premium or Luxury plans is your fastest lever to grow recurring MRR.`,
      ].join('\n\n');
    }

    let sessionId = req.body?.session_id || req.body?.sessionId || null;
    if (sessionId && isValidUuid(sessionId)) {
      const owned = await chatDb.findSessionById(sessionId, req.user.id);
      if (!owned) sessionId = null;
    } else {
      sessionId = null;
    }
    if (!sessionId) {
      const created = await chatDb.createSession(req.user.id, `Boss Q&A: ${cleanMsg.slice(0, 36)}`);
      sessionId = created.id;
    }

    const userMessage = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'user',
      content: cleanMsg,
      updateTitleIfDefault: `Boss Q&A: ${cleanMsg.slice(0, 36)}`,
    });
    const assistantMessage = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'assistant',
      content: reply,
    });

    return res.json({
      reply,
      sessionId,
      userMessage,
      assistantMessage,
      executedTools: [{ name: 'saas_executive_metrics', ok: true }],
      mutatedModules: [],
      provider: 'saas_executive_ai',
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 6. 定时自动续费任务
async function processDueRenewals() {
  const { rows: dueSubs } = await pool.query(
    `SELECT s.*, pc.brand, pc.card_last4, u.full_name, u.email
     FROM subscriptions s
     JOIN payment_cards pc ON pc.id = s.payment_card_id
     JOIN users u ON u.id = s.user_id
     WHERE LOWER(s.status) = 'active' AND s.auto_renew = TRUE AND s.expires_at <= NOW()`
  );

  for (const sub of dueSubs) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // 并发安全行锁（SKIP LOCKED），防止多实例或重叠定时器重复扣款续费
      const lockRes = await client.query(
        "SELECT id FROM subscriptions WHERE id = $1 AND LOWER(status) = 'active' AND auto_renew = TRUE AND expires_at <= NOW() FOR UPDATE SKIP LOCKED",
        [sub.id]
      );
      if (lockRes.rowCount === 0) {
        await client.query('ROLLBACK');
        continue;
      }
      const days = sub.billing_cycle === 'annual' ? 365 : 30;
      const newExpires = new Date(Date.now() + days * 86400000);
      await client.query(
        'UPDATE subscriptions SET expires_at = $1, next_billing_at = $1, updated_at = NOW() WHERE id = $2',
        [newExpires, sub.id]
      );

      const receiptNo = generateReceiptNo();
      const txRef = generateTransactionRef();
      await client.query(
        `INSERT INTO subscription_transactions (
           subscription_id, user_id, plan_id, receipt_no, transaction_ref, billing_type,
           plan_name, billing_cycle, subtotal, tax_amount, grand_total, payment_method,
           card_last4, card_saved, auto_renew_enabled, subscriber_name, subscriber_email, status, paid_at
         )
         VALUES ($1,$2,$3,$4,$5,'Auto-Renewal',$6,$7,$8,0,$8,$9,$10,TRUE,TRUE,$11,$12,'Paid',NOW())`,
        [
          sub.id,
          sub.user_id,
          sub.plan_id,
          receiptNo,
          txRef,
          sub.plan_name,
          sub.billing_cycle,
          sub.amount,
          `${sub.brand} •••• ${sub.card_last4}`,
          sub.card_last4,
          sub.full_name,
          sub.email,
        ]
      );
      await client.query('COMMIT');
    await invalidateAuthCache(req.user.id);
    await cacheDelPrefix('counts:');

      await createNotification({
        userId: sub.user_id,
        type: 'subscription',
        title: 'Auto-Subscription Renewed',
        message: `Your ${sub.plan_name} Was Automatically Renewed On ${sub.brand} •••• ${sub.card_last4}. Receipt ${receiptNo}.`,
        relatedId: sub.id,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Auto-renewal error for subscription', sub.id, err.message);
    } finally {
      client.release();
    }
  }
}

module.exports = {
  getMyBilling,
  checkoutSubscription,
  toggleAutoRenew,
  listMyCards,
  getMyCardById,
  addSavedCard,
  editSavedCard,
  removeSavedCard,
  getAdminOverview,
  runSaasExecutiveAiAnalysis,
  chatSaasExecutiveAi,
  processDueRenewals,
};
