/**
 * 文件说明：好友记录模块数据模型格式化与入参规范化（全小写后端字段，供 Controller 与 AI 工具共用）
 */

const { formatPgDate } = require('../../middleware/security');

function normalizeFriendPayload(body = {}) {
  const rawStatus = String(body.status || 'active').trim().toLowerCase();
  const status = ['active', 'inactive', 'pending'].includes(rawStatus) ? rawStatus : 'active';
  return {
    linked_user_id: body.linked_user_id || null,
    friend_name: String(body.friend_name ?? body.friendName ?? '').trim().toLowerCase(),
    category: String(body.category || 'friend').trim().toLowerCase(),
    status,
    email: String(body.email || '').trim().toLowerCase(),
    phone: String(body.phone || '').trim(),
    notes: String(body.notes || '').trim(),
  };
}

function toFriendRecordDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    linked_user_id: row.linked_user_id || null,
    friend_name: String(row.friend_name || '').toLowerCase(),
    category: String(row.category || 'friend').toLowerCase(),
    status: String(row.status || 'active').toLowerCase(),
    email: String(row.email || '').toLowerCase(),
    phone: String(row.phone || ''),
    notes: String(row.notes || ''),
    record_date: formatPgDate(row.record_date),
    record_time: String(row.record_time || '00:00:00'),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

module.exports = {
  normalizeFriendPayload,
  toFriendRecordDto,
  toFriendDto: toFriendRecordDto,
};
