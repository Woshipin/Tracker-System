/**
 * 文件说明：支出模块数据模型格式化（支持 Tax % 自动联动明细行税额、Extra Charge 百分比或固定金额、明细行归属好友与已分账净支出计算）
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
    apply_tax: it.apply_tax !== undefined ? Boolean(it.apply_tax) : true,
    apply_extra_charge: it.apply_extra_charge !== undefined ? Boolean(it.apply_extra_charge) : true,
    owner_friend_id: it.owner_friend_id || null,
    owner_name: String(it.owner_name || ''),
    created_at: it.created_at,
  };
}

function toExpenseDto(row) {
  if (!row) return null;
  const totalPrice = Number(row.total_price || 0);
  const baseMyr = Number(row.base_amount_myr > 0 ? row.base_amount_myr : totalPrice);
  const itemName = String(row.item_name ?? row.items_name ?? '').toLowerCase();
  const taggedSplits = Array.isArray(row.tagged_splits) ? row.tagged_splits : [];
  const taggedTotal = Number(
    taggedSplits.reduce((s, sp) => s + Number(sp.total_price || 0), 0).toFixed(2)
  );
  const netMyExpense = Number(Math.max(0, totalPrice - taggedTotal).toFixed(2));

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
    extra_charge_type: String(row.extra_charge_type || 'fixed').toLowerCase() === 'percent' ? 'percent' : 'fixed',
    extra_charge_value: Number(row.extra_charge_value || 0),
    extra_charge_amount: Number(row.extra_charge_amount || 0),
    total_price: totalPrice,
    tagged_splits: taggedSplits,
    tagged_total: taggedTotal,
    net_my_expense: netMyExpense,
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
    items_line: (row.items_line || []).map(toExpenseItemDto),
  };
}

// 计算并规范化支出明细行与主表合计（支持 Tax % 自动联动明细行税额、Extra Charge % 或固定金额、明细行直接归属好友）
function normalizeExpensePayload(body = {}) {
  const now = new Date();
  const taxRate = Math.max(0, Math.min(100, Number(body.tax_rate ?? body.taxRate ?? 0) || 0));
  const rawItems = Array.isArray(body.items_line) ? body.items_line : Array.isArray(body.items) ? body.items : [];

  const itemsLine = rawItems
    .filter((it) => String(it.item_name ?? it.items_name ?? it.itemName ?? '').trim().length > 0)
    .map((it) => {
      const qty = Math.max(1, Math.round(Number(it.quantity ?? 1) || 1));
      const hasExplicitUnit =
        (it.unit_price !== undefined && it.unit_price !== null && String(it.unit_price).trim() !== '') ||
        (it.unitPrice !== undefined && it.unitPrice !== null && String(it.unitPrice).trim() !== '');
      const hasExplicitTotal =
        it.total_price !== undefined && it.total_price !== null && String(it.total_price).trim() !== '';
      const hasExplicitTax =
        it.tax !== undefined && it.tax !== null && String(it.tax).trim() !== '' && Number(it.tax) > 0;

      let unitPrice = null;
      let originalPrice = 0;

      if (hasExplicitUnit) {
        unitPrice = Math.max(0, Number(it.unit_price ?? it.unitPrice) || 0);
        originalPrice = unitPrice;
      } else if (hasExplicitTotal && Number(it.total_price) >= 0 && (it.original_price === undefined || it.original_price === '' || Number(it.original_price) === 0)) {
        const rawTotal = Math.max(0, Number(it.total_price) || 0);
        const rawTax = hasExplicitTax ? Math.max(0, Number(it.tax) || 0) : 0;
        originalPrice = Number((Math.max(0, rawTotal - rawTax) / qty).toFixed(2));
        unitPrice = null;
      } else {
        originalPrice = Math.max(0, Number(it.original_price ?? 0) || 0);
        unitPrice = originalPrice > 0 ? Number(originalPrice.toFixed(2)) : null;
      }

      // 单行税费与额外费用开关（默认均开启；关闭时该行不计入 Tax 或 Extra Charge）
      const applyTax = it.apply_tax !== undefined ? Boolean(it.apply_tax) : true;
      const applyExtraCharge = it.apply_extra_charge !== undefined ? Boolean(it.apply_extra_charge) : true;

      // 若设置了全局 Tax % 且该行开启了 apply_tax，自动按 unit_price * qty * tax_rate% 计算该行税额；若关闭 apply_tax，强制税额为 0
      const lineSub = qty * originalPrice;
      const tax = !applyTax
        ? 0
        : taxRate > 0 && !hasExplicitTax
        ? Number(((lineSub * taxRate) / 100).toFixed(2))
        : Math.max(0, Number(it.tax ?? 0) || 0);

      const totalPrice =
        !applyTax || hasExplicitUnit || taxRate > 0
          ? Number((lineSub + tax).toFixed(2))
          : hasExplicitTotal && Number(it.total_price) >= 0
          ? Number(Number(it.total_price).toFixed(2))
          : Number((lineSub + tax).toFixed(2));

      const cleanName = String(it.item_name ?? it.items_name ?? it.itemName).trim().toLowerCase();
      return {
        item_name: cleanName,
        items_name: cleanName,
        quantity: qty,
        unit_price: unitPrice !== null ? Number(unitPrice.toFixed(2)) : null,
        original_price: Number(originalPrice.toFixed(2)),
        tax: Number(tax.toFixed(2)),
        total_price: totalPrice,
        apply_tax: applyTax,
        apply_extra_charge: applyExtraCharge,
        owner_friend_id: it.owner_friend_id || null,
        owner_name: String(it.owner_name || '').trim(),
      };
    });

  let originalTotalPrice;
  if (itemsLine.length > 0) {
    originalTotalPrice = Number(
      itemsLine.reduce((sum, it) => sum + it.quantity * it.original_price, 0).toFixed(2)
    );
  } else {
    originalTotalPrice = Math.max(0, Number(body.original_total_price ?? body.subtotal ?? 0) || 0);
  }

  // 仅统计开启 apply_tax / apply_extra_charge 的明细行小计，精准计算整单 Tax 与 Extra Charge
  const taxableSubtotal =
    itemsLine.length > 0
      ? Number(
          itemsLine
            .filter((it) => it.apply_tax)
            .reduce((sum, it) => sum + it.quantity * it.original_price, 0)
            .toFixed(2)
        )
      : originalTotalPrice;
  const extraChargeableSubtotal =
    itemsLine.length > 0
      ? Number(
          itemsLine
            .filter((it) => it.apply_extra_charge)
            .reduce((sum, it) => sum + it.quantity * it.original_price, 0)
            .toFixed(2)
        )
      : originalTotalPrice;
  const hasAnyExtraItem = itemsLine.length === 0 || itemsLine.some((it) => it.apply_extra_charge);

  // Extra Charge：支持 'percent'（仅对开启 apply_extra_charge 的明细行计费）或 'fixed'（如 RM 1.00 外卖费）
  const extraChargeType =
    String(body.extra_charge_type ?? body.extraChargeType ?? 'fixed').toLowerCase() === 'percent'
      ? 'percent'
      : 'fixed';
  const extraChargeValue = Math.max(0, Number(body.extra_charge_value ?? body.extraChargeValue ?? 0) || 0);
  const extraChargeAmount = !hasAnyExtraItem
    ? 0
    : extraChargeType === 'percent'
    ? Number(((extraChargeableSubtotal * extraChargeValue) / 100).toFixed(2))
    : Number(extraChargeValue.toFixed(2));

  const itemTaxSum = Number(itemsLine.reduce((sum, it) => sum + it.tax, 0).toFixed(2));
  let totalTax;
  if (itemsLine.length > 0) {
    totalTax = itemTaxSum > 0 ? itemTaxSum : taxRate > 0 ? Number(((taxableSubtotal * taxRate) / 100).toFixed(2)) : 0;
  } else if (taxRate > 0) {
    totalTax = Number(((originalTotalPrice * taxRate) / 100).toFixed(2));
  } else if (body.total_tax !== undefined && body.total_tax !== '') {
    totalTax = Math.max(0, Number(body.total_tax) || 0);
  } else {
    totalTax = itemTaxSum;
  }

  const computedGrand = Number((originalTotalPrice + extraChargeAmount + totalTax).toFixed(2));
  let totalPrice =
    body.total_price !== undefined && body.total_price !== '' && itemsLine.length === 0 && originalTotalPrice === 0
      ? Math.max(0, Number(body.total_price) || 0)
      : computedGrand;

  if (itemsLine.length === 0 && originalTotalPrice === 0 && totalPrice > 0) {
    originalTotalPrice = Number(Math.max(0, totalPrice - totalTax - extraChargeAmount).toFixed(2));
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
    extra_charge_type: extraChargeType,
    extra_charge_value: Number(extraChargeValue.toFixed(2)),
    extra_charge_amount: Number(extraChargeAmount.toFixed(2)),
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
    converted_currency: String(body.converted_currency || '').trim().toUpperCase().slice(0, 10),
    converted_exchange_rate: Math.max(0, Number(body.converted_exchange_rate || 0) || 0),
    converted_total_price: Math.max(0, Number(body.converted_total_price || 0) || 0),
    items_line: itemsLine,
  };
}

module.exports = { toExpenseDto, toExpenseItemDto, normalizeExpensePayload };
