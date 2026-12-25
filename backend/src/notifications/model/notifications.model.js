/**
 * File: Notifications Module Model Formatter
 */

function toNotificationDto(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    message: row.message,
    relatedId: row.related_id,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}

module.exports = { toNotificationDto };
