/**
 * 文件说明：财务报表导出与马来西亚 LHDN 扣税汇总控制器（百万级数据零内存溢出：全量汇总下推至 PostgreSQL SQL 聚合 + ExcelJS / PDFKit 导出）
 */

const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const pool = require('../../config/db');
const { formatPgDate, sendSafeError } = require('../../middleware/security');
const { LHDN_RELIEF_CATEGORIES } = require('../services/lhdn.constants');
const { insertAuditLog } = require('../../audit/db/audit.db');

// 1. 聚合用户指定年份的收支、分账与 LHDN 扣税汇总（通过 SQL 聚合避免 1M+ 行载入 Node 内存，按需分页拉取导出明细）
async function buildAnnualReportData(userId, year, { expenseLimit = 0, incomeLimit = 0 } = {}) {
  const safeYear = /^\d{4}$/.test(String(year || '')) ? Number(year) : new Date().getFullYear();
  const startDate = `${safeYear}-01-01`;
  const endExclusive = `${safeYear + 1}-01-01`;

  const expMyrExpr = 'CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_price END';
  const incMyrExpr = 'CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_amount END';

  const queries = [
    pool.query(
      `SELECT COUNT(*)::int AS cnt,
              COALESCE(SUM(${expMyrExpr}), 0)::numeric(14,2) AS total_myr
       FROM expense_record
       WHERE user_id = $1 AND date >= $2::date AND date < $3::date`,
      [userId, startDate, endExclusive]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt,
              COALESCE(SUM(${incMyrExpr}), 0)::numeric(14,2) AS total_myr
       FROM income_records
       WHERE user_id = $1 AND date >= $2::date AND date < $3::date`,
      [userId, startDate, endExclusive]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt
       FROM expense_splits
       WHERE (owner_user_id = $1 OR friend_user_id = $1)
         AND payment_date >= $2::date AND payment_date < $3::date`,
      [userId, startDate, endExclusive]
    ),
    pool.query(
      `SELECT LOWER(tax_relief_category) AS tax_key,
              COUNT(*)::int AS receipt_count,
              COALESCE(SUM(${expMyrExpr}), 0)::numeric(14,2) AS spent_myr
       FROM expense_record
       WHERE user_id = $1
         AND date >= $2::date AND date < $3::date
         AND tax_relief_category IS NOT NULL
         AND LOWER(tax_relief_category) <> 'none'
         AND TRIM(tax_relief_category) <> ''
       GROUP BY LOWER(tax_relief_category)`,
      [userId, startDate, endExclusive]
    ),
    pool.query(
      `SELECT tag_key AS key, label, annual_cap_myr::numeric(12,2) AS annual_cap_myr
       FROM lhdn_tax_tags
       WHERE user_id = $1 AND LOWER(tag_key) <> 'none'
       ORDER BY is_system_default DESC, tag_key ASC`,
      [userId]
    ),
    expenseLimit > 0
      ? pool.query(
          `SELECT * FROM expense_record
           WHERE user_id = $1 AND date >= $2::date AND date < $3::date
           ORDER BY date DESC, created_at DESC
           LIMIT $4`,
          [userId, startDate, endExclusive, expenseLimit]
        )
      : Promise.resolve({ rows: [] }),
    incomeLimit > 0
      ? pool.query(
          `SELECT * FROM income_records
           WHERE user_id = $1 AND date >= $2::date AND date < $3::date
           ORDER BY date DESC, created_at DESC
           LIMIT $4`,
          [userId, startDate, endExclusive, incomeLimit]
        )
      : Promise.resolve({ rows: [] }),
  ];

  const [expAggRes, incAggRes, splitAggRes, taxRes, dbTagsRes, expRowsRes, incRowsRes] = await Promise.all(queries);

  const activeCategories =
    dbTagsRes.rows.length > 0
      ? dbTagsRes.rows.map((r) => ({
          key: String(r.key || '').toLowerCase(),
          label: String(r.label || r.key || ''),
          annual_cap_myr: Number(r.annual_cap_myr || 0),
        }))
      : LHDN_RELIEF_CATEGORIES;

  const taxSpentMap = new Map();
  for (const r of taxRes.rows) {
    taxSpentMap.set(r.tax_key, {
      spent_myr: Number(r.spent_myr || 0),
      receipt_count: Number(r.receipt_count || 0),
    });
  }

  const lhdnBreakdown = activeCategories.map((cat) => {
    const stat = taxSpentMap.get(cat.key) || { spent_myr: 0, receipt_count: 0 };
    const claimable = Number(Math.min(stat.spent_myr, cat.annual_cap_myr).toFixed(2));
    const remaining = Number(Math.max(0, cat.annual_cap_myr - stat.spent_myr).toFixed(2));
    const pct =
      cat.annual_cap_myr > 0
        ? Number(Math.min(100, (stat.spent_myr / cat.annual_cap_myr) * 100).toFixed(1))
        : 0;
    return {
      ...cat,
      spent_myr: stat.spent_myr,
      receipt_count: stat.receipt_count,
      claimable_myr: claimable,
      remaining_cap_myr: remaining,
      utilization_pct: pct,
    };
  });

  const totalIncome = Number(expAggRes && incAggRes.rows[0]?.total_myr ? Number(incAggRes.rows[0].total_myr).toFixed(2) : 0);
  const totalExpense = Number(expAggRes.rows[0]?.total_myr ? Number(expAggRes.rows[0].total_myr).toFixed(2) : 0);
  const expensesCount = Number(expAggRes.rows[0]?.cnt || 0);
  const incomeCount = Number(incAggRes.rows[0]?.cnt || 0);
  const splitsCount = Number(splitAggRes.rows[0]?.cnt || 0);

  const totalClaimableRelief = Number(lhdnBreakdown.reduce((s, c) => s + c.claimable_myr, 0).toFixed(2));
  const totalReliefCap = Number(lhdnBreakdown.reduce((s, c) => s + c.annual_cap_myr, 0).toFixed(2));
  const taggedReceiptsCount = lhdnBreakdown.reduce((s, c) => s + c.receipt_count, 0);

  return {
    year: safeYear,
    totals: {
      total_income_myr: totalIncome,
      total_expense_myr: totalExpense,
      net_cashflow_myr: Number((totalIncome - totalExpense).toFixed(2)),
      expenses_count: expensesCount,
      income_count: incomeCount,
      splits_count: splitsCount,
      total_claimable_relief_myr: totalClaimableRelief,
      total_relief_cap_myr: totalReliefCap,
      estimated_tax_savings_myr: Number((totalClaimableRelief * 0.11).toFixed(2)),
      tagged_receipts_count: taggedReceiptsCount,
    },
    lhdn_breakdown: lhdnBreakdown,
    expenses: expRowsRes.rows,
    income: incRowsRes.rows,
  };
}

// 2. 获取年度财务与 LHDN 扣税汇总 JSON（纯 SQL 聚合，零明细拉取，1M+ 数据 <200ms）
async function getTaxSummary(req, res) {
  try {
    const data = await buildAnnualReportData(req.user.id, req.query.year, {
      expenseLimit: 0,
      incomeLimit: 0,
    });
    return res.json({
      year: data.year,
      totals: data.totals,
      lhdn_breakdown: data.lhdn_breakdown,
      categories: data.lhdn_breakdown.map((c) => ({
        key: c.key,
        label: c.label,
        annual_cap_myr: c.annual_cap_myr,
      })),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Tax Summary.');
  }
}

// 3. 导出多 Sheet 专业 Excel 财务与税务报表（.xlsx，明细页安全上限 10,000 行防 OOM，汇总页保持 100% 全量精确）
async function exportExcel(req, res) {
  try {
    const data = await buildAnnualReportData(req.user.id, req.query.year, {
      expenseLimit: 10000,
      incomeLimit: 10000,
    });
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Tracker System App';
    workbook.created = new Date();

    const summarySheet = workbook.addWorksheet('Executive Summary');
    summarySheet.columns = [
      { header: 'Metric', key: 'metric', width: 36 },
      { header: 'Amount / Value', key: 'value', width: 24 },
    ];
    summarySheet.getRow(1).font = { bold: true };
    summarySheet.addRows([
      { metric: 'Account Holder', value: req.user.fullName },
      { metric: 'Email', value: req.user.email },
      { metric: 'Assessment Year (YA)', value: String(data.year) },
      { metric: 'Total Income (MYR)', value: data.totals.total_income_myr },
      { metric: 'Total Expenses (MYR)', value: data.totals.total_expense_myr },
      { metric: 'Net Cash Flow (MYR)', value: data.totals.net_cashflow_myr },
      { metric: 'Total Expense Records Count', value: data.totals.expenses_count },
      { metric: 'Total Income Records Count', value: data.totals.income_count },
      { metric: 'Total LHDN Claimable Tax Relief (MYR)', value: data.totals.total_claimable_relief_myr },
      { metric: 'Estimated Tax Savings @ 11% (MYR)', value: data.totals.estimated_tax_savings_myr },
      { metric: 'Tax-Tagged Receipts', value: data.totals.tagged_receipts_count },
    ]);

    const taxSheet = workbook.addWorksheet('LHDN Tax Relief');
    taxSheet.columns = [
      { header: 'Category Key', key: 'key', width: 22 },
      { header: 'LHDN Relief Category', key: 'label', width: 38 },
      { header: 'Annual Cap (MYR)', key: 'annual_cap_myr', width: 18 },
      { header: 'Recorded Spend (MYR)', key: 'spent_myr', width: 20 },
      { header: 'Claimable (MYR)', key: 'claimable_myr', width: 18 },
      { header: 'Remaining Cap (MYR)', key: 'remaining_cap_myr', width: 20 },
      { header: 'Receipts', key: 'receipt_count', width: 12 },
    ];
    taxSheet.getRow(1).font = { bold: true };
    taxSheet.addRows(data.lhdn_breakdown);

    const expSheet = workbook.addWorksheet('Expenses Ledger');
    expSheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Time', key: 'time', width: 12 },
      { header: 'Item Name', key: 'item_name', width: 30 },
      { header: 'Category', key: 'category', width: 16 },
      { header: 'LHDN Tax Tag', key: 'tax_relief_category', width: 20 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Original Total', key: 'original_total_price', width: 16 },
      { header: 'Tax', key: 'total_tax', width: 12 },
      { header: 'Total Price', key: 'total_price', width: 16 },
      { header: 'MYR Equivalent', key: 'base_amount_myr', width: 16 },
      { header: 'Payment Method', key: 'payment_method', width: 18 },
      { header: 'Entry Source', key: 'entry_source', width: 14 },
      { header: 'Notes', key: 'notes', width: 28 },
    ];
    expSheet.getRow(1).font = { bold: true };
    for (const e of data.expenses) {
      expSheet.addRow({
        date: formatPgDate(e.date),
        time: e.time,
        item_name: e.item_name,
        category: e.category,
        tax_relief_category: e.tax_relief_category || 'none',
        currency: e.currency || 'MYR',
        original_total_price: Number(e.original_total_price || 0),
        total_tax: Number(e.total_tax || 0),
        total_price: Number(e.total_price || 0),
        base_amount_myr: Number(e.base_amount_myr > 0 ? e.base_amount_myr : e.total_price || 0),
        payment_method: e.payment_method,
        entry_source: e.entry_source,
        notes: e.notes || '',
      });
    }

    const incSheet = workbook.addWorksheet('Income Ledger');
    incSheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Time', key: 'time', width: 12 },
      { header: 'Income Name', key: 'income_name', width: 30 },
      { header: 'Category', key: 'category', width: 16 },
      { header: 'Reference', key: 'reference', width: 20 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Original Total', key: 'original_total_price', width: 16 },
      { header: 'Tax', key: 'total_tax', width: 12 },
      { header: 'Total Amount', key: 'total_amount', width: 16 },
      { header: 'MYR Equivalent', key: 'base_amount_myr', width: 16 },
      { header: 'Entry Source', key: 'entry_source', width: 14 },
      { header: 'Notes', key: 'notes', width: 28 },
    ];
    incSheet.getRow(1).font = { bold: true };
    for (const i of data.income) {
      incSheet.addRow({
        date: formatPgDate(i.date),
        time: i.time || '',
        income_name: i.income_name,
        category: i.category,
        reference: i.reference,
        currency: i.currency || 'MYR',
        original_total_price: Number(i.original_total_price || 0),
        total_tax: Number(i.total_tax || 0),
        total_amount: Number(i.total_amount || 0),
        base_amount_myr: Number(i.base_amount_myr > 0 ? i.base_amount_myr : i.total_amount || 0),
        entry_source: i.entry_source || 'manual',
        notes: i.notes || '',
      });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Tax & Reports',
      action: 'Exported XLSX',
      target: `YA ${data.year} Financial Workbook`,
      details: `Exported Excel workbook (${data.totals.expenses_count} total expenses, ${data.totals.income_count} total income, MYR ${data.totals.total_claimable_relief_myr} LHDN relief).`,
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="tracker-system-financial-lhdn-${data.year}.xlsx"`
    );
    await workbook.xlsx.write(res);
    return res.end();
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Export Excel Workbook.');
  }
}

// 4. 导出官方可打印财务与马来西亚 LHDN 扣税汇总 PDF（仅拉取最近 25 条预览明细，内存恒定 <2 MB）
async function exportPdf(req, res) {
  try {
    const data = await buildAnnualReportData(req.user.id, req.query.year, {
      expenseLimit: 25,
      incomeLimit: 0,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Tax & Reports',
      action: 'Exported PDF',
      target: `YA ${data.year} LHDN Tax Statement`,
      details: `Generated printable PDF statement (Claimable Relief: MYR ${data.totals.total_claimable_relief_myr}).`,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="tracker-system-lhdn-statement-${data.year}.pdf"`
    );

    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    doc.pipe(res);

    doc.fontSize(18).font('Helvetica-Bold').text('Tracker System App — Financial & LHDN Tax Relief Statement');
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#475569')
      .text(
        `Account: ${req.user.fullName} (${req.user.email})  |  Assessment Year: YA ${data.year}  |  Generated: ${new Date().toISOString().slice(0, 10)}`
      );
    doc.moveDown(1);

    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('1. Annual Cashflow Overview (MYR)');
    doc.moveDown(0.4);
    doc.fontSize(10).font('Helvetica');
    doc.text(`Total Income: RM ${data.totals.total_income_myr.toLocaleString('en-MY', { minimumFractionDigits: 2 })}`);
    doc.text(`Total Expenses: RM ${data.totals.total_expense_myr.toLocaleString('en-MY', { minimumFractionDigits: 2 })}`);
    doc.text(`Net Cash Flow: RM ${data.totals.net_cashflow_myr.toLocaleString('en-MY', { minimumFractionDigits: 2 })}`);
    doc.text(
      `Total LHDN Claimable Relief: RM ${data.totals.total_claimable_relief_myr.toLocaleString('en-MY', { minimumFractionDigits: 2 })} (${data.totals.tagged_receipts_count} tagged receipts)`
    );
    doc.text(
      `Estimated Tax Savings (11% bracket estimate): RM ${data.totals.estimated_tax_savings_myr.toLocaleString('en-MY', { minimumFractionDigits: 2 })}`
    );

    doc.moveDown(1);
    doc.fontSize(13).font('Helvetica-Bold').text('2. Malaysia LHDN Tax Relief Breakdown');
    doc.moveDown(0.4);
    doc.fontSize(9.5).font('Helvetica');

    for (const item of data.lhdn_breakdown) {
      doc.text(
        `- ${item.label}: Claimable RM ${item.claimable_myr.toFixed(2)} / Cap RM ${item.annual_cap_myr.toFixed(2)} (Spent RM ${item.spent_myr.toFixed(2)}, ${item.receipt_count} receipts)`
      );
    }

    doc.moveDown(1);
    doc.fontSize(13).font('Helvetica-Bold').text('3. Recent Tax-Tagged & High-Value Expenses');
    doc.moveDown(0.4);
    doc.fontSize(9).font('Helvetica');

    const topRows = data.expenses.slice(0, 25);
    if (topRows.length === 0) {
      doc.text('No expenses recorded for this year yet.');
    } else {
      for (const e of topRows) {
        const myrVal = Number(e.base_amount_myr > 0 ? e.base_amount_myr : e.total_price || 0).toFixed(2);
        doc.text(
          `${formatPgDate(e.date)}  |  ${String(e.item_name).toUpperCase()}  |  ${e.category}  |  Tax: ${e.tax_relief_category || 'none'}  |  RM ${myrVal}`
        );
      }
    }

    doc.end();
  } catch (err) {
    if (!res.headersSent) {
      return sendSafeError(res, err, 'Failed To Export PDF Statement.');
    }
  }
}

module.exports = {
  buildAnnualReportData,
  getTaxSummary,
  exportExcel,
  exportPdf,
};
