/**
 * 文件说明：仪表盘与 AI 聊天控制器（100% 实时 DB 数据 + AI 聊天记录完整写入 PostgreSQL + 审计日志）
 */

const pool = require('../../config/db');
const { cacheGet, cacheSet, cacheGetOrLoad } = require('../../config/cache');
const { getDashboardData } = require('../db/dashboard.db');
const { listBudgetsWithProgress } = require('../../budgets/db/budgets.db');
const chatDb = require('../../chat/db/chat.db');
const {
  getUserAiQuotaStatus,
  assertAndConsumeAiQuota,
  analyzeFinancialHealth,
  chatFinancialAssistant,
} = require('../../services/gemini.service');
const {
  AI_BASE_URL,
  getPythonAiHeaders,
  fetchAiGreeting,
  planAiTurn,
  finalizeAiTurn,
  analyzeDashboardViaPython,
} = require('../../services/aiFineTuning.service');
const {
  getUserAllowedPagesMap,
  executeAiToolCall,
} = require('../../services/aiTools.service');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { isValidUuid, sendSafeError } = require('../../middleware/security');

// 1. 获取实时仪表盘统计数据（带 20 秒 Single-Flight 防击穿热点缓存 + 实时预算超速预警概要）
async function getSummary(req, res) {
  try {
    const cacheKey = `dash:${req.user.id}:${req.query.year || ''}:${req.query.month || ''}:${req.query.startDate || ''}:${req.query.endDate || ''}:${req.query.categories || ''}:${req.query.page || 1}:${req.query.limit || 25}`;
    const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';

    const loadDashboardPayload = async () => {
      const [data, aiQuota, budgetOverview] = await Promise.all([
        getDashboardData(req.user.id, {
          year: req.query.year || '',
          month: req.query.month || '',
          startDate: req.query.startDate || '',
          endDate: req.query.endDate || '',
          categories: req.query.categories || '',
          page: req.query.page || 1,
          limit: req.query.limit || 25,
        }),
        getUserAiQuotaStatus(req.user.id, req.user.role),
        listBudgetsWithProgress(req.user.id).catch(() => null),
      ]);

      return {
        currency: req.user.currency || 'MYR',
        ...data,
        budgetOverview,
        aiQuota,
      };
    };

    if (bypassCache) {
      const freshPayload = await loadDashboardPayload();
      await cacheSet(cacheKey, freshPayload, 20);
      return res.json(freshPayload);
    }

    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    const payload = await cacheGetOrLoad(cacheKey, 20, loadDashboardPayload);
    return res.json(payload);
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 2. 获取侧边栏各模块实时记录计数（合并为单条 SQL 查询 + 15 秒防击穿缓存，避免每次切页占用 10~15 个连接）
async function getSidebarCounts(req, res) {
  try {
    const uid = req.user.id;
    const isAdmin = req.user.role === 'superadmin' || req.user.role === 'admin';
    const cacheKey = `counts:${uid}:${isAdmin ? 'adm' : 'usr'}`;

    const counts = await cacheGetOrLoad(cacheKey, 15, async () => {
      const adminColsSql = isAdmin
        ? `,
           (SELECT COUNT(*)::int FROM users) AS admin_users,
           (SELECT COUNT(*)::int FROM plans) AS admin_plans,
           (SELECT COUNT(*)::int FROM subscriptions) AS admin_subscriptions,
           (SELECT COUNT(*)::int FROM subscription_transactions) AS admin_transactions,
           (SELECT COUNT(*)::int FROM audit_logs) AS admin_audit`
        : '';

      const { rows } = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM expense_record
            WHERE user_id = $1
              AND date >= date_trunc('month', CURRENT_DATE)::date
              AND date < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date) AS expenses,
           (SELECT COUNT(*)::int FROM income_records
            WHERE user_id = $1
              AND date >= date_trunc('month', CURRENT_DATE)::date
              AND date < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date) AS income,
           (SELECT COUNT(*)::int FROM expense_splits WHERE (owner_user_id = $1 OR friend_user_id = $1) AND LOWER(status) = 'unpaid') AS splits,
           (SELECT COUNT(*)::int FROM friend_records WHERE user_id = $1) AS friends,
           (SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 AND is_read = FALSE) AS notifications,
           (SELECT COUNT(*)::int FROM payment_cards WHERE user_id = $1) AS payment_cards,
           (SELECT COUNT(*)::int FROM subscription_transactions WHERE user_id = $1) AS transactions,
           (SELECT COUNT(*)::int FROM budgets WHERE user_id = $1) AS budgets,
           (SELECT COUNT(*)::int FROM recurring_rules WHERE user_id = $1 AND status = 'active') AS recurring,
           (SELECT COUNT(*)::int FROM trip_groups WHERE user_id = $1 AND status = 'active') AS groups${adminColsSql}`,
        [uid]
      );
      return rows[0] || {};
    });

    return res.json({ counts });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 3. 获取每次打开 Chatbot 时的个性化温暖问候语（调用 Python ai-fine-tuning 服务，默认英文）
async function getAiGreeting(req, res) {
  try {
    const language = String(req.query.lang || 'en').trim();
    const greetingData = await fetchAiGreeting({
      userName: req.user.fullName || req.user.username || 'friend',
      language,
    });
    return res.json(greetingData);
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 3b. 获取用户已存入数据库的 AI 聊天会话列表（使用批量 ANY($2::uuid[]) 消除 1+N 查询）
async function listChatSessions(req, res) {
  try {
    const sessions = await chatDb.listUserSessions(req.user.id);
    if (sessions.length === 0) {
      const language = String(req.query.lang || 'en').trim();
      const greetingData = await fetchAiGreeting({
        userName: req.user.fullName || req.user.username || 'friend',
        language,
      });
      const created = await chatDb.createSession(
        req.user.id,
        'Welcome Financial Check',
        greetingData.greeting
      );
      return res.json({ sessions: [created] });
    }
    const msgMap = await chatDb.listMessagesForSessions(
      sessions.map((s) => s.id),
      req.user.id
    );
    const enriched = sessions.map((s) => ({
      ...s,
      messages: msgMap.get(s.id) || [],
    }));
    return res.json({ sessions: enriched });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 4. 在数据库中新建一条 AI 聊天会话（第一句问候语随用户当前所选语言生成）
async function createChatSession(req, res) {
  try {
    const title = String(req.body?.title || 'New Conversation').trim();
    const greetingData = await fetchAiGreeting({
      userName: req.user.fullName || req.user.username || 'friend',
      language: String(req.body?.lang || 'en'),
    });
    const session = await chatDb.createSession(req.user.id, title, greetingData.greeting);
    return res.status(201).json({ message: 'New AI Conversation Created.', session });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 5. 获取单个会话的历史消息
async function getChatSessionMessages(req, res) {
  try {
    const session = await chatDb.findSessionById(req.params.id, req.user.id);
    if (!session) {
      return res.status(404).json({ error: 'Chat Session Not Found.' });
    }
    const messages = await chatDb.listSessionMessages(session.id, req.user.id);
    return res.json({ session: { ...session, messages } });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 6. 删除 AI 聊天会话
async function deleteChatSession(req, res) {
  try {
    const ok = await chatDb.deleteSession(req.params.id, req.user.id);
    if (!ok) {
      return res.status(404).json({ error: 'Chat Session Not Found.' });
    }
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'AI Chat',
      action: 'Deleted',
      target: `Chat Session ${req.params.id.slice(0, 8)}`,
      details: 'Deleted AI chat conversation from database.',
    });
    return res.json({ message: 'Conversation Deleted Successfully.' });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 7. 运行全面 AI 财务健康分析并把对话结果存入数据库
async function runAiAnalysis(req, res) {
  try {
    const data = await getDashboardData(req.user.id);
    const quota = await assertAndConsumeAiQuota(req.user.id, req.user.role, 'dashboard_analysis');

    const summaryPayload = {
      currency: req.user.currency || 'MYR',
      totalIncome: data.kpis.totalIncome,
      totalExpense: data.kpis.totalExpense,
      netCashFlow: data.kpis.netCashFlow,
      savingsRate: data.kpis.savingsRate,
      pendingSplitsAmount: data.kpis.pendingSplitsAmount,
      pendingSplitsCount: data.kpis.pendingSplitsCount,
      topExpenseCategories: data.categoryBreakdown,
      monthlyTrend: data.monthlyTrend,
    };

    let analysis;
    try {
      analysis = await analyzeDashboardViaPython({
        summary: summaryPayload,
        userContext: {
          fullName: req.user.fullName,
          role: req.user.role,
          currency: req.user.currency || 'MYR',
        },
      });
    } catch {
      analysis = await analyzeFinancialHealth(summaryPayload);
    }

    // 若携带 sessionId 或存在会话，将分析结果存入 PostgreSQL
    let sessionId = req.body?.session_id || req.body?.sessionId || null;
    if (sessionId && isValidUuid(sessionId)) {
      const owned = await chatDb.findSessionById(sessionId, req.user.id);
      if (!owned) sessionId = null;
    } else {
      sessionId = null;
    }

    if (!sessionId) {
      const sessions = await chatDb.listUserSessions(req.user.id, 1);
      sessionId = sessions[0] ? sessions[0].id : (await chatDb.createSession(req.user.id, analysis.headline)).id;
    }

    const formatted = [
      `[${analysis.headline} · Health Score: ${analysis.healthScore}/100]`,
      analysis.summary,
      ...(Array.isArray(analysis.recommendations)
        ? analysis.recommendations.map((r, i) => `${i + 1}. ${r}`)
        : []),
    ].join('\n\n');

    const userMsg = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'user',
      content: 'Run Full AI Financial Analysis',
      updateTitleIfDefault: analysis.headline,
    });
    const assistantMsg = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'assistant',
      content: formatted,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'AI Chat',
      action: 'AI Analysis',
      target: `Health Score ${analysis.healthScore}/100`,
      details: `Generated full AI financial health analysis and saved to session ${sessionId}.`,
    });

    return res.json({
      message: 'AI Financial Analysis Completed Successfully.',
      analysis,
      sessionId,
      messages: [userMsg, assistantMsg],
      aiQuota: quota,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 8. AI 财务对话（联动 Python ai-fine-tuning 安全护栏 + 严格 RBAC Function Calling + 实时写库 + 拟人化回复）
async function chatAi(req, res) {
  try {
    const { message } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Please Enter A Question For AI Assistant.' });
    }
    const cleanMsg = String(message).trim();

    // 确认或创建数据库会话
    let sessionId = req.body?.session_id || req.body?.sessionId || null;
    if (sessionId && isValidUuid(sessionId)) {
      const owned = await chatDb.findSessionById(sessionId, req.user.id);
      if (!owned) sessionId = null;
    } else {
      sessionId = null;
    }
    if (!sessionId) {
      const created = await chatDb.createSession(req.user.id, cleanMsg.slice(0, 50));
      sessionId = created.id;
    }

    const [historyRows, allowedPages, userMemory] = await Promise.all([
      chatDb.listSessionMessages(sessionId, req.user.id, 12),
      getUserAllowedPagesMap(req.user.id, req.user.role),
      chatDb.getOrComputeUserMemory(req.user.id, cleanMsg).catch(() => null),
    ]);
    const quota = await assertAndConsumeAiQuota(req.user.id, req.user.role, 'dashboard_chat');

    // 先保存用户提问到 PostgreSQL（chatDb.appendMessage 内部自动脱敏完整卡号与 CVV）
    const userMessage = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'user',
      content: cleanMsg,
      updateTitleIfDefault: cleanMsg.slice(0, 50),
    });

    const userContext = {
      id: req.user.id,
      fullName: req.user.fullName,
      username: req.user.username,
      role: req.user.role,
      roleLabel: req.user.role.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      currency: req.user.currency || 'MYR',
      memory: userMemory || {},
    };

    let finalReply = '';
    let executedTools = [];
    let mutatedModules = [];
    let blocked = false;
    let provider = 'python_ai_fine_tuning';

    try {
      // Phase 1: 调用 Python ai-fine-tuning 进行安全拦截、领域范围校验与 Function Calling 意图规划
      const plan = await planAiTurn({
        message: cleanMsg,
        history: historyRows.map((m) => ({ role: m.role, content: m.content })),
        userContext,
        allowedPages,
      });

      blocked = Boolean(plan.blocked);
      provider = plan.provider || provider;

      if (plan.status === 'tool_calls' && Array.isArray(plan.tool_calls) && plan.tool_calls.length > 0) {
        // Phase 2: 在 Node.js 后端二次核验角色数据库权限并执行真实的 PostgreSQL 操作
        const toolResults = [];
        for (const call of plan.tool_calls) {
          const execRes = await executeAiToolCall(call, req.user, allowedPages);
          toolResults.push(execRes);
          executedTools.push({
            name: execRes.name,
            ok: execRes.ok,
            permissionDenied: Boolean(execRes.permissionDenied),
            mutatedModule: execRes.mutatedModule || null,
          });
          if (execRes.ok && execRes.mutatedModule && !mutatedModules.includes(execRes.mutatedModule)) {
            mutatedModules.push(execRes.mutatedModule);
          }
        }

        // Phase 3: 将真实 PostgreSQL 结果发回 Python 微调服务，生成温暖准确不乱编的最终答复
        const finalized = await finalizeAiTurn({
          message: cleanMsg,
          toolResults,
          userContext,
        });
        finalReply = finalized.reply;
      } else {
        finalReply = plan.reply || '';
      }
    } catch (pyErr) {
      // 若 Python 服务暂时未启动，平滑降级到本地安全财务问答（不崩溃）
      console.warn('Python ai-fine-tuning service fallback:', pyErr.message);
      const data = await getDashboardData(req.user.id);
      const fallback = await chatFinancialAssistant(
        cleanMsg,
        {
          currency: req.user.currency || 'MYR',
          totalIncome: data.kpis.totalIncome,
          totalExpense: data.kpis.totalExpense,
          netCashFlow: data.kpis.netCashFlow,
          savingsRate: data.kpis.savingsRate,
          pendingSplitsAmount: data.kpis.pendingSplitsAmount,
          pendingSplitsCount: data.kpis.pendingSplitsCount,
          topExpenseCategories: data.categoryBreakdown,
        },
        historyRows
      );
      finalReply = fallback.reply;
      provider = 'node_fallback';
    }

    // 保存 AI 回复到 PostgreSQL
    const assistantMessage = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'assistant',
      content: finalReply,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'AI Chat',
      action: executedTools.length > 0 ? 'AI Function Call' : blocked ? 'AI Guardrail' : 'AI Chat',
      target: `Session ${sessionId.slice(0, 8)}`,
      details: `Tools=[${executedTools.map((t) => `${t.name}:${t.ok ? 'ok' : 'err'}`).join(', ')}] Prompt="${chatDb.redactChatSensitiveText(cleanMsg).slice(0, 100)}"`,
    });

    return res.json({
      reply: finalReply,
      sessionId,
      userMessage,
      assistantMessage,
      executedTools,
      mutatedModules,
      blocked,
      provider,
      aiQuota: quota,
    });
  } catch (err) {
    return sendSafeError(res, err);
  }
}

// 9. SSE 流式输出 AI 对话接口（实时推送状态、工具执行进度与逐段 Token，支持无缝降级）
async function chatAiStream(req, res) {
  const sendEvent = (eventName, data) => {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const { message } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Please Enter A Question For AI Assistant.' });
    }
    const cleanMsg = String(message).trim();

    // 校验额度并初始化会话（在开启 SSE 流前做完错误处理）
    const quota = await assertAndConsumeAiQuota(req.user.id, req.user.role, 'dashboard_chat');

    let sessionId = req.body?.session_id || req.body?.sessionId || null;
    if (sessionId && isValidUuid(sessionId)) {
      const owned = await chatDb.findSessionById(sessionId, req.user.id);
      if (!owned) sessionId = null;
    } else {
      sessionId = null;
    }
    if (!sessionId) {
      const created = await chatDb.createSession(req.user.id, cleanMsg.slice(0, 50));
      sessionId = created.id;
    }

    const [historyRows, allowedPages, userMemory] = await Promise.all([
      chatDb.listSessionMessages(sessionId, req.user.id, 12),
      getUserAllowedPagesMap(req.user.id, req.user.role),
      chatDb.getOrComputeUserMemory(req.user.id, cleanMsg).catch(() => null),
    ]);

    const userMessage = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'user',
      content: cleanMsg,
      updateTitleIfDefault: cleanMsg.slice(0, 50),
    });

    // 开启标准 SSE 流响应头
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    sendEvent('status', { step: 'planning', label: 'Checking guardrails & RBAC permissions...' });

    const userContext = {
      id: req.user.id,
      fullName: req.user.fullName,
      username: req.user.username,
      role: req.user.role,
      roleLabel: req.user.role.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      currency: req.user.currency || 'MYR',
      memory: userMemory || {},
    };

    let finalReply = '';
    let executedTools = [];
    let mutatedModules = [];
    let blocked = false;
    let provider = 'python_ai_fine_tuning';
    let toolResults = [];

    try {
      const plan = await planAiTurn({
        message: cleanMsg,
        history: historyRows.map((m) => ({ role: m.role, content: m.content })),
        userContext,
        allowedPages,
      });

      blocked = Boolean(plan.blocked);
      provider = plan.provider || provider;

      if (plan.status === 'tool_calls' && Array.isArray(plan.tool_calls) && plan.tool_calls.length > 0) {
        sendEvent('status', {
          step: 'tools',
          label: `Executing ${plan.tool_calls.length} RBAC-verified action(s) in PostgreSQL...`,
        });
        for (const call of plan.tool_calls) {
          const execRes = await executeAiToolCall(call, req.user, allowedPages);
          toolResults.push(execRes);
          const summaryTool = {
            name: execRes.name,
            ok: execRes.ok,
            permissionDenied: Boolean(execRes.permissionDenied),
            mutatedModule: execRes.mutatedModule || null,
          };
          executedTools.push(summaryTool);
          sendEvent('tool', summaryTool);
          if (execRes.ok && execRes.mutatedModule && !mutatedModules.includes(execRes.mutatedModule)) {
            mutatedModules.push(execRes.mutatedModule);
          }
        }
      }

      // 调用 Python SSE 接口流式获取逐段 Token（附带可选内部通信密钥头）
      const pyStreamRes = await fetch(`${AI_BASE_URL}/api/ai/stream-finalize`, {
        method: 'POST',
        headers: getPythonAiHeaders(),
        body: JSON.stringify({
          message: cleanMsg,
          reply_override: toolResults.length === 0 ? plan.reply || '' : '',
          tool_results: toolResults,
          user_context: userContext,
        }),
      });

      if (pyStreamRes.ok && pyStreamRes.body) {
        const reader = pyStreamRes.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const evMatch = frame.match(/event:\s*(\S+)/);
            const dataMatch = frame.match(/data:\s*(.+)/s);
            if (!dataMatch) continue;
            const evType = evMatch ? evMatch[1] : 'token';
            try {
              const parsed = JSON.parse(dataMatch[1].trim());
              if (evType === 'token' && parsed.delta) {
                finalReply += parsed.delta;
                sendEvent('token', { delta: parsed.delta });
              } else if (evType === 'done' && parsed.reply && !finalReply) {
                finalReply = parsed.reply;
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } else {
        const finalized =
          toolResults.length > 0
            ? await finalizeAiTurn({ message: cleanMsg, toolResults, userContext })
            : { reply: plan.reply || '' };
        finalReply = finalized.reply || '';
        sendEvent('token', { delta: finalReply });
      }
    } catch {
      const data = await getDashboardData(req.user.id);
      const fallback = await chatFinancialAssistant(
        cleanMsg,
        {
          currency: req.user.currency || 'MYR',
          totalIncome: data.kpis.totalIncome,
          totalExpense: data.kpis.totalExpense,
          netCashFlow: data.kpis.netCashFlow,
          savingsRate: data.kpis.savingsRate,
          pendingSplitsAmount: data.kpis.pendingSplitsAmount,
          pendingSplitsCount: data.kpis.pendingSplitsCount,
          topExpenseCategories: data.categoryBreakdown,
        },
        historyRows
      );
      finalReply = fallback.reply;
      provider = 'node_fallback';
      sendEvent('token', { delta: finalReply });
    }

    const assistantMessage = await chatDb.appendMessage({
      sessionId,
      userId: req.user.id,
      role: 'assistant',
      content: finalReply,
    });

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'AI Chat',
      action: executedTools.length > 0 ? 'AI Stream Function Call' : blocked ? 'AI Guardrail' : 'AI Stream Chat',
      target: `Session ${sessionId.slice(0, 8)}`,
      details: `Streamed SSE reply. Tools=[${executedTools.map((t) => `${t.name}:${t.ok ? 'ok' : 'err'}`).join(', ')}]`,
    });

    sendEvent('done', {
      reply: finalReply,
      sessionId,
      userMessage,
      assistantMessage,
      executedTools,
      mutatedModules,
      blocked,
      provider,
      aiQuota: quota,
    });
    return res.end();
  } catch (err) {
    if (!res.headersSent) {
      return sendSafeError(res, err);
    }
    sendEvent('error', { error: err.statusCode && err.statusCode < 500 ? err.message : 'AI Stream Error.' });
    return res.end();
  }
}

// 10. 提交 AI 回复质量反馈（👍/👎），并自动生成 PII 脱敏候选微调样本
async function submitAiFeedback(req, res) {
  try {
    const { messageId, rating, reason = '' } = req.body || {};
    if (!messageId || !isValidUuid(messageId)) {
      return res.status(400).json({ error: 'Valid AI Message ID Is Required.' });
    }
    if (!['up', 'down'].includes(rating)) {
      return res.status(400).json({ error: 'Rating Must Be Either "up" Or "down".' });
    }

    const saved = await chatDb.upsertMessageFeedback({
      userId: req.user.id,
      messageId,
      rating,
      reason,
    });
    if (!saved) {
      return res.status(404).json({ error: 'Assistant Message Not Found.' });
    }

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'AI Chat',
      action: 'AI Feedback',
      target: `Message ${messageId.slice(0, 8)}`,
      details: `User rated AI reply "${rating}"${reason ? ` (${String(reason).slice(0, 80)})` : ''}.`,
    });

    return res.json({
      message: 'Feedback Recorded. Thank You For Helping Aria Improve!',
      feedback: saved.feedback,
      trainingSample: saved.trainingSample,
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Save AI Feedback.');
  }
}

// 11. 管理员查看 PII 脱敏后的 AI 候选训练样本列表
async function listAiTrainingSamples(req, res) {
  try {
    const samples = await chatDb.listTrainingSamples({
      status: String(req.query.status || '').trim(),
      limit: Number(req.query.limit) || 50,
    });
    return res.json({ samples, count: samples.length });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load AI Training Samples.');
  }
}

// 12. 管理员审核脱敏候选样本（approved 后可通过 npm run ai:sync-training 合并进微调数据集）
async function reviewAiTrainingSample(req, res) {
  try {
    const status = String(req.body?.status || '').trim().toLowerCase();
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Status Must Be approved, rejected, Or pending.' });
    }
    const updated = await chatDb.reviewTrainingSample(req.params.id, req.user.id, status);
    if (!updated) {
      return res.status(404).json({ error: 'Training Sample Not Found.' });
    }
    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: 'AI Chat',
      action: 'Training Sample Reviewed',
      target: `Sample ${updated.id.slice(0, 8)}`,
      details: `Marked redacted AI training sample as ${status}.`,
    });
    return res.json({ sample: updated, message: `Training Sample Marked As ${status}.` });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Review Training Sample.');
  }
}

module.exports = {
  getSummary,
  getSidebarCounts,
  getAiGreeting,
  listChatSessions,
  createChatSession,
  getChatSessionMessages,
  deleteChatSession,
  runAiAnalysis,
  chatAi,
  chatAiStream,
  submitAiFeedback,
  listAiTrainingSamples,
  reviewAiTrainingSample,
};
