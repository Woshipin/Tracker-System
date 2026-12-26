/**
 * 文件说明：通知中心数据模型格式化工具（将数据库下划线字段转换为前端小驼峰 Notification DTO）
 */

// 1. 转换单条通知记录为前端 DTO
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
