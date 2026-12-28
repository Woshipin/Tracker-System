/**
 * 文件说明：好友分账模块数据模型格式化（全小写字段，支持整单或多项明细与 7 天逾期标识）
 */

const { formatPgDate } = require('../../middleware/security');
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function toSplitLineItem(it) {
  const qty = Number(it.quantity || 1);
  const orig = Number(it.original_price ?? it.unitPrice ?? 0);
  const tax = Number(it.tax ?? 0);
  const total = Number(it.total_price ?? it.lineTotal ?? Number((qty * orig + tax).toFixed(2)));
  return {
    id: it.id || '',
    items_name: String(it.item_name ?? it.items_name ?? it.itemName ?? '').toLowerCase(),
    quantity: Number(qty.toFixed(2)),
    original_price: Number(orig.toFixed(2)),
    tax: Number(tax.toFixed(2)),
    total_price: Number(total.toFixed(2)),
  };
}

function toSplitDto(row) {
  if (!row) return null;
  const rawStatus = String(row.status || 'unpaid').toLowerCase();
  const normalizedStatus = rawStatus === 'paid' ? 'paid' : 'unpaid';
  const createdMs = row.created_at ? new Date(row.created_at).getTime() : Date.now();
  const ageMs = Math.max(0, Date.now() - createdMs);
  const daysSinceTag = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  const isOverdue = normalizedStatus === 'unpaid' && ageMs >= SEVEN_DAYS_MS;

  const rawItems = Array.isArray(row.items_line)
    ? row.items_line
    : Array.isArray(row.selected_items)
    ? row.selected_items
    : [];

  return {
    id: row.id,
    expense_id: row.expense_id,
    owner_user_id: row.owner_user_id,
    friend_user_id: row.friend_user_id || null,
    friend_record_id: row.friend_record_id || null,
    owner_name: String(row.owner_name || '').toLowerCase(),
    friend_name: String(row.friend_name || row.joined_friend_name || '').toLowerCase(),
    items_name: String(row.items_name || row.expense_items_name || '').toLowerCase(),
    category: String(row.category || row.expense_category || 'other').toLowerCase(),
    payment_date: formatPgDate(row.payment_date),
    time: String(row.payment_time || '00:00:00'),
    original_total_price: Number(row.original_total_price ?? row.subtotal ?? 0),
    total_tax: Number(row.total_tax ?? row.tax_share ?? 0),
    total_price: Number(row.total_price ?? row.total_amount ?? 0),
    unsplit_original_total_price: Number(row.unsplit_original_total_price ?? row.original_total_price ?? row.subtotal ?? 0),
    unsplit_total_tax: Number(row.unsplit_total_tax ?? row.total_tax ?? row.tax_share ?? 0),
    unsplit_total_price: Number(row.unsplit_total_price ?? row.total_price ?? row.total_amount ?? 0),
    split_divisor: Math.max(1, Number(row.split_divisor) || 1),
    payment_method: String(row.payment_method || 'cash').toLowerCase(),
    status: normalizedStatus,
    split_mode: String(row.split_mode || 'items').toLowerCase(),
    items_line: rawItems.map(toSplitLineItem),
    currency: String(row.currency || 'MYR').toUpperCase(),
    payment_note: String(row.payment_note || ''),
    paid_at: row.paid_at || null,
    created_at: row.created_at,
    share_token: row.share_token || null,
    is_overdue: isOverdue,
    days_overdue: isOverdue ? daysSinceTag : 0,
  };
}

module.exports = { toSplitDto, toSplitLineItem, SEVEN_DAYS_MS };
