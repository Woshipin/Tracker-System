/**
 * 文件说明：分布式缓存与限流存储（优先连接免费 Redis / Upstash Redis，本地未启动 Redis 时自动降级为有界 LRU 内存缓存）
 */

const Redis = require('ioredis');

const REDIS_URL = (process.env.REDIS_URL || '').trim();
const MAX_LOCAL_ENTRIES = 5000;

let redisClient = null;
let redisReady = false;

// 1. 若配置了 REDIS_URL，自动建立非阻塞长连接（失败不崩溃，随时可切回内存兜底）
if (REDIS_URL) {
  try {
    redisClient = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2500,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
    });
    redisClient.on('ready', () => {
      redisReady = true;
      console.log('Redis connected cleanly (distributed cache & rate-limit active).');
    });
    redisClient.on('error', () => {
      redisReady = false;
    });
    redisClient.on('close', () => {
      redisReady = false;
    });
  } catch {
    redisClient = null;
    redisReady = false;
  }
}

// 2. 本地有界内存缓存（当未部署 Redis 时提供毫秒级热点缓存与滑动窗口限流）
const localCache = new Map();
const localRateBuckets = new Map();

function pruneLocalCache() {
  const now = Date.now();
  for (const [k, v] of localCache.entries()) {
    if (v.expiresAt <= now) localCache.delete(k);
  }
  if (localCache.size > MAX_LOCAL_ENTRIES) {
    const excess = localCache.size - MAX_LOCAL_ENTRIES;
    let removed = 0;
    for (const k of localCache.keys()) {
      localCache.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

setInterval(() => {
  pruneLocalCache();
  const now = Date.now();
  for (const [k, v] of localRateBuckets.entries()) {
    if (v.resetAt <= now) localRateBuckets.delete(k);
  }
}, 60 * 1000).unref();

// 3. 读取 JSON 缓存
async function cacheGet(key) {
  if (redisClient && redisReady) {
    try {
      const raw = await redisClient.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      // 回落至本地缓存
    }
  }
  const hit = localCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    localCache.delete(key);
    return null;
  }
  return hit.value;
}

// 4. 写入 JSON 缓存（默认 TTL 60 秒）
async function cacheSet(key, value, ttlSeconds = 60) {
  const safeTtl = Math.max(5, Number(ttlSeconds) || 60);
  if (redisClient && redisReady) {
    try {
      await redisClient.set(key, JSON.stringify(value), 'EX', safeTtl);
      return true;
    } catch {
      // 回落至本地缓存
    }
  }
  pruneLocalCache();
  localCache.set(key, { value, expiresAt: Date.now() + safeTtl * 1000 });
  return true;
}

// 5. 按前缀批量清理缓存（数据变更后立即失效热点统计）
async function cacheDelPrefix(prefix) {
  for (const k of localCache.keys()) {
    if (k.startsWith(prefix)) localCache.delete(k);
  }
  if (redisClient && redisReady) {
    try {
      const keys = await redisClient.keys(`${prefix}*`);
      if (keys.length > 0) await redisClient.del(...keys);
    } catch {
      // 忽略清理异常
    }
  }
}

// 6. 分布式固定/滑动窗口计数（供安全限流中间件调用）
async function incrementRateCounter(key, windowMs) {
  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
  if (redisClient && redisReady) {
    try {
      const count = await redisClient.incr(key);
      if (count === 1) {
        await redisClient.pexpire(key, windowMs);
      }
      const pttl = await redisClient.pttl(key);
      return {
        count,
        resetAt: Date.now() + (pttl > 0 ? pttl : windowMs),
        backend: 'redis',
      };
    } catch {
      // 降级本地计数
    }
  }

  const now = Date.now();
  const entry = localRateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + windowSec * 1000 };
    localRateBuckets.set(key, fresh);
    return { ...fresh, backend: 'memory' };
  }
  entry.count += 1;
  return { ...entry, backend: 'memory' };
}

function getCacheStatus() {
  return {
    mode: redisClient && redisReady ? 'redis' : 'memory_lru_fallback',
    redisConfigured: Boolean(REDIS_URL),
    redisReady,
    localKeys: localCache.size,
  };
}

module.exports = {
  cacheGet,
  cacheSet,
  cacheDelPrefix,
  incrementRateCounter,
  getCacheStatus,
  getRedisClient: () => (redisReady ? redisClient : null),
};
