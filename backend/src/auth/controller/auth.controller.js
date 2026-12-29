/**
 * 文件说明：认证模块控制器（JWT Access + Refresh Token、1 小时无操作自动登出、防枚举/防爆破密码重置、个人资料更新与全动作审计日志）
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../../config/db');
const authDb = require('../db/auth.db');
const { sanitizeUser, normalizeUsername } = require('../model/auth.model');
const { getUserAiQuotaStatus } = require('../../services/gemini.service');
const { resolveUserPagePermissions } = require('../../services/entitlements.service');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { ACCESS_SECRET, SESSION_IDLE_TIMEOUT_MS, invalidateAuthCache } = require('../../middleware/protect');
const { sendSafeError } = require('../../middleware/security');
const { sendPasswordResetEmail } = require('../../services/mailer.service');

// 1. JWT 密钥与有效期配置（生产环境强制强密钥校验）
const rawRefreshSecret = (process.env.JWT_REFRESH_SECRET || '').trim();
if (process.env.NODE_ENV === 'production' && rawRefreshSecret.length < 32) {
  throw new Error('SECURITY ERROR: JWT_REFRESH_SECRET must be set to at least 32 characters in production.');
}
const REFRESH_SECRET = rawRefreshSecret || 'tracker_system_refresh_secret_key_local_dev';
const ACCESS_EXPIRES = process.env.JWT_ACCESS_EXPIRES_IN || '30m';
const REFRESH_EXPIRES = process.env.JWT_REFRESH_EXPIRES_IN || '7d';

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAccessToken(user, sessionId) {
  return jwt.sign(
    { sub: user.id, sid: sessionId, email: user.email, role: user.role, fullName: user.full_name },
    ACCESS_SECRET,
    { expiresIn: ACCESS_EXPIRES }
  );
}

function signRefreshToken(user, sessionId) {
  return jwt.sign(
    { sub: user.id, sid: sessionId, type: 'refresh' },
    REFRESH_SECRET,
    { expiresIn: REFRESH_EXPIRES }
  );
}

// 2. 创建成对 JWT Access Token + Refresh Token 并持久化会话
async function issueSessionTokens(userRow, res) {
  const sessionId = crypto.randomUUID();
  const accessToken = signAccessToken(userRow, sessionId);
  const refreshToken = signRefreshToken(userRow, sessionId);

  await authDb.saveRefreshToken({
    id: sessionId,
    userId: userRow.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + 7 * 86400000),
  });

  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    sameSite: process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax'),
    secure: isProd,
    maxAge: 7 * 86400000,
  });

  return { sessionId, accessToken, refreshToken };
}

// 3. 查询当前用户结合角色与生效套餐（方案 B）后的实时页面权限与订阅汇总
async function getActiveSubscriptionSummary(userId) {
  const { rows } = await pool.query(
    `SELECT id, plan_id, plan_name, billing_cycle, amount, status, auto_renew, started_at, expires_at, next_billing_at
     FROM subscriptions
     WHERE user_id = $1 AND LOWER(status) = 'active'
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId]
  );
  if (!rows[0]) return null;
  const s = rows[0];
  return {
    id: s.id,
    planId: s.plan_id,
    planName: s.plan_name,
    billingCycle: s.billing_cycle,
    amount: Number(s.amount),
    status: s.status,
    autoRenew: s.auto_renew,
    startedAt: s.started_at,
    expiresAt: s.expires_at,
    nextBillingAt: s.next_billing_at,
  };
}

async function buildAuthPayload(userRow) {
  const [permResult, aiQuota, activeSubscription] = await Promise.all([
    resolveUserPagePermissions(userRow.id, userRow.role),
    getUserAiQuotaStatus(userRow.id, userRow.role),
    getActiveSubscriptionSummary(userRow.id),
  ]);
  return {
    user: sanitizeUser(userRow),
    allowedPages: permResult.pages,
    effectivePlan: permResult.effectivePlan,
    aiQuota,
    activeSubscription,
    idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
  };
}

// 3b. 强密码校验工具（至少 8 位，需含大写、小写、数字及特殊字符，供注册/改密/后台建号统一复用）
function validateStrongPassword(password) {
  const pw = String(password || '');
  if (pw.length < 8) {
    return 'Password Must Be At Least 8 Characters Long.';
  }
  if (!/[A-Z]/.test(pw)) {
    return 'Password Must Include At Least 1 Uppercase Letter.';
  }
  if (!/[a-z]/.test(pw)) {
    return 'Password Must Include At Least 1 Lowercase Letter.';
  }
  if (!/[0-9]/.test(pw)) {
    return 'Password Must Include At Least 1 Number.';
  }
  if (!/[^A-Za-z0-9]/.test(pw)) {
    return 'Password Must Include At Least 1 Special Character (e.g. @, #, !).';
  }
  return null;
}

// 4. 用户注册（仅需 User Name、Email、Password，fullName 可选默认使用 User Name）
async function register(req, res) {
  try {
    const { fullName, username, email, password, phone = '', currency = 'MYR' } = req.body || {};
    const rawUsername = String(username || '').trim().replace(/^@/, '');
    const displayName = String(fullName || rawUsername || '').trim();

    if (!rawUsername && !displayName) {
      return res.status(400).json({ error: 'User Name Is Required.' });
    }
    if (!email || !password) {
      return res.status(400).json({ error: 'User Name, Email, And Password Are Required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return res.status(400).json({ error: 'Please Enter A Valid Email.' });
    }

    const pwError = validateStrongPassword(password);
    if (pwError) {
      return res.status(400).json({ error: pwError });
    }

    const existingEmail = await authDb.findUserByEmail(email);
    if (existingEmail) {
      return res.status(409).json({ error: 'An Account With This Email Already Exists.' });
    }

    const cleanUsername = normalizeUsername(rawUsername || displayName, email);
    if (cleanUsername.length < 3) {
      return res.status(400).json({ error: 'User Name Must Be At Least 3 Characters.' });
    }
    const existingUsername = await authDb.findUserByUsername(cleanUsername);
    if (existingUsername) {
      return res.status(409).json({ error: 'An Account With This User Name Already Exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userRow = await authDb.createUser({
      fullName: displayName || cleanUsername,
      username: cleanUsername,
      email: String(email).trim(),
      passwordHash,
      role: 'normal_user',
      phone: String(phone).trim(),
      currency: String(currency || 'MYR').toUpperCase(),
    });

    const { accessToken, refreshToken } = await issueSessionTokens(userRow, res);

    await insertAuditLog({
      actorUserId: userRow.id,
      actor: `${userRow.full_name} (${userRow.email})`,
      role: userRow.role,
      module: 'Authentication',
      action: 'Register',
      target: `User ${userRow.email}`,
      details: `New account registered (${userRow.username}) with UUID ${userRow.id}`,
    });

    const payload = await buildAuthPayload(userRow);
    return res.status(201).json({
      message: 'Account Created Successfully. Welcome To Tracker System App!',
      accessToken,
      refreshToken,
      ...payload,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Register Account.');
  }
}

// 5. 用户登录（支持 User Name 或 Email 登录）
async function login(req, res) {
  try {
    const { identifier, email, username, password } = req.body || {};
    const loginId = String(identifier || email || username || '').trim();
    if (!loginId || !password) {
      return res.status(400).json({ error: 'User Name / Email And Password Are Required.' });
    }

    const userRow = await authDb.findUserByEmailOrUsername(loginId);
    if (!userRow) {
      return res.status(401).json({ error: 'Invalid User Name / Email Or Password.' });
    }
    if (String(userRow.status || '').toLowerCase() !== 'active') {
      return res.status(403).json({ error: 'Your Account Is Currently Suspended.' });
    }

    const valid = await bcrypt.compare(password, userRow.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid User Name / Email Or Password.' });
    }

    const { accessToken, refreshToken } = await issueSessionTokens(userRow, res);

    await insertAuditLog({
      actorUserId: userRow.id,
      actor: `${userRow.full_name} (${userRow.email})`,
      role: userRow.role,
      module: 'Authentication',
      action: 'Login',
      target: `User ${userRow.email}`,
      details: 'User signed in with JWT access & refresh tokens.',
    });

    const payload = await buildAuthPayload(userRow);
    return res.json({
      message: 'Signed In Successfully.',
      accessToken,
      refreshToken,
      ...payload,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Sign In.');
  }
}

// 6. 使用 Refresh Token 刷新 Access Token（同时校验 1 小时无操作超时）
async function refresh(req, res) {
  try {
    const token = req.cookies?.refreshToken || req.body?.refreshToken;
    if (!token) {
      return res.status(401).json({ error: 'Refresh Token Missing.' });
    }
    const decoded = jwt.verify(token, REFRESH_SECRET);
    const stored = await authDb.findValidRefreshToken(decoded.sub, hashToken(token));
    if (!stored) {
      return res.status(401).json({ error: 'Refresh Token Is Invalid Or Revoked.' });
    }

    const idleMs = Date.now() - new Date(stored.last_activity_at).getTime();
    if (idleMs > SESSION_IDLE_TIMEOUT_MS) {
      await authDb.revokeRefreshTokenById(stored.id);
      await invalidateAuthCache(decoded.sub, stored.id);
      res.clearCookie('refreshToken');
      return res.status(401).json({
        error: 'Auto Logged Out After 1 Hour Of Inactivity. Please Sign In Again.',
        code: 'SESSION_IDLE_TIMEOUT',
      });
    }

    const userRow = await authDb.findUserById(decoded.sub);
    if (!userRow || String(userRow.status || '').toLowerCase() !== 'active') {
      return res.status(401).json({ error: 'User Account Is Unavailable.' });
    }

    await authDb.touchRefreshTokenActivity(stored.id);
    await invalidateAuthCache(null, stored.id);
    const accessToken = signAccessToken(userRow, stored.id);

    await insertAuditLog({
      actorUserId: userRow.id,
      actor: `${userRow.full_name} (${userRow.email})`,
      role: userRow.role,
      module: 'Authentication',
      action: 'Refresh',
      target: `Session ${String(stored.id).slice(0, 8)}`,
      details: 'Access token refreshed using active refresh token.',
    });

    const payload = await buildAuthPayload(userRow);
    return res.json({ accessToken, ...payload });
  } catch {
    return res.status(401).json({ error: 'Session Expired. Please Sign In Again.' });
  }
}

// 7. 用户主动登出（注销 Refresh Token、清理会话缓存并写审计日志）
async function logout(req, res) {
  try {
    if (req.user?.id) {
      if (req.sessionId) {
        await authDb.revokeRefreshTokenById(req.sessionId);
      } else {
        await authDb.revokeRefreshTokensByUser(req.user.id);
      }
      await invalidateAuthCache(req.user.id, req.sessionId);

      await insertAuditLog({
        actorUserId: req.user.id,
        actor: `${req.user.fullName} (${req.user.email})`,
        role: req.user.role,
        module: 'Authentication',
        action: 'Logout',
        target: `User ${req.user.email}`,
        details: req.body?.reason === 'idle_timeout' ? 'Auto logged out after 1 hour of inactivity.' : 'User signed out manually.',
      });
    }
    res.clearCookie('refreshToken');
    return res.json({ message: 'Signed Out Successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Sign Out.');
  }
}

// 8. 会话心跳保活（前端有操作时更新最后活跃时间）
async function heartbeat(req, res) {
  try {
    if (req.sessionId) {
      await authDb.touchRefreshTokenActivity(req.sessionId);
      await invalidateAuthCache(null, req.sessionId);
    }
    return res.json({ ok: true, serverTime: new Date().toISOString() });
  } catch (err) {
    return sendSafeError(res, err, 'Heartbeat Failed.');
  }
}

// 9. 获取当前登录用户详情
async function getMe(req, res) {
  try {
    const userRow = await authDb.findUserById(req.user.id);
    if (!userRow) {
      return res.status(404).json({ error: 'User Not Found.' });
    }
    const payload = await buildAuthPayload(userRow);
    return res.json(payload);
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Profile.');
  }
}

// 10. 更新个人资料（支持修改姓名、用户名、邮箱、手机号、货币，同步刷新鉴权缓存）
async function updateProfile(req, res) {
  try {
    const { fullName, username, email, phone, duitnowId, currency } = req.body || {};

    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ error: 'Full Name Is Required.' });
    }

    let cleanUsername = null;
    if (username) {
      cleanUsername = normalizeUsername(username);
      const existing = await authDb.findUserByUsername(cleanUsername);
      if (existing && existing.id !== req.user.id) {
        return res.status(409).json({ error: 'That Username Is Already Taken By Another User.' });
      }
    }

    let cleanEmail = null;
    if (email !== undefined && String(email).trim()) {
      cleanEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please Enter A Valid Email Address.' });
      }
      const existingEmail = await authDb.findUserByEmail(cleanEmail);
      if (existingEmail && existingEmail.id !== req.user.id) {
        return res.status(409).json({ error: 'That Email Address Is Already In Use.' });
      }
    }

    const updated = await authDb.updateUserProfile(req.user.id, {
      fullName: String(fullName).trim(),
      username: cleanUsername,
      email: cleanEmail,
      phone: phone !== undefined ? String(phone).trim() : undefined,
      duitnowId: duitnowId !== undefined ? String(duitnowId).trim() : undefined,
      currency: currency ? String(currency).toUpperCase() : null,
    });
    await invalidateAuthCache(updated.id);

    await insertAuditLog({
      actorUserId: updated.id,
      actor: `${updated.full_name} (${updated.email})`,
      role: updated.role,
      module: 'Profile',
      action: 'Updated',
      target: `Profile ${updated.email}`,
      details: `Updated profile fields (name=${updated.full_name}, username=${updated.username}, currency=${updated.currency}).`,
    });

    const payload = await buildAuthPayload(updated);
    return res.json({ message: 'Profile Updated Successfully.', ...payload });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Update Profile.');
  }
}

// 11. 修改当前用户密码（同步吊销其他设备上的旧 Refresh 会话，保留当前会话）
async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current Password And New Password Are Required.' });
    }
    const pwError = validateStrongPassword(newPassword);
    if (pwError) {
      return res.status(400).json({ error: pwError });
    }
    const userRow = await authDb.findUserById(req.user.id);
    const valid = await bcrypt.compare(currentPassword, userRow.password_hash);
    if (!valid) {
      return res.status(400).json({ error: 'Current Password Is Incorrect.' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await authDb.updateUserPassword(req.user.id, hash);
    await authDb.revokeOtherRefreshTokensByUser(req.user.id, req.sessionId || null);
    await invalidateAuthCache(req.user.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'Profile',
      action: 'Change Password',
      target: `User ${req.user.email}`,
      details: 'User changed account password and revoked other active device sessions.',
    });

    return res.json({ message: 'Password Updated Successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Change Password.');
  }
}

// 12. 忘记密码（使用加密安全随机数 CSPRNG 生成 6 位验证码，统一返回 200 防账号枚举，生产环境绝不回传明文码）
async function forgotPassword(req, res) {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please Enter A Valid Email Address.' });
    }

    const genericMessage =
      'If An Account Exists For That Email, A 6-Digit Verification Code Has Been Generated.';
    const userRow = await authDb.findUserByEmail(cleanEmail);
    if (!userRow) {
      return res.json({ message: genericMessage });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);
    await authDb.createPasswordReset({
      userId: userRow.id,
      email: userRow.email,
      resetCodeHash: codeHash,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });

    await insertAuditLog({
      actorUserId: userRow.id,
      actor: `${userRow.full_name} (${userRow.email})`,
      role: userRow.role,
      module: 'Authentication',
      action: 'Forgot Password',
      target: `User ${userRow.email}`,
      details: 'Requested 6-digit CSPRNG password reset verification code.',
    });

    const responsePayload = { message: genericMessage, emailSent: false };
    try {
      const mailResult = await sendPasswordResetEmail({
        to: userRow.email,
        fullName: userRow.full_name,
        code,
      });
      responsePayload.emailSent = Boolean(mailResult?.sent);
    } catch (mailErr) {
      console.error('Password reset email delivery failed:', mailErr.message);
    }

    // 仅在未配置真实 SMTP 的本地开发模式下返回 devVerificationCode 方便测试；配置了 Gmail SMTP 后只发送到真实邮箱
    if (!responsePayload.emailSent && process.env.NODE_ENV !== 'production') {
      responsePayload.devVerificationCode = code;
    }
    return res.json(responsePayload);
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Process Password Reset Request.');
  }
}

// 13. 验证 6 位码并重置密码（连续输错 5 次立即锁定作废该验证码，防暴力撞码）
async function resetPassword(req, res) {
  try {
    const { email, code, newPassword } = req.body || {};
    if (!email || !code || !newPassword) {
      return res.status(400).json({ error: 'Email, Verification Code, And New Password Are Required.' });
    }
    const pwError = validateStrongPassword(newPassword);
    if (pwError) {
      return res.status(400).json({ error: pwError });
    }

    const resetRow = await authDb.findLatestPasswordReset(String(email).trim());
    if (!resetRow) {
      return res.status(400).json({ error: 'Verification Code Is Invalid, Locked, Or Expired.' });
    }

    const matches = await bcrypt.compare(String(code).trim(), resetRow.reset_code_hash);
    if (!matches) {
      const attemptInfo = await authDb.incrementPasswordResetAttempts(resetRow.id, 5);
      if (attemptInfo?.used) {
        return res.status(400).json({
          error: 'Too Many Invalid Verification Attempts. Please Request A New Code.',
        });
      }
      return res.status(400).json({ error: 'Verification Code Does Not Match.' });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await authDb.updateUserPassword(resetRow.user_id, hash);
    await authDb.markPasswordResetUsed(resetRow.id);
    await authDb.revokeRefreshTokensByUser(resetRow.user_id);
    await invalidateAuthCache(resetRow.user_id);

    await insertAuditLog({
      actorUserId: resetRow.user_id,
      actor: resetRow.email,
      role: 'user',
      module: 'Authentication',
      action: 'Reset Password',
      target: `User ${resetRow.email}`,
      details: 'Password reset completed and all existing refresh sessions revoked.',
    });

    return res.json({ message: 'Password Reset Successfully. Please Sign In With Your New Password.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Reset Password.');
  }
}

module.exports = {
  validateStrongPassword,
  register,
  login,
  refresh,
  logout,
  heartbeat,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
};
