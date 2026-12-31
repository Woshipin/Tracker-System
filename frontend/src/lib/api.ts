/**
 * 文件说明：前端统一 API 请求封装（支持 JWT Access Token 自动携带、401 自动使用 Refresh Token 无感续期与防重复提交）
 */
'use client';

const LOCAL_API_BASE = 'http://localhost:5000/api';
const ENV_API_URL = (process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/$/, '');
const PRODUCTION_API_BASE = (
  process.env.NEXT_PUBLIC_FALLBACK_API_URL ||
  (ENV_API_URL && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(ENV_API_URL)
    ? ENV_API_URL
    : 'https://tracker-system-backend-679746184691.us-central1.run.app/api')
).replace(/\/$/, '');

// 优先尝试本地 Backend API（localhost:5000），若本地未启动则自动无缝回退到 Production Cloud Run API
let activeApiBase = LOCAL_API_BASE;

export function getActiveApiBase(): string {
  return activeApiBase;
}

export async function fetchApiWithFallback(path: string, init: RequestInit = {}): Promise<Response> {
  const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(activeApiBase);
  if (isLocalTarget && PRODUCTION_API_BASE && PRODUCTION_API_BASE !== activeApiBase) {
    // 探测本地接口时使用短连接超时（2.5s），本地未启动时秒级切换至生产后端
    const probeController = new AbortController();
    const timer = setTimeout(() => probeController.abort(), 2500);
    const parentSignal = init.signal;
    const onParentAbort = () => probeController.abort();
    if (parentSignal) {
      if (parentSignal.aborted) probeController.abort();
      else parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    try {
      const res = await fetch(`${activeApiBase}${path}`, {
        ...init,
        signal: probeController.signal,
      });
      return res;
    } catch (err) {
      if (parentSignal?.aborted) throw err;
      activeApiBase = PRODUCTION_API_BASE;
      return await fetch(`${activeApiBase}${path}`, init);
    } finally {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
  }
  return await fetch(`${activeApiBase}${path}`, init);
}
const TOKEN_KEY = 'tracker_system_access_token';
const REFRESH_KEY = 'tracker_system_refresh_token';
const LAST_ACTIVITY_KEY = 'tracker_system_last_activity_at';

// 1. 本地 Token 与活跃时间戳读写
export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function setStoredRefreshToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) localStorage.setItem(REFRESH_KEY, token);
  else localStorage.removeItem(REFRESH_KEY);
}

export function touchLastActivity(): number {
  const now = Date.now();
  if (typeof window !== 'undefined') {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  }
  return now;
}

export function getLastActivity(): number {
  if (typeof window === 'undefined') return Date.now();
  const raw = Number(localStorage.getItem(LAST_ACTIVITY_KEY) || 0);
  return Number.isFinite(raw) && raw > 0 ? raw : Date.now();
}

export function clearLastActivity() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// 2. 平滑加载延迟工具（避免按钮闪烁并防止双击重复提交）
export async function withMinDelay<T>(promise: Promise<T>, minMs = 320): Promise<T> {
  const [result] = await Promise.all([
    promise,
    new Promise((resolve) => setTimeout(resolve, minMs)),
  ]);
  return result;
}

// 3. 并发去重的 Refresh Token 自动换取新 Access Token 机制
let refreshInFlight: Promise<string | null> | null = null;

async function attemptTokenRefresh(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const refreshToken = getStoredRefreshToken();
      const res = await fetchApiWithFallback('/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.accessToken) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('tracker:session-expired', {
              detail: {
                reason: data?.code || 'SESSION_EXPIRED',
                message: data?.error || 'Session Expired. Please Sign In Again.',
              },
            })
          );
        }
        return null;
      }
      setStoredToken(data.accessToken);
      touchLastActivity();
      return data.accessToken as string;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

// 4. 统一 API 请求函数
export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: any;
    isFormData?: boolean;
    skipAuth?: boolean;
    _retried?: boolean;
  } = {}
): Promise<T> {
  const { method = 'GET', body, isFormData = false, skipAuth = false, _retried = false } = options;
  const headers: Record<string, string> = {};

  if (!skipAuth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  if (body && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetchApiWithFallback(path, {
    method,
    headers,
    credentials: 'include',
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  const data = await res.json().catch(() => ({}));

  // 捕获 401：若为 1 小时空闲超时则立刻触发自动登出；否则尝试用 Refresh Token 自动续期重试一次
  if (res.status === 401 && !skipAuth && !_retried && !path.startsWith('/auth/refresh') && !path.startsWith('/auth/logout')) {
    if (data?.code === 'SESSION_IDLE_TIMEOUT' || data?.code === 'SESSION_REVOKED') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('tracker:session-expired', {
            detail: { reason: data.code, message: data.error },
          })
        );
      }
      throw new ApiError(data?.error || 'Session Expired.', 401, data?.code);
    }

    const newToken = await attemptTokenRefresh();
    if (newToken) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
  }

  if (!res.ok) {
    throw new ApiError(data?.error || 'Request Failed. Please Try Again.', res.status, data?.code);
  }
  return data as T;
}
