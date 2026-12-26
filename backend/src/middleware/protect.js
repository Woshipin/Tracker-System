/**
 * 文件说明：身份认证、1小时无操作自动登出校验、高并发一致性会话缓存、角色权限与页面访问保护中间件
 */

const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { cacheGet, cacheSet, cacheDel, cacheDelPrefix, cacheGetOrLoad } = require('../config/cache');
const { isValidUuid } = require('./security');
const { checkUserPageAccess, resolveUserPagePermissions } = require('../services/entitlements.service');

// 1. JWT 密钥（生产环境强制要求强密钥，杜绝弱默认密钥上线）与 1 小时空闲超时配置
const rawAccessSecret = (process.env.JWT_ACCESS_SECRET || '').trim();
if (process.env.NODE_ENV === 'production' && rawAccessSecret.length < 32) {
  throw new Error('SECURITY ERROR: JWT_ACCESS_SECRET must be set to at least 32 characters in production.');
}
const ACCESS_SECRET = rawAccessSecret || 'tracker_system_access_secret_key_local_dev';
const SESSION_IDLE_TIMEOUT_MS = Number(process.env.SESSION_IDLE_TIMEOUT_MS) || 60 * 60 * 1000;

// 2. 立即失效指定用户或会话的鉴权缓存（登出、改密、封禁、改角色时同步调用，保证 0 延迟即时生效）
async function invalidateAuthCache(userId = null, sessionId = null) {
  if (sessionId) {
    await cacheDel(`auth:sess:${sessionId}`);
  }
  if (userId) {
    await cacheDel(`auth:user:${userId}`);
    await cacheDelPrefix(`ent:${userId}:`);
  }
}

// 3. 校验 Access Token、UUID 用户身份与 1 小时无操作自动登出（带 15s 单飞缓存，轻松支撑 10,000+ 并发）
async function verifyAccessToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({
      error: 'Access Token Is Required. Please Sign In First.',
    });
  }

  try {
    const decoded = jwt.verify(token, ACCESS_SECRET);

    if (!isValidUuid(decoded.sub)) {
      return res.status(401).json({ error: 'Invalid Token Subject. Please Sign In Again.' });
    }

    // 3a. 校验会话是否注销或超过 1 小时无操作（测试环境或缓存未命中时直查 DB，高并发下 15s 短缓存抗住连接洪峰）
    if (decoded.sid && isValidUuid(decoded.sid)) {
      const sessCacheKey = `auth:sess:${decoded.sid}`;
      let sess = process.env.NODE_ENV === 'test' ? null : await cacheGet(sessCacheKey);

      if (!sess) {
        const sessRes = await pool.query(
          'SELECT id, revoked, last_activity_at, expires_at FROM refresh_tokens WHERE id = $1 AND user_id = $2 LIMIT 1',
          [decoded.sid, decoded.sub]
        );
        sess = sessRes.rows[0] || null;
        if (sess && !sess.revoked && process.env.NODE_ENV !== 'test') {
          await cacheSet(sessCacheKey, sess, 15);
        }
      }

      if (!sess || sess.revoked || new Date(sess.expires_at).getTime() <= Date.now()) {
        await cacheDel(sessCacheKey);
        return res.status(401).json({
          error: 'Session Has Expired Or Been Signed Out. Please Sign In Again.',
          code: 'SESSION_REVOKED',
        });
      }

      const idleMs = Date.now() - new Date(sess.last_activity_at).getTime();
      if (idleMs > SESSION_IDLE_TIMEOUT_MS) {
        await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE id = $1', [sess.id]);
        await cacheDel(sessCacheKey);
        return res.status(401).json({
          error: 'Auto Logged Out After 1 Hour Of Inactivity. Please Sign In Again.',
          code: 'SESSION_IDLE_TIMEOUT',
        });
      }

      // 节流更新活跃时间（超过 60 秒才异步写库，降低 10,000+ 并发写入压力）
      if (idleMs > 60 * 1000) {
        const refreshedSess = { ...sess, last_activity_at: new Date().toISOString() };
        if (process.env.NODE_ENV !== 'test') {
          cacheSet(sessCacheKey, refreshedSess, 15).catch(() => {});
        }
        pool
          .query('UPDATE refresh_tokens SET last_activity_at = NOW() WHERE id = $1', [sess.id])
          .catch(() => {});
      }
      req.sessionId = sess.id;
    }

    // 3b. 查询最新用户信息（使用 15s 单飞合并缓存，防止同一用户并发请求重复查 users 表）
    const userCacheKey = `auth:user:${decoded.sub}`;
    const userRow =
      process.env.NODE_ENV === 'test'
        ? (
            await pool.query(
              'SELECT id, full_name, username, email, role, status, currency FROM users WHERE id = $1 LIMIT 1',
              [decoded.sub]
            )
          ).rows[0] || null
        : await cacheGetOrLoad(userCacheKey, 15, async () => {
            const { rows } = await pool.query(
              'SELECT id, full_name, username, email, role, status, currency FROM users WHERE id = $1 LIMIT 1',
              [decoded.sub]
            );
            return rows[0] || null;
          });

    if (!userRow) {
      return res.status(401).json({ error: 'Account Not Found. Please Sign In Again.' });
    }
    if (String(userRow.status || '').toLowerCase() !== 'active') {
      return res.status(403).json({ error: 'Account Is Suspended. Please Contact Support.' });
    }

    req.user = {
      id: userRow.id,
      fullName: userRow.full_name,
      username: userRow.username,
      email: userRow.email,
      role: userRow.role,
      currency: userRow.currency || 'MYR',
    };
    return next();
  } catch {
    return res.status(401).json({
      error: 'Access Token Is Invalid Or Expired. Please Sign In Again.',
      code: 'TOKEN_EXPIRED',
    });
  }
}

// 4. 角色白名单权限保护中间件
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthenticated Request. Please Sign In First.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access Denied: This Action Requires Role [${allowedRoles.join(', ')}].`,
      });
    }
    return next();
  };
}

// 5. 单页面级动态 RBAC + 方案 B 套餐页面权益保护中间件
function requirePageAccess(pageKey) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthenticated Request. Please Sign In First.' });
    }
    if (req.user.role === 'superadmin') {
      return next();
    }
    try {
      const check = await checkUserPageAccess(req.user.id, req.user.role, pageKey);
      if (!check.allowed) {
        const message =
          check.restrictedBy === 'plan'
            ? `This Feature (${check.pageLabel || pageKey}) Is Not Included In Your Current Plan (${check.planName}). Upgrade Your Plan To Unlock It.`
            : `Page Access Restricted For Your Role (${req.user.role}). Upgrade Your Plan Or Contact Admin.`;
        return res.status(403).json({
          error: message,
          code: check.restrictedBy === 'plan' ? 'PLAN_ACCESS_RESTRICTED' : 'ROLE_ACCESS_RESTRICTED',
        });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

// 6. 多页面任一授权中间件（适用于多个前端页面共用的聚合查询接口，如 /subscriptions/me 或 /admin/overview）
function requireAnyPageAccess(...pageKeys) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthenticated Request. Please Sign In First.' });
    }
    if (req.user.role === 'superadmin') {
      return next();
    }
    try {
      const { pageMap, effectivePlan } = await resolveUserPagePermissions(req.user.id, req.user.role);
      const allowed = pageKeys.some((k) => Boolean(pageMap[k]));
      if (!allowed) {
        const isCustomer = !['superadmin', 'admin'].includes(req.user.role);
        return res.status(403).json({
          error: isCustomer
            ? `This Feature Is Not Included In Your Current Plan (${effectivePlan?.name || req.user.role}). Upgrade Your Plan To Unlock It.`
            : `Page Access Restricted For Your Role (${req.user.role}). Contact Super Admin.`,
          code: isCustomer ? 'PLAN_ACCESS_RESTRICTED' : 'ROLE_ACCESS_RESTRICTED',
        });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  ACCESS_SECRET,
  SESSION_IDLE_TIMEOUT_MS,
  invalidateAuthCache,
  verifyAccessToken,
  requireRole,
  requirePageAccess,
  requireAnyPageAccess,
};
