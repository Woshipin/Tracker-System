/**
 * 文件说明：收入模块控制器（支持多产品明细行 CRUD、多币种 MYR 实时换算、AI 单据扫描、快捷记账、缓存同步与审计日志）
 */

const incomeDb = require('../db/income.db');
const { toIncomeDto, normalizeIncomePayload } = require('../model/income.model');
const { assertAndConsumeAiQuota, scanIncomeSlip, transcribeVoiceAudio } = require('../../services/gemini.service');
const { convertToMyr } = require('../../fx/services/fx.service');
const { parseQuickTransactionText } = require('../../expenses/services/quickParser.service');
const { cacheDelPrefix } = require('../../config/cache');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { sendSafeError } = require('../../middleware/security');

async function invalidateUserIncomeCaches(userId) {
  await Promise.all([
    cacheDelPrefix(`dash:${userId}`),
    cacheDelPrefix(`counts:${userId}`),
    cacheDelPrefix(`inc_cnt:${userId}`),
  ]);
}

// 1. 分页查询收入记录
async function listIncome(req, res) {
  try {
    const result = await incomeDb.listUserIncome(req.user.id, {
      search: String(req.query.search || '').trim(),
      category: String(req.query.category || '').trim(),
      month: String(req.query.month || '').trim(),
      startDate: String(req.query.startDate || req.query.start_date || '').trim(),
      endDate: String(req.query.endDate || req.query.end_date || '').trim(),
      page: req.query.page,
      limit: req.query.limit || 25,
      cursor: String(req.query.cursor || '').trim(),
      skipCount: req.query.skip_count === '1' || req.query.skipCount === 'true',
    });
    return res.json({
      income: result.rows.map(toIncomeDto),
      pagination: result.pagination,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Income Records.');
  }
}

// 2. 新增收入记录
async function createIncome(req, res) {
  try {
    const data = normalizeIncomePayload({
      ...(req.body || {}),
      currency: req.body?.currency || req.user.currency || 'MYR',
    });

    if (!data.income_name) {
      return res.status(400).json({ error: 'Income Name Is Required.' });
    }
    if (data.total_amount <= 0 && data.items_line.length === 0) {
      return res.status(400).json({ error: 'Total Amount Must Be Greater Than 0 Or Include At Least One Line Item.' });
    }

    const fx = await convertToMyr(data.total_amount, data.currency);
    data.exchange_rate = fx.exchange_rate;
    data.base_amount_myr = fx.base_amount_myr;

    const saved = await incomeDb.createIncomeRecord(req.user.id, data);
    await invalidateUserIncomeCaches(req.user.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Income',
      action: 'Created',
      target: `Income ${saved.income_name}`,
      details: `Created income (${saved.category}, total ${saved.currency} ${Number(saved.total_amount).toFixed(2)}, ${saved.items_line.length} items).`,
    });

    return res.status(201).json({
      message: 'Income Record Saved Successfully.',
      income: toIncomeDto(saved),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Create Income Record.');
  }
}

// 3. 更新收入记录
async function updateIncome(req, res) {
  try {
    const data = normalizeIncomePayload({
      ...(req.body || {}),
      currency: req.body?.currency || req.user.currency || 'MYR',
    });

    if (!data.income_name) {
      return res.status(400).json({ error: 'Income Name Is Required.' });
    }

    const fx = await convertToMyr(data.total_amount, data.currency);
    data.exchange_rate = fx.exchange_rate;
    data.base_amount_myr = fx.base_amount_myr;

    const updated = await incomeDb.updateIncomeRecord(req.params.id, req.user.id, data);
    if (!updated) {
      return res.status(404).json({ error: 'Income Record Not Found.' });
    }
    await invalidateUserIncomeCaches(req.user.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Income',
      action: 'Updated',
      target: `Income ${updated.income_name}`,
      details: `Updated income ${updated.id} (total ${updated.currency} ${Number(updated.total_amount).toFixed(2)}).`,
    });

    return res.json({
      message: 'Income Record Updated Successfully.',
      income: toIncomeDto(updated),
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Income Record.');
  }
}

// 4. 删除收入记录（同步清理 Dashboard 与侧边栏计数缓存）
async function removeIncome(req, res) {
  try {
    const existing = await incomeDb.getIncomeById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Income Record Not Found.' });
    }
    await incomeDb.deleteIncomeRecord(req.params.id, req.user.id);
    await invalidateUserIncomeCaches(req.user.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Income',
      action: 'Deleted',
      target: `Income ${existing.income_name}`,
      details: `Deleted income record ${existing.id}.`,
    });

    return res.json({ message: 'Income Record Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Delete Income Record.');
  }
}

// 5. AI 扫描收入/销售单据并保存至数据库（自动执行外币 MYR 换算并清理缓存）
async function aiScanIncome(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please Upload A Payslip, Sales Receipt, Or Transfer Slip Image.' });
    }
    const quota = await assertAndConsumeAiQuota(req.user.id, req.user.role, 'income_ocr');
    const extracted = await scanIncomeSlip(req.file.buffer, req.file.mimetype);

    const autoSave = String(req.body?.autoSave || 'true') === 'true';
    // 预览模式（autoSave=false）前端已在本地压缩原图，仅在小图或 autoSave=true 时回传，避免响应体冗余膨胀
    const uploadedImageDataUrl =
      req.file.buffer &&
      String(req.file.mimetype || '').startsWith('image/') &&
      (autoSave || req.file.buffer.length <= 200 * 1024)
        ? `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`
        : '';

    const normalized = normalizeIncomePayload({
      ...extracted,
      document_image: uploadedImageDataUrl,
      source: 'ai_scan',
      currency: extracted.currency || req.user.currency || 'MYR',
    });
    const fx = await convertToMyr(normalized.total_amount, normalized.currency);
    normalized.exchange_rate = fx.exchange_rate;
    normalized.base_amount_myr = fx.base_amount_myr;

    let savedIncome = null;
    if (autoSave) {
      const saved = await incomeDb.createIncomeRecord(req.user.id, normalized);
      savedIncome = toIncomeDto(saved);
      await invalidateUserIncomeCaches(req.user.id);
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Income',
      action: 'AI Scan',
      target: `Income ${normalized.income_name}`,
      details: `AI income slip scan extracted ${normalized.items_line.length} items (total ${normalized.currency} ${normalized.total_amount.toFixed(2)}).`,
    });

    return res.status(201).json({
      message: autoSave
        ? 'AI Income Slip Scanned And Saved To Database Successfully.'
        : 'AI Income Slip Scanned Successfully.',
      extracted: normalized,
      income: savedIncome,
      aiQuota: quota,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Scan Income Slip.');
  }
}

// 6. 免费语音 / WhatsApp 快捷收入解析（补齐外币换算与审计留痕）
async function quickParseIncome(req, res) {
  try {
    const { text, auto_save = false } = req.validatedBody || req.body || {};
    const parsed = await parseQuickTransactionText(text, 'income');
    if (parsed.total_amount <= 0) {
      return res.status(400).json({
        error: 'Could Not Detect An Amount. Try Saying e.g. "Sold Keyboard RM 220".',
      });
    }
    const fx = await convertToMyr(parsed.total_amount, parsed.currency || req.user.currency || 'MYR');
    parsed.exchange_rate = fx.exchange_rate;
    parsed.base_amount_myr = fx.base_amount_myr;

    let savedIncome = null;
    if (auto_save) {
      const saved = await incomeDb.createIncomeRecord(req.user.id, parsed);
      savedIncome = toIncomeDto(saved);
      await invalidateUserIncomeCaches(req.user.id);
      await insertAuditLog({
        actorUserId: req.user.id,
        actor: `${req.user.fullName} (${req.user.email})`,
        role: req.user.role,
        module: 'Income',
        action: 'Voice/WhatsApp Quick Log',
        target: `Income ${parsed.income_name}`,
        details: `Quick logged income ${parsed.currency} ${parsed.total_amount.toFixed(2)} from voice/WhatsApp note.`,
      });
    }
    return res.status(auto_save ? 201 : 200).json({
      message: auto_save ? 'Quick Income Saved To Database.' : 'Quick Income Parsed Successfully.',
      parsed,
      income: savedIncome,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Parse Quick Income.');
  }
}

// 7. 任意语言语音录音转写 + 收入智能解析
async function voiceTranscribeIncome(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please Record Audio First.' });
    }
    const ai = await transcribeVoiceAudio(req.file.buffer, req.file.mimetype, 'income');
    if (!ai || !ai.transcript) {
      return res.status(422).json({
        error: 'Could Not Transcribe Audio Clearly. Please Speak Closer To Microphone Or Type Below.',
      });
    }

    const total = Number(ai.total_amount ?? ai.total_price ?? 0);
    const parsed =
      total > 0
        ? normalizeIncomePayload({
            ...ai,
            total_amount: total,
            entry_source: 'voice_whatsapp',
            currency: ai.currency || req.user.currency || 'MYR',
            notes: `voice transcript: ${ai.transcript.slice(0, 180)}`,
          })
        : await parseQuickTransactionText(ai.transcript, 'income');

    const fx = await convertToMyr(parsed.total_amount || 0, parsed.currency || req.user.currency || 'MYR');
    parsed.exchange_rate = fx.exchange_rate;
    parsed.base_amount_myr = fx.base_amount_myr;

    return res.json({
      message: 'Voice Transcribed Successfully.',
      transcript: ai.transcript,
      detected_language: ai.detected_language || 'auto',
      parsed: parsed.total_amount > 0 ? parsed : null,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Transcribe Voice Audio.');
  }
}

module.exports = { listIncome, createIncome, updateIncome, removeIncome, aiScanIncome, quickParseIncome, voiceTranscribeIncome };
