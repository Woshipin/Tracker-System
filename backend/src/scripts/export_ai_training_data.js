/**
 * 文件说明：从 PostgreSQL 导出管理员已审核通过（status = 'approved'）的脱敏聊天样本 + 真实账本匿名化模式（支出/收入/预算/周期账单），
 * 自动同步合并至 ai-fine-tuning/dataset/tracker_sft_dataset.jsonl，重新导出 Gemini/LoRA 训练集并运行全量回归评测。
 * 用法：npm run ai:sync-training
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const pool = require('../config/db');
const { redactPiiForTraining } = require('../chat/db/chat.db');

// 静态精选新功能高质量多语种样本（覆盖税率%/服务费%、自定义分账、Budget/Recurring 写入、AI Document Scan 与跨语种记账）
const CURATED_NEW_FEATURE_SAMPLES = [
  {
    category: 'expense_tax_extra_charge',
    language: 'zh',
    redacted_prompt: '帮我记一笔今天晚餐 120 块，加 10% extra charge 和 6% SST，刷卡付的',
    redacted_reply: JSON.stringify([
      {
        name: 'expense_add',
        arguments: {
          expenses: [
            {
              items_name: '晚餐',
              category: 'dining',
              payment_method: 'card',
              original_total_price: 120,
              extra_charge_type: 'percent',
              extra_charge_value: 10,
              extra_charge_amount: 12,
              tax_rate: 6,
              total_tax: 7.2,
              total_price: 139.2,
            },
          ],
        },
      },
    ]),
  },
  {
    category: 'custom_split_amount',
    language: 'zh',
    redacted_prompt: '刚才那顿火锅总共 150 块，帮我 tag 好友 Alex 付特定金额 RM 45',
    redacted_reply: JSON.stringify([
      {
        name: 'tag_friend',
        arguments: {
          friend_name: 'Alex',
          expense_match: '火锅',
          split_mode: 'custom',
          custom_amount: 45,
        },
      },
    ]),
  },
  {
    category: 'budget_set',
    language: 'zh',
    redacted_prompt: '帮我设置这个月 dining 分类预算 RM 800，达到 80% 提醒我',
    redacted_reply: JSON.stringify([
      {
        name: 'budget_set',
        arguments: {
          category: 'dining',
          monthly_limit: 800,
          period_type: 'monthly',
          alert_threshold_pct: 80,
        },
      },
    ]),
  },
  {
    category: 'recurring_bill_add',
    language: 'en',
    redacted_prompt: 'Set a monthly recurring fixed salary income of RM 5500 via bank transfer',
    redacted_reply: JSON.stringify([
      {
        name: 'recurring_bill_add',
        arguments: {
          rule_name: 'Monthly Fixed Salary',
          entry_type: 'income',
          category: 'salary',
          amount: 5500,
          currency: 'MYR',
          payment_method: 'bank_transfer',
          frequency: 'monthly',
        },
      },
    ]),
  },
  {
    category: 'recurring_bill_add',
    language: 'ms',
    redacted_prompt: 'Tambah bil berulang bulanan sewa rumah RM 1200 guna DuitNow',
    redacted_reply: JSON.stringify([
      {
        name: 'recurring_bill_add',
        arguments: {
          rule_name: 'Sewa Rumah',
          entry_type: 'expense',
          category: 'utilities',
          amount: 1200,
          currency: 'MYR',
          payment_method: 'duitnow',
          frequency: 'monthly',
        },
      },
    ]),
  },
  {
    category: 'multilingual_expense',
    language: 'ja',
    redacted_prompt: '今日ラーメン 1200円 を現金で払いました、支出に記録して',
    redacted_reply: JSON.stringify([
      {
        name: 'expense_add',
        arguments: {
          expenses: [
            {
              items_name: 'ラーメン',
              category: 'dining',
              payment_method: 'cash',
              currency: 'JPY',
              original_total_price: 1200,
              total_price: 1200,
            },
          ],
        },
      },
    ]),
  },
  {
    category: 'feature_ai_document_scan',
    language: 'zh',
    redacted_prompt: 'AI Document Scan 扫描收据后会直接存入数据库吗？图片和额外备注会保存在哪里？',
    redacted_reply:
      '不会直接写入哦！上传收据或工资单后，AI Document Scan 会先在弹窗里展示可编辑预览表、Items Line 明细、单据原图预览框以及自动分组整理好的 Notes（包含门店地址、小票号、折扣积分等主表未收纳信息）。你可以在弹窗里自由修改或删除，确认无误后点击 Submit 才会连同单据图片与分组 Notes 一起存入数据库！',
  },
];

async function buildAnonymizedLedgerSamples() {
  const generated = [];

  // 1. 从真实 expense_record 提取匿名化记账模式（严禁暴露任何个人姓名/邮箱/隐私）
  try {
    const { rows: expRows } = await pool.query(`
      SELECT item_name, category, payment_method, currency,
             original_total_price, total_tax, extra_charge_type, extra_charge_value, extra_charge_amount, total_price
      FROM expense_record
      WHERE item_name <> '' AND total_price > 0
      ORDER BY created_at DESC
      LIMIT 25
    `);
    const seen = new Set();
    for (const r of expRows) {
      const cleanName = redactPiiForTraining(String(r.item_name || '').trim()).slice(0, 48);
      if (!cleanName || seen.has(cleanName.toLowerCase())) continue;
      seen.add(cleanName.toLowerCase());
      const cur = String(r.currency || 'MYR').toUpperCase();
      const orig = Number(r.original_total_price || 0);
      const tax = Number(r.total_tax || 0);
      const extraAmt = Number(r.extra_charge_amount || 0);
      const total = Number(r.total_price || 0);
      const pm = String(r.payment_method || 'cash');
      const cat = String(r.category || 'other');
      const taxPart = tax > 0 ? `，税费 ${cur} ${tax.toFixed(2)}` : '';
      const extraPart = extraAmt > 0 ? `，额外费用 ${cur} ${extraAmt.toFixed(2)}` : '';
      generated.push({
        id: `db_exp_${generated.length + 1}`,
        category: `db_ledger_expense_${cat}`,
        language: /[\u4e00-\u9fff]/.test(cleanName) ? 'zh' : 'en',
        redacted_prompt: `帮我记录一笔支出：${cleanName}，金额 ${cur} ${orig.toFixed(2)}${extraPart}${taxPart}，使用 ${pm} 支付`,
        redacted_reply: JSON.stringify([
          {
            name: 'expense_add',
            arguments: {
              expenses: [
                {
                  items_name: cleanName,
                  category: cat,
                  payment_method: pm,
                  currency: cur,
                  original_total_price: orig,
                  extra_charge_type: r.extra_charge_type || 'fixed',
                  extra_charge_value: Number(r.extra_charge_value || 0),
                  extra_charge_amount: extraAmt,
                  total_tax: tax,
                  total_price: total,
                },
              ],
            },
          },
        ]),
      });
    }
  } catch (err) {
    console.warn('[WARN] Skipping expense_record pattern mining:', err.message);
  }

  // 2. 从真实 income_records 提取匿名化收入模式
  try {
    const { rows: incRows } = await pool.query(`
      SELECT income_name, category, currency, total_amount
      FROM income_records
      WHERE income_name <> '' AND total_amount > 0
      ORDER BY created_at DESC
      LIMIT 12
    `);
    const seen = new Set();
    for (const r of incRows) {
      const cleanName = redactPiiForTraining(String(r.income_name || '').trim()).slice(0, 48);
      if (!cleanName || seen.has(cleanName.toLowerCase())) continue;
      seen.add(cleanName.toLowerCase());
      const cur = String(r.currency || 'MYR').toUpperCase();
      const amt = Number(r.total_amount || 0);
      const cat = String(r.category || 'salary');
      generated.push({
        id: `db_inc_${generated.length + 1}`,
        category: `db_ledger_income_${cat}`,
        language: /[\u4e00-\u9fff]/.test(cleanName) ? 'zh' : 'en',
        redacted_prompt: `Log income ${cleanName} (${cat}) for ${cur} ${amt.toFixed(2)}`,
        redacted_reply: JSON.stringify([
          {
            name: 'income_add',
            arguments: {
              income_name: cleanName,
              category: cat,
              total_amount: amt,
            },
          },
        ]),
      });
    }
  } catch (err) {
    console.warn('[WARN] Skipping income_records pattern mining:', err.message);
  }

  // 3. 从真实 budgets / recurring_rules 提取匿名化预算与周期规则模式
  try {
    const { rows: bRows } = await pool.query(`
      SELECT category, period_type, monthly_limit, alert_threshold_pct
      FROM budgets
      WHERE monthly_limit > 0
      ORDER BY updated_at DESC
      LIMIT 8
    `);
    const seenCat = new Set();
    for (const b of bRows) {
      const cat = String(b.category || 'other').toLowerCase();
      if (seenCat.has(cat)) continue;
      seenCat.add(cat);
      generated.push({
        id: `db_budget_${generated.length + 1}`,
        category: 'db_ledger_budget',
        language: 'en',
        redacted_prompt: `Set my ${b.period_type || 'monthly'} budget for ${cat} to RM ${Number(b.monthly_limit).toFixed(2)} with ${Number(b.alert_threshold_pct || 80)}% alert`,
        redacted_reply: JSON.stringify([
          {
            name: 'budget_set',
            arguments: {
              category: cat,
              period_type: b.period_type || 'monthly',
              monthly_limit: Number(b.monthly_limit),
              alert_threshold_pct: Number(b.alert_threshold_pct || 80),
            },
          },
        ]),
      });
    }
  } catch (err) {
    console.warn('[WARN] Skipping budgets pattern mining:', err.message);
  }

  try {
    const { rows: rRows } = await pool.query(`
      SELECT rule_name, entry_type, category, amount, currency, payment_method, frequency
      FROM recurring_rules
      WHERE rule_name <> '' AND amount > 0
      ORDER BY created_at DESC
      LIMIT 8
    `);
    const seenRule = new Set();
    for (const rr of rRows) {
      const cleanName = redactPiiForTraining(String(rr.rule_name || '').trim()).slice(0, 48);
      if (!cleanName || seenRule.has(cleanName.toLowerCase())) continue;
      seenRule.add(cleanName.toLowerCase());
      generated.push({
        id: `db_rec_${generated.length + 1}`,
        category: 'db_ledger_recurring',
        language: 'en',
        redacted_prompt: `Create a ${rr.frequency || 'monthly'} recurring ${rr.entry_type || 'expense'} for ${cleanName} (${rr.currency || 'MYR'} ${Number(rr.amount).toFixed(2)})`,
        redacted_reply: JSON.stringify([
          {
            name: 'recurring_bill_add',
            arguments: {
              rule_name: cleanName,
              entry_type: rr.entry_type || 'expense',
              category: rr.category || 'other',
              amount: Number(rr.amount),
              currency: rr.currency || 'MYR',
              payment_method: rr.payment_method || 'duitnow',
              frequency: rr.frequency || 'monthly',
            },
          },
        ]),
      });
    }
  } catch (err) {
    console.warn('[WARN] Skipping recurring_rules pattern mining:', err.message);
  }

  return generated;
}

async function exportApprovedTrainingData() {
  const aiRoot = path.resolve(__dirname, '../../../ai-fine-tuning');
  const exportDir = path.join(aiRoot, 'exports');
  fs.mkdirSync(exportDir, { recursive: true });

  // 1. 读取管理员显式审核通过的正向聊天样本（严禁将未审核或负样本混入 SFT）
  let approvedChatSamples = [];
  try {
    const { rows } = await pool.query(
      `SELECT id, category, language, redacted_prompt, redacted_reply, rating
       FROM ai_training_samples
       WHERE status = 'approved' AND rating = 'up'
       ORDER BY updated_at ASC`
    );
    approvedChatSamples = rows.map((r) => ({
      id: r.id,
      category: r.category || 'user_feedback_approved',
      language: r.language || 'en',
      redacted_prompt: redactPiiForTraining(r.redacted_prompt),
      redacted_reply: redactPiiForTraining(r.redacted_reply),
    }));
  } catch (err) {
    console.warn('[WARN] ai_training_samples query skipped:', err.message);
  }

  // 2. 结合 DB 真实账本匿名化模式 + 最新功能精选样本
  const dbLedgerSamples = await buildAnonymizedLedgerSamples();
  const combinedSamples = [...approvedChatSamples, ...dbLedgerSamples, ...CURATED_NEW_FEATURE_SAMPLES];

  const approvedPath = path.join(exportDir, 'approved_from_db.json');
  fs.writeFileSync(approvedPath, JSON.stringify(combinedSamples, null, 2), 'utf8');
  console.log(
    `[OK] Exported ${approvedChatSamples.length} approved chat + ${dbLedgerSamples.length} anonymized DB ledger + ${CURATED_NEW_FEATURE_SAMPLES.length} curated feature samples -> ${approvedPath}`
  );

  // 3. 调用 Python prepare_finetune.py 合并去重、重新导出 Gemini/LoRA JSONL 并跑完回归评测
  const pyExe = path.join(aiRoot, '.venv', 'Scripts', 'python.exe');
  const scriptPath = path.join(aiRoot, 'scripts', 'prepare_finetune.py');
  const runner = fs.existsSync(pyExe) ? pyExe : 'python';

  const result = spawnSync(runner, [scriptPath, '--sync-approved', approvedPath], {
    cwd: aiRoot,
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    throw new Error(`prepare_finetune.py exited with status ${result.status}`);
  }
}

exportApprovedTrainingData()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('AI training data sync failed:', err.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
