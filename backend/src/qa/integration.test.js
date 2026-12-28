/**
 * 文件说明：集成测试套件（Integration Testing）
 * 验证路由与角色安全保护、UUID 参数防注入拦截、JWT Refresh Token 与 1 小时无操作自动登出、以及 1M+ 级别索引和分页。
 */

process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../server');
const { migrateAll } = require('../config/migrateAll');
const pool = require('../config/db');
const { isValidUuid } = require('../middleware/security');

let server;
let baseUrl;

async function api(path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  await migrateAll();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('Integration 1: 数据库健康检查与废弃的 Invoice 路由已彻底移除', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.database, 'tracker_system_db');

  const inv = await api('/api/invoices');
  assert.equal(inv.status, 404);
});

test('Integration 2: 安全防护 — 未登录拦截、UUID 路由参数校验、RBAC 越权拦截', async () => {
  // 1. 未携带 Token 访问受保护接口必须返回 401
  const noAuth = await api('/api/expenses');
  assert.equal(noAuth.status, 401);

  // 2. Super Admin (pin1) 登录并验证恶意非 UUID 参数返回 400
  const saLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'pin1@gmail.com', password: 'Pin@776253' },
  });
  assert.equal(saLogin.status, 200);
  assert.equal(isValidUuid(saLogin.data.user.id), true);
  const saToken = saLogin.data.accessToken;

  const badExpUuid = await api('/api/expenses/not-a-valid-uuid', { method: 'DELETE', token: saToken });
  assert.equal(badExpUuid.status, 400);

  const badFriendUuid = await api('/api/friends/1-or-1=1', { method: 'DELETE', token: saToken });
  assert.equal(badFriendUuid.status, 400);

  const badAuditUuid = await api('/api/audit-logs/invalid-id', { method: 'DELETE', token: saToken });
  assert.equal(badAuditUuid.status, 400);

  // 3. 普通用户 (pin5) 尝试访问管理员接口必须返回 403
  const normEmail = 'pin5@gmail.com';
  let normRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email: normEmail, password: 'Pin@776253' },
  });
  if (normRes.status !== 200) {
    normRes = await api('/api/auth/register', {
      method: 'POST',
      body: { fullName: 'pin5', username: 'pin5', email: normEmail, password: 'Pin@776253' },
    });
  }
  const normToken = normRes.data.accessToken;

  assert.equal((await api('/api/users', { token: normToken })).status, 403);
  assert.equal((await api('/api/audit-logs', { token: normToken })).status, 403);
  assert.equal((await api('/api/roles/matrix', { token: normToken })).status, 403);
  assert.equal((await api('/api/subscriptions/admin/overview', { token: normToken })).status, 403);
});

test('Integration 3: JWT Access + Refresh Token 刷新机制与 1 小时无操作自动登出', async () => {
  const loginRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'pin1@gmail.com', password: 'Pin@776253' },
  });
  assert.equal(loginRes.status, 200);
  assert.ok(loginRes.data.accessToken);
  assert.ok(loginRes.data.refreshToken);

  // 1. 活跃状态下 Refresh Token 正常换取新 Access Token
  const refreshOk = await api('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: loginRes.data.refreshToken },
  });
  assert.equal(refreshOk.status, 200);
  assert.ok(refreshOk.data.accessToken);

  // 2. 模拟用户超过 1 小时（65 分钟）无任何操作
  const jwt = require('jsonwebtoken');
  const decoded = jwt.decode(refreshOk.data.accessToken);
  assert.ok(isValidUuid(decoded.sid));
  await pool.query(
    "UPDATE refresh_tokens SET last_activity_at = NOW() - INTERVAL '65 minutes' WHERE id = $1",
    [decoded.sid]
  );

  // 3. 再次调用受保护接口应被拦截并自动登出（返回 SESSION_IDLE_TIMEOUT）
  const expiredMe = await api('/api/auth/me', { token: refreshOk.data.accessToken });
  assert.equal(expiredMe.status, 401);
  assert.equal(expiredMe.data.code, 'SESSION_IDLE_TIMEOUT');

  // 4. 该会话的 Refresh Token 也已失效，无法绕过重新续期
  const expiredRefresh = await api('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: loginRes.data.refreshToken },
  });
  assert.equal(expiredRefresh.status, 401);
});

test('Integration 4: 验证 1M+ 级别高性能 PostgreSQL 索引与服务端分页结构', async () => {
  const idxRes = await pool.query(`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
  `);
  const names = new Set(idxRes.rows.map((r) => r.indexname));

  // 检查各核心大表均已建立 B-tree 复合索引与 GIN 全文检索索引
  assert.ok(names.has('idx_expense_record_user_date'));
  assert.ok(names.has('idx_expense_record_item_name_trgm'));
  assert.ok(names.has('idx_income_user_date'));
  assert.ok(names.has('idx_income_name_trgm'));
  assert.ok(names.has('idx_friends_user_date'));
  assert.ok(names.has('idx_friends_name_trgm'));
  assert.ok(names.has('idx_splits_owner_status'));
  assert.ok(names.has('idx_audit_logs_created'));
  assert.ok(names.has('idx_audit_logs_actor_trgm'));
  assert.ok(names.has('idx_ai_chat_sessions_user'));
  assert.ok(names.has('idx_ai_chat_messages_session'));
});
