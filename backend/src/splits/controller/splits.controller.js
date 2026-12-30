/**
 * 文件说明：好友分账模块控制器（支持整单分账或多项明细行分账、实时付款通知、7 天逾期提醒与审计日志）
 */

const pool = require('../../config/db');
const splitsDb = require('../db/splits.db');
const { toSplitDto } = require('../model/splits.model');
const { getExpenseById } = require('../../expenses/db/expenses.db');
const { findFriendRecordById } = require('../../friends/db/friends.db');
const { createNotification } = require('../../notifications/db/notifications.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { cacheDelPrefix } = require('../../config/cache');
const { isValidUuid, sendSafeError } = require('../../middleware/security');
const { generateSplitPaymentKit } = require('../services/duitnowQr.service');

// 失效分账双方的 Dashboard、通知逾期提醒与侧边栏未付分账计数缓存
async function invalidateSplitCaches(ownerUserId, friendUserId = null) {
  const tasks = [];
  if (ownerUserId) {
    tasks.push(
      cacheDelPrefix(`dash:${ownerUserId}`),
      cacheDelPrefix(`counts:${ownerUserId}`),
      cacheDelPrefix(`notif:${ownerUserId}:`)
    );
  }
  if (friendUserId) {
    tasks.push(
      cacheDelPrefix(`dash:${friendUserId}`),
      cacheDelPrefix(`counts:${friendUserId}`),
      cacheDelPrefix(`notif:${friendUserId}:`)
    );
  }
  await Promise.all(tasks);
}

// 1. 分页查询好友分账列表（包含超过 7 天未付款的顶部红框列表）
async function getSplits(req, res) {
  try {
    const result = await splitsDb.listSplitsForUser(req.user.id, {
      tab: String(req.query.tab || 'owed_to_me').trim(),
      search: String(req.query.search || '').trim(),
      status: String(req.query.status || '').trim(),
      category: String(req.query.category || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || req.query.start_date || '').trim(),
      endDate: String(req.query.endDate || req.query.end_date || '').trim(),
      page: req.query.page,
      limit: req.query.limit || 25,
    });
    return res.json({
      splits: result.rows.map(toSplitDto),
      overdue_splits: result.overdueSplits.map(toSplitDto),
      counts: result.counts,
      pagination: result.pagination,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 2. 创建好友分账（支持 split_mode = 'full' 整笔支出 或 'items' 勾选 1 个或多个明细行，支持 1 位或多位好友平分并保留未平分原价）
async function createExpenseSplit(req, res) {
  try {
    const body = req.body || {};
    const expenseId = body.expense_id || body.expenseId;
    const rawSplitMode = String(body.split_mode || body.splitMode || 'items').toLowerCase();
    const splitMode = rawSplitMode === 'full' ? 'full' : rawSplitMode === 'custom' ? 'custom' : 'items';
    const selectedItemIds = Array.isArray(body.selected_item_ids)
      ? body.selected_item_ids
      : Array.isArray(body.selectedItemIds)
      ? body.selectedItemIds
      : [];
    const paymentMethod = String(body.payment_method || body.paymentMethod || 'cash').trim().toLowerCase();
    const status = String(body.status || 'unpaid').trim().toLowerCase() === 'paid' ? 'paid' : 'unpaid';
    const now = new Date();
    const paymentDate = String(body.payment_date || body.paymentDate || now.toISOString().slice(0, 10)).slice(0, 10);
    const paymentTime = String(body.time || body.payment_time || now.toTimeString().slice(0, 8)).slice(0, 20);
    const paymentNote = String(body.payment_note || body.paymentNote || '').trim();

    if (!expenseId || !isValidUuid(expenseId)) {
      return res.status(400).json({ error: 'A Valid Expense Record Is Required.' });
    }

    const expense = await getExpenseById(expenseId, req.user.id);
    if (!expense) {
      return res.status(404).json({ error: 'Expense Record Not Found.' });
    }

    // 解析一位或多位被分账的好友（兼容旧版单人参数与新版 friends 数组）
    const rawFriends = Array.isArray(body.friends) && body.friends.length > 0
      ? body.friends
      : [
          {
            friend_user_id: body.friend_user_id || body.friendUserId || null,
            friend_record_id: body.friend_record_id || body.friendRecordId || null,
            friend_name: body.friend_name || body.friendName || '',
          },
        ];

    const resolvedFriends = [];
    const seenKeys = new Set();
    for (const fItem of rawFriends) {
      const friendUserIdRaw = fItem?.friend_user_id || fItem?.friendUserId || null;
      const friendRecordIdRaw = fItem?.friend_record_id || fItem?.friendRecordId || null;
      let friendUserId = null;
      let friendRecordId = null;
      let friendName = String(fItem?.friend_name || fItem?.friendName || '').trim().toLowerCase();

      if (friendUserIdRaw && isValidUuid(friendUserIdRaw)) {
        if (friendUserIdRaw === req.user.id) {
          return res.status(400).json({ error: 'You Cannot Tag Your Own Account In A Split.' });
        }
        const fRes = await pool.query('SELECT id, full_name FROM users WHERE id = $1 LIMIT 1', [friendUserIdRaw]);
        if (!fRes.rows[0]) {
          return res.status(404).json({ error: 'Tagged Friend Account Not Found.' });
        }
        friendUserId = fRes.rows[0].id;
        friendName = String(fRes.rows[0].full_name).trim().toLowerCase();
      } else if (friendRecordIdRaw && isValidUuid(friendRecordIdRaw)) {
        const fRec = await findFriendRecordById(friendRecordIdRaw, req.user.id);
        if (!fRec) {
          return res.status(404).json({ error: 'Selected Friend Record Not Found.' });
        }
        friendRecordId = fRec.id;
        friendUserId = fRec.linked_user_id || null;
        friendName = String(fRec.friend_name).trim().toLowerCase();
      }

      if (!friendName) continue;
      const rawAmount = Number(fItem?.amount ?? fItem?.custom_amount ?? 0);
      const customAmount = Number.isFinite(rawAmount) && rawAmount > 0 ? Number(rawAmount.toFixed(2)) : 0;
      const uniq = friendUserId ? `u:${friendUserId}` : friendRecordId ? `r:${friendRecordId}` : `n:${friendName}`;
      if (!seenKeys.has(uniq)) {
        seenKeys.add(uniq);
        resolvedFriends.push({ friendUserId, friendRecordId, friendName, customAmount });
      }
    }

    if (resolvedFriends.length === 0) {
      return res.status(400).json({ error: 'Please Select At Least One Friend Account Or Friend Record.' });
    }

    // 计算整单或多项明细行的未平分原价（unsplit）
    let itemsLine = [];
    let unsplitOrig = 0;
    let unsplitTax = 0;
    let unsplitTotal = 0;

    if (splitMode === 'full' || splitMode === 'custom') {
      const expName = String(expense.item_name || expense.items_name || '').toLowerCase();
      if (expense.items_line.length > 0) {
        itemsLine = expense.items_line.map((it) => ({
          id: it.id,
          items_name: String(it.item_name || it.items_name || expName).toLowerCase(),
          quantity: Number(it.quantity),
          original_price: Number(it.original_price),
          tax: Number(it.tax),
          total_price: Number(it.total_price),
        }));
      } else {
        itemsLine = [
          {
            id: expense.id,
            items_name: expName,
            quantity: 1,
            original_price: Number(expense.original_total_price),
            tax: Number(expense.total_tax),
            total_price: Number(expense.total_price),
          },
        ];
      }
      unsplitOrig = Number(expense.original_total_price);
      unsplitTax = Number(expense.total_tax);
      unsplitTotal = Number(expense.total_price);
    } else {
      if (selectedItemIds.length === 0 || expense.items_line.length === 0) {
        return res.status(400).json({ error: 'Please Select At Least One Line Item Or Switch To Full Expense Mode.' });
      }
      const idSet = new Set(selectedItemIds);
      const picked = expense.items_line.filter((it) => idSet.has(it.id));
      if (picked.length === 0) {
        return res.status(400).json({ error: 'No Valid Expense Line Items Were Selected.' });
      }
      itemsLine = picked.map((it) => ({
        id: it.id,
        items_name: String(it.item_name || it.items_name || expense.item_name || '').toLowerCase(),
        quantity: Number(it.quantity),
        original_price: Number(it.original_price),
        tax: Number(it.tax),
        total_price: Number(it.total_price),
      }));
      unsplitOrig = Number(
        itemsLine.reduce((sum, it) => sum + it.quantity * it.original_price, 0).toFixed(2)
      );
      unsplitTax = Number(itemsLine.reduce((sum, it) => sum + it.tax, 0).toFixed(2));
      unsplitTotal = Number(itemsLine.reduce((sum, it) => sum + it.total_price, 0).toFixed(2));
    }

    // 自定义金额分账校验：每位好友需 > 0 且总分账金额不超过原账单总额
    if (splitMode === 'custom') {
      const invalidFriend = resolvedFriends.find((f) => !(f.customAmount > 0));
      if (invalidFriend) {
        return res.status(400).json({ error: 'Please Enter A Valid Positive Amount For Each Selected Friend.' });
      }
      const customSum = resolvedFriends.reduce((sum, f) => sum + f.customAmount, 0);
      if (customSum > unsplitTotal + 0.01) {
        return res.status(400).json({
          error: `Total Custom Split (${expense.currency} ${customSum.toFixed(2)}) Cannot Exceed Expense Total (${expense.currency} ${unsplitTotal.toFixed(2)}).`,
        });
      }
    }

    // 计算平分人数（如 2 位好友平分则除以 2，若包含自己平分则除以 3；自定义模式为 1）
    const defaultDivisor = resolvedFriends.length >= 2 ? resolvedFriends.length : 1;
    const requestedDivisor = Number(body.split_divisor || body.splitDivisor || defaultDivisor);
    const splitDivisor = splitMode === 'custom' ? 1 : Math.max(1, Math.min(50, Math.round(requestedDivisor) || 1));

    const expItemName = String(expense.item_name || expense.items_name || '').toLowerCase();

    const createdDtos = [];
    let firstShareTotal = 0;
    for (const f of resolvedFriends) {
      let shareOrig = Number((unsplitOrig / splitDivisor).toFixed(2));
      let shareTax = Number((unsplitTax / splitDivisor).toFixed(2));
      let shareTotal = Number((unsplitTotal / splitDivisor).toFixed(2));

      if (splitMode === 'custom') {
        shareTotal = Number(f.customAmount.toFixed(2));
        const ratio = unsplitTotal > 0 ? shareTotal / unsplitTotal : 0;
        shareTax = Number((unsplitTax * ratio).toFixed(2));
        shareOrig = Number(Math.max(0, shareTotal - shareTax).toFixed(2));
      }
      if (createdDtos.length === 0) firstShareTotal = shareTotal;

      const created = await splitsDb.createSplit({
        expense_id: expense.id,
        owner_user_id: req.user.id,
        friend_user_id: f.friendUserId,
        friend_record_id: f.friendRecordId,
        friend_name: f.friendName,
        items_name: expItemName,
        category: String(expense.category).toLowerCase(),
        payment_date: paymentDate,
        payment_time: paymentTime,
        original_total_price: shareOrig,
        total_tax: shareTax,
        total_price: shareTotal,
        unsplit_original_total_price: unsplitOrig,
        unsplit_total_tax: unsplitTax,
        unsplit_total_price: unsplitTotal,
        split_divisor: splitDivisor,
        payment_method: paymentMethod,
        status,
        split_mode: splitMode,
        items_line: itemsLine,
        currency: expense.currency || 'MYR',
        payment_note: paymentNote,
      });

      await invalidateSplitCaches(req.user.id, f.friendUserId);
      // 1) 给自己（收钱人）留存一条分账通知记录
      await createNotification({
        userId: req.user.id,
        type: 'split_created',
        title: `Split Created With ${f.friendName}`,
        message: `You tagged ${f.friendName} to pay ${expense.currency} ${shareTotal.toFixed(2)} for "${expItemName || 'expense'}".`,
        relatedId: created.id,
      });

      // 2) 给被分账的好友发送通知（好友端不可点击 Mark Paid）
      if (f.friendUserId && f.friendUserId !== req.user.id) {
        await createNotification({
          userId: f.friendUserId,
          type: 'split_tagged',
          title: `Tagged To Pay By ${req.user.fullName}`,
          message:
            splitMode === 'custom'
              ? `${req.user.fullName} tagged you to pay ${expense.currency} ${shareTotal.toFixed(2)} (Custom Share of ${expense.currency} ${unsplitTotal.toFixed(2)}) for "${expItemName || 'expense'}".`
              : splitDivisor > 1
              ? `${req.user.fullName} tagged you to pay ${expense.currency} ${shareTotal.toFixed(2)} (Split 1/${splitDivisor} of ${expense.currency} ${unsplitTotal.toFixed(2)}) for "${expItemName || 'expense'}".`
              : `${req.user.fullName} tagged you to pay ${expense.currency} ${shareTotal.toFixed(2)} for "${expItemName || 'expense'}".`,
          relatedId: created.id,
        });
      }

      const full = await splitsDb.findSplitWithDetails(created.id);
      createdDtos.push(toSplitDto(full));
    }

    const friendNamesStr = resolvedFriends.map((f) => f.friendName).join(', ');
    const customTotalStr = resolvedFriends.reduce((s, f) => s + Number(f.customAmount || 0), 0).toFixed(2);
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Splits',
      action: 'Created',
      target: `Split ${friendNamesStr} - ${expItemName}`,
      details:
        splitMode === 'custom'
          ? `Tagged ${resolvedFriends.length} friend(s) (custom mode, total ${expense.currency} ${customTotalStr} of ${expense.currency} ${unsplitTotal.toFixed(2)}, status=${status}).`
          : `Tagged ${resolvedFriends.length} friend(s) (${splitMode} mode, split 1/${splitDivisor} of ${expense.currency} ${unsplitTotal.toFixed(2)} = ${expense.currency} ${firstShareTotal.toFixed(2)} each, status=${status}).`,
    });

    return res.status(201).json({
      message:
        splitMode === 'custom'
          ? `Created ${resolvedFriends.length} Custom Friend Split(s) (${expense.currency} ${customTotalStr} total) Successfully.`
          : resolvedFriends.length > 1
          ? `Created ${resolvedFriends.length} Equal Friend Splits (${expense.currency} ${firstShareTotal.toFixed(2)} each, from ${expense.currency} ${unsplitTotal.toFixed(2)}) Successfully.`
          : `Friend Split Created For ${resolvedFriends[0].friendName} (${expense.currency} ${firstShareTotal.toFixed(2)}) Successfully.`,
      split: createdDtos[0],
      splits: createdDtos,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 3. 编辑好友分账（可修改支付方式、状态、付款日期时间与备注）
async function updateExpenseSplit(req, res) {
  try {
    const existing = await splitsDb.findSplitWithDetails(req.params.id);
    if (!existing || existing.owner_user_id !== req.user.id) {
      return res.status(404).json({ error: 'Split Record Not Found.' });
    }

    const body = req.body || {};
    const status = body.status ? (String(body.status).toLowerCase() === 'paid' ? 'paid' : 'unpaid') : undefined;
    const paymentMethod = body.payment_method ? String(body.payment_method).trim().toLowerCase() : undefined;

    await splitsDb.updateSplit(req.params.id, req.user.id, {
      friend_name: body.friend_name ? String(body.friend_name).trim().toLowerCase() : undefined,
      payment_date: body.payment_date ? String(body.payment_date).slice(0, 10) : undefined,
      payment_time: body.time || body.payment_time || undefined,
      payment_method: paymentMethod,
      status,
      payment_note: body.payment_note !== undefined ? String(body.payment_note).trim() : undefined,
    });
    await invalidateSplitCaches(existing.owner_user_id, existing.friend_user_id);

    const updated = await splitsDb.findSplitWithDetails(req.params.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Splits',
      action: 'Updated',
      target: `Split ${updated.friend_name} - ${updated.items_name}`,
      details: `Updated split ${updated.id} (status=${updated.status}, method=${updated.payment_method}).`,
    });

    return res.json({
      message: 'Friend Split Updated Successfully.',
      split: toSplitDto(updated),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4. 标记分账已付款并发送即时通知
async function paySplit(req, res) {
  try {
    const split = await splitsDb.findSplitWithDetails(req.params.id);
    if (!split) {
      return res.status(404).json({ error: 'Split Record Not Found.' });
    }
    // 严格权限校验：只有收钱的人（账单发起人 owner_user_id）才能点击 Mark Paid，欠款好友不可自行标记已付
    if (split.owner_user_id !== req.user.id) {
      return res.status(403).json({
        error: 'Only the person receiving payment can mark this split as paid.',
      });
    }
    if (String(split.status).toLowerCase() === 'paid') {
      return res.status(400).json({ error: 'This Split Has Already Been Marked As Paid.' });
    }

    const paymentNote = String(req.body?.payment_note || req.body?.paymentNote || '').trim();
    const paymentMethod = req.body?.payment_method ? String(req.body.payment_method).trim().toLowerCase() : null;
    const marked = await splitsDb.markSplitPaid(split.id, { paymentNote, paymentMethod });
    if (!marked) {
      return res.status(400).json({ error: 'This Split Has Already Been Marked As Paid.' });
    }
    await invalidateSplitCaches(split.owner_user_id, split.friend_user_id);

    // 发送「好友已付款」通知给账单发起人或确认通知给好友
    if (split.friend_user_id === req.user.id) {
      await createNotification({
        userId: split.owner_user_id,
        type: 'split_paid',
        title: `Friend Already Paid: ${split.friend_name || req.user.fullName}`,
        message: `${req.user.fullName} Paid ${split.currency} ${Number(split.total_price).toFixed(
          2
        )} For ${split.items_name}.${paymentNote ? ` Note: ${paymentNote}` : ''}`,
        relatedId: split.id,
      });
    } else if (split.friend_user_id) {
      await createNotification({
        userId: split.friend_user_id,
        type: 'split_paid',
        title: `Payment Confirmed By ${split.owner_name || req.user.fullName}`,
        message: `${req.user.fullName} Confirmed Receipt Of ${split.currency} ${Number(
          split.total_price
        ).toFixed(2)} For ${split.items_name}.`,
        relatedId: split.id,
      });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Splits',
      action: 'Paid',
      target: `Split ${split.friend_name} - ${split.items_name}`,
      details: `Marked split ${split.id} as paid (${split.currency} ${Number(split.total_price).toFixed(2)}).`,
    });

    const updated = await splitsDb.findSplitWithDetails(split.id);
    return res.json({
      message: 'Split Marked As Paid And Notification Sent Successfully.',
      split: toSplitDto(updated),
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 5. 发送好友付款提醒通知
async function remindSplit(req, res) {
  try {
    const split = await splitsDb.findSplitWithDetails(req.params.id);
    if (!split || split.owner_user_id !== req.user.id) {
      return res.status(404).json({ error: 'Split Record Not Found.' });
    }
    if (String(split.status).toLowerCase() === 'paid') {
      return res.status(400).json({ error: 'This Split Is Already Paid.' });
    }
    if (split.friend_user_id) {
      await createNotification({
        userId: split.friend_user_id,
        type: 'split_reminder',
        title: `Payment Reminder From ${req.user.fullName}`,
        message: `Reminder: ${split.currency} ${Number(split.total_price).toFixed(2)} Is Still Unpaid For ${split.items_name}.`,
        relatedId: split.id,
      });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Splits',
      action: 'Reminder',
      target: `Split ${split.friend_name}`,
      details: `Sent payment reminder for ${split.items_name} (${split.currency} ${Number(split.total_price).toFixed(2)}).`,
    });

    return res.json({ message: `Payment Reminder Sent To ${split.friend_name} Successfully.` });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 6. 删除好友分账记录
async function removeSplit(req, res) {
  try {
    const existing = await splitsDb.findSplitWithDetails(req.params.id);
    if (!existing || existing.owner_user_id !== req.user.id) {
      return res.status(404).json({ error: 'Split Record Not Found.' });
    }
    await splitsDb.deleteSplit(req.params.id, req.user.id);
    await invalidateSplitCaches(existing.owner_user_id, existing.friend_user_id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Friend Splits',
      action: 'Deleted',
      target: `Split ${existing.friend_name} - ${existing.items_name}`,
      details: `Deleted friend split ${existing.id}.`,
    });

    return res.json({ message: 'Split Record Removed Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 7. 生成 DuitNow QR 二维码、分享付款链接与 WhatsApp 一键催款链接
async function getSplitShareQr(req, res) {
  try {
    const split = await splitsDb.findSplitWithDetails(req.params.id);
    if (!split) return res.status(404).json({ error: 'Split Record Not Found.' });
    if (split.owner_user_id !== req.user.id && split.friend_user_id !== req.user.id) {
      return res.status(403).json({ error: 'You Do Not Have Permission To Share This Split.' });
    }
    if (!split.share_token) {
      split.share_token = await splitsDb.ensureSplitShareToken(split.id);
    }

    const kit = await generateSplitPaymentKit({
      split,
      ownerName: split.owner_name || req.user.fullName,
      duitnowId: split.owner_duitnow_id || split.owner_phone || '',
      frontendBaseUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
    });

    return res.json({
      split: toSplitDto(split),
      ...kit,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 8. 免登录公开查看好友分账单与 DuitNow 二维码（严格仅返回该分账脱敏账单，绝不泄露用户隐私）
async function getPublicSplitByToken(req, res) {
  try {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{16,64}$/i.test(token)) {
      return res.status(400).json({ error: 'Invalid Payment Share Link.' });
    }
    const split = await splitsDb.findSplitByShareToken(token);
    if (!split) return res.status(404).json({ error: 'Shared Payment Link Not Found Or Expired.' });

    const kit = await generateSplitPaymentKit({
      split,
      ownerName: split.owner_name || 'Tracker System User',
      duitnowId: split.owner_duitnow_id || split.owner_phone || '',
      frontendBaseUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
    });

    const dto = toSplitDto(split);
    return res.json({
      split: {
        id: dto.id,
        owner_name: dto.owner_name,
        friend_name: dto.friend_name,
        items_name: dto.items_name,
        category: dto.category,
        payment_date: dto.payment_date,
        time: dto.time,
        original_total_price: dto.original_total_price,
        total_tax: dto.total_tax,
        total_price: dto.total_price,
        currency: dto.currency,
        payment_method: dto.payment_method,
        status: dto.status,
        split_mode: dto.split_mode,
        items_line: dto.items_line,
        paid_at: dto.paid_at,
      },
      qr_data_url: kit.qr_data_url,
      duitnow_id: kit.duitnow_id,
      reference: kit.reference,
      whatsapp_url: kit.whatsapp_url,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 9. 好友通过公开分享链接一键确认已通过 DuitNow 付款并即时通知账单发起人
async function confirmPublicSplitPaid(req, res) {
  try {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{16,64}$/i.test(token)) {
      return res.status(400).json({ error: 'Invalid Payment Share Link.' });
    }
    const split = await splitsDb.findSplitByShareToken(token);
    if (!split) return res.status(404).json({ error: 'Shared Payment Link Not Found.' });
    if (String(split.status).toLowerCase() === 'paid') {
      return res.json({ message: 'This Split Has Already Been Paid.', status: 'paid' });
    }

    const payerNote = String(req.body?.payment_note || 'Paid via DuitNow QR Share Link').trim().slice(0, 200);
    const marked = await splitsDb.markSplitPaid(split.id, { paymentNote: payerNote, paymentMethod: 'duitnow' });
    if (!marked) {
      return res.json({ message: 'This Split Has Already Been Paid.', status: 'paid' });
    }
    await invalidateSplitCaches(split.owner_user_id, split.friend_user_id);

    await createNotification({
      userId: split.owner_user_id,
      type: 'split_paid',
      title: `DuitNow Payment Received: ${split.friend_name}`,
      message: `${split.friend_name} confirmed DuitNow payment of ${split.currency} ${Number(split.total_price).toFixed(2)} for ${split.items_name} via your share link. Note: ${payerNote}`,
      relatedEntityType: 'split',
      relatedEntityId: split.id,
    });

    await insertAuditLog({
      actorUserId: split.owner_user_id,
      actor: `Public Pay Link (${split.friend_name})`,
      role: 'friend_guest',
      module: 'Friend Splits',
      action: 'DuitNow Paid',
      target: `Split ${split.friend_name} - ${split.items_name}`,
      details: `Confirmed DuitNow payment via public link (${split.currency} ${Number(split.total_price).toFixed(2)}).`,
    });

    return res.json({
      message: 'Payment Confirmed! The Bill Owner Has Been Notified.',
      status: 'paid',
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

module.exports = {
  getSplits,
  createExpenseSplit,
  updateExpenseSplit,
  paySplit,
  remindSplit,
  removeSplit,
  getSplitShareQr,
  getPublicSplitByToken,
  confirmPublicSplitPaid,
};
