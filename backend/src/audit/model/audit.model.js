/**
 * 文件说明：系统审计日志数据格式化模型（输出与 Saas-Frontend 对齐）
 */

function toAuditLogDto(row) {
  return {
    id: row.id,
    logCode: row.log_code || `Log-${String(row.id || '').slice(0, 4).toUpperCase()}`,
    actorUserId: row.actor_user_id,
    actor: row.actor || 'System',
    role: row.role || 'system',
    module: row.module || 'System',
    action: row.action || 'Action',
    target: row.target || '-',
    details: row.details || '',
    createdAt: row.created_at,
  };
}

module.exports = { toAuditLogDto };
