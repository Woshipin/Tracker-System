/**
 * 文件说明：收入模块数据模型格式化（已移除 income_items 明细行，仅保留清晰主表字段）
 */

const { formatPgDate } = require('../../middleware/security');

function toIncomeDto(row) {
  if (!row) return null;
  const totalAmount = Number(row.total_amount || 0);
  const baseMyr = Number(row.base_amount_myr > 0 ? row.base_amount_myr : totalAmount);
  return {
    id: row.id,
    user_id: row.user_id,
    income_name: String(row.income_name || '').toLowerCase(),
    category: String(row.category || 'salary').toLowerCase(),
    reference: String(row.reference || '').toLowerCase(),
    date: formatPgDate(row.date),
    time: String(row.time || '00:00:00'),
    total_amount: totalAmount,
    original_total_price: Number(row.original_total_price || 0),
    total_tax: Number(row.total_tax || 0),
    currency: String(row.currency || 'MYR').toUpperCase(),
    notes: String(row.notes || ''),
    document_image: String(row.document_image || ''),
    entry_source: String(row.entry_source || 'manual').toLowerCase(),
    exchange_rate: Number(row.exchange_rate || 1),
    base_amount_myr: Number(baseMyr.toFixed(2)),
    converted_currency: String(row.converted_currency || '').toUpperCase(),
    converted_exchange_rate: Number(row.converted_exchange_rate || 0),
    converted_total_price: Number(row.converted_total_price || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function normalizeIncomePayload(body = {}) {
  const now = new Date();
  let originalTotalPrice = Math.max(0, Number(body.original_total_price ?? body.total_amount ?? body.amount ?? 0) || 0);
  const totalTax = Math.max(0, Number(body.total_tax ?? 0) || 0);
  const directTotal = body.total_amount ?? body.amount;
  const totalAmount =
    directTotal !== undefined && directTotal !== ''
      ? Math.max(0, Number(directTotal) || 0)
      : Number((originalTotalPrice + totalTax).toFixed(2));
  if (originalTotalPrice === 0 && totalAmount > 0) {
    originalTotalPrice = Number(Math.max(0, totalAmount - totalTax).toFixed(2));
  }

  return {
    income_name: String(body.income_name ?? body.sourceName ?? '').trim().toLowerCase(),
    category: String(body.category || 'salary').trim().toLowerCase(),
    reference: String(body.reference ?? body.referenceNo ?? '').trim().toLowerCase(),
    date: formatPgDate(body.date ?? body.incomeDate, formatPgDate(now)),
    time: String(body.time ?? body.incomeTime ?? now.toTimeString().slice(0, 8)).slice(0, 20),
    total_amount: Number(totalAmount.toFixed(2)),
    original_total_price: Number(originalTotalPrice.toFixed(2)),
    total_tax: Number(totalTax.toFixed(2)),
    currency: String(body.currency || 'MYR').trim().toUpperCase(),
    notes: String(body.notes || '').trim(),
    document_image:
      body.document_image !== undefined || body.documentImage !== undefined
        ? String(body.document_image ?? body.documentImage ?? '').trim()
        : undefined,
    entry_source: String(body.entry_source ?? body.entrySource ?? body.source ?? 'manual')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_'),
    exchange_rate: Number(body.exchange_rate || 1),
    base_amount_myr: Number(body.base_amount_myr || totalAmount),
    converted_currency: String(body.converted_currency || '').trim().toUpperCase().slice(0, 10),
    converted_exchange_rate: Math.max(0, Number(body.converted_exchange_rate || 0) || 0),
    converted_total_price: Math.max(0, Number(body.converted_total_price || 0) || 0),
  };
}

module.exports = { toIncomeDto, normalizeIncomePayload };
