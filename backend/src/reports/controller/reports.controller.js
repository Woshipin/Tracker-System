/**
 * 文件说明：财务报表导出与马来西亚 LHDN 扣税汇总控制器（免费开源 ExcelJS 生成 .xlsx + PDFKit 生成税务 PDF）
 */

const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const pool = require('../../config/db');
const { formatPgDate } = require('../../middleware/security');
const { LHDN_RELIEF_CATEGORIES } = require('../services/lhdn.constants');
const { insertAuditLog } = require('../../audit/db/audit.db');

// 1. 聚合用户指定年份的收支、分账与 LHDN 扣税明细数据
async function buildAnnualReportData(userId, year) {
  const safeYear = /^\d{4}$/.test(String(year || '')) ? Number(year) : new Date().getFullYear();
  const startDate = `${safeYear}-01-01`;
  const endDate = `${safeYear}-12-31`;

  const [expRes, incRes, splitRes, taxRes] = await Promise.all([
    pool.query(
      `SELECT * FROM expenses
       WHERE user_id = $1 AND expense_date >= $2::date AND expense_date <= $3::date
       ORDER BY expense_date DESC, created_at DESC`,
      [userId, startDate, endDate]
    ),
    pool.query(
      `SELECT * FROM income_records
       WHERE user_id = $1 AND income_date >= $2::date AND income_date <= $3::date
       ORDER BY income_date DESC, created_at DESC`,
      [userId, startDate, endDate]
    ),
    pool.query(
      `SELECT * FROM expense_splits
       WHERE (owner_user_id = $1 OR friend_user_id = $1)
         AND payment_date >= $2::date AND payment_date <= $3::date
       ORDER BY created_at DESC`,
      [userId, startDate, endDate]
    ),
    pool.query(
      `SELECT LOWER(tax_relief_category) AS tax_key,
              COUNT(*)::int AS receipt_count,
              COALESCE(SUM(CASE WHEN base_amount_myr > 0 THEN base_amount_myr ELSE total_price END), 0)::numeric(12,2) AS spent_myr
       FROM expenses
       WHERE user_id = $1
         AND expense_date >= $2::date AND expense_date <= $3::date
         AND tax_relief_category IS NOT NULL
         AND LOWER(tax_relief_category) <> 'none'
         AND TRIM(tax_relief_category) <> ''
       GROUP BY LOWER(tax_relief_category)`,
      [userId, startDate, endDate]
    ),
  ]);

  const taxSpentMap = new Map();
  for (const r of taxRes.rows) {
    taxSpentMap.set(r.tax_key, {
      spent_myr: Number(r.spent_myr || 0),
      receipt_count: Number(r.receipt_count || 0),
    });
  }

  const lhdnBreakdown = LHDN_RELIEF_CATEGORIES.map((cat) => {
    const stat = taxSpentMap.get(cat.key) || { spent_myr: 0, receipt_count: 0 };
    const claimable = Number(Math.min(stat.spent_myr, cat.annual_cap_myr).toFixed(2));
    const remaining = Number(Math.max(0, cat.annual_cap_myr - stat.spent_myr).toFixed(2));
    const pct = cat.annual_cap_myr > 0 ? Number(Math.min(100, (stat.spent_myr / cat.annual_cap_myr) * 100).toFixed(1)) : 0;
    return {
      ...cat,
      spent_myr: stat.spent_myr,
      receipt_count: stat.receipt_count,
      claimable_myr: claimable,
      remaining_cap_myr: remaining,
      utilization_pct: pct,
    };
  });

  const totalIncome = Number(
    incRes.rows
      .reduce((s, r) => s + Number(r.base_amount_myr > 0 ? r.base_amount_myr : r.total_amount || 0), 0)
      .toFixed(2)
  );
  const totalExpense = Number(
    expRes.rows
      .reduce((s, r) => s + Number(r.base_amount_myr > 0 ? r.base_amount_myr : r.total_price || 0), 0)
      .toFixed(2)
  );
  const totalClaimableRelief = Number(lhdnBreakdown.reduce((s, c) => s + c.claimable_myr, 0).toFixed(2));
  const totalReliefCap = Number(lhdnBreakdown.reduce((s, c) => s + c.annual_cap_myr, 0).toFixed(2));
  const taggedReceiptsCount = lhdnBreakdown.reduce((s, c) => s + c.receipt_count, 0);

  return {
    year: safeYear,
    totals: {
      total_income_myr: totalIncome,
      total_expense_myr: totalExpense,
      net_cashflow_myr: Number((totalIncome - totalExpense).toFixed(2)),
      expenses_count: expRes.rows.length,
      income_count: incRes.rows.length,
      splits_count: splitRes.rows.length,
      total_claimable_relief_myr: totalClaimableRelief,
      total_relief_cap_myr: totalReliefCap,
      estimated_tax_savings_myr: Number((totalClaimableRelief * 0.11).toFixed(2)),
      tagged_receipts_count: taggedReceiptsCount,
    },
    lhdn_breakdown: lhdnBreakdown,
    expenses: expRes.rows,
    income: incRes.rows,
    splits: splitRes.rows,
  };
}

// 2. 获取年度财务与 LHDN 扣税汇总 JSON
async function getTaxSummary(req, res) {
  try {
    const data = await buildAnnualReportData(req.user.id, req.query.year);
    return res.json({
      year: data.year,
      totals: data.totals,
      lhdn_breakdown: data.lhdn_breakdown,
      categories: LHDN_RELIEF_CATEGORIES,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// 3. 导出多 Sheet 专业 Excel 财务与税务报表（.xlsx）
async function exportExcel(req, res) {
  try {
    const data = await buildAnnualReportData(req.user.id, req.query.year);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Tracker System App';
    workbook.created = new Date();

    // Sheet 1: Executive Summary
    const summarySheet = workbook.addWorksheet('Executive Summary');
    summarySheet.columns = [
      { header: 'Metric', key: 'metric', width: 34 },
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
      { metric: 'Total LHDN Claimable Tax Relief (MYR)', value: data.totals.total_claimable_relief_myr },
      { metric: 'Estimated Tax Savings @ 11% (MYR)', value: data.totals.estimated_tax_savings_myr },
      { metric: 'Tax-Tagged Receipts', value: data.totals.tagged_receipts_count },
    ]);

    // Sheet 2: LHDN Tax Relief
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

    // Sheet 3: Expenses Ledger
    const expSheet = workbook.addWorksheet('Expenses Ledger');
    expSheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Time', key: 'time', width: 12 },
      { header: 'Items Name', key: 'items_name', width: 30 },
      { header: 'Category', key: 'category', width: 16 },
      { header: 'LHDN Tax Tag', key: 'tax_relief_category', width: 20 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Original Total', key: 'original_total_price', width: 16 },
      { header: 'Tax', key: 'total_tax', width: 12 },
      { header: 'Total Price', key: 'total_price', width: 16 },
      { header: 'MYR Equivalent', key: 'base_amount_myr', width: 16 },
      { header: 'Payment Method', key: 'payment_method', width: 18 },
      { header: 'Source', key: 'source', width: 14 },
    ];
    expSheet.getRow(1).font = { bold: true };
    for (const e of data.expenses) {
      expSheet.addRow({
        date: formatPgDate(e.expense_date),
        time: e.expense_time,
        items_name: e.items_name,
        category: e.category,
        tax_relief_category: e.tax_relief_category || 'none',
        currency: e.currency || 'MYR',
        original_total_price: Number(e.original_total_price || 0),
        total_tax: Number(e.total_tax || 0),
        total_price: Number(e.total_price || 0),
        base_amount_myr: Number(e.base_amount_myr > 0 ? e.base_amount_myr : e.total_price || 0),
        payment_method: e.payment_method,
        source: e.source,
      });
    }

    // Sheet 4: Income Ledger
    const incSheet = workbook.addWorksheet('Income Ledger');
    incSheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Income Name', key: 'income_name', width: 30 },
      { header: 'Category', key: 'category', width: 16 },
      { header: 'Reference', key: 'reference', width: 20 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Total Amount', key: 'total_amount', width: 16 },
      { header: 'MYR Equivalent', key: 'base_amount_myr', width: 16 },
    ];
    incSheet.getRow(1).font = { bold: true };
    for (const i of data.income) {
      incSheet.addRow({
        date: formatPgDate(i.income_date),
        income_name: i.income_name,
        category: i.category,
        reference: i.reference,
        currency: i.currency || 'MYR',
        total_amount: Number(i.total_amount || 0),
        base_amount_myr: Number(i.base_amount_myr > 0 ? i.base_amount_myr : i.total_amount || 0),
      });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Tax & Reports',
      action: 'Exported XLSX',
      target: `YA ${data.year} Financial Workbook`,
      details: `Exported Excel workbook (${data.expenses.length} expenses, ${data.income.length} income, MYR ${data.totals.total_claimable_relief_myr} LHDN relief).`,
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
    return res.status(500).json({ error: err.message });
  }
}

// 4. 导出官方可打印财务与马来西亚 LHDN 扣税汇总 PDF
async function exportPdf(req, res) {
  try {
    const data = await buildAnnualReportData(req.user.id, req.query.year);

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
          `${formatPgDate(e.expense_date)}  |  ${String(e.items_name).toUpperCase()}  |  ${e.category}  |  Tax: ${e.tax_relief_category || 'none'}  |  RM ${myrVal}`
        );
      }
    }

    doc.end();
  } catch (err) {
    if (!res.headersSent) {
      return res.status(500).json({ error: err.message });
    }
  }
}

module.exports = {
  buildAnnualReportData,
  getTaxSummary,
  exportExcel,
  exportPdf,
};
