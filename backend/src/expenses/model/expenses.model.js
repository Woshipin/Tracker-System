/**
 * 文件说明：支出模块数据模型格式化（后端与数据库全小写字段，支持多币种 MYR 换算与马来西亚 LHDN 扣税标签）
 */

const { formatPgDate } = require('../../middleware/security');
const { LHDN_VALID_KEYS } = require('../../reports/services/lhdn.constants');

function toExpenseItemDto(it) {
  return {
    id: it.id,
    expense_id: it.expense_id,
    items_name: String(it.items_name || '').toLowerCase(),
    quantity: Number(it.quantity || 1),
    original_price: Number(it.original_price || 0),
    tax: Number(it.tax || 0),
    total_price: Number(it.total_price || 0),
  };
}

function toExpenseDto(row) {
  if (!row) return null;
  const totalPrice = Number(row.total_price || 0);
  const baseMyr = Number(row.base_amount_myr > 0 ? row.base_amount_myr : totalPrice);
  return {
    id: row.id,
    user_id: row.user_id,
    items_name: String(row.items_name || '').toLowerCase(),
    category: String(row.category || 'other').toLowerCase(),
    date: formatPgDate(row.expense_date),
    time: String(row.expense_time || '00:00:00'),
    original_total_price: Number(row.original_total_price || 0),
    total_tax: Number(row.total_tax || 0),
    total_price: totalPrice,
    payment_method: String(row.payment_method || 'cash').toLowerCase(),
    source: String(row.source || 'manual').toLowerCase(),
    currency: String(row.currency || 'MYR').toUpperCase(),
    exchange_rate: Number(row.exchange_rate || 1),
    base_amount_myr: Number(baseMyr.toFixed(2)),
    tax_relief_category: String(row.tax_relief_category || 'none').toLowerCase(),
    notes: String(row.notes || ''),
    created_at: row.created_at,
    items_line: (row.items_line || []).map(toExpenseItemDto),
  };
}

// 计算并规范化支出明细行与主表合计（全小写存储 + LHDN 标签校验）
function normalizeExpensePayload(body = {}) {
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
  let totalPrice;

  if (itemsLine.length > 0) {
    originalTotalPrice = Number(
      itemsLine.reduce((sum, it) => sum + it.quantity * it.original_price, 0).toFixed(2)
    );
    totalTax = Number(itemsLine.reduce((sum, it) => sum + it.tax, 0).toFixed(2));
    totalPrice = Number(itemsLine.reduce((sum, it) => sum + it.total_price, 0).toFixed(2));
  } else {
    originalTotalPrice = Math.max(0, Number(body.original_total_price ?? body.subtotal ?? 0) || 0);
    totalTax = Math.max(0, Number(body.total_tax ?? body.taxAmount ?? 0) || 0);
    const fallbackTotal = Number((originalTotalPrice + totalTax).toFixed(2));
    totalPrice =
      body.total_price !== undefined && body.total_price !== ''
        ? Math.max(0, Number(body.total_price) || 0)
        : fallbackTotal;
    if (originalTotalPrice === 0 && totalPrice > 0) {
      originalTotalPrice = Number(Math.max(0, totalPrice - totalTax).toFixed(2));
    }
  }

  const rawTaxTag = String(body.tax_relief_category ?? body.taxReliefCategory ?? 'none').trim().toLowerCase();
  const taxReliefCategory = LHDN_VALID_KEYS.has(rawTaxTag) ? rawTaxTag : 'none';

  return {
    items_name: String(body.items_name ?? body.merchantName ?? '').trim().toLowerCase(),
    category: String(body.category || 'other').trim().toLowerCase(),
    date: formatPgDate(body.date ?? body.expenseDate, formatPgDate(now)),
    time: String(body.time ?? body.expenseTime ?? now.toTimeString().slice(0, 8)).slice(0, 20),
    original_total_price: Number(originalTotalPrice.toFixed(2)),
    total_tax: Number(totalTax.toFixed(2)),
    total_price: Number(totalPrice.toFixed(2)),
    payment_method: String(body.payment_method ?? body.paymentMethod ?? 'cash').trim().toLowerCase(),
    source: String(body.source ?? body.entrySource ?? 'manual').trim().toLowerCase().replace(/\s+/g, '_'),
    currency: String(body.currency || 'MYR').trim().toUpperCase(),
    exchange_rate: Number(body.exchange_rate || 1),
    base_amount_myr: Number(body.base_amount_myr || totalPrice),
    tax_relief_category: taxReliefCategory,
    notes: String(body.notes || '').trim().toLowerCase(),
    items_line: itemsLine,
  };
}

module.exports = { toExpenseDto, toExpenseItemDto, normalizeExpensePayload };
