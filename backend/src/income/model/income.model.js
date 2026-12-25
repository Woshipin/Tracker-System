/**
 * 文件说明：收入模块数据模型格式化（含 items_line 产品明细行、多币种 MYR 换算与标准 YYYY-MM-DD 日期）
 */

const { formatPgDate } = require('../../middleware/security');

function toIncomeItemDto(it) {
  return {
    id: it.id,
    income_id: it.income_id,
    items_name: String(it.items_name || '').toLowerCase(),
    quantity: Number(it.quantity || 1),
    original_price: Number(it.original_price || 0),
    tax: Number(it.tax || 0),
    total_price: Number(it.total_price || 0),
  };
}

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
    date: formatPgDate(row.income_date),
    time: String(row.income_time || '00:00:00'),
    original_total_price: Number(row.original_total_price || 0),
    total_tax: Number(row.total_tax || 0),
    total_amount: totalAmount,
    source: String(row.source || 'manual').toLowerCase(),
    currency: String(row.currency || 'MYR').toUpperCase(),
    exchange_rate: Number(row.exchange_rate || 1),
    base_amount_myr: Number(baseMyr.toFixed(2)),
    notes: String(row.notes || ''),
    created_at: row.created_at,
    items_line: (row.items_line || []).map(toIncomeItemDto),
  };
}

function normalizeIncomePayload(body = {}) {
  const now = new Date();
  const rawItems = Array.isArray(body.items_line) ? body.items_line : Array.isArray(body.items) ? body.items : [];

  const itemsLine = rawItems
    .filter((it) => String(it.items_name ?? it.itemName ?? '').trim().length > 0)
    .map((it) => {
      const qty = Math.max(0.01, Number(it.quantity ?? 1) || 1);
      const originalPrice = Math.max(0, Number(it.original_price ?? it.unitPrice ?? 0) || 0);
      const tax = Math.max(0, Number(it.tax ?? 0) || 0);
      const computedTotal = Number((qty * originalPrice + tax).toFixed(2));
      const totalPrice =
        it.total_price !== undefined && it.total_price !== '' && Number(it.total_price) >= 0
          ? Number(Number(it.total_price).toFixed(2))
          : computedTotal;
      return {
        items_name: String(it.items_name ?? it.itemName).trim().toLowerCase(),
        quantity: Number(qty.toFixed(2)),
        original_price: Number(originalPrice.toFixed(2)),
        tax: Number(tax.toFixed(2)),
        total_price: totalPrice,
      };
    });

  let originalTotalPrice;
  let totalTax;
  let totalAmount;

  if (itemsLine.length > 0) {
    originalTotalPrice = Number(
      itemsLine.reduce((sum, it) => sum + it.quantity * it.original_price, 0).toFixed(2)
    );
    totalTax = Number(itemsLine.reduce((sum, it) => sum + it.tax, 0).toFixed(2));
    totalAmount = Number(itemsLine.reduce((sum, it) => sum + it.total_price, 0).toFixed(2));
  } else {
    originalTotalPrice = Math.max(0, Number(body.original_total_price ?? body.total_amount ?? body.amount ?? 0) || 0);
    totalTax = Math.max(0, Number(body.total_tax ?? 0) || 0);
    const directTotal = body.total_amount ?? body.amount;
    totalAmount =
      directTotal !== undefined && directTotal !== ''
        ? Math.max(0, Number(directTotal) || 0)
        : Number((originalTotalPrice + totalTax).toFixed(2));
    if (originalTotalPrice === 0 && totalAmount > 0) {
      originalTotalPrice = Number(Math.max(0, totalAmount - totalTax).toFixed(2));
    }
  }

  return {
    income_name: String(body.income_name ?? body.sourceName ?? '').trim().toLowerCase(),
    category: String(body.category || 'salary').trim().toLowerCase(),
    reference: String(body.reference ?? body.referenceNo ?? '').trim().toLowerCase(),
    date: formatPgDate(body.date ?? body.incomeDate, formatPgDate(now)),
    time: String(body.time ?? body.incomeTime ?? now.toTimeString().slice(0, 8)).slice(0, 20),
    original_total_price: Number(originalTotalPrice.toFixed(2)),
    total_tax: Number(totalTax.toFixed(2)),
    total_amount: Number(totalAmount.toFixed(2)),
    source: String(body.source ?? body.entrySource ?? 'manual').trim().toLowerCase().replace(/\s+/g, '_'),
    currency: String(body.currency || 'MYR').trim().toUpperCase(),
    exchange_rate: Number(body.exchange_rate || 1),
    base_amount_myr: Number(body.base_amount_myr || totalAmount),
    notes: String(body.notes || '').trim().toLowerCase(),
    items_line: itemsLine,
  };
}

module.exports = { toIncomeDto, toIncomeItemDto, normalizeIncomePayload };
