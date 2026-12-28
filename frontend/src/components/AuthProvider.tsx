/**
 * 文件说明：全局认证状态管理（JWT Access + Refresh Token 会话恢复、1 小时无操作自动登出、权限校验）
 */
'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  apiRequest,
  clearLastActivity,
  getLastActivity,
  getStoredRefreshToken,
  getStoredToken,
  setStoredRefreshToken,
  setStoredToken,
  touchLastActivity,
} from '@/lib/api';
import { useAlert } from './AlertProvider';

// 1 小时空闲自动登出阈值（60 分钟 = 3,600,000 毫秒）
const IDLE_TIMEOUT_MS = 60 * 60 * 1000;
const PUBLIC_PATHS = new Set(['/', '/login', '/register', '/reset-password', '/plans']);
const AUTH_ONLY_PATHS = new Set(['/login', '/register', '/reset-password']);

export interface UserProfile {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: 'superadmin' | 'admin' | 'luxury_user' | 'premium_user' | 'normal_user';
  roleLabel: string;
  phone: string;
  duitnowId?: string;
  currency: string;
  status: string;
}

export interface PagePermission {
  pageKey: string;
  pageLabel: string;
  isAdminPage: boolean;
  canAccess: boolean;
}

export interface AiQuotaStatus {
  billingMonth: string;
  used: number;
  limit: number;
  remaining: number;
  isUnlimited: boolean;
  planName: string;
}

export interface ActiveSubscription {
  id: string;
  planId: string;
  planName: string;
  billingCycle: string;
  amount: number;
  status: string;
  autoRenew: boolean;
  startedAt: string;
  expiresAt: string;
  nextBillingAt: string | null;
}

export interface EffectivePlan {
  id: string | null;
  slug: string;
  name: string;
  mappedRole: string;
  aiMonthlyLimit: number;
  allowedPages: string[];
  fromSubscription: boolean;
}

interface AuthContextValue {
  user: UserProfile | null;
  allowedPages: PagePermission[];
  effectivePlan: EffectivePlan | null;
  aiQuota: AiQuotaStatus | null;
  activeSubscription: ActiveSubscription | null;
  unreadNotifications: number;
  sidebarCounts: Record<string, number>;
  loading: boolean;
  setSessionFromPayload: (payload: any) => void;
  refreshUser: () => Promise<void>;
  refreshNotificationCount: () => Promise<void>;
  logout: (reason?: string) => Promise<void>;
  canAccessPage: (pageKey: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const { showError } = useAlert();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [allowedPages, setAllowedPages] = useState<PagePermission[]>([]);
  const [effectivePlan, setEffectivePlan] = useState<EffectivePlan | null>(null);
  const [aiQuota, setAiQuota] = useState<AiQuotaStatus | null>(null);
  const [activeSubscription, setActiveSubscription] = useState<ActiveSubscription | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [sidebarCounts, setSidebarCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const loggingOutRef = useRef(false);

  // 1. 清空本地登录态
  const clearSessionState = useCallback(() => {
    setStoredToken(null);
    setStoredRefreshToken(null);
    clearLastActivity();
    setUser(null);
    setAllowedPages([]);
    setEffectivePlan(null);
    setAiQuota(null);
    setActiveSubscription(null);
    setUnreadNotifications(0);
    setSidebarCounts({});
  }, []);

  // 2. 写入登录或刷新接口返回的最新用户与 Token 信息
  const setSessionFromPayload = useCallback((payload: any) => {
    if (payload?.accessToken) setStoredToken(payload.accessToken);
    if (payload?.refreshToken) setStoredRefreshToken(payload.refreshToken);
    if (payload?.user) {
      setUser(payload.user);
      touchLastActivity();
    }
    if (Array.isArray(payload?.allowedPages)) setAllowedPages(payload.allowedPages);
    if (payload?.effectivePlan !== undefined) setEffectivePlan(payload.effectivePlan ?? null);
    if (payload?.aiQuota) setAiQuota(payload.aiQuota);
    setActiveSubscription(payload?.activeSubscription ?? null);
  }, []);

  // 3. 刷新侧边栏计数与未读通知数
  const refreshNotificationCount = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const res = await apiRequest<{ counts: Record<string, number> }>('/dashboard/counts');
      if (res.counts) {
        setSidebarCounts(res.counts);
        setUnreadNotifications(Number(res.counts.notifications || 0));
      }
    } catch {
      // 忽略静默轮询异常
    }
  }, []);

  // 4. 主动或自动登出
  const logout = useCallback(
    async (reason = 'manual') => {
      if (loggingOutRef.current) return;
      loggingOutRef.current = true;
      try {
        if (getStoredToken()) {
          await apiRequest('/auth/logout', { method: 'POST', body: { reason } });
        }
      } catch {
        // 即使后端已过期也继续清理前端状态
      } finally {
        clearSessionState();
        loggingOutRef.current = false;
      }
    },
    [clearSessionState]
  );

  // 5. 页面启动时恢复会话（优先 Access Token，失败时自动尝试 Refresh Token）
  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    const refreshToken = getStoredRefreshToken();
    if (!token && !refreshToken) {
      clearSessionState();
      setLoading(false);
      return;
    }

    // 检查上次操作是否已超过 1 小时
    if (Date.now() - getLastActivity() >= IDLE_TIMEOUT_MS) {
      clearSessionState();
      setLoading(false);
      return;
    }

    try {
      const data = await apiRequest('/auth/me');
      setSessionFromPayload(data);
      await refreshNotificationCount();
    } catch {
      clearSessionState();
    } finally {
      setLoading(false);
    }
  }, [clearSessionState, setSessionFromPayload, refreshNotificationCount]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // 5b. 全局路由保护：已登录禁止回到 Login/Register/Reset-Password；未登录禁止通过 URL 访问任何受保护页面
  useEffect(() => {
    if (loading) return;
    const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith('/pay/');
    if (user && AUTH_ONLY_PATHS.has(pathname)) {
      router.replace('/dashboard');
    } else if (!user && !isPublic) {
      router.replace('/login');
    }
  }, [loading, user, pathname, router]);

  // 6. 监听用户交互事件并执行 1 小时无操作自动登出检测
  useEffect(() => {
    if (!user) return;

    let lastWrite = Date.now();
    const handleActivity = () => {
      const now = Date.now();
      if (now - lastWrite >= 5000) {
        lastWrite = now;
        touchLastActivity();
      }
    };

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
      'click',
    ];
    events.forEach((ev) => window.addEventListener(ev, handleActivity, { passive: true }));

    // 每 15 秒检查是否超过 1 小时无操作
    const idleCheckTimer = setInterval(async () => {
      const idleDuration = Date.now() - getLastActivity();
      if (idleDuration >= IDLE_TIMEOUT_MS) {
        await logout('idle_timeout');
        showError(
          'Auto Logged Out',
          'You Were Automatically Signed Out After 1 Hour Of Inactivity.'
        );
        router.replace('/login');
      }
    }, 15000);

    // 活跃用户每 15 分钟静默刷新一次 Access Token，确保操作不中断
    const keepAliveTimer = setInterval(async () => {
      const idleDuration = Date.now() - getLastActivity();
      if (idleDuration < IDLE_TIMEOUT_MS && getStoredToken()) {
        try {
          const refreshToken = getStoredRefreshToken();
          const res = await apiRequest('/auth/refresh', {
            method: 'POST',
            body: refreshToken ? { refreshToken } : {},
            skipAuth: true,
          });
          setSessionFromPayload(res);
        } catch {
          // 交由 session-expired 事件统一处理
        }
      }
    }, 15 * 60 * 1000);

    // 监听后端返回的 401 超时事件
    const onSessionExpired = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      clearSessionState();
      showError(
        'Session Expired',
        detail?.message || 'Your Session Expired Due To Inactivity. Please Sign In Again.'
      );
      router.replace('/login');
    };
    window.addEventListener('tracker:session-expired', onSessionExpired);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleActivity));
      clearInterval(idleCheckTimer);
      clearInterval(keepAliveTimer);
      window.removeEventListener('tracker:session-expired', onSessionExpired);
    };
  }, [user, logout, clearSessionState, setSessionFromPayload, showError, router]);

  // 7. 判断当前角色是否可访问某个页面
  const canAccessPage = useCallback(
    (pageKey: string) => {
      if (!user) return false;
      if (user.role === 'superadmin') return true;
      const found = allowedPages.find((p) => p.pageKey === pageKey);
      return Boolean(found?.canAccess);
    },
    [user, allowedPages]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        allowedPages,
        effectivePlan,
        aiQuota,
        activeSubscription,
        unreadNotifications,
        sidebarCounts,
        loading,
        setSessionFromPayload,
        refreshUser,
        refreshNotificationCount,
        logout,
        canAccessPage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
