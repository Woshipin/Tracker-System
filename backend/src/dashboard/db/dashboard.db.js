/**
 * 文件说明：仪表盘统计数据库查询层（100% 实时读取 PostgreSQL，统一按本位币 MYR 折算金额聚合，索引友好范围过滤，支持百万级分页）
 */

const pool = require('../../config/db');
const { formatPgDate, assertValidDateFilters, monthToDateRange } = require('../../middleware/security');

async function getDashboardData(userId, filters = {}) {
  const { year = '', month = '', startDate = '', endDate = '', page = 1, limit = 25 } = filters;
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;

  // 1. 校验日期参数并构造命中复合 B-tree 索引的日期区间条件（避免 EXTRACT/TO_CHAR 全表扫描）
  const cleanMonth = String(month || '').trim();
  const normalizedMonth =
    cleanMonth && /^\d{1,2}$/.test(cleanMonth) && /^\d{4}$/.test(String(year || '').trim())
      ? `${String(year).trim()}-${cleanMonth.padStart(2, '0')}`
      : cleanMonth.includes('-')
      ? cleanMonth
      : '';

  assertValidDateFilters({
    year: String(year || '').trim(),
    month: normalizedMonth,
    startDate: String(startDate || '').trim(),
    endDate: String(endDate || '').trim(),
  });

  const buildDateWhere = (col, paramsArr) => {
    const conds = [];
    if (normalizedMonth) {
      const range = monthToDateRange(normalizedMonth);
      if (range) {
        paramsArr.push(range.start, range.endExclusive);
        conds.push(`${col} >= $${paramsArr.length - 1}::date AND ${col} < $${paramsArr.length}::date`);
      }
    } else if (year && /^\d{4}$/.test(String(year).trim())) {
      const y = Number(year);
      paramsArr.push(`${y}-01-01`, `${y + 1}-01-01`);
      conds.push(`${col} >= $${paramsArr.length - 1}::date AND ${col} < $${paramsArr.length}::date`);
    }
    if (startDate) {
      paramsArr.push(String(startDate).trim());
      conds.push(`${col} >= $${paramsArr.length}::date`);
    }
    if (endDate) {
      paramsArr.push(String(endDate).trim());
      conds.push(`${col} <= $${paramsArr.length}::date`);
    }
    return conds.length ? ` AND ${conds.join(' AND ')}` : '';
  };

  const incParams = [userId];
  const incFilter = buildDateWhere('income_date', incParams);
  const expParams = [userId];
  const expFilter = buildDateWhere('expense_date', expParams);

  // 统一采用本位币 MYR 折算列（base_amount_myr）汇总，保证 SGD/USD 等多币种记录与预算、税务报表 100% 口径一致
  const expMyrExpr = 'CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_price END';
  const incMyrExpr = 'CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_amount END';

  // 2. 并行执行全部实时统计 SQL
  const [
    totalsIncomeRes,
    totalsExpenseRes,
    pendingSplitsRes,
    overdueSplitsRes,
    categoryRes,
    monthlyExpenseRes,
    monthlyIncomeRes,
    recentCountRes,
    recentActivityRes,
  ] = await Promise.all([
    pool.query(`SELECT COALESCE(SUM(${incMyrExpr}), 0)::numeric AS total FROM income_records WHERE user_id = $1${incFilter}`, incParams),
    pool.query(`SELECT COALESCE(SUM(${expMyrExpr}), 0)::numeric AS total FROM expenses WHERE user_id = $1${expFilter}`, expParams),
    pool.query(
      "SELECT COUNT(*)::int AS count, COALESCE(SUM(total_price), 0)::numeric AS total FROM expense_splits WHERE owner_user_id = $1 AND LOWER(status) = 'unpaid'",
      [userId]
    ),
    pool.query(
      "SELECT COUNT(*)::int AS count FROM expense_splits WHERE (owner_user_id = $1 OR friend_user_id = $1) AND LOWER(status) = 'unpaid' AND created_at <= (NOW() - INTERVAL '7 days')",
      [userId]
    ),
    pool.query(
      `SELECT category, COALESCE(SUM(${expMyrExpr}), 0)::numeric AS total
       FROM expenses WHERE user_id = $1${expFilter}
       GROUP BY category ORDER BY total DESC LIMIT 8`,
      expParams
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('month', expense_date), 'YYYY-MM') AS ym,
              TO_CHAR(DATE_TRUNC('month', expense_date), 'Mon') AS label,
              COALESCE(SUM(${expMyrExpr}), 0)::numeric AS total
       FROM expenses
       WHERE user_id = $1 AND expense_date >= (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months')::date
       GROUP BY 1, 2 ORDER BY 1 ASC`,
      [userId]
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('month', income_date), 'YYYY-MM') AS ym,
              TO_CHAR(DATE_TRUNC('month', income_date), 'Mon') AS label,
              COALESCE(SUM(${incMyrExpr}), 0)::numeric AS total
       FROM income_records
       WHERE user_id = $1 AND income_date >= (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months')::date
       GROUP BY 1, 2 ORDER BY 1 ASC`,
      [userId]
    ),
    pool.query(
      `SELECT (
         (SELECT COUNT(*)::bigint FROM expenses WHERE user_id = $1) +
         (SELECT COUNT(*)::bigint FROM income_records WHERE user_id = $1)
       ) AS total`,
      [userId]
    ),
    pool.query(
      `SELECT id, 'Expense' AS record_type, items_name AS title, category, (${expMyrExpr}) AS amount,
              expense_date AS record_date, source AS entry_source, created_at
       FROM expenses WHERE user_id = $1
       UNION ALL
       SELECT id, 'Income' AS record_type, income_name AS title, category, (${incMyrExpr}) AS amount,
              income_date AS record_date, source AS entry_source, created_at
       FROM income_records WHERE user_id = $1
       ORDER BY record_date DESC, created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, safeLimit, offset]
    ),
  ]);

  const totalIncome = Number(Number(totalsIncomeRes.rows[0].total || 0).toFixed(2));
  const totalExpense = Number(Number(totalsExpenseRes.rows[0].total || 0).toFixed(2));
  const netCashFlow = Number((totalIncome - totalExpense).toFixed(2));

  // 3. 构造最近 6 个月趋势序列
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short' });
    months.push({ ym, label, income: 0, expense: 0 });
  }
  const monthMap = new Map(months.map((m) => [m.ym, m]));
  for (const r of monthlyIncomeRes.rows) {
    if (monthMap.has(r.ym)) monthMap.get(r.ym).income = Number(r.total);
  }
  for (const r of monthlyExpenseRes.rows) {
    if (monthMap.has(r.ym)) monthMap.get(r.ym).expense = Number(r.total);
  }

  const recentTotal = Number(recentCountRes.rows[0]?.total || 0);

  return {
    kpis: {
      totalIncome,
      totalExpense,
      netCashFlow,
      savingsRate: totalIncome > 0 ? Number(((netCashFlow / totalIncome) * 100).toFixed(1)) : 0,
      pendingSplitsAmount: Number(pendingSplitsRes.rows[0].total || 0),
      pendingSplitsCount: Number(pendingSplitsRes.rows[0].count || 0),
      overdueSplitsCount: Number(overdueSplitsRes.rows[0].count || 0),
    },
    monthlyTrend: months,
    categoryBreakdown: categoryRes.rows.map((r) => ({
      category: r.category,
      total: Number(r.total),
    })),
    recentActivity: recentActivityRes.rows.map((r) => ({
      id: r.id,
      recordType: r.record_type,
      title: r.title,
      category: r.category,
      amount: Number(r.amount),
      recordDate: formatPgDate(r.record_date),
      entrySource: r.entry_source,
    })),
    recentPagination: {
      total: recentTotal,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(Math.ceil(recentTotal / safeLimit), 1),
    },
  };
}

module.exports = { getDashboardData };
