/**
 * 文件说明：多引擎免费 AI 服务（优先 Google Gemini 2.5 Flash，备选 Groq / OpenRouter / Pollinations 免费接口 + 本地兜底）
 * 负责收据 OCR 扫描、收入单据扫描、财务健康分析、AI 财务对话与月度配额校验。
 */

const { GoogleGenAI } = require('@google/genai');
const pool = require('../config/db');
const { getUserEffectivePlan } = require('./entitlements.service');

// 1. 获取当前账单月份（格式 YYYY-MM）
function getCurrentBillingMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

// 2. 获取当前有效的 AI 引擎信息（供前端展示）
function getActiveAiProviderInfo() {
  if ((process.env.GEMINI_API_KEY || '').trim()) {
    return { provider: 'google_gemini', model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' };
  }
  if ((process.env.GROQ_API_KEY || '').trim()) {
    return { provider: 'groq', model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile' };
  }
  if ((process.env.OPENROUTER_API_KEY || '').trim()) {
    return { provider: 'openrouter', model: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-exp:free' };
  }
  return { provider: 'pollinations_free', model: 'openai-free' };
}

// 3. 查询用户当月 AI 额度状态（Super Admin 恒定无限；其余账号支持单账号 ai_quota_override 覆盖套餐默认配额）
async function getUserAiQuotaStatus(userId, userRole) {
  const billingMonth = getCurrentBillingMonth();

  if (userRole === 'superadmin') {
    const usedRes = await pool.query(
      'SELECT COUNT(*)::int AS used FROM ai_usage_logs WHERE user_id = $1 AND billing_month = $2',
      [userId, billingMonth]
    );
    return {
      billingMonth,
      used: usedRes.rows[0]?.used || 0,
      limit: -1,
      remaining: -1,
      isUnlimited: true,
      planName: 'Super Admin',
      provider: getActiveAiProviderInfo(),
    };
  }

  const [plan, userOverrideRes, usedRes] = await Promise.all([
    userRole === 'admin' ? Promise.resolve(null) : getUserEffectivePlan(userId, userRole),
    pool.query('SELECT ai_quota_override FROM users WHERE id = $1 LIMIT 1', [userId]),
    pool.query(
      'SELECT COUNT(*)::int AS used FROM ai_usage_logs WHERE user_id = $1 AND billing_month = $2',
      [userId, billingMonth]
    ),
  ]);

  const overrideVal = userOverrideRes.rows[0]?.ai_quota_override;
  const hasOverride = overrideVal !== null && overrideVal !== undefined;
  const limit = hasOverride ? Number(overrideVal) : userRole === 'admin' ? -1 : Number(plan.aiMonthlyLimit);
  const used = usedRes.rows[0]?.used || 0;
  const isUnlimited = limit < 0;

  return {
    billingMonth,
    used,
    limit,
    remaining: isUnlimited ? -1 : Math.max(0, limit - used),
    isUnlimited,
    hasOverride,
    planId: plan?.id || null,
    planName: userRole === 'admin' ? 'Admin' : plan?.name || 'Free Plan',
    provider: getActiveAiProviderInfo(),
  };
}

// 4. 事务级原子校验并扣减一次 AI 使用次数（通过用户行锁 FOR UPDATE 彻底防止高并发超额刷用）
async function assertAndConsumeAiQuota(userId, userRole, featureType) {
  const billingMonth = getCurrentBillingMonth();
  const isSuperAdmin = userRole === 'superadmin';
  const plan = isSuperAdmin || userRole === 'admin' ? null : await getUserEffectivePlan(userId, userRole);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 锁定当前用户行，使同一账号的并发 AI 请求串行排队核验额度
    const userRes = await client.query('SELECT id, ai_quota_override FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const overrideVal = userRes.rows[0]?.ai_quota_override;
    const hasOverride = !isSuperAdmin && overrideVal !== null && overrideVal !== undefined;
    const limit = isSuperAdmin
      ? -1
      : hasOverride
      ? Number(overrideVal)
      : userRole === 'admin'
      ? -1
      : Number(plan.aiMonthlyLimit);
    const isUnlimited = limit < 0;
    const planName = isSuperAdmin ? 'Super Admin' : userRole === 'admin' ? 'Admin' : plan.name;

    const usedRes = await client.query(
      'SELECT COUNT(*)::int AS used FROM ai_usage_logs WHERE user_id = $1 AND billing_month = $2',
      [userId, billingMonth]
    );
    const used = usedRes.rows[0]?.used || 0;

    if (!isUnlimited && used >= limit) {
      await client.query('ROLLBACK');
      const err = new Error(
        `Monthly AI Usage Limit Reached (${used}/${limit} On ${planName}). Upgrade Your Plan For More AI Scans & Analyses.`
      );
      err.statusCode = 403;
      throw err;
    }

    await client.query(
      'INSERT INTO ai_usage_logs (user_id, feature_type, billing_month) VALUES ($1, $2, $3)',
      [userId, featureType, billingMonth]
    );
    await client.query('COMMIT');

    return {
      billingMonth,
      used: used + 1,
      limit,
      remaining: isUnlimited ? -1 : Math.max(0, limit - (used + 1)),
      isUnlimited,
      planId: plan?.id || null,
      planName,
      provider: getActiveAiProviderInfo(),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// 5. 清理 AI 返回的 Markdown 代码块，提取纯 JSON
function stripMarkdownFences(rawText) {
  if (!rawText) return '';
  return String(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

// 6. 调用 Google Gemini 免费 API（支持图片/PDF OCR 与财务分析）
async function callGemini({ contents, systemInstruction }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const ai = new GoogleGenAI({ apiKey });
  const preferredModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const modelsToTry = [...new Set([preferredModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash'])];

  let lastError = null;
  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });
      const text = stripMarkdownFences(response.text || '');
      return JSON.parse(text);
    } catch (err) {
      lastError = err;
    }
  }
  console.warn('Gemini 调用失败，尝试备用免费引擎:', lastError?.message);
  return null;
}

// 7. 调用 OpenAI 兼容免费接口（Groq / OpenRouter / Pollinations 无 Key 免费接口）
async function callOpenAiCompatible({ url, apiKey, model, systemInstruction, userContent, timeoutMs = 18000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.15,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userContent },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    const cleaned = stripMarkdownFences(raw);
    return JSON.parse(cleaned);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 8. 统一 AI 路由调度（Gemini -> Groq -> OpenRouter -> Pollinations -> null）
async function runMultiProviderJson({ prompt, systemInstruction, imageBase64 = null, mimeType = null }) {
  // 引擎 1：Google Gemini 2.5 Flash（免费最强，原生支持图片/PDF OCR）
  if ((process.env.GEMINI_API_KEY || '').trim()) {
    const contents = imageBase64
      ? [
          {
            role: 'user',
            parts: [{ text: prompt }, { inlineData: { mimeType, data: imageBase64 } }],
          },
        ]
      : prompt;
    const result = await callGemini({ contents, systemInstruction });
    if (result) return result;
  }

  // 组装 OpenAI 兼容格式消息
  const userContent =
    imageBase64 && mimeType && mimeType.startsWith('image/')
      ? [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        ]
      : prompt;

  // 引擎 2：Groq 免费 API（Llama 4 Scout 视觉 / Llama 3.3 70B 极速对话）
  if ((process.env.GROQ_API_KEY || '').trim()) {
    const groqModel = imageBase64
      ? process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct'
      : process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    const result = await callOpenAiCompatible({
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY.trim(),
      model: groqModel,
      systemInstruction,
      userContent,
    });
    if (result) return result;
  }

  // 引擎 3：OpenRouter 免费模型
  if ((process.env.OPENROUTER_API_KEY || '').trim()) {
    const result = await callOpenAiCompatible({
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: process.env.OPENROUTER_API_KEY.trim(),
      model: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-exp:free',
      systemInstruction,
      userContent,
    });
    if (result) return result;
  }

  // 引擎 4：Pollinations 免费免 Key 接口（非测试环境下尝试）
  if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_POLLINATIONS !== 'true') {
    const result = await callOpenAiCompatible({
      url: 'https://text.pollinations.ai/openai',
      apiKey: '',
      model: 'openai',
      systemInstruction,
      userContent,
      timeoutMs: 12000,
    });
    if (result) return result;
  }

  return null;
}

// 8b. 通用收据数学校验与对账（兼容任何折扣、优惠券、额外费用 Extra Charge % 或固定金额、含税价与单行 apply_tax / apply_extra_charge）
function reconcileExpenseOcrResult(raw = {}) {
  const result = { ...raw };
  const printedSubtotal = Number(result.original_total_price ?? 0) || 0;
  const printedTax = Math.max(0, Number(result.total_tax ?? 0) || 0);
  const printedTaxRate = Math.max(0, Math.min(100, Number(result.tax_rate ?? 0) || 0));

  // 统一合并为 extra_charge_type / extra_charge_value / extra_charge_amount（兼容模型偶尔返回的旧字段名）
  const legacySc = Math.max(0, Number(result.service_charge ?? 0) || 0);
  const legacyScRate = Math.max(0, Math.min(100, Number(result.service_charge_rate ?? 0) || 0));
  const legacyOther = Number(result.other_charges ?? 0) || 0;

  let extraChargeType =
    String(result.extra_charge_type || '').toLowerCase() === 'percent' ||
    (legacyScRate > 0 && !result.extra_charge_type)
      ? 'percent'
      : 'fixed';
  let extraChargeAmount = Math.max(
    0,
    Number(
      result.extra_charge_amount !== undefined
        ? result.extra_charge_amount
        : legacySc + Math.max(0, legacyOther)
    ) || 0
  );
  let extraChargeValue = Math.max(
    0,
    Number(
      result.extra_charge_value !== undefined
        ? result.extra_charge_value
        : extraChargeType === 'percent'
        ? legacyScRate
        : extraChargeAmount
    ) || 0
  );

  const printedGrandTotal = Math.max(0, Number(result.total_price ?? 0) || 0);

  let items = Array.isArray(result.items_line)
    ? result.items_line
        .filter((it) => String(it?.items_name || it?.item_name || '').trim().length > 0)
        .map((it) => {
          const qty = Math.max(1, Math.round(Number(it.quantity ?? 1) || 1));
          const unit = Math.max(0, Number(it.unit_price ?? it.original_price ?? 0) || 0);
          const applyTax = it.apply_tax !== undefined ? Boolean(it.apply_tax) : true;
          const applyExtraCharge = it.apply_extra_charge !== undefined ? Boolean(it.apply_extra_charge) : true;
          const tax = applyTax ? Math.max(0, Number(it.tax ?? 0) || 0) : 0;
          return {
            items_name: String(it.items_name || it.item_name).trim(),
            quantity: qty,
            unit_price: Number(unit.toFixed(2)),
            original_price: Number(unit.toFixed(2)),
            tax: Number(tax.toFixed(2)),
            total_price: Number((qty * unit + tax).toFixed(2)),
            apply_tax: applyTax,
            apply_extra_charge: applyExtraCharge,
          };
        })
    : [];

  // 若打印总额存在，计算目标净小计（扣除税费与 Extra Charge）
  const rawItemsSum = Number(items.reduce((s, it) => s + it.quantity * it.original_price, 0).toFixed(2));
  const derivedSubtotalFromGrand =
    printedGrandTotal > 0
      ? Number(Math.max(0, printedGrandTotal - printedTax - extraChargeAmount).toFixed(2))
      : 0;

  let targetSubtotal = printedSubtotal > 0 ? printedSubtotal : derivedSubtotalFromGrand;

  // 若打印了小计且打印了总额，检查含税价重复计税或差额校准
  if (printedGrandTotal > 0) {
    if (
      printedTax > 0 &&
      Math.abs(targetSubtotal - printedGrandTotal) <= 0.05 &&
      Math.abs(targetSubtotal + printedTax + extraChargeAmount - printedGrandTotal) > 0.05
    ) {
      targetSubtotal = Number(Math.max(0, printedGrandTotal - printedTax - extraChargeAmount).toFixed(2));
    }

    const checkSum = Number((targetSubtotal + printedTax + extraChargeAmount).toFixed(2));
    const diff = Number((printedGrandTotal - checkSum).toFixed(2));
    if (Math.abs(diff) > 0.1) {
      targetSubtotal = Number(Math.max(0, printedGrandTotal - printedTax - extraChargeAmount).toFixed(2));
    }
  }

  // 若明细行原始价格总和与目标净小计不一致（例如单品下方有折扣行未扣减），按比例自动校准单价使明细与净小计严格一致
  if (items.length > 0 && targetSubtotal > 0 && rawItemsSum > 0 && Math.abs(rawItemsSum - targetSubtotal) > 0.02) {
    const ratio = targetSubtotal / rawItemsSum;
    let running = 0;
    items = items.map((it, idx) => {
      const isLast = idx === items.length - 1;
      const lineNet = isLast
        ? Number(Math.max(0, targetSubtotal - running).toFixed(2))
        : Number((it.quantity * it.original_price * ratio).toFixed(2));
      running = Number((running + lineNet).toFixed(2));
      const unitNet = Number((lineNet / it.quantity).toFixed(2));
      return {
        ...it,
        unit_price: unitNet,
        original_price: unitNet,
        tax: 0,
        total_price: Number((it.quantity * unitNet).toFixed(2)),
      };
    });
    targetSubtotal = Number(items.reduce((s, it) => s + it.quantity * it.original_price, 0).toFixed(2));
  }

  const finalOriginalTotal = targetSubtotal > 0 ? Number(targetSubtotal.toFixed(2)) : rawItemsSum;

  // 若小票有多个明细行且存在税费，仅按开启 apply_tax 的商品净额比例精确分摊税额
  if (items.length > 0 && printedTax > 0) {
    const existingItemTaxSum = Number(items.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2));
    if (Math.abs(existingItemTaxSum - printedTax) > 0.02) {
      const taxableItems = items.filter((it) => it.apply_tax !== false);
      const baseSum = taxableItems.reduce((s, it) => s + it.quantity * it.original_price, 0);
      let taxRunning = 0;
      let taxableSeen = 0;
      items = items.map((it) => {
        const lineSub = Number((it.quantity * it.original_price).toFixed(2));
        if (it.apply_tax === false) {
          return { ...it, tax: 0, total_price: lineSub };
        }
        taxableSeen += 1;
        const isLastTaxable = taxableSeen === taxableItems.length;
        const itemTax = isLastTaxable
          ? Number(Math.max(0, printedTax - taxRunning).toFixed(2))
          : baseSum > 0
          ? Number(((printedTax * lineSub) / baseSum).toFixed(2))
          : Number((printedTax / Math.max(1, taxableItems.length)).toFixed(2));
        taxRunning = Number((taxRunning + itemTax).toFixed(2));
        return {
          ...it,
          tax: itemTax,
          total_price: Number((lineSub + itemTax).toFixed(2)),
        };
      });
    }
  }

  if (extraChargeType === 'percent' && extraChargeValue > 0 && extraChargeAmount === 0 && finalOriginalTotal > 0) {
    extraChargeAmount = Number(((finalOriginalTotal * extraChargeValue) / 100).toFixed(2));
  }

  const finalTotalPrice =
    printedGrandTotal > 0
      ? Number(printedGrandTotal.toFixed(2))
      : Number((finalOriginalTotal + extraChargeAmount + printedTax).toFixed(2));

  // 清理已废弃字段，确保仅返回标准新结构
  delete result.service_charge;
  delete result.service_charge_rate;
  delete result.other_charges;

  return {
    ...result,
    items_name: String(result.items_name || result.item_name || '').trim(),
    original_total_price: finalOriginalTotal,
    tax_rate: printedTaxRate,
    total_tax: Number(printedTax.toFixed(2)),
    extra_charge_type: extraChargeType,
    extra_charge_value: Number(extraChargeValue.toFixed(2)),
    extra_charge_amount: Number(extraChargeAmount.toFixed(2)),
    total_price: finalTotalPrice,
    items_line: items,
  };
}

// 8c. 通用收入单据数学校验（已彻底移除 income items_line，确保 total_amount 严格等于实收净额）
function reconcileIncomeOcrResult(raw = {}) {
  const result = { ...raw };
  const printedGrandTotal = Math.max(0, Number(result.total_amount ?? 0) || 0);
  const printedTax = Math.max(0, Number(result.total_tax ?? 0) || 0);
  const printedOrig = Math.max(0, Number(result.original_total_price ?? 0) || 0);

  delete result.items_line;
  delete result.items;

  return {
    ...result,
    income_name: String(result.income_name || '').trim(),
    reference: String(result.reference || '').trim(),
    original_total_price: Number(
      (printedOrig > 0 ? printedOrig : Math.max(0, printedGrandTotal - printedTax)).toFixed(2)
    ),
    total_tax: Number(printedTax.toFixed(2)),
    total_amount: Number((printedGrandTotal > 0 ? printedGrandTotal : printedOrig).toFixed(2)),
  };
}

// 9. 支出收据 OCR 扫描（完整保留商家全称、精确日期年份、完整明细行、Extra Charge 与结构化 Notes，严禁返回假 Mock 数据）
async function scanExpenseReceipt(buffer, mimeType) {
  const now = new Date();
  const todayDate = now.toISOString().slice(0, 10);

  const prompt = `Extract ALL expense details from this receipt/invoice with 100% completeness and accuracy. Return ONLY strict JSON:
{
  "items_name": "COMPLETE verbatim merchant / store / company name printed at the top header (NEVER shorten or drop words like 'SERVICES CENTER', 'SDN BHD', 'ENTERPRISE', 'RESTAURANT')",
  "category": "one of: dining, groceries, transport, utilities, shopping, health, entertainment, travel, education, other",
  "date": "YYYY-MM-DD (READ THE EXACT PRINTED DATE & YEAR on the receipt! NEVER replace a printed year like 2024 or 2025 with ${now.getFullYear()})",
  "time": "HH:MM:SS (24-hour format if printed on receipt, else empty string '')",
  "payment_method": "one of: cash, card, duitnow, bank_transfer, e_wallet, other (infer 'cash' if Cash/Change/Paid cash is shown, 'card' if Visa/Mastercard/Debit/Credit/Terminal is shown, 'duitnow' if DuitNow/QR is shown, 'bank_transfer' if FPX/IBG/Bank Transfer is shown, 'e_wallet' if TnG/GrabPay/Boost/ShopeePay is shown)",
  "currency": "3-letter ISO currency code like MYR, SGD, USD, GBP, EUR, JPY, CNY",
  "tax_relief_category": "auto-detect Malaysia LHDN tax relief tag: one of none, lifestyle, medical, education, childcare, sspn, sports, ev_charging",
  "original_total_price": number,
  "tax_rate": number,
  "total_tax": number,
  "extra_charge_type": "either 'percent' (for e.g. 10% service charge) or 'fixed' (for e.g. RM 1.00 delivery/packaging fee)",
  "extra_charge_value": number,
  "extra_charge_amount": number,
  "total_price": number,
  "notes": "structured multi-line sections containing ALL extra receipt info NOT stored in the main table columns (see Rule 10)",
  "items_line": [
    {
      "items_name": "COMPLETE product code + description verbatim (do NOT truncate)",
      "quantity": number,
      "unit_price": number,
      "original_price": number,
      "tax": number,
      "total_price": number,
      "apply_tax": true,
      "apply_extra_charge": true
    }
  ]
}
CRITICAL ACCURACY RULES (UNIVERSAL FOR EVERY RECEIPT TYPE — DINING, GROCERIES, RETAIL, COMPUTER/HARDWARE, SHOPPING, E-COMMERCE, UTILITIES, FUEL, MEDICAL, TRAVEL):
1. FULL VERBATIM NAMES: Copy the COMPLETE merchant/store name into "items_name" (e.g. if header says "I NET COMPUTER SERVICES CENTER", output "I NET COMPUTER SERVICES CENTER", NOT "i net computer service"). Copy each item's FULL code + description into items_line[].items_name.
2. EXACT DATE & YEAR: Read the exact date printed on the receipt (e.g. "14/12/2024" or "12/14/2024" -> "2024-12-14"). If currency is MYR/SGD/GBP/AUD and date is ambiguous like 05/06/2025, prefer DD/MM/YYYY. NEVER replace a printed year with today's year. Only use ${todayDate} if NO date is printed anywhere on the receipt.
3. UNIT PRICE ("unit_price" & "original_price"): MUST ALWAYS be the NET PER-UNIT price (NOT the line total when quantity > 1). Example: if receipt prints "2 x Latte  15.00", output quantity=2, unit_price=7.50, original_price=7.50, total_price=15.00.
4. WEIGHTED / FRACTIONAL ITEMS: For grocery/fresh items sold by weight (e.g. "0.45kg @ 12.00/kg = 5.40"), set quantity=1, unit_price=5.40, original_price=5.40, total_price=5.40, and include weight in items_name.
5. DISCOUNTS & PROMOS: Subtract item-level discounts so unit_price/original_price is the NET unit price after discount. NEVER output a discount as a positive line item.
6. SUBTOTAL ("original_total_price"): Must equal the receipt's NET Sub-Total after discounts and BEFORE extra charge and tax. Sum of (quantity * original_price) across items_line MUST equal original_total_price.
7. EXTRA CHARGE & TAX: Put service charge (e.g. 10% SC -> extra_charge_type="percent", extra_charge_value=10, extra_charge_amount=calculated) OR delivery/packaging/platform fee (e.g. RM 2.00 -> extra_charge_type="fixed", extra_charge_value=2, extra_charge_amount=2). Put SST/GST/VAT/Service Tax (e.g. 6% ST) in "total_tax" and "tax_rate". Set item "apply_tax"=false if an item is explicitly marked Zero-rated (Z) / Tax-Exempt on a taxed receipt.
8. GRAND TOTAL ("total_price"): Must ALWAYS equal the exact final "Total" / "Total Paid" / "Amount Paid" printed on the receipt. NEVER confuse "Previous balance", "Card balance", "Cash tendered", or "Change" with total_price.
9. TAX-INCLUSIVE RECEIPTS: If prices already include tax and receipt says "Incl. Tax X", set original_total_price = total_price - total_tax - extra_charge_amount so tax is NOT double-counted.
10. STRUCTURED SECTIONED NOTES ("notes"): Capture EVERY useful printed detail NOT already in the table fields above, COMPLETELY without cutting off any text: full store address, all phone numbers, SSM/GST/VAT registration number, customer name/address, receipt/invoice/transaction/order number, cashier/terminal/table number, payment details (card last 4 digits, auth code, cash tendered & change), discounts/vouchers/loyalty points, warranty/return notes. Format cleanly with section headers and bullet points separated by blank lines (\\n\\n):
[Merchant Info]
- Branch / Address: ...
- Phone / Reg No: ...

[Receipt Details]
- Receipt / Transaction No: ...
- Customer / Cashier: ...

[Payment & Discounts]
- Payment Details: ...
- Discounts / Remarks: ...
Only include sections and lines that actually appear on the document. Preserve the original language/casing.`;

  const aiResult = await runMultiProviderJson({
    prompt,
    systemInstruction:
      'You are an expert forensic accounting OCR extractor. Extract every printed field verbatim and completely without truncating names, addresses, or dates. Return valid JSON only.',
    imageBase64: buffer ? buffer.toString('base64') : null,
    mimeType,
  });

  if (aiResult && (aiResult.items_name || aiResult.total_price)) {
    return reconcileExpenseOcrResult(aiResult);
  }

  const err = new Error('AI OCR could not extract readable expense data from this document. Please check image clarity or AI API configuration.');
  err.statusCode = 422;
  throw err;
}

// 10. 收入单据 OCR 扫描（完整保留付款方/雇主全称、精确日期年份、参考号与结构化明细 Notes，不再使用 items_line，严禁返回假 Mock 数据）
async function scanIncomeSlip(buffer, mimeType) {
  const now = new Date();
  const todayDate = now.toISOString().slice(0, 10);

  const prompt = `Extract ALL income details from this payslip, sales receipt, invoice, or bank transfer slip with 100% completeness and accuracy. Return ONLY strict JSON:
{
  "income_name": "COMPLETE verbatim payer, employer, company, client, or sales description (NEVER shorten or truncate the full name)",
  "category": "one of: salary, sales, freelance, business, investment, rental, bonus, refund, other",
  "reference": "exact reference / invoice / payslip / transaction number printed on document, or empty string ''",
  "date": "YYYY-MM-DD (READ THE EXACT PRINTED DATE & YEAR on the document! NEVER replace a printed year with ${now.getFullYear()})",
  "time": "HH:MM:SS (24-hour format if printed, else empty string '')",
  "currency": "3-letter ISO currency code like MYR, SGD, USD, GBP, EUR, JPY, CNY",
  "original_total_price": number,
  "total_tax": number,
  "total_amount": number,
  "notes": "structured multi-line sections containing ALL extra document info & breakdown NOT stored in the main table columns (see Rule 5)"
}
CRITICAL ACCURACY RULES (UNIVERSAL FOR ALL INCOME DOCUMENTS — PAYSLIPS, FREELANCE INVOICES, SIDE HUSTLES/GIGS, OWN SALES/E-COMMERCE, BANK TRANSFERS, RENTAL, DIVIDENDS, REFUNDS):
1. FULL VERBATIM NAMES & EXACT DATE: Copy the COMPLETE employer/payer/client/company name into "income_name" without truncating any words. Read the EXACT date and year printed on the document (only use ${todayDate} if no date is printed at all).
2. PAYSLIPS / SALARY (category="salary"): "total_amount" MUST be the NET PAY (take-home pay after EPF/KWSP, SOCSO/PERKESO, EIS, PCB/tax deductions), NOT gross pay. Put full employer name in "income_name", pay period/slip ID in "reference", and full Gross Pay + Allowances + Statutory Deductions breakdown into sectioned "notes".
3. FREELANCE / CONSULTING / SIDE HUSTLE / GIG PAYOUTS (category="freelance" or "business" or "other"): Put complete client/platform/project name in "income_name", invoice/payout ID in "reference", and all deliverables, fees, and withholding tax cleanly in "notes". "total_amount" MUST be the exact net amount received.
4. OWN SALES / POS / E-COMMERCE ORDERS / BANK TRANSFERS / RENTAL / INVESTMENT / BONUS / REFUND: Extract exact credited/net amount as "total_amount", full sender/customer/platform name as "income_name", transaction/order/ref ID as "reference", and all itemized products/bank/channel details cleanly in "notes".
5. STRUCTURED SECTIONED NOTES ("notes"): Capture EVERY useful printed detail NOT already in the table columns completely without cutting off any text (employer/sender/client full name & address, bank name & masked account, pay period, gross pay, allowances, deductions like EPF/SOCSO/EIS/PCB, itemized products/deliverables, platform fees, transfer channel/status, remarks). Format cleanly with section headers and bullet points separated by blank lines (\\n\\n):
[Payer / Employer Info]
- Name / Company: ...
- Bank / Account: ...

[Document Breakdown]
- Pay Period / Gross / Items: ...
- Deductions / Fees: ...

[Additional Details]
- Status / Remarks: ...
Only include sections and lines that actually appear on the document. Preserve the original language/casing.`;

  const aiResult = await runMultiProviderJson({
    prompt,
    systemInstruction:
      'You are an expert forensic accounting OCR extractor for income documents, payslips, and transfer slips. Extract every field verbatim and completely without truncating names or dates. Return valid JSON only.',
    imageBase64: buffer ? buffer.toString('base64') : null,
    mimeType,
  });

  if (aiResult && (aiResult.income_name || aiResult.total_amount)) {
    return reconcileIncomeOcrResult(aiResult);
  }

  const err = new Error('AI OCR could not extract readable income data from this document. Please check image clarity or AI API configuration.');
  err.statusCode = 422;
  throw err;
}

// 11. 财务健康全面分析
async function analyzeFinancialHealth(summaryPayload) {
  const prompt = `Analyze this user's real PostgreSQL financial summary and return ONLY strict JSON:
${JSON.stringify(summaryPayload, null, 2)}

Return exact JSON shape:
{
  "healthScore": number (0 to 100),
  "headline": "concise Title Case headline",
  "summary": "2-sentence clear executive summary",
  "anomalies": ["1 to 3 concrete observations"],
  "recommendations": ["2 to 4 specific actionable financial tips"],
  "savingsProjection": number
}`;

  const aiResult = await runMultiProviderJson({
    prompt,
    systemInstruction: 'You are a pragmatic personal & small-business financial advisor. Return valid JSON only.',
  });

  if (aiResult && aiResult.headline) {
    return aiResult;
  }

  const inc = Number(summaryPayload.totalIncome || 0);
  const exp = Number(summaryPayload.totalExpense || 0);
  const net = Number((inc - exp).toFixed(2));
  const rate = inc > 0 ? Math.round((net / inc) * 100) : 0;
  const score = Math.max(20, Math.min(98, 55 + Math.round(rate * 0.45)));

  return {
    healthScore: score,
    headline: net >= 0 ? 'Positive Cash Flow Momentum' : 'Expense Exceeds Current Income',
    summary: `Total recorded income is ${summaryPayload.currency || 'MYR'} ${inc.toFixed(
      2
    )} against ${exp.toFixed(2)} in expenses, leaving a net cash flow of ${net.toFixed(2)} (${rate}% savings rate).`,
    anomalies: [
      summaryPayload.pendingSplitsCount > 0
        ? `You currently have ${summaryPayload.pendingSplitsCount} unpaid friend split(s) totaling ${summaryPayload.currency || 'MYR'} ${Number(summaryPayload.pendingSplitsAmount || 0).toFixed(2)}.`
        : 'All tracked friend splits are settled with no pending balance.',
    ],
    recommendations: [
      'Review your highest expense category and set a clear monthly spending ceiling.',
      'Follow up on unpaid friend splits older than 7 days to recover shared costs faster.',
      'Allocate 20% of positive monthly net cash flow into an emergency reserve.',
    ],
    savingsProjection: net,
  };
}

// 12. AI 财务助手对话
function detectUserReplyLanguage(text = '') {
  const raw = String(text || '').trim();
  if (/[\u4e00-\u9fff]/.test(raw)) return 'zh';
  if (/\b(saya|anda|berapa|belanja|pendapatan|gaji|akaun|bil|kawan|tolong|terima kasih|hari ini|bulan ini)\b/i.test(raw)) {
    return 'ms';
  }
  return 'en';
}

function loadFineTuningSystemContext() {
  try {
    const fs = require('fs');
    const path = require('path');
    const kbPath = path.resolve(__dirname, '../../../ai-fine-tuning/dataset/system_knowledge.json');
    if (fs.existsSync(kbPath)) {
      const kb = JSON.parse(fs.readFileSync(kbPath, 'utf8'));
      const mods = (kb.modules || []).map((m) => `- ${m.title}: ${m.answer_en}`).join('\n');
      return mods ? `\n\nTracker System Knowledge:\n${mods}` : '';
    }
  } catch {
    // ignore
  }
  return '';
}

async function chatFinancialAssistant(userQuestion, summaryPayload, history = []) {
  const lang = detectUserReplyLanguage(userQuestion);
  const langRule =
    lang === 'zh'
      ? 'CRITICAL: Reply ONLY in warm, natural Simplified Chinese (简体中文) because the user asked in Chinese.'
      : lang === 'ms'
      ? 'CRITICAL: Reply ONLY in natural Bahasa Melayu because the user asked in Bahasa Melayu.'
      : 'CRITICAL: Reply ONLY in warm, natural English because the user asked in English.';

  const contextHistory = (Array.isArray(history) ? history.slice(-8) : [])
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const prompt = `User Financial Snapshot:\n${JSON.stringify(
    summaryPayload,
    null,
    2
  )}\n\nRecent Conversation:\n${contextHistory}\n\nUser Question: ${userQuestion}\n\n${langRule}\nReturn ONLY JSON: { "reply": "clear, concise, warm answer as Aria (小追) referencing their exact numbers in the required language" }`;

  const kbContext = loadFineTuningSystemContext();
  const aiResult = await runMultiProviderJson({
    prompt,
    systemInstruction: `You are 小追 (Aria), the warm, empathetic financial assistant inside Tracker System App. Follow strict security redlines (never expose passwords, secrets, full card numbers, or CVV), stay strictly within Tracker System personal finance topics, and ALWAYS reply in the exact same language as the user's current question. ${langRule}${kbContext} Return valid JSON only.`,
  });

  if (aiResult && aiResult.reply) {
    return aiResult;
  }

  const inc = Number(summaryPayload.totalIncome || 0);
  const exp = Number(summaryPayload.totalExpense || 0);
  const net = inc - exp;
  const rate = inc > 0 ? ((net / inc) * 100).toFixed(1) : '0.0';
  const topCat = summaryPayload.topExpenseCategories?.[0]?.category || 'general spending';
  const cur = summaryPayload.currency || 'MYR';

  if (lang === 'zh') {
    return {
      reply: `根据你目前的实时账本数据，总收入为 ${cur} ${inc.toFixed(2)}，总支出为 ${cur} ${exp.toFixed(
        2
      )}，净现金流为 ${cur} ${net.toFixed(2)}（储蓄率 ${rate}%）。当前主要支出分类是 ${topCat}，另外还有 ${
        summaryPayload.pendingSplitsCount || 0
      } 笔未结清的好友分账（${cur} ${Number(summaryPayload.pendingSplitsAmount || 0).toFixed(2)}）。`,
    };
  }
  if (lang === 'ms') {
    return {
      reply: `Berdasarkan rekod langsung anda, jumlah pendapatan ialah ${cur} ${inc.toFixed(
        2
      )} dan perbelanjaan ialah ${cur} ${exp.toFixed(2)}, dengan aliran tunai bersih ${cur} ${net.toFixed(
        2
      )} (kadar simpanan ${rate}%). Kategori perbelanjaan tertinggi ialah ${topCat}, dan terdapat ${
        summaryPayload.pendingSplitsCount || 0
      } bil rakan belum dibayar (${cur} ${Number(summaryPayload.pendingSplitsAmount || 0).toFixed(2)}).`,
    };
  }

  return {
    reply: `Based on your live database records (${summaryPayload.currency || 'MYR'} ${inc.toFixed(
      2
    )} income vs ${exp.toFixed(2)} expense), your net cash flow is ${net.toFixed(
      2
    )} (${rate}% savings rate). Your top expense category is ${topCat}, and you have ${
      summaryPayload.pendingSplitsCount || 0
    } unpaid friend split(s) (${summaryPayload.currency || 'MYR'} ${Number(
      summaryPayload.pendingSplitsAmount || 0
    ).toFixed(2)}). Regarding "${userQuestion}", focusing on settling overdue splits and optimizing ${topCat} will deliver the fastest cash-flow improvement.`,
  };
}

// 12b. 任意语言语音音频转写 + 记账字段提取（Gemini 原生多模态音频理解，自动识别中/英/马/粤/日/韩/混合语言）
async function transcribeVoiceAudio(buffer, mimeType, entryType = 'expense') {
  const now = new Date();
  const todayDate = now.toISOString().slice(0, 10);
  const currentTime = now.toTimeString().slice(0, 8);
  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
  const normalizedMime = cleanMime === 'video/webm' ? 'audio/webm' : cleanMime;

  const isIncome = entryType === 'income';
  const categoryList = isIncome
    ? 'salary, sales, freelance, business, investment, rental, bonus, refund, other'
    : 'dining, groceries, transport, utilities, shopping, health, entertainment, travel, education, other';

  const prompt = `Listen carefully to this voice recording in ANY language (including Chinese, English, Bahasa Melayu, Cantonese, Hokkien, Tamil, Japanese, Korean, Thai, or mixed/code-switched languages like Manglish or Chinese+English).
Return ONLY strict JSON:
{
  "transcript": "exact verbatim transcription in the original spoken language(s) - DO NOT force-translate into English",
  "detected_language": "e.g. zh, en, ms, mixed, ja, ko",
  "${isIncome ? 'income_name' : 'items_name'}": "clean, concise DB-ready title in the EXACT SAME LANGUAGE the user spoke (strip filler words like 'I bought'/'我今天买了'/'semalam beli', keep the core merchant/item name in user's language)",
  "category": "one of: ${categoryList}",
  "date": "YYYY-MM-DD (default ${todayDate} if not mentioned; resolve 'yesterday'/'昨天'/'semalam' relative to ${todayDate})",
  "time": "${currentTime}",
  "payment_method": "one of: cash, card, duitnow, bank_transfer, e_wallet, other",
  "currency": "3-letter ISO currency code (default MYR if RM/块/令吉/ringgit or unspecified)",
  "original_total_price": number,
  "total_tax": number,
  "${isIncome ? 'total_amount' : 'total_price'}": number,
  "tax_relief_category": "one of: none, lifestyle, sports_equipment, medical, education, ev_charging, childcare, domestic_tourism",
  "notes": "short clean DB note in the user's spoken language",
  "items_line": [
    { "items_name": "concise item name in user's spoken language", "quantity": number, "original_price": number, "tax": number, "total_price": number }
  ]
}
RULES:
1. Transcribe accurately in the EXACT language(s) spoken. Never turn Chinese or Malay speech into random English words. Pay special attention to common personal-finance words in Asian/Malaysian accents: "tax", "SST", "GST", "service charge", "DuitNow", "Touch 'n Go", "TNG", "GrabPay", "RM", "cash", "card" (e.g. do NOT mishear "tax" as "kex" or "tex").
2. PRESERVE USER LANGUAGE FOR NAMES & NOTES: Keep "${isIncome ? 'income_name' : 'items_name'}", each "items_line[].items_name", and "notes" in the user's spoken language (NOT forced to English), optimized to be clean and concise for database storage (e.g. "我今天买了一个汉堡，12块，税2块" -> items_name: "汉堡", original_total_price: 12, total_tax: 2, total_price: 14). Only standardized enum fields (category, payment_method, currency, tax_relief_category) must use the English enum keys above.
3. Convert spoken numbers in any language (e.g. 十五块五 -> 15.50, lima belas ringgit -> 15, twenty two fifty -> 22.50) into numeric amounts.
4. If multiple items are mentioned, list each item in items_line with its quantity, unit price, tax, and total_price. Ensure original_total_price + total_tax = ${isIncome ? 'total_amount' : 'total_price'}.
5. Return valid JSON only.`;

  if ((process.env.GEMINI_API_KEY || '').trim() && buffer && buffer.length > 0) {
    const aiResult = await callGemini({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { mimeType: normalizedMime, data: buffer.toString('base64') } },
          ],
        },
      ],
      systemInstruction:
        'You are a world-class multilingual speech-to-text and personal finance extraction engine. Support EVERY human language and code-switching accurately. Return valid JSON only.',
    });
    if (aiResult && typeof aiResult.transcript === 'string') {
      return aiResult;
    }
  }

  return null;
}

// 12c. 任意语言快捷记账文本 AI 解析（支持全球任意语言与混合语言文本）
async function parseMultilingualQuickText(rawText, entryType = 'expense') {
  const now = new Date();
  const todayDate = now.toISOString().slice(0, 10);
  const currentTime = now.toTimeString().slice(0, 8);
  const isIncome = entryType === 'income';
  const categoryList = isIncome
    ? 'salary, sales, freelance, business, investment, rental, bonus, refund, other'
    : 'dining, groceries, transport, utilities, shopping, health, entertainment, travel, education, other';

  const prompt = `Parse and optimize this ${entryType} note (which may be in ANY language or mixed languages) into clean, database-ready structured JSON:
Text: "${String(rawText || '').replace(/"/g, '\\"')}"

Return ONLY strict JSON:
{
  "${isIncome ? 'income_name' : 'items_name'}": "clean, concise DB-ready title in the EXACT SAME LANGUAGE as the input text (strip casual filler words like '我今天买了'/'I bought'/'semalam beli', keep the core product/merchant name in the user's original language - DO NOT translate to English)",
  "category": "one of: ${categoryList}",
  "date": "YYYY-MM-DD (default ${todayDate}; resolve relative dates like yesterday/昨天/semalam relative to ${todayDate})",
  "time": "${currentTime}",
  "payment_method": "one of: cash, card, duitnow, bank_transfer, e_wallet, other",
  "currency": "3-letter ISO currency code (default MYR)",
  "original_total_price": number,
  "total_tax": number,
  "${isIncome ? 'total_amount' : 'total_price'}": number,
  "tax_relief_category": "one of: none, lifestyle, sports_equipment, medical, education, ev_charging, childcare, domestic_tourism",
  "notes": "short clean DB note in the user's original language",
  "items_line": [
    { "items_name": "clean concise item name in the user's original language", "quantity": number, "original_price": number, "tax": number, "total_price": number }
  ]
}
CRITICAL RULES:
1. LANGUAGE PRESERVATION: Keep "${isIncome ? 'income_name' : 'items_name'}", every "items_line[].items_name", and "notes" in the EXACT language the user wrote/spoke (Chinese stays Chinese, Malay stays Malay, Japanese stays Japanese, English stays English). ONLY enum fields (category, payment_method, currency, tax_relief_category) use English enum keys.
2. DB OPTIMIZATION: Clean up spoken filler words, fix punctuation/spacing, split multiple mentioned items cleanly into "items_line" with accurate quantity, original_price, tax, and total_price, and ensure original_total_price + total_tax = ${isIncome ? 'total_amount' : 'total_price'}.`;

  const aiResult = await runMultiProviderJson({
    prompt,
    systemInstruction:
      'You are a multilingual personal finance parser. Understand ANY human language and return valid JSON only.',
  });

  return aiResult && (aiResult.total_price > 0 || aiResult.total_amount > 0) ? aiResult : null;
}

module.exports = {
  getCurrentBillingMonth,
  getActiveAiProviderInfo,
  getUserAiQuotaStatus,
  assertAndConsumeAiQuota,
  scanExpenseReceipt,
  scanIncomeSlip,
  analyzeFinancialHealth,
  chatFinancialAssistant,
  transcribeVoiceAudio,
  parseMultilingualQuickText,
};
