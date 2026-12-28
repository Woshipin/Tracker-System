/**
 * 文件说明：周期性账单与固定收支自动化数据库层（含智能订阅自动识别与到期入账执行器）
 */

const pool = require('../../config/db');
const { formatPgDate } = require('../../middleware/security');
const { createExpenseWithItems } = require('../../expenses/db/expenses.db');
const { createIncomeWithItems } = require('../../income/db/income.db');
const { convertToMyr } = require('../../fx/services/fx.service');
const { createNotification } = require('../../notifications/db/notifications.db');
const { evaluateBudgetPaceAlerts } = require('../../budgets/db/budgets.db');

// 1. 计算下一次执行日期（daily / weekly / monthly / yearly）
function advanceRunDate(dateStr, frequency) {
  const clean = formatPgDate(dateStr, new Date().toISOString().slice(0, 10));
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (frequency === 'daily') dt.setUTCDate(dt.getUTCDate() + 1);
  else if (frequency === 'weekly') dt.setUTCDate(dt.getUTCDate() + 7);
  else if (frequency === 'yearly') dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  else dt.setUTCMonth(dt.getUTCMonth() + 1);
  return dt.toISOString().slice(0, 10);
}

// 1b. 判断该周期规则在当前周期（今日/本月/今年）是否已经执行过
function hasRunInCurrentPeriod(rule, todayStr = formatPgDate(new Date())) {
  if (!rule || !rule.last_run_date) return false;
  const last = formatPgDate(rule.last_run_date);
  if (!last) return false;
  const freq = String(rule.frequency || 'monthly').toLowerCase();
  if (freq === 'daily') return last === todayStr;
  if (freq === 'monthly') return last.slice(0, 7) === todayStr.slice(0, 7);
  if (freq === 'yearly') return last.slice(0, 4) === todayStr.slice(0, 4);
  if (freq === 'weekly') {
    const diffDays = (new Date(`${todayStr}T00:00:00Z`).getTime() - new Date(`${last}T00:00:00Z`).getTime()) / 86400000;
    return diffDays >= 0 && diffDays < 7;
  }
  return false;
}

function toRuleDto(r) {
  if (!r) return null;
  const dto = {
    id: r.id,
    user_id: r.user_id,
    rule_name: String(r.rule_name || '').toLowerCase(),
    entry_type: String(r.entry_type || 'expense').toLowerCase(),
    category: String(r.category || 'utilities').toLowerCase(),
    amount: Number(r.amount || 0),
    currency: String(r.currency || 'MYR').toUpperCase(),
    payment_method: String(r.payment_method || 'duitnow').toLowerCase(),
    frequency: String(r.frequency || 'monthly').toLowerCase(),
    next_run_date: formatPgDate(r.next_run_date),
    last_run_date: r.last_run_date ? formatPgDate(r.last_run_date) : null,
    auto_create: Boolean(r.auto_create),
    status: String(r.status || 'active').toLowerCase(),
    tax_relief_category: String(r.tax_relief_category || 'none').toLowerCase(),
    notes: String(r.notes || ''),
    created_at: r.created_at,
    updated_at: r.updated_at || r.created_at,
  };
  dto.already_ran_this_period = hasRunInCurrentPeriod(dto);
  return dto;
}

// 2. 查询用户全部周期账单规则
async function listRules(userId, { entryType = '', status = '', frequency = '', search = '' } = {}) {
  const params = [userId];
  const conds = ['user_id = $1'];
  if (entryType && entryType !== 'all') {
    params.push(entryType.toLowerCase());
    conds.push(`entry_type = $${params.length}`);
  }
  if (status && status !== 'all') {
    params.push(status.toLowerCase());
    conds.push(`status = $${params.length}`);
  }
  if (frequency && frequency !== 'all') {
    params.push(frequency.toLowerCase());
    conds.push(`frequency = $${params.length}`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    conds.push(`(rule_name ILIKE $${params.length} OR category ILIKE $${params.length})`);
  }
  const { rows } = await pool.query(
    `SELECT * FROM recurring_rules WHERE ${conds.join(' AND ')} ORDER BY next_run_date ASC, created_at DESC`,
    params
  );
  return rows.map(toRuleDto);
}

async function getRuleById(ruleId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM recurring_rules WHERE id = $1 AND user_id = $2 LIMIT 1',
    [ruleId, userId]
  );
  return toRuleDto(rows[0]);
}

async function createRule(userId, data) {
  const { rows } = await pool.query(
    `INSERT INTO recurring_rules (
       user_id, rule_name, entry_type, category, amount, currency,
       payment_method, frequency, next_run_date, auto_create, status, tax_relief_category, notes
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      userId,
      String(data.rule_name).trim().toLowerCase(),
      String(data.entry_type || 'expense').toLowerCase(),
      String(data.category || 'utilities').trim().toLowerCase(),
      Number(data.amount),
      String(data.currency || 'MYR').toUpperCase(),
      String(data.payment_method || 'duitnow').trim().toLowerCase(),
      String(data.frequency || 'monthly').toLowerCase(),
      formatPgDate(data.next_run_date),
      data.auto_create !== false,
      String(data.status || 'active').toLowerCase(),
      String(data.tax_relief_category || 'none').trim().toLowerCase(),
      String(data.notes || '').trim(),
    ]
  );
  return toRuleDto(rows[0]);
}

async function updateRule(ruleId, userId, data) {
  const { rows } = await pool.query(
    `UPDATE recurring_rules
     SET rule_name = COALESCE($1, rule_name),
         entry_type = COALESCE($2, entry_type),
         category = COALESCE($3, category),
         amount = COALESCE($4, amount),
         currency = COALESCE($5, currency),
         payment_method = COALESCE($6, payment_method),
         frequency = COALESCE($7, frequency),
         next_run_date = COALESCE($8, next_run_date),
         auto_create = COALESCE($9, auto_create),
         status = COALESCE($10, status),
         tax_relief_category = COALESCE($11, tax_relief_category),
         notes = COALESCE($12, notes),
         updated_at = NOW()
     WHERE id = $13 AND user_id = $14
     RETURNING *`,
    [
      data.rule_name ? String(data.rule_name).trim().toLowerCase() : null,
      data.entry_type ? String(data.entry_type).toLowerCase() : null,
      data.category ? String(data.category).trim().toLowerCase() : null,
      data.amount !== undefined ? Number(data.amount) : null,
      data.currency ? String(data.currency).toUpperCase() : null,
      data.payment_method ? String(data.payment_method).toLowerCase() : null,
      data.frequency ? String(data.frequency).toLowerCase() : null,
      data.next_run_date ? formatPgDate(data.next_run_date) : null,
      data.auto_create !== undefined ? Boolean(data.auto_create) : null,
      data.status ? String(data.status).toLowerCase() : null,
      data.tax_relief_category ? String(data.tax_relief_category).trim().toLowerCase() : null,
      data.notes ?? null,
      ruleId,
      userId,
    ]
  );
  return toRuleDto(rows[0]);
}

async function deleteRule(ruleId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM recurring_rules WHERE id = $1 AND user_id = $2',
    [ruleId, userId]
  );
  return rowCount > 0;
}

// 3. 智能订阅与周期账单识别引擎（扫描历史支出找出重复商户或常见周期订阅）
const KNOWN_SUBSCRIPTION_REGEX =
  /(netflix|spotify|youtube|icloud|apple|google one|chatgpt|claude|adobe|microsoft|unifi|time fibre|maxis|celcom|digi|tnb|tenaga|indah water|syabas|coway|cuckoo|gym|fitness|rent|sewa|insurance|takaful|internet|wifi|water|electric)/i;

async function detectRecurringCandidates(userId) {
  const [expRes, existingRulesRes] = await Promise.all([
    pool.query(
      `SELECT LOWER(TRIM(item_name)) AS name_key,
              LOWER(category) AS category,
              LOWER(payment_method) AS payment_method,
              UPPER(currency) AS currency,
              COUNT(*)::int AS occurrences,
              ROUND(AVG(total_price)::numeric, 2) AS avg_amount,
              MAX(date) AS last_date
       FROM expense_record
       WHERE user_id = $1 AND TRIM(item_name) <> ''
       GROUP BY LOWER(TRIM(item_name)), LOWER(category), LOWER(payment_method), UPPER(currency)
       ORDER BY occurrences DESC, last_date DESC
       LIMIT 40`,
      [userId]
    ),
    pool.query('SELECT LOWER(TRIM(rule_name)) AS rule_name FROM recurring_rules WHERE user_id = $1', [userId]),
  ]);

  const existingNames = new Set(existingRulesRes.rows.map((r) => r.rule_name));
  const candidates = [];

  for (const row of expRes.rows) {
    if (existingNames.has(row.name_key)) continue;
    const isKnownSub = KNOWN_SUBSCRIPTION_REGEX.test(row.name_key);
    if (row.occurrences >= 2 || isKnownSub) {
      const lastDate = formatPgDate(row.last_date, new Date().toISOString().slice(0, 10));
      candidates.push({
        rule_name: row.name_key,
        entry_type: 'expense',
        category: row.category || 'utilities',
        estimated_amount: Number(row.avg_amount || 0),
        currency: row.currency || 'MYR',
        payment_method: row.payment_method || 'card',
        occurrences: row.occurrences,
        suggested_frequency: 'monthly',
        suggested_next_date: advanceRunDate(lastDate, 'monthly'),
        confidence: row.occurrences >= 3 ? 'high' : isKnownSub ? 'high' : 'medium',
        reason:
          row.occurrences >= 2
            ? `Detected ${row.occurrences} repeated expenses with average ${row.currency} ${Number(row.avg_amount).toFixed(2)}`
            : 'Matched known recurring utility/subscription provider',
      });
    }
  }
  return candidates;
}

// 4. 执行单条周期规则（真正生成一条 Expense 或 Income 存入 PostgreSQL 并推进下次日期）
async function executeRuleNow(rule, { alreadyAdvanced = false } = {}) {
  const now = new Date();
  const runDate = formatPgDate(now);
  const runTime = now.toTimeString().slice(0, 8);
  const fx = await convertToMyr(rule.amount, rule.currency);
  let createdRecord = null;

  if (rule.entry_type === 'income') {
    createdRecord = await createIncomeWithItems(rule.user_id, {
      income_name: rule.rule_name,
      category: rule.category,
      reference: `rec-${runDate.replace(/-/g, '')}`,
      date: runDate,
      time: runTime,
      original_total_price: rule.amount,
      total_tax: 0,
      total_amount: rule.amount,
      entry_source: 'recurring',
      currency: rule.currency,
      exchange_rate: fx.exchange_rate,
      base_amount_myr: fx.base_amount_myr,
      notes: rule.notes || `auto-generated from recurring rule (${rule.frequency})`,
      items_line: [
        {
          item_name: rule.rule_name,
          quantity: 1,
          original_price: rule.amount,
          tax: 0,
          total_price: rule.amount,
        },
      ],
    });
  } else {
    createdRecord = await createExpenseWithItems(rule.user_id, {
      item_name: rule.rule_name,
      category: rule.category,
      date: runDate,
      time: runTime,
      original_total_price: rule.amount,
      total_tax: 0,
      total_price: rule.amount,
      payment_method: rule.payment_method,
      entry_source: 'recurring',
      currency: rule.currency,
      exchange_rate: fx.exchange_rate,
      base_amount_myr: fx.base_amount_myr,
      tax_relief_category: rule.tax_relief_category || 'none',
      notes: rule.notes || `auto-generated from recurring bill (${rule.frequency})`,
      items_line: [
        {
          item_name: rule.rule_name,
          quantity: 1,
          original_price: rule.amount,
          tax: 0,
          total_price: rule.amount,
        },
      ],
    });
    await evaluateBudgetPaceAlerts(rule.user_id, runDate).catch(() => {});
  }

  let updatedRow;
  let nextDate;
  if (alreadyAdvanced) {
    const res = await pool.query('SELECT * FROM recurring_rules WHERE id = $1 LIMIT 1', [rule.id]);
    updatedRow = res.rows[0];
    nextDate = formatPgDate(updatedRow?.next_run_date);
  } else {
    nextDate = advanceRunDate(rule.next_run_date || runDate, rule.frequency);
    const { rows } = await pool.query(
      `UPDATE recurring_rules
       SET last_run_date = $1, next_run_date = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [runDate, nextDate, rule.id]
    );
    updatedRow = rows[0];
  }

  await createNotification({
    userId: rule.user_id,
    type: 'recurring_bill',
    title: `Recurring ${rule.entry_type === 'income' ? 'Income' : 'Bill'} Logged: ${rule.rule_name}`,
    message: `Automatically recorded ${rule.currency} ${Number(rule.amount).toFixed(2)} (${rule.frequency}). Next run scheduled on ${nextDate}.`,
    relatedEntityType: rule.entry_type,
    relatedEntityId: createdRecord.id,
  });

  return { rule: toRuleDto(updatedRow), createdRecord };
}

// 5. 批量执行到期规则（采用 FOR UPDATE SKIP LOCKED 行锁防并发重复入账）
async function processDueRecurringRules(userId = null) {
  const today = formatPgDate(new Date());
  const params = [today];
  let sql = `SELECT id FROM recurring_rules WHERE status = 'active' AND auto_create = TRUE AND next_run_date <= $1::date`;
  if (userId) {
    params.push(userId);
    sql += ` AND user_id = $2`;
  }
  sql += ' ORDER BY next_run_date ASC LIMIT 100';

  const { rows: candidateIds } = await pool.query(sql, params);
  const executed = [];

  for (const item of candidateIds) {
    const client = await pool.connect();
    let lockedRule = null;
    try {
      await client.query('BEGIN');
      const lockRes = await client.query(
        `SELECT * FROM recurring_rules
         WHERE id = $1 AND status = 'active' AND auto_create = TRUE AND next_run_date <= $2::date
         FOR UPDATE SKIP LOCKED`,
        [item.id, today]
      );
      if (lockRes.rows[0]) {
        lockedRule = toRuleDto(lockRes.rows[0]);
        // 先推进下次执行日期，确保并发请求绝不会二次触发同一周期
        const nextDate = advanceRunDate(lockedRule.next_run_date || today, lockedRule.frequency);
        await client.query(
          'UPDATE recurring_rules SET last_run_date = $1, next_run_date = $2, updated_at = NOW() WHERE id = $3',
          [today, nextDate, lockedRule.id]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    if (lockedRule) {
      const res = await executeRuleNow(lockedRule, { alreadyAdvanced: true });
      executed.push(res);
    }
  }
  return executed;
}

module.exports = {
  advanceRunDate,
  hasRunInCurrentPeriod,
  listRules,
  getRuleById,
  createRule,
  updateRule,
  deleteRule,
  detectRecurringCandidates,
  executeRuleNow,
  processDueRecurringRules,
};
