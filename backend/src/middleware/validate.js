/**
 * 文件说明：统一 Zod Schema 请求校验中间件与常用校验规则（覆盖预算、周期账单、群组旅行、多币种与快捷语音记账）
 */

const { z } = require('zod');

// 1. 通用基础字段规则
const uuidField = z.string().uuid('Must be a valid UUID');
const isoDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');
const monthField = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Month must be in YYYY-MM format');
const currencyField = z
  .string()
  .trim()
  .toUpperCase()
  .min(3)
  .max(10)
  .default('MYR');

// 2. 格式化 Zod 错误为前后端统一的 { error, fields } 结构
function formatZodError(zodErr) {
  const fields = {};
  const issues = zodErr.issues || zodErr.errors || [];
  for (const issue of issues) {
    const pathKey = issue.path && issue.path.length > 0 ? issue.path.join('.') : 'form';
    if (!fields[pathKey]) fields[pathKey] = issue.message;
  }
  const firstMsg = issues[0]?.message || 'Validation Failed. Please Check Your Inputs.';
  return { error: firstMsg, fields };
}

// 3. Body 校验中间件工厂
function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json(formatZodError(parsed.error));
    }
    req.validatedBody = parsed.data;
    return next();
  };
}

// 4. Query 校验中间件工厂
function validateQuery(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json(formatZodError(parsed.error));
    }
    req.validatedQuery = parsed.data;
    return next();
  };
}

// 5. 各业务模块 Zod Schema
const budgetUpsertSchema = z.object({
  category: z.string().trim().min(1, 'Category Is Required.').max(60),
  period_type: z.enum(['daily', 'monthly', 'yearly']).optional().default('monthly'),
  budget_month: z
    .string()
    .trim()
    .regex(/^(\d{4}|\d{4}-\d{2}|\d{4}-\d{2}-\d{2})$/, 'Period Must Be YYYY, YYYY-MM, Or YYYY-MM-DD.')
    .optional(),
  monthly_limit: z.coerce.number().positive('Budget Limit Must Be Greater Than 0.'),
  alert_threshold_pct: z.coerce.number().min(10).max(100).default(80),
  is_custom_override: z.boolean().optional().default(false),
  notes: z.string().max(300).optional().default(''),
});

const recurringUpsertSchema = z.object({
  rule_name: z.string().trim().min(1, 'Rule Name Is Required.').max(180),
  entry_type: z.enum(['expense', 'income', 'budget']).default('expense'),
  category: z.string().trim().min(1, 'Category Is Required.').max(60),
  amount: z.coerce.number().positive('Amount Must Be Greater Than 0.'),
  currency: currencyField.optional(),
  payment_method: z.string().trim().max(60).optional().default('duitnow'),
  tax_relief_category: z.string().trim().max(60).optional().default('none'),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']).default('monthly'),
  start_date: isoDateField.optional(),
  end_date: z.union([isoDateField, z.literal(''), z.null()]).optional(),
  next_run_date: isoDateField.optional(),
  auto_create: z.boolean().optional().default(true),
  status: z.enum(['active', 'paused']).optional().default('active'),
  alert_threshold_pct: z.coerce.number().min(10).max(100).optional().default(80),
  is_custom_budget: z.boolean().optional().default(false),
  notes: z.string().max(300).optional().default(''),
});

const tripGroupSchema = z.object({
  group_name: z.string().trim().min(1, 'Group Name Is Required.').max(160),
  description: z.string().max(400).optional().default(''),
  currency: currencyField.optional(),
  total_budget: z.coerce.number().min(0).optional().default(0),
  trip_start_date: isoDateField.optional(),
  trip_end_date: z.union([isoDateField, z.literal(''), z.null()]).optional(),
  members: z
    .array(
      z.object({
        member_name: z.string().trim().min(1).max(120),
        email: z.string().trim().max(180).optional().default(''),
        friend_id: z.string().uuid().nullable().optional(),
      })
    )
    .optional()
    .default([]),
});

const tripExpenseSchema = z.object({
  paid_by_member_id: uuidField,
  title: z.string().trim().min(1, 'Expense Title Is Required.').max(180),
  category: z.string().trim().max(60).optional().default('travel'),
  amount: z.coerce.number().positive('Amount Must Be Greater Than 0.'),
  currency: currencyField.optional(),
  expense_date: isoDateField.optional(),
  expense_end_date: z.union([isoDateField, z.literal(''), z.null()]).optional(),
  expense_time: z.string().max(20).optional().default(''),
  payment_method: z.string().trim().max(60).optional().default('cash'),
  tax_relief_category: z.string().trim().max(60).optional().default('none'),
  original_total_price: z.coerce.number().min(0).optional(),
  tax_rate: z.coerce.number().min(0).max(100).optional().default(0),
  total_tax: z.coerce.number().min(0).optional().default(0),
  extra_charge_type: z.enum(['fixed', 'percent']).optional().default('fixed'),
  extra_charge_value: z.coerce.number().min(0).optional().default(0),
  extra_charge_amount: z.coerce.number().min(0).optional().default(0),
  document_image: z.string().optional().default(''),
  entry_source: z.string().trim().max(40).optional().default('manual'),
  items_line: z.array(z.any()).optional().default([]),
  converted_currency: z.string().trim().max(10).optional().default(''),
  converted_exchange_rate: z.coerce.number().min(0).optional().default(0),
  converted_total_price: z.coerce.number().min(0).optional().default(0),
  split_mode: z.enum(['equal', 'custom']).optional().default('equal'),
  custom_splits: z.record(z.string(), z.coerce.number().min(0)).optional().default({}),
  split_member_ids: z.array(uuidField).min(1, 'Select At Least One Member To Split With.'),
  notes: z.string().max(4000).optional().default(''),
});

const tripSettlementSchema = z.object({
  from_member_id: uuidField,
  to_member_id: uuidField,
  amount: z.coerce.number().positive('Settlement Amount Must Be Positive.'),
  notes: z.string().max(300).optional().default(''),
});

const quickParseSchema = z.object({
  text: z.string().trim().min(2, 'Please Speak Or Paste A Transaction Note.').max(600),
  entry_type: z.enum(['expense', 'income']).optional().default('expense'),
  auto_save: z.boolean().optional().default(false),
});

module.exports = {
  z,
  uuidField,
  isoDateField,
  monthField,
  currencyField,
  validateBody,
  validateQuery,
  budgetUpsertSchema,
  recurringUpsertSchema,
  tripGroupSchema,
  tripExpenseSchema,
  tripSettlementSchema,
  quickParseSchema,
};
