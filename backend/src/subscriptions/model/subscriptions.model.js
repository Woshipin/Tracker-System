/**
 * 文件说明：订阅、支付卡与交易收据数据模型（含卡品牌自动识别、收据号生成与脱敏 DTO 转换）
 */

// 1. 根据银行卡前几位 BIN 识别发卡组织（Visa / Mastercard / Amex / UnionPay）
function detectCardBrand(digits) {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'American Express';
  if (/^62/.test(digits)) return 'UnionPay';
  return 'Visa';
}

// 2. 生成官方订阅收据编号与唯一交易流水号
function generateReceiptNo() {
  const year = new Date().getFullYear();
  const rand = String(Math.floor(100000 + Math.random() * 900000));
  return `RCP-${year}-${rand}`;
}

function generateTransactionRef() {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `TXN-${Date.now().toString().slice(-5)}${rand}`;
}

// 3. 脱敏支付卡 DTO（仅输出后四位与掩码，绝不包含完整卡号与 CVV）
function toCardDto(row) {
  return {
    id: row.id,
    userId: row.user_id,
    cardholderName: row.cardholder_name,
    brand: row.brand,
    cardLast4: row.card_last4,
    cardMasked: row.card_masked,
    expiryDate: row.expiry_date,
    isDefault: Boolean(row.is_default),
    autoRenewConsent: Boolean(row.auto_renew_consent),
    consentAcceptedAt: row.consent_accepted_at,
    createdAt: row.created_at,
    userName: row.user_name,
    userEmail: row.user_email,
    userRole: row.user_role,
    linkedPlan: row.linked_plan || 'None',
  };
}

// 4. 订阅记录与支付交易收据 DTO
function toSubscriptionDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    planId: row.plan_id,
    paymentCardId: row.payment_card_id,
    planName: row.plan_name,
    mappedRole: row.mapped_role,
    billingCycle: row.billing_cycle,
    amount: Number(row.amount),
    status: row.status,
    autoRenew: Boolean(row.auto_renew),
    termsAcceptedAt: row.terms_accepted_at,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    nextBillingAt: row.next_billing_at,
    cardBrand: row.card_brand || null,
    cardLast4: row.card_last4 || null,
    cardMasked: row.card_masked || null,
    cardExpiry: row.card_expiry || null,
    fullName: row.full_name,
    email: row.email,
    username: row.username,
    role: row.role,
  };
}

function toTransactionDto(row) {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    userId: row.user_id,
    planId: row.plan_id,
    receiptNo: row.receipt_no,
    transactionRef: row.transaction_ref,
    billingType: row.billing_type,
    planName: row.plan_name,
    billingCycle: row.billing_cycle,
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    grandTotal: Number(row.grand_total),
    paymentMethod: row.payment_method,
    cardLast4: row.card_last4,
    cardSaved: Boolean(row.card_saved),
    autoRenewEnabled: Boolean(row.auto_renew_enabled),
    subscriberName: row.subscriber_name,
    subscriberEmail: row.subscriber_email,
    status: row.status,
    paidAt: row.paid_at,
  };
}

module.exports = {
  detectCardBrand,
  generateReceiptNo,
  generateTransactionRef,
  toCardDto,
  toSubscriptionDto,
  toTransactionDto,
};
