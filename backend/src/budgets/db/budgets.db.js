/**
 * 文件说明：预算限额与超支预警数据库层（支持 Daily 日 / Monthly 月 / Yearly 年预算限额、绿黄红三色状态与自动通知推送）
 */

const pool = require('../../config/db');
const { createNotification } = require('../../notifications/db/notifications.db');
const { monthToDateRange } = require('../../middleware/security');

function getCurrentPeriodValue(periodType = 'monthly') {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  if (periodType === 'daily') return `${y}-${m}-${d}`;
  if (periodType === 'yearly') return String(y);
  return `${y}-${m}`;
}

function getCurrentMonthStr() {
  return getCurrentPeriodValue('monthly');
}

function inferPeriodType(periodValue, explicitType) {
  if (explicitType === 'daily' || explicitType === 'monthly' || explicitType === 'yearly') {
    return explicitType;
  }
  const val = String(periodValue || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return 'daily';
  if (/^\d{4}$/.test(val)) return 'yearly';
  return 'monthly';
}

function periodToDateRange(periodType, periodValue) {
  const now = new Date();
  if (periodType === 'daily') {
    const clean = /^\d{4}-\d{2}-\d{2}$/.test(String(periodValue || ''))
      ? String(periodValue)
      : getCurrentPeriodValue('daily');
    const [y, m, d] = clean.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + 1);
    return { start: clean, endExclusive: dt.toISOString().slice(0, 10), normalized: clean };
  }
  if (periodType === 'yearly') {
    const y = /^\d{4}$/.test(String(periodValue || ''))
      ? Number(periodValue)
      : now.getFullYear();
    return { start: `${y}-01-01`, endExclusive: `${y + 1}-01-01`, normalized: String(y) };
  }
  const cleanMonth = /^\d{4}-\d{2}$/.test(String(periodValue || ''))
    ? String(periodValue)
    : getCurrentPeriodValue('monthly');
  const range = monthToDateRange(cleanMonth);
  return { ...range, normalized: cleanMonth };
}

// 1. 计算单个预算项的实时花费、消费速度与三色状态（绿 <50% / 黄 50%~threshold / 红 >=threshold 或超支）
function computeBudgetMetrics(budgetRow, spentAmount) {
  const periodType = inferPeriodType(budgetRow.budget_month, budgetRow.period_type);
  const periodVal = budgetRow.budget_month || getCurrentPeriodValue(periodType);
  const now = new Date();

  let totalDays = 30;
  let daysElapsed = 1;
  let daysRemaining = 0;
  let isPast = false;

  if (periodType === 'daily') {
    totalDays = 1;
    const todayStr = getCurrentPeriodValue('daily');
    isPast = periodVal < todayStr;
    daysElapsed = 1;
    daysRemaining = periodVal >= todayStr ? 1 : 0;
  } else if (periodType === 'yearly') {
    const y = Number(periodVal) || now.getFullYear();
    const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    totalDays = isLeap ? 366 : 365;
    isPast = y < now.getFullYear();
    if (y === now.getFullYear()) {
      const startOfYear = new Date(y, 0, 1);
      daysElapsed = Math.max(1, Math.floor((now - startOfYear) / 86400000) + 1);
      daysRemaining = Math.max(0, totalDays - daysElapsed);
    } else if (y > now.getFullYear()) {
      daysElapsed = 1;
      daysRemaining = totalDays;
    } else {
      daysElapsed = totalDays;
      daysRemaining = 0;
    }
  } else {
    const [yStr, mStr] = String(periodVal).split('-');
    const y = Number(yStr) || now.getFullYear();
    const m = Number(mStr) || now.getMonth() + 1;
    totalDays = new Date(y, m, 0).getDate();
    const isCurrentMonth = now.getFullYear() === y && now.getMonth() + 1 === m;
    isPast = y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1);
    daysElapsed = isPast ? totalDays : isCurrentMonth ? Math.max(1, now.getDate()) : 1;
    daysRemaining = isPast ? 0 : Math.max(0, totalDays - daysElapsed);
  }

  const limit = Number(budgetRow.monthly_limit || 0);
  const spent = Number(Number(spentAmount || 0).toFixed(2));
  const remaining = Number((limit - spent).toFixed(2));
  const usedPct = limit > 0 ? Number(((spent / limit) * 100).toFixed(1)) : 0;

  const dailyBurnRate = Number((spent / Math.max(1, daysElapsed)).toFixed(2));
  const projectedTotal = isPast
    ? spent
    : Number((dailyBurnRate * totalDays).toFixed(2));
  const projectedOvershoot = Number(Math.max(0, projectedTotal - limit).toFixed(2));
  const dailySafeSpend =
    daysRemaining > 0 ? Number((Math.max(0, remaining) / daysRemaining).toFixed(2)) : 0;

  const threshold = Number(budgetRow.alert_threshold_pct || 80);
  let paceStatus = 'on_track';
  if (spent >= limit && limit > 0) {
    paceStatus = 'exceeded';
  } else if (usedPct >= threshold) {
    paceStatus = 'pace_warning';
  } else if (usedPct >= 50) {
    paceStatus = 'approaching';
  }

  return {
    id: budgetRow.id,
    user_id: budgetRow.user_id,
    category: String(budgetRow.category || 'other').toLowerCase(),
    period_type: periodType,
    budget_month: periodVal,
    monthly_limit: limit,
    alert_threshold_pct: threshold,
    is_custom_override: Boolean(budgetRow.is_custom_override),
    notes: budgetRow.notes || '',
    spent_amount: spent,
    remaining_amount: remaining,
    used_pct: usedPct,
    daily_burn_rate: dailyBurnRate,
    projected_total: projectedTotal,
    projected_overshoot: projectedOvershoot,
    daily_safe_spend: dailySafeSpend,
    days_in_month: totalDays,
    days_elapsed: daysElapsed,
    days_remaining: daysRemaining,
    pace_status: paceStatus,
    created_at: budgetRow.created_at,
    updated_at: budgetRow.updated_at,
  };
}

// 1b. 计算用户指定时间范围或全量总收入（用于限制预算默认不可超过总收入，除非开启 Custom 超额模式）
async function getUserTotalIncome(userId, { startDate = '', endDate = '' } = {}) {
  const params = [userId];
  const conds = ['user_id = $1'];
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    params.push(startDate);
    conds.push(`date >= $${params.length}::date`);
  }
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    params.push(endDate);
    conds.push(`date <= $${params.length}::date`);
  }
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_amount END), 0)::numeric(12,2) AS total_income
     FROM income_records
     WHERE ${conds.join(' AND ')}`,
    params
  );
  return Number(rows[0]?.total_income || 0);
}

// 2. 查询用户全部或指定周期/日期范围预算并关联实时支出与总收入数据
async function listBudgetsWithProgress(userId, periodOrOpts = '') {
  let periodTypeFilter = 'all';
  let periodValueFilter = '';
  let startDateFilter = '';
  let endDateFilter = '';

  if (typeof periodOrOpts === 'string') {
    if (periodOrOpts) {
      periodTypeFilter = inferPeriodType(periodOrOpts);
      periodValueFilter = periodOrOpts;
    }
  } else if (periodOrOpts && typeof periodOrOpts === 'object') {
    periodTypeFilter = periodOrOpts.periodType || 'all';
    periodValueFilter = periodOrOpts.month || periodOrOpts.periodValue || '';
    startDateFilter = periodOrOpts.startDate || '';
    endDateFilter = periodOrOpts.endDate || '';
  }

  const params = [userId];
  const conds = ['user_id = $1'];
  if (periodTypeFilter && periodTypeFilter !== 'all') {
    params.push(periodTypeFilter);
    conds.push(`period_type = $${params.length}`);
  }
  if (periodValueFilter) {
    params.push(periodValueFilter);
    conds.push(`budget_month = $${params.length}`);
  }

  const [{ rows: rawBudgetRows }, totalIncomeAll, periodIncome] = await Promise.all([
    pool.query(
      `SELECT * FROM budgets WHERE ${conds.join(' AND ')} ORDER BY period_type ASC, budget_month DESC, category ASC`,
      params
    ),
    getUserTotalIncome(userId),
    startDateFilter || endDateFilter
      ? getUserTotalIncome(userId, { startDate: startDateFilter, endDate: endDateFilter })
      : Promise.resolve(null),
  ]);

  // 若传入了 From ~ To 日期筛选，按周期区间与 [startDateFilter, endDateFilter] 重叠过滤
  const budgetRows = rawBudgetRows.filter((row) => {
    if (!startDateFilter && !endDateFilter) return true;
    const pType = inferPeriodType(row.budget_month, row.period_type);
    const range = periodToDateRange(pType, row.budget_month);
    if (startDateFilter && range.endExclusive <= startDateFilter) return false;
    if (endDateFilter && range.start > endDateFilter) return false;
    return true;
  });

  // 按不同的 (start, endExclusive) 周期分组聚合支出，避免 N+1 查询
  const rangeGroups = new Map();
  for (const row of budgetRows) {
    const pType = inferPeriodType(row.budget_month, row.period_type);
    const range = periodToDateRange(pType, row.budget_month);
    const key = `${range.start}|${range.endExclusive}`;
    if (!rangeGroups.has(key)) {
      rangeGroups.set(key, { start: range.start, endExclusive: range.endExclusive, spentMap: new Map(), totalAll: 0 });
    }
  }

  await Promise.all(
    Array.from(rangeGroups.values()).map(async (grp) => {
      const { rows } = await pool.query(
        `SELECT LOWER(category) AS category,
                COALESCE(SUM(CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_price END), 0)::numeric(12,2) AS spent
         FROM expense_record
         WHERE user_id = $1 AND date >= $2::date AND date < $3::date
         GROUP BY LOWER(category)`,
        [userId, grp.start, grp.endExclusive]
      );
      for (const r of rows) {
        const val = Number(r.spent || 0);
        grp.spentMap.set(r.category, val);
        grp.totalAll += val;
      }
    })
  );

  // 若存在与 Trip Group 关联的预算，直接按对应 trip_group_expenses 计算实时花费
  const tripIds = budgetRows.map((b) => b.trip_group_id).filter(Boolean);
  const tripSpendMap = new Map();
  if (tripIds.length > 0) {
    const { rows: tRows } = await pool.query(
      `SELECT group_id,
              COALESCE(SUM(CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE amount END), 0)::numeric(12,2) AS spent
       FROM trip_group_expenses
       WHERE group_id = ANY($1::uuid[])
       GROUP BY group_id`,
      [tripIds]
    );
    for (const r of tRows) {
      tripSpendMap.set(r.group_id, Number(r.spent || 0));
    }
  }

  const items = budgetRows.map((b) => {
    if (b.trip_group_id) {
      return {
        ...computeBudgetMetrics(b, tripSpendMap.get(b.trip_group_id) || 0),
        trip_group_id: b.trip_group_id,
      };
    }
    const pType = inferPeriodType(b.budget_month, b.period_type);
    const range = periodToDateRange(pType, b.budget_month);
    const grp = rangeGroups.get(`${range.start}|${range.endExclusive}`);
    const cat = String(b.category || '').toLowerCase();
    const spent = cat === 'all' ? (grp?.totalAll || 0) : (grp?.spentMap.get(cat) || 0);
    return computeBudgetMetrics(b, spent);
  });

  const totalBudget = Number(items.reduce((s, x) => s + x.monthly_limit, 0).toFixed(2));
  const totalSpent = Number(items.reduce((s, x) => s + x.spent_amount, 0).toFixed(2));
  const totalOverBudget = Number(
    items.reduce((s, x) => s + Math.max(0, x.spent_amount - x.monthly_limit), 0).toFixed(2)
  );
  const alertsCount = items.filter((x) => x.pace_status === 'pace_warning' || x.pace_status === 'exceeded').length;

  const effectiveIncome = periodIncome !== null && periodIncome > 0 ? periodIncome : totalIncomeAll;

  return {
    budget_month: periodValueFilter || getCurrentMonthStr(),
    period_type: periodTypeFilter,
    budgets: items,
    summary: {
      total_budget: totalBudget,
      total_spent: totalSpent,
      total_remaining: Number(Math.max(0, totalBudget - totalSpent).toFixed(2)),
      total_over_budget: totalOverBudget,
      overall_used_pct: totalBudget > 0 ? Number(((totalSpent / totalBudget) * 100).toFixed(1)) : 0,
      alerts_count: alertsCount,
      total_income: effectiveIncome,
      income_remaining_for_budget: Number(Math.max(0, effectiveIncome - totalBudget).toFixed(2)),
    },
  };
}

// 3. 新增或更新预算（支持 daily / monthly / yearly，默认不可超过用户总收入，勾选 Custom 超额模式可突破限制）
async function upsertBudget(userId, data) {
  const periodType = inferPeriodType(data.budget_month, data.period_type);
  const periodVal = data.budget_month || getCurrentPeriodValue(periodType);
  const cat = String(data.category || 'other').trim().toLowerCase();
  const limit = Number(data.monthly_limit);
  const isCustomOverride = Boolean(data.is_custom_override);

  if (!isCustomOverride) {
    const totalIncome = await getUserTotalIncome(userId);
    const { rows: existingSumRows } = await pool.query(
      `SELECT COALESCE(SUM(monthly_limit), 0)::numeric(12,2) AS other_total
       FROM budgets
       WHERE user_id = $1 AND period_type = $2 AND budget_month = $3 AND LOWER(category) <> $4`,
      [userId, periodType, periodVal, cat]
    );
    const otherTotal = Number(existingSumRows[0]?.other_total || 0);
    if (totalIncome > 0 && otherTotal + limit > totalIncome + 0.001) {
      const err = new Error(
        `Budget total (MYR ${(otherTotal + limit).toFixed(2)}) exceeds your Total Income (MYR ${totalIncome.toFixed(2)}). Enable "Custom Budget (Allow Exceeding Income)" if you want to set a higher limit.`
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const { rows } = await pool.query(
    `INSERT INTO budgets (user_id, category, period_type, budget_month, monthly_limit, alert_threshold_pct, is_custom_override, last_alert_level, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'none', $8)
     ON CONFLICT (user_id, category, period_type, budget_month) DO UPDATE
     SET monthly_limit = EXCLUDED.monthly_limit,
         alert_threshold_pct = EXCLUDED.alert_threshold_pct,
         is_custom_override = EXCLUDED.is_custom_override,
         last_alert_level = 'none',
         notes = EXCLUDED.notes,
         updated_at = NOW()
     RETURNING *`,
    [userId, cat, periodType, periodVal, limit, Number(data.alert_threshold_pct || 80), isCustomOverride, data.notes || '']
  );
  return rows[0];
}

// 4. 按 ID 更新单条预算
async function updateBudgetById(budgetId, userId, data) {
  const existingRes = await pool.query('SELECT * FROM budgets WHERE id = $1 AND user_id = $2 LIMIT 1', [budgetId, userId]);
  const existing = existingRes.rows[0];
  if (!existing) return null;

  const nextLimit = data.monthly_limit !== undefined ? Number(data.monthly_limit) : Number(existing.monthly_limit);
  const nextCustom = data.is_custom_override !== undefined ? Boolean(data.is_custom_override) : Boolean(existing.is_custom_override);
  const nextPeriodType = data.period_type || existing.period_type;
  const nextMonth = data.budget_month || existing.budget_month;

  if (!nextCustom) {
    const totalIncome = await getUserTotalIncome(userId);
    const { rows: otherRows } = await pool.query(
      `SELECT COALESCE(SUM(monthly_limit), 0)::numeric(12,2) AS other_total
       FROM budgets
       WHERE user_id = $1 AND period_type = $2 AND budget_month = $3 AND id <> $4`,
      [userId, nextPeriodType, nextMonth, budgetId]
    );
    const otherTotal = Number(otherRows[0]?.other_total || 0);
    if (totalIncome > 0 && otherTotal + nextLimit > totalIncome + 0.001) {
      const err = new Error(
        `Budget total (MYR ${(otherTotal + nextLimit).toFixed(2)}) exceeds your Total Income (MYR ${totalIncome.toFixed(2)}). Enable "Custom Budget (Allow Exceeding Income)" to override.`
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const { rows } = await pool.query(
    `UPDATE budgets
     SET category = COALESCE($1, category),
         period_type = COALESCE($2, period_type),
         budget_month = COALESCE($3, budget_month),
         monthly_limit = COALESCE($4, monthly_limit),
         alert_threshold_pct = COALESCE($5, alert_threshold_pct),
         is_custom_override = COALESCE($6, is_custom_override),
         last_alert_level = 'none',
         notes = COALESCE($7, notes),
         updated_at = NOW()
     WHERE id = $8 AND user_id = $9
     RETURNING *`,
    [
      data.category ? String(data.category).toLowerCase() : null,
      data.period_type || null,
      data.budget_month || null,
      data.monthly_limit !== undefined ? Number(data.monthly_limit) : null,
      data.alert_threshold_pct !== undefined ? Number(data.alert_threshold_pct) : null,
      data.is_custom_override !== undefined ? Boolean(data.is_custom_override) : null,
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

// 6. 自动评估某用户的日/月/年预算并推送系统预警通知
async function evaluateBudgetPaceAlerts(userId, dateOrPeriod = '') {
  const clean = String(dateOrPeriod || '').trim();
  const targetPeriods = new Set();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    targetPeriods.add(clean);
    targetPeriods.add(clean.slice(0, 7));
    targetPeriods.add(clean.slice(0, 4));
  } else if (/^\d{4}-\d{2}$/.test(clean)) {
    targetPeriods.add(clean);
    targetPeriods.add(clean.slice(0, 4));
  } else if (/^\d{4}$/.test(clean)) {
    targetPeriods.add(clean);
  } else {
    targetPeriods.add(getCurrentPeriodValue('daily'));
    targetPeriods.add(getCurrentPeriodValue('monthly'));
    targetPeriods.add(getCurrentPeriodValue('yearly'));
  }

  const data = await listBudgetsWithProgress(userId, { periodType: 'all' });
  const triggered = [];

  for (const b of data.budgets) {
    if (!targetPeriods.has(b.budget_month)) continue;
    if (b.pace_status !== 'exceeded' && b.pace_status !== 'pace_warning') continue;

    const currentRowRes = await pool.query(
      'SELECT last_alert_level FROM budgets WHERE id = $1 LIMIT 1',
      [b.id]
    );
    const prevLevel = currentRowRes.rows[0]?.last_alert_level || 'none';
    const nextLevel = b.pace_status === 'exceeded' ? 'exceeded' : 'warning';

    if (prevLevel === nextLevel || (prevLevel === 'exceeded' && nextLevel === 'warning')) {
      continue;
    }

    const periodLabel = b.period_type === 'daily' ? 'Daily' : b.period_type === 'yearly' ? 'Yearly' : 'Monthly';
    const title =
      nextLevel === 'exceeded'
        ? `${periodLabel} Budget Exceeded: ${b.category.toUpperCase()} (${b.used_pct}%)`
        : `${periodLabel} Budget Alert: ${b.category.toUpperCase()} (${b.used_pct}%)`;
    const msg =
      nextLevel === 'exceeded'
        ? `Your ${b.category} spending reached RM ${b.spent_amount.toFixed(2)} against your RM ${b.monthly_limit.toFixed(2)} ${periodLabel.toLowerCase()} limit (${b.budget_month}).`
        : `Your ${b.category} spending reached ${b.used_pct}% (RM ${b.spent_amount.toFixed(2)} / RM ${b.monthly_limit.toFixed(2)}) of your ${periodLabel.toLowerCase()} limit (${b.budget_month}).`;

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
    triggered.push({ budgetId: b.id, category: b.category, periodType: b.period_type, level: nextLevel });
  }
  return triggered;
}

module.exports = {
  getCurrentMonthStr,
  getCurrentPeriodValue,
  computeBudgetMetrics,
  listBudgetsWithProgress,
  upsertBudget,
  updateBudgetById,
  deleteBudgetById,
  evaluateBudgetPaceAlerts,
};
