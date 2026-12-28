/**
 * 文件说明：从 PostgreSQL 导出管理员已审核通过（status = 'approved'）的脱敏聊天样本，并自动同步合并至 ai-fine-tuning 数据集与重新评测
 * 用法：npm run ai:sync-training
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const pool = require('../config/db');
const { redactPiiForTraining } = require('../chat/db/chat.db');

async function exportApprovedTrainingData() {
  const aiRoot = path.resolve(__dirname, '../../../ai-fine-tuning');
  const exportDir = path.join(aiRoot, 'exports');
  fs.mkdirSync(exportDir, { recursive: true });

  // 1. 只读取管理员显式审核通过的正向样本（严禁将未审核或负样本混入 SFT）
  const { rows } = await pool.query(
    `SELECT id, category, language, redacted_prompt, redacted_reply, rating
     FROM ai_training_samples
     WHERE status = 'approved' AND rating = 'up'
     ORDER BY updated_at ASC`
  );

  const safeSamples = rows.map((r) => ({
    id: r.id,
    category: r.category || 'user_feedback_approved',
    language: r.language || 'en',
    redacted_prompt: redactPiiForTraining(r.redacted_prompt),
    redacted_reply: redactPiiForTraining(r.redacted_reply),
  }));

  const approvedPath = path.join(exportDir, 'approved_from_db.json');
  fs.writeFileSync(approvedPath, JSON.stringify(safeSamples, null, 2), 'utf8');
  console.log(`[OK] Exported ${safeSamples.length} approved redacted sample(s) from PostgreSQL -> ${approvedPath}`);

  // 2. 调用 Python prepare_finetune.py 合并去重、重新导出 Gemini/LoRA JSONL 并跑完 18 条回归评测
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
