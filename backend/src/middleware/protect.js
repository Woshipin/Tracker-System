/**
 * 文件说明：身份认证、1小时无操作自动登出校验、角色权限与页面访问保护中间件
 */

const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { isValidUuid } = require('./security');
const { checkUserPageAccess } = require('../services/entitlements.service');

// 1. JWT 密钥与 1 小时空闲超时配置（3,600,000 毫秒）
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'tracker_system_access_secret_key_local_dev';
const SESSION_IDLE_TIMEOUT_MS = Number(process.env.SESSION_IDLE_TIMEOUT_MS) || 60 * 60 * 1000;

// 2. 校验 Access Token、UUID 用户身份与 1 小时无操作自动登出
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

    // 校验 Token 内的用户 ID 必须是合法 UUID
    if (!isValidUuid(decoded.sub)) {
      return res.status(401).json({ error: 'Invalid Token Subject. Please Sign In Again.' });
    }

    // 如果包含会话 ID（sid），检查该会话是否超过 1 小时没有任何操作
    if (decoded.sid && isValidUuid(decoded.sid)) {
      const sessRes = await pool.query(
        'SELECT id, revoked, last_activity_at, expires_at FROM refresh_tokens WHERE id = $1 AND user_id = $2 LIMIT 1',
        [decoded.sid, decoded.sub]
      );
      const sess = sessRes.rows[0];
      if (!sess || sess.revoked || new Date(sess.expires_at).getTime() <= Date.now()) {
        return res.status(401).json({
          error: 'Session Has Expired Or Been Signed Out. Please Sign In Again.',
          code: 'SESSION_REVOKED',
        });
      }

      const idleMs = Date.now() - new Date(sess.last_activity_at).getTime();
      if (idleMs > SESSION_IDLE_TIMEOUT_MS) {
        await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE id = $1', [sess.id]);
        return res.status(401).json({
          error: 'Auto Logged Out After 1 Hour Of Inactivity. Please Sign In Again.',
          code: 'SESSION_IDLE_TIMEOUT',
        });
      }

      // 节流更新活跃时间（超过 60 秒才写库，降低 10,000+ 并发写入压力）
      if (idleMs > 60 * 1000) {
        pool
          .query('UPDATE refresh_tokens SET last_activity_at = NOW() WHERE id = $1', [sess.id])
          .catch(() => {});
      }
      req.sessionId = sess.id;
    }

    // 查询最新用户信息（防止已禁用账号继续访问）
    const { rows } = await pool.query(
      'SELECT id, full_name, username, email, role, status, currency FROM users WHERE id = $1 LIMIT 1',
      [decoded.sub]
    );
    if (!rows[0]) {
      return res.status(401).json({ error: 'Account Not Found. Please Sign In Again.' });
    }
    if (String(rows[0].status || '').toLowerCase() !== 'active') {
      return res.status(403).json({ error: 'Account Is Suspended. Please Contact Support.' });
    }

    req.user = {
      id: rows[0].id,
      fullName: rows[0].full_name,
      username: rows[0].username,
      email: rows[0].email,
      role: rows[0].role,
      currency: rows[0].currency || 'MYR',
    };
    return next();
  } catch (err) {
    return res.status(401).json({
      error: 'Access Token Is Invalid Or Expired. Please Sign In Again.',
      code: 'TOKEN_EXPIRED',
    });
  }
}

// 3. 角色白名单权限保护中间件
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

// 4. 页面级动态 RBAC + 方案 B 套餐页面权益保护中间件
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

module.exports = {
  SESSION_IDLE_TIMEOUT_MS,
  verifyAccessToken,
  requireRole,
  requirePageAccess,
};
