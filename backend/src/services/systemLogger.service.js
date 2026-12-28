/**
 * 文件说明：全系统结构化运行日志与故障诊断服务（记录全部 API 请求/输出、业务动作、异常堆栈，支持按日滚动保存至 backend/logs/system-YYYY-MM-DD.log 供开发与生产快速定位）
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LOG_DIR = path.resolve(__dirname, '../../logs');
const RETENTION_DAYS = 14;
const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'oldpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'cvv',
  'cardnumber',
  'card_number',
  'smtp_pass',
  'mail_password',
  'apikey',
  'api_key',
]);

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function getLogFilePath(dateStr = new Date().toISOString().slice(0, 10)) {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))
    ? String(dateStr)
    : new Date().toISOString().slice(0, 10);
  return path.join(LOG_DIR, `system-${safeDate}.log`);
}

// 1. 递归脱敏敏感字段，防止密码、Token、卡号或密钥写入日志
function redactObject(val, depth = 0) {
  if (val === null || val === undefined) return val;
  if (depth > 4) return '[Truncated]';
  if (Array.isArray(val)) return val.slice(0, 20).map((item) => redactObject(item, depth + 1));
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_KEYS.has(String(k).toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof val === 'string' && val.length > 500) {
    return `${val.slice(0, 500)}...[truncated]`;
  }
  return val;
}

// 2. 异步写入单条结构化 JSON 日志（非阻塞，绝不拖慢 10,000+ 并发请求）
function logSystemEvent(level = 'info', category = 'system', message = '', meta = {}) {
  try {
    ensureLogDir();
    const entry = {
      ts: new Date().toISOString(),
      env: process.env.NODE_ENV || 'development',
      level: String(level || 'info').toLowerCase(),
      category: String(category || 'system'),
      message: String(message || ''),
      ...redactObject(meta),
    };
    const line = JSON.stringify(entry) + '\n';
    fs.appendFile(getLogFilePath(), line, 'utf8', () => {});
  } catch {
    // 日志写入失败不影响主业务
  }
}

// 3. Express 全局请求/响应与报错捕获中间件
function httpRequestLogger(req, res, next) {
  const start = process.hrtime.bigint();
  const requestId = crypto.randomUUID().slice(0, 8);
  req.requestId = requestId;

  let capturedErrorBody = null;
  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === 'object') {
      capturedErrorBody = body.error || body.message || null;
    }
    return origJson(body);
  };

  res.on('finish', () => {
    // 跳过高频静态健康检查成功日志，减少噪音；报错时照常记录
    if (req.originalUrl === '/api/health' && res.statusCode < 400) return;

    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const status = res.statusCode;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';

    logSystemEvent(level, 'http', `${req.method} ${req.originalUrl} -> ${status}`, {
      requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode: status,
      durationMs: Number(durationMs.toFixed(2)),
      userId: req.user?.id || null,
      userRole: req.user?.role || null,
      ip: req.ip || req.socket?.remoteAddress || null,
      ...(capturedErrorBody ? { outputError: capturedErrorBody } : {}),
    });
  });

  next();
}

// 4. 清理超过 14 天的历史日志文件
function pruneOldLogs() {
  try {
    ensureLogDir();
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const file of fs.readdirSync(LOG_DIR)) {
      if (!/^system-\d{4}-\d{2}-\d{2}\.log$/.test(file)) continue;
      const fullPath = path.join(LOG_DIR, file);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {
    // ignore
  }
}

// 5. 读取最近结构化日志（供 Super Admin 或 AI 排障工具按级别/关键词检索）
function readRecentSystemLogs({ date = '', level = '', category = '', search = '', lines = 150 } = {}) {
  try {
    const filePath = getLogFilePath(date || new Date().toISOString().slice(0, 10));
    if (!fs.existsSync(filePath)) {
      return { file: path.basename(filePath), totalMatched: 0, entries: [] };
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    const allLines = raw.trim().split('\n').filter(Boolean);
    const maxLines = Math.min(Math.max(Number(lines) || 150, 1), 1000);
    const cleanLevel = String(level || '').trim().toLowerCase();
    const cleanCategory = String(category || '').trim().toLowerCase();
    const cleanSearch = String(search || '').trim().toLowerCase();

    const parsed = [];
    for (let i = allLines.length - 1; i >= 0; i -= 1) {
      try {
        const obj = JSON.parse(allLines[i]);
        if (cleanLevel && cleanLevel !== 'all' && obj.level !== cleanLevel) continue;
        if (cleanCategory && cleanCategory !== 'all' && obj.category !== cleanCategory) continue;
        if (cleanSearch && !allLines[i].toLowerCase().includes(cleanSearch)) continue;
        parsed.push(obj);
        if (parsed.length >= maxLines) break;
      } catch {
        // skip malformed line
      }
    }

    return {
      file: path.basename(filePath),
      totalMatched: parsed.length,
      entries: parsed,
    };
  } catch (err) {
    return { file: '', totalMatched: 0, entries: [], error: err.message };
  }
}

module.exports = {
  LOG_DIR,
  logSystemEvent,
  httpRequestLogger,
  pruneOldLogs,
  readRecentSystemLogs,
};
