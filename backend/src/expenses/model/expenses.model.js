/**
 * 文件说明：支出模块数据模型格式化（id 优先，item_name 单数且顺序与前端表单/数据库 100% 一致，created_at/updated_at 在最后）
 */

const { formatPgDate } = require('../../middleware/security');

function toExpenseItemDto(it) {
  const itemName = String(it.item_name ?? it.items_name ?? '').toLowerCase();
  const unitPrice =
    it.unit_price !== null && it.unit_price !== undefined && it.unit_price !== ''
      ? Number(it.unit_price)
      : null;
  return {
    id: it.id,
    expense_id: it.expense_id,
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

function toExpenseDto(row) {
  if (!row) return null;
  const totalPrice = Number(row.total_price || 0);
  const baseMyr = Number(row.base_amount_myr > 0 ? row.base_amount_myr : totalPrice);
  const itemName = String(row.item_name ?? row.items_name ?? '').toLowerCase();
  return {
    id: row.id,
    user_id: row.user_id,
    item_name: itemName,
    items_name: itemName,
    category: String(row.category || 'other').toLowerCase(),
    payment_method: String(row.payment_method || 'cash').toLowerCase(),
    date: formatPgDate(row.date),
    time: String(row.time || ''),
    currency: String(row.currency || 'MYR').toUpperCase(),
    tax_relief_category: String(row.tax_relief_category || 'none').toLowerCase(),
    original_total_price: Number(row.original_total_price || 0),
    tax_rate: Number(row.tax_rate || 0),
    total_tax: Number(row.total_tax || 0),
    service_charge_rate: Number(row.service_charge_rate || 0),
    service_charge: Number(row.service_charge || 0),
    other_charges: Number(row.other_charges || 0),
    total_price: totalPrice,
    notes: String(row.notes || ''),
    document_image: String(row.document_image || ''),
    entry_source: String(row.entry_source || 'manual').toLowerCase(),
    exchange_rate: Number(row.exchange_rate || 1),
    base_amount_myr: Number(baseMyr.toFixed(2)),
    created_at: row.created_at,
    updated_at: row.updated_at,
    items_line: (row.items_line || []).map(toExpenseItemDto),
  };
}

// 计算并规范化支出明细行与主表合计（全小写存储 + quantity 整数化）
function normalizeExpensePayload(body = {}) {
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
        // 用户未填单价，直接填写了 Total Price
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
  const taxRate = Math.max(0, Math.min(100, Number(body.tax_rate ?? body.taxRate ?? 0) || 0));
  const serviceChargeRate = Math.max(0, Math.min(100, Number(body.service_charge_rate ?? body.serviceChargeRate ?? 0) || 0));
  const otherCharges = Number(Number(body.other_charges ?? body.otherCharges ?? 0) || 0);

  if (itemsLine.length > 0) {
    originalTotalPrice = Number(
      itemsLine.reduce((sum, it) => sum + it.quantity * it.original_price, 0).toFixed(2)
    );
  } else {
    originalTotalPrice = Math.max(0, Number(body.original_total_price ?? body.subtotal ?? 0) || 0);
  }

  const serviceCharge =
    body.service_charge !== undefined && body.service_charge !== ''
      ? Math.max(0, Number(body.service_charge) || 0)
      : Number(((originalTotalPrice * serviceChargeRate) / 100).toFixed(2));

  const itemTaxSum = Number(itemsLine.reduce((sum, it) => sum + it.tax, 0).toFixed(2));
  let totalTax;
  if (body.total_tax !== undefined && body.total_tax !== '') {
    totalTax = Math.max(0, Number(body.total_tax) || 0);
  } else if (taxRate > 0) {
    totalTax = Number(((originalTotalPrice * taxRate) / 100).toFixed(2));
  } else {
    totalTax = itemTaxSum;
  }

  const computedGrand = Number((originalTotalPrice + serviceCharge + totalTax + otherCharges).toFixed(2));
  let totalPrice =
    body.total_price !== undefined && body.total_price !== '' && itemsLine.length === 0 && originalTotalPrice === 0
      ? Math.max(0, Number(body.total_price) || 0)
      : computedGrand;

  if (itemsLine.length === 0 && originalTotalPrice === 0 && totalPrice > 0) {
    originalTotalPrice = Number(Math.max(0, totalPrice - totalTax - serviceCharge - otherCharges).toFixed(2));
  }

  const taxReliefCategory = String(body.tax_relief_category ?? body.taxReliefCategory ?? 'none')
    .trim()
    .toLowerCase() || 'none';
  const mainItemName = String(body.item_name ?? body.items_name ?? body.merchantName ?? '').trim().toLowerCase();
  const rawTime = body.time !== undefined ? body.time : body.expenseTime;

  return {
    item_name: mainItemName,
    items_name: mainItemName,
    category: String(body.category || 'other').trim().toLowerCase(),
    payment_method: String(body.payment_method ?? body.paymentMethod ?? 'cash').trim().toLowerCase(),
    date: formatPgDate(body.date ?? body.expenseDate, formatPgDate(now)),
    time: rawTime !== undefined && rawTime !== null ? String(rawTime).trim().slice(0, 20) : '',
    currency: String(body.currency || 'MYR').trim().toUpperCase(),
    tax_relief_category: taxReliefCategory,
    original_total_price: Number(originalTotalPrice.toFixed(2)),
    tax_rate: Number(taxRate.toFixed(2)),
    total_tax: Number(totalTax.toFixed(2)),
    service_charge_rate: Number(serviceChargeRate.toFixed(2)),
    service_charge: Number(serviceCharge.toFixed(2)),
    other_charges: Number(otherCharges.toFixed(2)),
    total_price: Number(totalPrice.toFixed(2)),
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
    base_amount_myr: Number(body.base_amount_myr || totalPrice),
    items_line: itemsLine,
  };
}

module.exports = { toExpenseDto, toExpenseItemDto, normalizeExpensePayload };
