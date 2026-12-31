/**
 * 文件说明：Python AI 微调微服务 HTTP 客户端（连接 ai-fine-tuning 端口 8001，支持可选 X-Internal-AI-Key 内部密钥鉴权）
 */

const LOCAL_AI_URL = (process.env.AI_LOCAL_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');
const ENV_AI_URL = (process.env.AI_FINE_TUNING_URL || '').trim().replace(/\/$/, '');
const PROD_AI_URL = (
  process.env.AI_FINE_TUNING_FALLBACK_URL ||
  (ENV_AI_URL && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(ENV_AI_URL)
    ? ENV_AI_URL
    : 'https://tracker-system-ai-679746184691.us-central1.run.app')
).replace(/\/$/, '');
const AI_PREFER_LOCAL =
  !process.env.K_SERVICE &&
  String(process.env.AI_PREFER_LOCAL || 'true').toLowerCase() !== 'false';

const AI_BASE_URL = AI_PREFER_LOCAL
  ? LOCAL_AI_URL
  : (ENV_AI_URL || PROD_AI_URL);
const AI_FALLBACK_URL = AI_PREFER_LOCAL ? PROD_AI_URL : '';

// 1. 构建调用 Python AI 微服务的标准请求头（若配置了 AI_INTERNAL_SECRET 则自动附带校验头）
function getPythonAiHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const secret = (process.env.AI_INTERNAL_SECRET || '').trim();
  if (secret) {
    headers['X-Internal-AI-Key'] = secret;
  }
  return headers;
}

// 2. 通用 POST 请求封装（优先 Local AI，Local 不可用时自动回退到 Cloud Run AI）
async function postToPythonAi(path, payload, timeoutMs = 20000) {
  const targets = AI_FALLBACK_URL && AI_FALLBACK_URL !== AI_BASE_URL ? [AI_BASE_URL, AI_FALLBACK_URL] : [AI_BASE_URL];
  let lastError = null;
  for (const baseUrl of targets) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: getPythonAiHeaders(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Python AI service responded with HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      if (baseUrl === AI_BASE_URL && targets.length > 1) {
        console.warn(`[AI] Local AI (${AI_BASE_URL}) unavailable (${err.message}); falling back to ${AI_FALLBACK_URL}`);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('Python AI service unavailable');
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

// 7. 检查 Python AI 微服务健康状态（优先 Local，不可用时检测 Cloud Run AI）
async function checkPythonAiHealth() {
  const targets = AI_FALLBACK_URL && AI_FALLBACK_URL !== AI_BASE_URL ? [AI_BASE_URL, AI_FALLBACK_URL] : [AI_BASE_URL];
  for (const baseUrl of targets) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
      if (res.ok) return { ok: true, url: baseUrl, ...(await res.json()) };
    } catch {
      // try fallback
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false };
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
