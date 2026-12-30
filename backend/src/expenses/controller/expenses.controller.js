/**
 * 文件说明：支出模块控制器（CRUD + AI 收据扫描 + 语音/WhatsApp 快捷记账 + 多币种实时换算 + 预算超速预警联动 + 缓存同步）
 */

const expensesDb = require('../db/expenses.db');
const { toExpenseDto, normalizeExpensePayload } = require('../model/expenses.model');
const { assertAndConsumeAiQuota, scanExpenseReceipt, transcribeVoiceAudio } = require('../../services/gemini.service');
const { parseQuickTransactionText } = require('../services/quickParser.service');
const { convertToMyr } = require('../../fx/services/fx.service');
const { cacheSet, cacheDelPrefix, cacheGetOrLoad } = require('../../config/cache');
const { evaluateBudgetPaceAlerts } = require('../../budgets/db/budgets.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { sendSafeError } = require('../../middleware/security');

async function invalidateUserExpenseCaches(userId) {
  await Promise.all([
    cacheDelPrefix(`dash:${userId}`),
    cacheDelPrefix(`counts:${userId}`),
    cacheDelPrefix(`exp_cnt:${userId}`),
    cacheDelPrefix(`exp_list:${userId}:`),
  ]);
}

// 1. 分页/游标查询支出列表（带 10s 单飞合并热点缓存 + 任意增删改 0 延迟即时失效）
async function listExpenses(req, res) {
  try {
    const queryOpts = {
      search: String(req.query.search || '').trim(),
      category: String(req.query.category || '').trim(),
      paymentMethod: String(req.query.payment_method || req.query.paymentMethod || '').trim(),
      entrySource: String(req.query.entry_source || req.query.source || '').trim(),
      taxReliefCategory: String(req.query.tax_relief_category || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || req.query.start_date || '').trim(),
      endDate: String(req.query.endDate || req.query.end_date || '').trim(),
      page: req.query.page,
      limit: req.query.limit || 25,
      cursor: String(req.query.cursor || '').trim(),
      skipCount: req.query.skip_count === '1' || req.query.skipCount === 'true',
    };
    const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `exp_list:${req.user.id}:${JSON.stringify(queryOpts)}`;

    const loadPayload = async () => {
      const result = await expensesDb.listUserExpenses(req.user.id, queryOpts);
      return {
        expenses: result.rows.map(toExpenseDto),
        pagination: result.pagination,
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
    return sendSafeError(res, err, 'Failed To Load Expenses.');
  }
}

// 2. 新增支出记录（自动换算外币至 MYR 并异步触发预算超速预警检测）
async function createExpense(req, res) {
  try {
    const data = normalizeExpensePayload({
      ...(req.body || {}),
      currency: req.body?.currency || req.user.currency || 'MYR',
    });

    if (!data.item_name) {
      return res.status(400).json({ error: 'Item Name Is Required.' });
    }
    if (data.total_price <= 0 && data.items_line.length === 0) {
      return res.status(400).json({ error: 'Total Price Must Be Greater Than 0 Or Include At Least One Line Item.' });
    }

    const fx = await convertToMyr(data.total_price, data.currency);
    data.exchange_rate = fx.exchange_rate;
    data.base_amount_myr = fx.base_amount_myr;

    const saved = await expensesDb.createExpenseWithItems(req.user.id, data);
    await invalidateUserExpenseCaches(req.user.id);
    await evaluateBudgetPaceAlerts(req.user.id, String(data.date || '').slice(0, 10)).catch(() => {});

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Expenses',
      action: 'Created',
      target: `Expense ${saved.item_name}`,
      details: `Created expense (${saved.category}, ${saved.currency} ${Number(saved.total_price).toFixed(2)} = MYR ${Number(saved.base_amount_myr).toFixed(2)}, taxTag=${saved.tax_relief_category}).`,
    });

    return res.status(201).json({
      message: 'Expense Record Saved Successfully.',
      expense: toExpenseDto(saved),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Create Expense.');
  }
}

// 3. 更新支出记录
async function updateExpense(req, res) {
  try {
    const data = normalizeExpensePayload({
      ...(req.body || {}),
      currency: req.body?.currency || req.user.currency || 'MYR',
    });

    if (!data.item_name) {
      return res.status(400).json({ error: 'Item Name Is Required.' });
    }

    const fx = await convertToMyr(data.total_price, data.currency);
    data.exchange_rate = fx.exchange_rate;
    data.base_amount_myr = fx.base_amount_myr;

    const updated = await expensesDb.updateExpenseWithItems(req.params.id, req.user.id, data);
    if (!updated) {
      return res.status(404).json({ error: 'Expense Record Not Found.' });
    }

    await invalidateUserExpenseCaches(req.user.id);
    await evaluateBudgetPaceAlerts(req.user.id, String(data.date || '').slice(0, 10)).catch(() => {});

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Expenses',
      action: 'Updated',
      target: `Expense ${updated.item_name}`,
      details: `Updated expense ${updated.id} (${updated.currency} ${Number(updated.total_price).toFixed(2)}, taxTag=${updated.tax_relief_category}).`,
    });

    return res.json({
      message: 'Expense Record Updated Successfully.',
      expense: toExpenseDto(updated),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Expense.');
  }
}

// 4. 删除支出记录
async function removeExpense(req, res) {
  try {
    const existing = await expensesDb.getExpenseById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Expense Record Not Found.' });
    }
    await expensesDb.deleteExpense(req.params.id, req.user.id);
    await invalidateUserExpenseCaches(req.user.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Expenses',
      action: 'Deleted',
      target: `Expense ${existing.item_name}`,
      details: `Deleted expense record ${existing.id}.`,
    });

    return res.json({ message: 'Expense Record Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Delete Expense.');
  }
}

// 5. AI 收据图片 OCR 扫描并写入数据库
async function aiScanExpense(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please Upload A Receipt Image (JPG, PNG, WebP, Or PDF).' });
    }

    const quota = await assertAndConsumeAiQuota(req.user.id, req.user.role, 'expense_ocr');
    const extracted = await scanExpenseReceipt(req.file.buffer, req.file.mimetype);

    const autoSave = String(req.body?.autoSave || 'true') === 'true';
    // 预览模式（autoSave=false）前端已在本地压缩原图，仅在小图或 autoSave=true 时回传，避免响应体冗余膨胀
    const uploadedImageDataUrl =
      req.file.buffer &&
      String(req.file.mimetype || '').startsWith('image/') &&
      (autoSave || req.file.buffer.length <= 200 * 1024)
        ? `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`
        : '';

    const normalized = normalizeExpensePayload({
      ...extracted,
      document_image: uploadedImageDataUrl,
      entry_source: 'ai_scan',
      currency: extracted.currency || req.user.currency || 'MYR',
    });
    const fx = await convertToMyr(normalized.total_price, normalized.currency);
    normalized.exchange_rate = fx.exchange_rate;
    normalized.base_amount_myr = fx.base_amount_myr;

    let savedExpense = null;
    if (autoSave) {
      const saved = await expensesDb.createExpenseWithItems(req.user.id, normalized);
      savedExpense = toExpenseDto(saved);
      await invalidateUserExpenseCaches(req.user.id);
      await evaluateBudgetPaceAlerts(req.user.id, String(normalized.date || '').slice(0, 10)).catch(() => {});
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Expenses',
      action: 'AI Scan',
      target: `Receipt ${normalized.item_name}`,
      details: `AI receipt scan extracted ${normalized.items_line.length} line items (total ${normalized.currency} ${normalized.total_price.toFixed(2)}).`,
    });

    return res.status(201).json({
      message: autoSave
        ? 'AI Receipt Scan Completed And Saved To Database Successfully.'
        : 'AI Receipt Scan Completed. Review Extracted Details Below.',
      extracted: normalized,
      expense: savedExpense,
      aiQuota: quota,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Scan Expense Receipt.');
  }
}

// 6. 免费语音 / WhatsApp 快捷记账解析（支持预览或直接入库）
async function quickParseExpense(req, res) {
  try {
    const { text, auto_save = false } = req.validatedBody || req.body || {};
    const parsed = await parseQuickTransactionText(text, 'expense');
    if (parsed.total_price <= 0) {
      return res.status(400).json({
        error: 'Could Not Detect An Amount. Try Saying e.g. "Nasi Lemak RM 15.50 DuitNow".',
      });
    }

    const fx = await convertToMyr(parsed.total_price, parsed.currency || req.user.currency || 'MYR');
    parsed.exchange_rate = fx.exchange_rate;
    parsed.base_amount_myr = fx.base_amount_myr;

    let savedExpense = null;
    if (auto_save) {
      const saved = await expensesDb.createExpenseWithItems(req.user.id, parsed);
      savedExpense = toExpenseDto(saved);
      await invalidateUserExpenseCaches(req.user.id);
      await evaluateBudgetPaceAlerts(req.user.id, String(parsed.date || '').slice(0, 10)).catch(() => {});
      await insertAuditLog({
        actorUserId: req.user.id,
        actor: `${req.user.fullName} (${req.user.email})`,
        role: req.user.role,
        module: 'Expenses',
        action: 'Voice/WhatsApp Quick Log',
        target: `Expense ${parsed.item_name}`,
        details: `Quick logged ${parsed.currency} ${parsed.total_price.toFixed(2)} from voice/WhatsApp note.`,
      });
    }

    return res.status(auto_save ? 201 : 200).json({
      message: auto_save
        ? 'Voice / WhatsApp Expense Parsed And Saved To Database.'
        : 'Voice / WhatsApp Note Parsed Successfully.',
      parsed,
      expense: savedExpense,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Parse Quick Expense.');
  }
}

// 7. 任意语言语音录音转写 + 智能解析（支持全球任意语言与混合语种）
async function voiceTranscribeExpense(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please Record Audio First.' });
    }
    const ai = await transcribeVoiceAudio(req.file.buffer, req.file.mimetype, 'expense');
    if (!ai || !ai.transcript) {
      return res.status(422).json({
        error: 'Could Not Transcribe Audio Clearly. Please Speak Closer To Microphone Or Type Below.',
      });
    }

    const total = Number(ai.total_price || 0);
    const parsed =
      total > 0
        ? normalizeExpensePayload({
            ...ai,
            entry_source: 'voice_whatsapp',
            currency: ai.currency || req.user.currency || 'MYR',
            notes: `voice transcript: ${ai.transcript.slice(0, 180)}`,
          })
        : await parseQuickTransactionText(ai.transcript, 'expense');

    const fx = await convertToMyr(parsed.total_price || 0, parsed.currency || req.user.currency || 'MYR');
    parsed.exchange_rate = fx.exchange_rate;
    parsed.base_amount_myr = fx.base_amount_myr;

    return res.json({
      message: 'Voice Transcribed Successfully.',
      transcript: ai.transcript,
      detected_language: ai.detected_language || 'auto',
      parsed: parsed.total_price > 0 ? parsed : null,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Transcribe Voice Audio.');
  }
}

module.exports = {
  listExpenses,
  createExpense,
  updateExpense,
  removeExpense,
  aiScanExpense,
  quickParseExpense,
  voiceTranscribeExpense,
};
