/**
 * 文件说明：通知中心控制器（返回最新置顶通知列表 + 超过 1 星期未还钱的红框分账警示列表）
 */

const notifDb = require('../db/notifications.db');
const { toNotificationDto } = require('../model/notifications.model');
const { listOverdueSplitsForUser } = require('../../splits/db/splits.db');
const { toSplitDto } = require('../../splits/model/splits.model');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { cacheSet, cacheDelPrefix, cacheGetOrLoad } = require('../../config/cache');
const { isValidUuid, sendSafeError } = require('../../middleware/security');

// 1. 获取通知列表及超过 7 天未付款的好友分账警示（支持 10s 单飞合并缓存 + 写入即时失效）
async function getMyNotifications(req, res) {
  try {
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const month = String(req.query.month || '').trim();
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 25;
    const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';

    const cacheKey = `notif:${req.user.id}:${search}:${status}:${month}:${startDate}:${endDate}:${page}:${limit}`;
    const loadPayload = async () => {
      const [notifRes, overdueRows] = await Promise.all([
        notifDb.listUserNotifications(req.user.id, {
          search,
          status,
          month,
          startDate,
          endDate,
          page,
          limit,
        }),
        listOverdueSplitsForUser(req.user.id),
      ]);

      return {
        unreadCount: notifRes.unreadCount,
        notifications: notifRes.items.map(toNotificationDto),
        overdue_splits: overdueRows.map(toSplitDto),
        pagination: notifRes.pagination,
      };
    };

    if (bypassCache || process.env.NODE_ENV === 'test') {
      const fresh = await loadPayload();
      if (process.env.NODE_ENV !== 'test') await cacheSet(cacheKey, fresh, 10);
      return res.json(fresh);
    }

    const payload = await cacheGetOrLoad(cacheKey, 10, loadPayload);
    return res.json(payload);
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 2. 标记单条已读
async function markRead(req, res) {
  try {
    const updated = await notifDb.markNotificationRead(req.params.id, req.user.id);
    if (!updated) {
      return res.status(404).json({ error: 'Notification Not Found.' });
    }
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Notifications',
      action: 'Updated',
      target: `Notification ${updated.title}`,
      details: 'Marked notification as read.',
    });
    await cacheDelPrefix(`counts:${req.user.id}`);
    return res.json({ message: 'Notification Marked As Read.', notification: toNotificationDto(updated) });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 3. 标记全部已读
async function markAllRead(req, res) {
  try {
    await notifDb.markAllNotificationsRead(req.user.id);
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Notifications',
      action: 'Updated',
      target: 'All Notifications',
      details: 'Marked all notifications as read.',
    });
    return res.json({ message: 'All Notifications Marked As Read.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4. 删除单条已读通知
async function remove(req, res) {
  try {
    const result = await notifDb.deleteReadNotification(req.params.id, req.user.id);
    if (result.status === 'not_found') {
      return res.status(404).json({ error: 'Notification Not Found.' });
    }
    if (result.status === 'unread') {
      return res.status(400).json({ error: 'Unread notifications cannot be deleted. Please read it first.' });
    }
    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Notifications',
      action: 'Deleted',
      target: `Notification ${result.title}`,
      details: 'Deleted read notification.',
    });
    return res.json({ message: 'Notification Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 5. 批量删除多条已读通知
async function bulkRemove(req, res) {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const validIds = [...new Set(rawIds.filter((id) => isValidUuid(id)))];
    if (validIds.length === 0) {
      return res.status(400).json({ error: 'Please select at least one read notification to delete.' });
    }

    const result = await notifDb.bulkDeleteReadNotifications(validIds, req.user.id);
    if (result.deletedCount === 0) {
      return res.status(400).json({
        error:
          result.skippedUnreadCount > 0
            ? 'Unread notifications cannot be deleted. Please read them first.'
            : 'No matching read notifications found to delete.',
      });
    }

    await cacheDelPrefix(`counts:${req.user.id}`);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Notifications',
      action: 'Deleted',
      target: `${result.deletedCount} Notifications`,
      details: `Bulk deleted ${result.deletedCount} read notification(s).`,
    });
    return res.json({
      message: `Deleted ${result.deletedCount} Read Notification(s) Successfully.`,
      deletedCount: result.deletedCount,
      skippedUnreadCount: result.skippedUnreadCount,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = { getMyNotifications, markRead, markAllRead, remove, bulkRemove };
