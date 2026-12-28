/**
 * 文件说明：单元测试套件（Unit Testing）
 * 验证 UUID 校验、金额与小写规范化、支出/收入明细行汇总、分账 7 天逾期判断、卡品牌识别与审计模型格式化。
 */

process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');

const { isValidUuid, cleanLowerText, toMoney } = require('../middleware/security');
const { normalizeExpensePayload } = require('../expenses/model/expenses.model');
const { normalizeIncomePayload } = require('../income/model/income.model');
const { toSplitDto } = require('../splits/model/splits.model');
const { detectCardBrand, generateReceiptNo } = require('../subscriptions/model/subscriptions.model');
const { normalizeUsername, sanitizeUser } = require('../auth/model/auth.model');
const { toAuditLogDto } = require('../audit/model/audit.model');

test('Unit 1: UUID 验证器能正确区分合法 UUID 与恶意注入字符串', () => {
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidUuid("1' OR '1'='1"), false);
  assert.equal(isValidUuid(''), false);
  assert.equal(isValidUuid(null), false);
});

test('Unit 2: 文本小写与金额工具正确清理输入', () => {
  assert.equal(cleanLowerText('  Dining Room  '), 'dining room');
  assert.equal(cleanLowerText('', 'other'), 'other');
  assert.equal(toMoney('123.456'), 123.46);
  assert.equal(toMoney(-50, 0), 0);
  assert.equal(toMoney('abc', 0), 0);
});

test('Unit 3: Expense 规范化自动转小写并准确计算 Items Line 合计', () => {
  const payload = normalizeExpensePayload({
    items_name: 'Sushi Zanmai Dinner',
    category: 'Dining',
    payment_method: 'Credit Card',
    source: 'Manual',
    items_line: [
      { items_name: 'Salmon Sashimi', quantity: 2, original_price: 30, tax: 3.6 },
      { items_name: 'Green Tea', quantity: 2, original_price: 5, tax: 0.6 },
    ],
  });

  assert.equal(payload.items_name, 'sushi zanmai dinner');
  assert.equal(payload.category, 'dining');
  assert.equal(payload.payment_method, 'credit card');
  assert.equal(payload.entry_source, 'manual');
  assert.equal(payload.items_line.length, 2);
  assert.equal(payload.items_line[0].items_name, 'salmon sashimi');
  assert.equal(payload.items_line[0].total_price, 63.6);
  assert.equal(payload.original_total_price, 70);
  assert.equal(payload.total_tax, 4.2);
  assert.equal(payload.total_price, 74.2);
});

test('Unit 4: Income 规范化支持多产品销售明细行自动汇总与全小写存储', () => {
  const payload = normalizeIncomePayload({
    income_name: 'Online Product Batch Sale',
    category: 'Sales',
    reference: 'ORD-2026-888',
    items_line: [
      { items_name: 'Wireless Mouse', quantity: 3, original_price: 80, tax: 14.4 },
      { items_name: 'USB Hub', quantity: 1, original_price: 120, tax: 7.2 },
    ],
  });

  assert.equal(payload.income_name, 'online product batch sale');
  assert.equal(payload.category, 'sales');
  assert.equal(payload.reference, 'ord-2026-888');
  assert.equal(payload.original_total_price, 360);
  assert.equal(payload.total_tax, 21.6);
  assert.equal(payload.total_amount, 381.6);
});

test('Unit 5: Friend Split 超过 7 天未付款准确标记 is_overdue = true', () => {
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

  const overdueUnpaid = toSplitDto({
    id: '550e8400-e29b-41d4-a716-446655440001',
    status: 'unpaid',
    created_at: tenDaysAgo,
    friend_name: 'Alex Tan',
    items_name: 'Dinner',
    total_price: 88.5,
  });
  assert.equal(overdueUnpaid.status, 'unpaid');
  assert.equal(overdueUnpaid.is_overdue, true);
  assert.ok(overdueUnpaid.days_overdue >= 10);

  const recentUnpaid = toSplitDto({
    id: '550e8400-e29b-41d4-a716-446655440002',
    status: 'unpaid',
    created_at: twoDaysAgo,
    friend_name: 'Mei Ling',
    items_name: 'Lunch',
    total_price: 35,
  });
  assert.equal(recentUnpaid.is_overdue, false);

  const oldPaid = toSplitDto({
    id: '550e8400-e29b-41d4-a716-446655440003',
    status: 'paid',
    created_at: tenDaysAgo,
    friend_name: 'Alex Tan',
    items_name: 'Coffee',
    total_price: 18,
  });
  assert.equal(oldPaid.status, 'paid');
  assert.equal(oldPaid.is_overdue, false);
});

test('Unit 6: 银行卡品牌识别、收据编号、用户名清洗与审计 DTO 格式化', () => {
  assert.equal(detectCardBrand('4242424242424242'), 'Visa');
  assert.equal(detectCardBrand('5511223344556677'), 'Mastercard');
  assert.equal(detectCardBrand('371449635398431'), 'American Express');
  assert.ok(generateReceiptNo().startsWith('RCP-'));
  assert.equal(normalizeUsername('@Alex_Tan!'), 'alex_tan');

  const safeUser = sanitizeUser({
    id: '550e8400-e29b-41d4-a716-446655440009',
    full_name: 'Super Admin',
    username: 'superadmin',
    email: 'superadmin@trackersystem.app',
    password_hash: 'secret_hash_must_not_leak',
    role: 'superadmin',
    status: 'Active',
  });
  assert.equal(safeUser.password_hash, undefined);
  assert.equal(safeUser.roleLabel, 'Super Admin');

  const auditDto = toAuditLogDto({
    id: '550e8400-e29b-41d4-a716-446655440010',
    log_code: 'Log-9911',
    actor: 'Super Admin',
    role: 'superadmin',
    module: 'Expenses',
    action: 'Created',
    target: 'Expense lunch',
    details: 'Saved expense',
    created_at: new Date().toISOString(),
  });
  assert.equal(auditDto.logCode, 'Log-9911');
  assert.equal(auditDto.module, 'Expenses');
});
