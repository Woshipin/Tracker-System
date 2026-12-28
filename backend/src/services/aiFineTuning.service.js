/**
 * 文件说明：Python AI 微调微服务 HTTP 客户端（连接 ai-fine-tuning 端口 8001，支持可选 X-Internal-AI-Key 内部密钥鉴权）
 */

const AI_BASE_URL = (process.env.AI_FINE_TUNING_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');

// 1. 构建调用 Python AI 微服务的标准请求头（若配置了 AI_INTERNAL_SECRET 则自动附带校验头）
function getPythonAiHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const secret = (process.env.AI_INTERNAL_SECRET || '').trim();
  if (secret) {
    headers['X-Internal-AI-Key'] = secret;
  }
  return headers;
}

// 2. 通用 POST 请求封装（带超时保护）
async function postToPythonAi(path, payload, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${AI_BASE_URL}${path}`, {
      method: 'POST',
      headers: getPythonAiHeaders(),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Python AI service responded with HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// 3. 获取每次打开 Chatbot 的温暖自我介绍问候语（支持 en / zh / ms）
async function fetchAiGreeting({ userName = 'friend', language = 'en' } = {}) {
  try {
    return await postToPythonAi('/api/ai/greeting', { user_name: userName, language }, 5000);
  } catch {
    return {
      assistantName: '小追 (Aria)',
      greeting:
        language === 'zh'
          ? `你好 ${userName}！我是小追 (Aria)，你的 Tracker System 专属智能财务助手 ✨ 今天能为你做什么呢？`
          : language === 'ms'
          ? `Hai ${userName}! Saya Aria (小追), pembantu kewangan pintar Tracker System anda ✨ Apa yang boleh saya bantu hari ini?`
          : `Hi ${userName}! I'm Aria (小追), your friendly Tracker System AI financial assistant ✨ What can I help you with today?`,
    };
  }
}

// 4. 阶段一：调用 Python 微调服务进行安全护栏拦截、范围拦截、RBAC 权限检查与 Function Calling 规划
async function planAiTurn({ message, history = [], userContext = {}, allowedPages = {} }) {
  return postToPythonAi('/api/ai/plan', {
    message,
    history,
    user_context: userContext,
    allowed_pages: allowedPages,
  });
}

// 5. 阶段二：将真实 PostgreSQL 工具执行结果传回 Python，生成有温度且零幻觉的回复
async function finalizeAiTurn({ message, toolResults = [], userContext = {} }) {
  return postToPythonAi('/api/ai/finalize', {
    message,
    tool_results: toolResults,
    user_context: userContext,
  });
}

// 6. 仪表盘完整财务健康分析
async function analyzeDashboardViaPython({ summary = {}, userContext = {} }) {
  return postToPythonAi('/api/ai/analyze', {
    summary,
    user_context: userContext,
  });
}

// 7. 检查 Python AI 微服务健康状态
async function checkPythonAiHealth() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${AI_BASE_URL}/health`, { signal: controller.signal });
    if (!res.ok) return { ok: false };
    return { ok: true, ...(await res.json()) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  AI_BASE_URL,
  getPythonAiHeaders,
  fetchAiGreeting,
  planAiTurn,
  finalizeAiTurn,
  analyzeDashboardViaPython,
  checkPythonAiHealth,
};
