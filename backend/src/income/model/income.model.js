/**
 * 文件说明：收入模块数据模型格式化（id 优先，item_name 单数且字段顺序与前端表单/数据库 100% 一致，created_at/updated_at 在最后）
 */

const { formatPgDate } = require('../../middleware/security');

function toIncomeItemDto(it) {
  const itemName = String(it.item_name ?? it.items_name ?? '').toLowerCase();
  const unitPrice =
    it.unit_price !== null && it.unit_price !== undefined && it.unit_price !== ''
      ? Number(it.unit_price)
      : null;
  return {
    id: it.id,
    income_id: it.income_id,
    item_name: itemName,
    items_name: itemName,
    quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
    unit_price: unitPrice,
    original_price: Number(it.original_price || 0),
    tax: Number(it.tax || 0),
    total_price: Number(it.total_price || 0),
    created_at: it.created_at,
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
    created_at: row.created_at,
    updated_at: row.updated_at,
    items_line: (row.items_line || []).map(toIncomeItemDto),
  };
}

function normalizeIncomePayload(body = {}) {
  const now = new Date();
  const rawItems = Array.isArray(body.items_line) ? body.items_line : Array.isArray(body.items) ? body.items : [];

  const itemsLine = rawItems
    .filter((it) => String(it.item_name ?? it.items_name ?? it.itemName ?? '').trim().length > 0)
    .map((it) => {
      const qty = Math.max(1, Math.round(Number(it.quantity ?? 1) || 1));
      const tax = Math.max(0, Number(it.tax ?? 0) || 0);
      const hasExplicitUnit =
        (it.unit_price !== undefined && it.unit_price !== null && String(it.unit_price).trim() !== '') ||
        (it.unitPrice !== undefined && it.unitPrice !== null && String(it.unitPrice).trim() !== '');
      const hasExplicitTotal =
        it.total_price !== undefined && it.total_price !== null && String(it.total_price).trim() !== '';

      let unitPrice = null;
      let originalPrice = 0;
      let totalPrice = 0;

      if (hasExplicitUnit) {
        unitPrice = Math.max(0, Number(it.unit_price ?? it.unitPrice) || 0);
        originalPrice = unitPrice;
        totalPrice = hasExplicitTotal && Number(it.total_price) > 0
          ? Number(Number(it.total_price).toFixed(2))
          : Number((qty * unitPrice + tax).toFixed(2));
      } else if (hasExplicitTotal && Number(it.total_price) >= 0 && (it.original_price === undefined || it.original_price === '' || Number(it.original_price) === 0)) {
        totalPrice = Number(Math.max(0, Number(it.total_price) || 0).toFixed(2));
        originalPrice = Number((Math.max(0, totalPrice - tax) / qty).toFixed(2));
        unitPrice = null;
      } else {
        originalPrice = Math.max(0, Number(it.original_price ?? 0) || 0);
        unitPrice = originalPrice > 0 ? Number(originalPrice.toFixed(2)) : null;
        const computedTotal = Number((qty * originalPrice + tax).toFixed(2));
        totalPrice = hasExplicitTotal && Number(it.total_price) >= 0
          ? Number(Number(it.total_price).toFixed(2))
          : computedTotal;
      }

      const cleanName = String(it.item_name ?? it.items_name ?? it.itemName).trim().toLowerCase();
      return {
        item_name: cleanName,
        items_name: cleanName,
        quantity: qty,
        unit_price: unitPrice !== null ? Number(unitPrice.toFixed(2)) : null,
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
    items_line: itemsLine,
  };
}

module.exports = { toIncomeDto, toIncomeItemDto, normalizeIncomePayload };
