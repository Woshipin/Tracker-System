/**
 * 文件说明：安全响应头、分布式 Redis/内存限流中间件、UUID/日期参数校验与安全错误响应工具
 */

const { incrementRateCounter } = require('../config/cache');

// 1. 统一 UUID 格式正则（防止恶意 URL 注入与无效 ID 探测）
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

// 2. 路由 UUID 参数校验中间件
function validateUuidParam(paramName = 'id') {
  return (req, res, next) => {
    const val = req.params?.[paramName];
    if (!isValidUuid(val)) {
      return res.status(400).json({
        error: `Invalid ${paramName} format. A valid UUID is required.`,
      });
    }
    return next();
  };
}

// 3. 安全 HTTP 响应头中间件（含 CSP、HSTS、防点击劫持，同时保留同源 microphone 支持浏览器免费语音记账）
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.removeHeader('X-Powered-By');
  next();
}

// 4. 分布式限流中间件工厂（优先使用 Redis 分布式计数，无 Redis 时平滑降级为本地内存计数）
function createRateLimiter({ windowMs = 60 * 1000, max = 120, keyPrefix = 'global' } = {}) {
  return async (req, res, next) => {
    if (process.env.DISABLE_RATE_LIMIT === 'true' || process.env.NODE_ENV === 'test') {
      return next();
    }
    try {
      const ip = req.ip || req.socket?.remoteAddress || 'unknown';
      const key = `rl:${keyPrefix}:${ip}`;
      const { count, resetAt } = await incrementRateCounter(key, windowMs);
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - count)));

      if (count > max) {
        const retryAfterSec = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: `Too Many Requests. Please Try Again In ${retryAfterSec} Seconds.`,
        });
      }
      return next();
    } catch {
      return next();
    }
  };
}

// 5. 文本与金额安全清理工具
function cleanLowerText(value, fallback = '', maxLen = 180) {
  const str = String(value ?? '').trim().toLowerCase();
  if (!str) return fallback;
  return str.slice(0, maxLen);
}

function cleanText(value, fallback = '', maxLen = 500) {
  const str = String(value ?? '').trim();
  if (!str) return fallback;
  return str.slice(0, maxLen);
}

function toMoney(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Number(num.toFixed(2));
}

// 6. 严格校验 YYYY-MM-DD 日历日期与 YYYY-MM 月份格式（防止非法日期触发 PostgreSQL 500 错误）
function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidYearMonth(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!/^\d{4}-\d{2}$/.test(s)) return false;
  const [y, m] = s.split('-').map(Number);
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12;
}

// 7. 将 YYYY-MM 转换为索引与分区裁剪友好的左闭右开日期区间 [start, endExclusive)
function monthToDateRange(yearMonth) {
  if (!isValidYearMonth(yearMonth)) return null;
  const [y, m] = yearMonth.trim().split('-').map(Number);
  const start = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const endExclusive = `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}-01`;
  return { start, endExclusive };
}

// 8. 统一校验查询参数中的日期与月份，不合法时立即抛出 400 错误
function assertValidDateFilters({ month = '', startDate = '', endDate = '', year = '' } = {}) {
  if (year && !/^\d{4}$/.test(String(year).trim())) {
    const err = new Error('Invalid year format. Expected YYYY.');
    err.statusCode = 400;
    throw err;
  }
  if (month && !isValidYearMonth(String(month).trim())) {
    const err = new Error('Invalid month format. Expected YYYY-MM.');
    err.statusCode = 400;
    throw err;
  }
  if (startDate && !isValidIsoDate(String(startDate).trim())) {
    const err = new Error('Invalid startDate format. Expected YYYY-MM-DD.');
    err.statusCode = 400;
    throw err;
  }
  if (endDate && !isValidIsoDate(String(endDate).trim())) {
    const err = new Error('Invalid endDate format. Expected YYYY-MM-DD.');
    err.statusCode = 400;
    throw err;
  }
}

// 9. 安全格式化 PostgreSQL DATE / JS Date 为标准 YYYY-MM-DD
function formatPgDate(value, fallback = '') {
  if (!value) return fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 10. 统一安全错误响应函数（保留明确的 4xx 业务提示，并将常见数据库校验异常转成易懂白话文，绝不泄露底层 SQL/堆栈）
function sendSafeError(res, err, fallbackMessage = 'Something went wrong. Please try again.') {
  if (!err) {
    return res.status(500).json({ error: fallbackMessage });
  }
  if (err.code === '22007' || err.code === '22008') {
    return res.status(400).json({ error: 'The date or time format is invalid. Please pick a valid date and try again.' });
  }
  if (err.code === '22P02') {
    return res.status(400).json({ error: 'One of the selected options or numbers is invalid. Please check your input and try again.' });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: 'A duplicate record already exists. Please check and avoid saving the same entry twice.' });
  }
  if (err.code === '23503') {
    return res.status(400).json({ error: 'The linked friend or record could not be found. Please refresh the page and select again.' });
  }
  if (err.code === '23502') {
    return res.status(400).json({ error: 'Some required information is missing. Please fill in all required (*) fields.' });
  }
  if (err.code === '22001') {
    return res.status(400).json({ error: 'One of your text inputs is too long. Please shorten it and try again.' });
  }
  if (err.code === '22003') {
    return res.status(400).json({ error: 'The number you entered is too large. Please enter a valid amount.' });
  }
  const status = Number(err.statusCode) || 500;
  if (status >= 400 && status < 500) {
    const payload = { error: err.message || 'Please check your input and try again.' };
    if (err.code && typeof err.code === 'string') payload.code = err.code;
    return res.status(status).json(payload);
  }
  if (process.env.NODE_ENV !== 'test') {
    console.error('[Server Error]', err.message || err);
  }
  return res.status(500).json({ error: fallbackMessage });
}

module.exports = {
  UUID_REGEX,
  isValidUuid,
  validateUuidParam,
  securityHeaders,
  createRateLimiter,
  cleanLowerText,
  cleanText,
  toMoney,
  isValidIsoDate,
  isValidYearMonth,
  monthToDateRange,
  assertValidDateFilters,
  formatPgDate,
  sendSafeError,
};
