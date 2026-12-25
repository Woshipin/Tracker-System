/**
 * 文件说明：安全响应头、分布式 Redis/内存限流中间件、UUID 参数校验与日期/输入清理工具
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

// 3. 安全 HTTP 响应头中间件（允许同源 microphone 以支持浏览器免费语音记账）
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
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

// 6. 安全格式化 PostgreSQL DATE / JS Date 为标准 YYYY-MM-DD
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

module.exports = {
  UUID_REGEX,
  isValidUuid,
  validateUuidParam,
  securityHeaders,
  createRateLimiter,
  cleanLowerText,
  cleanText,
  toMoney,
  formatPgDate,
};
