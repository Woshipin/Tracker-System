/**
 * 文件说明：月度分类预算与消费超速预警数据库层（实时聚合 PostgreSQL 支出计算线性消费速度与预计月底超支额）
 */

const pool = require('../../config/db');
const { createNotification } = require('../../notifications/db/notifications.db');
const { monthToDateRange } = require('../../middleware/security');

function getCurrentMonthStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// 1. 计算单个预算项的实时花费、消费速度与月底预测
function computeBudgetMetrics(budgetRow, spentAmount, targetMonth) {
  const [yStr, mStr] = String(targetMonth || getCurrentMonthStr()).split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;

  const daysInMonth = new Date(y, m, 0).getDate();
  const now = new Date();
  const isCurrentMonth = now.getFullYear() === y && now.getMonth() + 1 === m;
  const isPastMonth = y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1);

  const daysElapsed = isPastMonth ? daysInMonth : isCurrentMonth ? Math.max(1, now.getDate()) : 1;
  const daysRemaining = isPastMonth ? 0 : Math.max(0, daysInMonth - daysElapsed);

  const limit = Number(budgetRow.monthly_limit || 0);
  const spent = Number(Number(spentAmount || 0).toFixed(2));
  const remaining = Number((limit - spent).toFixed(2));
  const usedPct = limit > 0 ? Number(((spent / limit) * 100).toFixed(1)) : 0;

  const dailyBurnRate = Number((spent / Math.max(1, daysElapsed)).toFixed(2));
  const projectedTotal = isPastMonth
    ? spent
    : Number((dailyBurnRate * daysInMonth).toFixed(2));
  const projectedOvershoot = Number(Math.max(0, projectedTotal - limit).toFixed(2));
  const dailySafeSpend =
    daysRemaining > 0 ? Number((Math.max(0, remaining) / daysRemaining).toFixed(2)) : 0;

  const threshold = Number(budgetRow.alert_threshold_pct || 80);
  let paceStatus = 'on_track';
  if (spent >= limit && limit > 0) {
    paceStatus = 'exceeded';
  } else if (usedPct >= threshold || (projectedTotal > limit && spent > 0)) {
    paceStatus = 'pace_warning';
  }

  return {
    id: budgetRow.id,
    user_id: budgetRow.user_id,
    category: String(budgetRow.category || 'other').toLowerCase(),
    budget_month: budgetRow.budget_month,
    monthly_limit: limit,
    alert_threshold_pct: threshold,
    notes: budgetRow.notes || '',
    spent_amount: spent,
    remaining_amount: remaining,
    used_pct: usedPct,
    daily_burn_rate: dailyBurnRate,
    projected_total: projectedTotal,
    projected_overshoot: projectedOvershoot,
    daily_safe_spend: dailySafeSpend,
    days_in_month: daysInMonth,
    days_elapsed: daysElapsed,
    days_remaining: daysRemaining,
    pace_status: paceStatus,
    created_at: budgetRow.created_at,
    updated_at: budgetRow.updated_at,
  };
}

// 2. 查询用户某月全部预算并关联实时支出数据
async function listBudgetsWithProgress(userId, month = '') {
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : getCurrentMonthStr();

  const range = monthToDateRange(targetMonth);
  const [budgetsRes, spendRes] = await Promise.all([
    pool.query(
      `SELECT * FROM budgets WHERE user_id = $1 AND budget_month = $2 ORDER BY category ASC`,
      [userId, targetMonth]
    ),
    pool.query(
      `SELECT LOWER(category) AS category,
              COALESCE(SUM(CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_price END), 0)::numeric(12,2) AS spent
       FROM expenses
       WHERE user_id = $1 AND expense_date >= $2::date AND expense_date < $3::date
       GROUP BY LOWER(category)`,
      [userId, range.start, range.endExclusive]
    ),
  ]);

  const spentMap = new Map();
  let totalAllCategorySpend = 0;
  for (const r of spendRes.rows) {
    const val = Number(r.spent || 0);
    spentMap.set(r.category, val);
    totalAllCategorySpend += val;
  }

  const items = budgetsRes.rows.map((b) => {
    const cat = String(b.category || '').toLowerCase();
    const spent = cat === 'all' ? totalAllCategorySpend : spentMap.get(cat) || 0;
    return computeBudgetMetrics(b, spent, targetMonth);
  });

  const totalBudget = Number(items.reduce((s, x) => s + x.monthly_limit, 0).toFixed(2));
  const totalSpent = Number(items.reduce((s, x) => s + x.spent_amount, 0).toFixed(2));
  const alertsCount = items.filter((x) => x.pace_status !== 'on_track').length;

  return {
    budget_month: targetMonth,
    budgets: items,
    summary: {
      total_budget: totalBudget,
      total_spent: totalSpent,
      total_remaining: Number((totalBudget - totalSpent).toFixed(2)),
      overall_used_pct: totalBudget > 0 ? Number(((totalSpent / totalBudget) * 100).toFixed(1)) : 0,
      alerts_count: alertsCount,
    },
  };
}

// 3. 新增或更新当月分类预算
async function upsertBudget(userId, data) {
  const month = data.budget_month || getCurrentMonthStr();
  const cat = String(data.category || 'other').trim().toLowerCase();
  const { rows } = await pool.query(
    `INSERT INTO budgets (user_id, category, budget_month, monthly_limit, alert_threshold_pct, notes)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, category, budget_month) DO UPDATE
     SET monthly_limit = EXCLUDED.monthly_limit,
         alert_threshold_pct = EXCLUDED.alert_threshold_pct,
         notes = EXCLUDED.notes,
         updated_at = NOW()
     RETURNING *`,
    [userId, cat, month, Number(data.monthly_limit), Number(data.alert_threshold_pct || 80), data.notes || '']
  );
  return rows[0];
}

// 4. 按 ID 更新单条预算
async function updateBudgetById(budgetId, userId, data) {
  const { rows } = await pool.query(
    `UPDATE budgets
     SET category = COALESCE($1, category),
         budget_month = COALESCE($2, budget_month),
         monthly_limit = COALESCE($3, monthly_limit),
         alert_threshold_pct = COALESCE($4, alert_threshold_pct),
         notes = COALESCE($5, notes),
         updated_at = NOW()
     WHERE id = $6 AND user_id = $7
     RETURNING *`,
    [
      data.category ? String(data.category).toLowerCase() : null,
      data.budget_month || null,
      data.monthly_limit !== undefined ? Number(data.monthly_limit) : null,
      data.alert_threshold_pct !== undefined ? Number(data.alert_threshold_pct) : null,
      data.notes ?? null,
      budgetId,
      userId,
    ]
  );
  return rows[0] || null;
}

// 5. 删除预算
async function deleteBudgetById(budgetId, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM budgets WHERE id = $1 AND user_id = $2',
    [budgetId, userId]
  );
  return rowCount > 0;
}

// 6. 自动评估某用户的预算消费速度并推送系统预警通知（由支出新增/修改后异步触发）
async function evaluateBudgetPaceAlerts(userId, month = '') {
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : getCurrentMonthStr();
  const data = await listBudgetsWithProgress(userId, targetMonth);
  const triggered = [];

  for (const b of data.budgets) {
    if (b.pace_status === 'on_track') continue;

    const currentRowRes = await pool.query(
      'SELECT last_alert_level FROM budgets WHERE id = $1 LIMIT 1',
      [b.id]
    );
    const prevLevel = currentRowRes.rows[0]?.last_alert_level || 'none';
    const nextLevel = b.pace_status === 'exceeded' ? 'exceeded' : 'warning';

    if (prevLevel === nextLevel || (prevLevel === 'exceeded' && nextLevel === 'warning')) {
      continue;
    }

    const title =
      nextLevel === 'exceeded'
        ? `Budget Exceeded: ${b.category.toUpperCase()} (${b.used_pct}%)`
        : `Budget Pace Warning: ${b.category.toUpperCase()} (${b.used_pct}%)`;
    const msg =
      nextLevel === 'exceeded'
        ? `Your ${b.category} spending reached RM ${b.spent_amount.toFixed(2)} against your RM ${b.monthly_limit.toFixed(2)} monthly budget for ${targetMonth}.`
        : `At RM ${b.daily_burn_rate.toFixed(2)}/day, your ${b.category} spending is projected to reach RM ${b.projected_total.toFixed(2)} (budget RM ${b.monthly_limit.toFixed(2)}). Safe daily spend left: RM ${b.daily_safe_spend.toFixed(2)}.`;

    await createNotification({
      userId,
      type: 'budget_alert',
      title,
      message: msg,
      relatedEntityType: 'budget',
      relatedEntityId: b.id,
    });

    await pool.query('UPDATE budgets SET last_alert_level = $1, updated_at = NOW() WHERE id = $2', [
      nextLevel,
      b.id,
    ]);
    triggered.push({ budgetId: b.id, category: b.category, level: nextLevel });
  }
  return triggered;
}

module.exports = {
  getCurrentMonthStr,
  computeBudgetMetrics,
  listBudgetsWithProgress,
  upsertBudget,
  updateBudgetById,
  deleteBudgetById,
  evaluateBudgetPaceAlerts,
};
