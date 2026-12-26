/**
 * 文件说明：好友记录模块控制器（支持 Add、Edit、View、Delete，自动记录操作日期时间并写审计日志）
 */

const pool = require('../../config/db');
const friendsDb = require('../db/friends.db');
const { toFriendRecordDto } = require('../model/friends.model');
const { isValidUuid, sendSafeError } = require('../../middleware/security');
const { cacheDelPrefix } = require('../../config/cache');
const { insertAuditLog } = require('../../audit/db/audit.db');

// 1. 分页查询好友记录
async function listFriends(req, res) {
  try {
    const result = await friendsDb.listFriendRecords(req.user.id, {
      search: String(req.query.search || '').trim(),
      category: String(req.query.category || '').trim(),
      status: String(req.query.status || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || req.query.start_date || '').trim(),
      endDate: String(req.query.endDate || req.query.end_date || '').trim(),
      page: req.query.page,
      limit: req.query.limit || 25,
    });
    return res.json({
      friends: result.rows.map(toFriendRecordDto),
      pagination: result.pagination,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 2. 新增好友记录
async function createFriend(req, res) {
  try {
    const body = req.body || {};
    const friendName = String(body.friend_name ?? body.friendName ?? '').trim().toLowerCase();
    const category = String(body.category || 'friend').trim().toLowerCase();
    const status = String(body.status || 'active').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const notes = String(body.notes || '').trim();
    let linkedUserId = body.linked_user_id && isValidUuid(body.linked_user_id) ? body.linked_user_id : null;

    if (!friendName) {
      return res.status(400).json({ error: 'Friend Name Is Required.' });
    }
    if (!['active', 'inactive', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Invalid Status. Use active, inactive, Or pending.' });
    }

    // 若填写了邮箱，自动关联系统中已注册的好友账号（便于分账发送通知）
    if (!linkedUserId && email) {
      const userRes = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1', [
        email,
        req.user.id,
      ]);
      if (userRes.rows[0]) linkedUserId = userRes.rows[0].id;
    }

    const created = await friendsDb.createFriendRecord(req.user.id, {
      linked_user_id: linkedUserId,
      friend_name: friendName,
      category,
      status,
      email,
      phone,
      notes,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Records',
      action: 'Created',
      target: `Friend ${created.friend_name}`,
      details: `Added friend record (${created.category}, ${created.status}) on ${created.record_date} ${created.record_time}.`,
    });

    await cacheDelPrefix(`counts:${req.user.id}`);
    return res.status(201).json({
      message: 'Friend Record Added Successfully.',
      friend: toFriendRecordDto(created),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 3. 编辑好友记录
async function updateFriend(req, res) {
  try {
    const existing = await friendsDb.findFriendRecordById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Friend Record Not Found.' });
    }

    const body = req.body || {};
    const friendName = String(body.friend_name ?? body.friendName ?? existing.friend_name).trim().toLowerCase();
    const category = String(body.category ?? existing.category).trim().toLowerCase();
    const status = String(body.status ?? existing.status).trim().toLowerCase();
    const email = String(body.email ?? existing.email).trim().toLowerCase();
    const phone = String(body.phone ?? existing.phone).trim();
    const notes = String(body.notes ?? existing.notes).trim();
    let linkedUserId = body.linked_user_id && isValidUuid(body.linked_user_id) ? body.linked_user_id : existing.linked_user_id;

    if (!friendName) {
      return res.status(400).json({ error: 'Friend Name Is Required.' });
    }
    if (!['active', 'inactive', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Invalid Status. Use active, inactive, Or pending.' });
    }

    if (!linkedUserId && email) {
      const userRes = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1', [
        email,
        req.user.id,
      ]);
      if (userRes.rows[0]) linkedUserId = userRes.rows[0].id;
    }

    const updated = await friendsDb.updateFriendRecord(req.params.id, req.user.id, {
      linked_user_id: linkedUserId,
      friend_name: friendName,
      category,
      status,
      email,
      phone,
      notes,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Records',
      action: 'Updated',
      target: `Friend ${updated.friend_name}`,
      details: `Updated friend record (${updated.category}, ${updated.status}) at ${updated.record_date} ${updated.record_time}.`,
    });

    return res.json({
      message: 'Friend Record Updated Successfully.',
      friend: toFriendRecordDto(updated),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4. 删除好友记录
async function removeFriend(req, res) {
  try {
    const existing = await friendsDb.findFriendRecordById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Friend Record Not Found.' });
    }
    await friendsDb.deleteFriendRecord(req.params.id, req.user.id);
    await cacheDelPrefix(`counts:${req.user.id}`);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Records',
      action: 'Deleted',
      target: `Friend ${existing.friend_name}`,
      details: `Deleted friend record ${existing.id}.`,
    });

    return res.json({ message: 'Friend Record Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = { listFriends, createFriend, updateFriend, removeFriend };
