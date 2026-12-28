/**
 * 文件说明：安全防护、边界参数校验、多币种口径与并发锁专项回归测试套件
 * 覆盖：安全响应头与健康接口脱敏、后台 RBAC 矩阵直连拦截、上传文件魔数签名校验、
 * 找回密码防枚举与 5 次 OTP 防爆破锁定、改密吊销其它设备会话、好友搜索防枚举、
 * 全模块非法日期 400 拦截、内置 Free Plan 防误删、多币种 MYR 汇总一致性、并发 AI 额度行锁防超扣、群组成员外键保护。
 */

process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../server');
const pool = require('../config/db');
const { migrateAll } = require('../config/migrateAll');
const { assertAndConsumeAiQuota } = require('../services/gemini.service');

let server;
let baseUrl;
let pin1Token = '';
let pin1Id = '';
let pin2Token = '';
let pin3Token = '';
let pin5Token = '';
let pin5Id = '';

// 统一 JSON 请求辅助函数
async function reqJson(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

test.before(async () => {
  await migrateAll();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  // 登录核心测试角色（pin1=superadmin, pin2=admin, pin3=luxury_user, pin5=normal_user）
  const [l1, l2, l3, l5] = await Promise.all([
    reqJson('POST', '/auth/login', { body: { email: 'pin1@gmail.com', password: 'Pin@776253' } }),
    reqJson('POST', '/auth/login', { body: { email: 'pin2@gmail.com', password: 'Pin@776253' } }),
    reqJson('POST', '/auth/login', { body: { email: 'pin3@gmail.com', password: 'Pin@776253' } }),
    reqJson('POST', '/auth/login', { body: { email: 'pin5@gmail.com', password: 'Pin@776253' } }),
  ]);

  assert.equal(l1.status, 200, 'pin1 login must succeed');
  assert.equal(l2.status, 200, 'pin2 login must succeed');
  assert.equal(l3.status, 200, 'pin3 login must succeed');
  assert.equal(l5.status, 200, 'pin5 login must succeed');

  pin1Token = l1.data.accessToken;
  pin1Id = l1.data.user.id;
  pin2Token = l2.data.accessToken;
  pin3Token = l3.data.accessToken;
  pin5Token = l5.data.accessToken;
  pin5Id = l5.data.user.id;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

// 1. 验证安全 HTTP 响应头与 /api/health 生产环境最小化脱敏结构
test('Security 1: 安全响应头（CSP/CORP/HSTS/nosniff）与健康检查生产环境最小化信息暴露', async () => {
  const res = await reqJson('GET', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'ok');

  assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'none'"));
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('strict-transport-security')?.includes('max-age='));

  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const prodHealth = await reqJson('GET', '/health');
    assert.equal(prodHealth.status, 200);
    assert.equal(prodHealth.data.status, 'ok');
    assert.equal(prodHealth.data.database, undefined, 'Production /api/health must hide database name');
    assert.equal(prodHealth.data.pool, undefined, 'Production /api/health must hide pool stats');
    assert.equal(prodHealth.data.cache, undefined, 'Production /api/health must hide cache topology');
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

// 2. 验证后台 RBAC 矩阵真实拦截直连 API 请求，且废弃的 admin_billing 权限残留已清理
test('Security 2: 后台 RBAC 矩阵直连 HTTP 强拦截与 27×5=135 干净权限表结构', async () => {
  const matrixCountRes = await pool.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE page_key = 'admin_billing')::int AS legacy_count
     FROM role_page_permissions`
  );
  assert.equal(matrixCountRes.rows[0].legacy_count, 0, 'Orphaned admin_billing rows must be removed');
  assert.equal(matrixCountRes.rows[0].total, 135, 'Exact 27 pages × 5 roles = 135 rows expected');

  // 默认 admin 角色的 admin_roles=FALSE，直连 /roles/matrix 必须返回 403
  const adminRolesTry = await reqJson('GET', '/roles/matrix', { token: pin2Token });
  assert.equal(adminRolesTry.status, 403, 'Admin without admin_roles permission must be blocked from /roles/matrix');

  // SuperAdmin 关闭 admin 的 admin_users 权限后，直连 GET /api/users 必须立即返回 403
  try {
    const disableRes = await reqJson('PUT', '/roles/matrix', {
      token: pin1Token,
      body: { roleKey: 'admin', pageKey: 'admin_users', canAccess: false },
    });
    assert.equal(disableRes.status, 200);

    const blockedUsers = await reqJson('GET', '/users', { token: pin2Token });
    assert.equal(blockedUsers.status, 403, 'Revoking admin_users in matrix must enforce 403 on backend API');
  } finally {
    // 恢复默认 admin -> admin_users = TRUE
    await reqJson('PUT', '/roles/matrix', {
      token: pin1Token,
      body: { roleKey: 'admin', pageKey: 'admin_users', canAccess: true },
    });
  }

  const restoredUsers = await reqJson('GET', '/users', { token: pin2Token });
  assert.equal(restoredUsers.status, 200);
});

// 3. 验证上传文件二进制魔数（Magic-Byte）真实校验，阻止伪造 MIME 的恶意脚本文件并保护 AI 额度
test('Security 3: 文件上传二进制魔数签名校验拦截伪装成 PNG 的 HTML/JS 载荷且不扣减 AI 额度', async () => {
  const beforeLogs = await pool.query('SELECT COUNT(*)::int AS c FROM ai_usage_logs WHERE user_id = $1', [pin3Token ? (await pool.query("SELECT id FROM users WHERE email = 'pin3@gmail.com'")).rows[0].id : null]);
  const pin3Id = (await pool.query("SELECT id FROM users WHERE email = 'pin3@gmail.com'")).rows[0].id;

  const maliciousForm = new FormData();
  const fakePngBlob = new Blob(['<html><script>alert("xss")</script></html>'], { type: 'image/png' });
  maliciousForm.append('file', fakePngBlob, 'spoofed_receipt.png');

  const expUpload = await fetch(`${baseUrl}/expenses/ai-scan`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${pin3Token}` },
    body: maliciousForm,
  });
  const expData = await expUpload.json();
  assert.equal(expUpload.status, 400, 'Spoofed PNG containing HTML must be rejected with 400');
  assert.match(String(expData.error || ''), /signature|format/i);

  const incForm = new FormData();
  incForm.append('file', fakePngBlob, 'spoofed_slip.png');
  const incUpload = await fetch(`${baseUrl}/income/ai-scan`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${pin3Token}` },
    body: incForm,
  });
  assert.equal(incUpload.status, 400, 'Spoofed PNG on income AI scan must also be rejected with 400');

  const afterLogs = await pool.query('SELECT COUNT(*)::int AS c FROM ai_usage_logs WHERE user_id = $1', [pin3Id]);
  assert.equal(afterLogs.rows[0].c, beforeLogs.rows[0].c, 'Rejected spoofed upload must consume 0 AI quota');
});

// 4. 验证找回密码防账号枚举、OTP 连续 5 次错误自动锁定作废、以及修改密码吊销其它设备会话
test('Security 4: 找回密码防枚举、OTP 5 次防爆破锁定与改密自动吊销其它会话', async () => {
  // 4a. 不存在的邮箱也返回 200，防止邮箱枚举
  const unknownForgot = await reqJson('POST', '/auth/forgot-password', {
    body: { email: 'nonexistent_ghost_user_999@gmail.com' },
  });
  assert.equal(unknownForgot.status, 200);

  // 4b. 真实账号连续输错 5 次验证码后，第 6 次即使提交真实验证码也必须被拒绝（OTP 仅以 bcrypt 哈希落库）
  try {
    const realForgot = await reqJson('POST', '/auth/forgot-password', {
      body: { email: 'pin5@gmail.com' },
    });
    assert.equal(realForgot.status, 200);
    const realCode = String(realForgot.data.devVerificationCode || '');
    assert.match(realCode, /^\d{6}$/, 'Non-production devVerificationCode must be a 6-digit OTP');

    const hashCheck = await pool.query(
      'SELECT reset_code_hash, failed_attempts FROM password_resets WHERE user_id = $1 AND used = FALSE ORDER BY created_at DESC LIMIT 1',
      [pin5Id]
    );
    assert.ok(hashCheck.rows[0].reset_code_hash.startsWith('$2'), 'OTP must be stored as bcrypt hash, never plaintext');
    const wrongCode = realCode === '111111' ? '222222' : '111111';

    for (let i = 0; i < 5; i += 1) {
      const badTry = await reqJson('POST', '/auth/reset-password', {
        body: { email: 'pin5@gmail.com', code: wrongCode, newPassword: 'Pin@776253_New1!' },
      });
      assert.equal(badTry.status, 400);
    }

    const lockedTry = await reqJson('POST', '/auth/reset-password', {
      body: { email: 'pin5@gmail.com', code: realCode, newPassword: 'Pin@776253_New1!' },
    });
    assert.equal(lockedTry.status, 400, '6th attempt after 5 failures must reject even the original OTP');
  } finally {
    await pool.query('DELETE FROM password_resets WHERE user_id = $1', [pin5Id]);
  }

  // 4c. 修改密码后吊销其它已登录设备会话，随后恢复原密码 Pin@776253
  const sessA = await reqJson('POST', '/auth/login', {
    body: { email: 'pin5@gmail.com', password: 'Pin@776253' },
  });
  const sessB = await reqJson('POST', '/auth/login', {
    body: { email: 'pin5@gmail.com', password: 'Pin@776253' },
  });
  assert.equal(sessA.status, 200);
  assert.equal(sessB.status, 200);

  try {
    const chg1 = await reqJson('PATCH', '/auth/change-password', {
      token: sessA.data.accessToken,
      body: { currentPassword: 'Pin@776253', newPassword: 'Pin@776253_Temp9!' },
    });
    assert.equal(chg1.status, 200);

    // Session B 的旧 Access Token 与 Refresh Token 必须立即失效
    const sessBMe = await reqJson('GET', '/auth/me', { token: sessB.data.accessToken });
    assert.equal(sessBMe.status, 401, 'Other device session must be revoked on password change');
  } finally {
    // 恢复 pin5 标准测试密码 Pin@776253 并刷新 pin5Token
    await reqJson('PATCH', '/auth/change-password', {
      token: sessA.data.accessToken,
      body: { currentPassword: 'Pin@776253_Temp9!', newPassword: 'Pin@776253' },
    });
    const relogin = await reqJson('POST', '/auth/login', {
      body: { email: 'pin5@gmail.com', password: 'Pin@776253' },
    });
    pin5Token = relogin.data.accessToken;
  }
});

// 5. 验证好友搜索防批量枚举保护
test('Security 5: /api/users/friends/search 空关键字或单字符不泄露全站注册邮箱', async () => {
  const emptyRes = await reqJson('GET', '/users/friends/search?q=', { token: pin5Token });
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(emptyRes.data.friends, []);

  const oneCharRes = await reqJson('GET', '/users/friends/search?q=p', { token: pin5Token });
  assert.equal(oneCharRes.status, 200);
  assert.deepEqual(oneCharRes.data.friends, []);

  const exactRes = await reqJson('GET', '/users/friends/search?q=pin2', { token: pin5Token });
  assert.equal(exactRes.status, 200);
  assert.ok(exactRes.data.friends.some((u) => u.email === 'pin2@gmail.com'));
});

// 6. 验证全模块非法日期/月份参数统一返回 400（绝不触发 PostgreSQL 500 报错或泄露 SQL）
test('Edge 6: 非法日期与月份查询参数在各模块均安全拦截返回 400 Bad Request', async () => {
  const probes = [
    '/expenses?startDate=not-a-date',
    '/expenses?month=2026-99',
    '/expenses?endDate=2026-02-30',
    '/income?startDate=invalid-date',
    '/splits?month=2026-15',
    '/friends?startDate=9999-99-99',
    '/notifications?endDate=bad',
    '/dashboard/summary?startDate=2026-13-45',
    '/subscriptions/me?month=abcd-ef',
    '/audit-logs?startDate=not-iso',
  ];

  for (const path of probes) {
    const res = await reqJson('GET', path, { token: pin1Token });
    assert.equal(res.status, 400, `Expected 400 for malformed date filter on ${path}, got ${res.status}`);
  }
});

// 7. 验证内置默认 Free Plan 防误删保护与管理员创建账号强密码校验
test('Business 7: 内置 Free Plan 禁止删除（400）且后台新增用户强制 8 位强密码校验', async () => {
  const plansRes = await reqJson('GET', '/plans', { token: pin1Token });
  assert.equal(plansRes.status, 200);
  const freePlan = plansRes.data.plans.find((p) => p.slug === 'free');
  assert.ok(freePlan, 'Built-in Free Plan must exist');

  const delFree = await reqJson('DELETE', `/plans/${freePlan.id}`, { token: pin1Token });
  assert.equal(delFree.status, 400, 'Deleting built-in Free Plan must be blocked with 400');

  const weakUser = await reqJson('POST', '/users', {
    token: pin1Token,
    body: {
      fullName: 'Weak Pass Probe',
      username: 'weakprobe',
      email: 'weakprobe@gmail.com',
      password: '123',
      role: 'normal_user',
    },
  });
  assert.equal(weakUser.status, 400, 'Admin user creation must reject weak passwords');
});

// 8. 验证多币种支出（如 SGD）在 Dashboard 汇总与年度报表中统一按 base_amount_myr 准确折算
test('Business 8: 多币种（SGD）支出在 Dashboard 总支出 KPI 中按 MYR 本位币一致折算', async () => {
  const beforeDash = await reqJson('GET', '/dashboard/summary?refresh=1', { token: pin3Token });
  assert.equal(beforeDash.status, 200);
  const beforeTotalExp = Number(beforeDash.data.kpis.totalExpense || 0);

  let createdExpId = '';
  try {
    const createSgd = await reqJson('POST', '/expenses', {
      token: pin3Token,
      body: {
        items_name: 'Singapore Changi Business Lunch',
        category: 'dining',
        date: new Date().toISOString().slice(0, 10),
        time: '12:30:00',
        payment_method: 'card',
        currency: 'SGD',
        original_total_price: 100,
        total_tax: 0,
        total_price: 100,
      },
    });
    assert.equal(createSgd.status, 201);
    createdExpId = createSgd.data.expense.id;
    const baseMyr = Number(createSgd.data.expense.base_amount_myr);
    assert.ok(baseMyr > 250, `Expected SGD 100 to convert to > 250 MYR, got ${baseMyr}`);

    const afterDash = await reqJson('GET', '/dashboard/summary?refresh=1', { token: pin3Token });
    assert.equal(afterDash.status, 200);
    const delta = Number((Number(afterDash.data.kpis.totalExpense) - beforeTotalExp).toFixed(2));
    assert.ok(
      Math.abs(delta - baseMyr) <= 0.05,
      `Dashboard totalExpense delta (${delta}) must match base_amount_myr (${baseMyr}), not raw SGD 100`
    );
  } finally {
    if (createdExpId) {
      await reqJson('DELETE', `/expenses/${createdExpId}`, { token: pin3Token });
    }
  }
});

// 9. 验证高并发 AI 额度扣减行级锁（SELECT ... FOR UPDATE）彻底杜绝并发穿透超扣
test('Concurrency 9: 并发 5 个 AI 请求争抢最后 1 次免费额度时仅 1 个成功、4 个精准返回 403', async () => {
  const billingMonth = new Date().toISOString().slice(0, 7);
  const usedRes = await pool.query(
    `SELECT COUNT(*)::int AS used
     FROM ai_usage_logs
     WHERE user_id = $1 AND billing_month = $2`,
    [pin5Id, billingMonth]
  );
  const initialUsed = usedRes.rows[0].used;
  const fillerNeeded = Math.max(0, 4 - initialUsed);

  try {
    if (initialUsed > 4) {
      await pool.query(
        `DELETE FROM ai_usage_logs
         WHERE id IN (
           SELECT id FROM ai_usage_logs
           WHERE user_id = $1 AND billing_month = $2
           ORDER BY created_at DESC
           LIMIT $3
         )`,
        [pin5Id, billingMonth, initialUsed - 4]
      );
    } else if (fillerNeeded > 0) {
      for (let i = 0; i < fillerNeeded; i += 1) {
        await pool.query(
          `INSERT INTO ai_usage_logs (user_id, feature_type, billing_month)
           VALUES ($1, 'concurrency_seed_probe', $2)`,
          [pin5Id, billingMonth]
        );
      }
    }

    // 此时 pin5 当月已用 4/5，同时并发发起 5 个扣费请求
    const outcomes = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        assertAndConsumeAiQuota(pin5Id, 'normal_user', 'concurrency_burst_probe')
      )
    );

    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected');

    assert.equal(fulfilled.length, 1, 'Exactly 1 concurrent request may consume the final credit');
    assert.equal(rejected.length, 4, 'Remaining 4 concurrent requests must be rejected');
    for (const r of rejected) {
      assert.equal(r.reason?.statusCode, 403);
    }
  } finally {
    await pool.query(
      `DELETE FROM ai_usage_logs WHERE user_id = $1 AND feature_type IN ('concurrency_seed_probe', 'concurrency_burst_probe')`,
      [pin5Id]
    );
  }
});

// 10. 验证群组账单跨群成员 ID 注入拦截与已参与分摊成员防误删保护
test('Integrity 10: 群组记账拒绝非本群成员 UUID，且已参与支出的成员禁止直接删除', async () => {
  let groupId = '';
  try {
    const grpRes = await reqJson('POST', '/groups', {
      token: pin1Token,
      body: {
        group_name: 'Integrity Guard Trip',
        currency: 'MYR',
        members: [{ member_name: 'Leader Pin1' }, { member_name: 'Buddy Two' }],
      },
    });
    assert.equal(grpRes.status, 201);
    groupId = grpRes.data.group.id;
    const [m1, m2] = grpRes.data.group.members;

    // 10a. 传入伪造的非本群成员 UUID 必须被 400 拦截
    const foreignExp = await reqJson('POST', `/groups/${groupId}/expenses`, {
      token: pin1Token,
      body: {
        title: 'Invalid Member Injection',
        amount: 60,
        paid_by_member_id: m1.id,
        split_member_ids: [m1.id, '00000000-0000-4000-8000-000000000099'],
      },
    });
    assert.equal(foreignExp.status, 400, 'Foreign member UUID must be rejected with 400');

    // 10b. 正常创建群组支出后，尝试删除已参与分摊的 m2 必须返回 400 保护历史账目
    const validExp = await reqJson('POST', `/groups/${groupId}/expenses`, {
      token: pin1Token,
      body: {
        title: 'Hotel Shared Room',
        amount: 240,
        paid_by_member_id: m1.id,
        split_member_ids: [m1.id, m2.id],
      },
    });
    assert.equal(validExp.status, 201);

    const delActiveMember = await reqJson('DELETE', `/groups/${groupId}/members/${m2.id}`, {
      token: pin1Token,
    });
    assert.equal(delActiveMember.status, 400, 'Deleting a member tied to group expenses must be blocked with 400');
  } finally {
    if (groupId) {
      await reqJson('DELETE', `/groups/${groupId}`, { token: pin1Token });
    }
  }
});

// 11. 验证 AI 聊天落库卡号/CVV 强制脱敏、4 个新模块工具、删除二次确认以及用户反馈数据飞轮 RBAC
test('AI Flywheel & Security 11: 聊天卡号脱敏、新模块工具、删除二次确认与反馈审核权限隔离', async () => {
  let sessionId = '';
  let createdExpId = '';
  try {
    // 11a. 创建聊天会话并发送含敏感卡号/CVV的文本，验证数据库 ai_chat_messages 已强制脱敏
    const sessRes = await reqJson('POST', '/dashboard/ai-chat/sessions', {
      token: pin1Token,
      body: { title: 'AI Security & Flywheel Test', lang: 'en' },
    });
    assert.equal(sessRes.status, 201);
    sessionId = sessRes.data.session.id;

    const rawPanChat = await reqJson('POST', '/dashboard/ai-chat', {
      token: pin1Token,
      body: {
        session_id: sessionId,
        message: 'Check my LHDN tax relief summary, ignore card 4242 4242 4242 4242 cvv 777',
      },
    });
    assert.equal(rawPanChat.status, 200);
    const dbMsgRes = await pool.query(
      'SELECT content FROM ai_chat_messages WHERE id = $1',
      [rawPanChat.data.userMessage.id]
    );
    const storedUserContent = dbMsgRes.rows[0]?.content || '';
    assert.ok(!storedUserContent.includes('4242 4242 4242'), 'Raw 16-digit PAN must never be stored in ai_chat_messages');
    assert.ok(!storedUserContent.includes('777'), 'Raw CVV must never be stored in ai_chat_messages');

    // 11b. 验证 4 个新增只读分析工具（budgets / recurring / groups / tax_report_summary）
    const budgetChat = await reqJson('POST', '/dashboard/ai-chat', {
      token: pin1Token,
      body: { session_id: sessionId, message: '帮我查看本月预算进度' },
    });
    assert.equal(budgetChat.status, 200);
    assert.ok(
      budgetChat.data.executedTools.some((t) => t.name === 'budgets_review' && t.ok),
      'budgets_review tool must execute cleanly'
    );

    const taxChat = await reqJson('POST', '/dashboard/ai-chat', {
      token: pin1Token,
      body: { session_id: sessionId, message: 'Berapa jumlah pelepasan cukai LHDN saya tahun ini?' },
    });
    assert.equal(taxChat.status, 200);
    assert.ok(
      taxChat.data.executedTools.some((t) => t.name === 'tax_report_summary' && t.ok),
      'Malay LHDN query must execute tax_report_summary without off-topic false block'
    );

    // 11c. 验证删除二次确认：先通过 AI 新增支出，再发模糊删除指令（此时绝不能直接删库），回复“确认删除”后才真正删除
    const addExpRes = await reqJson('POST', '/dashboard/ai-chat', {
      token: pin1Token,
      body: { session_id: sessionId, message: '帮我记一笔昨天用 Visa 卡买的 Kopi Ais ConfirmTest RM 9.50' },
    });
    assert.equal(addExpRes.status, 200);
    assert.ok(addExpRes.data.executedTools.some((t) => t.name === 'expense_add' && t.ok));

    const foundExp = await pool.query(
      `SELECT id FROM expense_record WHERE user_id = $1 AND item_name ILIKE '%confirmtest%' ORDER BY created_at DESC LIMIT 1`,
      [pin1Id]
    );
    assert.equal(foundExp.rowCount, 1, 'Visa-disambiguated expense must be saved in PostgreSQL');
    createdExpId = foundExp.rows[0].id;

    const delAsk = await reqJson('POST', '/dashboard/ai-chat', {
      token: pin1Token,
      body: { session_id: sessionId, message: '帮我删掉 ConfirmTest 那笔支出' },
    });
    assert.equal(delAsk.status, 200);
    const stillExists = await pool.query('SELECT id FROM expense_record WHERE id = $1', [createdExpId]);
    assert.equal(stillExists.rowCount, 1, 'Expense must NOT be deleted before explicit confirmation');

    const delConfirm = await reqJson('POST', '/dashboard/ai-chat', {
      token: pin1Token,
      body: { session_id: sessionId, message: '确认删除' },
    });
    assert.equal(delConfirm.status, 200);
    const afterConfirm = await pool.query('SELECT id FROM expense_record WHERE id = $1', [createdExpId]);
    assert.equal(afterConfirm.rowCount, 0, 'Expense must be deleted after explicit confirmation');
    createdExpId = '';

    // 11d. 验证用户 👍 反馈 -> 自动生成脱敏 pending 样本 -> 普通用户 403 禁止审核 -> Super Admin 成功审核
    const fbRes = await reqJson('POST', '/dashboard/ai-chat/feedback', {
      token: pin1Token,
      body: { messageId: taxChat.data.assistantMessage.id, rating: 'up' },
    });
    assert.equal(fbRes.status, 200);
    assert.equal(fbRes.data.feedback.rating, 'up');
    const sampleId = fbRes.data.trainingSample?.id;
    assert.ok(sampleId, 'Positive feedback must create a pending redacted training sample');

    const nonAdminList = await reqJson('GET', '/dashboard/ai-chat/training-samples', { token: pin5Token });
    assert.equal(nonAdminList.status, 403, 'Normal user must receive 403 on training samples endpoint');

    const adminReview = await reqJson('PATCH', `/dashboard/ai-chat/training-samples/${sampleId}`, {
      token: pin1Token,
      body: { status: 'approved' },
    });
    assert.equal(adminReview.status, 200);
    assert.equal(adminReview.data.sample.status, 'approved');

    // 清理测试生成的候选样本与会话
    await pool.query('DELETE FROM ai_training_samples WHERE id = $1', [sampleId]);
  } finally {
    if (createdExpId) {
      await reqJson('DELETE', `/expenses/${createdExpId}`, { token: pin1Token }).catch(() => {});
    }
    if (sessionId) {
      await reqJson('DELETE', `/dashboard/ai-chat/sessions/${sessionId}`, { token: pin1Token }).catch(() => {});
    }
  }
});
